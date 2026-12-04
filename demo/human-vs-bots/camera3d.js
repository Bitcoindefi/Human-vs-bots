// Orbit rig math for the 3D view. Pure: no DOM, no Three.js.
//
// rig = { tx, tz, distance, yaw, pitch }: the camera looks at (tx, GROUND_Y,
// tz) from `distance` away; pitch is the angle above the horizon; at yaw 0
// the camera sits south (+z) of the target looking north, so screen up
// matches the 2D map. state.camera {x, y, zoom} (2D world px) stays the one
// source of focus and scale: rigFrom2D / rigTo2D convert exactly.

import { GROUND_Y } from './scene-layout.js';
import { projectPoint, rayPlaneY, screenRay } from './pick3d.js';

const DEG = Math.PI / 180;
export const FOV_DEG = 40;
export const PITCH_MIN = 30 * DEG;
export const PITCH_MAX = 85 * DEG;
export const DEFAULT_PITCH = 55 * DEG;
export const DEFAULT_VIEW3D = Object.freeze({ yaw: 0, pitch: DEFAULT_PITCH });
export const TARGET_Y = GROUND_Y;
// 3D may zoom out further than 2D (a tilted board needs more room).
export const OUT_ZOOM_FACTOR = 2.6;

const TAN_HALF = Math.tan((FOV_DEG * DEG) / 2);

export function zoomToDistance(zoom, viewportHeight, hexSize) {
  return viewportHeight / (2 * TAN_HALF * zoom * hexSize);
}

export function distanceToZoom(distance, viewportHeight, hexSize) {
  return viewportHeight / (2 * TAN_HALF * distance * hexSize);
}

export function wrapYaw(yaw) {
  const t = 2 * Math.PI;
  const v = ((yaw % t) + t) % t;
  return Number.isFinite(v) ? v : 0;
}

export function clampPitch(pitch) {
  if (!Number.isFinite(pitch)) return DEFAULT_PITCH;
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
}

export function rigFrom2D(camera, view3d, viewport, hexSize) {
  return {
    tx: camera.x / hexSize,
    tz: camera.y / hexSize,
    distance: zoomToDistance(camera.zoom, viewport.height, hexSize),
    yaw: wrapYaw(view3d?.yaw ?? 0),
    pitch: clampPitch(view3d?.pitch ?? DEFAULT_PITCH),
  };
}

export function rigTo2D(rig, viewport, hexSize) {
  return {
    x: rig.tx * hexSize,
    y: rig.tz * hexSize,
    zoom: distanceToZoom(rig.distance, viewport.height, hexSize),
  };
}

export function poseOf(rig) {
  const cp = Math.cos(rig.pitch);
  return {
    position: {
      x: rig.tx + rig.distance * cp * Math.sin(rig.yaw),
      y: TARGET_Y + rig.distance * Math.sin(rig.pitch),
      z: rig.tz + rig.distance * cp * Math.cos(rig.yaw),
    },
    target: { x: rig.tx, y: TARGET_Y, z: rig.tz },
    fovDeg: FOV_DEG,
    near: 0.1,
    far: Math.max(50, rig.distance * 6),
  };
}

// limits: { minDistance, maxDistance, bounds: {minX, maxX, minZ, maxZ}, pad }
export function clampRig(rig, limits = {}) {
  const out = { ...rig, yaw: wrapYaw(rig.yaw), pitch: clampPitch(rig.pitch) };
  const minD = limits.minDistance ?? 0.5;
  const maxD = limits.maxDistance ?? 200;
  out.distance = Math.min(maxD, Math.max(minD, Number.isFinite(rig.distance) ? rig.distance : maxD));
  const b = limits.bounds;
  if (b) {
    const pad = limits.pad ?? 2;
    out.tx = Math.min(b.maxX + pad, Math.max(b.minX - pad, rig.tx));
    out.tz = Math.min(b.maxZ + pad, Math.max(b.minZ - pad, rig.tz));
  }
  return out;
}

export function distanceLimits(cameraLimits, viewport, hexSize) {
  return {
    minDistance: zoomToDistance(cameraLimits.maxZoom, viewport.height, hexSize),
    maxDistance: zoomToDistance(cameraLimits.minZoom, viewport.height, hexSize) * OUT_ZOOM_FACTOR,
  };
}

function groundUnder(rig, viewport, point) {
  return rayPlaneY(screenRay(poseOf(rig), viewport, point), TARGET_Y);
}

// Grab the ground: the ground point under `from` ends up under `to`.
export function panRig(rig, viewport, from, to) {
  const a = groundUnder(rig, viewport, from);
  const b = groundUnder(rig, viewport, to);
  if (a && b) return { ...rig, tx: rig.tx + (a.x - b.x), tz: rig.tz + (a.z - b.z) };
  // Pointer above the horizon: fall back to screen-axis panning at the
  // target's scale.
  const unitsPerPx = (2 * TAN_HALF * rig.distance) / viewport.height;
  const dx = (to.x - from.x) * unitsPerPx;
  const dy = (to.y - from.y) * unitsPerPx;
  const c = Math.cos(rig.yaw);
  const s = Math.sin(rig.yaw);
  return { ...rig, tx: rig.tx - (dx * c + dy * s), tz: rig.tz - (-dx * s + dy * c) };
}

// Zoom by `factor` keeping the ground point under `point` fixed on screen:
// position and target scale about it by 1 / factor.
export function zoomRigAt(rig, viewport, point, factor, limits = {}) {
  if (!Number.isFinite(factor) || factor <= 0) return rig;
  const minD = limits.minDistance ?? 0.5;
  const maxD = limits.maxDistance ?? 200;
  const nextDistance = Math.min(maxD, Math.max(minD, rig.distance / factor));
  const k = nextDistance / rig.distance;
  const g = point ? groundUnder(rig, viewport, point) : null;
  if (!g) return { ...rig, distance: nextDistance };
  return {
    ...rig,
    tx: g.x + (rig.tx - g.x) * k,
    tz: g.z + (rig.tz - g.z) * k,
    distance: nextDistance,
  };
}

export function rotateRig(rig, dYaw) {
  return { ...rig, yaw: wrapYaw(rig.yaw + dYaw) };
}

export function tiltRig(rig, dPitch) {
  return { ...rig, pitch: clampPitch(rig.pitch + dPitch) };
}

export function centerRigOn(rig, x, z) {
  return { ...rig, tx: x, tz: z };
}

function cornersOf(bounds, heights) {
  const out = [];
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const z of [bounds.minZ, bounds.maxZ]) {
      for (const y of heights) out.push({ x, y, z });
    }
  }
  return out;
}

export function cornersInside(rig, viewport, bounds, margin = 16, heights = [0, 0.55]) {
  const pose = poseOf(rig);
  return cornersOf(bounds, heights).every(c => {
    const p = projectPoint(pose, viewport, c);
    return p.depth > 0 && p.x >= margin && p.x <= viewport.width - margin && p.y >= margin && p.y <= viewport.height - margin;
  });
}

// Fit: start from a 2D fit camera, keep the yaw, set the default pitch, then
// grow the distance in 10% steps until the land corners sit inside the
// viewport minus the margin (only when `bounds` is given: the phone fit
// frames the capital on purpose).
export function fitRig(fit2d, view3d, viewport, hexSize, { bounds = null, margin = 16, maxSteps = 24 } = {}) {
  let rig = rigFrom2D(fit2d, { yaw: view3d?.yaw ?? 0, pitch: DEFAULT_PITCH }, viewport, hexSize);
  if (!bounds) return rig;
  rig = { ...rig, tx: (bounds.minX + bounds.maxX) / 2, tz: (bounds.minZ + bounds.maxZ) / 2 };
  for (let i = 0; i < maxSteps && !cornersInside(rig, viewport, bounds, margin); i++) {
    rig = { ...rig, distance: rig.distance * 1.1 };
  }
  return rig;
}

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
// A long lens from far away: with a short one, whoever stands by the edge of the
// screen leans over.
export const FOV_DEG = 26;
export const PITCH_MIN = 30 * DEG;
export const PITCH_MAX = 85 * DEG;
export const DEFAULT_PITCH = 55 * DEG;
export const DEFAULT_VIEW3D = Object.freeze({ yaw: 0, pitch: DEFAULT_PITCH });
export const TARGET_Y = GROUND_Y;
// How steeply the opening camera looks at the far rows of the board, flatter
// than at the middle of the screen: a marker keeps clear of mountains there too.
export const VIEW_SLOPE = Math.tan(DEFAULT_PITCH - Math.PI / 12);
// 3D may zoom out further than 2D (a tilted board needs more room).
export const OUT_ZOOM_FACTOR = 1.5;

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

// Screen box of world points { x, y, z }, or null when one of them is behind
// the camera.
export function screenBoxOf(rig, viewport, points) {
  const pose = poseOf(rig);
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const point of points) {
    const p = projectPoint(pose, viewport, point);
    if (!(p.depth > 0)) return null;
    box.left = Math.min(box.left, p.x);
    box.right = Math.max(box.right, p.x);
    box.top = Math.min(box.top, p.y);
    box.bottom = Math.max(box.bottom, p.y);
  }
  return box;
}

// Fit, wide screens: keep the yaw and pitch, and find the distance and the
// focus that draw `bounds` (ground box, hex units) as large as `rect` allows
// (CSS px of the view), centred in it. outline: ground points { x, z } to fit
// instead of the corners of the box, which a slanted patch of land leaves empty.
export function fitRigToRect(rig, viewport, bounds, rect, limits = {}, { steps = 10, outline = null } = {}) {
  const minD = limits.minDistance ?? 0.5;
  const maxD = limits.maxDistance ?? 200;
  const mid = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
  const ground = outline?.length ? outline : [bounds.minX, bounds.maxX].flatMap(x => [bounds.minZ, bounds.maxZ].map(z => ({ x, z })));
  const corners = ground.flatMap(({ x, z }) => [0, 0.55].map(y => ({ x, y, z })));
  let out = { ...rig, tx: (bounds.minX + bounds.maxX) / 2, tz: (bounds.minZ + bounds.maxZ) / 2 };
  for (let i = 0; i < steps; i++) {
    const box = screenBoxOf(out, viewport, corners);
    if (!box) {
      out = { ...out, distance: Math.min(maxD, out.distance * 2) };
      continue;
    }
    const grow = Math.max((box.right - box.left) / (rect.right - rect.left), (box.bottom - box.top) / (rect.bottom - rect.top));
    out = { ...out, distance: Math.min(maxD, Math.max(minD, out.distance * grow)) };
    const now = screenBoxOf(out, viewport, corners);
    if (now) out = panRig(out, viewport, { x: (now.left + now.right) / 2, y: (now.top + now.bottom) / 2 }, mid);
  }
  return out;
}

// Moves the view so the ground point (x, z) is drawn at `point` on screen.
export function placeRigAt(rig, viewport, x, z, point) {
  return panRig(centerRigOn(rig, x, z), viewport, { x: viewport.width / 2, y: viewport.height / 2 }, point);
}

// How far to push a span so that it fills [from, to]: only when one side is
// empty while the other hides something, and never more than either of them.
function fillShift(from, to, low, high) {
  if (low > from && high > to) return -Math.min(low - from, high - to);
  if (high < to && low < from) return Math.min(to - high, from - low);
  return 0;
}

// The view went to something by the edge of the sheet and half of it would be
// blank paper: move it over so the map fills `rect` (CSS px of the view).
// outline: ground points { x, z } of the sheet. keep: the ground point it went to
// and the box { left, right, top, bottom } it must not leave.
export function fillView(rig, viewport, outline, rect, keep = null) {
  const corners = outline.map(({ x, z }) => ({ x, y: TARGET_Y, z }));
  const mid = { x: viewport.width / 2, y: viewport.height / 2 };
  let out = rig;
  for (let i = 0; i < 2; i++) {
    const pose = poseOf(out);
    // What is behind the camera is past the lower edge. How wide the sheet is
    // counts only in the rows one sees: nearer ones are drawn far wider.
    const spots = corners.map(corner => projectPoint(pose, viewport, corner)).map(p => (p.depth > 0 ? p : { x: NaN, y: Infinity }));
    const rows = spots.filter(p => p.y > rect.top && p.y < rect.bottom);
    if (!rows.length) return out;
    const ys = spots.map(p => p.y);
    const xs = rows.map(p => p.x);
    const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    let dx = fillShift(rect.left, rect.right, box.left, box.right);
    let dy = fillShift(rect.top, rect.bottom, box.top, box.bottom);
    if (keep) {
      const at = projectPoint(poseOf(out), viewport, { x: keep.x, y: TARGET_Y, z: keep.z });
      dx = dx > 0 ? Math.min(dx, Math.max(0, keep.right - at.x)) : Math.max(dx, Math.min(0, keep.left - at.x));
      dy = dy > 0 ? Math.min(dy, Math.max(0, keep.bottom - at.y)) : Math.max(dy, Math.min(0, keep.top - at.y));
    }
    if (Math.abs(dx) + Math.abs(dy) < 1) return out;
    out = panRig(out, viewport, mid, { x: mid.x + dx, y: mid.y + dy });
  }
  return out;
}

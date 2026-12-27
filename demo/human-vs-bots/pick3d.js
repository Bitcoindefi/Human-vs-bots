// Pure 3D picking math, no Three.js. The same pose object feeds the Three.js
// camera (position, lookAt target, vertical fov, up 0,1,0) and these
// functions, so the picked hex always matches the drawn scene.
//
// pose:     { position: {x,y,z}, target: {x,y,z}, fovDeg }
// viewport: { width, height } in CSS px; points are canvas-relative CSS px.

import { key } from './hex.js';
import { cellPosition3d, clampRest, hexAtPoint } from './scene-layout.js';

function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
function scale(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }
function norm(a) {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

const UP = { x: 0, y: 1, z: 0 };

// Camera basis exactly as Object3D.lookAt builds it for a camera with up
// (0, 1, 0): right = forward x up, up' = right x forward.
export function basisOf(pose) {
  const forward = norm(sub(pose.target, pose.position));
  const right = norm(cross(forward, UP));
  const up = cross(right, forward);
  return { forward, right, up };
}

function tans(pose, viewport) {
  const tanY = Math.tan(((pose.fovDeg || 40) * Math.PI) / 360);
  const aspect = Math.max(1e-6, viewport.width) / Math.max(1e-6, viewport.height);
  return { tanX: tanY * aspect, tanY };
}

export function screenRay(pose, viewport, point) {
  const { forward, right, up } = basisOf(pose);
  const { tanX, tanY } = tans(pose, viewport);
  const ndcX = (2 * point.x) / viewport.width - 1;
  const ndcY = 1 - (2 * point.y) / viewport.height;
  const dir = norm(add(forward, add(scale(right, ndcX * tanX), scale(up, ndcY * tanY))));
  return { origin: { ...pose.position }, dir };
}

export function projectPoint(pose, viewport, world) {
  const { forward, right, up } = basisOf(pose);
  const { tanX, tanY } = tans(pose, viewport);
  const v = sub(world, pose.position);
  const depth = dot(v, forward);
  if (depth <= 1e-6) return { x: NaN, y: NaN, visible: false, depth };
  const ndcX = dot(v, right) / (depth * tanX);
  const ndcY = dot(v, up) / (depth * tanY);
  const x = ((ndcX + 1) / 2) * viewport.width;
  const y = ((1 - ndcY) / 2) * viewport.height;
  const visible = ndcX >= -1.2 && ndcX <= 1.2 && ndcY >= -1.2 && ndcY <= 1.2;
  return { x, y, visible, depth };
}

export function pointAt(ray, t) {
  return add(ray.origin, scale(ray.dir, t));
}

export function rayPlaneY(ray, y) {
  if (Math.abs(ray.dir.y) < 1e-9) return null;
  const t = (y - ray.origin.y) / ray.dir.y;
  if (t <= 0) return null;
  return { ...pointAt(ray, t), t };
}

// Nearest positive hit of a ray with a vertical capped cylinder.
export function rayCylinder(ray, { x, z, radius, y0, y1 }) {
  const ox = ray.origin.x - x;
  const oz = ray.origin.z - z;
  const dx = ray.dir.x;
  const dz = ray.dir.z;
  let best = Infinity;
  const a = dx * dx + dz * dz;
  if (a > 1e-12) {
    const b = 2 * (ox * dx + oz * dz);
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
        if (t <= 0) continue;
        const y = ray.origin.y + ray.dir.y * t;
        if (y >= y0 && y <= y1 && t < best) best = t;
      }
    }
  }
  if (Math.abs(ray.dir.y) > 1e-12) {
    for (const cy of [y0, y1]) {
      const t = (cy - ray.origin.y) / ray.dir.y;
      if (t <= 0 || t >= best) continue;
      const px = ox + dx * t;
      const pz = oz + dz * t;
      if (px * px + pz * pz <= radius * radius) best = t;
    }
  }
  return Number.isFinite(best) ? best : null;
}

function hexAt(layout, p) {
  const h = hexAtPoint(p.x, p.z);
  return { h, cell: layout.byKey[key(h.q, h.r)] || null };
}

function under(layout, ray, t) {
  const p = pointAt(ray, t);
  const { cell } = hexAt(layout, p);
  if (!cell) return { p, cell, below: false };
  // Over the highest point of its hex there is no need to look closer.
  if (layout.peakOf && p.y > Math.max(cell.top, layout.peakOf(cell.q, cell.r))) return { p, cell, below: false };
  return { p, cell, below: p.y <= (layout.heightAt ? layout.heightAt(p.x, p.z) : cell.top) };
}

// How much of an occupant's tap cylinder counts for this ray. Looking
// straight down the full radius applies; at a grazing angle (low camera
// tilt) a wide cylinder would swallow taps meant for the hexes behind the
// model, so it shrinks down to OCCUPANT_MIN_SCALE.
export const OCCUPANT_MIN_SCALE = 0.55;
export function occupantRadiusScale(ray) {
  const steep = Math.min(1, Math.abs(ray?.dir?.y ?? 1));
  return OCCUPANT_MIN_SCALE + (1 - OCCUPANT_MIN_SCALE) * steep;
}

// The hex a ray hits. Occupant cylinders (units, cities) win when they are
// hit first, so tapping a tall model selects its own hex. Otherwise the ray
// is marched down through the land; the first sample below the ground
// (layout.heightAt when there is one, else the flat top of each hex) is the
// hit, which also catches the slopes of high ground. A short
// bisection then pins the exact crossing.
export function pickHex(ray, layout, occupants = [], options) {
  const hit = pick(ray, layout, occupants, options);
  return hit && { q: hit.q, r: hit.r, via: hit.via };
}

// Where in its hex a ray lands: { q, r, dx, dz }, in hex radii from the centre and
// no further than a unit may stand from it (scene-layout.js). On a unit or a city it is
// the centre of its hex.
export function pickSpot(ray, layout, occupants = [], options) {
  const hit = pick(ray, layout, occupants, options);
  if (!hit) return null;
  const centre = cellPosition3d(hit.q, hit.r);
  const { dx, dz } = clampRest(hit.point && { dx: hit.point.x - centre.x, dz: hit.point.z - centre.z });
  return { q: hit.q, r: hit.r, dx, dz };
}

function pick(ray, layout, occupants, { step = 0.05 } = {}) {
  let bestT = Infinity;
  let bestOcc = null;
  const k = occupantRadiusScale(ray);
  for (const occ of occupants || []) {
    const t = rayCylinder(ray, { ...occ, radius: occ.radius * k });
    if (t !== null && t < bestT) {
      bestT = t;
      bestOcc = occ;
    }
  }

  let terrain = null;
  let terrainT = Infinity;
  let point = null;
  if (ray.dir.y < -1e-9) {
    const top = layout.maxTop + 0.01;
    const tStart = Math.max(0, (top - ray.origin.y) / ray.dir.y);
    const tEnd = (layout.bottom - ray.origin.y) / ray.dir.y;
    let prev = tStart;
    for (let t = tStart; t <= tEnd + step; t += step) {
      const tt = Math.min(t, tEnd);
      const s = under(layout, ray, tt);
      if (s.below) {
        let lo = prev;
        let hi = tt;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (under(layout, ray, mid).below) hi = mid;
          else lo = mid;
        }
        const hit = under(layout, ray, hi);
        terrain = hit.cell || s.cell;
        terrainT = hi;
        point = hit.p;
        break;
      }
      prev = tt;
      if (tt >= tEnd) break;
    }
  }

  if (bestOcc && bestT <= terrainT) return { q: bestOcc.q, r: bestOcc.r, via: 'occupant' };
  if (terrain) return { q: terrain.q, r: terrain.r, via: 'terrain', point };
  return null;
}

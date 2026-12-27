// 3D world layout of the hex board. Pure: no DOM, no Three.js, no random
// numbers, no clock.
//
// One 3D unit is one hex circumradius. A cell centre is hexToPixelRaw(q, r, 1)
// with 2D y becoming 3D z, so pixelToHex(x, z, 1) is the exact inverse and a
// 2D world point maps to 3D by dividing by HEX_SIZE.

import { HEX_DIRS, hexToPixelRaw, key, pixelToHex } from './hex.js';

export const SQRT3 = Math.sqrt(3);
export const HEX_INRADIUS = SQRT3 / 2;
// Under everything on the board: where picking stops looking.
const BOTTOM_Y = -0.4;
export const WATER_Y = 0.05;
// Mean land height: the 3D camera target and the pan plane.
export const GROUND_Y = 0.25;

export const TERRAIN_STYLE = Object.freeze({
  water: Object.freeze({ top: WATER_Y, color: '#2b6f9e' }),
  desert: Object.freeze({ top: 0.22, color: '#d8b56d' }),
  plains: Object.freeze({ top: 0.25, color: '#6fae4f' }),
  forest: Object.freeze({ top: 0.28, color: '#3f7d3a' }),
  hill: Object.freeze({ top: 0.55, color: '#8c8270' }),
});

export const SIDE_COLORS = Object.freeze({
  human: '#3b82f6',
  humanAccent: '#b0793a',
  bot: '#dc3c3c',
  botAccent: '#3a3f47',
});

export const OWNER_TINT = 0.18;

// Edge i runs from corner i to corner i + 1 (corners at 60 i - 30 degrees in
// the 2D frame, y down). EDGE_DIRS[i] is the neighbour across that edge.
export const EDGE_DIRS = Object.freeze([[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]);

export function terrainStyle(terrain) {
  return TERRAIN_STYLE[terrain] || TERRAIN_STYLE.plains;
}

export function topHeight(terrain) {
  return terrainStyle(terrain).top;
}

export function cellPosition3d(q, r) {
  const p = hexToPixelRaw(q, r, 1);
  return { x: p.x, z: p.y };
}

export function hexAtPoint(x, z) {
  return pixelToHex(x, z, 1);
}

// Corner i of the hex centred at (x, z), scaled by `scale` (1 = circumradius).
export function hexCorner(x, z, i, scale = 1) {
  const a = (Math.PI / 180) * (60 * i - 30);
  return { x: x + Math.cos(a) * scale, z: z + Math.sin(a) * scale };
}

function parseHex(color) {
  const v = String(color).replace('#', '');
  const n = parseInt(v.length === 3 ? v.split('').map(c => c + c).join('') : v, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function toHex({ r, g, b }) {
  const c = x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function mixColor(a, b, t) {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return toHex({ r: ca.r + (cb.r - ca.r) * t, g: ca.g + (cb.g - ca.g) * t, b: ca.b + (cb.b - ca.b) * t });
}

export function darken(color, amount) {
  const c = parseHex(color);
  const f = 1 - amount;
  return toHex({ r: c.r * f, g: c.g * f, b: c.b * f });
}

export function sideColor(owner) {
  return owner === 'bot' ? SIDE_COLORS.bot : SIDE_COLORS.human;
}

// Top colour of a cell including the ownership tint.
export function cellColor(cell) {
  const base = terrainStyle(cell.terrain).color;
  if (cell.owner === 'human' || cell.owner === 'bot') return mixColor(base, sideColor(cell.owner), OWNER_TINT);
  return base;
}

// One entry per map cell, in the same order as `cells`. `top` is the level
// spot in the middle of the hex, where things stand (ground.js shapes the rest).
export function layoutCells(cells) {
  return (cells || []).map((cell, index) => {
    const { x, z } = cellPosition3d(cell.q, cell.r);
    const style = terrainStyle(cell.terrain);
    return { index, q: cell.q, r: cell.r, x, z, terrain: TERRAIN_STYLE[cell.terrain] ? cell.terrain : 'plains', top: style.top, color: style.color };
  });
}

function boundsOfPoints(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  if (!Number.isFinite(minX)) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  return { minX, maxX, minZ, maxZ };
}

// Everything pick3d and camera3d need about the board.
export function createLayout(cells) {
  const list = layoutCells(cells);
  const byKey = {};
  let maxTop = 0;
  for (const c of list) {
    byKey[key(c.q, c.r)] = c;
    maxTop = Math.max(maxTop, c.top);
  }
  const land = list.filter(c => c.terrain !== 'water');
  return {
    cells: list,
    byKey,
    maxTop,
    bottom: BOTTOM_Y,
    bounds: boundsOfPoints(list),
    landBounds: boundsOfPoints(land.length ? land : list),
  };
}

export function cellTop(layout, q, r) {
  const c = layout.byKey[key(q, r)];
  return c ? c.top : null;
}

// Small deterministic integer hash of (q, r, salt) in [0, 1).
export function cellHash(q, r, salt = 0) {
  let h = (q * 374761393 + r * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Where a resource marker sits in its hex: along the front right corner, or
// the first of these spots that no high ground hides from the opening camera
// (it looks north, `slope` down per unit of way). heightAt(x, z): the ground.
const MARKER_SPOTS = Object.freeze([[0.52, 0.3], [-0.52, 0.3], [0.52, -0.3], [-0.52, -0.3]]);
const MARKER_TALL = 0.1;

export function markerSpot(cell, heightAt, slope) {
  let best = null;
  for (const [dx, dz] of MARKER_SPOTS) {
    const x = cell.x + dx;
    const z = cell.z + dz;
    const y = heightAt(x, z);
    let hidden = 0;
    for (let d = 0.1; d < 1.6; d += 0.1) hidden = Math.max(hidden, heightAt(x, z + d) - y - d * slope);
    if (!best || hidden < best.hidden - 0.01) best = { x, y, z, hidden };
    if (hidden <= MARKER_TALL) break;
  }
  return best;
}

// Where a unit stands: at the spot of its hex the player tapped, up to
// REST_REACH from the centre. This is only how it looks; the rules know hexes.
// A unit on a city hex is offset toward the south-east instead, so the unit and
// the city both stay visible.
export const REST_REACH = 0.28;
export const UNIT_ON_CITY_OFFSET = 0.35;

export function clampRest(rest) {
  const dx = Number.isFinite(rest?.dx) ? rest.dx : 0;
  const dz = Number.isFinite(rest?.dz) ? rest.dz : 0;
  const far = Math.hypot(dx, dz);
  const k = far > REST_REACH ? REST_REACH / far : 1;
  return { dx: dx * k, dz: dz * k };
}

export function unitAnchor(q, r, terrain, { onCity = false, rest = null } = {}) {
  const { x, z } = cellPosition3d(q, r);
  const y = topHeight(terrain);
  if (!onCity) {
    const { dx, dz } = clampRest(rest);
    return { x: x + dx, y, z: z + dz };
  }
  const d = UNIT_ON_CITY_OFFSET / Math.SQRT2;
  return { x: x + d, y, z: z + d };
}

export function cityAnchor(q, r, terrain) {
  const { x, z } = cellPosition3d(q, r);
  return { x, y: topHeight(terrain), z };
}

// 2D world px <-> 3D hex units.
export function worldToHexUnits(point, hexSize) {
  return { x: point.x / hexSize, z: point.y / hexSize };
}

export function hexUnitsToWorld(point, hexSize) {
  return { x: point.x * hexSize, y: point.z * hexSize };
}

export { HEX_DIRS };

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

// Every edge of an owned hex whose neighbour has another owner (or none).
export function borderEdges(cells, mapByKey) {
  const out = [];
  for (const cell of cells || []) {
    if (cell.owner !== 'human' && cell.owner !== 'bot') continue;
    EDGE_DIRS.forEach(([dq, dr], edge) => {
      const other = mapByKey[key(cell.q + dq, cell.r + dr)];
      if (!other || other.owner !== cell.owner) out.push({ q: cell.q, r: cell.r, edge, owner: cell.owner });
    });
  }
  return out;
}

// Quad of a border ribbon: a strip `width` wide, inset `inset` from the
// hex side, in hex units. Returns four {x, z} points (outer a, outer
// b, inner b, inner a).
export function borderQuad(q, r, edge, { inset = 0.08, width = 0.08 } = {}) {
  const { x, z } = cellPosition3d(q, r);
  const outer = 1 - inset / HEX_INRADIUS;
  const inner = outer - width / HEX_INRADIUS;
  const a0 = hexCorner(x, z, edge, outer);
  const b0 = hexCorner(x, z, (edge + 1) % 6, outer);
  const b1 = hexCorner(x, z, (edge + 1) % 6, inner);
  const a1 = hexCorner(x, z, edge, inner);
  return [a0, b0, b1, a1];
}

// Small deterministic integer hash of (q, r, salt) in [0, 1).
export function cellHash(q, r, salt = 0) {
  let h = (q * 374761393 + r * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const PROP_MAX_OFFSET = 0.6 * HEX_INRADIUS;

// Props per cell, deterministic from (q, r). Offsets are relative to the cell
// centre and stay inside 0.6 of the inradius, away from the centre where
// units stand (min 0.3).
export function propsFor(cell) {
  const { q, r } = cell;
  const parts = [];
  const place = (salt, minR = 0.3, maxR = PROP_MAX_OFFSET) => {
    const angle = cellHash(q, r, salt) * Math.PI * 2;
    const dist = minR + cellHash(q, r, salt + 1) * (maxR - minR);
    return { dx: Math.cos(angle) * dist, dz: Math.sin(angle) * dist };
  };
  if (cell.terrain === 'forest') {
    const base = cellHash(q, r, 3) * Math.PI * 2;
    for (let i = 0; i < 3; i++) {
      const angle = base + (i * Math.PI * 2) / 3;
      const dist = 0.32 + cellHash(q, r, 10 + i) * (PROP_MAX_OFFSET - 0.32);
      parts.push({
        part: 'tree',
        dx: Math.cos(angle) * dist,
        dz: Math.sin(angle) * dist,
        scale: 0.85 + cellHash(q, r, 20 + i) * 0.3,
        yaw: cellHash(q, r, 30 + i) * Math.PI * 2,
      });
    }
  } else if (cell.terrain === 'hill') {
    const p = place(40, 0.3, 0.42);
    parts.push({ part: 'rock', ...p, scale: 0.9 + cellHash(q, r, 42) * 0.25, yaw: cellHash(q, r, 43) * Math.PI * 2 });
  } else if (cell.terrain === 'desert') {
    const count = cellHash(q, r, 50) < 0.5 ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const p = place(52 + i * 3);
      parts.push({ part: 'dune', ...p, scale: 0.8 + cellHash(q, r, 60 + i) * 0.4, yaw: cellHash(q, r, 61 + i) * Math.PI * 2 });
    }
    const pebble = place(70, 0.3, 0.45);
    parts.push({ part: 'pebble', ...pebble, scale: 1, yaw: cellHash(q, r, 72) * Math.PI * 2 });
  }
  return parts;
}

// Where a GLB prop patch (a few trees, a rock group: one per hex) stands.
// `radius` is how far the fitted patch reaches from its centre at scale 1.
// `occupant` is what stands on the hex: null, 'city', or a unit
// { facing } (its yaw in radians, three.js rotation.y: it faces
// (sin yaw, cos yaw) in x, z).
// - Nothing: near the centre at full size (smaller only if it would cross
//   the hex edge).
// - A unit: shrunk and pushed into one of the three back corners (north-west,
//   north, north-east: behind the unit from the default camera), the one
//   farthest from where the unit faces, so the patch never cuts into it.
// - A city: null, the city covers the hex.
// Returns { dx, dz, scale, yaw } relative to the hex centre.
export const UNIT_CLEARANCE = 0.46;
export const PROP_EDGE_GAP = 0.03;
export const BACK_CORNERS_DEG = Object.freeze([210, 270, 330]);

export function glbPropPlacement(cell, radius, occupant = null) {
  if (occupant === 'city') return null;
  const { q, r } = cell;
  const yaw = cellHash(q, r, 43) * Math.PI * 2;
  const reach = Math.max(1e-6, Number(radius) || 0);
  const inner = HEX_INRADIUS - PROP_EDGE_GAP;
  if (!occupant) {
    const scale = Math.min(1, inner / reach) * (0.9 + cellHash(q, r, 42) * 0.1);
    const room = Math.max(0, inner - reach * scale);
    const angle = cellHash(q, r, 40) * Math.PI * 2;
    const dist = Math.min(0.06, room) * cellHash(q, r, 41);
    return { dx: Math.cos(angle) * dist, dz: Math.sin(angle) * dist, scale, yaw };
  }
  let corner = BACK_CORNERS_DEG[Math.floor(cellHash(q, r, 44) * BACK_CORNERS_DEG.length)];
  if (Number.isFinite(occupant.facing)) {
    const fx = Math.sin(occupant.facing);
    const fz = Math.cos(occupant.facing);
    let best = Infinity;
    for (const deg of BACK_CORNERS_DEG) {
      const a = (deg * Math.PI) / 180;
      const dot = Math.cos(a) * fx + Math.sin(a) * fz;
      if (dot < best - 1e-9) {
        best = dot;
        corner = deg;
      }
    }
  }
  // Along a corner direction the two nearest edges are 30 degrees off, so a
  // patch reaching p at distance d stays inside when d cos 30 + p <= inner,
  // and clears the unit when d - p >= UNIT_CLEARANCE.
  const cos30 = HEX_INRADIUS;
  const fitReach = Math.max(0, (inner - UNIT_CLEARANCE * cos30) / (1 + cos30));
  const scale = Math.min(1, fitReach / reach);
  const dist = UNIT_CLEARANCE + reach * scale;
  const a = (corner * Math.PI) / 180;
  return { dx: Math.cos(a) * dist, dz: Math.sin(a) * dist, scale, yaw };
}

// Where a unit stands. A unit on a city hex is offset toward the south-east
// so the unit and the city both stay visible.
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

export const UNIT_ON_CITY_OFFSET = 0.35;

export function unitAnchor(q, r, terrain, { onCity = false } = {}) {
  const { x, z } = cellPosition3d(q, r);
  const y = topHeight(terrain);
  if (!onCity) return { x, y, z };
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

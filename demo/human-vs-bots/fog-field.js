// The look of the unexplored area, shared by the 3D and the 2D view. Pure:
// no DOM, no Three.js, no random numbers, no clock.
//
// Nothing of an unknown hex is ever drawn. What the player sees there is one
// even sheet, and this module says where it lies: a small grid over the map
// with, per point, how much the sheet covers it. The cover is full over every
// unknown hex and ends inside the rim of the known ones, where the sheet is cut.

import { key } from './hex.js';
import { EDGE_DIRS, HEX_INRADIUS, SQRT3 } from './scene-layout.js';

// Paper nobody has drawn on yet, in two tones the sheet wanders between. It
// runs on past the edge of the map, so the view has one look for everything
// unknown.
export const FOG_SHEET = '#cbd9dc';
export const FOG_SHEET_DEEP = '#bfcdd0';
// The broad wash is turned a little so the noise grid never lines up with the
// screen: by a whole step (3, 2) of the square, FOG_TILE hex radii wide, that the
// sheet repeats in.
export const FOG_TILE = 400 / 7;
export const FOG_TONE_AXIS = Object.freeze([3 / FOG_TILE, 2 / FOG_TILE]);
// The gouge went over it here and there. On the 2D tile: how many cuts, how long
// and wide (hex radii), which way they run and how much darker they are.
const CUTS = 420;
const CUT_LONG = 2.1;
const CUT_WIDE = 0.1;
const CUT_LEAN = [Math.cos(0.436), Math.sin(0.436)];
const CUT_DARK = 0.8;
// How rough the edge is, and how much cover makes the sheet: it is a paper cut
// out by hand, there or not there.
export const FOG_ROUGH_SCALE = 0.31;
export const FOG_ROUGH = 3.2;
export const FOG_CUT = 0.46;
export const FOG_NOISE_SIZE = 128;
// How far the sheet reaches into a known hex (hex radii): well short of the
// centre, where units, cities and markers stand.
export const FOG_RIM = 0.5;
// Sheet around the map in the grid, past its outermost hexes.
const FIELD_PAD = 0.5;

// Seen, not in sight, in the 2D view: how much of its colour a tile loses, and the
// wash of paper over it.
export const SEEN_FADE = 0.4;
export const SEEN_WASH = 'rgba(213, 212, 196, 0.55)';

function smooth(lo, hi, v) {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

// Distance from (dx, dz), relative to a hex centre, to that hex (radius 1,
// corner up), negative inside.
export function hexDistance(dx, dz) {
  let a = Math.abs(dz);
  let b = Math.abs(dx);
  const fold = 2 * Math.min(-HEX_INRADIUS * a + 0.5 * b, 0);
  a += fold * HEX_INRADIUS;
  b -= fold * 0.5;
  a -= Math.min(0.5, Math.max(-0.5, a));
  b -= HEX_INRADIUS;
  return Math.hypot(a, b) * Math.sign(b);
}

function centreOf(q, r) {
  return { x: SQRT3 * (q + r / 2), z: 1.5 * r };
}

// cells: [{ q, r }] of the whole map. statusOf(q, r): 'visible', 'seen' or
// 'unknown'. Returns { width, height, minX, minZ, spanX, spanZ, data } with
// four bytes per point: cover, seen (dimmed), 0, 255. Past the map counts as
// unknown, so known land and sea end there with the same soft rim.
// previous: the last field of the same map; its grid is reused and only the
// hexes whose surroundings changed are worked out again.
export function buildFogField(cells, statusOf, { perUnit = 4, previous = null } = {}) {
  const status = new Map();
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { q, r } of cells) {
    status.set(key(q, r), statusOf(q, r));
    const { x, z } = centreOf(q, r);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  if (!status.size) return null;
  minX -= FIELD_PAD + 1;
  minZ -= FIELD_PAD + 1;
  const spanX = maxX + FIELD_PAD + 1 - minX;
  const spanZ = maxZ + FIELD_PAD + 1 - minZ;
  const width = Math.ceil(spanX * perUnit);
  const height = Math.ceil(spanZ * perUnit);
  const same = previous && previous.width === width && previous.height === height
    && previous.minX === minX && previous.minZ === minZ && previous.status.size === status.size;
  const data = same ? previous.data : new Uint8Array(width * height * 4);
  if (!same) for (let o = 0; o < data.length; o += 4) data[o] = data[o + 3] = 255;

  const statusAt = (q, r) => status.get(key(q, r)) || 'unknown';
  const before = (q, r) => (same && previous.status.get(key(q, r))) || 'unknown';
  const changed = (q, r) => statusAt(q, r) !== before(q, r);
  const stepX = spanX / width;
  const stepZ = spanZ / height;
  for (const { q, r } of cells) {
    if (!changed(q, r) && !EDGE_DIRS.some(([dq, dr]) => changed(q + dq, r + dr))) continue;
    const here = statusAt(q, r);
    const { x: cx, z: cz } = centreOf(q, r);
    const dim = here === 'seen' ? 255 : 0;
    // Centres of the unknown neighbours of a known hex.
    const rim = here === 'unknown' ? [] : EDGE_DIRS.filter(([dq, dr]) => statusAt(q + dq, r + dr) === 'unknown').map(([dq, dr]) => centreOf(q + dq, r + dr));
    // The rows of the hex, each from its left side to its right one.
    const last = Math.ceil((cz + 1 - minZ) / stepZ - 0.5);
    for (let j = Math.ceil((cz - 1 - minZ) / stepZ - 0.5); j < last; j++) {
      const z = minZ + (j + 0.5) * stepZ;
      const half = Math.min(HEX_INRADIUS, (1 - Math.abs(z - cz)) * SQRT3);
      const end = Math.ceil((cx + half - minX) / stepX - 0.5);
      for (let i = Math.ceil((cx - half - minX) / stepX - 0.5); i < end; i++) {
        let cover = here === 'unknown' ? 1 : 0;
        if (rim.length) {
          const x = minX + (i + 0.5) * stepX;
          let gap = Infinity;
          for (const c of rim) gap = Math.min(gap, hexDistance(x - c.x, z - c.z));
          cover = 1 - smooth(0, FOG_RIM, gap);
        }
        const o = (j * width + i) * 4;
        data[o] = Math.round(cover * 255);
        data[o + 1] = dim;
      }
    }
  }
  return { width, height, minX, minZ, spanX, spanZ, data, status };
}

// Seamless soft noise, size x size values in 0 to 1, the same every time.
// Not rounded to bytes: the cut edge would show the steps.
export function fogNoise(size = FOG_NOISE_SIZE) {
  const lattice = (x, y, salt) => {
    let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(size * size);
  const octaves = [[4, 0.55], [8, 0.28], [16, 0.17]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [cells, weight] of octaves) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = smooth(0, 1, fx - x0);
        const ty = smooth(0, 1, fy - y0);
        const at = (a, b) => lattice(a % cells, b % cells, cells);
        const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
        const low = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
        v += (top * (1 - ty) + low * ty) * weight;
      }
      out[y * size + x] = v;
    }
  }
  return out;
}

// The rest is the 2D view's version of what the 3D shader does per pixel.

// Reads a repeating noise tile at (u, v) in tiles, blending the four nearest.
function sampleNoise(noise, size, u, v) {
  const x = (u - Math.floor(u)) * size;
  const y = (v - Math.floor(v)) * size;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const at = (a, b) => noise[(b % size) * size + (a % size)];
  const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
  const low = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
  return top * (1 - ty) + low * ty;
}

function rgbOf(color) {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Final cover (0 to 1) of each field point, with the rough edge, as the alpha
// of an RGBA picture the size of the field.
export function fogCoverPixels(field, noise) {
  const { width, height, minX, minZ, spanX, spanZ, data } = field;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let j = 0, o = 0; j < height; j++) {
    const z = minZ + ((j + 0.5) / height) * spanZ;
    for (let i = 0; i < width; i++, o += 4) {
      if (!data[o]) continue;
      if (data[o] === 255) {
        out[o + 3] = 255;
        continue;
      }
      const x = minX + ((i + 0.5) / width) * spanX;
      const c = data[o] / 255;
      const rough = sampleNoise(noise, FOG_NOISE_SIZE, x * FOG_ROUGH_SCALE, z * FOG_ROUGH_SCALE) - 0.5;
      out[o + 3] = Math.round(255 * smooth(FOG_CUT - 0.09, FOG_CUT + 0.09, c + rough * FOG_ROUGH * c * (1 - c)));
    }
  }
  return out;
}

// How much of a cut lies on each point of the tile, 0 to 1. A cut goes in wide and
// leaves in a point, and one that runs off a side comes in at the other.
function cutsOf(size, perUnit) {
  const out = new Float32Array(size * size);
  const chance = n => {
    const h = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
    return ((Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0) % 65536) / 65536;
  };
  const [cos, sin] = CUT_LEAN;
  for (let n = 1; n <= CUTS; n++) {
    const [x0, y0] = [chance(n * 7919) * size, chance(n * 104729) * size];
    const long = CUT_LONG * (0.5 + 0.7 * chance(n * 1299709)) * perUnit;
    const reach = Math.ceil(long);
    for (let y = -reach; y <= reach; y++) {
      for (let x = -2; x <= reach; x++) {
        const t = (x * cos + y * sin) / long;
        if (t <= 0 || t >= 1) continue;
        const half = CUT_WIDE * perUnit * Math.min(t / 0.2, (1 - t) / 0.8);
        const cover = Math.min(1, Math.max(0, half - Math.abs(y * cos - x * sin) + 0.5));
        if (cover <= 0) continue;
        const at = ((Math.floor(y0 + y) % size + size) % size) * size + (Math.floor(x0 + x) % size + size) % size;
        out[at] = Math.max(out[at], cover);
      }
    }
  }
  return out;
}

// One tile of the sheet, opaque: { size, data }, FOG_TILE hex radii wide. It
// repeats without a seam and depends on nothing in the match.
export function fogSheetTile(noise, perUnit = 14) {
  const size = Math.round(FOG_TILE * perUnit);
  const step = FOG_TILE / size;
  const out = new Uint8ClampedArray(size * size * 4);
  const sheet = rgbOf(FOG_SHEET);
  const deep = rgbOf(FOG_SHEET_DEEP);
  const [cos, sin] = FOG_TONE_AXIS;
  const cut = cutsOf(size, perUnit);
  for (let j = 0, o = 0; j < size; j++) {
    const z = (j + 0.5) * step;
    for (let i = 0; i < size; i++, o += 4) {
      const x = (i + 0.5) * step;
      const tone = smooth(0.25, 0.75, sampleNoise(noise, FOG_NOISE_SIZE, x * cos - z * sin, x * sin + z * cos));
      const dark = 1 - cut[j * size + i] * (1 - CUT_DARK);
      for (let c = 0; c < 3; c++) out[o + c] = Math.round((deep[c] + (sheet[c] - deep[c]) * tone) * dark);
      out[o + 3] = 255;
    }
  }
  return { size, data: out };
}

// The look of the unexplored area, shared by the 3D and the 2D view. Pure:
// no DOM, no Three.js, no random numbers, no clock.
//
// Nothing of an unknown hex is ever drawn. What the player sees there is one
// even sheet, and this module says where it lies: a small grid over the map
// with, per point, how much the sheet covers it. The cover is full over every
// unknown hex and fades out inside the rim of the known ones, so the edge is
// soft and no terrain shows through it.

import { hexesInRadius, key } from './hex.js';
import { EDGE_DIRS, HEX_INRADIUS, hexAtPoint, SQRT3 } from './scene-layout.js';

// Two tones the sheet wanders between, and the sea beyond the chart.
export const FOG_SHEET = '#4a3d2b';
export const FOG_SHEET_DEEP = '#3b3022';
export const FOG_BEYOND = '#1b2027';
// Shape of the sheet, in noise tiles per hex radius. The broad wash is turned
// a little so the noise grid never lines up with the screen, and faint
// contour lines run over it, as on a survey nobody has filled in.
export const FOG_TONE_SCALE = 0.055;
export const FOG_TONE_TURN = 0.6;
export const FOG_LINE_SCALE = 0.035;
export const FOG_LINE_OFFSET = 0.37;
export const FOG_LINE_LEVELS = 11;
export const FOG_LINE_LIGHT = 0.28;
// How rough the edge is, and where the cover starts and is complete.
export const FOG_ROUGH_SCALE = 0.31;
export const FOG_ROUGH = 3.2;
export const FOG_EDGE = Object.freeze([0.12, 0.8]);
export const FOG_NOISE_SIZE = 128;
// How far the sheet reaches into a known hex (hex radii): well short of the
// centre, where units, cities and markers stand.
export const FOG_RIM = 0.5;
// Open water beyond the map edge fades to the sheet over this distance.
export const FOG_OFFSHORE = 0.95;
const FIELD_PAD = 1.5;

// Seen, not in sight: light kept (linear), colour lost, and the cool grey it
// fades to.
export const SEEN_LIGHT = 0.34;
export const SEEN_FADE = 0.4;
export const SEEN_GREY = Object.freeze([0.92, 1, 1.12]);
// The same look as one flat wash over the 2D tiles.
export const SEEN_WASH = 'rgba(24, 30, 40, 0.52)';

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
// four bytes per point: cover, seen (dimmed), beyond the map, 255.
export function buildFogField(cells, statusOf, { perUnit = 4 } = {}) {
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
  const [left, right, top, bottom] = [minX, maxX, minZ, maxZ];
  minX -= FIELD_PAD + 1;
  minZ -= FIELD_PAD + 1;
  const spanX = maxX + FIELD_PAD + 1 - minX;
  const spanZ = maxZ + FIELD_PAD + 1 - minZ;
  const width = Math.ceil(spanX * perUnit);
  const height = Math.ceil(spanZ * perUnit);
  const data = new Uint8Array(width * height * 4);

  // Centres of the unknown neighbours of a known hex.
  const rims = new Map();
  const rimOf = (q, r) => {
    const k = key(q, r);
    if (!rims.has(k)) rims.set(k, EDGE_DIRS.filter(([dq, dr]) => status.get(key(q + dq, r + dr)) === 'unknown').map(([dq, dr]) => centreOf(q + dq, r + dr)));
    return rims.get(k);
  };

  let hex = { q: NaN, r: NaN };
  let here;
  for (let j = 0, o = 0; j < height; j++) {
    const z = minZ + ((j + 0.5) / height) * spanZ;
    for (let i = 0; i < width; i++, o += 4) {
      const x = minX + ((i + 0.5) / width) * spanX;
      const at = hexAtPoint(x, z);
      if (at.q !== hex.q || at.r !== hex.r) {
        hex = at;
        here = status.get(key(at.q, at.r));
      }
      let cover = 1;
      let dim = here === 'seen';
      // A straight, soft line at the edge of the map, not its zigzag of hexes.
      const beyond = smooth(0.2, 1.7, Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - z, 0, z - bottom)));
      if (here && here !== 'unknown') {
        let gap = Infinity;
        for (const c of rimOf(at.q, at.r)) gap = Math.min(gap, hexDistance(x - c.x, z - c.z));
        cover = 1 - smooth(0, FOG_RIM, gap);
      } else if (!here) {
        let known = Infinity;
        let unknown = Infinity;
        for (const near of hexesInRadius(at.q, at.r, 1)) {
          const s = status.get(key(near.q, near.r));
          if (!s) continue;
          const c = centreOf(near.q, near.r);
          const d = hexDistance(x - c.x, z - c.z);
          if (s === 'unknown') unknown = Math.min(unknown, d);
          else if (d < known) {
            known = d;
            dim = s === 'seen';
          }
        }
        cover = Math.max(smooth(0.1, FOG_OFFSHORE, known), 1 - smooth(0, FOG_RIM, unknown));
      }
      data[o] = Math.round(cover * 255);
      data[o + 1] = dim ? 255 : 0;
      data[o + 2] = Math.round(beyond * 255);
      data[o + 3] = 255;
    }
  }
  return { width, height, minX, minZ, spanX, spanZ, data };
}

// Seamless soft noise, size x size values in 0 to 255, the same every time.
export function fogNoise(size = FOG_NOISE_SIZE) {
  const lattice = (x, y, salt) => {
    let h = (x * 374761393 + y * 668265263 + salt * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const out = new Uint8Array(size * size);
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
      out[y * size + x] = Math.round(v * 255);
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
  return (top * (1 - ty) + low * ty) / 255;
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
      const x = minX + ((i + 0.5) / width) * spanX;
      const c = data[o] / 255;
      const rough = c > 0 && c < 1 ? sampleNoise(noise, FOG_NOISE_SIZE, x * FOG_ROUGH_SCALE, z * FOG_ROUGH_SCALE) - 0.5 : 0;
      out[o + 3] = Math.round(255 * smooth(FOG_EDGE[0], FOG_EDGE[1], c + rough * FOG_ROUGH * c * (1 - c)));
    }
  }
  return out;
}

// The sheet itself over the area of the field, opaque: { width, height, data }.
// It depends on the map's outline only, never on what is known.
export function fogSheetPixels(field, noise, perUnit = 12) {
  const width = Math.ceil(field.spanX * perUnit);
  const height = Math.ceil(field.spanZ * perUnit);
  const out = new Uint8ClampedArray(width * height * 4);
  const sheet = rgbOf(FOG_SHEET);
  const deep = rgbOf(FOG_SHEET_DEEP);
  const sea = rgbOf(FOG_BEYOND);
  const cos = Math.cos(FOG_TONE_TURN) * FOG_TONE_SCALE;
  const sin = Math.sin(FOG_TONE_TURN) * FOG_TONE_SCALE;
  // The shader works in linear light: the same line is about 0.45 as strong
  // on screen values.
  const level = (x, z) => sampleNoise(noise, FOG_NOISE_SIZE, x * FOG_LINE_SCALE + FOG_LINE_OFFSET, z * FOG_LINE_SCALE + FOG_LINE_OFFSET) * FOG_LINE_LEVELS;
  const step = 1 / perUnit;
  for (let j = 0, o = 0; j < height; j++) {
    const z = field.minZ + (j + 0.5) * step;
    const fj = Math.min(field.height - 1, Math.floor(((j + 0.5) / height) * field.height));
    for (let i = 0; i < width; i++, o += 4) {
      const x = field.minX + (i + 0.5) * step;
      const fi = Math.min(field.width - 1, Math.floor(((i + 0.5) / width) * field.width));
      const beyond = field.data[(fj * field.width + fi) * 4 + 2] / 255;
      const tone = smooth(0.25, 0.75, sampleNoise(noise, FOG_NOISE_SIZE, x * cos - z * sin, x * sin + z * cos));
      const l = level(x, z);
      const slope = Math.max(1e-4, Math.abs(level(x + step, z) - l) + Math.abs(level(x, z + step) - l));
      const line = 1 - smooth(0, 1.2, Math.abs(l - Math.floor(l) - 0.5) / slope);
      for (let c = 0; c < 3; c++) {
        const land = (deep[c] + (sheet[c] - deep[c]) * tone) * (1 + line * FOG_LINE_LIGHT * 0.45);
        out[o + c] = Math.round(land + (sea[c] - land) * beyond);
      }
      out[o + 3] = 255;
    }
  }
  return { width, height, data: out };
}

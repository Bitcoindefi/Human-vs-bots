// Seeded island generator. Pure: the same seed and size always give the
// same map; nothing here reads the clock or an unseeded random source.
//
// The board is a rectangle of pointy-top hexes in axial coordinates: row r
// holds cols hexes starting at q = -floor(r / 2), so the island reads as a
// rectangle on screen. A one-hex ocean ring always surrounds it.

import { createSeededRng } from './rng.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';

export const MAP_SIZES = Object.freeze({
  small: Object.freeze({ cols: 18, rows: 13, label: 'Small (18 x 13)' }),
  standard: Object.freeze({ cols: 26, rows: 18, label: 'Standard (26 x 18)' }),
  large: Object.freeze({ cols: 32, rows: 20, label: 'Large (32 x 20)' }),
});
export const DEFAULT_MAP_SIZE = 'standard';
export const TERRAINS = Object.freeze(['plains', 'forest', 'hill', 'desert', 'water']);
export const CAPITAL_MIN_DISTANCE = 8;
export const MAX_ATTEMPTS = 8;
// Seeds after the first one tried before giving up (never hit in practice).
const MAX_SEED_STEPS = 64;

export function normalizeMapSize(value) {
  return Object.hasOwn(MAP_SIZES, value) ? value : DEFAULT_MAP_SIZE;
}

// A seed is an unsigned 32-bit integer. Digits are read as a number; any
// other text is hashed (FNV-1a), so "red island" is a valid seed too.
// Blank or missing gives null: the caller picks a random one.
export function normalizeSeed(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(BigInt(text) % 4294967296n);
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function columnOf(q, r) {
  return q + Math.floor(r / 2);
}

// Smooth value noise: a coarse lattice of seeded values, bilinearly blended.
function valueNoise(rng, cols, rows, cell) {
  const w = Math.ceil(cols / cell) + 2;
  const h = Math.ceil(rows / cell) + 2;
  const lattice = Array.from({ length: w * h }, () => rng());
  const at = (x, y) => lattice[y * w + x];
  const smooth = t => t * t * (3 - 2 * t);
  return (c, r) => {
    const fx = c / cell;
    const fy = r / cell;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = smooth(fx - x0);
    const ty = smooth(fy - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return top + (bottom - top) * ty;
  };
}

function shapeIsland(rng, cols, rows) {
  const coarse = valueNoise(rng, cols, rows, 5);
  const fine = valueNoise(rng, cols, rows, 2.5);
  const wet = valueNoise(rng, cols, rows, 4);
  const rough = valueNoise(rng, cols, rows, 3);
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const q = c - Math.floor(r / 2);
      const ring = c === 0 || c === cols - 1 || r === 0 || r === rows - 1;
      const nx = (c - cx) / (cx - 0.6);
      const ny = (r - cy) / (cy - 0.6);
      const radial = Math.sqrt(nx * nx + ny * ny);
      const height = 1.05 - radial * 1.1 + (coarse(c, r) - 0.5) * 0.7 + (fine(c, r) - 0.5) * 0.25;
      let terrain;
      if (ring || height < 0.12) terrain = 'water';
      else if (height > 0.5 && rough(c, r) > 0.6) terrain = 'hill';
      else if (wet(c, r) < 0.3) terrain = 'desert';
      else if (wet(c, r) > 0.58) terrain = 'forest';
      else terrain = 'plains';
      cells.push({ q, r, terrain });
    }
  }
  return cells;
}

function indexCells(cells) {
  const byKey = {};
  for (const cell of cells) byKey[key(cell.q, cell.r)] = cell;
  return byKey;
}

const isLand = cell => !!cell && cell.terrain !== 'water';

function landNeighbours(byKey, q, r) {
  return HEX_DIRS.filter(([dq, dr]) => isLand(byKey[key(q + dq, r + dr)])).length;
}

// Shortest walk over land between two hexes, or -1 when there is none.
export function landPathLength(byKey, from, to) {
  const start = key(from.q, from.r);
  const goal = key(to.q, to.r);
  if (!isLand(byKey[start]) || !isLand(byKey[goal])) return -1;
  const dist = new Map([[start, 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const { q, r } = queue[i];
    const d = dist.get(key(q, r));
    if (key(q, r) === goal) return d;
    for (const [dq, dr] of HEX_DIRS) {
      const next = { q: q + dq, r: r + dr };
      const k = key(next.q, next.r);
      if (dist.has(k) || !isLand(byKey[k])) continue;
      dist.set(k, d + 1);
      queue.push(next);
    }
  }
  return -1;
}

// Capital site for one side: land in its third of the map with room to grow
// (plains preferred, at least 4 land neighbours), nearest to its anchor.
function pickCapital(cells, byKey, cols, rows, side) {
  const anchorCol = side === 'human' ? cols * 0.17 : cols * 0.83;
  const anchorRow = (rows - 1) / 2;
  const inBand = c => (side === 'human' ? columnOf(c.q, c.r) < cols * 0.4 : columnOf(c.q, c.r) > cols * 0.6);
  const score = c => {
    const dc = columnOf(c.q, c.r) - anchorCol;
    const dr = c.r - anchorRow;
    return Math.hypot(dc, dr) - (c.terrain === 'plains' ? 1.5 : 0) - landNeighbours(byKey, c.q, c.r) * 0.3;
  };
  const options = cells
    .filter(c => isLand(c) && inBand(c) && landNeighbours(byKey, c.q, c.r) >= 4)
    .sort((a, b) => score(a) - score(b) || a.r - b.r || a.q - b.q);
  return options[0] || null;
}

// Why a generated map is not playable, or null when it is.
export function mapProblem(map) {
  const byKey = indexCells(map.cells);
  for (const cell of map.cells) {
    if (!TERRAINS.includes(cell.terrain)) return 'terrain';
    const col = columnOf(cell.q, cell.r);
    const ring = col === 0 || col === map.cols - 1 || cell.r === 0 || cell.r === map.rows - 1;
    if (ring && cell.terrain !== 'water') return 'ring';
  }
  const { human, bot } = map.capitals || {};
  if (!human || !bot) return 'capital';
  if (hexDistance(human.q, human.r, bot.q, bot.r) < CAPITAL_MIN_DISTANCE) return 'distance';
  if (landPathLength(byKey, human, bot) < 0) return 'path';
  return null;
}

function attempt(seed, size, tryIndex) {
  const { cols, rows } = MAP_SIZES[size];
  const rng = createSeededRng(`${seed}:${size}:${tryIndex}`);
  const cells = shapeIsland(rng, cols, rows);
  const byKey = indexCells(cells);
  const human = pickCapital(cells, byKey, cols, rows, 'human');
  const bot = pickCapital(cells, byKey, cols, rows, 'bot');
  const capitals = {
    human: human ? { q: human.q, r: human.r } : null,
    bot: bot ? { q: bot.q, r: bot.r } : null,
  };
  return { cols, rows, cells, capitals };
}

// generate(seed, size) -> { seed, usedSeed, size, cols, rows, cells, capitals, attempts }
// Up to MAX_ATTEMPTS tries per seed; a seed that never validates falls back
// to seed + 1 (usedSeed says which seed actually built the map).
export function generate(seed, size = DEFAULT_MAP_SIZE) {
  const requested = normalizeSeed(seed) ?? 0;
  const sizeId = normalizeMapSize(size);
  let attempts = 0;
  for (let step = 0; step <= MAX_SEED_STEPS; step++) {
    const usedSeed = (requested + step) >>> 0;
    for (let tryIndex = 0; tryIndex < MAX_ATTEMPTS; tryIndex++) {
      attempts += 1;
      const map = attempt(usedSeed, sizeId, tryIndex);
      if (!mapProblem(map)) return { seed: requested, usedSeed, size: sizeId, attempts, ...map };
    }
  }
  throw new Error(`mapgen: no playable ${sizeId} map near seed ${requested}`);
}

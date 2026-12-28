// What stands on the land by itself: trees, rocks, cacti and scrub, hex by hex,
// for the 3D board and for the flat map. Pure: no DOM, no Three.js, no random
// numbers, no clock, and no effect on any rule.
//
// Each terrain has six arrangements, two for each third of the board. Along
// every side of a hex q - r changes by one or two, so neighbours are never of
// the same third: they never share an arrangement, and their largest pieces
// differ in shape or are turned at least 40 degrees apart.
//
// The desert is mostly sand: what grows and what stands keeps together, two of
// every five hexes have next to nothing, and here and there one thing is worth
// remembering the place by (LANDMARKS).
//
// Pieces step back for what matters more: a unit, a resource marker, a road, a
// river, the beach. A city, a camp, a farm or a mine takes the whole hex.

import { cellHash, EDGE_DIRS, HEX_INRADIUS } from './scene-layout.js';

const DEG = Math.PI / 180;

// Size 1 of each shape in hex radii: how far it reaches across the ground, and
// how tall it is.
export const SHAPES = Object.freeze({
  pine: Object.freeze({ reach: 0.15, tall: 0.72 }),
  leafy: Object.freeze({ reach: 0.2, tall: 0.42 }),
  boulder: Object.freeze({ reach: 0.17, tall: 0.15 }),
  shard: Object.freeze({ reach: 0.16, tall: 0.36 }),
  mesa: Object.freeze({ reach: 0.27, tall: 0.3 }),
  cactus: Object.freeze({ reach: 0.13, tall: 0.4 }),
  scrub: Object.freeze({ reach: 0.1, tall: 0.1 }),
  // What a place is known by: only its foot takes room, and look is how far it
  // reaches above that.
  arch: Object.freeze({ reach: 0.1, tall: 0.62, look: 0.42 }),
  oak: Object.freeze({ reach: 0.1, tall: 0.86, look: 0.4 }),
});

// The colours each shape comes in on each terrain.
const PINES = ['#2f7a4a', '#3a8a4e', '#2a6c48', '#468c46'];
export const COATS = Object.freeze({
  forest: { pine: PINES, leafy: ['#5f9a3e', '#74a544', '#508a3f'], boulder: ['#8d8c7c', '#7c8070'], scrub: ['#4f8a3a', '#64973f'] },
  plains: { oak: ['#5b983f', '#6da843'], leafy: ['#6da843', '#5b983f'], boulder: ['#a3a08d', '#8f927e'], scrub: ['#5f9c3c', '#7cab45', '#8aa845'] },
  hill: { pine: ['#33744a', '#3f804c', '#2c6647'], boulder: ['#9a9284', '#857d72', '#a59a86'], shard: ['#8f877c', '#7b746c', '#a1978a'], scrub: ['#7d8a4c', '#6b7f45'] },
  desert: { arch: ['#c57a45', '#cf8a50'], mesa: ['#c57a45', '#cf8a50', '#b96c3f'], shard: ['#c9844f', '#b87346', '#d39a62'], boulder: ['#cba06a', '#b98a58', '#d6b27e'], cactus: ['#4f8a4a', '#5f9450', '#457d4a'], scrub: ['#a99b52', '#94924c', '#b8a35c'] },
});

// The arrangements: [shape, way from the centre in degrees (90 is south, toward
// the default camera), distance, size, width]. The first piece is the main one,
// the largest. Woods and deserts turn as a whole; on high ground the pieces keep
// to the foot of the mountain, which stands at the back.
const WOODS = [
  // Pines, close together.
  [['pine', 250, 0.13, 1.42], ['pine', 15, 0.33, 1.0], ['pine', 135, 0.36, 0.86], ['pine', 55, 0.66, 0.92], ['pine', 172, 0.66, 1.06], ['pine', 232, 0.6, 0.8], ['pine', 296, 0.64, 1.1], ['pine', 345, 0.68, 0.76], ['scrub', 200, 0.42, 1], ['pine', 118, 0.44, 0.74], ['pine', 205, 0.4, 0.7]],
  // Broad trees with a few pines.
  [['leafy', 80, 0.14, 1.4], ['leafy', 210, 0.42, 0.9], ['pine', 320, 0.4, 0.92], ['leafy', 30, 0.64, 0.82], ['pine', 120, 0.64, 0.85], ['pine', 255, 0.66, 1.02], ['scrub', 290, 0.68, 1.1], ['pine', 355, 0.68, 0.7], ['leafy', 150, 0.4, 0.7], ['pine', 205, 0.72, 0.8]],
  // Wide old pines around a clearing with a rock.
  [['pine', 180, 0.24, 1.3, 1.45], ['pine', 262, 0.58, 1.0, 1.4], ['pine', 40, 0.6, 0.94, 1.45], ['boulder', 350, 0.36, 0.9], ['pine', 310, 0.68, 0.8, 1.35], ['scrub', 90, 0.5, 1], ['scrub', 8, 0.68, 1.2], ['pine', 215, 0.62, 0.84, 1.4], ['leafy', 165, 0.6, 0.66], ['pine', 65, 0.72, 0.66, 1.3]],
  // A dark grove, thinner on one side.
  [['pine', 60, 0.16, 1.36, 0.9], ['pine', 160, 0.32, 1.02, 0.9], ['pine', 285, 0.36, 1.08], ['pine', 225, 0.62, 0.94], ['pine', 262, 0.72, 0.72], ['pine', 320, 0.68, 0.9], ['boulder', 85, 0.62, 0.7], ['scrub', 30, 0.6, 1.15], ['pine', 205, 0.38, 0.76, 0.9], ['pine', 345, 0.42, 0.7]],
  // A leafy wood.
  [['leafy', 300, 0.18, 1.5], ['leafy', 100, 0.38, 1.02], ['leafy', 190, 0.5, 0.86], ['pine', 40, 0.52, 0.8], ['leafy', 245, 0.7, 0.78], ['pine', 335, 0.68, 0.94], ['pine', 140, 0.7, 0.72], ['leafy', 5, 0.42, 0.74], ['leafy', 110, 0.68, 0.7], ['scrub', 215, 0.7, 1.1]],
  // Three tall wide pines and their young.
  [['pine', 20, 0.22, 1.4, 1.3], ['pine', 145, 0.36, 1.14, 1.35], ['pine', 265, 0.4, 1.0, 1.4], ['pine', 205, 0.66, 0.7], ['pine', 320, 0.68, 0.76], ['leafy', 50, 0.7, 0.62], ['scrub', 175, 0.62, 1], ['pine', 65, 0.44, 0.72], ['pine', 205, 0.4, 0.78], ['pine', 290, 0.66, 0.9, 1.2]],
];

const DESERTS = [
  // A layered rock and what has come off it.
  [['mesa', 230, 0.12, 1.5], ['boulder', 62, 0.5, 0.8], ['boulder', 84, 0.62, 0.45], ['scrub', 44, 0.64, 1.1]],
  // Cacti, close together.
  [['cactus', 262, 0.2, 1.6], ['cactus', 300, 0.42, 1.05], ['cactus', 226, 0.44, 0.8], ['scrub', 262, 0.52, 1.2]],
  // Leaning blades of rock.
  [['shard', 300, 0.18, 1.75], ['shard', 326, 0.5, 1.0], ['boulder', 280, 0.56, 0.7]],
  // A wide table and the blocks that were part of it.
  [['mesa', 40, 0.14, 1.25, 1.3], ['boulder', 62, 0.62, 1.05], ['boulder', 34, 0.68, 0.6]],
  // A lone giant and its brush.
  [['cactus', 140, 0.2, 1.8], ['scrub', 118, 0.42, 1.4], ['boulder', 160, 0.48, 0.85]],
  // Needles in a row.
  [['shard', 205, 0.22, 1.55, 0.85], ['shard', 232, 0.5, 1.1, 0.85], ['shard', 182, 0.54, 0.8], ['scrub', 208, 0.62, 1.1]],
];

const HILLS = [
  // Fallen rocks.
  [['boulder', 135, 0.56, 1.5], ['boulder', 100, 0.64, 0.8], ['boulder', 168, 0.66, 0.7], ['scrub', 40, 0.64, 1.1]],
  // Pines on the slope.
  [['pine', 150, 0.6, 1.16], ['pine', 172, 0.7, 0.86], ['pine', 118, 0.68, 0.76], ['pine', 12, 0.66, 0.9], ['boulder', 62, 0.66, 0.6]],
  // Split stones.
  [['shard', 140, 0.6, 1.36], ['shard', 108, 0.66, 0.8], ['boulder', 170, 0.66, 0.62], ['scrub', 55, 0.66, 1.2]],
  // One great block.
  [['boulder', 100, 0.6, 1.66, 1.15], ['scrub', 142, 0.6, 1.2], ['boulder', 164, 0.68, 0.6], ['pine', 14, 0.68, 0.74]],
  // A few trees held together.
  [['pine', 122, 0.62, 1.26, 1.2], ['pine', 146, 0.68, 0.9, 1.2], ['scrub', 96, 0.66, 1.1], ['pine', 168, 0.7, 0.7], ['boulder', 48, 0.66, 0.5]],
  // Shards at both feet.
  [['shard', 158, 0.62, 1.5, 0.85], ['shard', 30, 0.68, 0.86], ['boulder', 120, 0.64, 0.7], ['scrub', 90, 0.68, 1]],
];

// Open land stays open: a little brush, a stone, and now and then a lone tree.
const FIELDS = [
  [['scrub', 200, 0.6, 1.2], ['scrub', 218, 0.7, 0.9]],
  [['boulder', 320, 0.62, 0.56], ['scrub', 300, 0.68, 1.05]],
  [['scrub', 40, 0.66, 1.05], ['scrub', 250, 0.64, 1.3]],
  [['boulder', 150, 0.64, 0.64], ['boulder', 168, 0.7, 0.4], ['scrub', 10, 0.68, 1]],
  [['leafy', 240, 0.64, 0.74]],
  [['scrub', 100, 0.68, 1], ['scrub', 330, 0.62, 1.25], ['boulder', 352, 0.7, 0.42]],
];

// Sand and little more, one for each third of the board.
const CLEARINGS = Object.freeze({
  desert: [
    [['boulder', 200, 0.52, 0.62], ['scrub', 186, 0.64, 1.0]],
    [['scrub', 30, 0.46, 1.35], ['scrub', 48, 0.56, 1.0]],
    [['shard', 120, 0.54, 0.72]],
  ],
});
const CLEAR = 0.4; // the share of hexes that are

// One thing at the back of the hex, whoever stands on it: a stone arch, a tree older
// than the war. Only on one third of the board, so that there are never two together.
const LANDMARKS = Object.freeze({
  desert: [['arch', 272, 0.64, 1], ['boulder', 214, 0.66, 0.6]],
  plains: [['oak', 268, 0.64, 1], ['scrub', 222, 0.66, 1.1]],
});
const LANDMARK_THIRD = 2;
const KNOWN_BY = Object.freeze({ desert: 0.3, plains: 0.2 });

/** Whether a hex has something it is known by. */
export const landmarkAt = (q, r, terrain) => !!LANDMARKS[terrain] && arrangementOf(q, r) % 3 === LANDMARK_THIRD && cellHash(q, r, 305) < KNOWN_BY[terrain];

const ARRANGEMENTS = Object.freeze({ forest: WOODS, desert: DESERTS, hill: HILLS, plains: FIELDS });

// Which arrangement a hex has: 0 to 5.
export function arrangementOf(q, r) {
  const third = (((q - r) % 3) + 3) % 3;
  return third + (cellHash(q, r, 301) < 0.5 ? 0 : 3);
}

// Room kept around a unit (its disc and the ring of a selected one), a
// resource marker, a road and a river.
const UNIT_ROOM = 0.47;
const MARKER_ROOM = 0.2;
const ROAD_ROOM = 0.15;
const RIVER_ROOM = 0.05;
// How far down the board a piece hides the ground behind it, per unit of height
// (the default camera looks 55 degrees down).
const HIDES = 0.7;
const SAND = 0.24;
const RIM = HEX_INRADIUS - 0.06;

const SIDE_WAY = EDGE_DIRS.map((_, i) => ({ x: Math.cos(i * 60 * DEG), z: Math.sin(i * 60 * DEG) }));

function blocked(dx, dz, reach, tall, { unit, marker, road, roads = [], shore, riverAt }) {
  if (unit) {
    if (Math.hypot(dx, dz) - reach < UNIT_ROOM) return true;
    if (dz > 0 && Math.abs(dx) - reach < 0.4 && dz - tall * HIDES < UNIT_ROOM) return true;
  }
  if (marker) {
    const mx = dx - marker.dx;
    const mz = dz - marker.dz;
    if (Math.hypot(mx, mz) - reach < MARKER_ROOM) return true;
    if (mz > 0 && Math.abs(mx) - reach < 0.16 && mz - tall * HIDES < MARKER_ROOM) return true;
  }
  if (shore?.some((sea, i) => sea && HEX_INRADIUS - (dx * SIDE_WAY[i].x + dz * SIDE_WAY[i].z) < SAND + reach * 0.5)) return true;
  if (road) {
    // One without a way out is a short stub.
    if (Math.hypot(dx, dz) - reach * 0.7 < (roads.length ? ROAD_ROOM + 0.02 : 0.38)) return true;
    if (roads.some(i => dx * SIDE_WAY[i].x + dz * SIDE_WAY[i].z > 0 && Math.abs(dx * SIDE_WAY[i].z - dz * SIDE_WAY[i].x) - reach * 0.7 < ROAD_ROOM)) return true;
  }
  return !!riverAt && riverAt(dx, dz) - reach * 0.5 < RIVER_ROOM;
}

// The pieces of one hex, the main one first: [{ shape, dx, dz, yaw, size, wide,
// reach, tall, color, main }], from the hex centre, in hex radii. cell: { q, r,
// terrain }. What is in the way:
//   unit     someone stands on the hex
//   marker   { dx, dz } of a resource marker
//   shore    for each side (EDGE_DIRS), whether the sea is known to be there
//   road, roads  whether there is a road, and the sides it leaves by
//   riverAt  (dx, dz) -> how far the nearest river is
export function dressHex(cell, around = {}) {
  const plans = ARRANGEMENTS[cell.terrain];
  if (!plans) return [];
  const { q, r, terrain } = cell;
  const id = arrangementOf(q, r);
  const known = landmarkAt(q, r, terrain);
  const plan = known ? LANDMARKS[terrain] : CLEARINGS[terrain] && cellHash(q, r, 304) < CLEAR ? CLEARINGS[terrain][id % 3] : plans[id];
  // Every piece of a hex is turned within 40 degrees of its third's way.
  const turn = 120 * (id % 3) + (cellHash(q, r, 302) - 0.5) * 44;
  const flip = cellHash(q, r, 303) < 0.5;
  const out = [];
  plan.forEach(([shape, way, dist, size, wide = 1], i) => {
    const angle = known ? way + (cellHash(q, r, 310 + i) - 0.5) * 16 : terrain === 'hill' ? (flip ? 180 - way : way) + (cellHash(q, r, 310 + i) - 0.5) * 16 : (flip ? -way : way) + turn + (cellHash(q, r, 310 + i) - 0.5) * 22;
    // No two tables alike: from a column to a slab.
    const spread = shape === 'mesa' ? 0.68 + cellHash(q, r, 336 + i) * 0.72 : 1;
    const scale = (size * (0.94 + cellHash(q, r, 330 + i) * 0.12)) / Math.sqrt(spread);
    const broad = wide * spread;
    const reach = SHAPES[shape].reach * scale * broad;
    const tall = SHAPES[shape].tall * scale;
    const far = Math.min(RIM - reach * 0.4, dist * (0.95 + cellHash(q, r, 350 + i) * 0.1));
    // A piece in the way of something looks for room a little further round.
    for (const step of [0, 32, -32, 64, -64]) {
      const a = (angle + step) * DEG;
      const away = step === 0 ? far : Math.max(far, i === 0 && !around.unit ? 0.3 : far);
      const dx = Math.cos(a) * away;
      const dz = Math.sin(a) * away;
      if (blocked(dx, dz, reach, tall, around)) {
        if (i > 0 && step !== 0 && Math.abs(step) > 32) break;
        continue;
      }
      const coats = COATS[terrain][shape] || ['#8a8a80'];
      out.push({ shape, dx, dz, yaw: ((known ? 0 : turn) + (cellHash(q, r, 390 + i) - 0.5) * 36) * DEG, size: scale, wide: broad, reach, tall, color: coats[Math.floor(cellHash(q, r, 370 + i) * coats.length)], main: i === 0 });
      break;
    }
  });
  return out;
}

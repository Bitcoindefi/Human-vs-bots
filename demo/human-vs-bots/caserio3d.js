// Villages, towns and cities in 3D, from their plan (caserio.js): one geometry
// each. People's are built by hand, thatch first and tile later, and the oldest
// houses stay; the machine's are bolted down square to the grid. What a city has
// built is the very same thing its portrait shows (edificios.js). For the board
// (render3d.js) and for the portrait of the city (nucleo.js).

import * as THREE from 'three';

import { LOTS, SQUARE, THREE_QUARTERS, WALL_AT } from './caserio.js';
import { alive, baked, ball, box, cone, gable, merged, piece, ring, tube } from './hecho.js';
import { siteOf } from './edificios.js';

const DEG = Math.PI / 180;
const WINDOW = '#ffb84a'; // what shines through it after dark
const HOT = '#ff3a1c';

const HUMAN = {
  adobe: ['#f0e6cf', '#e4d6b6', '#f3ead4'],
  thatch: ['#e8c766', '#d9b04a', '#e8c766'],
  lime: ['#eee3c8', '#e2d4b2', '#f3ead4'],
  tile: ['#3f86e0', '#3a78cc', '#5a9bea'],
  wood: '#7a5230', dark: '#2a211a', glass: '#4a4238', stone: '#a9a294', pale: '#d8cbae', earth: '#b48f5c', paving: '#c2b594', lane: '#a99a78', gold: '#d9b04a', flag: '#3f86e0',
};
const BOT = {
  body: ['#3a4147', '#2f363b', '#465158'],
  lid: '#d23c2f', red: '#d23c2f', dark: '#23282c', plate: '#a3adb4', lane: '#8b969d', steel: '#a3adb4', flag: '#dc3c3c',
};
// The same buildings, bolted instead of built.
const BOT_SITE = {
  '#d8cbae': '#77828a', '#a9a294': '#5b656d', '#8a5a34': '#4c555c', '#3b6fb5': '#d23c2f', '#2a211a': '#23282c',
  '#d9b04a': '#a3adb4', '#efe6d0': '#8b969d', '#c8452b': '#3a4147', '#4f8a5c': '#d23c2f', '#dcc49a': '#a3adb4', '#ffe28a': '#ff7a5c', '#fff0b8': '#ff7a5c',
};
// A lamp that is on is no brown window: it is dark by day.
const HUMAN_SITE = { '#ffe28a': '#e9c878' };

// ---- Putting things in their place ---------------------------------------------------

const matrix = new THREE.Matrix4();
const turnTo = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

// tall: how much more it grows upward than across.
function placed(parts, { x = 0, y = 0, z = 0, yaw = 0, scale = 1, tall = 1 }) {
  matrix.compose(new THREE.Vector3(x, y, z), turnTo.setFromAxisAngle(UP, yaw), new THREE.Vector3(scale, scale * tall, scale));
  for (const part of parts) part.applyMatrix4(matrix);
  return parts;
}

const lit = (geometry, color, spot, lamp, extra) => alive(piece(geometry, color, spot, extra), { lamp });

const sites = new Map(); // building, side -> its geometry, to be copied
function siteShape(id, side) {
  const name = `${side}:${id}`;
  if (!sites.has(name)) sites.set(name, baked(siteOf(id), { skip: mesh => mesh.name === 'air' || mesh.name === 'beam', recolor: side === 'bot' ? BOT_SITE : HUMAN_SITE, lamp: side === 'bot' ? HOT : WINDOW }));
  return sites.get(name).clone();
}

// ---- Of people --------------------------------------------------------------------------

function hut({ w, d, h, tone }) {
  const wall = HUMAN.adobe[tone];
  return [
    piece(box(w, h, d), wall, [0, h / 2, 0]),
    // Steep, and cut short at the ends: low and square they were crates from above.
    piece(cone(0.5, 0.125, 4), HUMAN.thatch[tone], [0, h + 0.052, 0], { turn: [0, Math.PI / 4, 0], size: [(w + 0.075) * 1.414, 1, (d + 0.09) * 1.414] }),
    piece(ball(0.02, 6, 4), HUMAN.wood, [0, h + 0.112, 0]),
    piece(box(0.036, h * 0.72, 0.012), HUMAN.dark, [w * 0.16, h * 0.36, d / 2]),
    lit(box(0.026, 0.028, 0.012), HUMAN.glass, [-w * 0.24, h * 0.55, d / 2], WINDOW),
  ];
}

function house({ w, d, h, tone }) {
  const floors = Math.max(1, Math.round((h - 0.02) / 0.08));
  const step = h / floors;
  const parts = [
    piece(box(w, h, d), HUMAN.lime[tone], [0, h / 2, 0]),
    piece(gable(w + 0.03, 0.075, d + 0.045), HUMAN.tile[tone], [0, h, 0]),
    piece(box(0.03, 0.075, 0.03), HUMAN.stone, [w * 0.28, h + 0.05, -d * 0.18]),
    piece(box(0.034, Math.min(0.06, h * 0.6), 0.01), HUMAN.dark, [w * 0.05, Math.min(0.06, h * 0.6) / 2, d / 2]),
  ];
  for (let f = 0; f < floors; f++) {
    const y = step * (f + 0.58);
    for (const x of f ? [-0.27, 0, 0.27] : [-0.27, 0.31]) parts.push(lit(box(0.024, 0.032, 0.01), HUMAN.glass, [w * x, y, d / 2], WINDOW), lit(box(0.024, 0.032, 0.01), HUMAN.glass, [w * x, y, -d / 2], WINDOW));
    if (f) parts.push(piece(box(w + 0.012, 0.01, d + 0.012), HUMAN.pale, [0, step * f, 0]));
  }
  return parts;
}

function cloth(color, [x, y, z], long, tall) {
  const flag = new THREE.BoxGeometry(long, tall, 0.007, 6, 1, 1);
  flag.translate(long / 2, 0, 0);
  return alive(piece(flag, color, [x, y, z]), { wave: px => Math.max(0, (px - x) / long) });
}

// In the middle: a well and a mast; a church with its bell; a tower with a clock.
const HEARTS = {
  human: [
    // The hall of whoever came first: its face, white and as high as the roof, looks
    // to the square, with the wood for the winter piled against a side.
    () => {
      const hall = [
        // Tall and shallow: from above, whatever is long is all roof.
        piece(box(0.22, 0.29, 0.18), HUMAN.lime[2], [0, 0.145, 0]),
        piece(gable(0.215, 0.15, 0.285), HUMAN.tile[0], [0, 0.275, -0.012], { turn: [0, Math.PI / 2, 0] }),
        // Few lines on its face: at the size of the board each one is a blot.
        piece(gable(0.235, 0.11, 0.22), HUMAN.lime[0], [0, 0.285, -0.008], { turn: [0, Math.PI / 2, 0] }),
        piece(box(0.085, 0.15, 0.02), HUMAN.dark, [0, 0.075, 0.09]),
        piece(box(0.13, 0.02, 0.06), HUMAN.stone, [0, 0.01, 0.12]),
        lit(tube(0.026, 0.026, 0.02, 9), HUMAN.glass, [0, 0.3, 0.104], WINDOW, { turn: [Math.PI / 2, 0, 0] }),
        lit(box(0.014, 0.06, 0.05), HUMAN.glass, [-0.11, 0.17, 0], WINDOW),
        ...[[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [2, 0]].map(([row, i]) => piece(tube(0.017, 0.017, 0.075, 6), row % 2 ? '#8d6640' : HUMAN.gold, [-0.15, 0.017 + row * 0.029, -0.07 + i * 0.035 + row * 0.0175], { turn: [0, 0, Math.PI / 2] })),
        piece(box(0.045, 0.15, 0.045), HUMAN.stone, [-0.08, 0.38, -0.055]),
      ].map(part => part.rotateY(THREE_QUARTERS));
      return [...hall, piece(tube(0.011, 0.014, 0.28, 5), HUMAN.wood, [0, 0.545, 0]), cloth(HUMAN.flag, [0.008, 0.61, 0], 0.23, 0.14)];
    },
    () => [
      piece(box(0.15, 0.34, 0.15), HUMAN.lime[2], [0, 0.17, 0]),
      piece(box(0.17, 0.02, 0.17), HUMAN.pale, [0, 0.235, 0]),
      ...[0, 1, 2, 3].map(i => { const a = i * Math.PI / 2; return piece(box(0.06, 0.075, 0.01), HUMAN.dark, [Math.sin(a) * 0.076, 0.29, Math.cos(a) * 0.076], { turn: [0, a, 0] }); }),
      piece(ball(0.024, 7, 5), HUMAN.gold, [0, 0.285, 0.068]),
      piece(cone(0.135, 0.17, 4), HUMAN.tile[0], [0, 0.425, 0], { turn: [0, Math.PI / 4, 0] }),
      piece(box(0.16, 0.12, 0.2), HUMAN.lime[1], [-0.02, 0.06, -0.15]),
      piece(gable(0.21, 0.09, 0.19), HUMAN.tile[1], [-0.02, 0.12, -0.15], { turn: [0, Math.PI / 2, 0] }),
      piece(box(0.05, 0.085, 0.01), HUMAN.dark, [0, 0.043, 0.077]),
      piece(tube(0.007, 0.009, 0.26, 5), HUMAN.wood, [0, 0.6, 0]),
      cloth(HUMAN.flag, [0.004, 0.665, 0], 0.2, 0.115),
    ],
    () => [
      piece(box(0.27, 0.05, 0.27), HUMAN.stone, [0, 0.025, 0]),
      piece(box(0.19, 0.5, 0.19), HUMAN.lime[2], [0, 0.28, 0]),
      ...[0.2, 0.44].map(y => piece(box(0.215, 0.022, 0.215), HUMAN.pale, [0, y, 0])),
      ...[0, 1, 2, 3].flatMap(i => {
        const a = i * Math.PI / 2;
        const out = (x, y, far) => [Math.sin(a) * far + Math.cos(a) * x, y, Math.cos(a) * far - Math.sin(a) * x];
        return [
          piece(tube(0.07, 0.07, 0.01, 14), HUMAN.gold, out(0, 0.345, 0.096), { turn: i % 2 ? [Math.PI / 2, 0, Math.PI / 2] : [Math.PI / 2, 0, 0] }),
          lit(tube(0.054, 0.054, 0.016, 14), '#f7efdc', out(0, 0.345, 0.097), '#ffd98a', { turn: [Math.PI / 2, 0, 0], ...(i % 2 ? { turn: [Math.PI / 2, 0, Math.PI / 2] } : {}) }),
          piece(box(0.008, 0.044, 0.006), HUMAN.dark, out(0, 0.363, 0.106), { turn: [0, a, 0] }),
          piece(box(0.03, 0.008, 0.006), HUMAN.dark, out(0.013, 0.345, 0.106), { turn: [0, a, 0] }),
          ...[-0.045, 0.045].map(x => lit(box(0.026, 0.055, 0.01), HUMAN.glass, out(x, 0.125, 0.096), WINDOW, { turn: [0, a, 0] })),
        ];
      }),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => piece(cone(0.03, 0.12, 4), HUMAN.tile[1], [x * 0.09, 0.59, z * 0.09])),
      piece(cone(0.135, 0.3, 8), HUMAN.tile[0], [0, 0.68, 0]),
      piece(ball(0.022, 7, 5), HUMAN.gold, [0, 0.835, 0]),
      piece(tube(0.007, 0.009, 0.24, 5), HUMAN.wood, [0, 0.94, 0]),
      cloth(HUMAN.flag, [0.004, 0.995, 0], 0.23, 0.13),
    ],
  ],
  bot: [
    () => [
      // A block of iron with one red eye that looks to every side.
      piece(tube(0.17, 0.19, 0.06, 6), BOT.dark, [0, 0.03, 0]),
      piece(tube(0.12, 0.15, 0.3, 6), BOT.body[0], [0, 0.21, 0]),
      piece(tube(0.165, 0.13, 0.05, 6), BOT.dark, [0, 0.385, 0]),
      lit(tube(0.135, 0.135, 0.07, 6), '#f05a36', [0, 0.445, 0], HOT),
      piece(tube(0.05, 0.165, 0.08, 6), BOT.dark, [0, 0.52, 0]),
      piece(tube(0.011, 0.015, 0.34, 4), BOT.dark, [0, 0.7, 0]),
      cloth(BOT.flag, [0.008, 0.79, 0], 0.25, 0.15),
    ],
    () => [
      piece(tube(0.15, 0.17, 0.06, 6), BOT.lid, [0, 0.03, 0]),
      piece(tube(0.115, 0.13, 0.34, 6), BOT.body[2], [0, 0.22, 0]),
      ...[0.15, 0.31].map(y => piece(tube(0.133, 0.133, 0.03, 6), BOT.red, [0, y, 0])),
      piece(tube(0.05, 0.115, 0.075, 6), BOT.plate, [0, 0.425, 0]),
      ...[0, 1, 2].map(i => lit(box(0.055, 0.02, 0.01), '#e8503a', [Math.sin(i * 2.09) * 0.112, 0.235, Math.cos(i * 2.09) * 0.112], HOT, { turn: [0, i * 2.09, 0] })),
      piece(tube(0.03, 0.03, 0.2, 6), BOT.steel, [0.15, 0.1, -0.09]),
      piece(box(0.1, 0.024, 0.024), BOT.steel, [0.1, 0.19, -0.06], { turn: [0, 0.6, 0] }),
      piece(tube(0.009, 0.012, 0.24, 4), BOT.steel, [0, 0.57, 0]),
      lit(ball(0.024, 7, 5), '#e8503a', [0, 0.7, 0], HOT),
      cloth(BOT.flag, [0.008, 0.61, 0], 0.18, 0.1),
    ],
    () => [
      piece(tube(0.2, 0.22, 0.07, 6), BOT.lid, [0, 0.035, 0]),
      piece(tube(0.13, 0.17, 0.3, 6), BOT.body[1], [0, 0.21, 0]),
      piece(tube(0.15, 0.13, 0.05, 6), BOT.red, [0, 0.37, 0]),
      piece(tube(0.095, 0.115, 0.26, 6), BOT.body[2], [0, 0.52, 0]),
      piece(tube(0.12, 0.095, 0.045, 6), BOT.red, [0, 0.665, 0]),
      piece(tube(0.05, 0.085, 0.14, 6), BOT.plate, [0, 0.75, 0]),
      ...[0, 1, 2, 3, 4, 5].flatMap(i => {
        const a = (i + 0.5) * Math.PI / 3;
        return [
          lit(box(0.06, 0.02, 0.012), '#e8503a', [Math.sin(a) * 0.128, 0.24, Math.cos(a) * 0.128], HOT, { turn: [0, a, 0] }),
          lit(box(0.012, 0.13, 0.012), '#e8503a', [Math.sin(a) * 0.09, 0.52, Math.cos(a) * 0.09], HOT, { turn: [0, a, 0] }),
        ];
      }),
      ...[-1, 1].map(k => piece(tube(0.05, 0.05, 0.24, 6), BOT.steel, [k * 0.19, 0.12, -0.07])),
      ...[-1, 1].map(k => piece(tube(0.054, 0.054, 0.02, 6), BOT.red, [k * 0.19, 0.2, -0.07])),
      piece(tube(0.009, 0.013, 0.24, 4), BOT.steel, [0, 0.93, 0]),
      lit(ball(0.028, 7, 5), '#e8503a', [0, 1.06, 0], HOT),
      cloth(BOT.flag, [0.008, 0.97, 0], 0.2, 0.11),
    ],
  ],
};
const HEART_AT = { x: -0.03, z: -0.08 };
const HEART_SIZE = { human: [2.05, 1.5, 1.08], bot: [1.3, 1.5, 1.08] }; // of a village, a town and a city
const HEART_TALL = { human: [1, 1.25, 1.15], bot: [1.05, 1.3, 1.15] };
const HOUSE_SIZE = [1.65, 1.5, 1.32];
const HOUSE_TALL = [1.35, 1.25, 1.35];
// Where the roof in the middle ends and where the cloth on its mast flies, before all that.
const ROOF = { human: [0.46, 0.52, 0.84], bot: [0.57, 0.47, 0.83] };
const MAST = { human: [0.61, 0.68, 1.01], bot: [0.8, 0.62, 0.98] };
const upTo = (what, { side, size, rise }) => what[side][size] * HEART_SIZE[side][size] * HEART_TALL[side][size] * rise;
/** How high the roof in the middle of a town ends. */
export const roofOf = plan => upTo(ROOF, plan);
/** How high the cloth on its mast flies. */
export const flagOf = plan => upTo(MAST, plan);

// ---- Of the machine -----------------------------------------------------------------------

function module({ w, d, h, tone }, i) {
  if (i % 4 === 3) { // every fourth one is a tank
    return [
      piece(tube(0.062, 0.062, h + 0.05, 8), BOT.steel, [0, (h + 0.05) / 2, 0]),
      piece(tube(0.066, 0.066, 0.018, 8), BOT.red, [0, h * 0.8, 0]),
      piece(tube(0.03, 0.062, 0.025, 8), BOT.lid, [0, h + 0.062, 0]),
    ];
  }
  return [
    piece(box(w, h, d), BOT.body[tone], [0, h / 2, 0]),
    piece(box(w + 0.016, 0.018, d + 0.016), BOT.lid, [0, h + 0.009, 0]),
    piece(box(w * 0.34, 0.022, d * 0.4), tone ? BOT.dark : BOT.steel, [w * 0.2, h + 0.028, 0]),
    piece(box(w + 0.006, 0.014, d + 0.006), BOT.red, [0, h * 0.3, 0]),
    lit(box(w * 0.6, 0.018, 0.01), '#e8503a', [0, h * 0.66, d / 2], HOT),
    lit(box(w * 0.6, 0.018, 0.01), '#e8503a', [0, h * 0.66, -d / 2], HOT),
  ];
}

// ---- Ground and wall --------------------------------------------------------------------------

// Trodden earth with no even edge, then paving; the machine lays a plate.
function groundOf(plan) {
  const { size, side } = plan;
  const flat = (radius, sides, color, y, rough = 0, turn = Math.PI / 6) => {
    const g = tube(radius, radius, 0.02, sides);
    if (sides === 6) turn = 0;
    if (rough) {
      const { position } = g.attributes;
      for (let i = 0; i < position.count; i++) {
        const [x, z] = [position.getX(i), position.getZ(i)];
        if (Math.hypot(x, z) < 0.01) continue;
        const k = 1 + rough * Math.sin(Math.atan2(z, x) * 3 + 1.3) + rough * 0.7 * Math.sin(Math.atan2(z, x) * 5);
        position.setX(i, x * k);
        position.setZ(i, z * k);
      }
    }
    return piece(g, color, [0, y, 0], { turn: [0, turn, 0] });
  };
  // After dark the lamps of a town light its ground.
  const warm = (part, lamp) => alive(part, { lamp });
  if (side === 'bot') return [
    flat([0.62, 0.78, 0.9][size], 6, BOT.plate, 0.002), warm(flat([0.3, 0.36, 0.42][size], 6, BOT.lane, 0.006), '#3a0d06'),
    // Where they land and line up: a ring on the square and the seams of the plate.
    piece(ring(0.17, 0.008, 18), '#8b969d', [SQUARE.x, 0.02, SQUARE.z], { turn: [Math.PI / 2, 0, 0], size: [1, 1, 0.5] }),
    piece(ring(0.07, 0.008, 12), BOT.red, [SQUARE.x, 0.02, SQUARE.z], { turn: [Math.PI / 2, 0, 0], size: [1, 1, 0.5] }),
    ...[0, 1, 2, 3, 4, 5].map(i => piece(box(0.012, 0.004, [0.26, 0.36, 0.42][size]), '#626c73', [Math.sin(i * Math.PI / 3) * [0.45, 0.58, 0.66][size], 0.0135, Math.cos(i * Math.PI / 3) * [0.45, 0.58, 0.66][size]], { turn: [0, i * Math.PI / 3, 0] })),
  ];
  if (size === 0) return [flat(0.6, 18, HUMAN.earth, 0.0, 0.07), flat(0.52, 18, HUMAN.paving, 0.004, 0.07)];
  if (size === 1) return [flat(0.7, 18, HUMAN.earth, 0.0, 0.055), warm(flat(0.33, 12, HUMAN.paving, 0.004, 0.03), '#5a3a14')];
  // Up to the wall when there is one; without it the streets run out unevenly.
  return [plan.wall ? flat(0.88, 6, HUMAN.paving, 0.0) : flat(0.79, 22, HUMAN.paving, 0.0, 0.035), flat(0.47, 18, HUMAN.lane, 0.003), warm(flat(0.4, 18, HUMAN.paving, 0.006), '#6b4518')];
}

function wallOf(plan) {
  const { stone, gates } = plan.wall;
  const bot = plan.side === 'bot';
  const half = WALL_AT / Math.sqrt(3); // of a side
  const parts = [];
  const run = (side, from, to) => {
    const long = to - from;
    const add = pieces => parts.push(...placed(pieces, { x: Math.cos(side * 60 * DEG) * WALL_AT - Math.sin(side * 60 * DEG) * (from + to) / 2, z: Math.sin(side * 60 * DEG) * WALL_AT + Math.cos(side * 60 * DEG) * (from + to) / 2, yaw: -(side * 60 + 90) * DEG }));
    if (bot) return add([piece(box(long, 0.12, 0.035), BOT.body[1], [0, 0.06, 0]), piece(box(long, 0.018, 0.05), BOT.red, [0, 0.125, 0])]);
    if (!stone) {
      const n = Math.max(2, Math.round(long / 0.075));
      return add([
        ...Array.from({ length: n }, (_, i) => piece(tube(0.004, 0.02, 0.15 + (i % 3) * 0.012, 4), i % 2 ? HUMAN.wood : '#8d6640', [-long / 2 + long * (i + 0.5) / n, 0.07, 0])),
        piece(box(long, 0.016, 0.014), HUMAN.dark, [0, 0.07, 0.018]),
      ]);
    }
    const teeth = Math.max(1, Math.round(long / 0.13));
    return add([
      piece(box(long, 0.13, 0.055), HUMAN.stone, [0, 0.065, 0]),
      piece(box(long, 0.016, 0.075), HUMAN.pale, [0, 0.13, 0]),
      ...Array.from({ length: teeth }, (_, i) => piece(box(0.05, 0.032, 0.06), HUMAN.pale, [-long / 2 + long * (i + 0.5) / teeth, 0.152, 0])),
    ]);
  };
  for (let side = 0; side < 6; side++) {
    if (gates.includes(side)) {
      run(side, -half, -0.17);
      run(side, 0.17, half);
      for (const k of [-1, 1]) parts.push(...placed(bot ? [piece(box(0.05, 0.2, 0.06), BOT.lid, [0, 0.1, 0]), lit(box(0.02, 0.05, 0.066), '#e8503a', [0, 0.15, 0], HOT)] : [piece(box(0.06, 0.2, 0.08), stone ? HUMAN.pale : HUMAN.wood, [0, 0.1, 0]), piece(cone(0.055, 0.06, 4), stone ? HUMAN.tile[1] : HUMAN.thatch[0], [0, 0.23, 0], { turn: [0, Math.PI / 4, 0] })],
        { x: Math.cos(side * 60 * DEG) * WALL_AT - Math.sin(side * 60 * DEG) * k * 0.17, z: Math.sin(side * 60 * DEG) * WALL_AT + Math.cos(side * 60 * DEG) * k * 0.17, yaw: -(side * 60 + 90) * DEG }));
    } else run(side, -half, half);
    if (!stone && !bot) continue;
    const corner = { x: Math.cos((side * 60 + 30) * DEG) * WALL_AT / Math.cos(30 * DEG), z: Math.sin((side * 60 + 30) * DEG) * WALL_AT / Math.cos(30 * DEG) };
    parts.push(...placed(bot ? [piece(tube(0.055, 0.065, 0.19, 6), BOT.lid, [0, 0.095, 0]), piece(tube(0.06, 0.06, 0.02, 6), BOT.red, [0, 0.17, 0])] : [
      piece(tube(0.062, 0.075, 0.2, 8), HUMAN.stone, [0, 0.1, 0]),
      piece(tube(0.078, 0.066, 0.03, 8), HUMAN.pale, [0, 0.21, 0]),
      piece(cone(0.075, 0.09, 8), HUMAN.tile[0], [0, 0.27, 0]),
    ], corner));
  }
  return parts;
}

// ---- The whole --------------------------------------------------------------------------------

const born = part => (part.attributes.life ? part : alive(part));

/**
 * A plan as one geometry, standing on y = 0. flag: false leaves the one on the
 * mast out (the portrait hangs its own). bare: only its houses, buildings and
 * wall (what a town has just got, coming up on its own).
 */
export function townShape(plan, { flag = true, bare = false } = {}) {
  const { side, size, houses, lots, wall, first = 0 } = plan;
  const parts = [];
  if (!bare) {
    const heart = HEARTS[side][size]();
    if (!flag) heart.splice(heart.length - 1, 1)[0].dispose();
    parts.push(...groundOf(plan), ...placed(heart, { ...HEART_AT, scale: HEART_SIZE[side][size], tall: HEART_TALL[side][size] * plan.rise }));
  }
  houses.forEach((spot, i) => parts.push(...placed(side === 'bot' ? module(spot, first + i) : spot.old ? hut(spot) : house(spot), { ...spot, scale: HOUSE_SIZE[size], tall: HOUSE_TALL[size] })));
  for (const lot of lots) parts.push(...placed([siteShape(lot.id, side)], lot));
  if (wall) parts.push(...wallOf(plan));
  return merged(parts.map(born));
}

/** The lamp of the Beacon of a plan, or null: its beam turns after dark (pueblos3d.js). */
export function lampOf(plan) {
  const lot = plan.lots.find(({ id }) => id === 'beacon');
  return lot ? { x: lot.x, y: 0.72 * lot.scale, z: lot.z } : null;
}

/** The top of the roof of its house number i. */
export const chimneyOf = ({ houses, size }, i) => ({ x: houses[i].x + 0.03, y: (houses[i].h + 0.07) * HOUSE_SIZE[size] * HOUSE_TALL[size], z: houses[i].z - 0.02 });

/** Where smoke comes out, for a plan of people: over the first hearths. */
export const hearthsOf = plan => plan.houses.slice(0, 2).map((_, i) => chimneyOf(plan, i));

export { HEART_AT, LOTS, SQUARE };

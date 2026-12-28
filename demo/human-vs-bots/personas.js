// The four people of the portraits, made of plain shapes: a bust, a hat, one
// thing of their own and the tool of their trade. The figures of the board wear
// the same heads (gorros.js), so the face on a card and the figure on the map
// are the same person.

import * as THREE from 'three';
import { ball, box, cone, dome, merged, piece, pivot, rad, ring, slab, solid, tube } from './hecho.js';
import { blink, bump, chance, glance, shudder, smooth, swing, wave } from './gestos.js';

// Skin is painted in a colour nothing else uses; the filter (filtro.js) prints
// it with the ink of each person.
export const SKIN = '#e070c0';

const COAT = '#3b6fb5';
const STRAW = '#d9b04a';
const STEEL = '#9aa4ab';
const PAPER = '#efe6d0';
const RED = '#c8452b';
const WOOD = '#8a5a34';
const INK = '#1f1812';
const GREEN = '#4f8a5c';
const WHITE = '#f4efe4';
const EYE = '#fffaf0';
const CURLS = '#2c1e17';

export const PEOPLE = Object.freeze({
  alba: { skin: 'tan', hair: '#3a2a1c', hat: 'brim', mark: 'braids', tool: 'spyglass', coat: 'cape' },
  tomas: { skin: 'fair', brow: '#f4efe4', hair: '#e9e2d2', hat: 'cap', mark: 'beard', tool: 'spyglass', coat: 'reefer' },
  ines: { skin: 'dark', hair: '#2c1e17', hat: 'curls', mark: 'studs', tool: 'pick', coat: 'overalls' },
  bruno: { skin: 'fair', hair: '#2a211a', hat: 'helmet', mark: 'moustache', tool: 'pick', coat: 'plates' },
});

// Who lives on the island and is nobody's: the hermit. Not one of the four, and
// never on the board: there one sees her hut (parajes.js).
export const HERMIT = Object.freeze({ skin: 'tan', hair: '#f4efe4', hat: 'bun', mark: 'glasses', tool: 'mate', coat: 'poncho', old: true });

// Whoever holds a spear in your army. The board draws the same one (figuras3d.js).
export const SOLDIER = Object.freeze({ skin: 'fair', hair: STRAW, hat: 'pot', mark: 'tuft', tool: 'spear', coat: 'tunic', armed: true });

// Whoever comes out of the hills and answers to nobody.
export const RAIDER = Object.freeze({ skin: 'tan', hair: INK, hat: 'hood', mark: 'mask', tool: 'axe', coat: 'furs', armed: true });

const sides = [-1, 1];

// ---- Hats ----------------------------------------------------------------------
// In the space of the head: the origin is the base of the neck, the centre of
// the head is at HEAD.y and its radius is HEAD.radius.
const HEAD = Object.freeze({ y: 0.33, radius: 0.27 });

// These sit on the head itself: there is no hair under them.
const HELMETS = ['helmet', 'pot', 'hood'];

const HATS = {
  hood: () => [
    piece(ball(0.325, 14, 10), RED, [0, 0.36, -0.085], { size: [1, 1.05, 0.95] }),
    piece(ring(0.272, 0.05, 20), RED, [0, 0.345, 0.075], { turn: [-0.12, 0, 0], size: [0.98, 1.14, 1] }),
    piece(cone(0.13, 0.3, 7), RED, [0.03, 0.68, -0.22], { turn: [-0.95, 0, -0.2] }),
    ...[-0.62, -0.2, 0.22, 0.64].map(lean => piece(box(0.012, 0.055, 0.02), INK, [Math.sin(lean) * 0.27, 0.352 + Math.cos(lean) * 0.31, 0.118], { turn: [0, 0, -lean] })),
  ],
  // A saucepan two sizes too big, handle and all.
  pot: () => [
    piece(tube(0.3, 0.335, 0.3, 18), PAPER, [0, 0.56, -0.02]),
    piece(tube(0.262, 0.3, 0.035, 18), PAPER, [0, 0.725, -0.02]),
    piece(tube(0.352, 0.352, 0.05, 18), COAT, [0, 0.425, -0.02]),
    piece(box(0.3, 0.05, 0.075), INK, [0.47, 0.51, -0.08], { turn: [0, -0.25, 0.12] }),
    piece(ball(0.05, 8, 6), INK, [0.62, 0.53, -0.115]),
    ...[-0.03, 0.03].map(y => piece(ball(0.02, 7, 5), STRAW, [0.325, 0.51 + y, 0.02])),
    piece(tube(0.05, 0.05, 0.02, 7), COAT, [0.14, 0.62, 0.262], { turn: [Math.PI / 2 - 0.1, 0, 0] }),
  ].map(part => part.translate(0, -0.44, 0).rotateX(-0.12).rotateZ(-0.09).translate(0, 0.44, 0)),
  brim: () => [
    piece(tube(0.4, 0.4, 0.026, 18), STRAW, [0, 0.545, -0.05], { turn: [-0.32, 0, 0.08], size: [1.05, 1, 0.92] }),
    piece(tube(0.19, 0.25, 0.19, 14), STRAW, [-0.006, 0.63, -0.077], { turn: [-0.32, 0, 0.08] }),
    piece(tube(0.218, 0.238, 0.062, 14), COAT, [-0.007, 0.647, -0.082], { turn: [-0.32, 0, 0.08] }),
  ],
  helmet: () => [
    piece(dome(0.3), STEEL, [0, 0.45, -0.02]),
    piece(tube(0.318, 0.328, 0.045, 16), STEEL, [0, 0.46, -0.01]),
    piece(box(0.045, 0.11, 0.42), COAT, [0, 0.715, -0.03]),
  ],
  cap: () => [
    piece(tube(0.3, 0.27, 0.12, 14), COAT, [0, 0.55, -0.01]),
    piece(tube(0.2, 0.2, 0.02, 12), INK, [0, 0.5, 0.17], { turn: [0.18, 0, 0], size: [1, 1, 0.75] }),
    piece(ball(0.035, 8, 6), STRAW, [0, 0.56, 0.275]),
  ],
  // Her own hair, all of it, and a band so that it stays out of the way.
  curls: () => [
    ...[[0, 0.5, -0.1, 0.27], [-0.2, 0.5, -0.07, 0.165], [0.2, 0.5, -0.07, 0.165], [-0.11, 0.62, -0.07, 0.15], [0.1, 0.625, -0.08, 0.155], [-0.275, 0.37, -0.09, 0.13], [0.275, 0.37, -0.09, 0.13], [-0.24, 0.6, -0.14, 0.11], [0.25, 0.59, -0.14, 0.12], [0, 0.42, -0.24, 0.2]]
      .map(([x, y, z, r]) => piece(ball(r, 10, 7), CURLS, [x, y, z])),
    // A few curls where the light comes from, cut with the gouge.
    ...[[-0.2, 0.61, 0.065, 0.6], [-0.09, 0.71, 0.05, 2.1], [0.045, 0.705, 0.055, 0.2], [-0.29, 0.5, 0.05, 1.4], [0.15, 0.675, 0.07, 1.1], [0.3, 0.47, 0.045, 2.6]]
      .map(([x, y, z, turn]) => piece(ring(0.034, 0.0085, 10, 3.6), WOOD, [x, y, z], { turn: [-0.35, x * 0.9, turn] })),
    piece(tube(0.262, 0.279, 0.075, 18), STRAW, [0, 0.492, -0.03], { turn: [-0.34, 0, 0], size: [0.96, 1, 0.98] }),
    // The pencil of whoever is always measuring.
    piece(tube(0.0175, 0.0175, 0.3, 6), RED, [0.2, 0.62, 0.12], { turn: [0.1, 0, -0.95] }),
    piece(cone(0.0185, 0.055, 6), PAPER, [0.342, 0.721, 0.134], { turn: [0.1, 0, -0.95] }),
    piece(tube(0.0195, 0.0195, 0.035, 6), PAPER, [0.075, 0.532, 0.105], { turn: [0.1, 0, -0.95] }),
  ],
  // Her own hair, put up in a hurry with a pencil and forgotten.
  bun: () => [
    piece(dome(0.3, 0.56), WHITE, [0, 0.38, -0.03], { turn: [-0.3, 0, 0], size: [0.97, 1.05, 1] }),
    ...sides.map(k => piece(ball(0.13, 10, 7), WHITE, [k * 0.17, 0.575, 0.12], { size: [1.15, 0.7, 0.85], turn: [0, 0, -k * 0.35] })),
    piece(ball(0.165, 12, 9), WHITE, [0.02, 0.8, -0.07], { size: [1.1, 0.95, 1] }),
    piece(ring(0.12, 0.032, 14), RED, [0.012, 0.68, -0.055], { turn: [Math.PI / 2 - 0.12, 0, 0] }),
    piece(tube(0.013, 0.013, 0.46, 6), STRAW, [0.03, 0.8, -0.01], { turn: [0.3, 0, 1.15] }),
    piece(cone(0.02, 0.05, 6), INK, [-0.2, 0.895, 0.005], { turn: [0.3, 0, 1.15] }),
    piece(ball(0.026, 6, 5), RED, [-0.19, 0.7, -0.05]),
    piece(cone(0.05, 0.16, 5), WHITE, [-0.12, 0.86, -0.12], { turn: [-0.4, 0, 0.9] }),
  ],
};

const MARKS = {
  // A band of soot or of cloth, nobody has come back to say; and a braid with a bead.
  mask: hair => [
    piece(tube(0.252, 0.256, 0.112, 20), hair, [0, 0.372, 0.004], { size: [0.96, 1, 0.97] }),
    piece(ball(0.075, 10, 8), hair, [0, 0.048, 0.165], { size: [1.15, 0.8, 0.8] }),
    piece(cone(0.055, 0.19, 7), hair, [0, -0.045, 0.2], { turn: [Math.PI - 0.12, 0, 0] }),
    piece(tube(0.034, 0.034, 0.036, 8), STRAW, [0, -0.082, 0.212]),
  ],
  // What the helmet does not hold in, and the strap that holds the helmet.
  tuft: hair => [
    ...[[-0.1, 0.35], [-0.045, 0.1], [0.02, -0.25]].map(([x, lean]) => piece(cone(0.036, 0.13, 5), hair, [x, 0.402, 0.238], { turn: [Math.PI - 0.25, 0, lean] })),
    ...sides.map(k => piece(cone(0.05, 0.16, 5), hair, [k * 0.235, 0.36, -0.06], { turn: [Math.PI, 0, k * 0.35] })),
    piece(ring(0.262, 0.014, 20, Math.PI), WOOD, [0, 0.335, 0.06], { turn: [0.18, 0, Math.PI], size: [0.94, 1.16, 1] }),
    piece(box(0.05, 0.042, 0.03), STRAW, [0.2, 0.17, 0.05], { turn: [0, 0.6, 0.75] }),
  ],
  braids: hair => sides.flatMap(k => [0, 1, 2, 3].map(i => piece(ball(0.062 - i * 0.007, 8, 6), hair, [k * (0.25 + i * 0.012), 0.24 - i * 0.085, 0.06 + i * 0.035]))),
  // Waxed: it hangs from the nose and both ends come up again.
  moustache: hair => sides.flatMap(k => [
    piece(ball(0.04, 9, 7), hair, [k * 0.036, 0.212, 0.25], { size: [1.35, 0.85, 0.7] }),
    piece(cone(0.034, 0.14, 7), hair, [k * 0.108, 0.196, 0.226], { turn: [0, k * 0.35, -k * 1.72] }),
    piece(cone(0.019, 0.085, 6), hair, [k * 0.17, 0.222, 0.196], { turn: [0, 0, -k * 0.55] }),
  ]),
  // Years without a barber: it comes down from the ears and ends in locks.
  beard: hair => [
    piece(ball(0.235, 14, 9), hair, [0, 0.125, 0.025], { size: [1.02, 0.86, 0.88] }),
    ...sides.map(k => piece(ball(0.07, 8, 6), hair, [k * 0.235, 0.27, 0.03], { size: [0.62, 1.7, 0.95] })),
    ...[[-0.15, 0.4], [-0.055, 0.14], [0.055, -0.14], [0.15, -0.4]].map(([x, lean]) => piece(cone(0.062, 0.16, 6), hair, [x, -0.055 + Math.abs(x) * 0.42, 0.115], { turn: [Math.PI - 0.12, 0, lean] })),
    ...sides.map(k => piece(cone(0.052, 0.19, 7), hair, [k * 0.085, 0.212, 0.25], { turn: [0, k * 0.2, -k * 2.02] })),
  ],
  studs: () => sides.map(k => piece(ball(0.023, 7, 5), STRAW, [k * 0.268, 0.258, 0.018])),
  // Round glasses, and the lines of whoever laughs alone.
  glasses: hair => [
    ...sides.map(k => piece(ring(0.088, 0.011, 18), INK, [k * 0.1, 0.372, 0.268])),
    piece(box(0.036, 0.013, 0.014), INK, [0, 0.385, 0.285]),
    ...sides.map(k => piece(box(0.012, 0.012, 0.2), INK, [k * 0.2, 0.39, 0.17], { turn: [0, k * 0.28, 0] })),
    ...sides.map(k => piece(ball(0.06, 8, 6), hair, [k * 0.238, 0.31, 0.06], { size: [0.6, 1.9, 0.9] })),
    ...sides.map(k => piece(box(0.011, 0.08, 0.012), INK, [k * 0.112, 0.195, 0.22], { turn: [0.25, 0, k * 0.55] })),
  ],
};

// The same head as the bust, simpler: seen from far above, on the board.
const SHAPE_SEEN = { alba: [0.84, 0.8], tomas: [1.02, 1.16], ines: [0.92, 0.96], bruno: [0.9, 1.02] }; // how wide the skull and the jaw
// How high each brow is, right and left, and how much they frown.
const BROW_SEEN = { alba: [-0.006, 0.022, 0.06], tomas: [0, 0, -0.14], ines: [-0.004, 0.024, -0.04], bruno: [-0.012, -0.012, 0.22] };
export const SKIN_SEEN = { fair: '#ebc49a', tan: '#d29a66', dark: '#a86a44' };

/** The head of a person for a figure of the board: one geometry, its centre at 0 and its radius 1. */
export function headOf(name) {
  const who = PEOPLE[name];
  if (!who) return null;
  const skin = SKIN_SEEN[who.skin];
  const pieces = [
    piece(ball(0.27, 9, 7), skin, [0, 0.33, 0], { size: [SHAPE_SEEN[name][0], 1, 0.94] }),
    piece(ball(0.2, 8, 6), skin, [0, 0.19, 0.045], { size: [SHAPE_SEEN[name][1], 1, 1] }),
    piece(cone(0.07, 0.2, 4), skin, [0, 0.31, 0.27], { turn: [-0.28, 0.78, 0] }),
    // Lids and brows, as in the portrait: with bare eyes everybody looked startled.
    ...sides.flatMap((k, i) => [
      piece(ball(0.06, 8, 6), EYE, [k * 0.103, 0.366, 0.21], { size: [1, 0.86, 1] }),
      piece(ball(0.036, 6, 5), INK, [k * 0.101, 0.357, 0.25]),
      piece(dome(0.069, 0.5), skin, [k * 0.103, 0.374, 0.208], { turn: [0.12, 0, 0] }),
      piece(box(0.128, 0.014, 0.06), INK, [k * 0.105, 0.374, 0.247], { turn: [0.12, k * 0.3, 0] }),
      piece(box(0.13, 0.032, 0.04), who.brow || INK, [k * 0.107, 0.449 + BROW_SEEN[name][i], 0.236], { turn: [0, k * 0.3, k * BROW_SEEN[name][2]] }),
    ]),
    ...HATS[who.hat](),
    ...MARKS[who.mark](who.hair),
  ];
  if (!HELMETS.includes(who.hat)) pieces.push(piece(dome(0.28), who.hair, [0, 0.33, -0.03], { turn: [-0.18, 0, 0] }));
  const geometry = merged(pieces);
  geometry.translate(0, -HEAD.y, 0);
  geometry.scale(1 / HEAD.radius, 1 / HEAD.radius, 1 / HEAD.radius);
  return geometry;
}

// ---- The bust ------------------------------------------------------------------

// Nobody dresses alike: the clothes say what each one does before the face is
// seen. Blue is the colour of the four, and each wears it somewhere else.
const COATS = {
  // Everything it owns, on: a cloak, somebody else's fur and a strap of teeth.
  furs: () => [
    piece(tube(0.24, 0.5, 0.5, 10), RED, [0, -0.03, -0.02], { size: [1, 1, 0.76] }),
    ...Array.from({ length: 11 }, (_, i) => i * 0.571).map((turn, i) => piece(ball(0.1, 7, 5), i % 2 ? PAPER : STRAW, [Math.sin(turn) * 0.27, 0.165 - (i % 2) * 0.025, Math.cos(turn) * 0.215 - 0.01], { size: [1, 0.8, 0.85] })),
    piece(box(0.07, 0.62, 0.03), WOOD, [0.0, -0.05, 0.3], { turn: [-0.42, 0, 0.8] }),
    ...[-0.13, -0.045, 0.04].map(x => piece(cone(0.02, 0.075, 5), PAPER, [x, -0.07 + x * 0.9, 0.338 - x * 0.1], { turn: [Math.PI, 0, 0.1] })),
  ],
  // A soldier: the pale shoulders of the board, a strap across and a collar that
  // was cut for somebody else.
  tunic: () => [
    piece(tube(0.25, 0.42, 0.44, 12), COAT, [0, 0, 0], { size: [1, 1, 0.74] }),
    ...sides.flatMap(k => [
      piece(dome(0.185, 0.5), PAPER, [k * 0.36, 0.04, 0], { size: [1, 0.9, 1], turn: [0, 0, -k * 0.35] }),
      piece(tube(0.19, 0.205, 0.045, 12), STRAW, [k * 0.37, 0.025, 0], { turn: [0, 0, -k * 0.35] }),
      piece(tube(0.15, 0.15, 0.22, 10), COAT, [k * 0.4, -0.11, 0], { turn: [0, 0, k * 0.1] }),
    ]),
    piece(box(0.085, 0.62, 0.03), WOOD, [0.0, -0.01, 0.262], { turn: [-0.36, 0, -0.76] }),
    piece(box(0.12, 0.11, 0.035), STRAW, [0.02, -0.01, 0.283], { turn: [-0.36, 0, -0.76] }),
    piece(box(0.06, 0.05, 0.04), COAT, [0.02, -0.01, 0.29], { turn: [-0.36, 0, -0.76] }),
    piece(tube(0.185, 0.215, 0.12, 12), PAPER, [0, 0.2, 0.0], { size: [1, 1, 0.94] }),
    piece(ring(0.188, 0.018, 16), RED, [0, 0.262, 0.0], { turn: [Math.PI / 2, 0, 0], size: [1, 0.94, 1] }),
  ],
  // Alba walks: a short cape that slopes from the neck, a knotted scarf and the
  // strap of a bag.
  cape: () => [
    piece(tube(0.2, 0.36, 0.5, 14), PAPER, [0, -0.02, 0.02], { size: [1, 1, 0.72] }),
    piece(tube(0.17, 0.53, 0.34, 9), COAT, [0, 0.1, -0.05], { size: [1, 1, 0.74] }),
    piece(tube(0.532, 0.545, 0.035, 9), STRAW, [0, -0.075, -0.05], { size: [1, 1, 0.74] }),
    piece(box(0.075, 0.66, 0.03), WOOD, [0.02, 0.02, 0.315], { turn: [-0.62, 0, 0.72] }),
    piece(box(0.1, 0.075, 0.035), STRAW, [0.0, 0.035, 0.335], { turn: [-0.62, 0, 0.72] }),
    piece(ring(0.155, 0.062, 14), RED, [0, 0.235, 0.015], { turn: [Math.PI / 2 - 0.1, 0, 0], size: [1, 0.95, 1] }),
    piece(ball(0.052, 8, 6), RED, [-0.05, 0.19, 0.215]),
    piece(cone(0.055, 0.17, 4), RED, [-0.115, 0.105, 0.26], { turn: [-0.35, 0, -0.5] }),
    piece(cone(0.05, 0.15, 4), RED, [-0.015, 0.095, 0.27], { turn: [-0.35, 0, 0.35] }),
  ],
  // Tomas was at sea: square shoulders, wide lapels over a striped shirt and two
  // rows of brass.
  reefer: () => [
    piece(box(0.78, 0.42, 0.42), COAT, [0, -0.02, -0.03]),
    ...sides.map(k => piece(box(0.3, 0.13, 0.4), COAT, [k * 0.31, 0.19, -0.03], { turn: [0, 0, -k * 0.24] })),
    piece(box(0.24, 0.34, 0.04), PAPER, [0, 0.06, 0.2], { turn: [-0.12, 0, 0] }),
    ...[0.13, 0.065, 0].map(y => piece(box(0.24, 0.024, 0.02), INK, [0, y, 0.222 - y * 0.12], { turn: [-0.12, 0, 0] })),
    ...sides.map(k => piece(box(0.155, 0.36, 0.05), COAT, [k * 0.145, 0.075, 0.235], { turn: [-0.12, 0, k * 0.36] })),
    ...sides.map(k => piece(box(0.17, 0.05, 0.055), STRAW, [k * 0.205, 0.17, 0.225], { turn: [-0.12, 0, k * 0.36] })),
    ...sides.flatMap(k => [0.0, -0.1].map(y => piece(ball(0.03, 8, 6), STRAW, [k * 0.19, y, 0.26]))),
    ...sides.map(k => piece(box(0.17, 0.04, 0.2), STRAW, [k * 0.35, 0.255, -0.03], { turn: [0, 0, -k * 0.24] })),
  ],
  // Ines builds: a shirt with the sleeves up and overalls with one strap undone.
  overalls: () => [
    piece(tube(0.23, 0.36, 0.44, 12), PAPER, [0, 0.0, 0], { size: [1, 1, 0.72] }),
    ...sides.map(k => piece(ball(0.112, 10, 8), PAPER, [k * 0.285, 0.055, 0], { size: [1, 1.12, 1], turn: [0, 0, k * 0.5] })),
    ...sides.map(k => piece(tube(0.098, 0.098, 0.05, 10), COAT, [k * 0.345, -0.07, 0.01], { turn: [0, 0, k * 0.35] })),
    ...sides.map(k => piece(tube(0.08, 0.075, 0.26, 10), SKIN, [k * 0.37, -0.17, 0.02], { turn: [0, 0, k * 0.15] })),
    piece(box(0.4, 0.3, 0.05), COAT, [0, -0.09, 0.265], { turn: [-0.2, 0, 0] }),
    piece(box(0.18, 0.13, 0.03), STRAW, [0, -0.07, 0.297], { turn: [-0.2, 0, 0] }),
    piece(tube(0.014, 0.014, 0.17, 6), RED, [0.045, 0.01, 0.312], { turn: [-0.2, 0, -0.12] }),
    piece(box(0.075, 0.33, 0.035), COAT, [-0.155, 0.13, 0.2], { turn: [-0.62, 0, 0.1] }),
    piece(ball(0.03, 8, 6), STRAW, [-0.155, 0.035, 0.28]),
    piece(box(0.07, 0.13, 0.03), COAT, [0.2, 0.0, 0.29], { turn: [-0.2, 0, -0.75] }),
    piece(ring(0.135, 0.036, 14), PAPER, [0, 0.215, 0.02], { turn: [Math.PI / 2 - 0.25, 0, 0] }),
    // Shoulders up: she has been carrying things all her life.
  ].map(part => part.translate(0, 0.045, 0)),
  // Bruno stands guard: a padded jacket, a plate on each shoulder and a gorget.
  plates: () => [
    piece(tube(0.29, 0.43, 0.44, 12), COAT, [0, 0, 0], { size: [1, 1, 0.74] }),
    ...[-0.16, 0, 0.16].map(x => piece(box(0.02, 0.3, 0.02), INK, [x, -0.04, 0.3 - Math.abs(x) * 0.28], { turn: [-0.22, 0, 0] })),
    ...sides.flatMap(k => [
      piece(dome(0.2, 0.5), STEEL, [k * 0.37, 0.05, 0], { size: [1, 0.95, 1], turn: [0, 0, -k * 0.35] }),
      piece(tube(0.205, 0.225, 0.05, 12), STEEL, [k * 0.385, 0.03, 0], { turn: [0, 0, -k * 0.35] }),
      piece(tube(0.19, 0.2, 0.09, 12), STEEL, [k * 0.42, -0.07, 0], { turn: [0, 0, -k * 0.35] }),
      piece(ball(0.024, 6, 5), STRAW, [k * 0.35, 0.14, 0.17]),
    ]),
    piece(tube(0.165, 0.25, 0.15, 12), STEEL, [0, 0.19, 0.01], { size: [1, 1, 0.92] }),
    piece(tube(0.175, 0.17, 0.03, 12), STEEL, [0, 0.27, 0.01], { size: [1, 1, 0.92] }),
    piece(box(0.08, 0.075, 0.03), RED, [0, 0.165, 0.225], { turn: [-0.5, 0, 0.785] }),
  ],
  // Woven at home by the hermit: bands, a fringe and a scarf.
  poncho: () => [
    piece(tube(0.2, 0.62, 0.52, 14), GREEN, [0, -0.03, 0], { size: [1, 1, 0.78] }),
    ...[[-0.02, STRAW, 0.05], [-0.1, RED, 0.04], [-0.17, PAPER, 0.022]].map(([y, color, high]) => piece(tube(0.408 - (y + 0.03) * 0.81 - high * 0.4 + 0.006, 0.408 - (y + 0.03) * 0.81 + high * 0.4 + 0.006, high, 14), color, [0, y, 0], { size: [1, 1, 0.78] })),
    piece(ring(0.185, 0.08, 14), RED, [0, 0.23, 0.01], { turn: [Math.PI / 2, 0, 0], size: [1, 0.9, 1] }),
    piece(box(0.1, 0.24, 0.05), RED, [-0.09, 0.09, 0.27], { turn: [-0.42, 0, -0.14] }),
    ...[-0.03, 0, 0.03].map(x => piece(box(0.012, 0.05, 0.02), STRAW, [-0.108 + x, -0.045, 0.33], { turn: [-0.42, 0, -0.14] })),
  ],
};
// The sleeve seen when the arm comes up with the tool.
const SLEEVES = { cape: PAPER, reefer: COAT, overalls: PAPER, plates: COAT, poncho: GREEN, tunic: COAT, furs: RED };

// The cheek of an axe, its edge to the left.
function blade() {
  const cheek = new THREE.Shape();
  cheek.moveTo(0, -0.055);
  cheek.quadraticCurveTo(-0.08, -0.06, -0.14, -0.15);
  cheek.quadraticCurveTo(-0.21, 0, -0.14, 0.13);
  cheek.quadraticCurveTo(-0.08, 0.06, 0, 0.055);
  return cheek;
}

function buildBody(group, coat) {
  const body = pivot(group);
  solid(body, COATS[coat]());
  return body;
}

// ---- Faces ---------------------------------------------------------------------
// Nobody here shares a skull. Each one says how the head is, where the eyes sit,
// what the brows are made of, how the mouth rests and the temper it is in when
// nothing happens; the gestures below go on top of that.

// A stroke bent like a smile or, with down, like the opposite.
const stroke = (radius, thick, span, color, [x, y, z], { down = false, tilt = 0 } = {}) =>
  piece(ring(radius, thick, 14, span), color, [x, y + (down ? -radius : radius), z], { turn: [0, 0, (down ? 0.5 : 1.5) * Math.PI - span / 2 + tilt] });

// The mouth seen from the front: wide at the top corners, round below.
function crescent(wide, high, dip) {
  const lips = new THREE.Shape();
  lips.moveTo(-wide, 0);
  lips.quadraticCurveTo(0, -dip, wide, 0);
  lips.quadraticCurveTo(wide * 0.62, -high * 0.96, 0, -high);
  lips.quadraticCurveTo(-wide * 0.62, -high * 0.96, -wide, 0);
  return lips;
}

const FACES = {
  // Long and dry: cheekbones, a nose with a bridge, a brow that does not believe you.
  alba: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.338, 0], { size: [0.83, 1.06, 0.93] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.175, 0.04], { size: [0.74, 0.92, 0.9] }),
      piece(ball(0.062, 10, 8), SKIN, [0, 0.03, 0.14], { size: [1, 0.7, 0.9] }),
      ...sides.map(k => piece(ball(0.074, 10, 8), SKIN, [k * 0.142, 0.283, 0.13], { size: [1, 0.55, 1] })),
      piece(cone(0.05, 0.235, 5), SKIN, [0, 0.312, 0.268], { turn: [-0.3, 0.63, 0] }),
      piece(ball(0.03, 8, 6), SKIN, [0, 0.352, 0.272], { size: [0.7, 1.35, 1] }),
    ],
    lines: () => [
      piece(ball(0.014, 6, 5), INK, [0.128, 0.232, 0.186]),
      ...sides.map(k => piece(cone(0.012, 0.05, 4), INK, [k * 0.156, 0.392, 0.2], { turn: [0, 0, -k * 1.15] })),
    ],
    eyes: { apart: 0.09, at: [0.366, 0.216], ball: 0.057, tall: 0.82, lid: 0.019, pupil: 0.033 },
    brow: { at: [0.44, 0.24], color: '#3a2a1c', pieces: (k, color) => [
      piece(box(0.075, 0.026, 0.03), color, [-k * 0.026, 0, 0], { turn: [0, 0, k * 0.26] }),
      piece(box(0.066, 0.019, 0.03), color, [k * 0.036, 0, -0.012], { turn: [0, 0, -k * 0.38] }),
    ] },
    mouth: { at: [0.13, 0.226], laugh: [0.86, 0.95], rest: () => [
      stroke(0.085, 0.0105, 1.25, INK, [0.01, -0.008, 0], { tilt: 0.34 }),
      piece(box(0.011, 0.034, 0.012), INK, [0.086, 0.034, -0.016], { turn: [0, 0, 0.35] }),
    ], smile: () => [
      stroke(0.076, 0.0115, 1.9, INK, [0, -0.02, 0], { tilt: 0.12 }),
      ...sides.map(k => piece(box(0.011, 0.034, 0.012), INK, [k * 0.075, 0.026 + k * 0.01, -0.018], { turn: [0, 0, k * 0.4] })),
    ] },
    temper: { brow: [-0.008, 0.026], frown: [0.12, -0.1], tilt: -0.05 },
  },
  // Wide and square, a potato for a nose and all the hours of watch under the eyes.
  tomas: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.335, -0.005], { size: [1, 0.98, 0.93] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.2, 0.03], { size: [1.14, 0.85, 0.95] }),
      piece(cone(0.05, 0.16, 5), SKIN, [0, 0.33, 0.258], { turn: [-0.3, 0.63, 0] }),
      piece(ball(0.062, 12, 9), SKIN, [0, 0.272, 0.292], { size: [1.05, 0.9, 0.95] }),
      ...sides.map(k => piece(ball(0.032, 8, 6), SKIN, [k * 0.055, 0.26, 0.268])),
      ...sides.map(k => piece(ball(0.07, 10, 8), SKIN, [k * 0.145, 0.285, 0.165], { size: [1, 0.7, 0.8] })),
    ],
    lines: () => [
      ...sides.map(k => stroke(0.055, 0.0062, 1.35, INK, [k * 0.108, 0.318, 0.236])),
      ...sides.flatMap(k => [0.14, -0.22].map(lean => piece(box(0.05, 0.008, 0.01), INK, [k * 0.2, 0.368 + lean * 0.09, 0.17], { turn: [0, k * 0.8, k * lean] }))),
    ],
    eyes: { apart: 0.106, at: [0.372, 0.216], ball: 0.047, tall: 0.86, lid: 0.0, pupil: 0.028 },
    brow: { at: [0.437, 0.238], color: '#f4efe4', pieces: (k, color) => [
      piece(ball(0.036, 9, 7), color, [-k * 0.034, 0.002, 0.004], { size: [1.25, 0.82, 0.8] }),
      piece(ball(0.036, 9, 7), color, [k * 0.018, 0.004, 0.002], { size: [1.25, 0.86, 0.8] }),
      piece(cone(0.03, 0.1, 6), color, [k * 0.078, -0.016, -0.012], { turn: [0, k * 0.3, -k * 2.0] }),
    ] },
    mouth: { at: [0.152, 0.25], laugh: [0.95, 0.9], rest: () => [
      stroke(0.1, 0.0115, 0.95, INK, [0, 0.008, 0], { down: true }),
    ], smile: () => [stroke(0.07, 0.012, 1.7, INK, [0, -0.02, 0])] },
    temper: { brow: [-0.004, -0.004], frown: [0.14, 0.14], tilt: 0.03 },
    wound: 0.29,
  },
  // High cheeks and a wide jaw, one brow up: she has already done the sum and is
  // waiting for you to finish yours.
  ines: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.335, 0], { size: [0.91, 1.02, 0.93] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.185, 0.035], { size: [0.94, 0.9, 0.94] }),
      piece(ball(0.058, 10, 8), SKIN, [0, 0.045, 0.145], { size: [1.15, 0.72, 0.85] }),
      ...sides.map(k => piece(ball(0.082, 12, 9), SKIN, [k * 0.146, 0.268, 0.134], { size: [1, 0.62, 0.92] })),
      piece(cone(0.042, 0.17, 5), SKIN, [0, 0.33, 0.258], { turn: [-0.32, 0.63, 0] }),
      piece(ball(0.041, 10, 8), SKIN, [0, 0.277, 0.276], { size: [1.05, 0.82, 0.9] }),
      ...sides.map(k => piece(ball(0.029, 8, 6), SKIN, [k * 0.044, 0.27, 0.254], { size: [1.1, 0.85, 1] })),
    ],
    lines: () => [
      ...sides.map(k => piece(ball(0.0085, 6, 5), INK, [k * 0.024, 0.255, 0.3])),
      ...sides.map(k => piece(cone(0.011, 0.045, 4), INK, [k * 0.16, 0.386, 0.198], { turn: [0, 0, -k * 1.1] })),
    ],
    eyes: { apart: 0.096, at: [0.364, 0.218], ball: 0.054, tall: 0.84, lid: 0.017, pupil: 0.032 },
    brow: { at: [0.441, 0.236], color: INK, pieces: (k, color) => [
      piece(box(0.07, 0.024, 0.03), color, [-k * 0.027, -0.002, 0], { turn: [0, 0, k * 0.22] }),
      piece(box(0.064, 0.018, 0.03), color, [k * 0.034, -0.002, -0.012], { turn: [0, 0, -k * 0.38] }),
    ] },
    mouth: { at: [0.146, 0.23], laugh: [0.95, 0.95], rest: () => [
      stroke(0.088, 0.0115, 1.2, INK, [0.004, -0.004, 0], { tilt: 0.28 }),
      piece(box(0.012, 0.036, 0.012), INK, [0.09, 0.032, -0.018], { turn: [0, 0, 0.35] }),
      stroke(0.05, 0.0075, 0.9, INK, [0, -0.044, -0.006]),
    ], smile: () => [
      piece(slab(crescent(0.092, 0.056, 0.012), 0.02), INK, [0, 0.016, 0]),
      piece(slab(crescent(0.076, 0.036, 0.016), 0.018), EYE, [0, 0.009, 0.012]),
      piece(box(0.007, 0.028, 0.012), INK, [0, -0.012, 0.026]),
    ] },
    temper: { brow: [-0.004, 0.022], frown: [0.06, -0.12], tilt: 0.05 },
  },
  // A long jaw split at the chin, a nose somebody broke and a scar to show for it.
  bruno: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.355, 0], { size: [0.88, 1, 0.92] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.165, 0.035], { size: [1, 0.98, 0.94] }),
      piece(box(0.25, 0.1, 0.16), SKIN, [0, 0.05, 0.075]),
      ...sides.map(k => piece(ball(0.058, 10, 8), SKIN, [k * 0.038, 0.035, 0.168], { size: [0.9, 0.85, 0.8] })),
      piece(cone(0.048, 0.14, 5), SKIN, [0.01, 0.35, 0.252], { turn: [-0.26, 0.63, 0.2] }),
      piece(ball(0.034, 8, 6), SKIN, [0.02, 0.33, 0.272], { size: [1, 1, 0.9] }),
      piece(cone(0.056, 0.12, 5), SKIN, [0.0, 0.283, 0.275], { turn: [-0.3, 0.63, -0.24] }),
    ],
    lines: () => [
      piece(box(0.013, 0.145, 0.014), INK, [0.142, 0.275, 0.198], { turn: [0.1, 0.5, -0.3] }),
      ...[0.045, 0, -0.045].map(y => piece(box(0.05, 0.0105, 0.012), INK, [0.142 + y * 0.31, 0.275 + y, 0.2], { turn: [0.1, 0.5, 0.2] })),
      piece(box(0.011, 0.045, 0.012), INK, [0, 0.032, 0.214]),
    ],
    eyes: { apart: 0.083, at: [0.374, 0.218], ball: 0.046, tall: 0.82, lid: 0.006, pupil: 0.027 },
    brow: { at: [0.418, 0.24], color: INK, pieces: (k, color) => [
      piece(box(0.12, 0.04, 0.04), color, [k * 0.004, 0, 0]),
      piece(cone(0.02, 0.05, 5), color, [k * 0.082, 0.004, -0.01], { turn: [0, 0, -k * 1.4] }),
    ] },
    mouth: { at: [0.135, 0.236], laugh: [0.95, 0.88], rest: () => [
      stroke(0.13, 0.0115, 0.9, INK, [0, 0.01, 0], { down: true }),
      stroke(0.06, 0.007, 0.9, INK, [0, -0.034, -0.004]),
    ], smile: () => [
      stroke(0.1, 0.0115, 1.15, INK, [0.006, -0.01, 0], { tilt: 0.24 }),
    ] },
    temper: { brow: [0, 0], frown: [0.2, 0.2], tilt: 0, nod: 0.03 },
  },
  // Eighteen and a week in the army: all ears, freckles and good will.
  soldier: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.33, 0], { size: [0.88, 1, 0.92] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.185, 0.035], { size: [0.88, 0.9, 0.92] }),
      piece(ball(0.05, 10, 8), SKIN, [0, 0.045, 0.14], { size: [0.9, 0.7, 0.8] }),
      ...sides.map(k => piece(ball(0.086, 10, 8), SKIN, [k * 0.268, 0.292, -0.005], { size: [0.6, 1.05, 0.5], turn: [0, -k * 0.5, 0] })),
      ...sides.map(k => piece(ball(0.075, 10, 8), SKIN, [k * 0.125, 0.232, 0.15], { size: [1, 0.8, 0.8] })),
      piece(ball(0.047, 10, 8), SKIN, [0, 0.276, 0.262], { size: [0.95, 0.85, 1.1] }),
      piece(cone(0.036, 0.11, 5), SKIN, [0, 0.325, 0.246], { turn: [-0.3, 0.63, 0] }),
    ],
    lines: () => [
      ...sides.flatMap(k => [[0.1, 0.25, 0.226], [0.142, 0.262, 0.206]].map(at => piece(ball(0.0095, 6, 5), INK, [k * at[0], at[1], at[2]]))),
      // The first wound of the campaign: shaving.
      piece(box(0.082, 0.03, 0.012), PAPER, [0.098, 0.115, 0.206], { turn: [0.2, 0.42, 0.62] }),
      piece(box(0.03, 0.082, 0.012), PAPER, [0.098, 0.115, 0.206], { turn: [0.2, 0.42, 0.62] }),
    ],
    eyes: { apart: 0.096, at: [0.34, 0.214], ball: 0.056, tall: 1.12, lid: 0.052, pupil: 0.03 },
    brow: { at: [0.424, 0.24], color: WOOD, pieces: (k, color) => [piece(box(0.085, 0.02, 0.03), color, [0, 0, 0], { turn: [0, 0, 0] })] },
    mouth: { at: [0.142, 0.232], laugh: [0.92, 0.95], rest: () => [
      stroke(0.05, 0.0105, 1.0, INK, [-0.026, -0.004, 0]),
      stroke(0.05, 0.0105, 0.9, INK, [0.026, 0.002, 0], { down: true }),
    ], smile: () => [
      piece(slab(crescent(0.088, 0.062, 0.004), 0.02), INK, [0, 0.014, 0]),
      piece(slab(crescent(0.074, 0.04, 0.01), 0.018), EYE, [0, 0.008, 0.012]),
    ] },
    temper: { brow: [0.004, 0.012], frown: [-0.34, -0.34], tilt: 0.05 },
  },
  // A face that was in the wind too long, with its best tooth in front.
  raider: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.335, 0], { size: [0.92, 1, 0.92] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.18, 0.035], { size: [1.06, 0.9, 0.94] }),
      ...sides.map(k => piece(ball(0.08, 10, 8), SKIN, [k * 0.15, 0.255, 0.14], { size: [1, 0.62, 0.9] })),
      piece(cone(0.055, 0.2, 5), SKIN, [0, 0.32, 0.262], { turn: [-0.36, 0.63, 0] }),
      piece(ball(0.04, 9, 7), SKIN, [0, 0.262, 0.306], { size: [1, 1.1, 0.8] }),
    ],
    lines: () => [
      ...[[-0.175, 0.17], [-0.15, 0.13], [-0.19, 0.12], [0.175, 0.17], [0.15, 0.13], [0.19, 0.12]].map(([x, y]) => piece(box(0.008, 0.022, 0.01), INK, [x, y, 0.25 - Math.abs(x) * 0.55], { turn: [0, 0, x * 2] })),
    ],
    eyes: { apart: 0.1, at: [0.37, 0.232], ball: 0.05, tall: 0.86, lid: 0.004, pupil: 0.024 },
    brow: { at: [0.442, 0.242], color: INK, pieces: (k, color) => [piece(box(0.12, 0.032, 0.04), color), piece(cone(0.017, 0.06, 5), color, [k * 0.08, 0.008, -0.012], { turn: [0, 0, -k * 1.2] })] },
    mouth: { at: [0.158, 0.238], laugh: [1, 0.9], rest: () => [
      piece(slab(crescent(0.092, 0.05, -0.006), 0.02), INK, [0.01, 0.006, 0], { turn: [0, 0, 0.12] }),
      ...[-0.05, -0.022, 0.034].map(x => piece(box(0.024, 0.024, 0.014), EYE, [x, -0.012 + x * 0.12, 0.014], { turn: [0, 0, 0.12] })),
      piece(box(0.024, 0.026, 0.016), STRAW, [0.006, -0.012, 0.014], { turn: [0, 0, 0.12] }),
    ], smile: () => [
      piece(slab(crescent(0.108, 0.07, 0), 0.02), INK, [0.008, 0.016, 0], { turn: [0, 0, 0.12] }),
      ...[-0.054, -0.024, 0.038, 0.066].map(x => piece(box(0.026, 0.028, 0.014), EYE, [x, -0.006 + x * 0.12, 0.014], { turn: [0, 0, 0.12] })),
      piece(box(0.026, 0.03, 0.016), STRAW, [0.007, -0.008, 0.014], { turn: [0, 0, 0.12] }),
    ] },
    temper: { brow: [-0.012, 0.012], frown: [0.24, 0.1], tilt: -0.06, nod: 0.05 },
  },
  hermit: {
    flesh: () => [
      piece(ball(0.27, 18, 14), SKIN, [0, 0.33, 0], { size: [0.9, 1.05, 0.93] }),
      piece(ball(0.2, 14, 10), SKIN, [0, 0.2, 0.045], { size: [0.95, 0.85, 0.95] }),
      piece(cone(0.062, 0.19, 5), SKIN, [0, 0.315, 0.27], { turn: [-0.28, 0.63, 0] }),
    ],
    lines: () => [],
    eyes: { apart: 0.098, at: [0.375, 0.218], ball: 0.056, tall: 0.86, lid: 0.019, pupil: 0.031 },
    brow: { at: [0.45, 0.235], color: '#f4efe4', pieces: (k, color) => [piece(box(0.115, 0.03, 0.035), color)] },
    mouth: { at: [0.165, 0.238], laugh: [1, 1], rest: () => [stroke(0.105, 0.0105, 1.15, INK, [0, -0.005, 0])], smile: () => [stroke(0.105, 0.0105, 1.15, INK, [0, -0.005, 0], { tilt: 0.06 })] },
    temper: { brow: [0, 0], frown: [0, 0], tilt: 0 },
  },
};

// The open mouth of a laugh: dark, with the teeth and the tongue.
const laughPieces = () => [
  piece(slab(crescent(0.085, 0.105, 0.02), 0.02), INK),
  piece(box(0.115, 0.018, 0.012), EYE, [0, -0.022, 0.018]),
  piece(ball(0.034, 8, 6), RED, [0, -0.078, 0.012], { size: [1.1, 0.55, 0.5] }),
];

function buildHead(group, who, look) {
  const head = pivot(group, 0, 0.3, 0);
  const pieces = [
    piece(tube(0.11, 0.13, 0.16, 10), SKIN, [0, 0.03, -0.01]),
    ...look.flesh(),
    ...sides.map(k => piece(ball(0.055, 8, 6), SKIN, [k * 0.245, 0.31, 0], { size: [0.6, 1, 0.8] })),
    ...look.lines(),
    ...MARKS[who.mark](who.hair),
  ];
  if (!HELMETS.includes(who.hat)) pieces.push(piece(dome(0.283), who.hair, [0, 0.36, -0.025], { turn: [who.old ? -0.18 : -0.48, 0, 0], size: [0.94, 1, 0.98] }));
  solid(head, pieces);

  const { apart, at: [eyeY, eyeZ], ball: big, tall, lid: heavy, pupil: dot } = look.eyes;
  const eyes = sides.map((k, i) => {
    const open = pivot(head, k * apart, eyeY, eyeZ);
    solid(open, [
      piece(ball(big, 12, 8), EYE, [0, 0, 0], { size: [1, tall, 0.5] }),
      // The upper lid, and its lashes: without them they stare.
      piece(dome(big * 1.14), SKIN, [0, heavy, 0], { size: [1, tall * 0.84, 0.66] }),
      piece(tube(big * 1.2, big * 1.2, 0.013, 16), INK, [0, heavy - 0.003, 0], { size: [1, 1, 0.68] }),
    ]);
    const pupil = solid(open, [piece(ball(dot, 10, 8), INK, [0, 0, 0], { size: [1, 1, 0.5] })], { at: [0, Math.min(0, heavy - 0.012), big * 0.43] });
    // Shut: a curve that hangs when asleep or hurt and comes up when laughing.
    const lid = solid(head, [stroke(0.062, 0.0085, 1.7, INK, [0, 0.008, 0], { down: true })], { at: [k * apart, eyeY - 0.004, eyeZ + 0.026] });
    const brow = solid(head, look.brow.pieces(k, look.brow.color), { at: [k * apart, ...look.brow.at] });
    return { side: k, i, open, pupil, lid, brow };
  });
  const [lipsY, lipsAt] = look.mouth.at;
  const mouth = {
    flat: solid(head, look.mouth.rest(), { at: [0, lipsY, lipsAt] }),
    smile: solid(head, look.mouth.smile(), { at: [0, lipsY, lipsAt] }),
    crooked: solid(head, [stroke(0.07, 0.0115, 1.35, INK, [0, 0.006, 0], { down: true, tilt: 0.3 })], { at: [0, lipsY, lipsAt] }),
    open: solid(head, [piece(ball(0.05, 12, 8), INK)], { at: [0, lipsY - 0.005, lipsAt - 0.01] }),
    laugh: solid(head, laughPieces(), { at: [0, lipsY + 0.026, lipsAt - 0.012] }),
  };
  const bandage = solid(head, [piece(tube(look.wound || 0.262, look.wound || 0.262, 0.07, 14), PAPER, [0, 0, 0], { turn: [0, 0, 0.22] })], { at: [0, 0.455, 0] });
  const hat = solid(head, HATS[who.hat]());
  return { head, eyes, mouth, bandage, hat };
}

// ---- Tools ---------------------------------------------------------------------

const TOOLS = {
  // A brass spyglass at the right eye, held by a fist: it turns with the head.
  spyglass(head, sleeve) {
    const tool = pivot(head, 0.098, 0.375, 0.25);
    solid(tool, [
      piece(tube(0.052, 0.044, 0.2, 12), STRAW, [0, 0, 0.1], { turn: [Math.PI / 2, 0, 0] }),
      piece(tube(0.076, 0.064, 0.2, 12), RED, [0, 0, 0.28], { turn: [Math.PI / 2, 0, 0] }),
      piece(tube(0.092, 0.092, 0.045, 12), STRAW, [0, 0, 0.39], { turn: [Math.PI / 2, 0, 0] }),
      piece(ball(0.085, 10, 8), SKIN, [0.01, -0.05, 0.17]),
      piece(tube(0.08, 0.13, 0.62, 10), sleeve, [0.1, -0.38, 0.06], { turn: [0.25, 0, 0.3] }),
    ]);
    return () => {};
  },
  // A pickaxe over the shoulder that comes down in front.
  pick(group, sleeve) {
    const tool = pivot(group, 0.33, 0.05, 0.24);
    const arm = pivot(tool);
    solid(arm, [
      piece(ball(0.125, 10, 8), sleeve, [0, 0, 0]),
      piece(tube(0.075, 0.115, 0.32, 10), sleeve, [0, 0.15, 0]),
      piece(ball(0.085, 10, 8), SKIN, [0, 0.34, 0.02]),
      piece(tube(0.024, 0.028, 0.66, 7), WOOD, [0, 0.52, 0.03]),
      piece(ring(0.26, 0.04, 12, 1.9), STEEL, [0, 0.62, 0.03], { turn: [0, 0, 0.62], size: [1, 0.85, 1] }),
      piece(box(0.09, 0.11, 0.09), INK, [0, 0.84, 0.03]),
    ]);
    const chips = [0, 1, 2, 3].map(i => solid(group, [piece(box(0.05, 0.05, 0.05), i % 2 ? STRAW : INK, [0, 0, 0], { turn: [i, i, 0] })]));
    return blow => {
      arm.rotation.z = -0.28 + (1 - blow.lift) * 1.5;
      arm.rotation.x = (1 - blow.lift) * 0.5;
      chips.forEach((chip, i) => {
        const out = 1 - blow.hit;
        chip.visible = blow.hit > 0.05 && blow.lift === 0;
        chip.position.set(-0.16 - out * (0.12 + i * 0.07), 0.05 + Math.sin(out * Math.PI) * (0.18 + (i % 2) * 0.12), 0.42);
      });
    };
  },
};

// An axe that was for wood.
TOOLS.axe = (group, sleeve) => {
  const tool = pivot(group, -0.43, -0.06, 0.2);
  solid(tool, [
    piece(tube(0.02, 0.024, 0.78, 7), WOOD, [0, 0.27, 0]),
    piece(box(0.075, 0.13, 0.05), STEEL, [0, 0.55, 0]),
    piece(slab(blade(), 0.026), STEEL, [-0.02, 0.55, -0.013], { size: [1.35, 1.25, 1] }),
    ...[0.42, 0.45].map(y => piece(tube(0.029, 0.029, 0.014, 8), STRAW, [0, y, 0])),
    piece(ball(0.074, 10, 8), SKIN, [0.004, 0.06, 0.01], { size: [1, 1.05, 1] }),
    ...[0, 1, 2].map(i => piece(ball(0.028, 6, 5), SKIN, [0.0, 0.018 + i * 0.041, 0.065], { size: [1.7, 0.9, 0.9] })),
    piece(tube(0.075, 0.12, 0.32, 9), sleeve, [0.05, -0.13, -0.03], { turn: [0.1, 0, 0.26] }),
  ]);
  return blow => { tool.rotation.z = 0.1 - (blow?.lift ?? 0.4) * 0.16; };
};

// The spear of whoever stands guard: always in hand, and it strikes the ground.
TOOLS.spear = (group, sleeve) => {
  const tool = pivot(group, -0.45, 0, 0.12);
  solid(tool, [
    piece(tube(0.02, 0.02, 1.3, 7), WOOD, [0, 0.14, 0]),
    piece(cone(0.062, 0.2, 4), STEEL, [0, 0.87, 0], { size: [1, 1, 0.45] }),
    piece(tube(0.034, 0.03, 0.05, 8), STRAW, [0, 0.765, 0]),
    piece(box(0.17, 0.115, 0.014), RED, [-0.09, 0.685, 0]),
    piece(ball(0.072, 10, 8), SKIN, [0.004, 0.02, 0.02], { size: [1, 1.05, 1] }),
    ...[0, 1, 2].map(i => piece(ball(0.027, 6, 5), SKIN, [0.0, -0.022 + i * 0.04, 0.075], { size: [1.7, 0.9, 0.9] })),
    piece(tube(0.07, 0.11, 0.34, 9), sleeve, [0.055, -0.17, -0.03], { turn: [0.1, 0, 0.28] }),
  ]);
  return blow => { tool.position.y = (blow?.lift ?? 0) * 0.07; };
};

// Hers is a mate: it goes round, and nobody hurries it.
TOOLS.mate = group => {
  const tool = pivot(group, 0.2, 0.0, 0.34);
  solid(tool, [
    piece(ball(0.082, 10, 8), WOOD, [0, 0, 0], { size: [1, 1.1, 1] }),
    piece(ring(0.055, 0.014, 12), STEEL, [0, 0.082, 0], { turn: [Math.PI / 2, 0, 0] }),
    piece(ball(0.052, 8, 5), GREEN, [0, 0.075, 0], { size: [1, 0.4, 1] }),
    piece(tube(0.011, 0.011, 0.23, 6), STEEL, [-0.035, 0.17, -0.02], { turn: [-0.25, 0, 0.35] }),
    piece(ball(0.075, 9, 7), SKIN, [0.06, -0.035, 0.03], { size: [0.9, 1.1, 1] }),
    ...[0, 1, 2].map(i => piece(ball(0.028, 6, 5), SKIN, [-0.005, -0.055 + i * 0.042, 0.075], { size: [1.6, 0.9, 0.9] })),
    piece(tube(0.075, 0.13, 0.34, 9), GREEN, [0.17, -0.17, -0.03], { turn: [0.1, 0, 0.75] }),
  ]);
  // sip: 0 on her lap, 1 at her lips.
  return sip => {
    const up = sip?.lift ?? 0;
    tool.position.set(0.2 - up * 0.1, up * 0.27, 0.34 + up * 0.04);
    tool.rotation.z = up * 0.2;
  };
};

// ---- Gestures ------------------------------------------------------------------
// Each mood says where the head turns (yaw, nod, tilt), where the eyes go, how
// shut they are and what the mouth does. Whatever it leaves out is at rest.

const REST = { yaw: 0, nod: 0, tilt: 0, look: 0, shut: 0, merry: false, wink: 0, temper: 1, brow: 0, frown: 0, mouth: 'flat', open: 0, up: 0, side: 0, breath: 0, hatUp: 0, bandage: false, tool: false };
const TO_YOU = rad(20); // the camera stands 20 degrees to the side

const MOODS = {
  calm(t, seed) {
    const look = glance(t, seed);
    return { yaw: glance(t - 0.16, seed) * 0.24, look: look * 0.5, nod: wave(t, 5.1, 0.2) * 0.03, shut: blink(t, seed), brow: Math.abs(look) > 0.8 ? 0.012 : 0, breath: wave(t, 3.2) };
  },
  chosen(t, seed) {
    const nod = bump(t, 0.35, 0.36) * 0.2 + bump(t, 0.72, 0.3) * 0.1;
    return { yaw: TO_YOU * smooth(t / 0.25), nod, shut: t < 0.3 ? 0 : blink(t, seed + 2), brow: 0.02 + bump(t, 0, 0.5) * 0.02, mouth: 'smile', breath: wave(t, 3) };
  },
  spyglass(t, seed) {
    const far = glance(t * 0.7, seed + 4);
    return { side: 0.1, yaw: -0.72 + far * 0.3, nod: -0.05 + wave(t, 4) * 0.02, tilt: 0.05, wink: 1, brow: 0.015, breath: wave(t, 3.4), tool: true };
  },
  pick(t) {
    const blow = swing(t);
    return { side: -0.05, yaw: 0.1 - blow.lift * 0.12, nod: 0.12 + (1 - blow.lift) * 0.22 + blow.hit * 0.06, tilt: blow.lift * -0.1, up: blow.lift * 0.03 - blow.hit * 0.03, shut: blow.hit > 0.5 ? 1 : 0, frown: 0.2, mouth: blow.hit > 0.2 ? 'open' : 'flat', open: 0.35, breath: blow.lift, tool: true, blow };
  },
  // On guard: eyes left, eyes right, and the spear down on the ground.
  spear(t, seed) {
    const blow = swing(t, 2.6);
    const far = glance(t * 0.8, seed + 3);
    return { yaw: far * 0.55, look: far * 0.6, nod: blow.hit * 0.04, up: blow.hit * -0.012, shut: blink(t, seed), brow: 0.006, temper: 0.4, frown: 0.1, breath: wave(t, 3), blow };
  },
  // Now and then she takes a sip and thinks it over.
  mate(t, seed) {
    const x = t % 6.5;
    const lift = smooth((x - 1.4) / 0.6) * (1 - smooth((x - 3.5) / 0.6));
    const look = glance(t, seed);
    return { yaw: 0.08 + glance(t - 0.16, seed) * 0.16 * (1 - lift), look: look * 0.5 * (1 - lift), nod: 0.04 + lift * 0.05 + wave(t, 5) * 0.02, shut: lift > 0.8 ? 1 : blink(t, seed), brow: lift * 0.02, mouth: lift > 0.6 ? 'open' : 'smile', open: 0.05, breath: wave(t, 3.6), tool: true, blow: { lift } };
  },
  hit(t, seed) {
    const hard = 1 - smooth(t / 0.8);
    return { yaw: 0.1 + shudder(t) * 0.35, nod: -0.22 * hard, tilt: shudder(t) * 0.3, side: shudder(t) * 0.09, shut: t < 0.55 ? 1 : blink(t, seed), frown: 0.35, brow: -0.02, temper: 0.2, mouth: 'open', open: 0.3 + hard * 0.6, hatUp: bump(t, 0, 0.42) * 0.08, breath: wave(t, 1.4) };
  },
  weak(t, seed) {
    const breath = wave(t, 1.5);
    const raise = bump(t % 7, 4.2, 1.7); // now and then looks up, and cannot hold it
    return { yaw: 0.12 + raise * 0.16, nod: 0.26 - raise * 0.2 + breath * 0.03, tilt: 0.13, look: -0.2, shut: Math.max(blink(t, seed), 0.35), wink: 1, frown: -0.32, brow: -0.012, temper: 0, mouth: 'crooked', breath: breath * 2, bandage: true };
  },
  // Worried: the brows go up in the middle, and the eyes from one side to the other.
  think(t, seed) {
    const look = glance(t * 1.5, seed + 1);
    return { yaw: 0.2 + look * 0.1, look: look * 0.7, nod: 0.05 + wave(t, 2.4) * 0.02, shut: blink(t, seed), frown: -0.34, brow: 0.014, temper: 0, mouth: 'crooked', breath: wave(t, 1.8) * 1.4 };
  },
  fallen(t) {
    const down = smooth(t / 0.7);
    return { nod: 0.3 * down, tilt: 0.3 * down, yaw: 0.1, up: -0.78 * down * down, shut: 1, temper: 0, mouth: 'crooked', hatUp: 0.62 * down * down * (1 - smooth((t - 0.6) / 0.32)) };
  },
  talk(t, seed) {
    const speaking = chance(Math.floor(t / 0.9), seed + 6) > 0.2;
    const open = speaking ? Math.max(0, wave(t, 0.43) * 0.6 + wave(t, 1.03) * 0.5) : 0;
    return { yaw: 0.26 + glance(t, seed) * 0.06, nod: wave(t, 1.1) * 0.05, brow: 0.015 * Math.max(0, wave(t, 2.1)), shut: blink(t, seed), mouth: open > 0.12 ? 'open' : 'flat', open, breath: wave(t, 3) };
  },
  cheer(t) {
    const hop = Math.abs(wave(t, 0.9));
    return { yaw: 0.24, nod: -0.16, tilt: wave(t, 0.9) * 0.1, up: hop * 0.05, shut: wave(t, 0.9) > 0.2 ? 1 : 0, merry: true, brow: 0.035, temper: 0.3, mouth: 'laugh', open: hop, breath: hop, hatUp: hop > 0.8 ? 0.02 : 0 };
  },
};

MOODS.axe = MOODS.spear;
MOODS.lit = MOODS.talk; // the hermit, glad somebody came
MOODS.done = MOODS.calm;

const OTHERS = { hermit: HERMIT, soldier: SOLDIER, raider: RAIDER };

/** The portrait of a person: { group, frame, skin, pose(mood, seconds) }. */
export function person(name, seed = 0) {
  const who = OTHERS[name] || PEOPLE[name];
  const group = new THREE.Group();
  const body = buildBody(group, who.coat);
  const look = FACES[name] || FACES.hermit;
  const { head, eyes, mouth, bandage, hat } = buildHead(group, who, look);
  const { temper } = look;
  const [laughWide, laughHigh] = look.mouth.laugh;
  const browY = look.brow.at[0];
  const holding = pivot(who.tool === 'spyglass' ? head : group);
  const work = TOOLS[who.tool](holding, SLEEVES[who.coat]);

  return {
    group,
    skin: who.skin,
    // Room over the tallest hat, its ink included; the coat ends at the lower edge.
    frame: { at: [0, who.old ? 0.63 : 0.55, 0.02], half: who.old ? 0.67 : 0.6, fov: 20, yaw: 20, pitch: 2 },
    pose(mood, t) {
      const gesture = MOODS[mood === 'work' || (who.tool === 'mate' && mood === 'calm') ? who.tool : mood] || MOODS.calm;
      const face = { ...REST, ...gesture(t, seed) };
      body.scale.y = 1 + face.breath * 0.028;
      group.position.set(face.side, face.up, 0);
      head.position.y = 0.3 + face.breath * 0.01;
      head.rotation.set(face.nod + (temper.nod || 0) * face.temper, face.yaw, face.tilt + temper.tilt * face.temper);
      for (const eye of eyes) {
        const shut = face.wink && eye.side < 0 ? 1 : face.shut;
        eye.open.visible = shut < 0.85;
        eye.lid.visible = shut >= 0.85;
        eye.lid.scale.y = face.merry ? 1 : -0.6;
        eye.open.scale.y = 1 - Math.min(shut, 0.85);
        eye.pupil.position.x = face.look * 0.05;
        eye.brow.position.y = browY + face.brow + temper.brow[eye.i] * face.temper;
        eye.brow.rotation.z = eye.side * (face.frown + temper.frown[eye.i] * face.temper);
      }
      const lips = mouth[face.mouth] ? face.mouth : 'flat';
      for (const [kind, mesh] of Object.entries(mouth)) mesh.visible = kind === lips;
      mouth.open.scale.set(1.05 - face.open * 0.25, 0.3 + face.open * 0.8, 0.45);
      mouth.laugh.scale.set(laughWide, laughHigh * (0.85 + face.open * 0.25), 1);
      bandage.visible = face.bandage;
      hat.position.y = face.hatUp;
      hat.rotation.z = mood === 'fallen' ? -0.22 * smooth((t - 0.5) / 0.4) : 0;
      holding.visible = face.tool || Boolean(who.armed);
      if (holding.visible) work(face.blow);
    },
  };
}

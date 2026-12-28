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

export const PEOPLE = Object.freeze({
  alba: { skin: 'tan', hair: '#3a2a1c', hat: 'brim', mark: 'braids', tool: 'spyglass', coat: 'cape' },
  tomas: { skin: 'fair', hair: '#e9e2d2', hat: 'cap', mark: 'beard', tool: 'spyglass', coat: 'reefer' },
  ines: { skin: 'dark', hair: '#241a14', hat: 'scarf', mark: 'hoops', tool: 'pick', coat: 'overalls' },
  bruno: { skin: 'fair', hair: '#2a211a', hat: 'helmet', mark: 'moustache', tool: 'pick', coat: 'plates' },
});

// Who lives on the island and is nobody's: the hermit. Not one of the four, and
// never on the board: there one sees her hut (parajes.js).
export const HERMIT = Object.freeze({ skin: 'tan', hair: '#f4efe4', hat: 'bun', mark: 'glasses', tool: 'mate', coat: 'poncho', old: true });

const sides = [-1, 1];

// ---- Hats ----------------------------------------------------------------------
// In the space of the head: the origin is the base of the neck, the centre of
// the head is at HEAD.y and its radius is HEAD.radius.
const HEAD = Object.freeze({ y: 0.33, radius: 0.27 });

const HATS = {
  brim: () => [
    piece(tube(0.4, 0.4, 0.026, 18), STRAW, [0, 0.525, -0.03], { turn: [-0.2, 0, 0.04], size: [1.05, 1, 0.92] }),
    piece(tube(0.19, 0.25, 0.19, 14), STRAW, [0, 0.615, -0.045], { turn: [-0.2, 0, 0.04] }),
    piece(tube(0.218, 0.238, 0.062, 14), COAT, [0, 0.632, -0.048], { turn: [-0.2, 0, 0.04] }),
  ],
  helmet: () => [
    piece(dome(0.305), STEEL, [0, 0.41, -0.01]),
    piece(tube(0.325, 0.335, 0.045, 16), STEEL, [0, 0.42, 0]),
    piece(box(0.045, 0.12, 0.42), COAT, [0, 0.69, -0.02]),
  ],
  cap: () => [
    piece(tube(0.3, 0.27, 0.12, 14), COAT, [0, 0.55, -0.01]),
    piece(tube(0.2, 0.2, 0.02, 12), INK, [0, 0.5, 0.17], { turn: [0.18, 0, 0], size: [1, 1, 0.75] }),
    piece(ball(0.035, 8, 6), STRAW, [0, 0.56, 0.275]),
  ],
  scarf: () => [
    piece(dome(0.295), RED, [0, 0.38, -0.02], { turn: [-0.3, 0, 0] }),
    piece(cone(0.07, 0.2, 6), RED, [0.24, 0.4, -0.18], { turn: [0.4, 0, -2.2] }),
    ...[[-0.1, 0.62], [0.09, 0.64], [0, 0.55]].map(([x, y]) => piece(ball(0.022, 6, 5), PAPER, [x, y, 0.19 - (y - 0.55) * 0.9])),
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
  braids: hair => sides.flatMap(k => [0, 1, 2, 3].map(i => piece(ball(0.062 - i * 0.007, 8, 6), hair, [k * (0.25 + i * 0.012), 0.24 - i * 0.085, 0.06 + i * 0.035]))),
  moustache: hair => sides.map(k => piece(cone(0.036, 0.17, 7), hair, [k * 0.075, 0.212, 0.245], { turn: [0, 0, -k * 1.85] })),
  beard: hair => [
    piece(ball(0.215, 14, 8), hair, [0, 0.13, 0.03], { size: [0.95, 0.85, 0.9] }),
    ...sides.map(k => piece(cone(0.04, 0.16, 7), hair, [k * 0.07, 0.215, 0.248], { turn: [0, 0, -k * 1.95] })),
  ],
  hoops: hair => [
    ...sides.map(k => piece(ring(0.045, 0.012, 12), STRAW, [k * 0.262, 0.225, 0.01])),
    piece(ball(0.12, 8, 6), hair, [0, 0.3, -0.26]),
  ],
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
const SKIN_SEEN = { fair: '#e6bf96', tan: '#c98f5c', dark: '#8f5838' };

/** The head of a person for a figure of the board: one geometry, its centre at 0 and its radius 1. */
export function headOf(name) {
  const who = PEOPLE[name];
  if (!who) return null;
  const skin = SKIN_SEEN[who.skin];
  const pieces = [
    piece(ball(0.27, 9, 7), skin, [0, 0.33, 0], { size: [0.92, 1, 0.94] }),
    piece(ball(0.2, 8, 6), skin, [0, 0.2, 0.045]),
    piece(cone(0.07, 0.2, 4), skin, [0, 0.31, 0.27], { turn: [-0.28, 0.78, 0] }),
    ...sides.map(k => piece(ball(0.045, 6, 5), INK, [k * 0.1, 0.385, 0.235])),
    ...HATS[who.hat](),
    ...MARKS[who.mark](who.hair),
  ];
  if (who.hat !== 'helmet') pieces.push(piece(dome(0.28), who.hair, [0, 0.33, -0.03], { turn: [-0.18, 0, 0] }));
  const geometry = merged(pieces);
  geometry.translate(0, -HEAD.y, 0);
  geometry.scale(1 / HEAD.radius, 1 / HEAD.radius, 1 / HEAD.radius);
  return geometry;
}

// ---- The bust ------------------------------------------------------------------

// Nobody dresses alike: the clothes say what each one does before the face is
// seen. Blue is the colour of the four, and each wears it somewhere else.
const COATS = {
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
    ...sides.map(k => piece(ball(0.13, 10, 8), PAPER, [k * 0.31, 0.09, 0], { size: [1, 1.05, 1] })),
    ...sides.map(k => piece(tube(0.108, 0.108, 0.05, 10), COAT, [k * 0.4, -0.06, 0.01], { turn: [0, 0, k * 0.4] })),
    ...sides.map(k => piece(tube(0.085, 0.08, 0.26, 10), SKIN, [k * 0.43, -0.16, 0.02], { turn: [0, 0, k * 0.15] })),
    piece(box(0.4, 0.3, 0.05), COAT, [0, -0.09, 0.265], { turn: [-0.2, 0, 0] }),
    piece(box(0.18, 0.13, 0.03), STRAW, [0, -0.07, 0.297], { turn: [-0.2, 0, 0] }),
    piece(tube(0.014, 0.014, 0.17, 6), RED, [0.045, 0.01, 0.312], { turn: [-0.2, 0, -0.12] }),
    piece(box(0.075, 0.33, 0.035), COAT, [-0.155, 0.13, 0.2], { turn: [-0.62, 0, 0.1] }),
    piece(ball(0.03, 8, 6), STRAW, [-0.155, 0.035, 0.28]),
    piece(box(0.07, 0.13, 0.03), COAT, [0.2, 0.0, 0.29], { turn: [-0.2, 0, -0.75] }),
    piece(ring(0.125, 0.032, 14), PAPER, [0, 0.215, 0.02], { turn: [Math.PI / 2 - 0.25, 0, 0] }),
  ],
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
const SLEEVES = { cape: PAPER, reefer: COAT, overalls: PAPER, plates: COAT, poncho: GREEN };

function buildBody(group, coat) {
  const body = pivot(group);
  solid(body, COATS[coat]());
  return body;
}

// The open mouth of a laugh: dark, with the teeth and the tongue.
function laughPieces() {
  const lips = new THREE.Shape();
  lips.moveTo(-0.085, 0);
  lips.quadraticCurveTo(0, -0.02, 0.085, 0);
  lips.quadraticCurveTo(0.055, -0.1, 0, -0.105);
  lips.quadraticCurveTo(-0.055, -0.1, -0.085, 0);
  return [
    piece(slab(lips, 0.02), INK),
    piece(box(0.115, 0.018, 0.012), EYE, [0, -0.022, 0.018]),
    piece(ball(0.034, 8, 6), RED, [0, -0.078, 0.012], { size: [1.1, 0.55, 0.5] }),
  ];
}

function buildHead(group, who) {
  const head = pivot(group, 0, 0.3, 0);
  const pieces = [
    piece(tube(0.11, 0.13, 0.16, 10), SKIN, [0, 0.03, -0.01]),
    piece(ball(0.27, 18, 14), SKIN, [0, 0.33, 0], { size: [0.9, 1.05, 0.93] }),
    piece(ball(0.2, 14, 10), SKIN, [0, 0.2, 0.045], { size: [0.95, 0.85, 0.95] }),
    piece(cone(0.062, 0.19, 5), SKIN, [0, 0.315, 0.27], { turn: [-0.28, 0.63, 0] }),
    ...sides.map(k => piece(ball(0.055, 8, 6), SKIN, [k * 0.245, 0.31, 0], { size: [0.6, 1, 0.8] })),
    ...MARKS[who.mark](who.hair),
  ];
  if (who.hat !== 'helmet') pieces.push(piece(dome(0.283), who.hair, [0, 0.36, -0.025], { turn: [-0.18, 0, 0], size: [0.94, 1, 0.98] }));
  solid(head, pieces);

  const eyes = sides.map(k => {
    const open = pivot(head, k * 0.098, 0.375, 0.218);
    solid(open, [
      piece(ball(0.056, 12, 8), EYE, [0, 0, 0], { size: [1, 0.86, 0.5] }),
      // The upper lid, and its lashes: without them they stare.
      piece(dome(0.064), SKIN, [0, 0.019, 0], { size: [1, 0.72, 0.66] }),
      piece(tube(0.067, 0.067, 0.013, 16), INK, [0, 0.016, 0], { size: [1, 1, 0.68] }),
    ]);
    const pupil = solid(open, [piece(ball(0.031, 10, 8), INK, [0, 0, 0], { size: [1, 1, 0.5] })], { at: [0, 0, 0.024] });
    const lid = solid(head, [piece(box(0.1, 0.015, 0.02), INK)], { at: [k * 0.098, 0.37, 0.245] });
    const brow = solid(head, [piece(box(0.115, 0.03, 0.035), who.mark === 'beard' ? '#8b8272' : who.old ? who.hair : INK)], { at: [k * 0.1, 0.45, 0.235] });
    return { side: k, open, pupil, lid, brow };
  });
  const lipsAt = who.mark === 'beard' ? 0.245 : 0.232;
  const mouth = {
    flat: solid(head, [piece(ring(0.105, 0.0105, 14, 1.15), INK, [0, 0.1, 0], { turn: [0, 0, Math.PI * 1.5 - 0.575], size: [1, 1, 1] })], { at: [0, 0.165, lipsAt + 0.006] }),
    open: solid(head, [piece(ball(0.05, 12, 8), INK)], { at: [0, 0.16, lipsAt - 0.004] }),
    laugh: solid(head, laughPieces(), { at: [0, 0.19, 0.225] }),
  };
  const bandage = solid(head, [piece(tube(0.262, 0.262, 0.07, 14), PAPER, [0, 0, 0], { turn: [0, 0, 0.22] })], { at: [0, 0.455, 0] });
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

const REST = { yaw: 0, nod: 0, tilt: 0, look: 0, shut: 0, wink: 0, brow: 0, frown: 0, mouth: 'flat', open: 0, up: 0, side: 0, breath: 0, hatUp: 0, bandage: false, tool: false };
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
  // Now and then she takes a sip and thinks it over.
  mate(t, seed) {
    const x = t % 6.5;
    const lift = smooth((x - 1.4) / 0.6) * (1 - smooth((x - 3.5) / 0.6));
    const look = glance(t, seed);
    return { yaw: 0.08 + glance(t - 0.16, seed) * 0.16 * (1 - lift), look: look * 0.5 * (1 - lift), nod: 0.04 + lift * 0.05 + wave(t, 5) * 0.02, shut: lift > 0.8 ? 1 : blink(t, seed), brow: lift * 0.02, mouth: lift > 0.6 ? 'open' : 'smile', open: 0.05, breath: wave(t, 3.6), tool: true, blow: { lift } };
  },
  hit(t, seed) {
    const hard = 1 - smooth(t / 0.8);
    return { yaw: 0.1 + shudder(t) * 0.35, nod: -0.22 * hard, tilt: shudder(t) * 0.3, side: shudder(t) * 0.09, shut: t < 0.55 ? 1 : blink(t, seed), frown: 0.35, brow: -0.02, mouth: 'open', open: 0.3 + hard * 0.6, hatUp: bump(t, 0, 0.42) * 0.08, breath: wave(t, 1.4) };
  },
  weak(t, seed) {
    const breath = wave(t, 1.5);
    const raise = bump(t % 7, 4.2, 1.7); // now and then looks up, and cannot hold it
    return { yaw: 0.12 + raise * 0.16, nod: 0.26 - raise * 0.2 + breath * 0.03, tilt: 0.13, look: -0.2, shut: Math.max(blink(t, seed), 0.35), wink: 1, frown: -0.32, brow: -0.012, mouth: 'crooked', breath: breath * 2, bandage: true };
  },
  fallen(t) {
    const down = smooth(t / 0.7);
    return { nod: 0.3 * down, tilt: 0.3 * down, yaw: 0.1, up: -0.78 * down * down, shut: 1, mouth: 'flat', hatUp: 0.62 * down * down * (1 - smooth((t - 0.6) / 0.32)) };
  },
  talk(t, seed) {
    const speaking = chance(Math.floor(t / 0.9), seed + 6) > 0.2;
    const open = speaking ? Math.max(0, wave(t, 0.43) * 0.6 + wave(t, 1.03) * 0.5) : 0;
    return { yaw: 0.26 + glance(t, seed) * 0.06, nod: wave(t, 1.1) * 0.05, brow: 0.015 * Math.max(0, wave(t, 2.1)), shut: blink(t, seed), mouth: open > 0.12 ? 'open' : 'flat', open, breath: wave(t, 3) };
  },
  cheer(t) {
    const hop = Math.abs(wave(t, 0.9));
    return { yaw: 0.24, nod: -0.16, tilt: wave(t, 0.9) * 0.1, up: hop * 0.05, shut: wave(t, 0.9) > 0.2 ? 1 : 0, brow: 0.035, mouth: 'laugh', open: hop, breath: hop, hatUp: hop > 0.8 ? 0.02 : 0 };
  },
};

MOODS.lit = MOODS.talk; // the hermit, glad somebody came
MOODS.done = MOODS.calm;

/** The portrait of a person: { group, frame, skin, pose(mood, seconds) }. */
export function person(name, seed = 0) {
  const who = name === 'hermit' ? HERMIT : PEOPLE[name];
  const group = new THREE.Group();
  const body = buildBody(group, who.coat);
  const { head, eyes, mouth, bandage, hat } = buildHead(group, who);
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
      head.rotation.set(face.nod, face.yaw, face.tilt);
      for (const eye of eyes) {
        const shut = face.wink && eye.side < 0 ? 1 : face.shut;
        eye.open.visible = shut < 0.85;
        eye.lid.visible = shut >= 0.85;
        eye.open.scale.y = 1 - Math.min(shut, 0.85);
        eye.pupil.position.x = face.look * 0.05;
        eye.brow.position.y = 0.45 + face.brow;
        eye.brow.rotation.z = eye.side * face.frown;
      }
      const lips = face.mouth === 'open' || face.mouth === 'laugh' ? face.mouth : 'flat';
      for (const [kind, mesh] of Object.entries(mouth)) mesh.visible = kind === lips;
      mouth.flat.rotation.z = face.mouth === 'crooked' ? -0.16 : face.mouth === 'smile' ? 0.06 : 0;
      mouth.open.scale.set(1.05 - face.open * 0.25, 0.3 + face.open * 0.8, 0.45);
      mouth.laugh.scale.y = 0.85 + face.open * 0.25;
      bandage.visible = face.bandage;
      hat.position.y = face.hatUp;
      hat.rotation.z = mood === 'fallen' ? -0.22 * smooth((t - 0.5) / 0.4) : 0;
      holding.visible = face.tool;
      if (face.tool) work(face.blow);
    },
  };
}

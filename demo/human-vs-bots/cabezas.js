// The four rivals, small: the head each of them puts on its robots. A robot is
// seen from above and from afar, so the head is most of it and looks up at
// whoever plays; on a portrait it looks straight ahead. The same four faces as
// the big ones (rivales.js), in the plain inks of the board.

import { ball, box, dome, piece, ring, tube } from './hecho.js';

const sides = [-1, 1];
const FRONT = [Math.PI / 2, 0, 0]; // a tube that faces the front

const RED = '#cf3a2c';
const STEEL = '#8b959c';
const PALE = '#c3ccd1';
const PLATE = '#5d676f';
const DARK = '#23272b';
const EYES = '#f1dda0';
const WOOD = '#8a5a34';
const PLANK = '#d9b04a';

// Standing on its neck at the origin and looking toward +z. eyes: the ink of its lamps.
const HEADS = {
  // A flat crate of a head with two round lenses, one a little lower.
  balanced: eyes => ({
    head: [
      piece(box(0.35, 0.26, 0.23), STEEL, [0, 0.15, 0]),
      piece(box(0.4, 0.055, 0.28), RED, [0, 0.3, 0]),
      piece(box(0.17, 0.035, 0.02), DARK, [0, 0.058, 0.118]),
      ...sides.map(k => piece(tube(0.088, 0.088, 0.07, 12), DARK, [k * 0.093, 0.175 - k * 0.01, 0.125], { turn: FRONT })),
      ...sides.map(k => piece(ball(0.036, 7, 5), PLATE, [k * 0.19, 0.15, 0])),
    ],
    lamps: sides.map(k => piece(tube(0.056, 0.056, 0.03, 12), eyes, [k * 0.093, 0.175 - k * 0.01, 0.152], { turn: FRONT })),
  }),
  // A wedge between two horns that curl forward.
  aggressive: eyes => ({
    head: [
      piece(tube(0.2, 0.105, 0.28, 4), RED, [0, 0.15, 0], { turn: [0, Math.PI / 4, 0], size: [1, 1, 0.84] }),
      piece(box(0.3, 0.06, 0.25), PLATE, [0, 0.3, 0]),
      piece(tube(0.062, 0.05, 0.15, 6), STEEL, [0, 0.075, 0.115], { turn: [0.25, 0, 0] }),
      ...sides.flatMap(k => [
        piece(tube(0.052, 0.06, 0.1, 8), DARK, [k * 0.17, 0.26, -0.01], { turn: [0, 0, Math.PI / 2] }),
        piece(ring(0.098, 0.043, 11, Math.PI * 1.25), PALE, [k * 0.235, 0.215, 0.012], { turn: [0.15, k > 0 ? -0.5 : Math.PI + 0.5, -0.7] }),
      ]),
    ],
    lamps: sides.map(k => piece(box(0.115, 0.045, 0.03), eyes, [k * 0.078, 0.2, 0.128], { turn: [-0.2, 0, k * 0.42] })),
  }),
  // A turret: a round wall, a red lid and a slit from side to side.
  defensive: eyes => ({
    head: [
      piece(tube(0.185, 0.215, 0.2, 12), STEEL, [0, 0.12, 0]),
      piece(tube(0.222, 0.222, 0.035, 12), PLATE, [0, 0.035, 0]),
      piece(dome(0.195), RED, [0, 0.215, 0], { size: [1, 0.72, 1] }),
      piece(box(0.3, 0.105, 0.1), DARK, [0, 0.155, 0.15]),
      piece(tube(0.022, 0.026, 0.07, 6), DARK, [0, 0.375, -0.01]),
      piece(box(0.15, 0.05, 0.05), PALE, [0, 0.42, 0]),
    ],
    lamps: [piece(box(0.24, 0.05, 0.02), eyes, [0, 0.158, 0.205])],
  }),
  // Seven cells and not one face.
  swarm: eyes => {
    const at = Array.from({ length: 7 }, (_, i) => (i === 6 ? [0, 0.19] : [Math.cos((i * Math.PI) / 3) * 0.14, 0.19 + Math.sin((i * Math.PI) / 3) * 0.14]));
    return {
      head: [
        piece(tube(0.05, 0.06, 0.1, 7), DARK, [0, 0.03, -0.02]),
        ...at.flatMap(([x, y], i) => [
          piece(tube(0.076, 0.066, 0.17 - (i % 2) * 0.03, 6), i % 2 ? STEEL : RED, [x, y, 0], { turn: FRONT }),
          piece(tube(0.05, 0.05, 0.02, 8), DARK, [x, y, 0.088 - (i % 2) * 0.015], { turn: FRONT }),
        ]),
      ],
      lamps: at.map(([x, y], i) => piece(tube(0.03, 0.03, 0.02, 7), eyes, [x, y, 0.098 - (i % 2) * 0.015], { turn: FRONT })),
    };
  },
};

export const STYLES = Object.freeze(Object.keys(HEADS));

/**
 * The pieces of a head on the neck of the robot of figuras3d.js. up: how much it
 * looks up, in radians. lamps: only its lights, a hair in front, in that ink.
 */
export function robotHead(style, { up = 0, lamps = null } = {}) {
  const { head, lamps: lit } = (HEADS[style] || HEADS.balanced)(lamps || EYES);
  return (lamps ? lit.map(part => part.translate(0, 0, 0.004)) : [...head, ...lit]).map(part => part.rotateX(-up).translate(-0.031, 0.8, 0.03));
}

// Where each of them has the eye it loses, and how large the planks are.
const LOST = { balanced: [0.093, 0.165, 0.176, 0.2], aggressive: [0.078, 0.2, 0.155, 0.17], defensive: [0.075, 0.158, 0.222, 0.17], swarm: [0.07, 0.3, 0.112, 0.2] };

/** What a robot wears on its head once it has had the worst of it. */
export function robotHurt(style, { up = 0 } = {}) {
  const [x, y, z, long] = LOST[style] || LOST.balanced;
  return [
    piece(box(long, 0.05, 0.022), WOOD, [x, y, z], { turn: [0, 0, 0.62] }),
    piece(box(long, 0.05, 0.022), PLANK, [x, y, z + 0.016], { turn: [0, 0, -0.7] }),
    ...sides.map(k => piece(ball(0.012, 5, 4), DARK, [x + k * long * 0.3, y + k * long * 0.22, z + 0.02])),
    // A spring that has come out.
    ...[0, 1, 2, 3].map(i => piece(ring(0.032, 0.009, 9), PALE, [-0.1 - i * 0.012, 0.34 + i * 0.036, -0.02], { turn: [Math.PI / 2, 0.25, 0] })),
    piece(ball(0.03, 6, 5), EYES, [-0.152, 0.49, -0.02]),
  ].map(part => part.rotateX(-up).translate(-0.031, 0.8, 0.03));
}

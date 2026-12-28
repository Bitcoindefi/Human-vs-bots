// The four machines you can play against, one head per way of playing: Ballast
// weighs, Ram comes straight on, Deadbolt lowers its shutter and Swarm looks
// seven ways at once. Shapes made by code, no marks of any company.

import * as THREE from 'three';
import { ball, box, cone, dome, piece, pivot, rad, ring, smoke, solid, sparks, TAU, tube } from './hecho.js';
import { flicker, shudder, smooth, sweep, wave } from './gestos.js';

const STEEL = '#a3adb4';
const DARK = '#4a535a';
const RED = '#c8452b';
const LAMP = '#ff2a10'; // the filter prints this red as a light (filtro.js)

const FLAT = [Math.PI / 2, 0, 0]; // a tube that faces the front
const sides = [-1, 1];

// Each head returns its lamps and what moves while it thinks (thinking) or idles:
// Ballast never stops weighing, Ram snorts, Deadbolt keeps watch from its roof.
const HEADS = {
  balanced(head) { // Two equal lenses on a beam that tips one way and the other.
    solid(head, [
      piece(box(0.52, 0.4, 0.36), STEEL, [0, 0.36, 0]),
      piece(box(0.56, 0.06, 0.4), RED, [0, 0.58, 0]),
      piece(box(0.24, 0.045, 0.03), DARK, [0, 0.21, 0.18]),
    ]);
    const beam = pivot(head, 0, 0.38, 0.2);
    solid(beam, sides.map(k => piece(tube(0.115, 0.115, 0.08, 14), DARK, [k * 0.14, 0, 0], { turn: FLAT })));
    const lamps = sides.map(k => solid(beam, [piece(tube(0.07, 0.07, 0.1, 14), LAMP, [k * 0.14, 0, 0.01], { turn: FLAT })], { glow: true }));
    return { lamps, move(t, thinking) { beam.rotation.z = thinking ? Math.round(wave(t, 2) * 3) * 0.1 : Math.round(wave(t, 4.2) * 5) * 0.028; } };
  },
  aggressive(head) { // A wedge of a face, two slashes of light, a steel brow and horns.
    solid(head, [
      piece(tube(0.36, 0.21, 0.44, 4), RED, [0, 0.36, 0], { turn: [0, Math.PI / 4, 0], size: [1, 1, 0.82] }),
      piece(box(0.5, 0.07, 0.36), DARK, [0, 0.6, -0.05]),
      // The brow is two plates that meet in a frown, well in front of the face.
      ...sides.map(k => piece(box(0.315, 0.1, 0.15), STEEL, [k * 0.142, 0.605, 0.2], { turn: [0, -k * 0.1, k * 0.16] })),
      piece(box(0.075, 0.13, 0.06), RED, [0, 0.6, 0.275], { turn: [0, 0, Math.PI / 4] }),
      ...sides.flatMap(k => [0.07, 0.23].map(x => piece(ball(0.018, 6, 5), DARK, [k * x, 0.605 + x * 0.16, 0.285 - x * 0.1]))),
      // The horns come out of their sockets and end in a point; one has lost its own.
      ...sides.map(k => piece(tube(0.07, 0.088, 0.13, 8), DARK, [k * 0.225, 0.62, 0], { turn: [0, 0, -k * 0.7] })),
      ...sides.map(k => piece(ring(0.15, 0.05, 12, Math.PI * 1.05), STEEL, [k * 0.36, 0.6, 0], { turn: [0, k > 0 ? 0 : Math.PI, -0.5] })),
      ...sides.map(k => piece(tube(0.058, 0.058, 0.045, 10), DARK, [k * 0.36, 0.75, 0], { turn: [0, 0, Math.PI / 2] })),
      piece(cone(0.05, 0.15, 8), STEEL, [0.455, 0.46, 0], { turn: [0, 0, 2.642] }),
      piece(cone(0.05, 0.05, 6), DARK, [-0.482, 0.506, 0], { turn: [0, 0, -2.642] }),
      // Hinges against the jaw, and a patch where something hit it.
      ...sides.map(k => piece(tube(0.07, 0.07, 0.12, 8), DARK, [k * 0.225, 0.4, 0], { turn: [0, 0, Math.PI / 2] })),
      ...sides.map(k => piece(tube(0.03, 0.03, 0.14, 6), STEEL, [k * 0.225, 0.4, 0], { turn: [0, 0, Math.PI / 2] })),
      piece(box(0.1, 0.085, 0.02), DARK, [-0.1, 0.315, 0.163], { turn: [0.2, 0, 0.18] }),
      ...[[-0.135, 0.345], [-0.065, 0.285]].map(([x, y]) => piece(ball(0.011, 5, 4), STEEL, [x, y, 0.176])),
    ]);
    const snout = pivot(head, 0, 0.25, 0.2);
    solid(snout, [piece(tube(0.115, 0.09, 0.26, 6), STEEL, [0, 0, 0], { turn: [0.1, 0, 0] }), ...[-0.05, 0.02].map(y => piece(box(0.085, 0.018, 0.03), DARK, [0, y, 0.115]))]);
    const steam = sides.map(k => smoke(head, { at: [k * 0.09, 0.2, 0.33], size: 0.032, count: 3, rise: 0.1, lean: k * 0.3, period: 0.9 }));
    const lamps = sides.map(k => {
      const lamp = solid(head, [piece(box(0.19, 0.055, 0.04), LAMP)], { at: [k * 0.128, 0.465, 0.236], glow: true });
      lamp.rotation.z = k * 0.34;
      return lamp;
    });
    return { lamps, move(t, thinking) {
      lamps.forEach((lamp, i) => { lamp.scale.x = thinking ? 0.35 + 0.65 * ((Math.floor(t * 6 + i * 2) % 4) / 3) : 1; });
      // The engine turns over, and every so often it snorts.
      const snorts = (t + 0.9) % 3.6 < 0.9;
      snout.position.set(0, 0.25 + Math.round(wave(t, 0.62)) * 0.007, 0.2 + (snorts ? 0.022 : 0));
      for (const puff of steam) puff((t + 0.9) % 3.6, snorts);
    } };
  },
  defensive(head) { // A turret with a shutter that comes down.
    solid(head, [
      piece(tube(0.34, 0.38, 0.3, 14), STEEL, [0, 0.28, 0]),
      piece(dome(0.34), RED, [0, 0.43, 0], { size: [1, 0.62, 1] }),
      piece(box(0.5, 0.14, 0.2), DARK, [0, 0.36, 0.25]),
      ...[0, 1, 2, 3, 4, 5, 6].map(i => piece(ball(0.022, 6, 5), DARK, [Math.sin(-1.2 + i * 0.4) * 0.37, 0.17, Math.cos(-1.2 + i * 0.4) * 0.37])),
    ]);
    const lamps = [solid(head, [piece(box(0.4, 0.08, 0.02), LAMP)], { at: [0, 0.36, 0.355], glow: true })];
    const shutter = solid(head, [piece(box(0.46, 0.09, 0.03), STEEL)], { at: [0, 0.43, 0.365] });
    const watch = pivot(head, 0, 0.635, 0);
    solid(watch, [piece(tube(0.03, 0.04, 0.05, 8), DARK, [0, 0.02, 0]), piece(box(0.3, 0.075, 0.035), STEEL, [0, 0.08, 0]), piece(box(0.05, 0.05, 0.05), RED, [0.13, 0.08, 0.02])]);
    return { lamps, move(t, thinking) { watch.rotation.y = Math.floor(t * (thinking ? 11 : 5)) * rad(18); shutter.position.y = 0.43 - (thinking ? (Math.floor(t * 3) % 3) * 0.022 : (t + 2) % 4.3 < 0.13 ? 0.07 : 0); } };
  },
  swarm(head) { // Seven cells that look about on their own and agree when they think.
    const cells = Array.from({ length: 7 }, (_, i) => {
      const angle = i * TAU / 6;
      const out = i === 6 ? 0 : 0.215;
      const cell = pivot(head, Math.cos(angle) * out, 0.38 + Math.sin(angle) * out, 0);
      solid(cell, [
        piece(tube(0.11, 0.1, 0.16, 6), i % 2 ? STEEL : RED, [0, 0, 0], { turn: FLAT }),
        piece(tube(0.075, 0.075, 0.03, 10), DARK, [0, 0, 0.085], { turn: FLAT }),
      ]);
      const lamp = solid(cell, [piece(tube(0.042, 0.042, 0.04, 10), LAMP, [0, 0, 0.095], { turn: FLAT })], { glow: true });
      return { cell, lamp, angle, out };
    });
    return {
      lamps: cells.map(c => c.lamp),
      move(t, thinking, gathered) {
        cells.forEach(({ cell, angle, out }, i) => {
          const turn = gathered ? 0 : thinking ? 1 : 0.35;
          cell.rotation.set(Math.round(wave(t, 3, i * 0.33) * 2) * 0.17 * turn, Math.round(wave(t, 2.6, i * 0.21 + 0.25) * 2) * 0.2 * turn, 0);
          const spread = 1 + (thinking ? 0.12 : 0.03) * wave(t, 2.8, i * 0.16);
          cell.position.set(Math.cos(angle) * out * spread, 0.38 + Math.sin(angle) * out * spread, gathered ? 0 : wave(t, 1.9, i * 0.16) * 0.03);
        });
      },
    };
  },
};

// What each one stands on. Told apart by the outline alone, with the head off.
const BODIES = {
  // A beam across the chest with the same weight hanging from each end.
  balanced: () => [
    piece(box(0.4, 0.26, 0.36), DARK, [0, -0.06, -0.03]),
    piece(box(1.0, 0.07, 0.16), STEEL, [0, 0.05, 0]),
    ...sides.flatMap(k => [
      piece(tube(0.012, 0.012, 0.1, 5), DARK, [k * 0.43, 0, 0.02]),
      piece(tube(0.1, 0.13, 0.2, 10), RED, [k * 0.43, -0.12, 0.02]),
      piece(ball(0.045, 8, 6), STEEL, [k * 0.43, 0.09, 0]),
    ]),
    piece(tube(0.07, 0.07, 0.05, 12), RED, [0, 0.0, 0.16], { turn: FLAT }),
    piece(tube(0.1, 0.12, 0.14, 10), DARK, [0, 0.12, 0]),
  ],
  // A bull's hump: two slopes that climb to the neck, with spikes along them.
  aggressive: () => [
    piece(tube(0.24, 0.5, 0.34, 4), DARK, [0, -0.05, -0.05], { turn: [0, Math.PI / 4, 0], size: [1.15, 1, 0.7] }),
    ...sides.flatMap(k => [
      piece(box(0.44, 0.1, 0.42), RED, [k * 0.33, 0.07, -0.04], { turn: [0, 0, -k * 0.5] }),
      ...[0, 1, 2].map(i => piece(tube(0, 0.045, 0.15, 5), STEEL, [k * (0.24 + i * 0.12), 0.215 - i * 0.066, 0], { turn: [0, 0, -k * 0.5] })),
    ]),
    piece(box(0.2, 0.2, 0.06), STEEL, [0, -0.06, 0.24], { turn: [-0.25, 0, Math.PI / 4] }),
    piece(tube(0.12, 0.17, 0.16, 6), DARK, [0, 0.12, 0]),
  ],
  // A bunker: one round wall from side to side, with its rivets and a hatch.
  defensive: () => [
    piece(tube(0.44, 0.52, 0.22, 16), STEEL, [0, -0.09, -0.04], { size: [1, 1, 0.72] }),
    piece(tube(0.47, 0.47, 0.05, 16), RED, [0, 0.03, -0.04], { size: [1, 1, 0.72] }),
    piece(tube(0.3, 0.44, 0.07, 16), DARK, [0, 0.085, -0.04], { size: [1, 1, 0.72] }),
    piece(tube(0.26, 0.28, 0.14, 14), DARK, [0, 0.16, 0]),
    ...[-0.9, -0.6, 0.6, 0.9].map(a => piece(ball(0.026, 6, 5), DARK, [Math.sin(a) * 0.485, -0.05, -0.04 + Math.cos(a) * 0.35])),
    piece(box(0.2, 0.14, 0.04), DARK, [0, -0.09, 0.32]),
    ...[-0.05, 0, 0.05].map(x => piece(box(0.018, 0.1, 0.02), STEEL, [x, -0.09, 0.345])),
  ],
  // No chest at all: a stalk of cables that spreads out, with a cell on some.
  swarm: () => [
    piece(tube(0.05, 0.075, 0.42, 8), DARK, [0, 0.03, 0]),
    ...[-2, -1, 1, 2].map(k => piece(tube(0.026, 0.036, 0.52, 7), k % 2 ? STEEL : DARK, [k * 0.115, -0.03, 0.02 - Math.abs(k) * 0.03], { turn: [0, 0, k * 0.36] })),
    ...[[-0.36, -0.1, RED], [0.36, -0.1, RED], [-0.17, -0.12, STEEL], [0.17, -0.12, STEEL]].map(([x, y, color]) => piece(tube(0.085, 0.075, 0.12, 6), color, [x, y, 0.08], { turn: FLAT })),
    ...[-0.36, 0.36, -0.17, 0.17].map(x => piece(tube(0.045, 0.045, 0.02, 8), DARK, [x, x * x > 0.1 ? -0.1 : -0.12, 0.15], { turn: FLAT })),
  ],
};

export const RIVALS = Object.freeze(Object.keys(HEADS));

/** The portrait of a rival: { group, frame, pose(mood, seconds) }. */
export function rival(style, seed = 0) {
  const group = new THREE.Group();
  solid(group, BODIES[style]());
  const head = pivot(group, 0, 0.08, 0);
  const { lamps, move } = HEADS[style](head);
  const spark = sparks(group, [0.2, 0.2, 0.4]);

  return {
    group,
    frame: { at: [0, style === 'aggressive' ? 0.405 : 0.385, 0], half: style === 'aggressive' ? 0.59 : 0.565, fov: 20, yaw: 22, pitch: 3 }, // room for the horns
    pose(mood, t) {
      const thinking = mood === 'think';
      const stares = mood === 'chosen';
      const falls = mood === 'fallen';
      const drop = falls ? smooth(t / 0.35) : 0;
      const yaw = stares ? rad(22) : falls || mood === 'hit' ? 0 : sweep(t, seed, thinking ? 1 : 2) * rad(15);
      head.rotation.set(falls ? 0.25 * drop : 0, yaw, falls ? rad(24) * drop : mood === 'weak' ? rad(-12) : mood === 'hit' ? shudder(t) * 0.3 : 0);
      head.position.set(mood === 'hit' ? shudder(t) * 0.1 : 0, 0.08 - drop * 0.08, 0);
      move(falls ? 0 : t, thinking, stares);
      const lit = falls ? t < 1.1 && flicker(t, seed) : mood === 'weak' ? flicker(t, seed) : mood === 'hit' ? t > 0.5 || flicker(t, seed) : (t + 1) % 3.7 > 0.1;
      for (const lamp of lamps) lamp.visible = lit;
      spark(mood === 'hit' ? t / 0.5 : mood === 'weak' ? ((t % 3.1) - 2.6) / 0.4 : -1);
    },
  };
}

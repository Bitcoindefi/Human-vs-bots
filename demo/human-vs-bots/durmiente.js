// The face of the robot asleep on the island (parajes.js has all of it): older
// than the ones that came later, bronze gone green, and at home where it sat
// down. It breathes, a bird lives on it, and one eye may open if you insist.

import * as THREE from 'three';
import { ball, box, cone, piece, pivot, rad, ring, smoke, solid, sparks, tube } from './hecho.js';
import { bump, chance, shudder, smooth, wave } from './gestos.js';

const COPPER = '#97c4b2';
const DEEP = '#b9dccd'; // where it was touched the most
const RUST = '#cf9f4c'; // brass
const RAIN = '#b5522c';
const DARK = '#2a211a';
const MOSS = '#5f8f4c';
const LEAF = '#4f8a5c';
const STRAW = '#d9b04a';
const PAPER = '#efe6d0';
const STEEL = '#9aa4ab';
const LIGHT = '#ffe28a';
const RED = '#c8452b';
const WOOD = '#8a5a34';
const FRONT = [Math.PI / 2, 0, 0];
const sides = [-1, 1];

// What each one has with it, by its tale.
const OWN = {
  flower: group => solid(group, [piece(tube(0.012, 0.014, 0.36, 5), LEAF, [0.5, 0.42, 0.12], { turn: [0.1, 0, -0.18] }), piece(ball(0.045, 8, 6), STRAW, [0.535, 0.62, 0.15]), ...[0, 1, 2, 3, 4, 5].map(i => piece(ball(0.05, 6, 5), RED, [0.535 + Math.sin(i * 1.047) * 0.075, 0.62 + Math.cos(i * 1.047) * 0.075, 0.135], { size: [1, 1, 0.5] })), piece(ball(0.05, 6, 4), LEAF, [0.47, 0.42, 0.14], { size: [1.5, 0.4, 0.7], turn: [0, 0, 0.5] })]),
  waterer: group => solid(group, [piece(tube(0.1, 0.12, 0.17, 9), '#3b6fb5', [0.5, 0.17, 0.2]), piece(tube(0.02, 0.026, 0.24, 6), '#3b6fb5', [0.35, 0.24, 0.24], { turn: [0, 0, 0.9] }), piece(tube(0.055, 0.03, 0.04, 8), '#3b6fb5', [0.25, 0.32, 0.25], { turn: [0, 0, 0.9] }), piece(ring(0.075, 0.016, 10), DARK, [0.6, 0.2, 0.2])]),
  counter: group => solid(group, [0, 1, 2, 3].map(i => piece(box(0.022, 0.16, 0.014), PAPER, [0.3 + i * 0.05, 0.0, 0.335], { turn: [-0.3, 0, 0] })).concat(piece(box(0.25, 0.02, 0.014), PAPER, [0.375, 0, 0.342], { turn: [-0.3, 0, 0.55] }))),
  guard: group => solid(group, [piece(tube(0.022, 0.022, 0.92, 6), DARK, [0.53, 0.21, 0.16]), piece(cone(0.06, 0.2, 4), STEEL, [0.53, 0.77, 0.16]), piece(tube(0.04, 0.04, 0.05, 7), STRAW, [0.53, 0.655, 0.16])]),
  postman: group => solid(group, [piece(box(0.08, 0.6, 0.03), WOOD, [0.22, 0.02, 0.32], { turn: [-0.25, 0, -0.75] }), piece(box(0.2, 0.13, 0.01), PAPER, [-0.3, 0.05, 0.36], { turn: [-0.25, 0.1, 0.25] }), piece(box(0.04, 0.035, 0.012), RED, [-0.24, 0.09, 0.37], { turn: [-0.25, 0.1, 0.25] })]),
};

export function sleeperPortrait(tale, seed = 0) {
  const group = new THREE.Group();
  const body = pivot(group);
  solid(body, [
    piece(box(0.72, 0.4, 0.42), COPPER, [0, -0.06, -0.02], { turn: [-0.08, 0, 0] }),
    piece(box(0.74, 0.06, 0.45), RUST, [0, 0.14, -0.04], { turn: [-0.08, 0, 0] }),
    ...[-0.18, -0.09, 0, 0.09].map(x => piece(box(0.035, 0.16, 0.02), DARK, [x, -0.05, 0.215], { turn: [-0.08, 0, 0] })),
    ...sides.flatMap(k => [piece(ball(0.19, 11, 8), RUST, [k * 0.46, 0.05, -0.04]), piece(ring(0.17, 0.02, 14), DARK, [k * 0.47, 0.04, -0.04], { turn: [0, k * 1.2, 0] })]),
    piece(ball(0.17, 9, 6), MOSS, [-0.47, 0.2, -0.04], { size: [1.2, 0.5, 1.1] }), piece(ball(0.09, 7, 5), LEAF, [-0.36, 0.22, 0.06], { size: [1.3, 0.5, 1] }),
    ...[0, 1, 2].map(i => piece(cone(0.018, 0.13, 4), LEAF, [-0.53 + i * 0.05, 0.28, 0.02], { turn: [0, 0, (1 - i) * 0.4] })),
    piece(tube(0.13, 0.16, 0.12, 10), DARK, [0, 0.2, 0]),
  ]);
  OWN[tale]?.(body);
  const head = pivot(group, 0, 0.24, 0.02);
  solid(head, [
    piece(box(0.62, 0.44, 0.46), COPPER, [0, 0.24, 0]),
    piece(box(0.66, 0.08, 0.5), RUST, [0, 0.475, 0]),
    piece(box(0.5, 0.08, 0.05), DEEP, [0, 0.055, 0.225]),
    ...[-0.16, -0.08, 0, 0.08, 0.16].map(x => piece(box(0.024, 0.05, 0.012), DARK, [x, 0.055, 0.254])),
    piece(tube(0.2, 0.2, 0.05, 18), DARK, [0, 0.27, 0.225], { turn: FRONT }),
    piece(ring(0.18, 0.026, 20), RUST, [0, 0.27, 0.265]),
    ...sides.flatMap(k => [piece(tube(0.085, 0.085, 0.07, 10), RUST, [k * 0.335, 0.25, 0], { turn: [0, 0, Math.PI / 2] }), piece(ball(0.024, 6, 5), DARK, [k * 0.25, 0.42, 0.235]), piece(ball(0.024, 6, 5), DARK, [k * 0.25, 0.1, 0.235])]),
    piece(ball(0.13, 8, 5), MOSS, [0.24, 0.5, -0.1], { size: [1.3, 0.45, 1.1] }),
    // A streak where the rain ran down for years.
    piece(box(0.045, 0.24, 0.008), RAIN, [-0.255, 0.32, 0.233]), piece(box(0.022, 0.15, 0.008), RAIN, [-0.205, 0.37, 0.234]),
    // The nest.
    piece(ring(0.115, 0.045, 12), STRAW, [-0.14, 0.535, 0.04], { turn: FRONT }), piece(ring(0.1, 0.03, 9), WOOD, [-0.14, 0.565, 0.04], { turn: [Math.PI / 2 + 0.1, 0, 0.4] }),
  ]);
  const eye = {
    lit: solid(head, [piece(tube(0.13, 0.13, 0.02, 18), LIGHT, [0, 0.27, 0.262], { turn: FRONT }), piece(tube(0.05, 0.05, 0.02, 12), '#fff0b8', [0, 0.27, 0.272], { turn: FRONT })], { glow: true }),
    dark: solid(head, [piece(tube(0.13, 0.13, 0.02, 18), '#241d18', [0, 0.27, 0.26], { turn: FRONT }), piece(tube(0.03, 0.03, 0.012, 8), PAPER, [0.045, 0.31, 0.272], { turn: FRONT })]),
  };
  // Two lids that meet in the middle, like a shutter.
  const lids = sides.map(k => {
    const lid = pivot(head, 0, 0.27, 0.278);
    const half = new THREE.Shape();
    half.absarc(0, 0, 0.15, k > 0 ? 0 : Math.PI, k > 0 ? Math.PI : Math.PI * 2);
    half.closePath();
    solid(lid, [piece(new THREE.ExtrudeGeometry(half, { depth: 0.018, bevelEnabled: false, curveSegments: 10 }), DEEP), piece(box(0.31, 0.02, 0.026), DARK, [0, k * 0.009, 0.01]), ...(k < 0 ? [-0.1, 0, 0.1].map(x => piece(box(0.016, 0.05, 0.024), DARK, [x, -0.03, 0.012], { turn: [0, 0, x * 2.6] })) : [])]);
    return { lid, k };
  });
  const bird = pivot(head, -0.14, 0.58, 0.04);
  solid(bird, [piece(ball(0.062, 8, 6), RED, [0, 0.03, -0.01], { size: [0.9, 0.9, 1.25] }), piece(ball(0.045, 8, 6), RED, [0, 0.1, 0.045]), piece(ball(0.04, 7, 5), PAPER, [0, 0.03, 0.035]), piece(cone(0.014, 0.05, 5), STRAW, [0, 0.1, 0.1], { turn: FRONT }), piece(cone(0.03, 0.1, 4), DARK, [0, 0.05, -0.1], { turn: [-1.9, 0, 0], size: [1, 1, 0.5] }), ...sides.map(k => piece(ball(0.009, 5, 4), DARK, [k * 0.03, 0.115, 0.075]))]);
  const spark = sparks(group, [0.3, 0.5, 0.35]);
  const sigh = smoke(group, { at: [0.36, 0.5, 0.05], size: 0.045, rise: 0.3, lean: 0.12, count: 3, period: 4.6 });

  return {
    group,
    frame: { at: [0, 0.38, 0], half: 0.62, fov: 20, yaw: 22, pitch: 4 },
    pose(mood, t) {
      const awake = mood === 'lit' || mood === 'cheer';
      const breath = wave(t, 4.6);
      const peek = mood === 'chosen' ? smooth(t / 0.35) * 0.42 : awake ? 1 : mood === 'hit' ? 0.25 * bump(t, 0.1, 0.8) : 0;
      const off = mood === 'done' || mood === 'fallen';
      const bow = off ? 0.42 : awake ? -0.02 : 0.2 * (1 - peek);
      head.rotation.set(bow + breath * 0.022, mood === 'chosen' ? rad(20) * smooth(t / 0.4) : awake ? Math.round(wave(t, 5.5) * 2) * rad(9) : 0.06, (off ? 0.16 : 0.05) + (mood === 'hit' ? shudder(t) * 0.2 : 0));
      head.position.y = 0.24 + breath * 0.012 - (off ? 0.05 : 0);
      body.scale.y = 1 + breath * 0.014;
      for (const { lid, k } of lids) {
        lid.position.y = 0.27 + k * peek * 0.12;
        lid.scale.y = 1 - peek * 0.72;
      }
      eye.lit.visible = !off && peek > 0;
      eye.dark.visible = !eye.lit.visible;
      // The bird comes and goes, and does not care.
      bird.visible = mood !== 'hit' || t > 0.9;
      const turn = Math.floor(t / 1.3);
      bird.rotation.set(bump(t % 3.1, 1.2, 0.3) * 0.7, (chance(turn, seed) - 0.3) * 2, 0);
      bird.position.y = 0.58 + bump(t % 5.3, 3, 0.35) * 0.05;
      sigh(t, !off && !awake);
      spark(mood === 'hit' ? t / 0.5 : -1);
    },
  };
}

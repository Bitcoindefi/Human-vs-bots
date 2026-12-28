// What somebody left on the island (lugares.js says which and where): a ruin, a
// workshop, a hermit's hut, a signal tower, a fallen bridge and a robot asleep,
// made of plain shapes. The same figure stands on the board (parajes3d.js) and in
// its portrait. Each tale of a place leaves its own thing in it, and each one
// shows how it stands:
//   open   nobody has seen to it yet
//   lit    somebody did, and there is life in it: smoke, light, a deck to walk on
//   spent  somebody did, and took what there was

import * as THREE from 'three';
import { alive, ball, box, cone, CUT, gable, merged, piece, pivot, rad, ring, smoke, solid, TAU, tube } from './hecho.js';
import { bump, chance, smooth, swing, wave } from './gestos.js';

const STONE = '#a9a294';
const PALE = '#cfc7b4';
const SHADE = '#7d7668';
const MOSS = '#5f8f4c';
const GRASS = '#7da05a';
const WOOD = '#8a5a34';
const GREY = '#8d7c66'; // wood that has seen many winters
const DARK = '#2a211a';
const RUST = '#a4552f';
const STRAW = '#d9b04a';
const PAPER = '#efe6d0';
const STEEL = '#9aa4ab';
const LIGHT = '#ffe28a';
const EMBER = '#ff8a3c';
const COPPER = '#7fa598'; // bronze gone green: the robot nobody came for
const LEAF = '#4f8a5c';
const BLUE = '#3b6fb5';
const RED = '#c8452b';

const sides = [-1, 1];
const glow = { glow: true };

const matrix = new THREE.Matrix4();
/** Pieces moved together. */
const shift = (parts, [x, y, z], turn = [0, 0, 0], size = 1) => {
  matrix.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(size, size, size));
  for (const part of parts) part.applyMatrix4(matrix);
  return parts;
};
/** A beam from one point to another. */
const beam = (color, from, to, thick, sidesOf = 5, thin = thick) => {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const g = piece(tube(thin, thick, way.length(), sidesOf), color);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};
const pine = (x, z, size) => shift([
  piece(tube(0.02, 0.028, 0.12, 5), WOOD, [0, 0.05, 0]),
  piece(cone(0.15, 0.24, 7), '#3b7a45', [0, 0.2, 0]),
  piece(cone(0.11, 0.2, 6), '#478a4e', [0, 0.34, 0]),
], [x, 0, z], [0, x * 9, 0], size);
const tuft = (x, z, size = 1) => shift([0, 1, 2].map(i => piece(cone(0.018, 0.09, 3), i % 2 ? LEAF : MOSS, [Math.sin(i * 2.1) * 0.02, 0.04, Math.cos(i * 2.1) * 0.02], { turn: [Math.cos(i * 2.1) * 0.4, 0, -Math.sin(i * 2.1) * 0.4] })), [x, 0, z], [0, x * 7, 0], size);
const rubble = (x, z, n = 4, color = STONE) => Array.from({ length: n }, (_, i) => piece(box(0.05 + (i % 3) * 0.018, 0.035 + (i % 2) * 0.02, 0.05), i % 2 ? SHADE : color, [x + Math.sin(i * 2.6) * 0.09, 0.018, z + Math.cos(i * 2.6) * 0.07], { turn: [i * 0.3, i * 1.1, i * 0.4] }));

const still = () => {};

// ---- What each tale leaves ---------------------------------------------------------------
// (site) -> what moves, or nothing. They go when the place is spent.

const LEFT = {
  // The bell nobody rings, and a blackboard with the last lesson.
  school(site) {
    solid(site, [
      ...shift([piece(box(0.24, 0.16, 0.018), DARK), piece(box(0.26, 0.018, 0.024), WOOD, [0, -0.085, 0]), ...[[-0.03, 0.04, 0.13], [0.02, 0.005, 0.15], [-0.05, -0.03, 0.09]].map(([x, y, w]) => piece(box(w, 0.01, 0.004), PAPER, [x, y, 0.011]))], [0.33, 0.13, 0.22], [-0.3, -0.35, 0]),
      piece(box(0.08, 0.05, 0.05), WOOD, [-0.02, 0.025, 0.26]),
    ]);
    const bell = pivot(site, -0.03, 0.6, -0.14);
    solid(bell, [
      piece(tube(0.026, 0.03, 0.03, 8), DARK, [0, 0.0, 0]),
      piece(tube(0.035, 0.08, 0.11, 10), STRAW, [0, -0.07, 0]),
      piece(tube(0.085, 0.085, 0.018, 10), '#b98a2f', [0, -0.128, 0]),
      piece(ball(0.022, 6, 5), DARK, [0, -0.145, 0]),
    ]);
    return t => { bell.rotation.z = wave(t, 2.6) * 0.16; };
  },
  // A trapdoor open on a stair, and the cool air that comes up.
  cellar(site) {
    solid(site, [
      piece(box(0.3, 0.03, 0.26), SHADE, [0.2, 0.015, 0.2]),
      piece(box(0.24, 0.012, 0.2), DARK, [0.2, 0.034, 0.2]),
      ...[0, 1, 2].map(i => piece(box(0.2 - i * 0.03, 0.012, 0.045), [PALE, STONE, SHADE][i], [0.2, 0.042, 0.27 - i * 0.055])),
      ...shift([piece(box(0.26, 0.022, 0.22), WOOD), piece(box(0.27, 0.028, 0.03), DARK, [0, 0, 0.05]), piece(ring(0.03, 0.007, 8), STEEL, [0, 0.014, -0.05], { turn: [Math.PI / 2, 0, 0] })], [0.2, 0.13, 0.04], [-1.15, 0, 0]),
    ]);
    const lamp = solid(site, [piece(box(0.12, 0.014, 0.07), LIGHT)], { at: [0.2, 0.05, 0.155], ...glow });
    return t => { lamp.visible = chance(Math.floor(t * 5), 3) > 0.12; };
  },
  // Stones with names cut in them, and room on the last one.
  names(site) {
    solid(site, [[0.3, 0.2, 0.36, -0.25], [0.08, 0.29, 0.26, 0.12], [-0.2, 0.27, 0.22, 0.3]].flatMap(([x, z, high, turn], n) => shift([
      piece(box(0.17, high, 0.045), n ? STONE : PALE, [0, high / 2, 0]),
      piece(tube(0.085, 0.085, 0.045, 12), n ? STONE : PALE, [0, high, 0], { turn: [Math.PI / 2, 0, 0], size: [1, 1, 0.7] }),
      ...Array.from({ length: 5 - n }, (_, i) => piece(box(0.1 - (i % 3) * 0.02, 0.012, 0.006), DARK, [-0.008 * (i % 2), high - 0.02 - i * 0.045, 0.024])),
    ], [x, 0, z], [0, turn, 0])));
    return still;
  },
  // Somebody important, still pointing at something.
  statue(site) {
    solid(site, shift([
      piece(box(0.2, 0.09, 0.2), SHADE, [0, 0.045, 0]),
      piece(box(0.16, 0.05, 0.16), STONE, [0, 0.11, 0]),
      piece(tube(0.06, 0.085, 0.26, 8), PALE, [0, 0.26, 0]),
      piece(ball(0.05, 8, 6), PALE, [0, 0.44, 0.005]),
      piece(cone(0.05, 0.05, 8), PALE, [0, 0.49, 0]),
      beam(PALE, [0.05, 0.35, 0.02], [0.24, 0.4, 0.09], 0.024, 5, 0.018),
      beam(PALE, [-0.05, 0.35, 0.02], [-0.07, 0.22, 0.05], 0.024, 5, 0.02),
      piece(ball(0.05, 6, 4), MOSS, [-0.05, 0.36, -0.03], { size: [1, 0.6, 1] }),
    ], [0.24, 0, 0.18], [0, -0.35, 0]));
    return still;
  },
  // A well with its bucket, and something shining at the bottom.
  well(site) {
    solid(site, [
      piece(tube(0.13, 0.14, 0.11, 10), STONE, [0.2, 0.055, 0.2]),
      piece(tube(0.095, 0.095, 0.114, 10), '#24333f', [0.2, 0.056, 0.2]),
      ...sides.map(k => piece(box(0.024, 0.3, 0.024), WOOD, [0.2 + k * 0.125, 0.17, 0.2])),
      piece(tube(0.02, 0.02, 0.27, 6), WOOD, [0.2, 0.31, 0.2], { turn: [0, 0, Math.PI / 2] }),
    ]);
    const bucket = pivot(site, 0.2, 0.2, 0.2);
    const rope = solid(site, [piece(box(0.008, 1, 0.008), DARK)], { at: [0.2, 0.25, 0.2] });
    solid(bucket, [piece(tube(0.036, 0.028, 0.055, 7), STRAW), piece(tube(0.03, 0.03, 0.004, 7), DARK, [0, 0.027, 0])]);
    const shine = solid(site, [piece(ball(0.014, 5, 4), LIGHT)], { at: [0.235, 0.117, 0.225], ...glow });
    return t => {
      const y = 0.17 + 0.05 * wave(t, 3.6);
      bucket.position.y = y;
      bucket.rotation.y = t * 0.5;
      rope.scale.y = 0.3 - y;
      rope.position.y = (0.3 + y) / 2;
      shine.visible = (t % 2.4) < 0.5;
    };
  },

  forge(site) { // An anvil, a hammer on it and a hearth with embers yet.
    solid(site, [
      piece(tube(0.07, 0.08, 0.1, 7), WOOD, [0.2, 0.05, 0.24]),
      piece(box(0.07, 0.05, 0.06), DARK, [0.2, 0.125, 0.24]),
      piece(box(0.17, 0.035, 0.075), STEEL, [0.21, 0.165, 0.24]),
      piece(cone(0.034, 0.08, 6), STEEL, [0.33, 0.165, 0.24], { turn: [0, 0, -Math.PI / 2] }),
      piece(box(0.19, 0.13, 0.15), SHADE, [-0.2, 0.065, 0.1]),
      piece(box(0.13, 0.012, 0.1), DARK, [-0.2, 0.134, 0.1]),
    ]);
    const coals = solid(site, [0, 1, 2, 3].map(i => piece(ball(0.026, 5, 4), i % 2 ? EMBER : LIGHT, [-0.24 + i * 0.027, 0.145, 0.09 + (i % 2) * 0.03])), glow);
    const hammer = pivot(site, 0.13, 0.185, 0.24);
    solid(hammer, [piece(box(0.018, 0.16, 0.018), WOOD, [0, 0.08, 0]), piece(box(0.075, 0.045, 0.045), STEEL, [0, 0.165, 0])]);
    hammer.rotation.z = -1.35;
    return t => { coals.scale.y = 0.8 + 0.4 * chance(Math.floor(t * 7), 5); };
  },
  monday(site) { // A car somebody was going to finish on Monday.
    solid(site, shift([
      ...sides.map(k => piece(box(0.4, 0.03, 0.03), BLUE, [0, 0.1, k * 0.075])),
      ...[-0.13, 0.02, 0.17].map(x => piece(box(0.03, 0.026, 0.17), STEEL, [x, 0.1, 0])),
      piece(box(0.12, 0.09, 0.13), STEEL, [0.12, 0.16, 0]),
      piece(box(0.14, 0.03, 0.05), DARK, [0.12, 0.21, 0]),
      ...sides.map(k => piece(ring(0.055, 0.026, 10), DARK, [0.15, 0.075, k * 0.11])),
      piece(ring(0.055, 0.026, 10), DARK, [-0.15, 0.075, 0.11]),
      piece(box(0.09, 0.075, 0.09), WOOD, [-0.15, 0.04, -0.09]),
      beam(DARK, [-0.03, 0.12, 0], [-0.08, 0.22, 0], 0.008),
      piece(ring(0.04, 0.009, 9), DARK, [-0.085, 0.23, 0], { turn: [0, Math.PI / 2 - 0.4, 0] }),
    ], [0.13, 0, 0.22], [0, 0.35, 0]));
    const wheel = pivot(site, -0.2, 0.06, 0.3);
    solid(wheel, [piece(ring(0.055, 0.026, 10), DARK), piece(box(0.02, 0.1, 0.02), STEEL)]);
    return t => { wheel.rotation.z = -0.4 * smooth(((t % 4) - 1) / 0.5) + 0.4 * smooth(((t % 4) - 2.6) / 0.6); wheel.position.x = -0.2 + wheel.rotation.z * -0.055; };
  },
  seeds(site) { // Sacks that sprouted on their own.
    solid(site, [[-0.12, 0.24, 1], [0.05, 0.28, 0.85], [0.22, 0.2, 1.1]].flatMap(([x, z, s]) => shift([
      piece(tube(0.075, 0.1, 0.15, 7), '#dcc49a', [0, 0.075, 0]),
      piece(tube(0.08, 0.07, 0.02, 7), '#c9ac7c', [0, 0.155, 0]),
      piece(tube(0.068, 0.068, 0.012, 7), DARK, [0, 0.162, 0]),
    ], [x, 0, z], [0, x * 5, 0], s)));
    const sprouts = [[-0.12, 0.165, 0.24], [0.05, 0.14, 0.28], [0.22, 0.18, 0.2]].map(([x, y, z], n) => {
      const sprout = pivot(site, x, y, z);
      solid(sprout, [beam(LEAF, [0, 0, 0], [0, 0.11, 0], 0.009), ...sides.map(k => piece(ball(0.03, 5, 4), n % 2 ? MOSS : LEAF, [k * 0.032, 0.1 + k * 0.012, 0], { size: [1.3, 0.4, 0.8], turn: [0, 0, k * 0.5] })), ...sides.map(k => piece(ball(0.02, 5, 4), LEAF, [k * 0.02, 0.055, 0], { size: [1.3, 0.4, 0.8] }))]);
      return sprout;
    });
    return t => sprouts.forEach((sprout, i) => { sprout.rotation.z = wave(t, 2.8, i * 0.3) * 0.12; });
  },
  clocks(site) { // All of them stopped but one.
    const face = (x, y, z, size) => shift([
      piece(tube(0.1, 0.1, 0.03, 14), STRAW, [0, 0, 0], { turn: [Math.PI / 2, 0, 0] }),
      piece(tube(0.085, 0.085, 0.034, 14), PAPER, [0, 0, 0.002], { turn: [Math.PI / 2, 0, 0] }),
      ...[0, 1, 2, 3].map(i => piece(box(0.008, 0.016, 0.006), DARK, [Math.sin(i * TAU / 4) * 0.068, Math.cos(i * TAU / 4) * 0.068, 0.02], { turn: [0, 0, -i * TAU / 4] })),
    ], [x, y, z], [0, 0, 0], size);
    solid(site, [
      ...face(0.02, 0.27, -0.19, 1.25), ...face(-0.22, 0.24, -0.19, 0.7), ...face(0.24, 0.22, -0.19, 0.6),
      piece(box(0.13, 0.34, 0.1), WOOD, [0.26, 0.17, 0.2]), piece(gable(0.15, 0.05, 0.13), DARK, [0.26, 0.34, 0.2]), ...face(0.26, 0.26, 0.255, 0.5),
      piece(box(0.07, 0.13, 0.01), DARK, [0.26, 0.11, 0.252]),
      ...[[-0.1, 0.52], [0.05, -0.9]].map(([x, turn], i) => piece(box(0.1, 0.09, 0.05), i ? RUST : WOOD, [x, 0.045, 0.27], { turn: [0, turn, 0] })),
    ]);
    const hand = pivot(site, 0.02, 0.27, -0.16);
    solid(hand, [piece(box(0.012, 0.085, 0.008), DARK, [0, 0.036, 0])]);
    const bob = pivot(site, 0.26, 0.16, 0.262);
    solid(bob, [piece(box(0.007, 0.07, 0.006), STRAW, [0, -0.03, 0]), piece(ball(0.016, 6, 5), STRAW, [0, -0.07, 0])]);
    return t => { hand.rotation.z = -Math.floor(t * 2) * TAU / 12; bob.rotation.z = wave(t, 1) * 0.35; };
  },
  press(site) { // A screw press with a sheet half pulled.
    solid(site, shift([
      piece(box(0.3, 0.06, 0.2), WOOD, [0, 0.03, 0]),
      ...sides.map(k => piece(box(0.04, 0.34, 0.06), WOOD, [k * 0.12, 0.2, 0])),
      piece(box(0.3, 0.05, 0.075), WOOD, [0, 0.36, 0]),
      piece(box(0.18, 0.02, 0.15), PAPER, [0, 0.075, 0.03]),
      ...[0, 1, 2].map(i => piece(box(0.12, 0.004, 0.014), DARK, [0, 0.087, 0.0 + i * 0.03])),
    ], [0.17, 0, 0.18], [0, -0.3, 0]));
    const screw = pivot(site, 0.17, 0.28, 0.18);
    solid(screw, [piece(tube(0.022, 0.022, 0.16, 7), STEEL), piece(box(0.16, 0.024, 0.12), DARK, [0, -0.09, 0]), beam(STEEL, [-0.13, 0.03, 0.02], [0.13, 0.03, -0.02], 0.011)]);
    solid(site, [0, 1, 2].map(i => piece(box(0.12, 0.012, 0.09), i % 2 ? PALE : PAPER, [-0.2, 0.01 + i * 0.013, 0.27], { turn: [0, i * 0.25, 0] })));
    return t => { const down = swing(t, 2.6); screw.position.y = 0.245 + down.lift * 0.05; screw.rotation.y = down.lift * 1.8 - 0.3; };
  },

  soup(site) {
    solid(site, [...[0, 1, 2].map(i => beam(WOOD, [0.24 + Math.sin(i * 2.1) * 0.11, 0, 0.24 + Math.cos(i * 2.1) * 0.11], [0.24, 0.27, 0.24], 0.012)), piece(ball(0.07, 8, 6), DARK, [0.24, 0.12, 0.24], { size: [1, 0.85, 1] }), piece(ring(0.064, 0.012, 9), STEEL, [0.24, 0.155, 0.24], { turn: [Math.PI / 2, 0, 0] })]);
    const fire = solid(site, [piece(cone(0.045, 0.1, 5), EMBER, [0, 0.05, 0]), piece(cone(0.025, 0.07, 5), LIGHT, [0.01, 0.035, 0.02])], { at: [0.24, 0, 0.24], ...glow });
    const steam = smoke(site, { at: [0.24, 0.19, 0.24], size: 0.028, rise: 0.22, count: 3, period: 2.2 });
    return t => { fire.scale.y = 0.8 + 0.35 * chance(Math.floor(t * 9), 2); steam(t); };
  },
  maps(site) {
    solid(site, shift([...sides.map(k => beam(WOOD, [k * 0.1, 0, 0.02], [k * 0.02, 0.34, 0], 0.011)), beam(WOOD, [0, 0, -0.12], [0, 0.32, 0], 0.011), piece(box(0.25, 0.18, 0.012), PAPER, [0, 0.21, 0.025], { turn: [-0.15, 0, 0] }), piece(box(0.1, 0.05, 0.006), LEAF, [-0.04, 0.22, 0.034], { turn: [-0.15, 0, 0.3] }), piece(box(0.07, 0.04, 0.006), BLUE, [0.06, 0.18, 0.038], { turn: [-0.15, 0, -0.3] }), piece(box(0.03, 0.008, 0.008), RED, [0.06, 0.255, 0.03], { turn: [-0.15, 0, 0.7] }), piece(box(0.03, 0.008, 0.008), RED, [0.06, 0.255, 0.03], { turn: [-0.15, 0, -0.7] })], [0.26, 0, 0.22], [0, -0.35, 0]));
    return still;
  },
  radio(site) {
    solid(site, [piece(box(0.17, 0.12, 0.1), WOOD, [0.24, 0.15, 0.24]), piece(box(0.2, 0.09, 0.13), GREY, [0.24, 0.045, 0.24]), piece(tube(0.035, 0.035, 0.01, 10), STRAW, [0.205, 0.15, 0.293], { turn: [Math.PI / 2, 0, 0] }), piece(tube(0.012, 0.012, 0.014, 6), DARK, [0.285, 0.165, 0.293], { turn: [Math.PI / 2, 0, 0] }), beam(STEEL, [0.31, 0.2, 0.22], [0.37, 0.62, 0.2], 0.008), ...[0.38, 0.47, 0.56].map(y => piece(box(0.13 - (y - 0.38) * 0.35, 0.008, 0.008), STEEL, [0.335 + (y - 0.38) * 0.14, y, 0.21]))]);
    const lamp = solid(site, [piece(ball(0.012, 5, 4), LIGHT)], { at: [0.285, 0.13, 0.295], ...glow });
    return t => { lamp.visible = chance(Math.floor(t * 6), 8) > 0.4; };
  },
  chess(site) {
    solid(site, [piece(tube(0.025, 0.04, 0.15, 6), WOOD, [0.24, 0.075, 0.24]), piece(box(0.23, 0.02, 0.23), WOOD, [0.24, 0.16, 0.24]), ...Array.from({ length: 16 }, (_, i) => piece(box(0.05, 0.006, 0.05), (i + Math.floor(i / 4)) % 2 ? DARK : PAPER, [0.24 - 0.075 + (i % 4) * 0.05, 0.173, 0.24 - 0.075 + Math.floor(i / 4) * 0.05])), ...[[0, 0], [2, 1], [3, 3], [1, 2]].map(([a, b], i) => piece(cone(0.016, 0.055 + (i % 2) * 0.02, 6), i % 2 ? DARK : PAPER, [0.165 + a * 0.05, 0.2, 0.165 + b * 0.05])), piece(tube(0.05, 0.045, 0.09, 7), GREY, [0.42, 0.045, 0.3])]);
    return still;
  },
  goats(site) {
    const goat = (x, z, turn, size) => {
      const body = pivot(site, x, 0, z);
      body.rotation.y = turn;
      body.scale.setScalar(size);
      solid(body, [piece(box(0.09, 0.09, 0.18), PAPER, [0, 0.13, 0]), ...sides.flatMap(k => [0.06, -0.06].map(q => piece(box(0.018, 0.1, 0.018), DARK, [k * 0.03, 0.05, q])))]);
      const head = pivot(body, 0, 0.17, 0.09);
      solid(head, [piece(box(0.05, 0.055, 0.085), PAPER, [0, 0.03, 0.04]), piece(cone(0.014, 0.05, 4), DARK, [0, -0.02, 0.07], { turn: [Math.PI, 0, 0] }), ...sides.map(k => piece(cone(0.011, 0.07, 4), GREY, [k * 0.017, 0.085, 0], { turn: [-0.6, 0, 0] }))]);
      return head;
    };
    const heads = [goat(0.22, 0.28, 0.7, 1.05), goat(0.42, 0.14, -0.5, 0.9)];
    return t => heads.forEach((head, i) => { head.rotation.x = 0.35 + 0.35 * wave(t, 2.6, i * 0.4); });
  },
  chairs(site) {
    solid(site, [[0.16, 0.28, 0.4], [0.34, 0.24, -0.5], [0.42, 0.06, -1.2]].flatMap(([x, z, turn]) => shift([piece(box(0.09, 0.015, 0.09), WOOD, [0, 0.09, 0]), piece(box(0.09, 0.11, 0.013), WOOD, [0, 0.15, -0.04]), ...sides.flatMap(a => sides.map(b => piece(box(0.013, 0.09, 0.013), DARK, [a * 0.037, 0.045, b * 0.037])))], [x, 0, z], [0, turn, 0])));
    return still;
  },
  feast(site) {
    solid(site, shift([piece(box(0.4, 0.02, 0.14), WOOD, [0, 0.14, 0]), ...sides.map(k => piece(box(0.02, 0.13, 0.1), DARK, [k * 0.16, 0.065, 0])), piece(box(0.4, 0.004, 0.07), PAPER, [0, 0.153, 0]), piece(ball(0.04, 7, 5), RUST, [0.02, 0.17, 0], { size: [1.3, 0.7, 1] }), ...[-0.13, 0.13].map(x => piece(tube(0.02, 0.016, 0.035, 7), STRAW, [x, 0.17, 0.02])), piece(ball(0.02, 6, 4), RED, [-0.07, 0.165, -0.02])], [0.22, 0, 0.26], [0, -0.25, 0]));
    return still;
  },
  spyglass(site) {
    const glass = pivot(site, 0.27, 0.27, 0.22);
    solid(site, [0, 1, 2].map(i => beam(WOOD, [0.27 + Math.sin(i * 2.1) * 0.11, 0, 0.22 + Math.cos(i * 2.1) * 0.11], [0.27, 0.27, 0.22], 0.011)));
    solid(glass, [piece(tube(0.03, 0.024, 0.16, 8), STRAW, [0, 0, -0.04], { turn: [Math.PI / 2, 0, 0] }), piece(tube(0.042, 0.036, 0.13, 8), RED, [0, 0, 0.09], { turn: [Math.PI / 2, 0, 0] })]);
    glass.rotation.x = -0.4;
    return t => { glass.rotation.y = 0.5 + wave(t, 6) * 0.5; };
  },
  offended(site) { // She put up a fence.
    solid(site, [...Array.from({ length: 7 }, (_, i) => piece(box(0.035, 0.17 + (i % 3) * 0.02, 0.014), GREY, [-0.08 + i * 0.085, 0.09, 0.34 - i * 0.01], { turn: [0, 0.05, (i % 2 ? 0.06 : -0.05)] })), piece(box(0.58, 0.018, 0.012), WOOD, [0.18, 0.11, 0.35])]);
    return still;
  },
  sign(site) {
    solid(site, shift([piece(box(0.022, 0.26, 0.022), WOOD, [0, 0.13, 0]), piece(box(0.22, 0.12, 0.016), PALE, [0, 0.24, 0.014], { turn: [0, 0, 0.07] }), ...[0, 1, 2].map(i => piece(box(0.15 - i * 0.03, 0.011, 0.004), DARK, [0, 0.275 - i * 0.032, 0.024], { turn: [0, 0, 0.07] }))], [0.28, 0, 0.26], [0, -0.3, 0]));
    return still;
  },

  signal(site) { // Dry wood in a basket, waiting for a match.
    solid(site, [piece(tube(0.12, 0.07, 0.09, 8), DARK, [0, 0.9, 0]), ...[0, 1, 2, 3].map(i => beam(WOOD, [Math.sin(i * 1.6) * 0.07, 0.93, Math.cos(i * 1.6) * 0.07], [-Math.sin(i * 1.6) * 0.05, 1.03, -Math.cos(i * 1.6) * 0.05], 0.013))]);
    return still;
  },
  nest(site) {
    solid(site, [piece(ring(0.12, 0.045, 10), STRAW, [0, 0.9, 0], { turn: [Math.PI / 2, 0, 0] }), ...Array.from({ length: 9 }, (_, i) => beam(i % 2 ? WOOD : '#b8923c', [Math.sin(i * 0.8) * 0.17, 0.88 + (i % 3) * 0.02, Math.cos(i * 0.8) * 0.17], [Math.sin(i * 0.8 + 2.4) * 0.12, 0.92, Math.cos(i * 0.8 + 2.4) * 0.12], 0.008)), ...[[0.03, 0.02], [-0.04, 0.0]].map(([x, z]) => piece(ball(0.03, 6, 5), PAPER, [x, 0.92, z], { size: [0.8, 1, 0.8] }))]);
    const stork = pivot(site, 0.02, 0.93, -0.02);
    solid(stork, [piece(ball(0.06, 7, 5), PAPER, [0, 0.1, -0.02], { size: [0.8, 0.8, 1.4] }), beam(DARK, [0, 0, 0], [0, 0.07, 0], 0.007), piece(cone(0.03, 0.09, 4), DARK, [0, 0.1, -0.11], { turn: [-1.7, 0, 0] }), beam(PAPER, [0, 0.12, 0.05], [0, 0.23, 0.08], 0.018, 5, 0.013), piece(ball(0.026, 6, 5), PAPER, [0, 0.24, 0.085]), piece(cone(0.011, 0.1, 4), RED, [0, 0.235, 0.15], { turn: [Math.PI / 2, 0, 0] })]);
    return t => { stork.rotation.y = 0.5 + Math.round(wave(t, 5)) * 0.6; stork.rotation.x = wave(t, 1.3) > 0.9 ? 0.25 : 0; };
  },
  mast(site) {
    solid(site, [beam(STEEL, [0, 0.8, 0], [0, 1.26, 0], 0.014, 5, 0.008), ...[0.96, 1.06, 1.16].map(y => piece(ring(0.05 - (y - 0.96) * 0.1, 0.007, 8), '#c27a3c', [0, y, 0], { turn: [Math.PI / 2, 0, 0] })), ...[0, 1, 2].map(i => beam(DARK, [0, 1.2, 0], [Math.sin(i * 2.1 + 0.4) * 0.5, 0.02, Math.cos(i * 2.1 + 0.4) * 0.44], 0.004, 3)), piece(ring(0.07, 0.02, 9), '#c27a3c', [0.32, 0.02, 0.3], { turn: [Math.PI / 2, 0, 0] })]);
    const spark = solid(site, [piece(ball(0.022, 5, 4), LIGHT)], { at: [0, 1.28, 0], ...glow });
    return t => { spark.visible = (t % 1.7) < 0.12 || (t % 1.7 > 0.3 && t % 1.7 < 0.5); };
  },
  leaning(site) {
    solid(site, [beam(WOOD, [-0.36, 0, 0.18], [-0.12, 0.5, 0.02], 0.02), piece(box(0.12, 0.04, 0.1), SHADE, [-0.37, 0.02, 0.19]), ...rubble(0.3, 0.22, 5, WOOD)]);
    return still;
  },
  lamp(site) {
    solid(site, [piece(tube(0.1, 0.12, 0.04, 8), DARK, [0, 0.86, 0]), ...[0, 1, 2, 3, 4, 5].map(i => piece(box(0.012, 0.17, 0.012), DARK, [Math.sin(i * TAU / 6) * 0.095, 0.96, Math.cos(i * TAU / 6) * 0.095])), piece(tube(0.06, 0.06, 0.13, 8), '#b9cdd1', [0, 0.95, 0]), piece(cone(0.13, 0.1, 8), RUST, [0, 1.09, 0]), piece(ball(0.018, 5, 4), STRAW, [0, 1.15, 0])]);
    return still;
  },

  planks(site) {
    solid(site, [0, 1, 2, 3].map(i => piece(box(0.34, 0.025, 0.06), i % 2 ? WOOD : STRAW, [0.5 + (i % 2) * 0.03, 0.2 + Math.floor(i / 2) * 0.027, 0.2 + (i % 2) * 0.07], { turn: [0, 0.2 + i * 0.05, 0] })));
    return still;
  },
  forbidden(site) {
    solid(site, shift([piece(box(0.026, 0.3, 0.026), WOOD, [0, 0.15, 0]), piece(box(0.2, 0.15, 0.018), PAPER, [0, 0.26, 0.016]), ...sides.map(k => piece(box(0.17, 0.026, 0.008), RED, [0, 0.26, 0.03], { turn: [0, 0, k * 0.62] }))], [0.52, 0.17, 0.16], [0, -0.2, 0]));
    return still;
  },
  rope(site) {
    solid(site, [piece(ring(0.075, 0.022, 10), STRAW, [0.56, 0.2, 0.17], { turn: [Math.PI / 2, 0, 0] }), piece(ring(0.065, 0.02, 10), '#c39a3c', [0.56, 0.235, 0.17], { turn: [Math.PI / 2, 0, 0] }), beam(STRAW, [0.44, 0.3, 0.1], [0.1, 0.05, 0.12], 0.009, 4)]);
    const line = pivot(site, 0.1, 0.06, 0.12);
    solid(line, [beam(STRAW, [0, 0, 0], [-0.02, -0.12, 0.02], 0.008, 4)]);
    return t => { line.rotation.z = wave(t, 2.2) * 0.3; };
  },
  toll(site) {
    solid(site, [piece(box(0.17, 0.24, 0.15), PAPER, [0.6, 0.29, 0.2]), piece(gable(0.22, 0.08, 0.2), BLUE, [0.6, 0.41, 0.2]), piece(box(0.09, 0.08, 0.01), DARK, [0.6, 0.32, 0.277]), piece(box(0.03, 0.17, 0.03), DARK, [0.44, 0.25, 0.14])]);
    const bar = pivot(site, 0.44, 0.31, 0.14);
    solid(bar, Array.from({ length: 5 }, (_, i) => piece(box(0.07, 0.026, 0.02), i % 2 ? PAPER : RED, [-0.035 - i * 0.07, 0, 0])));
    return t => { bar.rotation.z = 0.12 + wave(t, 3) * 0.05; };
  },

  flower(site) { // It grew out of its shoulder, and it is taking care of it.
    const stem = pivot(site, 0.25, 0.43, -0.05);
    stem.scale.setScalar(1.9);
    solid(stem, [beam(LEAF, [0, 0, 0], [0.01, 0.13, 0.07], 0.009), piece(ball(0.026, 5, 4), LEAF, [0.03, 0.06, 0.04], { size: [1.5, 0.4, 0.8] }), piece(ball(0.024, 6, 5), STRAW, [0.012, 0.15, 0.085]), ...[0, 1, 2, 3, 4].map(i => piece(ball(0.026, 5, 4), RED, [0.012 + Math.sin(i * 1.257) * 0.036, 0.15 + Math.cos(i * 1.257) * 0.036, 0.08], { size: [1, 1, 0.5] }))]);
    return t => { stem.rotation.z = wave(t, 3.1) * 0.14; };
  },
  waterer(site) {
    solid(site, [...[-0.26, -0.14, -0.02, 0.1].flatMap((x, i) => shift([piece(ball(0.05, 6, 4), WOOD, [0, 0.005, 0], { size: [1, 0.35, 1] }), ...tuft(0, 0, 1.2 - i * 0.12)], [x, 0, 0.4])), ...shift([piece(tube(0.04, 0.05, 0.08, 8), BLUE, [0, 0, 0]), beam(BLUE, [0.04, -0.01, 0], [0.13, 0.05, 0], 0.012), piece(tube(0.026, 0.014, 0.02, 7), BLUE, [0.135, 0.055, 0], { turn: [0, 0, -0.9] }), piece(ring(0.035, 0.008, 8, Math.PI), DARK, [-0.03, 0.03, 0], { turn: [0, 0, 1.2] })], [-0.33, 0.13, 0.16], [0, 0, -0.35])]);
    const drops = [0, 1, 2].map(() => solid(site, [piece(ball(0.012, 5, 4), '#7fb4e0')], { at: [-0.18, 0.1, 0.18] }));
    return t => drops.forEach((drop, i) => { const age = (t * 0.7 + i / 3) % 1; drop.position.set(-0.18 + age * 0.05, 0.14 - age * age * 0.14, 0.2 + age * 0.14); });
  },
  counter(site) { // It has been counting something in fives.
    solid(site, [...Array.from({ length: 3 }, (_, n) => n).flatMap(n => [0, 1, 2, 3].map(i => piece(box(0.012, 0.09, 0.012), PAPER, [-0.24 + n * 0.17 + i * 0.032, 0.045, 0.38 + n * 0.02]))), ...[0, 1].map(n => piece(box(0.15, 0.012, 0.012), PAPER, [-0.19 + n * 0.17, 0.045, 0.392 + n * 0.02], { turn: [0, 0, 0.5] })), ...[0, 1, 2, 3].map(i => piece(ball(0.026, 6, 4), i % 2 ? STONE : SHADE, [0.28 + (i % 2) * 0.06, 0.016, 0.3 + i * 0.045], { size: [1, 0.6, 1] }))]);
    return still;
  },
  guard(site) {
    solid(site, [beam(DARK, [0.36, 0, 0.2], [0.34, 0.8, 0.14], 0.014), piece(cone(0.034, 0.12, 4), STEEL, [0.338, 0.86, 0.135]), ...sides.map(k => piece(box(0.03, 0.17, 0.03), WOOD, [k * 0.3, 0.085, 0.45])), ...Array.from({ length: 6 }, (_, i) => piece(box(0.105, 0.04, 0.02), i % 2 ? PAPER : RED, [-0.262 + i * 0.105, 0.15, 0.45]))]);
    return still;
  },
  postman(site) {
    solid(site, [...shift([piece(box(0.2, 0.15, 0.08), WOOD), piece(box(0.21, 0.07, 0.09), '#a56d40', [0, 0.05, 0.004]), piece(box(0.03, 0.03, 0.01), STRAW, [0, 0.01, 0.05])], [0.29, 0.1, 0.22], [-0.1, -0.35, 0]), beam('#a56d40', [0.24, 0.17, 0.18], [0.06, 0.42, 0.04], 0.012), ...[[0.06, 0.42, 0.3], [0.18, 0.36, -0.4], [-0.16, 0.4, 0.9], [-0.04, 0.33, -0.2]].map(([x, z, turn], i) => piece(box(0.09, 0.006, 0.06), i % 2 ? PALE : PAPER, [x, 0.006 + i * 0.002, z], { turn: [0, turn, 0] })), ...[[0.06, 0.42, 0.3], [-0.16, 0.4, 0.9]].map(([x, z, turn]) => piece(box(0.018, 0.004, 0.018), RED, [x, 0.012, z], { turn: [0, turn, 0] }))]);
    return still;
  },
};

// ---- The places -------------------------------------------------------------------------------
// (site, tale, stage) -> move(seconds). What moves by itself, moves in every stage it is in.

const BUILDERS = {
  ruin(site, tale, stage) {
    solid(site, [
      piece(box(0.44, 0.03, 0.3), SHADE, [-0.08, 0.01, 0.04], { turn: [0, 0.12, 0] }),
      piece(box(0.3, 0.03, 0.24), STONE, [0.22, 0.008, -0.2], { turn: [0, -0.25, 0] }),
      piece(box(0.13, 0.52, 0.15), STONE, [-0.25, 0.26, -0.15]),
      piece(box(0.16, 0.05, 0.18), PALE, [-0.25, 0.545, -0.15]),
      piece(box(0.13, 0.35, 0.15), STONE, [0.2, 0.175, -0.15]),
      piece(box(0.11, 0.09, 0.13), PALE, [0.185, 0.39, -0.15], { turn: [0, 0.25, 0.1] }),
      // The arch goes from the tall pillar and stops halfway.
      piece(ring(0.225, 0.062, 11, Math.PI * 0.66), STONE, [-0.025, 0.56, -0.15], { turn: [0, Math.PI, 0] }),
      ...[0.3, 0.9, 1.5].map(a => piece(box(0.02, 0.14, 0.15), PALE, [-0.025 - Math.cos(a) * 0.225, 0.56 + Math.sin(a) * 0.225, -0.15], { turn: [0, 0, Math.PI / 2 - a] })),
      piece(tube(0.055, 0.06, 0.24, 9), PALE, [-0.45, 0.12, 0.1]),
      piece(tube(0.072, 0.06, 0.03, 9), STONE, [-0.45, 0.25, 0.1]),
      piece(tube(0.055, 0.055, 0.26, 9), PALE, [0.46, 0.055, -0.02], { turn: [0, 0.5, Math.PI / 2] }),
      ...rubble(0.38, -0.3), ...rubble(-0.1, -0.38, 3),
      piece(ball(0.085, 6, 5), MOSS, [-0.27, 0.56, -0.12], { size: [1.1, 0.6, 1.2] }),
      piece(ball(0.06, 6, 4), LEAF, [-0.32, 0.4, -0.1], { size: [0.7, 1.4, 1] }),
      piece(ball(0.07, 6, 4), MOSS, [0.22, 0.36, -0.21], { size: [1.1, 0.5, 0.9] }),
      ...tuft(-0.36, 0.3), ...tuft(0.5, 0.2), ...tuft(-0.02, -0.02, 0.8),
    ]);
    return stage === 'spent' ? still : LEFT[tale]?.(site) || still;
  },
  workshop(site, tale, stage) {
    solid(site, [
      piece(box(0.76, 0.025, 0.56), GREY, [0, 0.0, -0.02]),
      piece(box(0.68, 0.36, 0.035), WOOD, [0, 0.18, -0.24]),
      ...[-0.22, -0.02, 0.18].map(x => piece(box(0.012, 0.36, 0.006), DARK, [x, 0.18, -0.219])),
      piece(box(0.035, 0.36, 0.34), GREY, [-0.33, 0.18, -0.08]),
      piece(box(0.035, 0.34, 0.035), WOOD, [0.33, 0.17, 0.08]), piece(box(0.035, 0.34, 0.035), WOOD, [-0.33, 0.17, 0.1]),
      // Half a roof: what the wind left of it.
      ...[[-0.3, 0], [-0.18, 0.02], [-0.06, -0.01], [0.1, 0.03], [0.3, -0.04]].map(([x, y], i) => piece(box(0.115, 0.018, i === 3 ? 0.26 : 0.46), i % 2 ? RUST : '#8c4a2a', [x, 0.39 + y, i === 3 ? -0.17 : -0.07], { turn: [0.13, i === 4 ? 0.12 : 0, y] })),
      piece(tube(0.045, 0.05, 0.4, 8), RUST, [0.22, 0.46, -0.27]), piece(tube(0.065, 0.065, 0.03, 8), DARK, [0.22, 0.67, -0.27]),
      // The wheel that moved everything, leaning on the wall.
      ...shift([piece(tube(0.15, 0.15, 0.045, 14), RUST, [0, 0, 0], { turn: [Math.PI / 2, 0, 0] }), piece(tube(0.05, 0.05, 0.055, 8), DARK, [0, 0, 0], { turn: [Math.PI / 2, 0, 0] }), ...Array.from({ length: 9 }, (_, i) => piece(box(0.05, 0.05, 0.045), RUST, [Math.cos(i * TAU / 9) * 0.165, Math.sin(i * TAU / 9) * 0.165, 0], { turn: [0, 0, i * TAU / 9] }))], [0.46, 0.16, 0.0], [-0.35, -0.5, 0]),
      ...tuft(-0.42, 0.24), ...tuft(0.4, 0.34, 0.9), ...tuft(-0.46, -0.2),
    ]);
    const lit = stage === 'lit';
    solid(site, [piece(box(0.12, 0.09, 0.012), lit ? LIGHT : '#33424d', [-0.12, 0.24, -0.219])], lit ? glow : {});
    const drift = lit ? smoke(site, { at: [0.22, 0.7, -0.27], size: 0.05, rise: 0.3, lean: 0.14 }) : still;
    const own = stage === 'spent' ? still : LEFT[tale]?.(site) || still;
    return t => { drift(t); own(t); };
  },
  hermit(site, tale, stage) {
    const gone = stage === 'spent';
    solid(site, [
      piece(tube(0.24, 0.25, 0.25, 9), WOOD, [-0.1, 0.125, -0.12]),
      ...Array.from({ length: 9 }, (_, i) => piece(box(0.014, 0.25, 0.014), DARK, [-0.1 + Math.sin(i * TAU / 9 + 0.35) * 0.243, 0.125, -0.12 + Math.cos(i * TAU / 9 + 0.35) * 0.243])),
      piece(cone(0.35, 0.3, 10), STRAW, [-0.1, 0.39, -0.12]),
      piece(cone(0.2, 0.17, 10), '#c39a3c', [-0.1, 0.485, -0.12]),
      piece(box(0.12, 0.012, 0.1), BLUE, [0.03, 0.375, 0.02], { turn: [0.75, 0.5, 0] }), // a patch
      piece(box(0.1, 0.17, 0.02), DARK, [-0.1, 0.085, 0.125]),
      piece(tube(0.022, 0.024, 0.17, 6), STEEL, [-0.24, 0.5, -0.16], { turn: [0, 0, 0.12] }), piece(cone(0.04, 0.04, 7), STEEL, [-0.255, 0.6, -0.16]),
      // The vegetable garden.
      piece(box(0.22, 0.02, 0.2), '#6f5238', [-0.4, 0.008, 0.27], { turn: [0, 0.25, 0] }),
      ...[0, 1, 2, 3, 4, 5].map(i => piece(ball(0.026, 5, 4), gone ? GREY : i % 3 === 1 ? RED : LEAF, [-0.46 + (i % 3) * 0.06, 0.035, 0.22 + Math.floor(i / 3) * 0.09], { size: [1, 0.8, 1] })),
      ...pine(0.3, -0.36, 1.25), ...pine(-0.45, -0.3, 1.0), ...pine(0.5, -0.12, 0.8),
      ...(gone ? sides.map(k => piece(box(0.17, 0.026, 0.012), PALE, [-0.1, 0.1, 0.14], { turn: [0, 0, k * 0.6] })) : []),
    ]);
    if (gone) return still;
    solid(site, [piece(box(0.05, 0.05, 0.012), LIGHT, [0.045, 0.15, 0.09], { turn: [0, 0.62, 0] })], glow);
    const drift = smoke(site, { at: [-0.258, 0.62, -0.16], size: 0.045, rise: 0.32, lean: 0.12 });
    const own = LEFT[tale]?.(site) || still;
    return t => { drift(t); own(t); };
  },
  tower(site, tale, stage) {
    const body = pivot(site);
    const lit = stage === 'lit';
    // Somebody propped it up, or nobody did.
    body.rotation.z = tale === 'leaning' ? (lit ? 0.03 : -0.17) : 0;
    const feet = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const at = ([x, z], y) => { const k = 0.23 - y * 0.16; return [x * k, y, z * k]; };
    solid(body, [
      ...feet.map(f => beam(WOOD, at(f, 0), at(f, 0.8), 0.022, 5, 0.016)),
      ...feet.flatMap((f, i) => { const g = feet[(i + 1) % 4]; return [beam(GREY, at(f, 0.06), at(g, 0.4), 0.01, 4), beam(GREY, at(g, 0.4), at(f, 0.76), 0.01, 4), beam(GREY, at(f, 0.4), at(g, 0.4), 0.011, 4)]; }),
      piece(box(0.32, 0.03, 0.32), WOOD, [0, 0.81, 0]),
      ...feet.map(([x, z]) => piece(box(0.016, 0.1, 0.016), DARK, [x * 0.14, 0.87, z * 0.14])),
      ...[[0, 1], [0, -1], [1, 0], [-1, 0]].map(([x, z]) => piece(box(x ? 0.012 : 0.3, 0.012, x ? 0.3 : 0.012), DARK, [x * 0.14, 0.92, z * 0.14])),
      ...[0, 1, 2, 3, 4, 5, 6].map(i => piece(box(0.09, 0.01, 0.012), PALE, [0, 0.1 + i * 0.1, 0.235 - i * 0.0155])),
      ...feet.map(([x, z]) => piece(box(0.09, 0.04, 0.09), SHADE, [x * 0.23, 0.015, z * 0.23])),
      ...tuft(0.36, 0.24), ...tuft(-0.38, 0.1),
    ]);
    // The arms that said things to the next hill.
    const arms = stage === 'spent' ? [] : sides.map(k => {
      const arm = pivot(body, k * 0.17, 0.7, 0.1);
      solid(arm, [piece(box(0.25, 0.018, 0.018), DARK, [k * 0.12, 0, 0]), piece(box(0.1, 0.1, 0.012), k > 0 ? STRAW : PAPER, [k * 0.24, 0, 0])]);
      return { arm, k };
    });
    // The stork moved out before the fire was lit.
    const own = stage === 'spent' || (lit && tale === 'nest') ? still : LEFT[tale]?.(body) || still;
    let flame = null;
    if (lit) {
      flame = solid(body, [piece(cone(0.085, 0.2, 6), EMBER, [0, 0.1, 0]), piece(cone(0.048, 0.13, 6), LIGHT, [0.01, 0.075, 0.03])], { at: [0, 0.93, 0], ...glow });
      if (tale === 'lamp') flame.scale.set(0.7, 0.55, 0.7);
    }
    return t => {
      own(t);
      for (const { arm, k } of arms) arm.rotation.z = lit ? k * (0.6 + Math.round(wave(t, 4, k * 0.2)) * 0.5) : -k * (1.15 + wave(t, 3.4) * 0.05);
      if (flame) flame.scale.y = (tale === 'lamp' ? 0.55 : 1) * (0.85 + 0.35 * chance(Math.floor(t * 9), 4));
    };
  },
  bridge(site, tale, stage) {
    const lit = stage === 'lit';
    for (const k of sides) solid(site, bridgeHalf(k, lit)).name = 'base';
    solid(site, [
      piece(box(0.13, 0.17, 0.2), STONE, [0, 0.05, 0]), piece(box(0.16, 0.03, 0.24), PALE, [0, lit ? 0.135 : 0.13, 0]),
      ...(lit ? [] : [beam(WOOD, [0.12, -0.02, 0.14], [0.3, 0.09, 0.22], 0.018), beam(GREY, [-0.3, -0.01, -0.1], [-0.12, 0.05, -0.2], 0.018)]),
    ]).name = 'base';
    return stage === 'open' ? LEFT[tale]?.(site) || still : still;
  },
  sleeper(site, tale, stage) {
    const gone = stage === 'spent';
    const lit = stage === 'lit';
    solid(site, [
      piece(ball(0.42, 12, 5), GRASS, [0, -0.13, -0.14], { size: [1.15, 0.5, 0.9] }), // the hill it sank into
      piece(box(0.4, 0.34, 0.28), COPPER, [0, 0.24, -0.12], { turn: [-0.12, 0, 0.05] }),
      piece(box(0.26, 0.16, 0.02), '#6c9084', [0, 0.27, 0.03], { turn: [-0.12, 0, 0.05] }),
      ...[-0.06, 0, 0.06].map(x => piece(box(0.02, 0.09, 0.012), DARK, [x, 0.19, 0.045], { turn: [-0.12, 0, 0.05] })),
      piece(box(0.42, 0.05, 0.3), RUST, [0.01, 0.42, -0.14], { turn: [-0.12, 0, 0.05] }),
      // One arm on the ground, the other on its knee.
      piece(ball(0.09, 8, 6), RUST, [-0.27, 0.36, -0.1]), beam(COPPER, [-0.28, 0.35, -0.09], [-0.36, 0.13, 0.08], 0.06, 7, 0.052), beam(COPPER, [-0.36, 0.13, 0.08], [-0.27, 0.03, 0.24], 0.055, 7, 0.06), piece(box(0.1, 0.05, 0.11), RUST, [-0.26, 0.025, 0.28], { turn: [0, 0.4, 0] }),
      piece(ball(0.09, 8, 6), RUST, [0.27, 0.37, -0.1]), beam(COPPER, [0.28, 0.35, -0.09], [0.33, 0.2, 0.08], 0.06, 7, 0.052), beam(COPPER, [0.33, 0.2, 0.08], [0.18, 0.19, 0.2], 0.055, 7, 0.05),
      ...sides.flatMap(k => [beam(COPPER, [k * 0.11, 0.1, 0], [k * 0.15, 0.14, 0.24], 0.075, 7, 0.065), beam(COPPER, [k * 0.15, 0.14, 0.24], [k * 0.16, 0.02, 0.4], 0.06, 7, 0.055), piece(box(0.13, 0.07, 0.15), RUST, [k * 0.165, 0.035, 0.44])]),
      piece(ball(0.1, 7, 5), MOSS, [-0.24, 0.44, -0.14], { size: [1.2, 0.5, 1.1] }), piece(ball(0.07, 6, 4), LEAF, [0.13, 0.45, -0.2], { size: [1.3, 0.5, 1] }), piece(ball(0.05, 6, 4), MOSS, [0.15, 0.2, 0.22], { size: [1.3, 0.5, 1] }),
      // A tree took it for a hill.
      beam(WOOD, [-0.25, 0.44, -0.16], [-0.3, 0.68, -0.18], 0.018, 5, 0.012), piece(ball(0.11, 7, 5), LEAF, [-0.31, 0.74, -0.18]), piece(ball(0.07, 6, 5), MOSS, [-0.23, 0.69, -0.13]),
      ...tuft(0.42, 0.3), ...tuft(-0.44, 0.36),
    ]);
    const head = pivot(site, 0.01, 0.44, 0.0);
    solid(head, [
      piece(tube(0.06, 0.07, 0.07, 8), DARK, [0, 0.01, -0.02]),
      piece(box(0.27, 0.2, 0.22), COPPER, [0, 0.13, 0.01]),
      piece(box(0.29, 0.035, 0.24), RUST, [0, 0.235, 0.01]),
      piece(tube(0.075, 0.075, 0.03, 12), DARK, [0, 0.135, 0.125], { turn: [Math.PI / 2, 0, 0] }),
      ...sides.map(k => piece(tube(0.035, 0.035, 0.03, 8), RUST, [k * 0.15, 0.13, 0.01], { turn: [0, 0, Math.PI / 2] })),
      beam(DARK, [0.1, 0.24, -0.04], [0.13, 0.36, -0.06], 0.008),
      piece(ring(0.05, 0.02, 9), STRAW, [-0.05, 0.265, 0.02], { turn: [Math.PI / 2, 0, 0] }), // somebody nests there
      ...(lit ? [] : [piece(tube(0.062, 0.062, 0.02, 12), '#6c9084', [0, 0.135, 0.137], { turn: [Math.PI / 2, 0, 0] }), piece(box(0.12, 0.01, 0.008), DARK, [0, gone ? 0.105 : 0.115, 0.15])]),
    ]);
    if (lit) solid(head, [piece(tube(0.055, 0.055, 0.02, 12), LIGHT, [0, 0.135, 0.137], { turn: [Math.PI / 2, 0, 0] })], glow);
    const own = gone ? still : LEFT[tale]?.(site) || still;
    return t => {
      const breath = wave(t, 4.6);
      head.rotation.set(gone ? 0.62 : lit ? 0.02 + breath * 0.02 : 0.36 + breath * 0.035, lit ? Math.round(wave(t, 5) * 2) * 0.2 : 0.08, gone ? 0.22 : 0.05);
      own(t);
    };
  },
};

/** Half a bridge, from the middle of the hex to one side of it (k: -1 or 1 along x). whole: it can be crossed. */
export function bridgeHalf(k, whole, long = 0.8) {
  const parts = [
    piece(box(0.2, 0.2, 0.4), STONE, [k * (long - 0.06), 0.06, 0]),
    piece(box(0.24, 0.035, 0.44), PALE, [k * (long - 0.06), 0.165, 0]),
    ...sides.map(z => piece(box(0.055, 0.17, 0.055), PALE, [k * (long - 0.13), 0.25, z * 0.18])),
  ];
  const planks = whole ? [0.04, 0.13, 0.22, 0.31, 0.4, 0.49, 0.58] : [0.36, 0.46, 0.56];
  planks.forEach((x, i) => {
    const loose = !whole && i === 0;
    parts.push(piece(box(0.078, 0.022, 0.33 + (i % 3) * 0.02), i % 2 ? WOOD : '#9a6a3e', [k * x, loose ? 0.11 : 0.165, 0], { turn: loose ? [0, 0.1, k * -0.7] : [0, (i % 2 ? 0.03 : -0.025), 0] }));
  });
  for (const z of sides) {
    parts.push(beam(DARK, [k * (whole ? 0 : 0.42), 0.14, z * 0.13], [k * (long - 0.1), 0.145, z * 0.13], 0.014, 4));
    if (whole) parts.push(beam(STRAW, [0, 0.265, z * 0.17], [k * (long - 0.13), 0.31, z * 0.18], 0.008, 4), piece(box(0.026, 0.13, 0.026), WOOD, [k * 0.3, 0.225, z * 0.17]));
    else parts.push(beam(STRAW, [k * (long - 0.13), 0.31, z * 0.18], [k * 0.4, 0.06, z * 0.2], 0.008, 4));
  }
  return parts;
}

export const PLACES = Object.freeze(Object.keys(BUILDERS));
export const STAGES = Object.freeze(['open', 'lit', 'spent']);

/** A place as a group, and what moves in it: { site, move(seconds) }. */
export function placeSite(kind, tale, stage = 'open') {
  const site = new THREE.Group();
  const move = BUILDERS[kind](site, tale, stage) || still;
  move(0);
  return { site, move };
}

// Where the smoke of a place comes out on the board, when there is a fire in it.
export const CHIMNEYS = Object.freeze({ hermit: [-0.258, 0.64, -0.16], workshop: [0.22, 0.72, -0.27], tower: [0, 1.16, 0] });

const NEAR = {
  ruin: { at: [0, 0.34, 0], half: 0.6 },
  workshop: { at: [0.03, 0.375, 0], half: 0.67 },
  tower: { at: [0, 0.855, 0], half: 0.49, pitch: 6 },
  bridge: { at: [0.16, 0.16, 0.02], half: 0.62, pitch: 22, yaw: 58 },
};

// ---- What moves around a place, whatever its tale --------------------------------------------
// Only in the portraits: on the board these would be more pieces to draw for nothing.

/** (site) -> move(seconds): the river runs, a crow pecks, the wind blows. */
const AROUND = {
  // The river goes under it, with a duck that has seen many bridges.
  bridge(site, stage) {
    const runs = [[0.24, 0.24, 0.0], [0.42, 0.34, 0.37], [0.55, 0.2, 0.71], [0.31, 0.16, 0.6], [-0.25, 0.3, 0.2], [-0.45, 0.24, 0.55], [-0.36, 0.18, 0.88]].map(([x, long, from]) => ({
      from, line: solid(site, [piece(box(0.05, 0.006, long), '#b9d3e6')], { at: [x, -0.03, 0] }),
    }));
    const duck = pivot(site, 0.4, -0.02, 0.4);
    solid(duck, [
      piece(ball(0.062, 9, 6), PAPER, [0, 0.022, 0], { size: [0.8, 0.62, 1.25] }),
      piece(cone(0.03, 0.06, 5), PAPER, [0, 0.045, -0.08], { turn: [-0.9, 0, 0] }),
      piece(box(0.012, 0.03, 0.075), GREY, [0.046, 0.034, -0.01]), piece(box(0.012, 0.03, 0.075), GREY, [-0.046, 0.034, -0.01]),
    ]);
    const neck = pivot(duck, 0, 0.045, 0.055);
    solid(neck, [
      piece(tube(0.017, 0.024, 0.05, 6), PAPER, [0, 0.02, 0]), piece(ball(0.032, 8, 6), LEAF, [0, 0.058, 0.004]),
      piece(cone(0.014, 0.045, 5), STRAW, [0, 0.053, 0.046], { turn: [Math.PI / 2, 0, 0] }),
      ...sides.map(k => piece(ball(0.006, 5, 4), DARK, [k * 0.026, 0.068, 0.02])),
    ]);
    // The plank that did not fall yet.
    let plank = null;
    if (stage !== 'lit') {
      plank = pivot(site, 0.33, 0.15, 0.17);
      solid(plank, [piece(box(0.008, 0.1, 0.008), STRAW, [0, -0.045, 0]), piece(box(0.075, 0.022, 0.2), '#9a6a3e', [0, -0.1, 0], { turn: [0.5, 0, 0] })]);
    }
    return t => {
      for (const { from, line } of runs) {
        const way = (t / 3.2 + from) % 1;
        line.position.z = -0.62 + way * 1.24;
        line.scale.z = Math.max(0.05, Math.sin(way * Math.PI));
      }
      duck.position.set(0.4 + wave(t, 7) * 0.07, -0.02 + wave(t, 1.5) * 0.008, 0.4 + wave(t, 9, 0.2) * 0.06);
      duck.rotation.set(wave(t, 1.5, 0.25) * 0.05, 0.9 + wave(t, 7, 0.25) * 0.7, 0);
      // It looks for something under the water now and then.
      neck.rotation.x = 1.9 * bump(t % 5.2, 3.1, 1.5);
      if (plank) { plank.rotation.z = wave(t, 2.2) * 0.34; plank.rotation.x = wave(t, 3.1) * 0.14; }
    };
  },
  // A crow keeps the tall pillar.
  ruin(site) {
    const crow = pivot(site, -0.25, 0.585, -0.12);
    solid(crow, sides.map(k => piece(tube(0.006, 0.006, 0.05, 4), STRAW, [k * 0.02, 0.012, 0])));
    const body = pivot(crow, 0, 0.055, 0);
    solid(body, [
      piece(ball(0.06, 9, 7), DARK, [0, 0.02, 0], { size: [0.8, 0.85, 1.3], turn: [-0.35, 0, 0] }),
      piece(box(0.05, 0.012, 0.11), DARK, [0, -0.002, -0.1], { turn: [0.25, 0, 0] }),
    ]);
    const wings = sides.map(k => { const wing = pivot(body, k * 0.04, 0.045, 0); solid(wing, [piece(box(0.014, 0.055, 0.12), '#40362d', [k * 0.007, -0.022, -0.02])]); return { wing, k }; });
    const head = pivot(body, 0, 0.065, 0.055);
    solid(head, [
      piece(ball(0.04, 9, 7), DARK, [0, 0.02, 0.005]), piece(cone(0.015, 0.06, 5), STRAW, [0, 0.014, 0.06], { turn: [Math.PI / 2, 0, 0] }),
      ...sides.map(k => piece(ball(0.009, 5, 4), PAPER, [k * 0.031, 0.03, 0.02])),
    ]);
    return t => {
      const turn = t % 6.4;
      const peck = turn > 3.4 && turn < 4.9 ? Math.abs(Math.sin((turn - 3.4) / 1.5 * Math.PI * 3)) : 0;
      const shake = turn > 5.4 && turn < 6 ? Math.abs(Math.sin((turn - 5.4) / 0.6 * Math.PI * 3)) : 0;
      crow.rotation.y = 0.5 + (turn > 5 ? -0.9 : 0);
      crow.position.y = 0.585 + shake * 0.05;
      body.rotation.x = peck * 0.75 + wave(t, 2.4) * 0.05;
      head.rotation.set(peck * 0.5, peck ? 0 : Math.round(wave(t, 3.2) * 1.4) * 0.65, 0);
      for (const { wing, k } of wings) wing.rotation.z = k * shake * 1.3;
    };
  },
  // The iron rooster on the roof still knows where the wind comes from.
  workshop(site) {
    solid(site, [piece(tube(0.01, 0.014, 0.26, 5), DARK, [-0.2, 0.5, -0.16])]);
    const vane = pivot(site, -0.2, 0.63, -0.16);
    solid(vane, [
      piece(box(0.36, 0.016, 0.014), DARK), piece(cone(0.045, 0.08, 4), DARK, [0.21, 0, 0], { turn: [0, 0, -Math.PI / 2], size: [1, 1, 0.4] }),
      // The rooster: body, neck, head, comb, beak and tail.
      piece(ball(0.085, 10, 7), RUST, [-0.02, 0.085, 0], { size: [1.15, 0.8, 0.3] }), piece(tube(0.028, 0.05, 0.11, 7), RUST, [0.06, 0.15, 0], { turn: [0, 0, -0.3], size: [1, 1, 0.5] }),
      piece(ball(0.036, 8, 6), RUST, [0.08, 0.205, 0], { size: [1, 1, 0.5] }), piece(box(0.05, 0.03, 0.016), STRAW, [0.075, 0.25, 0]), piece(cone(0.018, 0.055, 4), STRAW, [0.135, 0.2, 0], { turn: [0, 0, -Math.PI / 2] }),
      piece(ring(0.085, 0.026, 9, Math.PI * 0.75), RUST, [-0.125, 0.12, 0], { turn: [0, 0, 0.5], size: [1, 1, 0.5] }),
    ]);
    return t => { vane.rotation.y = 0.1 + wave(t, 5.5) * 0.75 + wave(t, 1.7) * 0.16; };
  },
  // A pennant nobody took down.
  tower(site) {
    const body = site.children[0]; // it leans with the tower
    solid(body, [piece(tube(0.008, 0.01, 0.36, 5), DARK, [-0.14, 1.02, -0.14]), piece(ball(0.016, 6, 5), STRAW, [-0.14, 1.205, -0.14])]);
    const cloth = [0, 1, 2, 3].reduce((all, i) => {
      const fold = i ? pivot(all[i - 1], -0.066, 0, 0) : pivot(body, -0.14, 1.14, -0.14);
      const high = 0.12 - i * 0.024;
      solid(fold, [piece(box(0.07, high, 0.008), i % 2 ? PAPER : RED, [-0.033, 0, 0])]);
      return [...all, fold];
    }, []);
    return t => cloth.forEach((fold, i) => {
      fold.rotation.y = (i ? 0 : 0.3 + wave(t, 6) * 0.2) + wave(t, 1.05, -i * 0.2) * (0.16 + i * 0.13);
      fold.rotation.z = i ? wave(t, 1.05, 0.25 - i * 0.2) * 0.12 : 0.05;
    });
  },
};

/** The portrait of a place that has no face of its own. */
export function placePortrait(kind, tale) {
  const group = new THREE.Group();
  const ground = kind === 'bridge'
    ? [piece(tube(0.82, 0.86, 0.05, 6), BLUE, [0, -0.06, 0], { turn: [0, Math.PI / 6, 0] }), ...sides.map(k => piece(tube(0.2, 0.26, 0.16, 7), GRASS, [k * 0.82, 0.02, 0], { size: [1, 1, 2] }))]
    : [piece(tube(0.62, 0.66, 0.06, 6), GRASS, [0, -0.045, 0], { turn: [0, Math.PI / 6, 0] })];
  solid(group, ground);
  const stages = Object.fromEntries(STAGES.map(stage => {
    const { site, move } = placeSite(kind, tale, stage);
    const around = AROUND[kind](site, stage);
    group.add(site);
    return [stage, { site, move: t => { move(t); around(t); } }];
  }));
  const { at, half, pitch = 17, yaw = 26 } = NEAR[kind];
  return {
    group,
    frame: { at, half, fov: 22, yaw, pitch },
    pose(mood, t) {
      CUT.constant = 99;
      const stage = mood === 'lit' ? 'lit' : mood === 'done' ? 'spent' : 'open';
      for (const [name, { site }] of Object.entries(stages)) site.visible = name === stage;
      stages[stage].move(t);
      // It gives a little when somebody picks it.
      const hop = mood === 'chosen' ? Math.sin(smooth(t / 0.4) * Math.PI) * 0.03 : 0;
      group.position.y = hop;
    },
  };
}

export { alive, merged, rad };

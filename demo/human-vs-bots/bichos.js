// The animals of the island, made of plain shapes: a guanaco, a capybara, a rhea
// and a bird. One geometry each, standing on y = 0 and looking toward +z, for
// the herds of the board (fauna3d.js) and for their portraits (manadas.js).
//
// Every vertex knows what it belongs to, so that one shader moves them all:
//   part.x  a leg: 1 or -1, the two that step together
//   part.y  the neck and the head: 0 where it grows out of the back, 1 at the nose
//   part.z  the ribbon of a tame one

import * as THREE from 'three';

import { ball, box, cone, merged, piece, ring, tube } from './hecho.js';

// Seen from far above nobody misses the ends of a leg or the nostrils: FINE is for
// the portraits.
let FINE = true;
const fine = parts => (FINE ? parts : []);
// And what only makes sense from far above: louder than life.
const rough = parts => (FINE ? [] : parts);

const sides = [-1, 1];

const of = (geometry, { leg = 0, head = 0, ribbon = 0 } = {}) => {
  const { position } = geometry.attributes;
  const data = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) data.set([leg, typeof head === 'function' ? Math.min(1, Math.max(0, head(position.getY(i), position.getZ(i)))) : head, ribbon], i * 3);
  geometry.setAttribute('part', new THREE.BufferAttribute(data, 3));
  return geometry;
};

/** A limb from one point to another, thinner at the end. bends: into how many pieces, for a neck. */
function limb(color, from, to, thick, thin, sides = 5, bends = 1) {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const g = piece(new THREE.CylinderGeometry(thin, thick, way.length(), FINE ? sides : Math.min(4, sides), FINE ? bends * 2 - 1 : bends, !FINE), color);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

const ribbonRing = (radius, thick) => (FINE ? ring(radius, thick, 9) : new THREE.TorusGeometry(radius, thick, 3, 7));
const RIBBON = '#ffffff'; // takes the colour of whose herd it is

const SHAPES = {
  // Cinnamon with a white belly, a grey face and its ears always up.
  guanaco() {
    const [COAT, BELLY, FACE, DARK] = FINE ? ['#bf7f4c', '#f3e8d2', '#7b6658', '#3a2a20'] : ['#a89e88', '#f3e8d2', '#5a3a24', '#3a2a20'];
    const neck = (y, z) => (z > 0.06 ? (y - 0.27) / 0.2 : 0);
    return [
      of(piece(ball(0.1, 8, 6), COAT, [0, 0.265, 0], { size: [0.82, 0.8, 1.5] })),
      of(piece(ball(0.085, 7, 5), BELLY, [0, 0.225, 0.01], { size: [0.8, 0.72, 1.45] })),
      of(piece(ball(0.062, 6, 5), COAT, [0, 0.285, 0.105], { size: [0.9, 1, 1] })),
      of(piece(cone(0.026, 0.08, 5), COAT, [0, 0.265, -0.165], { turn: [-2.3, 0, 0] })),
      of(limb(COAT, [0, 0.265, 0.115], [0, 0.475, 0.185], 0.05, 0.028, 6, 3), { head: neck }),
      of(limb(BELLY, [0, 0.255, 0.15], [0, 0.42, 0.2], 0.026, 0.014, 5, 2), { head: neck }),
      of(piece(ball(0.036, 7, 5), FACE, [0, 0.5, 0.2], { size: [0.95, 0.95, 1.15] }), { head: 1 }),
      of(piece(box(0.036, 0.032, 0.06), FACE, [0, 0.488, 0.242]), { head: 1 }),
      ...fine([of(piece(box(0.037, 0.014, 0.012), DARK, [0, 0.482, 0.27]), { head: 1 })]),
      ...sides.map(k => of(piece(cone(0.013, 0.07, 4), COAT, [k * 0.022, 0.55, 0.178], { turn: [-0.15, 0, -k * 0.2] }), { head: 1 })),
      ...fine(sides.map(k => of(piece(ball(0.0105, 5, 4), DARK, [k * 0.031, 0.507, 0.218]), { head: 1 }))),
      ...sides.flatMap(k => [0.1, -0.105].flatMap((z, i) => [
        of(limb(COAT, [k * 0.045, 0.23, z], [k * 0.043, 0.11, z + 0.006], 0.026, 0.014), { leg: k * (i ? -1 : 1) }),
        of(limb(BELLY, [k * 0.043, 0.11, z + 0.006], [k * 0.043, 0, z], 0.013, 0.011, 4), { leg: k * (i ? -1 : 1) }),
      ])),
      of(piece(ribbonRing(0.05, 0.02), RIBBON, [0, 0.34, 0.142], { turn: [1.25, 0, 0] }), { head: neck(0.34, 0.14), ribbon: 1 }),
    ];
  },
  // A barrel with a brick for a head; nothing worries it.
  capybara() {
    const [COAT, LIGHT, SNOUT, DARK] = FINE ? ['#b3804e', '#cfa06a', '#94643c', '#2c1c12'] : ['#8a4b28', '#b9793a', '#5a3a24', '#2c1c12'];
    const wide = FINE ? 0 : 0.045;
    const neck = (y, z) => (z - 0.05) / 0.1;
    return [
      of(piece(ball(0.1, 8, 6), COAT, [0, 0.118, -0.03], { size: [0.94, 0.88, 1.6] })),
      of(piece(ball(0.09, 7, 5), LIGHT, [0, 0.088, -0.025], { size: [0.92, 0.72, 1.55] })),
      of(piece(ball(0.078, 7, 5), COAT, [0, 0.14, 0.09], { size: [0.94, 0.92, 1.1] }), { head: neck }),
      of(piece(tube(0.05, 0.056, 0.15, 8), COAT, [0, 0.182, 0.17], { turn: [1.5, 0, 0], size: [0.98, 1, 0.9] }), { head: 1 }),
      of(piece(tube(0.05, 0.053, 0.05, 8), SNOUT, [0, 0.176, 0.252], { turn: [1.5, 0, 0], size: [1.02, 1, 0.92] }), { head: 1 }),
      ...fine([...sides.map(k => of(piece(ball(0.009, 5, 4), DARK, [k * 0.018, 0.2, 0.276]), { head: 1 })), of(piece(box(0.056, 0.008, 0.008), DARK, [0, 0.158, 0.277]), { head: 1 })]),
      ...sides.map(k => of(piece(ball(0.015, 5, 4), SNOUT, [k * 0.042, 0.232, 0.115], { size: [0.7, 1, 0.8] }), { head: 1 })),
      ...fine([...sides.map(k => of(piece(ball(0.0135, 6, 5), DARK, [k * 0.045, 0.208, 0.186]), { head: 1 })), ...sides.map(k => of(piece(ball(0.005, 4, 3), LIGHT, [k * 0.055, 0.215, 0.192]), { head: 1 }))]),
      ...sides.flatMap(k => [0.075, -0.13].map((z, i) => of(limb(SNOUT, [k * (0.056 + wide), 0.075, z], [k * (0.058 + wide * 1.6), 0, z + 0.012], 0.03, 0.024), { leg: k * (i ? -1 : 1) }))),
      ...rough([
        of(piece(box(0.13, 0.1, 0.12), COAT, [0, 0.19, 0.19]), { head: 1 }),
        of(piece(box(0.12, 0.085, 0.06), SNOUT, [0, 0.185, 0.275]), { head: 1 }),
        ...sides.map(k => of(piece(ball(0.03, 5, 4), SNOUT, [k * 0.066, 0.25, 0.135]), { head: 1 })),
      ]),
      of(piece(ribbonRing(0.077, 0.017), RIBBON, [0, 0.15, 0.105], { turn: [0.25, 0, 0] }), { head: neck(0, 0.105), ribbon: 1 }),
    ];
  },
  // A sack of feathers on two stilts, with a neck that sees over everything.
  rhea() {
    const [COAT, PALE, DARK, LEG, BEAK] = ['#93816b', '#efe6d6', '#352c25', '#8d8068', '#c9a35c'];
    const neck = (y, z) => (z > 0.02 ? (y - 0.31) / 0.2 : 0);
    return [
      of(piece(ball(0.105, 8, 6), COAT, [0, 0.29, -0.02], { size: [0.94, 0.88, 1.32] })),
      of(piece(ball(0.09, 7, 5), PALE, [0, 0.25, -0.03], { size: [0.86, 0.75, 1.25] })),
      ...sides.map(k => of(piece(cone(0.07, 0.22, 5), COAT, [k * 0.068, 0.275, -0.085], { turn: [-1.75, 0, k * 0.12], size: [0.55, 1, 1] }))),
      of(piece(cone(0.06, 0.15, 5), PALE, [0, 0.325, -0.165], { turn: [-1.35, 0, 0], size: [1.25, 1, 0.6] })),
      of(piece(ball(0.07, 6, 4), PALE, [0, 0.345, -0.05], { size: [0.55, 0.5, 1.3] })),
      of(limb(DARK, [0, 0.32, 0.07], [0, 0.39, 0.118], 0.045, 0.026, 6), { head: neck }),
      of(limb(PALE, [0, 0.385, 0.114], [0, 0.56, 0.142], 0.024, 0.015, 5, 3), { head: neck }),
      of(piece(ball(0.026, 6, 5), PALE, [0, 0.578, 0.152], { size: [0.85, 0.85, 1.15] }), { head: 1 }),
      of(piece(ball(0.02, 6, 4), DARK, [0, 0.594, 0.146], { size: [0.8, 0.6, 1.1] }), { head: 1 }),
      of(piece(cone(0.014, 0.05, 4), BEAK, [0, 0.572, 0.196], { turn: [Math.PI / 2, 0, 0], size: [1.2, 1, 0.7] }), { head: 1 }),
      ...fine(sides.map(k => of(piece(ball(0.007, 5, 4), DARK, [k * 0.02, 0.584, 0.168]), { head: 1 }))),
      ...sides.flatMap(k => [
        of(limb(PALE, [k * 0.042, 0.25, 0], [k * 0.044, 0.165, 0.02], 0.034, 0.016), { leg: k }),
        of(limb(LEG, [k * 0.044, 0.165, 0.02], [k * 0.046, 0.01, -0.012], 0.012, 0.009, 4), { leg: k }),
        of(piece(box(0.026, 0.01, 0.055), LEG, [k * 0.046, 0.006, 0.006]), { leg: k }),
      ]),
      of(piece(ribbonRing(0.034, 0.016), RIBBON, [0, 0.4, 0.12], { turn: [1.4, 0, 0] }), { head: neck(0.4, 0.12), ribbon: 1 }),
    ];
  },
};

export const BEAST_KINDS = Object.freeze(Object.keys(SHAPES));

/**
 * How each one bends: where its neck grows from ({ y, z }), how far down the head
 * goes to graze (radians), where its legs hang from, and its size on the board.
 */
export const BENDS = Object.freeze({
  guanaco: Object.freeze({ y: 0.28, z: 0.115, down: 2.05, hip: 0.235, size: 1.12, girth: 0.17 }),
  capybara: Object.freeze({ y: 0.14, z: 0.06, down: 0.5, hip: 0.08, size: 1.18, girth: 0.17 }),
  rhea: Object.freeze({ y: 0.325, z: 0.075, down: 2.35, hip: 0.25, size: 1.1, girth: 0.14 }),
});

/** An animal as one geometry. fine: with its eyes and nostrils, for a portrait. */
export function beastShape(kind, { fine: whole = true } = {}) {
  FINE = whole;
  try {
    return merged(SHAPES[kind]());
  } finally {
    FINE = true;
  }
}

/** A bird with its wings out, one unit across. part.x: how far out on the wing, by side. */
export function birdShape() {
  const wing = k => {
    const g = new THREE.BufferGeometry();
    const p = [[0.03, 0, 0.12], [0.03, 0, -0.1], [0.27, 0.03, -0.03], [0.25, 0.03, 0.17], [0.5, 0, -0.14]];
    const faces = [[0, 1, 2], [0, 2, 3], [3, 2, 4]];
    const at = faces.flatMap(face => (k > 0 ? face : [...face].reverse()).flatMap(i => [p[i][0] * k, p[i][1], p[i][2]]));
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.computeVertexNormals();
    const count = at.length / 3;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, (_, i) => (Math.abs(at[i * 3]) > 0.4 ? 0.25 : 1)).flatMap(v => [v, v, v]), 3));
    const part = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) part.set([at[i * 3], 0, 0], i * 3);
    g.setAttribute('part', new THREE.BufferAttribute(part, 3));
    return g;
  };
  return merged([
    of(piece(ball(0.05, 6, 4), '#ffffff', [0, 0, 0], { size: [0.9, 0.7, 2.4] })),
    of(piece(cone(0.05, 0.1, 4), '#dddddd', [0, 0, -0.15], { turn: [Math.PI / 2, 0, 0], size: [1.4, 1, 0.4] })),
    wing(1),
    wing(-1),
  ]);
}

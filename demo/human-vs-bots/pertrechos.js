// What tells a tank from a car and the later robots from the first one: the board
// has one model for each family, and here each type gets its own gear, made of
// plain shapes and hung on the model (a tank's on the body, a robot's on its
// bones, so it swings with them). Used by the board (models3d.js) and by the
// portraits (nucleo.js).

import * as THREE from 'three';
import { alive, ball, box, cone, dome, gable, merged, piece, ring, tube } from './hecho.js';

const sides = [-1, 1];
const FRONT = [Math.PI / 2, 0, 0]; // a tube that points forward

const BLUE = '#2f6bc4';
const DEEP = '#234f94';
const STEEL = '#8b959c';
const DARK = '#23272b';
const OCHRE = '#d9b04a';
const RED = '#cf3a2c';
const PLATE = '#5d676f';
const PALE = '#a9b3b9';
const PAPER = '#ebe2cd';
const SKY = '#3f86e0';
const WOOD = '#8a5a34';
const EYES = '#f1dda0';
const LAMP = '#ff2a10'; // the filter of the portraits prints this red as a light

// A track around both wheels of a side: they are still in there.
function track(k) {
  const outline = (r, half) => {
    const s = new THREE.Shape();
    s.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2);
    s.absarc(-half, 0, r, Math.PI / 2, Math.PI * 1.5);
    s.closePath();
    return s;
  };
  const slab = (r, half, thick, color, x) => piece(new THREE.ExtrudeGeometry(outline(r, half), { depth: thick, bevelEnabled: false, curveSegments: 5 }), color, [x, 0.152, 0], { turn: [0, -Math.PI / 2, 0] });
  return [
    slab(0.152, 0.285, 0.17, DARK, k * 0.27 + 0.085),
    slab(0.108, 0.275, 0.18, PLATE, k * 0.27 + 0.09),
    ...[-0.27, -0.09, 0.09, 0.27].map(z => piece(tube(0.07, 0.07, 0.2, 9), STEEL, [k * 0.27, 0.15, z], { turn: [0, 0, Math.PI / 2] })),
    // The links stand out along the top and the bottom.
    ...Array.from({ length: 9 }, (_, i) => piece(box(0.18, 0.016, 0.03), '#3a3f44', [k * 0.27, 0.308, -0.3 + i * 0.075])),
    piece(box(0.19, 0.02, 0.62), BLUE, [k * 0.275, 0.335, -0.02]),
    piece(box(0.02, 0.07, 0.56), DEEP, [k * 0.365, 0.305, -0.02]),
  ];
}

// In the space of the model, standing on y = 0 and looking toward +z.
const KITS = {
  tank: {
    on: { '': () => [
      ...sides.flatMap(track),
      piece(tube(0.155, 0.19, 0.11, 8), BLUE, [0, 0.52, -0.05], { turn: [0, Math.PI / 8, 0] }),
      piece(tube(0.12, 0.155, 0.045, 8), DEEP, [0, 0.597, -0.05], { turn: [0, Math.PI / 8, 0] }),
      piece(tube(0.05, 0.055, 0.03, 8), STEEL, [-0.05, 0.632, -0.08]),
      piece(box(0.14, 0.085, 0.09), DEEP, [0, 0.53, 0.12]),
      piece(tube(0.028, 0.034, 0.44, 8), STEEL, [0, 0.545, 0.36], { turn: [Math.PI / 2 - 0.06, 0, 0] }),
      piece(tube(0.044, 0.044, 0.075, 8), DARK, [0, 0.572, 0.58], { turn: [Math.PI / 2 - 0.06, 0, 0] }),
      piece(tube(0.036, 0.036, 0.02, 8), OCHRE, [0, 0.553, 0.42], { turn: [Math.PI / 2 - 0.06, 0, 0] }),
      piece(box(0.09, 0.08, 0.13), STEEL, [0, 0.52, -0.24]), // what it carries behind
      piece(tube(0.006, 0.008, 0.3, 4), DARK, [0.09, 0.75, -0.14]),
      piece(box(0.075, 0.04, 0.005), OCHRE, [0.128, 0.87, -0.14]),
    ] },
    height: 0.66,
  },
  // Quick: two thrusters on its back, a gun over the shoulder and long ears.
  robot_mk2: {
    on: {
      Spine02: () => [
        piece(box(0.22, 0.2, 0.07), PLATE, [-0.02, 0.67, -0.2]),
        ...sides.flatMap(k => [
          piece(tube(0.052, 0.058, 0.24, 8), PALE, [-0.02 + k * 0.095, 0.69, -0.255], { turn: [0.22, 0, 0] }),
          piece(tube(0.058, 0.03, 0.05, 8), RED, [-0.02 + k * 0.095, 0.82, -0.225], { turn: [0.22, 0, 0] }),
          piece(tube(0.05, 0.072, 0.07, 8), DARK, [-0.02 + k * 0.095, 0.545, -0.29], { turn: [0.22, 0, 0] }),
          piece(tube(0.042, 0.042, 0.012, 8), LAMP, [-0.02 + k * 0.095, 0.51, -0.297], { turn: [0.22, 0, 0] }),
        ]),
        // The gun, on a bracket over the left shoulder.
        piece(box(0.05, 0.13, 0.05), DARK, [0.19, 0.85, -0.06]),
        piece(box(0.105, 0.1, 0.24), RED, [0.2, 0.93, -0.03]),
        piece(box(0.115, 0.03, 0.25), PLATE, [0.2, 0.985, -0.03]),
        ...sides.map(k => piece(tube(0.02, 0.022, 0.19, 7), DARK, [0.2 + k * 0.026, 0.925, 0.17], { turn: FRONT })),
        piece(tube(0.02, 0.02, 0.012, 7), LAMP, [0.2, 0.965, 0.092], { turn: FRONT }),
      ],
      Head: () => sides.flatMap(k => [
        piece(tube(0.007, 0.012, 0.24, 5), DARK, [-0.03 + k * 0.1, 0.94, -0.03], { turn: [-0.3, 0, -k * 0.28] }),
        piece(ball(0.019, 6, 5), LAMP, [-0.03 + k * 0.133, 1.055, -0.066]),
      ]),
    },
    height: 1.0,
  },
  // Slow and hard to move: a wall on one arm, a pole axe in the other hand.
  sentinel: {
    on: {
      Spine02: () => [
        ...sides.flatMap(k => [
          piece(ball(0.15, 9, 6), PALE, [-0.025 + k * 0.265, 0.775, -0.01], { size: [0.95, 0.72, 1.05] }),
          piece(ring(0.142, 0.018, 12), RED, [-0.025 + k * 0.265, 0.765, -0.01], { turn: FRONT, size: [0.95, 1.05, 1] }),
          piece(cone(0.03, 0.09, 6), PLATE, [-0.025 + k * 0.29, 0.9, -0.01], { turn: [0, 0, -k * 0.3] }),
        ]),
        piece(box(0.26, 0.09, 0.05), PALE, [-0.025, 0.55, 0.145], { turn: [-0.2, 0, 0] }),
      ],
      Head: () => [
        piece(ring(0.16, 0.05, 11, Math.PI), RED, [-0.03, 0.84, -0.01], { turn: [0, Math.PI / 2, 0], size: [1, 1, 0.55] }),
        piece(ring(0.12, 0.03, 11, Math.PI), PLATE, [-0.03, 0.84, -0.01], { turn: [0, Math.PI / 2, 0], size: [1, 1, 1.1] }),
        piece(box(0.3, 0.045, 0.06), PALE, [-0.03, 0.835, 0.175], { turn: [0.25, 0, 0] }),
      ],
      // Turned a little to the front, where it is wanted.
      L_Forearm: () => [
        piece(box(0.05, 0.56, 0.36), PLATE, [0, 0.44, 0]),
        piece(box(0.036, 0.5, 0.3), PALE, [0.022, 0.44, 0]),
        // A slit to look through, a red foot and its bolts.
        piece(box(0.02, 0.035, 0.2), DARK, [0.034, 0.6, 0]),
        piece(box(0.024, 0.075, 0.3), RED, [0.03, 0.235, 0]),
        ...sides.flatMap(k => [0.33, 0.52, 0.67].map(y => piece(ball(0.014, 5, 4), DARK, [0.042, y, k * 0.125]))),
        piece(cone(0.13, 0.14, 4), PLATE, [0.005, 0.11, 0], { turn: [Math.PI, 0, 0], size: [0.28, 1, 1.35] }),
      ].map(part => part.rotateY(-0.62).translate(0.33, 0, 0.1)),
      R_Hand: () => [
        piece(tube(0.015, 0.017, 0.98, 6), DARK, [-0.31, 0.49, 0.075]),
        piece(box(0.03, 0.05, 0.05), OCHRE, [-0.31, 0.83, 0.075]),
        piece(tube(0.13, 0.13, 0.02, 3), PALE, [-0.31, 0.84, 0.16], { turn: [0, 0, Math.PI / 2], size: [1, 1, 1.1] }),
        piece(cone(0.03, 0.14, 5), PALE, [-0.31, 1.03, 0.075]),
        piece(cone(0.024, 0.1, 5), PALE, [-0.31, 0.84, -0.01], { turn: [-Math.PI / 2, 0, 0] }),
      ],
    },
    height: 1.02,
  },
  // ---- For the board only: what each one is known by from afar ----
  // A pale helmet with its crest, a round shield and a lance with a pennant.
  warrior: {
    on: {
      Head: () => [
        piece(dome(0.118), PAPER, [0.044, 0.762, 0], { turn: [-0.16, 0, 0], size: [1, 0.92, 1.04] }),
        piece(tube(0.13, 0.137, 0.024, 12), SKY, [0.044, 0.764, 0.002], { turn: [-0.16, 0, 0] }),
        piece(box(0.036, 0.085, 0.2), OCHRE, [0.044, 0.885, -0.025], { turn: [-0.16, 0, 0] }),
      ],
      L_Forearm: () => [
        piece(tube(0.185, 0.185, 0.03, 16), SKY, [0, 0, 0], { turn: FRONT }),
        piece(tube(0.146, 0.146, 0.036, 16), PAPER, [0, 0, 0.006], { turn: FRONT }),
        piece(tube(0.062, 0.062, 0.05, 10), OCHRE, [0, 0, 0.01], { turn: FRONT }),
      ].map(part => part.rotateX(-0.25).rotateY(0.55).translate(0.235, 0.42, 0.1)),
      R_Hand: () => [
        piece(tube(0.017, 0.019, 0.98, 6), WOOD, [-0.2, 0.5, 0.03]),
        piece(cone(0.055, 0.19, 4), PAPER, [-0.2, 1.07, 0.03], { size: [1, 1, 0.6] }),
        piece(box(0.2, 0.12, 0.014), OCHRE, [-0.31, 0.9, 0.03]),
      ],
    },
    height: 1.02,
  },
  // A black visor with two pale eyes, and a saw for a hand.
  visor: {
    on: {
      Head: () => [
        piece(box(0.3, 0.1, 0.05), DARK, [-0.03, 0.762, 0.2], { turn: [-0.62, 0, 0] }),
        ...sides.map(k => piece(box(0.075, 0.05, 0.05), EYES, [-0.03 + k * 0.075, 0.768, 0.212], { turn: [-0.62, 0, 0] })),
      ],
    },
    height: 0.9,
  },
  // For the portraits only: the light behind those eyes, or behind the slit.
  stare: {
    on: { Head: () => sides.map(k => piece(box(0.079, 0.054, 0.05), LAMP, [-0.03 + k * 0.075, 0.77, 0.2145], { turn: [-0.62, 0, 0] })) },
    height: 0.9,
  },
  slit: {
    on: { Head: () => [piece(box(0.156, 0.03, 0.02), LAMP, [-0.031, 0.795, 0.186])] },
    height: 0.9,
  },
  saw: {
    on: {
      Spine02: () => sides.map(k => piece(box(0.1, 0.06, 0.15), PALE, [-0.03 + k * 0.215, 0.8, -0.01], { turn: [0, 0, -k * 0.25] })),
      R_Hand: () => [
        piece(box(0.06, 0.07, 0.2), DARK, [-0.31, 0.4, 0.11]),
        piece(tube(0.19, 0.19, 0.024, 18), PALE, [-0.35, 0.39, 0.23], { turn: [0, 0, Math.PI / 2] }),
        ...Array.from({ length: 9 }, (_, i) => piece(box(0.024, 0.07, 0.07), PALE, [-0.35, 0.39 + Math.sin(i * 0.698) * 0.185, 0.23 + Math.cos(i * 0.698) * 0.185], { turn: [-i * 0.698 + 0.785, 0, 0] })),
        piece(tube(0.07, 0.07, 0.05, 10), RED, [-0.35, 0.39, 0.23], { turn: [0, 0, Math.PI / 2] }),
      ],
    },
    height: 0.9,
  },
};
// The gear a model has on the board when its kind has none of its own.
const FAMILY = Object.freeze({ 'unit-warrior': ['warrior'], 'unit-robot': ['saw', 'visor'] });
const OWN = Object.freeze(['tank', 'robot_mk2', 'sentinel']);

export const KIT_IDS = OWN;
/** The tracks, the turret and the gun, for whoever makes the whole tank (figuras3d.js). */
export const tankParts = () => KITS.tank.on['']();

const shapes = new Map(); // kit -> [{ bone, geometry }]
function shapesOf(kit) {
  if (!shapes.has(kit)) shapes.set(kit, Object.entries(KITS[kit].on).map(([bone, make]) => ({ bone, geometry: merged(make()) })));
  return shapes.get(kit);
}

/**
 * Where each piece of a kit goes on a figure that stands in its idle pose: a
 * matrix in the space of its bone, or null where there is no such bone. Every
 * copy of the model shares it.
 */
export function kitPlaces(standing, kit) {
  standing.updateMatrixWorld(true);
  return shapesOf(kit).map(({ bone }) => {
    const node = bone ? standing.getObjectByName(bone) : standing;
    return node ? node.matrixWorld.clone().invert() : null;
  });
}

/** Hangs a kit on a figure. Returns its meshes. */
export function giveKit(object, kit, places, material) {
  return shapesOf(kit).map(({ bone, geometry }, i) => {
    const parent = bone ? object.getObjectByName(bone) : object;
    if (!parent || !places[i]) return null;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'kit';
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(places[i]);
    parent.add(mesh);
    return mesh;
  }).filter(Boolean);
}

export const kitHeight = kit => KITS[kit].height;
/** The gear of a kind of unit, or null: 'tank', 'robot_mk2' and 'sentinel' have their own. */
export const kitOf = unitType => (OWN.includes(unitType) ? unitType : null);
/** All that a unit wears on the board, the one that gives its height first. */
export const gearOf = (unitType, model) => (kitOf(unitType) ? [unitType, ...(unitType === 'robot_mk2' && model === 'unit-robot' ? ['visor'] : [])] : FAMILY[model] || []);

/**
 * What whoever stays for some days at a place puts up beside it, as one geometry
 * with a `life` (vida3d.js): people a tent, a bedroll and a fire; a machine, a
 * post to plug in to. It stands to the right of the unit, a step back.
 */
export function campShape(kind) {
  const parts = kind === 'bot' ? [
    piece(tube(0.1, 0.12, 0.04, 6), PLATE, [0.42, 0.02, -0.12]),
    piece(box(0.07, 0.34, 0.06), DARK, [0.42, 0.2, -0.12]),
    piece(box(0.12, 0.08, 0.09), RED, [0.42, 0.4, -0.12]),
    alive(piece(box(0.07, 0.02, 0.01), '#e8503a', [0.42, 0.4, -0.07]), { lamp: '#ff3a1c' }),
    ...[[0.36, 0.3, -0.08, 0.26, 0.12, 0], [0.26, 0.12, 0, 0.12, 0.2, 0.02]].map(([x, y, z, u, v, w]) => {
      const way = new THREE.Vector3(u - x, v - y, w - z);
      return piece(tube(0.012, 0.012, way.length(), 5), DARK).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize())).translate((x + u) / 2, (y + v) / 2, (z + w) / 2);
    }),
  ] : [
    piece(gable(0.34, 0.24, 0.3), BLUE, [0.44, 0.0, -0.16], { turn: [0, Math.PI / 2 - 0.35, 0] }),
    piece(new THREE.ConeGeometry(0.09, 0.17, 3), DARK, [0.49, 0.08, 0.0], { turn: [0, -0.35, 0], size: [1, 1, 0.3] }),
    piece(tube(0.03, 0.03, 0.17, 7), OCHRE, [0.22, 0.03, -0.24], { turn: [0, 0.5, Math.PI / 2] }),
    ...[0, 1, 2].map(i => piece(tube(0.011, 0.011, 0.13, 4), '#6b4a2b', [0.3, 0.02, 0.2], { turn: [Math.PI / 2, 0, i * 1.05] })),
    alive(piece(cone(0.035, 0.1, 5), '#ff8a3c', [0.3, 0.07, 0.2]), { lamp: '#ff7a1c' }),
    alive(piece(cone(0.02, 0.06, 5), '#ffe28a', [0.305, 0.055, 0.215]), { lamp: '#ffb84a' }),
  ];
  return merged(parts.map(part => (part.attributes.life ? part : alive(part))));
}

// The bodies of the board. The files bring skeletons that walk, fight and fall,
// but their painted skins turn to mud in a print of flat inks: from above, a
// soldier was a blue lump. Here each of them gets a body of plain shapes in three
// or four inks, bound to the bones of its file as a single mesh, so it moves with
// the same clips. Cars and tanks are made whole, with wheels that turn. The
// portraits (nucleo.js) are of these same bodies.

import * as THREE from 'three';
import { ball, box, cone, dome, merged, piece, ring, slab, tube } from './hecho.js';
import { tankParts } from './pertrechos.js';
import { SKIN_SEEN } from './personas.js';

const sides = [-1, 1];
const ACROSS = [0, 0, Math.PI / 2];
const ACROSS_FLAT = [Math.PI / 2, 0, 0];

const SKY = '#3f86e0';
const DEEP = '#234f94';
const NAVY = '#1c3558';
const PAPER = '#ebe2cd';
const SKIN = '#edb57e';
const OCHRE = '#d9b04a';
const WOOD = '#8a5a34';
const BOOT = '#5a3a24';
const RED = '#cf3a2c';
const STEEL = '#8b959c';
const PLATE = '#5d676f';
const DARK = '#23272b';
const INK = '#1d1a15';
const GLASS = '#7fb2ea';
const LAMP = '#f1dda0';
const IRON = '#465158';
const PALE = '#a9b3b9';
const SIGHT = '#ff5a36';

const UP = new THREE.Vector3(0, 1, 0);

// A tube from one point to another: an arm, a leg.
function limb(from, to, thick, thin, color, faces = 7) {
  const a = new THREE.Vector3(...from);
  const way = new THREE.Vector3(...to).sub(a);
  return piece(tube(thin, thick, way.length(), faces), color)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// The clothes of the four, as their portraits have them (personas.js).
const torso = color => piece(tube(0.13, 0.104, 0.18, 9), color, [0.02, 0.555, 0.036], { size: [1, 1, 0.8] });
const round = color => at => [piece(ball(0.058, 9, 7), color, at)];
const WARDROBE = {
  // A short cape over a pale shirt, and the scarf.
  alba: { skin: SKIN_SEEN.tan, legs: WOOD, hip: PAPER, arms: PAPER, shoulders: round(SKY), chest: () => [
    torso(PAPER),
    piece(tube(0.085, 0.2, 0.14, 9), SKY, [0.02, 0.585, 0.02], { size: [1, 1, 0.8] }),
    piece(tube(0.201, 0.206, 0.018, 9), OCHRE, [0.02, 0.512, 0.02], { size: [1, 1, 0.8] }),
    piece(ring(0.066, 0.03, 10), RED, [0.02, 0.655, 0.03], { turn: ACROSS_FLAT }),
    piece(cone(0.03, 0.09, 4), RED, [-0.02, 0.59, 0.125], { turn: [-0.35, 0, -0.4] }),
  ] },
  // A sailor's coat with its brass, open on the stripes.
  tomas: { skin: SKIN_SEEN.fair, legs: PAPER, hip: DEEP, arms: DEEP, shoulders: (at, k) => [piece(ball(0.058, 9, 7), DEEP, at), piece(box(0.1, 0.028, 0.1), OCHRE, [at[0], at[1] + 0.05, at[2]], { turn: [0, 0, -k * 0.24] })], chest: () => [
    torso(DEEP),
    piece(box(0.08, 0.16, 0.02), PAPER, [0.02, 0.56, 0.132]),
    ...[0.6, 0.56, 0.52].map(y => piece(box(0.082, 0.014, 0.02), INK, [0.02, y, 0.135])),
    ...sides.flatMap(k => [0.58, 0.52].map(y => piece(ball(0.014, 6, 5), OCHRE, [0.02 + k * 0.066, y, 0.13]))),
  ] },
  // Sleeves up and overalls, one strap undone.
  ines: { skin: SKIN_SEEN.dark, legs: SKY, hip: SKY, arms: PAPER, shoulders: round(PAPER), chest: () => [
    torso(PAPER),
    piece(box(0.15, 0.11, 0.022), SKY, [0.02, 0.525, 0.128]),
    piece(box(0.07, 0.05, 0.016), OCHRE, [0.02, 0.53, 0.142]),
    piece(tube(0.007, 0.007, 0.08, 5), RED, [0.036, 0.56, 0.148], { turn: [0, 0, -0.15] }),
    piece(box(0.03, 0.12, 0.02), SKY, [-0.036, 0.615, 0.112], { turn: [-0.35, 0, 0.1] }),
    piece(ball(0.013, 6, 5), OCHRE, [-0.036, 0.572, 0.136]),
    piece(box(0.028, 0.06, 0.018), SKY, [0.094, 0.565, 0.13], { turn: [0, 0, -0.75] }),
  ] },
  // On guard: a padded jacket and a plate on each shoulder.
  bruno: { skin: SKIN_SEEN.fair, legs: NAVY, hip: SKY, arms: SKY, shoulders: (at, k) => [piece(dome(0.074), PALE, [at[0], at[1] - 0.004, at[2]], { turn: [0, 0, -k * 0.3] }), piece(tube(0.076, 0.082, 0.022, 9), STEEL, [at[0] + k * 0.003, at[1] - 0.012, at[2]], { turn: [0, 0, -k * 0.3] })], chest: () => [
    torso(SKY),
    ...[-0.05, 0, 0.05].map(x => piece(box(0.01, 0.13, 0.012), INK, [0.02 + x, 0.54, 0.137 - Math.abs(x) * 0.25])),
    piece(tube(0.062, 0.1, 0.05, 9), PALE, [0.02, 0.645, 0.03]),
    piece(box(0.034, 0.034, 0.014), RED, [0.02, 0.628, 0.122], { turn: [-0.5, 0, 0.785] }),
  ] },
};

// Each one in the space of its model, standing in its idle pose and looking toward +z.
const DOLLS = {
  // A soldier: pale tunic, blue coat, brown boots. The sign, the saucepan and the
  // knife on a pole are its gear (pertrechos.js). The file stands on a
  // plinth, so its ground is at 0.062.
  'unit-warrior': () => ({
    L_Thigh: [limb([0.088, 0.44, 0.01], [0.083, 0.25, 0.014], 0.05, 0.044, NAVY)],
    R_Thigh: [limb([-0.012, 0.44, 0.01], [-0.006, 0.255, 0.052], 0.05, 0.044, NAVY)],
    L_Calf: [limb([0.083, 0.27, 0.016], [0.076, 0.09, 0], 0.052, 0.05, BOOT), piece(box(0.09, 0.055, 0.155), BOOT, [0.08, 0.09, 0.03])],
    R_Calf: [limb([-0.006, 0.27, 0.052], [-0.012, 0.09, 0], 0.052, 0.05, BOOT), piece(box(0.09, 0.055, 0.155), BOOT, [-0.018, 0.09, 0.028])],
    Hip: [
      piece(tube(0.102, 0.172, 0.17, 9), PAPER, [0.038, 0.38, 0.014], { size: [1, 1, 0.86] }),
      piece(tube(0.174, 0.18, 0.03, 9), SKY, [0.038, 0.3, 0.014], { size: [1, 1, 0.86] }),
      piece(tube(0.116, 0.116, 0.034, 9), WOOD, [0.038, 0.466, 0.012], { size: [1, 1, 0.86] }),
      piece(box(0.05, 0.046, 0.02), OCHRE, [0.038, 0.466, 0.112]),
    ],
    Spine02: [
      piece(tube(0.138, 0.104, 0.19, 9), SKY, [0.04, 0.565, 0], { size: [1, 1, 0.78] }),
      piece(tube(0.062, 0.086, 0.034, 9), PAPER, [0.042, 0.664, -0.002]),
      ...sides.map(k => piece(ball(0.017, 6, 5), OCHRE, [0.04 + k * 0.045, 0.585, 0.098])),
    ],
    L_Upperarm: [piece(ball(0.066, 9, 7), PAPER, [0.17, 0.615, -0.052], { size: [1.05, 0.85, 1] }), limb([0.176, 0.6, -0.056], [0.188, 0.455, -0.072], 0.042, 0.038, SKY)],
    R_Upperarm: [piece(ball(0.066, 9, 7), PAPER, [-0.086, 0.618, -0.052], { size: [1.05, 0.85, 1] }), limb([-0.092, 0.604, -0.055], [-0.121, 0.443, -0.066], 0.042, 0.038, SKY)],
    L_Forearm: [limb([0.188, 0.465, -0.073], [0.219, 0.325, -0.004], 0.036, 0.03, SKIN), piece(ball(0.04, 7, 6), SKIN, [0.222, 0.31, 0.004])],
    R_Forearm: [limb([-0.121, 0.455, -0.067], [-0.147, 0.345, -0.022], 0.036, 0.03, SKIN), piece(ball(0.04, 7, 6), SKIN, [-0.15, 0.325, -0.014])],
    // Only the neck: the face comes with the saucepan (pertrechos.js).
    Head: [piece(tube(0.05, 0.06, 0.08, 8), SKIN, [0.044, 0.7, 0.004])],
  }),
  // Whoever goes off to found a city takes the house along: a pack taller than
  // its back, with the bedroll on top and the pan hanging, and a staff to lean on.
  // What each one wears is what it wears in its portrait.
  'unit-pioneer': person => {
    const { skin, legs, hip, arms, shoulders, chest } = WARDROBE[person] || WARDROBE.alba;
    return {
      L_Thigh: [limb([0.082, 0.39, 0.038], [0.075, 0.2, 0.042], 0.052, 0.046, legs)],
      R_Thigh: [limb([-0.04, 0.388, 0.04], [-0.033, 0.2, 0.08], 0.052, 0.046, legs)],
      L_Calf: [limb([0.075, 0.215, 0.043], [0.067, 0.04, 0.03], 0.053, 0.052, BOOT), piece(box(0.092, 0.055, 0.155), BOOT, [0.07, 0.03, 0.055])],
      R_Calf: [limb([-0.033, 0.215, 0.08], [-0.034, 0.045, 0.028], 0.053, 0.052, BOOT), piece(box(0.092, 0.055, 0.155), BOOT, [-0.038, 0.034, 0.05])],
      Hip: [
        piece(tube(0.102, 0.138, 0.12, 9), hip, [0.02, 0.395, 0.041], { size: [1, 1, 0.86] }),
        piece(tube(0.115, 0.118, 0.032, 9), BOOT, [0.02, 0.458, 0.041], { size: [1, 1, 0.86] }),
      ],
      Spine02: [
        ...chest(),
        piece(box(0.25, 0.32, 0.15), OCHRE, [0.02, 0.55, -0.135]),
        piece(box(0.26, 0.075, 0.165), WOOD, [0.02, 0.695, -0.135]),
        piece(box(0.12, 0.1, 0.03), WOOD, [0.02, 0.5, -0.215]),
        piece(tube(0.065, 0.065, 0.32, 9), PAPER, [0.02, 0.79, -0.135], { turn: ACROSS }),
        ...sides.map(k => piece(tube(0.068, 0.068, 0.035, 9), SKY, [0.02 + k * 0.09, 0.79, -0.135], { turn: ACROSS })),
        piece(tube(0.062, 0.055, 0.02, 10), STEEL, [0.158, 0.53, -0.14], { turn: ACROSS }),
        piece(box(0.012, 0.1, 0.018), STEEL, [0.16, 0.44, -0.14]),
      ],
      L_Upperarm: [...shoulders([0.158, 0.585, 0.004], 1), limb([0.164, 0.575, 0.001], [0.175, 0.43, -0.015], 0.044, 0.04, arms)],
      R_Upperarm: [...shoulders([-0.115, 0.585, 0.004], -1), limb([-0.121, 0.576, 0.001], [-0.145, 0.432, -0.01], 0.044, 0.04, arms)],
      L_Forearm: [limb([0.175, 0.44, -0.015], [0.195, 0.33, 0.032], 0.037, 0.032, skin), piece(ball(0.041, 7, 6), skin, [0.194, 0.305, 0.042])],
      R_Forearm: [limb([-0.145, 0.442, -0.01], [-0.186, 0.285, 0.056], 0.037, 0.032, skin), piece(ball(0.041, 7, 6), skin, [-0.188, 0.26, 0.068])],
      R_Hand: [piece(tube(0.015, 0.018, 0.86, 6), BOOT, [-0.2, 0.42, 0.085]), piece(ball(0.03, 7, 5), OCHRE, [-0.2, 0.86, 0.085])],
    };
  },
  // A boiler on two legs: all three robots are this one, and what each of them
  // carries (pertrechos.js) says which, and the head who it plays for (cabezas.js).
  'unit-robot': () => ({
    L_Thigh: [limb([0.056, 0.47, -0.016], [0.048, 0.28, -0.011], 0.044, 0.044, DARK, 6), piece(ball(0.058, 7, 5), PALE, [0.05, 0.288, 0.004])],
    R_Thigh: [limb([-0.132, 0.468, -0.014], [-0.121, 0.278, 0.034], 0.044, 0.044, DARK, 6), piece(ball(0.058, 7, 5), PALE, [-0.121, 0.284, 0.05])],
    L_Calf: [limb([0.05, 0.27, -0.01], [0.036, 0.05, -0.026], 0.052, 0.08, IRON, 6), piece(box(0.15, 0.06, 0.22), DARK, [0.04, 0.032, 0.012]), piece(box(0.152, 0.04, 0.05), PALE, [0.04, 0.03, 0.115])],
    R_Calf: [limb([-0.122, 0.266, 0.034], [-0.126, 0.054, -0.03], 0.052, 0.08, IRON, 6), piece(box(0.15, 0.06, 0.22), DARK, [-0.134, 0.034, 0.006]), piece(box(0.152, 0.04, 0.05), PALE, [-0.134, 0.032, 0.109])],
    Hip: [piece(box(0.25, 0.09, 0.17), IRON, [-0.038, 0.486, -0.012]), piece(box(0.09, 0.1, 0.03), OCHRE, [-0.038, 0.482, 0.08])],
    Spine02: [
      piece(tube(0.215, 0.15, 0.25, 8), RED, [-0.036, 0.648, 0], { turn: [0, Math.PI / 8, 0], size: [1.06, 1, 0.86] }),
      piece(tube(0.152, 0.158, 0.034, 8), DARK, [-0.036, 0.528, 0], { turn: [0, Math.PI / 8, 0], size: [1.06, 1, 0.86] }),
      piece(box(0.15, 0.095, 0.03), DARK, [-0.036, 0.628, 0.155], { turn: [0.22, 0, 0] }),
      ...[-0.028, 0, 0.028].map(y => piece(box(0.13, 0.012, 0.02), PALE, [-0.036, 0.628 + y, 0.17 + y * 0.22], { turn: [0.22, 0, 0] })),
      piece(box(0.2, 0.2, 0.08), IRON, [-0.036, 0.65, -0.185]),
      piece(tube(0.12, 0.17, 0.06, 8), IRON, [-0.034, 0.79, 0.01], { turn: [0, Math.PI / 8, 0] }),
    ],
    L_Upperarm: [piece(ball(0.078, 8, 6), IRON, [0.186, 0.7, -0.004]), limb([0.184, 0.69, -0.006], [0.191, 0.54, -0.024], 0.04, 0.036, DARK, 6)],
    R_Upperarm: [piece(ball(0.078, 8, 6), IRON, [-0.24, 0.708, -0.002]), limb([-0.236, 0.7, -0.004], [-0.26, 0.55, -0.015], 0.04, 0.036, DARK, 6)],
    L_Forearm: [
      limb([0.191, 0.56, -0.026], [0.216, 0.43, 0.036], 0.044, 0.064, RED, 6),
      limb([0.215, 0.436, 0.034], [0.219, 0.418, 0.042], 0.066, 0.066, PALE, 6),
      limb([0.195, 0.42, 0.04], [0.19, 0.32, 0.085], 0.02, 0.012, DARK, 4), limb([0.245, 0.42, 0.04], [0.245, 0.32, 0.08], 0.02, 0.012, DARK, 4),
    ],
    R_Forearm: [
      limb([-0.26, 0.568, -0.016], [-0.29, 0.432, 0.038], 0.044, 0.064, RED, 6),
      limb([-0.289, 0.438, 0.036], [-0.293, 0.42, 0.043], 0.066, 0.066, PALE, 6),
      piece(ball(0.045, 6, 5), DARK, [-0.302, 0.39, 0.056]),
    ],
    // Only the neck: the head is the one of the rival it plays for (cabezas.js).
    Head: [piece(tube(0.08, 0.1, 0.09, 8), DARK, [-0.031, 0.8, 0.03])],
  }),
};

export const hasDoll = id => Object.hasOwn(DOLLS, id);

/**
 * The body of a kind, ready to take the place of the skin of its file. standing:
 * the figure in its idle pose, where the shapes were drawn; each one goes back
 * from there to where the skeleton had it when it was bound. person: whose
 * clothes a pioneer has on.
 */
export function dollShape(standing, id, person = null) {
  standing.updateMatrixWorld(true);
  let skin = null;
  standing.traverse(node => { if (node.isSkinnedMesh && !skin) skin = node; });
  if (!skin) return null;
  const { bones, boneInverses } = skin.skeleton;
  const unbound = skin.bindMatrix.clone().invert();
  const parts = [];
  for (const [name, pieces] of Object.entries(DOLLS[id](person))) {
    const at = bones.findIndex(bone => bone.name === name);
    const shape = merged(pieces);
    if (at < 0) continue;
    shape.applyMatrix4(unbound.clone().multiply(boneInverses[at].clone().invert()).multiply(bones[at].matrixWorld.clone().invert()));
    const count = shape.attributes.position.count;
    shape.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : at)), 4));
    shape.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
    parts.push(shape);
  }
  return parts.length ? merged(parts) : null;
}

/** Puts that body on a copy of the figure, in place of its skin. */
export function wearDoll(object, geometry, material) {
  let worn = false;
  object.traverse(node => {
    if (!node.isMesh) return;
    if (node.isSkinnedMesh && !worn) {
      node.geometry = geometry;
      node.material = material;
      worn = true;
    } else node.visible = false;
  });
}

// ---- What has an engine --------------------------------------------------------

// A plain wheel with a pale hub and one spoke, so that one sees it turn.
const wheel = (name, at, radius, wide) => ({ name, at, parts: [
  piece(tube(radius, radius, wide, 13), DARK, [0, 0, 0], { turn: ACROSS }),
  piece(tube(radius * 0.6, radius * 0.6, wide * 1.12, 9), PAPER, [0, 0, 0], { turn: ACROSS }),
  piece(box(wide * 1.2, radius * 0.22, radius * 1.1), PLATE),
] });

const MACHINES = {
  // Older than whoever drives it: a grille that stands up, a door of another car, a
  // back made of planks with all they own on it, and a log for a bumper.
  car: {
    height: 0.66,
    nodes: () => [
      { name: 'body', at: [0, 0, 0], parts: [
        piece(box(0.22, 0.05, 0.68), DARK, [0, 0.145, -0.01]),
        // The bonnet and its grille.
        piece(box(0.17, 0.14, 0.2), SKY, [0, 0.25, 0.18]),
        piece(tube(0.085, 0.085, 0.2, 8), SKY, [0, 0.31, 0.18], { turn: [Math.PI / 2, 0, 0], size: [1, 0.5, 1] }),
        piece(box(0.19, 0.2, 0.035), PAPER, [0, 0.265, 0.295]),
        ...[-0.055, -0.018, 0.018, 0.055].map(x => piece(box(0.017, 0.15, 0.02), DARK, [x, 0.262, 0.31])),
        piece(ball(0.02, 6, 5), OCHRE, [0, 0.38, 0.295]),
        ...sides.map(k => piece(ball(0.045, 8, 6), LAMP, [k * 0.135, 0.3, 0.28])),
        ...sides.map(k => piece(tube(0.05, 0.05, 0.03, 8), DARK, [k * 0.135, 0.3, 0.262], { turn: [Math.PI / 2, 0, 0] })),
        piece(tube(0.033, 0.03, 0.44, 7), WOOD, [0, 0.155, 0.36], { turn: ACROSS }),
        // Mudguards.
        ...sides.map(k => piece(box(0.1, 0.022, 0.2), DEEP, [k * 0.19, 0.29, 0.215], { turn: [0.12, 0, 0] })),
        ...sides.map(k => piece(box(0.1, 0.022, 0.13), DEEP, [k * 0.19, 0.245, 0.08], { turn: [-0.75, 0, 0] })),
        // Where one sits: a door in another colour, and half a windscreen.
        piece(box(0.28, 0.13, 0.2), SKY, [0, 0.245, -0.01]),
        piece(box(0.02, 0.12, 0.15), OCHRE, [0.142, 0.25, -0.01]),
        piece(box(0.27, 0.115, 0.016), DARK, [0, 0.365, 0.085], { turn: [-0.2, 0, 0] }),
        piece(box(0.235, 0.085, 0.02), GLASS, [0, 0.365, 0.087], { turn: [-0.2, 0, 0] }),
        // The back: planks, a crate, a sack and the wheel for later.
        piece(box(0.32, 0.03, 0.29), WOOD, [0, 0.2, -0.245]),
        ...sides.flatMap(k => [0.25, 0.305].map(y => piece(box(0.022, 0.04, 0.29), WOOD, [k * 0.155, y, -0.245]))),
        ...[0.25, 0.305].map(y => piece(box(0.32, 0.04, 0.022), WOOD, [0, y, -0.385])),
        piece(box(0.14, 0.13, 0.14), OCHRE, [-0.065, 0.285, -0.2], { turn: [0, 0.2, 0] }),
        piece(box(0.146, 0.024, 0.146), WOOD, [-0.065, 0.3, -0.2], { turn: [0, 0.2, 0] }),
        piece(ball(0.075, 8, 6), PAPER, [0.075, 0.28, -0.23], { size: [1, 1.05, 1.1] }),
        piece(tube(0.095, 0.095, 0.045, 12), DARK, [0.02, 0.3, -0.42], { turn: [Math.PI / 2, 0, 0] }),
        piece(tube(0.05, 0.05, 0.055, 8), PAPER, [0.02, 0.3, -0.422], { turn: [Math.PI / 2, 0, 0] }),
        // A stovepipe that smokes when it wants.
        piece(tube(0.022, 0.024, 0.3, 7), STEEL, [-0.165, 0.38, 0.06]),
        piece(cone(0.04, 0.035, 7), DARK, [-0.165, 0.55, 0.06]),
        // The driver.
        piece(tube(0.062, 0.085, 0.17, 8), PAPER, [0, 0.37, -0.06]),
        ...sides.map(k => limb([k * 0.07, 0.425, -0.05], [k * 0.045, 0.37, 0.045], 0.028, 0.024, PAPER, 6)),
        piece(ring(0.05, 0.01, 10), DARK, [0, 0.375, 0.055], { turn: [-0.7, 0, 0] }),
        piece(tube(0.06, 0.06, 0.035, 8), RED, [0, 0.455, -0.055]),
        piece(cone(0.04, 0.2, 4), RED, [0.05, 0.46, -0.17], { turn: [-1.75, 0, -0.25], size: [1, 1, 0.45] }),
        piece(ball(0.08, 9, 7), SKIN, [0, 0.535, -0.045]),
        piece(dome(0.094), WOOD, [0, 0.545, -0.055], { turn: [-0.15, 0, 0] }),
        ...sides.map(k => piece(box(0.03, 0.085, 0.05), WOOD, [k * 0.082, 0.51, -0.05])),
        piece(box(0.13, 0.045, 0.035), INK, [0, 0.55, 0.028]),
        ...sides.map(k => piece(ball(0.024, 7, 6), GLASS, [k * 0.032, 0.55, 0.046])),
        // A pole with its pennant, to be found again among the hills.
        piece(tube(0.009, 0.01, 0.52, 4), WOOD, [0.14, 0.52, -0.37]),
        piece(box(0.012, 0.1, 0.18), SKY, [0.14, 0.72, -0.46]),
      ] },
      ...sides.flatMap(k => [0.22, -0.25].map(z => wheel(`wheel${k}${z > 0 ? 'F' : 'B'}`, [k * 0.195, 0.125, z], 0.125, 0.07))),
    ],
  },
  tank: {
    height: 0.74,
    nodes: () => [
      { name: 'body', at: [0, 0, 0], parts: [
        ...tankParts(),
        piece(box(0.37, 0.17, 0.6), SKY, [0, 0.385, -0.03]),
        piece(box(0.36, 0.15, 0.13), SKY, [0, 0.355, 0.27], { turn: [-0.55, 0, 0] }),
        piece(box(0.3, 0.09, 0.08), PLATE, [0, 0.36, -0.35]),
        ...sides.map(k => piece(ball(0.032, 8, 6), LAMP, [k * 0.12, 0.4, 0.33])),
        piece(tube(0.182, 0.19, 0.034, 8), PAPER, [0, 0.5, -0.05], { turn: [0, Math.PI / 8, 0] }),
        // Whoever commands looks over the hatch.
        piece(ball(0.07, 9, 7), SKIN, [-0.05, 0.705, -0.075]),
        piece(dome(0.084), PAPER, [-0.05, 0.712, -0.082], { turn: [-0.12, 0, 0] }),
        piece(tube(0.092, 0.098, 0.018, 10), DEEP, [-0.05, 0.712, -0.08], { turn: [-0.12, 0, 0] }),
        // Mended with what there was: a plate of another colour, planks and a stovepipe.
        piece(box(0.16, 0.12, 0.02), OCHRE, [0.07, 0.385, 0.312], { turn: [-0.55, 0, 0.12] }),
        ...[-0.045, 0.045].map(z => piece(box(0.12, 0.022, 0.075), WOOD, [0.29, 0.352, -0.12 + z])),
        piece(tube(0.055, 0.055, 0.3, 8), PAPER, [0, 0.435, -0.36], { turn: ACROSS }),
        ...sides.map(k => piece(tube(0.058, 0.058, 0.03, 8), WOOD, [k * 0.085, 0.435, -0.36], { turn: ACROSS })),
        piece(tube(0.024, 0.026, 0.22, 7), STEEL, [-0.15, 0.53, -0.27]),
        piece(cone(0.042, 0.035, 7), DARK, [-0.15, 0.66, -0.27]),
      ] },
    ],
  },
};

// The seed of a factory comes down as the ones of a maple do: one wing, long and
// lopsided, that turns around a pod with an eye.
function mapleWing() {
  const s = new THREE.Shape();
  [[-0.03, -0.024], [0.09, -0.03], [0.2, -0.075], [0.33, -0.13], [0.45, -0.125], [0.535, -0.07], [0.55, -0.005], [0.5, 0.038], [0.3, 0.03], [-0.03, 0.024]].forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return slab(s, 0.012);
}

MACHINES.seeder = {
  height: 0.58,
  nodes: () => [
    { name: 'body', at: [0, 0, 0], parts: [
      piece(tube(0.1, 0.165, 0.13, 8), RED, [0, 0.335, 0], { turn: [0, Math.PI / 8, 0] }),
      piece(tube(0.172, 0.172, 0.03, 8), DARK, [0, 0.262, 0], { turn: [0, Math.PI / 8, 0] }),
      piece(cone(0.1, 0.07, 8), IRON, [0, 0.432, 0], { turn: [0, Math.PI / 8, 0] }),
      piece(tube(0.022, 0.026, 0.1, 6), DARK, [0, 0.47, 0]),
      // The eye, in its own tin.
      piece(tube(0.076, 0.07, 0.085, 10), STEEL, [0, 0.335, 0.135], { turn: [Math.PI / 2, 0, 0] }),
      piece(tube(0.059, 0.059, 0.012, 10), DARK, [0, 0.335, 0.18], { turn: [Math.PI / 2, 0, 0] }),
      piece(tube(0.043, 0.043, 0.014, 10), LAMP, [0, 0.335, 0.184], { turn: [Math.PI / 2, 0, 0] }),
      piece(box(0.17, 0.02, 0.09), RED, [0, 0.413, 0.142], { turn: [0.16, 0, 0] }),
      // What it carries, as big as itself: a seed with its point down, in three claws.
      piece(tube(0.15, 0.14, 0.08, 7), OCHRE, [0, 0.212, 0]),
      piece(tube(0.142, 0.055, 0.12, 7), OCHRE, [0, 0.112, 0]),
      piece(cone(0.055, 0.06, 7), DARK, [0, 0.024, 0], { turn: [Math.PI, 0, 0] }),
      piece(tube(0.147, 0.137, 0.018, 7), DARK, [0, 0.165, 0]),
      ...[0, 1, 2].flatMap(i => {
        const [x, z] = [Math.sin(i * 2.1 + 1.05), Math.cos(i * 2.1 + 1.05)];
        return [limb([x * 0.15, 0.27, z * 0.15], [x * 0.2, 0.18, z * 0.2], 0.02, 0.016, DARK, 5), limb([x * 0.2, 0.185, z * 0.2], [x * 0.12, 0.08, z * 0.12], 0.017, 0.009, PALE, 5)];
      }),
    ] },
    { name: 'rotor', at: [0, 0.515, 0], parts: [
      piece(mapleWing(), RED, [0.03, 0.006, 0], { turn: [-Math.PI / 2, 0, 0] }),
      limb([0, 0.006, -0.028], [0.53, 0.012, -0.03], 0.019, 0.01, DARK, 5),
      ...[[0.16, 0.24, 0.05], [0.25, 0.36, 0.09], [0.35, 0.47, 0.085]].map(([x, u, w]) => limb([x, 0.02, -0.02], [u, 0.02, w], 0.009, 0.005, PALE, 4)),
      limb([0, 0.006, 0], [-0.17, 0.006, 0], 0.016, 0.013, DARK, 5),
      piece(ball(0.045, 8, 6), IRON, [-0.185, 0.006, 0]),
      piece(tube(0.036, 0.042, 0.045, 8), STEEL),
    ] },
  ],
};

// Who works the land for the machines: a barrel of what it has drunk, a lamp for a
// face and a drill for a snout, high up on four thin legs. It steps over things.
MACHINES.digger = {
  height: 0.72,
  nodes: () => [
    { name: 'body', at: [0, 0, 0], parts: [
      piece(tube(0.112, 0.125, 0.16, 9), RED, [0, 0.445, -0.11], { turn: [1.32, 0, 0] }),
      piece(tube(0.078, 0.112, 0.09, 9), RED, [0, 0.474, -0.232], { turn: [-1.82, 0, 0] }),
      ...[-0.05, -0.17].map((z, i) => piece(tube(0.13 - i * 0.008, 0.13 - i * 0.008, 0.024, 9), DARK, [0, 0.43 + i * 0.03, z], { turn: [1.32, 0, 0] })),
      piece(tube(0.03, 0.05, 0.06, 7), PALE, [0, 0.49, -0.285], { turn: [-1.82, 0, 0] }),
      piece(tube(0.02, 0.022, 0.1, 6), DARK, [0.045, 0.585, -0.15]),
      piece(cone(0.036, 0.03, 7), RED, [0.045, 0.645, -0.15]),
      // The chest the legs come out of, and the neck.
      piece(box(0.17, 0.12, 0.17), IRON, [0, 0.4, 0.03]),
      piece(box(0.18, 0.03, 0.18), DARK, [0, 0.345, 0.03]),
      limb([0, 0.44, 0.06], [0, 0.53, 0.13], 0.042, 0.034, DARK, 6),
      // The lamp, with its shade.
      piece(cone(0.105, 0.12, 9), STEEL, [0, 0.56, 0.145], { turn: [-0.95, 0, 0] }),
      piece(tube(0.107, 0.107, 0.022, 9), RED, [0, 0.526, 0.192], { turn: [0.62, 0, 0] }),
      piece(ball(0.066, 9, 7), LAMP, [0, 0.522, 0.198]),
    ] },
    ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([k, j]) => ({ name: `paw${k > 0 ? 'L' : 'R'}${j > 0 ? 'F' : 'B'}`, at: [k * 0.075, 0.4, 0.03 + j * 0.06], parts: [
      piece(ball(0.038, 7, 5), DARK),
      limb([0, 0, 0], [k * 0.165, 0.13, j * 0.1], 0.03, 0.024, PALE, 5),
      piece(ball(0.034, 7, 5), RED, [k * 0.165, 0.13, j * 0.1]),
      limb([k * 0.165, 0.13, j * 0.1], [k * 0.265, -0.4, j * 0.19], 0.026, 0.01, DARK, 5),
      piece(tube(0.03, 0.036, 0.02, 6), IRON, [k * 0.263, -0.388, j * 0.188]),
    ] })),
    { name: 'arm', at: [0, 0.4, 0.11], parts: [
      piece(ball(0.045, 8, 6), DARK),
      limb([0, 0, 0], [0, -0.015, 0.2], 0.04, 0.036, IRON, 7),
      piece(tube(0.052, 0.058, 0.1, 8), RED, [0, -0.02, 0.215]),
      piece(tube(0.06, 0.06, 0.02, 8), DARK, [0, -0.07, 0.215]),
    ] },
    { name: 'drill', parent: 'arm', at: [0, -0.08, 0.215], parts: [
      piece(cone(0.042, 0.29, 7), STEEL, [0, -0.145, 0], { turn: [Math.PI, 0, 0] }),
      ...[0, 1, 2, 3].map(i => piece(ring(0.046 - i * 0.0085, 0.0085, 9), PALE, [0, -0.03 - i * 0.055, 0], { turn: [Math.PI / 2 + 0.32, 0, 0] })),
    ] },
  ],
};

/** What a unit is when nothing of its file is used, for models3d.js: { height, nodes }, or null. */
export const wholeOf = (id, unitType) => (id === 'unit-seeder' ? MACHINES.seeder : id === 'unit-digger' ? MACHINES.digger : id === 'unit-car' ? MACHINES[unitType === 'tank' ? 'tank' : 'car'] : null);

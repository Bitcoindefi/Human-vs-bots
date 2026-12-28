// The portraits of what the board already draws: robots with the skeleton of their
// file, vehicles, the procedural figures and the cities. They are made by the same
// code as the pieces (figuras3d.js), so the one on the card is the one on the map
// and a portrait never downloads anything.
// Every model stands on y = 0 and looks toward +z.

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { STYLES } from './cabezas.js';
import { townPlan } from './caserio.js';
import { chimneyOf, flagOf, HEART_AT, townShape } from './caserio3d.js';
import { dollShape, wearDoll, wholeOf } from './figuras3d.js';
import { headBox } from './gorros.js';
import { gearOf, giveKit, kitPlaces } from './pertrechos.js';
import { person } from './personas.js';
import { box, LIT, piece, pivot, rad, relight, smoke, solid, sparks, tube } from './hecho.js';
import { bump, chance, flicker, glance, shudder, smooth, sweep, swing, wave } from './gestos.js';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

function copyOf(template) {
  const object = SkeletonUtils.clone(template.object);
  object.traverse(node => { node.frustumCulled = false; });
  object.updateMatrixWorld(true);
  return object;
}

function boxOf(object) {
  const bounds = new THREE.Box3();
  object.traverse(node => { if (node.isMesh) bounds.expandByObject(node, true); });
  return bounds;
}

// ---- Bones -----------------------------------------------------------------------

const turnOfParent = new THREE.Quaternion();
const turnOfBone = new THREE.Quaternion();
const extra = new THREE.Quaternion();

// Turns a bone about an axis of the world, on top of the pose of the clip.
function turnBone(bone, axis, angle) {
  if (!bone || !angle) return;
  bone.parent.getWorldQuaternion(turnOfParent);
  turnOfBone.copy(turnOfParent).multiply(bone.quaternion);
  turnOfBone.premultiply(extra.setFromAxisAngle(axis, angle));
  bone.quaternion.copy(turnOfParent.invert()).multiply(turnOfBone);
  bone.updateMatrixWorld(true);
}

// What each mood adds to the idle clip, in radians: the head (yaw, nod, tilt),
// the back (bow), the chest (breath) and where the whole body goes.
const STILL = { yaw: 0, nod: 0, tilt: 0, bow: 0, breath: 0, side: 0, up: 0 };

const SOLDIER = {
  calm: (t, seed) => ({ yaw: glance(t, seed) * 0.42, nod: wave(t, 4.3, 0.3) * 0.05, breath: wave(t, 3.1) }),
  chosen: t => ({ yaw: rad(22) * smooth(t / 0.25), nod: bump(t, 0.35, 0.36) * 0.24 + bump(t, 0.72, 0.3) * 0.12, breath: wave(t, 3) }),
  work: (t, seed) => ({ yaw: glance(t * 0.8, seed) * 0.6, nod: 0.05, bow: 0.06, breath: wave(t, 2.2) }),
  hit: t => ({ yaw: shudder(t) * 0.3, tilt: shudder(t) * 0.4, nod: -0.2 * (1 - smooth(t / 0.8)), bow: -0.12 * (1 - smooth(t / 0.8)), side: shudder(t) * 0.09 }),
  weak: t => {
    const raise = bump(t % 7, 4.2, 1.7);
    return { yaw: 0.14 + raise * 0.2, nod: 0.1 - raise * 0.12, tilt: 0.2 - raise * 0.08, bow: 0.1 - raise * 0.04, breath: wave(t, 1.5) * 1.7 };
  },
  fallen: t => {
    const down = smooth(t / 0.75);
    return { nod: 0.62 * down, tilt: 0.3 * down, bow: 0.5 * down, up: -0.5 * down * down };
  },
};

const MACHINE = {
  calm: (t, seed) => ({ yaw: sweep(t, seed) * rad(15) }),
  chosen: () => ({ yaw: rad(24) }),
  think: (t, seed) => ({ yaw: sweep(t, seed, 1) * rad(15), nod: Math.round(wave(t, 1.7)) * 0.05 }),
  work: t => ({ nod: 0.12 + (1 - swing(t, 1).lift) * 0.1 }),
  hit: SOLDIER.hit,
  weak: (t, seed) => ({ yaw: Math.round(Math.sin(Math.floor(t * 5) * 2.3 + seed)) * 0.06, nod: 0.18, tilt: rad(15), bow: 0.1 }),
  fallen: t => {
    const down = smooth(t / 0.35);
    return { nod: 0.42 * down, tilt: rad(22) * down, bow: 0.3 * down, up: -0.4 * down };
  },
};

const bodies = new Map(); // the shape of a kind, the same for all its portraits
function bodyOf(standing, id) {
  if (!bodies.has(id)) bodies.set(id, dollShape(standing, id));
  return bodies.get(id);
}

/** A soldier or a robot, from the shoulders up: the idle clip there and back, and the gesture on top. */
function bust(template, { machine, seed, zoom, id, unitType, rival, lift = 0 }) {
  const group = new THREE.Group();
  const object = copyOf(template);
  group.add(object);
  const mixer = new THREE.AnimationMixer(object);
  const idle = mixer.clipAction(template.clips.idle);
  idle.play();
  mixer.update(0);
  object.updateMatrixWorld(true);
  wearDoll(object, bodyOf(object, id), LIT);
  // Up close the eyes are lamps: they turn amber, flicker and go out (filtro.js).
  for (const kit of gearOf(unitType, id, { rival, near: true })) giveKit(object, kit, kitPlaces(object, kit), LIT);
  const head = headBox(object) || boxOf(object);
  const size = head.getSize(new THREE.Vector3());
  const middle = head.getCenter(new THREE.Vector3());
  const tall = Math.max(size.y, size.x * 0.9, size.z * 0.9);
  const half = 1.02 * tall * zoom;

  const bones = Object.fromEntries(['Spine01', 'Spine02', 'NeckTwist01', 'NeckTwist02', 'Head'].map(name => [name, object.getObjectByName(name)]));
  // The mixer writes a bone only when its value changes, so a turn added by hand
  // would stay: each bone goes back to its clip pose first.
  const posed = new Map(Object.values(bones).filter(Boolean).map(bone => [bone, { clip: bone.quaternion.clone(), left: bone.quaternion.clone() }]));
  const spark = machine ? sparks(group, [middle.x + tall * 0.5, middle.y + tall * 0.3, middle.z + tall * 0.7], tall * 1.4) : null;
  const length = idle.getClip().duration;
  const moods = machine ? MACHINE : SOLDIER;

  return {
    group,
    frame: { at: [middle.x, middle.y + (lift - (machine ? 0.22 : 0.26)) * tall, middle.z], half, fov: 20, yaw: 24, pitch: 0 },
    pose(mood, t) {
      const gesture = { ...STILL, ...(moods[mood] || moods.calm)(t, seed) };
      const still = mood === 'fallen' || mood === 'hit';
      const along = still ? 0 : (t * (mood === 'weak' ? 1.6 : 1)) % (length * 2);
      idle.time = Math.min(along < length ? along : length * 2 - along, length - 1e-4);
      mixer.update(0);
      for (const [bone, was] of posed) {
        if (bone.quaternion.equals(was.left)) bone.quaternion.copy(was.clip);
        else was.clip.copy(bone.quaternion);
      }
      group.position.set(0, 0, 0);
      group.updateMatrixWorld(true);
      const { yaw, nod, tilt, bow, breath } = gesture;
      turnBone(bones.Spine01, RIGHT, bow * 0.5 - breath * 0.012);
      turnBone(bones.Spine02, RIGHT, bow * 0.5 - breath * 0.03);
      turnBone(bones.NeckTwist01, UP, yaw * 0.25);
      turnBone(bones.NeckTwist02, UP, yaw * 0.25);
      turnBone(bones.Head, UP, yaw * 0.5);
      turnBone(bones.Head, RIGHT, nod + breath * 0.02);
      turnBone(bones.Head, FRONT, tilt);
      for (const [bone, was] of posed) was.left.copy(bone.quaternion);
      group.position.set(gesture.side * half, gesture.up * half * 1.5 + breath * half * 0.012, 0);
      spark?.(mood === 'hit' ? t / 0.5 : mood === 'weak' ? ((t % 2.7) - 2.2) / 0.4 : -1);
    },
    eye: machine ? (mood, t) => (mood === 'fallen' ? t < 1 && flicker(t, seed) : mood === 'weak' ? flicker(t, seed) : true) : null,
  };
}

// ---- Vehicles and procedural figures -----------------------------------------------

function vehicle({ nodes }, { yaw = 34, zoom = 1, lift = 0, hovers = false, seed = 0 }) {
  const group = new THREE.Group();
  const body = pivot(group);
  const turning = nodes().map(({ name, at, parts }) => ({ name, mesh: solid(body, parts, { at }) }));
  const wheels = turning.filter(({ name }) => name.startsWith('wheel'));
  const rotors = turning.filter(({ name }) => name.startsWith('rotor'));
  const bounds = boxOf(body);
  const size = bounds.getSize(new THREE.Vector3());
  const middle = bounds.getCenter(new THREE.Vector3());
  // What flies turns about its own post, wherever its wing is.
  if (hovers) middle.x = middle.z = 0;
  const reach = 0.5 * Math.hypot(size.x, size.y, size.z);
  const spark = sparks(group, [middle.x, middle.y + size.y * 0.3, middle.z + size.z * 0.4], reach * 1.5);
  const puff = smoke(group, { at: [middle.x, middle.y + size.y * 0.2, middle.z - size.z * (hovers ? 0.1 : 0.42)], size: reach * 0.13, color: '#2b2622', rise: reach * (hovers ? 0.3 : 0.5), lean: reach * 0.35, period: 2.2 });
  return {
    group,
    frame: { at: [middle.x, middle.y + lift * reach, middle.z], half: reach * 0.88 * zoom, fov: 22, yaw, pitch: 18 },
    pose(mood, t) {
      const down = mood === 'fallen' ? smooth(t / 0.5) : 0;
      // A car breathes too: slow on its springs, and now and then the engine revs.
      const revs = chance(Math.floor(t / 1.6), seed) > 0.68 ? Math.round(wave(t, 0.33)) * 0.007 : 0;
      const idling = mood === 'fallen' ? 0 : hovers ? wave(t, 2.6) * 0.05 : wave(t, 3) * 0.008 + revs;
      const jolt = mood === 'hit' ? shudder(t) : 0;
      const looks = mood === 'chosen' ? rad(yaw * 0.6) * smooth(t / 0.3) : mood === 'calm' || mood === 'think' ? (hovers ? sweep(t, seed) * rad(7.5) : glance(t, seed) * 0.07) : 0;
      body.position.set(jolt * reach * 0.12, (idling - down * (hovers ? 0.35 : 0.1)) * reach, 0);
      body.rotation.set(0, looks, jolt * 0.2 + down * 0.3 + (mood === 'weak' ? 0.09 + (hovers ? wave(t, 0.9) * 0.05 : 0) : 0) + (hovers ? wave(t, 3.7) * 0.05 : 0));
      const running = mood === 'fallen' ? 0 : mood === 'weak' ? 0.4 : 1;
      rotors.forEach(({ mesh }, i) => { mesh.rotation.y = i + t * 17 * running; });
      wheels.forEach(({ mesh }) => { mesh.rotation.x = mood === 'work' ? t * 5 : 0; });
      spark(mood === 'hit' ? t / 0.5 : -1);
      puff(t, mood === 'weak' || (mood === 'fallen' && t > 0.3));
    },
  };
}

/** The digger: the board's own figure, with its arm and its drill. */
function digger(model, seed) {
  const group = new THREE.Group();
  const inner = pivot(group);
  inner.add(relight(model.object));
  const { arm, drill, paws } = model.rig;
  const hold = arm.rotation.x;
  const spark = sparks(group, [0, 0.36, 0.2], 0.5);
  const half = 0.4;
  return {
    group,
    frame: { at: [0, 0.35, 0.05], half, fov: 22, yaw: 34, pitch: 14 },
    pose(mood, t) {
      const down = mood === 'fallen' ? smooth(t / 0.6) : 0;
      const jolt = mood === 'hit' ? shudder(t) : 0;
      const working = mood === 'work';
      const blow = swing(t, 1.1);
      arm.rotation.x = hold + (working ? 0.35 - blow.lift * 0.3 + blow.hit * 0.05 : 0.08 + sweep(t, seed, 2) * 0.09);
      // It shifts its weight from paw to paw.
      paws.forEach((paw, i) => { paw.rotation.z = (paw.position.x > 0 ? 1 : -1) * (down ? 0.42 * down : i === Math.floor(t * 1.3 + seed) % 7 ? 0.16 : 0); });
      drill.rotation.y = working ? t * 22 : down ? 0 : Math.floor(t * 6) * rad(20); // it never quite stops
      const turn = mood === 'chosen' ? rad(24) * smooth(t / 0.25) : working || down ? 0 : sweep(t, seed + 1, 1) * rad(7.5);
      const lean = mood === 'weak' ? 0.12 : 0;
      inner.rotation.set(down * 0.12 + lean, turn, jolt * 0.25 + down * 0.35 + lean);
      const shake = working ? Math.round(wave(t, 0.18)) * 0.004 : down ? 0 : Math.round(wave(t, 0.7)) * 0.003;
      inner.position.set(jolt * half * 0.2, shake - down * half * 0.35, 0);
      spark(mood === 'hit' ? t / 0.5 : -1);
    },
  };
}

// ---- Cities ---------------------------------------------------------------------------

const FLAGS = { human: '#3b82f6', bot: '#dc3c3c' };

// From where one sees it: a village already stands with a corner toward whoever looks.
const CITY_YAW = [-4, 35, 35];

// A flag that waves: a strip of narrow slats, each one a step behind the last.
function flag(parent, at, size, color) {
  const pole = pivot(parent, ...at);
  const slats = Array.from({ length: 6 }, (_, i) => solid(pole, [piece(box(size / 6 + 0.002, size * 0.56, 0.006), color)], { at: [size * (i + 0.5) / 6, 0, 0] }));
  return { pole, wave(t, strength) { slats.forEach((slat, i) => {
    slat.position.z = wave(t, 1.05, -i * 0.13) * size * 0.05 * (i + 1) / 3 * strength;
    slat.rotation.y = wave(t, 1.05, -i * 0.13 + 0.25) * -0.5 * strength;
    slat.position.y = -((i / 6) ** 2) * size * 0.1;
  }); } };
}

// What was built there, by the letter that stands for it (retratos.js).
export const LETTERS = Object.freeze({ g: 'granary', w: 'walls', l: 'library', m: 'market', k: 'workshop', d: 'datahall', b: 'beacon' });
const POP = [2, 6, 14]; // a village, a town and a city like any other

/**
 * A city from close by, as it stands on the board (caserio3d.js), with its flag.
 * built: the letters of its buildings.
 */
export function townFigure(side, size, built = '') {
  const group = new THREE.Group();
  const bot = side === 'bot';
  const plan = townPlan({ q: 5, r: 3, owner: side, pop: POP[size], buildings: [...built].map(letter => LETTERS[letter]).filter(Boolean) });
  const town = new THREE.Mesh(townShape(plan, { flag: false }), LIT);
  town.frustumCulled = false;
  group.add(town);
  solid(group, [piece(tube(1.0, 1.05, 0.06, 6), '#7da05a', [0, -0.03, 0])]);

  // The top of the mast.
  const [x, y, z] = [HEART_AT.x, flagOf(plan), HEART_AT.z];
  const long = [0.22, 0.24, 0.3][size];
  const own = flag(group, [x, y, z], long, FLAGS[side]);
  const taken = flag(group, [x, y, z], long, FLAGS[bot ? 'human' : 'bot']);
  const roof = i => { const at = chimneyOf(plan, i); return [at.x, at.y, at.z]; };
  const hearth = smoke(group, { at: roof(0), size: 0.026, rise: 0.2, lean: 0.08, count: 6, period: 4 });
  const fires = [0, 2, 3].map((house, i) => smoke(group, { at: roof(house), size: [0.085, 0.06, 0.05][i], color: '#2b2622', rise: [0.5, 0.36, 0.3][i], lean: 0.12, period: 2.3 + i * 0.4, count: 5 }));
  const drop = [0.3, 0.3, 0.45][size];

  return {
    group,
    frame: { at: [0.02, [0.76, 0.82, 0.94][size], 0], half: [0.93, 0.91, 1.05][size], fov: 22, yaw: CITY_YAW[size], pitch: 14, deep: 2.4 },
    alarm: mood => mood === 'hit',
    pose(mood, t) {
      const falls = mood === 'fallen';
      const under = mood === 'hit';
      const down = falls ? smooth(t / 0.7) : 0;
      const up = falls ? smooth((t - 0.8) / 0.7) : 0;
      own.pole.visible = down < 1;
      own.pole.position.y = y - down * drop;
      taken.pole.visible = up > 0;
      taken.pole.position.y = y - (1 - up) * drop;
      for (const cloth of [own, taken]) {
        cloth.pole.rotation.y = rad(CITY_YAW[size]);
        cloth.wave(t * (mood === 'chosen' || under ? 1.7 : 1), mood === 'chosen' || under ? 1.5 : 0.8);
      }
      hearth(t, !under && !falls && !bot);
      fires.forEach((fire, i) => fire(t + i * 0.7, under || (falls && i === 0)));
      group.position.x = under ? shudder(t, 0.6) * 0.014 : 0;
    },
  };
}

// ---- By name ----------------------------------------------------------------------------

const MODELS = {
  'unit-warrior': (lib, seed) => person('soldier', seed),
  'unit-car': (lib, seed) => vehicle(wholeOf('unit-car', 'car'), { yaw: 42, zoom: 1.02, lift: 0.05, seed }),
  'unit-tank': (lib, seed) => vehicle(wholeOf('unit-car', 'tank'), { yaw: 58, zoom: 0.98, lift: 0.06, seed }),
  'unit-seeder': (lib, seed) => vehicle(wholeOf('unit-seeder'), { yaw: 32, zoom: 0.76, lift: 0.09, hovers: true, seed }),
  'unit-digger': (lib, seed) => digger(lib.createObject('unit-digger'), seed),
  'unit-raider': (lib, seed) => person('raider', seed),
};

// The three robots, each with the head of every rival: 'unit-mk2-swarm'. They need
// the skeleton of their file.
const NEEDS_FILE = new Set();
for (const [name, unitType, look] of [['unit-robot', 'robot', { zoom: 2.12, lift: 0.56 }], ['unit-mk2', 'robot_mk2', { zoom: 2.2, lift: 0.56 }], ['unit-sentinel', 'sentinel', { zoom: 2.3, lift: 0.62 }]]) {
  for (const style of STYLES) {
    MODELS[`${name}-${style}`] = (lib, seed) => bust(lib.template('unit-robot'), { machine: true, seed, id: 'unit-robot', unitType, rival: style, ...look, ...(style === 'defensive' ? { zoom: look.zoom * 1.05, lift: look.lift + 0.12 } : {}) }); // its periscope
    NEEDS_FILE.add(`${name}-${style}`);
  }
}

export const BOARD_MODELS = Object.freeze(Object.keys(MODELS));

/** The portrait of a model of the board, or null while the board has not loaded it. */
export function boardFigure(id, lib, seed = 0) {
  if (!lib || (NEEDS_FILE.has(id) && !lib.template('unit-robot'))) return null;
  return MODELS[id](lib, seed);
}

// The portraits of what the board already draws: soldiers and robots with a
// skeleton, vehicles, the procedural figures and the cities. They are copies of
// the loaded models (models3d.js), so a portrait never downloads anything.
// Every model stands on y = 0 and looks toward +z.

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { box, piece, pivot, rad, relight, smoke, solid, sparks, tube } from './hecho.js';
import { bump, flicker, glance, shudder, smooth, sweep, swing, wave } from './gestos.js';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

// A copy with its own materials: the lights of the portraits are not those of
// the board, and a material used under both is prepared again on every frame.
function copyOf(template) {
  const object = SkeletonUtils.clone(template.object);
  object.traverse(node => {
    if (!node.isMesh) return;
    node.material = node.material.clone();
    node.frustumCulled = false;
  });
  object.updateMatrixWorld(true);
  return object;
}

function boxOf(object) {
  const bounds = new THREE.Box3();
  object.traverse(node => { if (node.isMesh) bounds.expandByObject(node, true); });
  return bounds;
}

// ---- Bones -----------------------------------------------------------------------

/** The box of the vertices that follow the bone named Head, or null. */
export function headBox(object) {
  let skin = null;
  object.traverse(node => { if (node.isSkinnedMesh && !skin) skin = node; });
  const head = object.getObjectByName('Head');
  if (!skin || !head) return null;
  const inHead = new Set();
  head.traverse(bone => inHead.add(bone));
  const counts = skin.skeleton.bones.map(bone => inHead.has(bone));
  const { skinIndex, skinWeight, position } = skin.geometry.attributes;
  const bounds = new THREE.Box3();
  const index = new THREE.Vector4();
  const weight = new THREE.Vector4();
  const at = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    index.fromBufferAttribute(skinIndex, i);
    weight.fromBufferAttribute(skinWeight, i);
    let own = 0;
    let all = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight.getComponent(k);
      all += w;
      if (counts[index.getComponent(k)]) own += w;
    }
    if (all > 0 && own / all >= 0.6) bounds.expandByPoint(skin.getVertexPosition(i, at).applyMatrix4(skin.matrixWorld));
  }
  return bounds.isEmpty() ? null : bounds;
}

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
    return { yaw: 0.1 + raise * 0.2, nod: 0.36 - raise * 0.28, tilt: 0.1, bow: 0.22 - raise * 0.08, breath: wave(t, 1.5) * 1.7 };
  },
  fallen: t => {
    const down = smooth(t / 0.75);
    return { nod: 0.5 * down, tilt: 0.34 * down, bow: 0.45 * down, up: -0.92 * down * down };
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

/** A soldier or a robot, from the shoulders up: the idle clip there and back, and the gesture on top. */
function bust(template, { machine, seed, zoom }) {
  const group = new THREE.Group();
  const object = copyOf(template);
  group.add(object);
  const mixer = new THREE.AnimationMixer(object);
  const idle = mixer.clipAction(template.clips.idle);
  idle.play();
  mixer.update(0);
  object.updateMatrixWorld(true);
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
    frame: { at: [middle.x, middle.y - (machine ? 0.22 : 0.26) * tall, middle.z], half, fov: 20, yaw: 24, pitch: 0 },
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

function vehicle(template, { yaw = 34, zoom = 1, lift = 0, hovers = false, seed = 0 }) {
  const group = new THREE.Group();
  const body = pivot(group);
  body.add(copyOf(template));
  const bounds = boxOf(body);
  const size = bounds.getSize(new THREE.Vector3());
  const middle = bounds.getCenter(new THREE.Vector3());
  const reach = 0.5 * Math.hypot(size.x, size.y, size.z);
  const spark = sparks(group, [middle.x, middle.y + size.y * 0.3, middle.z + size.z * 0.4], reach * 1.5);
  const puff = smoke(group, { at: [middle.x, middle.y + size.y * 0.25, middle.z - size.z * 0.1], size: reach * 0.16, color: '#2b2622', rise: reach * 0.9, lean: reach * 0.4, period: 2.2 });
  return {
    group,
    frame: { at: [middle.x, middle.y + lift * reach, middle.z], half: reach * 0.88 * zoom, fov: 22, yaw, pitch: 18 },
    pose(mood, t) {
      const down = mood === 'fallen' ? smooth(t / 0.5) : 0;
      const idling = mood === 'fallen' ? 0 : hovers ? wave(t, 2.6) * 0.05 : Math.round(wave(t, 0.33)) * 0.008;
      const jolt = mood === 'hit' ? shudder(t) : 0;
      const looks = mood === 'chosen' ? rad(yaw * 0.6) * smooth(t / 0.3) : mood === 'calm' || mood === 'think' ? (hovers ? sweep(t, seed) * rad(7.5) : glance(t, seed) * 0.07) : 0;
      body.position.set(jolt * reach * 0.12, (idling - down * (hovers ? 0.35 : 0.1)) * reach, 0);
      body.rotation.set(0, looks, jolt * 0.2 + down * 0.3 + (mood === 'weak' ? 0.09 + (hovers ? wave(t, 0.9) * 0.05 : 0) : 0) + (hovers ? wave(t, 3.7) * 0.05 : 0));
      spark(mood === 'hit' ? t / 0.5 : -1);
      puff(t, mood === 'weak' || (mood === 'fallen' && t > 0.3));
    },
  };
}

/** The digger and the raider: the board's own figures made by code, with their arm. */
function figure(model, { machine, seed }) {
  const group = new THREE.Group();
  const object = relight(model.object);
  const inner = pivot(group);
  inner.add(object);
  const { arm, drill, wheels } = model.rig;
  const hold = arm ? arm.rotation.x : 0;
  const spark = sparks(group, machine ? [0, 0.36, 0.2] : [0.1, 0.55, 0.2], 0.5);
  const at = machine ? [0, 0.24, 0.06] : [0.02, 0.48, 0];
  const half = machine ? 0.38 : 0.24;
  return {
    group,
    frame: { at, half, fov: machine ? 22 : 20, yaw: machine ? 40 : 22, pitch: machine ? 18 : 5 },
    pose(mood, t) {
      const down = mood === 'fallen' ? smooth(t / 0.6) : 0;
      const jolt = mood === 'hit' ? shudder(t) : 0;
      const working = mood === 'work';
      const blow = swing(t, 1.1);
      if (arm) arm.rotation.x = hold + (machine ? (working ? 0.35 - blow.lift * 0.3 + blow.hit * 0.05 : 0.08 + sweep(t, seed, 1) * 0.07) : (working ? -1.5 + (1 - blow.lift) * 1.2 : -0.25 + wave(t, 3) * 0.06));
      if (drill) drill.rotation.y = working ? t * 22 : 0;
      for (const wheel of wheels) wheel.rotation.x = 0;
      const turn = mood === 'chosen' ? rad(machine ? 24 : 22) * smooth(t / 0.25) : working || down ? 0 : machine ? sweep(t, seed + 1, 1) * rad(7.5) : glance(t, seed) * 0.3;
      inner.rotation.set(down * (machine ? 0.12 : 0.5) + (mood === 'weak' ? 0.12 : 0), turn, jolt * 0.25 + down * 0.35 + (mood === 'weak' ? 0.12 : 0));
      inner.position.set(jolt * half * 0.2, (machine ? (working ? Math.round(wave(t, 0.18)) * 0.004 : 0) : wave(t, mood === 'weak' ? 1.5 : 3.1) * 0.006) - down * half * (machine ? 0.35 : 1.15), 0);
      spark(machine && mood === 'hit' ? t / 0.5 : -1);
    },
  };
}

// ---- Cities ---------------------------------------------------------------------------

const FLAGS = { human: '#3b82f6', bot: '#dc3c3c' };

// The three tallest places of a city that stand apart from each other: the flag
// goes on the first, smoke comes out of the others.
function peaks(object) {
  const points = [];
  object.traverse(node => {
    if (!node.isMesh) return;
    const { position } = node.geometry.attributes;
    for (let i = 0; i < position.count; i++) points.push(node.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(node.matrixWorld));
  });
  points.sort((a, b) => b.y - a.y);
  const found = [];
  const width = 1.3;
  for (const gap of [0, 0.28, 0.2]) {
    const next = points.find(p => found.every(f => Math.hypot(p.x - f.x, p.z - f.z) > gap * width));
    found.push(next || found[0]);
  }
  return found;
}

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

/** A city from close by, its tallest tower and its flag. */
function city(template, side) {
  const group = new THREE.Group();
  const object = copyOf(template);
  group.add(object);
  const bounds = boxOf(object);
  const size = bounds.getSize(new THREE.Vector3());
  const middle = bounds.getCenter(new THREE.Vector3());
  const wide = Math.max(size.x, size.z);
  const [tower, second, third] = peaks(object);
  const half = 0.5 * Math.hypot(size.x, size.y, size.z) * 0.9 * (side === 'bot' ? 0.6 : 0.5);

  const mast = wide * 0.2;
  solid(group, [piece(tube(0.007 * wide, 0.007 * wide, mast, 5), '#e6dcc2')], { at: [tower.x, tower.y + mast * 0.42, tower.z] });
  const top = tower.y + mast * 0.78;
  const own = flag(group, [tower.x, top, tower.z], wide * 0.17, FLAGS[side]);
  const taken = flag(group, [tower.x, top, tower.z], wide * 0.17, FLAGS[side === 'bot' ? 'human' : 'bot']);
  const hearth = smoke(group, { at: [second.x, second.y, second.z], size: wide * 0.035, rise: wide * 0.24, lean: wide * 0.12 });
  const fires = [second, third, tower].map((p, i) => smoke(group, { at: [p.x, p.y - (i === 2 ? wide * 0.12 : 0), p.z], size: wide * (i === 2 ? 0.05 : 0.085), color: '#2b2622', rise: wide * 0.42, lean: wide * 0.16, period: 2.3 + i * 0.4, count: 5 }));

  return {
    group,
    frame: { at: [middle.x - 0.02 * wide, middle.y * 1.05 + 0.12 * wide, middle.z], half, fov: 22, yaw: 35, pitch: 13, deep: 1.6 * wide },
    ink: { black: 0.24, hatch: 0.34, light: 0.74, crease: 2.2 },
    alarm: mood => mood === 'hit',
    pose(mood, t) {
      const falls = mood === 'fallen';
      const under = mood === 'hit';
      const down = falls ? smooth(t / 0.7) : 0;
      const up = falls ? smooth((t - 0.8) / 0.7) : 0;
      own.pole.visible = down < 1;
      own.pole.position.y = top - down * mast;
      taken.pole.visible = up > 0;
      taken.pole.position.y = top - (1 - up) * mast;
      for (const cloth of [own, taken]) {
        cloth.pole.rotation.y = rad(35);
        cloth.wave(t * (mood === 'chosen' || under ? 1.7 : 1), mood === 'chosen' || under ? 1.5 : 0.8);
      }
      hearth(t, !under && !falls);
      fires.forEach((fire, i) => fire(t + i * 0.7, under || (falls && i === 0)));
      group.position.x = under ? shudder(t, 0.6) * wide * 0.01 : 0;
    },
  };
}

// ---- By name ----------------------------------------------------------------------------

const MODELS = {
  'unit-warrior': (lib, seed) => bust(lib.template('unit-warrior'), { machine: false, seed, zoom: 1.12 }),
  'unit-robot': (lib, seed) => bust(lib.template('unit-robot'), { machine: true, seed, zoom: 1.12 }),
  'unit-car': (lib, seed) => vehicle(lib.template('unit-car'), { yaw: 38, zoom: 0.92, seed }),
  'unit-seeder': (lib, seed) => vehicle(lib.template('unit-seeder'), { yaw: 32, zoom: 0.8, lift: 0.04, hovers: true, seed }),
  'unit-digger': (lib, seed) => figure(lib.createObject('unit-digger'), { machine: true, seed }),
  'unit-raider': (lib, seed) => figure(lib.createObject('unit-raider'), { machine: false, seed }),
  'city-human': lib => city(lib.template('city-human'), 'human'),
  'city-bot': lib => city(lib.template('city-bot'), 'bot'),
};

const BY_CODE = ['unit-digger', 'unit-raider'];

export const BOARD_MODELS = Object.freeze(Object.keys(MODELS));

/** The portrait of a model of the board, or null while the board has not loaded it. */
export function boardFigure(id, lib, seed = 0) {
  if (!lib || !(BY_CODE.includes(id) || lib.template(id))) return null;
  return MODELS[id](lib, seed);
}

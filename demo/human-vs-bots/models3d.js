// 3D models: procedural low-poly placeholders per model id, plus GLB files
// from demo/assets/models/ when the manifest marks them available. Missing
// or broken files never throw: they log one warning and keep the
// placeholder. Imported only by render3d.js.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

import { dollShape, hasDoll, wearDoll, wholeOf } from './figuras3d.js';
import { giveHead, headPart, headPlace } from './gorros.js';
import { merged, part } from './hecho.js';
import { gearOf, giveKit, kitHeight, kitPlaces, woundsOf } from './pertrechos.js';
import { EMPTY_MANIFEST, MODEL_IDS, normalizeFit, parseManifest, resolveModel } from './model-manifest.js';

const HUMAN = '#3b82f6';
const BRONZE = '#b0793a';
const BOT = '#dc3c3c';
const GRAPHITE = '#3a3f47';
const CREAM = '#e3d3b0';
const TIRE = '#222222';

const R90 = Math.PI / 2;
// Heads a little larger than life: from above it is what tells one from another.
const HEAD_SCALE = 1.3;

// Placeholder shapes, ground at y = 0, front toward +z. Original shapes.
const BUILDERS = {
  'unit-warrior': () => merged([
    part(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 8), HUMAN, { y: 0.21 }),
    part(new THREE.SphereGeometry(0.11, 8, 5), BRONZE, { y: 0.53 }),
    part(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 8), BRONZE, { x: 0.21, y: 0.27, rz: R90 }),
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.75, 5), BRONZE, { x: -0.22, y: 0.375 }),
  ]),
  'unit-car': () => merged([
    part(new THREE.BoxGeometry(0.36, 0.2, 0.62), HUMAN, { y: 0.19 }),
    part(new THREE.BoxGeometry(0.3, 0.16, 0.3), BRONZE, { y: 0.37, z: -0.05 }),
    ...[[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([x, z]) => part(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8), TIRE, { x, y: 0.09, z, rz: R90 })),
  ]),
  'unit-pioneer': () => merged([
    part(new THREE.CylinderGeometry(0.14, 0.18, 0.28, 8), HUMAN, { y: 0.14 }),
    part(new THREE.ConeGeometry(0.15, 0.14, 8), HUMAN, { y: 0.35 }),
    part(new THREE.BoxGeometry(0.18, 0.2, 0.1), BRONZE, { y: 0.22, z: -0.17 }),
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 5), BRONZE, { x: 0.21, y: 0.35 }),
    part(new THREE.BoxGeometry(0.16, 0.1, 0.012), BRONZE, { x: 0.29, y: 0.64 }),
  ]),
  'unit-robot': () => merged([
    part(new THREE.BoxGeometry(0.08, 0.26, 0.1), GRAPHITE, { x: -0.08, y: 0.13 }),
    part(new THREE.BoxGeometry(0.08, 0.26, 0.1), GRAPHITE, { x: 0.08, y: 0.13 }),
    part(new THREE.BoxGeometry(0.3, 0.32, 0.22), GRAPHITE, { y: 0.42 }),
    part(new THREE.BoxGeometry(0.22, 0.06, 0.02), BOT, { y: 0.48, z: 0.115 }),
    part(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 5), GRAPHITE, { y: 0.65 }),
    part(new THREE.SphereGeometry(0.035, 6, 4), BOT, { y: 0.74 }),
  ]),
  'unit-seeder': () => merged([
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 5), BOT, { y: 0.11 }),
    part(new THREE.SphereGeometry(0.07, 6, 4), GRAPHITE, { y: 0.24 }),
    part(new THREE.IcosahedronGeometry(0.22, 0), GRAPHITE, { y: 0.42, sy: 0.6 }),
    part(new THREE.TorusGeometry(0.27, 0.03, 4, 12), BOT, { y: 0.42, rx: R90 }),
  ]),
  'city-human': () => merged([
    part(new THREE.CylinderGeometry(0.66, 0.66, 0.12, 12, 1, true), CREAM, { y: 0.06 }),
    part(new THREE.BoxGeometry(0.3, 0.4, 0.3), CREAM, { x: -0.2, y: 0.2, z: 0.05 }),
    part(new THREE.ConeGeometry(0.24, 0.2, 4), BRONZE, { x: -0.2, y: 0.5, z: 0.05, ry: Math.PI / 4 }),
    part(new THREE.BoxGeometry(0.26, 0.55, 0.26), CREAM, { x: 0.13, y: 0.275, z: -0.17 }),
    part(new THREE.ConeGeometry(0.21, 0.22, 4), BRONZE, { x: 0.13, y: 0.66, z: -0.17, ry: Math.PI / 4 }),
    part(new THREE.BoxGeometry(0.24, 0.32, 0.24), CREAM, { x: 0.2, y: 0.16, z: 0.24 }),
    part(new THREE.ConeGeometry(0.2, 0.18, 4), BRONZE, { x: 0.2, y: 0.41, z: 0.24, ry: Math.PI / 4 }),
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 5), BRONZE, { x: -0.42, y: 0.45, z: -0.3 }),
    part(new THREE.BoxGeometry(0.22, 0.14, 0.012), HUMAN, { x: -0.31, y: 0.82, z: -0.3 }),
  ]),
  'city-bot': () => merged([
    part(new THREE.CylinderGeometry(0.22, 0.27, 0.8, 6), GRAPHITE, { y: 0.4 }),
    part(new THREE.CylinderGeometry(0.235, 0.235, 0.06, 6), BOT, { y: 0.68 }),
    part(new THREE.SphereGeometry(0.22, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), GRAPHITE, { y: 0.8 }),
    part(new THREE.BoxGeometry(0.3, 0.22, 0.24), GRAPHITE, { x: -0.38, y: 0.11, z: 0.2 }),
    part(new THREE.BoxGeometry(0.31, 0.03, 0.25), BOT, { x: -0.38, y: 0.235, z: 0.2 }),
    part(new THREE.BoxGeometry(0.28, 0.28, 0.24), GRAPHITE, { x: 0.36, y: 0.14, z: -0.22 }),
    part(new THREE.BoxGeometry(0.29, 0.03, 0.25), BOT, { x: 0.36, y: 0.295, z: -0.22 }),
  ]),
};

// Workers (M6): procedural models with moving parts, built once as a
// template and cloned. Each node lists its parent, where its pivot sits and
// its merged shape; render3d.js swings the nodes named in `rig` (the tool
// arm and the legs, or the drill boom, its bit and the wheels).
const SKIN = '#e0b48a';
const HAT = '#facc15';
const STEEL = '#9aa1ab';
const HANDLE = '#8a5a2b';
const DARK = '#2a2d33';

// A worker is somebody: with a person (gorros.js) the plain head and the yellow
// hat give way to theirs.
const PROCEDURAL_BUILDERS = {
  'unit-worker': person => [
    { name: 'legL', at: [-0.065, 0.22, 0], parts: [
      part(new THREE.BoxGeometry(0.075, 0.2, 0.085), '#2c4f8f', { y: -0.1 }),
      part(new THREE.BoxGeometry(0.085, 0.045, 0.12), '#4a3122', { y: -0.2, z: 0.015 }),
    ] },
    { name: 'legR', at: [0.065, 0.22, 0], parts: [
      part(new THREE.BoxGeometry(0.075, 0.2, 0.085), '#2c4f8f', { y: -0.1 }),
      part(new THREE.BoxGeometry(0.085, 0.045, 0.12), '#4a3122', { y: -0.2, z: 0.015 }),
    ] },
    { name: 'body', at: [0, 0, 0], parts: [
      part(new THREE.CylinderGeometry(0.12, 0.14, 0.27, 8), HUMAN, { y: 0.345 }),
      part(new THREE.BoxGeometry(0.15, 0.12, 0.02), CREAM, { y: 0.43, z: 0.12 }),
      part(new THREE.BoxGeometry(0.14, 0.16, 0.08), BRONZE, { y: 0.36, z: -0.14 }),
      part(new THREE.CylinderGeometry(0.145, 0.145, 0.03, 8), '#6b4a2b', { y: 0.24 }),
      ...(person ? [headPart(person, { y: 0.6, radius: 0.13 })] : [
        part(new THREE.SphereGeometry(0.09, 8, 6), SKIN, { y: 0.56 }),
        part(new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), HAT, { y: 0.585 }),
        part(new THREE.CylinderGeometry(0.13, 0.13, 0.014, 10), HAT, { y: 0.588, z: 0.012 }),
      ]),
      part(new THREE.BoxGeometry(0.06, 0.2, 0.07), HUMAN, { x: -0.165, y: 0.36, rz: -0.18 }),
    ] },
    // The tool arm: pivot at the shoulder; a pickaxe in the hand.
    { name: 'arm', at: [0.165, 0.44, 0], parts: [
      part(new THREE.BoxGeometry(0.06, 0.19, 0.07), HUMAN, { y: -0.09 }),
      part(new THREE.SphereGeometry(0.035, 6, 4), SKIN, { y: -0.2 }),
      part(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 5), HANDLE, { y: -0.31 }),
      part(new THREE.BoxGeometry(0.03, 0.035, 0.2), STEEL, { y: -0.47 }),
      part(new THREE.ConeGeometry(0.018, 0.06, 5), STEEL, { y: -0.47, z: 0.125, rx: R90 }),
      part(new THREE.ConeGeometry(0.018, 0.06, 5), STEEL, { y: -0.47, z: -0.125, rx: -R90 }),
    ] },
  ],
  'unit-digger': () => [
    { name: 'body', at: [0, 0, 0], parts: [
      part(new THREE.BoxGeometry(0.1, 0.11, 0.48), DARK, { x: -0.19, y: 0.075 }),
      part(new THREE.BoxGeometry(0.1, 0.11, 0.48), DARK, { x: 0.19, y: 0.075 }),
      part(new THREE.BoxGeometry(0.3, 0.13, 0.4), GRAPHITE, { y: 0.17 }),
      part(new THREE.BoxGeometry(0.31, 0.025, 0.12), BOT, { y: 0.245, z: -0.1 }),
      part(new THREE.BoxGeometry(0.2, 0.13, 0.17), GRAPHITE, { y: 0.3, z: -0.08 }),
      part(new THREE.BoxGeometry(0.17, 0.045, 0.02), BOT, { y: 0.32, z: 0.012 }),
      part(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 5), GRAPHITE, { x: -0.07, y: 0.44, z: -0.12 }),
      part(new THREE.SphereGeometry(0.026, 6, 4), BOT, { x: -0.07, y: 0.53, z: -0.12 }),
    ] },
    ...[-0.15, 0, 0.15].flatMap((z, i) => [-1, 1].map(side => ({
      name: `wheel${i}${side > 0 ? 'R' : 'L'}`, at: [side * 0.245, 0.075, z], parts: [
        part(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8), STEEL, { rz: R90 }),
        part(new THREE.BoxGeometry(0.022, 0.07, 0.014), DARK),
      ],
    }))),
    // The boom: pivot over the front, a drill head at its tip.
    { name: 'arm', at: [0, 0.27, 0.14], parts: [
      part(new THREE.BoxGeometry(0.07, 0.07, 0.07), GRAPHITE),
      part(new THREE.BoxGeometry(0.055, 0.055, 0.28), BOT, { z: 0.15 }),
      part(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 8), GRAPHITE, { z: 0.3, y: -0.03 }),
    ] },
    { name: 'drill', parent: 'arm', at: [0, -0.07, 0.3], parts: [
      part(new THREE.ConeGeometry(0.045, 0.16, 6), STEEL, { y: -0.08, rx: Math.PI }),
      part(new THREE.TorusGeometry(0.03, 0.008, 3, 8), DARK, { y: -0.05, rx: R90 }),
    ] },
  ],
};

// M8: the neutral raider, an original low-poly shape: hooded rust cloak, a
// fur mantle, a round hide shield and an axe in the swinging arm.
const CLOAK = '#8a3412';
const CLOAK_DARK = '#5e220c';
const FUR = '#b08d5f';
const LEATHER = '#4a3324';
const HIDE = '#9c7448';
const IRON = '#7b818b';

PROCEDURAL_BUILDERS['unit-raider'] = () => [
  { name: 'legL', at: [-0.065, 0.22, 0], parts: [
    part(new THREE.BoxGeometry(0.075, 0.2, 0.085), LEATHER, { y: -0.1 }),
    part(new THREE.BoxGeometry(0.09, 0.05, 0.125), '#2b1d14', { y: -0.2, z: 0.015 }),
  ] },
  { name: 'legR', at: [0.065, 0.22, 0], parts: [
    part(new THREE.BoxGeometry(0.075, 0.2, 0.085), LEATHER, { y: -0.1 }),
    part(new THREE.BoxGeometry(0.09, 0.05, 0.125), '#2b1d14', { y: -0.2, z: 0.015 }),
  ] },
  { name: 'body', at: [0, 0, 0], parts: [
    part(new THREE.CylinderGeometry(0.115, 0.16, 0.3, 8), CLOAK, { y: 0.36 }),
    part(new THREE.ConeGeometry(0.2, 0.26, 8, 1, true), CLOAK_DARK, { y: 0.33, z: -0.02, sz: 0.8 }),
    part(new THREE.CylinderGeometry(0.165, 0.165, 0.03, 8), LEATHER, { y: 0.25 }),
    part(new THREE.TorusGeometry(0.11, 0.045, 5, 10), FUR, { y: 0.5, rx: R90 }),
    part(new THREE.SphereGeometry(0.085, 8, 6), SKIN, { y: 0.58, z: 0.01 }),
    part(new THREE.SphereGeometry(0.1, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.62), CLOAK, { y: 0.585, z: -0.012 }),
    part(new THREE.ConeGeometry(0.05, 0.12, 6), CLOAK, { y: 0.66, z: -0.07, rx: -0.9 }),
    part(new THREE.BoxGeometry(0.11, 0.02, 0.02), '#1d140e', { y: 0.585, z: 0.08 }),
    // The shield on the left arm, facing out.
    part(new THREE.BoxGeometry(0.06, 0.2, 0.07), CLOAK, { x: -0.16, y: 0.37, rz: -0.15 }),
    part(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 10), HIDE, { x: -0.22, y: 0.36, z: 0.04, rz: R90, ry: 0.35 }),
    part(new THREE.TorusGeometry(0.15, 0.014, 4, 12), CLOAK_DARK, { x: -0.235, y: 0.36, z: 0.045, ry: R90 + 0.35 }),
    part(new THREE.SphereGeometry(0.035, 6, 4), IRON, { x: -0.245, y: 0.36, z: 0.05 }),
  ] },
  // The axe arm: pivot at the shoulder.
  { name: 'arm', at: [0.16, 0.45, 0], parts: [
    part(new THREE.BoxGeometry(0.06, 0.19, 0.07), CLOAK, { y: -0.09 }),
    part(new THREE.SphereGeometry(0.034, 6, 4), SKIN, { y: -0.2 }),
    part(new THREE.CylinderGeometry(0.014, 0.014, 0.4, 5), HANDLE, { y: -0.2, z: 0.1, rx: R90 * 0.95 }),
    part(new THREE.BoxGeometry(0.018, 0.12, 0.09), IRON, { y: -0.17, z: 0.28 }),
    part(new THREE.ConeGeometry(0.06, 0.04, 3), IRON, { y: -0.17, z: 0.335, rx: R90, ry: R90 }),
  ] },
];

export const PROCEDURAL_IDS = Object.freeze(Object.keys(PROCEDURAL_BUILDERS));

// Model files that failed this session are not requested again when the 3D
// view is mounted a second time (the module stays cached between mounts).
const failedThisSession = new Set();

// Clip roles for rigged GLBs. A file names its clips freely; the first name
// found for a role wins. Roles without a clip simply do not animate.
export const CLIP_ROLES = Object.freeze({
  idle: ['idle'],
  walk: ['walk', 'run'],
  attack: ['slash', 'shoot', 'attack'],
  hurt: ['hurt', 'hit'],
  fall: ['fall', 'die', 'death'],
});

export function clipsByRole(clips = []) {
  const byName = new Map(clips.map(c => [String(c.name || '').toLowerCase(), c]));
  const out = {};
  for (const [role, names] of Object.entries(CLIP_ROLES)) {
    const hit = names.map(n => byName.get(n)).find(Boolean);
    if (hit) out[role] = hit;
  }
  return out;
}

// Pose a rigged scene on the first frame of its idle clip, so it is measured
// and shown standing instead of in the rig's T pose.
function poseIdle(scene, clips) {
  if (!clips.idle) return;
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clips.idle).play();
  mixer.update(0);
  scene.updateMatrixWorld(true);
  scene.traverse(node => { if (node.isSkinnedMesh) node.computeBoundingBox(); });
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
}

// Clip player for one rigged clone. idle loops; walk loops while moving;
// attack, hurt and fall play once (fall holds its last frame). Changes cross
// fade. update(dt) advances; still() freezes on the idle pose (motion off).
function createAnimator(object, clips) {
  const mixer = new THREE.AnimationMixer(object);
  const actions = {};
  for (const [role, clip] of Object.entries(clips)) {
    const action = mixer.clipAction(clip);
    if (role === 'attack' || role === 'hurt' || role === 'fall') {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    // The idle clips do not end where they begin (the forearm is 5.5 degrees
    // away): there and back, so nobody jumps every few seconds.
    if (role === 'idle') action.setLoop(THREE.LoopPingPong, Infinity);
    actions[role] = action;
  }
  let current = null;
  let base = 'idle';
  const fallback = actions.idle ? 'idle' : Object.keys(actions)[0];
  function play(role, { fade = 0.18, once = false } = {}) {
    const name = actions[role] ? role : fallback;
    const next = actions[name];
    if (!next) return 0;
    if (current === next && !once) return next.getClip().duration;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    if (current && current !== next && fade > 0) next.crossFadeFrom(current, fade, false);
    else if (current && current !== next) current.stop();
    next.play();
    current = next;
    return next.getClip().duration;
  }
  mixer.addEventListener('finished', event => {
    if (event.action === actions.fall) return;
    if (event.action === current) play(base);
  });
  // Different units do not breathe in step.
  const phase = (object.id * 0.37) % 1;
  play('idle', { fade: 0 });
  if (actions.idle) actions.idle.time = phase * actions.idle.getClip().duration;
  mixer.update(0);
  return {
    has: role => Boolean(actions[role]),
    // Looping base clip: 'idle' or 'walk'.
    setBase(role) {
      const target = actions[role] ? role : fallback;
      if (base === target) return;
      base = target;
      const busy = current && current !== actions.idle && current !== actions.walk && current.isRunning();
      if (!busy) play(base);
    },
    // One-shot clip; returns its length in seconds (0 when missing).
    oneShot(role) {
      return actions[role] ? play(role, { fade: 0.1, once: true }) : 0;
    },
    update(dt) { mixer.update(dt); },
    still() {
      base = 'idle';
      play('idle', { fade: 0 });
      if (actions.idle) actions.idle.time = 0;
      mixer.update(0);
    },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(object); },
  };
}

// The library of the board on screen: the portraits (nucleo.js) copy the models
// it has loaded instead of loading their own.
let onBoard = null;
export const boardModels = () => onBoard;

export function createModelLibrary({ baseUrl = '../assets/models/', onChange = () => {}, warn = (...a) => console.warn(...a) } = {}) {
  const geometries = new Set();
  const materialsSet = new Set();
  const textures = new Set();
  const placeholders = new Map();
  const procedural = new Map();
  const templates = new Map();
  const warned = new Set();
  let manifest = EMPTY_MANIFEST;
  let disposed = false;
  let version = 0;
  let loadingStarted = false;

  const track = (set, value) => { set.add(value); return value; };
  const materials = {
    normal: track(materialsSet, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })),
    acted: track(materialsSet, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: '#8c8c8c' })),
  };

  function warnOnce(key, ...args) {
    if (warned.has(key)) return;
    warned.add(key);
    warn(...args);
  }

  function placeholderGeometry(id) {
    const known = BUILDERS[id] ? id : (String(id).includes('bot') || String(id).includes('robot') ? 'unit-robot' : 'unit-warrior');
    if (!placeholders.has(known)) {
      const geometry = track(geometries, BUILDERS[known]());
      const box = geometry.boundingBox;
      placeholders.set(known, { geometry, height: box.max.y - box.min.y });
    }
    return placeholders.get(known);
  }

  // A worker template: a group of named nodes sharing one material.
  function proceduralTemplate(id, person, whole = null) {
    const name = person ? `${id}/${person}` : id;
    if (!procedural.has(name)) {
      const root = new THREE.Group();
      const nodes = new Map();
      for (const spec of whole ? whole.nodes() : PROCEDURAL_BUILDERS[id](person)) {
        const geometry = track(geometries, merged(spec.parts));
        const mesh = new THREE.Mesh(geometry, materials.normal);
        mesh.name = spec.name;
        mesh.castShadow = true;
        mesh.position.set(...spec.at);
        (spec.parent ? nodes.get(spec.parent) : root).add(mesh);
        nodes.set(spec.name, mesh);
      }
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      procedural.set(name, { object: root, height: box.max.y - box.min.y });
    }
    return procedural.get(name);
  }

  function rigOf(object) {
    const wheels = [];
    const rotors = [];
    object.traverse(node => {
      if (node.name.startsWith('wheel')) wheels.push(node);
      else if (node.name.startsWith('rotor')) rotors.push(node);
    });
    return {
      arm: object.getObjectByName('arm') || null,
      drill: object.getObjectByName('drill') || null,
      legL: object.getObjectByName('legL') || null,
      legR: object.getObjectByName('legR') || null,
      wheels,
      rotors,
    };
  }

  async function loadManifest() {
    try {
      const res = await fetch(baseUrl + 'manifest.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      manifest = parseManifest(await res.text());
    } catch (error) {
      manifest = EMPTY_MANIFEST;
      warnOnce('manifest', '3D model manifest unavailable; using placeholders.', error?.message || error);
    }
    return manifest;
  }

  function collect(object) {
    object.traverse(node => {
      if (node.geometry) geometries.add(node.geometry);
      const list = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
      for (const m of list) {
        materialsSet.add(m);
        for (const value of Object.values(m)) if (value && value.isTexture) textures.add(value);
      }
    });
  }

  async function loadOne(loader, id) {
    const info = resolveModel(manifest, id, baseUrl);
    if (!info.url) return;
    try {
      const gltf = await loader.loadAsync(info.url);
      if (disposed) return;
      const scene = gltf.scene || gltf.scenes?.[0];
      if (!scene) throw new Error('no scene');
      const clips = clipsByRole(gltf.animations || []);
      scene.updateMatrixWorld(true);
      poseIdle(scene, clips);
      const box = new THREE.Box3().setFromObject(scene);
      if (box.isEmpty()) throw new Error('empty model');
      const fit = normalizeFit({ min: box.min, max: box.max }, { ...manifest.models[id], scale: info.transform.scale, offset: info.transform.offset, rotationY: info.transform.rotationY });
      const pivot = new THREE.Group();
      scene.scale.setScalar(fit.scale);
      scene.position.set(fit.offset[0], fit.offset[1], fit.offset[2]);
      pivot.add(scene);
      pivot.rotation.y = fit.rotationY;
      scene.traverse(node => {
        if (node.isMesh) {
          node.castShadow = true;
          node.receiveShadow = false;
          // Skinned bounds follow the bind pose, not the clip: never cull.
          if (node.isSkinnedMesh) node.frustumCulled = false;
        }
      });
      collect(pivot);
      templates.set(id, { object: pivot, height: (box.max.y - box.min.y) * fit.scale, clips });
      version += 1;
      onChange(id);
    } catch (error) {
      failedThisSession.add(info.url);
      warnOnce(`glb-${id}`, `3D model ${id} could not be loaded; keeping the placeholder.`, error?.message || error);
    }
  }

  // Load every available GLB, at most two at a time. Called after the first
  // 3D frame so the placeholders paint first.
  function startLoading() {
    if (loadingStarted || disposed) return;
    loadingStarted = true;
    const queue = MODEL_IDS.filter(id => manifest.models[id]?.available && !failedThisSession.has(resolveModel(manifest, id, baseUrl).url));
    if (!queue.length) return;
    let loader;
    try {
      loader = new GLTFLoader();
    } catch (error) {
      warnOnce('loader', 'GLTFLoader unavailable; keeping placeholders.', error?.message || error);
      return;
    }
    const worker = async () => {
      while (queue.length && !disposed) await loadOne(loader, queue.shift());
    };
    worker();
    worker();
  }

  // "Already acted" look for GLB models: one darker, less saturated copy of
  // each GLB material, shared by every clone and made on first use.
  const actedVariants = new Map();
  function actedMaterial(material) {
    if (!actedVariants.has(material)) {
      const copy = track(materialsSet, material.clone());
      if (copy.color) copy.color.multiplyScalar(0.55);
      actedVariants.set(material, copy);
    }
    return actedVariants.get(material);
  }

  // A copy on the first frame of its idle clip, to measure where things go.
  function standing(template) {
    const object = SkeletonUtils.clone(template.object);
    if (template.clips.idle) {
      const mixer = new THREE.AnimationMixer(object);
      mixer.clipAction(template.clips.idle).play();
      mixer.update(0);
    }
    return object;
  }

  const baseMaterials = new WeakMap();
  function applyGlbActed(object, acted) {
    object.traverse(node => {
      if (!node.isMesh) return;
      if (!baseMaterials.has(node)) baseMaterials.set(node, node.material);
      const base = baseMaterials.get(node);
      node.material = acted ? (Array.isArray(base) ? base.map(actedMaterial) : actedMaterial(base)) : base;
    });
  }

  // A unit or city model: the GLB clone when loaded, else the placeholder.
  // Rigged GLBs come with an animator (see createAnimator); others get null.
  // person: whose head a pioneer or a worker wears (retratos.js, subjectOf).
  // unitType: what each kind carries, to be told from afar (pertrechos.js).
  // rival: who a robot plays for, which is the head it has (cabezas.js).
  function createObject(id, { acted = false, person = null, unitType = null, rival = null } = {}) {
    const whole = wholeOf(id, unitType);
    if (whole) {
      const object = proceduralTemplate(`${id}/${unitType}`, null, whole).object.clone(true);
      if (acted) object.traverse(node => { if (node.isMesh) node.material = materials.acted; });
      return { object, height: whole.height, source: 'procedural', whole: true, animator: null, rig: rigOf(object) };
    }
    const template = templates.get(id);
    if (template) {
      const object = SkeletonUtils.clone(template.object);
      if (hasDoll(id)) {
        if (template.doll === undefined) template.doll = dollShape(standing(template), id);
        if (template.doll) wearDoll(object, track(geometries, template.doll), materials.normal);
      }
      if (person && id === 'unit-pioneer') {
        template.head ||= headPlace(standing(template), template.height);
        giveHead(object, person, template.head, materials.normal);
      }
      const gear = gearOf(unitType, id, { rival });
      const hang = kit => {
        template.kits ||= {};
        template.kits[kit] ||= kitPlaces(standing(template), kit);
        return giveKit(object, kit, template.kits[kit], materials.normal);
      };
      gear.forEach(hang);
      // Not to be seen until it is badly hurt (render3d.js).
      const hurt = woundsOf(id, { rival });
      const wounds = hurt ? hang(hurt) : [];
      for (const mesh of wounds) mesh.visible = false;
      const head = object.getObjectByName('Head');
      if (head) head.scale.multiplyScalar(HEAD_SCALE);
      applyGlbActed(object, acted);
      const animator = Object.keys(template.clips).length ? createAnimator(object, template.clips) : null;
      // The pioneer of the file ends at the shoulders.
      const height = gear.length ? kitHeight(gear[0]) : template.height * (person && template.head ? 1.17 : 1);
      return { object, height: head ? height * 1.05 : height, source: 'glb', animator, wounds };
    }
    if (PROCEDURAL_BUILDERS[id]) {
      const template = proceduralTemplate(id, id === 'unit-worker' ? person : null);
      const object = template.object.clone(true);
      if (acted) object.traverse(node => { if (node.isMesh) node.material = materials.acted; });
      return { object, height: template.height, source: 'procedural', animator: null, rig: rigOf(object) };
    }
    const ph = placeholderGeometry(id);
    const mesh = new THREE.Mesh(ph.geometry, acted ? materials.acted : materials.normal);
    mesh.castShadow = true;
    return { object: mesh, height: ph.height, source: 'placeholder', animator: null };
  }

  function setActed(entry, acted) {
    if (entry.source === 'glb') {
      applyGlbActed(entry.object, acted);
      return;
    }
    // Placeholders are one mesh; procedural workers are a group of them.
    entry.object.traverse(node => {
      if (node.isMesh) node.material = acted ? materials.acted : materials.normal;
    });
  }

  const library = {
    loadManifest,
    startLoading,
    createObject,
    setActed,
    hasTemplate: id => templates.has(id),
    // A loaded GLB as { object, height, clips }, to be copied, or null.
    template: id => templates.get(id) || null,
    // Debug: loaded GLB ids and their fitted heights (hex units).
    templateHeights: () => Object.fromEntries([...templates].map(([id, t]) => [id, t.height])),
    placeholderHeight: id => placeholderGeometry(id).height,
    get manifest() { return manifest; },
    get version() { return version; },
    dispose() {
      disposed = true;
      if (onBoard === library) onBoard = null;
      for (const g of geometries) g.dispose();
      for (const m of materialsSet) m.dispose();
      for (const t of textures) t.dispose();
      geometries.clear();
      materialsSet.clear();
      textures.clear();
      placeholders.clear();
      procedural.clear();
      templates.clear();
      actedVariants.clear();
    },
  };
  onBoard = library;
  return library;
}

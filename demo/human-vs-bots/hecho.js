// Shapes made by code, for what has no model file: the pieces that the people,
// the buildings and the rivals of the portraits are built from, and the
// procedural figures of the board (models3d.js). Each piece is painted with a
// vertex colour, so everything that moves together is one mesh.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { smooth } from './gestos.js';

export const TAU = Math.PI * 2;
export const rad = degrees => degrees * Math.PI / 180;

export const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
export const tube = (top, bottom, height, sides = 12) => new THREE.CylinderGeometry(top, bottom, height, sides);
export const ball = (radius, sides = 14, rings = 10) => new THREE.SphereGeometry(radius, sides, rings);
export const dome = (radius, share = 0.5) => new THREE.SphereGeometry(radius, 14, 8, 0, TAU, 0, Math.PI * share);
export const cone = (radius, height, sides = 10) => new THREE.ConeGeometry(radius, height, sides);
export const ring = (radius, thick, sides = 14, arc = TAU) => new THREE.TorusGeometry(radius, thick, 6, sides, arc);

/** A flat outline (THREE.Shape) with some thickness. */
export const slab = (shape, depth) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });

/** A gable roof with its ridge along x. */
export function gable(length, height, width) {
  const side = new THREE.Shape();
  side.moveTo(-width / 2, 0);
  side.lineTo(width / 2, 0);
  side.lineTo(0, height);
  side.closePath();
  const roof = slab(side, length);
  roof.translate(0, 0, -length / 2);
  roof.rotateY(Math.PI / 2);
  return roof;
}

/** One primitive, moved into place and painted with a vertex colour. */
export function part(geometry, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  g.applyMatrix4(m);
  const c = new THREE.Color(color);
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Many parts as one geometry. */
export function merged(parts) {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * What a piece does by itself on the board (vida3d.js): lamp, the colour it
 * shines with after dark; wave, how freely it moves in the wind, from the pole
 * (0) to its loose end (1).
 */
export function alive(geometry, { lamp = null, wave = 0 } = {}) {
  const count = geometry.attributes.position.count;
  const c = new THREE.Color(lamp || '#000000');
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b, typeof wave === 'function' ? wave(geometry.attributes.position.getX(i), geometry.attributes.position.getY(i), geometry.attributes.position.getZ(i)) : wave], i * 4);
  geometry.setAttribute('life', new THREE.BufferAttribute(data, 4));
  return geometry;
}

const LAMPS = ['#ffe28a', '#fff0b8']; // the lit pieces of the portraits

/**
 * Everything in a group as it stands now, as one geometry with a `life`.
 * recolor: { from: to } for the vertex colours; lamp: what its lights turn to
 * after dark; skip(mesh): what to leave out.
 */
export function baked(group, { recolor = null, lamp = '#ffc45c', skip = () => false } = {}) {
  group.updateMatrixWorld(true);
  const swaps = recolor ? Object.entries(recolor).map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)]) : [];
  const same = (c, i, k) => Math.abs(c.getX(i) - k.r) + Math.abs(c.getY(i) - k.g) + Math.abs(c.getZ(i) - k.b) < 0.004;
  const lamps = LAMPS.map(color => new THREE.Color(color));
  const parts = [];
  group.traverse(node => {
    if (!node.isMesh || !node.visible || skip(node)) return;
    const g = node.geometry.clone().applyMatrix4(node.matrixWorld);
    const { color } = g.attributes;
    alive(g, { lamp: lamps.some(k => same(color, 0, k)) ? lamp : null });
    if (swaps.length) for (let i = 0; i < color.count; i++) {
      const swap = swaps.find(([from]) => same(color, i, from));
      if (swap) color.setXYZ(i, swap[1].r, swap[1].g, swap[1].b);
    }
    parts.push(g);
  });
  return parts.length ? merged(parts) : null;
}

/** part() with the position first: piece(box(1, 1, 1), '#fff', [0, 1, 0], { turn, size }). */
export function piece(geometry, color, [x = 0, y = 0, z = 0] = [], { turn = [0, 0, 0], size = [1, 1, 1] } = {}) {
  return part(geometry, color, { x, y, z, rx: turn[0], ry: turn[1], rz: turn[2], sx: size[0], sy: size[1], sz: size[2] });
}

// ---- Meshes of the portraits --------------------------------------------------

/** What a building under construction shows: everything below this plane. */
export const CUT = new THREE.Plane(new THREE.Vector3(0, -1, 0), 99);

export const LIT = new THREE.MeshLambertMaterial({ vertexColors: true });
const FACETED = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
const LIT_CUT = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: [CUT] });
const GLOW_CUT = new THREE.MeshBasicMaterial({ vertexColors: true, clippingPlanes: [CUT] });

/** A node at a place: a pivot for what moves. */
export function pivot(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

/** The pieces as one mesh. glow: not lit; cut: a building that may be half built. */
export function solid(parent, pieces, { at = [0, 0, 0], glow = false, cut = false } = {}) {
  const mesh = new THREE.Mesh(merged(pieces), glow ? (cut ? GLOW_CUT : GLOW) : (cut ? LIT_CUT : LIT));
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
}

/** The procedural figures of the board, lit by the studio of the portraits. */
export function relight(object) {
  object.traverse(node => { if (node.isMesh) node.material = FACETED; });
  return object;
}

/** Puffs of smoke that leave `at` one after another. Returns drift(t, on). */
export function smoke(parent, { at, size, count = 4, color = '#f2ead8', rise = 0.42, lean = 0.22, period = 3, cut = false }) {
  const puffs = Array.from({ length: count }, () => solid(parent, [piece(ball(size, 8, 6), color)], { glow: true, cut }));
  for (const puff of puffs) puff.name = 'air';
  return (t, on = true) => puffs.forEach((puff, i) => {
    const age = ((t / period + i / count) % 1 + 1) % 1;
    puff.visible = on;
    puff.position.set(at[0] + age * age * lean + Math.sin((age + i) * 5) * size * 0.2, at[1] + age * rise, at[2]);
    // Thin over the chimney, wide on top, and gone.
    puff.scale.setScalar((0.6 + age * 0.8) * (1 - smooth((age - 0.82) / 0.18) * 0.97));
  });
}

/** Sparks of a blow or a short circuit, around `at`. Returns fly(age): nothing shows out of 0 to 1. */
export function sparks(parent, at, size = 1) {
  const count = 7;
  const angle = i => i * TAU / count + (i % 3) * 0.22;
  const bits = Array.from({ length: count }, (_, i) => {
    const long = (0.07 + (i % 3) * 0.035) * size;
    const bit = solid(parent, [piece(new THREE.OctahedronGeometry(1), '#ffe680', [0, 0, 0], { size: [0.02 * size, long, 0.02 * size] })], { glow: true });
    bit.rotation.z = angle(i);
    return bit;
  });
  return age => bits.forEach((bit, i) => {
    bit.visible = age >= 0 && age < 1 && (i % 2 === 0 || age < 0.6);
    const out = (0.07 + smooth(age * 1.4) * 0.16 + (i % 3) * 0.02) * size;
    bit.scale.y = 1.1 - age * 0.7;
    bit.position.set(at[0] - Math.sin(angle(i)) * out, at[1] + Math.cos(angle(i)) * out - age * age * 0.08 * size, at[2]);
  });
}

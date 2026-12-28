// Who is who on the board. The pioneer's model has no head at all, only a
// bedroll where it should be, and every worker is the same: here each person of
// the portraits (personas.js) lends the figure a head with its own skin, hair
// and hat. In a rigged model it hangs from the bone named Head, so it nods and
// falls with the clips.

import * as THREE from 'three';
import { headOf } from './personas.js';

// Seen from above a hat is all there is: they look up at whoever plays.
const LOOKS_UP = 0.42;
const ACROSS = new THREE.Vector3(1, 0, 0);

const heads = new Map(); // person -> geometry, around a head of radius 1

function headGeometry(person) {
  if (!heads.has(person)) heads.set(person, headOf(person));
  return heads.get(person);
}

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

/**
 * Where the head goes on a rigged figure standing in its idle pose: a matrix in
 * the space of the bone. lift and radius are shares of the figure's height.
 */
export function headPlace(object, height, { lift = 0.995, radius = 0.15, ahead = 0 } = {}) {
  const bone = object.getObjectByName('Head');
  if (!bone) return null;
  object.updateMatrixWorld(true);
  const at = bone.getWorldPosition(new THREE.Vector3());
  const size = height * radius;
  const wanted = new THREE.Matrix4().compose(
    new THREE.Vector3(at.x, height * lift, at.z + height * ahead),
    new THREE.Quaternion().setFromAxisAngle(ACROSS, -LOOKS_UP),
    new THREE.Vector3(size, size, size),
  );
  return bone.matrixWorld.clone().invert().multiply(wanted);
}

/** Hangs the head of a person on a rigged figure. Returns its mesh, or null. */
export function giveHead(object, person, place, material) {
  const geometry = place && headGeometry(person);
  const bone = object.getObjectByName('Head');
  if (!geometry || !bone) return null;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'person';
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(place);
  bone.add(mesh);
  return mesh;
}

/** The same head for a procedural figure, as one more part of its body. */
export function headPart(person, { x = 0, y = 0, z = 0, radius }) {
  const geometry = headGeometry(person)?.clone();
  return geometry?.rotateX(-LOOKS_UP).scale(radius, radius, radius).translate(x, y, z) || null;
}

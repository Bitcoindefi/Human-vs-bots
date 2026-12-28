// The marks of huellas.js laid on the ground of the 3D board: one instanced mesh
// and one draw call for all of them, ink and pigment together. The flag is part of
// the labels over the board (render3d.js). Imported only by render3d.js.

import * as THREE from 'three';
import { CHIP, MAX_MARKS, PIGMENT } from './huellas.js';
import { LAID } from './tinta3d.js';

// How far off the ground a mark lies, and the ink around it in CSS px: thinner
// around the marks narrower than RIM_FROM.
const LIFT = 0.018;
const SLOPE = 0.07;
const RIM = 1.7;
const RIM_THIN = 1.3;
const RIM_FROM = 0.1;
// How long one cut takes, and how long after the one before it, in ms.
const CUT_MS = 110;
const NEXT_MS = 16;

const VERTEX = `
  attribute vec2 spot;
  attribute vec2 rim;
  attribute float face;
  attribute vec3 tipA;
  attribute vec3 tipB;
  attribute vec4 look; // width, seed, when it is cut, how much it ignores in front
  attribute vec3 tone;
  uniform float uNow;
  uniform float uPixel;
  uniform vec3 uInk;
  varying vec3 vTone;
  float chance( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
  void main() {
    float grown = clamp( ( uNow - look.z ) / ${CUT_MS.toFixed(1)}, 0.0, 1.0 );
    vec3 way = tipB - tipA;
    float reach = length( way );
    vec3 along = way / max( reach, 0.0001 );
    vec3 across = normalize( vec3( - along.z, 0.0, along.x ) );
    // A CSS pixel at this distance, in the units of the board.
    float px = - ( viewMatrix * vec4( mix( tipA, tipB, 0.5 ), 1.0 ) ).z * uPixel;
    float wide = max( look.x, 4.2 * px ) * ( 0.84 + 0.32 * chance( look.y ) );
    // No two cuts are alike: their shoulders move a little.
    float body = step( 0.01, abs( spot.y ) );
    float t = spot.x + body * ( chance( look.y + spot.x * 3.1 + spot.y ) - 0.5 ) * 0.12;
    float s = spot.y * ( 0.82 + 0.3 * chance( look.y * 1.7 + spot.x - spot.y ) );
    vec3 at = tipA + along * ( t * reach * grown ) + across * ( s * wide * 0.5 * min( 1.0, grown * 2.0 ) );
    float rimmed = look.x > ${RIM_FROM.toFixed(2)} ? ${RIM.toFixed(2)} : ${RIM_THIN.toFixed(2)};
    at += ( 1.0 - face ) * step( 0.001, grown ) * rimmed * px * ( along * rim.x + across * rim.y );
    vec4 eye = viewMatrix * vec4( at, 1.0 );
    gl_Position = projectionMatrix * eye;
    // Drawn where it lies, but as deep as if it stood nearer the eye: grass and
    // small trees do not hide it, and what is clearly in front does.
    vec4 near = projectionMatrix * vec4( eye.xyz * ( 1.0 - look.w / length( eye.xyz ) ), 1.0 );
    gl_Position.z = near.z / near.w * gl_Position.w;
    vTone = mix( uInk, tone, face );
  }
`;

const FRAGMENT = `
  varying vec3 vTone;
  void main() {
    gl_FragColor = vec4( vTone, 1.0 );
    #include <colorspace_fragment>
  }
`;

// The ink first, a little larger, and the pigment over it.
function chipGeometry() {
  const spot = [];
  const rim = [];
  const face = [];
  const index = [];
  for (const layer of [0, 1]) {
    const first = spot.length / 2;
    for (const [t, s] of CHIP) {
      spot.push(t, s);
      // The tips reach further out than the sides, as a mitre does.
      rim.push(s ? (t - 0.45) * 0.6 : t ? 1.9 : -1.9, Math.sign(s));
      face.push(layer);
    }
    for (let i = 1; i < CHIP.length - 1; i++) index.push(first, first + i, first + i + 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('spot', new THREE.Float32BufferAttribute(spot, 2));
  g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 2));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1));
  g.setIndex(index);
  return g;
}

function seedOf(text) {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 9973;
  return h / 97;
}

export function createTracks() {
  const geometry = chipGeometry();
  const attribute = (name, size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_MARKS * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const tipA = attribute('tipA', 3);
  const tipB = attribute('tipB', 3);
  const look = attribute('look', 4);
  const tone = attribute('tone', 3);
  geometry.instanceCount = 0;
  const uniforms = { uNow: { value: 0 }, uPixel: { value: 0.001 }, uInk: { value: new THREE.Color(PIGMENT.ink) } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, ...LAID, side: THREE.DoubleSide });
  const object = new THREE.Mesh(geometry, material);
  object.userData.layer = 'highlights';
  object.frustumCulled = false;
  // Always in the scene: its program is made with the first picture, and not when
  // the first unit is chosen.
  object.renderOrder = 3;

  const colors = new Map();
  const colorOf = name => {
    if (!colors.has(name)) colors.set(name, new THREE.Color(name));
    return colors.get(name);
  };
  let start = null; // times go to the card counted from here: it has few digits
  let cutAt = new Map(); // mark key -> when it is cut
  let ends = 0;

  return {
    object,
    // marks: from tracksOf. heightAt(x, z): the ground. on: false shows them whole.
    set(marks, { heightAt, now, on }) {
      start ??= now;
      const next = new Map();
      ends = 0;
      marks.forEach((m, i) => {
        const at = cutAt.get(m.key) ?? (on ? now - start + m.order * NEXT_MS : -1e6);
        next.set(m.key, at);
        ends = Math.max(ends, at + CUT_MS);
        // A ring does not climb the mountain its unit stands by.
        const level = m.about ? heightAt(m.about.x, m.about.z) : null;
        const ground = (x, z) => (level === null ? heightAt(x, z) : Math.min(level + SLOPE, Math.max(level - SLOPE, heightAt(x, z)))) + LIFT;
        tipA.setXYZ(i, m.x0, ground(m.x0, m.z0), m.z0);
        tipB.setXYZ(i, m.x1, ground(m.x1, m.z1), m.z1);
        look.setXYZW(i, m.wide, seedOf(m.key), at, m.over);
        const c = colorOf(m.tone);
        tone.setXYZ(i, c.r, c.g, c.b);
      });
      cutAt = next;
      geometry.instanceCount = marks.length;
      for (const a of [tipA, tipB, look, tone]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, marks.length * a.itemSize);
        a.needsUpdate = true;
      }
    },
    // pixel: how much of the board a CSS pixel covers, one unit from the eye.
    // Returns true while some mark is still being cut.
    tick(now, pixel) {
      uniforms.uNow.value = start === null ? 0 : now - start;
      uniforms.uPixel.value = pixel;
      return geometry.instanceCount > 0 && uniforms.uNow.value < ends;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

// ---- Dust ---------------------------------------------------------------------

// What the steps raise: small faceted puffs, all in one instanced mesh.
const PUFFS = 64;
const PUFF_MS = 460;

export function createDust() {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshLambertMaterial({ flatShading: true });
  const object = new THREE.InstancedMesh(geometry, material, PUFFS);
  object.userData.layer = 'fx';
  object.frustumCulled = false;
  const at = new THREE.Matrix4();
  const tint = new THREE.Color();
  object.setColorAt(0, tint); // the same program from the start
  object.count = 0;
  let live = [];
  return {
    object,
    // Raises one at a point of the ground, of this colour. size: 1 for a heavy step.
    kick(x, y, z, now, size, color) {
      if (live.length >= PUFFS) live.shift();
      live.push({ x, y, z, start: now, size, color });
    },
    // Returns true while there is some in the air.
    tick(now) {
      if (!live.length && !object.count) return false;
      live = live.filter(p => now - p.start < PUFF_MS);
      live.forEach((p, i) => {
        const t = Math.max(0, now - p.start) / PUFF_MS;
        const r = p.size * 0.085 * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.78));
        at.makeScale(r, r * 0.72, r).setPosition(p.x, p.y + 0.02 + p.size * 0.1 * t, p.z);
        object.setMatrixAt(i, at);
        object.setColorAt(i, tint.set(p.color));
      });
      object.count = live.length;
      object.instanceMatrix.needsUpdate = true;
      object.instanceColor.needsUpdate = true;
      return live.length > 0;
    },
    clear() {
      live = [];
      object.count = 0;
    },
    dispose() {
      object.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

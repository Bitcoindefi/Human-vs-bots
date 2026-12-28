// The herds and the birds on the 3D board. The herds are part of the game
// (fauna.js) and are drawn where they are; the birds are there to be looked at.
// Every animal of a kind is a copy in one mesh: they graze, look up and move their
// legs in the shader, so a herd at rest costs nothing but its draw call. Imported
// only by render3d.js.
//
// A herd that moves goes on foot, one behind the other, and at a run when it was
// scared. Whoever walks close by makes them step aside. Birds turn over the coast,
// break out of a wood somebody walks into, and circle over a place that nobody has
// come upon yet.

import * as THREE from 'three';

import { beastShape, BENDS, birdShape } from './bichos.js';
import { HEX_DIRS, key } from './hex.js';
import { angleGap } from './motion.js';
import { cellHash, cellPosition3d, SIDE_COLORS } from './scene-layout.js';
import { sky } from './vida3d.js';
import { LAID } from './tinta3d.js';

const MOST = 64; // of one kind
const BIRDS = 40;
const WALK = 0.62; // hex radii per second
const RUN = 2.3;
const STRIDE = 26; // of the legs, per hex radius of ground
const SHY = 1.15; // how close somebody walks before they make room
const FALL_MS = 760;

const VERTEX_HEAD = `
  attribute vec3 part;
  attribute vec4 mood; // its own beat, how much it walks, where its legs are, how calm it is
  attribute float owned; // 0 wild, 1 of people, 2 of the machine
  uniform float uTime;
  uniform vec4 uBend; // where the neck grows from, how far it goes down, where the legs hang from
  uniform vec3 uPeople;
  uniform vec3 uMachine;
`;
const VERTEX = `
  if ( part.x != 0.0 ) {
    float swing = mood.z + ( part.x > 0.0 ? 0.0 : 3.14159 );
    float low = max( 0.0, uBend.w - transformed.y );
    transformed.z += sin( swing ) * low * 0.62 * mood.y;
    transformed.y += max( 0.0, cos( swing ) ) * low * 0.3 * mood.y;
  }
  if ( part.y > 0.0 ) {
    float turn = uTime * 0.4 + mood.x * 6.28318;
    float grazes = smoothstep( -0.15, 0.3, sin( turn ) ) * mood.w;
    float bend = part.y * ( grazes * ( uBend.z + 0.05 * sin( uTime * 8.0 + mood.x * 40.0 ) ) );
    vec2 from = transformed.yz - uBend.xy;
    transformed.y = uBend.x + from.x * cos( bend ) - from.y * sin( bend );
    transformed.z = uBend.y + from.x * sin( bend ) + from.y * cos( bend );
    float look = part.y * ( 1.0 - grazes ) * 0.7 * sin( floor( turn * 2.0 ) * 2.4 + mood.x * 9.0 ) * ( 1.0 - mood.y );
    vec2 flatAt = vec2( transformed.x, transformed.z - uBend.y );
    transformed.x = flatAt.x * cos( look ) + flatAt.y * sin( look );
    transformed.z = uBend.y - flatAt.x * sin( look ) + flatAt.y * cos( look );
  }
  if ( part.z > 0.5 && owned < 0.5 ) transformed = vec3( 0.0, uBend.x, uBend.y );
`;
const TINT = `
  if ( part.z > 0.5 ) vColor.rgb = owned > 1.5 ? uMachine : uPeople;
`;

function beastMaterial(kind) {
  const bend = BENDS[kind];
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const own = { uBend: { value: new THREE.Vector4(bend.y, bend.z, bend.down, bend.hip) }, uPeople: { value: new THREE.Color(SIDE_COLORS.human) }, uMachine: { value: new THREE.Color(SIDE_COLORS.bot) } };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, own, { uTime: sky.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <color_vertex>', `#include <color_vertex>\n${TINT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
    // The mark of the land (tinta3d.js): no thick line around them, that is for pieces.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.a = 0.94;');
  };
  material.customProgramCacheKey = () => 'beast';
  return material;
}

function birdMaterial() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 part;\nattribute float flap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += abs( part.x ) * flap + part.x * part.x * flap * 0.8;');
  };
  material.customProgramCacheKey = () => 'bird';
  return material;
}

// Side by side, with grass between one and the next: { x, z } from the middle of the hex.
const APART = [[-0.3, -0.18], [0.34, 0.06], [-0.22, 0.36], [0.24, -0.46], [0.34, 0.43], [-0.32, -0.46], [-0.56, 0.08], [0.02, 0.1], [0.55, -0.2]];

/** Where each animal of a herd stands in its hex: [{ dx, dz, yaw, size }], the same every time. crowded: somebody else is there. */
export function spotsOf({ id, q, r, size, kind }, { crowded = false, hill = false } = {}) {
  // In profile: from up there only its side tells one animal from another.
  const heading = (cellHash(id, q * 3 + r, 811) < 0.5 ? -1 : 1) * Math.PI / 2;
  return Array.from({ length: size }, (_, i) => {
    const a = i * 2.39996 + cellHash(id, i, 812) * 0.7;
    // Around the middle when the hex is theirs, along its edge when it is not.
    const far = 0.6 + (i % 2) * 0.1;
    const [x, z] = crowded ? [Math.cos(a) * far, Math.sin(a) * far * 0.94] : APART[i % APART.length].map((v, k) => v + (cellHash(id, i, 815 + k) - 0.5) * 0.06);
    const young = i > 2 && i === size - 1;
    return {
      // The mountain stands at the back of its hex: they keep to its foot.
      dx: x, dz: hill ? 0.26 + z * 0.6 : z,
      yaw: heading * (i % 3 === 2 ? -1 : 1) + (cellHash(id, i, 813) - 0.5) * 0.8,
      size: BENDS[kind].size * (young ? 0.62 : 0.92 + cellHash(id, i, 814) * 0.14),
    };
  });
}

// From hex to hex, never over the water: with two steps, through the land between.
function wayBetween(from, to, isLand) {
  const beside = (a, b) => HEX_DIRS.some(([dq, dr]) => a.q + dq === b.q && a.r + dr === b.r);
  if ((from.q === to.q && from.r === to.r) || beside(from, to)) return [to];
  for (const [dq, dr] of HEX_DIRS) {
    const mid = { q: from.q + dq, r: from.r + dr };
    if (beside(mid, to) && isLand(mid.q, mid.r)) return [mid, to];
  }
  return null; // it went further than anybody saw
}

export function createFaunaLayer({ scene }) {
  const meshes = new Map(); // kind -> { mesh, mood, owned }
  const herds = new Map(); // id -> { herd, beasts, crowded }
  const falling = []; // { kind, x, y, z, yaw, size, start }
  let dirty = true;
  let moving = false;
  let calmBefore = null;
  const place = new THREE.Object3D();
  place.rotation.order = 'YXZ';

  function meshOf(kind) {
    if (!meshes.has(kind)) {
      const mesh = new THREE.InstancedMesh(beastShape(kind, { fine: false }), beastMaterial(kind), MOST);
      const mood = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
      const owned = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
      mesh.geometry.setAttribute('mood', mood);
      mesh.geometry.setAttribute('owned', owned);
      mesh.setColorAt(0, new THREE.Color('#ffffff'));
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.userData.layer = 'herds';
      scene.add(mesh);
      meshes.set(kind, { mesh, mood, owned });
    }
    return meshes.get(kind);
  }

  // Their shadows are patches that go with them, like the ones under people's feet:
  // the shadows of the sun are drawn again only when somebody walks.
  const patches = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#12203a', transparent: true, opacity: 0.27, depthWrite: false, ...LAID, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MOST);
  patches.frustumCulled = false;
  patches.count = 0;
  patches.renderOrder = 2;
  patches.userData.layer = 'herds';
  scene.add(patches);
  const birds = new THREE.InstancedMesh(birdShape(), birdMaterial(), BIRDS);
  const flap = new THREE.InstancedBufferAttribute(new Float32Array(BIRDS), 1);
  birds.geometry.setAttribute('flap', flap);
  birds.setColorAt(0, new THREE.Color('#ffffff'));
  birds.frustumCulled = false;
  birds.count = 0;
  birds.userData.layer = 'birds';
  scene.add(birds);
  let circles = []; // { x, y, z, radius, count, speed, tint, size, seed }
  let circlesOf = '';
  const bursts = []; // birds that broke out of a wood: { x, y, z, start, seed, way }
  const woken = new Map(); // walker -> the last hex it woke

  const tint = new THREE.Color();
  const COATS = ['#ffffff', '#f1e6d8', '#e2d8cc', '#fff6e6'];

  function settleIn(entry, herd, crowded, now, ctx, { walk, run }) {
    const { x, z } = cellPosition3d(herd.q, herd.r);
    const spots = spotsOf(herd, { crowded, hill: ctx.cellAt(herd.q, herd.r)?.terrain === 'hill' });
    const way = walk ? wayBetween(entry.herd, herd, ctx.isLand) : null;
    // Whoever is missing fell, and stays where it was.
    for (const lost of entry.beasts.splice(spots.length)) if (ctx.on && walk !== null) falling.push({ ...lost, kind: herd.kind, start: now });
    spots.forEach((spot, i) => {
      const to = { x: x + spot.dx, z: z + spot.dz };
      let beast = entry.beasts[i];
      if (!beast) {
        const mother = entry.beasts[0];
        beast = entry.beasts[i] = { x: mother ? mother.x : to.x, z: mother ? mother.z : to.z, yaw: spot.yaw, gait: 0, stride: 0, born: now, beat: cellHash(herd.id, i, 815), aside: { x: 0, z: 0 } };
      }
      beast.size = spot.size;
      beast.rest = spot.yaw;
      if (!ctx.on || (!way && walk)) Object.assign(beast, { ...to, yaw: spot.yaw, path: null, born: ctx.on && walk ? now : beast.born });
      else {
        const through = (way || []).slice(0, -1).map((hex, n) => { const c = cellPosition3d(hex.q, hex.r); return { x: c.x + spot.dx * 0.5, z: c.z + spot.dz * 0.5 + n * 0 }; });
        beast.path = [...through, to];
        beast.wait = now + (run ? 60 : 260) * i * (0.5 + beast.beat);
        beast.pace = (run ? RUN : WALK) * (0.86 + beast.beat * 0.3);
      }
    });
    Object.assign(entry, { herd, crowded });
  }

  /**
   * One animal, one frame: along its path, and away from whoever is close. The
   * height of the ground is only asked for while it moves. Returns whether it
   * still has somewhere to go.
   */
  function step(beast, dt, now, walkers, ctx) {
    let going = false;
    let speed = 0;
    if (beast.path?.length && now >= beast.wait) {
      const [to] = beast.path;
      const [dx, dz] = [to.x - beast.x, to.z - beast.z];
      const far = Math.hypot(dx, dz);
      const slow = beast.path.length === 1 ? Math.min(1, 0.25 + far / 0.35) : 1;
      const way = Math.min(far, beast.pace * slow * dt);
      if (far > 0.001) {
        const turn = angleGap(beast.yaw, Math.atan2(dx, dz));
        beast.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * (5 + beast.pace * 3));
        beast.x += (dx / far) * way;
        beast.z += (dz / far) * way;
        speed = way / Math.max(dt, 0.001);
      }
      if (far - way < 0.012) beast.path.shift();
      if (!beast.path.length) beast.path = null;
      going = true;
    } else if (beast.path?.length) going = true;
    // Room for whoever comes by.
    let [ax, az] = [0, 0];
    let alarm = false;
    for (const walker of walkers) {
      const [dx, dz] = [beast.x - walker.x, beast.z - walker.z];
      const far = Math.hypot(dx, dz) || 0.01;
      if (far > SHY) continue;
      alarm = true;
      const push = (1 - far / SHY) * 0.42;
      ax += (dx / far) * push;
      az += (dz / far) * push;
    }
    const k = 1 - Math.exp(-dt * 7);
    const before = beast.aside.x + beast.aside.z;
    beast.aside.x += (ax - beast.aside.x) * k;
    beast.aside.z += (az - beast.aside.z) * k;
    const shoved = Math.abs(beast.aside.x + beast.aside.z - before);
    if (Math.abs(beast.aside.x) + Math.abs(beast.aside.z) > 0.004) going = true;
    else beast.aside.x = beast.aside.z = 0;
    if (alarm && !beast.path) {
      const turn = angleGap(beast.yaw, Math.atan2(ax, az));
      beast.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * 6);
      speed = Math.max(speed, shoved / Math.max(dt, 0.001));
    } else if (!beast.path) {
      const turn = angleGap(beast.yaw, beast.rest);
      if (Math.abs(turn) > 0.02) {
        beast.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * 1.6);
        going = true;
      }
    }
    beast.gait += (Math.min(1, speed / 0.5) - beast.gait) * Math.min(1, dt * 10);
    if (beast.gait < 0.02) beast.gait = 0;
    else going = true;
    beast.stride += speed * dt * STRIDE / Math.max(0.6, beast.size);
    beast.fast = Math.min(1, speed / RUN);
    beast.calm = beast.path || alarm ? 0 : 1;
    beast.y = ctx.heightAt(beast.x + beast.aside.x, beast.z + beast.aside.z);
    return going;
  }

  function write(now, on) {
    const counts = new Map();
    let all = 0;
    const put = (kind, beast, owned, sink = 0) => {
      const { mesh, mood, owned: own } = meshOf(kind);
      const i = counts.get(kind) || 0;
      if (i >= MOST) return;
      counts.set(kind, i + 1);
      const grown = on && beast.born != null ? Math.min(1, Math.max(0.01, (now - beast.born) / 420)) : 1;
      const hop = (beast.fast || 0) * Math.abs(Math.sin((beast.stride || 0) * 0.5)) * 0.07;
      place.position.set(beast.x + (beast.aside?.x || 0), beast.y + hop - sink * 0.12, beast.z + (beast.aside?.z || 0));
      place.rotation.set((beast.fast || 0) * 0.12 * Math.cos((beast.stride || 0) * 0.5), beast.yaw, sink * 1.45);
      place.scale.setScalar(beast.size * grown * (1 - Math.max(0, sink - 0.75) * 3.4));
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
      if (all < MOST) {
        // To the side the sun leaves in the shade.
        const { girth } = BENDS[kind];
        const wide = beast.size * grown * (1 - Math.max(0, sink - 0.75) * 3.4);
        place.position.set(beast.x + (beast.aside?.x || 0) + 0.035, beast.y + 0.014, beast.z + (beast.aside?.z || 0) - 0.02);
        place.rotation.set(0, beast.yaw, 0);
        place.scale.set(wide * girth * 1.5, 1, wide * girth * 2.7);
        place.updateMatrix();
        patches.setMatrixAt(all, place.matrix);
        all += 1;
      }
      mesh.setColorAt(i, tint.set(COATS[Math.floor((beast.beat || 0) * COATS.length)]));
      mood.setXYZW(i, beast.beat || 0, beast.gait || 0, beast.stride || 0, sink ? 0 : beast.calm ?? 1);
      own.setX(i, owned);
    };
    for (const { herd, beasts, inView } of herds.values()) if (inView !== false || beasts.some(beast => beast.path)) for (const beast of beasts) put(herd.kind, beast, herd.tame === 'human' ? 1 : herd.tame === 'bot' ? 2 : 0);
    for (const lost of falling) put(lost.kind, lost, 0, Math.min(1, (now - lost.start) / FALL_MS));
    patches.count = all;
    patches.visible = all > 0;
    patches.instanceMatrix.needsUpdate = true;
    for (const [kind, { mesh, mood, owned }] of meshes) {
      mesh.count = counts.get(kind) || 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mood.needsUpdate = true;
      owned.needsUpdate = true;
    }
  }

  // ---- Birds ------------------------------------------------------------------------

  // Gulls where the land the viewer knows meets the sea, never two circles close by.
  function findCircles(frame, layout, ctx) {
    const next = `${frame.mapVersion}|${frame.fogSignature}|${frame.rumoursSignature || ''}`;
    if (next === circlesOf) return;
    circlesOf = next;
    circles = [];
    const coast = layout.cells
      .filter(cell => cell.terrain !== 'water' && ctx.statusOf(frame, cell.q, cell.r) !== 'unknown' && HEX_DIRS.some(([dq, dr]) => layout.byKey[key(cell.q + dq, cell.r + dr)]?.terrain === 'water'))
      .map(cell => ({ cell, luck: cellHash(cell.q, cell.r, 830) }))
      .filter(({ luck }) => luck < 0.3)
      .sort((a, b) => a.luck - b.luck);
    for (const { cell, luck } of coast) {
      if (circles.length >= 4) break;
      if (circles.some(c => Math.hypot(c.x - cell.x, c.z - cell.z) < 7)) continue;
      circles.push({ x: cell.x, y: 1.35 + luck * 2, z: cell.z, radius: 0.9 + luck * 2, count: 2 + Math.floor(luck * 9), speed: 0.42, tint: '#f7f4ec', size: 0.3, seed: luck * 90 });
    }
    // Something is there, under the paper: they know it before you do.
    for (const { q, r, id } of frame.rumours || []) {
      const { x, z } = cellPosition3d(q, r);
      // Few and big: small ones are all outline, and look like dirt on the paper.
      circles.push({ x, y: 1.15, z, radius: 0.8, count: 3, speed: 0.5, tint: '#6f7a7d', size: 0.78, seed: id * 7.3, still: true });
    }
  }

  function wake(walkers, ctx, now) {
    for (const walker of walkers) {
      const at = key(walker.q, walker.r);
      if (woken.get(walker.id) === at) continue;
      woken.set(walker.id, at);
      if (ctx.cellAt(walker.q, walker.r)?.terrain !== 'forest' || cellHash(walker.q, walker.r, 840 + (Math.floor(now / 40000) % 5)) > 0.4) continue;
      const { x, z } = cellPosition3d(walker.q, walker.r);
      const way = cellHash(walker.q, walker.r, 841) * 6.28;
      for (let i = 0; i < 6 && bursts.length < 18; i++) bursts.push({ x: x + Math.cos(i * 2.1) * 0.35, y: 0.5, z: z + Math.sin(i * 2.1) * 0.35, start: now + i * 45, seed: i * 1.7 + way, way: way + (i - 2.5) * 0.17 });
    }
  }

  function fly(now, on) {
    let n = 0;
    const put = (x, y, z, yaw, bank, size, color, wing) => {
      if (n >= BIRDS) return;
      place.position.set(x, y, z);
      place.rotation.set(0, yaw, bank);
      place.scale.setScalar(size);
      place.updateMatrix();
      birds.setMatrixAt(n, place.matrix);
      birds.setColorAt(n, tint.set(color));
      flap.setX(n, wing);
      n += 1;
    };
    const t = on ? now / 1000 : 0;
    for (const c of circles) {
      if (!on && c.tint === '#f7f4ec') continue; // held still they would hang in the air
      for (let i = 0; i < c.count; i++) {
        // Evenly apart, so that they never make a single blot.
        const own = c.still ? c.seed + i * 2.094 : c.seed + i * 2.4;
        const a = t * c.speed * (c.still ? 1 : 1 + 0.12 * Math.sin(own)) + own;
        const radius = c.radius * (1 + 0.28 * Math.sin(t * 0.23 + own * 1.7));
        const glides = Math.sin(t * 0.7 + own) > (c.still ? -0.7 : 0.1);
        put(c.x + Math.cos(a) * radius, c.y + 0.16 * Math.sin(t * 0.5 + own), c.z + Math.sin(a) * radius, -a, -0.42, c.size * (0.9 + 0.2 * Math.sin(own * 5)), c.tint, glides ? 0.18 + 0.04 * Math.sin(t * 3 + own) : 0.55 * Math.sin(t * 9 + own * 3));
      }
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      const age = (now - b.start) / 1000;
      if (age > 2.6) {
        bursts.splice(i, 1);
        continue;
      }
      if (age < 0) continue;
      const far = age * 1.7;
      put(b.x + Math.cos(b.way) * far + Math.sin(age * 5 + b.seed) * 0.08, b.y + age * 0.95 - age * age * 0.1, b.z + Math.sin(b.way) * far, Math.PI / 2 - b.way, 0, 0.2 * Math.min(1, age * 5) * Math.min(1, (2.6 - age) * 2.5), '#3a332c', 0.8 * Math.sin(age * 34 + b.seed));
    }
    birds.count = n;
    birds.visible = n > 0;
    birds.instanceMatrix.needsUpdate = true;
    birds.instanceColor.needsUpdate = true;
    flap.needsUpdate = true;
  }

  return {
    /** True while some animal is on its way: the board goes on at full pace. */
    get moving() { return moving || falling.length > 0 || bursts.length > 0; },
    /** The hexes the herds stand on, by key. */
    hexes: frame => new Set((frame.herds || []).map(herd => key(herd.q, herd.r))),
    // ctx: { cellAt, heightAt, statusOf, isLand, now, ms, on, walkers: [{ id, x, z, q, r }] }
    update(frame, layout, ctx) {
      const { now, on } = ctx;
      const seen = new Set();
      const occupied = new Set(frame.units.map(unit => key(unit.q, unit.r)));
      for (const herd of frame.herds || []) {
        seen.add(herd.id);
        const crowded = occupied.has(key(herd.q, herd.r));
        let entry = herds.get(herd.id);
        if (!entry) {
          entry = { herd, beasts: [], crowded };
          herds.set(herd.id, entry);
          settleIn(entry, herd, crowded, now, { ...ctx, on: false }, { walk: null });
          for (const beast of entry.beasts) beast.born = on ? now : null;
          dirty = true;
          continue;
        }
        const was = entry.herd;
        if (was.q !== herd.q || was.r !== herd.r || was.size !== herd.size || entry.crowded !== crowded || was.tame !== herd.tame) {
          const gone = was.q !== herd.q || was.r !== herd.r;
          settleIn(entry, herd, crowded, now, ctx, { walk: gone, run: gone && (herd.fear > 0 || was.size > herd.size) });
          dirty = true;
        }
      }
      for (const id of [...herds.keys()]) if (!seen.has(id)) {
        herds.delete(id);
        dirty = true;
      }
      const dt = Math.min(0.1, Math.max(0, ctx.ms / 1000));
      moving = false;
      for (const entry of herds.values()) {
        const { x, z } = cellPosition3d(entry.herd.q, entry.herd.r);
        const inView = ctx.onScreen ? ctx.onScreen(x, z) : true;
        if (inView !== entry.inView) dirty = true;
        entry.inView = inView;
      }
      for (const { beasts } of herds.values()) for (const beast of beasts) {
        const close = on && ctx.walkers.some(walker => Math.abs(walker.x - beast.x) < SHY && Math.abs(walker.z - beast.z) < SHY);
        if (beast.y !== undefined && !beast.path && !close && !beast.gait && !beast.aside.x && !beast.aside.z && Math.abs(angleGap(beast.yaw, beast.rest)) <= 0.02 && !(beast.born != null && now - beast.born < 440) && !dirty) continue;
        if (on) moving = step(beast, dt, now, ctx.walkers, ctx) || moving;
        else beast.y = ctx.heightAt(beast.x, beast.z);
        if (beast.born != null && now - beast.born < 440) moving = true;
      }
      for (let i = falling.length - 1; i >= 0; i--) if (!on || now - falling[i].start > FALL_MS) falling.splice(i, 1);
      const calm = `${on}|${herds.size}`;
      if (moving || falling.length || dirty || calm !== calmBefore) write(now, on);
      dirty = moving || falling.length > 0;
      calmBefore = calm;

      findCircles(frame, layout, ctx);
      if (on) wake(ctx.walkers, ctx, now);
      else bursts.length = 0;
      if (on || circles.length || birds.count) fly(now, on);
    },
    info: () => ({ herds: herds.size, beasts: [...herds.values()].reduce((sum, entry) => sum + entry.beasts.length, 0), birds: birds.count }),
    dispose() {
      for (const { mesh } of meshes.values()) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
      meshes.clear();
      herds.clear();
      scene.remove(birds, patches);
      patches.geometry.dispose();
      patches.material.dispose();
      patches.dispose();
      birds.geometry.dispose();
      birds.material.dispose();
      birds.dispose();
    },
  };
}


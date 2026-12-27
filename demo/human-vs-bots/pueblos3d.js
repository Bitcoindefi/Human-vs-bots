// The cities on the 3D board: each one as its plan says (caserio.js), smoke over
// its hearths, soot while somebody besieges it, and how it grows. A new house or
// building comes up out of the ground in a cloud of dust; a village that becomes a
// town, or a town a city, gives way to the new one whole. Imported only by
// render3d.js.

import * as THREE from 'three';

import { townPlan } from './caserio.js';
import { hearthsOf, lampOf, townShape } from './caserio3d.js';
import { easeOutBack, timingFor } from './motion.js';
import { cityAnchor } from './scene-layout.js';
import { livingMaterial, sky } from './vida3d.js';

// How tall each size reads, for its name and for the mouse: the mast goes on.
const TALL = Object.freeze({ human: [0.42, 0.56, 0.88], bot: [0.55, 0.62, 0.95] });
const WIDE = Object.freeze([0.5, 0.74, 0.86]);
const SINK_MS = 320;

/**
 * deps: { scene, dust(x, y, z, size), pulse(q, r, tone, size) }: how the board
 * raises dust and rings.
 */
export function createTownLayer({ scene, dust, pulse }) {
  const material = livingMaterial();
  const puffGeometry = new THREE.IcosahedronGeometry(1, 0);
  const smokeMaterial = new THREE.MeshLambertMaterial({ color: '#d9d4cc', transparent: true, opacity: 0.6, depthWrite: false, flatShading: true });
  const sootMaterial = new THREE.MeshLambertMaterial({ color: '#3b342e', flatShading: true });
  // The beam of a Beacon: two fans of light that thin out.
  const beamGeometry = new THREE.BufferGeometry();
  {
    const at = [];
    const light = [];
    for (const k of [-1, 1]) for (const [y0, y1] of [[-0.07, 0], [0, 0.07]]) {
      at.push(0, 0, 0, k * 1.5, y0 * 2, 0, k * 1.5, y1 * 2, 0);
      light.push(1, 0.86, 0.5, 0, 0, 0, 0, 0, 0);
    }
    beamGeometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    beamGeometry.setAttribute('color', new THREE.Float32BufferAttribute(light, 3));
  }
  const beamMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const entries = new Map(); // city id -> entry
  let growing = false;
  let version = 0;

  function solidOf(geometry) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // All the puffs of a kind over one city, in one mesh.
  function puffs(parent, count, look) {
    const mesh = new THREE.InstancedMesh(puffGeometry, look, count);
    mesh.frustumCulled = false;
    mesh.visible = false;
    parent.add(mesh);
    return mesh;
  }

  function drop(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }

  function remove(id) {
    const entry = entries.get(id);
    if (!entry) return;
    scene.remove(entry.group);
    for (const mesh of [entry.town, entry.old, entry.fresh]) if (mesh) drop(mesh);
    entry.smoke.dispose();
    entry.soot.dispose();
    entries.delete(id);
  }

  function make(city, plan) {
    const group = new THREE.Group();
    group.userData.layer = 'cities';
    const town = solidOf(townShape(plan));
    group.add(town);
    const entry = { group, town, old: null, fresh: null, plan, start: 0, anchor: null, model: { height: 0.5 }, smoke: puffs(group, 6, smokeMaterial), soot: puffs(group, 12, sootMaterial) };
    scene.add(group);
    entries.set(city.id, entry);
    return entry;
  }

  // What the new plan has and the old one had not, standing alone.
  function newsOf(was, now) {
    const lots = now.lots.filter(lot => !was.lots.some(old => old.id === lot.id));
    const houses = now.houses.slice(was.houses.length);
    const wall = now.wall && !was.wall ? now.wall : null;
    return { ...now, houses, lots, wall, first: was.houses.length };
  }

  function grow(entry, city, plan, now, on) {
    const was = entry.plan;
    entry.plan = plan;
    version += 1;
    if (entry.old) drop(entry.old);
    if (entry.fresh) drop(entry.fresh);
    entry.old = entry.fresh = null;
    const before = entry.town;
    entry.town = solidOf(townShape(plan));
    entry.group.add(entry.town);
    const { x, y, z } = entry.anchor;
    if (!on) return drop(before);
    entry.start = now;
    entry.old = before;
    if (was.size !== plan.size || was.side !== plan.side) {
      entry.whole = true;
      pulse(city.q, city.r, 'gold', 1.25);
      pulse(city.q, city.r, 'dust', 1.1);
      for (let i = 0; i < 14; i++) dust(x + Math.cos(i * 0.45) * (0.45 + (i % 3) * 0.14), y, z + Math.sin(i * 0.45) * (0.45 + (i % 3) * 0.14), 1.9);
      return undefined;
    }
    const news = newsOf(was, plan);
    entry.whole = false;
    entry.town.visible = false;
    if (!news.houses.length && !news.lots.length && !news.wall) { // somebody left, or a road came in
      drop(before);
      entry.old = null;
      entry.town.visible = true;
      return undefined;
    }
    entry.fresh = solidOf(townShape(news, { bare: true }));
    entry.group.add(entry.fresh);
    const spots = [...news.houses, ...news.lots.flatMap(lot => [lot, lot]), ...(news.wall ? [0, 1, 2, 3, 4, 5].map(i => ({ x: Math.cos(i) * 0.75, z: Math.sin(i) * 0.75 })) : [])];
    spots.forEach((spot, i) => { for (const k of [-1, 1]) dust(x + spot.x + k * 0.08, y, z + spot.z + (i % 2 ? 0.07 : -0.05) * k, 1.5); });
    if (news.lots.length || news.wall) pulse(city.q, city.r, 'gold', 1.1);
    return undefined;
  }

  // From the ground up, with a little too much of a push.
  function settle(entry, now, mode) {
    const ms = Math.max(1, timingFor(mode).build);
    const t = (now - entry.start) / ms;
    if (t >= 1 || mode === 'off') {
      entry.town.visible = true;
      entry.town.scale.set(1, 1, 1);
      if (entry.old) drop(entry.old);
      if (entry.fresh) drop(entry.fresh);
      entry.old = entry.fresh = null;
      return false;
    }
    const up = Math.max(0.001, easeOutBack(t, 1.4));
    if (entry.whole) {
      const down = Math.min(1, (now - entry.start) / SINK_MS);
      entry.old.visible = down < 1;
      entry.old.scale.set(1, Math.max(0.001, 1 - down), 1);
      entry.town.scale.set(1, Math.max(0.001, easeOutBack((t - 0.18) / 0.82, 1.4)), 1);
    } else entry.fresh.scale.set(1, up, 1);
    return true;
  }

  const spot = new THREE.Object3D();

  // Thin over the roof, wide on top and gone.
  function blow(entry, city, now, on) {
    const quiet = on && !city.siege && entry.plan.side === 'human';
    entry.smoke.visible = quiet;
    if (!quiet) return;
    const hearths = hearthsOf(entry.plan);
    for (let i = 0; i < 6; i++) {
      const from = hearths[i % hearths.length];
      const t = (now / 3000 + i / 6 + city.id * 0.13) % 1;
      spot.position.set(from.x + Math.sin(t * 5 + city.id + i) * 0.03 + t * 0.09, from.y + t * 0.5, from.z);
      spot.rotation.set(i, t * 2, 0);
      spot.scale.setScalar(0.018 + 0.05 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.03)));
      spot.updateMatrix();
      entry.smoke.setMatrixAt(i, spot.matrix);
    }
    entry.smoke.instanceMatrix.needsUpdate = true;
  }

  // Two columns of soot, one behind each end of the wall. The less the city holds
  // the more it burns.
  function burn(entry, city, now, on) {
    const { siege } = city;
    entry.soot.visible = !!siege;
    if (!siege) return;
    const hurt = 0.7 + 0.5 * (1 - siege.left / Math.max(1, siege.max));
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      const t = on ? (now / 3400 + i / 12 + city.id * 0.17) % 1 : (i / 12) * 0.9 + 0.05;
      spot.position.set(side * 0.4 + t * t * 0.55 + Math.sin(t * 6 + i) * 0.04, 0.12 + t * 1.3, side * 0.3);
      spot.rotation.set(i, t * 2, 0);
      spot.scale.setScalar(hurt * (0.03 + 0.17 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.04))));
      spot.updateMatrix();
      entry.soot.setMatrixAt(i, spot.matrix);
    }
    entry.soot.instanceMatrix.needsUpdate = true;
  }

  // The Beacon sweeps the island after dark.
  function sweep(entry, now, on) {
    const lamp = lampOf(entry.plan);
    if (!lamp || !on || sky.uNight.value < 0.05) {
      if (entry.beam) entry.beam.visible = false;
      return;
    }
    if (!entry.beam) {
      entry.beam = new THREE.Mesh(beamGeometry, beamMaterial);
      entry.beam.renderOrder = 5;
      entry.group.add(entry.beam);
    }
    beamMaterial.opacity = sky.uNight.value * 0.8;
    entry.beam.visible = true;
    entry.beam.position.set(lamp.x, lamp.y, lamp.z);
    entry.beam.rotation.y = now / 1400;
  }

  return {
    entries,
    /** Changes with the shape of any city: the shadows are drawn again. */
    get version() { return version; },
    /** True while something is coming up. */
    get growing() { return growing; },
    // ctx: { cellAt, roadsAt(q, r): the sides a road leaves by, now, on, mode, scaleOf(id) }
    update(frame, ctx) {
      const seen = new Set();
      let made = false;
      let waiting = false;
      growing = false;
      for (const city of frame.cities) {
        seen.add(city.id);
        const roads = ctx.roadsAt(city.q, city.r);
        let entry = entries.get(city.id);
        const stamp = `${city.owner}|${city.pop}|${(city.buildings || []).join()}|${roads.join()}`;
        const at = cityAnchor(city.q, city.r, ctx.cellAt(city.q, city.r)?.terrain || 'plains');
        // One town is made in a frame, so four that grew on the same day are no hitch.
        if (entry && entry.stamp !== stamp && made && ctx.on) waiting = true;
        else if (!entry || entry.stamp !== stamp) {
          made = !!entry;
          const plan = townPlan(city, { roads });
          if (!entry) {
            entry = make(city, plan);
            version += 1;
          }
          entry.anchor = at;
          if (entry.plan.key !== plan.key) grow(entry, city, plan, ctx.now, ctx.on);
          entry.stamp = stamp;
          entry.model = { height: TALL[plan.side][plan.size], radius: plan.wall ? 0.9 : WIDE[plan.size] };
        }
        entry.anchor = at;
        entry.group.position.set(at.x, at.y, at.z);
        entry.group.scale.setScalar(ctx.on ? ctx.scaleOf(city.id) : 1);
        if (entry.old || entry.fresh) growing = settle(entry, ctx.now, ctx.on ? ctx.mode : 'off') || growing;
        blow(entry, city, ctx.now, ctx.on);
        burn(entry, city, ctx.now, ctx.on);
        sweep(entry, ctx.now, ctx.on);
      }
      for (const id of [...entries.keys()]) if (!seen.has(id)) remove(id);
      growing ||= waiting;
    },
    dispose() {
      for (const id of [...entries.keys()]) remove(id);
      for (const thing of [material, puffGeometry, smokeMaterial, sootMaterial, beamGeometry, beamMaterial]) thing.dispose();
    },
  };
}

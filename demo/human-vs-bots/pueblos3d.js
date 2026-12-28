// The cities on the 3D board: each one as its plan says (caserio.js), smoke over
// its hearths, soot while somebody besieges it, and how it grows. A new house or
// building comes up out of the ground in a cloud of dust; a village that becomes a
// town, or a town a city, gives way to the new one whole. Imported only by
// render3d.js.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { townPlan } from './caserio.js';
import { hearthsOf, lampOf, roofOf, townShape } from './caserio3d.js';
import { easeOutBack, timingFor } from './motion.js';
import { cityAnchor } from './scene-layout.js';
import { livingMaterial, sky } from './vida3d.js';
import { LAID, LAID_LIGHT } from './tinta3d.js';

// How tall each size reads, for its name and for the mouse: the mast goes on.
const WIDE = Object.freeze([0.62, 0.76, 0.86]);
const SINK_MS = 320;
const SMOKES = 6; // puffs over the hearths of a city
const SOOTS = 12; // and over its walls in a siege

/**
 * deps: { scene, dust(x, y, z, size), pulse(q, r, tone, size) }: how the board
 * raises dust and rings.
 */
export function createTownLayer({ scene, dust, pulse }) {
  const material = livingMaterial();
  const puffGeometry = new THREE.IcosahedronGeometry(1, 0);
  const smokeMaterial = new THREE.MeshLambertMaterial({ color: '#d9d4cc', transparent: true, opacity: 0.6, depthWrite: false, flatShading: true, ...LAID });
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
  const beamMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...LAID_LIGHT });
  const entries = new Map(); // city id -> entry
  // Towns out of sight, to put back as they were: they come and go with the paper.
  const stash = new Map(); // 'q,r|key' -> geometry
  let growing = false;
  let version = 0;

  function solidOf(geometry) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  // The smoke of every hearth is one mesh, and so is the soot of every siege.
  function puffs(count, look) {
    const mesh = new THREE.InstancedMesh(puffGeometry, look, count);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.userData.layer = 'cities';
    scene.add(mesh);
    return mesh;
  }
  const smoke = puffs(SMOKES * 24, smokeMaterial);
  const soot = puffs(SOOTS * 8, sootMaterial);

  function drop(mesh) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }

  function remove(id) {
    const entry = entries.get(id);
    if (!entry) return;
    scene.remove(entry.group);
    for (const mesh of [entry.old, entry.fresh]) if (mesh) drop(mesh);
    stash.set(entry.name, entry.town.geometry);
    if (stash.size > 24) {
      const [oldest, geometry] = stash.entries().next().value;
      geometry.dispose();
      stash.delete(oldest);
    }
    entries.delete(id);
  }

  function make(city, plan) {
    const group = new THREE.Group();
    group.userData.layer = 'cities';
    const name = `${city.q},${city.r}|${plan.key}`;
    const town = solidOf(stash.get(name) || townShape(plan));
    stash.delete(name);
    group.add(town);
    const entry = { name, group, town, old: null, fresh: null, plan, start: 0, anchor: null, model: { height: 0.5 } };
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
    entry.name = `${city.q},${city.r}|${plan.key}`;
    version += 1;
    if (entry.old) drop(entry.old);
    if (entry.fresh) drop(entry.fresh);
    entry.old = entry.fresh = null;
    const before = entry.town;
    // The same town and something more: only that is made, and joined to the rest.
    const same = was.size === plan.size && was.side === plan.side && was.roads === plan.roads && plan.houses.length >= was.houses.length && was.lots.every(lot => plan.lots.some(one => one.id === lot.id)) && !(was.wall && !plan.wall);
    const news = same ? newsOf(was, plan) : null;
    const more = same && (news.houses.length || news.lots.length || news.wall) ? townShape(news, { bare: true }) : null;
    // Where the one in the middle has gone up, all of it is made again.
    entry.town = solidOf(more && was.rise === plan.rise ? mergeGeometries([before.geometry, more]) : townShape(plan));
    entry.group.add(entry.town);
    const { x, y, z } = entry.anchor;
    if (!on) {
      more?.dispose();
      return drop(before);
    }
    entry.start = now;
    entry.old = before;
    if (was.size !== plan.size || was.side !== plan.side) {
      entry.whole = true;
      pulse(city.q, city.r, 'gold', 1.25);
      pulse(city.q, city.r, 'dust', 1.1);
      for (let i = 0; i < 14; i++) dust(x + Math.cos(i * 0.45) * (0.45 + (i % 3) * 0.14), y, z + Math.sin(i * 0.45) * (0.45 + (i % 3) * 0.14), 1.9);
      return undefined;
    }
    entry.whole = false;
    if (!more) { // somebody left, or a road came in
      drop(before);
      entry.old = null;
      return undefined;
    }
    entry.town.visible = false;
    entry.fresh = solidOf(more);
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
  function blow(entry, city, now) {
    if (city.siege || entry.plan.side !== 'human' || smoke.count + SMOKES > smoke.instanceMatrix.count) return;
    const hearths = hearthsOf(entry.plan);
    const { x, y, z } = entry.anchor;
    for (let i = 0; i < SMOKES; i++) {
      const from = hearths[i % hearths.length];
      const t = (now / 3000 + i / SMOKES + city.id * 0.13) % 1;
      spot.position.set(x + from.x + Math.sin(t * 5 + city.id + i) * 0.03 + t * 0.09, y + from.y + t * 0.5, z + from.z);
      spot.rotation.set(i, t * 2, 0);
      spot.scale.setScalar(0.018 + 0.05 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.03)));
      spot.updateMatrix();
      smoke.setMatrixAt(smoke.count, spot.matrix);
      smoke.count += 1;
    }
  }

  // Two columns of soot, one behind each end of the wall. The less the city holds
  // the more it burns.
  function burn(entry, city, now, on) {
    const { siege } = city;
    if (!siege || soot.count + SOOTS > soot.instanceMatrix.count) return;
    const hurt = 0.7 + 0.5 * (1 - siege.left / Math.max(1, siege.max));
    const { x, y, z } = entry.anchor;
    for (let i = 0; i < SOOTS; i++) {
      const side = i % 2 ? 1 : -1;
      const t = on ? (now / 3400 + i / SOOTS + city.id * 0.17) % 1 : (i / SOOTS) * 0.9 + 0.05;
      spot.position.set(x + side * 0.4 + t * t * 0.55 + Math.sin(t * 6 + i) * 0.04, y + 0.12 + t * 1.3, z + side * 0.3);
      spot.rotation.set(i, t * 2, 0);
      spot.scale.setScalar(hurt * (0.03 + 0.17 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.04))));
      spot.updateMatrix();
      soot.setMatrixAt(soot.count, spot.matrix);
      soot.count += 1;
    }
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
      smoke.count = soot.count = 0;
      for (const city of frame.cities) {
        seen.add(city.id);
        const roads = ctx.roadsAt(city.q, city.r);
        let entry = entries.get(city.id);
        const stamp = `${city.owner}|${city.pop}|${(city.buildings || []).join()}|${roads.join()}`;
        const at = cityAnchor(city.q, city.r, ctx.cellAt(city.q, city.r)?.terrain || 'plains');
        // One town is made in a frame, so four that grew on the same day are no hitch.
        if (made && ctx.on && entry?.stamp !== stamp) {
          waiting = true;
          if (!entry) continue;
        } else if (!entry || entry.stamp !== stamp) {
          made = true;
          const plan = townPlan(city, { roads });
          if (!entry) {
            entry = make(city, plan);
            version += 1;
          }
          entry.anchor = at;
          if (entry.plan.key !== plan.key) grow(entry, city, plan, ctx.now, ctx.on);
          entry.stamp = stamp;
          entry.model = { height: roofOf(plan), radius: plan.wall ? 0.9 : WIDE[plan.size] };
        }
        entry.anchor = at;
        entry.group.position.set(at.x, at.y, at.z);
        entry.group.scale.setScalar(ctx.on ? ctx.scaleOf(city.id) : 1);
        if (entry.old || entry.fresh) growing = settle(entry, ctx.now, ctx.on ? ctx.mode : 'off') || growing;
        if (ctx.on && (!ctx.onScreen || ctx.onScreen(at.x, at.z))) blow(entry, city, ctx.now);
        burn(entry, city, ctx.now, ctx.on);
        sweep(entry, ctx.now, ctx.on);
      }
      for (const id of [...entries.keys()]) if (!seen.has(id)) remove(id);
      growing ||= waiting;
      for (const mesh of [smoke, soot]) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = mesh.count > 0;
      }
    },
    dispose() {
      for (const id of [...entries.keys()]) remove(id);
      for (const geometry of stash.values()) geometry.dispose();
      for (const mesh of [smoke, soot]) {
        scene.remove(mesh);
        mesh.dispose();
      }
      for (const thing of [material, puffGeometry, smokeMaterial, sootMaterial, beamGeometry, beamMaterial]) thing.dispose();
    },
  };
}

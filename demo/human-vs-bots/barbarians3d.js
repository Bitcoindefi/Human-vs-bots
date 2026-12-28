// Raider camps and resource markers in the 3D view (M8). Original low-poly
// shapes built from three.js primitives with vertex colours, like the rest
// of the board. Never applies game rules: it draws frame.camps (the camps
// the viewer knows, remembered ones faded) and frame.resources (resources on
// hexes the viewer has seen). Imported only by render3d.js.
//
// A camp is a palisade ring open toward the camera, two hide tents, a rust
// banner and a campfire whose flame flickers and whose smoke rises while
// motion is on. A resource is a small dark plinth rimmed in its colour at
// a front corner of the hex, with a glyph on it: iron ingots, a
// horseshoe, a slowly turning gem, spice sacks.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VIEW_SLOPE } from './camera3d.js';
import { markerSpot } from './scene-layout.js';
import { LAID, LAID_LIGHT } from './tinta3d.js';

const SEEN_DIM = 0.55;
const R90 = Math.PI / 2;
const FIRE_AT = { x: -0.36, z: 0.2 };
// How tall and wide a resource marker is drawn.
export const MARKER_BOX = { tall: 0.28, wide: 0.4 };
// Markers read at the fitted zoom: the parts below are drawn this much larger.
const MARKER_SCALE = 1.55;

function part(geometry, color, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  ));
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = c.r;
    colors[i + 1] = c.g;
    colors[i + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function merged(parts) {
  const g = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// The camp without its fire's flame: palisade, tents, banner, fire pit.
function campGeometry() {
  const parts = [];
  // A ring of sharpened stakes, open toward +z (the camera) for a gate.
  const STAKES = 16;
  for (let i = 0; i < STAKES; i++) {
    const a = (i / STAKES) * Math.PI * 2;
    const gate = Math.abs(Math.atan2(Math.sin(a - R90), Math.cos(a - R90))) < 0.42;
    if (gate) continue;
    const x = Math.cos(a) * 0.62;
    const z = Math.sin(a) * 0.62;
    const h = 0.27 + ((i * 7) % 5) * 0.02;
    const wood = i % 2 ? '#7a5232' : '#684427';
    parts.push(part(new THREE.CylinderGeometry(0.034, 0.038, h, 5), wood, { x, y: h / 2, z }));
    parts.push(part(new THREE.ConeGeometry(0.034, 0.07, 5), '#8d6640', { x, y: h + 0.035, z }));
  }
  // Two lashings run round the stakes.
  parts.push(part(new THREE.TorusGeometry(0.62, 0.008, 3, 40, Math.PI * 2 - 0.9), '#3b2a1c', { y: 0.08, rx: R90, rz: R90 + 0.45 }));
  parts.push(part(new THREE.TorusGeometry(0.62, 0.008, 3, 40, Math.PI * 2 - 0.9), '#3b2a1c', { y: 0.17, rx: R90, rz: R90 + 0.45 }));
  // Hide tents at the back, door flaps toward the gate.
  parts.push(part(new THREE.ConeGeometry(0.22, 0.4, 6), '#d2ad72', { x: -0.17, y: 0.2, z: -0.27, ry: 0.3 }));
  parts.push(part(new THREE.BoxGeometry(0.09, 0.15, 0.012), '#3a2717', { x: -0.14, y: 0.075, z: -0.1, ry: 0.3, rx: -0.45 }));
  parts.push(part(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 4), '#3a2717', { x: -0.17, y: 0.4, z: -0.27 }));
  parts.push(part(new THREE.ConeGeometry(0.17, 0.3, 6), '#bf9156', { x: 0.24, y: 0.15, z: -0.2, ry: -0.4 }));
  parts.push(part(new THREE.BoxGeometry(0.07, 0.11, 0.012), '#3a2717', { x: 0.2, y: 0.055, z: -0.07, ry: -0.4, rx: -0.45 }));
  // The banner: a pole and a rust cloth with a dark band.
  parts.push(part(new THREE.CylinderGeometry(0.016, 0.018, 0.82, 5), '#3b2a1c', { x: 0.4, y: 0.41, z: -0.34 }));
  parts.push(part(new THREE.BoxGeometry(0.26, 0.17, 0.014), '#c2410c', { x: 0.53, y: 0.71, z: -0.34 }));
  parts.push(part(new THREE.BoxGeometry(0.26, 0.032, 0.016), '#4a1a08', { x: 0.53, y: 0.71, z: -0.34 }));
  parts.push(part(new THREE.ConeGeometry(0.024, 0.06, 4), '#e7dcc0', { x: 0.4, y: 0.85, z: -0.34 }));
  // The fire pit: a ring of stones and two crossed logs.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    parts.push(part(new THREE.DodecahedronGeometry(0.03, 0), i % 2 ? '#77736c' : '#5f5b55', { x: FIRE_AT.x + Math.cos(a) * 0.085, y: 0.018, z: FIRE_AT.z + Math.sin(a) * 0.085, sy: 0.7 }));
  }
  parts.push(part(new THREE.CylinderGeometry(0.016, 0.016, 0.15, 5), '#4a3020', { x: FIRE_AT.x, y: 0.03, z: FIRE_AT.z, rz: R90, ry: 0.6 }));
  parts.push(part(new THREE.CylinderGeometry(0.016, 0.016, 0.15, 5), '#3f281a', { x: FIRE_AT.x, y: 0.045, z: FIRE_AT.z, rz: R90, ry: -0.7 }));
  // Scorched ground in the middle.
  parts.push(part(new THREE.CylinderGeometry(0.44, 0.44, 0.008, 18), '#4a4036', { y: 0.004 }));
  return merged(parts);
}

function flameGeometry() {
  return merged([
    part(new THREE.ConeGeometry(0.055, 0.17, 6), '#f97316', { y: 0.085 }),
    part(new THREE.ConeGeometry(0.03, 0.11, 5), '#fde68a', { y: 0.06, z: 0.008 }),
  ]);
}

const RESOURCE_BUILDERS = {
  base: color => merged([
    part(new THREE.CylinderGeometry(0.115, 0.125, 0.035, 6), '#1c2029', { y: 0.0175, ry: Math.PI / 6 }),
    part(new THREE.CylinderGeometry(0.128, 0.128, 0.014, 6), color, { y: 0.03, ry: Math.PI / 6 }),
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.016, 6), '#262b36', { y: 0.034, ry: Math.PI / 6 }),
  ]),
  iron: () => merged([
    part(new THREE.CylinderGeometry(0.035, 0.05, 0.035, 4), '#b7c0c7', { x: -0.03, y: 0.06, ry: Math.PI / 4, sz: 0.6 }),
    part(new THREE.CylinderGeometry(0.035, 0.05, 0.035, 4), '#9aa3ab', { x: 0.035, y: 0.06, ry: Math.PI / 4, sz: 0.6 }),
    part(new THREE.CylinderGeometry(0.035, 0.05, 0.035, 4), '#d4dbe0', { x: 0.003, y: 0.095, ry: Math.PI / 4, sz: 0.6 }),
  ]),
  horses: () => merged([
    part(new THREE.TorusGeometry(0.05, 0.016, 5, 12, Math.PI * 1.35), '#c58b4a', { y: 0.1, rz: -R90 - Math.PI * 0.675 + Math.PI, ry: 0.5 }),
    part(new THREE.SphereGeometry(0.012, 5, 3), '#e8d7b0', { x: -0.03, y: 0.075, z: 0.008 }),
    part(new THREE.SphereGeometry(0.012, 5, 3), '#e8d7b0', { x: 0.03, y: 0.075, z: -0.008 }),
  ]),
  gems: () => merged([
    part(new THREE.OctahedronGeometry(0.06, 0), '#c084fc', { y: 0, sy: 1.25 }),
  ]),
  spices: () => merged([
    part(new THREE.SphereGeometry(0.045, 7, 5), '#d9822b', { x: -0.025, y: 0.075, sy: 0.85 }),
    part(new THREE.ConeGeometry(0.02, 0.035, 5), '#8a4a14', { x: -0.025, y: 0.125 }),
    part(new THREE.SphereGeometry(0.038, 7, 5), '#b8461a', { x: 0.04, y: 0.07, z: 0.02, sy: 0.85 }),
    part(new THREE.ConeGeometry(0.017, 0.03, 5), '#6e2c0c', { x: 0.04, y: 0.112, z: 0.02 }),
  ]),
};

const RESOURCE_COLORS = { iron: '#b7c0c7', horses: '#c58b4a', gems: '#c084fc', spices: '#f59e0b' };
const GEM_LIFT = 0.12;

export function createBarbarianLayer({ scene }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const dimMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: new THREE.Color(SEEN_DIM, SEEN_DIM, SEEN_DIM) });
  const flameMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, ...LAID });
  const glowMaterial = new THREE.MeshBasicMaterial({ color: '#ff9a3c', transparent: true, opacity: 0.32, depthWrite: false, ...LAID_LIGHT });
  const smokeMaterial = new THREE.MeshLambertMaterial({ color: '#4d4844', transparent: true, opacity: 0.45, depthWrite: false, flatShading: true, ...LAID });
  const geometries = {
    camp: campGeometry(),
    flame: flameGeometry(),
    glow: new THREE.CircleGeometry(0.24, 18).rotateX(-R90),
    smoke: new THREE.IcosahedronGeometry(1, 0),
  };
  const resourceGeometries = new Map();
  const camps = new Map(); // id -> entry
  let resourceMeshes = [];
  let gemMesh = null;
  let glyphCount = 0;
  let markers = []; // where each resource stands: { x, y, z }
  let campSignature = null;
  let resourceSignature = null;
  const tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(MARKER_SCALE, MARKER_SCALE, MARKER_SCALE), c: new THREE.Color(), up: new THREE.Vector3(0, 1, 0) };

  function resourceGeometry(id) {
    if (!resourceGeometries.has(id)) {
      const make = id.startsWith('base:') ? () => RESOURCE_BUILDERS.base(id.slice(5)) : RESOURCE_BUILDERS[id];
      resourceGeometries.set(id, make());
    }
    return resourceGeometries.get(id);
  }

  function removeCamp(id) {
    const entry = camps.get(id);
    if (!entry) return;
    scene.remove(entry.group);
    camps.delete(id);
  }

  function makeCamp(remembered) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(geometries.camp, remembered ? dimMaterial : material);
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    const entry = { group, remembered, flame: null, glow: null, smoke: [] };
    if (!remembered) {
      const flame = new THREE.Mesh(geometries.flame, flameMaterial);
      flame.position.set(FIRE_AT.x, 0.04, FIRE_AT.z);
      flame.renderOrder = 4;
      group.add(flame);
      const glow = new THREE.Mesh(geometries.glow, glowMaterial);
      glow.position.set(FIRE_AT.x, 0.012, FIRE_AT.z);
      glow.renderOrder = 3;
      group.add(glow);
      entry.flame = flame;
      entry.glow = glow;
      entry.smoke = [0, 1, 2].map(k => {
        const puff = new THREE.Mesh(geometries.smoke, smokeMaterial);
        puff.visible = false;
        puff.userData.phase = k / 3;
        group.add(puff);
        return puff;
      });
    }
    scene.add(group);
    return entry;
  }

  function updateCamps(frame, ctx) {
    const list = frame.camps || [];
    const next = `${frame.mapVersion}|${frame.campsSignature || ''}`;
    if (next === campSignature) return;
    campSignature = next;
    const seen = new Set();
    for (const camp of list) {
      const cell = ctx.cellAt(camp.q, camp.r);
      if (!cell) continue;
      seen.add(camp.id);
      let entry = camps.get(camp.id);
      if (entry && entry.remembered !== !!camp.remembered) {
        removeCamp(camp.id);
        entry = null;
      }
      if (!entry) {
        entry = makeCamp(!!camp.remembered);
        entry.group.userData.layer = 'camps';
        camps.set(camp.id, entry);
      }
      entry.group.position.set(cell.x, cell.top, cell.z);
      entry.group.rotation.y = 0;
      entry.q = camp.q;
      entry.r = camp.r;
      entry.hpPct = camp.hpPct;
    }
    for (const id of [...camps.keys()]) if (!seen.has(id)) removeCamp(id);
  }

  function clearResources() {
    for (const mesh of resourceMeshes) {
      scene.remove(mesh);
      mesh.dispose();
    }
    resourceMeshes = [];
    markers = [];
    gemMesh = null;
    glyphCount = 0;
  }

  function addInstanced(id, items, { castShadow = true } = {}) {
    const mesh = new THREE.InstancedMesh(resourceGeometry(id), material, items.length);
    items.forEach((item, i) => {
      tmp.q.setFromAxisAngle(tmp.up, item.yaw || 0);
      tmp.m.compose(tmp.p.set(item.x, item.y, item.z), tmp.q, tmp.s);
      mesh.setMatrixAt(i, tmp.m);
      tmp.c.setRGB(item.dim ? SEEN_DIM : 1, item.dim ? SEEN_DIM : 1, item.dim ? SEEN_DIM : 1);
      mesh.setColorAt(i, tmp.c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.userData.items = items;
    mesh.userData.layer = 'resources';
    mesh.computeBoundingSphere();
    scene.add(mesh);
    resourceMeshes.push(mesh);
    return mesh;
  }

  function updateResources(frame, ctx) {
    const next = `${frame.mapVersion}|${frame.resourcesSignature || ''}|${frame.fogSignature || ''}|${frame.worksSignature || ''}|${frame.cities.length}`;
    if (next === resourceSignature) return;
    resourceSignature = next;
    clearResources();
    const bases = new Map();
    const glyphs = new Map();
    for (const item of frame.resources || []) {
      const cell = ctx.cellAt(item.q, item.r);
      if (!cell || !RESOURCE_BUILDERS[item.resource]) continue;
      const status = ctx.statusOf(frame, item.q, item.r);
      if (status === 'unknown') continue;
      const dim = status === 'seen';
      const { x, y, z } = markerSpot(cell, ctx.heightAt, VIEW_SLOPE);
      markers.push({ x, y, z });
      const baseId = `base:${RESOURCE_COLORS[item.resource]}`;
      if (!bases.has(baseId)) bases.set(baseId, []);
      bases.get(baseId).push({ x, y, z, dim });
      if (!glyphs.has(item.resource)) glyphs.set(item.resource, []);
      const lift = item.resource === 'gems' ? GEM_LIFT * MARKER_SCALE : 0;
      glyphs.get(item.resource).push({ x, y: y + lift, z, dim, yaw: ((item.q * 7 + item.r * 13) % 6) * 0.5, phase: (item.q * 0.37 + item.r * 0.61) % 1 });
    }
    for (const [id, items] of bases) addInstanced(id, items, { castShadow: false });
    for (const [id, items] of glyphs) {
      glyphCount += items.length;
      const mesh = addInstanced(id, items);
      if (id === 'gems') gemMesh = mesh;
    }
  }

  return {
    // ctx: { cellAt, heightAt, statusOf, now, on }
    update(frame, layout, ctx) {
      if (!layout) return;
      updateCamps(frame, ctx);
      updateResources(frame, ctx);
    },
    // Per frame: the fire flickers, smoke rises, gems turn (motion on).
    // Returns true while there is something alive to animate.
    tick(now, on) {
      let alive = false;
      for (const [id, entry] of camps) {
        if (!entry.flame) continue;
        alive = true;
        const f = on ? 0.85 + 0.2 * Math.sin(now / 90 + id) + 0.1 * Math.sin(now / 37 + id * 2) : 1;
        entry.flame.scale.set(1 + (f - 1) * 0.4, f, 1 + (f - 1) * 0.4);
        entry.flame.rotation.y = on ? now / 600 : 0;
        entry.glow.material.opacity = on ? 0.26 + 0.1 * Math.sin(now / 120 + id) : 0.3;
        for (const puff of entry.smoke) {
          puff.visible = on;
          if (!on) continue;
          const t = ((now / 2400) + puff.userData.phase + id * 0.17) % 1;
          puff.position.set(FIRE_AT.x + Math.sin(t * 4 + id) * 0.035 + t * 0.06, 0.2 + t * 0.6, FIRE_AT.z - t * 0.05);
          puff.scale.setScalar(0.03 + 0.06 * Math.sin(Math.PI * t));
        }
      }
      if (gemMesh && on) {
        const items = gemMesh.userData.items;
        items.forEach((item, i) => {
          tmp.q.setFromAxisAngle(tmp.up, now / 900 + item.phase * 6.28);
          tmp.m.compose(tmp.p.set(item.x, item.y + 0.02 * Math.sin(now / 500 + item.phase * 6.28), item.z), tmp.q, tmp.s);
          gemMesh.setMatrixAt(i, tmp.m);
        });
        gemMesh.instanceMatrix.needsUpdate = true;
        alive = true;
      }
      return alive;
    },
    // Camps on the board, for labels: [{ id, q, r, hpPct, remembered, at }].
    camps() {
      return [...camps.entries()].map(([id, e]) => ({ id, q: e.q, r: e.r, hpPct: e.hpPct, remembered: e.remembered, at: e.group.position }));
    },
    // The resource markers on the board: { x, y, z } each.
    markers: () => markers,
    info() {
      return { camps: camps.size, fires: [...camps.values()].filter(e => e.flame).length, resources: glyphCount };
    },
    dispose() {
      for (const id of [...camps.keys()]) removeCamp(id);
      clearResources();
      for (const g of Object.values(geometries)) g.dispose();
      for (const g of resourceGeometries.values()) g.dispose();
      resourceGeometries.clear();
      for (const m of [material, dimMaterial, flameMaterial, glowMaterial, smokeMaterial]) m.dispose();
      campSignature = null;
      resourceSignature = null;
    },
  };
}

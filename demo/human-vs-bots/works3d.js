// Roads, farms, mines, watchtowers, fences and work sites in the 3D view (M6). Procedural
// low-poly parts drawn as instanced meshes, one mesh per part, rebuilt only
// when what the viewer knows of the land changes. Never applies game rules:
// it draws frame.works (the viewer's knowledge) and the jobs of the units it
// sees. Imported only by render3d.js.
//
// Every part instance remembers where it sits, so a new road, farm or mine
// can grow in (motion.buildGrow) and the wind wheels and pit wheels can turn
// without rebuilding anything.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { cellHash, cellPosition3d, HEX_INRADIUS, SIDE_COLORS } from './scene-layout.js';
import { buildGrow } from './motion.js';
import { HEX_DIRS } from './hex.js';
import { roadLinks } from './terrain-work.js';

const EDGE = HEX_INRADIUS;
// Pieces of road from the middle of a hex to its side, laid on the ground.
const ROAD_STEPS = 6;
const DEG = Math.PI / 180;
const SEEN_DIM = 0.55;

const COLORS = {
  earthDark: '#5e4128',
  earth: '#c49a62',
  stone: '#99917f',
  stone2: '#7f786b',
  wood: '#a8743a',
  barn: '#8f4f28',
  cropGold: '#d8b24a',
  cropGreen: '#7fb24a',
  cropPale: '#e6d38a',
  soilLight: '#9a7048',
  hay: '#e2c463',
  rock: '#756c60',
  rock2: '#625a50',
  tunnel: '#151010',
  iron: '#43464d',
  ore: '#e0b23c',
  ore2: '#b3ada3',
  cart: '#5b4636',
  soil: '#7a5534',
  blade: '#efe6d2',
  plank: '#c79a5e',
  plank2: '#b0834c',
};

function flat(list) {
  const parts = list.map(g => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.deleteAttribute('uv');
    return n;
  });
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

function box(w, h, d, x = 0, y = 0, z = 0) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

// A segment of road: 1 long toward +z from the origin, 1 wide, 1 high.
function segmentGeometry() {
  return flat([box(1, 1, 1, 0, 0.5, 0.5)]);
}

// Farm fields lie flat on the tile. A soil base fills a hexagon inset in
// the tile; on it the hex splits into its three rhombi (centre and three
// corners each), and each rhombus carries FIELD_STRIPS parallel crop strips.
// The rhombi turn by 120 degrees, so the strips run three ways like a
// patchwork. Points are (x, z) on the tile top; slabMesh extrudes them up.
const FIELD_R = 0.84;
const FIELD_STRIPS = 4;
const FIELD_BASE_H = 0.012;
const FIELD_STRIP_H = 0.018;

function hexCorner(k, radius) {
  const a = (30 + 60 * k) * DEG;
  return { x: Math.cos(a) * radius, z: Math.sin(a) * radius };
}

// A flat slab over the polygon pts [{x, z}], from y = 0 to y = height.
function slabGeometry(pts, height) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i].x, pts[i].z);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  // Shape y becomes +z and the extrusion runs down; lift it back to y >= 0.
  g.rotateX(Math.PI / 2);
  g.translate(0, height, 0);
  return flat([g]);
}

function fieldBaseGeometry() {
  return slabGeometry([0, 1, 2, 3, 4, 5].map(k => hexCorner(k, FIELD_R)), FIELD_BASE_H);
}

// Strip i of the first rhombus (centre, corner 0, corner 1, corner 2):
// points s * u + t * v with u toward corner 0 and v toward corner 2.
function fieldStripGeometry(i) {
  const u = hexCorner(0, FIELD_R);
  const v = hexCorner(2, FIELD_R);
  const at = (s, t) => ({ x: s * u.x + t * v.x, z: s * u.z + t * v.z });
  const gap = 0.035;
  const margin = 0.05;
  const t0 = i / FIELD_STRIPS + (i === 0 ? margin : gap / 2);
  const t1 = (i + 1) / FIELD_STRIPS - (i === FIELD_STRIPS - 1 ? 0.02 : gap / 2);
  return slabGeometry([at(margin, t0), at(0.98, t0), at(0.98, t1), at(margin, t1)], FIELD_STRIP_H);
}

function roofGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.15, 0);
  shape.lineTo(0.15, 0);
  shape.lineTo(0, 0.11);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });
  g.translate(0, 0, -0.11);
  return flat([g]);
}

function bladesGeometry() {
  return flat([
    box(0.026, 0.22, 0.008),
    box(0.22, 0.026, 0.008),
    new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8).rotateX(Math.PI / 2),
  ]);
}

function pitWheelGeometry() {
  return flat([
    new THREE.TorusGeometry(0.068, 0.012, 4, 14),
    box(0.012, 0.13, 0.01),
    box(0.13, 0.012, 0.01),
  ]);
}

// Part id -> { geometry builder, default colour }.
const PARTS = {
  road: () => segmentGeometry(),
  rail: () => segmentGeometry(),
  hub: () => flat([new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0)]),
  stone: () => flat([new THREE.DodecahedronGeometry(0.5, 0)]),
  field: () => fieldBaseGeometry(),
  strip0: () => fieldStripGeometry(0),
  strip1: () => fieldStripGeometry(1),
  strip2: () => fieldStripGeometry(2),
  strip3: () => fieldStripGeometry(3),
  barn: () => flat([box(0.26, 0.15, 0.2, 0, 0.075, 0), box(0.07, 0.09, 0.012, 0, 0.045, 0.104)]),
  roof: () => roofGeometry(),
  pole: () => flat([new THREE.CylinderGeometry(0.011, 0.016, 1, 6).translate(0, 0.5, 0)]),
  blades: () => bladesGeometry(),
  hay: () => flat([new THREE.CylinderGeometry(0.05, 0.065, 0.07, 8).translate(0, 0.035, 0), new THREE.ConeGeometry(0.052, 0.05, 8).translate(0, 0.095, 0)]),
  cone: () => flat([new THREE.ConeGeometry(0.5, 1, 6).translate(0, 0.5, 0)]),
  post: () => flat([box(1, 1, 1, 0, 0.5, 0)]),
  tunnel: () => flat([box(0.15, 0.17, 0.04, 0, 0.085, 0), new THREE.CylinderGeometry(0.075, 0.075, 0.04, 10, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.17, 0)]),
  wheel: () => pitWheelGeometry(),
  cart: () => flat([box(0.15, 0.07, 0.1, 0, 0.06, 0), box(0.02, 0.04, 0.12, -0.05, 0.02, 0), box(0.02, 0.04, 0.12, 0.05, 0.02, 0)]),
  lump: () => flat([new THREE.DodecahedronGeometry(0.5, 0)]),
  mound: () => flat([new THREE.SphereGeometry(0.5, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)]),
  flag: () => flat([box(1, 1, 1)]),
};

// A direction in the hex plane, given in degrees (2D frame, y down = +z).
function polar(deg, radius) {
  const a = deg * DEG;
  return { x: Math.cos(a) * radius, z: Math.sin(a) * radius };
}

// three.js yaw that turns local +z toward the direction (x, z).
function yawToward(x, z) {
  return Math.atan2(x, z);
}

// Rotates a local (x, z) by a yaw (the same rotation the part gets).
function turn(x, z, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

export function createWorksLayer({ scene, dress = m => m }) {
  const geometries = new Map();
  const material = dress(new THREE.MeshLambertMaterial({ flatShading: true }));
  let meshes = [];
  let signature = null;
  let counts = { roads: 0, farms: 0, mines: 0, sites: 0 };
  const growing = new Map(); // site key -> start time
  let motionMode = 'off';
  const tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), p: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color() };

  function geometry(id) {
    if (!geometries.has(id)) geometries.set(id, PARTS[id]());
    return geometries.get(id);
  }

  function clear() {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.dispose();
    }
    meshes = [];
  }

  // ---- Placements ---------------------------------------------------------

  function roadParts(out, cell, ctx) {
    const { q, r, x, z, top } = cell;
    const site = `w${q},${r}`;
    const dim = ctx.dim;
    const links = [];
    const hasRoad = (a, b) => (ctx.works.get(`${a},${b}`) || '').includes('r');
    for (const i of roadLinks(q, r, hasRoad, (a, b) => ctx.cityKeys.has(`${a},${b}`))) {
      const [dq, dr] = HEX_DIRS[i];
      const n = ctx.cellAt(q + dq, r + dr);
      if (!n) continue;
      const p = cellPosition3d(q + dq, r + dr);
      const len = Math.hypot(p.x - x, p.z - z);
      links.push({ dx: (p.x - x) / len, dz: (p.z - z) / len });
    }
    // A lone piece of road that is only remembered leads nowhere: the city or
    // the road it belonged to is out of sight. In a city there are streets already.
    if (!links.length && (dim || ctx.cityKeys.has(`${q},${r}`))) return;
    if (!links.length) {
      const a = cellHash(q, r, 91) * Math.PI;
      links.push({ dx: Math.cos(a), dz: Math.sin(a), stub: 0.36 });
      links.push({ dx: -Math.cos(a), dz: -Math.sin(a), stub: 0.36 });
    }
    const city = ctx.cityKeys.has(`${q},${r}`);
    const segment = (yaw, from, len, y, pitch, w, h, color) => {
      out.push({ part: 'road', site, cx: x, cy: top, cz: z, dx: Math.sin(yaw) * from, dy: y, dz: Math.cos(yaw) * from, yaw, pitch, sx: w, sy: h, sz: len, color, dim, grow: 'len' });
    };
    for (const link of links) {
      const yaw = yawToward(link.dx, link.dz);
      const len = link.stub || EDGE;
      const rise = d => ctx.heightAt(x + link.dx * d, z + link.dz * d) - top;
      for (let i = 0; i < ROAD_STEPS; i++) {
        const from = (len * i) / ROAD_STEPS;
        const run = len / ROAD_STEPS;
        const low = rise(from);
        const climb = rise(from + run) - low;
        // A touch longer than the way it covers, so the pieces overlap.
        const reach = Math.hypot(run, climb) + 0.012;
        const pitch = -Math.atan2(climb, run);
        segment(yaw, from, reach, low + 0.004, pitch, 0.3, 0.026, COLORS.earthDark);
        segment(yaw, from, reach, low + 0.012, pitch, 0.2, 0.026, COLORS.earth);
      }
      if (city) continue;
      // Kerb stones along both sides.
      for (const t of [0.34, 0.56, 0.76]) {
        if (t * EDGE > len) continue;
        for (const side of [-1, 1]) {
          const lateral = turn(side * 0.17, t * EDGE, yaw);
          const s = 0.035 + cellHash(q, r, 92 + Math.round(t * 10) + side) * 0.02;
          out.push({ part: 'stone', site, cx: x, cy: top, cz: z, dx: lateral.x, dy: rise(t * EDGE) + 0.012, dz: lateral.z, yaw: t * 7 + side, pitch: 0, sx: s * 1.3, sy: s, sz: s, color: side > 0 ? COLORS.stone : COLORS.stone2, dim, grow: 'all' });
        }
      }
    }
    if (!city) {
      out.push({ part: 'hub', site, cx: x, cy: top, cz: z, dx: 0, dy: 0.004, dz: 0, yaw: 0, pitch: 0, sx: 0.3, sy: 0.026, sz: 0.3, color: COLORS.earthDark, dim, grow: 'all' });
      out.push({ part: 'hub', site, cx: x, cy: top, cz: z, dx: 0, dy: 0.012, dz: 0, yaw: 0, pitch: 0, sx: 0.2, sy: 0.026, sz: 0.2, color: COLORS.earth, dim, grow: 'all' });
    }
  }

  // Places a part in a frame turned by `frameYaw` about the hex centre.
  function local(out, base, frameYaw, lx, lz, extra) {
    const p = turn(lx, lz, frameYaw);
    out.push({ ...base, dx: p.x, dz: p.z, yaw: frameYaw + (extra.yaw || 0), pitch: 0, roll: 0, ...extra });
  }

  function farmParts(out, cell, ctx, owner) {
    const { q, r, x, z, top } = cell;
    const site = `w${q},${r}`;
    const base = { site, cx: x, cy: top, cz: z, dim: ctx.dim, grow: 'all' };
    // The barn keeps out of a river that crosses the fields.
    const first = Math.floor(cellHash(q, r, 93) * 6);
    const dry = k => { const at = polar(30 + 60 * k, 0.56); return ctx.riverAt(x + at.x, z + at.z) > 0.3; };
    const k0 = [0, 1, 2, 3, 4, 5].map(i => (first + i) % 6).find(dry) ?? first;
    // Flat fields: a soil base, then three rhombi of crop strips. A yaw of
    // -a turns the layout by +a degrees around the hex centre.
    out.push({ ...base, part: 'field', dx: 0, dy: 0.004, dz: 0, yaw: 0, pitch: 0, sx: 1, sy: 1, sz: 1, color: COLORS.soil });
    const crops = [COLORS.cropGold, COLORS.cropGreen, COLORS.cropPale, COLORS.cropGreen, COLORS.cropGold, COLORS.soilLight];
    for (let j = 0; j < 3; j++) {
      const yaw = -(60 * k0 + 120 * j) * DEG;
      for (let i = 0; i < FIELD_STRIPS; i++) {
        const color = crops[(i + 2 * j + k0) % crops.length];
        out.push({ ...base, part: `strip${i}`, dx: 0, dy: 0.012, dz: 0, yaw, pitch: 0, sx: 1, sy: 1, sz: 1, color });
      }
    }
    // Barn with a roof in the owner's colour, and a wind wheel beside it.
    const barnDeg = 30 + 60 * k0;
    const at = polar(barnDeg, 0.56);
    const face = yawToward(-at.x, -at.z);
    const roof = owner === 'bot' ? SIDE_COLORS.bot : owner === 'human' ? SIDE_COLORS.human : '#8c8c8c';
    out.push({ ...base, part: 'barn', dx: at.x, dy: 0, dz: at.z, yaw: face, pitch: 0, sx: 1, sy: 1, sz: 1, color: COLORS.barn });
    out.push({ ...base, part: 'roof', dx: at.x, dy: 0.15, dz: at.z, yaw: face, pitch: 0, sx: 1, sy: 1, sz: 1, color: roof });
    const pole = turn(0.18, 0.02, face);
    out.push({ ...base, part: 'pole', dx: at.x + pole.x, dy: 0, dz: at.z + pole.z, yaw: face, pitch: 0, sx: 1, sy: 0.34, sz: 1, color: COLORS.wood });
    const hub = turn(0.18, 0.04, face);
    out.push({ ...base, part: 'blades', dx: at.x + hub.x, dy: 0.34, dz: at.z + hub.z, yaw: face, pitch: 0, sx: 1, sy: 1, sz: 1, color: COLORS.blade, spin: 0.0016 + cellHash(q, r, 94) * 0.0008 });
    const hay = polar(30 + 60 * ((k0 + 5) % 6), 0.6);
    out.push({ ...base, part: 'hay', dx: hay.x, dy: 0, dz: hay.z, yaw: 0, pitch: 0, sx: 1, sy: 1, sz: 1, color: COLORS.hay });
  }

  function mineParts(out, cell, ctx) {
    const { q, r, x, z, top } = cell;
    const site = `w${q},${r}`;
    const base = { site, cx: x, cy: top, cz: z, dim: ctx.dim, grow: 'all' };
    const backs = [210, 270, 330];
    const back = backs[Math.floor(cellHash(q, r, 95) * backs.length)];
    // The rock the shaft goes into.
    const m1 = polar(back, 0.58);
    out.push({ ...base, part: 'cone', dx: m1.x, dy: 0, dz: m1.z, yaw: 0.3, pitch: 0, sx: 0.5, sy: 0.52, sz: 0.5, color: COLORS.rock });
    const m2 = polar(back + 34, 0.6);
    out.push({ ...base, part: 'cone', dx: m2.x, dy: 0, dz: m2.z, yaw: 1.1, pitch: 0, sx: 0.32, sy: 0.32, sz: 0.32, color: COLORS.rock2 });
    // Timber portal facing the hex centre.
    const p = polar(back, 0.34);
    const face = yawToward(-p.x, -p.z);
    local(out, { ...base, part: 'tunnel', color: COLORS.tunnel, sx: 1, sy: 1, sz: 1 }, face, 0, -0.03, { dx0: p.x, dz0: p.z });
    for (const lx of [-0.095, 0.095]) local(out, { ...base, part: 'post', color: COLORS.wood, sx: 0.035, sy: 0.22, sz: 0.04 }, face, lx, 0, { dx0: p.x, dz0: p.z });
    local(out, { ...base, part: 'post', color: COLORS.wood, sx: 0.25, sy: 0.035, sz: 0.05 }, face, 0, 0, { dx0: p.x, dz0: p.z, dy: 0.215 });
    // Headframe with a turning pit wheel.
    const h = polar(back + 62, 0.56);
    const hface = yawToward(-h.x, -h.z);
    for (const lx of [-0.06, 0.06]) local(out, { ...base, part: 'post', color: COLORS.iron, sx: 0.022, sy: 0.4, sz: 0.022 }, hface, lx, 0, { dx0: h.x, dz0: h.z, roll: lx > 0 ? 0.12 : -0.12 });
    local(out, { ...base, part: 'post', color: COLORS.iron, sx: 0.15, sy: 0.02, sz: 0.022 }, hface, 0, 0, { dx0: h.x, dz0: h.z, dy: 0.26 });
    local(out, { ...base, part: 'wheel', color: COLORS.wood, sx: 1, sy: 1, sz: 1 }, hface, 0, 0.02, { dx0: h.x, dz0: h.z, dy: 0.39, spin: 0.0022 });
    // An ore cart.
    const c = polar(back - 62, 0.55);
    const cface = yawToward(-c.x, -c.z);
    local(out, { ...base, part: 'cart', color: COLORS.cart, sx: 1, sy: 1, sz: 1 }, cface, 0, 0, { dx0: c.x, dz0: c.z });
    [[-0.035, 0.0, COLORS.ore], [0.03, 0.02, COLORS.ore2], [0.0, -0.025, COLORS.ore]].forEach(([lx, lz, color], i) => {
      local(out, { ...base, part: 'lump', color, sx: 0.06, sy: 0.05, sz: 0.06 }, cface, lx, lz, { dx0: c.x, dz0: c.z, dy: 0.1 + i * 0.008 });
    });
  }

  // Posts and two rails to the fences next to it, following the ground; where a
  // road goes through, two tall posts and a gap: its own people's gate.
  function fenceParts(out, cell, ctx) {
    const { q, r, x, z, top } = cell;
    const site = `w${q},${r}`;
    const hasFence = (a, b) => (ctx.works.get(`${a},${b}`) || '').includes('e');
    const gate = (ctx.works.get(`${q},${r}`) || '').includes('r');
    const lines = [];
    for (const i of roadLinks(q, r, hasFence)) {
      const p = cellPosition3d(q + HEX_DIRS[i][0], r + HEX_DIRS[i][1]);
      const len = Math.hypot(p.x - x, p.z - z);
      if (ctx.cellAt(q + HEX_DIRS[i][0], r + HEX_DIRS[i][1])) lines.push({ dx: (p.x - x) / len, dz: (p.z - z) / len, len: EDGE });
    }
    if (!lines.length) {
      const a = cellHash(q, r, 97) * Math.PI;
      for (const way of [1, -1]) lines.push({ dx: Math.cos(a) * way, dz: Math.sin(a) * way, len: 0.62 });
    }
    const lift = (dx, dz) => ctx.heightAt(x + dx, z + dz) - top;
    const base = { site, cx: x, cy: top, cz: z, dim: ctx.dim };
    const post = (dx, dz, tall, yaw, i) => out.push({ ...base, part: 'post', dx, dy: lift(dx, dz) - 0.02, dz, yaw, pitch: 0, sx: 0.045, sy: tall + 0.02, sz: 0.045, color: i % 2 ? COLORS.plank2 : COLORS.wood, grow: 'all' });
    const from = gate ? 0.27 : 0;
    if (!gate) post(0, 0, 0.27, 0.4, 0);
    for (const line of lines) {
      const yaw = yawToward(line.dx, line.dz);
      const steps = gate ? 2 : 3;
      for (let i = 0; i < steps; i += 1) {
        const a = from + ((line.len - from) * i) / steps;
        const b = from + ((line.len - from) * (i + 1)) / steps;
        const [ya, yb] = [lift(line.dx * a, line.dz * a), lift(line.dx * b, line.dz * b)];
        const run = b - a;
        for (const [up, color] of [[0.1, COLORS.plank2], [0.2, COLORS.plank]]) {
          out.push({ ...base, part: 'rail', dx: line.dx * a, dy: ya + up, dz: line.dz * a, yaw, pitch: -Math.atan2(yb - ya, run), sx: 0.02, sy: 0.034, sz: Math.hypot(run, yb - ya) + 0.02, color, grow: 'len' });
        }
        // The post at the edge is the neighbour's too: only one of them puts it up.
        if (i || from) post(line.dx * a, line.dz * a, gate && !i ? 0.46 : 0.25 + cellHash(q, r, 98 + i) * 0.05, yaw + 0.2 * (i - 1), i);
      }
    }
  }

  // A watchtower: four legs that lean in, a floor with its rail and a roof in the
  // colour of its side. At the back of the hex, so whoever stands there is seen.
  function towerParts(out, cell, ctx, owner) {
    const { q, r, x, z, top } = cell;
    const site = `w${q},${r}`;
    const at = polar(248 + cellHash(q, r, 99) * 26, 0.4);
    const face = 0.35 + cellHash(q, r, 100) * 0.4;
    const base = { site, cx: x, cy: top, cz: z, dim: ctx.dim, grow: 'all', dx0: at.x, dz0: at.z };
    const roof = owner === 'bot' ? SIDE_COLORS.bot : owner === 'human' ? SIDE_COLORS.human : '#8c8c8c';
    const put = (part, lx, lz, dy, sx, sy, sz, color, extra = {}) => local(out, { ...base, part, sx, sy, sz, color }, face, lx, lz, { dy, ...extra });
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('post', lx * 0.135, lz * 0.135, -0.03, 0.04, 0.72, 0.04, COLORS.wood, { roll: lx * 0.09, pitch: -lz * 0.09 });
    // Braces on the two sides that are seen.
    for (const [dy, tilt] of [[0.14, 0.95], [0.14, -0.95]]) put('post', tilt > 0 ? 0.11 : -0.11, 0.125, dy, 0.022, 0.34, 0.022, COLORS.plank2, { roll: tilt * 0.7 });
    put('post', 0, 0, 0.66, 0.34, 0.035, 0.34, COLORS.plank);
    for (const [lx, lz, sx, sz] of [[0, 0.155, 0.33, 0.022], [0, -0.155, 0.33, 0.022], [0.155, 0, 0.022, 0.33], [-0.155, 0, 0.022, 0.33]]) put('post', lx, lz, 0.695, sx, 0.09, sz, COLORS.plank2);
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('post', lx * 0.135, lz * 0.135, 0.69, 0.026, 0.24, 0.026, COLORS.wood);
    put('cone', 0, 0, 0.92, 0.52, 0.2, 0.52, roof);
    put('post', 0, 0, 1.08, 0.016, 0.16, 0.016, COLORS.iron);
  }

  // A job in progress: four stakes with ribbons in the side's colour and a
  // heap of dug earth.
  function siteParts(out, cell, ctx, side) {
    const { q, r, x, z, top } = cell;
    const site = `s${q},${r}`;
    const base = { site, cx: x, cy: top, cz: z, dim: ctx.dim, grow: 'all' };
    const ribbon = SIDE_COLORS[side] || '#fbbf24';
    for (const deg of [30, 150, 210, 330]) {
      const at = polar(deg, 0.66);
      const face = yawToward(at.x, at.z);
      out.push({ ...base, part: 'post', dx: at.x, dy: 0, dz: at.z, yaw: face, pitch: 0, sx: 0.026, sy: 0.24, sz: 0.026, color: COLORS.wood });
      local(out, { ...base, part: 'flag', color: ribbon, sx: 0.11, sy: 0.055, sz: 0.008 }, face + Math.PI / 2, 0.058, 0, { dx0: at.x, dz0: at.z, dy: 0.2 });
    }
    const m = polar(90 + cellHash(q, r, 96) * 40, 0.5);
    out.push({ ...base, part: 'mound', dx: m.x, dy: 0, dz: m.z, yaw: 0, pitch: 0, sx: 0.2, sy: 0.09, sz: 0.16, color: COLORS.soil });
  }

  // ---- Building and animating the meshes ----------------------------------

  function growK(site) {
    const start = growing.get(site);
    if (start === undefined) return 1;
    const g = buildGrow(motionMode, tmp.now - start);
    if (g.done) {
      growing.delete(site);
      return 1;
    }
    return g.k;
  }

  function writeMatrix(mesh, i, p) {
    const k = growK(p.site);
    const ox = (p.dx0 || 0);
    const oz = (p.dz0 || 0);
    let px;
    let py;
    let pz;
    if (p.grow === 'len') {
      px = p.cx + ox + p.dx * k;
      py = p.cy + p.dy;
      pz = p.cz + oz + p.dz * k;
      tmp.s.set(p.sx, p.sy, p.sz * k);
    } else {
      px = p.cx + (ox + p.dx) * k;
      py = p.cy + (p.dy || 0) * k;
      pz = p.cz + (oz + p.dz) * k;
      tmp.s.set(p.sx * k, p.sy * k, p.sz * k);
    }
    const spin = p.spin ? (tmp.spinOn ? tmp.now * p.spin : 0.4) : 0;
    tmp.e.set(p.pitch || 0, p.yaw || 0, spin || p.roll || 0, 'YXZ');
    tmp.q.setFromEuler(tmp.e);
    tmp.m.compose(tmp.p.set(px, py, pz), tmp.q, tmp.s);
    mesh.setMatrixAt(i, tmp.m);
  }

  function rebuild(list) {
    clear();
    const byPart = new Map();
    for (const p of list) {
      if (!byPart.has(p.part)) byPart.set(p.part, []);
      byPart.get(p.part).push(p);
    }
    for (const [part, items] of byPart) {
      const mesh = new THREE.InstancedMesh(geometry(part), material, items.length);
      items.forEach((p, i) => {
        writeMatrix(mesh, i, p);
        tmp.c.set(p.color);
        if (p.dim) tmp.c.multiplyScalar(SEEN_DIM);
        mesh.setColorAt(i, tmp.c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const flatPart = part === 'road' || part === 'hub' || part === 'field' || part.startsWith('strip');
      mesh.castShadow = !flatPart;
      mesh.receiveShadow = flatPart;
      mesh.computeBoundingSphere();
      mesh.frustumCulled = false;
      mesh.userData.layer = 'works';
      mesh.userData.items = items;
      mesh.userData.moving = items.some(p => p.spin);
      scene.add(mesh);
      meshes.push(mesh);
    }
  }

  return {
    // Rebuilds the parts when the known works, the fog, the borders or the
    // jobs in sight changed. ctx: { cellAt, heightAt, riverAt, statusOf, cityKeys, now, mode }.
    update(frame, layout, ctx) {
      tmp.now = ctx.now;
      motionMode = ctx.mode;
      tmp.spinOn = ctx.on;
      if (!layout) return;
      const sites = frame.units.filter(u => u.working).map(u => `${u.q},${u.r}:${u.kind}:${u.working.improvement}`).join(';');
      const next = `${frame.mapVersion}|${frame.worksSignature || ''}|${frame.fogSignature || ''}|${frame.ownerSignature}|${sites}|${[...ctx.cityKeys].join(';')}`;
      if (next === signature) return;
      signature = next;
      const list = [];
      counts = { roads: 0, farms: 0, mines: 0, towers: 0, fences: 0, sites: 0 };
      const works = frame.works || new Map();
      for (const [k, code] of works) {
        const [q, r] = k.split(',').map(Number);
        const cell = ctx.cellAt(q, r);
        if (!cell || cell.terrain === 'water') continue;
        const status = ctx.statusOf(frame, q, r);
        if (status === 'unknown') continue;
        const c = { works, cellAt: ctx.cellAt, heightAt: ctx.heightAt, riverAt: ctx.riverAt, cityKeys: ctx.cityKeys, dim: status === 'seen' };
        const owner = frame.mapByKey?.[k]?.owner || null;
        if (code.includes('f')) {
          farmParts(list, cell, c, owner);
          counts.farms += 1;
        }
        if (code.includes('m')) {
          mineParts(list, cell, c);
          counts.mines += 1;
        }
        if (code.includes('r')) {
          roadParts(list, cell, c);
          counts.roads += 1;
        }
        if (code.includes('e')) {
          fenceParts(list, cell, c);
          counts.fences += 1;
        }
        if (code.includes('t')) {
          towerParts(list, cell, c, owner);
          counts.towers += 1;
        }
      }
      for (const u of frame.units) {
        if (!u.working) continue;
        const cell = ctx.cellAt(u.q, u.r);
        if (!cell) continue;
        siteParts(list, cell, { dim: false }, u.kind);
        counts.sites += 1;
      }
      rebuild(list);
    },
    // A road, farm or mine just finished (or a job just started): it grows in.
    grow(q, r, now, { site = false } = {}) {
      growing.set(`${site ? 's' : 'w'}${q},${r}`, now);
      signature = null;
    },
    // Per frame: turning wheels (motion on) and growing works. Returns true
    // while something grows.
    tick(now, on, mode) {
      tmp.now = now;
      tmp.spinOn = on;
      motionMode = mode;
      if (!on && growing.size) growing.clear();
      const growingSites = new Set(growing.keys());
      // A growth whose parts are gone (a job that ended, a hex now in the fog)
      // still ends on time.
      for (const [site, start] of growing) if (buildGrow(mode, now - start).done) growing.delete(site);
      for (const mesh of meshes) {
        const items = mesh.userData.items;
        let touched = false;
        items.forEach((p, i) => {
          if ((on && p.spin) || growingSites.has(p.site)) {
            writeMatrix(mesh, i, p);
            touched = true;
          }
        });
        if (touched) mesh.instanceMatrix.needsUpdate = true;
      }
      return growing.size > 0;
    },
    info() {
      return { ...counts, meshes: meshes.length, growing: growing.size };
    },
    dispose() {
      clear();
      for (const g of geometries.values()) g.dispose();
      geometries.clear();
      material.dispose();
      growing.clear();
      signature = null;
    },
  };
}

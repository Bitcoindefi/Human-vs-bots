// 3D board renderer (Three.js). Loaded only by dynamic import from game.js,
// so a failure here (no import maps, no WebGL 2, a broken vendor file)
// leaves the game in 2D. Draws one FrameModel per render() call; never
// applies game rules. Picking is the pure math in pick3d.js, fed by the same
// pose that drives the Three.js camera.

import * as THREE from 'three';

import {
  clampRig,
  centerRigOn,
  DEFAULT_PITCH,
  distanceLimits,
  FOV_DEG,
  fitRigToRect,
  placeRigAt,
  panRig,
  poseOf,
  rigFrom2D,
  rigTo2D,
  rotateRig,
  tiltRig,
  zoomRigAt,
} from './camera3d.js';
import { fogStatus } from './fog.js';
import { clearestShift } from './camera.js';
import { FOG_SHEET_DEEP } from './fog-field.js';
import { createFogLayer } from './fog3d.js';
import { pickTagSpot } from './map-tags.js';
import { hexDistance, key } from './hex.js';
import { createModelLibrary } from './models3d.js';
import {
  animates,
  deathPose,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  hitShake,
  idleBob,
  lungeImpactAt,
  lungeOffset,
  pulseRing,
  sampleWalk,
  stallShift,
  selectionPulse,
  strideSwing,
  timingFor,
  WORK_DOWN,
  workDust,
  workPhase,
  workSwing,
} from './motion.js';
import { createTerrainLayer } from './terrain3d.js';
import { groundOf } from './ground.js';
import { createWorksLayer } from './works3d.js';
import { createBarbarianLayer } from './barbarians3d.js';
import { pickHex, projectPoint, screenRay } from './pick3d.js';
import {
  borderEdges,
  borderQuad,
  cellPosition3d,
  cellHash,
  cityAnchor,
  createLayout,
  EDGE_DIRS,
  darken,
  glbPropPlacement,
  GROUND_Y,
  propsFor,
  PROP_MAX_OFFSET,
  SIDE_COLORS,
  sideColor,
  unitAnchor,
} from './scene-layout.js';

const OVERLAY_Y = 0.015;
const UNIT_RADIUS = 0.45;
const UNIT_SCALE = 1.25;
const CITY_RADIUS = 0.6;
const SPAWN_YAW = Math.PI / 4;
const SPAWN_MS = 420;
const POP_MS = 1000;
// Pieces per side of a border line, so it follows the ground.
const BORDER_STEPS = 8;
const RAIDER_COLOR = '#f59e0b';
const PULSE_COLORS = { human: SIDE_COLORS.human, bot: SIDE_COLORS.bot, gold: '#fcd34d', hit: '#ff6b4a', dust: '#d9c7a0' };

function chooseTier(override, viewport) {
  if (override === 'low' || override === 'high') return override;
  let coarse = false;
  try { coarse = window.matchMedia('(pointer: coarse)').matches; } catch { coarse = false; }
  const shortSide = Math.min(window.innerWidth || viewport.width, window.innerHeight || viewport.height);
  const cores = navigator.hardwareConcurrency || 8;
  const memory = navigator.deviceMemory || 8;
  if ((coarse && shortSide < 900) || cores <= 4 || memory <= 4) return 'low';
  return 'high';
}

const TIERS = {
  high: { pixelRatioCap: 2, antialias: true, shadowSize: 2048, rings: 9 },
  low: { pixelRatioCap: 1.5, antialias: false, shadowSize: 1024, rings: 6 },
};

// deps: { container, labels, hexSize, getCamera, setCamera, getView3d,
//         setView3d, getCameraLimits, getViewport, buildFrame, invalidate,
//         onContextLost, onSlow, quality, perfWatchdog, warn }
export function createRenderer3D(deps) {
  const { container, labels, hexSize } = deps;
  const warn = deps.warn || ((...a) => console.warn(...a));
  const viewport = { width: 1, height: 1, dpr: 1 };
  let canvas = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let lib = null;
  let layout = null;
  let mounted = false;
  let lost = false;
  let tierName = 'high';
  let degraded = false;
  let firstFrame = true;
  const owned = new Set();
  const track = obj => { owned.add(obj); return obj; };

  // Board state.
  let mapVersion = -1;
  let ownerSignature = null;
  let fogSig = null;
  let propsVersion = -1;
  let propSignature = '';
  let terrain = null; // the land, the sea and the rivers (terrain3d.js)
  let groundSignature = null;
  let borderMeshes = [];
  let propMeshes = [];
  let propMaterial = null;
  let sun = null;
  let shadowSignature = '';
  const unitObjects = new Map();
  const cityObjects = new Map();
  const labelNodes = new Map();
  const hpNodes = new Map();
  let lastFrame = null;
  let occupants = [];
  const perfSamples = [];

  // Motion (see motion.js): what is animating right now. Game rules are
  // already applied; these only move models between the old and new state.
  const fx = {
    walks: new Map(), // unitId -> { path, start }
    lunges: new Map(), // unitId -> { start, to, targetId, dmg, impacted }
    shakes: new Map(), // unitId -> { start, ax, az }
    deaths: new Map(), // unitId -> when its sinking starts
    spawns: new Map(), // 'u<id>' | 'c<id>' -> start
    dying: [], // { entry, start, fell }
    pulses: [], // { mesh, start, size, puff }
    pops: [], // { el, x, y, z, start }
  };
  let now = 0;
  let lastNow = 0;
  let motionMode = 'off';
  let cityKeys = new Set();
  let glide = null;
  // Ambient life.
  let smokeGeometry = null;
  let smokeMaterial = null;
  let beaconMaterial = null;
  let pulseGeometry = null;
  // Roads, farms, mines and work sites (works3d.js).
  let works = null;
  // The dark sheet over the unexplored area (fog3d.js).
  let fogLayer = null;
  // Raider camps and resource markers (barbarians3d.js, M8).
  let barbs = null;
  let dustMaterial = null;
  let chipMaterial = null;

  // Shared geometries and materials.
  let discGeometry;
  let discMaterials;
  let selectedRing = null;
  let cityMark = null;

  function disposeObjectTree(object) {
    object.traverse(node => {
      if (node.isInstancedMesh) node.dispose();
      // Every copy of a rigged model has a skeleton of its own, with a texture.
      if (node.isSkinnedMesh) node.skeleton.dispose();
    });
  }

  function flatGeometry(g) {
    g.rotateX(-Math.PI / 2);
    return g;
  }

  // A see-through mark over the ground.
  function overlayMaterial(color, opacity) {
    return track(new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    }));
  }

  function buildStatic() {
    scene = new THREE.Scene();
    fogLayer = track(createFogLayer());
    scene.background = new THREE.Color(FOG_SHEET_DEEP);
    scene.fog = new THREE.Fog(FOG_SHEET_DEEP, 40, 90);
    camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 200);

    const hemi = new THREE.HemisphereLight('#dbeafe', '#4a4232', 1.4);
    scene.add(hemi);
    sun = new THREE.DirectionalLight('#fff1d6', 2.0);
    sun.castShadow = renderer.shadowMap.enabled;
    sun.shadow.mapSize.set(TIERS[tierName].shadowSize, TIERS[tierName].shadowSize);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(sun.target);

    discGeometry = track(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 16));
    discMaterials = {
      human: track(new THREE.MeshLambertMaterial({ color: SIDE_COLORS.human, emissive: SIDE_COLORS.human, emissiveIntensity: 0.25 })),
      bot: track(new THREE.MeshLambertMaterial({ color: SIDE_COLORS.bot, emissive: SIDE_COLORS.bot, emissiveIntensity: 0.25 })),
      humanActed: track(new THREE.MeshLambertMaterial({ color: darken(SIDE_COLORS.human, 0.45) })),
      botActed: track(new THREE.MeshLambertMaterial({ color: darken(SIDE_COLORS.bot, 0.45) })),
      // M8: neutral raiders stand on amber.
      barbarian: track(new THREE.MeshLambertMaterial({ color: RAIDER_COLOR, emissive: RAIDER_COLOR, emissiveIntensity: 0.3 })),
      barbarianActed: track(new THREE.MeshLambertMaterial({ color: darken(RAIDER_COLOR, 0.45) })),
    };

    terrain = createTerrainLayer({ scene, fog: fogLayer, rings: TIERS[tierName].rings, sheenTexture: track(makeSheenTexture()) });
    terrain.mark('move', { color: '#a7f3d0', opacity: 0.43, to: 0.83 });
    terrain.mark('capture', { color: '#fbbf24', opacity: 0.5, to: 0.83 });
    terrain.mark('attack', { color: '#ff5555', opacity: 1, from: 0.55, to: 0.7, round: true });
    terrain.mark('conquer', { color: '#fbbf24', opacity: 0.95, from: 0.72, to: 0.84 });
    cityMark = terrain.mark('city', { color: SIDE_COLORS.human, opacity: 0.95, from: 0.75, to: 0.87, round: true });
    // The ring of the selected unit follows it while it walks.
    selectedRing = new THREE.Mesh(track(flatGeometry(new THREE.RingGeometry(0.46, 0.56, 24))), overlayMaterial('#fde68a', 0.95));
    selectedRing.visible = false;
    selectedRing.renderOrder = 2;
    selectedRing.userData.layer = 'highlights';
    scene.add(selectedRing);
    pulseGeometry = track(flatGeometry(new THREE.RingGeometry(0.5, 0.62, 32)));
    smokeGeometry = track(new THREE.IcosahedronGeometry(1, 0));
    smokeMaterial = track(new THREE.MeshLambertMaterial({ color: '#d9d4cc', transparent: true, opacity: 0.6, depthWrite: false, flatShading: true }));
    beaconMaterial = track(new THREE.MeshBasicMaterial({ color: '#ff4d4d' }));
    works = createWorksLayer({ scene, dress: fogLayer.dress });
    barbs = createBarbarianLayer({ scene });
    dustMaterial = track(new THREE.MeshLambertMaterial({ color: '#dccaa4', transparent: true, opacity: 0.6, depthWrite: false, flatShading: true }));
    chipMaterial = track(new THREE.MeshLambertMaterial({ color: '#7a5534', flatShading: true }));
  }

  // A soft pattern of light streaks, drawn once with a fixed seed, scrolled
  // over the water when motion is on.
  function makeSheenTexture() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    ctx.clearRect(0, 0, size, size);
    ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const len = 6 + rnd() * 16;
      ctx.strokeStyle = `rgba(235, 248, 255, ${0.25 + rnd() * 0.5})`;
      ctx.lineWidth = 1 + rnd() * 1.4;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.quadraticCurveTo(x + ox + len / 2, y + oy - 2, x + ox + len, y + oy);
          ctx.stroke();
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ---- Board: terrain, borders, props ------------------------------------

  function cellAt(q, r) {
    return layout?.byKey[key(q, r)] || null;
  }

  function buildTerrain(frame) {
    layout = createLayout(frame.cells);
    // The fog and the sun's shadow box are fitted once per map.
    const b = layout.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const radius = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 1;
    sun.target.position.set(cx, 0, cz);
    const dir = new THREE.Vector3(-0.5, 1, 0.35).normalize();
    sun.position.set(cx + dir.x * 40, dir.y * 40, cz + dir.z * 40);
    const sc = sun.shadow.camera;
    sc.left = -radius;
    sc.right = radius;
    sc.top = radius;
    sc.bottom = -radius;
    sc.near = 1;
    sc.far = 90;
    sc.updateProjectionMatrix();
    layout.radius = radius;
    layout.centre = { x: cx, z: cz };
    terrain.build(layout);
    layout.heightAt = terrain.heightAt;
    groundSignature = null;
    ownerSignature = null;
    propsVersion = -1;
  }

  function statusOf(frame, q, r) {
    return frame.fog ? fogStatus(frame.fog, q, r) : 'visible';
  }

  // The land as the viewer knows it.
  function updateGround(frame) {
    const known = groundOf(frame);
    if (known.signature === groundSignature) return;
    groundSignature = known.signature;
    const reshaped = terrain.update(known);
    if (!reshaped) return;
    layout.maxTop = 0;
    for (const cell of layout.cells) layout.maxTop = Math.max(layout.maxTop, cell.top, terrain.peakOf(cell.q, cell.r));
    propsVersion = -1;
  }

  // The lines around each side's land, laid on the ground.
  function buildBorders(frame) {
    for (const mesh of borderMeshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    borderMeshes = [];
    // Only sides between two hexes the viewer knows: a line, or the lack of
    // one, against an unknown hex would tell who owns it.
    const edges = borderEdges(frame.cells, frame.mapByKey || {}).filter(e => {
      const [dq, dr] = EDGE_DIRS[e.edge];
      const other = cellAt(e.q + dq, e.r + dr);
      return statusOf(frame, e.q, e.r) !== 'unknown' && !(other && statusOf(frame, other.q, other.r) === 'unknown');
    });
    for (const owner of ['human', 'bot']) {
      const mine = edges.filter(e => e.owner === owner);
      if (!mine.length) continue;
      const positions = [];
      const put = (a, b, t) => {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        positions.push(x, terrain.heightAt(x, z) + 0.014, z);
      };
      for (const e of mine) {
        const [a0, b0, b1, a1] = borderQuad(e.q, e.r, e.edge);
        for (let i = 0; i < BORDER_STEPS; i++) {
          const t0 = i / BORDER_STEPS;
          const t1 = (i + 1) / BORDER_STEPS;
          put(a0, b0, t0);
          put(a0, b0, t1);
          put(a1, b1, t1);
          put(a0, b0, t0);
          put(a1, b1, t1);
          put(a1, b1, t0);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const mesh = new THREE.Mesh(g, borderMaterial(owner));
      mesh.renderOrder = 1;
      mesh.userData.layer = `border-${owner}`;
      scene.add(mesh);
      borderMeshes.push(mesh);
    }
  }

  const borderMaterials = {};
  function borderMaterial(owner) {
    if (!borderMaterials[owner]) {
      borderMaterials[owner] = fogLayer.dress(track(new THREE.MeshBasicMaterial({
        color: owner === 'human' ? '#60a5fa' : '#f87171',
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })), { dims: true });
    }
    return borderMaterials[owner];
  }

  // What stands on each hex, for prop placement: 'city', or a unit and the
  // way it faces (its group yaw, set by reconcileUnits).
  function propOccupants(frame) {
    const out = new Map();
    // M8: a resource marker sits at the front: wild props step back.
    for (const res of frame.resources || []) out.set(key(res.q, res.r), { facing: null });
    for (const u of frame.units) {
      const e = unitObjects.get(u.id);
      out.set(key(u.q, u.r), { facing: e ? e.group.rotation.y : null });
    }
    // A camp, like a city, clears the wild dressing off its hex.
    for (const camp of frame.camps || []) out.set(key(camp.q, camp.r), 'city');
    for (const c of frame.cities) out.set(key(c.q, c.r), 'city');
    return out;
  }

  function occupantSignature(occupants) {
    const parts = [];
    for (const [k, v] of occupants) parts.push(`${k}:${v === 'city' ? 'c' : Math.round((v.facing ?? 0) * 100)}`);
    return parts.sort().join(';');
  }

  // Procedural dressing on top of the props, on free hexes: a ring of extra
  // pines in forests and low dunes in deserts.
  function extraParts(cell, occupant) {
    const out = [];
    const { q, r } = cell;
    if (occupant) return out;
    if (cell.terrain === 'forest') {
      const base = cellHash(q, r, 62) * Math.PI * 2;
      for (let k = 0; k < 3; k++) {
        const a = base + (k * Math.PI * 2) / 3;
        const d = 0.54 + cellHash(q, r, 63 + k) * 0.06;
        out.push({ part: 'tree', dx: Math.cos(a) * d, dz: Math.sin(a) * d, yaw: cellHash(q, r, 66 + k) * 6.28, scale: 0.75 + cellHash(q, r, 69 + k) * 0.35 });
      }
    } else if (cell.terrain === 'desert') {
      const base = cellHash(q, r, 72) * Math.PI * 2;
      for (let k = 0; k < 2; k++) {
        const a = base + k * Math.PI * 0.9;
        out.push({ part: 'dune', dx: Math.cos(a) * 0.48, dz: Math.sin(a) * 0.48, yaw: a, scale: 1.1 + cellHash(q, r, 73 + k) * 0.5 });
      }
    }
    return out;
  }

  // Rebuilt when the board, the loaded models or what stands on the hexes
  // change: a GLB patch steps into a back corner of a hex with a unit and
  // hides under a city (glbPropPlacement), so props never cut into models.
  function buildProps(occupants, frame) {
    for (const mesh of propMeshes) {
      scene.remove(mesh);
      mesh.dispose();
    }
    propMeshes = [];
    if (!layout) return;
    const byPart = new Map();
    const byGlb = new Map();
    for (const cell of layout.cells) {
      const parts = propsFor(cell);
      if (!parts.length) continue;
      if (frame && statusOf(frame, cell.q, cell.r) === 'unknown') continue;
      // A farm or a mine replaces the wild dressing; a road keeps it, pushed
      // to a back corner as for a unit, so the road stays clear.
      const work = frame?.works?.get(key(cell.q, cell.r)) || '';
      if (work.includes('f') || work.includes('m')) continue;
      const occupant = occupants.get(key(cell.q, cell.r)) || (work.includes('r') ? { facing: null } : null);
      if (occupant === 'city') continue;
      for (const extra of extraParts(cell, occupant)) {
        if (!byPart.has(extra.part)) byPart.set(extra.part, []);
        byPart.get(extra.part).push({ cell, p: extra });
      }
      const glbId = cell.terrain === 'forest' ? 'prop-forest' : cell.terrain === 'desert' ? 'prop-desert' : null;
      if (glbId && lib.hasTemplate(glbId)) {
        const place = glbPropPlacement(cell, lib.propTemplate(glbId).radius, occupant);
        if (!place) continue;
        if (!byGlb.has(glbId)) byGlb.set(glbId, []);
        byGlb.get(glbId).push({ cell, p: place });
        continue;
      }
      for (const p of parts) {
        // Placeholder parts keep 0.3 from the centre; next to a unit they go to the rim.
        const d = Math.hypot(p.dx, p.dz);
        const k = occupant && d > 0 ? PROP_MAX_OFFSET / d : 1;
        if (!byPart.has(p.part)) byPart.set(p.part, []);
        const at = { dx: p.dx * k, dz: p.dz * k };
        // Loose rocks lie at the foot of the mountain, never on its peaks, and
        // keep off the front right corner when something stands on the hex.
        if (cell.terrain === 'hill') {
          at.dz = Math.abs(at.dz);
          if (occupant) at.dx = -Math.abs(at.dx);
        }
        byPart.get(p.part).push({ cell, p: { ...p, ...at } });
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    // Its own material: the library's one is shared with the units, which the
    // fog never touches.
    if (byPart.size && !propMaterial) propMaterial = fogLayer.dress(track(lib.propMaterial().clone()), { dims: true });
    for (const [partId, list] of byPart) {
      const mesh = new THREE.InstancedMesh(lib.propGeometry(partId), propMaterial, list.length);
      list.forEach(({ cell, p }, i) => {
        q.setFromAxisAngle(up, p.yaw);
        m.compose(new THREE.Vector3(cell.x + p.dx, terrain.heightAt(cell.x + p.dx, cell.z + p.dz), cell.z + p.dz), q, new THREE.Vector3(p.scale, p.scale, p.scale));
        mesh.setMatrixAt(i, m);
      });
      mesh.castShadow = true;
      mesh.userData.layer = 'props';
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      propMeshes.push(mesh);
    }
    for (const [id, list] of byGlb) {
      const template = lib.propTemplate(id);
      template.object.updateMatrixWorld(true);
      template.object.traverse(node => {
        if (!node.isMesh) return;
        const local = node.matrixWorld.clone();
        for (const material of [node.material].flat()) fogLayer.dress(material, { dims: true });
        const mesh = new THREE.InstancedMesh(node.geometry, node.material, list.length);
        list.forEach(({ cell, p }, i) => {
          q.setFromAxisAngle(up, p.yaw);
          m.compose(new THREE.Vector3(cell.x + p.dx, terrain.heightAt(cell.x + p.dx, cell.z + p.dz), cell.z + p.dz), q, new THREE.Vector3(p.scale, p.scale, p.scale)).multiply(local);
          mesh.setMatrixAt(i, m);
        });
        mesh.castShadow = true;
        mesh.userData.layer = 'props';
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        scene.add(mesh);
        propMeshes.push(mesh);
      });
    }
    propsVersion = lib.version;
  }

  // ---- Units and cities --------------------------------------------------

  function removeEntry(map, id) {
    const entry = map.get(id);
    if (!entry) return;
    scene.remove(entry.group);
    disposeObjectTree(entry.group);
    entry.model.animator?.dispose();
    map.delete(id);
  }

  function animOn() {
    return animates(motionMode);
  }

  function anchorAt(hex) {
    return unitAnchor(hex.q, hex.r, cellAt(hex.q, hex.r)?.terrain || 'plains', { onCity: cityKeys.has(key(hex.q, hex.r)) });
  }

  function yawBetween(a, b) {
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  // Scale for something that just appeared: a quick overshoot to full size.
  function spawnScale(id) {
    const start = fx.spawns.get(id);
    if (start === undefined) return 1;
    const t = (now - start) / SPAWN_MS;
    if (t >= 1) {
      fx.spawns.delete(id);
      return 1;
    }
    return Math.max(0.001, easeOutBack(Math.max(0, t)));
  }

  function discKey(kind) {
    return kind === 'bot' ? 'bot' : kind === 'barbarian' ? 'barbarian' : 'human';
  }

  function reconcileUnits(frame) {
    const seen = new Set();
    const on = animOn();
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
    for (const u of frame.units) {
      seen.add(u.id);
      let entry = unitObjects.get(u.id);
      const wantGlb = lib.hasTemplate(u.modelId);
      if (entry && (entry.modelId !== u.modelId || (wantGlb && entry.model.source !== 'glb'))) {
        const keepYaw = entry.restYaw;
        removeEntry(unitObjects, u.id);
        entry = null;
        if (keepYaw !== undefined) pendingYaw.set(u.id, keepYaw);
      }
      if (!entry) {
        const group = new THREE.Group();
        group.userData.layer = 'units';
        const disc = new THREE.Mesh(discGeometry, discMaterials[discKey(u.kind)]);
        disc.position.y = 0.02;
        disc.receiveShadow = true;
        group.add(disc);
        const model = lib.createObject(u.modelId, { acted: u.acted });
        // Units read a bit larger than life so sides and types stay clear
        // at the fitted zoom.
        model.object.scale.multiplyScalar(UNIT_SCALE);
        model.height *= UNIT_SCALE;
        model.object.position.y = 0.04;
        group.add(model.object);
        // Spawn facing: a three-quarter turn toward the default camera (south)
        // and toward the other side (humans east, bots west).
        const restYaw = pendingYaw.has(u.id) ? pendingYaw.get(u.id) : (u.kind === 'bot' ? -SPAWN_YAW : SPAWN_YAW);
        pendingYaw.delete(u.id);
        group.rotation.y = restYaw;
        scene.add(group);
        entry = { id: u.id, group, disc, model, modelId: u.modelId, q: u.q, r: u.r, acted: u.acted, restYaw, stilled: false };
        unitObjects.set(u.id, entry);
      }
      if (entry.q !== u.q || entry.r !== u.r) {
        const walk = fx.walks.get(u.id);
        const path = walk?.path;
        entry.restYaw = path && path.length > 1
          ? yawBetween(cellPosition3d(path[path.length - 2].q, path[path.length - 2].r), cellPosition3d(u.q, u.r))
          : yawBetween(cellPosition3d(entry.q, entry.r), cellPosition3d(u.q, u.r));
        entry.q = u.q;
        entry.r = u.r;
      }
      if (entry.acted !== u.acted) {
        entry.acted = u.acted;
        lib.setActed(entry.model, u.acted);
      }
      entry.disc.material = discMaterials[discKey(u.kind) + (u.acted ? 'Acted' : '')];
      const under = cellAt(u.q, u.r)?.terrain || 'plains';
      const a = unitAnchor(u.q, u.r, under, { onCity: u.onCity });
      entry.anchor = a;

      // Where the model is drawn this frame: the anchor, or on its way there.
      let px = a.x;
      let py = a.y;
      let pz = a.z;
      let yaw = entry.restYaw;
      let moving = false;
      let stride = 0;
      const walk = on ? fx.walks.get(u.id) : null;
      if (walk) {
        const s = sampleWalk(walk.path, motionMode, now - walk.start);
        stride = s.done ? 0 : strideSwing(s.progress, (walk.path.length - 1) * 2);
        if (s.done) {
          fx.walks.delete(u.id);
          addPulse(u.q, u.r, 'dust', 0.6);
        } else {
          moving = true;
          const p0 = anchorAt(walk.path[s.i]);
          const p1 = anchorAt(walk.path[s.i + 1]);
          px = p0.x + (p1.x - p0.x) * s.f;
          pz = p0.z + (p1.z - p0.z) * s.f;
          py = Math.max(terrain.heightAt(px, pz), Math.min(p0.y, p1.y)) + s.hop;
          yaw = yawBetween(p0, p1);
        }
      }
      const lunge = on && !moving ? fx.lunges.get(u.id) : null;
      if (lunge) {
        const t = now - lunge.start;
        const target = anchorAt(lunge.to);
        const len = Math.hypot(target.x - a.x, target.z - a.z) || 1;
        const dx = (target.x - a.x) / len;
        const dz = (target.z - a.z) / len;
        const off = lungeOffset(motionMode, t) * len;
        px += dx * off;
        pz += dz * off;
        yaw = Math.atan2(dx, dz);
        if (!lunge.impacted && t >= lungeImpactAt(motionMode)) {
          lunge.impacted = true;
          impact(lunge, dx, dz);
        }
        if (t >= timingFor(motionMode).lunge) {
          fx.lunges.delete(u.id);
          entry.restYaw = yaw;
        }
      }
      const shake = on ? fx.shakes.get(u.id) : null;
      if (shake) {
        const t = now - shake.start;
        const d = hitShake(motionMode, t);
        px += shake.ax * d;
        pz += shake.az * d;
        if (t >= timingFor(motionMode).hit) fx.shakes.delete(u.id);
      }
      entry.group.position.set(px, py, pz);
      entry.group.rotation.y = yaw;
      entry.group.scale.setScalar(on ? spawnScale(`u${u.id}`) : 1);
      entry.moving = moving;

      const anim = entry.model.animator;
      if (anim) {
        if (on) {
          if (entry.pendingClip) {
            anim.oneShot(entry.pendingClip);
            entry.pendingClip = null;
          }
          anim.setBase(moving ? 'walk' : 'idle');
          anim.update(dt);
          entry.stilled = false;
        } else if (!entry.stilled) {
          anim.still();
          entry.stilled = true;
        }
      } else {
        const hover = u.modelId === 'unit-seeder';
        entry.model.object.position.y = 0.04 + (on ? idleBob(u.id, now, { hover }) : 0);
        if (entry.model.rig) animateRig(entry, u, on, moving, stride);
      }
    }
    for (const id of [...unitObjects.keys()]) {
      if (seen.has(id)) continue;
      const entry = unitObjects.get(id);
      if (on && fx.deaths.has(id)) {
        // A destroyed unit stays a moment to tip over and sink.
        fx.dying.push({ entry, start: fx.deaths.get(id), fell: false });
        fx.deaths.delete(id);
        unitObjects.delete(id);
        continue;
      }
      removeEntry(unitObjects, id);
    }
  }
  const pendingYaw = new Map();

  // Procedural workers (models3d.js): the tool arm swings while a job runs
  // and each blow raises dust; legs (or wheels) move on a walk. With motion
  // off they hold a still pose.
  function animateRig(entry, u, on, moving, stride) {
    const rig = entry.model.rig;
    const working = !!u.working && !moving;
    const digger = !!rig.drill;
    const phase = working && on ? workPhase(u.id, now) : 0.58;
    const swing = working ? workSwing(phase) : WORK_DOWN;
    if (rig.arm) {
      // Worker: hanging arm at rest, pickaxe from overhead to the ground at
      // work. Digger: boom level at rest, dipping and lifting at work.
      if (digger) rig.arm.rotation.x = working ? 0.35 + (swing - WORK_DOWN) * 0.375 : 0.08;
      else rig.arm.rotation.x = working ? -0.7 + (swing - WORK_DOWN) * 1.25 : -0.28;
    }
    if (rig.drill) rig.drill.rotation.y = working && on ? now / 45 : 0;
    if (rig.legL) rig.legL.rotation.x = stride;
    if (rig.legR) rig.legR.rotation.x = -stride;
    for (const wheel of rig.wheels) wheel.rotation.x = moving ? stride * 6 : 0;
    // The blow lands: a puff of dust and a few chips where the tool hits.
    const d = working && on ? workDust(phase) : null;
    if (d === null) {
      if (entry.dust) entry.dust.group.visible = false;
      return;
    }
    if (!entry.dust) {
      const group = new THREE.Group();
      const puff = new THREE.Mesh(smokeGeometry, dustMaterial);
      group.add(puff);
      const chips = [0, 1, 2].map(() => {
        const chip = new THREE.Mesh(smokeGeometry, chipMaterial);
        chip.scale.setScalar(0.018);
        group.add(chip);
        return chip;
      });
      // Where the pickaxe or the drill bit meets the ground (model space).
      group.position.set(digger ? 0 : 0.2, 0.05, digger ? 0.55 : 0.38);
      entry.group.add(group);
      entry.dust = { group, puff, chips };
    }
    const { group, puff, chips } = entry.dust;
    group.visible = true;
    puff.scale.set(0.05 + 0.13 * d, 0.03 + 0.07 * d, 0.05 + 0.13 * d);
    puff.position.y = 0.04 * d;
    chips.forEach((chip, i) => {
      const a = (i / 3) * Math.PI * 2 + u.id;
      chip.position.set(Math.cos(a) * 0.16 * d, 0.2 * d - 0.26 * d * d, Math.sin(a) * 0.16 * d);
      chip.visible = d < 0.8;
    });
  }

  // The blow of an attack lands: the target shakes, a red ring flashes and
  // the damage floats up.
  function impact(lunge, dx, dz) {
    const target = unitObjects.get(lunge.targetId) || fx.dying.find(d => d.entry.id === lunge.targetId)?.entry;
    fx.shakes.set(lunge.targetId, { start: now, ax: -dz, az: dx });
    addPulse(lunge.to.q, lunge.to.r, 'hit', 0.75);
    const at = target?.anchor || anchorAt(lunge.to);
    addPop(at, `-${lunge.dmg}`, (target?.model?.height || 0.6) + 0.1);
    // M8: the counter-attack's damage floats over the attacker.
    const attacker = unitObjects.get(lunge.unitId);
    if (lunge.counter > 0 && attacker?.anchor) addPop(attacker.anchor, `-${lunge.counter}`, attacker.model.height + 0.1);
    if (target && !lunge.killed) target.model.animator?.oneShot('hurt');
  }

  function updateDying() {
    for (let i = fx.dying.length - 1; i >= 0; i--) {
      const d = fx.dying[i];
      const elapsed = now - d.start;
      if (elapsed < 0) continue;
      if (!d.fell) {
        d.fell = true;
        d.entry.model.animator?.oneShot('fall');
      }
      d.entry.model.animator?.update(Math.min(0.1, Math.max(0, (now - lastNow) / 1000)));
      const pose = deathPose(motionMode, elapsed);
      const a = d.entry.anchor;
      d.entry.group.position.set(a.x, a.y - pose.sink * 0.5, a.z);
      d.entry.group.scale.setScalar(Math.max(0.001, pose.scale));
      d.entry.model.object.rotation.x = -pose.tilt * 0.55;
      if (pose.done) {
        scene.remove(d.entry.group);
        disposeObjectTree(d.entry.group);
        d.entry.model.animator?.dispose();
        fx.dying.splice(i, 1);
      }
    }
  }

  function addPulse(q, r, tone, size = 1) {
    if (!scene || !animOn()) return;
    const cell = cellAt(q, r);
    const p = cellPosition3d(q, r);
    const material = new THREE.MeshBasicMaterial({ color: PULSE_COLORS[tone] || tone, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(pulseGeometry, material);
    mesh.position.set(p.x, (cell?.top ?? 0.25) + 0.03, p.z);
    mesh.renderOrder = 3;
    mesh.userData.layer = 'fx';
    mesh.scale.setScalar(0.001);
    scene.add(mesh);
    fx.pulses.push({ mesh, start: now, size, puff: tone === 'dust' });
  }

  function updatePulses() {
    const timing = timingFor(motionMode);
    for (let i = fx.pulses.length - 1; i >= 0; i--) {
      const pulse = fx.pulses[i];
      const elapsed = now - pulse.start;
      let scale;
      let opacity;
      let done;
      if (pulse.puff) {
        const t = timing.puff > 0 ? elapsed / timing.puff : 1;
        done = t >= 1;
        scale = 0.45 + 0.75 * easeOutCubic(t);
        opacity = 0.75 * (1 - Math.min(1, t));
      } else {
        const ring = pulseRing(motionMode, elapsed);
        done = ring.done;
        scale = ring.scale;
        opacity = ring.opacity;
      }
      if (done) {
        scene.remove(pulse.mesh);
        pulse.mesh.material.dispose();
        fx.pulses.splice(i, 1);
        continue;
      }
      pulse.mesh.scale.setScalar(scale * pulse.size);
      pulse.mesh.material.opacity = opacity;
    }
  }

  function addPop(anchor, text, lift) {
    if (!animOn()) return;
    const el = document.createElement('div');
    el.className = 'map-pop';
    el.textContent = text;
    labels.appendChild(el);
    fx.pops.push({ el, x: anchor.x, y: anchor.y + lift, z: anchor.z, start: now, transform: '' });
  }

  function updatePops(pose) {
    for (let i = fx.pops.length - 1; i >= 0; i--) {
      const pop = fx.pops[i];
      const t = (now - pop.start) / POP_MS;
      if (t >= 1) {
        pop.el.remove();
        fx.pops.splice(i, 1);
        continue;
      }
      const p = projectPoint(pose, viewport, { x: pop.x, y: pop.y + 0.35 * easeOutCubic(t), z: pop.z });
      pop.el.hidden = !p.visible;
      pop.el.style.opacity = String(t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      pop.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    }
  }

  // Drop every running animation (skip, motion turned off, unmount): models
  // snap to where the rules put them.
  function clearFx() {
    fx.walks.clear();
    fx.lunges.clear();
    fx.shakes.clear();
    fx.deaths.clear();
    fx.spawns.clear();
    for (const d of fx.dying) {
      scene?.remove(d.entry.group);
      disposeObjectTree(d.entry.group);
      d.entry.model.animator?.dispose();
    }
    fx.dying = [];
    for (const pulse of fx.pulses) {
      scene?.remove(pulse.mesh);
      pulse.mesh.material.dispose();
    }
    fx.pulses = [];
    for (const pop of fx.pops) pop.el.remove();
    fx.pops = [];
    glide = null;
  }

  // After a long gap between frames (a slow device, a shader compiling) the
  // moves in progress pick up where they were instead of jumping to the end.
  function absorbStall(shift) {
    if (!shift) return;
    for (const map of [fx.walks, fx.lunges, fx.shakes]) {
      for (const item of map.values()) item.start += shift;
    }
    for (const [id, at] of fx.deaths) fx.deaths.set(id, at + shift);
  }

  // Animation requests from the game (frame.fx), applied once each.
  function takeFx() {
    const list = deps.takeFx ? deps.takeFx() : [];
    if (!animOn()) return;
    for (const e of list) {
      switch (e.type) {
        case 'walk':
          if (Array.isArray(e.path) && e.path.length > 1) {
            fx.walks.set(e.unitId, { path: e.path, start: now });
            fx.lunges.delete(e.unitId);
          }
          break;
        case 'attack': {
          fx.lunges.set(e.unitId, { start: now, unitId: e.unitId, to: e.to, targetId: e.targetId, dmg: e.dmg, counter: e.counter || 0, killed: !!e.killed, impacted: false });
          const entry = unitObjects.get(e.unitId);
          if (entry) entry.pendingClip = 'attack';
          break;
        }
        case 'die':
          fx.deaths.set(e.unitId, now + (e.afterHit ? lungeImpactAt(motionMode) : 0));
          break;
        case 'spawn':
          fx.spawns.set(e.cityId != null ? `c${e.cityId}` : `u${e.unitId}`, now);
          break;
        case 'pulse':
          addPulse(e.q, e.r, e.tone || 'gold', e.size || 1);
          break;
        // A road, farm or mine is finished: it grows in with dust and a
        // gold ring. A job starts: the stakes go in.
        case 'build':
          works?.grow(e.q, e.r, now);
          addPulse(e.q, e.r, 'gold', 1.15);
          addPulse(e.q, e.r, 'dust', 0.95);
          break;
        case 'site':
          works?.grow(e.q, e.r, now, { site: true });
          addPulse(e.q, e.r, 'dust', 0.6);
          break;
        default:
      }
    }
  }

  // City life: smoke from human cities, a blinking light on bot cities.
  function addCityLife(entry, owner) {
    const top = entry.model.height;
    if (owner === 'bot') {
      const light = new THREE.Mesh(smokeGeometry, beaconMaterial);
      light.scale.setScalar(0.035);
      light.position.set(0, top + 0.04, 0);
      entry.group.add(light);
      entry.light = light;
      return;
    }
    entry.smoke = [0, 1, 2].map(k => {
      const puff = new THREE.Mesh(smokeGeometry, smokeMaterial);
      puff.visible = false;
      puff.userData.phase = k / 3;
      entry.group.add(puff);
      return puff;
    });
    entry.smokeBase = { x: -0.12, y: top * 0.82, z: -0.08 };
  }

  function updateCityLife(entry, cityId) {
    const on = animOn();
    if (entry.light) entry.light.scale.setScalar(on ? 0.03 + 0.012 * (0.5 + 0.5 * Math.sin(now / 260 + cityId)) : 0.035);
    if (!entry.smoke) return;
    for (const puff of entry.smoke) {
      puff.visible = on;
      if (!on) continue;
      const t = ((now / 2600) + puff.userData.phase + cityId * 0.13) % 1;
      const b = entry.smokeBase;
      puff.position.set(b.x + Math.sin(t * 5 + cityId) * 0.04 + t * 0.08, b.y + t * 0.55, b.z);
      puff.scale.setScalar(0.035 + 0.075 * Math.sin(Math.PI * t));
    }
  }

  function reconcileCities(frame) {
    const seen = new Set();
    const on = animOn();
    for (const c of frame.cities) {
      seen.add(c.id);
      const modelId = c.owner === 'bot' ? 'city-bot' : 'city-human';
      let entry = cityObjects.get(c.id);
      const wantGlb = lib.hasTemplate(modelId);
      if (entry && (entry.modelId !== modelId || (wantGlb && entry.model.source !== 'glb'))) {
        removeEntry(cityObjects, c.id);
        entry = null;
      }
      if (!entry) {
        const group = new THREE.Group();
        group.userData.layer = 'cities';
        const model = lib.createObject(modelId);
        group.add(model.object);
        scene.add(group);
        entry = { group, model, modelId };
        addCityLife(entry, c.owner);
        cityObjects.set(c.id, entry);
      }
      const a = cityAnchor(c.q, c.r, cellAt(c.q, c.r)?.terrain || 'plains');
      entry.group.position.set(a.x, a.y, a.z);
      // Each era makes the city a little larger.
      entry.group.scale.setScalar((1 + 0.08 * (c.era || 0)) * (on ? spawnScale(`c${c.id}`) : 1));
      entry.anchor = a;
      updateCityLife(entry, c.id);
    }
    for (const id of [...cityObjects.keys()]) if (!seen.has(id)) removeEntry(cityObjects, id);
  }

  function updateHighlights(frame) {
    const h = frame.highlights;
    terrain.setMarks('move', h.move.filter(x => !x.capture));
    terrain.setMarks('capture', h.move.filter(x => x.capture));
    terrain.setMarks('attack', h.attack);
    terrain.setMarks('conquer', h.conquer);
    const sel = frame.units.find(u => u.selected);
    terrain.setChoosing(!!sel);
    selectedRing.visible = !!sel;
    if (sel) {
      const e = unitObjects.get(sel.id);
      // The ring follows the model (also while it walks) and breathes.
      if (e?.anchor) selectedRing.position.set(e.group.position.x, e.anchor.y + OVERLAY_Y + 0.03, e.group.position.z);
      selectedRing.scale.setScalar(animOn() ? selectionPulse(now) : 1);
    }
    const city = frame.cities.find(c => c.selected);
    terrain.setMarks('city', city ? [city] : []);
    if (city) cityMark.color.set(sideColor(city.owner));
  }

  function updateOccupants(frame) {
    occupants = [];
    for (const u of frame.units) {
      const e = unitObjects.get(u.id);
      if (!e?.anchor) continue;
      occupants.push({ q: u.q, r: u.r, x: e.anchor.x, z: e.anchor.z, radius: UNIT_RADIUS, y0: e.anchor.y, y1: e.anchor.y + e.model.height + 0.04 });
    }
    for (const c of frame.cities) {
      const e = cityObjects.get(c.id);
      if (!e?.anchor) continue;
      occupants.push({ q: c.q, r: c.r, x: e.anchor.x, z: e.anchor.z, radius: CITY_RADIUS, y0: e.anchor.y, y1: e.anchor.y + e.model.height });
    }
  }

  // ---- Labels (HTML overlay) -------------------------------------------

  function labelFor(city) {
    let node = labelNodes.get(city.id);
    if (!node) {
      const el = document.createElement('div');
      el.className = 'map-label city-label';
      const pop = document.createElement('span');
      pop.className = 'pop';
      const name = document.createElement('span');
      name.className = 'name';
      const idle = document.createElement('span');
      idle.className = 'idle-tag';
      idle.textContent = 'IDLE';
      el.append(pop, name, idle);
      labels.appendChild(el);
      node = { el, pop, name, idle, text: '', transform: '', w: 0, h: 0, spot: 'above' };
      labelNodes.set(city.id, node);
    }
    return node;
  }

  function hpFor(unit) {
    let node = hpNodes.get(unit.id);
    if (!node) {
      const el = document.createElement('div');
      el.className = 'map-hp';
      const fillEl = document.createElement('span');
      el.appendChild(fillEl);
      labels.appendChild(el);
      node = { el, fill: fillEl, transform: '', width: '' };
      hpNodes.set(unit.id, node);
    }
    return node;
  }

  function placeNode(node, p) {
    const onScreen = p.visible && p.x > -80 && p.y > -40 && p.x < viewport.width + 80 && p.y < viewport.height + 40;
    node.el.hidden = !onScreen;
    if (!onScreen) return;
    const t = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    if (t !== node.transform) {
      node.el.style.transform = t;
      node.transform = t;
    }
  }

  // Tags and health bars follow the size of the hexes on screen: small hexes
  // get a small tag (a dot instead of the word IDLE) and a bar that never
  // reaches the unit next door.
  let labelSize = '';
  function sizeLabels() {
    const hex = Math.sqrt(3) * hexSize * deps.getCamera().zoom;
    const bar = Math.round(Math.max(14, Math.min(30, hex * 0.66)));
    const size = `${hex < 40 ? 's' : hex < 56 ? 'm' : 'l'}/${bar}`;
    if (size === labelSize) return bar;
    labelSize = size;
    labels.dataset.size = size[0];
    labels.style.setProperty('--hp-w', `${bar}px`);
    for (const node of labelNodes.values()) node.w = 0;
    return bar;
  }

  // The boxes on screen of the units around a city (not the one inside it).
  function unitBoxesNear(city, frame, pose, bar) {
    const out = [];
    for (const u of frame.units) {
      if (hexDistance(u.q, u.r, city.q, city.r) > 2 || (u.q === city.q && u.r === city.r)) continue;
      const e = unitObjects.get(u.id);
      if (!e?.anchor) continue;
      const at = e.group.position;
      const foot = projectPoint(pose, viewport, { x: at.x, y: at.y, z: at.z });
      const head = projectPoint(pose, viewport, { x: at.x, y: at.y + e.model.height + 0.12, z: at.z });
      if (!foot.visible || !head.visible) continue;
      const w = Math.max(14, bar * 0.9);
      const top = head.y - (u.damaged || u.selected ? 6 : 0);
      out.push({ x: foot.x - w / 2, y: top, w, h: Math.max(4, foot.y - top) + bar * 0.2 }); // down to the front of its disc
    }
    return out;
  }

  function placeTag(node, city, e, frame, pose, bar) {
    const above = projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height + 0.15, z: e.anchor.z });
    const roof = projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height * 0.45, z: e.anchor.z });
    const { yaw } = currentRig();
    const front = projectPoint(pose, viewport, { x: e.anchor.x + Math.sin(yaw) * 0.72, y: e.anchor.y, z: e.anchor.z + Math.cos(yaw) * 0.72 });
    if (!node.w && !node.el.hidden) {
      node.w = node.el.offsetWidth;
      node.h = node.el.offsetHeight;
    }
    const { w, h } = node;
    // Bottom middle of the tag at each spot, as placeNode wants it.
    const at = { above, below: { ...front, y: front.y + h }, roof };
    if (w) {
      const corner = p => (p.visible ? { x: p.x - w / 2, y: p.y - h } : null);
      node.spot = pickTagSpot({ w, h, spots: { above: corner(at.above), below: corner(at.below), roof: corner(at.roof) }, units: unitBoxesNear(city, frame, pose, bar), current: node.spot }) || 'above';
    }
    placeNode(node, at[node.spot]);
  }

  function updateLabels(frame, pose) {
    const bar = sizeLabels();
    const seenCities = new Set();
    for (const c of frame.cities) {
      seenCities.add(c.id);
      const node = labelFor(c);
      const text = c.capital ? `${c.name} *` : c.name;
      if (node.text !== text) {
        node.name.textContent = text;
        node.text = text;
        node.w = 0;
      }
      if (node.pop.textContent !== String(c.pop)) node.pop.textContent = String(c.pop);
      if (node.idle.hidden !== !c.idle) node.w = 0;
      node.el.classList.toggle('bot', c.owner === 'bot');
      node.el.classList.toggle('human', c.owner !== 'bot');
      node.el.classList.toggle('idle', !!c.idle);
      node.idle.hidden = !c.idle;
      const e = cityObjects.get(c.id);
      if (!e?.anchor) continue;
      placeTag(node, c, e, frame, pose, bar);
    }
    for (const [id, node] of labelNodes) {
      if (!seenCities.has(id)) {
        node.el.remove();
        labelNodes.delete(id);
      }
    }
    const seenUnits = new Set();
    for (const u of frame.units) {
      if (!(u.damaged || u.selected)) continue;
      const e = unitObjects.get(u.id);
      if (!e?.anchor) continue;
      seenUnits.add(u.id);
      const node = hpFor(u);
      const pct = Math.max(0, Math.min(1, u.hpPct));
      const width = `${Math.round(pct * 100)}%`;
      if (node.width !== width) {
        node.fill.style.width = width;
        node.fill.className = pct > 0.55 ? 'ok' : pct > 0.3 ? 'mid' : 'low';
        node.width = width;
      }
      const at = e.group.position;
      placeNode(node, projectPoint(pose, viewport, { x: at.x, y: at.y + e.model.height + 0.12, z: at.z }));
    }
    // M8: a hurt camp shows its HP over the palisade.
    for (const camp of barbs ? barbs.camps() : []) {
      if (camp.remembered || !(camp.hpPct < 1)) continue;
      seenUnits.add(camp.id);
      const node = hpFor(camp);
      const pct = Math.max(0, Math.min(1, camp.hpPct));
      const width = `${Math.round(pct * 100)}%`;
      if (node.width !== width) {
        node.fill.style.width = width;
        node.fill.className = pct > 0.55 ? 'ok' : pct > 0.3 ? 'mid' : 'low';
        node.width = width;
      }
      placeNode(node, projectPoint(pose, viewport, { x: camp.at.x, y: camp.at.y + 0.85, z: camp.at.z }));
    }
    for (const [id, node] of hpNodes) {
      if (!seenUnits.has(id)) {
        node.el.remove();
        hpNodes.delete(id);
      }
    }
  }

  // ---- Camera ------------------------------------------------------------

  function limits() {
    return { ...distanceLimits(deps.getCameraLimits(), viewport, hexSize), bounds: layout?.landBounds || null, pad: 2 };
  }

  function currentRig() {
    return clampRig(rigFrom2D(deps.getCamera(), deps.getView3d(), viewport, hexSize), limits());
  }

  function commit(rig, { touched = true } = {}) {
    const r = clampRig(rig, limits());
    deps.setView3d({ yaw: r.yaw, pitch: r.pitch });
    deps.setCamera(rigTo2D(r, viewport, hexSize), { clamp: false, touched });
  }

  function canvasPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return { x: viewport.width / 2, y: viewport.height / 2 };
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function applyPose(rig) {
    const pose = poseOf(rig);
    camera.fov = pose.fovDeg;
    camera.aspect = viewport.width / Math.max(1, viewport.height);
    camera.near = pose.near;
    camera.far = Math.max(pose.far, rig.distance + 120);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.updateProjectionMatrix();
    if (layout?.radius) {
      scene.fog.near = rig.distance + layout.radius * 0.9;
      scene.fog.far = scene.fog.near + 45;
    }
    return pose;
  }

  // A smooth camera move to a hex (bot turns follow each actor). Returns
  // its length in ms, 0 when the hex is already comfortably in view. Any
  // manual camera input cancels it.
  // zone: the share of the view on each side that counts as "near the edge".
  function glideTo(q, r, ms = 360, { zone = 0.2 } = {}) {
    if (!layout || !camera) return 0;
    const p = cellPosition3d(q, r);
    const rig = currentRig();
    const sp = projectPoint(poseOf(rig), viewport, { x: p.x, y: cellAt(q, r)?.top ?? 0.25, z: p.z });
    const mx = viewport.width * zone;
    const my = viewport.height * zone;
    if (sp.visible && sp.x > mx && sp.x < viewport.width - mx && sp.y > my && sp.y < viewport.height - my * 1.4) return 0;
    const to = clampRig(centerRigOn(rig, p.x, p.z), limits());
    if (!(ms > 0) || !animOn()) {
      glide = null;
      commit(to, { touched: false });
      return 0;
    }
    glide = { from: rig, to, start: performance.now(), ms };
    deps.invalidate();
    return ms;
  }

  function stepGlide() {
    if (!glide) return;
    const t = Math.min(1, (now - glide.start) / glide.ms);
    const k = easeInOutCubic(t);
    const { from, to } = glide;
    if (t >= 1) glide = null;
    commit({ ...from, tx: from.tx + (to.tx - from.tx) * k, tz: from.tz + (to.tz - from.tz) * k }, { touched: false });
  }

  const cameraApi = {
    glideTo,
    pan(dxCss, dyCss, clientX, clientY) {
      glide = null;
      const to = canvasPoint(clientX, clientY);
      const from = { x: to.x - dxCss, y: to.y - dyCss };
      commit(panRig(currentRig(), viewport, from, to));
    },
    zoomAt(clientX, clientY, factor) {
      glide = null;
      commit(zoomRigAt(currentRig(), viewport, canvasPoint(clientX, clientY), factor, limits()));
    },
    rotate(dYaw) {
      glide = null;
      commit(rotateRig(currentRig(), dYaw));
    },
    tilt(dPitch) {
      glide = null;
      commit(tiltRig(currentRig(), dPitch));
    },
    north() {
      glide = null;
      commit({ ...currentRig(), yaw: 0, pitch: DEFAULT_PITCH });
    },
    // One answer of computeFit in render.js. wide: draw `frame` (2D world
    // bounds) as large as `rect`, the free part of the view, allows. Phones
    // keep the tappable size instead, put `focus` in the middle of it and shift
    // a little to clear the known hexes (`known`) of the `panels`.
    fit({ camera: fit2d, wide, frame, known, outline, panels, rect, focus }) {
      glide = null;
      let rig = { ...rigFrom2D(fit2d, deps.getView3d(), viewport, hexSize), pitch: DEFAULT_PITCH };
      if (wide) {
        rig = fitRigToRect(rig, viewport, { minX: frame.minX / hexSize, maxX: frame.maxX / hexSize, minZ: frame.minY / hexSize, maxZ: frame.maxY / hexSize }, rect, limits(), { outline: outline?.map(p => ({ x: p.x / hexSize, z: p.y / hexSize })) });
      } else {
        // A touch closer than the 2D fit so tilted hexes stay tappable.
        const middle = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
        rig = placeRigAt({ ...rig, distance: rig.distance / 1.1 }, viewport, focus.x / hexSize, focus.y / hexSize, middle);
        const pose = poseOf(rig);
        const spots = known.map(p => projectPoint(pose, viewport, { x: p.x / hexSize, y: GROUND_Y, z: p.y / hexSize })).filter(p => p.visible);
        const by = clearestShift(spots, panels, viewport);
        rig = panRig(rig, viewport, middle, { x: middle.x + by.x, y: middle.y + by.y });
      }
      commit(rig, { touched: false });
    },
    centerOnHex(q, r) {
      glide = null;
      const p = cellPosition3d(q, r);
      commit(centerRigOn(currentRig(), p.x, p.z));
    },
  };

  // ---- Perf watchdog -------------------------------------------------------

  function degrade() {
    degraded = true;
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    scene.traverse(node => {
      const list = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
      for (const m of list) m.needsUpdate = true;
    });
    warn('3D view: low frame rate, shadows off and resolution lowered.');
  }

  function watchdog(info) {
    if (!deps.perfWatchdog || !info?.backToBack) return;
    perfSamples.push(info.time - info.requestedAt);
    if (perfSamples.length < 30) return;
    const sorted = [...perfSamples].sort((a, b) => a - b);
    perfSamples.length = 0;
    if (sorted[15] <= 50) return;
    if (!degraded) degrade();
    else deps.onSlow?.();
  }

  // ---- Lifecycle ---------------------------------------------------------

  function onContextLost(event) {
    event.preventDefault();
    if (lost) return;
    lost = true;
    deps.onContextLost?.();
  }

  async function mount() {
    Object.assign(viewport, deps.getViewport());
    tierName = chooseTier(deps.quality, viewport);
    const tier = TIERS[tierName];
    canvas = document.createElement('canvas');
    canvas.id = 'arena3d';
    canvas.className = 'arena-canvas';
    canvas.setAttribute('aria-label', '3D hex map. Drag to pan, right drag or two fingers to rotate and tilt, wheel or pinch to zoom, click or tap to select.');
    container.insertBefore(canvas, labels);
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: tier.antialias, powerPreference: 'default', alpha: false });
    } catch (error) {
      canvas.remove();
      canvas = null;
      throw error;
    }
    canvas.addEventListener('webglcontextlost', onContextLost);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.pixelRatioCap));
    renderer.setSize(Math.max(1, viewport.width), Math.max(1, viewport.height), false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    buildStatic();
    lib = createModelLibrary({ onChange: () => deps.invalidate(), warn });
    await lib.loadManifest();
    buildTerrain(deps.buildFrame());
    mounted = true;
  }

  function unmount() {
    mounted = false;
    clearFx();
    works?.dispose();
    works = null;
    barbs?.dispose();
    barbs = null;
    if (canvas) canvas.removeEventListener('webglcontextlost', onContextLost);
    for (const id of [...unitObjects.keys()]) removeEntry(unitObjects, id);
    for (const id of [...cityObjects.keys()]) removeEntry(cityObjects, id);
    for (const mesh of propMeshes) mesh.dispose();
    terrain?.dispose();
    terrain = null;
    for (const mesh of borderMeshes) mesh.geometry.dispose();
    borderMeshes = [];
    for (const k of Object.keys(borderMaterials)) delete borderMaterials[k];
    propMeshes = [];
    propMaterial = null;
    fogLayer = null;
    for (const obj of owned) obj.dispose?.();
    owned.clear();
    lib?.dispose();
    if (sun?.shadow?.map) sun.shadow.map.dispose();
    if (renderer) {
      renderer.dispose();
      // Free the GPU context now (browsers cap live contexts), unless it is
      // already gone.
      if (!lost && !renderer.getContext().isContextLost()) {
        try { renderer.forceContextLoss(); } catch { /* already lost */ }
      }
    }
    renderer = null;
    scene = null;
    if (canvas) canvas.remove();
    canvas = null;
    for (const node of labelNodes.values()) node.el.remove();
    for (const node of hpNodes.values()) node.el.remove();
    labelNodes.clear();
    hpNodes.clear();
  }

  // Returns what keeps the board moving: { active } while a walk, blow,
  // pulse, glide or the like is running (render again next frame), and
  // { ambient } when only the idle life is left (the game redraws it at a
  // lower rate). Both false with motion off.
  function render(frame, info) {
    if (!mounted || lost || !renderer) return { active: false, ambient: false };
    lastFrame = frame;
    lastNow = now || performance.now();
    now = Number.isFinite(info?.time) ? info.time : performance.now();
    absorbStall(stallShift(now - lastNow));
    const mode = deps.getMotion ? deps.getMotion() : 'off';
    if (mode !== motionMode) {
      motionMode = mode;
      if (!animates(mode)) clearFx();
    }
    cityKeys = new Set(frame.cities.map(c => key(c.q, c.r)));
    takeFx();
    stepGlide();
    if (frame.mapVersion !== mapVersion) {
      buildTerrain(frame);
      mapVersion = frame.mapVersion;
    }
    const nextFog = frame.fogSignature || '';
    updateGround(frame);
    if (frame.ownerSignature !== ownerSignature || nextFog !== fogSig) {
      buildBorders(frame);
      fogLayer.update(layout.cells, frame.fog ? (q, r) => statusOf(frame, q, r) : null);
      ownerSignature = frame.ownerSignature;
      fogSig = nextFog;
    }
    reconcileCities(frame);
    reconcileUnits(frame);
    updateDying();
    updatePulses();
    const on = animOn();
    works.update(frame, layout, { cellAt, heightAt: terrain.heightAt, statusOf, cityKeys, now, mode: motionMode, on });
    const worksGrowing = works.tick(now, on, motionMode);
    barbs.update(frame, layout, { cellAt, heightAt: terrain.heightAt, statusOf, now, on });
    barbs.tick(now, on);
    if (on) {
      fogLayer.drift(now);
      terrain.drift(now / 1000);
    }
    const occupants = propOccupants(frame);
    // Props follow what is known (not what is visible this turn).
    const occupied = `${occupantSignature(occupants)}|${nextFog.replace(/s/g, 'v')}|${frame.worksSignature || ''}`;
    if (propsVersion !== lib.version || occupied !== propSignature) {
      buildProps(occupants, frame);
      propSignature = occupied;
    }
    updateHighlights(frame);
    updateOccupants(frame);
    const shadowKey = `${mapVersion}|${lib.version}|${propSignature}|${frame.units.map(u => `${u.id}:${u.q},${u.r}:${u.working ? 1 : 0}`).join(';')}|${frame.cities.map(c => `${c.id}:${c.owner}`).join(';')}|${frame.campsSignature || ''}|${frame.resourcesSignature || ''}`;
    const active = on && (fx.walks.size > 0 || fx.lunges.size > 0 || fx.shakes.size > 0 || fx.dying.length > 0
      || fx.pulses.length > 0 || fx.pops.length > 0 || fx.spawns.size > 0 || fx.deaths.size > 0 || !!glide || worksGrowing);
    if (renderer.shadowMap.enabled && (shadowKey !== shadowSignature || ((active || (on && workingInSight(frame))) && tierName === 'high'))) {
      renderer.shadowMap.needsUpdate = true;
      shadowSignature = shadowKey;
    }
    const pose = applyPose(currentRig());
    renderer.render(scene, camera);
    updateLabels(frame, pose);
    updatePops(pose);
    watchdog(info);
    if (firstFrame) {
      firstFrame = false;
      lib.startLoading();
    }
    return { active, ambient: on };
  }

  function workingInSight(frame) {
    return frame.units.some(u => u.working);
  }

  function pickCanvas(point) {
    if (!layout) return null;
    const pose = poseOf(currentRig());
    return pickHex(screenRay(pose, viewport, point), layout, occupants);
  }

  return {
    kind: '3d',
    get canvas() { return canvas; },
    camera: cameraApi,
    mount,
    unmount,
    resize(next) {
      viewport.width = next.width;
      viewport.height = next.height;
      viewport.dpr = next.dpr || 1;
      if (renderer) renderer.setSize(Math.max(1, next.width), Math.max(1, next.height), false);
    },
    render,
    pickClient(clientX, clientY) {
      if (!canvas) return null;
      const hit = pickCanvas(canvasPoint(clientX, clientY));
      return hit ? { q: hit.q, r: hit.r } : null;
    },
    // Client position of a hex: its top centre when that point picks the
    // hex, else the nearest point of the hex (toward the camera) that does,
    // so tests and tools never click a model standing in front of it.
    hexToClient(q, r) {
      if (!canvas) return null;
      const cell = cellAt(q, r);
      const p = cellPosition3d(q, r);
      const top = cell ? cell.top : 0.25;
      const rect = canvas.getBoundingClientRect();
      const rig = currentRig();
      const pose = poseOf(rig);
      const toward = { x: Math.sin(rig.yaw), z: Math.cos(rig.yaw) };
      const side = { x: Math.cos(rig.yaw), z: -Math.sin(rig.yaw) };
      const candidates = [[0, 0], [0.45, 0], [0.6, 0], [0.4, 0.3], [0.4, -0.3], [0.25, 0.45], [0.25, -0.45], [-0.3, 0.3], [-0.3, -0.3]];
      let first = null;
      for (const [f, s] of candidates) {
        const world = { x: p.x + toward.x * f + side.x * s, y: top, z: p.z + toward.z * f + side.z * s };
        const sp = projectPoint(pose, viewport, world);
        if (!sp.visible) continue;
        if (!first) first = sp;
        const hit = pickCanvas(sp);
        if (hit && hit.q === q && hit.r === r) return { x: rect.left + sp.x, y: rect.top + sp.y };
      }
      return first ? { x: rect.left + first.x, y: rect.top + first.y } : null;
    },
    // Where the in-map cards hang: a point `lift` world units (hex radii)
    // above the hex top, in CSS px relative to the canvas, plus the on-screen
    // size of one hex radius at that spot.
    anchorClient(q, r, lift = 0) {
      if (!canvas) return null;
      const cell = cellAt(q, r);
      const p = cellPosition3d(q, r);
      const top = cell ? cell.top : 0.25;
      const rig = currentRig();
      const pose = poseOf(rig);
      const at = projectPoint(pose, viewport, { x: p.x, y: top + lift, z: p.z });
      const side = projectPoint(pose, viewport, { x: p.x + Math.cos(rig.yaw), y: top + lift, z: p.z - Math.sin(rig.yaw) });
      return { x: at.x, y: at.y, scale: Math.hypot(side.x - at.x, side.y - at.y), visible: !!at.visible };
    },
    loseContext() {
      const ext = renderer?.getContext()?.getExtension('WEBGL_lose_context');
      if (ext) ext.loseContext();
      return !!ext;
    },
    info() {
      if (!renderer) return null;
      return {
        tier: tierName,
        degraded,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        pixelRatio: renderer.getPixelRatio(),
        units: unitObjects.size,
        cities: cityObjects.size,
        modelHeights: lib ? lib.templateHeights() : {},
        works: works ? works.info() : null,
        barbarians: barbs ? barbs.info() : null,
      };
    },
    get lastFrame() { return lastFrame; },
    // Finish every running animation at once (tap to skip, Fast toggle).
    skipFx() {
      clearFx();
      deps.invalidate();
    },
    // Debug: what is animating and where each drawn unit model stands now.
    motionInfo() {
      const positions = {};
      for (const [id, e] of unitObjects) {
        positions[id] = {
          x: e.group.position.x,
          y: e.group.position.y,
          z: e.group.position.z,
          yaw: e.group.rotation.y,
          moving: !!e.moving,
          animated: !!e.model.animator,
          // Procedural workers: the tool arm and a leg, to check they move.
          arm: e.model.rig?.arm ? e.model.rig.arm.rotation.x : null,
          leg: e.model.rig?.legL ? e.model.rig.legL.rotation.x : null,
        };
      }
      return {
        mode: motionMode,
        walks: fx.walks.size,
        lunges: fx.lunges.size,
        dying: fx.dying.length,
        pulses: fx.pulses.length,
        pops: fx.pops.length,
        gliding: !!glide,
        positions,
      };
    },
  };
}

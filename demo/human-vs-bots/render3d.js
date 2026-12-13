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
  fitRig,
  panRig,
  poseOf,
  rigFrom2D,
  rigTo2D,
  rotateRig,
  tiltRig,
  zoomRigAt,
} from './camera3d.js';
import { fogStatus } from './fog.js';
import { key } from './hex.js';
import { createModelLibrary, PROP_PART_IDS } from './models3d.js';
import { pickHex, projectPoint, screenRay } from './pick3d.js';
import {
  borderEdges,
  borderQuad,
  cellPosition3d,
  cityAnchor,
  createLayout,
  darken,
  fogCellLook,
  glbPropPlacement,
  propsFor,
  PROP_MAX_OFFSET,
  PRISM_BOTTOM,
  PRISM_SCALE,
  SIDE_COLORS,
  sideColor,
  unitAnchor,
} from './scene-layout.js';

const OVERLAY_Y = 0.015;
const UNIT_RADIUS = 0.45;
const UNIT_SCALE = 1.25;
const CITY_RADIUS = 0.6;
const HIGHLIGHT_CAPACITY = 12;
const SPAWN_YAW = Math.PI / 4;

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
  high: { pixelRatioCap: 2, antialias: true, shadowSize: 2048 },
  low: { pixelRatioCap: 1.5, antialias: false, shadowSize: 1024 },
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
  let landMesh = null;
  let waterMesh = null;
  let landIndex = [];
  let waterIndex = [];
  let borderMeshes = [];
  let propMeshes = [];
  let ocean = null;
  let sun = null;
  let shadowSignature = '';
  const unitObjects = new Map();
  const cityObjects = new Map();
  const labelNodes = new Map();
  const hpNodes = new Map();
  let lastFrame = null;
  let occupants = [];
  const perfSamples = [];

  // Shared geometries and materials.
  let prismGeometry;
  let discGeometry;
  let discMaterials;
  let hl;

  function disposeObjectTree(object) {
    object.traverse(node => {
      if (node.isInstancedMesh) node.dispose();
    });
  }

  function makePrismGeometry() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
    // Vertex colours: tops full, sides darker, bottom darkest. One draw call.
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      let shade = 0.75;
      const ny = g.attributes.normal.getY(i);
      if (ny > 0.5 && y > 0) shade = 1;
      else if (ny < -0.5) shade = 0.55;
      colors[i * 3] = shade;
      colors[i * 3 + 1] = shade;
      colors[i * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.clearGroups();
    return g;
  }

  function flatGeometry(g) {
    g.rotateX(-Math.PI / 2);
    return g;
  }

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

  function makeHighlightPool(geometry, material) {
    const mesh = new THREE.InstancedMesh(geometry, material, HIGHLIGHT_CAPACITY);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  }

  function buildStatic() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b2a47');
    scene.fog = new THREE.Fog('#0b2a47', 40, 90);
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

    prismGeometry = track(makePrismGeometry());
    discGeometry = track(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 16));
    discMaterials = {
      human: track(new THREE.MeshLambertMaterial({ color: SIDE_COLORS.human, emissive: SIDE_COLORS.human, emissiveIntensity: 0.25 })),
      bot: track(new THREE.MeshLambertMaterial({ color: SIDE_COLORS.bot, emissive: SIDE_COLORS.bot, emissiveIntensity: 0.25 })),
      humanActed: track(new THREE.MeshLambertMaterial({ color: darken(SIDE_COLORS.human, 0.45) })),
      botActed: track(new THREE.MeshLambertMaterial({ color: darken(SIDE_COLORS.bot, 0.45) })),
    };

    const oceanGeometry = track(flatGeometry(new THREE.PlaneGeometry(400, 400)));
    ocean = new THREE.Mesh(oceanGeometry, track(new THREE.MeshLambertMaterial({ color: '#1d4f78' })));
    ocean.position.y = 0.02;
    scene.add(ocean);

    const hexFill = track(flatGeometry(new THREE.CircleGeometry(0.82, 6, Math.PI / 6)));
    const hexOutline = track(flatGeometry(new THREE.RingGeometry(0.72, 0.84, 6, 1, Math.PI / 6)));
    const attackRing = track(flatGeometry(new THREE.RingGeometry(0.55, 0.7, 24)));
    const selectRing = track(flatGeometry(new THREE.RingGeometry(0.46, 0.56, 24)));
    const cityRing = track(flatGeometry(new THREE.RingGeometry(0.76, 0.88, 32)));
    hl = {
      move: makeHighlightPool(hexFill, overlayMaterial('#a7f3d0', 0.38)),
      capture: makeHighlightPool(hexFill, overlayMaterial('#fbbf24', 0.5)),
      attack: makeHighlightPool(attackRing, overlayMaterial('#f87171', 0.95)),
      conquer: makeHighlightPool(hexOutline, overlayMaterial('#fbbf24', 0.95)),
      selected: new THREE.Mesh(selectRing, overlayMaterial('#fde68a', 0.95)),
      city: new THREE.Mesh(cityRing, overlayMaterial(SIDE_COLORS.human, 0.95)),
    };
    for (const m of [hl.selected, hl.city]) {
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
    }
  }

  // ---- Board: terrain, borders, props ------------------------------------

  function cellAt(q, r) {
    return layout?.byKey[key(q, r)] || null;
  }

  function buildTerrain(frame) {
    for (const mesh of [landMesh, waterMesh]) {
      if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
      }
    }
    layout = createLayout(frame.cells);
    const land = layout.cells.filter(c => c.terrain !== 'water');
    const water = layout.cells.filter(c => c.terrain === 'water');
    const landMaterial = track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const waterMaterial = track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    landMesh = new THREE.InstancedMesh(prismGeometry, landMaterial, Math.max(1, land.length));
    waterMesh = new THREE.InstancedMesh(prismGeometry, waterMaterial, Math.max(1, water.length));
    landMesh.receiveShadow = true;
    waterMesh.receiveShadow = false;
    const m = new THREE.Matrix4();
    const place = (mesh, list) => {
      list.forEach((c, i) => {
        const h = c.top - PRISM_BOTTOM;
        m.compose(
          new THREE.Vector3(c.x, PRISM_BOTTOM + h / 2, c.z),
          new THREE.Quaternion(),
          new THREE.Vector3(PRISM_SCALE, h, PRISM_SCALE),
        );
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, new THREE.Color(c.color));
      });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    place(landMesh, land);
    place(waterMesh, water);
    landIndex = land;
    waterIndex = water;
    scene.add(landMesh);
    scene.add(waterMesh);

    // Ocean, fog and the sun's shadow box are fitted once per map.
    const b = layout.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const radius = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 1;
    ocean.position.set(cx, 0.02, cz);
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
    ownerSignature = null;
    propsVersion = -1;
  }

  function statusOf(frame, q, r) {
    return frame.fog ? fogStatus(frame.fog, q, r) : 'visible';
  }

  // Colours (owner tint, fog) and prism heights: an unknown hex is a flat
  // dark prism, a seen one is dimmed.
  function tintTerrain(frame) {
    if (!landMesh) return;
    const c = new THREE.Color();
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const paint = (mesh, list) => {
      list.forEach((cell, i) => {
        const src = frame.mapByKey?.[key(cell.q, cell.r)];
        const look = fogCellLook({ terrain: cell.terrain, owner: src?.owner }, statusOf(frame, cell.q, cell.r));
        c.set(look.color);
        mesh.setColorAt(i, c);
        const h = look.top - PRISM_BOTTOM;
        m.compose(pos.set(cell.x, PRISM_BOTTOM + h / 2, cell.z), rot, scale.set(PRISM_SCALE, h, PRISM_SCALE));
        mesh.setMatrixAt(i, m);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
    };
    paint(landMesh, landIndex);
    if (waterMesh) paint(waterMesh, waterIndex);

    for (const mesh of borderMeshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    borderMeshes = [];
    const edges = borderEdges(frame.cells, frame.mapByKey || {}).filter(e => statusOf(frame, e.q, e.r) !== 'unknown');
    for (const owner of ['human', 'bot']) {
      const mine = edges.filter(e => e.owner === owner);
      if (!mine.length) continue;
      const positions = new Float32Array(mine.length * 6 * 3);
      let o = 0;
      for (const e of mine) {
        const top = (cellAt(e.q, e.r)?.top ?? 0.25) + 0.012;
        const [a0, b0, b1, a1] = borderQuad(e.q, e.r, e.edge);
        for (const p of [a0, b0, b1, a0, b1, a1]) {
          positions[o++] = p.x;
          positions[o++] = top;
          positions[o++] = p.z;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = owner === 'human' ? borderMaterial('human') : borderMaterial('bot');
      const mesh = new THREE.Mesh(g, material);
      mesh.renderOrder = 1;
      scene.add(mesh);
      borderMeshes.push(mesh);
    }
  }

  const borderMaterials = {};
  function borderMaterial(owner) {
    if (!borderMaterials[owner]) {
      borderMaterials[owner] = track(new THREE.MeshBasicMaterial({
        color: owner === 'human' ? '#60a5fa' : '#f87171',
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }));
    }
    return borderMaterials[owner];
  }

  // What stands on each hex, for prop placement: 'city', or a unit and the
  // way it faces (its group yaw, set by reconcileUnits).
  function propOccupants(frame) {
    const out = new Map();
    for (const u of frame.units) {
      const e = unitObjects.get(u.id);
      out.set(key(u.q, u.r), { facing: e ? e.group.rotation.y : null });
    }
    for (const c of frame.cities) out.set(key(c.q, c.r), 'city');
    return out;
  }

  function occupantSignature(occupants) {
    const parts = [];
    for (const [k, v] of occupants) parts.push(`${k}:${v === 'city' ? 'c' : Math.round((v.facing ?? 0) * 100)}`);
    return parts.sort().join(';');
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
      const occupant = occupants.get(key(cell.q, cell.r)) || null;
      if (occupant === 'city') continue;
      const glbId = cell.terrain === 'forest' ? 'prop-forest' : cell.terrain === 'hill' ? 'prop-hill' : cell.terrain === 'desert' ? 'prop-desert' : null;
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
        byPart.get(p.part).push({ cell, p: { ...p, dx: p.dx * k, dz: p.dz * k } });
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [partId, list] of byPart) {
      const mesh = new THREE.InstancedMesh(lib.propGeometry(partId), lib.propMaterial(), list.length);
      list.forEach(({ cell, p }, i) => {
        q.setFromAxisAngle(up, p.yaw);
        m.compose(new THREE.Vector3(cell.x + p.dx, cell.top, cell.z + p.dz), q, new THREE.Vector3(p.scale, p.scale, p.scale));
        mesh.setMatrixAt(i, m);
      });
      mesh.castShadow = true;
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
        const mesh = new THREE.InstancedMesh(node.geometry, node.material, list.length);
        list.forEach(({ cell, p }, i) => {
          q.setFromAxisAngle(up, p.yaw);
          m.compose(new THREE.Vector3(cell.x + p.dx, cell.top, cell.z + p.dz), q, new THREE.Vector3(p.scale, p.scale, p.scale)).multiply(local);
          mesh.setMatrixAt(i, m);
        });
        mesh.castShadow = true;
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
    map.delete(id);
  }

  function reconcileUnits(frame) {
    const seen = new Set();
    for (const u of frame.units) {
      seen.add(u.id);
      let entry = unitObjects.get(u.id);
      const wantGlb = lib.hasTemplate(u.modelId);
      if (entry && (entry.modelId !== u.modelId || (wantGlb && entry.model.source !== 'glb'))) {
        removeEntry(unitObjects, u.id);
        entry = null;
      }
      if (!entry) {
        const group = new THREE.Group();
        const disc = new THREE.Mesh(discGeometry, discMaterials[u.kind === 'bot' ? 'bot' : 'human']);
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
        group.rotation.y = u.kind === 'bot' ? -SPAWN_YAW : SPAWN_YAW;
        scene.add(group);
        entry = { group, disc, model, modelId: u.modelId, q: u.q, r: u.r, acted: u.acted };
        unitObjects.set(u.id, entry);
      }
      if (entry.q !== u.q || entry.r !== u.r) {
        const a = cellPosition3d(entry.q, entry.r);
        const b = cellPosition3d(u.q, u.r);
        entry.group.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        entry.q = u.q;
        entry.r = u.r;
      }
      if (entry.acted !== u.acted) {
        entry.acted = u.acted;
        lib.setActed(entry.model, u.acted);
      }
      entry.disc.material = discMaterials[(u.kind === 'bot' ? 'bot' : 'human') + (u.acted ? 'Acted' : '')];
      const terrain = cellAt(u.q, u.r)?.terrain || 'plains';
      const a = unitAnchor(u.q, u.r, terrain, { onCity: u.onCity });
      entry.group.position.set(a.x, a.y, a.z);
      entry.anchor = a;
    }
    for (const id of [...unitObjects.keys()]) if (!seen.has(id)) removeEntry(unitObjects, id);
  }

  function reconcileCities(frame) {
    const seen = new Set();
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
        const model = lib.createObject(modelId);
        group.add(model.object);
        scene.add(group);
        entry = { group, model, modelId };
        cityObjects.set(c.id, entry);
      }
      const a = cityAnchor(c.q, c.r, cellAt(c.q, c.r)?.terrain || 'plains');
      entry.group.position.set(a.x, a.y, a.z);
      // Each era makes the city a little larger.
      entry.group.scale.setScalar(1 + 0.08 * (c.era || 0));
      entry.anchor = a;
    }
    for (const id of [...cityObjects.keys()]) if (!seen.has(id)) removeEntry(cityObjects, id);
  }

  function updateHighlights(frame) {
    const h = frame.highlights;
    const m = new THREE.Matrix4();
    const fill = (mesh, list) => {
      const n = Math.min(list.length, HIGHLIGHT_CAPACITY);
      for (let i = 0; i < n; i++) {
        const c = cellAt(list[i].q, list[i].r);
        const p = cellPosition3d(list[i].q, list[i].r);
        m.makeTranslation(p.x, (c?.top ?? 0.25) + OVERLAY_Y, p.z);
        mesh.setMatrixAt(i, m);
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    };
    fill(hl.move, h.move.filter(x => !x.capture));
    fill(hl.capture, h.move.filter(x => x.capture));
    fill(hl.attack, h.attack);
    fill(hl.conquer, h.conquer);
    const sel = frame.units.find(u => u.selected);
    hl.selected.visible = !!sel;
    if (sel) {
      const e = unitObjects.get(sel.id);
      if (e?.anchor) hl.selected.position.set(e.anchor.x, e.anchor.y + OVERLAY_Y + 0.03, e.anchor.z);
    }
    const city = frame.cities.find(c => c.selected);
    hl.city.visible = !!city;
    if (city) {
      const e = cityObjects.get(city.id);
      if (e?.anchor) hl.city.position.set(e.anchor.x, e.anchor.y + OVERLAY_Y, e.anchor.z);
      hl.city.material.color.set(sideColor(city.owner));
    }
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
      node = { el, pop, name, idle, text: '', transform: '' };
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

  function updateLabels(frame, pose) {
    const seenCities = new Set();
    for (const c of frame.cities) {
      seenCities.add(c.id);
      const node = labelFor(c);
      const text = c.capital ? `${c.name} *` : c.name;
      if (node.text !== text) {
        node.name.textContent = text;
        node.text = text;
      }
      if (node.pop.textContent !== String(c.pop)) node.pop.textContent = String(c.pop);
      node.el.classList.toggle('bot', c.owner === 'bot');
      node.el.classList.toggle('human', c.owner !== 'bot');
      node.el.classList.toggle('idle', !!c.idle);
      node.idle.hidden = !c.idle;
      const e = cityObjects.get(c.id);
      if (!e?.anchor) continue;
      placeNode(node, projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height + 0.15, z: e.anchor.z }));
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
      placeNode(node, projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height + 0.12, z: e.anchor.z }));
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

  const cameraApi = {
    pan(dxCss, dyCss, clientX, clientY) {
      const to = canvasPoint(clientX, clientY);
      const from = { x: to.x - dxCss, y: to.y - dyCss };
      commit(panRig(currentRig(), viewport, from, to));
    },
    zoomAt(clientX, clientY, factor) {
      commit(zoomRigAt(currentRig(), viewport, canvasPoint(clientX, clientY), factor, limits()));
    },
    rotate(dYaw) {
      commit(rotateRig(currentRig(), dYaw));
    },
    tilt(dPitch) {
      commit(tiltRig(currentRig(), dPitch));
    },
    north() {
      commit({ ...currentRig(), yaw: 0, pitch: DEFAULT_PITCH });
    },
    // frame: 2D world bounds to keep in view (the explored area); without
    // it a wide fit frames the whole island.
    fit(fit2d, { wide = true, frame = null } = {}) {
      const framed = frame
        ? { minX: frame.minX / hexSize, maxX: frame.maxX / hexSize, minZ: frame.minY / hexSize, maxZ: frame.maxY / hexSize }
        : layout?.landBounds;
      let rig = fitRig(fit2d, deps.getView3d(), viewport, hexSize, { bounds: wide ? framed : null, margin: 16 });
      // Phones: a touch closer than the 2D fit so tilted hexes stay tappable.
      if (!wide) rig = { ...rig, distance: rig.distance / 1.1 };
      commit(rig, { touched: false });
    },
    centerOnHex(q, r) {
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
    if (canvas) canvas.removeEventListener('webglcontextlost', onContextLost);
    for (const id of [...unitObjects.keys()]) removeEntry(unitObjects, id);
    for (const id of [...cityObjects.keys()]) removeEntry(cityObjects, id);
    for (const mesh of [landMesh, waterMesh, ...propMeshes, hl?.move, hl?.capture, hl?.attack, hl?.conquer]) {
      if (mesh) mesh.dispose();
    }
    for (const mesh of borderMeshes) mesh.geometry.dispose();
    borderMeshes = [];
    propMeshes = [];
    landMesh = null;
    waterMesh = null;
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

  function render(frame, info) {
    if (!mounted || lost || !renderer) return;
    lastFrame = frame;
    if (frame.mapVersion !== mapVersion) {
      buildTerrain(frame);
      mapVersion = frame.mapVersion;
    }
    const nextFog = frame.fogSignature || '';
    if (frame.ownerSignature !== ownerSignature || nextFog !== fogSig) {
      tintTerrain(frame);
      ownerSignature = frame.ownerSignature;
      fogSig = nextFog;
    }
    reconcileCities(frame);
    reconcileUnits(frame);
    const occupants = propOccupants(frame);
    // Props follow what is known (not what is visible this turn).
    const occupied = `${occupantSignature(occupants)}|${nextFog.replace(/s/g, 'v')}`;
    if (propsVersion !== lib.version || occupied !== propSignature) {
      buildProps(occupants, frame);
      propSignature = occupied;
    }
    updateHighlights(frame);
    updateOccupants(frame);
    const shadowKey = `${mapVersion}|${lib.version}|${propSignature}|${frame.units.map(u => `${u.id}:${u.q},${u.r}`).join(';')}|${frame.cities.map(c => `${c.id}:${c.owner}`).join(';')}`;
    if (shadowKey !== shadowSignature && renderer.shadowMap.enabled) {
      renderer.shadowMap.needsUpdate = true;
      shadowSignature = shadowKey;
    }
    const pose = applyPose(currentRig());
    renderer.render(scene, camera);
    updateLabels(frame, pose);
    watchdog(info);
    if (firstFrame) {
      firstFrame = false;
      lib.startLoading();
    }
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
      };
    },
    get lastFrame() { return lastFrame; },
  };
}

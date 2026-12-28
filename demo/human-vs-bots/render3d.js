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
  fillView, fitRigToRect,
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
import { createInk, LAID } from './tinta3d.js';
import { createFogLayer } from './fog3d.js';
import { pickTagSpot, tagHides, tagInside, tagPast, tagUnder } from './map-tags.js';
import { hexDistance, key } from './hex.js';
import { createModelLibrary } from './models3d.js';
import {
  animates,
  deathPose,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  angleGap,
  bodyLean,
  clipMsFor,
  createBrakes,
  createWalk,
  GAITS,
  gaitOf,
  hexOn,
  hitShake,
  idleBob,
  LEG_REACH,
  LEG_TURN,
  lungeImpactAt,
  lungeOffset,
  machineRock,
  pulseRing,
  ROCK_MS,
  stallShift,
  stepHop,
  strideSwing,
  timingFor,
  turnToward,
  walkDuration,
  WORK_DOWN,
  workDust,
  workPhase,
  workSwing,
} from './motion.js';
import { createTerrainLayer } from './terrain3d.js';
import { createEscort } from './uncover.js';
import { groundOf } from './ground.js';
import { createPropsLayer } from './props3d.js';
import { createDaylight, NOON } from './luz3d.js';
import { campShape } from './pertrechos.js';
import { livingMaterial, sky } from './vida3d.js';
import { createWorksLayer } from './works3d.js';
import { createFaunaLayer } from './fauna3d.js';
import { createPlacesLayer, DECK } from './parajes3d.js';
import { createTownLayer } from './pueblos3d.js';
import { createBarbarianLayer, MARKER_BOX } from './barbarians3d.js';
import { FLAG_FONT, flagShape, PIGMENT, pullAt, siegeShape, tracksOf } from './huellas.js';
import { createDust, createTracks } from './huellas3d.js';
import { pickHex, pickSpot, projectPoint, screenRay } from './pick3d.js';
import { paint as paintPortraits } from './retratos3d.js';
import { cityName, t as say } from './textos.js';
import {
  cellPosition3d,
  createLayout,
  GROUND_Y,
  hexAtPoint,
  mixColor,
  SIDE_COLORS,
  terrainStyle,
  unitAnchor,
  WATER_Y,
} from './scene-layout.js';

// A shorter move than this is not worth it: the map stays where the player left it.
const SETTLE_PX = 36;

const UNIT_RADIUS = 0.45;
const UNIT_SCALE = 1.5;
const FOOT = 0.29; // the base of a piece, in hex radii
const CITY_RADIUS = 0.66;
// Whoever stands looks a little to one side of whoever plays, people to the east and
// machines to the west, and no two of them the same.
const standingYaw = u => (u.kind === 'bot' ? -1 : 1) * (0.16 + 0.62 * ((u.id * 0.618) % 1));
// Nobody on foot is left with its back to us: it turns, up to this much to the side.
const SIDEWAYS = 0.72;
const showing = yaw => Math.min(SIDEWAYS, Math.max(-SIDEWAYS, Math.atan2(Math.sin(yaw), Math.cos(yaw))));
// Several that came the same way do not end up in a row, like toys out of one box.
const askew = u => ((u.id * 0.618) % 1 - 0.5) * 0.8;
// How each one stands: turns of the head and the arms, in radians, as one sees it.
const STANCES = {
  bot: [
    { Head: [0, 0.3, 0] },
    { Head: [0, -0.34, 0.08], R_Upperarm: [-1.35, 0, -0.25] }, // the saw held out
    { Head: [0, 0.1, -0.16], L_Upperarm: [-0.15, 0, 0.75], R_Upperarm: [-0.15, 0, -0.75] }, // arms wide
    { Head: [-0.2, 0.22, 0.06], L_Upperarm: [-1.15, 0, 0.3] }, // the other one out
    { Head: [0.14, -0.12, 0.05], R_Upperarm: [-2.2, 0, -0.3], L_Upperarm: [-0.1, 0, 0.35] }, // the saw up high
  ],
  human: [
    { Head: [0, 0.16, 0] },
    { Head: [0, -0.26, 0.06], R_Upperarm: [-0.28, 0, -0.34] },
    { Head: [0, 0.34, -0.08], L_Upperarm: [-0.42, 0, 0.1] },
  ],
};
const BADLY_HURT = 0.6;
const SPAWN_MS = 420;
const POP_MS = 1000;
const SHADOW_EVERY = 3;
const SHADOW_SELDOM = 5; // where the frames run a little late
const LATE = 17.6; // ms from one frame to the next, on average
// The attack clips take 1.8 s: played this much faster, the blow comes with the
// damage.
const STRIKE_PACE = 2.6;
const STRIKE_MS = 700;
// The share of the warrior model's height that is its plinth.
const PLINTH = 0.0615;
// What the legs of a rigged model do more of than their walk clip.
const SMALL_BONES = /Index|Mid|Ring|Pinky|Thumb|Eye|Facial/;
// How far from the middle of a token no cut of the ring falls.
const TOKEN_ROOM = 0.24;
const LEG_BONES = ['L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf', 'L_Upperarm', 'R_Upperarm'];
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

export const TIERS = {
  high: { pixelRatioCap: 2, pixels: 4.8e6, samples: 4, shadowSize: 2048, rings: 9 },
  low: { pixelRatioCap: 2.5, pixels: 1.9e6, samples: 0, shadowSize: 1024, rings: 6 },
};

/**
 * Pixels of the picture for each one of CSS. The line of a print has to be clean
 * next to the letters of the page, so a screen of one gets up to two; a large
 * window gets what it can pay for (`pixels`), never less than a screen of its own
 * up to 1.5. eased: how many times it was asked to give way (brakes).
 */
export function pixelRatioFor(tier, { width, height, dpr = 1 }, eased = 0) {
  const pays = Math.sqrt(tier.pixels / Math.max(1, width * height));
  const wanted = Math.min(tier.pixelRatioCap, Math.max(dpr, 2), Math.max(pays, Math.min(dpr, 1.5), 1));
  return Math.round((eased > 1 ? 1 : eased ? Math.max(1, wanted * 0.7) : wanted) * 100) / 100;
}

// deps: { container, labels, hexSize, getCamera, setCamera, getView3d,
//         setView3d, getCameraLimits, getViewport, buildFrame, invalidate,
//         onContextLost, onSlow, quality, perfWatchdog, warn }
export function createRenderer3D(deps) {
  const { container, labels, hexSize } = deps;
  const warn = deps.warn || ((...a) => console.warn(...a));
  const viewport = { width: 1, height: 1, dpr: 1 };
  let canvas = null;
  let renderer = null;
  let press = null; // prints the board in ink (tinta3d.js)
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
  let terrain = null; // the land, the sea, the rivers and the borders (terrain3d.js)
  let groundSignature = null;
  let sun = null;
  let light = null; // the hour of the day (luz3d.js)
  let campMaterial = null; // the tent of whoever stays at a place (pertrechos.js)
  const campShapes = {};
  let shadowSignature = '';
  let shadowMoving = false; // something walked or fought in the last frame
  let shadowWait = 0; // frames since the shadows were last drawn
  let rhythm = 16.7; // ms from one frame to the next, of late
  const brakes = createBrakes(3);
  let worked = 0; // ms the last frame took to work out
  const unitObjects = new Map();
  let towns = null; // the cities (pueblos3d.js)
  let fauna = null; // herds and birds (fauna3d.js)
  let places = null; // what somebody left on the island (parajes3d.js)
  const labelNodes = new Map();
  const hpNodes = new Map();
  let lastFrame = null;
  let occupants = [];
  const groundSeen = { from: '', at: new Map() }; // answers of groundAt
  const perfSamples = [];

  // Motion (see motion.js): what is animating right now. Game rules are
  // already applied; these only move models between the old and new state.
  const fx = {
    steps: new Map(), // unitId -> path it is about to walk
    walks: new Map(), // unitId -> { walk, start }
    rocks: new Map(), // unitId -> when a machine stopped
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
  // What of the map is drawn while somebody walks (uncover.js).
  const escort = createEscort();
  // Ambient life.
  let smokeGeometry = null;
  let pulseGeometry = null;
  // Roads, farms, mines and work sites (works3d.js).
  let works = null;
  // Trees, rocks and the like (props3d.js).
  let props = null;
  // The dark sheet over the unexplored area (fog3d.js).
  let fogLayer = null;
  // Raider camps and resource markers (barbarians3d.js, M8).
  let barbs = null;
  let dustMaterial = null;
  let chipMaterial = null;

  // Shared geometries and materials.
  let footGeometry;
  let footMaterials;
  // The marks on the ground and the dust of the steps (huellas3d.js).
  let tracks = null;
  let tracksKey = '';
  let flag = null;
  let dust = null;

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
    // Where there is little power the shadows stand still, and so does the sun.
    light = createDaylight({ sun, hemi, turns: tierName === 'high' });
    light.update(NOON, 0, false);

    // The base of a piece: whose it is, by its colour and by its shape. Round for
    // people, six sides for the machine, a splinter of wood for the raiders.
    const base = sides => track(new THREE.CylinderGeometry(FOOT * 0.94, FOOT, 0.07, sides).translate(0, -0.02, 0));
    footGeometry = { human: base(18), bot: base(6), barbarian: base(5) };
    const foot = color => track(new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    footMaterials = { human: foot('#86B9C4'), bot: foot('#7E2618'), barbarian: foot('#5A3A24') };

    terrain = createTerrainLayer({ scene, fog: fogLayer, rings: TIERS[tierName].rings, sheenTexture: track(makeSheenTexture()) });
    tracks = track(createTracks());
    scene.add(tracks.object);
    dust = track(createDust());
    scene.add(dust.object);
    pulseGeometry = track(flatGeometry(new THREE.RingGeometry(0.5, 0.62, 32)));
    smokeGeometry = track(new THREE.IcosahedronGeometry(1, 0));
    towns = createTownLayer({ scene, dust: (x, y, z, size) => dust.kick(x, y, z, now, size, '#d9c7a0'), pulse: addPulse });
    campMaterial = track(livingMaterial());
    for (const kind of ['human', 'bot']) campShapes[kind] = track(campShape(kind));
    fauna = createFaunaLayer({ scene });
    places = createPlacesLayer({ scene, dress: fogLayer.dress, dust: (x, y, z, size) => dust.kick(x, y, z, now, size, '#d9c7a0'), pulse: addPulse });
    works = createWorksLayer({ scene, dress: fogLayer.dress });
    props = createPropsLayer({ scene, dress: fogLayer.dress });
    barbs = createBarbarianLayer({ scene });
    dustMaterial = track(new THREE.MeshLambertMaterial({ color: '#dccaa4', transparent: true, opacity: 0.6, depthWrite: false, flatShading: true, ...LAID }));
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

  // ---- Board ---------------------------------------------------------------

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
    light.aim();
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
    groundSignature = null;
    ownerSignature = null;
  }

  function statusOf(frame, q, r) {
    return frame.fog ? fogStatus(frame.fog, q, r) : 'visible';
  }

  // The land as the viewer knows it.
  function updateGround(known) {
    if (known.signature === groundSignature) return false;
    groundSignature = known.signature;
    return terrain.update(known);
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

  // Where a unit stands in a hex (hex.rest: at which spot of it).
  function anchorAt(hex) {
    const place = places?.at(hex.q, hex.r);
    // By the side of what stands there, or on the deck.
    if (place) {
      const bridge = place.kind === 'bridge';
      const at = unitAnchor(hex.q, hex.r, cellAt(hex.q, hex.r)?.terrain || 'plains', { rest: bridge ? null : { dx: (hex.rest?.dx || 0) * 0.5 - 0.06, dz: 0.27 } });
      return bridge ? { ...at, y: at.y + DECK } : at;
    }
    return unitAnchor(hex.q, hex.r, cellAt(hex.q, hex.r)?.terrain || 'plains', { onCity: cityKeys.has(key(hex.q, hex.r)), rest: hex.rest });
  }

  function yawBetween(a, b) {
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  const pastCity = hex => pullAt(cityKeys, anchorAt)(hex);

  // Sends a unit along a path. One that is still walking goes on from where it is
  // and at the pace it has: orders given hex by hex make one walk.
  function setOff(entry, u, path) {
    const before = fx.walks.get(u.id);
    const at = entry.group.position;
    const start = hexAtPoint(at.x, at.z);
    let from = start.q === path[0].q && start.r === path[0].r ? { x: at.x, z: at.z } : null;
    let speed = 0;
    if (before) {
      const old = before.walk.path;
      const end = old[old.length - 1];
      if (end.q === path[0].q && end.r === path[0].r) {
        const s = before.walk.at(now - before.start);
        path = [...old.slice(hexOn(old, before.walk.line, s.d)), ...path.slice(1)];
        from = { x: s.x, z: s.z };
        speed = s.speed;
      }
    }
    if (!from) {
      const a = anchorAt(path[0]);
      from = { x: a.x, z: a.z };
    }
    const end = path[path.length - 1];
    const to = end.q === u.q && end.r === u.r ? anchorAt(u) : anchorAt(end);
    fx.rocks.delete(u.id);
    entry.way = 0;
    fx.walks.set(u.id, { start: now, walk: createWalk({ path, gait: gaitOf(u), mode: motionMode, from, to, pull: pastCity, yaw: entry.yaw, speed }) });
  }

  // What a step raises there: the colour of the land, dry.
  function dustOf({ q, r }) {
    return mixColor(terrainStyle(cellAt(q, r)?.terrain).color, '#d9c9a2', 0.5);
  }

  // The ground under a point. Where the viewer knows none, `level`.
  function groundUnder(x, z, level) {
    const y = terrain.heightAt(x, z);
    return y <= WATER_Y + 0.001 ? level : y;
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

  // Whether a point of the ground can be on screen, with room for whoever stands
  // there and its shadow. The rigged figures cannot be culled by their bounds.
  let eye = null; // { pose, room } of this frame
  function onScreen(x, z, y = GROUND_Y) {
    if (!eye) return true;
    const p = projectPoint(eye.pose, viewport, { x, y, z });
    return p.depth > 0 && p.x > -eye.room && p.y > -eye.room && p.x < viewport.width + eye.room && p.y < viewport.height + eye.room * 1.6;
  }

  // True while someone is still turning, leaning or stepping into place.
  let settling = false;
  let frames = 0;

  function reconcileUnits(frame) {
    const seen = new Set();
    const on = animOn();
    const ms = Math.min(100, Math.max(0, now - lastNow));
    settling = false;
    frames += 1;
    for (const u of frame.units) {
      seen.add(u.id);
      let entry = unitObjects.get(u.id);
      const wantGlb = lib.hasTemplate(u.modelId);
      if (entry && (entry.modelId !== u.modelId || entry.person !== u.person || entry.rival !== u.rival || (wantGlb && !entry.model.whole && entry.model.source !== 'glb'))) {
        const keepYaw = entry.yaw;
        removeEntry(unitObjects, u.id);
        entry = null;
        pendingYaw.set(u.id, keepYaw);
      }
      if (!entry) {
        const group = new THREE.Group();
        group.userData.layer = 'units';
        group.add(new THREE.Mesh(footGeometry[u.kind] || footGeometry.human, footMaterials[u.kind] || footMaterials.human));
        const body = new THREE.Group();
        const model = lib.createObject(u.modelId, { acted: u.acted, person: u.person, unitType: u.unitType, rival: u.rival });
        measured(model.object);
        const still = model.animator ? stiffen(model.object, body) : null;
        const plinth = u.modelId === 'unit-warrior' && model.source === 'glb' ? offPlinth(model) : 0;
        // Units read a bit larger than life so sides and types stay clear
        // at the fitted zoom.
        model.object.scale.multiplyScalar(UNIT_SCALE);
        model.height *= UNIT_SCALE;
        // The body leans over its feet, and a rigged one carries its own turn.
        body.rotation.order = 'YXZ';
        body.add(model.object);
        body.position.y = -plinth * UNIT_SCALE;
        group.add(body);
        // Spawn facing: a three-quarter turn toward the default camera (south)
        // and toward the other side (humans east, bots west).
        const yaw = pendingYaw.has(u.id) ? pendingYaw.get(u.id) : standingYaw(u);
        pendingYaw.delete(u.id);
        const a = anchorAt(u);
        group.position.set(a.x, a.y, a.z);
        scene.add(group);
        entry = { id: u.id, group, body, model, modelId: u.modelId, person: u.person, rival: u.rival, legs: model.animator ? legsOf(model.object) : null, stance: model.animator ? stanceOf(model.object, u) : [], poise: 1, still, saved: 0, q: u.q, r: u.r, acted: u.acted, yaw, restYaw: yaw, pitch: 0, roll: 0, lastAt: new THREE.Vector3(), busy: now + 2500, striking: 0, way: 0, rolled: 0, stilled: false };
        unitObjects.set(u.id, entry);
      }
      const path = on ? fx.steps.get(u.id) : null;
      if (path) {
        fx.steps.delete(u.id);
        setOff(entry, u, path);
      }
      if (entry.q !== u.q || entry.r !== u.r) {
        if (!fx.walks.has(u.id)) entry.restYaw = showing(yawBetween(cellPosition3d(entry.q, entry.r), cellPosition3d(u.q, u.r)) + askew(u));
        entry.q = u.q;
        entry.r = u.r;
      }
      if (entry.acted !== u.acted) {
        entry.acted = u.acted;
        lib.setActed(entry.model, u.acted);
      }
      const a = anchorAt(u);
      entry.anchor = a;
      const gait = gaitOf(u);
      const rounds = !GAITS[gait].click; // turns bit by bit, not in clicks
      const flies = u.modelId === 'unit-seeder';

      // Where the model is drawn this frame: the anchor, or on its way there.
      let { x: px, z: pz } = a;
      let yaw = entry.restYaw;
      let s = null;
      const going = on ? fx.walks.get(u.id) : null;
      if (going) {
        s = going.walk.at(now - going.start);
        px = s.x;
        pz = s.z;
        yaw = s.yaw;
        entry.restYaw = s.yaw;
        if (s.done) {
          fx.walks.delete(u.id);
          if (gait !== 'wheels' && !flies) entry.restYaw = showing(s.yaw);
          if (!rounds && !flies) {
            fx.rocks.set(u.id, now);
            for (let i = 0; i < 5; i++) dust.kick(px + Math.sin(i * 1.26 + yaw) * 0.26, a.y, pz + Math.cos(i * 1.26 + yaw) * 0.26, now, 1.1, dustOf(u));
          }
        }
      } else if (on) {
        // A spot changed without a walk: a step to the side.
        const at = entry.group.position;
        const gap = Math.hypot(a.x - at.x, a.z - at.z);
        if (gap > 0.004 && gap < 0.7) {
          const k = Math.exp(-ms / 80);
          px += (at.x - a.x) * k;
          pz += (at.z - a.z) * k;
          settling = true;
        }
      }
      const moving = !!s && !s.done;
      const way = s ? s.d - entry.way : 0;
      if (s) entry.way = s.done ? 0 : s.d;
      const ratio = moving ? Math.min(1, s.speed / going.walk.top) : 0;
      const before = entry.yaw;
      entry.yaw = on && (rounds || !moving) ? turnToward(entry.yaw, yaw, ms) : yaw;
      const turned = angleGap(before, entry.yaw);
      if (entry.yaw !== yaw) settling = true;

      let py = Math.max(moving ? 0 : a.y, groundUnder(px, pz, a.y));
      let slope = 0;
      if (moving) {
        // Feet find the rock under them, and wheels climb it.
        const [fx1, fz1] = [Math.sin(yaw) * 0.16, Math.cos(yaw) * 0.16];
        const ahead = groundUnder(px + fx1, pz + fz1, py);
        const behind = groundUnder(px - fx1, pz - fz1, py);
        py = Math.max(py, (ahead + behind) / 2);
        slope = Math.atan2(ahead - behind, 0.32);
      }

      // The weight of the body: into the pace, back from it, into the corner.
      const lean = bodyLean(gait, { push: moving ? s.push : 0, turn: ms > 0 ? ((turned * 180) / Math.PI) * (1000 / ms) : 0, ratio });
      if (gait === 'wheels') lean.pitch -= slope;
      if (on && rounds) {
        const k = 1 - Math.exp(-ms / 70);
        entry.pitch += (lean.pitch - entry.pitch) * k;
        entry.roll += (lean.roll - entry.roll) * k;
        if (!moving && Math.abs(entry.pitch) + Math.abs(entry.roll) > 0.004) settling = true;
        else if (!moving) entry.pitch = entry.roll = 0;
      } else {
        const rock = on ? fx.rocks.get(u.id) : undefined;
        entry.pitch = rock === undefined ? 0 : machineRock(now - rock);
        entry.roll = 0;
        if (rock !== undefined && now - rock >= ROCK_MS) fx.rocks.delete(u.id);
        else if (rock !== undefined) settling = true;
      }

      const lunge = on && !moving ? fx.lunges.get(u.id) : null;
      if (lunge && now >= lunge.start) {
        if (!lunge.swung) {
          lunge.swung = true;
          entry.pendingClip = 'attack';
          entry.striking = now + STRIKE_MS;
        }
        const t = now - lunge.start;
        const target = anchorAt(lunge.to);
        const len = Math.hypot(target.x - a.x, target.z - a.z) || 1;
        const dx = (target.x - a.x) / len;
        const dz = (target.z - a.z) / len;
        const off = lungeOffset(motionMode, t) * len;
        px += dx * off;
        pz += dz * off;
        entry.restYaw = Math.atan2(dx, dz);
        entry.yaw = rounds ? turnToward(entry.yaw, entry.restYaw, ms * 2) : entry.restYaw;
        if (!lunge.impacted && t >= lungeImpactAt(motionMode)) {
          lunge.impacted = true;
          impact(lunge, dx, dz);
        }
        if (t >= timingFor(motionMode).lunge) fx.lunges.delete(u.id);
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
      entry.group.rotation.y = entry.yaw;
      entry.group.scale.setScalar(on ? spawnScale(`u${u.id}`) : 1);
      entry.group.visible = onScreen(px, pz, py);
      if (!!entry.camp !== u.stays > 0) {
        if (entry.camp) entry.group.remove(entry.camp);
        entry.camp = u.stays > 0 ? new THREE.Mesh(campShapes[u.kind] || campShapes.human, campMaterial) : null;
        if (entry.camp) {
          entry.camp.castShadow = true;
          entry.group.add(entry.camp);
        }
      }
      if (entry.camp) entry.camp.rotation.y = -entry.yaw; // it was put up looking south
      entry.body.rotation.set(entry.pitch, 0, entry.roll);
      entry.moving = moving;
      for (const mesh of entry.model.wounds || []) mesh.visible = u.hpPct < BADLY_HURT;

      // Dust from under the feet, two steps per turn of the legs.
      entry.rolled += way;
      if (moving && !flies && ratio > 0.4) {
        const half = Math.floor(entry.rolled / (LEG_TURN / 2));
        if (half !== entry.step) {
          entry.step = half;
          const side = (half % 2 ? 1 : -1) * (gait === 'person' || gait === 'machine' ? 0.09 : 0.17);
          dust.kick(px + Math.cos(yaw) * side - Math.sin(yaw) * 0.1, py, pz - Math.sin(yaw) * side - Math.cos(yaw) * 0.1, now, gait === 'person' ? 0.7 : 1, dustOf(hexAtPoint(px, pz)));
        }
      }

      const anim = entry.model.animator;
      if (anim) {
        if (on) {
          const acting = moving || entry.pendingClip || entry.group.position.distanceToSquared(entry.lastAt) > 1e-8 || entry.yaw !== before || entry.pitch || entry.roll || fx.spawns.has(`u${u.id}`);
          if (acting) entry.busy = now + 2500;
          entry.lastAt.copy(entry.group.position);
          if (entry.pendingClip) {
            anim.oneShot(entry.pendingClip);
            entry.pendingClip = null;
          }
          anim.setBase(moving ? 'walk' : 'idle');
          // While others walk, whoever just stands there breathes in every few
          // frames, one after the other, and in between nothing of it is worked out.
          entry.saved += ms;
          const rests = !entry.group.visible || fx.walks.size > 0 && now > entry.busy && (frames + u.id) % (tierName === 'high' ? 2 : 4) !== 0;
          entry.still(rests);
          if (rests) continue;
          const spent = entry.saved;
          entry.saved = 0;
          if (entry.legs) relax(entry.legs, entry.stance);
          // The legs go with the ground: no way, no step.
          anim.update((moving ? Math.max(ms * 0.2, clipMsFor(u.modelId, way)) : now < entry.striking ? spent * STRIKE_PACE : spent) / 1000);
          if (entry.legs) reachOut(entry, moving ? ratio : 0, ms);
          strike(entry, moving || now < entry.striking ? 0 : 1, spent);
          entry.stilled = false;
        } else if (!entry.stilled) {
          entry.still(false);
          if (entry.legs) relax(entry.legs, entry.stance);
          anim.still();
          strike(entry, 1, 1e4);
          entry.stilled = true;
        }
      } else {
        const hop = !moving || flies ? 0 : gait === 'wheels' ? stepHop(entry.rolled * 1.7, 0.25 * ratio) : stepHop(entry.rolled, ratio);
        entry.model.object.position.y = 0.02 + hop + (on ? idleBob(u.id, now, { hover: flies }) : 0);
        if (entry.model.rig) animateRig(entry, u, on, moving, moving ? strideSwing(entry.rolled, ratio) : 0);
      }
    }
    fx.steps.clear(); // of whoever walked out of sight
    for (const id of [...unitObjects.keys()]) {
      if (seen.has(id)) continue;
      const entry = unitObjects.get(id);
      if (on && fx.deaths.has(id)) {
        // A destroyed unit stays a moment to tip over and sink, where it is.
        entry.anchor = { ...entry.group.position };
        entry.still?.(false);
        fx.walks.delete(id);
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
      // work. Digger: its snout just off the ground, down and up at work.
      if (digger) rig.arm.rotation.x = working ? 0.35 + (swing - WORK_DOWN) * 0.375 : 0.08;
      else rig.arm.rotation.x = working ? -0.7 + (swing - WORK_DOWN) * 1.25 : -0.28;
    }
    if (rig.drill) rig.drill.rotation.y = working && on ? now / 45 : 0;
    if (rig.legL) rig.legL.rotation.x = stride;
    if (rig.legR) rig.legR.rotation.x = -stride;
    for (const wheel of rig.wheels) wheel.rotation.x = entry.rolled / 0.12;
    // Two paws at a time, one of each side: up and forward, then down and back.
    for (const paw of rig.paws) {
      const k = paw.position.x > 0 ? 1 : -1;
      const step = (paw.name === 'pawLF' || paw.name === 'pawRB' ? 1 : -1) * stride;
      paw.rotation.set(0, -k * step * 0.55, k * Math.max(0, step) * 0.42);
    }
    rig.rotors.forEach((rotor, i) => { rotor.rotation.y = on ? (i % 2 ? 1 : -1) * now / 60 : i * 0.4; });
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
      group.position.set(digger ? 0 : 0.2, 0.05, digger ? 0.22 : 0.38);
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
    const material = new THREE.MeshBasicMaterial({ color: PULSE_COLORS[tone] || tone, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, ...LAID });
    const mesh = new THREE.Mesh(pulseGeometry, material);
    mesh.position.set(p.x, (cell?.top ?? 0.25) + 0.03, p.z);
    mesh.renderOrder = 4;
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
    fx.steps.clear();
    fx.walks.clear();
    fx.rocks.clear();
    dust?.clear();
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

  // Whoever is on the way, and the hex it is drawn in.
  function walkersNow() {
    return [...new Set([...fx.steps.keys(), ...fx.walks.keys()])].filter(id => unitObjects.has(id)).map(id => {
      const { x, z } = unitObjects.get(id).group.position;
      return { id, ...hexAtPoint(x, z) };
    });
  }

  // Whoever is walking, where it is drawn: { id, x, z, q, r }.
  function walkingNow() {
    return [...fx.walks.keys()].filter(id => unitObjects.has(id)).map(id => {
      const { x, z } = unitObjects.get(id).group.position;
      return { id, x, z, ...hexAtPoint(x, z) };
    });
  }

  // How long until a unit gets where it is going, in ms.
  function leftToWalk(id) {
    const queued = fx.steps.get(id);
    const at = fx.walks.get(id);
    const unit = lastFrame.units.find(u => u.id === id);
    return (at ? Math.max(0, at.walk.duration - (now - at.start)) : 0) + (queued && unit ? walkDuration(queued, motionMode, gaitOf(unit)) : 0);
  }

  // Animation requests from the game (frame.fx), applied once each.
  function takeFx() {
    const list = deps.takeFx ? deps.takeFx() : [];
    if (!animOn()) return;
    const blows = new Map(); // who is hit -> when
    for (const e of list) {
      switch (e.type) {
        case 'walk':
          if (Array.isArray(e.path) && e.path.length > 1) {
            const queued = fx.steps.get(e.unitId);
            const last = queued?.[queued.length - 1];
            if (last && last.q === e.path[0].q && last.r === e.path[0].r) queued.push(...e.path.slice(1));
            else fx.steps.set(e.unitId, [...e.path]);
            fx.lunges.delete(e.unitId);
          }
          break;
        case 'attack': {
          // Whoever is still on the way strikes when it gets there.
          const start = now + leftToWalk(e.unitId);
          fx.lunges.set(e.unitId, { start, unitId: e.unitId, to: e.to, targetId: e.targetId, dmg: e.dmg, counter: e.counter || 0, killed: !!e.killed, impacted: false });
          blows.set(e.targetId, start + lungeImpactAt(motionMode));
          break;
        }
        case 'die':
          fx.deaths.set(e.unitId, e.afterHit ? blows.get(e.unitId) ?? now + lungeImpactAt(motionMode) : now);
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

  function reconcileCities(frame, known, on) {
    towns.update(frame, { cellAt, roadsAt: (q, r) => known.factsOf(q, r)?.roads || [], now, on, mode: motionMode, scaleOf: id => spawnScale(`c${id}`), onScreen });
  }

  // The marks on the ground (huellas.js), worked out again when something about
  // them changed and in every frame while the chosen unit walks.
  let flagAt = null;
  let routeAt = []; // the middle of every cut of the route
  function updateTracks(frame, on) {
    const h = frame.highlights;
    const chosen = frame.units.find(u => u.selected);
    const entry = chosen && unitObjects.get(chosen.id);
    const going = chosen && on ? fx.walks.get(chosen.id) : null;
    terrain.setChoosing(!!chosen);
    const list = l => (l || []).map(x => `${x.q},${x.r}${x.capture ? '!' : ''}`).join(' ');
    const { trail } = frame;
    const at = entry?.group.position;
    // In steps, so the marks are not made again with every bit of zoom.
    const tracksScale = Math.round((hexSize * deps.getCamera().zoom) / 11) * 11;
    const signature = `${groundSignature}|${at ? `${chosen.id}:${at.x.toFixed(3)},${at.z.toFixed(3)}` : ''}|${trail ? `${trail.unitId}:${trail.today}/${trail.turns}:${list(trail.path)}` : ''}|${list(h.move)}|${list(h.attack)}|${list(h.conquer)}|${list(h.cursor && [h.cursor])}|${frame.cities.find(c => c.selected)?.id ?? ''}|${going ? 'w' : ''}|${tracksScale}`;
    if (signature === tracksKey) return;
    tracksKey = signature;
    const s = going?.walk.at(now - going.start);
    const made = tracksOf(frame, { spotOf: anchorAt, foot: at, pull: pastCity, scale: tracksScale, walk: going && { path: going.walk.path, line: going.walk.line, d: s.d } });
    // The ring opens where the token of what grows there stands.
    const goods = barbs ? barbs.markers() : [];
    made.marks = made.marks.filter(m => !m.key.startsWith('ring:') || !goods.some(g => Math.hypot((m.x0 + m.x1) / 2 - g.x, (m.z0 + m.z1) / 2 - g.z) < TOKEN_ROOM));
    flagAt = made.flag;
    routeAt = made.marks.filter(m => m.key.startsWith('way:')).map(m => ({ x: (m.x0 + m.x1) / 2, z: (m.z0 + m.z1) / 2 }));
    tracks.set(made.marks, { heightAt: (x, z) => groundUnder(x, z, GROUND_Y), now, on });
  }

  // How much of the board a CSS pixel covers, one unit away from the eye.
  function pixelAtOne() {
    return (2 * Math.tan((FOV_DEG * Math.PI) / 360)) / Math.max(1, viewport.height);
  }

  // Three.js measures every copy of a rigged model on its first frame, point by
  // point. They are all the same: one measure does for all of them.
  const spheres = new WeakMap();
  function measured(object) {
    object.traverse(node => {
      if (!node.isSkinnedMesh || node.boundingSphere) return;
      if (!spheres.has(node.geometry)) {
        node.computeBoundingSphere();
        spheres.set(node.geometry, node.boundingSphere);
      } else node.boundingSphere = spheres.get(node.geometry).clone();
    });
  }

  // A rigged figure has sixty bones and half of them are fingers and the face, too
  // small to be seen on the board: they keep the pose they have. Returns a switch
  // that leaves the whole figure as it is, bones and all, until it is let go.
  function stiffen(object, body) {
    const skeletons = [];
    object.updateMatrixWorld(true);
    object.traverse(node => {
      if (node.isSkinnedMesh) skeletons.push(node.skeleton);
      if (node.isBone && SMALL_BONES.test(node.name)) node.matrixAutoUpdate = false;
    });
    const nothing = () => {};
    let off = false;
    return stop => {
      if (stop === off) return;
      off = stop;
      for (const thing of [...skeletons.map(s => [s, 'update']), [body, 'updateMatrixWorld']]) {
        if (stop) thing[0][thing[1]] = nothing;
        else delete thing[0][thing[1]];
      }
    };
  }

  // The warrior's file has it on a round plinth that bends with its feet. Its
  // triangles go (once: every copy shares them) and the figure comes down to the
  // ground. Returns how far, in model height units.
  function offPlinth(model) {
    model.object.traverse(node => {
      const g = node.isSkinnedMesh && node.geometry;
      if (!g?.index || g.userData.onFoot) return;
      g.userData.onFoot = true;
      if (!g.boundingBox) g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      const top = min.y + (max.y - min.y) * PLINTH;
      const { position } = g.attributes;
      const low = i => position.getY(i) < top;
      const keep = [];
      for (let t = 0; t < g.index.count; t += 3) {
        const three = [0, 1, 2].map(k => g.index.getX(t + k));
        if (!three.every(low)) keep.push(...three);
      }
      g.setIndex(keep);
    });
    return model.height * PLINTH;
  }

  // ---- Legs ----
  // The walk clip takes short steps. While a unit walks its limbs swing further out
  // from where they hang at rest, so each step covers more ground.
  function legsOf(object) {
    return LEG_BONES.map(name => object.getObjectByName(name)).filter(Boolean).map(bone => ({ bone, hang: bone.quaternion.clone(), clip: bone.quaternion.clone(), k: 0 }));
  }

  const poseTurn = new THREE.Quaternion();

  // The clips write a bone only when it changes, so they must find their own pose.
  function relax(legs, stance = []) {
    for (const held of stance) held.bone.quaternion.copy(held.clip);
    for (const leg of legs) leg.bone.quaternion.copy(leg.clip);
  }

  // No two of a side stand alike: each has its head turned its own way, and two of
  // every three hold their arms otherwise. While they walk or strike, the clip says.
  function stanceOf(object, u) {
    const ways = STANCES[u.kind === 'bot' ? 'bot' : 'human'];
    object.updateMatrixWorld(true);
    return Object.entries(ways[Math.abs(u.id) % ways.length]).map(([name, turns]) => {
      const bone = object.getObjectByName(name);
      if (!bone?.parent) return null;
      // The turn is told as one sees the figure, and the bone has its own axes.
      const inside = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(...turns));
      return { bone, clip: bone.quaternion.clone(), turn: inside.clone().invert().multiply(turn).multiply(inside), arm: /arm/i.test(name) };
    }).filter(Boolean);
  }

  function strike(entry, wanted, ms) {
    entry.poise += (wanted - entry.poise) * (1 - Math.exp(-ms / 160));
    for (const { bone, clip, turn, arm } of entry.stance) {
      clip.copy(bone.quaternion);
      const k = arm ? entry.poise : 1;
      if (k > 0.01) bone.quaternion.premultiply(poseTurn.identity().slerp(turn, k));
    }
  }

  function reachOut(entry, ratio, ms) {
    entry.reach = (entry.reach || 0) + (ratio - (entry.reach || 0)) * (1 - Math.exp(-ms / 60));
    for (const leg of entry.legs) {
      leg.clip.copy(leg.bone.quaternion);
      if (entry.reach > 0.02) leg.bone.quaternion.slerpQuaternions(leg.hang, leg.clip, 1 + (LEG_REACH - 1) * entry.reach);
    }
  }

  function updateOccupants(frame) {
    occupants = [];
    for (const u of frame.units) {
      const e = unitObjects.get(u.id);
      if (!e?.anchor) continue;
      const { x, y, z } = e.group.position;
      occupants.push({ q: u.q, r: u.r, x, z, radius: UNIT_RADIUS, y0: y, y1: y + e.model.height + 0.04 });
    }
    for (const c of frame.cities) {
      const e = towns.entries.get(c.id);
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
      // What it still holds, only while someone besieges it.
      const siege = document.createElement('span');
      siege.className = 'siege-cuts';
      siege.style.cssText = 'display:inline-block;margin-left:5px;vertical-align:middle;line-height:0';
      siege.hidden = true;
      el.append(pop, name, siege, idle);
      labels.appendChild(el);
      node = { el, pop, name, idle, siege, held: '', text: '', transform: '', w: 0, h: 0, spot: 'above' };
      labelNodes.set(city.id, node);
    }
    return node;
  }

  function siegeSvg(siege) {
    const { width, height, plate, cuts } = siegeShape(siege);
    const paths = cuts.map(({ path, full }) => `<path d="${path}" fill="${full ? PIGMENT.bottle : 'none'}" stroke="${PIGMENT.ink}" stroke-width="${full ? 0.9 : 1}" stroke-linejoin="round" opacity="${full ? 1 : 0.5}"/>`).join('');
    return `<svg width="${width}" height="${height}" aria-hidden="true"><path d="${plate}" fill="${PIGMENT.paper}"/>${paths}</svg>`;
  }

  // The flag at the end of the way, with how long it takes.
  function placeFlag(want, pose) {
    if (!want) {
      if (flag) flag.el.hidden = true;
      return;
    }
    if (!flag) {
      const el = document.createElement('div');
      el.className = 'map-flag';
      el.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;text-transform:uppercase;font:${FLAG_FONT};line-height:1;color:${PIGMENT.ink}`;
      labels.appendChild(el);
      flag = { el, said: null, transform: '', left: null, wide: 0 };
    }
    // Measured again once its letters have come.
    const said = `${want.text}|${document.fonts?.status}`;
    if (flag.said !== said) {
      flag.said = said;
      flag.left = null;
      flag.el.innerHTML = '<svg style="position:absolute;overflow:visible;left:0;top:0" width="1" height="1" aria-hidden="true"></svg><span style="position:absolute;transform:translateY(-100%)"></span>';
      const [svg, words] = flag.el.children;
      words.textContent = want.text;
      flag.el.hidden = false;
      flag.wide = words.offsetWidth;
      const { ink, face } = flagShape(flag.wide);
      svg.innerHTML = `${ink.map(d => `<path d="${d}" fill="${PIGMENT.ink}"/>`).join('')}<path d="${face}" fill="${PIGMENT.ochre}"/>`;
    }
    const p = projectPoint(pose, viewport, { x: want.x, y: groundUnder(want.x, want.z, GROUND_Y), z: want.z });
    flag.el.hidden = !p.visible;
    const { width, text } = flagShape(flag.wide);
    const left = p.x + width > viewport.width - 4;
    if (left !== flag.left) {
      flag.left = left;
      const [svg, words] = flag.el.children;
      svg.style.transform = left ? 'scaleX(-1)' : '';
      svg.style.transformOrigin = '0 0';
      words.style.left = `${left ? -text.x - flag.wide : text.x}px`;
      words.style.top = `${text.y + 4}px`;
    }
    const t = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    if (t !== flag.transform) flag.el.style.transform = flag.transform = t;
  }

  function hpFor(unit) {
    let node = hpNodes.get(unit.id);
    if (!node) {
      const el = document.createElement('div');
      el.className = unit.kind === 'human' ? 'map-hp' : 'map-hp foe';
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
    node.at = onScreen ? p : null;
    if (!onScreen) return;
    const t = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    if (t !== node.transform) {
      node.el.style.transform = t;
      node.transform = t;
    }
  }

  // Tags and health bars follow the size of the hexes on screen: small hexes
  // get a small tag (a dot instead of its word) and a bar that never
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

  // The box on screen of a unit, its health bar included, or null.
  function unitBox(u, pose, bar) {
    const e = unitObjects.get(u.id);
    if (!e?.anchor) return null;
    const at = e.group.position;
    const foot = projectPoint(pose, viewport, { x: at.x, y: at.y, z: at.z });
    const head = projectPoint(pose, viewport, { x: at.x, y: at.y + e.model.height + 0.12, z: at.z });
    if (!foot.visible || !head.visible) return null;
    const w = Math.max(14, bar * 0.9);
    const top = head.y;
    return { x: foot.x - w / 2, y: top, w, h: Math.max(4, foot.y - top) + (u.damaged || u.selected ? bar * 0.3 + 11 : bar * 0.2) }; // down to the front of its disc
  }

  // The boxes on screen of the units around a city (not the one inside it). The one
  // the player is moving counts for more than the rest.
  function unitBoxesNear(city, frame, pose, bar) {
    return frame.units
      .filter(u => hexDistance(u.q, u.r, city.q, city.r) <= 2 && (u.q !== city.q || u.r !== city.r))
      .flatMap(u => Array(u.selected ? 4 : 1).fill(unitBox(u, pose, bar))).filter(Boolean);
  }

  // The box on screen of something that stands at { x, y, z }, this tall and
  // this wide (world units).
  function standingBox(pose, { x, y, z }, tall, wide) {
    const foot = projectPoint(pose, viewport, { x, y, z });
    const head = projectPoint(pose, viewport, { x, y: y + tall, z });
    if (!foot.visible || !head.visible) return null;
    const { yaw } = currentRig();
    const side = projectPoint(pose, viewport, { x: x + Math.cos(yaw) * wide / 2, y, z: z - Math.sin(yaw) * wide / 2 });
    const half = Math.hypot(side.x - foot.x, side.y - foot.y);
    return { x: foot.x - half, y: head.y, w: half * 2, h: Math.max(2, foot.y - head.y) + half * 0.5 };
  }

  function placeTag(node, city, e, frame, pose, bar) {
    const roof = projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height * 0.45, z: e.anchor.z });
    const { yaw } = currentRig();
    // Over the roofs at the back of the town, or over its tower where that is higher.
    const far = e.model.radius ?? 0.6;
    const back = projectPoint(pose, viewport, { x: e.anchor.x - Math.sin(yaw) * far, y: e.anchor.y + 0.24, z: e.anchor.z - Math.cos(yaw) * far });
    const tower = projectPoint(pose, viewport, { x: e.anchor.x, y: e.anchor.y + e.model.height + 0.26, z: e.anchor.z });
    const above = tower.y < back.y ? tower : back;
    const front = projectPoint(pose, viewport, { x: e.anchor.x + Math.sin(yaw) * 0.72, y: e.anchor.y, z: e.anchor.z + Math.cos(yaw) * 0.72 });
    if (!node.w && !node.el.hidden) {
      node.el.classList.remove('corta');
      node.w = node.el.offsetWidth;
      node.h = node.el.offsetHeight;
      node.el.classList.add('corta');
      node.short = node.el.offsetWidth;
      node.el.classList.toggle('corta', !!node.folded);
    }
    const { h } = node;
    let { w } = node;
    // Bottom middle of the tag at each spot, as placeNode wants it.
    const at = { above, below: { ...front, y: front.y + h }, high: { ...above, y: above.y - h - 6 }, roof };
    if (w) {
      const units = unitBoxesNear(city, frame, pose, bar);
      const corner = p => (p.visible ? { x: tagInside(p.x, w, viewport.width) - w / 2, y: p.y - h } : null);
      const pick = () => pickTagSpot({ w, h, spots: { above: corner(at.above), below: corner(at.below), high: corner(at.high), roof: corner(at.roof) }, units, current: node.spot }) || 'above';
      node.spot = pick();
      // With somebody under its words, only how many live there.
      const folded = tagPast(above.x, viewport.width) || tagHides({ w, h, at: corner(at[node.spot]), units });
      if (folded) {
        w = node.short;
        node.spot = pick();
      }
      if (folded !== !!node.folded) node.el.classList.toggle('corta', node.folded = folded);
    }
    const p = at[node.spot];
    const x = w ? tagInside(p.x, w, viewport.width) : p.x;
    placeNode(node, w ? { ...p, x } : p);
    if (!w || !node.at || !tagUnder({ x: x - w / 2, y: p.y - h, w, h }, frame.panels)) return;
    node.el.hidden = true;
    node.at = null;
  }

  function updateLabels(frame, pose) {
    const bar = sizeLabels();
    const seenCities = new Set();
    for (const c of frame.cities) {
      seenCities.add(c.id);
      const node = labelFor(c);
      const name = cityName(c.name);
      const text = c.capital ? `${name} *` : name;
      if (node.text !== text) {
        node.name.textContent = name;
        node.name.classList.toggle('primera', !!c.capital);
        node.text = text;
        node.w = 0;
      }
      if (node.pop.textContent !== String(c.pop)) node.pop.textContent = String(c.pop);
      const held = c.siege ? `${c.siege.left}/${c.siege.max}` : '';
      if (node.held !== held) {
        node.held = held;
        node.siege.hidden = !held;
        node.siege.innerHTML = held ? siegeSvg(c.siege) : '';
        node.w = 0;
      }
      const tag = say('city.idle.tag');
      if (node.idle.textContent !== tag) node.idle.textContent = tag;
      // With the enemy at the gates that is what its tag tells, not a chore.
      const idle = !!c.idle && !c.siege;
      if (node.idle.hidden !== !idle) node.w = 0;
      node.el.classList.toggle('bot', c.owner === 'bot');
      node.el.classList.toggle('human', c.owner !== 'bot');
      node.el.classList.toggle('idle', idle);
      node.idle.hidden = !idle;
      const e = towns.entries.get(c.id);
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
      // At its feet: over its head it lay on the horns of whoever has them.
      const foot = projectPoint(pose, viewport, { x: at.x, y: at.y, z: at.z });
      placeNode(node, { ...foot, y: foot.y + Math.round(bar * 0.3) + 11 });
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

  // Centred on a ground point, and then moved over if that left the view half
  // empty past the edge of the map.
  function centredOn(rig, x, z) {
    const there = clampRig(centerRigOn(rig, x, z), limits());
    const sheet = deps.getSheet?.();
    if (!sheet?.outline.length) return there;
    const { width, height } = viewport;
    const upright = height > width;
    const keep = { x, z, left: width * 0.26, right: width * 0.74, top: Math.max(height * 0.26, sheet.top + 60), bottom: height * (upright ? 0.6 : 0.66) };
    return clampRig(fillView(there, viewport, sheet.outline.map(p => ({ x: p.x / hexSize, z: p.y / hexSize })), { left: 0, right: width, top: sheet.top, bottom: sheet.bottom }, keep), limits());
  }

  // A smooth camera move to a hex (bot turns follow each actor). Returns
  // its length in ms, 0 when the hex is already comfortably in view. Any
  // manual camera input cancels it.
  // zone: the share of the view on each side that counts as "near the edge".
  // avoid: boxes of the view, in px, that something else covers: a hex under one
  // of them is not in view either.
  function glideTo(q, r, ms = 360, { zone = 0.2, avoid = [] } = {}) {
    if (!layout || !camera) return 0;
    const p = cellPosition3d(q, r);
    const rig = currentRig();
    const sp = projectPoint(poseOf(rig), viewport, { x: p.x, y: cellAt(q, r)?.top ?? 0.25, z: p.z });
    const mx = viewport.width * zone;
    const my = viewport.height * zone;
    const under = avoid.some(box => sp.x > box.x - 30 && sp.x < box.x + box.w + 30 && sp.y > box.y - 10 && sp.y < box.y + box.h + 50);
    if (sp.visible && !under && sp.x > mx && sp.x < viewport.width - mx && sp.y > my && sp.y < viewport.height - my * 1.4) return 0;
    return glideRig(rig, centredOn(rig, p.x, p.z), ms);
  }

  // Half the view is blank paper and nobody asked for it: the map moves over, and
  // the hex (q, r) stays in sight. Returns the length of the move, as glideTo does.
  function settle(q, r, ms = 360) {
    const sheet = deps.getSheet?.();
    if (!layout || !camera || !sheet?.outline.length) return 0;
    const { width, height } = viewport;
    const p = cellPosition3d(q, r);
    const rig = currentRig();
    const keep = { x: p.x, z: p.z, left: width * 0.2, right: width * 0.8, top: Math.max(height * 0.22, sheet.top + 60), bottom: height * (height > width ? 0.6 : 0.68) };
    const to = clampRig(fillView(rig, viewport, sheet.outline.map(at => ({ x: at.x / hexSize, z: at.y / hexSize })), { left: 0, right: width, top: sheet.top, bottom: sheet.bottom }, keep), limits());
    const [before, after] = [rig, to].map(each => projectPoint(poseOf(each), viewport, { x: p.x, y: GROUND_Y, z: p.z }));
    return Math.hypot(after.x - before.x, after.y - before.y) < SETTLE_PX ? 0 : glideRig(rig, to, ms);
  }

  function glideRig(rig, to, ms) {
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
    settle,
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
      commit(centredOn(currentRig(), p.x, p.z));
    },
  };

  // ---- Perf watchdog -------------------------------------------------------

  // Level one only stops the shadows.
  const ratioNow = () => pixelRatioFor(TIERS[tierName], { ...viewport, dpr: window.devicePixelRatio || 1 }, degraded ? 2 : Math.max(0, brakes.level - 1));

  function degrade() {
    degraded = true;
    renderer.setPixelRatio(ratioNow());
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
    // Frames a little slow for long: the shadows stand still, then the picture gets
    // coarser. (The portraits give way before, on their own: retratos3d.js.)
    if (brakes.feed(now - lastNow, worked) && brakes.level > 1) renderer.setPixelRatio(ratioNow());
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
    canvas.dataset.tLabel = 'map.says.3d';
    canvas.setAttribute('aria-label', say('map.says.3d'));
    container.insertBefore(canvas, labels);
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'default', alpha: false });
    } catch (error) {
      canvas.remove();
      canvas = null;
      throw error;
    }
    canvas.addEventListener('webglcontextlost', onContextLost);
    renderer.setPixelRatio(ratioNow());
    renderer.setSize(Math.max(1, viewport.width), Math.max(1, viewport.height), false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    press = createInk(renderer, { samples: tier.samples });
    buildStatic();
    lib = createModelLibrary({ onChange: () => deps.invalidate(), warn });
    await lib.loadManifest();
    buildTerrain(deps.buildFrame());
    mounted = true;
  }

  function unmount() {
    mounted = false;
    clearFx();
    flag?.el.remove();
    flag = null;
    works?.dispose();
    works = null;
    barbs?.dispose();
    barbs = null;
    props?.dispose();
    props = null;
    if (canvas) canvas.removeEventListener('webglcontextlost', onContextLost);
    for (const id of [...unitObjects.keys()]) removeEntry(unitObjects, id);
    towns?.dispose();
    towns = null;
    fauna?.dispose();
    fauna = null;
    places?.dispose();
    places = null;
    terrain?.dispose();
    terrain = null;
    fogLayer = null;
    for (const obj of owned) obj.dispose?.();
    owned.clear();
    lib?.dispose();
    if (sun?.shadow?.map) sun.shadow.map.dispose();
    press?.dispose();
    press = null;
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
    lastNow = now || performance.now();
    now = Number.isFinite(info?.time) ? info.time : performance.now();
    absorbStall(stallShift(now - lastNow));
    const began = performance.now();
    const mode = deps.getMotion ? deps.getMotion() : 'off';
    if (mode !== motionMode) {
      motionMode = mode;
      if (!animates(mode)) clearFx();
    }
    lastFrame = frame;
    cityKeys = new Set(frame.cities.map(c => key(c.q, c.r)));
    takeFx();
    stepGlide();
    eye = layout ? { pose: poseOf(currentRig()), room: (hexSize * deps.getCamera().zoom) * 1.7 } : null;
    frame = escort.follow(frame, walkersNow());
    lastFrame = frame;
    if (frame.mapVersion !== mapVersion) {
      buildTerrain(frame);
      mapVersion = frame.mapVersion;
    }
    const nextFog = frame.fogSignature || '';
    const known = groundOf(frame);
    const newLand = performance.now();
    if (updateGround(known) && escort.going) escort.took(performance.now() - newLand);
    if (frame.ownerSignature !== ownerSignature || nextFog !== fogSig) {
      terrain.setBorders(frame);
      fogLayer.update(layout.cells, frame.fog ? (q, r) => statusOf(frame, q, r) : null);
      ownerSignature = frame.ownerSignature;
      fogSig = nextFog;
    }
    const on = animOn();
    light.update(frame.hour ?? NOON, now, on);
    places.update(frame, layout, { now, on, statusOf });
    reconcileCities(frame, known, on);
    reconcileUnits(frame);
    fauna.update(frame, layout, { cellAt, heightAt: (x, z) => groundUnder(x, z, GROUND_Y), statusOf, isLand: (q, r) => !!cellAt(q, r) && cellAt(q, r).terrain !== 'water', now, ms: now - lastNow, on, walkers: walkingNow(), onScreen });
    updateDying();
    updatePulses();
    works.update(frame, layout, { cellAt, heightAt: terrain.heightAt, riverAt: terrain.riverAt, statusOf, cityKeys, now, mode: motionMode, on });
    const worksGrowing = works.tick(now, on, motionMode);
    barbs.update(frame, layout, { cellAt, heightAt: terrain.heightAt, statusOf, now, on });
    barbs.tick(now, on);
    if (on) {
      sky.uTime.value = (now / 1000) % 3600;
      fogLayer.drift(now);
      terrain.drift(now / 1000);
    }
    // They follow what is known (not what is visible this turn).
    if (props.update(frame, layout, known, terrain)) shadowSignature = '';
    updateTracks(frame, on);
    updateOccupants(frame);
    const shadowKey = `${mapVersion}|${lib.version}|${groundSignature}|${frame.units.map(u => `${u.id}:${u.q},${u.r}:${u.working || u.stays ? 1 : 0}`).join(';')}|${towns.version}|${places.version}|${frame.campsSignature || ''}|${frame.resourcesSignature || ''}`;
    const moving = on && (fx.walks.size > 0 || fx.lunges.size > 0 || fx.dying.length > 0 || towns.growing || places.growing || (light.moving && tierName === 'high'));
    const cutting = tracks.tick(now, pixelAtOne());
    const dusty = dust.tick(now);
    const active = on && (moving || escort.going || cutting || settling || dusty || fx.shakes.size > 0
      || fx.pulses.length > 0 || fx.pops.length > 0 || fx.spawns.size > 0 || fx.deaths.size > 0 || !!glide || worksGrowing || towns.growing || places.growing || fauna.moving || light.moving);
    // While things move the shadows follow in every third frame, in every fifth
    // where the frames run late, and only where there is power to spare. Every tier draws them once more when the last one
    // stands still.
    shadowWait += 1;
    if (info?.backToBack) rhythm += (Math.min(60, now - lastNow) - rhythm) * 0.04;
    const follow = tierName === 'high' && !brakes.level && shadowWait >= (rhythm > LATE ? SHADOW_SELDOM : SHADOW_EVERY) && (active || (on && workingInSight(frame)));
    if (renderer.shadowMap.enabled && (shadowKey !== shadowSignature || (shadowMoving && !moving) || follow)) {
      renderer.shadowMap.needsUpdate = true;
      shadowSignature = shadowKey;
      shadowWait = 0;
    }
    shadowMoving = moving;
    const pose = applyPose(currentRig());
    if (degraded) renderer.render(scene, camera);
    else press.render(scene, camera, hexSize * deps.getCamera().zoom);
    worked = performance.now() - began;
    updateLabels(frame, pose);
    placeFlag(flagAt, pose);
    updatePops(pose);
    watchdog(info);
    paintPortraits(renderer, now);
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
      if (!renderer) return;
      renderer.setPixelRatio(ratioNow());
      renderer.setSize(Math.max(1, next.width), Math.max(1, next.height), false);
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
    // The names of the cities as they were last drawn, in px of the board.
    tagBoxes() {
      return [...labelNodes.values()].filter(node => node.at && node.w).map(({ at, w, h }) => ({ x: at.x - w / 2, y: at.y - h, w, h }));
    },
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
    // What a mark on the map must not cover: units, cities and their tags, health
    // bars, the route, resources and camps, as boxes on screen in CSS px relative to
    // the canvas.
    takenBoxes(frame) {
      const pose = poseOf(currentRig());
      const bar = Math.round(parseFloat(labels.style.getPropertyValue('--hp-w')) || 30);
      const tags = [
        ...[...labelNodes.values()].map(node => ({ node, w: node.w, h: node.h })),
        ...[...hpNodes.values()].map(node => ({ node, w: 40, h: 10 })),
      ].filter(({ node }) => node.at).map(({ node, w, h }) => ({ x: node.at.x - w / 2, y: node.at.y - h, w, h }));
      const on = (list, tall, wide) => list.map(({ q, r }) => cellAt(q, r) && standingBox(pose, { ...cellPosition3d(q, r), y: cellAt(q, r).top }, tall, wide));
      return [
        ...tags,
        ...frame.units.map(u => unitBox(u, pose, bar)),
        ...routeAt.map(({ x, z }) => standingBox(pose, { x, y: groundUnder(x, z, GROUND_Y), z }, 0.05, 0.3)),
        ...on(frame.cities, 0.7, 1.1),
        ...on(frame.camps, 0.6, 1),
        ...(barbs ? barbs.markers() : []).map(spot => standingBox(pose, spot, MARKER_BOX.tall, MARKER_BOX.wide)),
      ].filter(Boolean);
    },
    // The hex and the spot in it at a point of the page: { q, r, dx, dz } in hex
    // radii from its centre, no further than a unit may stand from it, or null.
    pointAt(clientX, clientY) {
      return canvas && layout ? pickSpot(screenRay(poseOf(currentRig()), viewport, canvasPoint(clientX, clientY)), layout, occupants) : null;
    },
    // The hex whose ground is drawn at a point of the canvas, or null.
    groundAt(x, y) {
      if (!canvas) return null;
      // The marks over the hexes ask for the same points in every frame.
      const pose = poseOf(currentRig());
      const { position: p, target: t } = pose;
      const from = `${p.x},${p.y},${p.z}|${t.x},${t.y},${t.z}|${viewport.width}x${viewport.height}|${groundSignature}|${mapVersion}`;
      if (from !== groundSeen.from || groundSeen.at.size > 4000) {
        groundSeen.from = from;
        groundSeen.at.clear();
      }
      const id = `${Math.round(x * 2)},${Math.round(y * 2)}`;
      if (!groundSeen.at.has(id)) groundSeen.at.set(id, pickHex(screenRay(pose, viewport, { x, y }), layout, []));
      return groundSeen.at.get(id);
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
        cities: towns.entries.size,
        modelHeights: lib ? lib.templateHeights() : {},
        works: works ? works.info() : null,
        barbarians: barbs ? barbs.info() : null,
        fauna: fauna ? fauna.info() : null,
        places: places ? places.info() : null,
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
        marks: tracks?.object.geometry.instanceCount || 0,
        brakes: brakes.level,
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

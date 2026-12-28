// Rendering side of the game page (M10 split of game.js): the map
// container, viewport and camera, the Unciv sprites, the frame model both
// renderers draw from, and the 2D / 3D renderer switch. Renderers own no
// game state.

import { conquerTileBlocker, isCivilian } from './empire.js';
import { eraIndex } from './tech-tree.js';
import { key } from './hex.js';
import { BARBARIAN, besiegedNow, siegeLeft, siegeMax } from './rules.js';
import { fogSignature } from './fog.js';
import { IMPROVEMENTS, isWorking, workCode } from './terrain-work.js';
import { RESOURCE_DEFS } from '../engine/resource-model.js';
import {
  boundsOf,
  clampPan,
  clearestShift,
  fitToView,
  freeRect,
  roomyRect,
  shiftToRect,
  tapFriendlyFit,
  worldToScreen,
} from './camera.js';
import { DEFAULT_PITCH } from './camera3d.js';
import { createFrameScheduler } from './frame-scheduler.js';
import { createRenderer2D } from './render2d.js';
import { modelIdFor } from './model-manifest.js';
import { landscapeOf } from './paisaje.js';
import { saveFallbackFlag, saveRenderer } from './settings.js';
import { createUncover } from './uncover.js';
import { shownYields } from './yields.js';
import { createYieldMarks } from './yield-marks.js';
import { createMarks } from './map-tags.js';
import { turnsToWalk } from './rumbo.js';
import { cityName, t } from './textos.js';
import { isWorld } from './mundo.js';
import { setFoe } from './retratos.js';
import { rivalId } from './rival-labels.js';
import {
  barbarianTargetAt,
  canUnitAttack,
  citiesOf,
  fogViewer,
  fxQueue,
  getCellUnit,
  getNeighbors,
  getRaiderAt,
  getSelectedCity,
  getSelectedHuman,
  hexToPixel,
  humanCapital,
  humanReach,
  inSight,
  isIdleHumanCity,
  motion,
  orderOf,
  restOf,
  routeTo,
  seenBy,
  state,
  store,
  UNIT_DEFS,
  unitName,
  urlOptions,
} from './game.js';
import {
  compactHud,
  drawMaps,
  log,
  positionCards,
  syncUi,
  ui,
  hudPanels,
  overLand,
} from './ui.js';
import {
  aimedHex,
  boardCursor,
  canGiveOrders,
  draftNow,
  gestures,
} from './input.js';

const canvas = document.getElementById('arena');
export const arenaWrap = document.getElementById('arenaWrap');
const mapLabels = document.getElementById('mapLabels');
export const HEX_SIZE = 34;
export const KEY_PAN_PX = 80;
const CAMERA_MARGIN_PX = 16;
export const DEG = Math.PI / 180;
export const ROTATE_STEP = 15 * DEG;
export const TILT_STEP = 5 * DEG;

const ASSET_BASE = '../assets/unciv/';

// City art by era (Frontier, Foundry, Circuit, Orbital).
const CITY_ERA_FILES = [
  'City_center-Ancient_era.png',
  'City_center-Medieval_era.png',
  'City_center-Industrial_era.png',
  'City_center-Modern_era.png',
];

// ---- Viewport and camera ------------------------------------------------
// The map container (#arenaWrap) is measured by a ResizeObserver; the active
// renderer sizes its own canvas. state.camera {x, y, zoom} in 2D world px is
// the one source of focus and zoom for both renderers; the 3D view derives
// its orbit camera from it plus state.view3d. All 2D math lives in
// camera.js, the 3D math in camera3d.js.

export const viewport = { width: 1, height: 1, dpr: 1 };

function mapBounds() {
  return boundsOf(state.mapCells, HEX_SIZE);
}

// The island (land hexes) rather than the whole ocean ring.
function landBounds() {
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  return boundsOf(land.length ? land : state.mapCells, HEX_SIZE);
}

// Smallest window Fit frames, in hexes: on turn 1 the explored patch is
// tiny, and this keeps a ring of unexplored ground in view around it.
const FRAME_MIN_COLS = 10;
const FRAME_MIN_ROWS = 7.5;

// What Fit frames: the hexes the viewer has explored, grown evenly to at
// least FRAME_MIN_COLS x FRAME_MIN_ROWS so the explored patch sits in the
// middle with some unknown ground around it. With the fog off (match over,
// or "Whole map" in LLM vs LLM) the whole island. Returns { frame, known }:
// known is the centres of the explored hexes, and outline their outer corners
// when the frame is no bigger than they are.
function frameBounds() {
  const land = landBounds();
  const viewer = fogViewer();
  const seen = viewer ? state.fog?.[viewer]?.seen : null;
  const cells = seen ? state.mapCells.filter(cell => seen.has(key(cell.q, cell.r))) : [];
  if (!cells.length) return { frame: land, known: [], outline: null };
  const known = boundsOf(cells, HEX_SIZE);
  const grow = (lo, hi, min) => {
    const extra = Math.max(0, min - (hi - lo)) / 2;
    return [lo - extra, hi + extra];
  };
  const [minX, maxX] = grow(known.minX, known.maxX, FRAME_MIN_COLS * Math.sqrt(3) * HEX_SIZE);
  const [minY, maxY] = grow(known.minY, known.maxY, FRAME_MIN_ROWS * 1.5 * HEX_SIZE);
  const grown = maxX - minX > known.maxX - known.minX || maxY - minY > known.maxY - known.minY;
  return { frame: { minX, minY, maxX, maxY }, known: cells, outline: grown ? null : rowEnds(cells) };
}

// The sheet of the map as the player has it, for a view that moves on its own:
// the corners of what is known (2D world px) and the rows of the view that the
// bars at the top and, on a phone, at the bottom leave free.
function mapSheet() {
  const seen = state.fog?.[fogViewer()]?.seen;
  const cells = seen ? state.mapCells.filter(cell => seen.has(key(cell.q, cell.r))) : state.mapCells;
  const wrap = arenaWrap.getBoundingClientRect();
  return {
    outline: rowEnds(cells),
    top: Math.max(0, ui.hudStatus.getBoundingClientRect().bottom - wrap.top),
    bottom: compactHud() && ui.turnDock.offsetHeight ? ui.turnDock.getBoundingClientRect().top - wrap.top : viewport.height,
  };
}

// The corners of the first and the last hex of every row of `cells`.
function rowEnds(cells) {
  const rows = new Map();
  for (const cell of cells) {
    const row = rows.get(cell.r) || { y: cell.y, minX: Infinity, maxX: -Infinity };
    row.minX = Math.min(row.minX, cell.x);
    row.maxX = Math.max(row.maxX, cell.x);
    rows.set(cell.r, row);
  }
  const half = HEX_SIZE * Math.sqrt(3) / 2;
  return [...rows.values()].flatMap(row => [row.minX - half, row.maxX + half].flatMap(x => [-HEX_SIZE, HEX_SIZE].map(dy => ({ x, y: row.y + dy }))));
}

export function updateZoomLabel() {
  ui.btnFit.title = t('tools.fit.why', { n: Math.round(state.camera.zoom * 100) });
}

// clamp: false is used by the 3D view, which keeps its own limits.
// Player moves (touched) clamp softly against the current camera: a view
// the 3D renderer left outside the 2D limits keeps its focus instead of
// snapping, and can only move back toward the map.
export function setCamera(next, { touched = true, clamp = true } = {}) {
  const keep = touched && state.camera ? state.camera : null;
  state.camera = clamp ? clampPan(next, mapBounds(), viewport, CAMERA_MARGIN_PX, keep) : { x: next.x, y: next.y, zoom: next.zoom };
  if (touched) state.cameraTouched = true;
  updateZoomLabel();
  invalidate();
}

function setView3d(next) {
  state.view3d = { yaw: next.yaw, pitch: next.pitch };
  invalidate();
}

// What stays over the board all through a match. Toasts pass, and cards and
// the drawer are opened by the player, so the view does not make room for them.
function panelRects() {
  const wrap = arenaWrap.getBoundingClientRect();
  // The rest sits in the notebook, which the player opens.
  const shown = [ui.hudStatus, ui.rivalPlate, ui.turnDock, ui.viewNote];
  return shown.map(el => el.getBoundingClientRect())
    .filter(r => r.width > 0 && r.height > 0)
    .map(r => ({ left: r.left - wrap.left, top: r.top - wrap.top, right: r.right - wrap.left, bottom: r.bottom - wrap.top }));
}

// The fit of the explored area (frameBounds) into the part of the board the
// interface leaves free, with the phone rule: on narrow screens hexes are at
// least 44 CSS px wide and the view keeps the human capital in sight.
// Returns { camera, wide, frame, known, panels, rect, focus }: camera is the 2D
// answer; the 3D view works its own out from the rest.
function computeFit() {
  const land = landBounds();
  const landFit = fitToView(land, viewport, CAMERA_MARGIN_PX, { ...state.cameraLimits, minZoom: 0.05 });
  // The player can always zoom back out to the whole island.
  state.cameraLimits = { minZoom: Math.min(1, landFit.zoom * 0.9), maxZoom: 2.5 };
  const { frame, known, outline } = frameBounds();
  // A tilted board is drawn less tall than it is.
  const tall = activeRenderer?.kind === '3d' ? Math.sin(DEFAULT_PITCH) : 1;
  const panels = panelRects();
  const want = { width: frame.maxX - frame.minX, height: (frame.maxY - frame.minY) * tall };
  const strict = freeRect(viewport, panels, want);
  // Turn 1 keeps the whole first view clear of the panels, and so does a phone
  // (its panels sit along the edges). Later the hexes would get small.
  const rect = state.turn <= 1 || compactHud() || !known.length ? strict : roomyRect(viewport, panels, want, known.map(cell => ({
    x: (cell.x - frame.minX) / (frame.maxX - frame.minX),
    y: (cell.y - frame.minY) / (frame.maxY - frame.minY),
    weight: cell.terrain !== 'water' && state.fog?.[fogViewer()]?.visible.has(key(cell.q, cell.r)) ? 1 : 0.35,
  })));
  // On a phone held upright the sheet of whoever is selected opens under the board.
  if (compactHud() && viewport.height > viewport.width) rect.bottom = Math.min(rect.bottom, viewport.height * 0.74);
  const room = { width: rect.right - rect.left, height: rect.bottom - rect.top };
  const fit = fitToView(frame, room, 0, state.cameraLimits);
  // A phone cannot show it all: the selected unit stays in view, so the
  // orders beside End turn go to a unit the player sees.
  const focus = getSelectedHuman() || humanCapital();
  const centred = tapFriendlyFit(fit, room, {
    // 44 CSS px touch targets, plus a pixel of headroom for rounding. Upright there
    // is height to spare, and the land fills it.
    minHexCss: viewport.height > viewport.width ? 66 : 45,
    hexWidthWorld: Math.sqrt(3) * HEX_SIZE,
    narrowMaxWidth: viewport.width <= 700 || compactHud() ? Infinity : 0, // a phone on its side too
    focus: focus ? hexToPixel(focus.q, focus.r) : null,
    bounds: frame,
    limits: state.cameraLimits,
  });
  const camera = shiftToRect(centred, viewport, rect);
  // Hexes at the tappable size may need more than the free part: shift the
  // view a little so most of the known ones stay clear.
  const wide = centred === fit;
  if (!wide) {
    const by = clearestShift(known.map(cell => worldToScreen(cell, camera, { ...viewport, dpr: 1 })), panels, viewport);
    camera.x -= by.x / camera.zoom;
    camera.y -= by.y / camera.zoom;
  }
  return { camera, wide, frame, known, outline, panels, rect, focus: { x: centred.x, y: centred.y } };
}

export function fitCamera() {
  const fit = computeFit();
  if (activeRenderer) activeRenderer.camera.fit(fit);
  else setCamera(fit.camera, { touched: false });
  state.cameraTouched = false;
}

function wrapCentreClient() {
  const rect = arenaWrap.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function setZoom(nextZoom, anchor = wrapCentreClient()) {
  if (!activeRenderer || !(nextZoom > 0)) return;
  activeRenderer.camera.zoomAt(anchor.x, anchor.y, nextZoom / state.camera.zoom);
}

export function centerOnSelection() {
  const unit = getSelectedHuman();
  const city = getSelectedCity();
  const target = unit || city || citiesOf('human')[0] || null;
  if (!target || !activeRenderer) return;
  activeRenderer.camera.centerOnHex(target.q, target.r);
}

// Client (CSS px, page viewport) position of a hex. Used by browser tests
// through HumanVsBotsDebug; the active renderer answers.
export function hexToClient(q, r) {
  return activeRenderer ? activeRenderer.hexToClient(q, r) : null;
}

export function measureViewport() {
  const width = arenaWrap.clientWidth;
  const height = arenaWrap.clientHeight;
  if (!width || !height) return;
  const dpr = Math.max(1, Math.min(4, window.devicePixelRatio || 1));
  const widthChanged = Math.abs(width - viewport.width) > 0.5;
  const changed = widthChanged || Math.abs(height - viewport.height) > 0.5 || dpr !== viewport.dpr;
  if (!changed) return;
  viewport.width = width;
  viewport.height = height;
  viewport.dpr = dpr;
  activeRenderer?.resize({ ...viewport });
  // Fit on resize. A height-only change (a phone's URL bar sliding away)
  // keeps a view the player has moved by hand.
  if (widthChanged || !state.cameraTouched) fitCamera();
  else if (activeRenderer?.kind === '3d') invalidate();
  else setCamera(state.camera, { touched: true });
}

function loadImage(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadAssets() {
  const unitPromises = Object.entries(UNIT_DEFS).map(async ([type, def]) => {
    state.assets.units[type] = await loadImage(ASSET_BASE + 'units/' + def.sprite);
  });
  const [cityEras, crosshair, fort] = await Promise.all([
    Promise.all(CITY_ERA_FILES.map(file => loadImage(ASSET_BASE + file))),
    loadImage(ASSET_BASE + 'Crosshair.png'),
    // M8: raider camps (Unciv's fort, MPL-2.0 like the other sprites).
    loadImage(ASSET_BASE + 'Fort.png'),
    ...unitPromises,
  ]);

  state.assets.fort = fort;
  state.assets.cityEras = cityEras;
  state.assets.city = cityEras[0];
  state.assets.uiCrosshair = crosshair;
}

// ---- Rendering -----------------------------------------------------------
// Both renderers draw one FrameModel per frame, and only when something
// called invalidate(): state changes (syncUi, game events), camera moves,
// resizes, sprite or model loads. Nothing renders while the board is idle.

export let activeRenderer = null;
let renderer2d = null;
const yieldPlates = createYieldMarks(mapLabels);
const marksOnLand = createMarks(mapLabels);
const uncover = createUncover();
let drawMs = 0;
// While the map comes to light, the time from one frame to the next tells
// more than the time of the draw call: slow painting only shows up there.
let frameStart = 0;
let uncovering = false;

export const scheduler = createFrameScheduler({
  raf: callback => requestAnimationFrame(callback),
  caf: handle => cancelAnimationFrame(handle),
  now: () => performance.now(),
  render: info => {
    if (!activeRenderer) return;
    const start = performance.now();
    const lastMs = uncovering ? Math.max(drawMs, start - frameStart) : drawMs;
    frameStart = start;
    const { frame, more } = uncover.slice(buildFrame(), { from: state.camera, lastMs });
    uncovering = more;
    frame.panels = hudPanels();
    const out = activeRenderer.render(frame, info);
    drawMs = performance.now() - start;
    const tilted = activeRenderer.kind === '3d';
    yieldPlates.update(frame.yields, {
      anchor: activeRenderer.anchorClient,
      tilt: tilted ? Math.sin(state.view3d.pitch) : 1,
      yaw: tilted ? state.view3d.yaw : 0,
      taken: frame.yields.length ? [...activeRenderer.takenBoxes(frame), ...overLand()] : [],
      hexAt: activeRenderer.groundAt,
    });
    marksOnLand.update(frame.signs, activeRenderer.anchorClient, frame.cities);
    const before = JSON.stringify(overLand());
    positionCards();
    // A sheet or a flag has moved: the figures of the land step aside in the next one.
    const moved = frame.yields.length > 0 && JSON.stringify(overLand()) !== before;
    drawMaps(frame, { hexSize: HEX_SIZE });
    // Running animations ask for the next frame; idle life (water, smoke,
    // clouds, breathing units) is redrawn at a lower rate.
    if (out?.active || more || moved) scheduler.invalidate();
    else if (out?.ambient) scheduleAmbient();
  },
});

// The hex at a point of the page, for taps and tips: a yield mark stands for
// its own hex, whatever is drawn behind it.
export function hexAtClient(clientX, clientY) {
  if (!activeRenderer) return null;
  const box = arenaWrap.getBoundingClientRect();
  return yieldPlates.hexAt(clientX - box.left, clientY - box.top) || activeRenderer.pickClient(clientX, clientY);
}

// The hex whose ground is at a point of the page, whoever stands in front of it: for
// a line drawn over the land.
export function groundAtClient(clientX, clientY) {
  if (!activeRenderer) return null;
  if (!activeRenderer.groundAt) return activeRenderer.pickClient(clientX, clientY);
  const box = arenaWrap.getBoundingClientRect();
  return activeRenderer.groundAt(clientX - box.left, clientY - box.top);
}

const AMBIENT_MS = 40;
let ambientTimer = null;
function scheduleAmbient() {
  if (ambientTimer) return;
  ambientTimer = setTimeout(() => {
    ambientTimer = null;
    if (!document.hidden) invalidate();
    else scheduleAmbient();
  }, document.hidden ? 1000 : AMBIENT_MS);
}

export function invalidate() {
  scheduler.invalidate();
}

function ownerSignature() {
  let owners = '';
  for (const cell of state.mapCells) owners += cell.owner === 'human' ? 'h' : cell.owner === 'bot' ? 'b' : '.';
  return owners;
}

// Hints for the selected unit, computed with the same helpers as
// handlePlayerCellClick (which stays the authority).
export function computeHighlights() {
  const selectedCity = getSelectedCity();
  const h = {
    selected: null,
    move: [],
    attack: [],
    conquer: [],
    city: selectedCity ? { q: selectedCity.q, r: selectedCity.r } : null,
    cursor: boardCursor(),
  };
  const sel = getSelectedHuman();
  if (!sel) return h;
  h.selected = { q: sel.q, r: sel.r };
  // A line being drawn is a route already; with a single hex, that hex.
  const draft = draftNow();
  if (draft) {
    if (draft.line.length === 1) h.conquer = draft.line.map(({ q, r }) => ({ q, r }));
    return h;
  }
  if (!state.inMatch || state.phase !== 'player' || state.matchMode !== 'human-vs-llm' || sel.acted) return h;
  const visible = state.fog?.human?.visible;
  for (const n of getNeighbors(sel.q, sel.r)) {
    const cell = state.mapByKey[key(n.q, n.r)];
    const botThere = getCellUnit(n.q, n.r, 'bot') || barbarianTargetAt(n.q, n.r);
    const botSeen = botThere && (!visible || visible.has(key(n.q, n.r)));
    if (state.captureMode) {
      if (isCivilian(sel.unitType) || botThere) continue;
      if (!conquerTileBlocker(cell, 'human')) h.conquer.push({ q: n.q, r: n.r });
      continue;
    }
    if (botSeen && canUnitAttack(sel)) h.attack.push({ q: n.q, r: n.r });
  }
  if (state.captureMode) return h;
  // The movement ring: every hex rules.reachable allows, with its cost.
  for (const hex of humanReach(sel).values()) {
    h.move.push({ q: hex.q, r: hex.r, capture: hex.capture, cost: hex.cost });
  }
  return h;
}

// The route the board draws for the selected unit: to the hex the mouse is on
// while the player chooses, else the trip it is on. null, or { unitId, path,
// today, turns } as rumbo.trace gives it, turns being the ones still to walk.
function currentTrail() {
  const unit = getSelectedHuman();
  if (!unit || !canGiveOrders() || state.captureMode) return null;
  const draft = draftNow();
  if (draft) {
    const path = draft.plan?.path || draft.line;
    return path.length > 1 ? { unitId: unit.id, path, today: path.length - 1, turns: draft.plan?.turns ?? 0 } : null;
  }
  const aim = aimedHex(unit);
  const order = aim ? null : orderOf(unit);
  const route = aim ? routeTo(unit, aim) : order?.route;
  if (order?.kind === 'work') return route?.path.length > 1 ? { unitId: unit.id, path: route.path, today: 0, turns: order.turns } : null;
  return route?.turns ? { unitId: unit.id, path: route.path, today: route.today, turns: turnsToWalk(route) } : null;
}

export function buildFrame() {
  const viewer = fogViewer();
  const fog = viewer ? state.fog[viewer] : null;
  const units = [];
  // Whose robots they are: they have its face, on the board and on the cards.
  const foe = setFoe(isWorld(state) ? 'balanced' : rivalId(state.selectedAI));
  for (const unit of [...state.humans, ...state.bots]) {
    if (!unit.alive) continue;
    // Enemies outside the viewer's sight are not drawn.
    if (!seenBy(viewer, unit.kind, unit.q, unit.r)) continue;
    units.push({
      id: unit.id,
      q: unit.q,
      r: unit.r,
      kind: unit.kind,
      unitType: unit.unitType,
      modelId: modelIdFor(unit),
      label: unitName(unit),
      tier: UNIT_DEFS[unit.unitType]?.tier || 1,
      hpPct: Math.max(0, unit.hp) / unit.hpMax,
      damaged: unit.hp < unit.hpMax,
      selected: unit.id === state.selectedUnitId && unit.kind === 'human',
      // A worker on a job is busy, not spent: it keeps its colours.
      acted: !!unit.acted && !isWorking(unit) && !unit.stays,
      // Days it is still busy seeing to a place (lugares.js).
      stays: unit.stays || 0,
      onCity: !!state.cityByPos[key(unit.q, unit.r)],
      // A job in progress: { improvement, turnsLeft, turns }.
      working: isWorking(unit)
        ? { improvement: unit.task.improvement, turnsLeft: unit.task.turnsLeft, turns: IMPROVEMENTS[unit.task.improvement].turns }
        : null,
      level: unit.level || 1,
      fortified: !!unit.fortified,
      // Where inside its hex it stands, and who it is (retratos.js).
      rest: restOf(unit),
      person: unit.person || null,
      rival: unit.kind === 'bot' ? foe : null,
    });
  }
  // M8: raiders the viewer sees (neutral: kind 'barbarian').
  for (const unit of state.barbarians || []) {
    if (!unit.alive || !inSight(unit.q, unit.r)) continue;
    units.push({
      id: unit.id,
      q: unit.q,
      r: unit.r,
      kind: BARBARIAN,
      unitType: 'raider',
      modelId: 'unit-raider',
      label: t('thing.raider'),
      tier: 1,
      hpPct: Math.max(0, unit.hp) / unit.hpMax,
      damaged: unit.hp < unit.hpMax,
      selected: false,
      acted: false,
      onCity: false,
      working: null,
      level: unit.level || 1,
      fortified: false,
      rest: restOf(unit),
      person: null,
    });
  }
  const known = knownWorks(viewer);
  const camps = knownCamps(viewer);
  const resources = knownResources(fog);
  return {
    mapVersion: state.mapVersion,
    ownerSignature: ownerSignature(),
    cells: state.mapCells,
    mapByKey: state.mapByKey,
    fog,
    fogSignature: fog ? `${viewer}:${fogSignature(fog, state.mapCells)}` : '',
    cities: state.cities.filter(city => seenBy(viewer, city.owner, city.q, city.r)).map(city => ({
      id: city.id,
      q: city.q,
      r: city.r,
      owner: city.owner,
      name: cityName(city.name),
      capital: !!city.capital,
      pop: city.pop,
      buildings: city.buildings,
      era: eraIndex(state.research[city.owner]?.researched || []),
      idle: isIdleHumanCity(city),
      selected: state.selectedCityId === city.id,
      siege: besiegedNow(city, state.turn) ? { left: siegeLeft(city, state.turn), max: siegeMax(city) } : null,
    })),
    units,
    // Roads, farms and mines as the viewer knows them (fog memory for hexes
    // out of sight): Map key -> work code ('r', 'f', 'm', 'rf', 'rm').
    works: known.works,
    worksSignature: known.signature,
    // The herds, the places and the hour of the day (paisaje.js).
    ...landscapeOf(state, viewer, fog),
    // M8: raider camps as the viewer knows them (remembered ones dimmed) and
    // resources on every hex it has seen.
    camps,
    campsSignature: camps.map(c => `${c.id}:${c.q},${c.r}:${c.remembered ? 'm' : Math.round(c.hpPct * 20)}:${c.guarded ? 1 : 0}`).join(';'),
    resources: resources.list,
    resourcesSignature: resources.signature,
    // What the player wrote on the land (obra.js).
    signs: viewer === 'bot' ? [] : state.signs || [],
    highlights: computeHighlights(),
    trail: currentTrail(),
    yields: shownYields({
      playing: state.inMatch && state.phase === 'player' && state.matchMode === 'human-vs-llm',
      // Whoever draws looks at the line.
      unit: draftNow() ? null : getSelectedHuman(),
      cells: state.mapCells,
      fog,
      works: known.works,
    }),
    phase: state.phase,
    inMatch: state.inMatch,
  };
}

// M8: the camps the viewer knows: live ones in sight, remembered ones
// (from its fog memory) where it saw them last.
function knownCamps(viewer) {
  const fog = viewer ? state.fog?.[viewer] : null;
  const out = [];
  const live = new Map((state.camps || []).map(c => [c.id, c]));
  for (const camp of state.camps || []) {
    if (fog && !fog.visible.has(key(camp.q, camp.r))) continue;
    out.push({ id: camp.id, q: camp.q, r: camp.r, hpPct: camp.hp / camp.hpMax, remembered: false, guarded: !!getRaiderAt(camp.q, camp.r) });
  }
  if (fog?.camps) {
    for (const memo of Object.values(fog.camps)) {
      if (fog.visible.has(key(memo.q, memo.r))) continue;
      out.push({ id: memo.id, q: memo.q, r: memo.r, hpPct: 1, remembered: true, guarded: false, live: live.has(memo.id) });
    }
  }
  return out.sort((a, b) => a.id - b.id);
}

// M8: resources on every hex the viewer has seen (they never move).
function knownResources(fog) {
  const list = [];
  for (const cell of state.mapCells) {
    if (!cell.resource) continue;
    if (fog && !fog.seen.has(key(cell.q, cell.r))) continue;
    list.push({ q: cell.q, r: cell.r, resource: cell.resource, marker: RESOURCE_DEFS[cell.resource]?.marker || '#fbbf24' });
  }
  return { list, signature: list.map(item => `${item.q},${item.r}:${item.resource}`).join(';') };
}

// What the viewer knows of the land's works: the hex itself while in
// sight (or with the fog off), the remembered code for a hex seen before,
// nothing for a hex never seen.
function knownWorks(viewer) {
  const fog = viewer ? state.fog?.[viewer] : null;
  const works = new Map();
  const parts = [];
  for (const cell of state.mapCells) {
    const k = key(cell.q, cell.r);
    let code = '';
    if (!fog || fog.visible.has(k)) code = workCode(cell);
    else if (fog.seen.has(k)) code = fog.works?.[k] || '';
    if (code) {
      works.set(k, code);
      parts.push(`${k}:${code}`);
    }
  }
  return { works, signature: parts.join(';') };
}

// What the viewer knows about a side: everything for its own side (or with
// the fog off), otherwise only the cities and units it sees right now.
export function sideIntel(side, viewer = fogViewer()) {
  const roster = (side === 'human' ? state.humans : state.bots).filter(u => u.alive);
  const cities = citiesOf(side);
  if (!viewer || viewer === side) return { full: true, cities: cities.length, units: roster.length };
  const visible = state.fog?.[viewer]?.visible;
  const inSight = (q, r) => !!visible?.has(key(q, r));
  return {
    full: false,
    cities: cities.filter(city => inSight(city.q, city.r)).length,
    units: roster.filter(unit => inSight(unit.q, unit.r)).length,
  };
}
export let webgl = { ok: false, caveat: false };
let switchToken = 0;
let switchInFlight = null;
let contextLosses = 0;

function detectWebGL2() {
  const probe = attrs => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', attrs);
      if (!gl) return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  };
  if (probe({ failIfMajorPerformanceCaveat: true })) return { ok: true, caveat: false };
  if (probe({})) return { ok: true, caveat: true };
  return { ok: false, caveat: false };
}

// Boot: the 2D renderer is created once and is the first view.
export function mountRenderer2D() {
  renderer2d = createRenderer2D({
    canvas,
    hexSize: HEX_SIZE,
    getCamera: () => state.camera,
    setCamera,
    getCameraLimits: () => state.cameraLimits,
    getSheet: mapSheet,
    getAssets: () => state.assets,
    mapBounds,
    invalidate,
  });
  activeRenderer = renderer2d;
  renderer2d.mount();
}

// Boot: probes WebGL 2 once and keeps the answer.
export function probeWebGL() {
  webgl = detectWebGL2();
  return webgl;
}

export function setViewNote(text) {
  ui.viewNote.textContent = text || '';
  ui.viewNote.hidden = !text;
}

export function updateViewControls() {
  const is3d = activeRenderer?.kind === '3d';
  ui.btnView2d.setAttribute('aria-pressed', String(!is3d));
  ui.btnView3d.setAttribute('aria-pressed', String(is3d));
  ui.btnView3d.disabled = !webgl.ok || contextLosses >= 2;
  ui.btnView3d.title = !webgl.ok
    ? t('set.view.no')
    : t(contextLosses >= 2 ? 'set.view.lost' : 'set.view.3d.why');
  ui.view3dRow.hidden = !is3d;
}

function rendererDeps() {
  return {
    container: arenaWrap,
    labels: mapLabels,
    hexSize: HEX_SIZE,
    getCamera: () => state.camera,
    setCamera,
    getView3d: () => state.view3d,
    setView3d,
    getCameraLimits: () => state.cameraLimits,
    getSheet: mapSheet,
    getViewport: () => ({ ...viewport }),
    buildFrame,
    invalidate,
    onContextLost: handleContextLost,
    onSlow: handleSlow,
    quality: urlOptions.quality,
    perfWatchdog: urlOptions.perf !== 'off',
    getMotion: () => motion,
    takeFx: () => fxQueue.splice(0),
    warn: (...args) => console.warn(...args),
  };
}

function activate(next) {
  const previous = activeRenderer;
  if (previous && previous !== next) previous.unmount();
  activeRenderer = next;
  if (next === renderer2d) next.mount();
  next.resize({ ...viewport });
  gestures.reset();
  gestures.setCapabilities({ rotate: next.kind === '3d', tilt: next.kind === '3d' });
  arenaWrap.classList.toggle('view-3d', next.kind === '3d');
  // Before a match, a view the player never moved is re-fitted for the new
  // renderer (a tilted board needs more room). During a match the switch
  // keeps the focus and zoom exactly.
  if (!state.cameraTouched && !state.inMatch) fitCamera();
  // Entering 2D keeps the 3D focus as is (3D allows a looser pan range);
  // later 2D moves clamp softly from there, see setCamera.
  else if (next.kind === '2d') setCamera(state.camera, { touched: state.cameraTouched, clamp: false });
  updateViewControls();
  syncUi();
  invalidate();
}

export async function switchRenderer(next, { persist = false, reason = '' } = {}) {
  const token = ++switchToken;
  if (persist) {
    saveRenderer(store, next);
    if (next === '3d') saveFallbackFlag(store, null);
  }
  if (next === '2d') {
    if (activeRenderer !== renderer2d) activate(renderer2d);
    if (reason) setViewNote(reason);
    else if (persist) setViewNote('');
    return true;
  }
  if (activeRenderer?.kind === '3d') return true;
  if (!webgl.ok) {
    setViewNote('3D needs WebGL 2, which is not available here; showing 2D.');
    updateViewControls();
    return false;
  }
  if (contextLosses >= 2) {
    setViewNote('3D lost its graphics context twice; staying in 2D for this session.');
    return false;
  }
  let created = null;
  const attempt = (async () => {
    const mod = await import('./render3d.js');
    created = mod.createRenderer3D(rendererDeps());
    await created.mount();
    return created;
  })();
  switchInFlight = attempt;
  try {
    const r3d = await attempt;
    if (token !== switchToken) {
      // A newer switch won while this one was loading.
      r3d.unmount();
      return false;
    }
    activate(r3d);
    setViewNote('');
    return true;
  } catch (error) {
    console.warn('3D view could not start; using 2D.', error);
    try { created?.unmount(); } catch { /* nothing to free */ }
    if (token === switchToken) {
      setViewNote(t('view.failed'));
      log(t('view.failed'), 'warn');
      if (activeRenderer !== renderer2d) activate(renderer2d);
    }
    return false;
  } finally {
    if (switchInFlight === attempt) switchInFlight = null;
  }
}

function handleContextLost() {
  contextLosses += 1;
  const message = t(contextLosses >= 2 ? 'view.lost.twice' : 'view.lost');
  console.warn(message);
  log(message, 'warn');
  switchRenderer('2d', { reason: message });
}

function handleSlow() {
  saveFallbackFlag(store, 'slow');
  const message = t('view.slow');
  console.warn(message);
  log(message, 'warn');
  switchRenderer('2d', { reason: message });
}

import {
  createAIOpponentController,
  createLocalOpenAIProvider,
  createMcpProvider,
  createProxyProvider,
  getAntiFarmMetadata,
} from './ai-opponent.js';
import { connectHub } from './hub-bridge.js';
import {
  advanceBeacons,
  advanceCity,
  BEACON_TURNS,
  beaconTaken,
  bordersShare,
  cancelBeaconsInCity,
  canQueueItem,
  captureCity,
  chooseAutoBuild,
  cityEconomy,
  claimCityTerritory,
  conquerTileBlocker,
  createHexCity,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  dominionWinner,
  foundCityBlocker,
  isSideEliminated,
  itemLabel,
  nextCityName,
  productionOptionsFor,
  queueItem,
  refreshQueueOptions,
  releaseCityTerritory,
  removeQueueItem,
  startBeacon,
  transferCityTerritory,
  unitDisplayName,
  updateDominionStreaks,
} from './empire.js';
import {
  advanceResearch,
  chooseBotResearch,
  createResearchState,
  ERAS,
  eraIndex,
  eraName,
  findTech,
  getAvailableTechs,
  selectResearch,
  sightBonus,
  STYLE_PERSONALITY,
  turnsToResearch,
} from './tech-tree.js';
import { hexToPixelRaw } from './hex.js';
import { generate as generateMap, MAP_SIZES, normalizeMapSize, normalizeSeed } from './mapgen.js';
import { computeVisible, fogSignature, fogView, mergeSeen } from './fog.js';
import { buildProofSnapshot as buildProofPayload, RULES_VERSION, stateHash } from './proof.js';
import {
  boundsOf,
  clampPan,
  fitToView,
  panBy,
  tapFriendlyFit,
} from './camera.js';
import {
  nextIdleUnit,
  placeCard,
  turnButtonModel,
  turnsLabel,
  turnsToBuild,
  unitCardModel,
} from './context-actions.js';
import { createFrameScheduler } from './frame-scheduler.js';
import { createGestureRecognizer } from './gestures.js';
import { createRenderer2D } from './render2d.js';
import { modelIdFor } from './model-manifest.js';
import { DEFAULT_VIEW3D } from './camera3d.js';
import { createAudioEngine } from './audio.js';
import { normalizeAudioSettings } from './audio-events.js';
import {
  chooseInitialRenderer,
  loadAudioSettings,
  loadFallbackFlag,
  loadRenderer,
  parseUrlOptions,
  safeStorage,
  saveAudioSettings,
  saveFallbackFlag,
  saveRenderer,
} from './settings.js';

const canvas = document.getElementById('arena');
const arenaWrap = document.getElementById('arenaWrap');
const mapLabels = document.getElementById('mapLabels');
const HEX_SIZE = 34;
const KEY_PAN_PX = 80;
const CAMERA_MARGIN_PX = 16;
const DEG = Math.PI / 180;
const ROTATE_STEP = 15 * DEG;
const TILT_STEP = 5 * DEG;

const ASSET_BASE = '../civ-lite/assets/unciv/';
const TERRAIN_FILES = {
  plains: 'Grassland.png',
  forest: 'Forest.png',
  hill: 'Hill.png',
  water: 'Coast.png',
  desert: 'Desert.png',
};

// tier: 1 basic, 2 from Smeltery, 3 from Automata (2D draws gold pips).
const UNIT_DEFS = {
  warrior: { hp: 95, atk: 16, sprite: 'Warrior.png', label: 'W', tier: 1 },
  car: { hp: 130, atk: 23, sprite: 'Tank.png', label: 'C', tier: 2 },
  tank: { hp: 170, atk: 31, sprite: 'Tank.png', label: 'T', tier: 3 },
  robot: { hp: 120, atk: 20, sprite: 'Infantry.png', label: 'R', tier: 1 },
  robot_mk2: { hp: 135, atk: 24, sprite: 'Musketman.png', label: 'M', tier: 2 },
  sentinel: { hp: 165, atk: 30, sprite: 'Cavalry.png', label: 'S', tier: 3 },
  settler: { hp: 40, atk: 0, sprite: 'Settler.png', label: 'S', canAttack: false, tier: 1 },
};

// City art by era (Frontier, Foundry, Circuit, Orbital).
const CITY_ERA_FILES = [
  'City_center-Ancient_era.png',
  'City_center-Medieval_era.png',
  'City_center-Industrial_era.png',
  'City_center-Modern_era.png',
];

// ?fastsci=1 multiplies science by 10. For local verification only: such
// matches are tagged in their proofs and never reported to the hub.
const FAST_SCIENCE = new URLSearchParams(globalThis.location?.search || '').get('fastsci') === '1' ? 10 : 1;

// Difficulty scales the bot side's city production.
const DIFFICULTY_PROD = { easy: 0.85, normal: 1, hard: 1.15 };

const QUEUE_REASON_TEXT = {
  'settler-needs-pop-2': 'A Pioneer needs the city at pop 2 or more (it costs 1 pop).',
  'already-built': 'That building already stands in this city.',
  'already-queued': 'That is already in the queue.',
  'beacon-taken': 'One Beacon per side: yours is already queued or transmitting.',
  'unknown-item': 'Unknown production item.',
};

const FOUND_REASON_TEXT = {
  water: 'Cannot found a city on water.',
  'too-close-to-city': 'Too close: a city needs 3 hexes of distance from every other city.',
  'enemy-territory': 'Cannot found inside enemy territory.',
  'off-map': 'That tile is off the map.',
};

const CONQUER_REASON_TEXT = {
  water: 'Cannot conquer a water tile.',
  'already-owned': 'That tile is already yours.',
  'city-borders': 'Tiles inside city borders change hands only by capturing the city.',
  'off-map': 'That tile is off the map.',
};

const LLM_MODELS = {
  'claude-3-5-sonnet': { name: 'Claude 3.5 Sonnet', difficulty: 'Hard', atkMul: 1.08, hpMul: 1.05, style: 'balanced' },
  'claude-3-opus': { name: 'Claude 3 Opus', difficulty: 'Very Hard', atkMul: 1.14, hpMul: 1.1, style: 'aggressive' },
  'clawbot-v2': { name: 'Clawbot v2', difficulty: 'Medium', atkMul: 1.0, hpMul: 1.0, style: 'swarm' },
  'gpt-4o': { name: 'OpenAI GPT-4o', difficulty: 'Hard', atkMul: 1.1, hpMul: 1.04, style: 'balanced' },
  'gpt-4.1-mini': { name: 'OpenAI GPT-4.1 mini', difficulty: 'Medium', atkMul: 0.98, hpMul: 1.03, style: 'defensive' },
  'o1-mini': { name: 'OpenAI o1-mini', difficulty: 'Very Hard', atkMul: 1.12, hpMul: 1.08, style: 'aggressive' },
};

const ui = {
  panelDrawer: document.getElementById('panelDrawer'),
  btnTogglePanel: document.getElementById('btnTogglePanel'),
  btnCloseDrawer: document.getElementById('btnCloseDrawer'),
  btnQuickMute: document.getElementById('btnQuickMute'),
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnFit: document.getElementById('btnFit'),
  btnCenter: document.getElementById('btnCenter'),
  hud: document.getElementById('hud'),
  hudTurn: document.getElementById('hudTurn'),
  hudPhase: document.getElementById('hudPhase'),
  hudHuman: document.getElementById('hudHuman'),
  hudBot: document.getElementById('hudBot'),
  hudStatus: document.getElementById('hudStatus'),
  mapTools: document.getElementById('mapTools'),
  unitCard: document.getElementById('unitCard'),
  unitCardDot: document.getElementById('unitCardDot'),
  unitCardTitle: document.getElementById('unitCardTitle'),
  unitCardState: document.getElementById('unitCardState'),
  unitCardHp: document.getElementById('unitCardHp'),
  unitCardActions: document.getElementById('unitCardActions'),
  unitCardHint: document.getElementById('unitCardHint'),
  cityCard: document.getElementById('cityCard'),
  cityCardDot: document.getElementById('cityCardDot'),
  cityCardTitle: document.getElementById('cityCardTitle'),
  cityCardStats: document.getElementById('cityCardStats'),
  cityCardResearch: document.getElementById('cityCardResearch'),
  researchGroup: document.getElementById('researchGroup'),
  researchSelect: document.getElementById('researchSelect'),
  researchBar: document.getElementById('researchBar'),
  researchBarWrap: document.getElementById('researchBarWrap'),
  researchNote: document.getElementById('researchNote'),
  researchDone: document.getElementById('researchDone'),
  eraState: document.getElementById('eraState'),
  humanEra: document.getElementById('humanEra'),
  beaconState: document.getElementById('beaconState'),
  cityCardNow: document.getElementById('cityCardNow'),
  cityCardQueue: document.getElementById('cityCardQueue'),
  cityCardBuild: document.getElementById('cityCardBuild'),
  cityCardHint: document.getElementById('cityCardHint'),
  btnCityClose: document.getElementById('btnCityClose'),
  turnDock: document.getElementById('turnDock'),
  dockChips: document.getElementById('dockChips'),
  btnTurn: document.getElementById('btnTurn'),
  turnNote: document.getElementById('turnNote'),
  toasts: document.getElementById('toasts'),
  setupCard: document.getElementById('setupCard'),
  setupOutcome: document.getElementById('setupOutcome'),
  btnSetupClose: document.getElementById('btnSetupClose'),
  btnOpenSetup: document.getElementById('btnOpenSetup'),
  walletState: document.getElementById('walletState'),
  humansCount: document.getElementById('humansCount'),
  botsCount: document.getElementById('botsCount'),
  turnCount: document.getElementById('turnCount'),
  phaseState: document.getElementById('phaseState'),
  proofCount: document.getElementById('proofCount'),
  matchState: document.getElementById('matchState'),
  selectedAI: document.getElementById('selectedAI'),
  selectedAIProvider: document.getElementById('selectedAIProvider'),
  selectedMode: document.getElementById('selectedMode'),
  selectedHumanModel: document.getElementById('selectedHumanModel'),
  selectedDifficulty: document.getElementById('selectedDifficulty'),
  humanTerritory: document.getElementById('humanTerritory'),
  botTerritory: document.getElementById('botTerritory'),
  humanCities: document.getElementById('humanCities'),
  botCities: document.getElementById('botCities'),
  humanDominion: document.getElementById('humanDominion'),
  botDominion: document.getElementById('botDominion'),
  walletHint: document.getElementById('walletHint'),
  aiSelect: document.getElementById('aiSelect'),
  aiProviderSelect: document.getElementById('aiProviderSelect'),
  aiEndpointInput: document.getElementById('aiEndpointInput'),
  aiModelInput: document.getElementById('aiModelInput'),
  aiConnectionState: document.getElementById('aiConnectionState'),
  btnTestAiProvider: document.getElementById('btnTestAiProvider'),
  modeSelect: document.getElementById('modeSelect'),
  llmHumanSelect: document.getElementById('llmHumanSelect'),
  difficultySelect: document.getElementById('difficultySelect'),
  mapSizeSelect: document.getElementById('mapSizeSelect'),
  seedInput: document.getElementById('seedInput'),
  fogViewSelect: document.getElementById('fogViewSelect'),
  resultBanner: document.getElementById('resultBanner'),
  resultPlate: document.getElementById('resultPlate'),
  btnView2d: document.getElementById('btnView2d'),
  btnView3d: document.getElementById('btnView3d'),
  view3dRow: document.getElementById('view3dRow'),
  btnRotateLeft: document.getElementById('btnRotateLeft'),
  btnRotateRight: document.getElementById('btnRotateRight'),
  btnNorth: document.getElementById('btnNorth'),
  viewNote: document.getElementById('viewNote'),
  btnMute: document.getElementById('btnMute'),
  musicVolume: document.getElementById('musicVolume'),
  sfxVolume: document.getElementById('sfxVolume'),
  musicVolumeValue: document.getElementById('musicVolumeValue'),
  sfxVolumeValue: document.getElementById('sfxVolumeValue'),
  log: document.getElementById('log'),
  btnConnect: document.getElementById('btnConnect'),
  btnStart: document.getElementById('btnStart'),
  btnProof: document.getElementById('btnProof'),
  btnExportProofs: document.getElementById('btnExportProofs'),
  btnEnd: document.getElementById('btnEnd'),
  btnReset: document.getElementById('btnReset'),
};

const state = {
  connected: false,
  walletless: false,
  inMatch: false,
  // True once a match has been played on this arena (Start resets first).
  arenaUsed: false,
  // Set when a match ends (victory or End Game) until the arena is reset.
  matchOver: false,
  outcome: '',
  phase: 'player',
  turn: 0,
  matchMode: 'human-vs-llm',
  selectedAI: 'claude-3-5-sonnet',
  selectedHumanModel: 'claude-3-5-sonnet',
  selectedDifficulty: 'normal',
  aiOpponent: {
    provider: 'heuristic',
    endpoint: '/api/ai-opponent/decide',
    model: 'claude-3-5-sonnet',
    connectionState: 'Heuristic fallback ready',
  },
  mapCells: [],
  mapByKey: {},
  // The seed and size that built the current map, plus its capitals and
  // centre (from mapgen.js).
  seed: null,
  mapSize: 'standard',
  mapInfo: null,
  // Fog of war per side: { visible, seen } sets of hex keys (fog.js).
  fog: null,
  // Whose eyes the board uses in LLM vs LLM: 'human', 'bot' or 'all'.
  fogViewSide: 'human',
  humansByPos: {},
  botsByPos: {},
  humans: [],
  bots: [],
  cities: [],
  cityByPos: {},
  dominion: { human: 0, bot: 0 },
  // Research per side (tech-tree.js), extra sight from research, the
  // transmitting Beacons, and the Science winner once a countdown ends.
  research: { human: createResearchState(), bot: createResearchState() },
  sightBonus: { human: 0, bot: 0 },
  beacons: { human: null, bot: null },
  scienceWinner: null,
  testFlags: FAST_SCIENCE > 1 ? ['fastsci'] : [],
  proofs: [],
  nextId: 1,
  selectedUnitId: null,
  selectedCityId: null,
  captureMode: false,
  // In-map cards (UI only): the city whose card is open, and the match
  // setup card shown before a match.
  cityCardId: null,
  setupOpen: true,
  // World point at the centre of the canvas, and zoom (CSS px per world px).
  camera: { x: 0, y: 0, zoom: 1 },
  cameraLimits: { minZoom: 0.35, maxZoom: 2.5 },
  // 3D orbit angles (session only); the 3D camera is state.camera plus these.
  view3d: { ...DEFAULT_VIEW3D },
  // True once the player pans or zooms by hand (Fit clears it).
  cameraTouched: false,
  mapVersion: 0,
  assets: {
    terrains: {},
    units: {},
    city: null,
    cityEras: [],
    uiCrosshair: null,
  },
};

const StellarGameService = {
  async connectWallet() {
    await delay(350);
    return { address: 'GHUMANVSBOTSDEMO12345XYZ' };
  },
  async start_game(payload) {
    await delay(260);
    return { txHash: 'tx_start_' + Date.now(), payload };
  },
  async submit_zk_proof(payload) {
    await delay(420);
    return { proofId: 'proof_' + Math.floor(Math.random() * 99999), payload };
  },
  async end_game(result) {
    await delay(260);
    return { txHash: 'tx_end_' + Date.now(), result };
  },
};

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function key(q, r) { return `${q},${r}`; }

function getModelProfile(modelId) {
  return LLM_MODELS[modelId] || LLM_MODELS['claude-3-5-sonnet'];
}

function getOpponentProfile() {
  return getModelProfile(state.selectedAI);
}

function getHumanSideProfile() {
  if (state.matchMode !== 'llm-vs-llm') return null;
  return getModelProfile(state.selectedHumanModel);
}

function formatModelLabel(modelId) {
  const p = getModelProfile(modelId);
  return `${p.name} (${p.difficulty})`;
}

function aiProviderLabel(providerId = state.aiOpponent.provider) {
  if (providerId === 'proxy') return 'Cloud Proxy';
  if (providerId === 'local-openai') return 'Local OpenAI-compatible';
  if (providerId === 'mcp') return 'MCP Tool';
  return 'Heuristic';
}

const HEX_DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
];

function hexDistance(aq, ar, bq, br) {
  const as = -aq - ar;
  const bs = -bq - br;
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(as - bs)) / 2;
}

// World position of a hex centre. The camera maps it to the screen.
function hexToPixel(q, r) {
  return hexToPixelRaw(q, r, HEX_SIZE);
}

function getNeighbors(q, r) {
  return HEX_DIRS
    .map(([dq, dr]) => ({ q: q + dq, r: r + dr }))
    .filter(p => state.mapByKey[key(p.q, p.r)]);
}

function isPassable(q, r) {
  const cell = state.mapByKey[key(q, r)];
  return !!cell && cell.terrain !== 'water';
}

function isOccupied(q, r) {
  const pos = key(q, r);
  return !!state.humansByPos[pos] || !!state.botsByPos[pos];
}

function getCellUnit(q, r, kind) {
  const id = kind === 'human' ? state.humansByPos[key(q, r)] : state.botsByPos[key(q, r)];
  return id ? getUnitById(id) : null;
}

// ---- Viewport and camera ------------------------------------------------
// The map container (#arenaWrap) is measured by a ResizeObserver; the active
// renderer sizes its own canvas. state.camera {x, y, zoom} in 2D world px is
// the one source of focus and zoom for both renderers; the 3D view derives
// its orbit camera from it plus state.view3d. All 2D math lives in
// camera.js, the 3D math in camera3d.js.

const viewport = { width: 1, height: 1, dpr: 1 };

function mapBounds() {
  return boundsOf(state.mapCells, HEX_SIZE);
}

// The island (land hexes) rather than the whole ocean ring.
function landBounds() {
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  return boundsOf(land.length ? land : state.mapCells, HEX_SIZE);
}

// Smallest window Fit frames, in hexes: on turn 1 the explored patch is
// tiny, and this keeps some unexplored ground in view around it.
const FRAME_MIN_COLS = 15;
const FRAME_MIN_ROWS = 10;

// What Fit frames: the hexes the viewer has explored, grown evenly to at
// least FRAME_MIN_COLS x FRAME_MIN_ROWS so the explored patch sits in the
// middle with some unknown ground around it. With the fog off (match over,
// or "Whole map" in LLM vs LLM) the whole island.
function frameBounds() {
  const land = landBounds();
  const viewer = fogViewer();
  const seen = viewer ? state.fog?.[viewer]?.seen : null;
  const cells = seen ? state.mapCells.filter(cell => seen.has(key(cell.q, cell.r))) : [];
  if (!cells.length) return land;
  const known = boundsOf(cells, HEX_SIZE);
  const grow = (lo, hi, min) => {
    const extra = Math.max(0, min - (hi - lo)) / 2;
    return [lo - extra, hi + extra];
  };
  const [minX, maxX] = grow(known.minX, known.maxX, FRAME_MIN_COLS * Math.sqrt(3) * HEX_SIZE);
  const [minY, maxY] = grow(known.minY, known.maxY, FRAME_MIN_ROWS * 1.5 * HEX_SIZE);
  return { minX, minY, maxX, maxY };
}

function updateZoomLabel() {
  ui.btnFit.title = `Fit what you have explored to the view (F). Zoom now ${Math.round(state.camera.zoom * 100)}%`;
}

// clamp: false is used by the 3D view, which keeps its own limits.
// Player moves (touched) clamp softly against the current camera: a view
// the 3D renderer left outside the 2D limits keeps its focus instead of
// snapping, and can only move back toward the map. Fits clamp hard.
function setCamera(next, { touched = true, clamp = true } = {}) {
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

function humanCapital() {
  const own = citiesOf('human');
  return own.find(city => city.capital) || own[0] || null;
}

// The 2D fit of the explored area (frameBounds), with the phone rule: on
// narrow screens hexes are at least 44 CSS px wide and the view centres on
// the human capital.
function computeFit() {
  const land = landBounds();
  const landFit = fitToView(land, viewport, CAMERA_MARGIN_PX, state.cameraLimits);
  // The player can always zoom back out to the whole island.
  state.cameraLimits = { minZoom: Math.min(0.35, landFit.zoom * 0.9), maxZoom: 2.5 };
  const frame = frameBounds();
  const fit = fitToView(frame, viewport, CAMERA_MARGIN_PX, state.cameraLimits);
  const capital = humanCapital();
  const camera = tapFriendlyFit(fit, viewport, {
    // 44 CSS px touch targets, plus a pixel of headroom for rounding.
    minHexCss: 45,
    hexWidthWorld: Math.sqrt(3) * HEX_SIZE,
    narrowMaxWidth: 700,
    focus: capital ? hexToPixel(capital.q, capital.r) : null,
    bounds: land,
    limits: state.cameraLimits,
  });
  return { camera, wide: camera === fit, frame };
}

function fitCamera() {
  const { camera, wide, frame } = computeFit();
  if (activeRenderer) activeRenderer.camera.fit(camera, { wide, frame });
  else setCamera(camera, { touched: false });
  state.cameraTouched = false;
}

function wrapCentreClient() {
  const rect = arenaWrap.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function setZoom(nextZoom, anchor = wrapCentreClient()) {
  if (!activeRenderer || !(nextZoom > 0)) return;
  activeRenderer.camera.zoomAt(anchor.x, anchor.y, nextZoom / state.camera.zoom);
}

function centerOnSelection() {
  const unit = getSelectedHuman();
  const city = getSelectedCity();
  const target = unit || city || citiesOf('human')[0] || null;
  if (!target || !activeRenderer) return;
  activeRenderer.camera.centerOnHex(target.q, target.r);
}

// Client (CSS px, page viewport) position of a hex. Used by browser tests
// through HumanVsBotsDebug; the active renderer answers.
function hexToClient(q, r) {
  return activeRenderer ? activeRenderer.hexToClient(q, r) : null;
}

function measureViewport() {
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

async function loadAssets() {
  const terrainPromises = Object.entries(TERRAIN_FILES).map(async ([type, file]) => {
    state.assets.terrains[type] = await loadImage(ASSET_BASE + file);
  });

  const unitPromises = Object.entries(UNIT_DEFS).map(async ([type, def]) => {
    state.assets.units[type] = await loadImage(ASSET_BASE + 'units/' + def.sprite);
  });
  const [cityEras, crosshair] = await Promise.all([
    Promise.all(CITY_ERA_FILES.map(file => loadImage(ASSET_BASE + file))),
    loadImage(ASSET_BASE + 'Crosshair.png'),
    ...unitPromises,
    ...terrainPromises,
  ]);

  state.assets.cityEras = cityEras;
  state.assets.city = cityEras[0];
  state.assets.uiCrosshair = crosshair;
}

function log(text, cls = '', { toast: showToast = !!cls } = {}) {
  const row = document.createElement('div');
  row.className = cls;
  row.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  ui.log.prepend(row);
  while (ui.log.children.length > 90) ui.log.lastChild.remove();
  if (showToast) toast(text, cls);
}

// The last few notable events float over the map for a few seconds; the
// full list stays in the Event log of the menu.
const TOAST_LIMIT = 3;
const TOAST_MS = 4200;

function toast(text, cls = '') {
  if (!ui.toasts) return;
  const el = document.createElement('div');
  el.className = `toast ${cls}`.trim();
  el.textContent = text;
  ui.toasts.appendChild(el);
  while (ui.toasts.children.length > TOAST_LIMIT) ui.toasts.firstChild.remove();
  setTimeout(() => el.classList.add('out'), TOAST_MS);
  setTimeout(() => el.remove(), TOAST_MS + 400);
}

// ---- Game events ---------------------------------------------------------
// Rule functions announce what happened; listeners (audio, the debug log)
// react. Emitting never changes game state.

const gameEventLog = [];
const gameEventListeners = [];

function emitGameEvent(type, payload = {}) {
  gameEventLog.push({ type, payload, turn: state.turn, phase: state.phase });
  if (gameEventLog.length > 300) gameEventLog.shift();
  for (const listener of gameEventListeners) {
    try {
      listener(type, payload);
    } catch (error) {
      console.warn('Game event listener failed', error);
    }
  }
  invalidate();
}

// The map comes from mapgen.js: the seed field (blank picks a random seed)
// and the size select in the setup card.
function randomSeed() {
  const value = new Uint32Array(1);
  globalThis.crypto.getRandomValues(value);
  return value[0] % 1000000;
}

function buildMap() {
  const seed = normalizeSeed(ui.seedInput.value) ?? randomSeed();
  const size = normalizeMapSize(ui.mapSizeSelect.value);
  const map = generateMap(seed, size);
  state.mapCells = [];
  state.mapByKey = {};
  for (const { q, r, terrain } of map.cells) {
    // World position only; the camera decides what is on screen. Land
    // starts neutral: ownership comes from city borders.
    const { x, y } = hexToPixel(q, r);
    const cell = { q, r, x, y, terrain, owner: 'neutral' };
    state.mapCells.push(cell);
    state.mapByKey[key(q, r)] = cell;
  }
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  const avg = pick => land.reduce((sum, cell) => sum + pick(cell), 0) / Math.max(1, land.length);
  state.seed = map.usedSeed;
  state.mapSize = map.size;
  state.mapInfo = {
    cols: map.cols,
    rows: map.rows,
    capitals: map.capitals,
    centre: { q: Math.round(avg(c => c.q)), r: Math.round(avg(c => c.r)) },
  };
  state.fog = null;
  state.mapVersion += 1;
}

function sideLabel(side) {
  if (state.matchMode === 'llm-vs-llm') return side === 'human' ? 'LLM A' : 'Opponent LLM';
  return side === 'human' ? 'Humans' : 'Bots';
}

function getCityById(id) {
  return state.cities.find(city => city.id === id) || null;
}

function getCityAt(q, r) {
  const id = state.cityByPos[key(q, r)];
  return id ? getCityById(id) : null;
}

function citiesOf(side) {
  return state.cities.filter(city => city.owner === side);
}

function addCity(owner, q, r, { capital = false, foundedTurn = state.turn } = {}) {
  const city = createHexCity({
    id: state.nextId++,
    owner,
    name: nextCityName(owner, state.cities),
    q,
    r,
    capital,
    foundedTurn,
    researched: state.research[owner].researched,
  });
  state.cities.push(city);
  state.cityByPos[key(q, r)] = city.id;
  claimCityTerritory(state.mapByKey, city);
  return city;
}

// Each side starts with a capital on the site mapgen.js chose (at least 8
// hexes apart, joined by land).
function placeCapitals() {
  state.cities = [];
  state.cityByPos = {};
  const humanSite = state.mapInfo?.capitals?.human;
  const botSite = state.mapInfo?.capitals?.bot;
  if (!humanSite || !botSite) return false;
  addCity('human', humanSite.q, humanSite.r, { capital: true, foundedTurn: 0 });
  addCity('bot', botSite.q, botSite.r, { capital: true, foundedTurn: 0 });
  return true;
}

// mapgen.js already retries (8 tries per seed, then seed + 1), so one
// build is enough; this only reports a map that still cannot be used.
function initializeArena() {
  // Ids restart with every arena (Reset Arena and New Game).
  state.nextId = 1;
  state.research = { human: createResearchState(), bot: createResearchState() };
  state.sightBonus = { human: 0, bot: 0 };
  state.beacons = { human: null, bot: null };
  state.scienceWinner = null;
  try {
    buildMap();
  } catch (error) {
    console.warn(error);
    return false;
  }
  if (!placeCapitals()) return false;
  addInitialUnits();
  refreshFog();
  return true;
}

// Recomputes what each side sees now and adds it to what it has seen.
// Called after every move, founding, capture, spawn and death.
function refreshFog() {
  if (!state.mapCells.length) return;
  const next = {};
  for (const side of ['human', 'bot']) {
    const visible = computeVisible(state, side);
    next[side] = { visible, seen: mergeSeen(state.fog?.[side]?.seen, visible) };
  }
  state.fog = next;
}

// Whose fog the board shows, or null for the whole map: the human player,
// the side picked in the View select in LLM vs LLM, everyone once a match
// is over.
function fogViewer() {
  if (!state.fog || state.matchOver) return null;
  if (state.matchMode === 'llm-vs-llm') return state.fogViewSide === 'all' ? null : state.fogViewSide;
  return 'human';
}

function seenBy(viewer, owner, q, r) {
  return !viewer || owner === viewer || state.fog[viewer].visible.has(key(q, r));
}

// A city the viewer cannot see now is not there for a tap.
function knownCityAt(q, r) {
  const city = getCityAt(q, r);
  return city && seenBy(fogViewer(), city.owner, q, r) ? city : null;
}

// The state a side's AI may read: its own units and cities, every hex it
// has seen, and only the enemies it sees now.
// News from a city (grew, trained, built) reaches the event log only when
// the viewer may know it: its own cities, or a rival city in sight.
function cityNewsVisible(city) {
  return seenBy(fogViewer(), city.owner, city.q, city.r);
}

function aiView(teamKind) {
  return fogView(state, teamKind, state.fog?.[teamKind] || null);
}

function placeUnit(unit, q, r) {
  unit.q = q;
  unit.r = r;
  if (unit.kind === 'human') state.humansByPos[key(q, r)] = unit.id;
  else state.botsByPos[key(q, r)] = unit.id;
}

function clearUnitPos(unit) {
  const pos = key(unit.q, unit.r);
  if (unit.kind === 'human') delete state.humansByPos[pos];
  else delete state.botsByPos[pos];
}

function moveUnit(unit, q, r) {
  clearUnitPos(unit);
  placeUnit(unit, q, r);
  unit.acted = true;
}

function getUnitById(id) {
  return state.humans.find(u => u.id === id) || state.bots.find(u => u.id === id);
}

function removeUnit(unit) {
  unit.alive = false;
  clearUnitPos(unit);
  refreshFog();
}

function createUnit(kind, unitType) {
  const def = UNIT_DEFS[unitType];
  const difficultyMul = state.selectedDifficulty === 'hard'
    ? (kind === 'bot' ? 1.12 : 0.95)
    : state.selectedDifficulty === 'easy'
      ? (kind === 'bot' ? 0.9 : 1.06)
      : 1;

  let modelAtkMul = 1;
  let modelHpMul = 1;
  if (kind === 'bot') {
    const profile = getOpponentProfile();
    modelAtkMul = profile.atkMul;
    modelHpMul = profile.hpMul;
  } else if (state.matchMode === 'llm-vs-llm') {
    const profile = getHumanSideProfile();
    modelAtkMul = profile?.atkMul ?? 1;
    modelHpMul = profile?.hpMul ?? 1;
  }

  return {
    id: state.nextId++,
    kind,
    unitType,
    q: 0,
    r: 0,
    hp: Math.round(def.hp * difficultyMul * modelHpMul),
    hpMax: Math.round(def.hp * difficultyMul * modelHpMul),
    // Settlers never fight, so they skip the minimum attack floor.
    atk: def.canAttack === false ? 0 : Math.max(6, Math.round(def.atk * difficultyMul * modelAtkMul)),
    acted: false,
    selected: false,
    alive: true,
  };
}

// A free hex next to the city (never inside an enemy city), else the city
// tile itself when it is empty.
function availableSpawnHex(city) {
  const options = getNeighbors(city.q, city.r)
    .filter(c => isPassable(c.q, c.r) && !isOccupied(c.q, c.r))
    .filter(c => {
      const other = getCityAt(c.q, c.r);
      return !other || other.owner === city.owner;
    });
  if (options[0]) return options[0];
  if (!isOccupied(city.q, city.r)) return { q: city.q, r: city.r };
  return null;
}

// The starting settler stands 2 hexes from its capital, on the side with the
// most room to found, so one step puts it on a legal city site.
function settlerStartHex(city) {
  const centre = state.mapInfo?.centre || { q: 8, r: 6 };
  const candidates = state.mapCells
    .filter(c => c.terrain !== 'water' && !isOccupied(c.q, c.r))
    .filter(c => hexDistance(city.q, city.r, c.q, c.r) === 2)
    .map(c => {
      const room = getNeighbors(c.q, c.r)
        .filter(n => isPassable(n.q, n.r))
        .filter(n => state.cities.every(other => hexDistance(other.q, other.r, n.q, n.r) >= 3))
        .length;
      return { c, room, centre: hexDistance(c.q, c.r, centre.q, centre.r) };
    })
    .sort((a, b) => (b.room - a.room) || (a.centre - b.centre));
  return candidates[0]?.c || availableSpawnHex(city);
}

function addInitialUnits() {
  state.humans = [];
  state.bots = [];
  state.humansByPos = {};
  state.botsByPos = {};

  const templates = {
    human: ['warrior', 'warrior', 'car'],
    bot: ['robot', 'robot', 'robot'],
  };

  for (const side of ['human', 'bot']) {
    const capital = citiesOf(side)[0];
    if (!capital) continue;
    const roster = side === 'human' ? state.humans : state.bots;

    const settler = createUnit(side, 'settler');
    const settlerSpot = settlerStartHex(capital);
    if (settlerSpot) {
      placeUnit(settler, settlerSpot.q, settlerSpot.r);
      roster.push(settler);
    }

    for (const unitType of templates[side]) {
      const unit = createUnit(side, unitType);
      const spawn = availableSpawnHex(capital);
      if (spawn) {
        placeUnit(unit, spawn.q, spawn.r);
        roster.push(unit);
      }
    }
  }
}

function getSelectedHuman() {
  if (!state.selectedUnitId) return null;
  const unit = getUnitById(state.selectedUnitId);
  if (!unit || !unit.alive || unit.kind !== 'human') return null;
  return unit;
}

function canUnitAttack(unit) {
  return UNIT_DEFS[unit.unitType]?.canAttack !== false;
}

function unitName(unit) {
  return unitDisplayName(unit.kind, unit.unitType);
}

function attack(attacker, defender) {
  if (!canUnitAttack(attacker)) {
    log(`${unitDisplayName(attacker.kind, 'settler')}s cannot attack`, 'warn');
    return false;
  }
  const cell = state.mapByKey[key(defender.q, defender.r)];
  const terrainDef = cell?.terrain === 'forest' ? 1.14 : cell?.terrain === 'hill' ? 1.22 : 1;
  const dmg = Math.max(6, Math.round(attacker.atk / terrainDef));
  defender.hp -= dmg;
  attacker.acted = true;
  log(`${attacker.kind.toUpperCase()} ${unitName(attacker)} hits ${defender.kind.toUpperCase()} ${unitName(defender)} for ${dmg}`);
  emitGameEvent('unit.attacked', { side: attacker.kind });
  if (defender.hp <= 0) {
    removeUnit(defender);
    log(`${defender.kind.toUpperCase()} ${unitName(defender)} destroyed`, 'ok');
    emitGameEvent('unit.destroyed', { side: defender.kind });
  }
  return true;
}

// Moving a non-settler into an empty enemy city captures it (-1 pop) or
// razes it when that leaves 0 pop.
function captureCityWith(unit, city) {
  const previousOwner = city.owner;
  // A Beacon goes dark when its city falls.
  const dark = cancelBeaconsInCity(state.beacons, city.id);
  state.beacons = dark.beacons;
  for (const side of dark.cancelled) log(`${sideLabel(side)} lost the Beacon in ${city.name}: it went dark`, side === 'human' ? 'warn' : 'ok');
  const result = captureCity(city, unit.kind, state.research[unit.kind].researched);
  if (result.razed) {
    releaseCityTerritory(state.mapCells, city.id);
    state.cities = state.cities.filter(candidate => candidate.id !== city.id);
    delete state.cityByPos[key(city.q, city.r)];
    if (state.selectedCityId === city.id) state.selectedCityId = null;
    log(`${sideLabel(unit.kind)} razed ${city.name} (${sideLabel(previousOwner)})`, unit.kind === 'human' ? 'ok' : 'warn');
    emitGameEvent('city.razed', { side: unit.kind });
    return;
  }
  Object.assign(city, result.city);
  transferCityTerritory(state.mapCells, city);
  claimCityTerritory(state.mapByKey, city);
  log(`${sideLabel(unit.kind)} captured ${city.name} from ${sideLabel(previousOwner)} (pop ${city.pop})`, unit.kind === 'human' ? 'ok' : 'warn');
  emitGameEvent('city.captured', { side: unit.kind });
}

// Every unit move goes through here: no tile painting, only city capture.
function enterCell(unit, q, r) {
  const city = getCityAt(q, r);
  if (unit.unitType === 'settler' && city && city.owner !== unit.kind) return false;
  moveUnit(unit, q, r);
  emitGameEvent('unit.moved', { side: unit.kind });
  if (city && city.owner !== unit.kind) captureCityWith(unit, city);
  refreshFog();
  return true;
}

function foundCity(unit) {
  if (!unit?.alive || unit.unitType !== 'settler') return false;
  if (unit.acted) {
    log(`This ${unitName(unit)} already acted this turn`, 'warn');
    return false;
  }
  const blocker = foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, unit.kind);
  if (blocker) {
    log(FOUND_REASON_TEXT[blocker] || 'Cannot found a city here.', 'warn');
    return false;
  }
  unit.acted = true;
  removeUnit(unit);
  if (state.selectedUnitId === unit.id) state.selectedUnitId = null;
  const city = addCity(unit.kind, unit.q, unit.r, { foundedTurn: state.turn });
  refreshFog();
  if (unit.kind === 'human') state.selectedCityId = city.id;
  log(`${sideLabel(unit.kind)} founded ${city.name} at ${city.q},${city.r}`, unit.kind === 'human' ? 'ok' : 'warn');
  emitGameEvent('city.founded', { side: unit.kind });
  return true;
}

function captureCell(unit, cell) {
  if (unit.acted) {
    log(`${unitName(unit)} ${unit.id} already used its action this turn`, 'warn');
    return false;
  }
  if (unit.unitType === 'settler') {
    log(`${unitName(unit)}s cannot conquer tiles`, 'warn');
    return false;
  }
  if (hexDistance(unit.q, unit.r, cell.q, cell.r) !== 1) {
    log('Conquer target must be adjacent', 'warn');
    return false;
  }
  if (isOccupied(cell.q, cell.r) && !getCellUnit(cell.q, cell.r, 'human')) {
    log('Clear enemy unit first to conquer this tile', 'warn');
    return false;
  }
  // City tiles and city borders change hands only by capture.
  const blocker = conquerTileBlocker(cell, 'human');
  if (blocker) {
    log(CONQUER_REASON_TEXT[blocker] || 'Cannot conquer that tile.', 'warn');
    return false;
  }

  cell.owner = 'human';
  unit.acted = true;
  state.captureMode = false;
  log(`Tile ${cell.q},${cell.r} conquered by a human ${unitName(unit)}`, 'ok');
  return true;
}

function nearestEnemy(unit, enemies) {
  let best = null;
  let bestDist = Infinity;
  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const d = hexDistance(unit.q, unit.r, enemy.q, enemy.r);
    if (d < bestDist) {
      best = enemy;
      bestDist = d;
    }
  }
  return { target: best, dist: bestDist };
}

// Settler heuristic: found a city when legal; otherwise step away from
// existing cities toward a legal site, keeping clear of enemy units.
function chooseSettlerAction(unit, teamKind, legalActions, view = state) {
  const found = legalActions.find(action => action.type === 'found_city');
  if (found) return found;
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');
  if (!moves.length) return wait;

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? view.humans : view.bots).filter(u => u.alive && u.unitType !== 'settler');
  const knownCities = view.cities || [];
  const ownCities = knownCities.filter(city => city.owner === teamKind);

  const score = (q, r) => {
    const nearestCity = knownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const nearestOwn = ownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const threat = enemies.filter(enemy => hexDistance(enemy.q, enemy.r, q, r) <= 1).length;
    const legalSite = !foundCityBlocker(view.mapByKey, knownCities, q, r, teamKind);
    let value = Math.min(nearestCity, 3) * 10 - threat * 25;
    if (legalSite) value += 40;
    if (Number.isFinite(nearestOwn)) value += nearestOwn <= 5 ? nearestOwn : 5 - (nearestOwn - 5) * 2;
    return value;
  };

  const ranked = moves
    .map(move => ({ move, value: score(move.q, move.r) }))
    .sort((a, b) => b.value - a.value);
  return ranked[0].move;
}

// The nearest hex this side has never seen (ties in map order), for
// scouting when no enemy is known.
function nearestUnseen(unit, teamKind) {
  const seen = state.fog?.[teamKind]?.seen;
  if (!seen) return null;
  let best = null;
  let bestDist = Infinity;
  for (const cell of state.mapCells) {
    if (seen.has(key(cell.q, cell.r))) continue;
    const d = hexDistance(unit.q, unit.r, cell.q, cell.r);
    if (d < bestDist) {
      best = cell;
      bestDist = d;
    }
  }
  return best;
}

// Heuristic orders, reading only what the side sees (view is its fogView).
function chooseHeuristicAction(unit, teamKind, legalActions, view = state) {
  if (unit.unitType === 'settler') return chooseSettlerAction(unit, teamKind, legalActions, view);

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? view.humans : view.bots).filter(u => u.alive);
  const enemyCities = (view.cities || []).filter(city => city.owner === enemyKind);
  if (!enemies.length && !enemyCities.length) {
    // No enemy in sight: walk toward the nearest hex nobody on this side
    // has seen yet.
    const goal = nearestUnseen(unit, teamKind);
    const moves = legalActions.filter(action => action.type === 'move');
    if (!goal || !moves.length) return legalActions.find(action => action.type === 'wait') || null;
    moves.sort((a, b) => hexDistance(a.q, a.r, goal.q, goal.r) - hexDistance(b.q, b.r, goal.q, goal.r));
    return moves[0];
  }

  const profile = teamKind === 'bot' ? getOpponentProfile() : (getHumanSideProfile() || getModelProfile('clawbot-v2'));
  const style = profile.style;

  const attackAction = legalActions.find(action => action.type === 'attack');
  if (attackAction) return attackAction;

  // Walking into an empty enemy city captures it.
  const captureMove = legalActions.find(action => action.type === 'move' && enemyCities.some(city => city.q === action.q && city.r === action.r));
  if (captureMove) return captureMove;

  const shouldConquer = style === 'defensive' ? Math.random() < 0.7 : style === 'swarm' ? Math.random() < 0.55 : Math.random() < 0.4;
  const conquerAction = legalActions.find(action => action.type === 'conquer');
  if (conquerAction && shouldConquer) return conquerAction;

  const { target: unitTarget, dist: unitDist } = nearestEnemy(unit, enemies);
  const { target: cityTarget, dist: cityDist } = nearestEnemy(unit, enemyCities.map(city => ({ ...city, alive: true })));
  const target = cityTarget && cityDist <= unitDist ? cityTarget : unitTarget || cityTarget;
  if (!target) return legalActions.find(action => action.type === 'wait') || null;

  const moveActions = legalActions.filter(action => action.type === 'move');
  if (!moveActions.length) return legalActions.find(action => action.type === 'wait') || null;

  moveActions.sort((a, b) => {
    const da = hexDistance(a.q, a.r, target.q, target.r);
    const db = hexDistance(b.q, b.r, target.q, target.r);
    if (style === 'defensive') return db - da;
    return da - db;
  });

  return moveActions[0];
}

function getMcpClient(toolName) {
  const bridge = globalThis.HumanVsBotsMcp;
  if (typeof bridge?.callTool === 'function') return bridge;
  if (typeof bridge?.[toolName] === 'function') {
    return { callTool: (name, payload) => bridge[name](payload) };
  }
  return null;
}

function createConfiguredAiProvider(unit, teamKind, view) {
  const provider = state.aiOpponent.provider;
  if (provider === 'proxy') {
    return createProxyProvider({
      endpoint: state.aiOpponent.endpoint || '/api/ai-opponent/decide',
      model: state.aiOpponent.model || state.selectedAI,
    });
  }
  if (provider === 'local-openai') {
    return createLocalOpenAIProvider({
      baseUrl: state.aiOpponent.endpoint || 'http://localhost:11434/v1',
      model: state.aiOpponent.model || 'llama3.1',
    });
  }
  if (provider === 'mcp') {
    return createMcpProvider({
      toolName: state.aiOpponent.model || 'decideTurn',
      mcpClient: getMcpClient(state.aiOpponent.model || 'decideTurn'),
    });
  }
  return {
    id: 'heuristic',
    decideTurn: async ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions, view),
  };
}

function applyAiAction(action, teamKind) {
  if (!action) return false;
  const unit = getUnitById(action.unitId);
  if (!unit?.alive || unit.acted || unit.kind !== teamKind) return false;

  if (action.type === 'attack') {
    const target = getUnitById(action.targetId);
    if (!target?.alive || !canUnitAttack(unit)) return false;
    return attack(unit, target);
  }

  if (action.type === 'found_city') {
    return foundCity(unit);
  }

  if (action.type === 'conquer') {
    const cell = state.mapByKey[key(action.q, action.r)];
    if (unit.unitType === 'settler') return false;
    if (!cell || isOccupied(action.q, action.r)) return false;
    if (hexDistance(unit.q, unit.r, action.q, action.r) !== 1) return false;
    // Same rule as the human path: never a city tile or city borders.
    if (conquerTileBlocker(cell, teamKind)) return false;
    cell.owner = teamKind;
    unit.acted = true;
    log(`${teamKind.toUpperCase()} ${unitName(unit)} conquered ${action.q},${action.r}`, teamKind === 'bot' ? 'warn' : 'ok');
    return true;
  }

  if (action.type === 'move') {
    if (!isPassable(action.q, action.r) || isOccupied(action.q, action.r)) return false;
    if (!enterCell(unit, action.q, action.r)) return false;
    log(`${teamKind.toUpperCase()} ${unitName(unit)} moved`);
    return true;
  }

  if (action.type === 'wait') {
    unit.acted = true;
    return true;
  }
  return false;
}

// Every AI, the heuristic and the LLM providers alike, plays under the
// same fog as a human would: it gets aiView(teamKind), never the full state.
async function chooseAiAction(unit, teamKind) {
  const view = aiView(teamKind);
  const provider = createConfiguredAiProvider(unit, teamKind, view);
  const controller = createAIOpponentController({
    provider,
    fallbackDecider: ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions, view),
  });

  const decision = await controller.decideUnitAction({ gameState: view, unit, teamKind });
  if (decision.source === 'fallback' && provider.id !== 'heuristic') {
    if (decision.reason === 'timeout') {
      log(`${aiProviderLabel(provider.id)} timed out; heuristic fallback used`, 'warn');
    } else {
      log(`${aiProviderLabel(provider.id)} returned no legal action; heuristic fallback used`, 'warn');
    }
  }
  if (decision.rationale && provider.id !== 'heuristic') {
    log(`${sideLabel(teamKind)} ${unitName(unit)}: ${decision.rationale}`);
  }
  applyAiAction(decision.action, teamKind);
  // AI moves happen outside syncUi: redraw the board after each one.
  invalidate();
}

function countTerritory(owner) {
  return state.mapCells.filter(c => c.owner === owner).length;
}

function borderShares() {
  return {
    human: bordersShare(state.mapCells, state.cities, 'human'),
    bot: bordersShare(state.mapCells, state.cities, 'bot'),
  };
}

// Dominion streaks advance once per completed turn.
function updateDominion() {
  state.dominion = updateDominionStreaks(state.dominion, borderShares(), DOMINION_SHARE);
}

function checkVictory() {
  if (!state.inMatch) return false;
  const humanWinLabel = state.matchMode === 'llm-vs-llm' ? 'LLM A Wins' : 'Humans Win';
  const botWinLabel = state.matchMode === 'llm-vs-llm' ? 'Opponent LLM Wins' : 'Bots Win';
  const allUnits = [...state.humans, ...state.bots];

  // Conquest: a side with no cities and no living settler is out.
  const humanOut = isSideEliminated('human', state.cities, allUnits);
  const botOut = isSideEliminated('bot', state.cities, allUnits);
  if (humanOut && botOut) {
    finishMatch('Draw', { winner: null });
    return true;
  }
  if (botOut) {
    finishMatch(`${humanWinLabel} by Conquest`, { winner: 'human' });
    return true;
  }
  if (humanOut) {
    finishMatch(`${botWinLabel} by Conquest`, { winner: 'bot' });
    return true;
  }

  // Science: a Beacon kept transmitting for 5 completed turns.
  if (state.scienceWinner) {
    if (state.scienceWinner === 'draw') finishMatch('Draw by Science', { winner: null });
    else finishMatch(`${state.scienceWinner === 'human' ? humanWinLabel : botWinLabel} by Science`, { winner: state.scienceWinner });
    return true;
  }

  // Dominion: 60% of land inside own city borders, held for 3 turns.
  const dominion = dominionWinner(state.dominion, DOMINION_HOLD_TURNS);
  if (dominion) {
    finishMatch(`${dominion === 'human' ? humanWinLabel : botWinLabel} by Dominion`, { winner: dominion });
    return true;
  }

  return false;
}

function getSelectedCity() {
  return state.selectedCityId ? getCityById(state.selectedCityId) : null;
}

function canManageCity(city) {
  return !!city && city.owner === 'human' && state.matchMode === 'human-vs-llm';
}

function addToQueue(itemId) {
  if (state.matchMode !== 'human-vs-llm') {
    log('City queues are run by the AI in LLM vs LLM mode', 'warn');
    return;
  }
  const city = getSelectedCity();
  if (!canManageCity(city)) {
    log('Select one of your cities first', 'warn');
    return;
  }
  const result = queueItem(city, itemId, queueCtx(city.owner));
  if (!result.ok) {
    log(QUEUE_REASON_TEXT[result.reason] || 'Cannot queue that item.', 'warn');
    return;
  }
  city.queue = result.city.queue;
  const item = city.queue.items.at(-1);
  log(`${city.name}: queued ${item.label}`, 'ok');
  syncUi();
}

function removeFromQueue(index) {
  const city = getSelectedCity();
  if (!canManageCity(city)) return;
  const item = city.queue.items[index];
  city.queue = removeQueueItem(city, index).queue;
  if (item) log(`${city.name}: removed ${item.label} from the queue`);
  syncUi();
}

// What canQueueItem needs to know beyond the city: one Beacon per side.
function queueCtx(side) {
  return { beaconTaken: beaconTaken(state.beacons, state.cities, side) };
}

// The empire-wide recommended build for a city (the bot build order). The
// capital builds the Beacon as soon as Deep Signal opens it.
function recommendedBuild(city, side) {
  const roster = side === 'human' ? state.humans : state.bots;
  const own = citiesOf(side);
  const queuedSettlers = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.unitType === 'settler').length, 0);
  const queuedMilitary = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.kind === 'unit' && item.unitType !== 'settler').length, 0);
  const settlersPending = roster.filter(u => u.alive && u.unitType === 'settler').length + queuedSettlers;
  const militaryCount = roster.filter(u => u.alive && u.unitType !== 'settler').length + queuedMilitary;
  const beaconHome = own.find(c => c.capital) || own[0] || null;
  const beaconCity = !!beaconHome && beaconHome.id === city.id && !queueCtx(side).beaconTaken;
  const available = city.queue.options.map(option => option.id);
  return chooseAutoBuild({ side, city, cityCount: own.length, settlersPending, militaryCount, available, beaconCity });
}

function autoQueue(city, side) {
  const result = queueItem(city, recommendedBuild(city, side), queueCtx(side));
  if (result.ok) city.queue = result.city.queue;
}

// One-click suggestion for an idle human city: repeat the last finished
// item when it can be queued again, otherwise the recommended build.
function idleSuggestion(city) {
  const options = city.queue.options;
  const ctx = queueCtx(city.owner);
  const recommended = recommendedBuild(city, city.owner);
  // A newly opened Beacon beats repeating the last item.
  if (recommended === 'beacon' && canQueueItem(city, 'beacon', ctx).ok) {
    return { itemId: 'beacon', label: itemLabel('beacon'), why: 'recommended' };
  }
  if (city.lastBuiltId && canQueueItem(city, city.lastBuiltId, ctx).ok) {
    const option = options.find(candidate => candidate.id === city.lastBuiltId);
    if (option) return { itemId: option.id, label: option.label, why: 'repeat last' };
  }
  for (const itemId of [recommended, 'warrior', 'robot']) {
    const option = options.find(candidate => candidate.id === itemId);
    if (option && canQueueItem(city, itemId, ctx).ok) return { itemId, label: option.label, why: 'recommended' };
  }
  return null;
}

function isIdleHumanCity(city) {
  return state.matchMode === 'human-vs-llm' && city.owner === 'human' && city.queue.items.length === 0;
}

function idleHumanCities() {
  return citiesOf('human').filter(isIdleHumanCity);
}

function logIdleCities() {
  const idle = idleHumanCities();
  if (!idle.length) return;
  log(`Idle production: ${idle.map(city => city.name).join(', ')}. Tap the city to pick what it builds.`, 'warn');
}

function queueSuggestion(cityId) {
  const city = getCityById(cityId);
  if (!canManageCity(city) || !state.inMatch || state.phase !== 'player') return;
  const suggestion = idleSuggestion(city);
  if (!suggestion) return;
  const result = queueItem(city, suggestion.itemId, queueCtx(city.owner));
  if (!result.ok) {
    log(QUEUE_REASON_TEXT[result.reason] || 'Cannot queue that item.', 'warn');
    return;
  }
  city.queue = result.city.queue;
  state.selectedCityId = city.id;
  log(`${city.name}: queued ${suggestion.label} (${suggestion.why})`, 'ok');
  syncUi();
}

function spawnFromCity(city, item) {
  const spawn = availableSpawnHex(city);
  if (!spawn) {
    // Nowhere to stand: keep the finished unit at the head of the queue.
    city.queue.items.unshift({ ...item });
    city.queue.progress = item.cost;
    if (cityNewsVisible(city)) log(`${city.name}: ${item.label} is ready but every adjacent hex is blocked`, 'warn');
    return;
  }
  const unit = createUnit(city.owner, item.unitType);
  placeUnit(unit, spawn.q, spawn.r);
  (city.owner === 'human' ? state.humans : state.bots).push(unit);
  refreshFog();
  if (cityNewsVisible(city)) log(`${city.name} trained ${item.label}`, city.owner === 'human' ? 'ok' : 'warn');
  emitGameEvent('production.unit', { side: city.owner });
}

// ---- Research ------------------------------------------------------------
// Each side's cities make science every turn; it goes into the tech the
// side is studying (tech-tree.js), and overflow carries into the next one.
// AI-run sides pick by personality; the human player picks in the Research
// menu, and when nothing is picked the game picks for them and says so.

function researchPersonality(side) {
  if (side === 'human' && state.matchMode === 'human-vs-llm') return 'balanced';
  const profile = side === 'bot' ? getOpponentProfile() : getHumanSideProfile();
  return STYLE_PERSONALITY[profile?.style] || 'balanced';
}

function playerPicksResearch(side) {
  return side === 'human' && state.matchMode === 'human-vs-llm';
}

function ensureResearch(side, { announce = true } = {}) {
  const research = state.research[side];
  if (research.current) return;
  const pick = chooseBotResearch(research, researchPersonality(side));
  if (!pick) return;
  state.research[side] = selectResearch(research, pick);
  if (announce && playerPicksResearch(side) && state.inMatch) {
    log(`Research: now studying ${findTech(pick).name}. Change it in the menu under Research.`, '', { toast: false });
  }
}

// Science a side makes per turn (what the city cards show, summed).
function scienceIncome(side) {
  const own = citiesOf(side);
  return own.reduce((sum, city) => sum + cityEconomy(city, state.mapByKey, own.length).totalYields.sci, 0);
}

// Names of what a tech opens for this side (units of the other side left out).
function unlockText(side, techId) {
  const tech = findTech(techId);
  if (!tech) return [];
  const sideIds = new Set(productionOptionsFor(side).map(option => option.id));
  const parts = [];
  for (const ids of Object.values(tech.unlocks)) {
    for (const id of ids) {
      if (sideIds.has(id)) parts.push(itemLabel(id, side));
      else if (id === 'worker') parts.push('Worker (coming in a later update)');
    }
  }
  if (tech.effects?.sight) parts.push(`+${tech.effects.sight} sight for units and cities`);
  return parts;
}

function runResearch(side, science) {
  ensureResearch(side);
  const eraBefore = eraIndex(state.research[side].researched);
  const done = [];
  let step = advanceResearch(state.research[side], science * FAST_SCIENCE);
  state.research[side] = step.state;
  done.push(...step.completed);
  // Overflow can finish the next tech too (only with large science).
  for (let guard = 0; guard < 20 && step.completed.length; guard++) {
    ensureResearch(side, { announce: false });
    step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done.push(...step.completed);
  }
  if (done.length) onResearched(side, done, eraBefore);
  ensureResearch(side, { announce: false });
}

function onResearched(side, techIds, eraBefore) {
  const researched = state.research[side].researched;
  // Rival research stays hidden while you play; spectators see both sides.
  const visible = side === 'human' || state.matchMode === 'llm-vs-llm';
  for (const id of techIds) {
    const unlocks = unlockText(side, id);
    if (visible) log(`${sideLabel(side)} researched ${findTech(id).name}${unlocks.length ? `: ${unlocks.join(', ')}` : ''}`, side === 'human' ? 'ok' : '');
  }
  for (const city of citiesOf(side)) Object.assign(city, refreshQueueOptions(city, researched));
  const bonus = sightBonus(researched);
  if (bonus !== state.sightBonus[side]) {
    state.sightBonus = { ...state.sightBonus, [side]: bonus };
    refreshFog();
  }
  const era = eraIndex(researched);
  // A new era shows on the city art, so both sides hear of it.
  if (era > eraBefore) log(`${sideLabel(side)} entered the ${ERAS[era].name} era`, side === 'human' ? 'ok' : 'warn');
  if (visible && playerPicksResearch(side) && state.research[side].current) {
    log(`Next research: ${findTech(state.research[side].current).name} (change it under Research)`, '', { toast: false });
  }
  emitGameEvent('research.done', { side });
}

// One completed turn: transmitting Beacons count down.
function updateBeacons() {
  const step = advanceBeacons(state.beacons, state.cities);
  state.beacons = step.beacons;
  for (const side of step.cancelled) log(`${sideLabel(side)} lost their Beacon`, side === 'human' ? 'warn' : 'ok');
  if (step.winners.length) {
    state.scienceWinner = step.winners.length > 1 ? 'draw' : step.winners[0];
    return;
  }
  for (const side of ['human', 'bot']) {
    const beacon = state.beacons[side];
    if (!beacon) continue;
    const city = getCityById(beacon.cityId);
    log(`${sideLabel(side)} Beacon in ${city?.name || 'a city'}: ${beacon.turnsLeft} ${beacon.turnsLeft === 1 ? 'turn' : 'turns'} to a Science win`, side === 'human' ? 'ok' : 'warn');
  }
}

// City phase for one side: grow, run each production queue, spawn finished
// units, add finished buildings, light a finished Beacon, refresh borders,
// then put the science into research.
function runCityPhase(side) {
  const own = citiesOf(side);
  const autoBuild = side === 'bot' || state.matchMode === 'llm-vs-llm';
  const prodMultiplier = side === 'bot' ? (DIFFICULTY_PROD[state.selectedDifficulty] ?? 1) : 1;
  let science = 0;

  for (const city of own) {
    if (autoBuild && city.queue.items.length === 0) autoQueue(city, side);
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier });
    science += result.economy.totalYields.sci;
    Object.assign(city, result.city);
    if (result.grew) {
      if (cityNewsVisible(city)) log(`${city.name} grew to pop ${city.pop}`, side === 'human' ? 'ok' : '');
      emitGameEvent('city.grew', { side });
    }
    claimCityTerritory(state.mapByKey, city);

    for (const item of result.completed) {
      city.lastBuiltId = item.id;
      if (item.kind === 'unit') spawnFromCity(city, item);
      else if (item.kind === 'project' && item.id === 'beacon') {
        state.beacons = startBeacon(state.beacons, side, city.id);
        city.lastBuiltId = null;
        log(`${city.name} lit its Beacon: ${sideLabel(side)} win by Science in ${BEACON_TURNS} turns unless the city falls`, side === 'human' ? 'ok' : 'warn');
        emitGameEvent('production.building', { side });
      } else {
        if (cityNewsVisible(city)) log(`${city.name} built ${item.label}`, side === 'human' ? 'ok' : 'warn');
        emitGameEvent('production.building', { side });
      }
    }
    if (!autoBuild && result.blocked.length) {
      log(`${city.name}: ${unitDisplayName(side, 'settler')} ready, waiting for pop 2`, 'warn');
    }
  }
  runResearch(side, science);
}

// Selecting a city opens its card over the map (and drops any unit
// selection, whose card would sit in the same place).
function selectCity(city) {
  state.selectedCityId = city ? city.id : null;
  state.cityCardId = city ? city.id : null;
  if (city) {
    state.humans.forEach(u => { u.selected = false; });
    state.selectedUnitId = null;
    state.captureMode = false;
    log(`Selected ${city.name} (${sideLabel(city.owner)})`);
  }
  syncUi();
  if (city) makeRoom('city');
}

function closeCityCard() {
  state.cityCardId = null;
  syncUi();
}

function selectUnit(unit, { center = false } = {}) {
  state.humans.forEach(u => { u.selected = false; });
  unit.selected = true;
  state.selectedUnitId = unit.id;
  state.captureMode = false;
  state.cityCardId = null;
  const cityThere = getCityAt(unit.q, unit.r);
  state.selectedCityId = cityThere ? cityThere.id : null;
  log(`Selected human ${unitName(unit)}`);
  emitGameEvent('unit.selected', { side: 'human' });
  syncUi();
  if (center) centerIfOffscreen(unit.q, unit.r);
  makeRoom('unit');
}

// Brings a hex into view only when it sits near the edge of the map or off
// it, so cycling units does not jerk the camera around.
function centerIfOffscreen(q, r) {
  const r3 = activeRenderer;
  if (!r3?.anchorClient) return;
  const a = r3.anchorClient(q, r, 0);
  const w = arenaWrap.clientWidth;
  const h = arenaWrap.clientHeight;
  const inside = a && a.visible && a.x > w * 0.15 && a.x < w * 0.85 && a.y > h * 0.2 && a.y < h * 0.8;
  if (!inside) r3.camera.centerOnHex(q, r);
}

function handlePlayerCellClick(cell) {
  const cityOnCell = knownCityAt(cell.q, cell.r);
  if (!state.inMatch || state.phase !== 'player' || state.matchMode !== 'human-vs-llm') {
    // Outside the player's turn a click only inspects cities.
    if (cityOnCell) selectCity(cityOnCell);
    else if (state.cityCardId != null) closeCityCard();
    return;
  }

  const humanOnCell = getCellUnit(cell.q, cell.r, 'human');
  const botOnCell = getCellUnit(cell.q, cell.r, 'bot');
  const selectedBefore = getSelectedHuman();
  const movingIntoCity = cityOnCell && !humanOnCell && selectedBefore && !selectedBefore.acted
    && hexDistance(selectedBefore.q, selectedBefore.r, cell.q, cell.r) === 1;

  if (cityOnCell && !movingIntoCity && !state.captureMode && (!humanOnCell || humanOnCell.acted)) {
    selectCity(cityOnCell);
    return;
  }

  if (humanOnCell) {
    // An acted unit can still be selected: its card says it is done and
    // offers the next unit.
    selectUnit(humanOnCell);
    return;
  }

  const selected = getSelectedHuman();
  if (!selected || selected.acted) {
    // A tap on open ground closes whatever card is open.
    if (selected || state.cityCardId != null) deselectAll();
    return;
  }

  if (state.captureMode) {
    captureCell(selected, cell);
    checkVictory();
    syncUi();
    return;
  }

  const dist = hexDistance(selected.q, selected.r, cell.q, cell.r);
  if (dist !== 1) {
    // Not a move: treat it as "put this unit down".
    deselectAll();
    return;
  }

  if (botOnCell) {
    if (!canUnitAttack(selected)) {
      log(`${unitName(selected)}s cannot attack`, 'warn');
      return;
    }
    attack(selected, botOnCell);
  } else if (!isOccupied(cell.q, cell.r) && isPassable(cell.q, cell.r)) {
    if (selected.unitType === 'settler' && cityOnCell && cityOnCell.owner !== 'human') {
      log(`${unitName(selected)}s cannot capture cities`, 'warn');
      return;
    }
    // Moving no longer paints tiles: borders come from cities.
    enterCell(selected, cell.q, cell.r);
    log(`Human ${unitName(selected)} moved`);
  }

  checkVictory();
  syncUi();
}

function foundCityWithSelected() {
  const selected = getSelectedHuman();
  if (!selected || selected.unitType !== 'settler') {
    log(`Select a ${unitDisplayName('human', 'settler')} first`, 'warn');
    return;
  }
  if (state.matchMode !== 'human-vs-llm' || !state.inMatch || state.phase !== 'player') return;
  // A new city opens its card right away: the next thing to do is pick
  // what it builds.
  if (foundCity(selected)) state.cityCardId = state.selectedCityId;
  checkVictory();
  syncUi();
}

function conquerTargetsFor(unit) {
  if (!unit || unit.unitType === 'settler') return 0;
  let count = 0;
  for (const n of getNeighbors(unit.q, unit.r)) {
    const cell = state.mapByKey[key(n.q, n.r)];
    if (!cell || getCellUnit(n.q, n.r, 'bot')) continue;
    if (!conquerTileBlocker(cell, 'human')) count += 1;
  }
  return count;
}

function toggleConquer() {
  const selected = getSelectedHuman();
  if (!selected || selected.acted) {
    log('Select a human unit with available action first', 'warn');
    return;
  }
  if (!state.captureMode && !conquerTargetsFor(selected)) {
    log('No loose tile next to this unit to conquer', 'warn');
    return;
  }
  state.captureMode = !state.captureMode;
  log(state.captureMode
    ? 'Conquer: tap a hex with a gold outline'
    : 'Conquer cancelled');
  syncUi();
}

function canGiveOrders() {
  return state.inMatch && state.phase === 'player' && state.matchMode === 'human-vs-llm' && !roundInFlight;
}

function idleHumanUnits() {
  return state.humans.filter(u => u.alive && !u.acted);
}

function selectNextUnit() {
  if (!canGiveOrders()) return;
  const next = nextIdleUnit(state.humans, state.selectedUnitId);
  if (!next) {
    log('Every unit has acted this turn');
    deselectAll();
    return;
  }
  selectUnit(next, { center: true });
}

// Wait: the unit skips this turn, and the next one that can act is picked.
function waitSelected() {
  const selected = getSelectedHuman();
  if (!selected || selected.acted || !canGiveOrders()) return;
  selected.acted = true;
  state.captureMode = false;
  log(`Human ${unitName(selected)} waits this turn`);
  if (idleHumanUnits().length) selectNextUnit();
  else deselectAll();
}

function currentAntiFarm() {
  return getAntiFarmMetadata({
    matchMode: state.matchMode,
    aiControlsHumanSide: state.matchMode === 'llm-vs-llm',
    opponentProvider: state.aiOpponent.provider,
    walletless: state.walletless,
  });
}

// Proof snapshots live in proof.js; the game adds the clock and the
// anti-farm metadata.
function buildProofSnapshot(tag = 'turn') {
  const payload = buildProofPayload(state, { tag, antiFarm: currentAntiFarm(), timestamp: new Date().toISOString() });
  state.proofs.push(payload);
  return payload;
}

function resetTurnActors() {
  for (const unit of state.humans) {
    unit.acted = false;
    unit.selected = false;
  }
  for (const unit of state.bots) unit.acted = false;
  state.selectedUnitId = null;
}

function completeTurnCycle(message) {
  resetTurnActors();
  state.turn += 1;
  updateDominion();
  updateBeacons();
  const proof = buildProofSnapshot('turn');
  log(message(proof), 'ok');
  // Once per turn: name every human city whose production sits idle.
  if (!checkVictory()) logIdleCities();
  syncUi();
}

// Returns true when the match is over (a victory, or End Game pressed
// while the AI was thinking), so the caller stops the round.
async function runTeamAiTurns(units, teamKind) {
  for (const unit of units.filter(u => u.alive)) {
    if (!state.inMatch) return true;
    await chooseAiAction(unit, teamKind);
    if (!state.inMatch || checkVictory()) return true;
  }
  return !state.inMatch;
}

let roundInFlight = false;
let startInFlight = false;

async function runSimulationRound() {
  state.phase = 'simulation';
  state.captureMode = false;
  syncUi();

  runCityPhase('human');
  invalidate();
  if (await runTeamAiTurns(state.humans, 'human')) return;

  emitGameEvent('turn.botStarted');
  runCityPhase('bot');
  invalidate();
  if (await runTeamAiTurns(state.bots, 'bot')) return;

  if (!state.inMatch) return;
  completeTurnCycle(proof => `Round ${state.turn}: ${formatModelLabel(state.selectedHumanModel)} vs ${formatModelLabel(state.selectedAI)} | ${proof.proofInputHash.slice(0, 14)}...`);
}

async function runBotTurn() {
  if (state.phase !== 'player') return;

  state.phase = 'bot';
  state.captureMode = false;
  syncUi();
  log(`Opponent turn: ${formatModelLabel(state.selectedAI)}`);
  emitGameEvent('turn.botStarted');

  runCityPhase('bot');
  invalidate();
  if (await runTeamAiTurns(state.bots, 'bot')) return;
  if (!state.inMatch) return;

  state.phase = 'player';
  completeTurnCycle(proof => `Turn ${state.turn} closed. Proof: ${proof.proofInputHash.slice(0, 14)}...`);
}

async function endPlayerTurn() {
  if (!state.inMatch || roundInFlight) return;
  roundInFlight = true;
  try {
    emitGameEvent('turn.ended');
    if (state.matchMode === 'llm-vs-llm') {
      await runSimulationRound();
      return;
    }
    if (state.phase !== 'player') return;
    runCityPhase('human');
    await runBotTurn();
  } finally {
    roundInFlight = false;
    syncUi();
  }
}

// Every way a match ends comes through here: Conquest, Dominion, a draw or
// a manual End Game. The phase becomes 'finished' and the banner always
// shows the outcome until the arena is reset.
function finishMatch(result, { winner = null, manual = false } = {}) {
  if (!state.inMatch) return false;
  state.inMatch = false;
  state.matchOver = true;
  state.outcome = result;
  state.phase = 'finished';
  state.captureMode = false;
  state.selectedUnitId = null;
  state.cityCardId = null;
  state.setupOpen = false;
  state.humans.forEach(u => { u.selected = false; });
  showBanner(result, winner);
  syncUi();
  log(`Match finished: ${result}`, 'ok');
  emitGameEvent('match.finished', { result, winner, manual });
  return true;
}

// The result banner keeps its full-area dim; the text sits on a readable
// plate edged in the winner's side colour.
function showBanner(text, winner = null) {
  ui.resultPlate.textContent = text;
  ui.resultPlate.style.borderColor = winner === 'human' ? '#60a5fa' : winner === 'bot' ? '#f87171' : '#c8b893';
  ui.resultBanner.classList.add('show');
}

function hideBanner() {
  ui.resultBanner.classList.remove('show');
  ui.resultPlate.textContent = '';
}

// ---- Rendering -----------------------------------------------------------
// Both renderers draw one FrameModel per frame, and only when something
// called invalidate(): state changes (syncUi, game events), camera moves,
// resizes, sprite or model loads. Nothing renders while the board is idle.

let activeRenderer = null;
let renderer2d = null;

const scheduler = createFrameScheduler({
  raf: callback => requestAnimationFrame(callback),
  caf: handle => cancelAnimationFrame(handle),
  now: () => performance.now(),
  render: info => {
    if (!activeRenderer) return;
    activeRenderer.render(buildFrame(), info);
    positionCards();
  },
});

function invalidate() {
  scheduler.invalidate();
}

function ownerSignature() {
  let owners = '';
  for (const cell of state.mapCells) owners += cell.owner === 'human' ? 'h' : cell.owner === 'bot' ? 'b' : '.';
  return owners;
}

// Hints for the selected unit, computed with the same helpers as
// handlePlayerCellClick (which stays the authority).
function computeHighlights() {
  const selectedCity = getSelectedCity();
  const h = {
    selected: null,
    move: [],
    attack: [],
    conquer: [],
    city: selectedCity ? { q: selectedCity.q, r: selectedCity.r } : null,
  };
  const sel = getSelectedHuman();
  if (!sel) return h;
  h.selected = { q: sel.q, r: sel.r };
  if (!state.inMatch || state.phase !== 'player' || state.matchMode !== 'human-vs-llm' || sel.acted) return h;
  for (const n of getNeighbors(sel.q, sel.r)) {
    const cell = state.mapByKey[key(n.q, n.r)];
    const botThere = getCellUnit(n.q, n.r, 'bot');
    if (state.captureMode) {
      if (sel.unitType === 'settler' || botThere) continue;
      if (!conquerTileBlocker(cell, 'human')) h.conquer.push({ q: n.q, r: n.r });
      continue;
    }
    if (botThere) {
      if (canUnitAttack(sel)) h.attack.push({ q: n.q, r: n.r });
      continue;
    }
    if (isOccupied(n.q, n.r) || !isPassable(n.q, n.r)) continue;
    const city = getCityAt(n.q, n.r);
    if (sel.unitType === 'settler' && city && city.owner !== 'human') continue;
    h.move.push({ q: n.q, r: n.r, capture: !!city && city.owner !== 'human' });
  }
  return h;
}

function buildFrame() {
  const viewer = fogViewer();
  const fog = viewer ? state.fog[viewer] : null;
  const units = [];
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
      acted: !!unit.acted,
      onCity: !!state.cityByPos[key(unit.q, unit.r)],
    });
  }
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
      name: city.name,
      capital: !!city.capital,
      pop: city.pop,
      era: eraIndex(state.research[city.owner]?.researched || []),
      idle: isIdleHumanCity(city),
      selected: state.selectedCityId === city.id,
    })),
    units,
    highlights: computeHighlights(),
    phase: state.phase,
    inMatch: state.inMatch,
  };
}

// What the viewer knows about a side: everything for its own side (or with
// the fog off), otherwise only the cities and units it sees right now.
function sideIntel(side, viewer = fogViewer()) {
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

function syncUi() {
  const viewer = fogViewer();
  const shares = borderShares();
  const intel = { human: sideIntel('human', viewer), bot: sideIntel('bot', viewer) };
  const count = (side, n) => (intel[side].full ? String(n) : `${n} in sight`);

  ui.humansCount.textContent = count('human', intel.human.units);
  ui.botsCount.textContent = count('bot', intel.bot.units);
  ui.turnCount.textContent = String(state.turn);
  ui.phaseState.textContent = state.phase;
  ui.proofCount.textContent = String(state.proofs.length);
  ui.selectedMode.textContent = state.matchMode === 'llm-vs-llm' ? 'LLM vs LLM' : 'Human vs LLM';
  ui.selectedHumanModel.textContent = formatModelLabel(state.selectedHumanModel);
  ui.selectedAI.textContent = formatModelLabel(state.selectedAI);
  ui.selectedAIProvider.textContent = aiProviderLabel();
  ui.selectedDifficulty.textContent = state.selectedDifficulty;
  ui.aiConnectionState.textContent = state.aiOpponent.connectionState;
  ui.matchState.textContent = state.inMatch ? 'Running' : state.matchOver ? 'Finished' : 'Idle';
  ui.matchState.title = state.matchOver ? state.outcome : '';
  ui.walletState.textContent = state.connected ? 'Wallet: Connected' : 'Wallet: Disconnected';
  // Rival land and city counts stay behind the fog; dominion streaks are
  // public (they are a victory warning).
  ui.humanTerritory.textContent = intel.human.full ? String(countTerritory('human')) : 'Hidden';
  ui.botTerritory.textContent = intel.bot.full ? String(countTerritory('bot')) : 'Hidden';
  ui.humanCities.textContent = count('human', intel.human.cities);
  ui.botCities.textContent = count('bot', intel.bot.cities);
  const dominionText = side => (intel[side].full ? `${Math.round(shares[side] * 100)}% ` : 'Hidden ')
    + `(${state.dominion[side]}/${DOMINION_HOLD_TURNS})`;
  ui.humanDominion.textContent = dominionText('human');
  ui.botDominion.textContent = dominionText('bot');
  ui.humanEra.textContent = eraName(state.research.human.researched);
  ui.beaconState.textContent = beaconSummary() || 'None';
  ui.walletHint.textContent = state.connected
    ? 'Wallet connected: matches are recorded on the hub contract.'
    : 'No wallet: you play a practice match (not reward-eligible).';

  ui.btnProof.disabled = !state.inMatch;
  ui.btnEnd.disabled = !state.inMatch || roundInFlight;
  ui.btnStart.disabled = state.inMatch || roundInFlight || startInFlight;
  ui.btnStart.textContent = state.matchOver ? 'Play again' : 'Start match';
  ui.btnOpenSetup.disabled = state.inMatch;

  renderHud();
  renderResearchPanel();
  // Place a card that just opened now, not on the next frame: a slow GPU
  // frame would otherwise leave it invisible for a moment.
  positionCards();
  ui.llmHumanSelect.disabled = state.matchMode !== 'llm-vs-llm' || state.inMatch;
  ui.modeSelect.disabled = state.inMatch;
  ui.mapSizeSelect.disabled = state.inMatch;
  ui.seedInput.disabled = state.inMatch;
  ui.seedInput.placeholder = state.seed == null ? 'Random' : `Random (this map: ${state.seed})`;
  ui.fogViewSelect.disabled = state.matchMode !== 'llm-vs-llm';
  ui.aiSelect.disabled = state.inMatch;
  ui.aiProviderSelect.disabled = state.inMatch;
  ui.aiEndpointInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic' || state.aiOpponent.provider === 'mcp';
  ui.aiModelInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic';
  ui.btnTestAiProvider.disabled = state.inMatch;

  // No reset while a round or a start is running (the click guard stays).
  ui.btnReset.disabled = roundInFlight || startInFlight;
  updateViewControls();
  invalidate();
}

// ---- In-map controls -----------------------------------------------------
// Everything the player does in a match happens over the map: a card over
// the selected unit with its orders, a card next to a selected city with its
// production, the turn button in the corner and the status line on top.
// context-actions.js decides what each one shows; this section draws it.
// Cards rebuild their buttons only when what they show changes, so hover
// and focus survive the frequent syncUi calls.

function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderHud() {
  renderStatus();
  renderTurnDock();
  renderUnitCard();
  renderCityCard();
  renderSetupCard();
}

const PHASE_TEXT = {
  player: 'Your turn',
  bot: 'Bots are playing',
  simulation: 'LLM vs LLM',
  finished: 'Match over',
  setup: 'Pick a rival',
};

function hudPhase() {
  if (state.inMatch) {
    if (state.matchMode === 'llm-vs-llm') return 'simulation';
    return state.phase === 'player' && !roundInFlight ? 'player' : 'bot';
  }
  return state.matchOver ? 'finished' : 'setup';
}

// Every transmitting Beacon, for the stats and the status line.
function beaconSummary() {
  return ['human', 'bot']
    .filter(side => state.beacons?.[side])
    .map(side => `${sideLabel(side)}: ${state.beacons[side].turnsLeft} ${state.beacons[side].turnsLeft === 1 ? 'turn' : 'turns'} left`)
    .join(', ');
}

// The status pills. A side the viewer plays (or every side with the fog
// off) shows cities, units, land and era; the other side shows only what is
// in sight. Dominion streaks and Beacon countdowns are public warnings.
function renderStatus() {
  const phase = hudPhase();
  ui.hudTurn.textContent = state.inMatch || state.matchOver ? `Turn ${state.turn}` : 'Setup';
  ui.hudPhase.textContent = PHASE_TEXT[phase];
  ui.hudPhase.dataset.phase = phase;
  const shares = borderShares();
  const viewer = fogViewer();
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  for (const side of ['human', 'bot']) {
    const node = side === 'human' ? ui.hudHuman : ui.hudBot;
    const name = side === 'human' ? 'Humans' : 'Bots';
    const intel = sideIntel(side, viewer);
    const streak = state.dominion[side];
    const beacon = state.beacons?.[side];
    const warnings = [];
    const shortWarnings = [];
    if (streak) {
      warnings.push(`dominion ${streak}/${DOMINION_HOLD_TURNS}`);
      shortWarnings.push(`${streak}/${DOMINION_HOLD_TURNS}`);
    }
    if (beacon) {
      warnings.push(`Beacon ${beacon.turnsLeft}`);
      shortWarnings.push(`Beacon ${beacon.turnsLeft}`);
    }
    const tail = warnings.length ? ` (${warnings.join(', ')})` : '';
    const shortTail = shortWarnings.length ? ` (${shortWarnings.join(', ')})` : '';
    let text;
    let short;
    if (intel.full) {
      const land = Math.round(shares[side] * 100);
      text = `${name}: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}, ${land}% land, `
        + `${eraName(state.research[side].researched)} era${tail}`;
      short = `${name} ${land}%${shortTail}`;
    } else {
      text = intel.cities || intel.units
        ? `${name} in sight: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}${tail}`
        : `${name}: none in sight${tail}`;
      short = `${name}: ${intel.cities + intel.units} in sight${shortTail}`;
    }
    if (node.textContent !== text) {
      node.textContent = text;
      node.title = text;
      // Phones show the short form.
      node.dataset.short = short;
    }
  }
}

// ---- Research panel ------------------------------------------------------
// The Research group in the menu: the era, the tech being studied with its
// bar, what it opens, and the techs already known. In LLM vs LLM it shows
// the side the board is showing (LLM A for "Whole map") and is read-only.

function researchViewSide() {
  if (state.matchMode === 'llm-vs-llm' && state.fogViewSide === 'bot') return 'bot';
  return 'human';
}

function canPickResearch() {
  return playerPicksResearch('human') && !state.matchOver;
}

let researchSignature = '';

function renderResearchPanel() {
  const side = researchViewSide();
  const research = state.research[side];
  const science = scienceIncome(side) * FAST_SCIENCE;
  const era = eraIndex(research.researched);
  const current = research.current ? findTech(research.current) : null;
  const available = getAvailableTechs(research);
  const options = current && !available.some(t => t.id === current.id) ? [current, ...available] : available;
  const pickable = canPickResearch();

  ui.eraState.textContent = `${sideLabel(side)}: ${ERAS[era].name} era (${era + 1} of ${ERAS.length})`;
  const signature = JSON.stringify([side, options.map(t => t.id), research.current, pickable]);
  if (signature !== researchSignature) {
    researchSignature = signature;
    const nodes = options.map(tech => {
      const option = document.createElement('option');
      option.value = tech.id;
      option.textContent = `${tech.name} (${ERAS[tech.era].name}, ${tech.cost})`;
      return option;
    });
    if (!current) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = options.length ? 'Pick a technology' : 'Everything is researched';
      nodes.unshift(none);
    }
    ui.researchSelect.replaceChildren(...nodes);
    ui.researchSelect.value = current ? current.id : '';
  }
  ui.researchSelect.disabled = !pickable || options.length === 0;

  const pct = current ? Math.min(100, Math.round((research.progress / current.cost) * 100)) : 0;
  ui.researchBar.style.width = `${pct}%`;
  ui.researchBarWrap.setAttribute('aria-valuenow', String(pct));
  if (current) {
    const turns = turnsToResearch(current.id, research.progress, science);
    const eta = turns == null ? 'no science yet' : turns <= 1 ? 'next turn' : `about ${turns} turns`;
    const opens = unlockText(side, current.id);
    ui.researchNote.textContent = `${current.name}: ${Math.min(research.progress, current.cost)}/${current.cost} at +${science} a turn, ${eta}. `
      + `${current.flavor}${opens.length ? ` Opens: ${opens.join(', ')}.` : ''}`;
  } else {
    ui.researchNote.textContent = research.researched.length >= 12
      ? 'Every technology is known. Build the Beacon to win by Science.'
      : `Science: +${science} a turn.`;
  }
  ui.researchDone.textContent = research.researched.length
    ? `Known: ${research.researched.map(id => findTech(id)?.name || id).join(', ')}`
    : 'Known: none yet.';
}

function openResearchMenu() {
  ui.researchGroup.open = true;
  setDrawerOpen(true);
  ui.researchSelect.focus({ preventScroll: true });
  ui.researchGroup.scrollIntoView({ block: 'nearest' });
}

let dockSignature = '';

function renderTurnDock() {
  const manual = state.matchMode === 'human-vs-llm';
  const idleUnits = state.inMatch && manual ? idleHumanUnits().length : 0;
  const idleCities = state.inMatch && manual ? idleHumanCities() : [];
  const model = turnButtonModel({
    inMatch: state.inMatch,
    matchOver: state.matchOver,
    phase: state.phase,
    manual,
    roundInFlight,
    startInFlight,
    idleUnits,
    idleCities: idleCities.length,
  });
  if (ui.btnTurn.textContent !== model.label) ui.btnTurn.textContent = model.label;
  ui.btnTurn.disabled = model.disabled;
  ui.btnTurn.dataset.tone = model.tone;
  ui.btnTurn.dataset.action = model.action || '';
  ui.btnTurn.classList.toggle('busy', !!model.busy);
  ui.btnTurn.title = model.action === 'end' ? 'End the turn (Enter or E)' : '';
  ui.turnNote.textContent = model.note;
  ui.turnNote.hidden = !model.note;
  // While the setup card is open, its own Start button is the way in.
  ui.turnDock.hidden = !state.inMatch && state.setupOpen;

  const canPlay = canGiveOrders();
  const chips = [];
  // With a unit card open, its own Next unit button does this.
  if (canPlay && idleUnits > 0 && !getSelectedHuman()) {
    chips.push({ id: 'next', label: `Next unit (${idleUnits})`, title: 'Select the next unit that can act (Space)' });
  }
  if (canPlay && idleCities.length) {
    chips.push({
      id: `city:${idleCities[0].id}`,
      label: idleCities.length === 1 ? `${idleCities[0].name}: nothing to build` : `${idleCities.length} cities idle`,
      title: 'Open the city and pick what it builds',
      warn: true,
    });
  }
  if (!state.inMatch && !state.setupOpen) {
    chips.push({ id: 'setup', label: 'Match setup', title: 'Change the rival and the mode' });
  }
  const signature = chips.map(chip => `${chip.id}|${chip.label}`).join('/');
  if (signature === dockSignature) return;
  dockSignature = signature;
  ui.dockChips.replaceChildren(...chips.map(chip => {
    const button = el('button', chip.warn ? 'chip warn' : 'chip', chip.label);
    button.type = 'button';
    button.title = chip.title;
    button.dataset.chip = chip.id;
    return button;
  }));
  ui.dockChips.hidden = chips.length === 0;
}

let unitCardSignature = '';

function renderUnitCard() {
  const unit = getSelectedHuman();
  if (!unit) {
    ui.unitCard.hidden = true;
    unitCardSignature = '';
    return;
  }
  const blocker = unit.unitType === 'settler'
    ? foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, 'human')
    : null;
  const model = unitCardModel({
    unit: { name: unitName(unit), kind: unit.kind, unitType: unit.unitType, acted: !!unit.acted, hpPct: unit.hp / unit.hpMax },
    canPlay: canGiveOrders(),
    foundReason: blocker ? (FOUND_REASON_TEXT[blocker] || 'Cannot found a city here.') : null,
    conquerTargets: conquerTargetsFor(unit),
    captureMode: state.captureMode,
    otherIdle: idleHumanUnits().filter(u => u.id !== unit.id).length,
  });
  // A card that was hidden stays invisible until the next frame places it,
  // so it never flashes in the corner.
  if (ui.unitCard.hidden) ui.unitCard.style.visibility = 'hidden';
  ui.unitCard.hidden = false;
  ui.unitCard.dataset.side = model.side;
  ui.unitCard.dataset.status = model.status;
  ui.unitCardTitle.textContent = model.title;
  ui.unitCardState.textContent = model.status === 'done' ? 'Done' : `HP ${Math.max(0, Math.round(unit.hp))}/${unit.hpMax}`;
  ui.unitCardHp.style.width = `${Math.round(model.hpPct * 100)}%`;
  ui.unitCardHp.className = model.hpPct > 0.55 ? 'ok' : model.hpPct > 0.3 ? 'mid' : 'low';
  ui.unitCardHint.textContent = model.hint;

  const signature = JSON.stringify(model.actions);
  if (signature === unitCardSignature) return;
  unitCardSignature = signature;
  ui.unitCardActions.replaceChildren(...model.actions.map(action => {
    const classes = ['card-btn', `act-${action.id}`];
    if (action.primary) classes.push('primary');
    if (action.active) classes.push('active');
    if (action.icon) classes.push('icon-only');
    const button = el('button', classes.join(' '));
    button.type = 'button';
    button.dataset.action = action.id;
    button.disabled = !action.enabled;
    // Founding a city has its own sound.
    if (action.id === 'found') button.dataset.sfx = 'none';
    button.appendChild(el('span', action.icon ? 'sr' : 'btn-label', action.label));
    if (action.key && !action.icon) button.appendChild(el('kbd', '', action.key));
    button.title = [action.reason, action.key ? `Key: ${action.key}` : ''].filter(Boolean).join(' ');
    if (!action.enabled && action.reason) button.setAttribute('aria-label', `${action.label}: ${action.reason}`);
    return button;
  }));
}

let cityCardSignature = '';

function renderCityCard() {
  const city = state.cityCardId != null ? getCityById(state.cityCardId) : null;
  if (!city) {
    ui.cityCard.hidden = true;
    cityCardSignature = '';
    state.cityCardId = null;
    return;
  }
  const economy = cityEconomy(city, state.mapByKey, citiesOf(city.owner).length);
  const prod = economy.totalYields.prod;
  const canPlay = canGiveOrders();
  const manageable = canManageCity(city) && canPlay;
  const suggestion = isIdleHumanCity(city) ? idleSuggestion(city) : null;
  if (ui.cityCard.hidden) ui.cityCard.style.visibility = 'hidden';
  ui.cityCard.hidden = false;
  const signature = JSON.stringify([
    city.id, city.owner, city.name, city.capital, city.pop, city.food, city.buildings,
    city.queue.items.map(item => item.id), city.queue.progress, economy.totalYields, economy.foodRequired,
    manageable, canPlay, state.inMatch, state.matchMode, suggestion && suggestion.itemId,
    city.queue.options.length, state.research.human, state.beacons,
  ]);
  if (signature === cityCardSignature) return;
  cityCardSignature = signature;

  ui.cityCard.dataset.side = city.owner;
  ui.cityCardTitle.textContent = city.capital ? `${city.name} (capital)` : city.name;

  const stats = [
    ['Pop', String(city.pop)],
    ['Food', `${city.food}/${economy.foodRequired} (+${economy.totalYields.food})`],
    ['Prod', `+${prod}`],
    ['Sci', `+${economy.totalYields.sci}`],
  ];
  const statNodes = stats.map(([label, value]) => {
    const node = el('div', 'stat');
    node.append(el('span', '', label), el('strong', '', value));
    return node;
  });
  if (city.buildings.length) {
    const names = city.buildings
      .map(id => productionOptionsFor(city.owner).find(option => option.id === id)?.label || id)
      .join(', ');
    const node = el('div', 'stat wide');
    node.append(el('span', '', 'Buildings'), el('strong', '', names));
    statNodes.push(node);
  }
  ui.cityCardStats.replaceChildren(...statNodes);
  renderCityResearch(city);

  const head = city.queue.items[0];
  ui.cityCardNow.replaceChildren();
  ui.cityCardNow.classList.toggle('idle', !head && isIdleHumanCity(city));
  if (head) {
    const progress = Math.min(city.queue.progress, head.cost);
    const row = el('div', 'now-row');
    row.append(el('span', 'now-label', `Building: ${head.label}`), el('span', 'now-eta', turnsLabel(turnsToBuild(head.cost, progress, prod))));
    if (manageable) row.appendChild(removeButton(0, head.label, 'Cancel (its progress is lost)'));
    const bar = el('div', 'bar');
    const fill = el('span');
    fill.style.width = `${Math.round((progress / head.cost) * 100)}%`;
    bar.appendChild(fill);
    ui.cityCardNow.append(row, bar);
  } else {
    ui.cityCardNow.appendChild(el('div', 'now-row', isIdleHumanCity(city) ? 'Nothing in production.' : 'Nothing queued.'));
  }

  const rest = city.queue.items.slice(1);
  ui.cityCardQueue.replaceChildren(...rest.map((item, i) => {
    const li = el('li');
    li.appendChild(el('span', '', `Then: ${item.label}`));
    if (manageable) li.appendChild(removeButton(i + 1, item.label, `Remove ${item.label}`));
    return li;
  }));
  ui.cityCardQueue.hidden = rest.length === 0;

  ui.cityCardBuild.replaceChildren();
  ui.cityCardBuild.hidden = !manageable;
  if (manageable) {
    ui.cityCardBuild.appendChild(el('div', 'build-title', head ? 'Add to the queue' : 'Pick what to build'));
    const grid = el('div', 'build-grid');
    const ctx = queueCtx(city.owner);
    for (const option of city.queue.options) {
      const check = canQueueItem(city, option.id, ctx);
      const classes = ['build-btn', option.kind === 'building' ? 'is-building' : 'is-unit'];
      if (suggestion && suggestion.itemId === option.id) classes.push('suggested');
      const button = el('button', classes.join(' '));
      button.type = 'button';
      button.dataset.build = option.id;
      button.disabled = !check.ok;
      button.append(
        el('span', 'build-name', option.label),
        el('span', 'build-cost', `${option.cost} prod, ${turnsLabel(turnsToBuild(option.cost, 0, prod))}`),
      );
      if (!check.ok) button.title = QUEUE_REASON_TEXT[check.reason] || '';
      grid.appendChild(button);
    }
    ui.cityCardBuild.appendChild(grid);
  }

  let hint = '';
  if (city.owner !== 'human') hint = 'Rival city. Move a soldier in when it stands empty to capture it.';
  else if (state.matchMode !== 'human-vs-llm') hint = 'In LLM vs LLM mode the AI runs production.';
  else if (!state.inMatch) hint = 'Start the match to choose what this city builds.';
  else if (!canPlay) hint = 'You can change production on your turn.';
  else if (suggestion) hint = `Suggested: ${suggestion.label}.`;
  ui.cityCardHint.textContent = hint;
  ui.cityCardHint.hidden = !hint;
}

// One line in your city card: the tech being studied (with a Change button
// that opens the Research menu), or this city's Beacon countdown.
function renderCityResearch(city) {
  const node = ui.cityCardResearch;
  const beacon = ['human', 'bot'].find(side => state.beacons?.[side]?.cityId === city.id);
  node.classList.remove('beacon');
  if (beacon) {
    const left = state.beacons[beacon].turnsLeft;
    node.classList.add('beacon');
    node.replaceChildren(el('div', 'research-row', `Beacon transmitting: ${left} ${left === 1 ? 'turn' : 'turns'} to a Science win`));
    node.hidden = false;
    return;
  }
  if (city.owner !== 'human' || !playerPicksResearch('human')) {
    node.hidden = true;
    node.replaceChildren();
    return;
  }
  const research = state.research.human;
  const current = research.current ? findTech(research.current) : null;
  const science = scienceIncome('human') * FAST_SCIENCE;
  const row = el('div', 'research-row');
  let label = 'Research: nothing picked';
  if (current) {
    const turns = turnsToResearch(current.id, research.progress, science);
    label = `Research: ${current.name}, ${turns == null ? 'no science' : turnsLabel(turns)}`;
  }
  row.appendChild(el('span', 'research-label', label));
  if (canPickResearch()) {
    const button = el('button', 'card-btn research-change', 'Change');
    button.type = 'button';
    button.dataset.research = 'open';
    button.title = 'Pick what your empire researches';
    row.appendChild(button);
  }
  const bar = el('div', 'bar');
  const fill = el('span');
  fill.style.width = current ? `${Math.min(100, Math.round((research.progress / current.cost) * 100))}%` : '0%';
  bar.appendChild(fill);
  node.replaceChildren(row, bar);
  node.hidden = false;
}

function removeButton(index, label, title) {
  const button = el('button', 'queue-x');
  button.type = 'button';
  button.dataset.remove = String(index);
  button.title = title;
  button.appendChild(el('span', 'sr', title || `Remove ${label}`));
  return button;
}

function renderSetupCard() {
  const open = !state.inMatch && state.setupOpen;
  ui.setupCard.hidden = !open;
  const outcome = state.matchOver ? state.outcome : '';
  ui.setupOutcome.textContent = outcome;
  ui.setupOutcome.hidden = !outcome;
  ui.setupCard.classList.toggle('llm-mode', ui.modeSelect.value === 'llm-vs-llm');
}

function openSetup() {
  if (state.inMatch) return;
  state.setupOpen = true;
  // The outcome moves into the setup card.
  hideBanner();
  setDrawerOpen(false);
  syncUi();
}

function closeSetup() {
  state.setupOpen = false;
  syncUi();
}

// Cards follow the map: after every frame they are moved next to their
// unit or city. A city card becomes a bottom sheet on narrow maps.
const CARD_LIFT = { '2d': { unit: 0.7, city: 0.75 }, '3d': { unit: 1.3, city: 1.15 } };

// The screen box a card must keep clear: the hex, and for a unit the six
// hexes around it (its moves and attacks), padded by about one hex radius.
// The anchor is the top of the unit or city model. Null when off screen.
function clearArea(r, q, rr, lift, withRing) {
  const anchor = r.anchorClient(q, rr, lift);
  if (!anchor || !anchor.visible || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  const pad = Math.max(12, anchor.scale || 30);
  const hexes = [r.anchorClient(q, rr, 0)];
  if (withRing) for (const [dq, dr] of HEX_DIRS) hexes.push(r.anchorClient(q + dq, rr + dr, 0));
  const pts = hexes.filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  return {
    anchor,
    avoid: {
      top: Math.min(anchor.y - 8, ...pts.map(p => p.y - pad)),
      bottom: Math.max(anchor.y, ...pts.map(p => p.y + pad)),
      left: Math.min(anchor.x, ...pts.map(p => p.x - pad)),
      right: Math.max(anchor.x, ...pts.map(p => p.x + pad)),
    },
  };
}

// A HUD control's box relative to the map, or null when it is not shown.
function hudBox(node) {
  if (!node || node.hidden) return null;
  const a = arenaWrap.getBoundingClientRect();
  const b = node.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
}

// What every card placement needs: the map size, the space the status line
// takes at the top, and the controls a card must never cover (the turn
// button and each map tool, measured one by one).
function cardContext(r) {
  return {
    boxW: arenaWrap.clientWidth,
    boxH: arenaWrap.clientHeight,
    top: ui.hudStatus ? ui.hudStatus.offsetTop + ui.hudStatus.offsetHeight : 0,
    lift: CARD_LIFT[r.kind] || CARD_LIFT['2d'],
    blocked: [hudBox(ui.turnDock), ...[...ui.mapTools.querySelectorAll('button')].map(hudBox)].filter(Boolean),
  };
}

function cardTarget(kind) {
  if (kind === 'unit') return ui.unitCard.hidden ? null : getSelectedHuman();
  if (ui.cityCard.hidden || state.cityCardId == null) return null;
  return getCityById(state.cityCardId);
}

function placementFor(kind, r, ctx) {
  const target = cardTarget(kind);
  if (!target) return null;
  const node = kind === 'unit' ? ui.unitCard : ui.cityCard;
  const area = kind === 'unit'
    ? clearArea(r, target.q, target.r, ctx.lift.unit, true)
    : clearArea(r, target.q, target.r, ctx.lift.city, false);
  if (!area) return { node, area: null, placed: null };
  const placed = placeCard({
    anchorX: area.anchor.x,
    anchorY: area.anchor.y,
    avoid: area.avoid,
    prefer: kind === 'unit' ? 'vertical' : 'side',
    blocked: ctx.blocked,
    cardW: node.offsetWidth,
    cardH: node.offsetHeight,
    boxW: ctx.boxW,
    boxH: ctx.boxH,
    top: ctx.top,
  });
  return { node, area, placed };
}

function applyPlacement({ node, area, placed }) {
  if (!area || !placed) {
    node.style.visibility = 'hidden';
    return;
  }
  node.style.visibility = '';
  node.dataset.placed = placed.side;
  // The little arrow on the card's edge points at the unit or city.
  const arrowX = Math.max(16, Math.min(node.offsetWidth - 16, Math.round(area.anchor.x - placed.x)));
  const arrowY = Math.max(16, Math.min(node.offsetHeight - 16, Math.round(area.anchor.y - placed.y)));
  node.style.setProperty('--arrow-x', `${arrowX}px`);
  node.style.setProperty('--arrow-y', `${arrowY}px`);
  const transform = `translate(${placed.x}px, ${placed.y}px)`;
  if (node.style.transform !== transform) node.style.transform = transform;
}

const SHEET_BELOW_PX = 640;

function positionCards() {
  const r = activeRenderer;
  if (!r?.anchorClient) return;
  const ctx = cardContext(r);

  // The unit card keeps the unit's moves clear: above, below or beside them.
  const unitPlacement = placementFor('unit', r, ctx);
  if (unitPlacement) applyPlacement(unitPlacement);

  // The city card goes beside its city; on narrow maps it is a bottom sheet.
  const sheet = ctx.boxW < SHEET_BELOW_PX;
  ui.cityCard.classList.toggle('sheet', sheet);
  if (sheet) {
    if (!ui.cityCard.hidden) {
      ui.cityCard.style.transform = '';
      ui.cityCard.style.visibility = '';
      delete ui.cityCard.dataset.placed;
    }
  } else {
    const cityPlacement = placementFor('city', r, ctx);
    if (cityPlacement) applyPlacement(cityPlacement);
  }
}

// Moves the map by dx, dy CSS px; (x, y) is where the moved point ends up,
// relative to the map. The 2D camera may go past its usual limits here, so
// a city at the edge of the island can still be shown above a sheet.
function panMapBy(dx, dy, x, y) {
  const r = activeRenderer;
  if (!r || (!dx && !dy)) return;
  if (r.kind === '3d') {
    const box = arenaWrap.getBoundingClientRect();
    r.camera.pan(dx, dy, box.left + x, box.top + y);
  } else {
    setCamera(panBy(state.camera, dx * viewport.dpr, dy * viewport.dpr, viewport), { clamp: false });
  }
}

// When a card has no clean spot next to its unit or city (a small screen
// with the unit in the middle), slide the map so it gets one: the unit goes
// to the middle, low enough for its card to fit above its moves. On narrow
// maps the city card is a bottom sheet, so the city goes above the sheet.
function makeRoom(kind) {
  const r = activeRenderer;
  if (!r?.anchorClient) return;
  const ctx = cardContext(r);
  if (kind === 'city' && ctx.boxW < SHEET_BELOW_PX) {
    const city = cardTarget('city');
    const a = city ? r.anchorClient(city.q, city.r, 0) : null;
    if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return;
    const sheetTop = ctx.boxH - Math.min(ctx.boxH * 0.62, 460) - 8;
    const shown = a.visible && a.y > ctx.top + 30 && a.y < sheetTop - 40 && a.x > 30 && a.x < ctx.boxW - 70;
    if (shown) return;
    const target = { x: ctx.boxW / 2, y: Math.max(ctx.top + 50, (ctx.top + sheetTop) / 2) };
    panMapBy(target.x - a.x, target.y - a.y, target.x, target.y);
    return;
  }
  const p = placementFor(kind, r, ctx);
  if (!p || !p.area || !p.placed) return;
  if (p.placed.side !== 'corner' && !p.placed.fallback) return;
  const { anchor, avoid } = p.area;
  const cardH = p.node.offsetHeight;
  const want = {
    x: ctx.boxW / 2,
    y: ctx.top + 8 + cardH + 10 + (anchor.y - avoid.top) + 4,
  };
  // A map too short for the card above the unit (a phone held sideways):
  // when the card had to cover something, slide the map sideways instead so
  // the card fits to the left of the unit or city. Otherwise leave it alone.
  if (want.y + (avoid.bottom - anchor.y) > ctx.boxH - 8) {
    if (!p.placed.fallback) return;
    const wantX = 8 + p.node.offsetWidth + 10 + (anchor.x - avoid.left) + 4;
    if (wantX + (avoid.right - anchor.x) > ctx.boxW - 8) return;
    panMapBy(wantX - anchor.x, 0, wantX, anchor.y);
    return;
  }
  panMapBy(want.x - anchor.x, want.y - anchor.y, want.x, want.y);
}

function syncAiProviderConfigFromUi() {
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  if (state.aiOpponent.provider === 'heuristic') {
    state.aiOpponent.connectionState = 'Heuristic fallback ready';
  } else {
    state.aiOpponent.connectionState = `${aiProviderLabel()} configured`;
  }
  syncUi();
}

async function testAiProviderConnection() {
  syncAiProviderConfigFromUi();
  const sampleUnit = state.bots.find(unit => unit.alive) || state.humans.find(unit => unit.alive);
  if (!sampleUnit) {
    state.aiOpponent.connectionState = 'No unit available for test';
    syncUi();
    return;
  }

  const provider = createConfiguredAiProvider(sampleUnit, sampleUnit.kind);
  try {
    const action = await provider.decideTurn({
      gameState: {
        turn: state.turn,
        mode: state.matchMode,
        activeUnit: { id: sampleUnit.id, kind: sampleUnit.kind, unitType: sampleUnit.unitType },
      },
      legalActions: [{ type: 'wait', unitId: sampleUnit.id }],
    });
    state.aiOpponent.connectionState = action ? `${aiProviderLabel(provider.id)} returned a test action` : `${aiProviderLabel(provider.id)} reachable`;
  } catch (error) {
    state.aiOpponent.connectionState = `Connection failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  syncUi();
}

function resetArena({ quiet = false } = {}) {
  const ok = initializeArena();

  state.turn = 0;
  state.phase = 'player';
  state.inMatch = false;
  state.arenaUsed = false;
  state.matchOver = false;
  state.outcome = '';
  state.walletless = false;
  state.dominion = { human: 0, bot: 0 };
  state.proofs = [];
  state.captureMode = false;
  state.selectedUnitId = null;
  state.selectedCityId = null;
  state.cityCardId = null;
  state.matchMode = ui.modeSelect.value;
  state.selectedAI = ui.aiSelect.value;
  state.selectedHumanModel = ui.llmHumanSelect.value;
  state.selectedDifficulty = ui.difficultySelect.value;
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  state.aiOpponent.connectionState = state.aiOpponent.provider === 'heuristic'
    ? 'Heuristic fallback ready'
    : `${aiProviderLabel()} configured`;

  hideBanner();

  if (!ok) {
    showBanner('Map generation failed. Press Reset Arena.');
    log('Map generation failed after retries', 'err');
  }

  fitCamera();
  syncUi();
  emitGameEvent('match.reset');
  if (ok && !quiet) log(`Arena reset: each side has a capital, a ${unitDisplayName('human', 'settler')} or ${unitDisplayName('bot', 'settler')}, and a small army.`, 'warn');
  if (ok) log(`Map: ${MAP_SIZES[state.mapSize].label} island, seed ${state.seed}`, '', { toast: false });
}

// ---- Pointer input -------------------------------------------------------
// One input path for both renderers: pointer and wheel events on the map
// container go through gestures.js, and the intents go to the active
// renderer. A tap is picked by the renderer (q, r only) and then handled by
// handlePlayerCellClick, the one route from the map to the game rules.

const gestures = createGestureRecognizer();

function gestureEvent(event) {
  return {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    button: event.button,
    pointerType: event.pointerType,
    shiftKey: event.shiftKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
  };
}

function applyIntents(intents) {
  const r = activeRenderer;
  if (!r) return;
  for (const intent of intents) {
    switch (intent.type) {
      case 'tap': {
        const hex = r.pickClient(intent.x, intent.y);
        const cell = hex ? state.mapByKey[key(hex.q, hex.r)] : null;
        if (cell) handlePlayerCellClick(cell);
        break;
      }
      case 'pan':
        r.camera.pan(intent.dx, intent.dy, intent.x, intent.y);
        break;
      case 'zoom':
        r.camera.zoomAt(intent.x, intent.y, intent.factor);
        break;
      case 'rotate':
        r.camera.rotate(intent.delta);
        break;
      case 'tilt':
        r.camera.tilt(intent.delta);
        break;
      case 'start':
        arenaWrap.classList.add('dragging');
        break;
      case 'end':
        arenaWrap.classList.remove('dragging');
        break;
      default:
    }
  }
}

function isMapSurface(event) {
  return event.target === arenaWrap || (event.target instanceof Element && !!event.target.closest('canvas'));
}

arenaWrap.addEventListener('pointerdown', event => {
  if (!isMapSurface(event)) return;
  try { arenaWrap.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
  applyIntents(gestures.down(gestureEvent(event)));
});
arenaWrap.addEventListener('pointermove', event => applyIntents(gestures.move(gestureEvent(event))));
arenaWrap.addEventListener('pointerup', event => applyIntents(gestures.up(gestureEvent(event))));
arenaWrap.addEventListener('pointercancel', event => applyIntents(gestures.cancel(gestureEvent(event))));
arenaWrap.addEventListener('lostpointercapture', event => applyIntents(gestures.cancel(gestureEvent(event))));
arenaWrap.addEventListener('wheel', event => {
  // Cards and the setup dialog scroll on their own; the map zooms elsewhere.
  if (event.target instanceof Element && event.target.closest('.hud-card, .setup-card')) return;
  event.preventDefault();
  applyIntents(gestures.wheel({
    x: event.clientX,
    y: event.clientY,
    deltaX: event.deltaX,
    deltaY: event.deltaY,
    deltaMode: event.deltaMode,
    shiftKey: event.shiftKey,
    ctrlKey: event.ctrlKey,
  }));
}, { passive: false });
arenaWrap.addEventListener('contextmenu', event => event.preventDefault());

// ---- Keyboard ------------------------------------------------------------
// Enter or E ends the turn, Esc deselects, WASD and arrows pan, B founds a
// city, + and - zoom, F fits, V toggles 2D/3D, M mutes. In 3D: Shift +
// Left/Right or [ ] rotate, Shift + Up/Down or PageUp/PageDown tilt, N
// faces north. Never while a form control has focus.

const PAN_KEYS = {
  ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
  ArrowRight: [1, 0], d: [1, 0], D: [1, 0],
  ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
  ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
};

function deselectAll() {
  state.humans.forEach(u => { u.selected = false; });
  state.selectedUnitId = null;
  state.captureMode = false;
  state.cityCardId = null;
  syncUi();
}

function rotateView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.rotate(delta);
}

function tiltView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.tilt(delta);
}

document.addEventListener('keydown', event => {
  const target = event.target;
  if (target instanceof Element && target.closest('input,select,textarea,button,summary,a,[contenteditable]')) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    rotateView(event.key === 'ArrowLeft' ? -ROTATE_STEP : ROTATE_STEP);
    event.preventDefault();
    return;
  }
  if (event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    tiltView(event.key === 'ArrowUp' ? -TILT_STEP : TILT_STEP);
    event.preventDefault();
    return;
  }

  if (PAN_KEYS[event.key]) {
    const [dx, dy] = PAN_KEYS[event.key];
    // The world moves opposite to the pan direction.
    activeRenderer?.camera.pan(-dx * KEY_PAN_PX, -dy * KEY_PAN_PX);
    event.preventDefault();
    return;
  }

  switch (event.key) {
    case 'Enter':
    case 'e':
    case 'E':
      if (event.repeat) return;
      event.preventDefault();
      if (ui.btnTurn.dataset.action === 'end' && !ui.btnTurn.disabled) endPlayerTurn();
      return;
    case ' ':
      event.preventDefault();
      if (!event.repeat) selectNextUnit();
      return;
    case 'Escape':
      if (ui.panelDrawer.classList.contains('open')) setDrawerOpen(false);
      else if (state.captureMode) toggleConquer();
      else deselectAll();
      return;
    case 'b':
    case 'B':
      if (canGiveOrders() && getSelectedHuman()?.unitType === 'settler') foundCityWithSelected();
      return;
    case 'c':
    case 'C':
      if (canGiveOrders() && getSelectedHuman()) toggleConquer();
      return;
    case 'h':
    case 'H':
      waitSelected();
      return;
    case '+':
    case '=':
      setZoom(state.camera.zoom * 1.2);
      return;
    case '-':
    case '_':
      setZoom(state.camera.zoom / 1.2);
      return;
    case 'f':
    case 'F':
      fitCamera();
      return;
    case '[':
      rotateView(-ROTATE_STEP);
      return;
    case ']':
      rotateView(ROTATE_STEP);
      return;
    case 'PageUp':
      tiltView(-TILT_STEP);
      event.preventDefault();
      return;
    case 'PageDown':
      tiltView(TILT_STEP);
      event.preventDefault();
      return;
    case 'n':
    case 'N':
      if (activeRenderer?.kind === '3d') activeRenderer.camera.north();
      return;
    case 'v':
    case 'V':
      if (event.repeat) return;
      switchRenderer(activeRenderer?.kind === '3d' ? '2d' : '3d', { persist: true });
      return;
    case 'm':
    case 'M':
      if (event.repeat) return;
      setAudioSettings({ ...audioSettings, muted: !audioSettings.muted });
      return;
    default:
  }
});


ui.aiSelect.addEventListener('change', () => {
  state.selectedAI = ui.aiSelect.value;
  if (state.aiOpponent.provider === 'heuristic') {
    ui.aiModelInput.value = state.selectedAI;
    state.aiOpponent.model = state.selectedAI;
  }
  syncUi();
  log(`Opponent selected: ${formatModelLabel(state.selectedAI)}`, 'warn');
});

ui.aiProviderSelect.addEventListener('change', () => {
  if (ui.aiProviderSelect.value === 'proxy') {
    ui.aiEndpointInput.value = '/api/ai-opponent/decide';
    ui.aiModelInput.value = state.selectedAI;
  } else if (ui.aiProviderSelect.value === 'local-openai') {
    ui.aiEndpointInput.value = 'http://localhost:11434/v1';
    ui.aiModelInput.value = 'llama3.1';
  } else if (ui.aiProviderSelect.value === 'mcp') {
    ui.aiModelInput.value = 'decideTurn';
  }
  syncAiProviderConfigFromUi();
  log(`AI decision provider: ${aiProviderLabel()}`, 'warn');
});

ui.aiEndpointInput.addEventListener('change', syncAiProviderConfigFromUi);
ui.aiModelInput.addEventListener('change', syncAiProviderConfigFromUi);
ui.btnTestAiProvider.addEventListener('click', testAiProviderConnection);

ui.llmHumanSelect.addEventListener('change', () => {
  state.selectedHumanModel = ui.llmHumanSelect.value;
  syncUi();
  log(`LLM A selected: ${formatModelLabel(state.selectedHumanModel)}`, 'warn');
});

ui.modeSelect.addEventListener('change', () => {
  state.matchMode = ui.modeSelect.value;
  state.captureMode = false;
  syncUi();
  log(state.matchMode === 'llm-vs-llm' ? 'Mode: LLM vs LLM' : 'Mode: Human vs LLM', 'warn');
});

ui.difficultySelect.addEventListener('change', () => {
  state.selectedDifficulty = ui.difficultySelect.value;
  syncUi();
  log(`Difficulty selected: ${state.selectedDifficulty}`, 'warn');
});

ui.mapSizeSelect.addEventListener('change', onMapSettingChange);
ui.seedInput.addEventListener('change', onMapSettingChange);
ui.seedInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') onMapSettingChange();
});

ui.fogViewSelect.addEventListener('change', () => {
  state.fogViewSide = ['human', 'bot', 'all'].includes(ui.fogViewSelect.value) ? ui.fogViewSelect.value : 'human';
  syncUi();
});

ui.btnConnect.addEventListener('click', async () => {
  const acc = await StellarGameService.connectWallet();
  state.connected = true;
  syncUi();
  log(`Wallet connected: ${acc.address}`, 'ok');
});

// The setup card asks for a seed or a size other than the map on screen.
function mapIsStale() {
  const seed = normalizeSeed(ui.seedInput.value);
  return (seed != null && seed !== state.seed) || normalizeMapSize(ui.mapSizeSelect.value) !== state.mapSize;
}

// A new seed or size redraws the map right away, before the match starts.
function onMapSettingChange() {
  if (state.inMatch || startInFlight || roundInFlight) return;
  if (!mapIsStale() && !state.matchOver && !state.arenaUsed) return;
  resetArena({ quiet: true });
}

async function startGame() {
  if (state.inMatch || startInFlight || roundInFlight) return;
  startInFlight = true;
  try {
    // A finished (or ended) match leaves its map, cities, units, proofs,
    // victory state and banner behind: Start clears all of it exactly like
    // Reset Arena before the new match begins.
    if (state.arenaUsed || state.matchOver) {
      resetArena({ quiet: true });
      log('New match: arena reset (map, cities, units, proofs and victory state).', 'warn');
    } else if (mapIsStale()) {
      resetArena({ quiet: true });
    }
    state.arenaUsed = true;
    // Without a wallet the match is a practice game: proofs are tagged
    // walletless and the anti-farm metadata marks them not reward-eligible.
    state.walletless = !state.connected;
    const matchup = state.matchMode === 'llm-vs-llm'
      ? `${formatModelLabel(state.selectedHumanModel)} vs ${formatModelLabel(state.selectedAI)}`
      : `Human vs ${formatModelLabel(state.selectedAI)}`;

    let startNote;
    if (state.walletless) {
      startNote = `Practice match without wallet (walletless, not reward-eligible) | ${matchup}`;
    } else {
      const tx = await StellarGameService.start_game({
        mode: state.matchMode,
        llmA: state.selectedHumanModel,
        ai: state.selectedAI,
        aiOpponentProvider: state.aiOpponent.provider,
        antiFarm: currentAntiFarm(),
        difficulty: state.selectedDifficulty,
        seed: state.seed,
        mapSize: state.mapSize,
        rulesVersion: RULES_VERSION,
        contract: 'CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG',
      });
      startNote = `start_game sent: ${tx.txHash} | ${matchup}`;
    }

    state.inMatch = true;
    state.setupOpen = false;
    state.cityCardId = null;
    state.phase = state.matchMode === 'llm-vs-llm' ? 'simulation' : 'player';
    state.turn = 1;
    state.captureMode = false;
    state.selectedUnitId = null;
    state.proofs = [];
    state.dominion = { human: 0, bot: 0 };
    state.humans.forEach(u => { u.acted = false; u.selected = false; });
    state.bots.forEach(u => { u.acted = false; u.selected = false; });

    state.matchOver = false;
    state.outcome = '';
    hideBanner();
    fitCamera();
    log(startNote, state.walletless ? 'warn' : 'ok');
    ensureResearch('human');
    ensureResearch('bot', { announce: false });
    logIdleCities();
    emitGameEvent('match.started');
  } finally {
    startInFlight = false;
    syncUi();
  }
}

ui.btnStart.addEventListener('click', startGame);
ui.btnSetupClose.addEventListener('click', closeSetup);
ui.btnOpenSetup.addEventListener('click', openSetup);

// The corner button: Start, End turn or Run round, as turnButtonModel says.
ui.btnTurn.addEventListener('click', () => {
  if (ui.btnTurn.dataset.action === 'start') startGame();
  else if (ui.btnTurn.dataset.action === 'end') endPlayerTurn();
});

ui.dockChips.addEventListener('click', event => {
  const chip = event.target instanceof Element ? event.target.closest('[data-chip]') : null;
  if (!chip) return;
  const id = chip.dataset.chip;
  if (id === 'next') selectNextUnit();
  else if (id === 'setup') openSetup();
  else if (id.startsWith('city:')) {
    const city = getCityById(Number(id.slice(5)));
    if (city) {
      centerIfOffscreen(city.q, city.r);
      selectCity(city);
    }
  }
});

ui.unitCardActions.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('[data-action]') : null;
  if (!button || button.disabled) return;
  switch (button.dataset.action) {
    case 'found': foundCityWithSelected(); break;
    case 'conquer': toggleConquer(); break;
    case 'wait': waitSelected(); break;
    case 'next': selectNextUnit(); break;
    case 'close': deselectAll(); break;
    default:
  }
});

ui.btnCityClose.addEventListener('click', closeCityCard);

ui.cityCard.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target : null;
  const build = target?.closest('[data-build]');
  if (build && !build.disabled) {
    addToQueue(build.dataset.build);
    return;
  }
  const remove = target?.closest('[data-remove]');
  if (remove) {
    removeFromQueue(Number(remove.dataset.remove));
    return;
  }
  if (target?.closest('[data-research]')) openResearchMenu();
});

ui.researchSelect.addEventListener('change', () => {
  const id = ui.researchSelect.value;
  if (!id || !canPickResearch()) return;
  try {
    state.research.human = selectResearch(state.research.human, id);
  } catch (error) {
    log(String(error.message || error), 'warn');
    return;
  }
  log(`Research: now studying ${findTech(id).name}`, '', { toast: false });
  syncUi();
});

// A mouse click on a card or dock button gives the focus back to the page,
// so the keyboard shortcuts keep working; keyboard presses keep the focus.
ui.hud.addEventListener('click', event => {
  if (event.detail === 0) return;
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (button) button.blur();
});

ui.btnProof.addEventListener('click', async () => {
  const payload = buildProofSnapshot('manual');
  if (state.walletless) {
    log('Proof snapshot stored locally (walletless match, not submitted)', 'warn');
    syncUi();
    return;
  }
  const res = await StellarGameService.submit_zk_proof(payload);
  log(`ZK proof submitted: ${res.proofId}`, 'ok');
  syncUi();
});

ui.btnExportProofs.addEventListener('click', () => {
  if (!state.proofs.length) {
    log('No proofs yet. Start match or click Generate Proof.', 'warn');
    return;
  }

  const blob = new Blob([JSON.stringify({
    game: 'human-vs-bots',
    mode: 'turn-based-4x',
    walletless: state.walletless,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent.provider,
    difficulty: state.selectedDifficulty,
    proofs: state.proofs,
  }, null, 2)], { type: 'application/json' });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `human-vs-bots-proofs-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  log(`Exported ${state.proofs.length} proof snapshots`, 'ok');
});

ui.btnEnd.addEventListener('click', async () => {
  if (!state.inMatch || roundInFlight) return;
  const humanCities = citiesOf('human').length;
  const botCities = citiesOf('bot').length;
  const winner = humanCities !== botCities
    ? (humanCities > botCities ? 'human' : 'bot')
    : (state.humans.filter(u => u.alive).length >= state.bots.filter(u => u.alive).length ? 'human' : 'bot');
  buildProofSnapshot('end');
  const practice = state.walletless ? 'Practice match ended' : 'Match ended';
  finishMatch(`${practice} at turn ${state.turn}: ${sideLabel(winner)} ahead (${humanCities} vs ${botCities} cities)`, { winner, manual: true });
  if (state.walletless) {
    log(`Practice match ended (walletless): ${winner} ahead`, 'ok');
    return;
  }
  const tx = await StellarGameService.end_game({ winner, turn: state.turn });
  syncUi();
  log(`end_game sent: ${tx.txHash}`, 'ok');
});

ui.btnReset.addEventListener('click', () => {
  if (roundInFlight || startInFlight) return;
  resetArena();
});

function setDrawerOpen(open) {
  ui.panelDrawer.classList.toggle('open', open);
  ui.btnTogglePanel.textContent = open ? 'Close' : 'Menu';
  ui.btnTogglePanel.setAttribute('aria-expanded', String(open));
}

ui.btnTogglePanel.addEventListener('click', () => {
  setDrawerOpen(!ui.panelDrawer.classList.contains('open'));
});
ui.btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));

ui.btnZoomIn.addEventListener('click', () => setZoom(state.camera.zoom * 1.2));
ui.btnZoomOut.addEventListener('click', () => setZoom(state.camera.zoom / 1.2));
ui.btnFit.addEventListener('click', fitCamera);
ui.btnCenter.addEventListener('click', centerOnSelection);

// ---- Map view: 2D / 3D ---------------------------------------------------
// 2D starts at once (instant first paint); 3D is a dynamic import, so any
// failure (no WebGL 2, no import maps, a broken vendor file) leaves 2D
// running. Renderers own no game state: switching keeps the match, the
// selection and the camera focus.

const urlOptions = parseUrlOptions(location.search);
const store = safeStorage(() => globalThis.localStorage);
let webgl = { ok: false, caveat: false };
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

function setViewNote(text) {
  ui.viewNote.textContent = text || '';
  ui.viewNote.hidden = !text;
}

function updateViewControls() {
  const is3d = activeRenderer?.kind === '3d';
  ui.btnView2d.setAttribute('aria-pressed', String(!is3d));
  ui.btnView3d.setAttribute('aria-pressed', String(is3d));
  ui.btnView3d.disabled = !webgl.ok || contextLosses >= 2;
  ui.btnView3d.title = !webgl.ok
    ? '3D needs WebGL 2, which this browser does not provide'
    : contextLosses >= 2 ? '3D lost its graphics context twice; 2D for this session' : 'Show the 3D board (V)';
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
    getViewport: () => ({ ...viewport }),
    buildFrame,
    invalidate,
    onContextLost: handleContextLost,
    onSlow: handleSlow,
    quality: urlOptions.quality,
    perfWatchdog: urlOptions.perf !== 'off',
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

async function switchRenderer(next, { persist = false, reason = '' } = {}) {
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
      setViewNote('3D could not start; using 2D.');
      log('3D could not start; using 2D.', 'warn');
      if (activeRenderer !== renderer2d) activate(renderer2d);
    }
    return false;
  } finally {
    if (switchInFlight === attempt) switchInFlight = null;
  }
}

function handleContextLost() {
  contextLosses += 1;
  const message = '3D view lost its graphics context; switched to 2D.';
  console.warn(message);
  log(message, 'warn');
  switchRenderer('2d', { reason: message });
}

function handleSlow() {
  saveFallbackFlag(store, 'slow');
  const message = '3D was slow on this device; switched to 2D. You can switch back under Map view.';
  console.warn(message);
  log(message, 'warn');
  switchRenderer('2d', { reason: message });
}

ui.btnView2d.addEventListener('click', () => switchRenderer('2d', { persist: true }));
ui.btnView3d.addEventListener('click', () => switchRenderer('3d', { persist: true }));
ui.btnRotateLeft.addEventListener('click', () => rotateView(-ROTATE_STEP));
ui.btnRotateRight.addEventListener('click', () => rotateView(ROTATE_STEP));
ui.btnNorth.addEventListener('click', () => activeRenderer?.kind === '3d' && activeRenderer.camera.north());

// ---- Sound ---------------------------------------------------------------
// Nothing is created or fetched before the first gesture. Music (theme)
// starts then; the ambient loop runs during a match.

let audioSettings = loadAudioSettings(store);
const audio = createAudioEngine({ baseUrl: '../assets/audio/', settings: audioSettings });

gameEventListeners.push((type, payload) => {
  audio.handleEvent(type, payload, { mode: state.matchMode, aiPhase: state.phase !== 'player' });
});

// ---- Stellar Game Hub ----------------------------------------------------
// Inside the hub's launcher, finished matches are reported to its
// leaderboard (see hub-bridge.js). On its own domain this is a no-op.
connectHub({
  // ?fastsci=1 test matches never reach the hub leaderboard.
  onGameEvent: listener => gameEventListeners.push((type, payload) => {
    if (FAST_SCIENCE > 1 && type === 'match.finished') return;
    listener(type, payload);
  }),
  snapshot: () => ({
    mode: state.matchMode,
    turn: state.turn,
    difficulty: state.selectedDifficulty,
    humanCities: state.cities.filter(city => city.owner === 'human').length,
  }),
});

function updateSoundControls() {
  ui.btnMute.setAttribute('aria-pressed', String(audioSettings.muted));
  ui.btnMute.textContent = audioSettings.muted ? 'Unmute' : 'Mute';
  ui.btnQuickMute.setAttribute('aria-pressed', String(audioSettings.muted));
  ui.btnQuickMute.textContent = audioSettings.muted ? 'Sound off' : 'Sound on';
  const music = Math.round(audioSettings.music * 100);
  const sfx = Math.round(audioSettings.sfx * 100);
  if (Number(ui.musicVolume.value) !== music) ui.musicVolume.value = String(music);
  if (Number(ui.sfxVolume.value) !== sfx) ui.sfxVolume.value = String(sfx);
  ui.musicVolumeValue.textContent = `${music}%`;
  ui.sfxVolumeValue.textContent = `${sfx}%`;
}

function setAudioSettings(next) {
  audioSettings = normalizeAudioSettings(next);
  audio.setSettings(audioSettings);
  saveAudioSettings(store, audioSettings);
  updateSoundControls();
}

ui.btnMute.addEventListener('click', () => setAudioSettings({ ...audioSettings, muted: !audioSettings.muted }));
ui.btnQuickMute.addEventListener('click', () => setAudioSettings({ ...audioSettings, muted: !audioSettings.muted }));
ui.musicVolume.addEventListener('input', () => setAudioSettings({ ...audioSettings, music: Number(ui.musicVolume.value) / 100 }));
ui.sfxVolume.addEventListener('input', () => setAudioSettings({ ...audioSettings, sfx: Number(ui.sfxVolume.value) / 100 }));

const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchend'];
function unlockAudio(event) {
  if (event.type === 'keydown' && (event.ctrlKey || event.metaKey || event.altKey)) return;
  audio.unlock();
  // Some phones keep the context suspended after the first gesture; keep
  // listening and retry on every gesture until it actually runs.
  if (!audio.needsGesture) {
    for (const type of UNLOCK_EVENTS) document.removeEventListener(type, unlockAudio, true);
  }
}
for (const type of UNLOCK_EVENTS) document.addEventListener(type, unlockAudio, true);

// One click sound for menu, top bar and in-map buttons, except the ones
// that already have their own (data-sfx="none").
document.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button || button.disabled || button.dataset.sfx === 'none') return;
  if (!button.closest('.panel, .hud, .topbar')) return;
  emitGameEvent('ui.click');
});

// ---- Debug hooks -----------------------------------------------------------
// Read-only hook for browser tests (Playwright) and debugging.
globalThis.HumanVsBotsDebug = {
  getState: () => state,
  hexToPixel,
  hexToClient,
  getViewport: () => ({ ...viewport }),
  setZoom: zoom => setZoom(zoom),
  centerOnHex: (q, r) => activeRenderer?.camera.centerOnHex(q, r),
  fit: fitCamera,
  getRenderer: () => activeRenderer?.kind || null,
  setRenderer: mode => switchRenderer(mode, { persist: false }),
  isWebGL2: () => ({ ...webgl }),
  getFrameCount: () => scheduler.frameCount,
  getView3d: () => ({ ...state.view3d, yawDeg: state.view3d.yaw / DEG, pitchDeg: state.view3d.pitch / DEG }),
  rotate: deg => rotateView(deg * DEG),
  tilt: deg => tiltView(deg * DEG),
  setPitch: deg => tiltView(deg * DEG - state.view3d.pitch),
  loseContext: () => (activeRenderer?.kind === '3d' ? activeRenderer.loseContext() : false),
  getRendererInfo: () => (activeRenderer?.info ? activeRenderer.info() : { kind: activeRenderer?.kind || null }),
  getAudioLog: () => audio.getLog(),
  getAudioState: () => ({ unlocked: audio.unlocked, context: audio.hasContext, buffers: audio.loadedCount(), settings: audio.settings }),
  getEventLog: () => gameEventLog.map(entry => ({ ...entry })),
  pick: (clientX, clientY) => activeRenderer?.pickClient(clientX, clientY) || null,
  getFog: side => (state.fog?.[side] ? { visible: [...state.fog[side].visible], seen: [...state.fog[side].seen] } : null),
  getFrameSummary: () => {
    const frame = buildFrame();
    return {
      fogSignature: frame.fogSignature,
      units: frame.units.map(u => ({ id: u.id, kind: u.kind, q: u.q, r: u.r })),
      cities: frame.cities.map(c => ({ id: c.id, owner: c.owner, q: c.q, r: c.r })),
    };
  },
  stateHash: () => stateHash(state),
  getResearch: side => ({ ...state.research[side], researched: [...state.research[side].researched], era: eraIndex(state.research[side].researched) }),
  getStatusText: () => ({ human: ui.hudHuman.textContent, bot: ui.hudBot.textContent }),
  fastScience: FAST_SCIENCE,
};

// ---- Boot ----------------------------------------------------------------

renderer2d = createRenderer2D({
  canvas,
  hexSize: HEX_SIZE,
  getCamera: () => state.camera,
  setCamera,
  getCameraLimits: () => state.cameraLimits,
  getAssets: () => state.assets,
  mapBounds,
  invalidate,
});
activeRenderer = renderer2d;
renderer2d.mount();
gestures.setCapabilities({ rotate: false, tilt: false });

if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => measureViewport()).observe(arenaWrap);
}
window.addEventListener('resize', measureViewport);
measureViewport();
// ?seed=42&size=large prefill the setup card (handy for sharing a map).
{
  const params = new URLSearchParams(location.search);
  if (params.has('seed')) ui.seedInput.value = params.get('seed').slice(0, 24);
  if (params.has('size')) ui.mapSizeSelect.value = normalizeMapSize(params.get('size'));
}
resetArena();
updateSoundControls();

webgl = detectWebGL2();
const initialView = chooseInitialRenderer({
  urlView: urlOptions.view,
  stored: loadRenderer(store),
  fallbackFlag: loadFallbackFlag(store),
  webgl,
});
updateViewControls();
if (!webgl.ok) setViewNote('3D needs WebGL 2, which this browser does not provide; showing 2D.');
else if (initialView === '3d') switchRenderer('3d');

loadAssets()
  .then(() => {
    invalidate();
    log('Terrain, unit and structure sprites loaded.', 'ok');
  })
  .catch(() => log('Sprite loading failed, using fallback visuals.', 'warn'));

log('Ready: found cities, grow them, research four eras, and win by Conquest, Dominion or the Beacon.', 'ok');
if (FAST_SCIENCE > 1) log('Test mode: science x10 (fastsci). Matches are tagged and not reported to the hub.', 'warn');

import {
  createAIOpponentController,
  createLocalOpenAIProvider,
  createMcpProvider,
  createProxyProvider,
  getAntiFarmMetadata,
} from './ai-opponent.js';
import {
  advanceCity,
  bordersShare,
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
  nextCityName,
  productionOptionsFor,
  queueItem,
  releaseCityTerritory,
  removeQueueItem,
  transferCityTerritory,
  unitDisplayName,
  updateDominionStreaks,
} from './empire.js';
import { hexToPixelRaw } from './hex.js';
import {
  boundsOf,
  clampPan,
  fitToView,
  tapFriendlyFit,
} from './camera.js';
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

const UNIT_DEFS = {
  warrior: { hp: 95, atk: 16, sprite: 'Warrior.png', label: 'W' },
  car: { hp: 130, atk: 23, sprite: 'Tank.png', label: 'C' },
  robot: { hp: 120, atk: 20, sprite: 'Infantry.png', label: 'R' },
  settler: { hp: 40, atk: 0, sprite: 'Settler.png', label: 'S', canAttack: false },
};

// Difficulty scales the bot side's city production.
const DIFFICULTY_PROD = { easy: 0.85, normal: 1, hard: 1.15 };

const QUEUE_REASON_TEXT = {
  'settler-needs-pop-2': 'A Pioneer needs the city at pop 2 or more (it costs 1 pop).',
  'already-built': 'That building already stands in this city.',
  'already-queued': 'That building is already in the queue.',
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
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnZoomReset: document.getElementById('btnZoomReset'),
  btnFit: document.getElementById('btnFit'),
  btnCenter: document.getElementById('btnCenter'),
  actionBar: document.getElementById('actionBar'),
  btnBarFit: document.getElementById('btnBarFit'),
  btnBarFound: document.getElementById('btnBarFound'),
  btnBarEndTurn: document.getElementById('btnBarEndTurn'),
  citiesGroup: document.getElementById('citiesGroup'),
  setupGroup: document.getElementById('setupGroup'),
  idleCities: document.getElementById('idleCities'),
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
  citySelect: document.getElementById('citySelect'),
  cityInfo: document.getElementById('cityInfo'),
  queueList: document.getElementById('queueList'),
  btnFound: document.getElementById('btnFound'),
  aiSelect: document.getElementById('aiSelect'),
  aiProviderSelect: document.getElementById('aiProviderSelect'),
  aiEndpointInput: document.getElementById('aiEndpointInput'),
  aiModelInput: document.getElementById('aiModelInput'),
  aiConnectionState: document.getElementById('aiConnectionState'),
  btnTestAiProvider: document.getElementById('btnTestAiProvider'),
  modeSelect: document.getElementById('modeSelect'),
  llmHumanSelect: document.getElementById('llmHumanSelect'),
  difficultySelect: document.getElementById('difficultySelect'),
  produceSelect: document.getElementById('produceSelect'),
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
  btnEndTurn: document.getElementById('btnEndTurn'),
  btnProduce: document.getElementById('btnProduce'),
  btnConquer: document.getElementById('btnConquer'),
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
  humansByPos: {},
  botsByPos: {},
  humans: [],
  bots: [],
  cities: [],
  cityByPos: {},
  dominion: { human: 0, bot: 0 },
  proofs: [],
  nextId: 1,
  selectedUnitId: null,
  selectedCityId: null,
  captureMode: false,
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
    units: {
      warrior: null,
      car: null,
      robot: null,
      settler: null,
    },
    city: null,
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

function noise(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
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

// Fit frames the island (land hexes) rather than the whole ocean ring.
function landBounds() {
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  return boundsOf(land.length ? land : state.mapCells, HEX_SIZE);
}

function updateZoomLabel() {
  if (ui.btnZoomReset) ui.btnZoomReset.textContent = `${Math.round(state.camera.zoom * 100)}%`;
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

// The 2D fit, with the phone rule: on narrow screens hexes are at least
// 44 CSS px wide and the view centres on the human capital.
function computeFit() {
  const fit = fitToView(landBounds(), viewport, CAMERA_MARGIN_PX, state.cameraLimits);
  // Let the player zoom back out to the whole island on small screens.
  state.cameraLimits = { minZoom: Math.min(0.35, fit.zoom * 0.9), maxZoom: 2.5 };
  const capital = humanCapital();
  const camera = tapFriendlyFit(fit, viewport, {
    // 44 CSS px touch targets, plus a pixel of headroom for rounding.
    minHexCss: 45,
    hexWidthWorld: Math.sqrt(3) * HEX_SIZE,
    narrowMaxWidth: 700,
    focus: capital ? hexToPixel(capital.q, capital.r) : null,
    limits: state.cameraLimits,
  });
  return { camera, wide: camera === fit };
}

function fitCamera() {
  const { camera, wide } = computeFit();
  if (activeRenderer) activeRenderer.camera.fit(camera, { wide });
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

  const [warrior, car, robot, settler, city, crosshair] = await Promise.all([
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.warrior.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.car.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.robot.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.settler.sprite),
    loadImage(ASSET_BASE + 'City_center-Ancient_era.png'),
    loadImage(ASSET_BASE + 'Crosshair.png'),
    ...terrainPromises,
  ]);

  state.assets.units.warrior = warrior;
  state.assets.units.car = car;
  state.assets.units.robot = robot;
  state.assets.units.settler = settler;
  state.assets.city = city;
  state.assets.uiCrosshair = crosshair;
}

function log(text, cls = '') {
  const row = document.createElement('div');
  row.className = cls;
  row.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  ui.log.prepend(row);
  while (ui.log.children.length > 90) ui.log.lastChild.remove();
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

function buildMap() {
  state.mapCells = [];
  state.mapByKey = {};
  const rows = 13;
  const cols = 18;
  const centerQ = (cols - 1) / 2;
  const centerR = (rows - 1) / 2;
  const qRadius = 7.1;
  const rRadius = 5.4;

  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      // World position only; the camera decides what is on screen.
      const { x, y } = hexToPixel(q, r);

      const normQ = (q - centerQ) / qRadius;
      const normR = (r - centerR) / rRadius;
      const radial = Math.sqrt(normQ * normQ + normR * normR);
      const shorelineNoise = (noise(q * 0.83 + 10, r * 0.91 + 15) - 0.5) * 0.18;
      const islandShape = radial + shorelineNoise;
      const forceWaterRing = q <= 1 || q >= cols - 2 || r <= 0 || r >= rows - 1;

      let terrain;
      if (forceWaterRing || islandShape > 0.92) {
        terrain = 'water';
      } else {
        const n = noise(q + 31, r + 17);
        const elevation = 1 - islandShape;
        if (elevation > 0.44 && n > 0.82) terrain = 'hill';
        else if (n < 0.5) terrain = 'plains';
        else if (n < 0.82) terrain = 'forest';
        else terrain = 'desert';
      }

      // Land starts neutral: ownership now comes from city borders.
      const cell = { q, r, x, y, terrain, owner: 'neutral' };
      state.mapCells.push(cell);
      state.mapByKey[key(q, r)] = cell;
    }
  }
  state.mapVersion += 1;
}

function nearestPassable(q, r, minQ, maxQ) {
  const candidatesInBand = state.mapCells
    .filter(c => c.q >= minQ && c.q <= maxQ && c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  if (candidatesInBand[0]) return candidatesInBand[0];

  const fallback = state.mapCells
    .filter(c => c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  return fallback[0] || null;
}

// Capital site near the former HQ / tech-core anchor: plains within 2 hexes
// when there is one (so the capital can grow), otherwise the nearest land.
function pickCapitalSite(q, r, minQ, maxQ) {
  const land = state.mapCells
    .filter(c => c.q >= minQ && c.q <= maxQ && c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  const plains = land.find(c => c.terrain === 'plains' && hexDistance(q, r, c.q, c.r) <= 2);
  return plains || land[0] || nearestPassable(q, r, minQ, maxQ);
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
  });
  state.cities.push(city);
  state.cityByPos[key(q, r)] = city.id;
  claimCityTerritory(state.mapByKey, city);
  return city;
}

// Each side starts with a capital on the former HQ / tech-core site.
function placeCapitals() {
  state.cities = [];
  state.cityByPos = {};
  const humanSite = pickCapitalSite(2, 6, 0, 5);
  const botSite = pickCapitalSite(14, 6, 11, 17);
  if (!humanSite || !botSite) return false;
  addCity('human', humanSite.q, humanSite.r, { capital: true, foundedTurn: 0 });
  addCity('bot', botSite.q, botSite.r, { capital: true, foundedTurn: 0 });
  return true;
}

function initializeArenaWithRetries(maxAttempts = 8) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Ids restart with every arena (Reset Arena and New Game).
    state.nextId = 1;
    buildMap();
    if (!placeCapitals()) continue;
    addInitialUnits();
    return true;
  }
  return false;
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
  const mapCenterQ = 8.5;
  const mapCenterR = 6;
  const candidates = state.mapCells
    .filter(c => c.terrain !== 'water' && !isOccupied(c.q, c.r))
    .filter(c => hexDistance(city.q, city.r, c.q, c.r) === 2)
    .map(c => {
      const room = getNeighbors(c.q, c.r)
        .filter(n => isPassable(n.q, n.r))
        .filter(n => state.cities.every(other => hexDistance(other.q, other.r, n.q, n.r) >= 3))
        .length;
      return { c, room, centre: hexDistance(c.q, c.r, Math.round(mapCenterQ), mapCenterR) };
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
  const result = captureCity(city, unit.kind);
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
function chooseSettlerAction(unit, teamKind, legalActions) {
  const found = legalActions.find(action => action.type === 'found_city');
  if (found) return found;
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');
  if (!moves.length) return wait;

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? state.humans : state.bots).filter(u => u.alive && u.unitType !== 'settler');
  const ownCities = citiesOf(teamKind);

  const score = (q, r) => {
    const nearestCity = state.cities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const nearestOwn = ownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const threat = enemies.filter(enemy => hexDistance(enemy.q, enemy.r, q, r) <= 1).length;
    const legalSite = !foundCityBlocker(state.mapByKey, state.cities, q, r, teamKind);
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

function chooseHeuristicAction(unit, teamKind, legalActions) {
  if (unit.unitType === 'settler') return chooseSettlerAction(unit, teamKind, legalActions);

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? state.humans : state.bots).filter(u => u.alive);
  const enemyCities = citiesOf(enemyKind);
  if (!enemies.length && !enemyCities.length) return legalActions.find(action => action.type === 'wait') || null;

  const profile = teamKind === 'bot' ? getOpponentProfile() : (getHumanSideProfile() || getModelProfile('clawbot-v2'));
  const style = profile.style;

  const attackAction = legalActions.find(action => action.type === 'attack');
  if (attackAction) return attackAction;

  // Walking into an empty enemy city captures it.
  const captureMove = legalActions.find(action => action.type === 'move' && getCityAt(action.q, action.r)?.owner === enemyKind);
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

function createConfiguredAiProvider(unit, teamKind) {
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
    decideTurn: async ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions),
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

async function chooseAiAction(unit, teamKind) {
  const provider = createConfiguredAiProvider(unit, teamKind);
  const controller = createAIOpponentController({
    provider,
    fallbackDecider: ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions),
  });

  const decision = await controller.decideUnitAction({ gameState: state, unit, teamKind });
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

  // Dominion: 60% of land inside own city borders, held for 3 turns.
  const dominion = dominionWinner(state.dominion, DOMINION_HOLD_TURNS);
  if (dominion) {
    finishMatch(`${dominion === 'human' ? humanWinLabel : botWinLabel} by Dominion`, { winner: dominion });
    return true;
  }

  return false;
}

function updateProduceOptions() {
  const prev = ui.produceSelect.value;
  ui.produceSelect.innerHTML = '';
  for (const option of productionOptionsFor('human')) {
    const node = document.createElement('option');
    node.value = option.id;
    node.textContent = `${option.label} (${option.cost})`;
    ui.produceSelect.appendChild(node);
  }
  if ([...ui.produceSelect.options].some(option => option.value === prev)) ui.produceSelect.value = prev;
}

function getSelectedCity() {
  return state.selectedCityId ? getCityById(state.selectedCityId) : null;
}

function canManageCity(city) {
  return !!city && city.owner === 'human' && state.matchMode === 'human-vs-llm';
}

function addToQueue() {
  if (state.matchMode !== 'human-vs-llm') {
    log('City queues are run by the AI in LLM vs LLM mode', 'warn');
    return;
  }
  const city = getSelectedCity();
  if (!canManageCity(city)) {
    log('Select one of your cities first', 'warn');
    return;
  }
  const result = queueItem(city, ui.produceSelect.value);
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

// The empire-wide recommended build for a city (the bot build order).
function recommendedBuild(city, side) {
  const roster = side === 'human' ? state.humans : state.bots;
  const own = citiesOf(side);
  const queuedSettlers = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.unitType === 'settler').length, 0);
  const queuedMilitary = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.kind === 'unit' && item.unitType !== 'settler').length, 0);
  const settlersPending = roster.filter(u => u.alive && u.unitType === 'settler').length + queuedSettlers;
  const militaryCount = roster.filter(u => u.alive && u.unitType !== 'settler').length + queuedMilitary;
  return chooseAutoBuild({ side, city, cityCount: own.length, settlersPending, militaryCount });
}

function autoQueue(city, side) {
  const result = queueItem(city, recommendedBuild(city, side));
  if (result.ok) city.queue = result.city.queue;
}

// One-click suggestion for an idle human city: repeat the last finished
// item when it can be queued again, otherwise the recommended build.
function idleSuggestion(city) {
  const options = city.queue.options;
  if (city.lastBuiltId && canQueueItem(city, city.lastBuiltId).ok) {
    const option = options.find(candidate => candidate.id === city.lastBuiltId);
    if (option) return { itemId: option.id, label: option.label, why: 'repeat last' };
  }
  for (const itemId of [recommendedBuild(city, city.owner), 'warrior', 'robot']) {
    const option = options.find(candidate => candidate.id === itemId);
    if (option && canQueueItem(city, itemId).ok) return { itemId, label: option.label, why: 'recommended' };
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
  log(`Idle production: ${idle.map(city => city.name).join(', ')}. Use the suggestion in Cities or Add to Queue.`, 'warn');
}

function queueSuggestion(cityId) {
  const city = getCityById(cityId);
  if (!canManageCity(city) || !state.inMatch || state.phase !== 'player') return;
  const suggestion = idleSuggestion(city);
  if (!suggestion) return;
  const result = queueItem(city, suggestion.itemId);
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
    log(`${city.name}: ${item.label} is ready but every adjacent hex is blocked`, 'warn');
    return;
  }
  const unit = createUnit(city.owner, item.unitType);
  placeUnit(unit, spawn.q, spawn.r);
  (city.owner === 'human' ? state.humans : state.bots).push(unit);
  log(`${city.name} trained ${item.label}`, city.owner === 'human' ? 'ok' : 'warn');
  emitGameEvent('production.unit', { side: city.owner });
}

// City phase for one side: grow, run each production queue, spawn finished
// units, add finished buildings and refresh borders.
function runCityPhase(side) {
  const own = citiesOf(side);
  const autoBuild = side === 'bot' || state.matchMode === 'llm-vs-llm';
  const prodMultiplier = side === 'bot' ? (DIFFICULTY_PROD[state.selectedDifficulty] ?? 1) : 1;

  for (const city of own) {
    if (autoBuild && city.queue.items.length === 0) autoQueue(city, side);
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier });
    Object.assign(city, result.city);
    if (result.grew) {
      log(`${city.name} grew to pop ${city.pop}`, side === 'human' ? 'ok' : '');
      emitGameEvent('city.grew', { side });
    }
    claimCityTerritory(state.mapByKey, city);

    for (const item of result.completed) {
      city.lastBuiltId = item.id;
      if (item.kind === 'unit') spawnFromCity(city, item);
      else {
        log(`${city.name} built ${item.label}`, side === 'human' ? 'ok' : 'warn');
        emitGameEvent('production.building', { side });
      }
    }
    if (!autoBuild && result.blocked.length) {
      log(`${city.name}: ${unitDisplayName(side, 'settler')} ready, waiting for pop 2`, 'warn');
    }
  }
}

function selectCity(city) {
  state.selectedCityId = city ? city.id : null;
  if (city) log(`Selected ${city.name} (${sideLabel(city.owner)})`);
  syncUi();
  if (city) revealCityPanel();
}

// Clicking a city opens the Cities group and, on the two-column layout,
// scrolls the side panel just enough to show it.
function revealCityPanel() {
  if (!ui.citiesGroup) return;
  ui.citiesGroup.open = true;
  if (window.matchMedia('(min-width: 1101px)').matches) {
    ui.citiesGroup.scrollIntoView({ block: 'nearest' });
  }
}

function handlePlayerCellClick(cell) {
  const cityOnCell = getCityAt(cell.q, cell.r);
  if (!state.inMatch || state.phase !== 'player' || state.matchMode !== 'human-vs-llm') {
    // Outside the player's turn a click only inspects cities.
    if (cityOnCell) selectCity(cityOnCell);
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
    if (humanOnCell.acted) {
      log(`Human ${unitName(humanOnCell)} already acted`, 'warn');
      return;
    }
    state.humans.forEach(u => { u.selected = false; });
    humanOnCell.selected = true;
    state.selectedUnitId = humanOnCell.id;
    state.captureMode = false;
    if (cityOnCell) state.selectedCityId = cityOnCell.id;
    log(`Selected human ${unitName(humanOnCell)}`);
    emitGameEvent('unit.selected', { side: 'human' });
    syncUi();
    return;
  }

  const selected = getSelectedHuman();
  if (!selected || selected.acted) return;

  if (state.captureMode) {
    captureCell(selected, cell);
    checkVictory();
    syncUi();
    return;
  }

  const dist = hexDistance(selected.q, selected.r, cell.q, cell.r);
  if (dist !== 1) {
    log('Move/attack target must be adjacent', 'warn');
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
  foundCity(selected);
  checkVictory();
  syncUi();
}

function currentAntiFarm() {
  return getAntiFarmMetadata({
    matchMode: state.matchMode,
    aiControlsHumanSide: state.matchMode === 'llm-vs-llm',
    opponentProvider: state.aiOpponent.provider,
    walletless: state.walletless,
  });
}

function totalPop(side) {
  return citiesOf(side).reduce((sum, city) => sum + city.pop, 0);
}

function buildProofSnapshot(tag = 'turn') {
  const antiFarm = currentAntiFarm();
  const payload = {
    tag,
    turn: state.turn,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent.provider,
    difficulty: state.selectedDifficulty,
    walletless: state.walletless,
    antiFarm,
    humansAlive: state.humans.filter(u => u.alive).length,
    botsAlive: state.bots.filter(u => u.alive).length,
    humanTerritory: countTerritory('human'),
    botTerritory: countTerritory('bot'),
    humanCities: citiesOf('human').length,
    botCities: citiesOf('bot').length,
    humanPop: totalPop('human'),
    botPop: totalPop('bot'),
    timestamp: new Date().toISOString(),
    proofInputHash: btoa(`${state.turn}|${countTerritory('human')}|${countTerritory('bot')}|${state.selectedAI}`),
  };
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
  const units = [];
  for (const unit of [...state.humans, ...state.bots]) {
    if (!unit.alive) continue;
    units.push({
      id: unit.id,
      q: unit.q,
      r: unit.r,
      kind: unit.kind,
      unitType: unit.unitType,
      modelId: modelIdFor(unit),
      label: unitName(unit),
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
    cities: state.cities.map(city => ({
      id: city.id,
      q: city.q,
      r: city.r,
      owner: city.owner,
      name: city.name,
      capital: !!city.capital,
      pop: city.pop,
      idle: isIdleHumanCity(city),
      selected: state.selectedCityId === city.id,
    })),
    units,
    highlights: computeHighlights(),
    phase: state.phase,
    inMatch: state.inMatch,
  };
}

function syncUi() {
  const humansAlive = state.humans.filter(u => u.alive).length;
  const botsAlive = state.bots.filter(u => u.alive).length;

  ui.humansCount.textContent = String(humansAlive);
  ui.botsCount.textContent = String(botsAlive);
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
  ui.humanTerritory.textContent = String(countTerritory('human'));
  ui.botTerritory.textContent = String(countTerritory('bot'));
  ui.humanCities.textContent = String(citiesOf('human').length);
  ui.botCities.textContent = String(citiesOf('bot').length);
  const shares = borderShares();
  ui.humanDominion.textContent = `${Math.round(shares.human * 100)}% (${state.dominion.human}/${DOMINION_HOLD_TURNS})`;
  ui.botDominion.textContent = `${Math.round(shares.bot * 100)}% (${state.dominion.bot}/${DOMINION_HOLD_TURNS})`;
  ui.walletHint.textContent = state.connected
    ? 'Wallet connected: matches are recorded on the hub contract.'
    : 'No wallet: Start plays a practice match (walletless, not reward-eligible).';

  const selected = getSelectedHuman();
  const manualHuman = state.matchMode === 'human-vs-llm';
  const canPlayTurn = state.inMatch && state.phase === 'player' && manualHuman;
  const canAdvance = state.inMatch && !roundInFlight && (manualHuman ? state.phase === 'player' : true);
  const selectedCity = getSelectedCity();

  ui.btnEndTurn.disabled = !canAdvance;
  ui.btnProof.disabled = !state.inMatch;
  ui.btnEnd.disabled = !state.inMatch || roundInFlight;
  ui.btnStart.disabled = state.inMatch || roundInFlight;
  // The wallet hint right below says whether Start is a practice match.
  ui.btnStart.textContent = state.matchOver ? 'New Game' : 'Start Game';
  ui.btnProduce.disabled = !canPlayTurn || !canManageCity(selectedCity);
  ui.btnConquer.disabled = !canPlayTurn || !selected || selected.acted || selected.unitType === 'settler';
  ui.btnFound.disabled = !canPlayTurn || !selected || selected.acted || selected.unitType !== 'settler'
    || !!foundCityBlocker(state.mapByKey, state.cities, selected.q, selected.r, 'human');
  renderCityPanel(canPlayTurn);
  renderIdleCities(canPlayTurn);
  ui.btnEndTurn.textContent = manualHuman ? 'End Turn' : 'Run LLM Round';

  // Phone action bar mirrors the main controls.
  ui.btnBarEndTurn.textContent = state.inMatch ? ui.btnEndTurn.textContent : (state.matchOver ? 'New Game' : 'Start');
  ui.btnBarEndTurn.disabled = state.inMatch ? !canAdvance : (roundInFlight || startInFlight);
  ui.btnBarEndTurn.classList.toggle('active-turn', canAdvance);
  ui.btnBarFound.disabled = ui.btnFound.disabled;
  ui.llmHumanSelect.disabled = state.matchMode !== 'llm-vs-llm' || state.inMatch;
  ui.modeSelect.disabled = state.inMatch;
  ui.aiSelect.disabled = state.inMatch;
  ui.aiProviderSelect.disabled = state.inMatch;
  ui.aiEndpointInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic' || state.aiOpponent.provider === 'mcp';
  ui.aiModelInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic';
  ui.btnTestAiProvider.disabled = state.inMatch;

  ui.btnEndTurn.classList.toggle('active-turn', canAdvance);
  ui.btnConquer.classList.toggle('active-turn', state.captureMode);
  // No reset while a round or a start is running (the click guard stays).
  ui.btnReset.disabled = roundInFlight || startInFlight;
  updateViewControls();
  invalidate();
}

let citySelectSignature = '';

function renderCityPanel(canPlayTurn) {
  // City picker: rebuilt only when the city list changes, so an open
  // dropdown is not reset on every refresh.
  const ordered = [...citiesOf('human'), ...citiesOf('bot')];
  const signature = ordered.map(city => `${city.id}:${city.owner}:${city.name}`).join('|');
  if (signature !== citySelectSignature) {
    citySelectSignature = signature;
    ui.citySelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = ordered.length ? 'Choose a city' : 'No cities';
    ui.citySelect.appendChild(placeholder);
    for (const city of ordered) {
      const node = document.createElement('option');
      node.value = String(city.id);
      ui.citySelect.appendChild(node);
    }
  }
  // Option labels refresh every sync so the idle marker stays current.
  for (const node of ui.citySelect.options) {
    if (!node.value) continue;
    const c = getCityById(Number(node.value));
    if (!c) continue;
    const text = `${c.name} (${sideLabel(c.owner)})${isIdleHumanCity(c) ? ' - IDLE' : ''}`;
    if (node.textContent !== text) node.textContent = text;
  }
  const city = getSelectedCity();
  ui.citySelect.value = city ? String(city.id) : '';

  ui.cityInfo.innerHTML = '';
  ui.queueList.innerHTML = '';
  if (!city) {
    ui.cityInfo.textContent = 'Click a city on the map or pick one above.';
    return;
  }

  const ownCities = citiesOf(city.owner).length;
  const economy = cityEconomy(city, state.mapByKey, ownCities);
  const rows = [
    ['Owner', sideLabel(city.owner) + (city.capital ? ', capital' : '')],
    ['Pop', String(city.pop)],
    ['Food', `${city.food}/${economy.foodRequired} (+${economy.totalYields.food})`],
    ['Prod', `+${economy.totalYields.prod} per turn`],
    ['Sci', `+${economy.totalYields.sci} per turn`],
    ['Buildings', city.buildings.length
      ? city.buildings.map(id => productionOptionsFor(city.owner).find(option => option.id === id)?.label || id).join(', ')
      : 'none'],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement('div');
    if (label === 'Owner' || label === 'Buildings') row.className = 'wide';
    const name = document.createElement('span');
    name.textContent = label;
    const val = document.createElement('strong');
    val.textContent = value;
    row.append(name, val);
    ui.cityInfo.appendChild(row);
  }

  const manageable = canManageCity(city) && canPlayTurn;
  if (!city.queue.items.length) {
    const empty = document.createElement('li');
    empty.className = 'queue-empty';
    if (isIdleHumanCity(city)) {
      // The one-click suggestion lives in the idle notice above.
      empty.classList.add('is-idle');
      empty.textContent = 'IDLE: queue empty, nothing is being built.';
    } else {
      empty.textContent = 'Queue empty.';
    }
    ui.queueList.appendChild(empty);
  }
  city.queue.items.forEach((item, index) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    const progress = index === 0 ? `${Math.min(city.queue.progress, item.cost)}/${item.cost}` : `0/${item.cost}`;
    text.textContent = `${item.label} ${progress}`;
    li.appendChild(text);
    if (manageable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'queue-remove';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${item.label} from the queue`);
      remove.addEventListener('click', () => removeFromQueue(index));
      li.appendChild(remove);
    }
    ui.queueList.appendChild(li);
  });

  if (manageable) {
    const check = canQueueItem(city, ui.produceSelect.value);
    ui.btnProduce.title = check.ok ? '' : (QUEUE_REASON_TEXT[check.reason] || '');
  }
}

// Persistent idle notice at the top of the Cities panel: one row per idle
// human city, with its one-click suggestion. The player decides; nothing
// is queued automatically for the human side.
let idleSignature = '';

function renderIdleCities(canPlayTurn) {
  const idle = idleHumanCities();
  const rows = idle.map(city => ({ city, suggestion: idleSuggestion(city) }));
  const signature = `${canPlayTurn}|${state.selectedCityId}|` + rows
    .map(({ city, suggestion }) => `${city.id}:${city.name}:${suggestion?.itemId}:${suggestion?.why}`)
    .join('|');
  if (signature === idleSignature) return;
  idleSignature = signature;
  ui.idleCities.innerHTML = '';
  ui.idleCities.hidden = rows.length === 0;
  if (!rows.length) return;

  const title = document.createElement('div');
  title.className = 'idle-title';
  title.textContent = rows.length === 1 ? '1 idle city' : `${rows.length} idle cities`;
  ui.idleCities.appendChild(title);
  for (const { city, suggestion } of rows) {
    const row = document.createElement('div');
    row.className = 'idle-row';
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'idle-city';
    name.textContent = city.name;
    name.setAttribute('aria-label', `Select idle city ${city.name}`);
    name.addEventListener('click', () => selectCity(city));
    row.appendChild(name);
    if (suggestion) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggest-btn';
      btn.textContent = `Queue ${suggestion.label}`;
      btn.title = suggestion.why === 'repeat last' ? 'Repeat the last item this city finished' : 'The empire recommended build';
      btn.setAttribute('aria-label', `${city.name}: queue ${suggestion.label} (${suggestion.why})`);
      btn.disabled = !canPlayTurn;
      btn.addEventListener('click', () => queueSuggestion(city.id));
      row.appendChild(btn);
    }
    ui.idleCities.appendChild(row);
  }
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
  const ok = initializeArenaWithRetries();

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
  state.selectedCityId = citiesOf('human')[0]?.id ?? null;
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

  updateProduceOptions();
  fitCamera();
  syncUi();
  emitGameEvent('match.reset');
  if (ok && !quiet) log(`Arena reset: each side has a capital, a ${unitDisplayName('human', 'settler')} or ${unitDisplayName('bot', 'settler')}, and a small army.`, 'warn');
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
      if (!ui.btnEndTurn.disabled) endPlayerTurn();
      return;
    case 'Escape':
      deselectAll();
      return;
    case 'b':
    case 'B':
      if (!ui.btnFound.disabled) foundCityWithSelected();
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

ui.citySelect.addEventListener('change', () => {
  const city = getCityById(Number(ui.citySelect.value));
  selectCity(city);
});

ui.produceSelect.addEventListener('change', () => syncUi());

ui.btnFound.addEventListener('click', foundCityWithSelected);

ui.btnConnect.addEventListener('click', async () => {
  const acc = await StellarGameService.connectWallet();
  state.connected = true;
  syncUi();
  log(`Wallet connected: ${acc.address}`, 'ok');
});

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
        contract: 'CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG',
      });
      startNote = `start_game sent: ${tx.txHash} | ${matchup}`;
    }

    state.inMatch = true;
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
    logIdleCities();
    emitGameEvent('match.started');
  } finally {
    startInFlight = false;
    syncUi();
  }
}

ui.btnStart.addEventListener('click', startGame);

ui.btnEndTurn.addEventListener('click', endPlayerTurn);

// Phone action bar: the same actions as the panel buttons.
ui.btnBarEndTurn.addEventListener('click', () => {
  if (state.inMatch) endPlayerTurn();
  else startGame();
});
ui.btnBarFound.addEventListener('click', foundCityWithSelected);
ui.btnBarFit.addEventListener('click', fitCamera);

ui.btnProduce.addEventListener('click', addToQueue);

ui.btnConquer.addEventListener('click', () => {
  const selected = getSelectedHuman();
  if (!selected || selected.acted) {
    log('Select a human unit with available action first', 'warn');
    return;
  }
  state.captureMode = !state.captureMode;
  log(state.captureMode
    ? 'Conquer mode active: click adjacent tile to conquer'
    : 'Conquer mode cancelled');
  syncUi();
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

ui.btnZoomIn.addEventListener('click', () => setZoom(state.camera.zoom * 1.2));
ui.btnZoomOut.addEventListener('click', () => setZoom(state.camera.zoom / 1.2));
ui.btnZoomReset.addEventListener('click', () => setZoom(1));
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

function updateSoundControls() {
  ui.btnMute.setAttribute('aria-pressed', String(audioSettings.muted));
  ui.btnMute.textContent = audioSettings.muted ? 'Unmute' : 'Mute';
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
ui.musicVolume.addEventListener('input', () => setAudioSettings({ ...audioSettings, music: Number(ui.musicVolume.value) / 100 }));
ui.sfxVolume.addEventListener('input', () => setAudioSettings({ ...audioSettings, sfx: Number(ui.sfxVolume.value) / 100 }));

const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchend'];
function unlockAudio(event) {
  if (event.type === 'keydown' && (event.ctrlKey || event.metaKey || event.altKey)) return;
  for (const type of UNLOCK_EVENTS) document.removeEventListener(type, unlockAudio, true);
  audio.unlock();
}
for (const type of UNLOCK_EVENTS) document.addEventListener(type, unlockAudio, true);

// One click sound for panel and action-bar buttons, except the ones that
// already have their own (data-sfx="none").
document.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button || button.disabled || button.dataset.sfx === 'none') return;
  if (!button.closest('.panel, .action-bar')) return;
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

log('Ready: found cities, grow them, queue units and buildings, and take every rival city.', 'ok');

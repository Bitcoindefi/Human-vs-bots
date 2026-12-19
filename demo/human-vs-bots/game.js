import {
  createAIOpponentController,
  createLocalOpenAIProvider,
  createMcpProvider,
  createProxyProvider,
  createTurnBudget,
  DEFAULT_BUDGET,
  getAntiFarmMetadata,
} from './ai-opponent.js';
import { connectHub } from './hub-bridge.js';
import {
  advanceBeacons,
  advanceCity,
  BEACON_TURNS,
  beaconTaken,
  bordersShare,
  canQueueItem,
  cityEconomy,
  claimCityTerritory,
  conquerTileBlocker,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  foundCityBlocker,
  isCivilian,
  itemLabel,
  productionOptionsFor,
  queueItem,
  refreshQueueOptions,
  removeQueueItem,
  startBeacon,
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
import {
  addCity as addRulesCity,
  applyAction,
  BARBARIAN,
  CAMP_ATTACK,
  CAMP_REWARD,
  combatPreview,
  getLegalCityActions,
  healUnits,
  getLegalResearchActions,
  improveBlocker,
  legalActionsFor,
  movePoints,
  movesLeftOf,
  reachable,
  refreshMoves,
  THIRDS,
} from './rules.js';
import {
  chooseCityBuild,
  chooseHeuristicAction as chooseHeuristicOrders,
  nearestUnseenHex,
  orderUnitsForAi,
  produceActionFor,
  researchActionFor,
} from './ai-heuristic.js';
import { createSeededRng } from './rng.js';
import { generate as generateMap, MAP_SIZES, normalizeMapSize, normalizeSeed } from './mapgen.js';
import { computeVisible, fogSignature, fogView, mergeSeen, rememberCamps, rememberWorks } from './fog.js';
import { IMPROVEMENT_IDS, IMPROVEMENTS, isWorking, resourceYieldText, tickWork, workCode, yieldText } from './terrain-work.js';
import { placeResourcesHex, rebuildBarbarianIndex, runBarbarianPhase } from './barbarians.js';
import { RESOURCE_DEFS } from '../civ-lite/resource-model.js';
import { buildProofSnapshot as buildProofPayload, RULES_VERSION, stateHash } from './proof.js';
import {
  evaluateVictory,
  goalsModel,
  outcomeHeadline,
  playerResult,
  REASON_LABELS,
  scoreBoard,
  scoreLeader,
  timelineFrom,
  turnLimitFor,
  turnsLeft,
  VICTORY_IDS,
  victoryToggles,
} from './victory.js';
import { buildBriefing, newlySighted } from './briefing.js';
import { createUxState, describeOutcome, startGame as uxStartGame, updateOutcome } from '../civ-lite/ux-model.js';
import {
  boundsOf,
  clampPan,
  fitToView,
  panBy,
  tapFriendlyFit,
} from './camera.js';
import {
  nextIdleUnit,
  payoffText,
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
import { animates, createPacer, pathBetween, resolveMotion, toggleFast } from './motion.js';
import { createChronicle, kindForEvent, matchesFilter, normalizeFilter, toastWorthy } from './chronicle.js';
import {
  chooseInitialRenderer,
  loadAudioSettings,
  loadFallbackFlag,
  loadRenderer,
  motionFromUrl,
  parseUrlOptions,
  SETTINGS_KEYS,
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
  worker: { hp: 40, atk: 0, sprite: 'Worker.png', label: 'K', canAttack: false, tier: 1 },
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

// Difficulty (M7) is a disclosed handicap on the bot side's city production
// and science, shown in the HUD and written into every proof. Unit stats are
// the same for both sides and for every model.
const DIFFICULTY_HANDICAP = { easy: 0.85, normal: 1, hard: 1.15 };

function handicapFor(side) {
  if (side !== 'bot') return 1;
  return DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
}

function handicapRecord() {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  return { side: 'bot', difficulty: state.selectedDifficulty, multiplier };
}

// "Bots +15% production and science" (null on normal: no handicap).
function handicapText({ short = false } = {}) {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  if (multiplier === 1) return null;
  const pct = Math.round((multiplier - 1) * 100);
  const signed = `${pct > 0 ? '+' : ''}${pct}%`;
  return short ? `${shortSideLabel('bot')} ${signed}` : `${sideLabel('bot')} ${signed} production and science`;
}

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

// Why a worker cannot build here (terrain-work.improvementBlocker reasons).
function improveReasonText(id, reason) {
  const label = IMPROVEMENTS[id]?.label || 'That';
  switch (reason) {
    case 'wrong-terrain':
      if (id === 'farm') return 'Farms need plains or desert.';
      if (id === 'mine') return 'Mines need a hill.';
      return 'Roads cannot go here.';
    case 'already-built': return `This hex already has a ${label.toLowerCase()}.`;
    case 'city-tile': return 'A city already works as a road.';
    case 'water': return 'Nothing can be built on water.';
    case 'enemy-territory': return 'Not inside rival borders.';
    case 'needs-tech': return `${label}s need ${IMPROVEMENTS[id]?.tech === 'smeltery' ? 'Smeltery' : 'more research'}.`;
    case 'not-a-worker': return 'Only Workers build.';
    default: return `Cannot build a ${label.toLowerCase()} here.`;
  }
}

const CONQUER_REASON_TEXT = {
  water: 'Cannot conquer a water tile.',
  'already-owned': 'That tile is already yours.',
  'city-borders': 'Tiles inside city borders change hands only by capturing the city.',
  'off-map': 'That tile is off the map.',
};

// The rival names in the setup card. Since M7 a model name changes no unit
// stat (fair comparisons between models); style only flavours the free
// heuristic that stands in for a model when no provider is configured.
const LLM_MODELS = {
  'claude-3-5-sonnet': { name: 'Claude 3.5 Sonnet', style: 'balanced' },
  'claude-3-opus': { name: 'Claude 3 Opus', style: 'aggressive' },
  'clawbot-v2': { name: 'Clawbot v2', style: 'swarm' },
  'gpt-4o': { name: 'OpenAI GPT-4o', style: 'balanced' },
  'gpt-4.1-mini': { name: 'OpenAI GPT-4.1 mini', style: 'defensive' },
  'o1-mini': { name: 'OpenAI o1-mini', style: 'aggressive' },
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
  hudHandicap: document.getElementById('hudHandicap'),
  aiFeed: document.getElementById('aiFeed'),
  aiFeedTitle: document.getElementById('aiFeedTitle'),
  aiFeedLatest: document.getElementById('aiFeedLatest'),
  aiFeedCount: document.getElementById('aiFeedCount'),
  aiFeedTabs: document.getElementById('aiFeedTabs'),
  aiFeedList: document.getElementById('aiFeedList'),
  aiFeedPanel: document.getElementById('aiFeedPanel'),
  aiFeedNow: document.getElementById('aiFeedNow'),
  aiFeedClose: document.getElementById('aiFeedClose'),
  aiFeedFog: document.getElementById('aiFeedFog'),
  aiThinking: document.getElementById('aiThinking'),
  aiThinkingText: document.getElementById('aiThinkingText'),
  aiBudgetCalls: document.getElementById('aiBudgetCalls'),
  aiBudgetSeconds: document.getElementById('aiBudgetSeconds'),
  aiBudgetLast: document.getElementById('aiBudgetLast'),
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
  logFilters: document.getElementById('logFilters'),
  btnMotion: document.getElementById('btnMotion'),
  motionSelect: document.getElementById('motionSelect'),
  turnBanner: document.getElementById('turnBanner'),
  btnConnect: document.getElementById('btnConnect'),
  btnStart: document.getElementById('btnStart'),
  btnProof: document.getElementById('btnProof'),
  btnExportProofs: document.getElementById('btnExportProofs'),
  btnEnd: document.getElementById('btnEnd'),
  btnReset: document.getElementById('btnReset'),
  // M9: goals strip, turn briefing, end screen and setup toggles.
  goalsStack: document.getElementById('goalsStack'),
  goalsStrip: document.getElementById('goalsStrip'),
  goalsDetail: document.getElementById('goalsDetail'),
  briefing: document.getElementById('briefing'),
  briefingTitle: document.getElementById('briefingTitle'),
  briefingList: document.getElementById('briefingList'),
  btnBriefingClose: document.getElementById('btnBriefingClose'),
  btnBriefingPeek: document.getElementById('btnBriefingPeek'),
  focusPing: document.getElementById('focusPing'),
  endCard: document.getElementById('endCard'),
  endKicker: document.getElementById('endKicker'),
  endReason: document.getElementById('endReason'),
  endScores: document.getElementById('endScores'),
  endTimeline: document.getElementById('endTimeline'),
  endMarks: document.getElementById('endMarks'),
  btnEndAgain: document.getElementById('btnEndAgain'),
  btnEndExport: document.getElementById('btnEndExport'),
  btnEndMap: document.getElementById('btnEndMap'),
  victoryToggles: document.getElementById('victoryToggles'),
  setupLimit: document.getElementById('setupLimit'),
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
  // M7: the provider budget per side per turn (AI panel), provider usage per
  // side for the proofs, the disclosed difficulty handicap, and the bot's
  // fractional science carried between turns.
  aiBudget: { maxCalls: 12, maxMs: 20000 },
  aiStats: { human: null, bot: null },
  handicap: null,
  scienceCarry: { human: 0, bot: 0 },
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
  // M8: raiders and their camps (barbarians.js), by hex too.
  barbarians: [],
  barbariansByPos: {},
  camps: [],
  campsByPos: {},
  barbarianInfo: { planted: false },
  dominion: { human: 0, bot: 0 },
  // Research per side (tech-tree.js), extra sight from research, the
  // transmitting Beacons, and the Science winner once a countdown ends.
  research: { human: createResearchState(), bot: createResearchState() },
  sightBonus: { human: 0, bot: 0 },
  beacons: { human: null, bot: null },
  scienceWinner: null,
  testFlags: FAST_SCIENCE > 1 ? ['fastsci'] : [],
  // M9: the turn limit and victory toggles of the match, the score board at
  // the last closed turn, the result once it is over, and the briefing.
  turnLimit: null,
  victories: null,
  score: null,
  victory: null,
  briefing: [],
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

// Seeded per arena from the map seed (initializeArena).
let matchRng = Math.random;
// Last measured height of the status line (syncUi sets --status-real-h),
// and of everything stacked under it at the top (--status-h).
let lastStatusH = 0;
let lastTopH = 0;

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
  return getModelProfile(modelId).name;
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
  return !!state.humansByPos[pos] || !!state.botsByPos[pos] || state.barbariansByPos?.[pos] != null || state.campsByPos?.[pos] != null;
}

function getCellUnit(q, r, kind) {
  const id = kind === 'human' ? state.humansByPos[key(q, r)] : state.botsByPos[key(q, r)];
  return id ? getUnitById(id) : null;
}

// M8: a raider or a camp on a hex (a guarded camp answers with its raider).
function getRaiderAt(q, r) {
  const id = state.barbariansByPos?.[key(q, r)];
  return id != null ? state.barbarians.find(u => u.id === id && u.alive) || null : null;
}

function getCampAt(q, r) {
  const id = state.campsByPos?.[key(q, r)];
  return id != null ? state.camps.find(c => c.id === id) || null : null;
}

// A camp in the shape a fight reads (rules.combatPreview takes it as is).
function campCombatant(camp) {
  return camp ? { id: camp.id, kind: BARBARIAN, unitType: 'camp', q: camp.q, r: camp.r, hp: camp.hp, hpMax: camp.hpMax, atk: CAMP_ATTACK, alive: true } : null;
}

function barbarianTargetAt(q, r) {
  return getRaiderAt(q, r) || campCombatant(getCampAt(q, r));
}

// Any unit, raider or camp by id (a cleared camp is gone: null).
function combatantById(id) {
  return getUnitById(id) || campCombatant(state.camps.find(c => c.id === id));
}

// "HUMAN Warrior", "Raider", "a raider camp".
function combatantName(unit) {
  if (!unit || unit.unitType === 'camp') return 'a raider camp';
  if (unit.kind === BARBARIAN) return 'Raider';
  return `${kindLabel(unit.kind)} ${unitName(unit)}`;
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
  const [cityEras, crosshair, fort] = await Promise.all([
    Promise.all(CITY_ERA_FILES.map(file => loadImage(ASSET_BASE + file))),
    loadImage(ASSET_BASE + 'Crosshair.png'),
    // M8: raider camps (Unciv's fort, MPL-2.0 like the other sprites).
    loadImage(ASSET_BASE + 'Fort.png'),
    ...unitPromises,
    ...terrainPromises,
  ]);

  state.assets.fort = fort;
  state.assets.cityEras = cityEras;
  state.assets.city = cityEras[0];
  state.assets.uiCrosshair = crosshair;
}

// The event log is a chronicle (chronicle.js): entries grouped by turn,
// newest first, each with a kind (move, combat, city, research, beacon,
// turn, system) and a side, filtered by the chips above it.
const chronicle = createChronicle({ limit: 160 });
let logFilter = 'all';

function logRow(entry) {
  const row = document.createElement('div');
  row.className = `log-row ${entry.tone || ''}`.trim();
  row.dataset.kind = entry.kind;
  if (entry.side) row.dataset.side = entry.side;
  const icon = document.createElement('span');
  icon.className = 'log-icon';
  icon.setAttribute('aria-hidden', 'true');
  const text = document.createElement('span');
  text.className = 'log-text';
  text.textContent = entry.text;
  row.append(icon, text);
  return row;
}

function logGroup(turn) {
  const group = document.createElement('section');
  group.className = 'log-turn';
  group.dataset.turn = String(turn);
  const head = document.createElement('h4');
  head.textContent = turn > 0 ? `Turn ${turn}` : 'Before the match';
  const rows = document.createElement('div');
  rows.className = 'log-rows';
  group.append(head, rows);
  return group;
}

function renderLog() {
  if (!ui.log) return;
  ui.log.replaceChildren(...chronicle.groups(logFilter).map(({ turn, entries }) => {
    const group = logGroup(turn);
    group.lastChild.append(...entries.map(logRow));
    return group;
  }));
  ui.log.dataset.empty = ui.log.children.length ? 'false' : 'true';
}

function log(text, cls = '', { toast: showToast = !!cls, kind = 'system', side = null } = {}) {
  const entry = chronicle.add({ text, kind, side, turn: state.inMatch || state.matchOver ? state.turn : 0, tone: cls });
  if (ui.log && matchesFilter(entry, logFilter)) {
    let group = ui.log.firstElementChild;
    if (!group || group.dataset.turn !== String(entry.turn)) {
      group = logGroup(entry.turn);
      ui.log.prepend(group);
    }
    group.lastChild.prepend(logRow(entry));
    // Keep the DOM to the chronicle's length.
    let rows = ui.log.querySelectorAll('.log-row').length;
    while (rows > chronicle.size && ui.log.lastElementChild) {
      const last = ui.log.lastElementChild;
      last.lastChild.lastElementChild?.remove();
      if (!last.lastChild.children.length) last.remove();
      rows -= 1;
    }
    ui.log.dataset.empty = 'false';
  }
  // During an opponent turn only the notable events float up, compact.
  const busy = state.phase === 'bot' || state.phase === 'simulation';
  if (showToast && (!busy || toastWorthy(entry))) toast(text, cls, { compact: busy, kind: entry.kind, side: entry.side });
}

function setLogFilter(filter) {
  logFilter = normalizeFilter(filter);
  if (ui.logFilters) {
    for (const chip of ui.logFilters.querySelectorAll('[data-filter]')) chip.setAttribute('aria-pressed', String(chip.dataset.filter === logFilter));
  }
  renderLog();
}

// The last few notable events float over the map for a few seconds; the
// full list stays in the Event log of the menu.
// Desktop shows two messages at most. A phone shows one compact message at a
// time: the newest goes up at once and the one it replaces waits in a short
// queue (stale ones are dropped; the event log keeps everything). A tap
// dismisses a message.
const TOAST_LIMIT = 2;
const TOAST_MS = 4200;
const PHONE_TOAST_MS = 3000;
const PHONE_TOAST_QUEUE = 2;
const PHONE_TOAST_STALE_MS = 9000;
const phoneToastQuery = '(max-width: 760px), (max-height: 540px)';
const toastQueue = [];

function phoneToasts() {
  try { return window.matchMedia(phoneToastQuery).matches; } catch { return false; }
}

function dismissToast(el) {
  if (!el || el.dataset.gone) return;
  el.dataset.gone = '1';
  clearTimeout(el._toastTimer);
  el.classList.add('out');
  setTimeout(() => {
    el.remove();
    showQueuedToast();
  }, 300);
}

function showQueuedToast() {
  if (!ui.toasts || !phoneToasts()) return;
  if ([...ui.toasts.children].some(c => !c.dataset.gone)) return;
  const fresh = performance.now() - PHONE_TOAST_STALE_MS;
  while (toastQueue.length && toastQueue[0].at < fresh) toastQueue.shift();
  const next = toastQueue.shift();
  if (next) mountToast(next);
}

function mountToast(item) {
  const el = document.createElement('div');
  el.className = `toast ${item.cls}${item.compact ? ' compact' : ''}`.trim();
  if (item.kind) el.dataset.kind = item.kind;
  if (item.side) el.dataset.side = item.side;
  // The text sits in its own box so a clamp cuts between lines, not in the padding.
  const body = document.createElement('span');
  body.className = 'toast-text';
  body.textContent = item.text;
  el.appendChild(body);
  el.title = item.text;
  el.addEventListener('click', () => dismissToast(el));
  ui.toasts.appendChild(el);
  el._toastTimer = setTimeout(() => dismissToast(el), phoneToasts() ? PHONE_TOAST_MS : TOAST_MS);
  return el;
}

function toast(text, cls = '', { compact = false, kind = '', side = null } = {}) {
  if (!ui.toasts) return;
  const item = { text, cls, compact, kind, side, at: performance.now() };
  if (phoneToasts()) {
    // The one on screen steps aside (back into the queue) for the newest.
    for (const old of [...ui.toasts.children]) {
      if (old.dataset.gone) continue;
      old.dataset.gone = '1';
      clearTimeout(old._toastTimer);
      if (old._toastItem) toastQueue.unshift(old._toastItem);
      old.remove();
    }
    toastQueue.splice(PHONE_TOAST_QUEUE);
    mountToast(item)._toastItem = item;
    return;
  }
  mountToast(item);
  const live = [...ui.toasts.children].filter(c => !c.dataset.gone);
  for (const old of live.slice(0, Math.max(0, live.length - TOAST_LIMIT))) old.remove();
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

// The short form for phone pills: "Opp." for the opponent LLM.
function shortSideLabel(side) {
  if (state.matchMode === 'llm-vs-llm') return side === 'human' ? 'LLM A' : 'Opp.';
  return sideLabel(side);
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
  return addRulesCity(state, owner, q, r, { capital, foundedTurn });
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
  // Workers, roads, farms and mines (M6) and combat through combat-model
  // (M8): rules.js reads these switches.
  state.rules = { improvements: IMPROVEMENTS, combat: true };
  state.barbarians = [];
  state.barbariansByPos = {};
  state.camps = [];
  state.campsByPos = {};
  state.barbarianInfo = { planted: false };
  campsSighted.clear();
  state.research = { human: createResearchState(), bot: createResearchState() };
  state.sightBonus = { human: 0, bot: 0 };
  state.beacons = { human: null, bot: null };
  state.scienceWinner = null;
  state.aiStats = { human: emptyAiStats(), bot: emptyAiStats() };
  state.scienceCarry = { human: 0, bot: 0 };
  aiLastTurn.human = null;
  aiLastTurn.bot = null;
  resetFeed();
  try {
    buildMap();
    // The heuristic's coin flips come from the map seed: the same seed
    // plays the same AI game.
    matchRng = createSeededRng(`${state.seed}:play`);
  } catch (error) {
    console.warn(error);
    return false;
  }
  if (!placeCapitals()) return false;
  // M8: resources (resource-model on the hex map), two near each capital.
  placeResourcesHex(state);
  rebuildBarbarianIndex(state);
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
    // works: the roads, farms and mines this side last saw on each hex;
    // camps: the raider camps it found (M8), kept until it sees them gone.
    next[side] = {
      visible,
      seen: mergeSeen(state.fog?.[side]?.seen, visible),
      works: rememberWorks(state.fog?.[side]?.works, visible, state.mapByKey),
      camps: rememberCamps(state.fog?.[side]?.camps, visible, state.camps),
    };
  }
  state.fog = next;
  noteCampSightings();
}

// The first time the board's viewer sees a raider camp, the log says where.
const campsSighted = new Set();
function noteCampSightings() {
  if (!state.inMatch) return;
  const viewer = fogViewer();
  for (const camp of state.camps || []) {
    if (campsSighted.has(camp.id)) continue;
    if (viewer && !state.fog?.[viewer]?.visible.has(key(camp.q, camp.r))) continue;
    campsSighted.add(camp.id);
    log(`Raider camp sighted at ${camp.q},${camp.r}: clear it for +${CAMP_REWARD} production`, 'warn', { kind: 'combat', side: null });
    emitGameEvent('camp.sighted', { q: camp.q, r: camp.r });
  }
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

function getUnitById(id) {
  return state.humans.find(u => u.id === id) || state.bots.find(u => u.id === id) || (state.barbarians || []).find(u => u.id === id);
}

// The same stats for both sides, every model and every difficulty (M7: the
// difficulty is a production and science handicap instead, see
// DIFFICULTY_HANDICAP).
function createUnit(kind, unitType) {
  const def = UNIT_DEFS[unitType];
  return {
    id: state.nextId++,
    kind,
    unitType,
    q: 0,
    r: 0,
    hp: def.hp,
    hpMax: def.hp,
    // Settlers never fight, so they skip the minimum attack floor.
    atk: def.canAttack === false ? 0 : Math.max(6, def.atk),
    // Movement points in thirds (rules.js): 3 per hex of open ground.
    mpMax: movePoints(unitType),
    movesLeft: movePoints(unitType),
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

// ---- Actions ---------------------------------------------------------------
// Every move, attack, capture, founding and conquest, from a tap or from any
// AI, goes through rules.applyAction (rules.js); the game reports the events
// it returns (log, sounds, selection) and refreshes the fog.

function kindLabel(side) {
  return String(side).toUpperCase();
}

function reportEvents(events, source) {
  const viewer = fogViewer();
  for (const ev of events) {
    const unit = getUnitById(ev.unitId);
    const kind = kindForEvent(ev.type);
    switch (ev.type) {
      case 'moved':
        emitGameEvent('unit.moved', { side: ev.side });
        // An enemy move is news only when the viewer saw it start or end.
        if (source === 'player') log(`Human ${unitName(unit)} moved`, '', { kind, side: ev.side });
        else if (seenBy(viewer, ev.side, ev.to.q, ev.to.r) || seenBy(viewer, ev.side, ev.from.q, ev.from.r)) {
          if (ev.side === BARBARIAN) log(`A raider moved to ${ev.to.q},${ev.to.r}`, '', { kind, side: null });
          else log(`${kindLabel(ev.side)} ${unitName(unit)} moved`, '', { kind, side: ev.side });
        }
        break;
      case 'attacked': {
        const target = combatantById(ev.targetId);
        const at = target || unit;
        // A fight between others is news only where the viewer sees it.
        const mine = !viewer || ev.side === viewer || ev.targetSide === viewer;
        if (mine || inSight(at.q, at.r) || inSight(unit.q, unit.r)) {
          // M8: the combat-model preview line (damage, counter, modifiers).
          const line = ev.text
            ? `${combatantName(unit)} attacks ${combatantName(target)}: ${ev.text.replace(/^\S+( \S+)? deals /, 'deals ')}`
            : `${combatantName(unit)} hits ${combatantName(target)} for ${ev.dmg}`;
          log(line, '', { kind, side: unit.kind === BARBARIAN ? null : unit.kind });
        }
        emitGameEvent('unit.attacked', { side: unit.kind === BARBARIAN ? 'bot' : unit.kind });
        break;
      }
      case 'destroyed': {
        if (state.selectedUnitId === ev.unitId) state.selectedUnitId = null;
        if (ev.side === 'human' && unit) noteBriefing({ kind: 'lost', what: unitName(unit), near: nearestOwnCityName(unit.q, unit.r), q: unit.q, r: unit.r });
        const by = getUnitById(ev.by);
        const mine = !viewer || ev.side === viewer || by?.kind === viewer;
        if (mine || inSight(unit.q, unit.r)) {
          const how = ev.counter ? ' by the counter-attack' : '';
          log(`${combatantName(unit)} destroyed${how}`, 'ok', { kind, side: by?.kind === BARBARIAN ? null : by?.kind || null });
        }
        emitGameEvent('unit.destroyed', { side: unit.kind === BARBARIAN ? 'bot' : unit.kind });
        break;
      }
      case 'promoted':
        if (!viewer || ev.side === viewer || inSight(unit.q, unit.r)) {
          log(`${combatantName(unit)} promoted to level ${ev.level}: stronger attack and defence`, ev.side === 'bot' ? '' : 'ok', { kind: 'combat', side: ev.side });
        }
        break;
      case 'camp_cleared':
        if (!viewer || ev.side === viewer || inSight(ev.q, ev.r)) {
          const reward = ev.cityName ? `: +${ev.reward} production for ${ev.cityName}` : '';
          log(`${sideLabel(ev.side)} cleared a raider camp${reward}`, ev.side === 'bot' ? 'warn' : 'ok', { kind: 'combat', side: ev.side });
        }
        emitGameEvent('city.captured', { side: ev.side });
        break;
      case 'plundered':
        if (ev.side === 'human') noteBriefing({ kind: 'plundered', city: ev.cityName, loss: ev.prod ? `-${ev.prod} production` : ev.food ? `-${ev.food} food` : '', q: ev.q ?? null, r: ev.r ?? null });
        if (!viewer || ev.side === viewer || inSight(ev.q, ev.r)) {
          const loss = ev.prod ? `-${ev.prod} production` : ev.food ? `-${ev.food} food` : 'nothing left to take';
          log(`Raiders plundered ${ev.cityName} (${sideLabel(ev.side)}): ${loss}`, ev.side === (viewer || 'human') ? 'warn' : '', { kind: 'combat', side: null });
        }
        break;
      case 'beacon_lost':
        log(`${sideLabel(ev.side)} lost the Beacon in ${ev.cityName}: it went dark`, ev.side === 'human' ? 'warn' : 'ok', { kind, side: ev.side });
        break;
      case 'razed':
        if (ev.from === 'human') noteBriefing({ kind: 'captured', city: ev.cityName, by: `${sideLabel(ev.by)} (razed)`, q: ev.q ?? null, r: ev.r ?? null });
        if (state.selectedCityId === ev.cityId) state.selectedCityId = null;
        if (state.cityCardId === ev.cityId) state.cityCardId = null;
        log(`${sideLabel(ev.by)} razed ${ev.cityName} (${sideLabel(ev.from)})`, ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by });
        emitGameEvent('city.razed', { side: ev.by });
        break;
      case 'captured':
        if (ev.from === 'human') {
          const lostCity = getCityById(ev.cityId);
          noteBriefing({ kind: 'captured', city: ev.cityName, by: sideLabel(ev.by), q: lostCity?.q ?? ev.q ?? null, r: lostCity?.r ?? ev.r ?? null });
        }
        log(`${sideLabel(ev.by)} captured ${ev.cityName} from ${sideLabel(ev.from)} (pop ${ev.pop})`, ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by });
        emitGameEvent('city.captured', { side: ev.by });
        break;
      case 'founded':
        if (state.selectedUnitId === ev.unitId) state.selectedUnitId = null;
        if (ev.side === 'human') state.selectedCityId = ev.cityId;
        log(`${sideLabel(ev.side)} founded ${ev.cityName} at ${ev.q},${ev.r}`, ev.side === 'human' ? 'ok' : 'warn', { kind, side: ev.side });
        emitGameEvent('city.founded', { side: ev.side });
        break;
      case 'conquered':
        if (source === 'player') log(`Tile ${ev.q},${ev.r} conquered by a human ${unitName(unit)}`, 'ok', { kind, side: ev.side });
        else if (seenBy(viewer, ev.side, ev.q, ev.r)) log(`${kindLabel(ev.side)} ${unitName(unit)} conquered ${ev.q},${ev.r}`, ev.side === 'bot' ? 'warn' : 'ok', { kind, side: ev.side });
        break;
      case 'work_started': {
        const label = IMPROVEMENTS[ev.improvement].label.toLowerCase();
        if (source === 'player' || seenBy(viewer, ev.side, ev.q, ev.r)) {
          log(`${sideLabel(ev.side)} Worker started a ${label} at ${ev.q},${ev.r} (${ev.turns} turns)`, '', { toast: false, kind, side: ev.side });
        }
        break;
      }
      case 'work_stopped':
        if (ev.side === 'human' || !viewer) {
          const why = ev.reason === 'moved' ? 'it moved away' : 'the hex can no longer take it';
          log(`${sideLabel(ev.side)} Worker stopped the ${IMPROVEMENTS[ev.improvement].label.toLowerCase()} at ${ev.q},${ev.r}: ${why}`, '', { toast: false, kind, side: ev.side });
        }
        break;
      case 'improved': {
        const extra = yieldText(ev.improvement);
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          const mine = !viewer || ev.side === viewer;
          log(`${sideLabel(ev.side)} finished a ${IMPROVEMENTS[ev.improvement].label.toLowerCase()} at ${ev.q},${ev.r}${extra ? `: ${extra}` : ': faster moves'}`, mine ? 'ok' : '', { toast: mine, kind, side: ev.side });
        }
        emitGameEvent('work.done', { side: ev.side });
        break;
      }
      default:
    }
  }
}

// ---- Motion ----------------------------------------------------------------
// Animations never change the game: the rules engine applies an action at
// once, then the game queues what the 3D view should play (fxQueue), and
// during AI turns waits a little after each action the viewer can see.

const urlMotion = motionFromUrl(location.search);
let motion = 'off';
const fxQueue = [];
let pacer = null;
// True for a whole opponent turn (both teams in LLM vs LLM) played with full
// motion in 3D; a skip turns the pacing off until the next round.
let roundPaced = false;
let skipAiAnimation = false;
const pauseWaiters = new Set();
let lastActionPace = null;

function animating3d() {
  return animates(motion) && activeRenderer?.kind === '3d';
}

function pushFx(event) {
  if (!animating3d()) return;
  fxQueue.push(event);
  if (fxQueue.length > 200) fxQueue.splice(0, fxQueue.length - 200);
}

// visible to the board's viewer right now (everything with the fog off)
function inSight(q, r) {
  const viewer = fogViewer();
  return !viewer || !!state.fog?.[viewer]?.visible?.has(key(q, r));
}

// What the 3D view should play for one applied action; also how long an AI
// turn should pause after it (lastActionPace).
function queueActionFx(action, side, result, before) {
  lastActionPace = null;
  const viewer = fogViewer();
  for (const ev of result.events) {
    switch (ev.type) {
      case 'moved': {
        // Enemy paths are cut to the part the viewer sees, so the walk never
        // shows where it came from inside the fog.
        let path = before.path || [ev.from, ev.to];
        if (viewer && side !== viewer) {
          const first = path.findIndex(h => inSight(h.q, h.r));
          path = first < 0 ? [] : path.slice(first);
        }
        if (path.length > 1) pushFx({ type: 'walk', unitId: ev.unitId, path });
        lastActionPace = { kind: 'move', steps: Math.max(1, path.length - 1), visible: path.length > 0 && (side === viewer || inSight(ev.to.q, ev.to.r)) };
        break;
      }
      case 'attacked': {
        const target = combatantById(ev.targetId);
        const cleared = result.events.find(e => e.type === 'camp_cleared' && e.campId === ev.targetId);
        const to = target ? { q: target.q, r: target.r } : cleared ? { q: cleared.q, r: cleared.r } : { q: before.q, r: before.r };
        const killed = !!cleared || result.events.some(e => e.type === 'destroyed' && e.unitId === ev.targetId);
        pushFx({ type: 'attack', unitId: ev.unitId, targetId: ev.targetId, to, dmg: ev.dmg, counter: ev.counter || 0, killed });
        lastActionPace = { kind: 'attack', visible: inSight(to.q, to.r) || seenBy(viewer, side, before.q, before.r) };
        break;
      }
      case 'camp_cleared':
        pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'gold', size: 1.5 });
        pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'dust', size: 1.1 });
        break;
      case 'plundered':
        if (inSight(ev.q, ev.r)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'hit', size: 1.2 });
        break;
      case 'promoted':
        if (inSight(before.q, before.r)) pushFx({ type: 'pulse', q: before.q, r: before.r, tone: 'gold', size: 0.8 });
        break;
      case 'destroyed':
        pushFx({ type: 'die', unitId: ev.unitId, afterHit: true });
        break;
      case 'founded':
        pushFx({ type: 'spawn', cityId: ev.cityId });
        pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: ev.side, size: 1.3 });
        lastActionPace = { kind: 'city', visible: inSight(ev.q, ev.r) };
        break;
      case 'captured': {
        const city = getCityById(ev.cityId) || getCityAt(ev.q, ev.r);
        if (city) {
          pushFx({ type: 'spawn', cityId: city.id });
          pushFx({ type: 'pulse', q: city.q, r: city.r, tone: ev.by, size: 1.5 });
          lastActionPace = { kind: 'city', visible: inSight(city.q, city.r) };
        }
        break;
      }
      case 'razed':
        if (Number.isFinite(ev.q)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'hit', size: 1.5 });
        break;
      case 'conquered':
        if (inSight(ev.q, ev.r)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: ev.side, size: 0.9 });
        lastActionPace = { kind: 'city', visible: inSight(ev.q, ev.r) };
        break;
      case 'beacon_lost': {
        const city = state.cities.find(c => c.name === ev.cityName);
        if (city) pushFx({ type: 'pulse', q: city.q, r: city.r, tone: 'gold', size: 1.6 });
        break;
      }
      case 'work_started':
        if (inSight(ev.q, ev.r)) pushFx({ type: 'site', unitId: ev.unitId, q: ev.q, r: ev.r, improvement: ev.improvement, side });
        lastActionPace = { kind: 'city', visible: inSight(ev.q, ev.r) };
        break;
      default:
    }
  }
}

// A wait that ends early when the player skips the animation.
function pause(ms) {
  if (!(ms > 0) || skipAiAnimation) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      pauseWaiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    pauseWaiters.add(done);
  });
}

// Tap, Escape or the Skip chip: the rest of this AI turn plays at once.
function skipAnimation() {
  if (!roundPaced && !pauseWaiters.size) {
    activeRenderer?.skipFx?.();
    return false;
  }
  skipAiAnimation = true;
  for (const done of [...pauseWaiters]) done();
  activeRenderer?.skipFx?.();
  syncUi();
  return true;
}

function aiPacing() {
  return roundPaced && !skipAiAnimation;
}

// Before an AI action the camera glides to the actor (only when the viewer
// can see it and it sits near the edge or off screen).
async function beforeAiAction(action) {
  if (!aiPacing() || !action) return;
  const unit = getUnitById(action.unitId);
  if (!unit?.alive || !inSight(unit.q, unit.r)) return;
  // Spectating (LLM vs LLM) the camera follows more closely.
  const zone = state.matchMode === 'llm-vs-llm' ? 0.3 : 0.2;
  const ms = activeRenderer?.camera?.glideTo?.(unit.q, unit.r, pacer.glideMs, { zone }) || 0;
  if (ms) await pause(ms);
}

async function afterAiAction() {
  if (!aiPacing() || !lastActionPace) return;
  await pause(pacer.pauseFor(lastActionPace));
}

function setMotion(next, { persist = true } = {}) {
  const value = ['full', 'fast', 'off'].includes(next) ? next : 'full';
  if (value === motion) return;
  motion = value;
  if (persist) store.set(SETTINGS_KEYS.motion, value);
  document.body.dataset.motion = value;
  if (!animates(value)) {
    fxQueue.length = 0;
    skipAnimation();
  }
  updateMotionButton();
  invalidate();
}

function updateMotionButton() {
  if (ui.motionSelect && ui.motionSelect.value !== motion) ui.motionSelect.value = motion;
  if (!ui.btnMotion) return;
  ui.btnMotion.dataset.mode = motion;
  ui.btnMotion.setAttribute('aria-pressed', String(motion === 'fast'));
  const label = motion === 'full' ? 'Animation: full. Click for fast (A)' : motion === 'fast' ? 'Animation: fast. Click for full (A)' : 'Animation: off. Click to turn it on (A)';
  ui.btnMotion.title = label;
  ui.btnMotion.setAttribute('aria-label', label);
}

let bannerTimer = null;
function showTurnBanner(text, side) {
  if (!ui.turnBanner || !animates(motion)) return;
  ui.turnBanner.textContent = text;
  ui.turnBanner.dataset.side = side || '';
  ui.turnBanner.hidden = false;
  ui.turnBanner.classList.remove('show');
  void ui.turnBanner.offsetWidth;
  ui.turnBanner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    ui.turnBanner.classList.remove('show');
    ui.turnBanner.hidden = true;
  }, motion === 'fast' ? 900 : 1700);
}

// Applies one action through the rules engine. source is 'player' for the
// human's taps and 'ai' for every AI (it only changes the log wording).
function playAction(action, side, source = 'ai') {
  const actor = getUnitById(action.unitId);
  const before = { q: actor?.q, r: actor?.r, path: null };
  if (actor && action.type === 'move' && animating3d()) before.path = pathBetween(aiView(side), actor, { q: action.q, r: action.r });
  const result = applyAction(state, action, side);
  if (!result.ok) return result;
  reportEvents(result.events, source);
  refreshFog();
  queueActionFx(action, side, result, before);
  return result;
}

// Where a human unit can go: rules.reachable over what the human side knows
// (its fogView), so an enemy hidden in the fog never shapes the ring.
function humanReach(unit) {
  if (!unit || unit.acted) return new Map();
  return reachable(aiView('human'), unit);
}

function movesText(thirds) {
  const n = Math.round((thirds / THIRDS) * 10) / 10;
  return `${n} ${n === 1 ? 'move' : 'moves'}`;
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
  return playAction({ type: 'found_city', unitId: unit.id }, unit.kind, 'player').ok;
}

function captureCell(unit, cell) {
  if (unit.acted) {
    log(`${unitName(unit)} ${unit.id} already used its action this turn`, 'warn');
    return false;
  }
  if (isCivilian(unit.unitType)) {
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
  const result = playAction({ type: 'conquer', unitId: unit.id, q: cell.q, r: cell.r }, 'human', 'player');
  if (!result.ok) {
    log('Cannot conquer that tile.', 'warn');
    return false;
  }
  state.captureMode = false;
  return true;
}

// ---- Heuristic AI (ai-heuristic.js) ----------------------------------------

function sideStyle(teamKind) {
  const profile = teamKind === 'bot' ? getOpponentProfile() : (getHumanSideProfile() || getModelProfile('clawbot-v2'));
  return profile.style;
}

// The nearest hex this side has never seen, for scouting when no enemy is
// known (the map's extent is public; its contents are not).
function exploreGoal(unit, teamKind) {
  return nearestUnseenHex(unit, state.mapCells, state.fog?.[teamKind]?.seen);
}

function legalActionsForAi(unit, teamKind, view) {
  const goal = exploreGoal(unit, teamKind);
  return legalActionsFor(view, unit, teamKind, { goals: goal ? [goal] : [] });
}

// Heuristic orders, reading only what the side sees (view is its fogView).
function chooseHeuristicAction(unit, teamKind, legalActions, view = state) {
  return chooseHeuristicOrders(unit, teamKind, legalActions, view, {
    style: sideStyle(teamKind),
    rng: matchRng,
    explore: exploreGoal(unit, teamKind),
  });
}

// The heuristic's answer to any decision (M7): a unit's orders, a city's
// next build (the bot build order) or the next research (by personality).
// It is the free stand-in provider and every controller's fallback. view is
// the side's fogView when the caller has it.
function heuristicDecision(teamKind, { subject = null, unit = null, legalActions = [], gameState = null } = {}) {
  if (subject?.kind === 'city') {
    const city = getCityById(subject.id);
    return produceActionFor(legalActions, city ? recommendedBuild(city, teamKind) : null);
  }
  if (subject?.kind === 'research') {
    return researchActionFor(legalActions, chooseBotResearch(state.research[teamKind], researchPersonality(teamKind)));
  }
  const actor = unit || getUnitById(subject?.id);
  if (!actor) return null;
  const view = gameState?.mapByKey ? gameState : aiView(teamKind);
  return chooseHeuristicAction(actor, teamKind, legalActions, view);
}

// The heuristic as a provider: it reads the subject of the serialized
// request (activeUnit for a unit) and answers from the live fogView.
function heuristicProvider(teamKind) {
  return {
    id: 'heuristic',
    decideTurn: async ({ gameState, legalActions }) => {
      const subject = gameState?.subject || { kind: 'unit', id: gameState?.activeUnit?.id };
      return heuristicDecision(teamKind, { subject, legalActions });
    },
  };
}

function getMcpClient(toolName) {
  const bridge = globalThis.HumanVsBotsMcp;
  if (typeof bridge?.callTool === 'function') return bridge;
  if (typeof bridge?.[toolName] === 'function') {
    return { callTool: (name, payload) => bridge[name](payload) };
  }
  return null;
}

function createConfiguredAiProvider(teamKind) {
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
  return heuristicProvider(teamKind);
}

function applyAiAction(action, teamKind) {
  if (!action) return false;
  const unit = getUnitById(action.unitId);
  if (!unit?.alive || unit.acted || unit.kind !== teamKind) return false;
  return playAction(action, teamKind, 'ai').ok;
}

// ---- AI empire turns (M7) --------------------------------------------------
// An AI side (the bots, and both sides in LLM vs LLM) decides everything
// through one controller per turn: research when idle, what each idle city
// builds, then its units (those next to an enemy first, then settlers, then
// the rest). Every AI, the heuristic and the LLM providers alike, plays under
// the same fog as a human would: it gets aiView(side), never the full state,
// and picks from the rules engine's legal actions. A real provider runs on a
// per-side, per-turn budget (calls and seconds, editable in the AI panel);
// past it the heuristic decides with source 'auto'. Every decision lands in
// the Opponent feed with its tag and reason.

const AI_TIMEOUT_MS = 8000;
const AI_BUDGET_LIMITS = { maxCalls: [1, 60], maxMs: [2000, 120000] };

function usesLlmProvider() {
  return state.aiOpponent.provider !== 'heuristic';
}

function emptyAiStats() {
  return { calls: 0, fallbacks: 0, timeouts: 0, auto: 0, capped: 0, ms: 0, turns: 0 };
}

function clampBudget(next) {
  const calls = Math.round(Number(next.maxCalls));
  const ms = Math.round(Number(next.maxMs));
  const [cLo, cHi] = AI_BUDGET_LIMITS.maxCalls;
  const [mLo, mHi] = AI_BUDGET_LIMITS.maxMs;
  return {
    maxCalls: Number.isFinite(calls) ? Math.min(cHi, Math.max(cLo, calls)) : DEFAULT_BUDGET.maxCalls,
    maxMs: Number.isFinite(ms) ? Math.min(mHi, Math.max(mLo, ms)) : DEFAULT_BUDGET.maxMs,
  };
}

function beginAiTurn(side) {
  const llm = usesLlmProvider();
  const budget = llm ? createTurnBudget(state.aiBudget) : null;
  const fallbackDecider = request => heuristicDecision(side, request);
  const getLegalActions = ({ gameState, unit, teamKind }) => legalActionsForAi(unit, teamKind, gameState);
  const provider = llm ? createConfiguredAiProvider(side) : heuristicProvider(side);
  const controller = createAIOpponentController({ provider, fallbackDecider, getLegalActions, timeoutMs: AI_TIMEOUT_MS, budget });
  // Decisions that never go to the provider: a working worker, and a unit
  // past its provider asks for this turn.
  const local = llm
    ? createAIOpponentController({ provider: heuristicProvider(side), fallbackDecider, getLegalActions })
    : controller;
  feedBeginTurn(side);
  return { side, llm, providerId: provider.id, budget, controller, local, started: performance.now(), capped: 0 };
}

function endAiTurn(ctx) {
  setThinking(null);
  const stats = state.aiStats[ctx.side];
  const turnMs = Math.round(performance.now() - ctx.started);
  const snap = ctx.budget ? ctx.budget.snapshot() : { calls: 0, ms: 0, fallbacks: 0, timeouts: 0, auto: 0, maxCalls: 0, maxMs: 0 };
  stats.turns += 1;
  stats.calls += snap.calls;
  stats.fallbacks += snap.fallbacks;
  stats.timeouts += snap.timeouts;
  // auto counts only the budget overflows; capped counts the units past
  // their provider asks (decided locally by design, not for lack of budget).
  stats.auto += snap.auto;
  stats.capped += ctx.capped;
  stats.ms += snap.ms;
  const summary = { ...snap, capped: ctx.capped, turnMs, llm: ctx.llm, turn: state.turn };
  aiLastTurn[ctx.side] = summary;
  feedEndTurn(ctx.side, summary);
  if (ctx.llm && (snap.fallbacks || snap.auto)) {
    const failed = snap.fallbacks - snap.timeouts;
    const parts = [`${snap.calls} provider ${snap.calls === 1 ? 'call' : 'calls'}`];
    if (snap.timeouts) parts.push(`${snap.timeouts} timed out`);
    if (failed) parts.push(`${failed} failed`);
    if (snap.auto) parts.push(`${snap.auto} on auto`);
    log(`${sideLabel(ctx.side)}: ${parts.join(', ')}. The heuristic played the rest.`, 'warn', { kind: 'system', side: ctx.side, toast: false });
  }
  renderBudgetPanel();
}

// The feed tag of a decision: [LLM] for the provider's own pick, [auto] for
// the heuristic standing in (budget spent, timeout, a bad reply, a unit
// past its asks, or a worker leaving its job), [heuristic] when the heuristic
// is the chosen provider. local is false, 'cap' or 'work'.
function decisionTag(ctx, decision, local) {
  if (decision.source === 'auto') return { tag: 'auto', note: 'budget' };
  if (decision.source === 'fallback') {
    if (decision.reason === 'timeout') return { tag: 'auto', note: 'timeout' };
    if (/not legal/.test(decision.reason || '')) return { tag: 'auto', note: 'illegal reply' };
    return { tag: 'auto', note: 'provider error' };
  }
  if (ctx.llm && local === 'work') return { tag: 'auto', note: 'worker' };
  if (ctx.llm && local) return { tag: 'auto', note: 'unit cap' };
  if (ctx.llm) return { tag: 'LLM', note: '' };
  return { tag: 'heuristic', note: '' };
}

// Whether the feed may name what stands on a hex: spectators and a match
// without fog see everything; a player only hexes it has seen.
function viewerKnowsHex(q, r) {
  if (state.matchMode === 'llm-vs-llm' || !state.fog?.human) return true;
  const k = key(q, r);
  return state.fog.human.visible.has(k) || !!state.fog.human.seen?.has(k);
}

// Compass word for a step on the pointy-top map (screen up is north).
const COMPASS = ['east', 'northeast', 'north', 'northwest', 'west', 'southwest', 'south', 'southeast'];
function compassFrom(from, to) {
  const a = hexToPixelRaw(from.q, from.r, 1);
  const b = hexToPixelRaw(to.q, to.r, 1);
  const angle = Math.atan2(a.y - b.y, b.x - a.x);
  return COMPASS[((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8];
}

// Where a target hex lies in words the player can find on the map: the
// direction from the unit and the nearest known city ("2 hexes east toward
// Haven"), never raw coordinates.
function placeWords(from, to, { count = true } = {}) {
  const parts = [];
  const steps = from ? hexDistance(from.q, from.r, to.q, to.r) : 0;
  if (from && steps > 0) parts.push(count ? `${steps} ${steps === 1 ? 'hex' : 'hexes'} ${compassFrom(from, to)}` : compassFrom(from, to));
  let city = null;
  let best = 4;
  for (const c of state.cities) {
    const d = hexDistance(c.q, c.r, to.q, to.r);
    if (d < best && viewerKnowsHex(c.q, c.r)) { best = d; city = c; }
  }
  if (city) {
    const closer = from && hexDistance(city.q, city.r, from.q, from.r) > best;
    parts.push(best === 0 ? `at ${city.name}` : `${closer ? 'toward' : 'near'} ${city.name}`);
  }
  return parts.join(' ');
}

function describeAction(action, side, from = null) {
  if (!action) return 'nothing';
  switch (action.type) {
    case 'produce': return `produce ${itemLabel(action.itemId, side)}`;
    case 'research': return `study ${findTech(action.techId)?.name || action.techId}`;
    case 'move': return `move ${placeWords(from, action) || 'on'}`.trim();
    case 'attack': {
      const target = combatantById(action.targetId);
      if (target?.unitType === 'camp') return 'attack a raider camp';
      if (target?.kind === BARBARIAN) return `attack raiders #${target.id}`;
      return target ? `attack ${unitName(target)} #${target.id}` : 'attack';
    }
    case 'conquer': {
      const where = placeWords(from, action, { count: false });
      return where ? `claim the hex ${where}` : 'claim its hex';
    }
    case 'found_city': return 'found a city';
    case 'improve': return `build a ${(IMPROVEMENTS[action.improvement]?.label || action.improvement).toLowerCase()}`;
    case 'wait': return 'wait';
    default: return action.type;
  }
}

// In Human vs LLM the feed hides what the player could not see: a bot
// unit's order shows only when the unit starts or ends it in sight.
// Spectators (LLM vs LLM) see every line.
function feedHidesUnit(side, positions) {
  if (state.matchMode === 'llm-vs-llm' || side === 'human' || !state.fog?.human) return false;
  return !positions.some(p => p && state.fog.human.visible.has(key(p.q, p.r)));
}

async function aiDecide(ctx, request, { local = false } = {}) {
  setThinking(ctx.side, request.subject);
  const controller = local ? ctx.local : ctx.controller;
  const decision = await controller.decide({ teamKind: ctx.side, ...request });
  // Only a unit past its provider asks counts as capped; a worker's own
  // job check is routine and never counts.
  if (local === 'cap' && ctx.llm && decision.action) ctx.capped += 1;
  return decision;
}

// The side's own empire for the provider (serializeGameStateForAI extra):
// its cities with queues and yields, its research, the techs it can pick.
function empireExtra(side) {
  const own = citiesOf(side);
  return {
    turn: state.turn,
    era: eraIndex(state.research[side].researched),
    cities: own.map(city => ({ ...city, yields: cityEconomy(city, state.mapByKey, own.length).totalYields })),
    research: { [side]: state.research[side] },
    availableTechs: getAvailableTechs(state.research[side]),
    science: scienceIncome(side),
  };
}

// Research while idle (a completed tech leaves the side idle; the overflow
// is already in progress, so a cheap pick can complete at once: pick again).
async function aiResearch(ctx) {
  const side = ctx.side;
  const eraBefore = eraIndex(state.research[side].researched);
  const done = [];
  for (let guard = 0; guard < 20 && !state.research[side].current; guard++) {
    if (!state.inMatch) return;
    const legalActions = getLegalResearchActions(state, side);
    if (!legalActions.length) break;
    const decision = await aiDecide(ctx, { gameState: aiView(side), subject: { kind: 'research', id: side }, legalActions, extra: empireExtra(side) });
    if (!state.inMatch) return;
    const result = decision.action ? applyAction(state, decision.action, side) : null;
    feedDecision(ctx, decision, { subject: 'Research', applied: !!result?.ok });
    if (!result?.ok) break;
    const step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done.push(...step.completed);
  }
  if (done.length) onResearched(side, done, eraBefore);
}

// A produce decision for every own city with an empty queue.
async function aiProduction(ctx) {
  const side = ctx.side;
  for (const city of citiesOf(side)) {
    if (!state.inMatch) return;
    if (city.queue.items.length) continue;
    const legalActions = getLegalCityActions(state, city);
    if (!legalActions.length) continue;
    const decision = await aiDecide(ctx, { gameState: aiView(side), subject: { kind: 'city', id: city.id }, legalActions, extra: empireExtra(side) });
    if (!state.inMatch) return;
    const result = decision.action ? applyAction(state, decision.action, side) : null;
    feedDecision(ctx, decision, { subject: city.name, applied: !!result?.ok });
  }
}

// One unit order. Returns true when an action was applied. local is false
// (ask the side's provider), 'cap' (past its provider asks) or 'work' (a
// worker on a job checks with the heuristic whether to keep working).
async function chooseAiAction(ctx, unit, { local = false } = {}) {
  const side = ctx.side;
  const view = aiView(side);
  const from = { q: unit.q, r: unit.r };
  const decision = await aiDecide(ctx, { gameState: view, subject: { kind: 'unit', id: unit.id }, unit, extra: ctx.llm && !local ? empireExtra(side) : null }, { local });
  if (!state.inMatch) return false;
  const label = `${unitName(unit)} #${unit.id}`;
  const description = describeAction(decision.action, side, from);
  await beforeAiAction(decision.action);
  const applied = applyAiAction(decision.action, side);
  // A working worker that just keeps working is not news.
  const quiet = local === 'work' && decision.action?.type === 'wait';
  if (!quiet) {
    const hidden = feedHidesUnit(side, [from, unit.alive ? { q: unit.q, r: unit.r } : null]);
    feedDecision(ctx, decision, { subject: label, description, applied, hidden, local });
  }
  // AI moves happen outside syncUi: redraw the board after each one.
  invalidate();
  if (applied) await afterAiAction();
  return applied;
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

// M9: victory.js decides (Conquest, Science, Dominion, then the score once
// the turn limit has been played; disabled victories never fire).
function checkVictory() {
  if (!state.inMatch) return false;
  const result = evaluateVictory(state, { victories: state.victories || victoryToggles(), turnLimit: matchTurnLimit() });
  if (!result) return false;
  finishMatch(outcomeHeadline(result, winLabels()), { winner: result.winner, reason: result.reason, turn: result.turn });
  return true;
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
  log(`${city.name}: queued ${item.label}`, 'ok', { kind: 'city', side: city.owner });
  syncUi();
}

function removeFromQueue(index) {
  const city = getSelectedCity();
  if (!canManageCity(city)) return;
  const item = city.queue.items[index];
  city.queue = removeQueueItem(city, index).queue;
  if (item) log(`${city.name}: removed ${item.label} from the queue`, '', { kind: 'city', side: city.owner });
  syncUi();
}

// What canQueueItem needs to know beyond the city: one Beacon per side.
function queueCtx(side) {
  return { beaconTaken: beaconTaken(state.beacons, state.cities, side) };
}

// The empire-wide recommended build for a city (the bot build order). The
// capital builds the Beacon as soon as Deep Signal opens it.
function recommendedBuild(city, side) {
  return chooseCityBuild({
    city,
    side,
    cities: state.cities,
    units: side === 'human' ? state.humans : state.bots,
    beacons: state.beacons,
  });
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
  // An open briefing that already points at an idle city (the turn 1 card)
  // says the same thing: the message goes to the log only, so no toast
  // stacks over the map under the card.
  const asked = briefingOpen && (state.briefing || []).some(item => item.focus === 'city' && idle.some(city => city.id === item.id));
  log(`Idle production: ${idle.map(city => city.name).join(', ')}. Tap the city to pick what it builds.`, 'warn', { kind: 'city', side: 'human', toast: !asked });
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
  log(`${city.name}: queued ${suggestion.label} (${suggestion.why})`, 'ok', { kind: 'city', side: city.owner });
  syncUi();
}

function spawnFromCity(city, item) {
  const spawn = availableSpawnHex(city);
  if (!spawn) {
    // Nowhere to stand: keep the finished unit at the head of the queue.
    city.queue.items.unshift({ ...item });
    city.queue.progress = item.cost;
    if (cityNewsVisible(city)) log(`${city.name}: ${item.label} is ready but every adjacent hex is blocked`, 'warn', { kind: 'city', side: city.owner });
    return;
  }
  const unit = createUnit(city.owner, item.unitType);
  placeUnit(unit, spawn.q, spawn.r);
  (city.owner === 'human' ? state.humans : state.bots).push(unit);
  refreshFog();
  if (inSight(spawn.q, spawn.r)) pushFx({ type: 'spawn', unitId: unit.id });
  if (cityNewsVisible(city)) log(`${city.name} trained ${item.label}`, city.owner === 'human' ? 'ok' : 'warn', { kind: 'city', side: city.owner });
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
    log(`Research: now studying ${findTech(pick).name}. Change it in the menu under Research.`, '', { toast: false, kind: 'research', side: 'human' });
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
    }
  }
  for (const def of Object.values(IMPROVEMENTS)) {
    if (def.tech === techId) parts.push(`${def.label}s for Workers (${yieldText(def.id)})`);
  }
  if (tech.effects?.sight) parts.push(`+${tech.effects.sight} sight for units and cities`);
  return parts;
}

// pick: false (an AI-run side, M7) never picks here: a completed tech leaves
// the research idle with the overflow kept, and the AI controller picks next.
function runResearch(side, science, { pick = true } = {}) {
  if (pick) ensureResearch(side);
  const eraBefore = eraIndex(state.research[side].researched);
  const done = [];
  let step = advanceResearch(state.research[side], science * FAST_SCIENCE);
  state.research[side] = step.state;
  done.push(...step.completed);
  // Overflow can finish the next tech too (only with large science).
  for (let guard = 0; pick && guard < 20 && step.completed.length; guard++) {
    ensureResearch(side, { announce: false });
    step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done.push(...step.completed);
  }
  if (done.length) onResearched(side, done, eraBefore);
  if (pick) ensureResearch(side, { announce: false });
}

function onResearched(side, techIds, eraBefore) {
  const researched = state.research[side].researched;
  // Rival research stays hidden while you play; spectators see both sides.
  const visible = side === 'human' || state.matchMode === 'llm-vs-llm';
  for (const id of techIds) {
    const unlocks = unlockText(side, id);
    if (visible) log(`${sideLabel(side)} researched ${findTech(id).name}${unlocks.length ? `: ${unlocks.join(', ')}` : ''}`, side === 'human' ? 'ok' : '', { kind: 'research', side });
  }
  for (const city of citiesOf(side)) Object.assign(city, refreshQueueOptions(city, researched));
  const bonus = sightBonus(researched);
  if (bonus !== state.sightBonus[side]) {
    state.sightBonus = { ...state.sightBonus, [side]: bonus };
    refreshFog();
  }
  const era = eraIndex(researched);
  if (side === 'human') {
    techIds.forEach((id, i) => noteBriefing({
      kind: 'tech',
      name: findTech(id).name,
      opens: unlockText(side, id).map(text => text.split(' (')[0]),
      era: era > eraBefore && i === techIds.length - 1 ? ERAS[era].name : null,
    }));
  }
  // A new era shows on the city art, so both sides hear of it.
  if (era > eraBefore) log(`${sideLabel(side)} entered the ${ERAS[era].name} era`, side === 'human' ? 'ok' : 'warn', { kind: 'research', side });
  if (visible && playerPicksResearch(side) && state.research[side].current) {
    log(`Next research: ${findTech(state.research[side].current).name} (change it under Research)`, '', { toast: false, kind: 'research', side });
  }
  emitGameEvent('research.done', { side });
}

// One completed turn: transmitting Beacons count down.
function updateBeacons() {
  const step = advanceBeacons(state.beacons, state.cities);
  state.beacons = step.beacons;
  for (const side of step.cancelled) log(`${sideLabel(side)} lost their Beacon`, side === 'human' ? 'warn' : 'ok', { kind: 'beacon', side });
  if (step.winners.length) {
    state.scienceWinner = step.winners.length > 1 ? 'draw' : step.winners[0];
    return;
  }
  for (const side of ['human', 'bot']) {
    const beacon = state.beacons[side];
    if (!beacon) continue;
    const city = getCityById(beacon.cityId);
    log(`${sideLabel(side)} Beacon in ${city?.name || 'a city'}: ${beacon.turnsLeft} ${beacon.turnsLeft === 1 ? 'turn' : 'turns'} to a Science win`, side === 'human' ? 'ok' : 'warn', { kind: 'beacon', side });
  }
}

// City phase for one side: grow, run each production queue, spawn finished
// units, add finished buildings, light a finished Beacon, refresh borders,
// then put the science into research.
// aiRun: an AI controller runs this side (M7): it already chose every idle
// city's build and the research, so nothing is picked here; a completed tech
// leaves the research idle for the controller.
function runCityPhase(side, { aiRun = false } = {}) {
  const own = citiesOf(side);
  const prodMultiplier = handicapFor(side);
  let science = 0;

  // Workers' jobs advance first, so a farm finished now feeds the city
  // this very turn.
  const work = tickWork(state, side);
  if (work.length) {
    refreshFog();
    reportEvents(work, 'city');
    for (const ev of work) {
      if (ev.type === 'improved' && inSight(ev.q, ev.r)) pushFx({ type: 'build', q: ev.q, r: ev.r, improvement: ev.improvement, side });
    }
  }

  for (const city of own) {
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier });
    science += result.economy.totalYields.sci;
    Object.assign(city, result.city);
    if (result.grew) {
      if (side === 'human') noteBriefing({ kind: 'grew', city: city.name, pop: city.pop, q: city.q, r: city.r });
      if (cityNewsVisible(city)) log(`${city.name} grew to pop ${city.pop}`, side === 'human' ? 'ok' : '', { kind: 'city', side });
      emitGameEvent('city.grew', { side });
    }
    claimCityTerritory(state.mapByKey, city);

    for (const item of result.completed) {
      city.lastBuiltId = item.id;
      if (side === 'human') noteBriefing({ kind: 'built', city: city.name, item: item.label, q: city.q, r: city.r });
      if (item.kind === 'unit') spawnFromCity(city, item);
      else if (item.kind === 'project' && item.id === 'beacon') {
        state.beacons = startBeacon(state.beacons, side, city.id);
        city.lastBuiltId = null;
        log(`${city.name} lit its Beacon: ${sideLabel(side)} win by Science in ${BEACON_TURNS} turns unless the city falls`, side === 'human' ? 'ok' : 'warn', { kind: 'beacon', side });
        if (inSight(city.q, city.r)) pushFx({ type: 'pulse', q: city.q, r: city.r, tone: 'gold', size: 1.7 });
        emitGameEvent('production.building', { side });
      } else {
        if (cityNewsVisible(city)) log(`${city.name} built ${item.label}`, side === 'human' ? 'ok' : 'warn', { kind: 'city', side });
        emitGameEvent('production.building', { side });
      }
    }
    if (!aiRun && result.blocked.length) {
      log(`${city.name}: ${unitDisplayName(side, 'settler')} ready, waiting for pop 2`, 'warn', { kind: 'city', side });
    }
  }
  runResearch(side, handicappedScience(side, science), { pick: !aiRun });
}

// The bot side's science after the difficulty handicap, in whole points;
// the fraction carries over to the next turn (like production does).
function handicappedScience(side, science) {
  const multiplier = handicapFor(side);
  if (multiplier === 1) return science;
  const scaled = science * multiplier + (state.scienceCarry?.[side] || 0);
  const whole = Math.floor(scaled + 1e-9);
  state.scienceCarry = { ...state.scienceCarry, [side]: Math.max(0, scaled - whole) };
  return whole;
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
    closeFeed();
    if (compactHud()) {
      briefingOpen = false;
      goalsExpanded = false;
    }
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
  closeFeed();
  if (compactHud()) {
    briefingOpen = false;
    goalsExpanded = false;
  }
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
  const reach = humanReach(selectedBefore);
  const target = reach.get(key(cell.q, cell.r)) || null;
  const movingIntoCity = cityOnCell && !humanOnCell && !!target;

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
  const inView = !state.fog || state.fog.human.visible.has(key(cell.q, cell.r));
  const botSeen = botOnCell && inView ? botOnCell : null;
  // M8: raiders and raider camps are targets too.
  const wildSeen = !botSeen && inView ? barbarianTargetAt(cell.q, cell.r) : null;
  const foe = botSeen || wildSeen;

  if (foe && dist === 1) {
    if (!canUnitAttack(selected)) {
      log(`${unitName(selected)}s cannot attack`, 'warn');
      return;
    }
    playAction({ type: 'attack', unitId: selected.id, targetId: foe.id }, 'human', 'player');
  } else if (target) {
    // Any hex in the movement ring, several hexes away for fast units. The
    // unit stays selected while it has moves left.
    const result = playAction({ type: 'move', unitId: selected.id, q: cell.q, r: cell.r }, 'human', 'player');
    if (!result.ok) log('Something blocks the way there', 'warn');
  } else {
    if (isCivilian(selected.unitType) && cityOnCell && cityOnCell.owner !== 'human' && dist === 1) {
      log(`${unitName(selected)}s cannot capture cities`, 'warn');
      return;
    }
    // Not a move: treat it as "put this unit down".
    deselectAll();
    return;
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

// A worker's order: start a road, farm or mine on its hex (rules.js checks
// it again). The worker stays selected so its card shows the job.
function improveWithSelected(id) {
  const selected = getSelectedHuman();
  if (!selected || selected.unitType !== 'worker') {
    log(`Select a ${unitDisplayName('human', 'worker')} first`, 'warn');
    return false;
  }
  if (!canGiveOrders() || selected.acted) return false;
  const reason = improveBlocker(state, selected, id, 'human');
  if (reason) {
    log(improveReasonText(id, reason), 'warn');
    return false;
  }
  const result = playAction({ type: 'improve', unitId: selected.id, improvement: id }, 'human', 'player');
  if (!result.ok) {
    log(improveReasonText(id, result.reason), 'warn');
    return false;
  }
  state.captureMode = false;
  emitGameEvent('work.started', { side: 'human' });
  syncUi();
  return true;
}

// Key I: the farm or the mine, whichever this hex takes.
function improveKeyTarget(unit) {
  const fits = ['farm', 'mine'].filter(id => !improveBlocker(state, unit, id, 'human'));
  return fits[0] || (state.mapByKey[key(unit.q, unit.r)]?.terrain === 'hill' ? 'mine' : 'farm');
}

function conquerTargetsFor(unit) {
  if (!unit || isCivilian(unit.unitType)) return 0;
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

// A worker busy on a job is not idle: it keeps working on its own.
function idleHumanUnits() {
  return state.humans.filter(u => u.alive && !u.acted && !isWorking(u));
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
  const result = playAction({ type: 'wait', unitId: selected.id }, 'human', 'player');
  state.captureMode = false;
  // M8: waiting with every move left is resting: +25% defence, and it heals.
  const rests = result.events?.some(ev => ev.type === 'waited' && ev.fortified);
  log(rests
    ? `Human ${unitName(selected)} fortifies: +25% defence, heals at the end of the turn`
    : `Human ${unitName(selected)} waits this turn`, '', { kind: 'move', side: 'human' });
  if (idleHumanUnits().length) selectNextUnit();
  else deselectAll();
}

// End Turn (M8): every human unit that was given no order this turn waits,
// as the AI's idle units do, so one left with all its moves fortifies
// (+25% defence) and heals when the round closes. The log names only the
// units that start resting now, not the ones still dug in.
function restIdleHumans() {
  if (!state.rules?.combat) return;
  let rested = 0;
  for (const unit of state.humans) {
    if (!unit.alive || unit.acted) continue;
    const already = !!unit.fortified;
    const result = applyAction(state, { type: 'wait', unitId: unit.id }, 'human');
    if (!already && result.events?.some(ev => ev.type === 'waited' && ev.fortified)) rested += 1;
  }
  if (rested) {
    const units = rested === 1 ? '1 idle unit fortifies' : `${rested} idle units fortify`;
    log(`${units}: +25% defence, heals at the end of the turn`, '', { toast: false, kind: 'move', side: 'human' });
  }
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
    refreshMoves(unit);
    unit.selected = false;
  }
  for (const unit of state.bots) refreshMoves(unit);
  state.selectedUnitId = null;
}

function completeTurnCycle(message) {
  // A hover tip from before the turn would be stale now.
  hidePathTip();
  // M8: units that rested all turn (fortified) heal before moves refresh.
  if (state.rules?.combat) {
    for (const side of ['human', 'bot']) healUnits(state, side);
  }
  resetTurnActors();
  state.turn += 1;
  updateDominion();
  updateBeacons();
  state.score = scoreBoard(state);
  const proof = buildProofSnapshot('turn');
  log(message(proof), 'ok', { kind: 'turn' });
  // Once per turn: name every human city whose production sits idle, and
  // count down the last turns before the score decides (M9).
  if (!checkVictory()) {
    logIdleCities();
    const limit = matchTurnLimit();
    const left = turnsLeft(state.turn, limit);
    if (left === 5) log(`5 turns left: when turn ${limit} ends, the higher score wins`, 'warn', { kind: 'turn' });
    else if (left === 1) log(`Last turn: when turn ${limit} ends, the higher score wins`, 'warn', { kind: 'turn' });
  }
  syncUi();
}

// Returns true when the match is over (a victory, or End Game pressed
// while the AI was thinking), so the caller stops the round.
// A unit with moves left after an action is asked again: up to
// AI_PROVIDER_CALLS times by the configured provider, then by the
// heuristic, never more than AI_STEPS_PER_UNIT decisions in all. A
// decision that applies nothing ends the unit's turn.
const AI_PROVIDER_CALLS = 3;
const AI_STEPS_PER_UNIT = 8;

async function runTeamAiTurns(ctx) {
  const teamKind = ctx.side;
  // With full motion in 3D the turn plays move by move (motion.js pacing);
  // otherwise it resolves at once, as before.
  // A skip lasts for the rest of the round (both teams in LLM vs LLM).
  pacer = aiPacing() ? createPacer(motion) : null;
  try {
    const roster = (teamKind === 'human' ? state.humans : state.bots).filter(u => u.alive);
    for (const unit of orderUnitsForAi(roster, teamKind, aiView(teamKind))) {
      for (let step = 0; step < AI_STEPS_PER_UNIT && unit.alive && !unit.acted; step++) {
        if (!state.inMatch) return true;
        // A worker on a job asks only the heuristic: it keeps working
        // unless a threat comes close.
        const local = isWorking(unit) ? 'work' : step >= AI_PROVIDER_CALLS ? 'cap' : false;
        const applied = await chooseAiAction(ctx, unit, { local });
        if (!state.inMatch || checkVictory()) return true;
        if (!applied) break;
      }
      if (unit.alive && !unit.acted) applyAction(state, { type: 'wait', unitId: unit.id }, teamKind);
    }
    return !state.inMatch;
  } finally {
    pacer = null;
  }
}

// One AI side's whole turn: research if idle, production for idle cities,
// the city phase (grow, build, research; a completed tech is picked again
// at once), then the units. Returns true when the match ended.
async function runAiSide(side) {
  const ctx = beginAiTurn(side);
  try {
    await aiResearch(ctx);
    if (!state.inMatch) return true;
    await aiProduction(ctx);
    if (!state.inMatch) return true;
    runCityPhase(side, { aiRun: true });
    invalidate();
    await aiResearch(ctx);
    if (!state.inMatch) return true;
    return await runTeamAiTurns(ctx);
  } finally {
    endAiTurn(ctx);
  }
}

let roundInFlight = false;
let startInFlight = false;

async function runSimulationRound() {
  state.phase = 'simulation';
  state.captureMode = false;
  syncUi();

  if (await runAiSide('human')) return;

  emitGameEvent('turn.botStarted');
  if (await runAiSide('bot')) return;

  if (!state.inMatch) return;
  if (runBarbarianTurn()) return;
  completeTurnCycle(proof => `Round ${state.turn}: ${formatModelLabel(state.selectedHumanModel)} vs ${formatModelLabel(state.selectedAI)} | ${proof.proofInputHash.slice(0, 14)}...`);
}

async function runBotTurn() {
  if (state.phase !== 'player') return;

  state.phase = 'bot';
  state.captureMode = false;
  syncUi();
  log(`Opponent turn: ${formatModelLabel(state.selectedAI)}`, '', { kind: 'turn', side: 'bot' });
  showTurnBanner('Bots are moving', 'bot');
  emitGameEvent('turn.botStarted');

  if (await runAiSide('bot')) return;
  if (!state.inMatch) return;
  if (runBarbarianTurn()) return;

  state.phase = 'player';
  completeTurnCycle(proof => `Turn ${state.turn} closed. Proof: ${proof.proofInputHash.slice(0, 14)}...`);
  finishBriefingRound();
  if (state.inMatch) showTurnBanner(`Turn ${state.turn}: your move`, 'human');
}

// M8: the barbarian phase, after the AI side(s) each round. Camps plant once
// from turn 8 (out of every side's sight when they can) and spawn raiders on
// a cadence set by the difficulty; raiders walk toward the nearest city,
// plunder an unguarded one and fight whoever stands next to them. Always
// barbarians.js's heuristic, never a provider call. Returns true when the
// match ended.
function runBarbarianTurn() {
  if (!state.inMatch || !state.rules?.combat) return false;
  const avoid = new Set();
  for (const side of ['human', 'bot']) for (const k of state.fog?.[side]?.visible || []) avoid.add(k);
  runBarbarianPhase(state, {
    turn: state.turn,
    mapSize: state.mapSize,
    difficulty: state.selectedDifficulty,
    avoid,
    onCamps: events => {
      refreshFog();
      for (const ev of events) {
        if (ev.type !== 'raider_spawned' || !inSight(ev.q, ev.r)) continue;
        pushFx({ type: 'spawn', unitId: ev.unitId });
        pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'hit', size: 0.9 });
        log(`Raiders ride out of a camp at ${ev.q},${ev.r}`, 'warn', { kind: 'combat', side: null });
      }
    },
    onAction: (action, events, unit) => {
      reportEvents(events, 'barbarian');
      refreshFog();
      queueActionFx(action, BARBARIAN, { events }, { q: unit.q, r: unit.r, path: null });
    },
  });
  invalidate();
  return !state.inMatch || checkVictory();
}

async function endPlayerTurn() {
  if (!state.inMatch || roundInFlight) return;
  roundInFlight = true;
  skipAiAnimation = false;
  roundPaced = animating3d() && motion === 'full';
  try {
    emitGameEvent('turn.ended');
    if (state.matchMode === 'llm-vs-llm') {
      await runSimulationRound();
      return;
    }
    if (state.phase !== 'player') return;
    briefingOpen = false;
    goalsExpanded = false;
    beginBriefingRound();
    restIdleHumans();
    runCityPhase('human');
    await runBotTurn();
  } finally {
    roundInFlight = false;
    roundPaced = false;
    syncUi();
    scheduleAutoPlay();
  }
}

// ---- LLM vs LLM auto-play (M7) ----------------------------------------------
// With auto-play on, rounds run back to back with a breather between them
// (longer when the round itself is not animated, so it can be followed);
// Pause lets the running round finish and stops there.
let autoPlay = false;
let autoPlayTimer = null;
const AUTO_PLAY_GAP_MS = { paced: 450, still: 900 };

function setAutoPlay(on) {
  const next = !!on && state.inMatch && state.matchMode === 'llm-vs-llm';
  if (next === autoPlay && (next || !autoPlayTimer)) return;
  const wasOn = autoPlay;
  autoPlay = next;
  clearTimeout(autoPlayTimer);
  autoPlayTimer = null;
  if (autoPlay) {
    log('Auto-play on: rounds run one after another. Pause stops after the current round.', '', { toast: false, kind: 'turn' });
    if (!roundInFlight) endPlayerTurn();
  } else if (wasOn && state.inMatch) {
    log(roundInFlight ? 'Auto-play paused: this round finishes, then the match waits.' : 'Auto-play paused.', '', { toast: false, kind: 'turn' });
  }
  syncUi();
}

function scheduleAutoPlay() {
  clearTimeout(autoPlayTimer);
  autoPlayTimer = null;
  if (!autoPlay) return;
  if (!state.inMatch || state.matchMode !== 'llm-vs-llm') {
    autoPlay = false;
    syncUi();
    return;
  }
  autoPlayTimer = setTimeout(() => {
    autoPlayTimer = null;
    if (autoPlay && state.inMatch && !roundInFlight) endPlayerTurn();
  }, animating3d() && motion === 'full' ? AUTO_PLAY_GAP_MS.paced : AUTO_PLAY_GAP_MS.still);
}

// Every way a match ends comes through here: Conquest, Dominion, a draw or
// a manual End Game. The phase becomes 'finished' and the banner always
// shows the outcome until the arena is reset.
function finishMatch(result, { winner = null, manual = false, reason = null, turn = null, ahead = null } = {}) {
  if (!state.inMatch) return false;
  state.inMatch = false;
  state.matchOver = true;
  state.outcome = result;
  // M9: the result goes into the last proof snapshot (tag 'end') and the
  // end screen; ux-model keeps the player's outcome.
  const endTurn = turn ?? state.turn;
  const why = reason || (manual ? 'ended' : 'conquest');
  // Ended from the menu: nobody won; `ahead` names the side leading on the
  // score (the end card's table and tie-break), null when level.
  if (why === 'ended') winner = null;
  state.victory = { winner: winner ?? null, reason: why, turn: endTurn, ...(why === 'ended' ? { ahead: ahead ?? null } : {}) };
  state.score = scoreBoard(state);
  briefingOpen = false;
  briefingRound = null;
  goalsExpanded = false;
  buildProofSnapshot('end');
  uxState = updateOutcome(uxState, playerResult(winner, state.matchMode) || 'draw', endTurn);
  autoPlay = false;
  clearTimeout(autoPlayTimer);
  autoPlayTimer = null;
  aiThinking = null;
  state.phase = 'finished';
  state.captureMode = false;
  state.selectedUnitId = null;
  state.cityCardId = null;
  state.setupOpen = false;
  state.humans.forEach(u => { u.selected = false; });
  showBanner(result, winner);
  syncUi();
  log(`Match finished: ${result}`, 'ok', { kind: 'turn', side: winner });
  emitGameEvent('match.finished', { result, winner, manual });
  reportEndGame();
  return true;
}

// The result banner keeps its full-area dim. Once a match is over it is the
// end screen (M9): the outcome, why, the final score and a timeline from
// the proof snapshots; otherwise (a failed map) just the message plate.
function showBanner(text, winner = null) {
  ui.resultPlate.textContent = text;
  ui.resultPlate.style.borderColor = winner === 'human' ? '#60a5fa' : winner === 'bot' ? '#f87171' : '#c8b893';
  const full = state.matchOver && !!state.victory;
  ui.endCard.dataset.mode = full ? 'full' : 'plain';
  // A match ended from the menu names the side ahead, but nobody won.
  ui.endCard.dataset.winner = (full && state.victory.reason === 'ended') ? 'none' : (winner || 'none');
  ui.endCard.dataset.reason = full ? state.victory.reason : '';
  if (full) renderEndCard();
  ui.endCard.hidden = false;
  ui.resultBanner.classList.add('show');
  endCardOpen = true;
}

function hideBanner() {
  ui.resultBanner.classList.remove('show');
  ui.resultPlate.textContent = '';
  ui.endCard.hidden = true;
  endCardOpen = false;
}

// ---- Goals, briefing and end screen (M9) -----------------------------------
// The goals strip shows the race on every victory track for both sides (the
// rival's cities and land only as far as the fog allows; era, Beacon,
// dominion streaks and score are public). The turn briefing lists up to
// three things that happened since the player's last turn. The end screen
// names the winner, the reason and the turn, with a timeline drawn from the
// proof snapshots. victory.js and briefing.js decide; this section draws.

let uxState = createUxState();
let goalsExpanded = false;
let briefingOpen = false;
// On a phone a new briefing opens as one line (the first item and how many
// more) so the player's cities and units stay in view; a tap opens it all.
let briefingCollapsed = false;
// Events of the round in progress (End turn to the next player turn).
let briefingRound = null;
let endCardOpen = false;
let goalsSignature = '';
let goalsDetailSignature = '';
let briefingSignature = '';
let pingTimer = null;
let pingHideTimer = null;

function winLabels() {
  return state.matchMode === 'llm-vs-llm'
    ? { human: 'LLM A Wins', bot: 'Opponent LLM Wins' }
    : { human: 'Humans Win', bot: 'Bots Win' };
}

function matchTurnLimit() {
  return state.turnLimit || turnLimitFor(state.mapSize);
}

// The turn the HUD shows: the last one played once the limit has passed.
function shownTurn() {
  const limit = matchTurnLimit();
  return limit ? Math.min(state.turn, limit) : state.turn;
}

// Phones (narrow or held sideways): the briefing makes way for the cards.
function compactHud() {
  try {
    return window.matchMedia('(max-width: 760px), (max-height: 540px)').matches;
  } catch {
    return false;
  }
}

// The victory toggles picked in the setup card (setup-model through
// victory.js).
function readVictoryToggles() {
  const choice = {};
  for (const button of ui.victoryToggles?.querySelectorAll('[data-victory]') || []) {
    choice[button.dataset.victory] = button.getAttribute('aria-pressed') !== 'false';
  }
  return victoryToggles(choice);
}

function victoryListText(victories = state.victories || victoryToggles()) {
  const names = VICTORY_IDS.filter(id => victories[id]).map(id => REASON_LABELS[id]);
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

function currentGoals() {
  const viewer = fogViewer();
  return goalsModel({
    scores: scoreBoard(state),
    shares: borderShares(),
    streaks: state.dominion,
    eras: { human: eraIndex(state.research.human.researched), bot: eraIndex(state.research.bot.researched) },
    beacons: state.beacons,
    turn: shownTurn(),
    turnLimit: matchTurnLimit(),
    victories: state.victories || victoryToggles(),
    intel: { human: !viewer || viewer === 'human', bot: !viewer || viewer === 'bot' },
    sighted: { human: sideIntel('human', viewer).cities, bot: sideIntel('bot', viewer).cities },
  });
}

function goalLongText(cell, side) {
  if (cell.values[side] == null) return '?';
  if (cell.id === 'science') {
    const left = cell.beacon[side];
    if (left != null) return left > 0 ? `Beacon ${left}` : 'Beacon done';
    return cell.era[side];
  }
  return cell.text[side];
}

function goalSentence(cell) {
  const name = side => sideLabel(side);
  const val = side => (cell.values[side] == null ? 'hidden by the fog' : goalLongText(cell, side));
  const off = cell.on ? '' : ' (off in this match)';
  switch (cell.id) {
    case 'conquest':
      return `Take every rival city${off}. Cities: ${name('human')} ${val('human')}, ${name('bot')} ${val('bot')}.`;
    case 'dominion':
      return `Hold ${cell.target}% of the land inside your borders for ${cell.hold} turns${off}. ${name('human')} ${val('human')} (${cell.streak.human}/${cell.hold}), ${name('bot')} ${val('bot')} (${cell.streak.bot}/${cell.hold}).`;
    case 'science':
      return `Research Deep Signal and keep a Beacon transmitting for ${BEACON_TURNS} turns${off}. ${name('human')}: ${val('human')}, ${name('bot')}: ${val('bot')}.`;
    default: {
      const left = cell.left;
      const when = left == null ? '' : left <= 1 ? ' This is the last turn.' : ` ${left} turns left.`;
      return `When turn ${cell.turnLimit} ends, the higher score wins: pop + 2 per tech + 3 per city + 10 per Beacon turn. ${name('human')} ${val('human')}, ${name('bot')} ${val('bot')}.${when}`;
    }
  }
}

function renderGoals() {
  // On a phone an open unit or city card gets the strip's room; the strip
  // comes back when the card closes.
  const cardOpen = compactHud() && (!ui.unitCard.hidden || !ui.cityCard.hidden);
  const show = (state.inMatch || state.matchOver) && state.mapCells.length > 0 && !cardOpen;
  ui.goalsStack.hidden = !show;
  if (!show) {
    goalsSignature = '';
    goalsDetailSignature = '';
    return;
  }
  const model = currentGoals();
  const signature = JSON.stringify([model, state.matchMode]);
  if (signature !== goalsSignature) {
    goalsSignature = signature;
    for (const cell of model.cells) {
      const node = ui.goalsStrip.querySelector(`[data-goal="${cell.id}"]`);
      if (!node) continue;
      node.toggleAttribute('data-off', !cell.on);
      for (const side of ['human', 'bot']) {
        const value = node.querySelector(`.gv.${side}`);
        const long = goalLongText(cell, side);
        if (value.textContent !== long) value.textContent = long;
        value.dataset.short = cell.values[side] == null ? '?' : cell.text[side];
        value.classList.toggle('unknown', cell.values[side] == null);
        const bar = node.querySelector(`.gb.${side}`);
        const fill = cell.fill[side];
        bar.classList.toggle('unknown', fill == null);
        bar.firstElementChild.style.width = `${fill == null ? 0 : Math.round(Math.min(1, Math.max(0, fill)) * 100)}%`;
      }
      if (cell.id === 'dominion') {
        const pips = node.querySelector('.goal-pips');
        for (const side of ['human', 'bot']) {
          const pip = pips.querySelector(`.pip.${side}`);
          pip.dataset.streak = String(cell.streak[side]);
          pip.style.setProperty('--streak', String(cell.streak[side] / cell.hold));
        }
        pips.hidden = !(cell.streak.human || cell.streak.bot);
      }
      if (cell.id === 'science') node.toggleAttribute('data-beacon', cell.beacon.human != null || cell.beacon.bot != null);
      if (cell.id === 'score') {
        node.querySelector('.goal-sub').textContent = cell.turnLimit ? `to turn ${cell.turnLimit}` : '';
        node.toggleAttribute('data-final', cell.left != null && cell.left <= 5 && state.inMatch);
      }
      node.title = `${cell.label}: ${goalSentence(cell)}`;
    }
  }
  ui.goalsStrip.setAttribute('aria-expanded', String(goalsExpanded));
  ui.goalsDetail.hidden = !goalsExpanded;
  if (goalsExpanded) {
    const detail = JSON.stringify([model, state.matchMode]);
    if (detail !== goalsDetailSignature) {
      goalsDetailSignature = detail;
      ui.goalsDetail.replaceChildren(...model.cells.map(cell => {
        const row = el('p', 'goal-line');
        row.dataset.goal = cell.id;
        row.toggleAttribute('data-off', !cell.on);
        row.append(el('strong', '', cell.label), document.createTextNode(` ${goalSentence(cell)}`));
        return row;
      }));
    }
  } else {
    goalsDetailSignature = '';
  }
}

function setGoalsExpanded(open) {
  goalsExpanded = !!open;
  syncUi();
}

// ---- Turn briefing ----

// Rivals, raiders and camps the player sees now, nearest to one of the
// player's cities first.
function foesInView() {
  const visible = state.fog?.human?.visible;
  if (!visible) return [];
  const own = citiesOf('human');
  const out = [];
  const add = (id, what, q, r) => {
    if (!visible.has(key(q, r))) return;
    let near = null;
    let dist = Infinity;
    for (const city of own) {
      const d = hexDistance(city.q, city.r, q, r);
      if (d < dist) {
        dist = d;
        near = city;
      }
    }
    out.push({ key: id, what, q, r, near: near && dist <= 6 ? near.name : '', dist });
  };
  for (const unit of state.bots) if (unit.alive) add(`unit:${unit.id}`, `Rival ${unitName(unit)}`, unit.q, unit.r);
  for (const unit of state.barbarians || []) if (unit.alive) add(`raider:${unit.id}`, 'Raider', unit.q, unit.r);
  for (const camp of state.camps || []) add(`camp:${camp.id}`, 'Raider camp', camp.q, camp.r);
  for (const city of citiesOf('bot')) add(`city:${city.id}`, `Rival city ${city.name}`, city.q, city.r);
  return out.sort((a, b) => a.dist - b.dist);
}

function nearestOwnCityName(q, r) {
  let best = null;
  let dist = Infinity;
  for (const city of citiesOf('human')) {
    const d = hexDistance(city.q, city.r, q, r);
    if (d < dist) {
      dist = d;
      best = city;
    }
  }
  return best && dist <= 6 ? best.name : '';
}

function beginBriefingRound() {
  briefingRound = state.matchMode === 'human-vs-llm' ? { events: [], before: foesInView() } : null;
}

function noteBriefing(event) {
  if (briefingRound) briefingRound.events.push(event);
}

function setBriefing(items) {
  state.briefing = items;
  briefingOpen = items.length > 0;
  briefingCollapsed = briefingOpen && compactHud();
  briefingSignature = '';
}

function setBriefingCollapsed(collapsed) {
  briefingCollapsed = !!collapsed;
  syncUi();
}

function finishBriefingRound() {
  if (!briefingRound) return;
  const round = briefingRound;
  briefingRound = null;
  if (!state.inMatch) return;
  const sighted = newlySighted(round.before, foesInView())
    .map(foe => ({ kind: 'sighted', what: foe.what, near: foe.near, q: foe.q, r: foe.r }));
  setBriefing(buildBriefing([...round.events, ...sighted]));
}

// Turn 1: where to start, and how the match is won.
function introBriefing() {
  const events = [];
  const settler = state.humans.find(unit => unit.alive && unit.unitType === 'settler');
  const capital = citiesOf('human')[0];
  if (settler) events.push({ kind: 'intro', text: `Found a second city with your ${unitName(settler)}`, focus: 'unit', id: settler.id, q: settler.q, r: settler.r });
  if (capital) events.push({ kind: 'intro', text: `Pick what ${capital.name} builds`, focus: 'city', id: capital.id, q: capital.q, r: capital.r });
  const ways = victoryListText();
  events.push({
    kind: 'intro',
    text: ways ? `Win by ${ways}, or lead the score at turn ${matchTurnLimit()}` : `Lead the score when turn ${matchTurnLimit()} ends`,
    focus: 'goals',
  });
  return buildBriefing(events);
}

function closeBriefing() {
  if (!briefingOpen) return;
  briefingOpen = false;
  syncUi();
}

const BRIEF_GO_TITLE = {
  hex: 'Show it on the map',
  research: 'Open the research menu',
  city: 'Open the city',
  unit: 'Select the unit',
  goals: 'Show the victory tracks',
};

function renderBriefing() {
  const items = state.briefing || [];
  const show = briefingOpen && items.length > 0 && state.inMatch && state.matchMode === 'human-vs-llm';
  ui.briefing.hidden = !show;
  if (!show) {
    briefingSignature = '';
    return;
  }
  const collapsed = briefingCollapsed && compactHud();
  ui.briefing.toggleAttribute('data-collapsed', collapsed);
  ui.btnBriefingPeek.hidden = !collapsed;
  ui.btnBriefingPeek.setAttribute('aria-expanded', String(!collapsed));
  const signature = JSON.stringify([state.turn, items]);
  if (signature === briefingSignature) return;
  briefingSignature = signature;
  ui.briefingTitle.textContent = state.turn <= 1 ? 'Your first turn' : `Turn ${state.turn}: since your last turn`;
  const first = items[0];
  ui.btnBriefingPeek.dataset.kind = first.kind === 'intro' ? `intro-${first.focus || 'info'}` : first.kind;
  ui.btnBriefingPeek.querySelector('.brief-peek-text').textContent = first.text;
  const more = ui.btnBriefingPeek.querySelector('.brief-peek-more');
  more.textContent = items.length > 1 ? `+${items.length - 1}` : '';
  more.hidden = items.length < 2;
  ui.btnBriefingPeek.title = `${ui.briefingTitle.textContent}: show ${items.length > 1 ? `all ${items.length} lines` : 'the line'}`;
  ui.btnBriefingPeek.setAttribute('aria-label', `${ui.briefingTitle.textContent}. ${first.text}${items.length > 1 ? `, and ${items.length - 1} more` : ''}. Show the briefing.`);
  ui.briefingList.replaceChildren(...items.map((item, index) => {
    const li = el('li');
    const button = el('button', 'brief-item');
    button.type = 'button';
    button.dataset.brief = String(index);
    button.dataset.kind = item.kind === 'intro' ? `intro-${item.focus || 'info'}` : item.kind;
    button.style.setProperty('--i', String(index));
    button.title = BRIEF_GO_TITLE[item.focus] || item.text;
    button.append(el('span', 'brief-icon'), el('span', 'brief-text', item.text));
    if (item.focus) button.append(el('span', 'brief-go'));
    li.appendChild(button);
    return li;
  }));
}

// A gold ring over a hex for a moment (both views), after the camera moved.
function showFocusPing(q, r) {
  const at = hexToClient(q, r);
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return;
  const box = arenaWrap.getBoundingClientRect();
  ui.focusPing.style.transform = `translate(${Math.round(at.x - box.left)}px, ${Math.round(at.y - box.top)}px)`;
  ui.focusPing.hidden = false;
  ui.focusPing.classList.remove('go');
  void ui.focusPing.offsetWidth;
  ui.focusPing.classList.add('go');
  clearTimeout(pingHideTimer);
  pingHideTimer = setTimeout(() => { ui.focusPing.hidden = true; }, 1500);
}

function focusHex(q, r) {
  const r3 = activeRenderer;
  if (!r3) return;
  let ms = 0;
  if (r3.camera?.glideTo) ms = r3.camera.glideTo(q, r, 420, { zone: 0.42 }) || 0;
  else r3.camera?.centerOnHex(q, r);
  pushFx({ type: 'pulse', q, r, tone: 'gold', size: 1.3 });
  invalidate();
  clearTimeout(pingTimer);
  pingTimer = setTimeout(() => showFocusPing(q, r), ms + 40);
}

function focusBriefingItem(index) {
  const item = state.briefing?.[index];
  if (!item) return;
  if (item.focus === 'research') {
    openResearchMenu();
    return;
  }
  if (item.focus === 'goals') {
    setGoalsExpanded(true);
    return;
  }
  if (item.focus === 'city') {
    const city = getCityById(item.id);
    if (city) {
      centerIfOffscreen(city.q, city.r);
      selectCity(city);
      return;
    }
  }
  if (item.focus === 'unit') {
    const unit = getUnitById(item.id);
    if (unit?.alive && unit.kind === 'human' && canGiveOrders()) {
      selectUnit(unit, { center: true });
      return;
    }
  }
  if (item.q != null && item.r != null) focusHex(item.q, item.r);
}

// ---- End screen ----

function endReasonText(victory) {
  const winner = victory.winner;
  const loser = winner === 'human' ? 'bot' : 'human';
  const scores = state.score || scoreBoard(state);
  switch (victory.reason) {
    case 'conquest':
      return winner
        ? `${sideLabel(loser)} had no city and no ${unitDisplayName(loser, 'settler')} left.`
        : 'Both sides lost every city and settler.';
    case 'science':
      return winner
        ? `${sideLabel(winner)} kept a Beacon transmitting for ${BEACON_TURNS} turns.`
        : `Both Beacons finished transmitting on the same turn.`;
    case 'dominion':
      return `${sideLabel(winner)} held ${Math.round(DOMINION_SHARE * 100)}% of the land inside their borders for ${DOMINION_HOLD_TURNS} turns.`;
    case 'score': {
      const a = scores.human.total;
      const b = scores.bot.total;
      if (!winner) return `Turn ${victory.turn} was the last, and the score was level on every tie-break (${a} to ${b}).`;
      const w = scores[winner].total;
      const l = scores[loser].total;
      if (w !== l) return `Turn ${victory.turn} was the last: ${sideLabel(winner)} led the score ${w} to ${l}.`;
      return `Turn ${victory.turn} was the last: level at ${w}, decided by the tie-break (cities, then techs, then pop).`;
    }
    case 'ended':
      return 'Ended from the menu before either side won; the side ahead is named, but it does not count as a win.';
    default:
      return '';
  }
}

function endKickerText(victory) {
  if (victory.reason === 'ended') return `Ended on turn ${victory.turn}`;
  if (state.matchMode !== 'human-vs-llm') {
    return victory.winner ? `${sideLabel(victory.winner)} won on turn ${victory.turn}` : `Draw on turn ${victory.turn}`;
  }
  return describeOutcome(uxState);
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

const TIMELINE_MARK_TEXT = {
  era: mark => `${sideLabel(mark.side)} reached the ${mark.era} era`,
  beacon: mark => `${sideLabel(mark.side)} lit the Beacon`,
  lost: mark => `${sideLabel(mark.side)} lost a city`,
};

function renderTimeline() {
  const t = timelineFrom(state.proofs);
  const W = 320;
  const H = 120;
  const pad = { l: 26, r: 10, t: 12, b: 20 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const first = t.points[0]?.turn ?? 1;
  const last = t.points.at(-1)?.turn ?? first;
  const span = Math.max(1, last - first);
  const x = turn => pad.l + ((turn - first) / span) * plotW;
  const y = value => pad.t + plotH - (value / t.top) * plotH;
  const children = [];
  const defs = svg('defs');
  for (const side of ['human', 'bot']) {
    const grad = svg('linearGradient', { id: `tl-${side}`, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.append(svg('stop', { offset: '0%', class: `tl-stop-${side}`, 'stop-opacity': 0.42 }), svg('stop', { offset: '100%', class: `tl-stop-${side}`, 'stop-opacity': 0 }));
    defs.appendChild(grad);
  }
  children.push(defs);
  for (const f of [0, 0.5, 1]) {
    children.push(svg('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + plotH * f, y2: pad.t + plotH * f, class: 'tl-grid' }));
  }
  const label = (text, attrs) => {
    const node = svg('text', attrs);
    node.textContent = text;
    return node;
  };
  children.push(label(String(t.top), { x: pad.l - 5, y: pad.t + 4, class: 'tl-axis', 'text-anchor': 'end' }));
  children.push(label('0', { x: pad.l - 5, y: pad.t + plotH + 3, class: 'tl-axis', 'text-anchor': 'end' }));
  children.push(label(`Turn ${first}`, { x: pad.l, y: H - 5, class: 'tl-axis', 'text-anchor': 'start' }));
  // The last snapshot is taken as the final turn closes: name that turn.
  const lastTurn = state.victory ? Math.min(last, state.victory.turn) : last;
  children.push(label(`Turn ${lastTurn}`, { x: W - pad.r, y: H - 5, class: 'tl-axis', 'text-anchor': 'end' }));
  if (t.points.length >= 2) {
    for (const side of ['bot', 'human']) {
      const pts = t.points.map(p => `${x(p.turn).toFixed(1)},${y(p[side]).toFixed(1)}`);
      const area = `M${x(first).toFixed(1)},${(pad.t + plotH).toFixed(1)} L${pts.join(' L')} L${x(last).toFixed(1)},${(pad.t + plotH).toFixed(1)} Z`;
      children.push(svg('path', { d: area, class: `tl-area ${side}`, fill: `url(#tl-${side})` }));
      children.push(svg('polyline', { points: pts.join(' '), class: `tl-line ${side}`, pathLength: 100 }));
    }
  }
  for (const mark of t.marks) {
    const point = t.points.find(p => p.turn === mark.turn);
    if (!point) continue;
    const dot = svg('circle', { cx: x(mark.turn).toFixed(1), cy: y(point[mark.side]).toFixed(1), r: mark.kind === 'beacon' ? 4.5 : 3.5, class: `tl-mark ${mark.side} ${mark.kind}` });
    const title = svg('title');
    title.textContent = `Turn ${mark.turn}: ${TIMELINE_MARK_TEXT[mark.kind](mark)}`;
    dot.appendChild(title);
    children.push(dot);
  }
  if (t.points.length) {
    const end = t.points.at(-1);
    for (const side of ['human', 'bot']) children.push(svg('circle', { cx: x(end.turn).toFixed(1), cy: y(end[side]).toFixed(1), r: 3, class: `tl-end ${side}` }));
  }
  ui.endTimeline.replaceChildren(...children);
  // One snapshot draws no line: the figure waits for a second turn.
  ui.endTimeline.closest('figure').hidden = t.points.length < 2;
  ui.endMarks.replaceChildren(...t.marks.slice(0, 4).map(mark => {
    const chip = el('span', `tl-chip ${mark.side} ${mark.kind}`, `Turn ${mark.turn}: ${TIMELINE_MARK_TEXT[mark.kind](mark)}`);
    return chip;
  }));
  ui.endMarks.hidden = t.marks.length === 0;
}

function renderEndCard() {
  const victory = state.victory;
  if (!victory) return;
  ui.endKicker.textContent = endKickerText(victory);
  ui.endReason.textContent = endReasonText(victory);
  const scores = state.score || scoreBoard(state);
  const head = el('tr');
  for (const text of ['', 'Cities', 'Pop', 'Techs', 'Beacon', 'Score']) head.appendChild(el('th', text === 'Pop' || text === 'Techs' || text === 'Beacon' ? 'opt' : '', text));
  const thead = el('thead');
  thead.appendChild(head);
  const tbody = el('tbody');
  for (const side of ['human', 'bot']) {
    const s = scores[side];
    const row = el('tr', side);
    if (victory.winner === side && victory.reason !== 'ended') row.classList.add('won');
    const name = el('th', 'side-name', sideLabel(side));
    name.scope = 'row';
    row.append(name, el('td', '', String(s.cities)), el('td', 'opt', String(s.pop)), el('td', 'opt', String(s.techs)), el('td', 'opt', `${s.beaconTurns}/${BEACON_TURNS}`), el('td', 'total', String(s.total)));
    tbody.appendChild(row);
  }
  ui.endScores.replaceChildren(thead, tbody);
  renderTimeline();
}

// The proof snapshots as a JSON download (menu and end screen).
function exportProofs() {
  if (!state.proofs.length) {
    log('No proofs yet. Start match or click Generate Proof.', 'warn');
    return false;
  }
  const blob = new Blob([JSON.stringify({
    game: 'human-vs-bots',
    mode: 'turn-based-4x',
    walletless: state.walletless,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent.provider,
    difficulty: state.selectedDifficulty,
    seed: state.seed,
    mapSize: state.mapSize,
    rulesVersion: RULES_VERSION,
    turnLimit: matchTurnLimit(),
    victories: state.victories || victoryToggles(),
    result: state.victory ? { ...state.victory, score: state.score ? { human: state.score.human.total, bot: state.score.bot.total } : null } : null,
    proofs: state.proofs,
  }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `human-vs-bots-proofs-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  log(`Exported ${state.proofs.length} proof snapshots`, 'ok');
  return true;
}

// end_game on the (mocked) hub contract for every match with a wallet.
let lastEndGame = null;
async function reportEndGame() {
  if (state.walletless || !state.victory) return;
  const score = state.score ? { human: state.score.human.total, bot: state.score.bot.total } : null;
  const payload = { winner: state.victory.winner, reason: state.victory.reason, turn: state.victory.turn, score };
  if (state.victory.reason === 'ended') payload.ahead = state.victory.ahead ?? null;
  const tx = await StellarGameService.end_game(payload);
  lastEndGame = tx.result;
  log(`end_game sent: ${tx.txHash}`, 'ok');
  syncUi();
}

// Payoffs for the End turn button: the next build in each of the player's
// cities and the research, in whole turns.
function payoffItems() {
  const own = citiesOf('human');
  const items = [];
  for (const city of own) {
    const head = city.queue.items[0];
    if (!head) continue;
    const prod = cityEconomy(city, state.mapByKey, own.length).totalYields.prod;
    const progress = Math.min(head.cost, (city.queue.progress || 0) + (city.prodBonus || 0));
    const turns = turnsToBuild(head.cost, progress, prod);
    if (turns != null) items.push({ label: head.label, turns: Math.max(1, turns) });
  }
  const research = state.research.human;
  if (research.current) {
    const tech = findTech(research.current);
    const turns = turnsToResearch(research.current, research.progress, scienceIncome('human') * FAST_SCIENCE);
    if (tech && turns != null) items.push({ label: tech.name, turns: Math.max(1, turns) });
  }
  return items;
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
    const out = activeRenderer.render(buildFrame(), info);
    positionCards();
    // Running animations ask for the next frame; idle life (water, smoke,
    // clouds, breathing units) is redrawn at a lower rate.
    if (out?.active) scheduler.invalidate();
    else if (out?.ambient) scheduleAmbient();
  },
});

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
      // A worker on a job is busy, not spent: it keeps its colours.
      acted: !!unit.acted && !isWorking(unit),
      onCity: !!state.cityByPos[key(unit.q, unit.r)],
      // A job in progress: { improvement, turnsLeft, turns }.
      working: isWorking(unit)
        ? { improvement: unit.task.improvement, turnsLeft: unit.task.turnsLeft, turns: IMPROVEMENTS[unit.task.improvement].turns }
        : null,
      level: unit.level || 1,
      fortified: !!unit.fortified,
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
      label: 'Raider',
      tier: 1,
      hpPct: Math.max(0, unit.hp) / unit.hpMax,
      damaged: unit.hp < unit.hpMax,
      selected: false,
      acted: false,
      onCity: false,
      working: null,
      level: unit.level || 1,
      fortified: false,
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
      name: city.name,
      capital: !!city.capital,
      pop: city.pop,
      era: eraIndex(state.research[city.owner]?.researched || []),
      idle: isIdleHumanCity(city),
      selected: state.selectedCityId === city.id,
    })),
    units,
    // Roads, farms and mines as the viewer knows them (fog memory for hexes
    // out of sight): Map key -> work code ('r', 'f', 'm', 'rf', 'rm').
    works: known.works,
    worksSignature: known.signature,
    // M8: raider camps as the viewer knows them (remembered ones dimmed) and
    // resources on every hex it has seen.
    camps,
    campsSignature: camps.map(c => `${c.id}:${c.q},${c.r}:${c.remembered ? 'm' : Math.round(c.hpPct * 20)}:${c.guarded ? 1 : 0}`).join(';'),
    resources: resources.list,
    resourcesSignature: resources.signature,
    highlights: computeHighlights(),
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
  renderFeed();
  renderBudgetPanel();
  renderGoals();
  renderBriefing();
  // The status line can wrap (more pills since M7): messages and notes
  // under it follow its height. M9: the goals strip and the briefing sit
  // under it (at the bottom on short screens), and --status-h then covers
  // them too, so messages and notes go below them.
  const statusH = ui.hudStatus.offsetHeight;
  if (statusH && statusH !== lastStatusH) {
    lastStatusH = statusH;
    ui.hud.style.setProperty('--status-real-h', `${statusH}px`);
  }
  let topH = statusH;
  const stack = ui.goalsStack;
  if (stack && !stack.hidden && stack.offsetHeight && stack.offsetTop < ui.hud.clientHeight / 2) {
    topH = Math.max(statusH, stack.offsetTop + stack.offsetHeight - (ui.hudStatus.offsetTop || 8));
  }
  if (topH && topH !== lastTopH) {
    lastTopH = topH;
    ui.hud.style.setProperty('--status-h', `${topH}px`);
  }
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
  ui.difficultySelect.disabled = state.inMatch;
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
    .map(side => {
      const n = state.beacons[side].turnsLeft;
      return `${sideLabel(side)}: ${n > 0 ? `${n} ${n === 1 ? 'turn' : 'turns'} left` : 'transmission complete'}`;
    })
    .join(', ');
}

// The status pills. A side the viewer plays (or every side with the fog
// off) shows cities, units, land and era; the other side shows only what is
// in sight. Dominion streaks and Beacon countdowns are public warnings.
function renderStatus() {
  const phase = hudPhase();
  const limit = matchTurnLimit();
  ui.hudTurn.textContent = state.inMatch || state.matchOver ? (limit ? `Turn ${shownTurn()}/${limit}` : `Turn ${state.turn}`) : 'Setup';
  ui.hudTurn.toggleAttribute('data-final', state.inMatch && limit && turnsLeft(state.turn, limit) <= 5);
  ui.hudPhase.textContent = PHASE_TEXT[phase];
  ui.hudPhase.dataset.phase = phase;
  const shares = borderShares();
  const viewer = fogViewer();
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  for (const side of ['human', 'bot']) {
    const node = side === 'human' ? ui.hudHuman : ui.hudBot;
    // One name per side everywhere (LLM A / Opponent LLM when spectating).
    const name = sideLabel(side);
    const shortName = shortSideLabel(side);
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
      // turnsLeft counts down to a Science win; 0 means it already won.
      const n = beacon.turnsLeft;
      warnings.push(n > 0 ? `Beacon: ${n} ${n === 1 ? 'turn' : 'turns'} left` : 'Beacon: transmission complete');
      shortWarnings.push(n > 0 ? `Beacon ${n} left` : 'Beacon done');
    }
    const tail = warnings.length ? ` (${warnings.join(', ')})` : '';
    const shortTail = shortWarnings.length ? ` (${shortWarnings.join(', ')})` : '';
    let text;
    let short;
    if (intel.full) {
      const land = Math.round(shares[side] * 100);
      text = `${name}: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}, ${land}% land, `
        + `${eraName(state.research[side].researched)} era${tail}`;
      short = `${shortName} ${land}%${shortTail}`;
    } else {
      text = intel.cities || intel.units
        ? `${name} in sight: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}${tail}`
        : `${name}: none in sight${tail}`;
      short = `${shortName}: ${intel.cities + intel.units} in sight${shortTail}`;
    }
    if (node.textContent !== text) {
      node.textContent = text;
      node.title = text;
      // Phones show the short form.
      node.dataset.short = short;
    }
  }
  // The disclosed difficulty handicap (M7); nothing on normal.
  if (ui.hudHandicap) {
    const text = handicapText();
    const show = !!text && (state.inMatch || state.matchOver || state.setupOpen);
    ui.hudHandicap.hidden = !show;
    if (show && ui.hudHandicap.textContent !== text) {
      ui.hudHandicap.textContent = text;
      ui.hudHandicap.dataset.short = handicapText({ short: true });
      ui.hudHandicap.dataset.dir = (DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1) > 1 ? 'up' : 'down';
      ui.hudHandicap.title = `Difficulty ${state.selectedDifficulty}: ${text}. Units have the same stats on both sides; the handicap is in every proof.`;
    }
  }
}

// ---- Opponent feed, thinking, handicap and budget (M7) -------------------
// Every AI decision lands in a feed per side: the tag ([LLM] the provider's
// own pick, [auto] the heuristic standing in, [heuristic] when it is the
// chosen provider), the subject, the action and the stated reason. The feed
// is a <details> pill in the status line; it opens into a panel under it. In
// Human vs LLM it is the Opponent feed (unit orders out of the player's sight
// are counted, not shown); in LLM vs LLM each side has its own tab.

const FEED_TURNS = 12;
const FEED_ROWS_PER_TURN = 60;
const aiFeed = { human: [], bot: [] };
const aiLastTurn = { human: null, bot: null };
const feedUnread = { human: 0, bot: 0 };
let aiThinking = null;
let feedSide = 'bot';
let feedTimer = null;
let feedSignature = '';

function resetFeed() {
  aiFeed.human = [];
  aiFeed.bot = [];
  feedUnread.human = 0;
  feedUnread.bot = 0;
  aiThinking = null;
  feedSide = 'bot';
  scheduleFeedRender();
}

function feedGroup(side) {
  const list = aiFeed[side];
  let group = list[0];
  if (!group || group.turn !== state.turn) {
    group = { turn: state.turn, rows: [], hidden: { count: 0, auto: 0 }, summary: null };
    list.unshift(group);
    list.splice(FEED_TURNS);
  }
  return group;
}

function feedBeginTurn(side) {
  feedGroup(side);
  scheduleFeedRender();
}

function feedKind(action) {
  if (action?.type === 'produce') return 'produce';
  if (action?.type === 'research') return 'research';
  return 'unit';
}

function feedDecision(ctx, decision, { subject, description = null, applied = true, hidden = false, local = false }) {
  if (decision.source === 'none') return;
  const tagged = decisionTag(ctx, decision, local);
  const group = feedGroup(ctx.side);
  if (hidden) {
    group.hidden.count += 1;
    if (tagged.tag === 'auto') group.hidden.auto += 1;
  } else if (group.rows.length < FEED_ROWS_PER_TURN) {
    group.rows.push({
      tag: tagged.tag,
      note: tagged.note,
      subject,
      text: description || describeAction(decision.action, ctx.side),
      reason: decision.rationale || '',
      kind: feedKind(decision.action),
      failed: !!decision.action && !applied,
    });
  }
  feedUnread[ctx.side] += 1;
  scheduleFeedRender();
}

function feedEndTurn(side, summary) {
  feedGroup(side).summary = summary;
  scheduleFeedRender();
}

// The canonical one-line form of a feed row, e.g.
// [LLM] Relay Prime: produce Sentinel - "raiders east".
function feedLine(row) {
  const note = row.note ? ` (${row.note})` : '';
  const reason = row.reason ? ` - "${row.reason}"` : '';
  return `[${row.tag}] ${row.subject}: ${row.text}${note}${reason}`;
}

function setThinking(side, subject = null) {
  if (!side) {
    aiThinking = null;
  } else {
    let what = 'its units';
    if (subject?.kind === 'city') what = `${getCityById(subject.id)?.name || 'a city'}: production`;
    else if (subject?.kind === 'research') what = 'research';
    else if (subject?.kind === 'unit') {
      // Never name a unit the player cannot see (Human vs LLM).
      const unit = getUnitById(subject.id);
      what = unit && !feedHidesUnit(side, [unit]) ? `${unitName(unit)} #${unit.id}` : 'a unit';
    }
    aiThinking = { side, what };
  }
  renderThinking();
}

// The side whose feed the panel shows.
function shownFeedSide() {
  return state.matchMode === 'llm-vs-llm' ? feedSide : 'bot';
}

function aiTurnRunning() {
  return state.inMatch && roundInFlight && (state.phase === 'bot' || state.phase === 'simulation');
}

function renderThinking() {
  if (!ui.aiThinking) return;
  const running = aiTurnRunning();
  const on = running || !!aiThinking;
  ui.aiThinking.hidden = !on;
  ui.aiFeed?.classList.toggle('thinking', on);
  const now = feedNowText(on);
  // The open panel names what is being decided (touch has no tooltips).
  if (ui.aiFeedNow && ui.aiFeedNow.textContent !== now) ui.aiFeedNow.textContent = now;
  if (ui.aiFeedNow) ui.aiFeedNow.classList.toggle('busy', on);
  if (!on) return;
  const side = aiThinking?.side || (state.matchMode === 'llm-vs-llm' ? 'human' : 'bot');
  ui.aiThinkingText.textContent = 'thinking';
  ui.aiThinking.dataset.side = side;
  ui.aiThinking.title = now;
}

// "Bots are deciding: Node Prime: production", or who the feed is about.
function feedNowText(on) {
  const spectating = state.matchMode === 'llm-vs-llm';
  if (on) {
    const side = aiThinking?.side || (spectating ? 'human' : 'bot');
    const verb = side === 'bot' && !spectating ? 'are' : 'is';
    return aiThinking ? `${sideLabel(side)} ${verb} deciding: ${aiThinking.what}` : `${sideLabel(side)} ${verb} playing`;
  }
  return spectating ? 'Both sides\' decisions, newest first' : `${sideLabel('bot')}' decisions, newest first`;
}

function closeFeed({ focusPill = false } = {}) {
  if (!ui.aiFeed?.open) return;
  ui.aiFeed.open = false;
  if (focusPill) ui.aiFeed.querySelector('summary')?.focus();
}

// Anchors the open panel under its pill, inside the viewport, clear of the
// map tools column and above the turn dock.
function positionFeedPanel() {
  const panel = ui.aiFeedPanel;
  if (!panel || !ui.aiFeed.open) return;
  panel.style.left = '';
  panel.style.width = '';
  panel.style.maxHeight = '';
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const pill = ui.aiFeed.getBoundingClientRect();
  const edge = 8;
  let maxRight = vw - edge;
  const tools = ui.mapTools?.getBoundingClientRect();
  if (tools && tools.width && getComputedStyle(ui.mapTools).display !== 'none') maxRight = Math.min(maxRight, tools.left - 6);
  const room = Math.max(220, maxRight - edge);
  const width = Math.min(panel.getBoundingClientRect().width, room);
  // Right-align under a pill past the middle of the screen, else left-align.
  let left = pill.left + pill.width / 2 > vw / 2 ? pill.right - width : pill.left;
  left = Math.max(edge, Math.min(left, maxRight - width));
  panel.style.width = `${Math.round(width)}px`;
  panel.style.left = `${Math.round(left - pill.left)}px`;
  const top = pill.bottom + 6;
  const dock = ui.turnDock?.getBoundingClientRect();
  const bottom = dock && dock.height ? Math.min(vh - edge, dock.top - 8) : vh - edge;
  const cssMax = parseFloat(getComputedStyle(panel).maxHeight) || Infinity;
  // At least the header and a row or two (the list scrolls).
  panel.style.maxHeight = `${Math.round(Math.max(96, Math.min(cssMax, bottom - top)))}px`;
}

function scheduleFeedRender() {
  if (feedTimer) return;
  feedTimer = setTimeout(() => {
    feedTimer = null;
    renderFeed();
  }, 40);
}

function feedRowNode(row) {
  const li = el('li', `feed-row feed-${row.kind}${row.failed ? ' failed' : ''}`);
  li.dataset.tag = row.tag;
  li.title = feedLine(row);
  const tag = el('span', 'feed-tag', row.tag);
  const main = el('span', 'feed-main');
  main.append(el('b', 'feed-subject', row.subject), document.createTextNode(` ${row.text}`));
  if (row.note) main.append(el('em', 'feed-note', ` (${row.note})`));
  li.append(tag, main);
  if (row.reason) li.append(el('q', 'feed-reason', row.reason));
  return li;
}

function feedTurnSummary(summary) {
  if (!summary) return '';
  if (!summary.llm) return 'heuristic, no API calls';
  const secs = (summary.ms / 1000).toFixed(1);
  const parts = [`${summary.calls}/${summary.maxCalls} calls`, `${secs}/${Math.round(summary.maxMs / 1000)} s`];
  if (summary.auto) parts.push(`${summary.auto} auto`);
  return parts.join(', ');
}

function renderFeed() {
  if (!ui.aiFeed) return;
  const show = state.inMatch || (state.matchOver && (aiFeed.bot.length || aiFeed.human.length));
  ui.aiFeed.hidden = !show;
  renderThinking();
  if (!show) {
    feedSignature = '';
    if (ui.aiFeed.open) ui.aiFeed.open = false;
    return;
  }
  const side = shownFeedSide();
  const spectating = state.matchMode === 'llm-vs-llm';
  ui.aiFeedTitle.textContent = spectating ? 'AI feed' : 'Opponent';
  ui.aiFeedTabs.hidden = !spectating;
  for (const tab of ui.aiFeedTabs.querySelectorAll('[data-feed-side]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.feedSide === side));
    tab.textContent = sideLabel(tab.dataset.feedSide);
  }
  // The pill: the newest visible line on wide screens, an unread count.
  const groups = aiFeed[side];
  const latest = groups.find(g => g.rows.length)?.rows.at(-1) || null;
  // The pill keeps a fixed width on wide screens: an empty feed shows a
  // placeholder instead of collapsing.
  ui.aiFeedLatest.textContent = latest ? `${latest.subject}: ${latest.text}` : 'no decisions yet';
  ui.aiFeedLatest.hidden = false;
  ui.aiFeedLatest.dataset.tag = latest?.tag || 'none';
  // Opening the feed marks it read: both sides when spectating (the badge
  // counts both).
  if (ui.aiFeed.open) {
    if (spectating) { feedUnread.human = 0; feedUnread.bot = 0; } else feedUnread[side] = 0;
  }
  const unread = spectating ? feedUnread.human + feedUnread.bot : feedUnread.bot;
  // During auto-play lines pour in; a small cap keeps the badge meaningful.
  const cap = autoPlay ? 9 : 99;
  ui.aiFeedCount.textContent = unread > cap ? `${cap}+` : String(unread);
  ui.aiFeedCount.hidden = ui.aiFeed.open || unread === 0;
  ui.aiFeed.querySelector('summary')?.setAttribute('aria-label', `${spectating ? 'AI feed' : 'Opponent feed'}${unread ? `, ${unread} new` : ''}`);
  if (ui.aiFeedFog) ui.aiFeedFog.hidden = spectating || !state.fog?.human;
  if (!ui.aiFeed.open) return;
  // The legend explains only the tags this feed shows, so it stays short.
  const shownTags = new Set(groups.flatMap(g => g.rows.map(r => r.tag)));
  for (const item of ui.aiFeedPanel.querySelectorAll('[data-key]')) item.hidden = !shownTags.has(item.dataset.key);
  positionFeedPanel();

  const signature = JSON.stringify([side, groups.map(g => [g.turn, g.rows.length, g.hidden.count, !!g.summary])]);
  if (signature === feedSignature) return;
  feedSignature = signature;
  const nodes = groups.map(group => {
    const li = el('li', 'feed-turn');
    const head = el('div', 'feed-turn-head');
    head.append(el('span', 'feed-turn-label', `Turn ${group.turn}`));
    const summary = feedTurnSummary(group.summary);
    if (summary) head.append(el('span', 'feed-budget', summary));
    const rows = el('ol', 'feed-rows');
    rows.append(...group.rows.map(feedRowNode));
    if (group.hidden.count) {
      // No number: a count of hidden orders would give away the army size.
      const hiddenRow = el('li', 'feed-row feed-hidden', group.rows.length ? 'Other orders out of sight' : 'Orders out of sight');
      hiddenRow.dataset.tag = 'hidden';
      rows.append(hiddenRow);
    }
    if (!group.rows.length && !group.hidden.count) rows.append(el('li', 'feed-row feed-empty', group.summary ? 'Nothing to decide.' : 'Deciding...'));
    li.append(head, rows);
    return li;
  });
  if (!nodes.length) nodes.push(el('li', 'feed-turn feed-empty', 'No decisions yet: they appear here as the AI plays.'));
  ui.aiFeedList.replaceChildren(...nodes);
}

// The budget fields and the last AI turn's numbers in the AI panel.
function renderBudgetPanel() {
  if (!ui.aiBudgetCalls) return;
  if (document.activeElement !== ui.aiBudgetCalls) ui.aiBudgetCalls.value = String(state.aiBudget.maxCalls);
  if (document.activeElement !== ui.aiBudgetSeconds) ui.aiBudgetSeconds.value = String(Math.round(state.aiBudget.maxMs / 1000));
  const llm = usesLlmProvider();
  ui.aiBudgetCalls.disabled = !llm;
  ui.aiBudgetSeconds.disabled = !llm;
  const parts = [];
  for (const side of ['human', 'bot']) {
    const last = aiLastTurn[side];
    if (!last) continue;
    if (!last.llm) {
      parts.push(`${sideLabel(side)}, turn ${last.turn}: heuristic, no calls`);
      continue;
    }
    const failed = last.fallbacks - last.timeouts;
    const bits = [`${last.calls} of ${last.maxCalls} calls`, `${(last.ms / 1000).toFixed(1)} of ${Math.round(last.maxMs / 1000)} s`];
    if (last.timeouts) bits.push(`${last.timeouts} timed out`);
    if (failed) bits.push(`${failed} failed`);
    if (last.auto) bits.push(`${last.auto} on auto`);
    parts.push(`${sideLabel(side)}, turn ${last.turn}: ${bits.join(', ')}`);
  }
  ui.aiBudgetLast.textContent = parts.length
    ? parts.join('. ')
    : llm ? 'No AI turn yet.' : 'The heuristic makes no provider calls, so it needs no budget.';
}

function applyBudgetFromUi() {
  state.aiBudget = clampBudget({ maxCalls: ui.aiBudgetCalls.value, maxMs: Number(ui.aiBudgetSeconds.value) * 1000 });
  renderBudgetPanel();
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
    // M9: what finishes soonest ('Archive in 1, Smeltery in 2').
    payoff: state.inMatch && manual ? payoffText(payoffItems()) : '',
  });
  // The label, plus the payoff on a second line inside the button.
  const turnSig = `${model.label}|${model.payoff || ''}`;
  if (ui.btnTurn.dataset.sig !== turnSig) {
    ui.btnTurn.dataset.sig = turnSig;
    const parts = [el('span', 'turn-label', model.label)];
    if (model.payoff) parts.push(el('span', 'turn-payoff', model.payoff));
    ui.btnTurn.replaceChildren(...parts);
    ui.btnTurn.classList.toggle('has-payoff', !!model.payoff);
  }
  ui.btnTurn.disabled = model.disabled;
  ui.btnTurn.dataset.tone = model.tone;
  ui.btnTurn.dataset.action = model.action || '';
  ui.btnTurn.classList.toggle('busy', !!model.busy);
  ui.btnTurn.title = model.action === 'end' ? `End the turn (Enter or E)${model.payoff ? `. Next: ${model.payoff}` : ''}` : '';
  // How many units can still act, as a badge (the label stays "End turn").
  if (model.action === 'end' && idleUnits > 0) ui.btnTurn.dataset.left = String(idleUnits);
  else delete ui.btnTurn.dataset.left;
  const note = autoPlay && state.inMatch ? 'Auto-play: rounds run on their own.' : model.note;
  ui.turnNote.textContent = note;
  ui.turnNote.hidden = !note;
  // While the setup card is open, its own Start button is the way in.
  ui.turnDock.hidden = !state.inMatch && state.setupOpen;

  const canPlay = canGiveOrders();
  const chips = [];
  // With a unit card open, its own Next unit button does this.
  if (canPlay && idleUnits > 0 && !getSelectedHuman()) {
    // "waiting" drops out on phones so the chips keep to one row.
    chips.push({ id: 'next', label: `Next unit (${idleUnits} waiting)`, parts: [`Next unit (${idleUnits}`, ' waiting', ')'], title: 'Select the next unit that can act (Space or N)' });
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
    // M9: the end screen comes back after a look at the map.
    if (state.matchOver && state.victory && !endCardOpen) chips.push({ id: 'results', label: 'Results', title: 'Show the end screen again' });
    chips.push({ id: 'setup', label: 'Match setup', title: 'Change the rival and the mode' });
  }
  if (state.inMatch && (state.phase === 'bot' || state.phase === 'simulation') && aiPacing()) {
    chips.push({ id: 'skip', label: 'Skip animation', title: 'Play the rest of this turn at once (tap the map or Esc)' });
  }
  // LLM vs LLM: rounds can run on their own (M7).
  if (state.inMatch && state.matchMode === 'llm-vs-llm') {
    chips.push(autoPlay
      ? { id: 'autoplay', label: 'Pause', title: 'Stop after the round that is running', pressed: true, cls: 'chip-auto' }
      : { id: 'autoplay', label: 'Auto-play', title: 'Run rounds one after another until you pause', pressed: false, cls: 'chip-auto' });
  }
  const signature = chips.map(chip => `${chip.id}|${chip.label}`).join('/');
  if (signature === dockSignature) return;
  dockSignature = signature;
  ui.dockChips.replaceChildren(...chips.map(chip => {
    const button = el('button', ['chip', chip.warn ? 'warn' : '', chip.cls || ''].filter(Boolean).join(' '), chip.parts ? '' : chip.label);
    if (chip.parts) button.append(document.createTextNode(chip.parts[0]), el('span', 'chip-more', chip.parts[1]), document.createTextNode(chip.parts[2]));
    button.type = 'button';
    button.title = chip.title;
    button.dataset.chip = chip.id;
    if (chip.pressed != null) button.setAttribute('aria-pressed', String(chip.pressed));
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
  const improvements = unit.unitType === 'worker'
    ? IMPROVEMENT_IDS.map(id => {
      const reason = improveBlocker(state, unit, id, 'human');
      return {
        id,
        label: IMPROVEMENTS[id].label,
        turns: IMPROVEMENTS[id].turns,
        reason: reason ? improveReasonText(id, reason) : null,
        effect: yieldText(id) || 'roads join for fast moves',
      };
    })
    : [];
  const task = isWorking(unit) ? { label: IMPROVEMENTS[unit.task.improvement].label, turnsLeft: unit.task.turnsLeft } : null;
  const model = unitCardModel({
    unit: { name: unitName(unit), kind: unit.kind, unitType: unit.unitType, acted: !!unit.acted, hpPct: unit.hp / unit.hpMax },
    canPlay: canGiveOrders(),
    foundReason: blocker ? (FOUND_REASON_TEXT[blocker] || 'Cannot found a city here.') : null,
    conquerTargets: conquerTargetsFor(unit),
    captureMode: state.captureMode,
    otherIdle: idleHumanUnits().filter(u => u.id !== unit.id).length,
    improvements,
    task,
  });
  // A card that was hidden stays invisible until the next frame places it,
  // so it never flashes in the corner.
  if (ui.unitCard.hidden) ui.unitCard.style.visibility = 'hidden';
  ui.unitCard.hidden = false;
  ui.unitCard.dataset.side = model.side;
  ui.unitCard.dataset.status = model.status;
  ui.unitCardTitle.textContent = model.title;
  const movesNow = Math.round((movesLeftOf(unit) / THIRDS) * 10) / 10;
  // M8: level and rest show next to HP.
  const rank = [unit.level > 1 ? `Lv ${unit.level}` : '', unit.fortified ? 'fortified' : ''].filter(Boolean).join(', ');
  ui.unitCardState.textContent = model.status === 'working'
    ? `Working: ${task.label}, ${turnsLabel(task.turnsLeft)}`
    : model.status === 'done'
      ? (rank ? `Done, ${rank}` : 'Done')
      : `HP ${Math.max(0, Math.round(unit.hp))}/${unit.hpMax}, moves ${movesNow}/${unit.mpMax / THIRDS}${rank ? `, ${rank}` : ''}`;
  ui.unitCardHp.style.width = `${Math.round(model.hpPct * 100)}%`;
  ui.unitCardHp.className = model.hpPct > 0.55 ? 'ok' : model.hpPct > 0.3 ? 'mid' : 'low';
  // M8: touch has no hover, so the card previews the fights next door: the
  // full line for one foe, a short line each for up to three (a tap on a
  // foe attacks it at once, so every one must be readable first).
  const foes = !unit.acted && canGiveOrders() && canUnitAttack(unit)
    ? getNeighbors(unit.q, unit.r).map(n => foeSeenAt(n.q, n.r)).filter(Boolean)
    : [];
  ui.unitCardHint.textContent = foes.length === 1
    ? attackPreviewText(unit, foes[0])
    : foes.length
      ? foes.slice(0, 3).map(foe => attackPreviewShort(unit, foe)).join('\n')
      : model.hint;
  ui.unitCardHint.classList.toggle('combat', foes.length > 0);
  ui.unitCardHint.dataset.foes = String(foes.length);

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
    if (action.detail) button.appendChild(el('span', 'btn-detail', action.detail));
    if (action.key && !action.icon) button.appendChild(el('kbd', '', action.key));
    button.title = [action.reason, action.key ? `Key: ${action.key}` : ''].filter(Boolean).join(' ');
    if (!action.enabled && action.reason) button.setAttribute('aria-label', `${action.label}: ${action.reason}`);
    return button;
  }));
}

let cityCardSignature = '';

// Farms, mines and roads on the 6 hexes a city works (its own hex is a road
// by itself and is not counted).
function cityWorks(city) {
  const out = { farms: 0, mines: 0, roads: 0 };
  for (const n of getNeighbors(city.q, city.r)) {
    const cell = state.mapByKey[key(n.q, n.r)];
    if (!cell) continue;
    if (cell.improvement === 'farm') out.farms += 1;
    else if (cell.improvement === 'mine') out.mines += 1;
    if (cell.road) out.roads += 1;
  }
  return out;
}

// M8: resources on the city hex and the 6 it works, with their yields.
function cityResources(city) {
  const out = [];
  for (const n of [{ q: city.q, r: city.r }, ...getNeighbors(city.q, city.r)]) {
    const cell = state.mapByKey[key(n.q, n.r)];
    const def = cell?.resource ? RESOURCE_DEFS[cell.resource] : null;
    if (def) out.push({ name: def.name, yield: resourceYieldText(cell.resource) });
  }
  return out;
}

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
  const resources = cityResources(city);
  const signature = JSON.stringify([
    city.id, city.owner, city.name, city.capital, city.pop, city.food, city.buildings,
    city.queue.items.map(item => item.id), city.queue.progress, economy.totalYields, economy.foodRequired,
    manageable, canPlay, state.inMatch, state.matchMode, suggestion && suggestion.itemId,
    city.queue.options.length, state.research.human, state.beacons, cityWorks(city),
    resources, city.prodBonus || 0,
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
  const works = cityWorks(city);
  if (works.farms || works.mines || works.roads) {
    const bits = [];
    if (works.farms) bits.push(`${works.farms} ${works.farms === 1 ? 'farm' : 'farms'}`);
    if (works.mines) bits.push(`${works.mines} ${works.mines === 1 ? 'mine' : 'mines'}`);
    if (works.roads) bits.push(`${works.roads} ${works.roads === 1 ? 'road' : 'roads'}`);
    const node = el('div', 'stat wide works');
    node.append(el('span', '', 'Improved land'), el('strong', '', bits.join(', ')));
    statNodes.push(node);
  }
  if (resources.length) {
    const node = el('div', 'stat wide resources');
    const text = resources.map(r => `${r.name} (${r.yield})`).join(', ');
    node.title = `Resources: ${text}`;
    node.append(el('span', '', 'Resources'), el('strong', '', text));
    statNodes.push(node);
  }
  if (city.prodBonus > 0) {
    const node = el('div', 'stat wide reward');
    node.title = `Camp reward: +${city.prodBonus} production for the next build`;
    node.append(el('span', '', 'Camp reward'), el('strong', '', `+${city.prodBonus} production for the next build`));
    statNodes.push(node);
  }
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
  // M9: the turn limit of the size picked, and the victory toggles.
  const size = normalizeMapSize(ui.mapSizeSelect.value);
  const limit = turnLimitFor(size);
  const ways = victoryListText(readVictoryToggles());
  const text = ways
    ? `${MAP_SIZES[size].label} map: ${limit} turns. Win by ${ways}, or lead the score when turn ${limit} ends.`
    : `${MAP_SIZES[size].label} map: ${limit} turns. With every victory off, the score at turn ${limit} decides.`;
  if (ui.setupLimit && ui.setupLimit.textContent !== text) ui.setupLimit.textContent = text;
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
// extra: more hexes the card must keep clear (a unit's neighbours and its
// whole movement ring, which reaches 2 hexes for fast units).
function clearArea(r, q, rr, lift, extra = []) {
  const anchor = r.anchorClient(q, rr, lift);
  if (!anchor || !anchor.visible || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  const pad = Math.max(12, anchor.scale || 30);
  const hexes = [r.anchorClient(q, rr, 0)];
  for (const hex of extra) hexes.push(r.anchorClient(hex.q, hex.r, 0));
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
    blocked: [hudBox(ui.turnDock), ...[...ui.mapTools.querySelectorAll('button')].map(hudBox), hudBox(ui.goalsStrip), hudBox(ui.goalsDetail), hudBox(ui.briefing)].filter(Boolean),
  };
}

// The six neighbours (attack and conquer targets) plus every hex of the
// unit's movement ring.
function unitClearHexes(unit) {
  const out = HEX_DIRS.map(([dq, dr]) => ({ q: unit.q + dq, r: unit.r + dr }));
  if (canGiveOrders()) for (const hex of humanReach(unit).values()) out.push(hex);
  return out;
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
    ? clearArea(r, target.q, target.r, ctx.lift.unit, unitClearHexes(target))
    : clearArea(r, target.q, target.r, ctx.lift.city);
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
  dodgeToasts();
}

// Phones show one message at the top of the map, right where a unit card
// often opens. While a card is up the message steps aside: held sideways
// (short screens) it moves beside the card, on the side with more room and
// clear of the map tools; upright it moves just below a card that covers
// its band, if that leaves it above the turn dock. Recomputed only when the
// card moves.
const TOAST_DODGE_MIN_PX = 180;
const TOAST_BAND_PX = 56;
let toastDodgeKey = '';

function dodgeToasts() {
  if (!ui.toasts) return;
  const card = ui.unitCard;
  const open = phoneToasts() && !card.hidden && card.style.visibility !== 'hidden';
  const box = open ? card.getBoundingClientRect() : null;
  const dodgeKey = box ? [box.left, box.top, box.right, box.bottom, innerWidth, innerHeight].map(Math.round).join(',') : '';
  if (dodgeKey === toastDodgeKey) return;
  toastDodgeKey = dodgeKey;
  const style = ui.toasts.style;
  style.left = '';
  style.top = '';
  style.transform = '';
  style.maxWidth = '';
  style.alignItems = '';
  delete ui.toasts.dataset.dodge;
  if (!box) return;
  const host = (ui.toasts.offsetParent || arenaWrap).getBoundingClientRect();
  let short = false;
  try { short = window.matchMedia('(max-height: 540px)').matches; } catch { short = false; }
  if (short) {
    const tools = ui.mapTools?.getBoundingClientRect();
    const rightEdge = (tools && tools.width ? tools.left : host.right) - host.left - 8;
    const rightStart = box.right - host.left + 8;
    const rightRoom = rightEdge - rightStart;
    const leftRoom = box.left - host.left - 16;
    if (Math.max(rightRoom, leftRoom) < TOAST_DODGE_MIN_PX) return;
    const [left, width] = rightRoom >= leftRoom ? [rightStart, rightRoom] : [8, leftRoom];
    style.left = `${Math.round(left)}px`;
    style.transform = 'none';
    style.maxWidth = `${Math.round(width)}px`;
    style.alignItems = 'flex-start';
    ui.toasts.dataset.dodge = 'card';
    return;
  }
  const bandTop = ui.toasts.getBoundingClientRect().top;
  if (box.bottom <= bandTop || box.top >= bandTop + TOAST_BAND_PX) return;
  const dock = ui.turnDock?.getBoundingClientRect();
  const below = box.bottom + 8;
  if (dock && dock.height && below + TOAST_BAND_PX > dock.top) return;
  style.top = `${Math.round(below - host.top)}px`;
  ui.toasts.dataset.dodge = 'card';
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

  const provider = createConfiguredAiProvider(sampleUnit.kind);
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
  // M9: turn limit and victories of the next match; no result, no briefing.
  state.turnLimit = turnLimitFor(state.mapSize);
  state.victories = readVictoryToggles();
  state.victory = null;
  state.score = null;
  lastEndGame = null;
  setBriefing([]);
  briefingRound = null;
  goalsExpanded = false;
  uxState = createUxState();
  state.matchMode = ui.modeSelect.value;
  state.selectedAI = ui.aiSelect.value;
  state.selectedHumanModel = ui.llmHumanSelect.value;
  state.selectedDifficulty = ui.difficultySelect.value;
  state.handicap = handicapRecord();
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  state.aiOpponent.connectionState = state.aiOpponent.provider === 'heuristic'
    ? 'Heuristic fallback ready'
    : `${aiProviderLabel()} configured`;
  setAutoPlay(false);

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
        // A tap while an opponent turn plays out skips the animation.
        if (aiPacing()) {
          skipAnimation();
          break;
        }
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
  // A press anywhere outside the open feed closes it. On the map itself that
  // press only closes the feed, so a dismissing tap never moves a unit.
  if (ui.aiFeed.open && !(event.target instanceof Element && event.target.closest('#aiFeed'))) {
    closeFeed();
    if (isMapSurface(event)) return;
  }
  if (!isMapSurface(event)) return;
  try { arenaWrap.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
  applyIntents(gestures.down(gestureEvent(event)));
});
arenaWrap.addEventListener('pointermove', event => {
  applyIntents(gestures.move(gestureEvent(event)));
  updatePathTip(event);
});
arenaWrap.addEventListener('pointerleave', () => hidePathTip());

// Desktop hover: the cost of moving the selected unit to the hex under the
// mouse, or "Attack" over an enemy in reach. Touch has no hover.
const pathTip = document.getElementById('pathTip');

function hidePathTip() {
  if (pathTip && !pathTip.hidden) pathTip.hidden = true;
}

// M8: what a hex holds that the player knows of, for the hover tip when no
// order applies: a camp in sight or remembered, a resource on a seen hex.
function hexInfoText(q, r) {
  const fog = state.fog?.human;
  const k = key(q, r);
  if (fog && !fog.seen.has(k)) return '';
  const visible = !fog || fog.visible.has(k);
  const camp = visible ? getCampAt(q, r) : null;
  if (camp) return `Raider camp, ${Math.max(0, Math.round(camp.hp))}/${camp.hpMax} HP${getRaiderAt(q, r) ? ', guarded' : ''}: clear it for +${CAMP_REWARD} production`;
  if (!visible && fog?.camps?.[k]) return 'Raider camp (last seen here)';
  const cell = state.mapByKey[k];
  const def = cell?.resource ? RESOURCE_DEFS[cell.resource] : null;
  if (def) return `${def.name}: ${resourceYieldText(cell.resource)} to a city working it`;
  return '';
}

// The combat-model preview of `attacker` hitting the target at (q, r):
// "Attack Robot: Warrior deals 18, counter 9 (Hill defense, City)".
function attackPreviewText(attacker, target) {
  const { text } = combatPreview(state, attacker, target);
  return `Attack ${foeName(target)}: ${text}`;
}

// The short form, one per foe when several are next to the unit:
// "Attack Raider: deals 16, counter 8".
function attackPreviewShort(attacker, target) {
  const { preview } = combatPreview(state, attacker, target);
  const back = preview.kills ? 'destroys it' : preview.defenderDamage > 0 ? `counter ${preview.defenderDamage}` : 'no counter';
  return `Attack ${foeName(target)}: deals ${preview.attackerDamage}, ${back}`;
}

function foeName(target) {
  return target.unitType === 'camp' ? 'raider camp' : target.kind === BARBARIAN ? 'Raider' : unitName(target);
}

// A visible enemy, raider or camp on (q, r) for the human side, or null.
function foeSeenAt(q, r) {
  if (state.fog?.human && !state.fog.human.visible.has(key(q, r))) return null;
  return getCellUnit(q, r, 'bot') || barbarianTargetAt(q, r);
}

function pathTipText(q, r) {
  const sel = getSelectedHuman();
  if (!sel || sel.acted || !canGiveOrders() || state.captureMode) return state.inMatch ? hexInfoText(q, r) : '';
  const hex = humanReach(sel).get(key(q, r));
  if (hex) {
    const left = movesLeftOf(sel);
    const ends = hex.cost >= left ? ', ends its move' : '';
    return `${movesText(hex.cost)} of ${movesText(left)}${hex.capture ? ', captures the city' : ends}`;
  }
  const foe = foeSeenAt(q, r);
  if (foe && canUnitAttack(sel)) {
    if (hexDistance(sel.q, sel.r, q, r) === 1) return attackPreviewText(sel, foe);
    const name = foe.unitType === 'camp' ? 'Raider camp' : foe.kind === BARBARIAN ? 'Raider' : unitName(foe);
    return `${name}: move next to it to attack`;
  }
  return hexInfoText(q, r);
}

function updatePathTip(event) {
  if (!pathTip) return;
  if (event.pointerType !== 'mouse' || event.buttons || !activeRenderer || !isMapSurface(event)) {
    hidePathTip();
    return;
  }
  const hex = activeRenderer.pickClient(event.clientX, event.clientY);
  const text = hex ? pathTipText(hex.q, hex.r) : '';
  if (!text) {
    hidePathTip();
    return;
  }
  const box = arenaWrap.getBoundingClientRect();
  pathTip.textContent = text;
  pathTip.hidden = false;
  const x = Math.min(event.clientX - box.left + 14, box.width - pathTip.offsetWidth - 4);
  const y = Math.max(4, event.clientY - box.top - 30);
  pathTip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
// A touch tap on the map can open a card under the finger (a unit card with
// a fight preview is tall on a landscape phone); the browser's follow-up
// click must not press a button on that new card. Such a click comes within
// a moment and a few px of the tap, which no real second tap does.
let lastMapTouch = null;
arenaWrap.addEventListener('pointerup', event => {
  if (event.pointerType === 'touch' && !(event.target instanceof Element && event.target.closest('.hud-card'))) {
    lastMapTouch = { x: event.clientX, y: event.clientY, t: performance.now() };
  }
  applyIntents(gestures.up(gestureEvent(event)));
});
document.addEventListener('click', event => {
  const tap = lastMapTouch;
  if (!tap) return;
  lastMapTouch = null;
  const ghost = performance.now() - tap.t < 500 && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 12;
  if (ghost && event.target instanceof Element && event.target.closest('.hud-card')) {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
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
  // Escape closes an open feed first, wherever the focus is.
  if (event.key === 'Escape' && ui.aiFeed?.open) {
    event.preventDefault();
    closeFeed({ focusPill: !!(target instanceof Element && target.closest('#aiFeed')) });
    return;
  }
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
      // The topmost thing first: the drawer, the end card, the goals
      // details, the briefing, capture mode, then the selection.
      if (aiPacing()) skipAnimation();
      else if (ui.panelDrawer.classList.contains('open')) setDrawerOpen(false);
      else if (endCardOpen) {
        hideBanner();
        syncUi();
      } else if (goalsExpanded) setGoalsExpanded(false);
      else if (briefingOpen && !ui.briefing.hidden) closeBriefing();
      else if (state.captureMode) toggleConquer();
      else deselectAll();
      return;
    case 'b':
    case 'B':
      if (canGiveOrders() && getSelectedHuman()?.unitType === 'settler') foundCityWithSelected();
      return;
    case 'c':
    case 'C':
      if (canGiveOrders() && getSelectedHuman() && !isCivilian(getSelectedHuman().unitType)) toggleConquer();
      return;
    case 'i':
    case 'I': {
      const unit = getSelectedHuman();
      if (canGiveOrders() && unit?.unitType === 'worker' && !event.repeat) improveWithSelected(improveKeyTarget(unit));
      return;
    }
    case 'r':
    case 'R': {
      const unit = getSelectedHuman();
      if (canGiveOrders() && unit?.unitType === 'worker' && !event.repeat) improveWithSelected('road');
      return;
    }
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
      // M9: N picks the next unit (like Space); Shift + N faces north in 3D
      // (and so does N when there are no orders to give).
      if (!event.shiftKey && canGiveOrders()) {
        if (!event.repeat) selectNextUnit();
        return;
      }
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
    case 'a':
    case 'A':
      if (event.repeat) return;
      setMotion(toggleFast(motion));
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
  if (state.inMatch) {
    ui.difficultySelect.value = state.selectedDifficulty;
    return;
  }
  state.selectedDifficulty = ui.difficultySelect.value;
  state.handicap = handicapRecord();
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
    state.humans.forEach(u => { refreshMoves(u); u.selected = false; });
    state.bots.forEach(u => { refreshMoves(u); u.selected = false; });

    state.matchOver = false;
    state.outcome = '';
    // M9: the turn limit by map size and the victory toggles picked.
    state.turnLimit = turnLimitFor(state.mapSize);
    state.victories = readVictoryToggles();
    state.victory = null;
    state.score = scoreBoard(state);
    uxState = uxStartGame(uxState);
    hideBanner();
    fitCamera();
    log(startNote, state.walletless ? 'warn' : 'ok');
    // The player's research starts on a default pick (changeable); AI-run
    // sides pick their own on their first turn (M7).
    if (playerPicksResearch('human')) ensureResearch('human');
    const ways = victoryListText();
    log(ways
      ? `Goals: win by ${ways}, or lead the score when turn ${state.turnLimit} ends.`
      : `Goals: every victory is off; the score decides when turn ${state.turnLimit} ends.`, '', { toast: false, kind: 'turn' });
    setBriefing(state.matchMode === 'human-vs-llm' ? introBriefing() : []);
    state.handicap = handicapRecord();
    const handicap = handicapText();
    if (handicap) log(`Handicap (${state.selectedDifficulty}): ${handicap}.`, '', { toast: false, kind: 'system' });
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
  else if (id === 'results') {
    showBanner(state.outcome, state.victory?.winner ?? null);
    syncUi();
  } else if (id === 'setup') openSetup();
  else if (id === 'skip') skipAnimation();
  else if (id === 'autoplay') setAutoPlay(!autoPlay);
  else if (id.startsWith('city:')) {
    const city = getCityById(Number(id.slice(5)));
    if (city) {
      centerIfOffscreen(city.q, city.r);
      selectCity(city);
    }
  }
});

// The Opponent feed (M7): opening it marks lines read; tabs pick a side.
ui.aiFeed.addEventListener('toggle', () => {
  feedSignature = '';
  ui.hudStatus.classList.toggle('feed-open', ui.aiFeed.open);
  renderFeed();
});
ui.aiFeedClose?.addEventListener('click', () => closeFeed({ focusPill: true }));
window.addEventListener('resize', () => positionFeedPanel());
ui.aiFeedTabs.addEventListener('click', event => {
  const tab = event.target instanceof Element ? event.target.closest('[data-feed-side]') : null;
  if (!tab) return;
  feedSide = tab.dataset.feedSide === 'human' ? 'human' : 'bot';
  feedSignature = '';
  renderFeed();
});
ui.aiBudgetCalls.addEventListener('change', applyBudgetFromUi);
ui.aiBudgetSeconds.addEventListener('change', applyBudgetFromUi);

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
      if (button.dataset.action.startsWith('improve:')) improveWithSelected(button.dataset.action.slice('improve:'.length));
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
  log(`Research: now studying ${findTech(id).name}`, '', { toast: false, kind: 'research', side: 'human' });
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

ui.btnExportProofs.addEventListener('click', () => exportProofs());

// M9: the goals strip, the briefing and the end screen.
ui.goalsStrip.addEventListener('click', () => setGoalsExpanded(!goalsExpanded));
ui.btnBriefingClose.addEventListener('click', () => closeBriefing());
ui.briefingList.addEventListener('click', event => {
  const item = event.target instanceof Element ? event.target.closest('[data-brief]') : null;
  if (!item) return;
  // On a phone the card folds back to one line so its subject shows.
  if (compactHud()) briefingCollapsed = true;
  focusBriefingItem(Number(item.dataset.brief));
  syncUi();
});
ui.btnBriefingPeek.addEventListener('click', () => setBriefingCollapsed(false));
ui.btnEndAgain.addEventListener('click', () => openSetup());
ui.btnEndExport.addEventListener('click', () => exportProofs());
ui.btnEndMap.addEventListener('click', () => {
  hideBanner();
  syncUi();
});
ui.victoryToggles?.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest('[data-victory]') : null;
  if (!button || state.inMatch) return;
  button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') === 'false'));
  state.victories = readVictoryToggles();
  syncUi();
});

ui.btnEnd.addEventListener('click', async () => {
  if (!state.inMatch || roundInFlight) return;
  // Nobody wins a match ended from the menu. The side ahead is the score
  // leader with the same tie-break as the turn limit, so the plate agrees
  // with the end card's score table.
  const board = scoreBoard(state);
  const ahead = scoreLeader(board, borderShares());
  const tally = `score ${board.human.total} to ${board.bot.total}`;
  const practice = state.walletless ? 'Practice match ended' : 'Match ended';
  const standing = ahead ? `${sideLabel(ahead)} ahead (${tally})` : `level (${tally})`;
  // finishMatch stores the 'end' proof and sends end_game (M9).
  finishMatch(`${practice} at turn ${state.turn}: ${standing}`, { manual: true, reason: 'ended', ahead });
  if (state.walletless) log(`Practice match ended (walletless): ${ahead ? `${ahead} ahead` : 'level'}`, 'ok');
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
{
  let reducedMotion = false;
  try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { reducedMotion = false; }
  motion = resolveMotion({ url: urlMotion, stored: store.get(SETTINGS_KEYS.motion), reducedMotion, automated: !!navigator.webdriver });
  document.body.dataset.motion = motion;
  updateMotionButton();
}
ui.btnMotion?.addEventListener('click', () => setMotion(toggleFast(motion)));
ui.motionSelect?.addEventListener('change', () => setMotion(ui.motionSelect.value));
ui.logFilters?.addEventListener('click', event => {
  const chip = event.target instanceof Element ? event.target.closest('[data-filter]') : null;
  if (chip) setLogFilter(chip.dataset.filter);
});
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
  getMotion: () => motion,
  setMotion: mode => setMotion(mode, { persist: false }),
  motionInfo: () => activeRenderer?.motionInfo?.() || null,
  aiPacing: () => ({ pacing: aiPacing(), spent: pacer?.spent || 0, waiting: pauseWaiters.size }),
  skipAnimation: () => skipAnimation(),
  glideTo: (q, r, ms = 360) => activeRenderer?.camera?.glideTo?.(q, r, ms) || 0,
  getChronicle: filter => chronicle.list(filter),
  setLogFilter: filter => setLogFilter(filter),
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
  // The rules engine's movement ring for a unit, over its side's fogView.
  reachable: unitId => {
    const unit = getUnitById(unitId);
    if (!unit) return [];
    return [...reachable(aiView(unit.kind), unit).values()].map(h => ({ ...h }));
  },
  getHighlights: () => computeHighlights(),
  getPathTip: () => (pathTip && !pathTip.hidden ? pathTip.textContent : ''),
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
  // Roads, farms and mines on the map (the whole truth, not the fog view).
  getWorks: () => state.mapCells.filter(c => c.road || c.improvement).map(c => ({ q: c.q, r: c.r, terrain: c.terrain, road: !!c.road, improvement: c.improvement || null, owner: c.owner || null })),
  // What a city card shows, as numbers.
  cityInfo: cityId => {
    const city = getCityById(cityId);
    if (!city) return null;
    const economy = cityEconomy(city, state.mapByKey, citiesOf(city.owner).length);
    return { id: city.id, owner: city.owner, pop: city.pop, food: city.food, foodRequired: economy.foodRequired, yields: { ...economy.totalYields }, works: cityWorks(city) };
  },
  getFrameWorks: () => [...buildFrame().works.entries()],
  // M8: raiders, camps and resources (the whole truth), what the frame
  // shows, and the combat preview text between two combatants by id.
  getBarbarians: () => (state.barbarians || []).filter(u => u.alive).map(u => ({ id: u.id, q: u.q, r: u.r, hp: u.hp, hpMax: u.hpMax, campId: u.campId ?? null })),
  getCamps: () => (state.camps || []).map(c => ({ id: c.id, q: c.q, r: c.r, hp: c.hp, hpMax: c.hpMax, guarded: !!getRaiderAt(c.q, c.r) })),
  getResources: () => state.mapCells.filter(c => c.resource).map(c => ({ q: c.q, r: c.r, terrain: c.terrain, resource: c.resource })),
  getFrameBarbarians: () => {
    const frame = buildFrame();
    return { raiders: frame.units.filter(u => u.kind === BARBARIAN).map(u => ({ id: u.id, q: u.q, r: u.r })), camps: frame.camps.map(c => ({ ...c })), resources: frame.resources.length };
  },
  combatPreview: (attackerId, targetId) => {
    const attacker = getUnitById(attackerId);
    const target = combatantById(targetId);
    return attacker && target ? attackPreviewText(attacker, target) : '';
  },
  rebuildBarbarianIndex: () => rebuildBarbarianIndex(state),
  refreshView: () => { refreshFog(); syncUi(); invalidate(); },
  fastScience: FAST_SCIENCE,
  // M7: the AI feed per side (newest turn first), the last AI turn's budget
  // numbers, the budget, auto-play and the thinking indicator.
  getFeed: side => (aiFeed[side] || []).map(group => ({ ...group, rows: group.rows.map(row => ({ ...row, line: feedLine(row) })), hidden: { ...group.hidden } })),
  getAiLastTurn: () => ({ human: aiLastTurn.human && { ...aiLastTurn.human }, bot: aiLastTurn.bot && { ...aiLastTurn.bot } }),
  getAiBudget: () => ({ ...state.aiBudget }),
  getAutoPlay: () => autoPlay,
  getThinking: () => (aiThinking ? { ...aiThinking } : null),
  // M9: the goals strip model, the briefing, the result, the scores, the
  // End turn payoff and the turn limit.
  getGoals: () => currentGoals(),
  getBriefing: () => ({ open: !ui.briefing.hidden, collapsed: !ui.briefing.hidden && ui.briefing.hasAttribute('data-collapsed'), items: (state.briefing || []).map(item => ({ ...item })) }),
  getEndGame: () => (lastEndGame ? { ...lastEndGame } : null),
  getVictory: () => (state.victory ? { ...state.victory } : null),
  getScores: () => scoreBoard(state),
  getPayoff: () => payoffText(payoffItems()),
  getTurnLimit: () => matchTurnLimit(),
  getEndScreen: () => ({ open: endCardOpen && ui.resultBanner.classList.contains('show'), kicker: ui.endKicker.textContent, plate: ui.resultPlate.textContent, reason: ui.endReason.textContent, points: timelineFrom(state.proofs).points.length }),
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
  else {
    // M9: phones start on the small map (60 turns).
    let phone = false;
    try { phone = window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 540px)').matches; } catch { phone = false; }
    if (phone) ui.mapSizeSelect.value = 'small';
  }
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

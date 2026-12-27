// Human vs Bots, the game page: state, the match lifecycle and its wiring
// (M10 split). The rules live in the pure modules (rules.js, empire.js,
// turn.js and the engine folder); this file applies them for the browser:
// actions with their log and animation, the AI turns, research and cities
// with their news, proofs, sound and the boot. Rendering is in render.js,
// the HUD in ui.js and every listener in input.js.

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
import { aiPlayerName, allCallsFailed, inSentence, requestedModel, rivalId, spectatedSides } from './rival-labels.js';
import { alarm, bestSite, citiesIn, look, newOrder, newsFrom, nextStep, ownInTheWay, routes, scoutGoal, trace, turnsToWalk } from './rumbo.js';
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
  findTech,
  getAvailableTechs,
  selectResearch,
  sightBonus,
  STYLE_PERSONALITY,
} from './tech-tree.js';
import {
  hexDistance,
  hexToPixelRaw,
  key,
  neighbors,
} from './hex.js';
import { scaleScience, settlerHex, spawnHex } from './turn.js';
import {
  addCity as addRulesCity,
  applyAction,
  BARBARIAN,
  CAMP_ATTACK,
  CAMP_REWARD,
  getLegalCityActions,
  healUnits,
  getLegalResearchActions,
  legalActionsFor,
  movePoints,
  movesLeftOf,
  reachable,
  refreshMoves,
  SIEGE,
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
import {
  generate as generateMap,
  MAP_SIZES,
  normalizeMapSize,
  normalizeSeed,
} from './mapgen.js';
import { fogView, seeAlong, updateFog } from './fog.js';
import {
  IMPROVEMENTS,
  isWorking,
  tickWork,
  yieldText,
} from './terrain-work.js';
import { placeResourcesHex, rebuildBarbarianIndex, runBarbarianPhase } from './barbarians.js';
import { buildProofSnapshot as buildProofPayload, RULES_VERSION, stateHash } from './proof.js';
import {
  evaluateVictory,
  outcomeHeadline,
  playerResult,
  scoreBoard,
  timelineFrom,
  turnLimitFor,
  turnsLeft,
  victoryToggles,
} from './victory.js';
import { payoffText } from './context-actions.js';
import { DEFAULT_VIEW3D } from './camera3d.js';
import { createAudioEngine } from './audio.js';
import { followMotion, subjectOf } from './retratos.js';
import { fighter, PEOPLE } from './voces.js';
import { normalizeAudioSettings } from './audio-events.js';
import {
  animates,
  createPacer,
  resolveMotion,
  walkDuration,
} from './motion.js';
import { kindForEvent, lossTone } from './chronicle.js';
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
} from './settings.js';
import {
  activeRenderer,
  arenaWrap,
  buildFrame,
  computeHighlights,
  DEG,
  fitCamera,
  HEX_SIZE,
  hexAtClient,
  hexToClient,
  invalidate,
  loadAssets,
  measureViewport,
  mountRenderer2D,
  probeWebGL,
  scheduler,
  setViewNote,
  setZoom,
  switchRenderer,
  updateViewControls,
  viewport,
  webgl,
} from './render.js';
import {
  aiFeed,
  aiLastTurn,
  aiThinking,
  beginBriefingRound,
  chronicle,
  cityWorks,
  clearThinking,
  currentGoals,
  endCardOpen,
  feedBeginTurn,
  feedDecision,
  feedEndTurn,
  feedLine,
  finishBriefingRound,
  foldGoalsAndBriefing,
  clearNotices,
  hideBanner,
  tellFirstTask,
  initPhoneLayout,
  introBriefing,
  log,
  matchTurnLimit,
  nearestOwnCityName,
  overTheBoard,
  noteBriefing,
  payoffItems,
  readVictoryToggles,
  renderBudgetPanel,
  resetFeed,
  setBriefing,
  setLogFilter,
  setThinking,
  showBanner,
  syncUi,
  ui,
  uxOutcome,
  uxReset,
  uxStart,
  victoryListText,
  winLabels,
} from './ui.js';
import {
  attackPreviewText,
  gestures,
  hidePathTip,
  initInput,
  pathTip,
  rotateView,
  tiltView,
} from './input.js';

// tier: 1 basic, 2 from Smeltery, 3 from Automata (2D draws gold pips).
export const UNIT_DEFS = {
  warrior: { hp: 95, atk: 16, sprite: 'Warrior.png', label: 'W', tier: 1 },
  car: { hp: 130, atk: 23, sprite: 'Tank.png', label: 'C', tier: 2 },
  tank: { hp: 170, atk: 31, sprite: 'Tank.png', label: 'T', tier: 3 },
  robot: { hp: 120, atk: 20, sprite: 'Infantry.png', label: 'R', tier: 1 },
  robot_mk2: { hp: 135, atk: 24, sprite: 'Musketman.png', label: 'M', tier: 2 },
  sentinel: { hp: 165, atk: 30, sprite: 'Cavalry.png', label: 'S', tier: 3 },
  settler: { hp: 40, atk: 0, sprite: 'Settler.png', label: 'S', canAttack: false, tier: 1 },
  worker: { hp: 40, atk: 0, sprite: 'Worker.png', label: 'K', canAttack: false, tier: 1 },
};

// ?fastsci=1 multiplies science by 10. For local verification only: such
// matches are tagged in their proofs and never reported to the hub.
export const FAST_SCIENCE = new URLSearchParams(globalThis.location?.search || '').get('fastsci') === '1' ? 10 : 1;

// Difficulty (M7) is a disclosed handicap on the bot side's city production
// and science, shown in the HUD and written into every proof. Unit stats are
// the same for both sides and for every model.
// Measured with the same player on both sides (rules 0.10, 160 matches): at 1
// the bots, who move second, win 3 of 4; at 0.9 it is even.
export const DIFFICULTY_HANDICAP = { easy: 0.75, normal: 0.9, hard: 1.05 };

function handicapFor(side) {
  if (side !== 'bot') return 1;
  return DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
}

export function handicapRecord() {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  return { side: 'bot', difficulty: state.selectedDifficulty, multiplier };
}

// "Bots -10% production and science" (null when there is no handicap).
export function handicapText() {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  if (multiplier === 1) return null;
  const pct = Math.round((multiplier - 1) * 100);
  return `${sideLabel('bot')} ${pct > 0 ? '+' : ''}${pct}% production and science`;
}

export const QUEUE_REASON_TEXT = {
  'settler-needs-pop-2': 'A Pioneer needs the city at pop 2 or more (it costs 1 pop).',
  'already-built': 'That building already stands in this city.',
  'already-queued': 'That is already in the queue.',
  'beacon-taken': 'One Beacon per side: yours is already queued or transmitting.',
  'unknown-item': 'Unknown production item.',
};

export const FOUND_REASON_TEXT = {
  water: 'Cannot found a city on water.',
  'too-close-to-city': 'Too close: a city needs 3 hexes of distance from every other city.',
  'enemy-territory': 'Cannot found inside enemy territory.',
  'off-map': 'That tile is off the map.',
};

// Why a worker cannot build here (terrain-work.improvementBlocker reasons).
export function improveReasonText(id, reason) {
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
  water: 'Nobody can claim water.',
  'already-owned': 'That land is already yours.',
  'city-borders': 'Land inside city borders changes hands only with its city.',
  'off-map': 'That is off the map.',
};

// The models the provider panel suggests to whoever brings a key, on sale on
// 2026-12-27 (each maker's own list). Any other name can be typed. Who the
// rival is (rival-labels.js RIVALS) is another matter: a way of playing.
export const LLM_MODELS = {
  'claude-opus-5-6': 'Claude Opus 5.6',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-fable-5-2': 'Claude Fable 5.2',
  'gpt-6.3-astra': 'GPT-6.3 Astra',
  'gpt-6.2-sol': 'GPT-6.2 Sol',
  'gpt-6.1-terra': 'GPT-6.1 Terra',
  'gpt-6-luna': 'GPT-6 Luna',
};
export const DEFAULT_MODEL = 'claude-opus-5-6';

export const state = {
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
  // Rival ids (rival-labels.js RIVALS): who plays the bots, and the humans
  // when two AIs play.
  selectedAI: 'balanced',
  selectedHumanModel: 'balanced',
  selectedDifficulty: 'normal',
  aiOpponent: {
    provider: 'heuristic',
    endpoint: '/api/ai-opponent/decide',
    model: DEFAULT_MODEL,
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
  // Go to is pressed: the next tap on the map is the place, whatever is there.
  goTo: false,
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
    units: {},
    city: null,
    cityEras: [],
    uiCrosshair: null,
  },
};

export const StellarGameService = {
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

// Seeded per arena from the map seed (initializeArena).
let matchRng = Math.random;

// The model or tool the configured provider is asked for ('' for none).
export function askedModel() {
  return requestedModel({ provider: state.aiOpponent.provider, model: state.aiOpponent.model, selected: DEFAULT_MODEL });
}

// Who plays a side, for the player: the built-in AI (style: by the name of the
// rival it plays), or the language model the provider is asked for (one
// provider serves both sides).
export function aiName({ side = 'bot', style = false } = {}) {
  return aiPlayerName({
    provider: state.aiOpponent.provider,
    model: askedModel(),
    // While the next match is set up the last one's failures say nothing.
    stats: state.inMatch || !state.setupOpen ? state.aiStats[side] : null,
    names: LLM_MODELS,
    style: style ? sideStyle(side) : '',
  });
}

// "Human vs Ram", or both players when two AIs play.
export function matchupText() {
  return state.matchMode === 'llm-vs-llm'
    ? `${aiName({ side: 'human', style: true })} vs ${inSentence(aiName({ style: true }))}`
    : `Human vs ${inSentence(aiName({ style: true }))}`;
}

export function aiProviderLabel(providerId = state.aiOpponent.provider) {
  if (providerId === 'proxy') return 'Cloud Proxy';
  if (providerId === 'local-openai') return 'Local OpenAI-compatible';
  if (providerId === 'mcp') return 'MCP Tool';
  return 'Heuristic (built-in AI)';
}

// World position of a hex centre. The camera maps it to the screen.
export function hexToPixel(q, r) {
  return hexToPixelRaw(q, r, HEX_SIZE);
}

// Neighbours on the map (hex.js order).
export function getNeighbors(q, r) {
  return neighbors(q, r).filter(p => state.mapByKey[key(p.q, p.r)]);
}

function isPassable(q, r) {
  const cell = state.mapByKey[key(q, r)];
  return !!cell && cell.terrain !== 'water';
}

function isOccupied(q, r) {
  const pos = key(q, r);
  return !!state.humansByPos[pos] || !!state.botsByPos[pos] || state.barbariansByPos?.[pos] != null || state.campsByPos?.[pos] != null;
}

export function getCellUnit(q, r, kind) {
  const id = kind === 'human' ? state.humansByPos[key(q, r)] : state.botsByPos[key(q, r)];
  return id ? getUnitById(id) : null;
}

// M8: a raider or a camp on a hex (a guarded camp answers with its raider).
export function getRaiderAt(q, r) {
  const id = state.barbariansByPos?.[key(q, r)];
  return id != null ? state.barbarians.find(u => u.id === id && u.alive) || null : null;
}

export function getCampAt(q, r) {
  const id = state.campsByPos?.[key(q, r)];
  return id != null ? state.camps.find(c => c.id === id) || null : null;
}

// A camp in the shape a fight reads (rules.combatPreview takes it as is).
function campCombatant(camp) {
  return camp ? { id: camp.id, kind: BARBARIAN, unitType: 'camp', q: camp.q, r: camp.r, hp: camp.hp, hpMax: camp.hpMax, atk: CAMP_ATTACK, alive: true } : null;
}

export function barbarianTargetAt(q, r) {
  return getRaiderAt(q, r) || campCombatant(getCampAt(q, r));
}

// Any unit, raider or camp by id (a cleared camp is gone: null).
function combatantById(id) {
  return getUnitById(id) || campCombatant(state.camps.find(c => c.id === id));
}

// Who fought, in the news (voces.js).
function combatantName(unit, { hit = false } = {}) {
  const of = unit && state.matchMode === 'llm-vs-llm' ? sideLabel(unit.kind) : '';
  return fighter(unit, { name: ['human', 'bot'].includes(unit?.kind) ? unitName(unit) : '', hit, of });
}

export function humanCapital() {
  const own = citiesOf('human');
  return own.find(city => city.capital) || own[0] || null;
}

// ---- Game events ---------------------------------------------------------
// Rule functions announce what happened; listeners (audio, the debug log)
// react. Emitting never changes game state.

const gameEventLog = [];
const gameEventListeners = [];

// listener(type, payload): the sounds, the hub and the faces on the cards.
export function onGameEvent(listener) {
  gameEventListeners.push(listener);
}

export function emitGameEvent(type, payload = {}) {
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

export function sideLabel(side) {
  if (state.matchMode === 'llm-vs-llm') return spectatedSides(usesLlmProvider())[side];
  return side === 'human' ? 'Humans' : 'Bots';
}

export function getCityById(id) {
  return state.cities.find(city => city.id === id) || null;
}

export function getCityAt(q, r) {
  const id = state.cityByPos[key(q, r)];
  return id ? getCityById(id) : null;
}

export function citiesOf(side) {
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
  forgetOrders();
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
// Called after every move, founding, capture, spawn and death. walked: the
// events of the action just applied; whoever walked remembers what it saw on
// the way, not only from where it stopped.
function refreshFog(walked = null) {
  if (!state.mapCells.length) return;
  const next = {};
  for (const side of ['human', 'bot']) {
    const along = new Set();
    for (const ev of walked || []) {
      if (ev.type !== 'moved' || ev.side !== side) continue;
      const unit = getUnitById(ev.unitId);
      if (unit) for (const k of seeAlong(state, side, unit, ev.path)) along.add(k);
    }
    next[side] = updateFog(state, side, state.fog?.[side], along);
  }
  state.fog = next;
  noteCampSightings();
}

// ' near Haven', or nothing when no city of the player's is close: nobody counts
// hexes to know where something is.
function nearText(q, r) {
  const city = nearestOwnCityName(q, r);
  return city ? ` near ${city}` : '';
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
    log(`Raider camp sighted${nearText(camp.q, camp.r)}: clear it for +${CAMP_REWARD} production`, 'warn', { kind: 'combat', side: null, at: { q: camp.q, r: camp.r } });
    emitGameEvent('camp.sighted', { q: camp.q, r: camp.r });
  }
}

// Whose fog the board shows, or null for the whole map: the human player,
// the side picked in the View select in LLM vs LLM, everyone once a match
// is over.
export function fogViewer() {
  if (!state.fog || state.matchOver) return null;
  if (state.matchMode === 'llm-vs-llm') return state.fogViewSide === 'all' ? null : state.fogViewSide;
  return 'human';
}

export function seenBy(viewer, owner, q, r) {
  return !viewer || owner === viewer || state.fog[viewer].visible.has(key(q, r));
}

// A city the viewer cannot see now is not there for a tap.
export function knownCityAt(q, r) {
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

export function getUnitById(id) {
  return state.humans.find(u => u.id === id) || state.bots.find(u => u.id === id) || (state.barbarians || []).find(u => u.id === id);
}

// The same stats for both sides, every model and every difficulty (M7: the
// difficulty is a production and science handicap instead, see
// DIFFICULTY_HANDICAP).
function createUnit(kind, unitType) {
  const def = UNIT_DEFS[unitType];
  const unit = {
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
  // Pioneers and Workers are somebody: a face of their own for life.
  const who = subjectOf(unit);
  if (PEOPLE[who]) unit.person = who;
  return unit;
}

// A free land hex next to the city, never inside a rival city, else the
// city tile itself when empty (turn.js, shared with the simulator).
function availableSpawnHex(city) {
  return spawnHex(state, city);
}

// The starting settler stands 2 hexes from its capital, on the side with the
// most room to found, so one step puts it on a legal city site.
function settlerStartHex(city) {
  return settlerHex(state, city, state.mapInfo?.centre || { q: 8, r: 6 });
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

export function getSelectedHuman() {
  if (!state.selectedUnitId) return null;
  const unit = getUnitById(state.selectedUnitId);
  if (!unit || !unit.alive || unit.kind !== 'human') return null;
  return unit;
}

export function canUnitAttack(unit) {
  return UNIT_DEFS[unit.unitType]?.canAttack !== false;
}

export function unitName(unit) {
  return unitDisplayName(unit.kind, unit.unitType);
}

// One of the player's own in the news: by name when it has one.
export function whoIs(unit) {
  return PEOPLE[unit.person] || unitName(unit);
}

// ---- Actions ---------------------------------------------------------------
// Every move, attack, capture, founding and conquest, from a tap or from any
// AI, goes through rules.applyAction (rules.js); the game reports the events
// it returns (log, sounds, selection) and refreshes the fog.

function reportEvents(events, source) {
  const viewer = fogViewer();
  for (const ev of events) {
    const unit = getUnitById(ev.unitId);
    const kind = kindForEvent(ev.type);
    switch (ev.type) {
      case 'moved':
        emitGameEvent('unit.moved', { side: ev.side });
        // An enemy move is news only when the viewer saw it start or end.
        // One that goes on by itself was already news when it set off.
        if (source === 'player') log(`${whoIs(unit)} moved`, '', { kind, side: ev.side });
        else if (source !== 'order' && ev.path.some(h => seenBy(viewer, ev.side, h.q, h.r))) {
          if (ev.side === BARBARIAN) log(`A raider moved to ${ev.to.q},${ev.to.r}`, '', { kind, side: null });
          else log(`${combatantName(unit)} moved`, '', { kind, side: ev.side });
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
            ? `${combatantName(unit)} attacks ${combatantName(target, { hit: true })}: ${ev.text.replace(/^\S+( \S+)? deals /, 'deals ')}`
            : `${combatantName(unit)} hits ${combatantName(target, { hit: true })} for ${ev.dmg}`;
          log(line, '', { kind, side: unit.kind === BARBARIAN ? null : unit.kind });
        }
        emitGameEvent('unit.attacked', { side: unit.kind === BARBARIAN ? 'bot' : unit.kind, unitId: ev.unitId, targetId: ev.targetId, counter: ev.counter || 0 });
        break;
      }
      case 'besieged':
        // The blow that takes the city is told as its fall.
        if (ev.left > 0 || !unit?.alive) reportSiege(ev, unit, viewer, kind);
        break;
      case 'destroyed': {
        if (state.selectedUnitId === ev.unitId) state.selectedUnitId = null;
        orders.delete(ev.unitId);
        if (ev.side === 'human' && unit) noteBriefing({ kind: 'lost', what: unitName(unit), near: nearestOwnCityName(unit.q, unit.r), q: unit.q, r: unit.r });
        const by = getUnitById(ev.by);
        const mine = !viewer || ev.side === viewer || by?.kind === viewer;
        if (mine || inSight(unit.q, unit.r)) {
          const how = ev.counter ? ' in its own attack' : ev.by == null ? ' under the walls' : '';
          log(`${combatantName(unit)} ${ev.side === 'human' ? 'fell' : 'destroyed'}${how}`, lossTone(ev.side, by?.kind, viewer || 'human'), { toast: true, kind, side: by?.kind === BARBARIAN ? null : by?.kind || null, rank: ev.side === 'human' ? 2 : 1 });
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
        log(`${sideLabel(ev.side)} lost the Beacon in ${ev.cityName}: it went dark`, ev.side === 'human' ? 'warn' : 'ok', { kind, side: ev.side, rank: 2 });
        break;
      case 'razed':
        if (ev.from === 'human') noteBriefing({ kind: 'captured', city: ev.cityName, by: `${sideLabel(ev.by)} (razed)`, q: ev.q ?? null, r: ev.r ?? null });
        if (state.selectedCityId === ev.cityId) state.selectedCityId = null;
        if (state.cityCardId === ev.cityId) state.cityCardId = null;
        log(`${sideLabel(ev.by)} razed ${ev.cityName} (${sideLabel(ev.from)})`, ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by, rank: 2 });
        emitGameEvent('city.razed', { side: ev.by });
        break;
      case 'captured':
        if (ev.from === 'human') {
          const lostCity = getCityById(ev.cityId);
          noteBriefing({ kind: 'captured', city: ev.cityName, by: sideLabel(ev.by), q: lostCity?.q ?? ev.q ?? null, r: lostCity?.r ?? ev.r ?? null });
        }
        log(`${sideLabel(ev.by)} captured ${ev.cityName} from ${sideLabel(ev.from)} (pop ${ev.pop})`, ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by, rank: 2 });
        emitGameEvent('city.captured', { side: ev.by });
        break;
      case 'founded':
        if (state.selectedUnitId === ev.unitId) state.selectedUnitId = null;
        if (ev.side === 'human') state.selectedCityId = ev.cityId;
        // A rival city founded under the fog is not news yet: no name, place or sound.
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          log(`${sideLabel(ev.side)} founded ${ev.cityName}${ev.side === 'human' ? '' : nearText(ev.q, ev.r)}`, ev.side === 'human' ? 'ok' : 'warn', { kind, side: ev.side, at: ev.side === 'human' ? null : { q: ev.q, r: ev.r } });
          emitGameEvent('city.founded', { side: ev.side });
        }
        break;
      case 'conquered':
        if (source === 'player') log(`${whoIs(unit)} claimed the land`, 'ok', { kind, side: ev.side, rank: 0 });
        else if (seenBy(viewer, ev.side, ev.q, ev.r)) log(`${combatantName(unit)} claimed land${nearText(ev.q, ev.r)}`, ev.side === 'bot' ? 'warn' : 'ok', { kind, side: ev.side, rank: 0 });
        break;
      case 'work_started': {
        const label = IMPROVEMENTS[ev.improvement].label.toLowerCase();
        if (source === 'player' || seenBy(viewer, ev.side, ev.q, ev.r)) {
          log(`${sideLabel(ev.side)} Worker started a ${label}${nearText(ev.q, ev.r)} (${ev.turns} turns)`, '', { toast: false, kind, side: ev.side });
        }
        break;
      }
      case 'work_stopped':
        if (ev.side === 'human' || !viewer) {
          const why = ev.reason === 'moved' ? 'it moved away' : 'the hex can no longer take it';
          log(`${sideLabel(ev.side)} Worker stopped the ${IMPROVEMENTS[ev.improvement].label.toLowerCase()}${nearText(ev.q, ev.r)}: ${why}`, '', { toast: false, kind, side: ev.side });
        }
        break;
      case 'improved': {
        const extra = yieldText(ev.improvement);
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          const mine = !viewer || ev.side === viewer;
          log(`${sideLabel(ev.side)} finished a ${IMPROVEMENTS[ev.improvement].label.toLowerCase()}${nearText(ev.q, ev.r)}${extra ? `: ${extra}` : ': faster moves'}`, mine ? 'ok' : '', { toast: mine, kind, side: ev.side });
        }
        emitGameEvent('work.done', { side: ev.side });
        break;
      }
      default:
    }
  }
}

// A blow in a siege. The player's own is a receipt with what the city has left;
// a rival at the gates of one of the player's cities is news: it floats up once
// a turn, and the turn briefing says how long the city still holds.
const siegeTold = new Map(); // city id -> the turn it was last said
function reportSiege(ev, unit, viewer, kind) {
  const city = getCityById(ev.cityId);
  if (!city) return;
  const mine = city.owner === 'human';
  emitGameEvent('unit.attacked', { side: ev.side, unitId: ev.unitId, cityId: ev.cityId });
  if (viewer && ev.side !== viewer && !inSight(ev.q, ev.r)) return;
  const left = `${ev.left} of ${ev.max} left`;
  if (!mine) {
    const by = viewer === ev.side ? whoIs(unit) : `${sideLabel(ev.side)}: a ${unitName(unit)}`;
    log(`${by} besieges ${city.name}: ${left}, -${ev.dmg} HP`, ev.side === 'human' ? 'ok' : '', { kind, side: ev.side });
    return;
  }
  if (siegeTold.get(city.id) !== state.turn) log(`${city.name} is under siege`, 'warn', { kind, side: ev.side, rank: 2, at: { q: ev.q, r: ev.r } });
  siegeTold.set(city.id, state.turn);
  noteBriefing({ kind: 'besieged', city: city.name, left: ev.left, max: ev.max, q: ev.q, r: ev.r });
  log(`A rival ${unitName(unit)} strikes at ${city.name}: ${left}`, 'warn', { kind, side: ev.side, toast: false });
}

// ---- Motion ----------------------------------------------------------------
// Animations never change the game: the rules engine applies an action at
// once, then the game queues what the 3D view should play (fxQueue), and
// during AI turns waits a little after each action the viewer can see.

const urlMotion = motionFromUrl(location.search);
export let motion = 'off';
export const fxQueue = [];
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

export function pushFx(event) {
  if (!animating3d()) return;
  fxQueue.push(event);
  if (fxQueue.length > 200) fxQueue.splice(0, fxQueue.length - 200);
}

// visible to the board's viewer right now (everything with the fog off)
export function inSight(q, r) {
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
        let path = ev.path || [ev.from, ev.to];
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
      case 'besieged':
        if (inSight(ev.q, ev.r) || side === viewer) {
          pushFx({ type: 'attack', unitId: ev.unitId, targetId: null, to: { q: ev.q, r: ev.r }, dmg: 1, counter: ev.dmg, killed: false });
          pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'dust', size: 1.2 });
        }
        lastActionPace = { kind: 'attack', visible: inSight(ev.q, ev.r) };
        break;
      case 'camp_cleared':
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'gold', size: 1.5 });
          pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'dust', size: 1.1 });
        }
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
        if (seenBy(viewer, ev.side, ev.q, ev.r)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: ev.side, size: 1.3 });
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

// A rival's turn that is over in a blink would never be seen: its plate stays
// up this long, counted from the moment the turn became its own.
const RIVAL_PLATE_MS = { full: 1600, fast: 800, off: 1600 };

async function holdRivalPlate(since) {
  // A page driven by a test has nobody to read it.
  if (motion === 'off' && navigator.webdriver) return;
  const left = RIVAL_PLATE_MS[motion] - (performance.now() - since);
  if (left <= 0 || skipAiAnimation) return;
  const wait = pause(left);
  syncUi();
  await wait;
}

// Tap, Escape or the Skip chip: the rest of this AI turn plays at once.
export function skipAnimation() {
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

// The opponent's turn plays move by move.
function paced() {
  return roundPaced && !skipAiAnimation;
}

// Something of the opponent's turn is being shown, and a tap can skip it.
export function aiPacing() {
  return paced() || pauseWaiters.size > 0;
}

// Before an AI action the camera glides to the actor (only when the viewer
// can see it and it sits near the edge, off screen or under the rival's plate).
async function beforeAiAction(action) {
  if (!paced() || !action) return;
  const unit = getUnitById(action.unitId);
  if (!unit?.alive || !inSight(unit.q, unit.r)) return;
  // Spectating (LLM vs LLM) the camera follows more closely.
  const zone = state.matchMode === 'llm-vs-llm' ? 0.3 : 0.2;
  const ms = activeRenderer?.camera?.glideTo?.(unit.q, unit.r, pacer.glideMs, { zone, avoid: overTheBoard() }) || 0;
  if (ms) await pause(ms);
}

async function afterAiAction() {
  if (!paced() || !lastActionPace) return;
  await pause(pacer.pauseFor(lastActionPace));
}

export function setMotion(next, { persist = true } = {}) {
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
export function playAction(action, side, source = 'ai') {
  const actor = getUnitById(action.unitId);
  const before = { q: actor?.q, r: actor?.r };
  const result = applyAction(state, action, side);
  if (!result.ok) return result;
  // Any other order takes the place of the trip the unit was on.
  if (source === 'player') orders.delete(action.unitId);
  reportEvents(result.events, source);
  refreshFog(result.events);
  queueActionFx(action, side, result, before);
  return result;
}

// ---- Trips (rumbo.js) --------------------------------------------------------
// "Go to" and "Explore". An order is a promise of the page, never of the rules:
// it turns into plain one-hex moves through applyAction, so the fog opens as
// the unit walks and it can stop half way. It is walked at once as far as it
// goes today, and again each time the player ends a turn.

const orders = new Map(); // unit id -> order (rumbo.newOrder)
const rests = new Map(); // unit id -> where inside its hex it was sent
const met = new Set(); // rival cities the human side came upon, for good
let known = { fog: null, turn: 0, view: null };
const kept = new Map(); // unit id -> { reach, tree, way } while nothing moved

function forgetOrders() {
  orders.clear();
  rests.clear();
  kept.clear();
  siegeTold.clear();
  met.clear();
  known = { fog: null, turn: 0, view: null };
}

// What the human side knows, built again only when something changed: every
// move, spawn and death goes through refreshFog.
function humanView() {
  if (!known.view || known.fog !== state.fog || known.turn !== state.turn) {
    known = { fog: state.fog, turn: state.turn, view: aiView('human') };
    for (const id of citiesIn(known.view, 'human')) met.add(id);
  }
  return known.view;
}

// What was worked out for a unit where it stands, with the moves it has.
function keptFor(unit) {
  const left = movesLeftOf(unit);
  const last = kept.get(unit.id);
  if (last && last.fog === state.fog && last.turn === state.turn && last.left === left && last.q === unit.q && last.r === unit.r) return last;
  const fresh = { fog: state.fog, turn: state.turn, left, q: unit.q, r: unit.r, reach: null, tree: null, way: null };
  kept.set(unit.id, fresh);
  return fresh;
}

// Where a human unit can go this turn: rules.reachable over what the human
// side knows, so an enemy hidden in the fog never shapes the ring. Asked for
// several times a frame, worked out once per unit and move.
export function humanReach(unit) {
  if (!unit || unit.acted) return new Map();
  const memo = keptFor(unit);
  memo.reach ||= reachable(humanView(), unit);
  return memo.reach;
}

// The route to a hex, as the board draws it: { path, today, turns } or null.
export function routeTo(unit, goal) {
  if (!unit?.alive || !goal) return null;
  const memo = keptFor(unit);
  const keep = orders.get(unit.id)?.path || null;
  if (memo.way && memo.way.q === goal.q && memo.way.r === goal.r && memo.way.keep === keep) return memo.way.route;
  memo.tree ||= routes(humanView(), unit);
  const route = trace(humanView(), unit, goal, { tree: memo.tree, keep });
  memo.way = { q: goal.q, r: goal.r, keep, route };
  return route;
}

// Why there is no way to a hex, in words. The mouse asks with every move.
export function noWayText(unit, hex) {
  const memo = keptFor(unit);
  if (memo.shut?.q === hex.q && memo.shut.r === hex.r) return memo.shut.text;
  const place = placeFor(unit, hex);
  const mate = place && ownInTheWay(humanView(), unit, place);
  const city = mate && getCityAt(mate.q, mate.r);
  const text = mate ? `Your ${unitName(mate)}${city ? ` in ${city.name}` : ''} shuts the only way: move it first` : 'There is no way there';
  memo.shut = { q: hex.q, r: hex.r, text };
  return text;
}

// The nearest land where this pioneer may found a city (ui.js marks it for the
// first task of a match), or null.
export function settleSite(unit) {
  return unit ? bestSite(humanView(), unit) : null;
}

// The place an order to this hex really ends at. A hex nobody has seen yet is
// answered with the closest one the unit can walk to.
export function placeFor(unit, hex) {
  if (humanView().mapByKey[key(hex.q, hex.r)]) return { q: hex.q, r: hex.r };
  const memo = keptFor(unit);
  memo.tree ||= routes(humanView(), unit);
  let pick = null;
  let best = Infinity;
  for (const [k, clock] of memo.tree.clocks) {
    const [q, r] = k.split(',').map(Number);
    const far = hexDistance(q, r, hex.q, hex.r) + clock / 1e4;
    if (far < best) { best = far; pick = { q, r }; }
  }
  return pick;
}

// The trip a unit is on, for its card and the board: { kind, goal, route,
// turns } or null. turns: the ones it still has to walk, today's among them
// only while it can still walk today.
export function orderOf(unit) {
  const order = unit ? orders.get(unit.id) : null;
  if (!order?.goal) return null;
  const route = routeTo(unit, order.goal);
  return { kind: order.kind, goal: order.goal, route, turns: route ? turnsToWalk(route) : null, waiting: !!order.waited };
}

export function isUnderWay(unit) {
  return !!unit && orders.has(unit.id);
}

export function haltUnit(unit) {
  const had = orders.delete(unit.id);
  if (had) log(`${whoIs(unit)} stays here`, '', { kind: 'move', side: 'human' });
  return had;
}

// Where in its hex the unit stands: the spot the player tapped, when it got
// there. A look only, in shares of the hex radius from the centre.
export function restOf(unit) {
  const at = rests.get(unit.id);
  return at && at.q === unit.q && at.r === unit.r && !getCityAt(unit.q, unit.r) ? { dx: at.dx, dz: at.dz } : { dx: 0, dz: 0 };
}

const REST_REACH = 0.28;

// Sends a unit to a hex, or (kind 'explore') wherever there is something new.
// spot: { dx, dz } inside that hex. Returns { ok, stop, turns }: stop is null
// while it still has some way to go, ok is false when it cannot go at all.
export function sendUnit(unit, goal, { kind = 'go', spot = null } = {}) {
  const order = newOrder(humanView(), unit, { kind, goal, met });
  if (kind === 'go') {
    const route = routeTo(unit, goal);
    if (!route) return { ok: false, stop: 'blocked', turns: null };
    rests.delete(unit.id);
    if (spot) {
      const far = Math.hypot(spot.dx, spot.dz);
      const k = far > REST_REACH ? REST_REACH / far : 1;
      rests.set(unit.id, { q: goal.q, r: goal.r, dx: spot.dx * k, dz: spot.dz * k });
    }
  }
  orders.set(unit.id, order);
  return walkOrder(unit, 'player');
}

// Every hex of the map nobody of the human side has seen.
function unseenHexes() {
  const seen = state.fog?.human?.seen;
  return new Set(seen ? state.mapCells.map(cell => key(cell.q, cell.r)).filter(k => !seen.has(k)) : []);
}

// An explorer picks its own goal, and another one when that shows nothing new.
function aimExplorer(unit, order) {
  const view = humanView();
  const unseen = unseenHexes();
  const bonus = state.sightBonus.human || 0;
  if (order.goal && newsFrom(view, unit, unseen, order.goal, bonus) && routeTo(unit, order.goal)) return order;
  return { ...order, goal: scoutGoal(view, unit, unseen, { bonus }), left: null, path: null };
}

// How long somebody on the way waits behind the player's own people.
const WAIT_TURNS = 2;

// Walks an order as far as it goes today, hex by hex, and shows it as one
// walk: one line in the event log, one sound, one animation. source: 'player'
// when the order was just given, 'order' when it goes on by itself.
function walkOrder(unit, source, { patient = false } = {}) {
  let order = orders.get(unit.id);
  const path = [{ q: unit.q, r: unit.r }];
  const news = [];
  let cost = 0;
  let stop = null;
  let foe = null;
  for (let guard = 0; guard < 60; guard++) {
    if (order.kind === 'explore') order = aimExplorer(unit, order);
    const next = nextStep(humanView(), unit, order);
    if (next.stop) {
      ({ stop, foe = null } = next);
      break;
    }
    order = look(humanView(), unit, order, next.way);
    if (next.wait) break;
    const result = applyAction(state, next.action, 'human');
    if (!result.ok) {
      // Somebody the player cannot see stands there.
      stop = 'blocked';
      break;
    }
    for (const ev of result.events) {
      if (ev.type !== 'moved') { news.push(ev); continue; }
      cost += ev.cost;
      // More than one hex when it walks past its own people.
      path.push(...ev.path.slice(1));
    }
    refreshFog(result.events);
  }
  if (path.length > 1) {
    news.push({ type: 'moved', unitId: unit.id, side: 'human', from: path[0], to: path[path.length - 1], path, cost });
    // A trip that goes on says so in its own line, and only once.
    reportEvents(news, source === 'player' && stop ? 'player' : 'order');
    queueActionFx(null, 'human', { events: news }, path[0]);
  }
  // Its way is taken: worth another try once the others have moved.
  if (stop === 'blocked' && patient) {
    orders.set(unit.id, order);
    return { ok: true, stop, path };
  }
  // Behind its own people it waits for them a couple of turns, and says nothing.
  const waited = path.length > 1 ? 0 : order.waited || 0;
  if (stop === 'blocked' && source === 'order' && waited < WAIT_TURNS && ownInTheWay(humanView(), unit, order.goal)) {
    orders.set(unit.id, { ...order, waited: waited + 1 });
    return { ok: true, stop: null, turns: order.left, path };
  }
  if (stop) orders.delete(unit.id);
  else orders.set(unit.id, { ...order, waited: 0 });
  const turns = stop ? 0 : order.left;
  if (stop) tellStop(unit, order, stop, foe, source);
  else if (source === 'player') {
    log(order.kind === 'explore' ? `${whoIs(unit)} goes exploring` : `${whoIs(unit)} sets off: ${turns} ${turns === 1 ? 'turn' : 'turns'} to get there`, '', { kind: 'move', side: 'human' });
  }
  return { ok: true, stop, turns, path };
}

function foeWords(foe) {
  if (!foe) return 'somebody';
  if (foe.kind === 'raider') return 'raiders';
  if (foe.kind === 'camp') return 'a raider camp';
  if (foe.kind === 'city') return foe.name;
  const unit = getUnitById(foe.id);
  return unit ? `a rival ${unitName(unit)}` : 'a rival';
}

// A trip that ended. Getting there with the order just given needs no words;
// getting there turns later, or stopping on the way, does.
function tellStop(unit, order, stop, foe, source) {
  const name = whoIs(unit);
  if (stop === 'arrived') {
    const done = order.kind === 'explore' ? `${name} has nothing new left to see` : `${name} got there`;
    if (source !== 'player' || order.kind === 'explore') {
      log(done, 'ok', { kind: 'move', side: 'human', rank: 1, at: { q: unit.q, r: unit.r } });
      noteBriefing({ kind: 'arrived', text: done, id: unit.id, q: unit.q, r: unit.r });
    }
    return;
  }
  const why = {
    enemy: `${foeWords(foe)} in sight`,
    hurt: 'it was hit',
    weak: 'it is badly hurt',
    blocked: 'the way is blocked',
  }[stop];
  // Never before the news of a city under siege.
  log(`${name} stopped: ${why}`, 'warn', { kind: stop === 'blocked' ? 'move' : 'combat', side: 'human', rank: 1, at: { q: unit.q, r: unit.r } });
  noteBriefing({ kind: 'halted', text: `${name} stopped: ${why}`, id: unit.id, q: unit.q, r: unit.r });
}

// End turn: everybody on a trip walks today's part, the ones closest to their
// goal first, so a column does not trip over itself; whoever still found the
// way taken tries once more. Returns how long the longest walk takes to show.
function advanceOrders() {
  const going = [...orders].map(([id, order]) => ({ unit: getUnitById(id), left: order.left ?? 99 }))
    .filter(({ unit }) => unit?.alive && !unit.acted)
    .sort((a, b) => a.left - b.left || a.unit.id - b.unit.id);
  let longest = 0;
  const walk = (unit, patient) => {
    const { stop, path } = walkOrder(unit, 'order', { patient });
    if (animating3d()) longest = Math.max(longest, walkDuration(path, motion));
    return stop === 'blocked' && patient;
  };
  const stuck = going.filter(({ unit }) => walk(unit, true));
  for (const { unit } of stuck) walk(unit, false);
  return longest;
}

// The player's turn begins: whoever saw a foe come near or was hit while the
// rival played stops now, when there is still something to do about it.
function reviewOrders() {
  for (const [id, order] of [...orders]) {
    const unit = getUnitById(id);
    if (!unit?.alive) {
      orders.delete(id);
      continue;
    }
    const why = alarm(humanView(), unit, order);
    if (why) {
      orders.delete(id);
      tellStop(unit, order, why.stop, why.foe, 'order');
    } else orders.set(id, look(humanView(), unit, order));
  }
}

// One blow against the empty rival city next to a soldier (rules.js SIEGE).
// Why it cannot be given now, or null.
export function siegeBlocker(unit, city) {
  if (!unit?.alive || !city || city.owner === unit.kind) return 'There is no rival city here.';
  if (isCivilian(unit.unitType)) return `${unitName(unit)}s cannot besiege a city.`;
  if (hexDistance(unit.q, unit.r, city.q, city.r) !== 1) return 'Go next to the city first.';
  if (unit.acted) return 'It already acted this turn.';
  if (unit.hp <= SIEGE.blow) return `Too weak: a blow costs ${SIEGE.blow} HP.`;
  if (!humanReach(unit).get(key(city.q, city.r))?.capture) return 'Not enough moves left for a blow: next turn.';
  return null;
}

export function movesText(thirds) {
  const n = Math.round((thirds / THIRDS) * 10) / 10;
  return `${n} ${n === 1 ? 'move' : 'moves'}`;
}

export function foundCity(unit) {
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

export function captureCell(unit, cell) {
  if (unit.acted) {
    log(`${whoIs(unit)} already acted this turn`, 'warn');
    return false;
  }
  if (isCivilian(unit.unitType)) {
    log(`${unitName(unit)}s cannot claim land`, 'warn');
    return false;
  }
  if (hexDistance(unit.q, unit.r, cell.q, cell.r) !== 1) {
    log('Claim a hex next to this unit', 'warn');
    return false;
  }
  if (isOccupied(cell.q, cell.r) && !getCellUnit(cell.q, cell.r, 'human')) {
    log('Beat whoever stands there first', 'warn');
    return false;
  }
  // City tiles and city borders change hands only by capture.
  const blocker = conquerTileBlocker(cell, 'human');
  if (blocker) {
    log(CONQUER_REASON_TEXT[blocker] || 'Nobody can claim that land.', 'warn');
    return false;
  }
  const result = playAction({ type: 'conquer', unitId: unit.id, q: cell.q, r: cell.r }, 'human', 'player');
  if (!result.ok) {
    log('Nobody can claim that land.', 'warn');
    return false;
  }
  state.captureMode = false;
  state.goTo = false;
  return true;
}

// ---- Heuristic AI (ai-heuristic.js) ----------------------------------------

function sideStyle(teamKind) {
  return teamKind === 'bot' ? state.selectedAI : state.selectedHumanModel;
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

export function createConfiguredAiProvider(teamKind) {
  const provider = state.aiOpponent.provider;
  if (provider === 'proxy') {
    return createProxyProvider({
      endpoint: state.aiOpponent.endpoint || '/api/ai-opponent/decide',
      model: askedModel(),
    });
  }
  if (provider === 'local-openai') {
    return createLocalOpenAIProvider({
      baseUrl: state.aiOpponent.endpoint || 'http://localhost:11434/v1',
      model: askedModel(),
    });
  }
  if (provider === 'mcp') {
    return createMcpProvider({ toolName: askedModel(), mcpClient: getMcpClient(askedModel()) });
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

export function usesLlmProvider() {
  return state.aiOpponent.provider !== 'heuristic';
}

function emptyAiStats() {
  return { calls: 0, fallbacks: 0, timeouts: 0, auto: 0, capped: 0, ms: 0, turns: 0 };
}

export function clampBudget(next) {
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
    // The first turn in which nothing came from the model is news.
    const silent = allCallsFailed(stats) && stats.calls === snap.calls;
    log(`${sideLabel(ctx.side)}: ${parts.join(', ')}. The heuristic played the rest.`, 'warn', { kind: 'system', side: ctx.side, toast: false });
    if (silent) {
      const model = aiPlayerName({ provider: state.aiOpponent.provider, model: askedModel(), names: LLM_MODELS });
      log(`${model} did not answer: the built-in AI plays instead`, 'warn', { kind: 'system', side: ctx.side, always: true, rank: 2 });
    }
  }
  renderBudgetPanel();
}

// The feed tag of a decision: [LLM] for the provider's own pick, [auto] for
// the heuristic standing in (budget spent, timeout, a bad reply, a unit
// past its asks, or a worker leaving its job), [heuristic] when the heuristic
// is the chosen provider. local is false, 'cap' or 'work'.
export function decisionTag(ctx, decision, local) {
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

export function describeAction(action, side, from = null) {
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
export function feedHidesUnit(side, positions) {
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

export function countTerritory(owner) {
  return state.mapCells.filter(c => c.owner === owner).length;
}

export function borderShares() {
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
export function checkVictory() {
  if (!state.inMatch) return false;
  const result = evaluateVictory(state, { victories: state.victories || victoryToggles(), turnLimit: matchTurnLimit() });
  if (!result) return false;
  finishMatch(outcomeHeadline(result, winLabels()), { winner: result.winner, reason: result.reason, turn: result.turn });
  return true;
}

export function getSelectedCity() {
  return state.selectedCityId ? getCityById(state.selectedCityId) : null;
}

export function canManageCity(city) {
  return !!city && city.owner === 'human' && state.matchMode === 'human-vs-llm';
}

export function addToQueue(itemId) {
  if (state.matchMode !== 'human-vs-llm') {
    log('The AI runs the city queues when two AIs play', 'warn');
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
  log(`${city.name}: queued ${item.label}`, 'ok', { kind: 'city', side: city.owner, rank: 0 });
  syncUi();
}

export function removeFromQueue(index) {
  const city = getSelectedCity();
  if (!canManageCity(city)) return;
  const item = city.queue.items[index];
  city.queue = removeQueueItem(city, index).queue;
  if (item) log(`${city.name}: removed ${item.label} from the queue`, '', { kind: 'city', side: city.owner });
  syncUi();
}

// What canQueueItem needs to know beyond the city: one Beacon per side.
export function queueCtx(side) {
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
    turn: state.turn,
  });
}

// One-click suggestion for an idle human city: repeat the last finished
// item when it can be queued again, otherwise the recommended build.
export function idleSuggestion(city) {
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

export function isIdleHumanCity(city) {
  return state.matchMode === 'human-vs-llm' && city.owner === 'human' && city.queue.items.length === 0;
}

export function idleHumanCities() {
  return citiesOf('human').filter(isIdleHumanCity);
}

function logIdleCities() {
  const idle = idleHumanCities();
  if (!idle.length) return;
  // The city's own tag says it, and whoever waits at the bottom of the board.
  log(`Idle production: ${idle.map(city => city.name).join(', ')}. Tap the city to pick what it builds.`, 'warn', { kind: 'city', side: 'human', toast: false });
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
  return STYLE_PERSONALITY[sideStyle(side)] || 'balanced';
}

export function playerPicksResearch(side) {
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
export function scienceIncome(side) {
  const own = citiesOf(side);
  return own.reduce((sum, city) => sum + cityEconomy(city, state.mapByKey, own.length).totalYields.sci, 0);
}

// Names of what a tech opens for this side (units of the other side left out).
export function unlockText(side, techId) {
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
  for (const side of step.cancelled) log(`${sideLabel(side)} lost their Beacon`, side === 'human' ? 'warn' : 'ok', { kind: 'beacon', side, rank: 2 });
  if (step.winners.length) {
    state.scienceWinner = step.winners.length > 1 ? 'draw' : step.winners[0];
    return;
  }
  for (const side of ['human', 'bot']) {
    const beacon = state.beacons[side];
    if (!beacon) continue;
    const city = getCityById(beacon.cityId);
    log(`${sideLabel(side)} Beacon in ${city?.name || 'a city'}: ${beacon.turnsLeft} ${beacon.turnsLeft === 1 ? 'turn' : 'turns'} to a Science win`, side === 'human' ? 'ok' : 'warn', { kind: 'beacon', side, rank: 2 });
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
  return scaleScience(state, side, science, handicapFor(side));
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
export function buildProofSnapshot(tag = 'turn') {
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
  if (state.matchMode === 'human-vs-llm') reviewOrders();
  updateDominion();
  updateBeacons();
  state.score = scoreBoard(state);
  const proof = buildProofSnapshot('turn');
  // For the event log: the status line already counts the turns.
  log(message(proof), 'ok', { kind: 'turn', toast: false });
  // Once per turn: name every human city whose production sits idle, and
  // count down the last turns before the score decides (M9).
  if (!checkVictory()) {
    logIdleCities();
    const limit = matchTurnLimit();
    const left = turnsLeft(state.turn, limit);
    if (left === 5) log(`5 turns left: when turn ${limit} ends, the higher score wins`, 'warn', { kind: 'turn', rank: 2, short: '5 turns left. Then the higher score wins.' });
    else if (left === 1) log(`Last turn: when turn ${limit} ends, the higher score wins`, 'warn', { kind: 'turn', rank: 2, short: 'The last turn. The higher score wins.' });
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
  pacer = paced() ? createPacer(motion) : null;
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

const OWN_WALK_MAX_MS = 1500;

export let roundInFlight = false;
export let startInFlight = false;

async function runSimulationRound() {
  state.phase = 'simulation';
  state.captureMode = false;
  state.goTo = false;
  syncUi();

  if (await runAiSide('human')) return;

  emitGameEvent('turn.botStarted');
  if (await runAiSide('bot')) return;

  if (!state.inMatch) return;
  if (runBarbarianTurn()) return;
  completeTurnCycle(proof => `Round ${state.turn - 1}: ${matchupText()} | ${proof.proofInputHash.slice(0, 14)}...`);
}

// walkMs: how long the player's own people take to walk what they walk now.
// When the board last changed hands: the second tap of a nervous double one
// neither skips the rival's turn nor ends the next (input.js).
let handedAt = -Infinity;
const HAND_GUARD_MS = 500;
export function justHanded() {
  return performance.now() - handedAt < HAND_GUARD_MS;
}

async function runBotTurn(walkMs = 0) {
  if (state.phase !== 'player') return;

  const since = performance.now();
  handedAt = since;
  state.phase = 'bot';
  // The board is the rival's now: no card of ours stays over it.
  state.captureMode = false;
  state.goTo = false;
  state.selectedUnitId = null;
  state.cityCardId = null;
  for (const unit of state.humans) unit.selected = false;
  syncUi();
  log(`Opponent turn: ${inSentence(aiName({ style: true }))}`, '', { kind: 'turn', side: 'bot' });
  showTurnBanner('Bots are moving', 'bot');
  emitGameEvent('turn.botStarted');
  // The board shows them arrive before it turns to the rival.
  await pause(Math.min(walkMs, OWN_WALK_MAX_MS));
  if (!state.inMatch) return;

  if (await runAiSide('bot')) return;
  if (!state.inMatch) return;
  if (runBarbarianTurn()) return;
  await holdRivalPlate(since);
  if (!state.inMatch) return;

  state.phase = 'player';
  handedAt = performance.now();
  completeTurnCycle(proof => `Turn ${state.turn - 1} closed. Proof: ${proof.proofInputHash.slice(0, 14)}...`);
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
        log(`Raiders ride out of a camp${nearText(ev.q, ev.r)}`, 'warn', { kind: 'combat', side: null, at: { q: ev.q, r: ev.r } });
      }
    },
    onAction: (action, events, unit) => {
      reportEvents(events, 'barbarian');
      refreshFog(events);
      queueActionFx(action, BARBARIAN, { events }, { q: unit.q, r: unit.r });
    },
  });
  invalidate();
  return !state.inMatch || checkVictory();
}

export async function endPlayerTurn() {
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
    foldGoalsAndBriefing();
    beginBriefingRound();
    const walkMs = advanceOrders();
    restIdleHumans();
    runCityPhase('human');
    await runBotTurn(walkMs);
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
export let autoPlay = false;
let autoPlayTimer = null;
const AUTO_PLAY_GAP_MS = { paced: 450, still: 900 };

export function setAutoPlay(on) {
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
export function finishMatch(result, { winner = null, manual = false, reason = null, turn = null, ahead = null } = {}) {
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
  foldGoalsAndBriefing({ round: true });
  buildProofSnapshot('end');
  uxOutcome(playerResult(winner, state.matchMode) || 'draw', endTurn);
  autoPlay = false;
  clearTimeout(autoPlayTimer);
  autoPlayTimer = null;
  clearThinking();
  state.phase = 'finished';
  state.captureMode = false;
  state.goTo = false;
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

export function resetArena({ quiet = false } = {}) {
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
  state.goTo = false;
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
  foldGoalsAndBriefing({ round: true });
  uxReset();
  state.matchMode = ui.modeSelect.value;
  state.selectedAI = rivalId(ui.aiSelect.value, state.selectedAI);
  state.selectedHumanModel = rivalId(ui.llmHumanSelect.value, state.selectedHumanModel);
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
  if (ok && !quiet) log(`Arena reset: each side has a capital, a ${unitDisplayName('human', 'settler')} or ${unitDisplayName('bot', 'settler')}, and a small army.`, 'warn', { phone: false });
  if (ok) log(`Map: ${MAP_SIZES[state.mapSize].label} island, seed ${state.seed}`, '', { toast: false });
}

// Every listener of the page (input.js), registered once.
initInput();

// The setup card asks for a seed or a size other than the map on screen.
function mapIsStale() {
  const seed = normalizeSeed(ui.seedInput.value);
  return (seed != null && seed !== state.seed) || normalizeMapSize(ui.mapSizeSelect.value) !== state.mapSize;
}

// A new seed or size redraws the map right away, before the match starts.
export function onMapSettingChange() {
  if (state.inMatch || startInFlight || roundInFlight) return;
  if (!mapIsStale() && !state.matchOver && !state.arenaUsed) return;
  resetArena({ quiet: true });
}

export async function startGame() {
  if (state.inMatch || startInFlight || roundInFlight) return;
  startInFlight = true;
  try {
    // A finished (or ended) match leaves its map, cities, units, proofs,
    // victory state and banner behind: Start clears all of it exactly like
    // Reset Arena before the new match begins.
    if (state.arenaUsed || state.matchOver) {
      resetArena({ quiet: true });
      log('New match: arena reset (map, cities, units, proofs and victory state).', 'warn', { phone: false });
    } else if (mapIsStale()) {
      resetArena({ quiet: true });
    }
    state.arenaUsed = true;
    // What the last match still had to say is no news for this one.
    clearNotices();
    // Without a wallet the match is a practice game: proofs are tagged
    // walletless and the anti-farm metadata marks them not reward-eligible.
    state.walletless = !state.connected;
    const matchup = matchupText();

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
    state.goTo = false;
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
    uxStart();
    hideBanner();
    fitCamera();
    // The first voice of a match is the first task: this one is for the log.
    log(startNote, state.walletless ? 'warn' : 'ok', { toast: false });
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
    tellFirstTask();
    emitGameEvent('match.started');
  } finally {
    startInFlight = false;
    syncUi();
    // Again now that the match panels are up: the opening view makes room
    // for them.
    if (state.inMatch && !state.cameraTouched) fitCamera();
  }
}

// ---- Map view: 2D / 3D ---------------------------------------------------
// 2D starts at once (instant first paint); 3D is a dynamic import, so any
// failure (no WebGL 2, no import maps, a broken vendor file) leaves 2D
// running. Renderers own no game state: switching keeps the match, the
// selection and the camera focus.

export const urlOptions = parseUrlOptions(location.search);
export const store = safeStorage(() => globalThis.localStorage);
{
  let reducedMotion = false;
  try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { reducedMotion = false; }
  motion = resolveMotion({ url: urlMotion, stored: store.get(SETTINGS_KEYS.motion), reducedMotion, automated: !!navigator.webdriver });
  document.body.dataset.motion = motion;
  updateMotionButton();
  followMotion(() => motion);
}

// ---- Sound ---------------------------------------------------------------
// Nothing is created or fetched before the first gesture. Music (theme)
// starts then; the ambient loop runs during a match.

export let audioSettings = loadAudioSettings(store);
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

export function setAudioSettings(next) {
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
  pick: (clientX, clientY) => hexAtClient(clientX, clientY),
  getFog: side => (state.fog?.[side] ? { visible: [...state.fog[side].visible], seen: [...state.fog[side].seen] } : null),
  // The rules engine's movement ring for a unit, over its side's fogView.
  reachable: unitId => {
    const unit = getUnitById(unitId);
    if (!unit) return [];
    return [...reachable(aiView(unit.kind), unit).values()].map(h => ({ ...h }));
  },
  getHighlights: () => computeHighlights(),
  // The trips under way and the route the board shows.
  getOrders: () => [...orders].map(([id, order]) => ({ unitId: id, ...order })),
  getTrail: () => buildFrame().trail,
  sendUnit: (unitId, q, r) => sendUnit(getUnitById(unitId), { q, r }),
  // The yields drawn on hexes right now.
  getYieldMarks: () => buildFrame().yields.map(({ q, r, food, prod, sci }) => ({ q, r, food, prod, sci })),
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
  getBriefing: () => ({ open: !ui.briefing.hidden, items: (state.briefing || []).map(item => ({ ...item })) }),
  getEndGame: () => (lastEndGame ? { ...lastEndGame } : null),
  getVictory: () => (state.victory ? { ...state.victory } : null),
  getScores: () => scoreBoard(state),
  getPayoff: () => payoffText(payoffItems()),
  getTurnLimit: () => matchTurnLimit(),
  getEndScreen: () => ({ open: endCardOpen && ui.resultBanner.classList.contains('show'), kicker: ui.endKicker.textContent, plate: ui.resultPlate.textContent, reason: ui.endReason.textContent, points: timelineFrom(state.proofs).points.length }),
};

// ---- Boot ----------------------------------------------------------------

mountRenderer2D();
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
// Before the first view: the phone layout frees most of the board.
initPhoneLayout();
resetArena();
updateSoundControls();

probeWebGL();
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
    log('Terrain, unit and structure sprites loaded.', 'ok', { phone: false });
  })
  .catch(() => log('Sprite loading failed, using fallback visuals.', 'warn'));

log('Ready: found cities, grow them, research four eras, and win by Conquest, Dominion or the Beacon.', 'ok', { phone: false });
if (FAST_SCIENCE > 1) log('Test mode: science x10 (fastsci). Matches are tagged and not reported to the hub.', 'warn');

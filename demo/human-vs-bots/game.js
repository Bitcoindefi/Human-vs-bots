// Human vs Bots, the game page: state, the match lifecycle and its wiring
// (M10 split). A match is played in ciclo.js, the same for the simulator and for
// a saved match (libro.js); this file gives it the player's orders, drives the
// turn of the others at the pace the board shows it, tells its news (log, sound,
// animation) and keeps it written down. Rendering is in render.js, the HUD in
// ui.js and every listener in input.js.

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
import { aiPlayerName, allCallsFailed, inSentence, requestedModel, rivalId, RIVALS, spectatedSides } from './rival-labels.js';
import { DRAWN, LINE_MAX, nextWork, planRoad, progressOf } from './obra.js';
import { alarm, bestSite, citiesIn, look, newOrder, newsFrom, nextStep, ownInTheWay, routes, scoutGoal, trace, turnsToWalk } from './rumbo.js';
import {
  BEACON_TURNS,
  bordersShare,
  canQueueItem,
  cityEconomy,
  conquerTileBlocker,
  foundCityBlocker,
  isCivilian,
  productionOptionsFor,
} from './empire.js';
import { createResearchState, ERAS, eraIndex, findTech } from './tech-tree.js';
import {
  hexDistance,
  hexToPixelRaw,
  key,
  neighbors,
} from './hex.js';
import {
  beginMatch,
  DIFFICULTY_HANDICAP,
  endByHand,
  giveOrder,
  heuristicAnswer,
  newMatch,
  refreshFog,
  requestFor,
  round,
  setUp,
  UNIT_STATS,
} from './ciclo.js';
import { photoOf } from './foto.js';
import { bookText, bookTrouble, exportMatch, forgetMatch, importMatch, keepBook, openBook, playBook, resumeMatch, savedMatch, saveMatch, savePhoto, sealNow } from './libro.js';
import { BARBARIAN, CAMP_ATTACK, CAMP_REWARD, movesLeftOf, queueContext, reachable, SIEGE, THIRDS } from './rules.js';
import { chooseCityBuild, cityRests } from './ai-heuristic.js';
import { createSeededRng } from './rng.js';
import { normalizeMapSize, normalizeSeed } from './mapgen.js';
import { fogView } from './fog.js';
import { IMPROVEMENTS } from './terrain-work.js';
import { rebuildBarbarianIndex } from './barbarians.js';
import { grewInto } from './caserio.js';
import { placeAt, placeName, placesSeen, rumourLine, visitLine } from './lugares.js';
import { aimText } from './metas.js';
import { hasRival, isWorld, normalizeMode } from './mundo.js';
import { buildProofSnapshot as buildProofPayload, RULES_VERSION, stateHash } from './proof.js';
import {
  playerResult,
  scoreBoard,
  timelineFrom,
  turnsLeft,
} from './victory.js';
import { capital, cityName, eraWord, givesText, has, inLine, listText, t, techName, thing } from './textos.js';
import { payoffText } from './context-actions.js';
import { DEFAULT_VIEW3D } from './camera3d.js';
import { createAudioEngine } from './audio.js';
import { followMotion, subjectOf } from './retratos.js';
import { fighter, nameOf, PEOPLE, workGives } from './voces.js';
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
  log as say,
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

// How the page shows each unit; its numbers are in ciclo.js. tier: 1 basic, 2
// from Smeltery, 3 from Automata (2D draws gold pips).
const UNIT_LOOKS = {
  warrior: { sprite: 'Warrior.png', label: 'W', tier: 1 },
  car: { sprite: 'Tank.png', label: 'C', tier: 2 },
  tank: { sprite: 'Tank.png', label: 'T', tier: 3 },
  robot: { sprite: 'Infantry.png', label: 'R', tier: 1 },
  robot_mk2: { sprite: 'Musketman.png', label: 'M', tier: 2 },
  sentinel: { sprite: 'Cavalry.png', label: 'S', tier: 3 },
  settler: { sprite: 'Settler.png', label: 'S', canAttack: false, tier: 1 },
  worker: { sprite: 'Worker.png', label: 'K', canAttack: false, tier: 1 },
};
export const UNIT_DEFS = Object.fromEntries(Object.entries(UNIT_LOOKS).map(([id, look]) => [id, { ...UNIT_STATS[id], ...look }]));

// ?fastsci=1 multiplies science by 10. For local verification only: such
// matches are tagged in their proofs and never reported to the hub.
export const FAST_SCIENCE = new URLSearchParams(globalThis.location?.search || '').get('fastsci') === '1' ? 10 : 1;

// The difficulty is a handicap on the bots' production and science (ciclo.js),
// shown in the HUD and written into every proof.
export { DIFFICULTY_HANDICAP };

export function handicapRecord() {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  return { side: 'bot', difficulty: state.selectedDifficulty, multiplier };
}

// "Bots -10% production and science" (null when there is no handicap).
export function handicapText() {
  const multiplier = DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1;
  if (multiplier === 1) return null;
  const pct = Math.round((multiplier - 1) * 100);
  return t('handicap', { who: sideLabel('bot'), pct: `${pct > 0 ? '+' : ''}${pct}` });
}

// Why not, in full: 'why.queue.already-built' and its neighbours (textos.js),
// or the plain no of that family.
const whyNot = (family, reason) => t(has(`why.${family}.${reason}`) ? `why.${family}.${reason}` : `why.${family}.no`);

// Why a worker cannot build here (terrain-work.improvementBlocker reasons).
export function improveReasonText(id, reason) {
  switch (reason) {
    case 'wrong-terrain': return whyNot('build', id);
    case 'already-built': return t('why.build.already-built', { what: thing(id, { a: true }) });
    case 'needs-tech': {
      const tech = IMPROVEMENTS[id]?.tech;
      return tech ? t('why.build.needs-tech', { tech: techName(tech) }) : t('why.build.needs-more');
    }
    default: return whyNot('build', reason);
  }
}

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
  // 'match', or 'world': nobody to beat and no end (mundo.js); and who the
  // player is, the face of the cover, the news and the first pioneer.
  mode: 'match',
  person: 'alba',
  // Who lives on the other side of a world: 'none' or 'calm' (mundo.js).
  worldRival: 'none',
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

// The match on the board (ciclo.js newMatch), with `state` as its board. Set by
// initializeArena and openMatchFile; the news of the match come to hear().
let match = null;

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
  if (isWorld(state)) return t('status.world');
  return state.matchMode === 'llm-vs-llm'
    ? t('status.watch', { a: aiName({ side: 'human', style: true }), b: inSentence(aiName({ style: true })) })
    : t('status.against', { name: inSentence(aiName({ style: true })) });
}

export function aiProviderLabel(providerId = state.aiOpponent.provider) {
  const room = { proxy: 'proxy', 'local-openai': 'local', mcp: 'mcp' }[providerId] || 'heuristic';
  return t(`room.ai.${room}`);
}

// World position of a hex centre. The camera maps it to the screen.
export function hexToPixel(q, r) {
  return hexToPixelRaw(q, r, HEX_SIZE);
}

// Neighbours on the map (hex.js order).
export function getNeighbors(q, r) {
  return neighbors(q, r).filter(p => state.mapByKey[key(p.q, p.r)]);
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
function combatantName(unit, { hit = false, trade = false } = {}) {
  const of = unit && state.matchMode === 'llm-vs-llm' ? sideLabel(unit.kind) : '';
  const named = ['human', 'bot'].includes(unit?.kind);
  return fighter(unit, { name: named ? unitName(unit) : '', a: named ? thing(unit.unitType, { side: unit.kind, a: true }) : '', hit, trade, of, neighbour: isWorld(state) });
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
  // What is played again already sounded, and the hub already knows.
  if (replaying) return;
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

// What the match is to be played with, as the cover and the options say.
function choices(seed) {
  return {
    seed,
    size: normalizeMapSize(ui.mapSizeSelect.value),
    mode: state.mode,
    human: state.matchMode === 'llm-vs-llm' ? 'ai' : 'person',
    rival: isWorld(state) ? state.worldRival : state.selectedAI,
    self: state.selectedHumanModel,
    difficulty: state.selectedDifficulty,
    victories: readVictoryToggles(),
    asked: usesLlmProvider() ? { provider: state.aiOpponent.provider, model: askedModel() } : null,
    science: FAST_SCIENCE,
  };
}

// What only the page needs on a fresh board: where each hex is (the camera
// decides what is on screen) and who everybody is.
function dressBoard({ faces = true } = {}) {
  for (const cell of state.mapCells) Object.assign(cell, hexToPixel(cell.q, cell.r));
  for (const unit of [...state.humans, ...state.bots]) dressUnit(unit);
  if (faces) faceThePlayer();
  state.mapVersion += 1;
}

// The first pioneer is whoever the player is.
function faceThePlayer() {
  const first = state.humans.find(unit => unit.unitType === 'settler');
  if (first && PEOPLE[state.person]) first.person = state.person;
}

// Pioneers and Workers are somebody: a face of their own for life.
function dressUnit(unit) {
  unit.selected = false;
  const who = subjectOf(unit);
  if (PEOPLE[who]) unit.person = who;
}

export function sideLabel(side) {
  if (state.matchMode === 'llm-vs-llm') return spectatedSides(usesLlmProvider())[side];
  if (side === 'human') return t('side.human');
  return t(isWorld(state) ? 'side.neighbour' : 'side.bot');
}

// Who did it, in the news of the other side: one name, so the line agrees with
// it. 'Ram founded a city', 'The neighbour lost a Beacon'.
function doer(side) {
  if (side === 'human' || isWorld(state) || state.matchMode === 'llm-vs-llm') return sideLabel(side);
  return RIVALS[rivalId(state.selectedAI)].name;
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

// A new island for the setup on the cover. Ids restart with every one.
function initializeArena() {
  forgetEverything();
  try {
    match = newMatch(choices(normalizeSeed(ui.seedInput.value) ?? randomSeed()), { state, tell: hear });
  } catch (error) {
    console.warn(error);
    return false;
  }
  dressBoard();
  return true;
}

// What the page remembers of the match that was on the board.
function forgetEverything() {
  campsSighted.clear();
  placesSighted.clear();
  herdsSighted.clear();
  deedsTold.clear();
  forgetOrders();
  state.aiStats = { human: emptyAiStats(), bot: emptyAiStats() };
  aiLastTurn.human = null;
  aiLastTurn.bot = null;
  resetFeed();
}

// ' near Haven', or nothing when no city of the player's is close: nobody counts
// hexes to know where something is.
function nearText(q, r) {
  const city = nearestOwnCityName(q, r);
  return city ? t('near', { city }) : '';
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
    log(t('news.camp.seen', { near: nearText(camp.q, camp.r), n: CAMP_REWARD }), 'warn', { kind: 'combat', side: null, at: { q: camp.q, r: camp.r } });
    emitGameEvent('camp.sighted', { q: camp.q, r: camp.r });
  }
}

// So does the first sight of a place, by its name: it is worth going to.
const placesSighted = new Set();
function notePlaceSightings() {
  if (!state.inMatch) return;
  const viewer = fogViewer() || 'human';
  for (const place of placesSeen(state, viewer)) {
    if (placesSighted.has(place.id)) continue;
    placesSighted.add(place.id);
    const at = { q: place.q, r: place.r };
    if (place.state === 'done') {
      log(t('news.place.gone', { what: placeName(place) }), '', { toast: false, kind: 'place', side: null, at });
      continue;
    }
    log(t('news.place.seen', { what: placeName(place), near: nearText(place.q, place.r) }), 'ok', { kind: 'place', side: null, at });
    emitGameEvent('place.sighted', { kind: place.kind, ...at });
  }
}

// A hermit who has met us moves in somewhere else: she sends word.
function tellPlace(ev) {
  const place = state.places.find(other => other.id === ev.placeId);
  if (ev.why !== 'back' || !place || !inSight(ev.q, ev.r)) return;
  placesSighted.add(place.id);
  log(rumourLine(ev), 'ok', { kind: 'place', side: null, at: { q: ev.q, r: ev.r } });
}

// The first herd of each kind, with what one can do about it, and what the
// player's own people did beside one (fauna.js). What the others do is theirs.
const herdsSighted = new Set();
const deedsTold = new Set();
const herdName = kind => t(`herd.${kind}`);
function noteHerdSightings() {
  if (!state.inMatch) return;
  for (const herd of state.herds || []) {
    if (herdsSighted.has(herd.kind) || !inSight(herd.q, herd.r)) continue;
    herdsSighted.add(herd.kind);
    log(t('news.herd.seen', { what: capital(herdName(herd.kind)), near: nearText(herd.q, herd.r) }), 'ok', { kind: 'place', side: null, at: { q: herd.q, r: herd.r } });
  }
}

function tellHerd(ev) {
  const lost = ev.type === 'herd_hunted' && ev.from === 'human' && ev.side !== 'human';
  const deed = ev.type.slice('herd_'.length);
  if (!ours('human') || (!lost && (ev.side !== 'human' || !['hunted', 'tended', 'tamed'].includes(deed)))) return;
  const unit = getUnitById(ev.unitId);
  const vars = { what: herdName(ev.kind), who: unit ? whoIs(unit, { hit: deed === 'tended' }) : '', city: cityName(ev.cityName), food: ev.food, left: ev.left, care: ev.care, need: ev.need };
  // Once it is known how it goes, it is only for the notebook; what stays or is
  // lost is always worth saying.
  const loud = lost || deed === 'tamed' || !deedsTold.has(deed);
  deedsTold.add(deed);
  log(t(`news.herd.${lost ? 'lost' : deed}`, vars), lost ? 'warn' : 'ok', { toast: loud, kind: 'city', side: 'human', at: { q: ev.q, r: ev.r } });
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

// The place on a hex as the viewer knows it (lugares.js), or null: one nobody
// has come upon is not there for a tap, and one somebody else dealt with in the
// fog looks as it did.
export function knownPlaceAt(q, r) {
  const viewer = fogViewer();
  return viewer ? placeAt({ places: placesSeen(state, viewer) }, q, r) : placeAt(state, q, r);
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

export function getUnitById(id) {
  return state.humans.find(u => u.id === id) || state.bots.find(u => u.id === id) || (state.barbarians || []).find(u => u.id === id);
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
  return thing(unit.unitType, { side: unit.kind, person: unit.person });
}

// One of the player's own in the news: by name when it has one, else 'Your
// Car'; hit: further on in the line, 'your Car'.
export function whoIs(unit, { hit = false } = {}) {
  return nameOf(unit) || t(hit ? 'who.yours.hit' : 'who.yours', { what: inLine(unitName(unit)) });
}

// ---- The news of a match -----------------------------------------------------
// Whatever happens in a match is told by ciclo.js as it happens; here it becomes
// lines of the event log, sounds, animation and the briefing of the turn. Each
// `news` is explained at the top of ciclo.js.

// What a rival raises is worth a warning; a neighbour's walls are its own business.
const toneOf = side => (side === 'human' ? 'ok' : isWorld(state) ? '' : 'warn');

const HEARD = {
  events: ({ events, by }) => reportEvents(events, by),
  fog: () => {
    noteCampSightings();
    notePlaceSightings();
    noteHerdSightings();
  },
  played: ({ side, events, before }) => queueActionFx(events, side, before),
  rested: ({ side, count }) => log(t('news.rested', { n: count }), '', { toast: false, kind: 'move', side }),
  grew: ({ side, city }) => {
    // With four cities somebody grows every turn: the notebook has them together.
    if (side === 'human') noteBriefing({ kind: 'grew', city: city.name, pop: city.pop, q: city.q, r: city.r });
    if (cityNewsVisible(city)) log(t(ours(side) ? 'news.grew' : 'news.grew.other', { city: cityName(city.name), n: city.pop, who: doer(side) }), side === 'human' ? 'ok' : '', { toast: ours(side) && citiesOf(side).length < 4, kind: 'city', side });
    if (ours(side) && grewInto(city)) log(t(`news.town.${grewInto(city)}`, { city: cityName(city.name) }), 'ok', { kind: 'city', side, rank: 1, at: { q: city.q, r: city.r } });
    emitGameEvent('city.grew', { side });
  },
  built: ({ side, city, item }) => {
    if (side === 'human') noteBriefing({ kind: 'built', city: city.name, item: item.id, q: city.q, r: city.r });
    if (item.kind === 'unit') return;
    if (item.kind !== 'project' && cityNewsVisible(city)) log(t(ours(side) ? 'news.built' : 'news.built.other', { city: cityName(city.name), what: thing(item.id, { side, a: true }), who: doer(side) }), toneOf(side), { kind: 'city', side });
    emitGameEvent('production.building', { side });
  },
  trained: ({ side, city, item, unit }) => {
    if (inSight(unit.q, unit.r)) pushFx({ type: 'spawn', unitId: unit.id });
    if (cityNewsVisible(city)) log(t(ours(side) ? 'news.trained' : 'news.trained.other', { city: cityName(city.name), what: thing(item.unitType, { side, a: true }), who: doer(side) }), toneOf(side), { kind: 'city', side });
    emitGameEvent('production.unit', { side });
  },
  crowded: ({ side, city, item }) => {
    if (cityNewsVisible(city)) log(t('news.blocked', { city: cityName(city.name), what: thing(item.id, { side, a: true }) }), 'warn', { kind: 'city', side });
  },
  waiting: ({ side, city, item }) => {
    if (match?.hands[side] === 'person') log(t('news.waiting', { city: cityName(city.name), what: thing(item.id, { side, a: true }) }), 'warn', { kind: 'city', side });
  },
  lit: ({ side, city }) => {
    if (isWorld(state)) log(t('news.beacon.lit.world', { city: cityName(city.name) }), side === 'human' ? 'ok' : '', { toast: side !== 'human', kind: 'beacon', side });
    else log(ours(side)
      ? t('news.beacon.lit', { city: cityName(city.name), n: BEACON_TURNS })
      : t('news.beacon.lit.other', { city: cityName(city.name), who: doer(side), n: BEACON_TURNS }), side === 'human' ? 'ok' : 'warn', { kind: 'beacon', side });
    if (inSight(city.q, city.r)) pushFx({ type: 'pulse', q: city.q, r: city.r, tone: 'gold', size: 1.7 });
  },
  studying: ({ side, tech }) => {
    if (playerPicksResearch(side) && state.inMatch) log(t('news.studying', { what: techName(tech) }), '', { toast: false, kind: 'research', side });
  },
  researched: ({ side, techs, eraBefore }) => reportResearch(side, techs, eraBefore),
  camps: ({ events }) => {
    for (const ev of events) {
      if (ev.type !== 'raider_spawned' || !inSight(ev.q, ev.r)) continue;
      pushFx({ type: 'spawn', unitId: ev.unitId });
      pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'hit', size: 0.9 });
      log(t('news.camp.ride', { near: nearText(ev.q, ev.r) }), 'warn', { kind: 'combat', side: null, at: { q: ev.q, r: ev.r } });
    }
  },
  raider: ({ events, unit }) => queueActionFx(events, BARBARIAN, { q: unit.q, r: unit.r }),
  beacons: ({ cancelled, winners }) => reportBeacons(cancelled, winners),
  fauna: ({ news }) => news.forEach(tellHerd),
  places: ({ news }) => news.forEach(tellPlace),
  world: ({ news }) => news.forEach(tellWorld),
  turn: () => closeOnPage(),
  over: ({ result }) => {
    if (!replaying) finishMatch(result);
  },
};

// A match that is being played again (openMatchFile) makes no sound and moves
// nothing on the board, and only its last turns reach the event log.
let replaying = false;
let deaf = false;

function hear(news, data) {
  if (news === 'trained') dressUnit(data.unit);
  if (deaf) {
    if (news === 'turn') keepScore();
    // What got done in a world stays in the log however long ago it was.
    if (news === 'world') data.news.filter(ev => ev.type === 'goal').forEach(writeGoal);
    return;
  }
  // Whatever goes wrong while it is told, the match itself goes on.
  try {
    HEARD[news]?.(data);
  } catch (error) {
    console.error(`The page could not tell '${news}'`, error);
  }
}

function log(text, cls = '', options = {}) {
  if (!replaying) say(text, cls, options);
  else if (!deaf) chronicle.add({ text, kind: options.kind, side: options.side, turn: state.turn, tone: cls, who: options.who });
}

// ---- The news of a world (metas.js) ----
// Somebody proposes something, or it got done: one of the player's people says
// it once, with the news of the morning, and what got done stays in the log
// with its turn. What got done comes before any other good news.
function writeGoal(ev) {
  chronicle.add({ text: aimText(ev, 'done'), kind: 'goal', side: 'human', turn: ev.turn, tone: 'ok', who: ev.who });
}

function tellWorld(ev) {
  if (ev.type === 'camps_back') {
    log(aimText(ev), 'warn', { kind: 'combat', side: null, who: ev.who });
    return;
  }
  if (['favour', 'favour_gone', 'favour_done', 'place'].includes(ev.type)) {
    tellFavour(ev);
    return;
  }
  const text = aimText(ev, ev.type === 'goal' ? 'done' : 'ask');
  const at = ev.q == null ? null : { q: ev.q, r: ev.r };
  noteBriefing({ kind: ev.type, text, who: ev.who, ...at });
  if (ev.type === 'idea') {
    log(text, '', { toast: true, always: true, kind: 'turn', side: 'human', who: ev.who, at, brief: aimText(ev, 'brief') });
    return;
  }
  log(text, 'ok', { always: true, kind: 'goal', side: 'human', who: ev.who, rank: 2, at });
  if (replaying) return;
  if (ev.q != null && inSight(ev.q, ev.r)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'gold', size: 1.7 });
  emitGameEvent('goal.done', { side: 'human' });
}

// Somebody asks for a favour, or got it, or a place turned up: one of the
// player's people says it, like an idea.
function tellFavour(ev) {
  const done = ev.type === 'favour_done';
  // Who carries it is worth knowing: nobody else can deliver it.
  const carrier = ev.type === 'favour' && ev.step > 0 ? getUnitById(ev.unitId) : null;
  const text = `${aimText(ev, done ? 'done' : 'ask')}${carrier ? ` ${t('favour.carrier', { who: whoIs(carrier, { hit: true }) })}` : ''}`;
  const at = ev.q == null ? null : { q: ev.q, r: ev.r };
  if (ev.type === 'place') placesSighted.add(ev.placeId);
  if (ev.type === 'favour_gone') {
    log(text, '', { toast: false, kind: 'turn', side: 'human', who: ev.who });
    return;
  }
  noteBriefing({ kind: done ? 'goal' : 'idea', text, who: ev.who, ...at });
  log(text, done ? 'ok' : '', { toast: true, always: true, kind: done ? 'place' : 'turn', side: 'human', who: ev.who, at, ...(done ? {} : { brief: aimText(ev, 'brief') }) });
  if (replaying || !done) return;
  if (at && inSight(at.q, at.r)) pushFx({ type: 'pulse', ...at, tone: 'gold', size: 1.5 });
  emitGameEvent('favour.done', { side: 'human' });
}

// The player's own side, for the lines that say "we".
const ours = side => side === 'human' && state.matchMode !== 'llm-vs-llm';

// The modifiers of a blow in words; combat names some of them its own way.
const MOD_NAMES = { Counter: 'Type advantage', 'Defender counter': 'Defender type advantage' };
export const modText = label => (has(`mod.${MOD_NAMES[label] || label}`) ? t(`mod.${MOD_NAMES[label] || label}`) : label);

function blowText(ev) {
  const killed = !ev.counter && (getUnitById(ev.targetId)?.alive === false || !combatantById(ev.targetId));
  return {
    deal: ev.dmg,
    back: killed ? t('fight.kills') : ev.counter ? t('fight.counter', { n: ev.counter }) : t('fight.none'),
    mods: (ev.modifiers || []).map(modText).join(', '),
  };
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
        // One that goes on by itself was already news when it set off.
        if (source === 'player') log(t('news.moved', { who: whoIs(unit) }), '', { kind, side: ev.side });
        else if (source !== 'order' && ev.path.some(h => seenBy(viewer, ev.side, h.q, h.r))) {
          log(t('news.moved', { who: combatantName(unit) }), '', { kind, side: ev.side === BARBARIAN ? null : ev.side });
        }
        break;
      case 'attacked': {
        const target = combatantById(ev.targetId);
        const at = target || unit;
        // A fight between others is news only where the viewer sees it.
        const mine = !viewer || ev.side === viewer || ev.targetSide === viewer;
        if (mine || inSight(at.q, at.r) || inSight(unit.q, unit.r)) {
          // The preview the player saw, as it came out: damage, counter, why.
          const blow = blowText(ev);
          const line = t(blow.mods ? 'news.attack.mods' : 'news.attack', { who: capital(combatantName(unit)), foe: combatantName(target, { hit: true }), ...blow });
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
          const how = ev.counter ? '.own' : ev.by == null ? '.walls' : '';
          log(t(`${ev.side === 'human' ? 'news.fell' : 'news.destroyed'}${how}`, { who: capital(combatantName(unit, { trade: true })) }), lossTone(ev.side, by?.kind, viewer || 'human'), { toast: true, kind, side: by?.kind === BARBARIAN ? null : by?.kind || null, rank: ev.side === 'human' ? 2 : 1 });
        }
        emitGameEvent('unit.destroyed', { side: unit.kind === BARBARIAN ? 'bot' : unit.kind });
        break;
      }
      case 'promoted':
        if (!viewer || ev.side === viewer || inSight(unit.q, unit.r)) {
          log(t('news.promoted', { who: capital(combatantName(unit)), n: ev.level }), ev.side === 'bot' ? '' : 'ok', { kind: 'combat', side: ev.side });
        }
        break;
      case 'camp_cleared':
        if (!viewer || ev.side === viewer || inSight(ev.q, ev.r)) {
          const line = !ours(ev.side) ? t('news.camp.other', { who: doer(ev.side) }) : ev.cityName ? t('news.camp.for', { n: ev.reward, city: cityName(ev.cityName) }) : t('news.camp');
          log(line, ev.side === 'bot' ? 'warn' : 'ok', { kind: 'combat', side: ev.side });
        }
        emitGameEvent('city.captured', { side: ev.side });
        break;
      case 'plundered': {
        const loss = ev.prod ? t('news.raid.prod', { n: ev.prod }) : ev.food ? t('news.raid.food', { n: ev.food }) : '';
        if (ev.side === 'human') noteBriefing({ kind: 'plundered', city: ev.cityName, loss, q: ev.q ?? null, r: ev.r ?? null });
        if (!viewer || ev.side === viewer || inSight(ev.q, ev.r)) {
          log(t('news.raid', { city: cityName(ev.cityName), loss: loss || t('news.raid.none') }), ev.side === (viewer || 'human') ? 'warn' : '', { kind: 'combat', side: null });
        }
        break;
      }
      case 'beacon_lost':
        log(ours(ev.side)
          ? t('news.beacon.dark', { city: cityName(ev.cityName) })
          : t('news.beacon.dark.other', { who: doer(ev.side), city: cityName(ev.cityName) }), ev.side === 'human' ? 'warn' : 'ok', { kind, side: ev.side, rank: 2 });
        break;
      case 'razed':
        if (ev.from === 'human') noteBriefing({ kind: 'captured', city: ev.cityName, by: doer(ev.by), razed: true, q: ev.q ?? null, r: ev.r ?? null });
        if (state.selectedCityId === ev.cityId) state.selectedCityId = null;
        if (state.cityCardId === ev.cityId) state.cityCardId = null;
        log(ours(ev.by)
          ? t('news.razed', { city: cityName(ev.cityName) })
          : t('news.razed.other', { who: doer(ev.by), city: cityName(ev.cityName) }), ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by, rank: 2 });
        emitGameEvent('city.razed', { side: ev.by });
        break;
      case 'captured':
        if (ev.from === 'human') {
          const lostCity = getCityById(ev.cityId);
          noteBriefing({ kind: 'captured', city: ev.cityName, by: doer(ev.by), q: lostCity?.q ?? ev.q ?? null, r: lostCity?.r ?? ev.r ?? null });
        }
        log(ours(ev.by)
          ? t('news.captured', { city: cityName(ev.cityName), n: ev.pop })
          : t('news.captured.other', { who: doer(ev.by), city: cityName(ev.cityName), n: ev.pop }), ev.by === 'human' ? 'ok' : 'warn', { kind, side: ev.by, rank: 2 });
        emitGameEvent('city.captured', { side: ev.by });
        break;
      case 'founded':
        if (state.selectedUnitId === ev.unitId) state.selectedUnitId = null;
        if (ev.side === 'human') state.selectedCityId = ev.cityId;
        // A rival city founded under the fog is not news yet: no name, place or sound.
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          log(ours(ev.side)
            ? t('news.founded', { city: cityName(ev.cityName) })
            : t('news.founded.other', { who: doer(ev.side), city: cityName(ev.cityName), near: nearText(ev.q, ev.r) }), ev.side === 'human' ? 'ok' : 'warn', { kind, side: ev.side, at: ev.side === 'human' ? null : { q: ev.q, r: ev.r } });
          emitGameEvent('city.founded', { side: ev.side });
        }
        break;
      case 'visited': {
        const place = { kind: ev.kind, tale: ev.tale };
        const at = { q: ev.q, r: ev.r };
        // What the player chose is told where it happened, whole; of the others
        // only that they were there first, and only to whoever sees it.
        if (ours(ev.side)) log(visitLine(ev), 'ok', { always: true, kind: 'place', side: ev.side, rank: 2, at });
        else if (seenBy(viewer, ev.side, ev.q, ev.r)) log(t('news.place.other', { who: doer(ev.side), what: placeName(place) }), '', { kind: 'place', side: ev.side, at });
        if (ev.joined != null) dressUnit(getUnitById(ev.joined));
        emitGameEvent('place.visited', { side: ev.side, kind: ev.kind, choice: ev.choice });
        break;
      }
      case 'conquered':
        if (source === 'player') log(t('news.claimed', { who: whoIs(unit) }), 'ok', { kind, side: ev.side, rank: 0 });
        else if (seenBy(viewer, ev.side, ev.q, ev.r)) log(t('news.claimed.near', { who: combatantName(unit), near: nearText(ev.q, ev.r) }), ev.side === 'bot' ? 'warn' : 'ok', { kind, side: ev.side, rank: 0 });
        break;
      case 'work_started':
        if (source === 'player' || seenBy(viewer, ev.side, ev.q, ev.r)) {
          log(t('news.work.start', { who: capital(combatantName(unit)), what: thing(ev.improvement, { a: true }), near: nearText(ev.q, ev.r), turns: t('turns', { n: ev.turns }) }), '', { toast: false, kind, side: ev.side });
        }
        break;
      case 'work_stopped':
        if (ev.side === 'human' || !viewer) {
          const about = { who: capital(combatantName(unit)), what: thing(ev.improvement, { a: true }), near: nearText(ev.q, ev.r) };
          log(t(ev.reason === 'moved' ? 'news.work.left' : 'news.work.cannot', about), '', { toast: false, kind, side: ev.side });
        }
        break;
      case 'improved': {
        if (seenBy(viewer, ev.side, ev.q, ev.r)) {
          const mine = !viewer || ev.side === viewer;
          // One more hex of a drawn line is no news: the end of it is.
          const along = orders.get(ev.unitId)?.kind === 'work';
          log(t('news.work.done', { what: thing(ev.improvement, { a: true }), near: nearText(ev.q, ev.r), gives: workGives(ev.improvement) }), mine ? 'ok' : '', { toast: mine && !along, kind, side: ev.side });
        }
        if (inSight(ev.q, ev.r)) pushFx({ type: 'build', q: ev.q, r: ev.r, improvement: ev.improvement, side: ev.side });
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
  const blow = { who: capital(combatantName(unit)), city: cityName(city.name), left: ev.left, max: ev.max, blow: ev.dmg };
  if (!mine) {
    log(t('news.siege.ours', blow), ev.side === 'human' ? 'ok' : '', { kind, side: ev.side });
    return;
  }
  if (siegeTold.get(city.id) !== state.turn) log(t('news.siege', blow), 'warn', { kind, side: ev.side, rank: 2, at: { q: ev.q, r: ev.r } });
  siegeTold.set(city.id, state.turn);
  noteBriefing({ kind: 'besieged', city: city.name, left: ev.left, max: ev.max, q: ev.q, r: ev.r });
  log(t('news.siege.blow', blow), 'warn', { kind, side: ev.side, toast: false });
}

// What a side learned, and the era it takes it to. Rival research stays hidden
// while you play; spectators see both sides.
function reportResearch(side, techIds, eraBefore) {
  const visible = side === 'human' || state.matchMode === 'llm-vs-llm';
  for (const id of techIds) {
    if (!visible) break;
    const opens = listText(unlockText(side, id));
    const what = techName(id);
    const line = !ours(side) ? t('news.studied.other', { who: doer(side), what }) : t(opens ? 'news.studied.opens' : 'news.studied', { what, opens });
    log(line, side === 'human' ? 'ok' : '', { kind: 'research', side });
  }
  const era = eraIndex(state.research[side].researched);
  if (side === 'human') {
    techIds.forEach((id, i) => noteBriefing({
      kind: 'tech',
      name: techName(id),
      opens: unlockText(side, id).map(text => text.split(' (')[0]),
      era: era > eraBefore && i === techIds.length - 1 ? eraWord(ERAS[era].name) : null,
    }));
  }
  // A new era shows on the city art, so both sides hear of it.
  if (era > eraBefore) {
    const name = eraWord(ERAS[era].name);
    log(ours(side) ? t('news.era', { era: name }) : t('news.era.other', { who: doer(side), era: name }), side === 'human' ? 'ok' : 'warn', { kind: 'research', side });
  }
  if (playerPicksResearch(side) && state.research[side].current) HEARD.studying({ side, tech: state.research[side].current });
  emitGameEvent('research.done', { side });
}

// One more turn of the Beacons that are sending.
function reportBeacons(cancelled, winners) {
  for (const side of cancelled) log(ours(side) ? t('news.beacon.lost') : t('news.beacon.lost.other', { who: doer(side) }), side === 'human' ? 'warn' : 'ok', { kind: 'beacon', side, rank: 2 });
  if (winners.length) return;
  for (const side of match.sides) {
    const beacon = state.beacons[side];
    const city = beacon && getCityById(beacon.cityId);
    if (!city) continue;
    log(t(ours(side) ? 'news.beacon.left' : 'news.beacon.left.other', { city: cityName(city.name), who: doer(side), n: beacon.turnsLeft }), side === 'human' ? 'ok' : 'warn', { kind: 'beacon', side, rank: 2 });
  }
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
  if (replaying || !animating3d()) return;
  fxQueue.push(event);
  if (fxQueue.length > 200) fxQueue.splice(0, fxQueue.length - 200);
}

// visible to the board's viewer right now (everything with the fog off)
export function inSight(q, r) {
  const viewer = fogViewer();
  return !viewer || !!state.fog?.[viewer]?.visible?.has(key(q, r));
}

// Whether what goes on at a hex is any business of the player's: one of theirs is
// close, or a city of theirs. Whoever watches two AIs looks at everything.
const NEAR_US = Object.freeze({ unit: 2, city: 3 });
function nearUs(q, r) {
  return state.matchMode !== 'human-vs-llm'
    || state.humans.some(unit => unit.alive && hexDistance(unit.q, unit.r, q, r) <= NEAR_US.unit)
    || state.cities.some(city => city.owner === 'human' && hexDistance(city.q, city.r, q, r) <= NEAR_US.city);
}

// What the 3D view should play for one applied action; also how long an AI
// turn should pause after it (lastActionPace; ours: the player has a stake in it).
function queueActionFx(events, side, before) {
  lastActionPace = null;
  const viewer = fogViewer();
  for (const ev of events) {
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
        lastActionPace = { kind: 'move', steps: Math.max(1, path.length - 1), visible: path.length > 0 && (side === viewer || inSight(ev.to.q, ev.to.r)), ours: nearUs(ev.to.q, ev.to.r) };
        break;
      }
      case 'attacked': {
        const target = combatantById(ev.targetId);
        const cleared = events.find(e => e.type === 'camp_cleared' && e.campId === ev.targetId);
        const to = target ? { q: target.q, r: target.r } : cleared ? { q: cleared.q, r: cleared.r } : { q: before.q, r: before.r };
        const killed = !!cleared || events.some(e => e.type === 'destroyed' && e.unitId === ev.targetId);
        pushFx({ type: 'attack', unitId: ev.unitId, targetId: ev.targetId, to, dmg: ev.dmg, counter: ev.counter || 0, killed });
        lastActionPace = { kind: 'attack', visible: inSight(to.q, to.r) || seenBy(viewer, side, before.q, before.r), ours: nearUs(to.q, to.r) };
        break;
      }
      case 'besieged':
        if (inSight(ev.q, ev.r) || side === viewer) {
          pushFx({ type: 'attack', unitId: ev.unitId, targetId: null, to: { q: ev.q, r: ev.r }, dmg: 1, counter: ev.dmg, killed: false });
          pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'dust', size: 1.2 });
        }
        lastActionPace = { kind: 'attack', visible: inSight(ev.q, ev.r), ours: true };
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
          lastActionPace = { kind: 'city', visible: inSight(city.q, city.r), ours: true };
        }
        break;
      }
      case 'visited':
        if (inSight(ev.q, ev.r)) pushFx({ type: 'pulse', q: ev.q, r: ev.r, tone: 'gold', size: 1.5 });
        if (ev.joined != null) pushFx({ type: 'spawn', unitId: ev.joined });
        for (const id of ev.woke) pushFx({ type: 'spawn', unitId: id });
        lastActionPace = { kind: 'city', visible: inSight(ev.q, ev.r) };
        break;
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
  // Nothing of the player's is at stake: the camera stays where it is.
  const to = action.type === 'attack' ? combatantById(action.targetId) : action.q == null ? unit : action;
  if (!nearUs(to?.q ?? unit.q, to?.r ?? unit.r)) return;
  // Spectating (LLM vs LLM) the camera follows more closely.
  const zone = state.matchMode === 'llm-vs-llm' ? 0.3 : 0.2;
  const ms = activeRenderer?.camera?.glideTo?.(unit.q, unit.r, pacer.glideMs, { zone, avoid: overTheBoard() }) || 0;
  if (ms) await pause(ms);
}

const PASSING_MS = 60;

async function afterAiAction() {
  if (!paced() || !lastActionPace) return;
  // What has nothing to do with the player goes by all at once, one hard on the
  // heels of the other: nobody waits for it.
  await pause(lastActionPace.ours ? pacer.pauseFor(lastActionPace) : lastActionPace.visible ? PASSING_MS : 0);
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
  const label = t(`motion.${motion}`);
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

// One order of the player's, through ciclo.js: it is applied, told, written in
// the book of the match, and may end it.
export function playAction(action) {
  const result = giveOrder(match, action);
  if (!result.ok) return result;
  // Any other order takes the place of the trip the unit was on.
  if (action.unitId != null) orders.delete(action.unitId);
  keepSoon();
  return result;
}

// ---- Trips (rumbo.js) --------------------------------------------------------
// "Go to" and "Explore". An order is a promise of the page, never of the rules:
// it turns into plain one-hex moves through giveOrder, so the fog opens as
// the unit walks and it can stop half way. It is walked at once as far as it
// goes today, and again each time the player ends a turn.

const orders = new Map(); // unit id -> order (rumbo.newOrder)
// Unit id -> how much was seen when it went exploring and found nothing new.
const saturated = new Map();
export const seenItAll = unit => saturated.has(unit?.id) && saturated.get(unit.id) === state.fog?.human?.seen.size;
const rests = new Map(); // unit id -> where inside its hex it was sent
const met = new Set(); // rival cities the human side came upon, for good
const unfinished = new Map(); // unit id -> { work, line }: a drawn line it left half way
let known = { fog: null, turn: 0, view: null };
const kept = new Map(); // unit id -> { reach, tree, way } while nothing moved

function forgetOrders() {
  orders.clear();
  saturated.clear();
  rests.clear();
  unfinished.clear();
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
  const text = mate ? t(city ? 'why.way.mate.in' : 'why.way.mate', { who: capital(combatantName(mate)), city: city ? cityName(city.name) : '' }) : t('why.way.none');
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
  if (order?.kind === 'work') return workOf(unit, order);
  if (!order?.goal) return null;
  const route = routeTo(unit, order.goal);
  return { kind: order.kind, goal: order.goal, route, turns: route ? turnsToWalk(route) : null, waiting: !!order.waited };
}

export function isUnderWay(unit) {
  return !!unit && orders.has(unit.id);
}

// ---- Drawn works (obra.js) ----
// A line a Worker follows, hex by hex and turn by turn. It is an order like the
// others: what it does goes through giveOrder.

/** What a Worker would do for a line, over what the player knows (obra.planRoad). */
export function workPlan(unit, line, work) {
  const memo = keptFor(unit);
  if (memo.plan?.line !== line || memo.plan.work !== work) memo.plan = { line, work, made: planRoad(humanView(), unit, line, work) };
  return memo.plan.made;
}

// The board of the player: what a line may go over.
export const drawnOn = () => humanView();

function workOf(unit, order) {
  const plan = workPlan(unit, order.line, order.work);
  return {
    kind: 'work',
    work: order.work,
    goal: order.line.at(-1),
    route: plan && { path: plan.path, today: 0, turns: plan.turns },
    turns: plan?.turns ?? 0,
    waiting: false,
    ...progressOf(humanView(), order),
  };
}

/** Puts a Worker on a line: { ok, stop, turns }. */
export function sendWork(unit, line, work) {
  if (!workPlan(unit, line, work)) return { ok: false };
  rests.delete(unit.id);
  unfinished.delete(unit.id);
  orders.set(unit.id, { ...newOrder(humanView(), unit, { kind: 'work', met }), work, line });
  keepSoon();
  return walkOrder(unit, 'player');
}

/** The line a Worker left half way, { work, line }, or null. */
export const lineLeft = unit => unfinished.get(unit?.id) || null;

function letGo(id) {
  const order = orders.get(id);
  if (order?.kind === 'work') unfinished.set(id, { work: order.work, line: order.line });
  return orders.delete(id);
}

export function haltUnit(unit) {
  const had = letGo(unit.id);
  if (had) {
    log(t('news.halt', { who: whoIs(unit) }), '', { kind: 'move', side: 'human' });
    keepSoon();
  }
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
  keepSoon();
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
  const working = order.kind === 'work';
  let taken = null; // the last hex of a line, with somebody of its own on it
  for (let guard = 0; guard < 60; guard++) {
    if (order.kind === 'explore') order = aimExplorer(unit, order);
    const next = working ? nextWork(humanView(), unit, order) : nextStep(humanView(), unit, order);
    if (next.stop) {
      ({ stop, foe = null } = next);
      break;
    }
    order = look(humanView(), unit, order, next.way);
    if (next.taken) taken = next.taken;
    if (next.wait) break;
    const result = giveOrder(match, next.action, { quiet: true });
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
  }
  if (path.length > 1) news.push({ type: 'moved', unitId: unit.id, side: 'human', from: path[0], to: path[path.length - 1], path, cost });
  if (news.length) {
    // A trip that goes on says so in its own line, and only once.
    reportEvents(news, source === 'player' && stop ? 'player' : 'order');
    queueActionFx(news, 'human', path[0]);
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
  if (taken) {
    order = { ...order, waited: (order.waited || 0) + 1 };
    if (order.waited > WAIT_TURNS) [stop, foe] = ['taken', { kind: 'unit', id: getCellUnit(taken.q, taken.r, 'human')?.id }];
  }
  if (stop === 'done') orders.delete(unit.id);
  else if (stop) letGo(unit.id);
  else orders.set(unit.id, { ...order, waited: taken ? order.waited : 0 });
  const turns = stop ? 0 : working ? workOf(unit, order).turns : order.left;
  if (stop) tellStop(unit, order, stop, foe, source);
  else if (source === 'player' && working) {
    log(t(`news.${order.work}.go`, { who: whoIs(unit), turns: t('turns', { n: turns }) }), '', { kind: 'work', side: 'human' });
  } else if (source === 'player') {
    log(order.kind === 'explore' ? t('news.explore', { who: whoIs(unit) }) : t('news.go', { who: whoIs(unit), turns: t('turns', { n: turns }) }), '', { kind: 'move', side: 'human' });
  }
  return { ok: true, stop, turns, path };
}

function foeWords(foe) {
  if (!foe) return t('who.somebody');
  if (foe.kind === 'raider') return t('who.raiders');
  if (foe.kind === 'camp') return t('who.camp.hit');
  if (foe.kind === 'city') return cityName(foe.name);
  const unit = getUnitById(foe.id);
  return unit ? combatantName(unit, { hit: true }) : t(isWorld(state) ? 'who.aneighbour' : 'who.arival');
}

// A trip that ended. Getting there with the order just given needs no words;
// getting there turns later, or stopping on the way, does.
function tellStop(unit, order, stop, foe, source) {
  const name = whoIs(unit);
  if (stop === 'done') {
    const done = t(`news.${order.work}.done`, { who: name, near: nearText(unit.q, unit.r) });
    log(done, 'ok', { kind: 'work', side: 'human', rank: 1, at: { q: unit.q, r: unit.r } });
    noteBriefing({ kind: 'arrived', text: done, id: unit.id, q: unit.q, r: unit.r });
    return;
  }
  if (stop === 'arrived') {
    if (order.kind === 'explore') saturated.set(unit.id, state.fog.human.seen.size);
    const done = t(order.kind === 'explore' ? 'news.explored' : 'news.arrived', { who: name });
    if (source !== 'player' || order.kind === 'explore') {
      log(done, 'ok', { kind: 'move', side: 'human', rank: 1, at: { q: unit.q, r: unit.r } });
      noteBriefing({ kind: 'arrived', text: done, id: unit.id, q: unit.q, r: unit.r });
    }
    return;
  }
  const text = t('news.stopped', { who: name, why: t(`news.stop.${stop}`, { foe: ['enemy', 'taken'].includes(stop) ? foeWords(foe) : '' }) });
  // Never before the news of a city under siege.
  log(text, 'warn', { kind: ['blocked', 'taken'].includes(stop) ? 'move' : 'combat', side: 'human', rank: 1, at: { q: unit.q, r: unit.r } });
  noteBriefing({ kind: 'halted', text, id: unit.id, q: unit.q, r: unit.r });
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
    const why = alarm(humanView(), unit, order) || (order.kind === 'work' && nextWork(humanView(), unit, order).stop === 'done' ? { stop: 'done' } : null);
    if (why) {
      if (why.stop === 'done') orders.delete(id);
      else letGo(id);
      tellStop(unit, order, why.stop, why.foe, 'order');
    } else orders.set(id, look(humanView(), unit, order));
  }
}

// One blow against the empty rival city next to a soldier (rules.js SIEGE).
// Why it cannot be given now, or null.
export function siegeBlocker(unit, city) {
  if (!unit?.alive || !city || city.owner === unit.kind) return t('why.siege.none');
  if (isCivilian(unit.unitType)) return t('why.siege.civilian', { who: whoIs(unit) });
  if (hexDistance(unit.q, unit.r, city.q, city.r) !== 1) return t('why.siege.far');
  if (unit.acted) return t('why.siege.acted');
  if (unit.hp <= SIEGE.blow) return t('why.siege.weak', { blow: SIEGE.blow });
  if (!humanReach(unit).get(key(city.q, city.r))?.capture) return t('why.siege.moves');
  return null;
}

export function movesText(thirds) {
  return t('tip.moves.n', { n: Math.round((thirds / THIRDS) * 10) / 10 });
}

export function foundCity(unit) {
  if (!unit?.alive || unit.unitType !== 'settler') return false;
  if (unit.acted) {
    log(t('why.acted', { who: whoIs(unit) }), 'warn');
    return false;
  }
  const blocker = foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, unit.kind);
  if (blocker) {
    log(whyNot('found', blocker), 'warn');
    return false;
  }
  return playAction({ type: 'found_city', unitId: unit.id }).ok;
}

export function captureCell(unit, cell) {
  const no = text => {
    log(text, 'warn');
    return false;
  };
  if (unit.acted) return no(t('why.acted', { who: whoIs(unit) }));
  if (isCivilian(unit.unitType)) return no(t('why.claim.cannot', { who: whoIs(unit) }));
  if (hexDistance(unit.q, unit.r, cell.q, cell.r) !== 1) return no(t('why.claim.next'));
  if (isOccupied(cell.q, cell.r) && !getCellUnit(cell.q, cell.r, 'human')) return no(t('why.claim.taken'));
  // City tiles and city borders change hands only by capture.
  const blocker = conquerTileBlocker(cell, 'human');
  if (blocker) return no(whyNot('claim', blocker));
  if (!playAction({ type: 'conquer', unitId: unit.id, q: cell.q, r: cell.r }).ok) return no(t('why.claim.no'));
  state.captureMode = false;
  state.goTo = false;
  return true;
}

// ---- Who decides for the machine -------------------------------------------

function sideStyle(teamKind) {
  return teamKind === 'bot' ? state.selectedAI : state.selectedHumanModel;
}

// The built-in AI as a provider, for a side that asks nobody else: it reads the
// subject of the request and answers from the live board.
function heuristicProvider(side) {
  return {
    id: 'heuristic',
    decideTurn: async ({ gameState, legalActions }) => {
      const subject = gameState?.subject || { kind: 'unit', id: gameState?.activeUnit?.id };
      return heuristicAnswer(match, { side, ...subject, legal: legalActions });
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

// ---- The turn of the machine (M7) ------------------------------------------
// ciclo.js asks and applies; here somebody answers. Every AI, the built-in one
// and the language models alike, plays under the same fog a person would and
// picks from the rules engine's legal actions. A real provider runs on a
// per-side, per-turn budget (calls and seconds, editable in the AI panel); past
// it the built-in AI decides with source 'auto'. Every decision lands in the
// Opponent feed with its tag and reason.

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
  let controller = null;
  if (llm) {
    // Whoever stands in for the model rolls its own dice: the ones of the match
    // are only for what is played the same every time.
    const dice = createSeededRng(`${state.seed}:stand-in:${state.turn}:${side}`);
    const standIn = ({ subject, unit, legalActions, gameState }) => heuristicAnswer(match, { side, ...subject, unit, legal: legalActions, view: gameState }, dice);
    const provider = createConfiguredAiProvider(side);
    controller = {
      asked: createAIOpponentController({ provider, fallbackDecider: standIn, timeoutMs: AI_TIMEOUT_MS, budget }),
      // What never goes to the model: a working worker, and a unit past its asks.
      local: createAIOpponentController({ provider: { id: 'heuristic', decideTurn: async () => null }, fallbackDecider: standIn }),
    };
  }
  feedBeginTurn(side);
  return { side, llm, budget, controller, started: performance.now(), capped: 0 };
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
    const parts = [t('news.ai.calls', { n: snap.calls })];
    if (snap.timeouts) parts.push(t('room.budget.late', { n: snap.timeouts }));
    if (failed) parts.push(t('room.budget.failed', { n: failed }));
    if (snap.auto) parts.push(t('room.budget.auto', { n: snap.auto }));
    // The first turn in which nothing came from the model is news.
    const silent = allCallsFailed(stats) && stats.calls === snap.calls;
    log(t('news.ai.short', { who: sideLabel(ctx.side), what: parts.join(', ') }), 'warn', { kind: 'system', side: ctx.side, toast: false });
    if (silent) {
      const model = aiPlayerName({ provider: state.aiOpponent.provider, model: askedModel(), names: LLM_MODELS });
      log(t('news.ai.silent', { who: model }), 'warn', { kind: 'system', side: ctx.side, always: true, rank: 2 });
    }
  }
  renderBudgetPanel();
}

// The feed tag of a decision: [LLM] for the provider's own pick, [auto] for
// the heuristic standing in (budget spent, timeout, a bad reply, a unit
// past its asks, or a worker leaving its job), [heuristic] when the heuristic
// is the chosen provider. local is false, 'cap' or 'work'.
export function decisionTag(ctx, decision, local) {
  const auto = note => ({ tag: 'auto', note: t(`feed.note.${note}`) });
  if (ctx.llm && local) return auto(local === 'work' ? 'worker' : 'cap');
  if (decision.source === 'auto') return auto('budget');
  if (decision.source === 'fallback') {
    if (decision.reason === 'timeout') return auto('timeout');
    return auto(/not legal/.test(decision.reason || '') ? 'illegal' : 'error');
  }
  return { tag: ctx.llm ? 'LLM' : 'heuristic', note: '' };
}

// Whether the feed may name what stands on a hex: spectators and a match
// without fog see everything; a player only hexes it has seen.
function viewerKnowsHex(q, r) {
  if (state.matchMode === 'llm-vs-llm' || !state.fog?.human) return true;
  const k = key(q, r);
  return state.fog.human.visible.has(k) || !!state.fog.human.seen?.has(k);
}

// Compass word for a step on the pointy-top map (screen up is north).
function compassFrom(from, to) {
  const a = hexToPixelRaw(from.q, from.r, 1);
  const b = hexToPixelRaw(to.q, to.r, 1);
  const angle = Math.atan2(a.y - b.y, b.x - a.x);
  return t(`compass.${((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8}`);
}

// Where a target hex lies in words the player can find on the map: the
// direction from the unit and the nearest known city ("2 hexes east toward
// Haven"), never raw coordinates.
function placeWords(from, to, { count = true } = {}) {
  const parts = [];
  const steps = from ? hexDistance(from.q, from.r, to.q, to.r) : 0;
  if (from && steps > 0) parts.push(t(count ? 'where.steps' : 'where.way', { n: steps, way: compassFrom(from, to) }));
  let city = null;
  let best = 4;
  for (const c of state.cities) {
    const d = hexDistance(c.q, c.r, to.q, to.r);
    if (d < best && viewerKnowsHex(c.q, c.r)) { best = d; city = c; }
  }
  if (city) {
    const closer = from && hexDistance(city.q, city.r, from.q, from.r) > best;
    parts.push(t(best === 0 ? 'where.at' : closer ? 'where.toward' : 'where.near', { city: cityName(city.name) }));
  }
  return parts.join(' ');
}

export function describeAction(action, side, from = null) {
  if (!action) return t('do.nothing');
  switch (action.type) {
    case 'produce': return t('do.produce', { what: thing(action.itemId, { side, a: true }) });
    case 'research': return t('do.research', { what: techName(action.techId) });
    case 'move': {
      const where = placeWords(from, action);
      return where ? t('do.move', { where }) : t('do.move.on');
    }
    case 'attack': {
      const target = combatantById(action.targetId);
      if (target?.unitType === 'camp') return t('do.attack.camp');
      if (target?.kind === BARBARIAN) return t('do.attack.raiders', { id: target.id });
      return target ? t('do.attack.who', { who: unitName(target), id: target.id }) : t('do.attack');
    }
    case 'conquer': {
      const where = placeWords(from, action, { count: false });
      return where ? t('do.claim.where', { where }) : t('do.claim');
    }
    case 'found_city': return t('do.found');
    case 'improve': return t('do.improve', { what: thing(action.improvement, { a: true }) });
    case 'wait': return t('do.wait');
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

// Who answers an ask of ciclo.js. The built-in AI answers at once; only a
// language model is waited for.
async function answerFor(ctx, ask) {
  setThinking(ctx.side, { kind: ask.kind, id: ask.id });
  if (!ctx.llm) return { source: 'heuristic', action: heuristicAnswer(match, ask), legalActions: ask.legal };
  const decision = await ctx.controller[ask.local ? 'local' : 'asked'].decide(requestFor(match, ask));
  // Only a unit past its asks counts as capped; a worker's own job check is
  // routine and never counts.
  if (ask.local === 'cap' && decision.action) ctx.capped += 1;
  return decision;
}

// What was decided, for the Opponent feed. from: where the unit stood; text: the
// order in words, both from before it was carried out.
function feedAnswer(ctx, ask, decision, { applied, from, text }) {
  if (ask.kind !== 'unit') {
    feedDecision(ctx, decision, { subject: ask.city ? cityName(ask.city.name) : t('do.subject.research'), applied });
    return;
  }
  // A working worker that just keeps working is not news.
  if (ask.local === 'work' && decision.action?.type === 'wait') return;
  const { unit } = ask;
  const hidden = feedHidesUnit(ctx.side, [from, unit.alive ? { q: unit.q, r: unit.r } : null]);
  feedDecision(ctx, decision, { subject: t('do.unit', { who: unitName(unit), id: unit.id }), description: text, applied, hidden, local: ask.local });
}

export function borderShares() {
  return {
    human: bordersShare(state.mapCells, state.cities, 'human'),
    bot: bordersShare(state.mapCells, state.cities, 'bot'),
  };
}

export function getSelectedCity() {
  return state.selectedCityId ? getCityById(state.selectedCityId) : null;
}

export function canManageCity(city) {
  return !!city && city.owner === 'human' && state.matchMode === 'human-vs-llm';
}

export function addToQueue(itemId) {
  if (state.matchMode !== 'human-vs-llm') {
    log(t('why.watching'), 'warn');
    return;
  }
  const city = getSelectedCity();
  if (!canManageCity(city) || !state.inMatch || roundInFlight) {
    if (!canManageCity(city)) log(t('why.pick.city'), 'warn');
    return;
  }
  const result = playAction({ type: 'produce', cityId: city.id, itemId });
  if (!result.ok) {
    log(whyNot('queue', result.reason), 'warn');
    return;
  }
  log(t('news.queued', { city: cityName(city.name), what: thing(itemId, { a: true }) }), 'ok', { kind: 'city', side: city.owner, rank: 0 });
  syncUi();
}

export function removeFromQueue(index) {
  const city = getSelectedCity();
  if (!canManageCity(city) || !state.inMatch || roundInFlight) return;
  const item = city.queue.items[index];
  if (item && playAction({ type: 'unqueue', cityId: city.id, index }).ok) {
    log(t('news.unqueued', { city: cityName(city.name), what: thing(item.id, { a: true }) }), '', { kind: 'city', side: city.owner });
  }
  syncUi();
}

// The player picks what to study. False when it cannot be.
export function studyTech(techId) {
  if (!state.inMatch || roundInFlight || !playerPicksResearch('human')) return false;
  const result = playAction({ type: 'research', techId });
  if (result.ok) log(t('news.studying', { what: techName(techId) }), '', { toast: false, kind: 'research', side: 'human' });
  syncUi();
  return result.ok;
}

// What canQueueItem needs to know beyond the city.
export function queueCtx(side) {
  return queueContext(state, side);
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
    state,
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
    return { itemId: 'beacon', label: thing('beacon'), why: 'recommended' };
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
  return state.matchMode === 'human-vs-llm' && city.owner === 'human' && city.queue.items.length === 0 && !cityRests(state, city);
}

export function idleHumanCities() {
  return citiesOf('human').filter(isIdleHumanCity);
}

function logIdleCities() {
  const idle = idleHumanCities();
  if (!idle.length) return;
  // The city's own tag says it, and whoever waits at the bottom of the board.
  log(t('news.idle', { cities: listText(idle.map(city => cityName(city.name))) }), 'warn', { kind: 'city', side: 'human', toast: false });
}

// ---- Research ------------------------------------------------------------
// Each side's cities make science every turn; it goes into the tech the
// side is studying (tech-tree.js), and overflow carries into the next one.
// AI-run sides pick by personality; the human player picks in the Research
// menu, and when nothing is picked the game picks for them and says so
// (ciclo.js).

export function playerPicksResearch(side) {
  return side === 'human' && state.matchMode === 'human-vs-llm';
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
      if (sideIds.has(id)) parts.push(thing(id, { side }));
    }
  }
  for (const def of Object.values(IMPROVEMENTS)) {
    if (def.tech === techId) parts.push(t('study.workers', { what: thing(def.id), gives: givesText(def.yields) }));
  }
  if (tech.effects?.sight) parts.push(t('study.sight', { n: tech.effects.sight }));
  return parts;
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
  const at = replaying ? match.book.clock() * 1000 : Date.now();
  // The mark of the turn is the same hash, and it is made already.
  const hash = tag === 'turn' ? match.book?.mark : undefined;
  const payload = buildProofPayload(state, { tag, antiFarm: currentAntiFarm(), timestamp: new Date(at).toISOString(), hash });
  state.proofs.push(payload);
  return payload;
}

function keepScore() {
  state.score = scoreBoard(state);
  return buildProofSnapshot('turn');
}

// ---- A whole turn on the page -------------------------------------------------
// ciclo.round() plays it; drive() goes along with it at the pace of the board.

// The turn closed: the news that go with it.
function closeOnPage() {
  // A hover tip from before the turn would be stale now.
  hidePathTip();
  state.selectedUnitId = null;
  for (const unit of state.humans) unit.selected = false;
  if (state.matchMode === 'human-vs-llm') reviewOrders();
  const proof = keepScore();
  const print = proof.stateHash;
  // For the event log: the status line already counts the turns.
  log(state.matchMode === 'human-vs-llm'
    ? t('news.closed', { n: state.turn - 1, print })
    : t('news.round', { n: state.turn - 1, who: matchupText(), print }), 'ok', { kind: 'turn', toast: false });
}

// The board is the player's again.
function openTurn() {
  if (state.matchMode === 'human-vs-llm') {
    state.phase = 'player';
    handedAt = performance.now();
  }
  // Once per turn: name every human city whose production sits idle, and
  // count down the last turns before the score decides (M9).
  logIdleCities();
  const left = turnsLeft(state.turn, matchTurnLimit());
  if (left === 5 || left === 1) log(t(`news.left${left}`), 'warn', { kind: 'turn', rank: 2 });
  syncUi();
  if (state.matchMode === 'human-vs-llm') {
    finishBriefingRound();
    showTurnBanner(t('news.banner', { n: state.turn }), 'human');
  }
  keepPhoto();
}

// The board goes to the machine: no card of ours stays over it. walkMs: how long
// the player's own people take to walk what they walk now; the board shows them
// arrive first.
async function handOver(walkMs) {
  state.phase = 'bot';
  state.selectedUnitId = null;
  state.cityCardId = null;
  for (const unit of state.humans) unit.selected = false;
  syncUi();
  // In a world it is the neighbour, or only the night.
  const line = isWorld(state) ? t(hasRival(state) ? 'phase.neighbour' : 'phase.night') : t('news.rival.turn', { who: inSentence(aiName({ style: true })) });
  log(line, '', { kind: 'turn', side: 'bot' });
  showTurnBanner(line, 'bot');
  await pause(Math.min(walkMs, OWN_WALK_MAX_MS));
}

// Plays a round of ciclo.js on the page: whoever decides is asked, and with full
// motion in 3D each move is shown before the next. step: where it was left, for
// a turn taken up again half way. It ends early when the match does.
async function drive(moves, { step = moves.next(), walkMs = 0 } = {}) {
  let ctx = null;
  let since = 0;
  let decision = null;
  let shown = null;
  const turnTo = side => {
    if (ctx) endAiTurn(ctx);
    ctx = beginAiTurn(side);
    pacer = paced() ? createPacer(motion) : null;
  };
  keepSoon();
  try {
    while (!step.done) {
      const beat = step.value;
      let answer;
      if (beat.turnOf) {
        since = performance.now();
        if (beat.turnOf === 'bot') {
          emitGameEvent('turn.botStarted');
          if (state.matchMode === 'human-vs-llm') await handOver(walkMs);
        }
        turnTo(beat.turnOf);
      } else if (beat.ask) {
        if (!ctx) turnTo(beat.ask.side);
        decision = await answerFor(ctx, beat.ask);
        answer = decision.action;
        // Only a language model is written down as it goes (libro.js).
        if (ctx.llm) keepSoon();
      } else if (beat.before) {
        const { unit = null, side } = beat.before;
        const from = unit && { q: unit.q, r: unit.r };
        shown = { from, text: unit ? describeAction(beat.action, side, from) : null };
        if (unit) await beforeAiAction(beat.action);
      } else if (beat.after) {
        feedAnswer(ctx, beat.after, decision, { applied: beat.ok, ...shown });
        // AI moves happen outside syncUi: redraw the board after each one.
        invalidate();
        if (beat.ok && beat.after.unit) await afterAiAction();
      } else if (beat.plate) {
        invalidate();
        if (ctx) {
          endAiTurn(ctx);
          ctx = null;
          if (state.matchMode === 'human-vs-llm') await holdRivalPlate(since);
        }
      }
      if (!state.inMatch) return;
      step = moves.next(answer);
    }
  } finally {
    if (ctx) endAiTurn(ctx);
    pacer = null;
  }
}

const OWN_WALK_MAX_MS = 1500;

export let roundInFlight = false;
export let startInFlight = false;

// When the board last changed hands: the second tap of a nervous double one
// neither skips the rival's turn nor ends the next (input.js).
let handedAt = -Infinity;
const HAND_GUARD_MS = 500;
export function justHanded() {
  return performance.now() - handedAt < HAND_GUARD_MS;
}

// The player is done (or the next round of two AIs): everybody on a trip walks
// today's part, and the round is played.
export function endPlayerTurn() {
  if (!state.inMatch || roundInFlight || (state.matchMode !== 'llm-vs-llm' && state.phase !== 'player')) return undefined;
  emitGameEvent('turn.ended');
  let walkMs = 0;
  if (state.matchMode === 'llm-vs-llm') state.phase = 'simulation';
  else {
    foldGoalsAndBriefing();
    beginBriefingRound();
    walkMs = advanceOrders();
    handedAt = performance.now();
  }
  return playOut(() => drive(round(match), { walkMs }));
}

// Runs what is left of a round with the controls out of the player's hands.
async function playOut(run) {
  roundInFlight = true;
  skipAiAnimation = false;
  roundPaced = animating3d() && motion === 'full';
  state.captureMode = false;
  state.goTo = false;
  try {
    syncUi();
    await run();
    if (state.inMatch) openTurn();
  } finally {
    roundInFlight = false;
    roundPaced = false;
    keepSoon();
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
    log(t('news.auto.on'), '', { toast: false, kind: 'turn' });
    if (!roundInFlight) endPlayerTurn();
  } else if (wasOn && state.inMatch) {
    log(t(roundInFlight ? 'news.auto.ending' : 'news.auto.off'), '', { toast: false, kind: 'turn' });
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

// Every way a match ends comes through here (ciclo.js endMatch): a victory, a
// draw, or ended by hand, when nobody wins and `ahead` names the side leading on
// the score. The phase becomes 'finished' and the banner always shows the
// outcome until the arena is reset.
function finishMatch({ winner, reason, turn, ahead }) {
  if (!state.inMatch) return;
  const manual = reason === 'ended';
  state.inMatch = false;
  state.matchOver = true;
  // M9: the result goes into the last proof snapshot (tag 'end') and the
  // end screen; ux-model keeps the player's outcome.
  state.victory = { winner, reason, turn, ...(manual ? { ahead: ahead ?? null } : {}) };
  state.outcome = outcomeText(state.victory);
  state.score = scoreBoard(state);
  foldGoalsAndBriefing({ round: true });
  buildProofSnapshot('end');
  uxOutcome(playerResult(winner, state.matchMode) || 'draw', turn);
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
  // There is nothing left to go on with; its book can still be exported.
  forgetMatch();
  showBanner(state.outcome, winner);
  syncUi();
  log(t('news.finished', { how: state.outcome }), 'ok', { kind: 'turn', side: winner });
  emitGameEvent('match.finished', { result: state.outcome, winner, manual });
  reportEndGame();
}

// 'Humans win by Science', or how it stood when it was ended by hand.
function outcomeText({ winner, reason, turn, ahead }) {
  if (reason === 'ended') {
    const { human, bot } = scoreBoard(state);
    const points = { a: human.total, b: bot.total };
    return t('end.stopped', { n: turn, how: ahead ? t('end.stopped.ahead', { who: sideLabel(ahead), ...points }) : t('end.stopped.level', points) });
  }
  const how = t(`goal.${reason}`);
  if (winner) return t('end.head.by', { win: winLabels()[winner], how });
  return reason === 'conquest' ? t('end.head.draw') : t('end.head.draw.by', { how });
}

// The player ends the match: nobody wins, and there is no way back into it.
export function stopMatch() {
  if (!state.inMatch || roundInFlight) return false;
  endByHand(match);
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
  log(t('news.onchain.end', { tx: tx.txHash }), 'ok');
  syncUi();
}

export function resetArena({ quiet = false } = {}) {
  state.matchMode = ui.modeSelect.value;
  state.selectedAI = rivalId(ui.aiSelect.value, state.selectedAI);
  state.selectedHumanModel = rivalId(ui.llmHumanSelect.value, state.selectedHumanModel);
  state.selectedDifficulty = ui.difficultySelect.value;
  state.handicap = handicapRecord();
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  state.aiOpponent.connectionState = state.aiOpponent.provider === 'heuristic' ? t('room.ai.ready') : t('room.ai.set', { ai: aiProviderLabel() });
  state.mode = normalizeMode(state.mode);
  const ok = initializeArena();

  state.turn = 0;
  state.phase = 'player';
  state.inMatch = false;
  state.arenaUsed = false;
  state.matchOver = false;
  state.outcome = '';
  state.walletless = false;
  state.proofs = [];
  state.captureMode = false;
  state.goTo = false;
  state.selectedUnitId = null;
  state.selectedCityId = null;
  state.cityCardId = null;
  // M9: no result, no briefing.
  state.victory = null;
  state.score = null;
  lastEndGame = null;
  setBriefing([]);
  foldGoalsAndBriefing({ round: true });
  uxReset();
  setAutoPlay(false);

  hideBanner();

  if (!ok) {
    showBanner(t('news.map.bad'));
    log(t('news.map.bad'), 'err');
  }

  fitCamera();
  syncUi();
  emitGameEvent('match.reset');
  if (ok) log(t('news.map', { size: t(`size.${state.mapSize}`), seed: state.seed }), '', { toast: false });
}

// Every listener of the page (input.js), registered once.
initInput();

// The cover asks for a seed, a size or a mode other than the map on screen.
function mapIsStale() {
  const seed = normalizeSeed(ui.seedInput.value);
  return !match || (seed != null && seed !== state.seed) || normalizeMapSize(ui.mapSizeSelect.value) !== state.mapSize
    || normalizeMode(state.mode) !== match.choices.mode
    || (isWorld(state) && state.worldRival !== match.choices.rival);
}

// A new seed or size redraws the map right away, before the match starts.
export function onMapSettingChange() {
  if (state.inMatch || startInFlight || roundInFlight) return;
  if (!mapIsStale() && !state.matchOver && !state.arenaUsed) return;
  resetArena({ quiet: true });
}

// The board becomes a match, a new one or one taken up again.
function sitDown() {
  state.arenaUsed = true;
  state.inMatch = true;
  state.matchOver = false;
  state.setupOpen = false;
  state.cityCardId = null;
  state.phase = state.matchMode === 'llm-vs-llm' ? 'simulation' : 'player';
  state.captureMode = false;
  state.goTo = false;
  state.selectedUnitId = null;
  state.outcome = '';
  state.victory = null;
  state.score = scoreBoard(state);
  state.handicap = handicapRecord();
  // What the last match still had to say is no news for this one.
  clearNotices();
  uxStart();
  hideBanner();
  fitCamera();
}

// mode: 'match' or 'world'; person: who the player is. What is left out stays as
// the page has it.
export async function startGame({ mode, person } = {}) {
  if (state.inMatch || startInFlight || roundInFlight) return;
  startInFlight = true;
  if (mode) state.mode = normalizeMode(mode);
  if (PEOPLE[person]) state.person = person;
  try {
    // A finished (or ended) match leaves its map, cities, units, proofs,
    // victory state and banner behind: Start clears all of it exactly like
    // Reset Arena before the new match begins.
    if (state.arenaUsed || state.matchOver || mapIsStale()) resetArena({ quiet: true });
    else faceThePlayer();
    setUp(match, choices(state.seed));
    // Without a wallet the match is a practice game: proofs are tagged
    // walletless and the anti-farm metadata marks them not reward-eligible.
    state.walletless = !state.connected;
    const who = matchupText();
    let startNote = t('news.practice', { who });
    if (!state.walletless) {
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
      startNote = t('news.onchain', { tx: tx.txHash, who });
    }

    state.turn = 1;
    state.proofs = [];
    sitDown();
    openBook(match, { person: state.person, walletless: state.walletless, clock: () => Date.now() / 1000 });
    // The first voice of a match is the first task: this one is for the log.
    log(startNote, state.walletless ? 'warn' : 'ok', { toast: false });
    // The player's research starts on a default pick (changeable); AI-run
    // sides pick their own on their first turn (M7).
    beginMatch(match);
    if (!isWorld(state)) {
      const ways = victoryListText();
      log(t(ways ? 'news.goals' : 'news.goals.score', { ways, limit: state.turnLimit }), '', { toast: false, kind: 'turn' });
      const handicap = handicapText();
      if (handicap) log(t('news.handicap', { level: t(`level.${state.selectedDifficulty}`), what: handicap }), '', { toast: false, kind: 'system' });
    }
    setBriefing(state.matchMode === 'human-vs-llm' ? introBriefing() : []);
    logIdleCities();
    tellFirstTask();
    emitGameEvent('match.started');
    keepSoon();
  } finally {
    startInFlight = false;
    keepChoices();
    syncUi();
    // Again now that the match panels are up: the opening view makes room
    // for them.
    if (state.inMatch && !state.cameraTouched) fitCamera();
  }
}

// ---- The match is kept by itself (libro.js) ------------------------------------
// After every order and at the start of every turn. The book has the orders; the
// page adds what it wants to find again: the trips under way, which are a promise
// of the page and not part of the match, and how the language model is reached.

let keepQueued = false;
let keepFailed = false;

// Once per tap, however many steps the order had.
function keepSoon() {
  if (keepQueued) return;
  keepQueued = true;
  queueMicrotask(() => {
    keepQueued = false;
    keepMatch();
  });
}

function keepMatch() {
  if (!state.inMatch || replaying || !match?.book) return;
  const kept = saveMatch(bookText(match.book, { page: pageNotes(), savedAt: new Date().toISOString() }));
  // A browser that keeps nothing is told once.
  if (!kept && !keepFailed) log(t('saved.full'), 'warn', { kind: 'system', rank: 2 });
  keepFailed = !kept;
}

// The board as the turn begins, so that going on does not have to play every turn
// again (foto.js), with what the page would tell of them.
function keepPhoto() {
  savePhoto({
    seal: match.book.seals.at(-1),
    board: photoOf(state),
    page: { proofs: state.proofs, log: chronicle.list(), briefing: state.briefing },
  });
}

function takePhotoNotes({ proofs, log: lines, briefing } = {}) {
  if (Array.isArray(proofs)) state.proofs = proofs;
  if (Array.isArray(lines)) for (const line of [...lines].reverse()) chronicle.add(line);
  if (Array.isArray(briefing)) setBriefing(briefing);
}

function pageNotes() {
  return {
    trips: [...orders].map(([id, order]) => ({
      id,
      kind: order.kind,
      goal: order.goal && [order.goal.q, order.goal.r],
      hp: order.hp,
      // null: known for good (Infinity has no JSON).
      foes: Object.entries(order.foes).map(([who, turn]) => [who, Number.isFinite(turn) ? turn : null]),
      left: order.left,
      path: order.path?.map(hex => [hex.q, hex.r]) ?? null,
      waited: order.waited || 0,
      ...(order.kind === 'work' ? { work: order.work, line: order.line.map(hex => [hex.q, hex.r]) } : {}),
    })),
    met: [...met],
    drawn: [...unfinished].map(([id, { work, line }]) => [id, work, line.map(hex => [hex.q, hex.r])]),
    rests: [...rests].map(([id, at]) => [id, at.q, at.r, at.dx, at.dz]),
    endpoint: usesLlmProvider() ? state.aiOpponent.endpoint : '',
    budget: { ...state.aiBudget },
    stats: usesLlmProvider() ? state.aiStats : null,
  };
}

const isHex = value => Array.isArray(value) && value.length === 2 && value.every(Number.isInteger);
const hexOf = ([q, r]) => ({ q, r });

// The trips of a saved match, the ones that still make sense.
function takeNotes(notes) {
  const list = name => (Array.isArray(notes?.[name]) ? notes[name] : []);
  for (const id of list('met')) if (typeof id === 'string') met.add(id);
  for (const [id, q, r, dx, dz] of list('rests').filter(Array.isArray)) {
    if ([q, r].every(Number.isInteger) && [dx, dz].every(n => Math.abs(n) <= 1)) rests.set(id, { q, r, dx, dz });
  }
  const isLine = line => Array.isArray(line) && line.length > 0 && line.length <= LINE_MAX && line.every(isHex);
  for (const [id, work, line] of list('drawn').filter(Array.isArray)) {
    if (getUnitById(id)?.kind === 'human' && DRAWN.includes(work) && isLine(line)) unfinished.set(id, { work, line: line.map(hexOf) });
  }
  for (const trip of list('trips')) {
    const unit = getUnitById(trip?.id);
    const explore = trip?.kind === 'explore';
    const drawn = trip?.kind === 'work' && DRAWN.includes(trip.work) && isLine(trip.line);
    if (!unit?.alive || unit.kind !== 'human' || (!explore && !drawn && !isHex(trip.goal))) continue;
    orders.set(unit.id, {
      kind: drawn ? 'work' : explore ? 'explore' : 'go',
      ...(drawn ? { work: trip.work, line: trip.line.map(hexOf) } : {}),
      goal: isHex(trip.goal) ? hexOf(trip.goal) : null,
      hp: Number(trip.hp) || unit.hp,
      foes: Object.fromEntries((Array.isArray(trip.foes) ? trip.foes : []).filter(Array.isArray).map(([who, turn]) => [String(who), turn ?? Infinity])),
      left: Number.isInteger(trip.left) ? trip.left : null,
      path: Array.isArray(trip.path) && trip.path.length && trip.path.every(isHex) ? trip.path.map(hexOf) : null,
      waited: Number(trip.waited) || 0,
    });
  }
  if (notes?.budget && typeof notes.budget === 'object') state.aiBudget = clampBudget(notes.budget);
  for (const side of ['human', 'bot']) {
    for (const name of Object.keys(state.aiStats[side])) state.aiStats[side][name] = Number(notes?.stats?.[side]?.[name]) || 0;
  }
  state.aiOpponent.endpoint = typeof notes?.endpoint === 'string' ? notes.endpoint : '';
}

// This many of its last turns come back to the event log.
const TOLD_TURNS = 8;

// Puts a file of libro.js on the board, played from its first turn. Returns what
// is wrong with it, or null. Whatever it is, the page is left in one piece.
function openMatchFile(file, photo = null) {
  if (startInFlight || roundInFlight) return 'busy';
  const { start } = file;
  state.inMatch = false;
  setAutoPlay(false);
  forgetEverything();
  chronicle.clear();
  Object.assign(state, {
    matchMode: start.human === 'ai' ? 'llm-vs-llm' : 'human-vs-llm',
    selectedAI: rivalId(start.rival, state.selectedAI),
    selectedHumanModel: rivalId(start.self, state.selectedHumanModel),
    selectedDifficulty: start.difficulty,
    person: start.person,
    worldRival: start.rival === 'calm' ? 'calm' : 'none',
    walletless: start.walletless,
    matchOver: false,
    proofs: [],
    turn: 1,
  });
  state.aiOpponent.provider = start.asked?.provider ?? 'heuristic';
  state.aiOpponent.model = start.asked?.model ?? DEFAULT_MODEL;
  const closing = file.now.split(' ').includes('.');
  replaying = true;
  deaf = true;
  let played;
  let laid = false;
  try {
    played = playBook(file, {
      state,
      tell: hear,
      photo,
      begin: (opened, byPhoto) => {
        match = opened;
        laid = byPhoto;
        dressBoard({ faces: !laid });
        state.inMatch = true;
        if (laid) takePhotoNotes(photo.page);
      },
      before: (turn, left) => {
        if (deaf && left < TOLD_TURNS) {
          deaf = false;
          knowCamps();
        }
        // The last night, for the briefing.
        if (left === (closing ? 0 : 1)) beginBriefingRound();
      },
    });
  } finally {
    replaying = false;
    deaf = false;
  }
  if (played.trouble) {
    state.inMatch = false;
    resetArena({ quiet: true });
    return played.trouble;
  }
  match.book.clock = () => Date.now() / 1000;
  knowCamps();
  takeNotes(file.page);
  showChoices();
  sitDown();
  setLogFilter('all');
  if (match.over) {
    // It ended while nobody was looking.
    finishMatch(match.book.end);
    return null;
  }
  // The page was closed while the others played: the trips look around now.
  if (closing && !played.waiting) reviewOrders();
  log(t('saved.back', { n: state.turn }), '', { toast: false, kind: 'turn' });
  emitGameEvent('match.started');
  if (played.waiting) {
    beginBriefingRound();
    playOut(() => drive(played.waiting.moves, { step: played.waiting.step }));
    return null;
  }
  if (!match.book.turns.length && state.matchMode === 'human-vs-llm') setBriefing(introBriefing());
  else if (!laid || closing) finishBriefingRound();
  syncUi();
  keepSoon();
  if (!state.cameraTouched) fitCamera();
  return null;
}

// The camps, the places and the herds somebody saw before are no news.
function knowCamps() {
  if (state.turn > 1) for (const herd of state.herds || []) herdsSighted.add(herd.kind);
  for (const place of placesSeen(state, fogViewer() || 'human')) placesSighted.add(place.id);
  for (const camp of Object.values(state.fog[fogViewer() || 'human'].camps)) campsSighted.add(camp.id);
}

// The options of the cover say what is being played.
function showChoices() {
  const { size } = match.choices;
  for (const [select, value] of [
    [ui.modeSelect, state.matchMode],
    [ui.aiSelect, state.selectedAI],
    [ui.llmHumanSelect, state.selectedHumanModel],
    [ui.difficultySelect, state.selectedDifficulty],
    [ui.mapSizeSelect, size],
    [ui.aiProviderSelect, state.aiOpponent.provider],
    [ui.aiEndpointInput, state.aiOpponent.endpoint],
    [ui.aiModelInput, state.aiOpponent.model],
  ]) if (select) select.value = value;
}

// ---- The options of the cover, kept for next time ---------------------------------
// Who is against, how hard, how big an island, how it can be won, who lives next
// door in a world and who plays. Not the seed, which is a new island every time,
// nor a language model: that one may cost money, and is picked each time.

const CHOICES_KEY = 'hvb-choices-v1';
const picks = () => ({
  watch: state.matchMode === 'llm-vs-llm',
  rival: state.selectedAI,
  self: state.selectedHumanModel,
  difficulty: state.selectedDifficulty,
  size: normalizeMapSize(ui.mapSizeSelect.value),
  victories: readVictoryToggles(),
  neighbour: state.worldRival,
});

let pickedBefore = '';
function keepChoices() {
  const text = JSON.stringify(picks());
  if (text === pickedBefore) return;
  pickedBefore = text;
  store.set(CHOICES_KEY, text);
}

// What was kept goes back on the controls, whatever of it still makes sense.
// Returns whether there was anything.
function takeChoices() {
  let kept = null;
  try {
    kept = JSON.parse(store.get(CHOICES_KEY));
  } catch { /* nothing worth reading */ }
  if (!kept || typeof kept !== 'object') return false;
  state.matchMode = kept.watch === true ? 'llm-vs-llm' : 'human-vs-llm';
  state.selectedAI = rivalId(kept.rival, state.selectedAI);
  state.selectedHumanModel = rivalId(kept.self, state.selectedHumanModel);
  if (Object.hasOwn(DIFFICULTY_HANDICAP, kept.difficulty)) state.selectedDifficulty = kept.difficulty;
  state.worldRival = kept.neighbour === 'calm' ? 'calm' : 'none';
  for (const [select, value] of [
    [ui.modeSelect, state.matchMode],
    [ui.aiSelect, state.selectedAI],
    [ui.llmHumanSelect, state.selectedHumanModel],
    [ui.difficultySelect, state.selectedDifficulty],
    [ui.mapSizeSelect, normalizeMapSize(kept.size)],
  ]) select.value = value;
  for (const button of ui.victoryToggles.querySelectorAll('[data-victory]')) {
    if (typeof kept.victories?.[button.dataset.victory] === 'boolean') button.setAttribute('aria-pressed', String(kept.victories[button.dataset.victory]));
  }
  return true;
}

keepBook({
  open: openMatchFile,
  text: () => (match?.book ? bookText(match.book, { savedAt: new Date().toISOString() }) : ''),
});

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
    mode: isWorld(state) ? 'world' : state.matchMode,
    turn: state.turn,
    difficulty: state.selectedDifficulty,
    humanCities: state.cities.filter(city => city.owner === 'human').length,
  }),
});

function updateSoundControls() {
  ui.btnMute.setAttribute('aria-pressed', String(audioSettings.muted));
  ui.btnMute.textContent = t(audioSettings.muted ? 'set.sound.off' : 'set.sound.on');
  ui.btnQuickMute.setAttribute('aria-pressed', String(audioSettings.muted));
  ui.btnQuickMute.textContent = t(audioSettings.muted ? 'set.sound.off' : 'set.sound.on');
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
  refreshView: () => { refreshFog(state); noteCampSightings(); syncUi(); invalidate(); },
  // The match itself (ciclo.js), and its book and seal (libro.js).
  getMatch: () => match,
  getBook: () => (match?.book ? { turns: match.book.turns.length, now: match.book.now.join(' '), end: match.book.end, seal: sealNow(match.book) } : null),
  exportMatch: () => exportMatch(),
  importMatch: text => importMatch(text),
  resumeMatch: () => resumeMatch(),
  savedMatch: () => savedMatch(),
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
  const known = takeChoices();
  if (params.has('seed')) ui.seedInput.value = params.get('seed').slice(0, 24);
  if (params.has('size')) ui.mapSizeSelect.value = normalizeMapSize(params.get('size'));
  else if (!known) {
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
// Whatever was picked is written down as the page goes away, and as a match starts.
window.addEventListener('pagehide', keepChoices);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepChoices(); });

probeWebGL();
const initialView = chooseInitialRenderer({
  urlView: urlOptions.view,
  stored: loadRenderer(store),
  fallbackFlag: loadFallbackFlag(store),
  webgl,
});
updateViewControls();
if (!webgl.ok) setViewNote(t('view.none'));
else if (initialView === '3d') switchRenderer('3d');

loadAssets()
  .then(() => {
    invalidate();
  })
  .catch(() => console.warn('Sprites failed to load: the board uses plain shapes'));

log(t('news.ready'), 'ok', { phone: false });
if (FAST_SCIENCE > 1) log(t('news.test'), 'warn');
// A saved match that is no good is said, never thrown: Play starts another one.
if (!savedMatch() && bookTrouble()) log(t(`saved.${bookTrouble()}`), 'warn', { rank: 2, always: true });

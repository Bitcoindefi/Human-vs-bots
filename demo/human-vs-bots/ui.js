// HUD and panels of the game page (M10 split of game.js): the element map,
// the event log and toasts, the status line, the goals strip, briefing and
// end card, the Opponent feed, the research panel, the turn dock, the unit
// and city cards and where they sit over the map.

import {
  BEACON_TURNS,
  canQueueItem,
  cityEconomy,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  foundCityBlocker,
  productionOptionsFor,
  unitDisplayName,
} from './empire.js';
import {
  ERAS,
  eraIndex,
  eraName,
  findTech,
  getAvailableTechs,
  turnsToResearch,
} from './tech-tree.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { improveBlocker, movesLeftOf, SIEGE, siegeLeft, siegeMax, THIRDS } from './rules.js';
import { MAP_SIZES, normalizeMapSize } from './mapgen.js';
import {
  IMPROVEMENT_IDS,
  IMPROVEMENTS,
  isWorking,
  resourceYieldText,
  yieldText,
} from './terrain-work.js';
import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { RULES_VERSION } from './proof.js';
import {
  goalsModel,
  REASON_LABELS,
  scoreBoard,
  timelineFrom,
  turnLimitFor,
  turnsLeft,
  VICTORY_IDS,
  victoryToggles,
} from './victory.js';
import { buildBriefing, newlySighted } from './briefing.js';
import {
  createUxState,
  describeOutcome,
  startGame as uxStartGame,
  updateOutcome,
} from '../engine/ux-model.js';
import { panBy } from './camera.js';
import { barResources, cityChip, mainAction, messageToDrop, nextMessage, PHONE_QUERY, placeToast, pushMessage, shortToast, winAlert } from './phone-hud.js';
import { inSentence, modeName, rivalOptions } from './rival-labels.js';
import {
  payoffText,
  placeCard,
  screenWay,
  nearestPlace,
  slideForCard,
  turnButtonModel,
  turnsLabel,
  turnsToBuild,
  unitCardModel,
} from './context-actions.js';
import {
  createChronicle,
  matchesFilter,
  normalizeFilter,
  toastWorthy,
} from './chronicle.js';
import {
  aiName,
  aiPacing,
  aiProviderLabel,
  askedModel,
  autoPlay,
  borderShares,
  canManageCity,
  canUnitAttack,
  citiesOf,
  clampBudget,
  countTerritory,
  createConfiguredAiProvider,
  decisionTag,
  describeAction,
  DIFFICULTY_HANDICAP,
  FAST_SCIENCE,
  feedHidesUnit,
  fogViewer,
  FOUND_REASON_TEXT,
  getCityById,
  getNeighbors,
  getSelectedHuman,
  getUnitById,
  handicapText,
  humanReach,
  idleHumanCities,
  idleSuggestion,
  improveReasonText,
  isIdleHumanCity,
  knownCityAt,
  orderOf,
  playerPicksResearch,
  pushFx,
  QUEUE_REASON_TEXT,
  queueCtx,
  roundInFlight,
  scienceIncome,
  sideLabel,
  siegeBlocker,
  startInFlight,
  state,
  unitName,
  unlockText,
  usesLlmProvider,
} from './game.js';
import {
  activeRenderer,
  arenaWrap,
  hexToClient,
  invalidate,
  setCamera,
  sideIntel,
  updateViewControls,
  viewport,
} from './render.js';
import {
  attackPreviewShort,
  attackPreviewText,
  canGiveOrders,
  centerIfOffscreen,
  conquerTargetsFor,
  foeSeenAt,
  hidePathTip,
  idleHumanUnits,
  selectCity,
  selectUnit,
  setDrawerOpen,
} from './input.js';

export const ui = {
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
  barStatus: document.getElementById('barStatus'),
  barRes: document.getElementById('barRes'),
  matchupLine: document.getElementById('matchupLine'),
  phonePanel: document.getElementById('phonePanel'),
  logGroup: document.getElementById('logGroup'),
  aiModelFields: document.getElementById('aiModelFields'),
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
  boardAlert: document.getElementById('boardAlert'),
  goalsStack: document.getElementById('goalsStack'),
  goalsStrip: document.getElementById('goalsStrip'),
  goalsDetail: document.getElementById('goalsDetail'),
  briefing: document.getElementById('briefing'),
  briefingTitle: document.getElementById('briefingTitle'),
  briefingList: document.getElementById('briefingList'),
  btnBriefingClose: document.getElementById('btnBriefingClose'),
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
// Last measured height of the status line (syncUi sets --status-real-h),
// and of everything stacked under it at the top (--status-h).
let lastStatusH = 0;
let lastTopH = 0;

// The event log is a chronicle (chronicle.js): entries grouped by turn,
// newest first, each with a kind (move, combat, city, research, beacon,
// turn, system) and a side, filtered by the chips above it.
export const chronicle = createChronicle({ limit: 160 });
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

// short: what a phone's message says instead of the first statement of text;
// phone: false when the phone's bars already show it; rank: how much the
// player needs it (pushMessage); always: it floats up in an opponent turn too.
export function log(text, cls = '', { toast: showToast = !!cls, kind = 'system', side = null, short = null, phone = true, rank = 1, always = false } = {}) {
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
  if (!showToast || (busy && !always && !toastWorthy(entry))) return;
  const small = compactHud();
  if (small && !phone) return;
  toast(small ? short || shortToast(text) : text, cls, { compact: busy, kind: entry.kind, side: entry.side, title: text, rank });
}

export function setLogFilter(filter) {
  logFilter = normalizeFilter(filter);
  if (ui.logFilters) {
    for (const chip of ui.logFilters.querySelectorAll('[data-filter]')) chip.setAttribute('aria-pressed', String(chip.dataset.filter === logFilter));
  }
  renderLog();
}

// The last few notable events float over the map for a few seconds; the
// full list stays in the Event log of the menu.
// Desktop shows two messages at most. A phone shows one compact message at a
// time and keeps a short queue; phone-hud.js decides which goes first (the
// event log keeps everything). A tap dismisses a message.
const TOAST_LIMIT = 2;
const TOAST_MS = 4200;
const PHONE_TOAST_MS = 2600;
let toastQueue = [];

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
  if (!ui.toasts || !compactHud()) return;
  if ([...ui.toasts.children].some(c => !c.dataset.gone)) return;
  const next = nextMessage(toastQueue, performance.now());
  toastQueue = next.queue;
  if (next.item) mountToast(next.item);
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
  el.title = item.title;
  el.addEventListener('click', () => dismissToast(el));
  ui.toasts.appendChild(el);
  el._toastItem = item;
  item.shownAt = performance.now();
  el._toastTimer = setTimeout(() => dismissToast(el), compactHud() ? PHONE_TOAST_MS : TOAST_MS);
  placeMessages();
  return el;
}

function toast(text, cls = '', { compact = false, kind = '', side = null, title = text, rank = 1 } = {}) {
  if (!ui.toasts) return;
  const now = performance.now();
  const item = { text, title, cls, compact, kind, side, rank, at: now };
  const live = [...ui.toasts.children].filter(c => !c.dataset.gone);
  if (compactHud()) {
    const old = live[0] || null;
    const shown = old?._toastItem || null;
    const next = pushMessage({ item, shown, shownFor: shown ? now - shown.shownAt : 0, queue: toastQueue });
    toastQueue = next.queue;
    if (!next.show) return;
    if (old) {
      old.dataset.gone = '1';
      clearTimeout(old._toastTimer);
      old.remove();
    }
    mountToast(item);
    return;
  }
  while (live.length >= TOAST_LIMIT) {
    const drop = messageToDrop(live.map(c => c._toastItem.rank), rank);
    if (drop < 0) return;
    live.splice(drop, 1)[0].remove();
  }
  mountToast(item);
}

// The result banner keeps its full-area dim. Once a match is over it is the
// end screen (M9): the outcome, why, the final score and a timeline from
// the proof snapshots; otherwise (a failed map) just the message plate.
export function showBanner(text, winner = null) {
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

export function hideBanner() {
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
export let goalsExpanded = false;
export let briefingOpen = false;
// On a phone the briefing waits in the menu: this many of its lines are new,
// and the Menu button shows a mark until the player opens it.
let briefingNew = 0;
// Events of the round in progress (End turn to the next player turn).
let briefingRound = null;
export let endCardOpen = false;
let goalsSignature = '';
let goalsDetailSignature = '';
let briefingSignature = '';
let pingTimer = null;
let pingHideTimer = null;

export function winLabels() {
  return state.matchMode === 'llm-vs-llm'
    ? { human: `${sideLabel('human')} Wins`, bot: `${sideLabel('bot')} Wins` }
    : { human: 'Humans Win', bot: 'Bots Win' };
}

export function matchTurnLimit() {
  return state.turnLimit || turnLimitFor(state.mapSize);
}

// The turn the HUD shows: the last one played once the limit has passed.
function shownTurn() {
  const limit = matchTurnLimit();
  return limit ? Math.min(state.turn, limit) : state.turn;
}

// Phones (narrow or held sideways): one bar on top, one at the bottom, and
// the rest in the menu.
export function compactHud() {
  try {
    return window.matchMedia(PHONE_QUERY).matches;
  } catch {
    return false;
  }
}

function menuOpen() {
  return ui.panelDrawer.classList.contains('open');
}

// Whether the goals and the briefing can be seen: always over the desktop
// map, and only with the menu open on a phone.
function panelsInView() {
  return !compactHud() || menuOpen();
}

// ---- Phone layout ----
// The same elements serve both layouts, so ids, listeners and state are one.
// On a phone these move to a slot, and a comment keeps their place for the
// way back (a resized window or a tablet turned around).
const PHONE_MOVES = [
  ['turn', () => [ui.hudTurn, ui.hudPhase]],
  ['news', () => [ui.goalsStack]],
  ['status', () => [ui.hudStatus, ui.walletState]],
  ['view', () => [ui.btnZoomIn, ui.btnZoomOut, ui.btnCenter, document.querySelector('.view-toggle'), ui.view3dRow, ui.viewNote]],
  ['log', () => [ui.logGroup]],
];
const homes = new Map();

function applyPhoneLayout() {
  const phone = compactHud();
  if (phone === homes.size > 0) return;
  if (phone) {
    for (const [slot, nodes] of PHONE_MOVES) {
      const target = document.querySelector(`[data-slot="${slot}"]`);
      for (const node of nodes()) {
        const home = document.createComment('phone');
        node.replaceWith(home);
        homes.set(node, home);
        target.append(node);
      }
    }
  } else {
    for (const [node, home] of homes) home.replaceWith(node);
    homes.clear();
  }
  ui.phonePanel.hidden = !phone;
  // Written by the desktop placement; the phone's come from styles.css.
  ui.toasts.style.cssText = '';
  ui.aiFeedPanel.style.cssText = '';
  dockSignature = '';
}

export function initPhoneLayout() {
  applyPhoneLayout();
  try {
    window.matchMedia(PHONE_QUERY).addEventListener('change', () => {
      applyPhoneLayout();
      syncUi();
    });
  } catch { /* no media query events: the layout of the first view stays */ }
}

// The menu opened or closed: on a phone that shows or hides the briefing and
// the goals, and reading them clears the mark.
export function onDrawerToggle(open) {
  if (open) briefingNew = 0;
  if (compactHud()) syncUi();
}

function renderPhoneBar() {
  const phone = compactHud();
  const playing = state.inMatch || state.matchOver;
  ui.barStatus.hidden = !phone || !playing;
  document.body.dataset.stage = playing ? 'match' : 'setup';
  const mark = phone && !menuOpen() && state.inMatch ? briefingNew : 0;
  if (mark) ui.btnTogglePanel.dataset.new = String(mark);
  else delete ui.btnTogglePanel.dataset.new;
  if (mark) ui.btnTogglePanel.setAttribute('aria-label', `Menu, ${mark} new in the briefing`);
  else ui.btnTogglePanel.removeAttribute('aria-label');
  if (ui.barStatus.hidden) return;
  const side = fogViewer() === 'bot' ? 'bot' : 'human';
  const own = citiesOf(side);
  const items = barResources(own.map(city => cityEconomy(city, state.mapByKey, own.length).totalYields), scienceIncome(side) * FAST_SCIENCE);
  const signature = items.map(item => item.value).join('/');
  if (ui.barRes.dataset.sig === signature) return;
  ui.barRes.dataset.sig = signature;
  ui.barRes.replaceChildren(...items.map(item => {
    const node = el('span', `res res-${item.id}`);
    node.title = `${item.label}: +${item.value} a turn`;
    node.append(el('span', 'sr', `${item.label} `), document.createTextNode(`+${item.value}`));
    return node;
  }));
}

// A win under way stays on the phone's board as a small button until it is
// over: it opens the menu on the victory tracks. (On the desktop the goals
// strip and the status line show it all the time.)
function renderBoardAlert() {
  const sides = ['bot', 'human'].map(side => ({
    side,
    name: sideLabel(side),
    streak: state.dominion[side],
    hold: DOMINION_HOLD_TURNS,
    beacon: state.beacons?.[side]?.turnsLeft ?? null,
  }));
  const alert = compactHud() && state.inMatch ? winAlert(sides) : null;
  ui.boardAlert.hidden = !alert;
  if (!alert) return;
  const text = `${alert.text}${alert.more ? ` +${alert.more}` : ''}`;
  if (ui.boardAlert.title === alert.full && ui.boardAlert.textContent === text) return;
  ui.boardAlert.dataset.side = alert.side;
  ui.boardAlert.title = alert.full;
  ui.boardAlert.setAttribute('aria-label', `${alert.full}. Open the victory tracks`);
  ui.boardAlert.replaceChildren(el('span', '', text));
}

// The victory toggles picked in the setup card (setup-model through
// victory.js).
export function readVictoryToggles() {
  const choice = {};
  for (const button of ui.victoryToggles?.querySelectorAll('[data-victory]') || []) {
    choice[button.dataset.victory] = button.getAttribute('aria-pressed') !== 'false';
  }
  return victoryToggles(choice);
}

export function victoryListText(victories = state.victories || victoryToggles()) {
  const names = VICTORY_IDS.filter(id => victories[id]).map(id => REASON_LABELS[id]);
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

export function currentGoals() {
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
  const show = (state.inMatch || state.matchOver) && state.mapCells.length > 0 && panelsInView();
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

export function setGoalsExpanded(open) {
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

export function nearestOwnCityName(q, r) {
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

export function beginBriefingRound() {
  briefingRound = state.matchMode === 'human-vs-llm' ? { events: [], before: foesInView() } : null;
}

export function noteBriefing(event) {
  if (briefingRound) briefingRound.events.push(event);
}

export function setBriefing(items) {
  state.briefing = items;
  briefingOpen = items.length > 0;
  briefingNew = menuOpen() ? 0 : items.length;
  briefingSignature = '';
}

// Folds the briefing and the goals details away (End turn); round: also
// drops the briefing round being collected.
export function foldGoalsAndBriefing({ round = false } = {}) {
  briefingOpen = false;
  if (round) briefingRound = null;
  goalsExpanded = false;
}

// ux-model outcome state (menu, playing, the end screen's result).
export function uxReset() {
  uxState = createUxState();
}

export function uxStart() {
  uxState = uxStartGame(uxState);
}

export function uxOutcome(result, turn) {
  uxState = updateOutcome(uxState, result, turn);
}

export function finishBriefingRound() {
  if (!briefingRound) return;
  const round = briefingRound;
  briefingRound = null;
  if (!state.inMatch) return;
  const sighted = newlySighted(round.before, foesInView())
    .map(foe => ({ kind: 'sighted', what: foe.what, near: foe.near, q: foe.q, r: foe.r }));
  setBriefing(buildBriefing([...round.events, ...sighted]));
}

// Turn 1: where to start, and how the match is won.
export function introBriefing() {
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

export function closeBriefing() {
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
  // On a phone the lines stay in the menu for the whole turn.
  const wanted = compactHud() ? menuOpen() : briefingOpen;
  const show = wanted && items.length > 0 && state.inMatch && state.matchMode === 'human-vs-llm';
  ui.briefing.hidden = !show;
  if (!show) {
    briefingSignature = '';
    return;
  }
  const signature = JSON.stringify([state.turn, items]);
  if (signature === briefingSignature) return;
  briefingSignature = signature;
  ui.briefingTitle.textContent = state.turn <= 1 ? 'Your first turn' : `Turn ${state.turn}: since your last turn`;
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

export function focusBriefingItem(index) {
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
    // Who played it, in words: the built-in AI or a model.
    if (side === 'bot' || state.matchMode !== 'human-vs-llm') name.append(el('small', '', inSentence(aiName({ side }))));
    name.scope = 'row';
    row.append(name, el('td', '', String(s.cities)), el('td', 'opt', String(s.pop)), el('td', 'opt', String(s.techs)), el('td', 'opt', `${s.beaconTurns}/${BEACON_TURNS}`), el('td', 'total', String(s.total)));
    tbody.appendChild(row);
  }
  ui.endScores.replaceChildren(thead, tbody);
  renderTimeline();
}

// The proof snapshots as a JSON download (menu and end screen).
export function exportProofs() {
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

// Payoffs for the End turn button: the next build in each of the player's
// cities and the research, in whole turns.
export function payoffItems() {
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

export function syncUi() {
  const viewer = fogViewer();
  const shares = borderShares();
  const intel = { human: sideIntel('human', viewer), bot: sideIntel('bot', viewer) };
  const count = (side, n) => (intel[side].full ? String(n) : `${n} in sight`);

  ui.humansCount.textContent = count('human', intel.human.units);
  ui.botsCount.textContent = count('bot', intel.bot.units);
  ui.turnCount.textContent = String(state.turn);
  ui.phaseState.textContent = state.phase;
  ui.proofCount.textContent = String(state.proofs.length);
  ui.selectedMode.textContent = modeName(state.matchMode, usesLlmProvider());
  ui.selectedHumanModel.textContent = state.matchMode === 'llm-vs-llm' ? aiName({ side: 'human', style: true }) : 'You';
  ui.selectedAI.textContent = aiName({ style: true });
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
  // under it, and --status-h then covers them too, so notes go below them.
  const statusH = compactHud() ? 0 : ui.hudStatus.offsetHeight;
  if (statusH && statusH !== lastStatusH) {
    lastStatusH = statusH;
    ui.hud.style.setProperty('--status-real-h', `${statusH}px`);
  }
  let topH = statusH;
  const stack = ui.goalsStack;
  if (statusH && !stack.hidden && stack.offsetHeight) {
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
  // Whatever changed, the path preview was about the board before it.
  hidePathTip();
  renderPhoneBar();
  renderBoardAlert();
  renderStatus();
  renderUnitCard();
  renderCityCard();
  // After the cards: the phone's main button follows what they show.
  renderTurnDock();
  renderSetupCard();
}

const PHASE_TEXT = {
  player: 'Your turn',
  bot: 'Bots are playing',
  simulation: 'AIs are playing',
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
    // One name per side everywhere (AI A / Opponent AI when spectating).
    const name = sideLabel(side);
    const intel = sideIntel(side, viewer);
    const streak = state.dominion[side];
    const beacon = state.beacons?.[side];
    const warnings = [];
    if (streak) {
      warnings.push(`dominion ${streak}/${DOMINION_HOLD_TURNS}`);
    }
    if (beacon) {
      // turnsLeft counts down to a Science win; 0 means it already won.
      const n = beacon.turnsLeft;
      warnings.push(n > 0 ? `Beacon: ${n} ${n === 1 ? 'turn' : 'turns'} left` : 'Beacon: transmission complete');
    }
    const tail = warnings.length ? ` (${warnings.join(', ')})` : '';
    let text;
    if (intel.full) {
      const land = Math.round(shares[side] * 100);
      text = `${name}: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}, ${land}% land, `
        + `${eraName(state.research[side].researched)} era${tail}`;
    } else {
      text = intel.cities || intel.units
        ? `${name} in sight: ${plural(intel.cities, 'city', 'cities')}, ${plural(intel.units, 'unit', 'units')}${tail}`
        : `${name}: none in sight${tail}`;
    }
    if (node.textContent !== text) {
      node.textContent = text;
      node.title = text;
    }
  }
  // The disclosed difficulty handicap (M7); nothing on normal.
  if (ui.hudHandicap) {
    const text = handicapText();
    const show = !!text && (state.inMatch || state.matchOver || state.setupOpen);
    ui.hudHandicap.hidden = !show;
    if (show && ui.hudHandicap.textContent !== text) {
      ui.hudHandicap.textContent = text;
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
export const aiFeed = { human: [], bot: [] };
export const aiLastTurn = { human: null, bot: null };
const feedUnread = { human: 0, bot: 0 };
export let aiThinking = null;
let feedSide = 'bot';
let feedTimer = null;
let feedSignature = '';

export function resetFeed() {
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

export function feedBeginTurn(side) {
  feedGroup(side);
  scheduleFeedRender();
}

function feedKind(action) {
  if (action?.type === 'produce') return 'produce';
  if (action?.type === 'research') return 'research';
  return 'unit';
}

export function feedDecision(ctx, decision, { subject, description = null, applied = true, hidden = false, local = false }) {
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

export function feedEndTurn(side, summary) {
  feedGroup(side).summary = summary;
  scheduleFeedRender();
}

// The canonical one-line form of a feed row, e.g.
// [LLM] Relay Prime: produce Sentinel - "raiders east".
export function feedLine(row) {
  const note = row.note ? ` (${row.note})` : '';
  const reason = row.reason ? ` - "${row.reason}"` : '';
  return `[${row.tag}] ${row.subject}: ${row.text}${note}${reason}`;
}

// Drops the thinking indicator without drawing (the match just ended).
export function clearThinking() {
  aiThinking = null;
}

export function setThinking(side, subject = null) {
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

// The feed panel opened or closed: redraw it (opening marks lines read).
export function onFeedToggle() {
  feedSignature = '';
  ui.hudStatus.classList.toggle('feed-open', ui.aiFeed.open);
  renderFeed();
  // An open unit or city card moves out from under the panel.
  invalidate();
}

// A feed tab (LLM vs LLM): show that side.
export function pickFeedSide(side) {
  feedSide = side;
  feedSignature = '';
  renderFeed();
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

export function closeFeed({ focusPill = false } = {}) {
  if (!ui.aiFeed?.open) return;
  ui.aiFeed.open = false;
  if (focusPill) ui.aiFeed.querySelector('summary')?.focus();
}

// Anchors the open panel under its pill, inside the viewport, clear of the
// map tools column and above the turn dock.
export function positionFeedPanel() {
  const panel = ui.aiFeedPanel;
  // On a phone it is a section of the menu: nothing to anchor.
  if (!panel || !ui.aiFeed.open || compactHud()) return;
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
export function renderBudgetPanel() {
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

export function applyBudgetFromUi() {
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

export function canPickResearch() {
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

export function openResearchMenu() {
  ui.researchGroup.open = true;
  setDrawerOpen(true);
  ui.researchSelect.focus({ preventScroll: true });
  ui.researchGroup.scrollIntoView({ block: 'nearest' });
}

let dockSignature = '';
// When the buttons beside End turn last changed (see tapIsStale).
export let dockShownAt = 0;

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
    // One of them on a phone, where the button is narrow.
    payoff: state.inMatch && manual ? payoffText(payoffItems(), compactHud() ? 1 : 2) : '',
    llm: usesLlmProvider(),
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
  const phone = compactHud();
  if (phone) {
    // One main button beside End turn. An open city card brings its own.
    const away = unitAway && getSelectedHuman() ? unitName(getSelectedHuman()) : '';
    const main = ui.cityCard.hidden ? mainAction({ canPlay, actions: unitActions, idleUnits, idleCities, away }) : null;
    if (main) chips.push({ ...main, cls: main.order || ['next', 'act:next', 'show'].includes(main.id) ? 'chip-main' : '' });
    const city = cityChip(main, idleCities);
    if (city) chips.push({ ...city, cls: 'chip-city', name: city.title });
    // The card leaves out what this button already offers.
    ui.unitCard.dataset.bar = main?.id === 'act:next' || main?.id === 'act:wait' ? main.id.slice(4) : '';
  }
  // With a unit card open, its own Next unit button does this.
  if (!phone && canPlay && idleUnits > 0 && !getSelectedHuman()) {
    chips.push({ id: 'next', label: `Next unit (${idleUnits} waiting)`, title: 'Select the next unit that can act (Space or N)' });
  }
  if (!phone && canPlay && idleCities.length) {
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
  // Two AIs: rounds can run on their own (M7).
  if (state.inMatch && state.matchMode === 'llm-vs-llm') {
    chips.push(autoPlay
      ? { id: 'autoplay', label: 'Pause', title: 'Stop after the round that is running', pressed: true, cls: 'chip-auto' }
      : { id: 'autoplay', label: 'Auto-play', title: 'Run rounds one after another until you pause', pressed: false, cls: 'chip-auto' });
  }
  const signature = chips.map(chip => `${chip.id}|${chip.label}`).join('/');
  if (signature === dockSignature) return;
  dockSignature = signature;
  dockShownAt = performance.now();
  ui.dockChips.replaceChildren(...chips.map(chip => {
    const button = el('button', ['chip', chip.warn ? 'warn' : '', chip.cls || ''].filter(Boolean).join(' '), chip.label);
    button.type = 'button';
    button.title = chip.title;
    if (chip.name) button.setAttribute('aria-label', chip.name);
    button.dataset.chip = chip.id;
    if (chip.pressed != null) button.setAttribute('aria-pressed', String(chip.pressed));
    return button;
  }));
  ui.dockChips.hidden = chips.length === 0;
}

let unitCardSignature = '';
// The selected unit is off screen (positionCards).
let unitAway = false;
// The orders on the open unit card (null when there is none).
let unitActions = null;

// The empty rival city a soldier stands next to, for its card (null: none).
function siegeNextTo(unit) {
  if (!canUnitAttack(unit) || unit.acted) return null;
  const city = getNeighbors(unit.q, unit.r).map(n => knownCityAt(n.q, n.r)).find(c => c && c.owner !== 'human' && !foeSeenAt(c.q, c.r));
  return city ? { name: city.name, left: siegeLeft(city, state.turn), max: siegeMax(city), blow: SIEGE.blow, reason: siegeBlocker(unit, city) } : null;
}

function renderUnitCard() {
  const unit = getSelectedHuman();
  if (!unit) {
    ui.unitCard.hidden = true;
    unitCardSignature = '';
    unitActions = null;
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
    goTo: state.goTo,
    order: orderOf(unit),
    siege: siegeNextTo(unit),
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
  // A phone card has room for one line only: the reason the unit's own order is
  // blocked, when there is one. renderUnitHint sets the class that shows it.
  unitHint = { text: model.hint, why: model.why };
  renderUnitHint(unit);

  unitActions = model.actions;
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

let unitHint = { text: '', why: '' };

// M8: touch has no hover, so the card previews the fights next door: the full
// line for one foe, a short line each for up to three (a tap on a foe attacks
// it at once, so every one must be readable first), told apart by where they
// stand on the screen, which changes as the view turns.
function renderUnitHint(unit) {
  const foes = !unit.acted && canGiveOrders() && canUnitAttack(unit)
    ? getNeighbors(unit.q, unit.r).map(n => foeSeenAt(n.q, n.r)).filter(Boolean)
    : [];
  const from = activeRenderer?.anchorClient?.(unit.q, unit.r, 0);
  const near = foes.slice(0, 3).map(foe => {
    const to = activeRenderer?.anchorClient?.(foe.q, foe.r, 0);
    return { foe, y: to?.y ?? 0, way: from && to ? screenWay(to.x - from.x, to.y - from.y) : '' };
  });
  // Two alike on the same side: the upper and the lower one.
  const wayTo = me => {
    const twin = near.find(o => o !== me && o.way === me.way && o.foe.kind === me.foe.kind && o.foe.unitType === me.foe.unitType);
    return twin ? `${me.way}, ${me.y < twin.y ? 'upper' : 'lower'} one` : me.way;
  };
  const text = foes.length === 1
    ? attackPreviewText(unit, foes[0])
    : foes.length
      ? near.map(me => attackPreviewShort(unit, me.foe, wayTo(me))).join('\n')
      : (compactHud() && unitHint.why) || unitHint.text;
  if (ui.unitCardHint.textContent !== text) ui.unitCardHint.textContent = text;
  ui.unitCardHint.classList.toggle('combat', foes.length > 0);
  ui.unitCardHint.classList.toggle('why', !foes.length && !!unitHint.why);
  ui.unitCardHint.dataset.foes = String(foes.length);
}

let cityCardSignature = '';
let cityCardShown = null;

// Farms, mines and roads on the 6 hexes a city works (its own hex is a road
// by itself and is not counted).
export function cityWorks(city) {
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
  const out = new Map();
  for (const n of [{ q: city.q, r: city.r }, ...getNeighbors(city.q, city.r)]) {
    const id = state.mapByKey[key(n.q, n.r)]?.resource;
    if (!RESOURCE_DEFS[id]) continue;
    const row = out.get(id) || { name: RESOURCE_DEFS[id].name, yield: resourceYieldText(id), count: 0 };
    row.count += 1;
    out.set(id, row);
  }
  return [...out.values()];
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
  const opened = ui.cityCard.hidden || cityCardShown !== city.id;
  cityCardShown = city.id;
  ui.cityCard.hidden = false;
  // Another city starts at its name, not where the last one was left.
  if (opened) ui.cityCard.scrollTop = 0;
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
    const text = resources.map(r => (r.count > 1 ? `${r.name} x${r.count} (${r.yield} each)` : `${r.name} (${r.yield})`)).join(', ');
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
      if (!check.ok) {
        // On the button too: touch has no hover (styles.css: phones only).
        button.title = QUEUE_REASON_TEXT[check.reason] || '';
        if (button.title) button.append(el('span', 'build-why', button.title));
      }
      grid.appendChild(button);
    }
    ui.cityCardBuild.appendChild(grid);
  }

  let hint = '';
  if (city.owner !== 'human') hint = 'Rival city. Send a soldier next to it: when nobody defends it, wear it down until it falls.';
  else if (state.matchMode !== 'human-vs-llm') hint = 'The AI runs production when two AIs play.';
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

// The words that depend on who plays: a language model, or the built-in AI.
let namesSignature = '';

function renderPlayerNames() {
  const llm = usesLlmProvider();
  const line = `A hex strategy game: ${state.matchMode === 'llm-vs-llm' ? 'watch' : 'you vs'} ${llm ? inSentence(aiName()) : 'the built-in AI'}${state.matchMode === 'llm-vs-llm' ? ' play both sides' : ''}`;
  if (ui.matchupLine.textContent !== line) ui.matchupLine.textContent = line;
  // The rival is a way of playing. One provider answers for both sides, and
  // the model it is asked for is picked in its own panel.
  const watching = ui.modeSelect.value === 'llm-vs-llm';
  const signature = JSON.stringify([state.aiOpponent.provider, askedModel(), state.selectedAI, state.selectedHumanModel, watching]);
  if (signature === namesSignature) return;
  namesSignature = signature;
  ui.aiModelFields.hidden = !llm;
  ui.setupCard.classList.toggle('one-model', llm);
  const fill = (select, selected, options) => {
    select.replaceChildren(...options.map(({ value, label }) => new Option(label, value, false, value === selected)));
  };
  fill(ui.aiSelect, state.selectedAI, rivalOptions());
  fill(ui.llmHumanSelect, state.selectedHumanModel, rivalOptions());
  for (const node of document.querySelectorAll('[data-llm]')) {
    node.dataset.own ??= node.textContent;
    node.textContent = llm ? node.dataset.llm : node.dataset.own;
  }
  if (llm && watching) document.querySelector('label[for="aiSelect"]').textContent = 'LLM (plays both sides)';
}

function renderSetupCard() {
  const open = !state.inMatch && state.setupOpen;
  ui.setupCard.hidden = !open;
  const outcome = state.matchOver ? state.outcome : '';
  ui.setupOutcome.textContent = outcome;
  ui.setupOutcome.hidden = !outcome;
  ui.setupCard.classList.toggle('llm-mode', ui.modeSelect.value === 'llm-vs-llm');
  renderPlayerNames();
  // M9: the turn limit of the size picked, and the victory toggles.
  const size = normalizeMapSize(ui.mapSizeSelect.value);
  const limit = turnLimitFor(size);
  const ways = victoryListText(readVictoryToggles());
  const text = ways
    ? `${MAP_SIZES[size].label} map: ${limit} turns. Win by ${ways}, or lead the score when turn ${limit} ends.`
    : `${MAP_SIZES[size].label} map: ${limit} turns. With every victory off, the score at turn ${limit} decides.`;
  if (ui.setupLimit && ui.setupLimit.textContent !== text) ui.setupLimit.textContent = text;
}

export function openSetup() {
  if (state.inMatch) return;
  state.setupOpen = true;
  // The outcome moves into the setup card.
  hideBanner();
  setDrawerOpen(false);
  syncUi();
}

export function closeSetup() {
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

// The strips beside a notch (a phone held sideways), as boxes to keep clear.
function safeEdges() {
  const cs = getComputedStyle(ui.hud);
  const left = parseFloat(cs.paddingLeft) || 0;
  const right = parseFloat(cs.paddingRight) || 0;
  const w = arenaWrap.clientWidth;
  const h = arenaWrap.clientHeight;
  return [left && { x: 0, y: 0, w: left, h }, right && { x: w - right, y: 0, w: right, h }];
}

// What every card placement needs: the map size, the space the status line
// takes at the top, and the controls a card must never cover (the turn
// button and each map tool, measured one by one).
function cardContext(r) {
  return {
    boxW: arenaWrap.clientWidth,
    boxH: arenaWrap.clientHeight,
    top: compactHud() ? 0 : ui.hudStatus.offsetTop + ui.hudStatus.offsetHeight,
    lift: CARD_LIFT[r.kind] || CARD_LIFT['2d'],
    blocked: [hudBox(ui.turnDock), ...[...ui.mapTools.querySelectorAll('button')].map(hudBox), ...(compactHud() ? safeEdges() : [hudBox(ui.goalsStrip), hudBox(ui.goalsDetail), hudBox(ui.briefing), ui.aiFeed.open && hudBox(ui.aiFeedPanel)]), hudBox(ui.boardAlert)].filter(Boolean),
  };
}

// The six neighbours (attack and conquer targets) plus every hex of the
// unit's movement ring.
function unitClearHexes(unit) {
  const out = HEX_DIRS.map(([dq, dr]) => ({ q: unit.q + dq, r: unit.r + dr }));
  if (canGiveOrders()) for (const hex of humanReach(unit).values()) out.push(hex);
  return out;
}

// Whether the hex under a unit is on the free part of a phone's board.
function standsInView(r, unit, ctx) {
  const at = r.anchorClient(unit.q, unit.r, 0);
  const bar = hudBox(ui.turnDock);
  return !!at && at.x >= 0 && at.x <= ctx.boxW && at.y >= 0 && at.y <= ctx.boxH
    && !(bar && at.x > bar.x && at.x < bar.x + bar.w && at.y > bar.y && at.y < bar.y + bar.h);
}

function cardTarget(kind) {
  if (kind === 'unit') return ui.unitCard.hidden ? null : getSelectedHuman();
  if (ui.cityCard.hidden || state.cityCardId == null) return null;
  return getCityById(state.cityCardId);
}

const CITY_TAG_HALF_PX = 58;

// The places a card can take, the best first: a unit's keeps off its moves, a
// city's off the hexes it works when it still stands beside the city.
function placementsFor(kind, r, ctx) {
  const target = cardTarget(kind);
  if (!target) return [];
  if (kind === 'unit') return [placeAround(kind, target, r, ctx, unitClearHexes(target))];
  const worked = HEX_DIRS.map(([dq, dr]) => ({ q: target.q + dq, r: target.r + dr }));
  return (target.owner === 'human' ? [worked, []] : [[]]).map(hexes => placeAround(kind, target, r, ctx, hexes));
}

function placementFor(kind, r, ctx) {
  return nearestPlace(placementsFor(kind, r, ctx));
}

// A place for the card that keeps these hexes clear.
function placeAround(kind, target, r, ctx, hexes) {
  const node = kind === 'unit' ? ui.unitCard : ui.cityCard;
  const area = clearArea(r, target.q, target.r, ctx.lift[kind], hexes);
  if (!area) return { node, area: null, placed: null };
  // On a phone the hexes are small and the name tag is wider than its city.
  if (kind === 'city' && compactHud()) {
    area.avoid.left = Math.min(area.avoid.left, area.anchor.x - CITY_TAG_HALF_PX);
    area.avoid.right = Math.max(area.avoid.right, area.anchor.x + CITY_TAG_HALF_PX);
  }
  const args = {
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
  };
  return { node, area, args, placed: placeCard(args) };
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

export function positionCards() {
  const r = activeRenderer;
  if (!r?.anchorClient) return;
  // Several fights are told apart by their side of the screen.
  if (!ui.unitCard.hidden && Number(ui.unitCardHint.dataset.foes) > 1) renderUnitHint(getSelectedHuman());
  const ctx = cardContext(r);

  // The unit card keeps the unit's moves clear: above, below or beside them.
  const unitPlacement = placementFor('unit', r, ctx);
  if (unitPlacement) applyPlacement(unitPlacement);
  const away = !!unitPlacement && !standsInView(r, cardTarget('unit'), ctx);
  if (away !== unitAway) {
    unitAway = away;
    if (compactHud()) renderTurnDock();
  }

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
  placeMessages();
}

// A phone shows one message at the top of the board. placeToast keeps it off
// the bars, the open card and the selected unit or city; with no room left
// it is not shown (the event log has it). It runs with every frame, since
// the board moves under the message.
function targetBox(kind) {
  const target = cardTarget(kind);
  const r = activeRenderer;
  if (!target || !r?.anchorClient) return null;
  const top = r.anchorClient(target.q, target.r, (CARD_LIFT[r.kind] || CARD_LIFT['2d'])[kind]);
  const foot = r.anchorClient(target.q, target.r, 0);
  if (!top || !foot || !Number.isFinite(top.y) || !Number.isFinite(foot.y)) return null;
  const half = Math.max(16, foot.scale || 30);
  return { x: foot.x - half, y: top.y - 4, w: half * 2, h: foot.y - top.y + half };
}

function placeMessages() {
  if (!ui.toasts || !compactHud()) return;
  const el = [...ui.toasts.children].find(node => !node.dataset.gone);
  if (!el) return;
  const spot = placeToast({
    boxW: arenaWrap.clientWidth,
    boxH: arenaWrap.clientHeight,
    w: el.offsetWidth,
    h: el.offsetHeight,
    avoid: [hudBox(ui.boardAlert), hudBox(ui.turnDock), ...[...ui.mapTools.querySelectorAll('button')].map(hudBox), hudBox(ui.unitCard), hudBox(ui.cityCard), hudBox(ui.setupCard), targetBox('unit'), targetBox('city'), ...safeEdges()],
  });
  const style = ui.toasts.style;
  style.visibility = spot ? '' : 'hidden';
  if (spot) style.transform = `translate(${spot.x}px, ${spot.y}px)`;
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
export function makeRoom(kind) {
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
  // A tall city card: the smallest slide that lets it stand beside its city,
  // off the hexes the city works if it can be.
  if (kind === 'city') {
    // A tilted board does not slide by exactly the same px everywhere: once
    // more if the first slide fell short.
    for (let i = 0; i < 2; i += 1) {
      let by = null;
      let at = null;
      for (const { area, args, placed } of placementsFor(kind, r, ctx)) {
        if (!area || !placed.fallback) return;
        at = area.anchor;
        by = slideForCard(args);
        if (by) break;
      }
      if (!by) return;
      panMapBy(by.dx, by.dy, at.x + by.dx, at.y + by.dy);
    }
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

export function syncAiProviderConfigFromUi() {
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

export async function testAiProviderConnection() {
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

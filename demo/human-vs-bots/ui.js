// HUD and panels of the game page (M10 split of game.js): the element map,
// the event log and the notices with a face, the turn bar, the rival's plate,
// the notebook (goals, briefing, research, the rival's decisions), the sun
// that ends the turn, the unit and city cards and where they sit over the
// map, and the end screen. The cover is portada.js, the pause, the settings and
// the machine room are pausa.js. How a piece looks is piel.js, what it says is
// voces.js and textos.js, whose face it shows is retratos.js; this file puts
// them together.

import {
  BEACON_TURNS,
  canQueueItem,
  cityEconomy,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  foundCityBlocker,
  productionOptionsFor,
} from './empire.js';
import {
  ERAS,
  eraIndex,
  findTech,
  getAvailableTechs,
  turnsToResearch,
} from './tech-tree.js';
import { HEX_DIRS, hexDistance, hexToPixelRaw, key } from './hex.js';
import { besiegedNow, combatPreview, improveBlocker, movesLeftOf, SIEGE, siegeLeft, siegeMax, THIRDS } from './rules.js';
import {
  IMPROVEMENT_IDS,
  IMPROVEMENTS,
  isWorking,
} from './terrain-work.js';
import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { RULES_VERSION } from './proof.js';
import {
  goalsModel,
  scoreBoard,
  timelineFrom,
  turnLimitFor,
  turnsLeft,
  VICTORY_IDS,
  victoryToggles,
} from './victory.js';
import { buildBriefing, newlySighted } from './briefing.js';
import { MARKS_MAX, placeName, signBlocker } from './obra.js';
import { createMap, tallFor, viewOnMap } from './minimapa.js';
import { renderWords } from './renglon.js';
import { busyAt, closePlace, initPlaceCard, placeBeside, placeOpen, renderPlaceCard } from './hallazgo.js';
import { placeName as findName, placesSeen } from './lugares.js';
import { createUxState, startGame as uxStartGame, updateOutcome } from '../engine/ux-model.js';
import { panBy } from './camera.js';
import { barResources, nextMessage, ordersShown, PHONE_QUERY, placeSheet, placeToast, pushMessage, roomFor, shortToast, standing, winAlert } from './phone-hud.js';
import { rivalId, RIVALS } from './rival-labels.js';
import {
  payoffText,
  nextIdleUnit,
  screenWay,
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
import { cells, dress, dressAll, INKS, marks, point, sizeOf, watchSkin } from './piel.js';
import { icon, iconImage } from './iconos.js';
import { deedLine, herdDeed } from './fauna.js';
import { moodOf, mount, subjectOf } from './retratos.js';
import { flagSpot } from './map-tags.js';
import { capital, cityName, eraWord, givesText, has, howSaid, inLine, language, listText, onLanguage, sayAgain, sayPage, t, techName, thing } from './textos.js';
import { cityLine, eta, etaShort, fightLine, firstTask, nameOf, newsGround, PEOPLE, rivalLine, seenDoing, shortWhy, speaker, unitLine, workGives } from './voces.js';
import { safeStorage, SETTINGS_KEYS } from './settings.js';
import { atPeace, crowdOf, hasRival, isHurt, isWorld } from './mundo.js';
import { favourNow } from './encargos.js';
import { aimHow, aimText, worldFavour, worldGoal, worldIdea, worldRecord } from './metas.js';
import { drawCover, initCover, renderCover } from './portada.js';
import { initPause, renderPause } from './pausa.js';
import {
  humanReach,
  aiName,
  aiPacing,
  aiProviderLabel,
  autoPlay,
  borderShares,
  stillBySystem,
  canManageCity,
  canUnitAttack,
  citiesOf,
  clampBudget,
  createConfiguredAiProvider,
  decisionTag,
  describeAction,
  DIFFICULTY_HANDICAP,
  emitGameEvent,
  FAST_SCIENCE,
  feedHidesUnit,
  fogViewer,
  getCityById,
  getNeighbors,
  getSelectedHuman,
  getUnitById,
  handicapText,
  idleHumanCities,
  idleSuggestion,
  improveReasonText,
  isIdleHumanCity,
  knownCityAt,
  orderOf,
  playerPicksResearch,
  pushFx,
  queueCtx,
  roundInFlight,
  scienceIncome,
  seenItAll,
  settleSite,
  sideLabel,
  siegeBlocker,
  startInFlight,
  state,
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
  updateZoomLabel,
} from './render.js';
import {
  attackPreviewShort,
  canGiveOrders,
  centerIfOffscreen,
  conquerTargetsFor,
  draftNow,
  foeSeenAt,
  hidePathTip,
  idleHumanUnits,
  selectCity,
  selectUnit,
  setDrawerOpen,
} from './input.js';

export const ui = {
  hud: document.getElementById('hud'),
  // The turn bar, and the notebook it opens.
  hudStatus: document.getElementById('hudStatus'),
  btnTogglePanel: document.getElementById('btnTogglePanel'),
  btnMenu: document.getElementById('btnMenu'),
  hudTurn: document.getElementById('hudTurn'),
  hudPhase: document.getElementById('hudPhase'),
  barRes: document.getElementById('barRes'),
  panelDrawer: document.getElementById('panelDrawer'),
  drawerSheet: document.getElementById('drawerSheet'),
  btnCloseDrawer: document.getElementById('btnCloseDrawer'),
  btnQuickMute: document.getElementById('btnQuickMute'),
  matchupLine: document.getElementById('matchupLine'),
  hudHuman: document.getElementById('hudHuman'),
  hudBot: document.getElementById('hudBot'),
  hudHandicap: document.getElementById('hudHandicap'),
  // The rival: its plate over the board and its decisions in the notebook.
  rivalPlate: document.getElementById('rivalPlate'),
  rivalFace: document.getElementById('rivalFace'),
  rivalName: document.getElementById('rivalName'),
  rivalNow: document.getElementById('rivalNow'),
  rivalCells: document.getElementById('rivalCells'),
  rivalLine: document.getElementById('rivalLine'),
  rivalPlan: document.getElementById('rivalPlan'),
  feedGroup: document.getElementById('feedGroup'),
  aiFeed: document.getElementById('aiFeed'),
  aiFeedTitle: document.getElementById('aiFeedTitle'),
  aiFeedLatest: document.getElementById('aiFeedLatest'),
  aiFeedCount: document.getElementById('aiFeedCount'),
  aiFeedTabs: document.getElementById('aiFeedTabs'),
  aiFeedList: document.getElementById('aiFeedList'),
  aiFeedPanel: document.getElementById('aiFeedPanel'),
  aiFeedNow: document.getElementById('aiFeedNow'),
  aiFeedFog: document.getElementById('aiFeedFog'),
  aiBudgetCalls: document.getElementById('aiBudgetCalls'),
  aiBudgetSeconds: document.getElementById('aiBudgetSeconds'),
  aiBudgetLast: document.getElementById('aiBudgetLast'),
  // The view.
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnFit: document.getElementById('btnFit'),
  btnCenter: document.getElementById('btnCenter'),
  btnView2d: document.getElementById('btnView2d'),
  btnView3d: document.getElementById('btnView3d'),
  view3dRow: document.getElementById('view3dRow'),
  btnRotateLeft: document.getElementById('btnRotateLeft'),
  btnRotateRight: document.getElementById('btnRotateRight'),
  btnNorth: document.getElementById('btnNorth'),
  viewNote: document.getElementById('viewNote'),
  // Cards.
  unitCard: document.getElementById('unitCard'),
  unitSheet: document.getElementById('unitSheet'),
  unitFace: document.getElementById('unitFace'),
  btnUnitName: document.getElementById('btnUnitName'),
  unitCardTitle: document.getElementById('unitCardTitle'),
  unitCardState: document.getElementById('unitCardState'),
  unitCardSteps: document.getElementById('unitCardSteps'),
  unitCardActions: document.getElementById('unitCardActions'),
  unitCardHint: document.getElementById('unitCardHint'),
  cityCard: document.getElementById('cityCard'),
  citySheet: document.getElementById('citySheet'),
  cityFace: document.getElementById('cityFace'),
  btnCityName: document.getElementById('btnCityName'),
  cityCardTitle: document.getElementById('cityCardTitle'),
  cityCardState: document.getElementById('cityCardState'),
  cityCardMore: document.getElementById('cityCardMore'),
  cityCardStats: document.getElementById('cityCardStats'),
  cityCardResearch: document.getElementById('cityCardResearch'),
  cityCardNow: document.getElementById('cityCardNow'),
  cityCardNext: document.getElementById('cityCardNext'),
  cityCardNextTitle: document.getElementById('cityCardNextTitle'),
  cityCardHold: document.getElementById('cityCardHold'),
  cityCardBuild: document.getElementById('cityCardBuild'),
  cityCardHint: document.getElementById('cityCardHint'),
  btnCityClose: document.getElementById('btnCityClose'),
  // A place somebody left (hallazgo.js).
  placeCard: document.getElementById('placeCard'),
  placeSheet: document.getElementById('placeSheet'),
  placeFace: document.getElementById('placeFace'),
  placeTitle: document.getElementById('placeTitle'),
  placeSays: document.getElementById('placeSays'),
  placeHint: document.getElementById('placeHint'),
  placeWays: document.getElementById('placeWays'),
  btnPlaceClose: document.getElementById('btnPlaceClose'),
  // One line in the player's own words (renglon.js).
  wordCard: document.getElementById('wordCard'),
  wordSheet: document.getElementById('wordSheet'),
  wordTitle: document.getElementById('wordTitle'),
  wordInput: document.getElementById('wordInput'),
  wordNote: document.getElementById('wordNote'),
  wordOk: document.getElementById('wordOk'),
  wordOkText: document.getElementById('wordOkText'),
  wordOff: document.getElementById('wordOff'),
  wordLeave: document.getElementById('wordLeave'),
  // The little map, in the corner and in the notebook (minimapa.js).
  btnLittleMap: document.getElementById('btnLittleMap'),
  littleMap: document.getElementById('littleMap'),
  mapPage: document.getElementById('mapPage'),
  bookMap: document.getElementById('bookMap'),
  btnFlag: document.getElementById('btnFlag'),
  btnCorner: document.getElementById('btnCorner'),
  placesGroup: document.getElementById('placesGroup'),
  placeList: document.getElementById('placeList'),
  // The end of the turn, and who has something to say.
  turnDock: document.getElementById('turnDock'),
  dockChips: document.getElementById('dockChips'),
  btnTurn: document.getElementById('btnTurn'),
  turnNote: document.getElementById('turnNote'),
  toasts: document.getElementById('toasts'),
  turnBanner: document.getElementById('turnBanner'),
  boardAlert: document.getElementById('boardAlert'),
  focusPing: document.getElementById('focusPing'),
  siteFlag: document.getElementById('siteFlag'),
  // The cover, its options and the machine room: what other files read of them.
  setupCard: document.getElementById('setupCard'),
  btnSetupClose: document.getElementById('btnSetupClose'),
  rivalPick: document.getElementById('rivalPick'),
  btnOpenSetup: document.getElementById('btnOpenSetup'),
  modeSelect: document.getElementById('modeSelect'),
  llmHumanSelect: document.getElementById('llmHumanSelect'),
  aiSelect: document.getElementById('aiSelect'),
  difficultySelect: document.getElementById('difficultySelect'),
  mapSizeSelect: document.getElementById('mapSizeSelect'),
  seedInput: document.getElementById('seedInput'),
  victoryToggles: document.getElementById('victoryToggles'),
  btnConnect: document.getElementById('btnConnect'),
  btnStart: document.getElementById('btnStart'),
  // The notebook.
  goalsStack: document.getElementById('goalsStack'),
  goalsStrip: document.getElementById('goalsStrip'),
  goalsDetail: document.getElementById('goalsDetail'),
  worldPage: document.getElementById('worldPage'),
  worldFace: document.getElementById('worldFace'),
  worldWho: document.getElementById('worldWho'),
  worldSays: document.getElementById('worldSays'),
  worldPlain: document.getElementById('worldPlain'),
  worldHow: document.getElementById('worldHow'),
  worldNote: document.getElementById('worldNote'),
  worldLook: document.getElementById('worldLook'),
  worldRecord: document.getElementById('worldRecord'),
  logGoals: document.getElementById('logGoals'),
  briefing: document.getElementById('briefing'),
  briefingTitle: document.getElementById('briefingTitle'),
  briefingList: document.getElementById('briefingList'),
  researchGroup: document.getElementById('researchGroup'),
  researchSelect: document.getElementById('researchSelect'),
  researchBar: document.getElementById('researchBar'),
  researchBarWrap: document.getElementById('researchBarWrap'),
  researchNote: document.getElementById('researchNote'),
  researchDone: document.getElementById('researchDone'),
  eraState: document.getElementById('eraState'),
  log: document.getElementById('log'),
  logFilters: document.getElementById('logFilters'),
  btnMute: document.getElementById('btnMute'),
  musicVolume: document.getElementById('musicVolume'),
  sfxVolume: document.getElementById('sfxVolume'),
  musicVolumeValue: document.getElementById('musicVolumeValue'),
  sfxVolumeValue: document.getElementById('sfxVolumeValue'),
  motionSelect: document.getElementById('motionSelect'),
  fogViewSelect: document.getElementById('fogViewSelect'),
  btnProof: document.getElementById('btnProof'),
  btnExportProofs: document.getElementById('btnExportProofs'),
  btnEnd: document.getElementById('btnEnd'),
  btnReset: document.getElementById('btnReset'),
  aiProviderSelect: document.getElementById('aiProviderSelect'),
  aiEndpointInput: document.getElementById('aiEndpointInput'),
  aiModelInput: document.getElementById('aiModelInput'),
  aiConnectionState: document.getElementById('aiConnectionState'),
  btnTestAiProvider: document.getElementById('btnTestAiProvider'),
  // The end screen.
  resultBanner: document.getElementById('resultBanner'),
  resultPlate: document.getElementById('resultPlate'),
  endCard: document.getElementById('endCard'),
  endSheet: document.getElementById('endSheet'),
  endFace: document.getElementById('endFace'),
  endKicker: document.getElementById('endKicker'),
  endReason: document.getElementById('endReason'),
  endScores: document.getElementById('endScores'),
  endTimeline: document.getElementById('endTimeline'),
  endMarks: document.getElementById('endMarks'),
  btnEndAgain: document.getElementById('btnEndAgain'),
  btnEndExport: document.getElementById('btnEndExport'),
  btnEndMap: document.getElementById('btnEndMap'),
};

// ---- Faces -------------------------------------------------------------------
// A slot keeps the portrait it has until its subject or its size changes; a
// new mood only changes the drawing.

const faces = new WeakMap(); // slot -> { subject, px, live, handle }

export function face(slot, { subject, mood = 'calm', px, live = false, progress } = {}) {
  if (!slot) return;
  const now = faces.get(slot);
  if (now && now.subject === subject && now.px === px && now.live === live) {
    now.handle.mood(mood, progress);
    return;
  }
  // The same face in another size starts from the picture it had: no blink.
  const was = now?.subject === subject ? now.handle.canvas : null;
  now?.handle.remove();
  faces.delete(slot);
  slot.style.setProperty('--face', `${px}px`);
  if (!subject) return;
  const handle = mount(slot, { subject, mood, px, live, progress });
  if (was) handle.canvas.getContext('2d').drawImage(was, 0, 0, handle.canvas.width, handle.canvas.height);
  faces.set(slot, { subject, px, live, handle });
}

const FACE_PX = { unit: [192, 164], city: [220, 146], rivalCity: [172, 96], work: [106, 50], build: [70, 46], rival: [68, 68], rivalNow: [172, 52], notice: [118, 88] };
const STRIP_FACE_PX = 92;
const facePx = where => FACE_PX[where][compactHud() ? 1 : 0];

/** Takes the portrait of a slot away. */
export function dropFace(slot) {
  faces.get(slot)?.handle.remove();
  faces.delete(slot);
}

// ---- Names -------------------------------------------------------------------
// The match keeps English labels, which are data; the page says them in its own
// language.

/** What a unit is: 'Warrior', or 'Pioneer' in the form that fits its face. */
export function kindOf(unit) {
  const person = unit.kind === 'human' ? subjectOf(unit) : '';
  return thing(unit.unitType, { side: unit.kind, person: PEOPLE[person] ? person : '' });
}

const nameOfCity = city => cityName(city?.name);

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
  head.textContent = turn > 0 ? t('log.turn', { n: turn }) : t('log.before');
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

// short: what the notice says instead of text; brief: the same, on a phone;
// phone: false when the phone's bars already show it; rank: how much the
// player needs it (pushMessage); always: it floats up in an opponent turn too;
// at: the hex it is about, for a Look button; who: the one who says it.
export function log(text, cls = '', { toast: showToast = !!cls, kind = 'system', side = null, short = null, phone = true, rank = 1, always = false, at = null, who = '', brief = '' } = {}) {
  const entry = chronicle.add({ text, kind, side, turn: state.inMatch || state.matchOver ? state.turn : 0, tone: cls, who });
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
  // With the enemy at the gates nobody comes to tell what can wait: the log has it.
  if (rank < 2 && !['combat', 'system'].includes(entry.kind) && underSiege()) return;
  // Nor with no city left, not even about who fell: there is one thing to do.
  if (rank < 3 && !['beacon', 'system'].includes(entry.kind) && homeless()) return;
  notice(short || (small ? brief || shortToast(text) : text), cls, { kind: entry.kind, side: entry.side, title: text, rank, at, who });
}

export function setLogFilter(filter) {
  logFilter = normalizeFilter(filter);
  if (ui.logFilters) {
    for (const chip of ui.logFilters.querySelectorAll('[data-filter]')) chip.setAttribute('aria-pressed', String(chip.dataset.filter === logFilter));
  }
  renderLog();
}

// ---- Notices -----------------------------------------------------------------
// News comes from somebody with a face, at the bottom left, one at a time; the
// event log of the notebook keeps everything. phone-hud.js decides which goes
// first. On a phone it is a strip at the top, clear of the card and the unit.
const NOTICE_MS = 5200;
const PHONE_NOTICE_MS = 3200;
const LEAVE_MS = 120;
let noticeQueue = [];

function dismissNotice(node) {
  if (!node || node.dataset.gone) return;
  node.dataset.gone = '1';
  clearTimeout(node._timer);
  node.classList.add('sale');
  setTimeout(() => {
    faces.get(node._face)?.handle.remove();
    node.remove();
    showQueuedNotice();
    syncNews();
  }, LEAVE_MS);
}

function syncNews() {
  const on = !!liveNotice();
  if (on === (ui.hud.dataset.news === '1')) return;
  if (on) ui.hud.dataset.news = '1';
  else delete ui.hud.dataset.news;
}

// A new match: nobody has said anything yet.
export function clearNotices() {
  noticeQueue = [];
  for (const node of [...ui.toasts.children]) {
    clearTimeout(node._timer);
    faces.get(node._face)?.handle.remove();
    node.remove();
  }
  syncNews();
}

// What the player calls whoever has that face, while somebody with it is around.
const calledNow = person => state.humans.find(unit => unit.alive && unit.person === person && unit.name)?.name || PEOPLE[person] || calledThing(person) || person;
// A herd or a place shows its own face with its news (retratos.js, herdSubject and placeSubject).
function calledThing(subject) {
  const [what, kind, tale] = String(subject).split('-');
  return what === 'herd' ? capital(t(`herd.${kind}`)) : what === 'place' && tale ? t(`place.${kind}.${tale}`) : '';
}

const liveNotice = () => [...ui.toasts.children].find(node => !node.dataset.gone) || null;

// A city card, and any card on a phone, has the screen: news waits, and the
// event log has it.
const cardHasTheScreen = () => !ui.cityCard.hidden || (compactHud() && (!ui.unitCard.hidden || !ui.placeCard.hidden));

function showQueuedNotice() {
  if (liveNotice() || cardHasTheScreen()) return;
  const next = nextMessage(noticeQueue, performance.now());
  noticeQueue = next.queue;
  if (next.item) mountNotice(next.item);
}

// A card with somebody who says something: { who, name, text, ground, look }.
function noticeNode(tag, { who, name, text, ground = 'calm', mood = ground === 'danger' ? 'chosen' : 'talk', look = '', brief = '' }) {
  const node = el(tag, 'aviso');
  node.dataset.tone = ground;
  const slot = el('span', 'cara');
  slot.setAttribute('aria-hidden', 'true');
  const words = el('span', 'aviso-tx');
  words.append(el('b', '', name), el('span', 'toast-text', text));
  // On a phone, a couple of words by the face.
  if (brief) words.append(el('span', 'aviso-breve', brief));
  node.append(slot, words);
  node._face = slot;
  if (look) {
    const button = el(tag === 'button' ? 'span' : 'button', 'aviso-btn', look);
    if (tag !== 'button') button.type = 'button';
    node.append(button);
    dress(button, { kind: 'button', tone: ground === 'danger' ? 'harm' : 'plain', seed: `${who}${look}` });
    node._look = button;
  }
  dress(node, { kind: 'card', seed: who, hatch: [8, 30] });
  face(slot, { subject: who, mood, px: facePx('notice') });
  return node;
}

function mountNotice(item) {
  const node = noticeNode('div', item);
  node.classList.add('noticia', 'entra');
  if (item.kind) node.dataset.kind = item.kind;
  if (item.side) node.dataset.side = item.side;
  node.title = item.title;
  node.addEventListener('click', event => {
    if (item.go && event.target instanceof Element && event.target.closest('.aviso-btn')) item.go();
    dismissNotice(node);
  });
  ui.toasts.appendChild(node);
  node._item = item;
  item.shownAt = performance.now();
  node._timer = setTimeout(() => dismissNotice(node), (compactHud() ? PHONE_NOTICE_MS : NOTICE_MS) * (item.rank > 1 ? 1.4 : 1));
  syncNews();
  placeMessages();
  return node;
}

// at: the hex the news is about, for a Look button; go: what that button does.
function notice(text, cls = '', { kind = '', side = null, title = text, rank = 1, at = null, go = null, look = '', who = '', ground = '' } = {}) {
  // Nobody speaks over the cover: the event log keeps it.
  if (!ui.toasts || (state.setupOpen && !state.inMatch)) return;
  // The card of the place is telling it.
  if (kind === 'place' && placeOpen()) return;
  const now = performance.now();
  // One at a time: the small print of the page does not wait its turn.
  if (kind === 'system' && rank <= 1 && liveNotice()) return;
  const about = state.humans.find(unit => unit.name && text.startsWith(unit.name))?.person || '';
  const teller = speaker({ kind, side, cls, me: state.person, text, about });
  const person = who || teller.who;
  const item = {
    text: text.split(' | ')[0],
    title, kind, side, rank, at: now,
    who: person,
    name: calledNow(person),
    ground: ground || teller.ground,
    go: go || (at ? () => focusHex(at.q, at.r) : null),
    look: look || (at ? t('look') : ''),
  };
  const old = liveNotice();
  const shown = old?._item || null;
  const next = pushMessage({ item, shown, shownFor: shown ? now - shown.shownAt : 0, queue: noticeQueue });
  noticeQueue = next.queue;
  if (!next.show) return;
  if (cardHasTheScreen()) {
    noticeQueue = [item, ...noticeQueue].slice(0, 3);
    return;
  }
  if (old) {
    old.dataset.gone = '1';
    clearTimeout(old._timer);
    faces.get(old._face)?.handle.remove();
    old.remove();
  }
  mountNotice(item);
}

// The result banner keeps its full-area dim. Once a match is over it is the
// end screen (M9): the outcome, why, the final score and a timeline from
// the proof snapshots; otherwise (a failed map) just the message plate.
export function showBanner(text, winner = null) {
  ui.resultPlate.textContent = text;
  const full = state.matchOver && !!state.victory;
  ui.endCard.dataset.mode = full ? 'full' : 'plain';
  // A match ended from the menu names the side ahead, but nobody won.
  const won = full && state.victory.reason === 'ended' ? 'none' : winner || 'none';
  ui.endCard.dataset.winner = won;
  ui.endCard.dataset.reason = full ? state.victory.reason : '';
  if (full) {
    renderEndCard();
    ui.resultPlate.textContent = resultText();
  }
  // The machine's win comes on its own metal; anything else, on paper.
  dress(ui.endSheet, won === 'bot' ? { kind: 'plate', notch: 0.12 } : { kind: 'card', tone: won === 'human' ? 'chosen' : 'calm', seed: 'end', hatch: [14, 60] });
  // The notebook would lie over it.
  if (full && menuOpen()) setDrawerOpen(false);
  ui.endCard.hidden = false;
  ui.resultBanner.classList.add('show');
  endCardOpen = true;
  // The face waits for the board to be free: it is decoration.
  face(ui.endFace, full
    ? { subject: won === 'bot' ? rivalId(state.selectedAI) : me(), mood: won === 'human' ? 'cheer' : won === 'bot' ? 'chosen' : 'calm', px: won === 'bot' ? (compactHud() ? 92 : 150) : compactHud() ? 120 : 190 }
    : { subject: null, px: 0 });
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
// three things that happened since the player's last turn. Both live in the
// notebook, on every screen: the most urgent line of the briefing is also told
// over the board by somebody with a face. The end screen names the winner, the
// reason and the turn, with a timeline drawn from the proof snapshots.
// victory.js and briefing.js decide; this section draws.

let uxState = createUxState();
export let goalsExpanded = false;
// This many lines of the briefing are new, and the turn shows a mark until the
// player opens the notebook.
let briefingNew = 0;
// Events of the round in progress (End turn to the next player turn).
let briefingRound = null;
export let endCardOpen = false;
let goalsSignature = '';
let goalsDetailSignature = '';
let briefingSignature = '';
let pingTimer = null;
let pingHideTimer = null;

// Who won, for the headline of a result (victory.js outcomeHeadline).
export function winLabels() {
  return state.matchMode === 'llm-vs-llm'
    ? { human: t('end.head.side', { who: sideLabel('human') }), bot: t('end.head.side', { who: sideLabel('bot') }) }
    : { human: t('end.head.human'), bot: t('end.head.bot') };
}

// 'Humans win by Science', in the language of now, from the result itself.
function headline({ winner, reason }) {
  const how = t(`goal.${reason}`);
  if (winner) return t('end.head.by', { win: winLabels()[winner], how });
  return reason === 'conquest' ? t('end.head.draw') : t('end.head.draw.by', { how });
}

/** How the last match ended, in the language of now: who won and how, or who was ahead when it was cut short. */
export function resultText() {
  const { victory } = state;
  if (!victory) return state.outcome;
  if (isWorld(state)) return t('end.world');
  if (victory.reason !== 'ended') return headline(victory);
  if (!victory.ahead) return t('end.level');
  return state.matchMode === 'human-vs-llm' ? t(`end.ahead.${victory.ahead}`) : t('end.ahead', { who: sideLabel(victory.ahead) });
}

export function matchTurnLimit() {
  return isWorld(state) ? null : state.turnLimit || turnLimitFor(state.mapSize);
}

/** Who the player is: the face of the cover, of the news and of the end. */
export function me() {
  return PEOPLE[state.person] ? state.person : 'alba';
}

// The turn the HUD shows: the last one played once the limit has passed.
function shownTurn() {
  const limit = matchTurnLimit();
  return limit ? Math.min(state.turn, limit) : state.turn;
}

// Phones, upright or held sideways: smaller pieces, the card under the unit
// and the news on top.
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

// ---- The turn bar ----
function renderTurnBlock() {
  const open = menuOpen();
  const limit = matchTurnLimit();
  const playing = state.inMatch || state.matchOver;
  const turn = playing ? String(shownTurn()) : '0';
  if (ui.hudTurn.textContent !== turn) ui.hudTurn.textContent = turn;
  ui.btnTogglePanel.toggleAttribute('data-final', !!(state.inMatch && limit && turnsLeft(state.turn, limit) <= 5));
  const mark = !open && state.inMatch ? briefingNew : 0;
  if (mark) ui.btnTogglePanel.dataset.new = String(mark);
  else delete ui.btnTogglePanel.dataset.new;
  const book = open ? t('bar.close') : mark ? t('bar.open.new', { n: mark }) : t('bar.open');
  const says = t(limit ? 'bar.says.of' : 'bar.says', { turn, limit, book });
  if (ui.btnTogglePanel.getAttribute('aria-label') !== says) {
    ui.btnTogglePanel.setAttribute('aria-label', says);
    ui.btnTogglePanel.title = says;
  }
}

const RES_ICON = { food: 'food', prod: 'craft', sci: 'learning', people: 'people' };

function renderBar() {
  const playing = state.inMatch || state.matchOver;
  document.body.dataset.stage = !state.inMatch && state.setupOpen ? 'cover' : playing ? 'match' : 'map';
  ui.hudStatus.hidden = false;
  renderTurnBlock();
  const side = fogViewer() === 'bot' ? 'bot' : 'human';
  const own = citiesOf(side);
  const research = state.research?.[side];
  const items = barResources({
    yields: own.map(city => cityEconomy(city, state.mapByKey, own.length).totalYields),
    science: scienceIncome(side) * FAST_SCIENCE,
    store: own.reduce((sum, city) => sum + (city.food || 0), 0),
    study: research?.current ? research.progress : null,
    people: own.reduce((sum, city) => sum + city.pop, 0),
  });
  if (isWorld(state)) items.at(-1).says += `. ${roomText(side)}`;
  const signature = JSON.stringify(items);
  if (ui.barRes.dataset.sig === signature) return;
  ui.barRes.dataset.sig = signature;
  ui.barRes.replaceChildren(...items.map(item => {
    const node = el('span', `dato dato-${item.id}`);
    node.title = item.says;
    const sign = icon(RES_ICON[item.id], item.id === 'people' ? 28 : 26);
    node.append(sign, el('span', 'sr', item.says));
    const figure = el('span', 'num', String(item.value));
    figure.setAttribute('aria-hidden', 'true');
    node.append(figure);
    if (item.gain != null) {
      const gain = el('span', 'mas', `+${item.gain}`);
      gain.setAttribute('aria-hidden', 'true');
      node.append(gain);
    }
    return node;
  }));
  // What comes in each day goes first on a narrow bar, before it reaches the rival.
  ui.hudStatus.classList.remove('justa');
  if (compactHud() && !ui.rivalPlate.hidden) {
    const theirs = ui.rivalPlate.getBoundingClientRect();
    if (theirs.width && ui.hudStatus.getBoundingClientRect().right > theirs.left - 6) ui.hudStatus.classList.add('justa');
  }
}

export function initPhoneLayout() {
  sayPage();
  dressAll();
  watchSkin();
  for (const node of document.querySelectorAll('[data-ico]')) node.replaceChildren(icon(node.dataset.ico, Number(node.dataset.size || 24)));
  const root = document.documentElement.style;
  for (const [id, name] of [['food', 'food'], ['prod', 'craft'], ['sci', 'learning']]) root.setProperty(`--ico-${id}`, iconImage(name, INKS.ink, INKS.paper));
  dress(ui.unitSheet, { kind: 'card', tone: 'chosen', seed: 'unit', hatch: [14, 60] });
  dress(ui.citySheet, { kind: 'card', tone: 'calm', seed: 'city', hatch: [12, 44] });
  dress(ui.panelDrawer, { kind: 'card', tone: 'calm', seed: 'notebook', bleed: 'left bottom', hatch: [8, 26], side: [4, 13] });
  dress(ui.btnTurn, { kind: 'sun', left: 0, total: 7, radius: 92 });
  initCover();
  initPause();
  initMaps();
  initPlaceCard();
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, soundOfPress);
  // Holding the button does in one go what two taps do (input.js confirmTap).
  ui.btnEnd.addEventListener('held', () => {
    ui.btnEnd.click();
    ui.btnEnd.click();
  });
  ui.rivalPlate.addEventListener('click', onRivalPlate);
  ui.worldLook.addEventListener('click', lookAtIdea);
  ui.feedGroup.addEventListener('toggle', () => onFeedToggle());
  ui.cityCard.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('[data-more]')) turnCityPage();
  });
  ui.unitCardActions.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('[data-more]')) turnOrdersPage();
  });
  const again = () => {
    dockSignature = '';
    unitCardSignature = '';
    cityCardSignature = '';
    feedSignature = '';
    researchSignature = '';
    briefingSignature = '';
    goalsSignature = '';
    goalsDetailSignature = '';
    planSignature = '';
    hudBoxes = null;
    drawCover({ again: true });
    syncUi();
  };
  onLanguage(() => {
    // What was said already is said again (textos.js howSaid).
    chronicle.sayAgain();
    for (const item of state.briefing || []) if (item.say) item.text = sayAgain(item.say) || item.text;
    for (const group of [...aiFeed.human, ...aiFeed.bot]) {
      for (const row of group.rows) for (const [part, how] of Object.entries(row.say)) if (how) row[part] = sayAgain(how) || row[part];
    }
    clearNotices();
    ui.barRes.dataset.sig = '';
    ui.unitCardSteps.dataset.sig = '';
    placesSignature = '';
    updateZoomLabel();
    renderLog();
    again();
  });
  // The names are set to fit with the letters of the page, not with the ones
  // that stand in for them.
  document.fonts?.ready.then(again);
  try {
    window.matchMedia(PHONE_QUERY).addEventListener('change', again);
  } catch { /* no media query events: the layout of the first view stays */ }
  window.addEventListener('resize', () => {
    hudBoxes = null;
    drawCover();
  });
}

// The notebook opened or closed: reading it clears the mark.
export function onDrawerToggle(open) {
  document.body.toggleAttribute('data-notebook', open);
  hudBoxes = null;
  if (open) {
    briefingNew = 0;
    emitGameEvent('touch.sheet');
  } else ui.drawerSheet.scrollTop = 0;
  syncUi();
}

// Without a city everything reads zero: the board says why, and who can mend it.
// On the first days nobody has one yet.
const FIRST_DAYS = 8;

const underSiege = () => (state.inMatch && state.matchMode === 'human-vs-llm' ? citiesOf('human').find(city => besiegedNow(city, state.turn)) : null) || null;

// A city with the enemy at its gates: how long it holds, and the way to it.
function besieged() {
  const city = underSiege();
  if (!city) return null;
  const words = { city: cityName(city.name), left: siegeLeft(city, state.turn), max: siegeMax(city) };
  return { side: 'human', about: 'siege', text: t('alert.siege', words), full: t('alert.siege.says', words) };
}

function homeless() {
  if (!state.inMatch || state.matchMode !== 'human-vs-llm' || state.turn <= FIRST_DAYS || citiesOf('human').length) return null;
  const founder = pioneerWaiting();
  return { side: 'human', about: 'homeless', text: t(founder ? 'alert.homeless' : 'alert.lost'), full: t(founder ? 'alert.homeless.says' : 'alert.lost.says', { who: founder ? nameOf(founder) || capital(thing(founder.unitType, { side: 'human', a: true })) : '' }) };
}

// A win under way stays on the board as a small button until it is over: it
// opens the notebook on the ways to win.
function renderBoardAlert() {
  const sides = ['bot', 'human'].map(side => ({
    side,
    name: sideLabel(side),
    streak: state.dominion[side],
    hold: DOMINION_HOLD_TURNS,
    beacon: state.beacons?.[side]?.turnsLeft ?? null,
  }));
  const alert = homeless() || besieged() || (state.inMatch && !isWorld(state) ? winAlert(sides) : null);
  ui.boardAlert.hidden = !alert;
  if (!alert) return;
  dress(ui.boardAlert, alert.side === 'bot' ? { kind: 'plate', notch: 0.16 } : { kind: 'card', tone: alert.about ? 'danger' : 'chosen', seed: 'alert', hatch: [3, 8] });
  const text = `${alert.text}${alert.more ? ` +${alert.more}` : ''}`;
  if (ui.boardAlert.title === alert.full && ui.boardAlert.textContent === text) return;
  ui.boardAlert.dataset.side = alert.side;
  ui.boardAlert.dataset.about = alert.about || 'wins';
  ui.boardAlert.title = alert.full;
  ui.boardAlert.setAttribute('aria-label', alert.about ? alert.full : t('alert.open', { what: alert.full }));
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
  return listText(VICTORY_IDS.filter(id => victories[id]).map(id => t(`goal.${id}`)), { or: true });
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
    if (left != null) return left > 0 ? t('goal.beacon', { n: left }) : t('goal.beacon.done');
    return eraWord(cell.era[side]);
  }
  return cell.text[side];
}

function goalSentence(cell) {
  const val = side => (cell.values[side] == null ? t('goal.hidden') : goalLongText(cell, side));
  const vars = { off: cell.on ? '' : t('goal.off'), a: sideLabel('human'), b: sideLabel('bot'), va: val('human'), vb: val('bot') };
  switch (cell.id) {
    case 'conquest':
      return t('goal.conquest.says', vars);
    case 'dominion':
      return t('goal.dominion.says', { ...vars, target: cell.target, hold: cell.hold, sa: cell.streak.human, sb: cell.streak.bot });
    case 'science':
      return t('goal.science.says', { ...vars, n: BEACON_TURNS });
    default: {
      const when = cell.left == null ? '' : cell.left <= 1 ? t('goal.last') : t('goal.left', { n: cell.left });
      return t('goal.score.says', { ...vars, limit: cell.turnLimit, when });
    }
  }
}

function renderGoals() {
  const show = (state.inMatch || state.matchOver) && !isWorld(state) && state.mapCells.length > 0 && menuOpen();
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
        node.querySelector('.goal-sub').textContent = cell.turnLimit ? t('goal.to', { n: cell.turnLimit }) : '';
        node.toggleAttribute('data-final', cell.left != null && cell.left <= 5 && state.inMatch);
      }
      node.title = `${t(`goal.${cell.id}`)}: ${goalSentence(cell)}`;
    }
  }
  for (const side of ['human', 'bot']) ui.goalsStrip.querySelector(`.goal-who .${side}`).textContent = sideLabel(side);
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
        row.append(el('strong', '', t(`goal.${cell.id}`)), document.createTextNode(` ${goalSentence(cell)}`));
        return row;
      }));
    }
  } else {
    goalsDetailSignature = '';
  }
}

// ---- A world: an idea and what got done (metas.js) ----

let worldSignature = '';

function renderWorldPage() {
  const world = isWorld(state) && (state.inMatch || state.matchOver);
  ui.logGoals.hidden = !world;
  const show = world && menuOpen();
  ui.worldPage.hidden = !show;
  if (!show) {
    worldSignature = '';
    face(ui.worldFace, { subject: null, px: 0 });
    return;
  }
  const goal = worldGoal(state);
  // Whoever had an idea goes on with it while somebody else asks for a favour.
  const also = goal?.favour ? worldIdea(state) : null;
  const record = worldRecord(state);
  const signature = JSON.stringify([goal, also, record, language()]);
  if (signature === worldSignature) return;
  worldSignature = signature;
  face(ui.worldFace, { subject: goal?.who || me(), mood: goal ? 'talk' : 'calm', px: 104 });
  ui.worldWho.textContent = goal ? t(goal.favour ? 'favour.now' : 'aim.now', { who: calledNow(goal.who) }) : t('aim.now.none');
  ui.worldSays.textContent = goal ? aimText(goal, 'ask') : '';
  // A favour is told with its own words, and then plainly.
  const favour = goal?.favour ? favourNow(state) : null;
  const carrier = favour?.unitId != null ? getUnitById(favour.unitId) : null;
  const plain = favour ? t(`favour.do.${favour.do}`, { who: carrier ? nameOf(carrier) || capital(thing(carrier.unitType, { side: carrier.kind })) : '' }) : '';
  ui.worldPlain.textContent = plain;
  ui.worldPlain.hidden = !plain;
  const how = goal ? aimHow(goal) : '';
  ui.worldHow.textContent = how;
  ui.worldHow.hidden = !how;
  ui.worldNote.hidden = !goal;
  ui.worldNote.textContent = also ? t('aim.also', { who: calledNow(also.who), what: aimText(also, 'ask') }) : t(goal?.favour ? 'favour.now.why' : 'aim.now.why');
  ui.worldLook.hidden = goal?.q == null;
  const lines = record.length
    ? [...record].reverse().map(entry => t('aim.record.line', { turn: entry.turn, what: aimText(entry) }))
    : [t('aim.record.none')];
  ui.worldRecord.replaceChildren(...lines.map(line => el('li', '', line)));
}

function lookAtIdea() {
  const goal = worldGoal(state);
  if (goal?.q == null) return;
  if (compactHud()) setDrawerOpen(false);
  focusHex(goal.q, goal.r);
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
    out.push({ key: id, what, q, r, near: near && dist <= 6 ? nameOfCity(near) : '', dist });
  };
  // A neighbour at peace comes and goes: nobody reports each one of them.
  for (const unit of atPeace(state, 'bot') ? [] : state.bots) if (unit.alive) add(`unit:${unit.id}`, t(isWorld(state) ? 'brief.sighted.neighbour' : 'brief.sighted.rival', { what: kindOf(unit) }), unit.q, unit.r);
  for (const unit of state.barbarians || []) if (unit.alive) add(`raider:${unit.id}`, thing('raider'), unit.q, unit.r);
  for (const camp of state.camps || []) add(`camp:${camp.id}`, thing('camp'), camp.q, camp.r);
  for (const city of citiesOf('bot')) add(`city:${city.id}`, t(isWorld(state) ? 'brief.sighted.neighbour.city' : 'brief.sighted.city', { city: nameOfCity(city) }), city.q, city.r);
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
  // What the player calls that place comes before a city further off.
  const own = placeName(state, q, r);
  if (own && own.dist < dist) return own.text;
  return best && dist <= 6 ? nameOfCity(best) : '';
}

export function beginBriefingRound() {
  briefingRound = state.matchMode === 'human-vs-llm' ? { events: [], before: foesInView() } : null;
}

export function noteBriefing(event) {
  if (briefingRound) briefingRound.events.push(event);
}

export function setBriefing(items) {
  for (const item of items) item.say ??= howSaid(item.text);
  state.briefing = items;
  briefingNew = menuOpen() ? 0 : items.length;
  briefingSignature = '';
}

// Folds the goals details away (End turn); round: also drops the briefing
// round being collected.
export function foldGoalsAndBriefing({ round = false } = {}) {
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
  const items = buildBriefing([...round.events, ...sighted]);
  setBriefing(items);
  // The most urgent line is told over the board, unless news of the rival's
  // turn is still up.
  if (liveNotice() || noticeQueue.length) return;
  // With no city left it is always the same: who can found another one, and the way.
  const founder = homeless() && pioneerWaiting();
  if (founder) {
    notice(t('news.homeless', { who: nameOf(founder) || capital(thing(founder.unitType, { side: 'human', a: true })) }), '', { kind: 'besieged', who: 'bruno', ground: 'danger', rank: 3, at: { q: founder.q, r: founder.r } });
    return;
  }
  const [first] = items;
  if (!first) return;
  const danger = newsGround(first.kind) === 'danger' || first.kind === 'besieged';
  notice(first.text, '', {
    kind: first.kind,
    who: first.who || (danger || first.kind === 'sighted' ? 'bruno' : ['grew', 'built'].includes(first.kind) ? 'ines' : me()),
    ground: danger ? 'danger' : 'calm',
    look: first.focus ? t('look') : '',
    go: first.focus ? () => focusBriefingItem(0) : null,
  });
}

// Turn 1: where to start, and how the match is won.
export function introBriefing() {
  const events = [];
  const settler = pioneerWaiting();
  const capital = citiesOf('human')[0];
  if (settler) events.push({ kind: 'intro', text: firstTaskFor(settler).text, focus: 'unit', id: settler.id, q: settler.q, r: settler.r });
  if (capital) events.push({ kind: 'intro', text: t('brief.intro.city', { city: nameOfCity(capital) }), focus: 'city', id: capital.id, q: capital.q, r: capital.r });
  if (isWorld(state)) return buildBriefing(events);
  const ways = victoryListText();
  events.push({
    kind: 'intro',
    text: t(ways ? 'brief.intro.win' : 'brief.intro.score', { ways, limit: matchTurnLimit() }),
    focus: 'goals',
  });
  return buildBriefing(events);
}

// On a phone whoever waits is only a face, so the first task of a match is also
// said in words, once.
export function tellFirstTask() {
  const [first] = state.briefing || [];
  const unit = first?.focus === 'unit' ? getUnitById(first.id) : null;
  if (!unit || !compactHud()) return;
  notice(first.text, '', { kind: 'city', who: subjectOf(unit), ground: 'calm', rank: 2, look: t('look'), go: () => focusBriefingItem(0) });
}

// ---- The first thing to do ----
// Until there is a second city: found it here, or walk to the nearest land
// where it can be. That land is marked on the board while it is the task.

function pioneerWaiting() {
  if (state.matchMode !== 'human-vs-llm' || citiesOf('human').length > 1) return null;
  return state.humans.find(unit => unit.alive && unit.unitType === 'settler') || null;
}

let siteMemo = { key: '', site: null };

function siteFor(unit) {
  const memo = `${state.seed}/${state.turn}/${unit.id}/${unit.q},${unit.r}/${movesLeftOf(unit)}/${state.fog?.human?.seen.size}/${state.cities.length}`;
  if (siteMemo.key !== memo) siteMemo = { key: memo, site: settleSite(unit) };
  return siteMemo.site;
}

function firstTaskFor(unit) {
  const here = !foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, 'human');
  const site = here ? null : siteFor(unit);
  return { here, site, ...firstTask({ here, steps: site ? hexDistance(unit.q, unit.r, site.q, site.r) : null }) };
}

const BRIEF_GO = new Set(['hex', 'research', 'city', 'unit', 'goals']);

function renderBriefing() {
  const items = state.briefing || [];
  // The lines stay in the notebook for the whole turn.
  const show = menuOpen() && items.length > 0 && state.inMatch && state.matchMode === 'human-vs-llm';
  ui.briefing.hidden = !show;
  if (!show) {
    briefingSignature = '';
    return;
  }
  const signature = JSON.stringify([state.turn, items]);
  if (signature === briefingSignature) return;
  briefingSignature = signature;
  ui.briefingTitle.textContent = state.turn <= 1 ? t('brief.first') : t('brief.since', { n: state.turn });
  ui.briefingList.replaceChildren(...items.map((item, index) => {
    const li = el('li');
    const button = el('button', 'brief-item');
    button.type = 'button';
    button.dataset.brief = String(index);
    button.dataset.kind = item.kind === 'intro' ? `intro-${item.focus || 'info'}` : item.kind;
    button.title = BRIEF_GO.has(item.focus) ? t(`brief.go.${item.focus}`) : item.text;
    button.append(el('span', 'brief-text', item.text));
    dress(button, { kind: 'button', smooth: true, seed: `brief ${index}` });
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

export function focusHex(q, r) {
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
  const { winner } = victory;
  const loser = winner === 'human' ? 'bot' : 'human';
  const who = winner ? sideLabel(winner) : '';
  switch (victory.reason) {
    case 'conquest':
      if (!winner) return t('end.why.conquest.draw');
      return state.matchMode === 'human-vs-llm' ? t(`end.why.conquest.${winner}`) : t('end.why.conquest.side', { who: sideLabel(loser) });
    case 'science':
      return winner ? t('end.why.science', { who, n: BEACON_TURNS }) : t('end.why.science.draw');
    case 'dominion':
      return t('end.why.dominion', { who, pct: Math.round(DOMINION_SHARE * 100), n: DOMINION_HOLD_TURNS });
    case 'score': {
      const scores = state.score || scoreBoard(state);
      const n = victory.turn;
      if (!winner) return t('end.why.score.draw', { n, a: scores.human.total, b: scores.bot.total });
      const a = scores[winner].total;
      const b = scores[loser].total;
      return a !== b ? t('end.why.score', { n, who: inLine(who), a, b }) : t('end.why.score.tie', { n, a });
    }
    case 'ended':
      return t(isWorld(state) ? 'end.world.why' : 'end.why.ended');
    default:
      return '';
  }
}

function endKickerText(victory) {
  const n = victory.turn;
  if (victory.reason === 'ended') return t('end.ended', { n });
  if (state.matchMode !== 'human-vs-llm') return victory.winner ? t('end.won', { who: sideLabel(victory.winner), n }) : t('end.draw', { n });
  return uxState.outcome ? t(`end.${uxState.outcome.result}`, { n: uxState.outcome.turn }) : '';
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

const markText = mark => t(`end.mark.${mark.kind}`, { who: sideLabel(mark.side), era: eraWord(mark.era) });

function renderTimeline() {
  const time = timelineFrom(state.proofs);
  const W = 250;
  const H = 118;
  const pad = { l: 26, r: 10, t: 12, b: 20 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const first = time.points[0]?.turn ?? 1;
  const last = time.points.at(-1)?.turn ?? first;
  const span = Math.max(1, last - first);
  const x = turn => pad.l + ((turn - first) / span) * plotW;
  const y = value => pad.t + plotH - (value / time.top) * plotH;
  const children = [];
  for (const f of [0, 0.5, 1]) {
    children.push(svg('line', { x1: pad.l, x2: W - pad.r, y1: pad.t + plotH * f, y2: pad.t + plotH * f, class: 'tl-grid' }));
  }
  const label = (text, attrs) => {
    const node = svg('text', attrs);
    node.textContent = text;
    return node;
  };
  children.push(label(String(time.top), { x: pad.l - 5, y: pad.t + 4, class: 'tl-axis', 'text-anchor': 'end' }));
  children.push(label('0', { x: pad.l - 5, y: pad.t + plotH + 3, class: 'tl-axis', 'text-anchor': 'end' }));
  children.push(label(t('log.turn', { n: first }), { x: pad.l, y: H - 5, class: 'tl-axis', 'text-anchor': 'start' }));
  // The last snapshot is taken as the final turn closes: name that turn.
  const lastTurn = state.victory ? Math.min(last, state.victory.turn) : last;
  children.push(label(t('log.turn', { n: lastTurn }), { x: W - pad.r, y: H - 5, class: 'tl-axis', 'text-anchor': 'end' }));
  if (time.points.length >= 2) {
    for (const side of ['bot', 'human']) {
      const pts = time.points.map(p => `${x(p.turn).toFixed(1)},${y(p[side]).toFixed(1)}`);
      children.push(svg('polyline', { points: pts.join(' '), class: `tl-line ${side}`, pathLength: 100 }));
    }
  }
  for (const mark of time.marks) {
    const point = time.points.find(p => p.turn === mark.turn);
    if (!point) continue;
    const dot = svg('circle', { cx: x(mark.turn).toFixed(1), cy: y(point[mark.side]).toFixed(1), r: mark.kind === 'beacon' ? 4.5 : 3.5, class: `tl-mark ${mark.side} ${mark.kind}` });
    const title = svg('title');
    title.textContent = t('end.mark', { n: mark.turn, what: markText(mark) });
    dot.appendChild(title);
    children.push(dot);
  }
  if (time.points.length) {
    const end = time.points.at(-1);
    for (const side of ['human', 'bot']) children.push(svg('circle', { cx: x(end.turn).toFixed(1), cy: y(end[side]).toFixed(1), r: 3, class: `tl-end ${side}` }));
  }
  ui.endTimeline.replaceChildren(...children);
  // One snapshot draws no line: the figure waits for a second turn.
  ui.endTimeline.closest('figure').hidden = time.points.length < 2;
  // Room for four: a Beacon and a lost city say more than an era.
  const weight = { beacon: 0, lost: 1, era: 2 };
  const told = [...time.marks].sort((a, b) => weight[a.kind] - weight[b.kind] || a.turn - b.turn).slice(0, 4).sort((a, b) => a.turn - b.turn);
  ui.endMarks.replaceChildren(...told.map(mark => {
    const chip = el('span', `tl-chip ${mark.side} ${mark.kind}`, t('end.mark', { n: mark.turn, what: markText(mark) }));
    return chip;
  }));
  ui.endMarks.hidden = time.marks.length === 0;
}

function renderEndCard() {
  const victory = state.victory;
  if (!victory) return;
  ui.endKicker.textContent = endKickerText(victory);
  ui.endReason.textContent = endReasonText(victory);
  const scores = state.score || scoreBoard(state);
  const head = el('tr');
  head.appendChild(el('th'));
  for (const id of ['cities', 'pop', 'techs', 'beacon', 'score']) head.appendChild(el('th', ['pop', 'techs', 'beacon'].includes(id) ? 'opt' : '', t(`end.col.${id}`)));
  const thead = el('thead');
  thead.appendChild(head);
  const tbody = el('tbody');
  for (const side of hasRival(state) ? ['human', 'bot'] : ['human']) {
    const s = scores[side];
    const row = el('tr', side);
    if (victory.winner === side && victory.reason !== 'ended') row.classList.add('won');
    const name = el('th', 'side-name', sideLabel(side));
    // Who played it, in words: the built-in AI or a model.
    if (side === 'bot' || state.matchMode !== 'human-vs-llm') name.append(el('small', '', aiName({ side, style: true })));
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
    log(t('news.proofs.none'), 'warn');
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
  log(t('news.proofs.out', { n: state.proofs.length }), 'ok');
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
    if (turns != null) items.push({ label: thing(head.id), turns: Math.max(1, turns) });
  }
  const research = state.research.human;
  if (research.current) {
    const tech = findTech(research.current);
    const turns = turnsToResearch(research.current, research.progress, scienceIncome('human') * FAST_SCIENCE);
    if (tech && turns != null) items.push({ label: techName(tech.id), turns: Math.max(1, turns) });
  }
  return items;
}

export function syncUi() {
  ui.btnProof.disabled = !state.inMatch;
  ui.btnEnd.disabled = !state.inMatch || roundInFlight;
  ui.btnStart.disabled = state.inMatch || roundInFlight || startInFlight;
  ui.btnOpenSetup.disabled = state.inMatch;

  renderHud();
  renderFeed();
  renderBudgetPanel();
  renderGoals();
  renderWorldPage();
  renderMapPage();
  renderBriefing();
  renderResearchPanel();
  renderPause();
  hudBoxes = null;
  // Place a card that just opened now, not on the next frame: a slow GPU
  // frame would otherwise leave it invisible for a moment.
  positionCards();
  ui.llmHumanSelect.disabled = state.matchMode !== 'llm-vs-llm' || state.inMatch;
  ui.modeSelect.disabled = state.inMatch;
  ui.mapSizeSelect.disabled = state.inMatch;
  ui.seedInput.disabled = state.inMatch;
  ui.seedInput.placeholder = state.seed == null ? t('room.seed.any') : t('room.seed.now', { n: state.seed });
  ui.fogViewSelect.disabled = state.matchMode !== 'llm-vs-llm';
  ui.aiSelect.disabled = state.inMatch;
  ui.difficultySelect.disabled = state.inMatch;
  ui.aiProviderSelect.disabled = state.inMatch;
  ui.aiEndpointInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic' || state.aiOpponent.provider === 'mcp';
  ui.aiModelInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic';
  ui.btnTestAiProvider.disabled = state.inMatch;

  // No reset while a round or a start is running (the click guard stays).
  ui.btnReset.disabled = roundInFlight || startInFlight || state.inMatch;
  updateViewControls();
  invalidate();
}

// ---- In-map controls -----------------------------------------------------
// Everything the player does in a match happens over the map: a card tied to
// the selected unit with its orders, a card tied to a selected city with its
// production, the sun in the corner that ends the turn, and the turn bar on
// top. context-actions.js decides what each one offers; this section draws it.
// Cards rebuild their buttons only when what they show changes, so hover
// and focus survive the frequent syncUi calls.

export function el(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// A name that does not fit its place is set narrower, like a poster would.
const NARROWEST = 0.72;
export function fitWords(node, air = 0) {
  node.style.setProperty('--narrow', '1');
  node.style.fontSize = '';
  node.style.marginRight = '';
  const room = node.parentElement.clientWidth - (parseFloat(getComputedStyle(node.parentElement).paddingRight) || 0) * 2 - air;
  let wide = node.scrollWidth;
  if (wide <= room || room <= 0) return;
  // The names people make up can be longer than any narrow letter: smaller then.
  if (room / wide < NARROWEST) {
    node.style.fontSize = `${(parseFloat(getComputedStyle(node).fontSize) * room / wide / NARROWEST).toFixed(1)}px`;
    wide = node.scrollWidth;
  }
  const narrow = Math.min(1, Math.max(NARROWEST, room / wide));
  node.style.setProperty('--narrow', narrow.toFixed(3));
  // What comes after it on the line stays next to it.
  if (node.classList.contains('card-title')) node.style.marginRight = `${(wide * (narrow - 1)).toFixed(1)}px`;
}

// The entrance of a piece: 180 ms, and it straightens as it lands. It sounds
// like what it is made of.
export function enter(node) {
  node.classList.remove('entra');
  void node.offsetWidth;
  node.classList.add('entra');
  emitGameEvent('touch.sheet', { machine: node.dataset.skinned === 'plate' || node.classList.contains('ajena') });
}

// Wood or relay, as the button goes down, by the pointer or by a key.
const PRESSED = new Set(['button', 'switch', 'sun', 'block']);
function soundOfPress(event) {
  if (event.type === 'pointerdown' ? event.button : event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
  const node = event.target instanceof Element ? event.target.closest('[data-skinned], .rival-btn, .rival') : null;
  if (!node || node.disabled || node.getAttribute('aria-disabled') === 'true') return;
  const machine = node.matches('.rival-btn, .rival, [data-skinned="switch"]');
  if (machine || PRESSED.has(node.dataset.skinned)) emitGameEvent('touch.press', { machine });
}

function renderHud() {
  // Whatever changed, the path preview was about the board before it.
  hidePathTip();
  renderBar();
  renderBoardAlert();
  renderStatus();
  renderUnitCard();
  renderCityCard();
  renderPlaceCard();
  renderWords();
  renderRival();
  // After the cards: whoever speaks at the bottom gives way to them.
  renderTurnDock();
  renderCover();
}

function hudPhase() {
  if (state.inMatch) {
    if (state.matchMode === 'llm-vs-llm') return 'simulation';
    return state.phase === 'player' && !roundInFlight ? 'player' : 'bot';
  }
  return state.matchOver ? 'finished' : 'setup';
}

// A world has room for so many people, and no more.
const roomText = side => {
  const { people, cap } = crowdOf(state, side);
  return t('crowd.says', { people, cap });
};

// How things stand, in the notebook. A side the viewer plays (or every side
// with the fog off) shows cities, units, land and era; the other side shows
// only what is in sight. Dominion streaks and Beacon countdowns are public.
function renderStatus() {
  const phase = hudPhase();
  const world = isWorld(state) && phase === 'bot';
  const said = t(world ? (hasRival(state) ? 'phase.neighbour' : 'phase.night') : `phase.${phase}`);
  if (ui.hudPhase.textContent !== said) ui.hudPhase.textContent = said;
  ui.hudPhase.dataset.phase = phase;
  ui.hud.dataset.phase = phase;
  const shares = borderShares();
  const viewer = fogViewer();
  ui.hudBot.hidden = !hasRival(state);
  for (const side of ['human', 'bot']) {
    const node = side === 'human' ? ui.hudHuman : ui.hudBot;
    // One name per side everywhere (AI A / Opponent AI when spectating).
    const name = sideLabel(side);
    const intel = sideIntel(side, viewer);
    // In a world there is no win to count down to.
    const streak = isWorld(state) ? 0 : state.dominion[side];
    const beacon = isWorld(state) ? null : state.beacons?.[side];
    const warnings = [];
    if (streak) warnings.push(t('status.dominion', { n: streak, hold: DOMINION_HOLD_TURNS }));
    if (beacon) {
      // turnsLeft counts down to a Science win; 0 means it already won.
      const n = beacon.turnsLeft;
      warnings.push(n > 0 ? t('status.beacon', { n }) : t('status.beacon.done'));
    }
    const tail = warnings.length ? ` (${warnings.join(', ')})` : '';
    const cities = t('status.cities', { n: intel.cities });
    const units = t('status.units', { n: intel.units });
    const text = t(intel.full ? 'status.full' : intel.cities || intel.units ? 'status.sight' : 'status.none', {
      who: name, cities, units, land: Math.round(shares[side] * 100), era: eraWord(ERAS[eraIndex(state.research[side].researched)].id), tail,
    }) + (intel.full && isWorld(state) && state.inMatch ? `. ${roomText(side)}.` : '');
    if (node.textContent !== text) node.textContent = text;
  }
  // The disclosed difficulty handicap (M7); nothing on normal.
  const text = handicapText();
  const show = !!text && hasRival(state) && (state.inMatch || state.matchOver || state.setupOpen);
  ui.hudHandicap.hidden = !show;
  if (show && ui.hudHandicap.textContent !== text) {
    ui.hudHandicap.textContent = text;
    ui.hudHandicap.dataset.dir = (DIFFICULTY_HANDICAP[state.selectedDifficulty] ?? 1) > 1 ? 'up' : 'down';
    ui.hudHandicap.title = t('handicap.why', { level: t(`level.${state.selectedDifficulty}`), what: text });
  }
}

// ---- The rival: its plate, its decisions, the budget (M7) -------------------
// The plate over the board has the rival's face, its name and what is known
// of it; in its turn it grows, lights a cell for each decision and says what
// it was seen doing. Every AI decision also lands in the notebook, in a list
// per side: the tag ([LLM] the provider's own pick, [auto] the heuristic
// standing in, [heuristic] when it is the chosen provider), the subject, the
// action and the stated reason. In Human vs LLM unit orders out of the
// player's sight are counted, not shown; in LLM vs LLM each side has its tab.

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

// The city the player knows nearest to a hex, and whether the hex is that city.
function placeNear(q, r) {
  const seen = state.fog?.human?.seen;
  let best = null;
  let dist = 4;
  for (const city of state.cities) {
    const far = hexDistance(city.q, city.r, q, r);
    if (far < dist && (!seen || seen.has(key(city.q, city.r)))) {
      best = city;
      dist = far;
    }
  }
  return { city: best ? nameOfCity(best) : '', into: !!best && dist === 0 };
}

// A decision as the small lines of the plate tell it (voces.js seenDoing).
function deedOf(action, subject) {
  if (!action) return {};
  if (action.type === 'research') return { deed: 'research', what: techName(action.techId) };
  if (action.type === 'produce') return { deed: 'produce', who: cityName(subject), what: thing(action.itemId, { side: 'bot', a: true }) };
  const unit = getUnitById(action.unitId);
  const who = unit ? kindOf(unit) : subject;
  switch (action.type) {
    case 'attack': {
      const foe = getUnitById(action.targetId);
      return { deed: 'attack', who, what: !foe ? t('who.camp.hit') : foe.kind === 'human' || foe.kind === 'bot' ? nameOf(foe) || thing(foe.unitType, { side: foe.kind, a: true }) : t('who.raiders') };
    }
    case 'conquer': return { deed: 'claim', who, ...placeNear(action.q, action.r) };
    case 'move': return { deed: 'move', who, ...placeNear(action.q, action.r) };
    case 'found_city': return { deed: 'found', who };
    case 'improve': return { deed: 'improve', who, what: thing(action.improvement, { a: true }) };
    default: return { deed: 'wait', who };
  }
}

export function feedDecision(ctx, decision, { subject, description = null, applied = true, hidden = false, local = false }) {
  if (decision.source === 'none') return;
  const tagged = decisionTag(ctx, decision, local);
  const group = feedGroup(ctx.side);
  if (hidden) {
    group.hidden.count += 1;
    if (tagged.tag === 'auto') group.hidden.auto += 1;
  } else if (group.rows.length < FEED_ROWS_PER_TURN) {
    const text = description || describeAction(decision.action, ctx.side);
    const seen = seenDoing(deedOf(decision.action, subject));
    group.rows.push({
      tag: tagged.tag,
      note: tagged.note,
      subject,
      text,
      reason: decision.rationale || '',
      kind: feedKind(decision.action),
      seen,
      failed: !!decision.action && !applied,
      // How each part was said, for a change of language.
      say: { note: howSaid(tagged.note), subject: howSaid(subject), text: howSaid(text), seen: howSaid(seen) },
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
    let what = t('feed.on.units');
    if (subject?.kind === 'city') what = getCityById(subject.id) ? t('feed.on.city', { city: nameOfCity(getCityById(subject.id)) }) : t('feed.on.acity');
    else if (subject?.kind === 'research') what = t('feed.on.research');
    else if (subject?.kind === 'unit') {
      // Never name a unit the player cannot see (Human vs LLM).
      const unit = getUnitById(subject.id);
      what = unit && !feedHidesUnit(side, [unit]) ? t('do.unit', { who: kindOf(unit), id: unit.id }) : t('feed.on.unit');
    }
    aiThinking = { side, what };
  }
  renderThinking();
}

// The rival's page of the notebook opened or closed: opening it marks its
// lines read.
export function onFeedToggle() {
  feedSignature = '';
  renderFeed();
}

// A feed tab (LLM vs LLM): show that side.
export function pickFeedSide(side) {
  feedSide = side;
  feedSignature = '';
  renderFeed();
}

// The side whose feed the notebook shows.
function shownFeedSide() {
  return state.matchMode === 'llm-vs-llm' ? feedSide : 'bot';
}

function aiTurnRunning() {
  return state.inMatch && roundInFlight && (state.phase === 'bot' || state.phase === 'simulation');
}

function renderThinking() {
  const on = aiTurnRunning() || !!aiThinking;
  const now = feedNowText(on);
  if (ui.aiFeedNow.textContent !== now) ui.aiFeedNow.textContent = now;
  renderRival();
}

// "Bots are deciding: Node Prime: production", or who the feed is about.
function feedNowText(on) {
  const spectating = state.matchMode === 'llm-vs-llm';
  if (on) {
    const side = aiThinking?.side || (spectating ? 'human' : 'bot');
    return aiThinking ? t('feed.deciding', { who: sideLabel(side), what: aiThinking.what }) : t('feed.playing', { who: sideLabel(side) });
  }
  return t(spectating ? 'feed.now.two' : 'feed.now');
}

function scheduleFeedRender() {
  if (feedTimer) return;
  feedTimer = setTimeout(() => {
    feedTimer = null;
    renderFeed();
    renderRival();
  }, 40);
}

// ---- The plate ----

const CELLS = 9;
let plateOpen = false; // a phone shows only the face until it is tapped
let plateBusy = false;
let rivalMet = false; // somebody has seen it in this match
let planSignature = '';

function onRivalPlate() {
  if (aiTurnRunning()) return;
  if (compactHud()) {
    plateOpen = !plateOpen;
    renderRival();
    return;
  }
  ui.feedGroup.open = true;
  setDrawerOpen(true);
  ui.feedGroup.scrollIntoView({ block: 'nearest' });
}

// The calm neighbour of a world has the face of the one that is never in a hurry,
// and its own name.
const calmOne = Object.freeze({ id: 'balanced', get name() { return t('plate.neighbour'); }, get line() { return t(isHurt(state) ? 'plate.angry' : 'plate.calm'); } });
const rivalOf = side => (side === 'bot' && isWorld(state) ? calmOne : RIVALS[rivalId(side === 'human' ? state.selectedHumanModel : state.selectedAI)]);

// The city of the player that a rival is wearing down, if any.
function gatesOf() {
  return nameOfCity(citiesOf('human').find(city => siegeLeft(city, state.turn) < siegeMax(city)));
}

function renderRival() {
  const show = state.inMatch && hasRival(state);
  ui.rivalPlate.hidden = !show;
  if (!show) {
    plateOpen = false;
    return;
  }
  const busy = aiTurnRunning();
  const spectating = state.matchMode === 'llm-vs-llm';
  const side = spectating && busy ? aiThinking?.side || 'human' : 'bot';
  const rival = rivalOf(side);
  const phone = compactHud();
  if (busy !== plateBusy) {
    plateBusy = busy;
    plateOpen = false;
    hudBoxes = null;
  }
  ui.rivalPlate.classList.toggle('piensa', busy);
  ui.rivalPlate.classList.toggle('abierta', !busy && plateOpen);
  const viewer = fogViewer();
  const intel = sideIntel(side, viewer);
  const near = !intel.full && intel.units > 0;
  if (state.turn <= 1) rivalMet = false;
  rivalMet ||= intel.cities > 0 || intel.units > 0;
  const name = usesLlmProvider() ? aiName({ side }) : rival.name;
  if (ui.rivalName.textContent !== name) ui.rivalName.textContent = name;
  ui.rivalName.classList.toggle('largo', name.length > 9);
  face(ui.rivalFace, {
    subject: rival.id,
    mood: busy ? 'think' : near ? 'chosen' : 'calm',
    px: facePx(busy ? 'rivalNow' : 'rival'),
    live: busy || near,
  });
  ui.rivalNow.hidden = !busy;
  if (busy) {
    const said = aiFeed[side][0]?.turn === state.turn ? aiFeed[side][0] : null;
    const decisions = said ? said.rows.length + said.hidden.count : 0;
    const lit = decisions ? ((decisions - 1) % CELLS) + 1 : 1;
    if (ui.rivalCells.dataset.lit !== `${lit}/${phone}`) {
      ui.rivalCells.dataset.lit = `${lit}/${phone}`;
      ui.rivalCells.innerHTML = cells(lit, CELLS, phone ? { size: 11, gap: 3 } : {});
    }
    renderPlan(said);
  }
  ui.rivalPlan.hidden = !busy || !ui.rivalPlan.childNodes.length;
  const line = busy || isHurt(state) ? rival.line : rivalLine({
    line: rival.line,
    cities: intel.cities,
    units: intel.full ? 0 : intel.units,
    beacon: state.beacons?.[side]?.turnsLeft ?? null,
    streak: state.dominion[side],
    hold: DOMINION_HOLD_TURNS,
    siege: gatesOf(),
    met: rivalMet,
  });
  if (ui.rivalLine.textContent !== line) ui.rivalLine.textContent = line;
  ui.rivalPlate.setAttribute('aria-expanded', String(phone ? plateOpen : busy));
  const says = busy ? t('plate.says.now', { name, line }) : phone ? `${name}. ${line}` : t('plate.says', { name, line });
  if (ui.rivalPlate.getAttribute('aria-label') !== says) ui.rivalPlate.setAttribute('aria-label', says);
}

const PLAN_ICON = { produce: 'press', research: 'think', unit: 'advance' };

// The last two things it was seen deciding this turn: the newest one lit.
function renderPlan(said) {
  const rows = (said?.rows || []).slice(-2);
  const signature = rows.map(feedLine).join('|');
  if (signature === planSignature) return;
  planSignature = signature;
  hudBoxes = null;
  ui.rivalPlan.replaceChildren(...rows.map((row, i) => {
    const line = el('span', i === rows.length - 1 ? 'va' : 'hecho');
    line.append(icon(PLAN_ICON[row.kind] || 'advance', 22), el('span', '', row.seen));
    return line;
  }));
}

function feedRowNode(row) {
  const li = el('li', `feed-row feed-${row.kind}${row.failed ? ' failed' : ''}`);
  li.dataset.tag = row.tag;
  li.title = feedLine(row);
  const main = el('span', 'feed-main');
  main.append(el('b', 'feed-subject', `${row.subject}:`), document.createTextNode(` ${row.text}`));
  // The free AI needs no label on every line; a model and its stand-in do.
  if (row.tag !== 'heuristic') main.append(el('span', 'feed-tag', row.tag));
  if (row.note) main.append(el('em', 'feed-note', ` (${row.note})`));
  li.append(main);
  if (row.reason) li.append(el('q', 'feed-reason', row.reason));
  return li;
}

function feedTurnSummary(summary) {
  if (!summary) return '';
  if (!summary.llm) return t('feed.free');
  const secs = (summary.ms / 1000).toFixed(1);
  const parts = [t('feed.calls', { n: summary.calls, max: summary.maxCalls }), `${secs}/${Math.round(summary.maxMs / 1000)} s`];
  if (summary.auto) parts.push(`${summary.auto} auto`);
  return parts.join(', ');
}

function renderFeed() {
  const show = hasRival(state) && (state.inMatch || (state.matchOver && (aiFeed.bot.length || aiFeed.human.length)));
  ui.feedGroup.hidden = !show;
  renderThinking();
  if (!show) {
    feedSignature = '';
    return;
  }
  const side = shownFeedSide();
  const spectating = state.matchMode === 'llm-vs-llm';
  ui.aiFeedTitle.textContent = spectating ? t('feed.name.two') : rivalOf('bot').name;
  ui.aiFeedTabs.hidden = !spectating;
  for (const tab of ui.aiFeedTabs.querySelectorAll('[data-feed-side]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.feedSide === side));
    const name = sideLabel(tab.dataset.feedSide);
    if (tab.dataset.says !== name) {
      tab.dataset.says = name;
      tab.textContent = name;
    }
  }
  const open = ui.feedGroup.open && menuOpen();
  const groups = aiFeed[side];
  const latest = groups.find(g => g.rows.length)?.rows.at(-1) || null;
  ui.aiFeedLatest.textContent = latest ? `${latest.subject}: ${latest.text}` : t('feed.none');
  // Reading the feed clears its count: both sides when spectating.
  if (open) {
    if (spectating) { feedUnread.human = 0; feedUnread.bot = 0; } else feedUnread[side] = 0;
  }
  const unread = spectating ? feedUnread.human + feedUnread.bot : feedUnread.bot;
  // During auto-play lines pour in; a small cap keeps the count meaningful.
  const cap = autoPlay ? 9 : 99;
  ui.aiFeedCount.textContent = unread > cap ? `${cap}+` : String(unread);
  ui.aiFeedCount.hidden = open || unread === 0;
  ui.aiFeedFog.hidden = spectating || !state.fog?.human;
  if (!open) return;
  // The legend explains only the tags this feed shows, so it stays short.
  const shownTags = new Set(groups.flatMap(g => g.rows.map(r => r.tag)));
  for (const item of ui.aiFeedPanel.querySelectorAll('[data-key]')) item.hidden = !shownTags.has(item.dataset.key);

  const signature = JSON.stringify([side, groups.map(g => [g.turn, g.rows.length, g.hidden.count, !!g.summary])]);
  if (signature === feedSignature) return;
  feedSignature = signature;
  const nodes = groups.map(group => {
    const li = el('li', 'feed-turn');
    const head = el('div', 'feed-turn-head');
    head.append(el('span', 'feed-turn-label', t('log.turn', { n: group.turn })));
    const summary = feedTurnSummary(group.summary);
    if (summary) head.append(el('span', 'feed-budget', summary));
    const rows = el('ol', 'feed-rows');
    rows.append(...group.rows.map(feedRowNode));
    if (group.hidden.count) {
      // No number: a count of hidden orders would give away the army size.
      rows.append(el('li', 'feed-row feed-hidden', t(group.rows.length ? 'feed.hidden.more' : 'feed.hidden')));
    }
    if (!group.rows.length && !group.hidden.count) rows.append(el('li', 'feed-row feed-empty', t(group.summary ? 'feed.nothing' : 'feed.wait')));
    li.append(head, rows);
    return li;
  });
  if (!nodes.length) nodes.push(el('li', 'feed-turn feed-empty', t('feed.none.long')));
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
      parts.push(t('room.budget.last.free', { who: sideLabel(side), turn: last.turn }));
      continue;
    }
    const failed = last.fallbacks - last.timeouts;
    const bits = [t('room.budget.calls', { n: last.calls, max: last.maxCalls }), t('room.budget.secs', { n: (last.ms / 1000).toFixed(1), max: Math.round(last.maxMs / 1000) })];
    if (last.timeouts) bits.push(t('room.budget.late', { n: last.timeouts }));
    if (failed) bits.push(t('room.budget.failed', { n: failed }));
    if (last.auto) bits.push(t('room.budget.auto', { n: last.auto }));
    parts.push(t('room.budget.last', { who: sideLabel(side), turn: last.turn, what: bits.join(', ') }));
  }
  ui.aiBudgetLast.textContent = parts.length
    ? parts.join('. ')
    : t(llm ? 'room.budget.none' : 'room.budget.free');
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

  ui.eraState.textContent = t('study.era', { who: sideLabel(side), era: eraWord(ERAS[era].id), n: era + 1, all: ERAS.length });
  const signature = JSON.stringify([side, options.map(t => t.id), research.current, pickable]);
  if (signature !== researchSignature) {
    researchSignature = signature;
    const nodes = options.map(tech => {
      const option = document.createElement('option');
      option.value = tech.id;
      option.textContent = t('study.option', { what: techName(tech.id), era: eraWord(ERAS[tech.era].id), cost: tech.cost });
      return option;
    });
    if (!current) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = t(options.length ? 'study.pick' : 'study.all');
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
    const when = turns == null ? t('study.eta.none') : turns <= 1 ? t('turn.next') : t('study.eta.about', { n: turns });
    ui.researchNote.textContent = t('study.note', { what: techName(current.id), done: Math.min(research.progress, current.cost), cost: current.cost, n: science, eta: when, why: t(`tech.${current.id}.why`) });

  } else {
    ui.researchNote.textContent = research.researched.length >= 12
      ? t(isWorld(state) ? 'study.done.world' : 'study.done')
      : t('study.income', { n: science });
  }
  ui.researchDone.textContent = research.researched.length
    ? t('study.known', { what: research.researched.map(techName).join(', ') })
    : t('study.known.none');
}

export function openResearchMenu() {
  ui.researchGroup.open = true;
  setDrawerOpen(true);
  ui.researchSelect.focus({ preventScroll: true });
  ui.researchGroup.scrollIntoView({ block: 'nearest' });
}

let dockSignature = '';
// When the buttons beside the sun last changed (see tapIsStale).
export let dockShownAt = 0;

const SUN_RAYS = [7, 11]; // at least, at most
const STILL_DAYS = 3; // how long the button that sets things moving is offered

function renderTurnDock() {
  const manual = state.matchMode === 'human-vs-llm';
  const idle = state.inMatch && manual ? idleHumanUnits() : [];
  const idleCities = state.inMatch && manual ? idleHumanCities() : [];
  const phone = compactHud();
  const model = turnButtonModel({
    inMatch: state.inMatch,
    matchOver: state.matchOver,
    phase: state.phase,
    manual,
    roundInFlight,
    startInFlight,
    idleUnits: idle.length,
    idleCities: idleCities.length,
    // M9: what finishes soonest ('Archive in 1, Smeltery in 2').
    payoff: state.inMatch && manual ? payoffText(payoffItems(), 2) : '',
    llm: usesLlmProvider(),
  });
  // How many still wait for an order: people and cities.
  const waits = model.tone === 'end' && manual ? idle.length + idleCities.length : 0;
  const sig = `${model.label}/${waits}`;
  if (ui.btnTurn.dataset.sig !== sig) {
    ui.btnTurn.dataset.sig = sig;
    const label = el('span', 'turn-label', model.label);
    if (waits) label.append(' ', el('small', '', t('sun.left', { n: waits })));
    ui.btnTurn.replaceChildren(label);
  }
  ui.btnTurn.disabled = model.disabled;
  ui.btnTurn.dataset.tone = model.tone;
  ui.btnTurn.dataset.action = model.action || '';
  ui.btnTurn.classList.toggle('busy', !!model.busy);
  const note = autoPlay && state.inMatch ? t('sun.auto') : model.note;
  const title = model.action === 'end' ? t(model.payoff ? 'sun.says.next' : 'sun.says', { label: model.label, next: model.payoff, note }) : note;
  if (ui.btnTurn.title !== title) ui.btnTurn.title = title;
  if (ui.turnNote.textContent !== note) ui.turnNote.textContent = note;
  // The rays: the share of them that did something today.
  const mine = manual ? state.humans.filter(unit => unit.alive).length + citiesOf('human').length : 0;
  const total = Math.max(SUN_RAYS[0], Math.min(SUN_RAYS[1], mine));
  const done = waits ? Math.floor(total * Math.max(0, 1 - waits / Math.max(waits, mine))) : total;
  dress(ui.btnTurn, { kind: 'sun', done, total, ready: !waits, radius: phone ? 70 : 92 });
  const theirs = state.inMatch && manual && model.action !== 'end';
  ui.turnDock.hidden = (!state.inMatch && state.setupOpen) || theirs;

  const canPlay = canGiveOrders();
  const chips = [];
  if (!state.inMatch && !state.setupOpen) {
    // M9: the end screen comes back after a look at the map.
    if (state.matchOver && state.victory && !endCardOpen) chips.push({ id: 'results', label: t('chip.results'), title: t('chip.results.why') });
    chips.push({ id: 'setup', label: t('chip.cover'), title: t('chip.cover.why') });
  }
  if (state.inMatch && (state.phase === 'bot' || state.phase === 'simulation') && aiPacing()) {
    chips.push({ id: 'skip', label: t('chip.skip'), title: t('chip.skip.why'), machine: 'advance' });
  }
  // Two AIs: rounds can run on their own (M7).
  if (state.inMatch && state.matchMode === 'llm-vs-llm') {
    chips.push(autoPlay
      ? { id: 'autoplay', label: t('chip.pause'), title: t('chip.pause.why'), pressed: true, machine: 'plug' }
      : { id: 'autoplay', label: t('chip.auto'), title: t('chip.auto.why'), pressed: false, machine: 'plug' });
  }
  // Many have the effects of their system off and never knew it stills the game too.
  if (state.inMatch && state.turn <= STILL_DAYS && canGiveOrders() && stillBySystem()) chips.push({ id: 'move', label: t('chip.move'), title: t('chip.move.why') });
  const selected = getSelectedHuman();
  const waiting = canPlay ? nextIdleUnit(idle, state.selectedUnitId) : null;
  const pioneer = canPlay ? pioneerWaiting() : null;
  const task = pioneer && !pioneer.acted && idle.includes(pioneer) ? firstTaskFor(pioneer) : null;
  // The land of the first task, or else where the favour somebody asked for is.
  const favour = canPlay && isWorld(state) ? worldFavour(state) : null;
  aimed = isWorld(state) && state.inMatch ? favour || worldIdea(state) : null;
  siteShown = task?.site || (favour?.q != null ? { q: favour.q, r: favour.r } : null);
  siteSays = t(!task?.site ? 'favour.flag' : 'first.flag');
  const who = standing({
    canPlay,
    cardOpen: !ui.cityCard.hidden || !ui.placeCard.hidden || (!!selected && !unitAway),
    away: unitAway && selected ? selected : null,
    task: task ? { unit: pioneer, ...task } : null,
    unit: waiting,
    alarm: canPlay && homeless() ? 'homeless' : canPlay && underSiege() ? 'siege' : '',
    idle: idle.length,
    cities: idleCities.map(city => ({ id: city.id, name: nameOfCity(city) })),
    nameOf: unit => nameOf(unit) || kindOf(unit),
    faceOf: unit => subjectOf(unit),
  });
  const signature = JSON.stringify([who, chips, phone]);
  if (signature === dockSignature) return;
  dockSignature = signature;
  dockShownAt = performance.now();
  const nodes = [];
  if (who) {
    const node = noticeNode('button', who);
    node.type = 'button';
    node.dataset.chip = who.id;
    node.title = who.title;
    node.setAttribute('aria-label', `${who.name}. ${who.text} ${who.look}`);
    nodes.push(node);
  }
  if (chips.length) {
    const row = el('span', 'dock-row');
    row.append(...chips.map(chip => {
      const button = el('button', chip.machine ? 'chapa-btn' : '');
      button.type = 'button';
      button.title = chip.title;
      button.dataset.chip = chip.id;
      if (chip.machine) button.append(icon(chip.machine, 22));
      button.append(el('span', '', chip.label));
      if (chip.pressed != null) button.setAttribute('aria-pressed', String(chip.pressed));
      dress(button, chip.machine ? { kind: 'switch' } : { kind: 'button', seed: chip.id });
      return button;
    }));
    nodes.push(row);
  }
  for (const old of ui.dockChips.querySelectorAll('.cara')) faces.get(old)?.handle.remove();
  ui.dockChips.replaceChildren(...nodes);
  ui.dockChips.hidden = nodes.length === 0;
  ui.dockChips.classList.toggle('sin-sol', ui.turnDock.hidden);
  hudBoxes = null;
}

let unitCardSignature = '';
let unitCardShown = null;
// The selected unit is off screen (positionCards).
let unitAway = false;
// The page of orders the card shows, when they do not fit in one.
let ordersPage = 0;

const ORDER_ICON = { visit: 'explore', 'draw:road': 'road', 'draw:fence': 'fence', 'improve:tower': 'tower', sign: 'sign', draft: 'craft', undraft: 'cross', goto: 'go', explore: 'explore', halt: 'cross', found: 'found', conquer: 'claim', besiege: 'siege', attack: 'attack', wait: 'rest', 'improve:farm': 'farm', 'improve:mine': 'mine', 'improve:road': 'road', more: 'more' };
const ORDER_TONE = { besiege: 'harm', attack: 'harm' };

function turnOrdersPage() {
  ordersPage += 1;
  unitCardSignature = '';
  renderUnitCard();
}

// A route that was not there a moment ago is cut into the map: it sounds. Not
// the one somebody already had when it was selected.
let routeHeard = { unit: null, goal: '' };
function hearRoute(unit, order) {
  const goal = order?.goal ? key(order.goal.q, order.goal.r) : '';
  if (goal && routeHeard.unit === unit.id && routeHeard.goal !== goal) emitGameEvent('touch.route');
  routeHeard = { unit: unit.id, goal };
}

// The empty rival city a soldier stands next to, for its card (null: none).
function siegeNextTo(unit) {
  if (!canUnitAttack(unit) || unit.acted) return null;
  const city = getNeighbors(unit.q, unit.r).map(n => knownCityAt(n.q, n.r)).find(c => c && c.owner !== 'human' && !foeSeenAt(c.q, c.r));
  return city ? { name: nameOfCity(city), left: siegeLeft(city, state.turn), max: siegeMax(city), blow: SIEGE.blow, reason: siegeBlocker(unit, city) } : null;
}

function renderUnitCard() {
  const unit = placeOpen() ? null : getSelectedHuman();
  if (!unit) {
    ui.unitCard.hidden = true;
    unitCardSignature = '';
    unitCardShown = null;
    ordersPage = 0;
    unitAway = false;
    return;
  }
  const blocker = unit.unitType === 'settler'
    ? foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, 'human')
    : null;
  const blockers = {};
  if (blocker) blockers.found = blocker;
  const improvements = unit.unitType === 'worker'
    ? IMPROVEMENT_IDS.map(id => {
      const reason = improveBlocker(state, unit, id, 'human');
      if (reason) blockers[`improve:${id}`] = reason;
      return {
        id,
        label: thing(id),
        turns: IMPROVEMENTS[id].turns,
        reason: reason ? improveReasonText(id, reason) : null,
        effect: capital(workGives(id)),
      };
    })
    : [];
  const signWhy = unit.unitType === 'worker' ? signBlocker(state, unit) : null;
  if (signWhy) blockers.sign = signWhy;
  const find = unit.acted ? null : placeBeside(unit);
  const busy = busyAt(unit);
  const task = isWorking(unit) ? { label: thing(unit.task.improvement), a: thing(unit.task.improvement, { a: true }), turnsLeft: unit.task.turnsLeft } : null;
  const order = orderOf(unit);
  hearRoute(unit, order);
  const siege = siegeNextTo(unit);
  const explored = seenItAll(unit);
  if (explored) blockers.explore = 'explored';
  const model = unitCardModel({
    unit: { name: kindOf(unit), kind: unit.kind, unitType: unit.unitType, acted: !!unit.acted, hpPct: unit.hp / unit.hpMax },
    canPlay: canGiveOrders(),
    foundReason: blocker ? t(has(`why.found.${blocker}`) ? `why.found.${blocker}` : 'why.found.no') : null,
    conquerTargets: conquerTargetsFor(unit),
    captureMode: state.captureMode,
    goTo: !!state.goTo,
    order,
    siege,
    otherIdle: idleHumanUnits().filter(u => u.id !== unit.id).length,
    improvements,
    find: find && { name: findName(find) },
    stays: unit.stays || 0,
    staysAt: busy ? inLine(findName(busy)) : '',
    sign: unit.unitType === 'worker' ? { reason: signWhy && t(has(`words.no.${signWhy}`) ? `words.no.${signWhy}` : 'words.no.no', { n: MARKS_MAX }) } : undefined,
    task,
    explored,
  });
  const draft = draftNow();
  // A card that was hidden stays invisible until the next frame places it,
  // so it never flashes in the corner.
  const opened = ui.unitCard.hidden || unitCardShown !== unit.id;
  if (ui.unitCard.hidden) ui.unitCard.style.visibility = 'hidden';
  ui.unitCard.hidden = false;
  if (opened) {
    ordersPage = 0;
    unitCardShown = unit.id;
    enter(ui.unitSheet);
  }
  ui.unitCard.dataset.side = model.side;
  ui.unitCard.dataset.status = model.status;

  const subject = subjectOf(unit);
  const mood = moodOf({ ...unit, selected: !unit.acted, siege: null });
  // The whole board is needed to pick a place, and the good one may be right
  // behind the card: it folds into a strip under the bar, with what to do and
  // the way out.
  const strip = !!state.goTo || !!draft;
  ui.unitSheet.classList.toggle('tira', strip);
  ui.unitSheet.classList.toggle('trazo', !!draft);
  ui.unitSheet.classList.toggle('larga', order?.kind === 'work');
  face(ui.unitFace, { subject, mood, px: strip ? (draft && compactHud() ? 76 : STRIP_FACE_PX) : facePx('unit'), live: true });
  ui.unitSheet.dataset.tone = { weak: 'hurt', hit: 'danger', work: 'work', chosen: 'chosen' }[mood] || 'calm';
  const name = nameOf(unit) || PEOPLE[subject] || model.title;
  const title = draft ? thing(draft.work) : name;
  if (ui.unitCardTitle.textContent !== title) ui.unitCardTitle.textContent = title;
  sayName(ui.btnUnitName, name, !strip && canGiveOrders());
  ui.unitCardState.textContent = unitLine({ trade: name === model.title ? '' : model.title, hp: unit.hp, hpMax: unit.hpMax, level: unit.level, dug: unit.fortified, person: PEOPLE[subject] ? subject : '', unitType: unit.unitType });
  // The steps left today, as counted cuts.
  const total = Math.max(1, Math.round(unit.mpMax / THIRDS));
  const left = Math.max(0, Math.round((movesLeftOf(unit) / THIRDS) * 10) / 10);
  const along = order?.kind === 'work' ? order : null;
  const says = along ? t('work.steps', along) : unit.stays ? t('stays.steps', { turns: turnsLabel(unit.stays) }) : task ? `${task.label}: ${turnsLabel(task.turnsLeft)}` : left ? t('steps', { n: left }) : t('steps.none');
  const stepSig = `${says}/${total}`;
  if (ui.unitCardSteps.dataset.sig !== stepSig) {
    ui.unitCardSteps.dataset.sig = stepSig;
    ui.unitCardSteps.replaceChildren(icon(along ? ORDER_ICON[`draw:${along.work}`] : task || unit.stays ? 'craft' : 'steps', 22));
    // A drawn work, cut by cut: a long one, by tenths.
    if (along) {
      const cuts = Math.min(along.total, 10);
      ui.unitCardSteps.insertAdjacentHTML('beforeend', marks(Math.floor((along.done / along.total) * cuts), cuts, { tone: 'ochre', step: cuts > 6 ? 8 : 10, height: 21 }));
    } else if (!task && !unit.stays) ui.unitCardSteps.insertAdjacentHTML('beforeend', marks(Math.min(total, Math.ceil(left)), total, { tone: 'indigo', step: total > 3 ? 11 : 13, height: 21 }));
    ui.unitCardSteps.append(el('span', task || unit.stays ? '' : 'junto', says));
  }
  // The generic advice ("tap a place to go") goes with the first turns only.
  const telling = !!(state.goTo || order || task || siege || find || unit.stays || state.captureMode || (unit.acted && canGiveOrders()));
  unitHint = draft ? { text: draftLine(draft), short: '', telling: true } : { text: strip ? t('hint.goto.short') : telling ? model.hint : (canGiveOrders() && deedLine(herdDeed(state, unit))) || (state.turn <= 1 && canGiveOrders() ? t('hint.first') : ''), short: blockers.found ? t('hint.found.not', { why: shortWhy('found', blockers.found) }) : model.why, telling };
  renderUnitHint(unit);

  const orders = draft
    ? [
      { id: 'draft', label: t('order.do'), enabled: !!draft.plan, primary: true, reason: draft.plan ? '' : t('hint.draw.none'), key: 'Enter' },
      { id: 'undraft', label: t('order.cancel'), enabled: true, reason: t('hint.later'), key: 'Esc' },
    ]
    : strip
    ? model.actions.filter(action => action.id === 'goto').map(action => ({ ...action, label: t('order.cancel'), reason: t('hint.later') }))
    : ordersShown(model.actions, ordersPage);
  const signature = JSON.stringify([orders, blockers]);
  if (signature === unitCardSignature) return;
  unitCardSignature = signature;
  ui.unitCardActions.replaceChildren(...orders.map(action => {
    const button = el('button', `taco act-${action.id.replace(':', '-')}`);
    button.type = 'button';
    if (action.id === 'more') button.dataset.more = '1';
    else button.dataset.action = action.id;
    // It stays within reach of the keyboard and of a tap, which tells why.
    if (!action.enabled) button.setAttribute('aria-disabled', 'true');
    if (action.active) button.setAttribute('aria-pressed', 'true');
    // Founding a city has its own sound.
    if (action.id === 'found') button.dataset.sfx = 'none';
    button.append(icon(ORDER_ICON[action.id] || 'more', 24));
    const words = el('span', action.label.length > 9 ? 'btn-label largo' : 'btn-label', action.label);
    const why = action.enabled || draft ? '' : shortWhy(action.id.replace('improve:', ''), blockers[action.id] || 'none');
    if (why) words.append(el('small', '', why));
    button.append(words);
    button.title = [action.reason, action.key ? t('order.key', { key: action.key }) : ''].filter(Boolean).join(' ');
    if (!action.enabled && action.reason) button.setAttribute('aria-label', `${action.label}: ${action.reason}`);
    dress(button, { kind: 'button', tone: ORDER_TONE[action.id] || (action.primary ? 'main' : 'plain'), seed: action.id });
    return button;
  }));
}

// The name on a card is a button: it takes another one there (renglon.js).
function sayName(button, name, can) {
  button.disabled = !can;
  const says = can ? t('words.rename', { name }) : '';
  if (button.title !== says) button.title = says;
  if (can) button.setAttribute('aria-label', says);
  else button.removeAttribute('aria-label');
  fitWords(button.firstElementChild, can ? 28 : 0);
}

// What a drawn line takes, as it is drawn.
function draftLine({ plan, touched }) {
  if (!plan) return t(touched ? 'hint.draw.none' : 'hint.draw');
  const some = t('hint.draw.some', { n: plan.todo.length, turns: t('turns', { n: plan.turns }) });
  return touched ? some : `${t('hint.draw')} ${some}`;
}

/** The line changed: only the strip of whoever draws it. */
export function renderDraft() {
  renderUnitCard();
}

let unitHint = { text: '', short: '', telling: false };

// M8: touch has no hover, so the card previews the fights next door, a line
// for each of up to three foes (a tap on a foe attacks it at once, so every one
// must be readable first), told apart by where they stand on the screen, which
// changes as the view turns.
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
    return twin ? t(me.y < twin.y ? 'way.upper' : 'way.lower', { way: me.way }) : me.way;
  };
  const text = foes.length
    ? near.map(me => (near.length === 1 ? attackPreviewShort(unit, me.foe) : fightLine(wayTo(me), combatPreview(state, unit, me.foe).preview))).join('\n')
    : (compactHud() && !unitHint.telling && unitHint.short) || unitHint.text;
  if (ui.unitCardHint.textContent !== text) ui.unitCardHint.textContent = text;
  ui.unitCardHint.hidden = !text;
  ui.unitCardHint.classList.toggle('combat', foes.length > 0);
  ui.unitCardHint.dataset.foes = String(foes.length);
  ui.unitSheet.classList.toggle('dice', !!text);
}

let cityCardSignature = '';
let cityCardShown = null;
// The city card shows everything it can build, and its figures.
let cityAll = false;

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
    const row = out.get(id) || { name: t(`good.${id}`), yield: givesText(RESOURCE_DEFS[id].yield), count: 0 };
    row.count += 1;
    out.set(id, row);
  }
  return [...out.values()];
}

function turnCityPage() {
  cityAll = !cityAll;
  cityCardSignature = '';
  renderCityCard();
  hudBoxes = null;
  makeRoom('city');
}

function renderCityCard() {
  const city = state.cityCardId != null ? getCityById(state.cityCardId) : null;
  if (!city) {
    ui.cityCard.hidden = true;
    cityCardSignature = '';
    cityCardShown = null;
    cityAll = false;
    state.cityCardId = null;
    return;
  }
  const economy = cityEconomy(city, state.mapByKey, citiesOf(city.owner).length);
  const prod = economy.totalYields.prod;
  const canPlay = canGiveOrders();
  const manageable = canManageCity(city) && canPlay;
  const idle = isIdleHumanCity(city);
  const suggestion = idle ? idleSuggestion(city) : null;
  const mine = city.owner === 'human';
  if (ui.cityCard.hidden) ui.cityCard.style.visibility = 'hidden';
  const opened = ui.cityCard.hidden || cityCardShown !== city.id;
  cityCardShown = city.id;
  ui.cityCard.hidden = false;
  if (opened) {
    cityAll = false;
    // Another city starts at its name, not where the last one was left.
    ui.cityCardBuild.scrollTop = 0;
    enter(ui.citySheet);
  }
  const phone = compactHud();
  const max = siegeMax(city);
  const left = siegeLeft(city, state.turn);
  const resources = cityResources(city);
  const signature = JSON.stringify([
    city.id, city.owner, city.name, city.capital, city.pop, city.food, city.buildings,
    city.queue.items.map(item => item.id), city.queue.progress, economy.totalYields, economy.foodRequired,
    manageable, canPlay, state.inMatch, state.matchMode, suggestion && suggestion.itemId,
    city.queue.options.length, state.research.human, state.beacons, cityWorks(city),
    resources, city.prodBonus || 0, left, max, cityAll, phone,
  ]);
  if (signature === cityCardSignature) return;
  cityCardSignature = signature;

  const head = city.queue.items[0] || null;
  const sieged = left < max;
  dress(ui.citySheet, mine ? { kind: 'card' } : { kind: 'plate', notch: 0.3 });
  ui.citySheet.dataset.tone = sieged ? 'danger' : 'calm';
  ui.cityCard.dataset.side = city.owner;
  ui.citySheet.classList.toggle('todo', cityAll);
  ui.citySheet.classList.toggle('ajena', !mine);
  face(ui.cityFace, { subject: subjectOf(city), mood: sieged ? 'hit' : 'calm', px: facePx(mine ? 'city' : 'rivalCity'), live: true });
  ui.cityCardTitle.textContent = nameOfCity(city);
  sayName(ui.btnCityName, nameOfCity(city), mine && canPlay && state.matchMode === 'human-vs-llm');
  ui.cityCardState.textContent = mine && sieged
    ? t('city.siege', { n: left })
    : mine ? cityLine({ pop: city.pop, food: city.food, need: economy.foodRequired, gain: economy.totalYields.food })
    : `${cityLine({ pop: city.pop })} ${t(isWorld(state) ? 'city.neighbour' : city.capital ? 'city.theirs.first' : 'city.theirs')}`;

  renderBench({ city, head, prod, manageable, idle, mine });

  // What it holds out against a siege.
  ui.cityCardNext.hidden = !mine && !sieged && left === max && !canPlay;
  ui.cityCardNextTitle.textContent = !mine ? t('city.holds') : !manageable ? '' : t(head ? 'city.next' : 'city.pick');
  ui.cityCardHold.title = t('city.holds.says', { left, max });
  ui.cityCardHold.replaceChildren(icon('wall', 21), el('span', 'sr', ui.cityCardHold.title));
  ui.cityCardHold.insertAdjacentHTML('beforeend', marks(left, max, { tone: mine ? 'bottle' : 'watching', outline: mine ? 'ink' : 'glow', step: max > 10 ? 9 : 10, height: 19 }));

  renderBuildFaces({ city, prod, manageable, suggestion });
  ui.cityCardMore.hidden = !cityAll;
  if (cityAll) renderCityFigures({ city, economy, prod, resources });

  let hint = '';
  if (!mine) {
    hint = t(atPeace(state, 'bot') ? 'city.hint.neighbour' : 'city.hint.theirs', { n: left, blow: SIEGE.blow });
  } else if (state.matchMode !== 'human-vs-llm') hint = t('city.hint.watching');
  else if (!state.inMatch) hint = t('city.hint.before');
  else if (!canPlay) hint = t('city.hint.wait');
  ui.cityCardHint.textContent = hint;
  ui.cityCardHint.hidden = !hint;
}

const WORK_MARKS = 6;

// What is on the bench now: its face, how far along it is, and how long still.
function renderBench({ city, head, prod, manageable, idle, mine }) {
  const band = ui.cityCardNow;
  band.hidden = !mine;
  if (!mine) {
    faces.get(band.querySelector('.cara'))?.handle.remove();
    band.replaceChildren();
    return;
  }
  band.classList.toggle('idle', idle);
  let slot = band.querySelector('.cara');
  if (!slot) {
    slot = el('span', 'cara');
    slot.setAttribute('aria-hidden', 'true');
  }
  const words = el('span', 'now-tx');
  if (head) {
    const progress = Math.min(city.queue.progress, head.cost);
    const option = productionOptionsFor(city.owner).find(o => o.id === head.id) || head;
    slot.hidden = false;
    face(slot, { subject: subjectOf(option, city.owner), mood: 'work', px: facePx('work'), live: true, progress: progress / head.cost });
    const turns = turnsToBuild(head.cost, progress, prod);
    const line = el('span', 'now-line');
    line.innerHTML = marks(Math.min(WORK_MARKS, Math.floor((progress / head.cost) * WORK_MARKS)), WORK_MARKS, { tone: 'ochre', outline: 'paper', step: 14, height: 17 });
    line.append(el('span', 'now-eta', cityAll ? etaShort(turns) : eta(turns)));
    words.append(el('strong', 'now-label', thing(head.id, { side: city.owner })), line);
  } else {
    slot.hidden = true;
    words.append(el('strong', 'now-label', t(idle ? 'city.idle' : 'city.empty')), el('span', 'now-line', idle ? t('city.idle.do') : ''));
  }
  const nodes = [slot, words];
  if (head && manageable && cityAll) {
    const cancel = el('button', 'now-x', t('city.drop'));
    cancel.type = 'button';
    cancel.dataset.remove = '0';
    cancel.title = t('city.drop.why', { what: thing(head.id, { side: city.owner, a: true }) });
    dress(cancel, { kind: 'button', smooth: true, seed: 'drop' });
    nodes.push(cancel);
  }
  band.replaceChildren(...nodes);
  dress(band, { kind: 'band', seed: 'now', tone: idle ? 'ochre' : 'indigo' });
}

const FACES_IN_ROW = 4;

// The faces of what can be built. Four in a row; when there is more, the
// fourth is More, and then all of them show.
function renderBuildFaces({ city, prod, manageable, suggestion }) {
  for (const old of ui.cityCardBuild.querySelectorAll('.cara')) faces.get(old)?.handle.remove();
  ui.cityCardBuild.hidden = !manageable;
  if (!manageable) {
    ui.cityCardBuild.replaceChildren();
    return;
  }
  const ctx = queueCtx(city.owner);
  const queued = city.queue.items.slice(1).map(item => item.id);
  // What waits its turn comes first, in its order.
  const rank = option => (option.id === suggestion?.itemId ? -1 : queued.includes(option.id) ? queued.indexOf(option.id) : option.check.ok ? 100 : 200);
  // What stands already is not offered again: the figures of the city name it.
  const all = city.queue.options.map(option => ({ ...option, check: canQueueItem(city, option.id, ctx) }))
    .filter(option => !['already-built', 'beacon-taken'].includes(option.check.reason) || queued.includes(option.id));
  const sorted = all.map((option, i) => ({ option, i })).sort((a, b) => rank(a.option) - rank(b.option) || a.i - b.i).map(x => x.option);
  const fits = sorted.length <= FACES_IN_ROW;
  const shown = cityAll || fits ? sorted : sorted.slice(0, FACES_IN_ROW - 1);
  const nodes = shown.map(option => {
    const at = queued.indexOf(option.id);
    const what = thing(option.id, { side: city.owner });
    const button = el('button', `obra-btn ${option.kind === 'building' ? 'is-building' : 'is-unit'}`);
    button.type = 'button';
    // A second tap on what waits its turn takes it off the list.
    if (at >= 0) {
      button.dataset.remove = String(at + 1);
      button.setAttribute('aria-pressed', 'true');
      button.title = t('city.next.off', { what });
    } else {
      button.dataset.build = option.id;
      if (!option.check.ok) button.setAttribute('aria-disabled', 'true');
      button.title = option.check.ok ? t('city.cost', { what, cost: option.cost }) : has(`why.queue.${option.check.reason}`) ? t(`why.queue.${option.check.reason}`) : '';
    }
    const slot = el('span', 'cara');
    slot.setAttribute('aria-hidden', 'true');
    const name = el('span', 'obra-name', what);
    const small = el('small', '', at < 0 && !option.check.ok ? shortWhy(option.id, option.check.reason) : etaShort(turnsToBuild(option.cost, 0, prod)));
    button.append(slot, name, small);
    dress(button, { kind: 'button', smooth: true, tone: option.id === suggestion?.itemId ? 'main' : 'plain', seed: `build ${option.id}` });
    face(slot, { subject: subjectOf(option, city.owner), px: facePx('build') });
    return button;
  });
  if (!fits) {
    const more = el('button', 'obra-btn obra-more');
    more.type = 'button';
    more.dataset.more = '1';
    more.setAttribute('aria-expanded', String(cityAll));
    more.append(icon(cityAll ? 'cross' : 'more', compactHud() ? 34 : 44), el('span', 'obra-name', t(cityAll ? 'city.less' : 'city.more')), el('small', '', cityAll ? t('city.fold') : t('city.others', { n: sorted.length - shown.length })));
    dress(more, { kind: 'button', smooth: true, seed: 'build more' });
    // It stays where it was, so a second tap folds what the first one opened.
    nodes.splice(FACES_IN_ROW - 1, 0, more);
  }
  ui.cityCardBuild.replaceChildren(...nodes);
  for (const name of ui.cityCardBuild.querySelectorAll('.obra-name')) fitWords(name, 19);
}

// The figures of the city, for whoever asked for everything.
function renderCityFigures({ city, economy, prod, resources }) {
  const works = cityWorks(city);
  const bits = [
    works.farms && t('city.farms', { n: works.farms }),
    works.mines && t('city.mines', { n: works.mines }),
    works.roads && t('city.roads', { n: works.roads }),
  ].filter(Boolean);
  const lines = [
    t('city.figures', { food: city.food, need: economy.foodRequired, gain: economy.totalYields.food, prod, sci: economy.totalYields.sci }),
    bits.length ? t('city.land', { what: bits.join(', ') }) : '',
    resources.length ? t('city.goods', { what: resources.map(r => t(r.count > 1 ? 'city.good.many' : 'city.good', { what: r.name, n: r.count, gives: r.yield })).join(', ') }) : '',
    city.prodBonus > 0 ? t('city.loot', { n: city.prodBonus }) : '',
    city.buildings.length ? t('city.built', { what: city.buildings.map(id => thing(id)).join(', ') }) : '',
  ];
  ui.cityCardStats.replaceChildren(...lines.filter(Boolean).map(line => el('p', '', line)));
  renderCityResearch(city);
}

// One line in your city card: the tech being studied (with a Change button
// that opens the research), or this city's Beacon countdown.
function renderCityResearch(city) {
  const node = ui.cityCardResearch;
  const beacon = ['human', 'bot'].find(side => state.beacons?.[side]?.cityId === city.id);
  if (beacon && !isWorld(state)) {
    const left = state.beacons[beacon].turnsLeft;
    node.replaceChildren(el('span', 'research-label', t('city.beacon', { n: left })));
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
  const done = !current && !getAvailableTechs(research).length;
  const science = scienceIncome('human') * FAST_SCIENCE;
  const turns = current ? turnsToResearch(current.id, research.progress, science) : null;
  const label = current ? t('city.studying', { what: techName(current.id), when: turns == null ? t('city.studying.none') : turnsLabel(turns) }) : t(done ? 'city.studying.all' : 'city.studying.no');
  node.replaceChildren(el('span', 'research-label', beacon ? `${t('city.beacon.world')} ${label}` : label));
  if (canPickResearch() && !done) {
    const button = el('button', 'research-change', t('city.change'));
    button.type = 'button';
    button.dataset.research = 'open';
    button.title = t('city.change.why');
    dress(button, { kind: 'button', smooth: true, seed: 'change research' });
    node.appendChild(button);
  }
  node.hidden = false;
}

// ---- The little map (minimapa.js) -------------------------------------------------
// In the corner of the board on a computer, unless it is put away, and in the
// notebook everywhere, with the list of the places on it for whoever goes by names.

const cornerStore = safeStorage(() => globalThis.localStorage);
let cornerOn = cornerStore.get(SETTINGS_KEYS.minimap) !== 'off';
let maps = null; // { corner, book }
let placesSignature = '';

function initMaps() {
  const go = ({ q, r }, { done }) => {
    if (!state.mapByKey[key(q, r)]) return;
    if (!done) activeRenderer?.camera.centerOnHex(q, r);
    else {
      if (compactHud() && menuOpen()) setDrawerOpen(false);
      focusHex(q, r);
    }
  };
  maps = { corner: createMap(ui.littleMap, { go }), book: createMap(ui.bookMap, { go }) };
  // With the keyboard it opens the list: nobody points at a hex with Enter.
  ui.btnLittleMap.addEventListener('click', event => {
    if (event.detail !== 0) return;
    ui.placesGroup.open = true;
    setDrawerOpen(true);
    ui.placesGroup.scrollIntoView({ block: 'nearest' });
    ui.placeList.querySelector('button')?.focus();
  });
  ui.btnCorner.addEventListener('click', () => {
    cornerOn = !cornerOn;
    if (cornerOn) cornerStore.remove(SETTINGS_KEYS.minimap);
    else cornerStore.set(SETTINGS_KEYS.minimap, 'off');
    syncUi();
  });
  ui.placesGroup.addEventListener('toggle', () => syncUi());
  ui.placeList.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-at]') : null;
    if (!button) return;
    const [q, r] = button.dataset.at.split(',').map(Number);
    if (compactHud()) setDrawerOpen(false);
    focusHex(q, r);
  });
}

const CORNER_W = [150, 212]; // px, at least and at most
const CORNER_SHARE = 0.155;
// On a board with less room than this, in px, the map steps back while a card is open.
const ROOMY = 1366 * 780;

function renderMapPage() {
  const on = state.inMatch || state.matchOver;
  ui.mapPage.hidden = !on;
  ui.btnCorner.hidden = compactHud();
  ui.btnCorner.setAttribute('aria-pressed', String(cornerOn));
  ui.btnFlag.disabled = !canGiveOrders();
  const corner = on && cornerOn && !compactHud();
  if (ui.btnLittleMap.hidden === corner) {
    ui.btnLittleMap.hidden = !corner;
    hudBoxes = null;
  }
  if (corner) {
    const w = Math.round(Math.max(CORNER_W[0], Math.min(CORNER_W[1], arenaWrap.clientWidth * CORNER_SHARE)));
    const size = `${w}x${tallFor(state.mapCells, w)}`;
    if (ui.littleMap.dataset.size !== size) {
      ui.littleMap.dataset.size = size;
      [ui.littleMap.style.width, ui.littleMap.style.height] = size.split('x').map(n => `${n}px`);
    }
  }
  const back = corner && arenaWrap.clientWidth * arenaWrap.clientHeight < ROOMY && !(ui.unitCard.hidden && ui.cityCard.hidden && ui.placeCard.hidden);
  if (ui.btnLittleMap.classList.contains('atras') !== back) {
    ui.btnLittleMap.classList.toggle('atras', back);
    hudBoxes = null;
  }
  ui.hud.style.setProperty('--mapita', corner ? `${ui.btnLittleMap.offsetWidth}px` : '0px');
  if (on && menuOpen()) {
    const w = ui.bookMap.parentElement.clientWidth;
    if (w) ui.bookMap.style.height = `${tallFor(state.mapCells, w)}px`;
    if (ui.placesGroup.open) renderPlaces();
  }
}

/** Both maps, from the frame the board has just drawn. */
export function drawMaps(frame, { hexSize }) {
  const corner = !ui.btnLittleMap.hidden && !ui.btnLittleMap.classList.contains('atras');
  const book = menuOpen();
  if (!maps || !(corner || book) || !(state.inMatch || state.matchOver)) return;
  const stamp = `${frame.mapVersion}|${frame.ownerSignature}|${frame.fogSignature}|${frame.worksSignature}`;
  const raised = activeRenderer?.kind === '3d';
  const view = viewOnMap({ camera: state.camera, view: viewport, hexSize, ...(raised ? state.view3d : {}) });
  const told = aimed?.q == null ? frame : { ...frame, aim: { q: aimed.q, r: aimed.r } };
  if (corner) maps.corner.draw(told, view, stamp);
  if (book) maps.book.draw(told, compactHud() ? null : view, stamp);
}

// Every place on the map that has a name, nearest to home first.
function placesNow() {
  const viewer = fogViewer();
  const [home] = citiesOf(viewer === 'bot' ? 'bot' : 'human');
  const seen = (q, r) => !viewer || state.fog[viewer].seen.has(key(q, r));
  const out = [];
  for (const city of state.cities) {
    if (!knownCityAt(city.q, city.r)) continue;
    const own = city.owner === 'human';
    out.push({ q: city.q, r: city.r, sign: own ? 'found' : 'siege', text: t(own ? 'map.is.city' : 'map.is.rival', { name: nameOfCity(city), n: city.pop }) });
  }
  for (const unit of state.humans) if (unit.alive && !state.cityByPos[key(unit.q, unit.r)]) out.push({ q: unit.q, r: unit.r, sign: 'people', text: nameOf(unit) ? `${nameOf(unit)}, ${inLine(kindOf(unit))}` : kindOf(unit) });
  for (const mark of state.signs || []) if (mark.side === 'human') out.push({ q: mark.q, r: mark.r, sign: mark.flag ? 'flag' : 'sign', text: mark.text || t('map.is.flag') });
  for (const camp of Object.values(state.fog?.[viewer]?.camps || {})) out.push({ q: camp.q, r: camp.r, sign: 'attack', text: t('map.is.camp') });
  for (const place of knownPlaces()) if (seen(place.q, place.r)) out.push({ q: place.q, r: place.r, sign: 'explore', text: place.text });
  return out.map(place => ({ ...place, far: home ? hexDistance(home.q, home.r, place.q, place.r) : 0, way: home ? wayFrom(home, place) : '' }))
    .sort((a, b) => a.far - b.far);
}

// The places that somebody found (lugares.js), with their names.
const knownPlaces = () => placesSeen(state, fogViewer() === 'bot' ? 'bot' : 'human').map(place => ({ q: place.q, r: place.r, text: findName(place) }));

function wayFrom(from, to) {
  const [a, b] = [hexToPixelRaw(from.q, from.r, 1), hexToPixelRaw(to.q, to.r, 1)];
  return t(`compass.${((Math.round(Math.atan2(a.y - b.y, b.x - a.x) / (Math.PI / 4)) % 8) + 8) % 8}`);
}

function renderPlaces() {
  const list = placesNow();
  const signature = JSON.stringify([list, language()]);
  if (signature === placesSignature) return;
  placesSignature = signature;
  ui.placeList.replaceChildren(...list.map(place => {
    const li = el('li');
    const button = el('button', 'lugar');
    button.type = 'button';
    button.dataset.at = key(place.q, place.r);
    button.append(icon(place.sign, 22), el('span', '', place.text), el('small', '', place.far ? t('map.at', { n: place.far, way: place.way }) : t('map.home')));
    dress(button, { kind: 'button', smooth: true, seed: `place ${place.q},${place.r}` });
    li.append(button);
    return li;
  }));
}

// ---- The cover opens and closes ----

export function openSetup() {
  if (state.inMatch) return;
  state.setupOpen = true;
  // The outcome moves into the cover.
  hideBanner();
  setDrawerOpen(false);
  syncUi();
}

export function closeSetup() {
  state.setupOpen = false;
  syncUi();
}

// ---- Where the cards go -----------------------------------------------------
// A card follows its unit or its city, tied to it by a point. It keeps clear
// of the unit, the six hexes around it (its fights) and the place it is headed
// to, and hides as little as it can of where the unit can walk.
// phone-hud.js picks the place; this section measures the board and moves it.

// The boxes of the controls a card must never cover, measured once and kept
// until something changes: reading them in every frame costs a layout.
let hudBoxes = null;

function boxOf(node) {
  if (!node || node.hidden) return null;
  const a = arenaWrap.getBoundingClientRect();
  const b = node.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
}

// What stands over the board while the rival plays: its plate and the news.
export function overTheBoard() {
  return [boxOf(ui.rivalPlate), boxOf(liveNotice())].filter(Boolean);
}

/** Boxes of the interface over the board, for what must not peep out from under it. */
export const hudPanels = () => [...measureHud().fixed, sheetBox, noticeBox].filter(Boolean);
// The open sheet and the news of a phone, where they were put last.
let sheetBox = null;
let noticeBox = null;

function measureHud() {
  if (hudBoxes) return hudBoxes;
  const sun = boxOf(ui.turnDock);
  // The rays stick out of the button.
  if (sun) {
    sun.y -= 26;
    sun.h += 26;
  }
  const w = arenaWrap.clientWidth;
  const h = arenaWrap.clientHeight;
  const cs = getComputedStyle(ui.hud);
  const left = parseFloat(cs.getPropertyValue('--safe-left')) || 0;
  const right = parseFloat(cs.getPropertyValue('--safe-right')) || 0;
  hudBoxes = {
    w,
    h,
    fixed: [
      boxOf(ui.hudStatus), boxOf(ui.btnMenu), boxOf(ui.rivalPlate), sun, boxOf(ui.boardAlert), ui.btnLittleMap.classList.contains('atras') ? null : boxOf(ui.btnLittleMap), boxOf(ui.wordCard),
      // The strips beside a notch (a phone held sideways).
      left && { x: 0, y: 0, w: left, h },
      right && { x: w - right, y: 0, w: right, h },
    ].filter(Boolean),
    notice: boxOf(ui.dockChips.querySelector('.aviso')),
  };
  return hudBoxes;
}

function cardTarget(kind) {
  if (kind === 'unit') return ui.unitCard.hidden ? null : getSelectedHuman();
  if (kind === 'place') return ui.placeCard.hidden ? null : placeOpen();
  if (ui.cityCard.hidden || state.cityCardId == null) return null;
  return getCityById(state.cityCardId);
}

const LIFT = { '2d': { unit: 0.7, city: 0.75, place: 0.7 }, '3d': { unit: 1.3, city: 1.15, place: 1.1 } };
const SHEET_OF = { unit: ['unitCard', 'unitSheet'], city: ['cityCard', 'citySheet'], place: ['placeCard', 'placeSheet'] };

const placedFor = {}; // kind -> who its card was last placed beside

// The card, what it is tied to and what it keeps clear, in px of the board.
function cardJob(kind, r) {
  const target = cardTarget(kind);
  if (!target) return null;
  const foot = r.anchorClient(target.q, target.r, 0);
  const top = r.anchorClient(target.q, target.r, (LIFT[r.kind] || LIFT['2d'])[kind]);
  if (!foot || !top || !Number.isFinite(foot.x) || !Number.isFinite(foot.y)) return null;
  const hud = measureHud();
  const scale = foot.scale || 30;
  const phone = compactHud();
  const keep = [];
  const mind = [];
  const around = (q, rr, share) => {
    const at = r.anchorClient(q, rr, 0);
    if (at && Number.isFinite(at.x)) keep.push({ x: at.x - scale * share, y: at.y - scale * share * 0.7, w: scale * share * 2, h: scale * share * 1.4 });
  };
  if (kind === 'unit') {
    for (const [dq, dr] of HEX_DIRS) around(target.q + dq, target.r + dr, 0.45);
    const goal = orderOf(target)?.goal;
    const flag = goal && r.anchorClient(goal.q, goal.r, 0);
    // The flag of the trip stands up from its hex, with its turns to the right.
    if (flag && Number.isFinite(flag.x)) keep.push({ x: flag.x - 12, y: flag.y - 74, w: 112, h: 80 });
  }
  // What it would rather not hide: the player's other people and cities, and the
  // land of the first task.
  for (const thing of [...state.humans.filter(unit => unit.alive), ...citiesOf('human'), siteShown].filter(Boolean)) {
    if (thing === target) continue;
    const at = r.anchorClient(thing.q, thing.r, 0);
    if (at && Number.isFinite(at.x)) mind.push({ x: at.x - scale * 0.6, y: at.y - scale * 1.1, w: scale * 1.2, h: scale * 1.5 });
  }
  // Nor where it can walk to: with the sea on one side, the card goes over the sea.
  const ways = [];
  for (const hex of kind === 'unit' && !phone ? humanReach(target).values() : []) {
    const at = r.anchorClient(hex.q, hex.r, 0);
    if (at && Number.isFinite(at.x)) ways.push({ x: at.x - scale * 0.4, y: at.y - scale * 0.3, w: scale * 0.8, h: scale * 0.6 });
  }
  const goal = siteShown && r.anchorClient(siteShown.q, siteShown.r, 0);
  if (goal && Number.isFinite(goal.x)) mind.push({ x: goal.x, y: goal.y - 60, w: ui.siteFlag.firstElementChild.textContent.length * 10 + 24, h: 60 });
  // A city is wider than its hex: its name is on a tag.
  const half = kind === 'city' ? Math.max(scale * 1.15, 58) : scale * 0.8;
  const body = { x: foot.x - half, y: Math.min(top.y, foot.y - scale) - 4, w: half * 2, h: 0 };
  body.h = foot.y + scale * 0.55 - body.y;
  const [card, sheet] = SHEET_OF[kind].map(name => ui[name]);
  const { w, h } = sizeOf(sheet);
  return {
    kind,
    target,
    node: card,
    sheet,
    args: {
      w,
      h,
      // How far the figure stands out over the card.
      rise: kind === 'place' ? (phone ? 26 : 34) : kind === 'unit' ? (phone ? 50 : 54) : cityAll || target.owner !== 'human' ? 0 : (phone ? 88 : 62),
      foot: { x: foot.x, y: foot.y },
      body,
      keep,
      mind,
      ways,
      blocked: hud.fixed,
      boxW: hud.w,
      boxH: hud.h,
      order: phone ? (hud.w > hud.h ? ['right', 'left', 'below', 'above'] : ['below', 'above']) : ['left', 'right', 'below', 'above'],
      // On a phone held upright it lies over the sun, always in the same place.
      dock: phone && hud.h > hud.w,
      // It keeps its side while it is about the same one.
      last: placedFor[kind] === target ? sheet.dataset.placed || '' : '',
      margin: phone ? 9 : 12,
      gap: kind === 'city' && !phone ? 44 : 14,
    },
  };
}

// Whether the hex under a unit is on the free part of the board.
function standsInView(job) {
  const { foot, boxW, boxH } = job.args;
  return foot.x >= 0 && foot.x <= boxW && foot.y >= 0 && foot.y <= boxH;
}

// Where news shows up on a desktop, when nobody was there to be measured.
const NOTICE_CORNER = () => ({ x: 18 + (ui.btnLittleMap.hidden ? 0 : ui.btnLittleMap.offsetWidth), y: arenaWrap.clientHeight - 98, w: 420, h: 78 });

// Under the bar and the face of the rival, or in the free corner of a phone
// held sideways.
const stripSpot = ({ h, boxW, boxH }) => ({ x: 9, y: compactHud() && boxW > boxH ? boxH - h - 9 : 108, side: 'strip', point: { side: null } });

function applyPlace(job, spot) {
  const { node, sheet, args } = job;
  if (!spot) {
    node.style.visibility = 'hidden';
    return;
  }
  node.style.visibility = '';
  sheet.dataset.placed = spot.side;
  placedFor[job.kind] = job.target;
  const transform = `translate(${spot.x}px, ${spot.y}px)`;
  if (node.style.transform !== transform) node.style.transform = transform;
  sheetBox = { x: spot.x, y: spot.y, w: args.w, h: args.h };
  point(sheet, spot.point);
  if (spot.point?.side) {
    const [x, y] = [[args.foot.x, spot.x, args.w], [args.foot.y, spot.y, args.h]].map(([at, from, size]) => Math.max(from, Math.min(from + size, at)));
    tailBox = { x: Math.min(x, args.foot.x) - 9, y: Math.min(y, args.foot.y), w: Math.abs(x - args.foot.x) + 18, h: Math.abs(y - args.foot.y) + 4 };
  }
  // Whoever speaks at the bottom left steps back when the card needs the room.
  const notice = measureHud().notice || NOTICE_CORNER();
  const under = !!notice && spot.x < notice.x + notice.w && spot.x + args.w > notice.x && spot.y < notice.y + notice.h && spot.y + args.h > notice.y;
  ui.dockChips.classList.toggle('debajo', under);
  ui.toasts.classList.toggle('debajo', under && !compactHud());
}

export function positionCards() {
  const r = activeRenderer;
  if (!r?.anchorClient) return;
  // Several fights are told apart by their side of the screen.
  if (!ui.unitCard.hidden && Number(ui.unitCardHint.dataset.foes) > 1) renderUnitHint(getSelectedHuman());
  let away = false;
  tailBox = sheetBox = null;
  for (const kind of ['unit', 'city', 'place']) {
    const job = cardJob(kind, r);
    if (!job) continue;
    const seen = standsInView(job);
    if (kind === 'unit') away = !seen;
    const strip = kind === 'unit' && ui.unitSheet.classList.contains('tira');
    applyPlace(job, strip ? stripSpot(job.args) : seen ? placeSheet(job.args) : null);
  }
  if (ui.unitCard.hidden && ui.cityCard.hidden && ui.placeCard.hidden) {
    ui.dockChips.classList.remove('debajo');
    ui.toasts.classList.remove('debajo');
  }
  if (away !== unitAway) {
    unitAway = away;
    renderTurnDock();
  }
  positionSite(r);
  placeMessages();
}

// The land the first task points at, or where a favour is; and what somebody of the
// World wants, for the little map.
let siteShown = null;
let siteSays = ''; // what its flag says when there is room
let siteLift = 0;
let siteWords = null; // the boxes of its words and its pole on screen
let tailBox = null; // and the one of the point that ties the open sheet to its hex
/** What the figures of the land must not lie under: { x, y, w, h } on screen. */
export const overLand = () => [...siteWords || [], ...tailBox ? [tailBox] : []];
let aimed = null;

function positionSite(r) {
  const at = siteShown ? r.anchorClient(siteShown.q, siteShown.r, 0) : null;
  const show = !!at && at.visible !== false && Number.isFinite(at.x);
  if (ui.siteFlag.hidden === show) ui.siteFlag.hidden = !show;
  siteWords = null;
  if (!show) return;
  // Where the names are, or where they may be while nobody has drawn them.
  const tags = r.tagBoxes?.() || [];
  const cities = tags.length ? [] : state.cities.filter(city => city.owner === 'human').map(city => ({ at: r.anchorClient(city.q, city.r, 0), name: cityName(city.name), idle: isIdleHumanCity(city) }));
  const units = state.humans.filter(unit => unit.alive).map(unit => r.anchorClient(unit.q, unit.r, 0)).filter(spot => spot && Number.isFinite(spot.x));
  const hud = measureHud();
  // The point of the open sheet, from under the feet of whoever it is about.
  const who = ui.unitCard.hidden ? null : getSelectedHuman();
  const feet = who && r.anchorClient(who.q, who.r, 0);
  if (feet && ui.unitSheet.dataset.placed === 'below') tags.push({ x: feet.x - 14, y: feet.y, w: 28, h: 140 });
  const around = { cities, units, panels: [...hud.fixed, ...tags], width: hud.w };
  // All its words, or a single one where they do not fit.
  let words = siteSays;
  let spot = flagSpot(at, words, around);
  if (spot.folded && compactHud() && siteSays === t('first.flag')) {
    const less = flagSpot(at, t('first.flag.short'), around);
    if (!less.folded) [words, spot] = [t('first.flag.short'), less];
  }
  const label = ui.siteFlag.firstElementChild;
  if (label.textContent !== words) label.textContent = words;
  siteWords = [{ x: spot.x - 6, y: spot.y - 62 - spot.lift, w: 12, h: 66 + spot.lift }];
  if (!spot.folded) {
    const w = words.length * 10 + 29;
    siteWords.push({ x: spot.left ? spot.x - w : spot.x, y: spot.y - 60 - spot.lift, w, h: 32 });
  }
  ui.siteFlag.classList.toggle('izq', spot.left);
  ui.siteFlag.classList.toggle('sola', spot.folded);
  if (siteLift !== spot.lift) ui.siteFlag.style.setProperty('--lift', `${siteLift = spot.lift}px`);
  const transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
  if (ui.siteFlag.style.transform !== transform) ui.siteFlag.style.transform = transform;
}

const OVER_SKIP = 76; // px from the bottom, clear of the button that hurries the rival

// A phone shows the news at the top of the board. placeToast keeps it off the
// bar, the open card and the selected unit or city; with no room left it is
// not shown (the event log has it). It runs with every frame, since the board
// moves under the message.
function placeMessages() {
  noticeBox = null;
  const node = liveNotice();
  if (!node) {
    if (noticeQueue.length) showQueuedNotice();
    return;
  }
  if (cardHasTheScreen()) {
    dismissNotice(node);
    return;
  }
  if (!compactHud()) {
    if (ui.toasts.style.cssText) ui.toasts.style.cssText = '';
    return;
  }
  const { style } = ui.toasts;
  if (aiTurnRunning()) {
    // The top is the rival's strip now, and the middle is what there is to see.
    const up = arenaWrap.clientWidth > arenaWrap.clientHeight ? 9 : OVER_SKIP;
    style.visibility = '';
    style.transform = `translate(9px, ${arenaWrap.clientHeight - node.offsetHeight - up}px)`;
    return;
  }
  const jobs = ['unit', 'city', 'place'].map(kind => activeRenderer?.anchorClient && cardJob(kind, activeRenderer)).filter(Boolean);
  const cards = jobs.map(job => boxOf(job.node)).filter(Boolean).map((box, i) => ({ ...box, y: box.y - jobs[i].args.rise, h: box.h + jobs[i].args.rise }));
  const spot = placeToast({
    boxW: arenaWrap.clientWidth,
    boxH: arenaWrap.clientHeight,
    w: node.offsetWidth,
    h: node.offsetHeight,
    avoid: [...measureHud().fixed, ...cards, ...jobs.map(job => job.args.body), boxOf(ui.setupCard)],
  });
  style.visibility = spot ? '' : 'hidden';
  if (!spot) return;
  style.transform = `translate(${spot.x}px, ${spot.y}px)`;
  noticeBox = { x: spot.x, y: spot.y, w: node.offsetWidth, h: node.offsetHeight };
}

// Moves the map by dx, dy CSS px; (x, y) is where the moved point ends up,
// relative to the map. The 2D camera may go past its usual limits here, so
// a city at the edge of the island can still be shown with its card.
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

// When a card has no clean spot next to its unit or city, the map slides just
// enough to make one.
export function makeRoom(kind) {
  const r = activeRenderer;
  if (!r?.anchorClient) return;
  // A tilted board does not slide by exactly the same px everywhere: once more
  // if the first slide fell short.
  for (let i = 0; i < 2; i += 1) {
    const job = cardJob(kind, r);
    if (!job) return;
    const by = roomFor(job.args);
    if (!by) return;
    panMapBy(by.dx, by.dy, job.args.foot.x + by.dx, job.args.foot.y + by.dy);
  }
}

export function syncAiProviderConfigFromUi() {
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  if (state.aiOpponent.provider === 'heuristic') {
    state.aiOpponent.connectionState = t('room.ai.ready');
  } else {
    state.aiOpponent.connectionState = t('room.ai.set', { ai: aiProviderLabel() });
  }
  syncUi();
}

export async function testAiProviderConnection() {
  syncAiProviderConfigFromUi();
  const sampleUnit = state.bots.find(unit => unit.alive) || state.humans.find(unit => unit.alive);
  if (!sampleUnit) {
    state.aiOpponent.connectionState = t('room.ai.nobody');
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
    state.aiOpponent.connectionState = t(action ? 'room.ai.answered' : 'room.ai.reached', { ai: aiProviderLabel(provider.id) });
  } catch (error) {
    state.aiOpponent.connectionState = t('room.ai.failed', { why: error instanceof Error ? error.message : String(error) });
  }
  syncUi();
}

// Input of the game page (M10 split of game.js): selection and the click
// path, pointer and touch gestures, the keyboard, and the listeners of every
// control. initInput() registers the listeners once, at boot.

import { conquerTileBlocker, isCivilian } from './empire.js';
import { drawTo, markAt, signBlocker } from './obra.js';
import { closePlace, openPlace, placeBeside, placeOpen, takeWayAt } from './hallazgo.js';
import { isOpen, placeName as findName } from './lugares.js';
import { askMark, askName, askSign, closeWords, initWords, pickFlag, wordsOpen } from './renglon.js';
import { hexDistance, key } from './hex.js';
import {
  besiegedNow,
  BARBARIAN,
  CAMP_REWARD,
  combatPreview,
  improveBlocker,
  movesLeftOf,
  SIEGE,
  siegeLeft,
  siegeMax,
} from './rules.js';
import { isBridge, isWorking } from './terrain-work.js';
import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { nextIdleUnit, tapMeaning } from './context-actions.js';
import { inSentence, modelOptions, modeName, rivalId } from './rival-labels.js';
import { tapIsStale } from './phone-hud.js';
import { createGestureRecognizer } from './gestures.js';
import { toggleFast, walkDuration } from './motion.js';
import { capital, cityName, givesText, t } from './textos.js';
import { herdAt } from './fauna.js';
import {
  addToQueue,
  aiName,
  aiPacing,
  aiProviderLabel,
  audioSettings,
  autoPlay,
  barbarianTargetAt,
  buildProofSnapshot,
  canUnitAttack,
  captureCell,
  citiesOf,
  DEFAULT_MODEL,
  drawnOn,
  emitGameEvent,
  endPlayerTurn,
  foundCity,
  getCampAt,
  getCellUnit,
  getCityAt,
  getCityById,
  getNeighbors,
  getRaiderAt,
  getSelectedHuman,
  haltUnit,
  handicapRecord,
  humanReach,
  improveReasonText,
  isIdleHumanCity,
  isUnderWay,
  justHanded,
  knownCityAt,
  knownPlaceAt,
  lineLeft,
  LLM_MODELS,
  modText,
  motion,
  movesText,
  noWayText,
  onMapSettingChange,
  placeFor,
  playAction,
  removeFromQueue,
  resetArena,
  roundInFlight,
  routeTo,
  seenItAll,
  sendUnit,
  sendWork,
  setAudioSettings,
  setAutoPlay,
  setMotion,
  sideLabel,
  siegeBlocker,
  skipAnimation,
  startGame,
  startInFlight,
  state,
  stopMatch,
  studyTech,
  StellarGameService,
  unitName,
  usesLlmProvider,
  whoIs,
  workPlan,
} from './game.js';
import {
  activeRenderer,
  arenaWrap,
  centerOnSelection,
  fitCamera,
  groundAtClient,
  HEX_SIZE,
  hexAtClient,
  hexToClient,
  invalidate,
  KEY_PAN_PX,
  ROTATE_STEP,
  setZoom,
  switchRenderer,
  TILT_STEP,
} from './render.js';
import {
  focusHex,
  applyBudgetFromUi,
  canPickResearch,
  closeSetup,
  compactHud,
  dockShownAt,
  endCardOpen,
  exportProofs,
  focusBriefingItem,
  goalsExpanded,
  hideBanner,
  log,
  makeRoom,
  onDrawerToggle,
  onFeedToggle,
  openResearchMenu,
  openSetup,
  pickFeedSide,
  readVictoryToggles,
  setGoalsExpanded,
  setLogFilter,
  showBanner,
  syncAiProviderConfigFromUi,
  renderDraft,
  syncUi,
  testAiProviderConnection,
  ui,
} from './ui.js';

// Selecting a city opens its card over the map (and drops any unit
// selection, whose card would sit in the same place).
export function selectCity(city) {
  if (city) closePlace();
  state.selectedCityId = city ? city.id : null;
  state.cityCardId = city ? city.id : null;
  if (city) {
    state.humans.forEach(u => { u.selected = false; });
    state.selectedUnitId = null;
    state.captureMode = false;
    state.goTo = false;
    dropDraft();
  }
  syncUi();
  if (city) makeRoom('city');
}

function closeCityCard() {
  state.cityCardId = null;
  syncUi();
}

export function selectUnit(unit, { center = false } = {}) {
  dropCursor();
  closePlace();
  state.humans.forEach(u => { u.selected = false; });
  unit.selected = true;
  state.selectedUnitId = unit.id;
  state.captureMode = false;
  state.goTo = false;
  dropDraft();
  state.cityCardId = null;
  const cityThere = getCityAt(unit.q, unit.r);
  state.selectedCityId = cityThere ? cityThere.id : null;
  emitGameEvent('unit.selected', { side: 'human' });
  syncUi();
  if (center) centerIfOffscreen(unit.q, unit.r);
  makeRoom('unit');
}

// Brings a hex into view only when it sits near the edge of the map or off
// it, so cycling units does not jerk the camera around.
export function centerIfOffscreen(q, r) {
  const r3 = activeRenderer;
  if (!r3?.anchorClient) return;
  const a = r3.anchorClient(q, r, 0);
  const w = arenaWrap.clientWidth;
  const h = arenaWrap.clientHeight;
  const inside = a && a.visible && a.x > w * 0.15 && a.x < w * 0.85 && a.y > h * 0.2 && a.y < h * 0.8;
  if (!inside) r3.camera.centerOnHex(q, r);
}

// What a tap on this hex means right now (context-actions.js tapMeaning).
function meaningOf(q, r) {
  const me = getSelectedHuman();
  const mate = getCellUnit(q, r, 'human');
  const city = knownCityAt(q, r);
  const self = !!me && me.q === q && me.r === r;
  const cell = state.mapByKey[key(q, r)];
  return tapMeaning({
    me: me && { acted: !!me.acted, canAttack: canUnitAttack(me), working: isWorking(me) },
    goTo: state.goTo,
    claiming: state.captureMode,
    self,
    dist: me ? hexDistance(me.q, me.r, q, r) : Infinity,
    mate: mate && !self ? { acted: !!mate.acted } : null,
    foe: !!foeSeenAt(q, r),
    city: city ? (city.owner === 'human' ? 'own' : 'rival') : null,
    // A hex nobody has seen does not give away what it is; over a bridge one
    // walks, and to a fallen one one goes.
    water: cell?.terrain === 'water' && hexSeen(q, r) && !isBridge(drawnOn().mapByKey[key(q, r)]) && !knownPlaceAt(q, r),
    place: me ? isOpen(knownPlaceAt(q, r)) : !!knownPlaceAt(q, r),
  });
}

function hexSeen(q, r) {
  return !state.fog?.human || state.fog.human.seen.has(key(q, r));
}

// spot: { dx, dz }, where inside the hex the tap fell (null when unknown).
function handlePlayerCellClick(cell, spot = null) {
  const { q, r } = cell;
  if (wordsOpen() === 'pick' && canGiveOrders()) {
    askMark(q, r);
    return;
  }
  if (draftNow()) {
    tapDraft(cell);
    return;
  }
  if (!canGiveOrders()) {
    // Outside the player's turn a click only inspects cities.
    const city = knownCityAt(q, r);
    if (city) selectCity(city);
    else if (state.cityCardId != null) closeCityCard();
    return;
  }
  const unit = getSelectedHuman();
  switch (meaningOf(q, r)) {
    case 'select': selectUnit(getCellUnit(q, r, 'human')); return;
    case 'city': selectCity(knownCityAt(q, r)); return;
    case 'place': openPlace(knownPlaceAt(q, r), unit); return;
    case 'go': goWithSelected(cell, spot); return;
    case 'besiege': besiegeWithSelected(knownCityAt(q, r)); return;
    case 'release':
      // One thing at a time: first the picker, then the unit.
      if (state.goTo) armGoTo(false);
      else deselectAll();
      return;
    case 'unarmed': log(t('why.unarmed', { who: whoIs(unit) }), 'warn'); return;
    case 'claim': captureCell(unit, cell); break;
    case 'attack':
      playAction({ type: 'attack', unitId: unit.id, targetId: foeSeenAt(q, r).id });
      buzz();
      break;
    default:
      // A tap on open ground closes whatever card is open, and on a sign or a flag
      // it opens its words.
      if (state.cityCardId != null) deselectAll();
      else if (markAt(state, q, r)) askMark(q, r);
      return;
  }
  syncUi();
}

// A short tick in the hand when an order is taken, on the devices that can.
const BUZZ_MS = 8;
function buzz() {
  try { navigator.vibrate?.(BUZZ_MS); } catch { /* not allowed here */ }
}

// ---- Going places ----------------------------------------------------------
// A tap on the map with somebody selected sends them there, however far
// (game.js sendUnit). Go to is the same order with the finger off the board:
// the map can be moved first, and the next tap is the place whatever is on it.

function armGoTo(on = !state.goTo) {
  const unit = getSelectedHuman();
  if (on && (!unit || !canGiveOrders())) return;
  state.goTo = !!on;
  dropDraft();
  if (on) state.captureMode = false;
  syncUi();
}

function goWithSelected(cell, spot = null) {
  const unit = getSelectedHuman();
  if (!unit || !canGiveOrders()) return;
  const seen = hexSeen(cell.q, cell.r);
  const place = placeFor(unit, cell);
  const out = place ? sendUnit(unit, place, { spot: seen ? spot : null }) : { ok: false };
  if (!out.ok || (out.stop === 'arrived' && out.path.length === 1)) {
    // The order stays open: the next tap can be a better place.
    log(out.ok ? t('why.there') : noWayText(unit, cell), 'warn', { kind: 'move', side: 'human' });
    return;
  }
  state.goTo = false;
  // The board shows the trip now, not where the mouse was left.
  hovered = null;
  if (!seen) log(t('why.unseen'), '', { kind: 'move', side: 'human', toast: true });
  buzz();
  syncUi();
  // It was sent to a place and it is there already: once it has walked, its card.
  const find = !out.stop || out.stop === 'arrived' ? knownPlaceAt(cell.q, cell.r) : null;
  if (find && placeBeside(unit)?.id === find.id) {
    setTimeout(() => {
      if (getSelectedHuman()?.id === unit.id && !unit.acted && canGiveOrders() && !placeOpen()) openPlace(find, unit);
    }, Math.min(1400, walkDuration(out.path, motion)));
  }
}

function exploreWithSelected() {
  const unit = getSelectedHuman();
  if (!unit || unit.acted || !canGiveOrders()) return;
  if (seenItAll(unit)) {
    log(t('order.explore.done'), 'warn', { kind: 'move', side: 'human' });
    return;
  }
  state.goTo = false;
  state.captureMode = false;
  hovered = null;
  sendUnit(unit, null, { kind: 'explore' });
  buzz();
  syncUi();
}

// ---- Drawing a work (obra.js) -------------------------------------------------
// A Worker's road or fence is drawn over the map: a finger or the left button
// draws, a tap goes as far as the hex tapped, and the arrows draw hex by hex. What
// was drawn can be drawn over until Do it, or Enter, sends the Worker. state.draft:
// { unitId, work, line, plan, touched }, plan being what obra.planRoad says of it.

/** What is being drawn now, or null. It goes with whoever it was for. */
export function draftNow() {
  if (!state.draft) return null;
  if (state.draft.unitId === state.selectedUnitId && canGiveOrders()) return state.draft;
  dropDraft();
  return null;
}

function dropDraft() {
  if (!state.draft) return;
  state.draft = null;
  pencil = null;
  gestures.setDrawing(false);
  arenaWrap.classList.remove('drawing');
  dropCursor();
  invalidate();
}

let pencil = null; // where the hand was last, in client px

function setLine(line, { touched = true } = {}) {
  const { draft } = state;
  if (touched && line === draft.line) return false;
  const unit = getSelectedHuman();
  if (touched && line.length > draft.line.length) {
    emitGameEvent('touch.route');
    buzz();
  }
  state.draft = { ...draft, line, touched: touched || draft.touched, plan: workPlan(unit, line, draft.work) };
  return true;
}

function startDraft(work) {
  const unit = getSelectedHuman();
  if (!unit || unit.unitType !== 'worker' || isWorking(unit)) {
    log(t('why.pick.worker'), 'warn');
    return;
  }
  if (!canGiveOrders()) return;
  // The same order again puts the pencil down.
  if (draftNow()?.work === work) {
    dropDraft();
    syncUi();
    return;
  }
  dropDraft();
  state.goTo = false;
  state.captureMode = false;
  hovered = null;
  // The one it left half way is still on the paper.
  const left = lineLeft(unit);
  const goes = left?.work === work;
  state.draft = { unitId: unit.id, work, line: [], touched: false, plan: null };
  setLine(goes ? left.line : [{ q: unit.q, r: unit.r }], { touched: goes });
  gestures.setDrawing(true);
  arenaWrap.classList.add('drawing');
  syncUi();
}

const sameHex = (a, b) => a.q === b.q && a.r === b.r;

// Where a stroke begins: over the line it goes on from there; away from it, a line
// nobody has touched yet starts afresh.
function strokeFrom(hex) {
  const { line, touched, work } = state.draft;
  const at = line.findIndex(one => sameHex(one, hex));
  if (at >= 0) setLine(at < line.length - 1 ? line.slice(0, at + 1) : line);
  else if (touched || hexDistance(line[0].q, line[0].r, hex.q, hex.r) === 1) setLine(drawTo(drawnOn(), line, hex, { work }));
  else {
    const fresh = drawTo(drawnOn(), [], hex, { work });
    if (fresh.length) setLine(fresh);
  }
}

// The hand goes over the board: every hex on the way, however fast it goes.
const STROKE_PX = 9;
function drawStroke({ phase, x, y }) {
  if (!draftNow()) return;
  const before = state.draft.line;
  if (phase === 'start') {
    pencil = { x, y };
    const hex = groundAtClient(x, y);
    if (hex) strokeFrom(hex);
  } else if (phase === 'move' && pencil) {
    const from = pencil;
    const steps = Math.min(60, Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / STROKE_PX)));
    for (let i = 1; i <= steps; i += 1) {
      const hex = groundAtClient(from.x + ((x - from.x) * i) / steps, from.y + ((y - from.y) * i) / steps);
      if (hex && !sameHex(hex, state.draft.line.at(-1))) setLine(drawTo(drawnOn(), state.draft.line, hex, { work: state.draft.work }));
    }
    pencil = { x, y };
  } else pencil = null;
  if (state.draft.line === before) return;
  renderDraft();
  invalidate();
}

function tapDraft(hex) {
  const { line, touched, work } = state.draft;
  // The first tap says where to: the line goes there from the Worker.
  setLine(drawTo(drawnOn(), line, hex, { work, tap: touched || line.length > 1 }));
  syncUi();
}

function confirmDraft() {
  const draft = draftNow();
  if (!draft) return;
  if (!draft.plan) {
    log(t('why.draw.none'), 'warn');
    return;
  }
  const unit = getSelectedHuman();
  const out = sendWork(unit, draft.line, draft.work);
  dropDraft();
  if (out.ok) {
    emitGameEvent('work.started', { side: 'human' });
    buzz();
  }
  syncUi();
}

function rubDraft() {
  const { line } = state.draft;
  if (line.length < 2) return;
  setLine(line.slice(0, -1));
  syncUi();
}

// The place beside the selected unit (hallazgo.js).
function visitWithSelected({ focus = false } = {}) {
  const unit = getSelectedHuman();
  const place = unit && canGiveOrders() ? placeBeside(unit) : null;
  if (place) openPlace(place, unit, { focus });
}

// ---- Signs and flags (renglon.js) ----

function signWithSelected() {
  const unit = getSelectedHuman();
  if (!unit || !canGiveOrders()) return;
  const why = unit.unitType !== 'worker' ? 'not-a-worker' : unit.acted ? 'acted' : signBlocker(state, unit);
  if (why) log(t({ 'not-a-worker': 'why.pick.worker', acted: 'words.no.already-acted', 'city-tile': 'words.no.city-tile' }[why] || 'words.no.no'), 'warn');
  else {
    dropDraft();
    askSign(unit);
  }
}

let planting = false; // the arrows and the next tap pick where a flag goes

export function setPlanting(on) {
  planting = !!on;
  if (on) {
    state.goTo = false;
    state.captureMode = false;
    dropDraft();
  }
  dropCursor();
  arenaWrap.classList.toggle('drawing', planting);
}

// Ends the trip of the selected unit; it stays selected, free for anything.
function haltSelected() {
  const unit = getSelectedHuman();
  if (!unit || !canGiveOrders()) return;
  state.goTo = false;
  if (haltUnit(unit)) buzz();
  syncUi();
}

// One blow of a siege. It has its own tap because it costs HP.
function besiegeWithSelected(city = null) {
  const unit = getSelectedHuman();
  if (!unit || !canGiveOrders()) return;
  const target = city || getNeighbors(unit.q, unit.r).map(n => knownCityAt(n.q, n.r)).find(c => c && c.owner !== 'human') || null;
  const why = siegeBlocker(unit, target);
  if (why) {
    log(why, 'warn', { kind: 'combat', side: 'human' });
    return;
  }
  const result = playAction({ type: 'move', unitId: unit.id, q: target.q, r: target.r });
  if (!result.ok) log(t('why.siege.held'), 'warn', { kind: 'combat', side: 'human' });
  else buzz();
  syncUi();
}

function foundCityWithSelected() {
  const selected = getSelectedHuman();
  if (!selected || selected.unitType !== 'settler') {
    log(t('why.pick.settler'), 'warn');
    return;
  }
  if (state.matchMode !== 'human-vs-llm' || !state.inMatch || state.phase !== 'player') return;
  // A new city opens its card right away: the next thing to do is pick
  // what it builds.
  if (foundCity(selected)) state.cityCardId = state.selectedCityId;
  syncUi();
}

// A worker's order: start a road, farm or mine on its hex (rules.js checks
// it again). The worker stays selected so its card shows the job.
function improveWithSelected(id) {
  const selected = getSelectedHuman();
  if (!selected || selected.unitType !== 'worker') {
    log(t('why.pick.worker'), 'warn');
    return false;
  }
  if (!canGiveOrders() || selected.acted) return false;
  const reason = improveBlocker(state, selected, id, 'human');
  if (reason) {
    log(improveReasonText(id, reason), 'warn');
    return false;
  }
  const result = playAction({ type: 'improve', unitId: selected.id, improvement: id });
  if (!result.ok) {
    log(improveReasonText(id, result.reason), 'warn');
    return false;
  }
  state.captureMode = false;
  emitGameEvent('work.started', { side: 'human' });
  syncUi();
  return true;
}

// Keys I and T: the farm or the mine, whichever this hex takes, or a watchtower.
function improveKeyTarget(unit) {
  const fits = ['farm', 'mine'].filter(id => !improveBlocker(state, unit, id, 'human'));
  return fits[0] || (state.mapByKey[key(unit.q, unit.r)]?.terrain === 'hill' ? 'mine' : 'farm');
}

export function conquerTargetsFor(unit) {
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
    log(t('why.pick.anyone'), 'warn');
    return;
  }
  if (!state.captureMode && !conquerTargetsFor(selected)) {
    log(t('why.claim.none'), 'warn');
    return;
  }
  state.captureMode = !state.captureMode;
  state.goTo = false;
  log(t(state.captureMode ? 'news.claiming' : 'news.claiming.off'));
  syncUi();
}

export function canGiveOrders() {
  return state.inMatch && state.phase === 'player' && state.matchMode === 'human-vs-llm' && !roundInFlight;
}

// A worker busy on a job is not idle, and neither is a unit on its way
// somewhere: both go on by themselves.
export function idleHumanUnits() {
  return state.humans.filter(u => u.alive && !u.acted && !isWorking(u) && !isUnderWay(u));
}

function selectNextUnit() {
  if (!canGiveOrders()) return;
  const next = nextIdleUnit(state.humans, state.selectedUnitId, isUnderWay);
  if (!next) {
    log(t('news.all.acted'));
    deselectAll();
    return;
  }
  selectUnit(next, { center: true });
}

// The next city, the ones with idle hands first and then round and round. Its
// card takes the focus: Tab goes into it, and the keys of the board go on.
function selectNextCity() {
  if (!canGiveOrders()) return;
  const own = citiesOf('human').sort((a, b) => Number(isIdleHumanCity(b)) - Number(isIdleHumanCity(a)));
  if (!own.length) return;
  const city = own[(own.findIndex(c => c.id === state.cityCardId) + 1) % own.length];
  dropCursor();
  centerIfOffscreen(city.q, city.r);
  selectCity(city);
  ui.cityCard.focus({ preventScroll: true });
}

// Wait: the unit skips this turn, and the next one that can act is picked.
function waitSelected() {
  const selected = getSelectedHuman();
  if (!selected || selected.acted || !canGiveOrders()) return;
  const result = playAction({ type: 'wait', unitId: selected.id });
  state.captureMode = false;
  // M8: waiting with every move left is resting: +25% defence, and it heals.
  const rests = result.events?.some(ev => ev.type === 'waited' && ev.fortified);
  log(t(rests ? 'news.rests' : 'news.rests.short', { who: whoIs(selected) }), '', { kind: 'move', side: 'human' });
  if (idleHumanUnits().length) selectNextUnit();
  else deselectAll();
}

// ---- Pointer input -------------------------------------------------------
// One input path for both renderers: pointer and wheel events on the map
// container go through gestures.js, and the intents go to the active
// renderer. A tap is picked by the renderer (q, r only) and then handled by
// handlePlayerCellClick, the one route from the map to the game rules.

export const gestures = createGestureRecognizer();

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
          if (!justHanded()) skipAnimation();
          break;
        }
        const hex = hexAtClient(intent.x, intent.y);
        const cell = hex ? state.mapByKey[key(hex.q, hex.r)] : null;
        if (!cell) break;
        // The spot inside the hex, where the unit will stand.
        const point = r.pointAt?.(intent.x, intent.y);
        handlePlayerCellClick(cell, point && point.q === hex.q && point.r === hex.r ? { dx: point.dx, dz: point.dz } : null);
        break;
      }
      case 'draw':
        drawStroke(intent);
        break;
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

// Desktop hover: what the tap would do on the hex under the mouse, and what is
// there. The board draws the route and its turns. Touch has no hover.
export const pathTip = document.getElementById('pathTip');

export function hidePathTip() {
  if (pathTip && !pathTip.hidden) pathTip.hidden = true;
}

let hovered = null; // the hex the mouse is on, or null

function hover(hex) {
  if (hovered?.q === hex?.q && hovered?.r === hex?.r) return;
  hovered = hex ? { q: hex.q, r: hex.r } : null;
  if (getSelectedHuman()) invalidate();
}

// The place the mouse is pointing at for the selected unit, or null when a tap
// there would not send it anywhere.
export function aimedHex(unit) {
  if (state.draft || placeOpen() || !hovered || !state.mapByKey[key(hovered.q, hovered.r)] || meaningOf(hovered.q, hovered.r) !== 'go') return null;
  return placeFor(unit, hovered);
}

// M8: what a hex holds that the player knows of, for the hover tip when no
// order applies: a camp in sight or remembered, a resource on a seen hex.
function hexInfoText(q, r) {
  const fog = state.fog?.human;
  const k = key(q, r);
  if (fog && !fog.seen.has(k)) return '';
  const visible = !fog || fog.visible.has(k);
  const camp = visible ? getCampAt(q, r) : null;
  if (camp) return t(getRaiderAt(q, r) ? 'tip.camp.guarded' : 'tip.camp', { hp: Math.max(0, Math.round(camp.hp)), max: camp.hpMax, n: CAMP_REWARD });
  if (!visible && fog?.camps?.[k]) return t('tip.camp.old');
  const find = knownPlaceAt(q, r);
  if (find) return findName(find);
  const herd = visible ? herdAt(state, q, r) : null;
  if (herd) return capital(t(`herd.${herd.kind}`));
  const cell = state.mapByKey[k];
  const def = cell?.resource ? RESOURCE_DEFS[cell.resource] : null;
  if (def) return t('tip.good', { what: t(`good.${cell.resource}`), gives: givesText(def.yields) });
  return '';
}

// What `attacker` would do to `target`, before it is done: 'Attack Robot: deals
// 18, counter 9 (hill, city)'. short: without the reasons, for one of several
// foes next door; way: on which side it is.
function previewText(attacker, target, { way = '', short = false } = {}) {
  const { preview } = combatPreview(state, attacker, target);
  const back = preview.kills ? t('fight.kills') : preview.defenderDamage > 0 ? t('fight.counter', { n: preview.defenderDamage }) : t('fight.none');
  const why = short ? '' : preview.modifiers.map(mod => modText(mod.label)).join(', ');
  return `${t('fight.attack', { foe: `${foeName(target)}${way ? ` (${way})` : ''}`, deal: preview.attackerDamage, back })}${why ? ` (${why})` : ''}`;
}

export const attackPreviewText = (attacker, target) => previewText(attacker, target);
export const attackPreviewShort = (attacker, target, way = '') => previewText(attacker, target, { way, short: true });

function foeName(target) {
  return target.unitType === 'camp' ? t('thing.camp') : target.kind === BARBARIAN ? t('thing.raider') : unitName(target);
}

// A visible enemy, raider or camp on (q, r) for the human side, or null.
export function foeSeenAt(q, r) {
  if (state.fog?.human && !state.fog.human.visible.has(key(q, r))) return null;
  return getCellUnit(q, r, 'bot') || barbarianTargetAt(q, r);
}

function pathTipText(q, r) {
  if (state.draft || planting || placeOpen()) return '';
  const sel = getSelectedHuman();
  if (!sel || !canGiveOrders() || state.captureMode) return state.inMatch ? hexInfoText(q, r) : '';
  const foe = foeSeenAt(q, r);
  switch (meaningOf(q, r)) {
    case 'attack': return attackPreviewText(sel, foe);
    case 'besiege': {
      const city = knownCityAt(q, r);
      return siegeBlocker(sel, city) || t('tip.siege', { city: cityName(city.name), left: siegeLeft(city, state.turn), max: siegeMax(city), blow: SIEGE.blow });
    }
    case 'go': {
      const place = placeFor(sel, { q, r });
      const route = place && routeTo(sel, place);
      if (!route) return noWayText(sel, { q, r });
      // The flag on the board says how many turns; this says the rest.
      const what = !foe ? hexInfoText(q, r) : foe.unitType === 'camp' ? t('tip.camp.next') : t('tip.foe.next', { who: foeName(foe) });
      return what || (route.turns === 1 ? stepsText(sel, route) : '');
    }
    default: return hexInfoText(q, r);
  }
}

// "2 of 3 moves", for a place in reach today.
function stepsText(unit, route) {
  const end = route.path[route.path.length - 1];
  const hex = humanReach(unit).get(key(end.q, end.r));
  return hex ? t('tip.moves', { a: movesText(hex.cost), b: movesText(movesLeftOf(unit)) }) : t('tip.today');
}

function updatePathTip(event) {
  if (!pathTip) return;
  // A mouse that did not move leaves the cursor of the keyboard alone.
  if (cursor && !event.movementX && !event.movementY) return;
  dropCursor();
  if (event.pointerType !== 'mouse' || event.buttons || !activeRenderer || !isMapSurface(event)) {
    hover(null);
    hidePathTip();
    return;
  }
  const hex = hexAtClient(event.clientX, event.clientY);
  hover(hex);
  showPathTip(hex ? pathTipText(hex.q, hex.r) : '', event.clientX, event.clientY);
}

function showPathTip(text, clientX, clientY) {
  if (!text) {
    hidePathTip();
    return;
  }
  const box = arenaWrap.getBoundingClientRect();
  pathTip.textContent = text;
  pathTip.hidden = false;
  const x = Math.min(clientX - box.left + 14, box.width - pathTip.offsetWidth - 4);
  const y = Math.max(4, clientY - box.top - 30);
  pathTip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

// ---- The cursor of the keyboard ------------------------------------------------
// With somebody selected the arrows point at a hex, starting from where it
// stands, and Enter does there what a tap would: go, attack, besiege, claim. The
// board draws the same route and the tip says the same words as for the mouse.

let cursor = null; // the hex, or null
let lane = null; // { across, at }: the line it keeps to while it goes one way

/** The hex the keyboard points at, or null. */
export function boardCursor() {
  return cursor && (getSelectedHuman() || planting) && canGiveOrders() ? cursor : null;
}

export function dropCursor() {
  if (!cursor) return;
  cursor = null;
  lane = null;
  hovered = null;
  pathTip?.removeAttribute('role');
  hidePathTip();
  invalidate();
}

// The neighbour that lies the way the arrow says, on the screen as it is turned
// now. The rows of the map are not straight up and down: it sways around the
// line it started from instead of drifting off it.
function neighbourToward(hex, dx, dy) {
  const from = hexToClient(hex.q, hex.r);
  if (!from) return null;
  const across = p => (dx ? p.y : p.x);
  // Off its line by more than it sways: somebody moved the map by hand.
  const moved = lane && Math.abs(across(from) - lane.at) > HEX_SIZE * state.camera.zoom * 1.8;
  if (!lane || moved || lane.across !== !!dx) lane = { across: !!dx, at: across(from) };
  let pick = null;
  let best = Infinity;
  for (const n of getNeighbors(hex.q, hex.r)) {
    const p = hexToClient(n.q, n.r);
    if (!p) continue;
    const far = Math.hypot(p.x - from.x, p.y - from.y) || 1;
    const ahead = ((p.x - from.x) * dx + (p.y - from.y) * dy) / far;
    if (ahead < 0.5) continue;
    const off = Math.abs(across(p) - lane.at) / far + (1 - ahead);
    if (off < best - 1e-6) { best = off; pick = { q: n.q, r: n.r }; }
  }
  return pick;
}

function moveCursor(dx, dy) {
  const draft = draftNow();
  const from = draft ? draft.line.at(-1) : cursor || getSelectedHuman() || getCityById(state.cityCardId) || citiesOf('human')[0];
  if (!from) return;
  // The map may have been left far away: it has to be on the screen to tell
  // which way is up.
  if (!hexToClient(from.q, from.r)) centerIfOffscreen(from.q, from.r);
  const next = neighbourToward(from, dx, dy);
  if (!next) return;
  // The pencil goes where the arrow says, or stays where it cannot.
  if (draft) {
    setLine(drawTo(drawnOn(), draft.line, next, { work: draft.work }));
    const end = state.draft.line.at(-1);
    if (sameHex(end, from)) lane = null;
    next.q = end.q;
    next.r = end.r;
    renderDraft();
  }
  cursor = next;
  hovered = next;
  const before = hexToClient(next.q, next.r);
  centerIfOffscreen(next.q, next.r);
  const at = hexToClient(next.q, next.r) || before;
  // The board moved under it, and its line with it.
  if (lane) lane.at += lane.across ? at.y - before.y : at.x - before.x;
  invalidate();
  pathTip?.setAttribute('role', 'status');
  // Under the hex, so what is on it stays in view.
  showPathTip(cursorText(next.q, next.r), at.x - 70, at.y + HEX_SIZE * state.camera.zoom + 36);
}

// What Enter would do, always in words: whoever plays with the keyboard may not
// see the board at all.
function cursorText(q, r) {
  if (state.draft || planting) {
    const there = knownCityAt(q, r);
    const what = there ? cityName(there.name) : groundName(q, r);
    const plan = state.draft?.plan;
    return plan ? t('cursor.draw', { what, n: plan.todo.length, turns: t('turns', { n: plan.turns }) }) : what;
  }
  const tip = pathTipText(q, r);
  const unit = getSelectedHuman();
  const city = knownCityAt(q, r);
  const ground = city ? cityName(city.name) : groundName(q, r);
  const mate = getCellUnit(q, r, 'human');
  switch (meaningOf(q, r)) {
    case 'attack':
    case 'besiege': return tip;
    case 'claim': return t('cursor.claim', { what: ground });
    case 'place': return t('cursor.place', { what: findName(knownPlaceAt(q, r)) });
    case 'select': return t('cursor.pick', { who: whoIs(mate, { hit: true }) });
    case 'city': return cityName(city.name);
    case 'go': {
      const place = placeFor(unit, { q, r });
      const route = place && routeTo(unit, place);
      return route?.turns ? t('cursor.go', { what: tip && route.turns > 1 ? tip : ground, turns: t('turns', { n: route.turns }) }) : tip || ground;
    }
    default: return tip || ground;
  }
}

// What the ground of a hex is, as far as the player knows.
function groundName(q, r) {
  if (!hexSeen(q, r)) return t('land.unseen');
  const cell = drawnOn().mapByKey[key(q, r)] || state.mapByKey[key(q, r)];
  return t(isBridge(cell) ? 'land.bridge' : `land.${cell.terrain}`);
}

function useCursor() {
  const cell = state.mapByKey[key(cursor.q, cursor.r)];
  dropCursor();
  if (cell) handlePlayerCellClick(cell);
}

// A touch tap on the map can open a card under the finger (a unit card with
// a fight preview is tall on a landscape phone); the browser's follow-up
// click must not press a button on that new card. Such a click comes within
// a moment and a few px of the tap, which no real second tap does.
let lastMapTouch = null;

// ---- Keyboard ------------------------------------------------------------
// Enter or E ends the turn, Esc deselects, WASD and arrows pan, G picks a
// place to go, X explores or stops, B founds a city, P opens the next city, + and - zoom, F fits, V
// toggles 2D/3D, M mutes. With somebody selected the arrows point at a hex and
// Enter gives the order there (moveCursor). In 3D: Shift +
// Left/Right or [ ] rotate, Shift + Up/Down or PageUp/PageDown tilt, N
// faces north. Never while a form control has focus.

const PAN_KEYS = {
  ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
  ArrowRight: [1, 0], d: [1, 0], D: [1, 0],
  ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
  ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
};

function deselectAll() {
  dropCursor();
  closePlace();
  state.humans.forEach(u => { u.selected = false; });
  state.selectedUnitId = null;
  state.captureMode = false;
  state.goTo = false;
  dropDraft();
  state.cityCardId = null;
  syncUi();
}

export function rotateView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.rotate(delta);
}

export function tiltView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.tilt(delta);
}

export function setDrawerOpen(open) {
  ui.panelDrawer.classList.toggle('open', open);
  ui.btnTogglePanel.setAttribute('aria-expanded', String(open));
  onDrawerToggle(open);
}

// An order for the selected unit: from its card, or from the main button of
// the phone's bottom bar.
function runUnitAction(id) {
  switch (id) {
    case 'goto': armGoTo(); break;
    case 'explore': exploreWithSelected(); break;
    case 'halt': haltSelected(); break;
    case 'besiege': besiegeWithSelected(); break;
    case 'found': foundCityWithSelected(); break;
    case 'conquer': toggleConquer(); break;
    case 'wait': waitSelected(); break;
    case 'next': selectNextUnit(); break;
    case 'close': deselectAll(); break;
    case 'sign': signWithSelected(); break;
    case 'visit': visitWithSelected(); break;
    case 'draft': confirmDraft(); break;
    case 'undraft': dropDraft(); syncUi(); break;
    default:
      if (id.startsWith('draw:')) startDraft(id.slice('draw:'.length));
      if (id.startsWith('improve:')) improveWithSelected(id.slice('improve:'.length));
  }
}

// A button that asks for a second tap: false the first time, when its label
// asks for it for a few seconds.
function confirmTap(button, ask, ms = 4000) {
  const label = button.dataset.label;
  const settle = () => {
    clearTimeout(button._confirm);
    button.textContent = button.dataset.label;
    delete button.dataset.label;
  };
  if (label) {
    settle();
    return true;
  }
  button.dataset.label = button.textContent;
  button.textContent = ask;
  button._confirm = setTimeout(settle, ms);
  return false;
}

export function initInput() {
  initWords();

  arenaWrap.addEventListener('pointerdown', event => {
    if (!isMapSurface(event)) return;
    try { arenaWrap.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
    applyIntents(gestures.down(gestureEvent(event)));
  });
  arenaWrap.addEventListener('pointermove', event => {
    applyIntents(gestures.move(gestureEvent(event)));
    updatePathTip(event);
  });
  arenaWrap.addEventListener('pointerleave', () => {
    hover(null);
    hidePathTip();
  });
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
  // The mouse a browser makes up after a touch would take the focus, and with it the
  // keyboard, from the form that very touch has just opened.
  arenaWrap.addEventListener('mousedown', event => { if (wordsOpen() && isMapSurface(event)) event.preventDefault(); });
  arenaWrap.addEventListener('pointercancel', event => applyIntents(gestures.cancel(gestureEvent(event))));
  arenaWrap.addEventListener('lostpointercapture', event => applyIntents(gestures.cancel(gestureEvent(event))));
  arenaWrap.addEventListener('wheel', event => {
    // Cards, the setup dialog and the sheets scroll on their own; the map zooms elsewhere.
    if (event.target instanceof Element && event.target.closest('.hud-card, .setup-card, .hoja')) return;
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

    if (event.key.startsWith('Arrow') && (getSelectedHuman() || planting) && canGiveOrders()) {
      moveCursor(...PAN_KEYS[event.key]);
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
        if (event.key === 'Enter' && draftNow()) {
          confirmDraft();
          return;
        }
        if (event.key === 'Enter' && boardCursor()) {
          useCursor();
          return;
        }
        dropCursor();
        if (ui.btnTurn.dataset.action === 'end' && !ui.btnTurn.disabled && !justHanded()) endPlayerTurn();
        return;
      case ' ':
        event.preventDefault();
        if (!event.repeat) selectNextUnit();
        return;
      case 'Escape':
        // The topmost thing first: the drawer, the end card, a picker, the
        // selection, then the goals details and the briefing.
        if (aiPacing()) skipAnimation();
        else if (wordsOpen()) closeWords();
        else if (placeOpen()) closePlace();
        else if (draftNow()) {
          dropDraft();
          syncUi();
        } else if (boardCursor()) dropCursor();
        else if (ui.panelDrawer.classList.contains('open')) setDrawerOpen(false);
        else if (endCardOpen) {
          hideBanner();
          syncUi();
        } else if (state.captureMode) toggleConquer();
        else if (state.goTo) armGoTo(false);
        else if (getSelectedHuman() || state.cityCardId != null) deselectAll();
        else if (goalsExpanded) setGoalsExpanded(false);
        return;
      case 'g':
      case 'G':
        if (!event.repeat) armGoTo();
        return;
      case 'x':
      case 'X':
        // The same place on the card: Explore, or Stop for one on its way.
        if (event.repeat) return;
        if (isUnderWay(getSelectedHuman())) haltSelected();
        else exploreWithSelected();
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
        if (canGiveOrders() && unit?.unitType === 'worker' && !event.repeat) startDraft('road');
        return;
      }
      case 'l':
      case 'L':
        if (canGiveOrders() && getSelectedHuman()?.unitType === 'worker' && !event.repeat) startDraft('fence');
        return;
      case 't':
      case 'T':
        if (canGiveOrders() && getSelectedHuman()?.unitType === 'worker' && !event.repeat) improveWithSelected('tower');
        return;
      case 'k':
      case 'K':
        if (event.repeat || getSelectedHuman()?.unitType !== 'worker') return;
        // Or the letter would be the first one of the sign.
        event.preventDefault();
        signWithSelected();
        return;
      case 'j':
      case 'J':
        if (event.repeat) return;
        event.preventDefault();
        // With a hex pointed at already, that is the one.
        if (boardCursor() && !draftNow()) {
          const at = boardCursor();
          dropCursor();
          askMark(at.q, at.r);
        } else pickFlag();
        return;
      case 'q':
      case 'Q':
        if (!event.repeat) visitWithSelected({ focus: true });
        return;
      case '1':
      case '2':
        if (!event.repeat && placeOpen()) takeWayAt(Number(event.key) - 1);
        return;
      case 'Backspace':
        if (draftNow()) rubDraft();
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
        // M9: N picks the next unit (like Space); Shift + N faces north in 3D
        // (and so does N when there are no orders to give).
        if (!event.shiftKey && canGiveOrders()) {
          if (!event.repeat) selectNextUnit();
          return;
        }
        if (activeRenderer?.kind === '3d') activeRenderer.camera.north();
        return;
      case 'p':
      case 'P':
        if (!event.repeat) selectNextCity();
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


  // The provider panel suggests the models on sale; any other can be typed. A
  // page that still carries the name of a retired one starts on the default.
  const suggestions = document.createElement('datalist');
  suggestions.id = 'aiModelList';
  suggestions.append(...modelOptions(LLM_MODELS).map(({ value, label }) => new Option(label, value)));
  ui.aiModelInput.after(suggestions);
  if (!LLM_MODELS[ui.aiModelInput.value]) ui.aiModelInput.value = DEFAULT_MODEL;
  const suggestModels = () => {
    if (ui.aiProviderSelect.value === 'proxy') ui.aiModelInput.setAttribute('list', suggestions.id);
    else ui.aiModelInput.removeAttribute('list');
  };
  suggestModels();

  ui.aiSelect.addEventListener('change', () => {
    state.selectedAI = rivalId(ui.aiSelect.value, state.selectedAI);
    syncUi();
    log(t('news.rival.pick', { who: inSentence(aiName({ style: true })) }), 'warn');
  });

  ui.aiProviderSelect.addEventListener('change', () => {
    if (ui.aiProviderSelect.value === 'proxy') {
      ui.aiEndpointInput.value = '/api/ai-opponent/decide';
      ui.aiModelInput.value = DEFAULT_MODEL;
    } else if (ui.aiProviderSelect.value === 'local-openai') {
      ui.aiEndpointInput.value = 'http://localhost:11434/v1';
      ui.aiModelInput.value = 'llama3.1';
    } else if (ui.aiProviderSelect.value === 'mcp') {
      ui.aiModelInput.value = 'decideTurn';
    }
    suggestModels();
    syncAiProviderConfigFromUi();
    log(t('news.provider', { who: aiProviderLabel() }), 'warn');
  });

  ui.aiEndpointInput.addEventListener('change', syncAiProviderConfigFromUi);
  ui.aiModelInput.addEventListener('change', syncAiProviderConfigFromUi);
  ui.btnTestAiProvider.addEventListener('click', testAiProviderConnection);

  ui.llmHumanSelect.addEventListener('change', () => {
    state.selectedHumanModel = rivalId(ui.llmHumanSelect.value, state.selectedHumanModel);
    syncUi();
    log(`${sideLabel('human')}: ${inSentence(aiName({ side: 'human', style: true }))}`, 'warn');
  });

  ui.modeSelect.addEventListener('change', () => {
    state.matchMode = ui.modeSelect.value;
    state.captureMode = false;
    state.goTo = false;
    syncUi();
    log(modeName(state.matchMode, usesLlmProvider()), 'warn');
  });

  ui.difficultySelect.addEventListener('change', () => {
    if (state.inMatch) {
      ui.difficultySelect.value = state.selectedDifficulty;
      return;
    }
    state.selectedDifficulty = ui.difficultySelect.value;
    state.handicap = handicapRecord();
    syncUi();
    log(`${t('more.difficulty')}: ${t(`level.${state.selectedDifficulty}`)}`, 'warn');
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
    log(t('news.wallet', { who: acc.address }), 'ok');
  });

  ui.btnStart.addEventListener('click', startGame);
  ui.btnSetupClose.addEventListener('click', closeSetup);
  ui.btnOpenSetup.addEventListener('click', openSetup);

  // The corner button: Start, End turn or Run round, as turnButtonModel says.
  ui.btnTurn.addEventListener('click', () => {
    if (ui.btnTurn.dataset.action === 'start') startGame();
    else if (ui.btnTurn.dataset.action === 'end' && !justHanded()) endPlayerTurn();
  });

  ui.dockChips.addEventListener('click', event => {
    const chip = event.target instanceof Element ? event.target.closest('[data-chip]') : null;
    if (!chip) return;
    const id = chip.dataset.chip;
    if (tapIsStale(id, dockShownAt, performance.now())) return;
    if (id === 'next') selectNextUnit();
    else if (id === 'show') centerOnSelection();
    else if (id.startsWith('act:')) runUnitAction(id.slice(4));
    else if (id === 'results') {
      showBanner(state.outcome, state.victory?.winner ?? null);
      syncUi();
    } else if (id === 'setup') openSetup();
    else if (id === 'skip') skipAnimation();
    else if (id === 'autoplay') setAutoPlay(!autoPlay);
    else if (id === 'move') {
      setMotion('full');
      syncUi();
    }
    else if (id.startsWith('city:')) {
      const city = getCityById(Number(id.slice(5)));
      if (city) {
        centerIfOffscreen(city.q, city.r);
        selectCity(city);
      }
    }
  });

  // The Opponent feed (M7): opening it marks lines read; tabs pick a side.
  ui.aiFeed.addEventListener('toggle', () => onFeedToggle());
  ui.aiFeedTabs.addEventListener('click', event => {
    const tab = event.target instanceof Element ? event.target.closest('[data-feed-side]') : null;
    if (!tab) return;
    pickFeedSide(tab.dataset.feedSide === 'human' ? 'human' : 'bot');
  });
  ui.aiBudgetCalls.addEventListener('change', applyBudgetFromUi);
  ui.aiBudgetSeconds.addEventListener('change', applyBudgetFromUi);

  ui.unitCardActions.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (button && !button.disabled) runUnitAction(button.dataset.action);
  });

  ui.btnCityClose.addEventListener('click', closeCityCard);
  // Pressed with the pointer, the keys go back to the board afterwards; with the
  // keyboard, to the button.
  const named = (button, who) => button.addEventListener('click', event => {
    if (event.detail) button.blur();
    askName(who());
  });
  named(ui.btnUnitName, getSelectedHuman);
  named(ui.btnCityName, () => getCityById(state.cityCardId));
  ui.btnFlag.addEventListener('click', () => {
    setDrawerOpen(false);
    pickFlag();
  });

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
    if (id && canPickResearch()) studyTech(id);
  });

  // A mouse click on a card or dock button gives the focus back to the page,
  // so the keyboard shortcuts keep working; keyboard presses keep the focus.
  ui.hud.addEventListener('click', event => {
    if (event.detail === 0) return;
    const button = event.target instanceof Element ? event.target.closest('button, summary') : null;
    if (button) button.blur();
  });

  ui.btnProof.addEventListener('click', async () => {
    const payload = buildProofSnapshot('manual');
    if (state.walletless) {
      log(t('news.proof.kept'), 'warn');
      syncUi();
      return;
    }
    const res = await StellarGameService.submit_zk_proof(payload);
    log(t('news.proof.sent', { id: res.proofId }), 'ok');
    syncUi();
  });

  ui.btnExportProofs.addEventListener('click', () => exportProofs());

  // M9: the goals strip, the briefing and the end screen.
  ui.goalsStrip.addEventListener('click', () => setGoalsExpanded(!goalsExpanded));
  ui.boardAlert.addEventListener('click', () => {
    if (ui.boardAlert.dataset.about === 'homeless') {
      const founder = state.humans.find(unit => unit.alive && unit.unitType === 'settler');
      if (founder) return selectUnit(founder, { center: true });
    }
    if (ui.boardAlert.dataset.about === 'siege') {
      const city = citiesOf('human').find(one => besiegedNow(one, state.turn));
      if (city) return focusHex(city.q, city.r);
    }
    setGoalsExpanded(true);
    setDrawerOpen(true);
    ui.goalsStrip.scrollIntoView({ block: 'nearest' });
  });
  ui.briefingList.addEventListener('click', event => {
    const item = event.target instanceof Element ? event.target.closest('[data-brief]') : null;
    if (!item) return;
    const index = Number(item.dataset.brief);
    // On a phone the menu closes so its subject shows on the board.
    if (compactHud() && !['research', 'goals'].includes(state.briefing?.[index]?.focus)) setDrawerOpen(false);
    focusBriefingItem(index);
    syncUi();
  });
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

  ui.btnEnd.addEventListener('click', () => {
    if (!state.inMatch || roundInFlight) return;
    // There is no way back into the match, so one stray tap does not end it.
    // Nobody wins one that is ended from the menu (ciclo.js endByHand).
    if (!confirmTap(ui.btnEnd, t('pause.end.again'))) return;
    stopMatch();
    // M10: on a phone the menu drawer covers the map, so it closes to show
    // the end card that just opened (desktop keeps it beside the card).
    if (compactHud()) setDrawerOpen(false);
  });

  ui.btnReset.addEventListener('click', () => {
    if (roundInFlight || startInFlight) return;
    resetArena();
  });

  ui.btnTogglePanel.addEventListener('click', () => {
    setDrawerOpen(!ui.panelDrawer.classList.contains('open'));
  });
  ui.btnCloseDrawer.addEventListener('click', () => setDrawerOpen(false));

  // On a phone the menu covers the board these act on, so it closes.
  for (const button of [ui.btnZoomIn, ui.btnZoomOut, ui.btnCenter, ui.btnRotateLeft, ui.btnRotateRight, ui.btnNorth]) {
    button.addEventListener('click', () => compactHud() && setDrawerOpen(false));
  }
  ui.btnZoomIn.addEventListener('click', () => setZoom(state.camera.zoom * 1.2));
  ui.btnZoomOut.addEventListener('click', () => setZoom(state.camera.zoom / 1.2));
  ui.btnFit.addEventListener('click', fitCamera);
  ui.btnCenter.addEventListener('click', centerOnSelection);
  ui.btnMotion?.addEventListener('click', () => setMotion(toggleFast(motion)));
  ui.motionSelect?.addEventListener('change', () => setMotion(ui.motionSelect.value));
  ui.logFilters?.addEventListener('click', event => {
    const chip = event.target instanceof Element ? event.target.closest('[data-filter]') : null;
    if (chip) setLogFilter(chip.dataset.filter);
  });

  ui.btnView2d.addEventListener('click', () => switchRenderer('2d', { persist: true }));
  ui.btnView3d.addEventListener('click', () => switchRenderer('3d', { persist: true }));
  ui.btnRotateLeft.addEventListener('click', () => rotateView(-ROTATE_STEP));
  ui.btnRotateRight.addEventListener('click', () => rotateView(ROTATE_STEP));
  ui.btnNorth.addEventListener('click', () => activeRenderer?.kind === '3d' && activeRenderer.camera.north());
}


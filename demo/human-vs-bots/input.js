// Input of the game page (M10 split of game.js): selection and the click
// path, pointer and touch gestures, the keyboard, and the listeners of every
// control. initInput() registers the listeners once, at boot.

import { conquerTileBlocker, isCivilian, unitDisplayName } from './empire.js';
import { findTech, selectResearch } from './tech-tree.js';
import { hexDistance, key } from './hex.js';
import {
  BARBARIAN,
  CAMP_REWARD,
  combatPreview,
  improveBlocker,
  movesLeftOf,
} from './rules.js';
import { isWorking, resourceYieldText } from './terrain-work.js';
import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { scoreBoard, scoreLeader } from './victory.js';
import { nextIdleUnit, tapAttacks } from './context-actions.js';
import { inSentence, modeName } from './rival-labels.js';
import { tapIsStale } from './phone-hud.js';
import { createGestureRecognizer } from './gestures.js';
import { toggleFast } from './motion.js';
import {
  addToQueue,
  aiName,
  aiPacing,
  aiProviderLabel,
  audioSettings,
  autoPlay,
  barbarianTargetAt,
  borderShares,
  buildProofSnapshot,
  canUnitAttack,
  captureCell,
  checkVictory,
  emitGameEvent,
  endPlayerTurn,
  finishMatch,
  foundCity,
  getCampAt,
  getCellUnit,
  getCityAt,
  getCityById,
  getNeighbors,
  getRaiderAt,
  getSelectedHuman,
  handicapRecord,
  humanReach,
  improveReasonText,
  knownCityAt,
  motion,
  movesText,
  onMapSettingChange,
  playAction,
  removeFromQueue,
  resetArena,
  roundInFlight,
  setAudioSettings,
  setAutoPlay,
  setMotion,
  sideLabel,
  skipAnimation,
  startGame,
  startInFlight,
  state,
  StellarGameService,
  unitName,
  usesLlmProvider,
} from './game.js';
import {
  activeRenderer,
  arenaWrap,
  centerOnSelection,
  fitCamera,
  KEY_PAN_PX,
  ROTATE_STEP,
  setZoom,
  switchRenderer,
  TILT_STEP,
} from './render.js';
import {
  applyBudgetFromUi,
  briefingOpen,
  canPickResearch,
  closeBriefing,
  closeFeed,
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
  positionFeedPanel,
  readVictoryToggles,
  setGoalsExpanded,
  setLogFilter,
  showBanner,
  syncAiProviderConfigFromUi,
  syncUi,
  testAiProviderConnection,
  ui,
} from './ui.js';

// Selecting a city opens its card over the map (and drops any unit
// selection, whose card would sit in the same place).
export function selectCity(city) {
  state.selectedCityId = city ? city.id : null;
  state.cityCardId = city ? city.id : null;
  if (city) {
    state.humans.forEach(u => { u.selected = false; });
    state.selectedUnitId = null;
    state.captureMode = false;
    closeFeed();
    log(`Selected ${city.name} (${sideLabel(city.owner)})`);
  }
  syncUi();
  if (city) makeRoom('city');
}

function closeCityCard() {
  state.cityCardId = null;
  syncUi();
}

export function selectUnit(unit, { center = false } = {}) {
  state.humans.forEach(u => { u.selected = false; });
  unit.selected = true;
  state.selectedUnitId = unit.id;
  state.captureMode = false;
  state.cityCardId = null;
  const cityThere = getCityAt(unit.q, unit.r);
  state.selectedCityId = cityThere ? cityThere.id : null;
  closeFeed();
  log(`Selected human ${unitName(unit)}`);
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
  // A garrison in its city is a target like any other: the tap attacks it
  // rather than opening the city's card.
  const attacking = !!cityOnCell && !!selectedBefore && tapAttacks({
    canAct: !selectedBefore.acted,
    canAttack: canUnitAttack(selectedBefore),
    picking: state.captureMode,
    foeSeen: !!foeSeenAt(cell.q, cell.r),
    distance: hexDistance(selectedBefore.q, selectedBefore.r, cell.q, cell.r),
  });
  // A second tap on a unit standing in its city opens the city.
  const throughUnit = !humanOnCell || humanOnCell.acted || humanOnCell.id === selectedBefore?.id;

  if (cityOnCell && !movingIntoCity && !attacking && !state.captureMode && throughUnit) {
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

export function canGiveOrders() {
  return state.inMatch && state.phase === 'player' && state.matchMode === 'human-vs-llm' && !roundInFlight;
}

// A worker busy on a job is not idle: it keeps working on its own.
export function idleHumanUnits() {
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

// Desktop hover: the cost of moving the selected unit to the hex under the
// mouse, or "Attack" over an enemy in reach. Touch has no hover.
export const pathTip = document.getElementById('pathTip');

export function hidePathTip() {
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
export function attackPreviewText(attacker, target) {
  const { text } = combatPreview(state, attacker, target);
  return `Attack ${foeName(target)}: ${text}`;
}

// The short form, one per foe when several are next to the unit:
// "Attack Raider (upper left): deals 16, counter 8".
export function attackPreviewShort(attacker, target, way = '') {
  const { preview } = combatPreview(state, attacker, target);
  const back = preview.kills ? 'destroys it' : preview.defenderDamage > 0 ? `counter ${preview.defenderDamage}` : 'no counter';
  return `Attack ${foeName(target)}${way ? ` (${way})` : ''}: deals ${preview.attackerDamage}, ${back}`;
}

function foeName(target) {
  return target.unitType === 'camp' ? 'raider camp' : target.kind === BARBARIAN ? 'Raider' : unitName(target);
}

// A visible enemy, raider or camp on (q, r) for the human side, or null.
export function foeSeenAt(q, r) {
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

export function rotateView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.rotate(delta);
}

export function tiltView(delta) {
  if (activeRenderer?.kind === '3d') activeRenderer.camera.tilt(delta);
}

export function setDrawerOpen(open) {
  ui.panelDrawer.classList.toggle('open', open);
  ui.btnTogglePanel.textContent = open ? 'Close' : 'Menu';
  ui.btnTogglePanel.setAttribute('aria-expanded', String(open));
  onDrawerToggle(open);
}

// An order for the selected unit: from its card, or from the main button of
// the phone's bottom bar.
function runUnitAction(id) {
  switch (id) {
    case 'found': foundCityWithSelected(); break;
    case 'conquer': toggleConquer(); break;
    case 'wait': waitSelected(); break;
    case 'next': selectNextUnit(); break;
    case 'close': deselectAll(); break;
    default:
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

  arenaWrap.addEventListener('pointerdown', event => {
    // A press anywhere outside the open feed closes it. On the map itself that
    // press only closes the feed, so a dismissing tap never moves a unit.
    // (On a phone the feed is a section of the menu, not a panel over the map.)
    if (ui.aiFeed.open && !compactHud() && !(event.target instanceof Element && event.target.closest('#aiFeed'))) {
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
    // '' is the model typed by hand, which is asked for already.
    if (!ui.aiSelect.value) return;
    state.selectedAI = ui.aiSelect.value;
    if (['heuristic', 'proxy'].includes(state.aiOpponent.provider)) {
      ui.aiModelInput.value = state.selectedAI;
      state.aiOpponent.model = state.selectedAI;
    }
    syncUi();
    log(`Rival: ${inSentence(aiName({ style: true }))}`, 'warn');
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
    log(`${sideLabel('human')}: ${inSentence(aiName({ side: 'human', style: true }))}`, 'warn');
  });

  ui.modeSelect.addEventListener('change', () => {
    state.matchMode = ui.modeSelect.value;
    state.captureMode = false;
    syncUi();
    log(`Mode: ${modeName(state.matchMode, usesLlmProvider())}`, 'warn');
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
  ui.aiFeedClose?.addEventListener('click', event => closeFeed({ focusPill: event.detail === 0 }));
  window.addEventListener('resize', () => positionFeedPanel());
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
    const button = event.target instanceof Element ? event.target.closest('button, summary') : null;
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
  ui.boardAlert.addEventListener('click', () => {
    setGoalsExpanded(true);
    setDrawerOpen(true);
    ui.goalsStrip.scrollIntoView({ block: 'nearest' });
  });
  ui.btnBriefingClose.addEventListener('click', () => closeBriefing());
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

  ui.btnEnd.addEventListener('click', async () => {
    if (!state.inMatch || roundInFlight) return;
    // There is no way back into the match, so one stray tap does not end it.
    if (!confirmTap(ui.btnEnd, 'Tap again to end')) return;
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
    // M10: on a phone the menu drawer covers the map, so it closes to show
    // the end card that just opened (desktop keeps it beside the card).
    if (compactHud()) setDrawerOpen(false);
    if (state.walletless) log(`Practice match ended (walletless): ${ahead ? `${ahead} ahead` : 'level'}`, 'ok');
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


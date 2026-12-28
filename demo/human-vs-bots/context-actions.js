// Pure helpers for the in-map controls: the action card over the selected
// unit, the turn button in the corner of the map and the city card. No DOM
// and no game state here; game.js passes plain values in and renders what
// comes back, so node tests cover the decisions.

import { t } from './textos.js';

export const UNIT_ACTION_IDS = Object.freeze(['goto', 'visit', 'explore', 'halt', 'found', 'improve', 'draw', 'sign', 'conquer', 'besiege', 'wait', 'next', 'close']);

const turnsText = n => t('turns', { n });
const say = id => t(`order.${id}`);

// What a Worker does: what works the land, what is drawn over the board (obra.js),
// and the key of each one, in the order the card shows them.
const DIGS = Object.freeze(['farm', 'mine']);
const DRAWN = Object.freeze(['road', 'fence']);
const WORK_KEYS = Object.freeze([['road', 'R'], ['farm', 'I'], ['mine', 'I'], ['fence', 'L'], ['tower', 'T']]);

// The card over the selected unit.
// unit: { name, kind, unitType, acted, hpPct }
// canPlay: the player's turn of a human vs LLM match is running
// foundReason: null when a city can be founded here, else the reason text
// conquerTargets: adjacent tiles this unit could conquer
// captureMode: the conquer picker is on
// goTo: the Go to picker is on
// order: the standing order it is on, { kind: 'go' | 'explore' | 'work', turns,
// waiting }, the turns it still has to walk, and whether its own people hold it up
// (game.js orderOf); a drawn work also has { work, done, total }
// find: null, or { name }: a place of the island it can see to from here
// stays: turns it is still busy where it is, seeing to one, called staysAt
// sign (workers): undefined, or { reason }, null when one can be put up here
// siege: the empty rival city next to a soldier, { name, left, max, blow,
// reason }, reason null when it can be besieged now
// otherIdle: other units that can still act this turn
// improvements (workers): [{ id, label, a, turns, reason, effect }] for this
// hex, reason null when it can be built here
// task (workers): the job in progress { label, a, turnsLeft }; a is the label
// with its article, for the middle of a sentence
// explored: it went looking and there is nothing new left that it can get to
//
// The orders come in the order the card shows them: where to go first, then
// what the unit is for, then rest.
export function unitCardModel({ unit, canPlay, foundReason = null, conquerTargets = 0, captureMode = false, goTo = false, order = null, siege = null, otherIdle = 0, improvements = [], task = null, explored = false, sign = undefined, find = null, stays = 0, staysAt = '' }) {
  if (!unit) return null;
  const settler = unit.unitType === 'settler';
  const worker = unit.unitType === 'worker';
  const actions = [];
  const buildable = improvements.filter(item => !item.reason);
  // Why the order this unit is for cannot be given here (a phone shows only
  // this line of the hint).
  let why = '';
  let hint;

  if (!canPlay) {
    hint = t('hint.wait');
  } else if (goTo) {
    hint = t('hint.goto');
  } else if (stays > 0) {
    hint = t(staysAt ? 'hint.stays.at' : 'hint.stays', { what: staysAt, turns: turnsText(stays) });
  } else if (find && !unit.acted) {
    hint = t('order.visit.why', { what: find.name });
  } else if (order?.kind === 'work') {
    hint = t('hint.work', { what: t(`thing.${order.work}`), done: order.done, total: order.total, turns: turnsText(Math.max(1, order.turns || 1)) });
  } else if (task && unit.acted) {
    hint = t('hint.working', { what: task.a || task.label, turns: turnsText(task.turnsLeft) });
  } else if (task) {
    hint = t('hint.working.go', { what: task.a || task.label, turns: turnsText(task.turnsLeft) });
  } else if (order?.waiting) {
    hint = t('hint.behind');
  } else if (order) {
    hint = order.kind === 'explore'
      ? t('hint.exploring')
      : t('hint.going', { turns: turnsText(Math.max(1, order.turns || 1)) });
  } else if (unit.acted) {
    hint = otherIdle > 0 ? t('hint.done.others', { n: otherIdle }) : t('hint.done');
  } else if (captureMode) {
    hint = t('hint.claim');
  } else if (siege) {
    hint = siege.reason || t('hint.siege', { city: siege.name, n: siege.left, blow: siege.blow });
  } else if (worker) {
    const best = buildable.find(item => DIGS.includes(item.id)) || buildable[0];
    hint = best
      ? t('hint.worker', { what: best.label, gives: best.effect })
      : t('hint.worker.no', { why: improvements.find(item => DIGS.includes(item.id))?.reason || t('hint.nothing') });
  } else if (settler) {
    hint = foundReason ? t('hint.settler.no', { why: foundReason }) : t('hint.settler');
  } else {
    hint = t('hint.fighter');
  }

  const halt = () => actions.push({ id: 'halt', label: say('halt'), enabled: true, reason: t(`order.halt.${order.kind}`), key: 'X' });
  // Somebody at work takes no orders, but a drawn work can be left at any time.
  if (canPlay && task && unit.acted && order?.kind === 'work') halt();
  if (canPlay && find && !unit.acted) actions.push({ id: 'visit', label: say('visit'), enabled: true, primary: true, reason: t('order.visit.why', { what: find.name }), key: 'Q' });
  if (canPlay && !(task && unit.acted)) {
    actions.push({
      id: 'goto',
      label: say('goto'),
      enabled: true,
      active: goTo,
      reason: t(goTo ? 'order.goto.on' : 'order.goto.why'),
      key: 'G',
    });
    if (order) halt();
    else if (!unit.acted && !task && !worker) {
      actions.push({ id: 'explore', label: say('explore'), enabled: !explored, reason: t(explored ? 'order.explore.done' : 'order.explore.why'), key: 'X' });
    }
  }
  if (canPlay && !unit.acted && !task) {
    if (settler) why = foundReason || '';
    else if (worker && !buildable.length) why = improvements.find(item => DIGS.includes(item.id))?.reason || t('hint.nothing');
    else if (siege) why = siege.reason || '';
    if (worker) {
      // Road first, then the farm or mine this terrain takes (only one of them
      // ever fits a hex, so both use the key I), and then what looks after the
      // land. A road and a fence are drawn on the board, so they always can.
      const shown = [...improvements].sort((a, b) => WORK_KEYS.findIndex(([id]) => id === a.id) - WORK_KEYS.findIndex(([id]) => id === b.id));
      for (const item of shown) {
        const drawn = DRAWN.includes(item.id);
        actions.push({
          id: `${drawn ? 'draw' : 'improve'}:${item.id}`,
          label: item.label,
          detail: turnsText(item.turns),
          enabled: drawn || !item.reason,
          primary: !item.reason && DIGS.includes(item.id) && !order,
          reason: drawn ? t(`order.draw.${item.id}`) : item.reason || item.effect,
          key: WORK_KEYS.find(([id]) => id === item.id)?.[1] || '',
        });
      }
      if (sign) actions.push({ id: 'sign', label: t('thing.sign'), enabled: !sign.reason, reason: sign.reason || t('order.sign'), key: 'K' });
      if (!order) actions.push({ id: 'explore', label: say('explore'), enabled: !explored, reason: t(explored ? 'order.explore.done' : 'order.explore.why'), key: 'X' });
    } else if (settler) {
      actions.push({ id: 'found', label: say('found'), enabled: !foundReason, primary: !foundReason, reason: foundReason || '', key: 'B' });
    } else if (siege && !captureMode) {
      actions.push({
        id: 'besiege',
        label: say('besiege'),
        detail: t('order.besiege.detail', siege),
        enabled: !siege.reason,
        primary: !siege.reason,
        reason: siege.reason || t('order.besiege.why', { city: siege.name, blow: siege.blow }),
        key: '',
      });
    } else {
      actions.push({
        id: 'conquer',
        label: say(captureMode ? 'cancel' : 'conquer'),
        enabled: captureMode || conquerTargets > 0,
        active: captureMode,
        reason: t(conquerTargets > 0 ? 'order.conquer.why' : 'order.conquer.no'),
        key: 'C',
      });
    }
    actions.push({ id: 'wait', label: say('wait'), enabled: true, reason: t('order.wait.why'), key: 'H' });
  }
  if (canPlay && otherIdle > 0) {
    actions.push({ id: 'next', label: say('next'), enabled: true, primary: !!unit.acted, reason: '', key: 'Space' });
  }
  // One main order per card: what is right here, before anything else.
  if (find) for (const action of actions) if (action.id !== 'visit') action.primary = false;
  actions.push({ id: 'close', label: say('close'), enabled: true, reason: '', key: 'Esc', icon: true });

  return {
    title: unit.name,
    side: unit.kind,
    hpPct: Math.max(0, Math.min(1, Number(unit.hpPct) || 0)),
    status: task ? 'working' : order ? 'going' : unit.acted ? 'done' : 'ready',
    hint,
    why,
    actions,
    task,
    order,
  };
}

// What a tap on a hex of the player's turn means. The hover preview asks the
// same question, so what the board draws is what the tap does.
// me: the selected unit, null or { acted, canAttack, working }
// goTo, claiming: the picker that is on
// self: the hex it stands on; dist: how far the hex is
// mate: null or { acted }, another unit of the player on the hex
// foe: a rival, a raider or a camp in sight on it
// city: null, 'own' or 'rival'; water: known to be water; place: something
// somebody left on the island is there, and is still to be seen to
//
// 'go'       walk there, or next to whoever is there, for as many turns as it takes
// 'attack', 'besiege', 'claim', 'select', 'city', 'place'
// 'release'  let go of the unit
// 'unarmed'  it stands next to a foe and cannot fight
// 'none'     nothing is selected and nothing is there
//
// With somebody selected, any hex to walk on is an order, near or far. What
// has something on it keeps its own meaning (Go to walks there anyway).
export function tapMeaning({ me = null, goTo = false, claiming = false, self = false, dist = Infinity, mate = null, foe = false, city = null, water = false, place = false } = {}) {
  const look = mate && !mate.acted ? 'select' : 'city';
  if (!me) return city ? look : mate ? 'select' : place ? 'place' : 'none';
  if (goTo) return self || water ? 'release' : 'go';
  if (self) return city ? 'city' : 'release';
  if (claiming) return mate ? 'select' : 'claim';
  const beside = dist === 1;
  if (foe && beside && !me.acted) return me.canAttack ? 'attack' : 'unarmed';
  if (city === 'rival' && me.canAttack && !me.acted) return beside ? 'besiege' : 'go';
  // Into a free city of its own from the next hex; from further away the tap
  // opens the city, which is what the player wants from it most of the time.
  if (city) return city === 'own' && !mate && beside && !me.acted ? 'go' : look;
  if (mate) return 'select';
  // From the next hex there is no need to stand on it.
  if (place && beside) return 'place';
  if (water || (foe && beside) || (me.acted && me.working)) return 'release';
  return 'go';
}

// Where a point (dx, dy) px from here is on the screen, y going down: right,
// lower right and so on, clockwise.
export function screenWay(dx, dy) {
  return t(`way.${(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8}`);
}

// The nearest completions for the End turn button (M9): items are
// [{ label, turns }] (builds and research); the `max` soonest, one per
// label, as "Archive in 1, Smeltery in 2". Ties keep their order.
export function payoffText(items = [], max = 2) {
  const list = (items || [])
    .filter(item => item && item.label && item.turns != null && Number.isFinite(Number(item.turns)))
    .map((item, index) => ({ label: item.label, turns: Math.max(1, Math.ceil(Number(item.turns))), index }))
    .sort((a, b) => a.turns - b.turns || a.index - b.index);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (seen.has(item.label)) continue;
    seen.add(item.label);
    out.push(t('sun.payoff', { what: item.label, n: item.turns }));
    if (out.length >= max) break;
  }
  return out.join(', ');
}

// The big button in the corner of the map, plus the line under it.
// payoff (M9): the payoffText line, shown under the label on End turn.
export function turnButtonModel({
  inMatch,
  matchOver = false,
  phase = 'player',
  manual = true,
  roundInFlight = false,
  startInFlight = false,
  idleUnits = 0,
  idleCities = 0,
  payoff = '',
  llm = false,
}) {
  if (!inMatch) {
    return {
      label: t(matchOver ? 'sun.again' : 'sun.start'),
      action: 'start',
      disabled: roundInFlight || startInFlight,
      busy: startInFlight,
      tone: 'start',
      note: matchOver ? t('sun.again.why') : '',
    };
  }
  if (!manual) {
    return {
      label: t(roundInFlight ? 'sun.rounding' : 'sun.round'),
      action: 'end',
      disabled: roundInFlight,
      busy: roundInFlight,
      tone: 'end',
      note: t(llm ? 'sun.llm' : 'sun.builtin'),
    };
  }
  if (phase !== 'player' || roundInFlight) {
    return { label: t('sun.wait'), action: null, disabled: true, busy: true, tone: 'wait', note: '' };
  }
  let note = t('sun.none');
  if (idleUnits > 0) note = t('sun.idle', { n: idleUnits });
  else if (idleCities > 0) note = t('sun.cities', { n: idleCities });
  return {
    label: t('sun.end'),
    action: 'end',
    disabled: false,
    busy: false,
    tone: idleUnits > 0 || idleCities > 0 ? 'end' : 'end-ready',
    note,
    payoff: payoff || '',
  };
}

// The next unit that can still act, after `currentId` in id order, wrapping
// around. Returns null when none can. busy(unit): true for one that goes on by
// itself (it is under way).
export function nextIdleUnit(units, currentId = null, busy = () => false) {
  // A worker on a job (unit.task) keeps working on its own: not idle.
  const idle = units.filter(unit => unit && unit.alive && !unit.acted && !unit.task && !busy(unit)).sort((a, b) => a.id - b.id);
  if (!idle.length) return null;
  if (currentId == null) return idle[0];
  return idle.find(unit => unit.id > currentId) || idle[0];
}

// Where a day of the player opens: null when anything of theirs is in sight (the view
// is theirs to choose), or else what needs them first: a city under siege, somebody
// without orders, a city that makes nothing, and home.
export function dayOpensOn({ units = [], waiting = [], cities = [], idleCities = [], besieged = () => false, inView = () => true }) {
  if ([...cities, ...units].some(inView)) return null;
  return cities.find(besieged) || nextIdleUnit(waiting) || idleCities[0] || cities[0] || units[0] || null;
}

// Whole turns until an item is done: null when the city makes no
// production, 0 when it is already paid for.
export function turnsToBuild(cost, progress, prodPerTurn) {
  const left = Math.max(0, Number(cost) - Number(progress || 0));
  if (left === 0) return 0;
  if (!(prodPerTurn > 0)) return null;
  return Math.ceil(left / prodPerTurn);
}

export function turnsLabel(turns) {
  if (turns === null) return t('eta.production.none');
  if (turns === 0) return t('turn.next');
  return turnsText(turns);
}

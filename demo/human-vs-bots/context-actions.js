// Pure helpers for the in-map controls: the action card over the selected
// unit, the turn button in the corner of the map and the city card. No DOM
// and no game state here; game.js passes plain values in and renders what
// comes back, so node tests cover the decisions.

export const UNIT_ACTION_IDS = Object.freeze(['found', 'improve', 'conquer', 'wait', 'next', 'close']);

function plural(n, one, many) {
  return n === 1 ? one : many;
}

// The card over the selected unit.
// unit: { name, kind, unitType, acted, hpPct }
// canPlay: the player's turn of a human vs LLM match is running
// foundReason: null when a city can be founded here, else the reason text
// conquerTargets: adjacent tiles this unit could conquer
// captureMode: the conquer picker is on
// otherIdle: other units that can still act this turn
// improvements (workers): [{ id, label, turns, reason, effect }] for this
// hex, reason null when it can be built here
// task (workers): the job in progress { label, turnsLeft }
export function unitCardModel({ unit, canPlay, foundReason = null, conquerTargets = 0, captureMode = false, otherIdle = 0, improvements = [], task = null }) {
  if (!unit) return null;
  const settler = unit.unitType === 'settler';
  const worker = unit.unitType === 'worker';
  const actions = [];
  let hint;
  const buildable = improvements.filter(item => !item.reason);
  // Why the order this unit is for cannot be given here (a phone shows only
  // this line of the hint).
  let why = '';

  if (!canPlay) {
    hint = 'Wait for your turn to give orders.';
  } else if (task && unit.acted) {
    hint = `Building a ${task.label.toLowerCase()}: ${task.turnsLeft} ${plural(task.turnsLeft, 'turn', 'turns')} left.`;
  } else if (task) {
    hint = `Building a ${task.label.toLowerCase()}: ${task.turnsLeft} ${plural(task.turnsLeft, 'turn', 'turns')} left. Moving away stops the work.`;
  } else if (unit.acted) {
    hint = otherIdle > 0
      ? `Done for this turn. ${otherIdle} ${plural(otherIdle, 'unit', 'units')} can still act.`
      : 'Done for this turn.';
  } else if (captureMode) {
    hint = 'Tap a hex with a gold outline to claim it.';
  } else if (worker) {
    const best = buildable.find(item => item.id !== 'road') || buildable[0];
    hint = best
      ? `${best.label} here: ${best.effect}. Or tap a green hex to move.`
      : `${improvements.find(item => item.id !== 'road')?.reason || 'Nothing to build here.'} Tap a green hex to move.`;
  } else if (settler) {
    hint = foundReason
      ? `Tap a green hex to move. ${foundReason}`
      : 'Found a city here, or tap a green hex to move.';
  } else {
    hint = 'Tap a green hex to move or a red ring to attack.';
  }

  if (canPlay && !unit.acted && !task) {
    if (settler) why = foundReason || '';
    else if (worker && !buildable.length) why = improvements.find(item => item.id !== 'road')?.reason || 'Nothing to build here.';
    if (worker) {
      // Road first, then the farm or mine this terrain takes. Only one of
      // farm and mine ever fits a hex, so both use the key I.
      const order = ['road', 'farm', 'mine'];
      const shown = [...improvements].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      for (const item of shown) {
        actions.push({
          id: `improve:${item.id}`,
          label: item.label,
          detail: `${item.turns} ${plural(item.turns, 'turn', 'turns')}`,
          enabled: !item.reason,
          primary: !item.reason && item.id !== 'road',
          reason: item.reason || item.effect,
          key: item.id === 'road' ? 'R' : 'I',
        });
      }
    } else if (settler) {
      actions.push({ id: 'found', label: 'Found city', enabled: !foundReason, primary: !foundReason, reason: foundReason || '', key: 'B' });
    } else {
      actions.push({
        id: 'conquer',
        label: captureMode ? 'Cancel' : 'Conquer tile',
        enabled: captureMode || conquerTargets > 0,
        active: captureMode,
        reason: conquerTargets > 0 ? '' : 'No loose tile next to this unit.',
        key: 'C',
      });
    }
    actions.push({ id: 'wait', label: 'Wait', enabled: true, reason: 'Skip this unit for the turn.', key: 'H' });
  }
  if (canPlay && otherIdle > 0) {
    actions.push({ id: 'next', label: 'Next unit', enabled: true, primary: !!unit.acted, reason: '', key: 'Space' });
  }
  actions.push({ id: 'close', label: 'Close', enabled: true, reason: '', key: 'Esc', icon: true });

  return {
    title: unit.name,
    side: unit.kind,
    hpPct: Math.max(0, Math.min(1, Number(unit.hpPct) || 0)),
    status: task ? 'working' : unit.acted ? 'done' : 'ready',
    hint,
    why,
    actions,
    task,
  };
}

// A tap on a foe next to a unit that can still attack is an attack, whatever
// else stands on that hex (a garrison in its city): the red ring says so.
export function tapAttacks({ canAct = false, canAttack = false, picking = false, foeSeen = false, distance = Infinity } = {}) {
  return canAct && canAttack && !picking && foeSeen && distance === 1;
}

const SCREEN_WAYS = ['right', 'lower right', 'below', 'lower left', 'left', 'upper left', 'above', 'upper right'];

// Where a point (dx, dy) px from here is on the screen, y going down.
export function screenWay(dx, dy) {
  return SCREEN_WAYS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];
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
    out.push(`${item.label} in ${item.turns}`);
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
      label: matchOver ? 'New match' : 'Start match',
      action: 'start',
      disabled: roundInFlight || startInFlight,
      busy: startInFlight,
      tone: 'start',
      note: matchOver ? 'Pick a rival and play again.' : '',
    };
  }
  if (!manual) {
    return {
      label: roundInFlight ? 'Round running' : 'Run round',
      action: 'end',
      disabled: roundInFlight,
      busy: roundInFlight,
      tone: 'end',
      note: llm ? 'Both sides are played by a language model.' : 'The built-in AI plays both sides.',
    };
  }
  if (phase !== 'player' || roundInFlight) {
    return { label: 'Bots are playing', action: null, disabled: true, busy: true, tone: 'wait', note: '' };
  }
  let note = 'Every unit has acted.';
  if (idleUnits > 0) note = `${idleUnits} ${plural(idleUnits, 'unit', 'units')} can still act.`;
  else if (idleCities > 0) note = `${idleCities} ${plural(idleCities, 'city is', 'cities are')} not building anything.`;
  return {
    label: 'End turn',
    action: 'end',
    disabled: false,
    busy: false,
    tone: idleUnits > 0 || idleCities > 0 ? 'end' : 'end-ready',
    note,
    payoff: payoff || '',
  };
}

// The next unit that can still act, after `currentId` in id order, wrapping
// around. Returns null when none can.
export function nextIdleUnit(units, currentId = null) {
  // A worker on a job (unit.task) keeps working on its own: not idle.
  const idle = units.filter(unit => unit && unit.alive && !unit.acted && !unit.task).sort((a, b) => a.id - b.id);
  if (!idle.length) return null;
  if (currentId == null) return idle[0];
  return idle.find(unit => unit.id > currentId) || idle[0];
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
  if (turns === null) return 'no production';
  if (turns === 0) return 'next turn';
  return `${turns} ${plural(turns, 'turn', 'turns')}`;
}

function overlaps(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}

// Where a card goes next to an anchor point, inside the map box, without
// covering the area it must keep clear (avoid: the unit and the hexes it can
// move to, or the city) or the other controls on the map (blocked: boxes
// such as the turn button and the map tools). It tries above, below, right
// and left (prefer: 'side' tries right and left first) and takes the first
// side with room; then a free corner; then above or below, clamped inside
// the box. All values in CSS px relative to the map box.
export function placeCard({
  anchorX, anchorY, gap = 10, below = 24, cardW, cardH, boxW, boxH, margin = 8, top = 0,
  avoid = null, prefer = 'vertical', blocked = [],
}) {
  const minTop = margin + top;
  const maxX = boxW - cardW - margin;
  const maxY = boxH - cardH - margin;
  const clampX = x => Math.round(Math.max(margin, Math.min(x, maxX)));
  const clampY = y => Math.round(Math.max(minTop, Math.min(y, maxY)));
  const area = avoid || { top: anchorY, bottom: anchorY + below - gap, left: anchorX, right: anchorX };
  const vertical = [
    { side: 'above', x: anchorX - cardW / 2, y: area.top - gap - cardH },
    { side: 'below', x: anchorX - cardW / 2, y: area.bottom + gap },
  ];
  const sides = [
    { side: 'right', x: area.right + gap, y: anchorY - cardH / 2 },
    { side: 'left', x: area.left - gap - cardW, y: anchorY - cardH / 2 },
  ];
  const order = prefer === 'side' ? [...sides, ...vertical] : [...vertical, ...sides];
  const free = (x, y) => !blocked.some(b => b && overlaps({ x, y, w: cardW, h: cardH }, b, 4));
  for (const c of order) {
    const isVertical = c.side === 'above' || c.side === 'below';
    const fits = isVertical ? c.y >= minTop && c.y <= maxY : c.x >= margin && c.x <= maxX;
    if (fits && free(clampX(c.x), clampY(c.y))) return { x: clampX(c.x), y: clampY(c.y), side: c.side };
  }
  const keep = { x: area.left, y: area.top, w: area.right - area.left, h: area.bottom - area.top };
  for (const [x, y] of [[margin, minTop], [maxX, minTop], [margin, maxY], [maxX, maxY]]) {
    const spot = { x: clampX(x), y: clampY(y) };
    if (free(spot.x, spot.y) && !overlaps({ ...spot, w: cardW, h: cardH }, keep)) return { ...spot, side: 'corner' };
  }
  const roomAbove = area.top - minTop;
  const roomBelow = boxH - margin - area.bottom;
  const pick = roomAbove >= roomBelow ? vertical[0] : vertical[1];
  // fallback: the card may cover part of the area or a control.
  return { x: clampX(pick.x), y: clampY(pick.y), side: pick.side, fallback: true };
}

// Which of these places ({ placed: placeCard() }) a card takes: the first one
// beside its anchor. A free corner of the map can be far from it, so the last
// place, the one that asks for least, comes before any corner.
export function nearestPlace(places) {
  return places.find(p => p.placed && !p.placed.fallback && p.placed.side !== 'corner') || places.at(-1) || null;
}

// The smallest slide of the map ({ dx, dy } px) after which a card has a
// clean side of its anchor, or null. args are placeCard's; the anchor and the
// area to keep clear move with the map, the controls do not.
export function slideForCard(args, { step = 24, reach = 480 } = {}) {
  const { anchorX, anchorY, avoid, boxW, boxH, top = 0, blocked = [], margin = 8 } = args;
  const steps = [];
  for (let dx = -reach; dx <= reach; dx += step) for (let dy = -reach; dy <= reach; dy += step) steps.push({ dx, dy, d: Math.hypot(dx, dy) });
  steps.sort((a, b) => a.d - b.d);
  let corner = null;
  for (const { dx, dy } of steps) {
    const area = { left: avoid.left + dx, right: avoid.right + dx, top: avoid.top + dy, bottom: avoid.bottom + dy };
    if (area.left < margin || area.right > boxW - margin || area.top < margin + top || area.bottom > boxH - margin) continue;
    const box = { x: area.left, y: area.top, w: area.right - area.left, h: area.bottom - area.top };
    if (blocked.some(b => b && overlaps(box, b))) continue;
    const spot = placeCard({ ...args, anchorX: anchorX + dx, anchorY: anchorY + dy, avoid: area });
    if (spot.fallback) continue;
    if (spot.side !== 'corner') return { dx, dy };
    corner ||= { dx, dy };
  }
  return corner;
}

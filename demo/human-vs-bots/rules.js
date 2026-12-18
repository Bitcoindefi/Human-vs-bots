// The rules engine: movement points, reachable hexes, legal actions and
// applying an action. Pure: no DOM, no randomness, no clock. The human click
// path, every AI and the headless simulator all go through applyAction, so
// they cannot disagree about what a move does.
//
// Movement is counted in thirds: plains and desert cost 3, forest and hill
// cost 6, road to road costs 1, water cannot be entered (terrain-work.js). A
// unit with all its moves left can always step onto one adjacent passable
// hex, whatever it costs.
//
// Workers (M6) improve the hex they stand on when state.rules.improvements is
// set; older states without it play exactly as before.
//
// M7: a side also decides what each city builds (produce) and what it
// researches (research). getLegalCityActions and getLegalResearchActions list
// those choices, and applyAction applies them like any unit order.
//
// legalActionsFor and reachable read whatever state they are given: the full
// game state, or a side's fogView (fog.js), which only holds the hexes that
// side has seen and the enemies it sees now. applyAction always runs on the
// full game state and checks everything again there.

import { HEX_DIRS, hexDistance, key } from './hex.js';
import { improvementBlocker, IMPROVEMENT_IDS, startTask, stepCost } from './terrain-work.js';
import {
  beaconTaken,
  canQueueItem,
  cancelBeaconsInCity,
  captureCity,
  claimCityTerritory,
  conquerTileBlocker,
  createHexCity,
  foundCityBlocker,
  isCivilian,
  itemLabel,
  nextCityName,
  productionOptionsFor,
  queueItem,
  releaseCityTerritory,
  transferCityTerritory,
} from './empire.js';
import { findTech, getAvailableTechs, selectResearch } from './tech-tree.js';

export { MOVE_COST, moveCost, stepCost } from './terrain-work.js';

export const THIRDS = 3;

// Moves per turn, in whole hexes of open ground. Fast units (the tier 2 and
// tier 3 units of both sides) move 2.
export const UNIT_MOVES = Object.freeze({
  warrior: 1,
  robot: 1,
  settler: 1,
  worker: 1,
  car: 2,
  robot_mk2: 2,
  tank: 2,
  sentinel: 2,
});

// Legal move actions offered per unit: the nearest MOVE_CAP reachable hexes,
// plus the best step toward each goal (the nearest known enemy city and any
// goal the caller adds, such as the nearest unseen hex).
export const MOVE_CAP = 12;

const TERRAIN_DEFENSE = { forest: 1.14, hill: 1.22 };
const MIN_DAMAGE = 6;

export function otherSide(side) {
  return side === 'human' ? 'bot' : 'human';
}

export function movePoints(unitType) {
  return (UNIT_MOVES[unitType] ?? 1) * THIRDS;
}

// Movement points a unit has this turn (thirds). Units made before
// movement points existed count as having all their moves until they act.
export function mpMaxOf(unit) {
  return Number.isFinite(unit?.mpMax) ? unit.mpMax : movePoints(unit?.unitType);
}

export function movesLeftOf(unit) {
  if (!unit?.alive || unit.acted) return 0;
  return Number.isFinite(unit.movesLeft) ? unit.movesLeft : mpMaxOf(unit);
}

// Gives a unit its full moves for a new turn.
export function refreshMoves(unit) {
  unit.mpMax = mpMaxOf(unit);
  unit.movesLeft = unit.mpMax;
  unit.acted = false;
  return unit;
}

function spend(unit, cost) {
  unit.movesLeft = Math.max(0, movesLeftOf(unit) - cost);
  if (unit.movesLeft <= 0) unit.acted = true;
}

function endTurn(unit) {
  unit.movesLeft = 0;
  unit.acted = true;
}

// ---- State access (full state or fogView) --------------------------------

function cellAt(state, q, r) {
  return state.mapByKey?.[key(q, r)] || null;
}

function rosterOf(state, side) {
  return (side === 'human' ? state.humans : state.bots) || [];
}

function unitById(state, id) {
  return rosterOf(state, 'human').find(unit => unit.id === id)
    || rosterOf(state, 'bot').find(unit => unit.id === id)
    || null;
}

export function unitAt(state, q, r, side) {
  const id = (side === 'human' ? state.humansByPos : state.botsByPos)?.[key(q, r)];
  if (id == null) return null;
  const unit = rosterOf(state, side).find(candidate => candidate.id === id);
  return unit?.alive ? unit : null;
}

function occupied(state, q, r) {
  return !!unitAt(state, q, r, 'human') || !!unitAt(state, q, r, 'bot');
}

export function cityAt(state, q, r) {
  const id = state.cityByPos?.[key(q, r)];
  if (id != null) return (state.cities || []).find(city => city.id === id) || null;
  return (state.cities || []).find(city => city.q === q && city.r === r) || null;
}

// ---- Movement --------------------------------------------------------------

// Every hex the unit can end its move on this turn, keyed by hex key, with
// the cheapest cost in thirds (Dijkstra). Units never pass through another
// unit or through water. Entering a rival city captures it and ends the
// move there; settlers and workers never enter one. Hexes missing from state.mapByKey
// (never seen, in a fogView) are not entered.
export function reachable(state, unit) {
  const out = new Map();
  const budget = movesLeftOf(unit);
  if (budget <= 0) return out;
  const full = budget >= mpMaxOf(unit);
  const side = unit.kind;
  const civilian = isCivilian(unit.unitType);
  const best = new Map([[key(unit.q, unit.r), 0]]);
  const frontier = [{ q: unit.q, r: unit.r, cost: 0 }];
  while (frontier.length) {
    let pick = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].cost < frontier[pick].cost) pick = i;
    const cur = frontier.splice(pick, 1)[0];
    if (cur.cost > best.get(key(cur.q, cur.r))) continue;
    const here = cellAt(state, cur.q, cur.r);
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = cellAt(state, q, r);
      if (!cell) continue;
      const step = stepCost(here, cell);
      if (!Number.isFinite(step) || occupied(state, q, r)) continue;
      const city = cityAt(state, q, r);
      const capture = !!city && city.owner !== side;
      if (capture && civilian) continue;
      let cost = cur.cost + step;
      if (cost > budget) {
        // A unit with all its moves can always take one step.
        if (cur.cost === 0 && full) cost = budget;
        else continue;
      }
      if (best.has(k) && best.get(k) <= cost) continue;
      best.set(k, cost);
      out.set(k, { q, r, cost, capture });
      if (!capture && cost < budget) frontier.push({ q, r, cost });
    }
  }
  return out;
}

// The reachable hex closest to `goal` (ties: cheaper, then map order).
function bestStepToward(reach, goal) {
  let pick = null;
  for (const hex of reach.values()) {
    if (!pick) { pick = hex; continue; }
    const d = hexDistance(hex.q, hex.r, goal.q, goal.r) - hexDistance(pick.q, pick.r, goal.q, goal.r);
    if (d < 0 || (d === 0 && hex.cost < pick.cost)) pick = hex;
  }
  return pick;
}

function nearestKnownEnemyCity(state, unit) {
  let pick = null;
  let pickDist = Infinity;
  for (const city of state.cities || []) {
    if (city.owner === unit.kind) continue;
    const d = hexDistance(unit.q, unit.r, city.q, city.r);
    if (d < pickDist) { pick = city; pickDist = d; }
  }
  return pick;
}

// Why this worker may not build `id` where it stands, or null when it may.
// `state` is the full state or a fogView (both carry rules and the side's
// own research).
export function improveBlocker(state, unit, id, side = unit?.kind) {
  if (!state.rules?.improvements?.[id]) return 'unknown-improvement';
  if (unit?.unitType !== 'worker') return 'not-a-worker';
  return improvementBlocker(cellAt(state, unit.q, unit.r), id, {
    side,
    researched: state.research?.[side]?.researched,
    cityHere: !!cityAt(state, unit.q, unit.r),
  });
}

// Every legal action for one unit, read from `state` (pass the side's
// fogView to keep the fog fair). A superset of ai-opponent.js
// getLegalUnitActions for a unit with all its moves: moves to reachable
// hexes (capped, see MOVE_CAP), attacks on adjacent enemies, conquering an
// adjacent loose tile, founding a city, improving the land, and wait.
// opts.goals: extra hexes worth a move toward (e.g. the nearest unseen hex).
export function legalActionsFor(state, unit, side, { goals = [] } = {}) {
  if (!unit?.alive || unit.acted || unit.kind !== side) return [];
  const left = movesLeftOf(unit);
  if (left <= 0) return [{ type: 'wait', unitId: unit.id }];
  const enemy = otherSide(side);
  const actions = [];

  const reach = reachable(state, unit);
  const ordered = [...reach.values()].sort((a, b) => (
    hexDistance(unit.q, unit.r, a.q, a.r) - hexDistance(unit.q, unit.r, b.q, b.r)
    || a.cost - b.cost || a.r - b.r || a.q - b.q
  ));
  const chosen = new Set(ordered.slice(0, MOVE_CAP).map(hex => key(hex.q, hex.r)));
  const city = nearestKnownEnemyCity(state, unit);
  for (const goal of [city, ...goals].filter(Boolean)) {
    const step = bestStepToward(reach, goal);
    if (step) chosen.add(key(step.q, step.r));
  }
  for (const hex of ordered) {
    if (chosen.has(key(hex.q, hex.r))) actions.push({ type: 'move', unitId: unit.id, q: hex.q, r: hex.r });
  }

  if (!isCivilian(unit.unitType)) {
    for (const [dq, dr] of HEX_DIRS) {
      const q = unit.q + dq;
      const r = unit.r + dr;
      const target = unitAt(state, q, r, enemy);
      if (target) {
        actions.push({ type: 'attack', unitId: unit.id, targetId: target.id });
        continue;
      }
      const cell = cellAt(state, q, r);
      if (!cell || occupied(state, q, r)) continue;
      // Conquer only claims loose tiles: never a city tile or city borders.
      if (!conquerTileBlocker(cell, side)) actions.push({ type: 'conquer', unitId: unit.id, q, r });
    }
  } else if (unit.unitType === 'settler' && !foundCityBlocker(state.mapByKey || {}, state.cities || [], unit.q, unit.r, side)) {
    actions.push({ type: 'found_city', unitId: unit.id });
  } else if (unit.unitType === 'worker') {
    for (const id of IMPROVEMENT_IDS) {
      if (!improveBlocker(state, unit, id, side)) actions.push({ type: 'improve', unitId: unit.id, improvement: id });
    }
  }

  actions.push({ type: 'wait', unitId: unit.id });
  return actions;
}

// ---- Empire decisions (M7) ------------------------------------------------

// What a city may start building: one produce action per production item
// its side has unlocked (productionOptionsFor) that the city can queue now
// (canQueueItem: a settler needs pop 2, a building is built once, one Beacon
// per side).
export function getLegalCityActions(state, city) {
  if (!city?.queue) return [];
  const side = city.owner;
  const researched = state.research?.[side]?.researched || null;
  const ctx = { beaconTaken: beaconTaken(state.beacons || {}, state.cities || [], side) };
  return productionOptionsFor(side, researched)
    .filter(option => canQueueItem(city, option.id, ctx).ok)
    .map(option => ({ type: 'produce', cityId: city.id, itemId: option.id }));
}

// What a side may research: every available tech, plus the one in progress.
export function getLegalResearchActions(state, side) {
  const research = state.research?.[side];
  if (!research) return [];
  const techs = getAvailableTechs(research);
  const current = research.current ? findTech(research.current) : null;
  if (current && !techs.some(tech => tech.id === current.id)) techs.unshift(current);
  return techs.map(tech => ({ type: 'research', techId: tech.id }));
}

function applyProduce(state, action, side) {
  const city = (state.cities || []).find(candidate => candidate.id === action.cityId);
  if (!city || city.owner !== side) return fail('no-city');
  const queued = queueItem(city, action.itemId, { beaconTaken: beaconTaken(state.beacons || {}, state.cities || [], side) });
  if (!queued.ok) return fail(queued.reason);
  city.queue = queued.city.queue;
  return { ok: true, events: [{ type: 'queued', side, cityId: city.id, cityName: city.name, itemId: action.itemId, label: itemLabel(action.itemId, side) }] };
}

function applyResearch(state, action, side) {
  const research = state.research?.[side];
  if (!research) return fail('no-research');
  let next;
  try {
    next = selectResearch(research, action.techId);
  } catch {
    return fail('tech-unavailable');
  }
  state.research = { ...state.research, [side]: next };
  return { ok: true, events: [{ type: 'research_set', side, techId: action.techId, name: findTech(action.techId)?.name || action.techId }] };
}

// ---- Applying actions (full state only) ---------------------------------

export function attackDamage(attacker, defenderCell) {
  const defense = TERRAIN_DEFENSE[defenderCell?.terrain] || 1;
  return Math.max(MIN_DAMAGE, Math.round(attacker.atk / defense));
}

function setPos(state, unit, q, r) {
  const byPos = unit.kind === 'human' ? state.humansByPos : state.botsByPos;
  delete byPos[key(unit.q, unit.r)];
  unit.q = q;
  unit.r = r;
  byPos[key(q, r)] = unit.id;
}

function killUnit(state, unit) {
  unit.alive = false;
  if (unit.task) unit.task = null;
  const byPos = unit.kind === 'human' ? state.humansByPos : state.botsByPos;
  if (byPos[key(unit.q, unit.r)] === unit.id) delete byPos[key(unit.q, unit.r)];
}

// Adds a city on (q, r) and claims its borders. Ids come from state.nextId.
export function addCity(state, owner, q, r, { capital = false, foundedTurn = state.turn ?? 0 } = {}) {
  const city = createHexCity({
    id: state.nextId++,
    owner,
    name: nextCityName(owner, state.cities),
    q,
    r,
    capital,
    foundedTurn,
    researched: state.research?.[owner]?.researched || null,
  });
  state.cities.push(city);
  state.cityByPos[key(q, r)] = city.id;
  // A city replaces a farm or mine under it, and its streets count as road.
  const cell = state.mapByKey[key(q, r)];
  if (state.rules?.improvements && cell) {
    cell.road = true;
    cell.improvement = null;
  }
  claimCityTerritory(state.mapByKey, city);
  return city;
}

// A military unit entered a rival city: its Beacon goes dark, then the city
// flips (-1 pop) or is razed at 0 pop.
function captureCityWith(state, unit, city, events) {
  const from = city.owner;
  const dark = cancelBeaconsInCity(state.beacons || {}, city.id);
  state.beacons = dark.beacons;
  for (const side of dark.cancelled) events.push({ type: 'beacon_lost', side, cityId: city.id, cityName: city.name });
  const result = captureCity(city, unit.kind, state.research?.[unit.kind]?.researched || null);
  if (result.razed) {
    releaseCityTerritory(state.mapCells, city.id);
    state.cities = state.cities.filter(candidate => candidate.id !== city.id);
    delete state.cityByPos[key(city.q, city.r)];
    events.push({ type: 'razed', cityId: city.id, cityName: city.name, from, by: unit.kind, unitId: unit.id });
    return;
  }
  Object.assign(city, result.city);
  transferCityTerritory(state.mapCells, city);
  claimCityTerritory(state.mapByKey, city);
  events.push({ type: 'captured', cityId: city.id, cityName: city.name, from, by: unit.kind, unitId: unit.id, pop: city.pop });
}

function fail(reason) {
  return { ok: false, reason, events: [] };
}

// Applies one action for `side` to the full game state. Returns
// { ok, reason?, events[] }; nothing changes when ok is false.
export function applyAction(state, action, side) {
  if (!action) return fail('no-action');
  if (action.type === 'produce') return applyProduce(state, action, side);
  if (action.type === 'research') return applyResearch(state, action, side);
  const unit = unitById(state, action.unitId);
  if (!unit?.alive || unit.kind !== side) return fail('no-unit');
  if (unit.acted) return fail('already-acted');
  const events = [];

  if (action.type === 'wait') {
    endTurn(unit);
    events.push({ type: 'waited', unitId: unit.id, side });
    return { ok: true, events };
  }

  if (movesLeftOf(unit) <= 0) return fail('no-moves');

  if (action.type === 'move') {
    const dest = reachable(state, unit).get(key(action.q, action.r));
    if (!dest) return fail('unreachable');
    const from = { q: unit.q, r: unit.r };
    // Walking away from a job drops it.
    if (unit.task) {
      events.push({ type: 'work_stopped', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: unit.task.improvement, reason: 'moved' });
      unit.task = null;
    }
    setPos(state, unit, dest.q, dest.r);
    spend(unit, dest.cost);
    events.push({ type: 'moved', unitId: unit.id, side, from, to: { q: dest.q, r: dest.r }, cost: dest.cost });
    if (dest.capture) {
      endTurn(unit);
      captureCityWith(state, unit, cityAt(state, dest.q, dest.r), events);
    }
    return { ok: true, events };
  }

  if (action.type === 'attack') {
    if (isCivilian(unit.unitType)) return fail(`${unit.unitType}-cannot-attack`);
    const target = unitById(state, action.targetId);
    if (!target?.alive || target.kind === side) return fail('no-target');
    if (hexDistance(unit.q, unit.r, target.q, target.r) !== 1) return fail('not-adjacent');
    const dmg = attackDamage(unit, cellAt(state, target.q, target.r));
    target.hp -= dmg;
    endTurn(unit);
    events.push({ type: 'attacked', unitId: unit.id, targetId: target.id, side, dmg });
    if (target.hp <= 0) {
      killUnit(state, target);
      events.push({ type: 'destroyed', unitId: target.id, side: target.kind, by: unit.id });
    }
    return { ok: true, events };
  }

  if (action.type === 'conquer') {
    if (isCivilian(unit.unitType)) return fail(`${unit.unitType}-cannot-conquer`);
    if (hexDistance(unit.q, unit.r, action.q, action.r) !== 1) return fail('not-adjacent');
    const cell = cellAt(state, action.q, action.r);
    if (!cell) return fail('off-map');
    if (occupied(state, action.q, action.r)) return fail('occupied');
    const blocker = conquerTileBlocker(cell, side);
    if (blocker) return fail(blocker);
    cell.owner = side;
    endTurn(unit);
    events.push({ type: 'conquered', unitId: unit.id, side, q: action.q, r: action.r });
    return { ok: true, events };
  }

  if (action.type === 'found_city') {
    if (unit.unitType !== 'settler') return fail('not-a-settler');
    const blocker = foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, side);
    if (blocker) return fail(blocker);
    endTurn(unit);
    killUnit(state, unit);
    const city = addCity(state, side, unit.q, unit.r, { foundedTurn: state.turn ?? 0 });
    events.push({ type: 'founded', unitId: unit.id, side, cityId: city.id, cityName: city.name, q: city.q, r: city.r });
    return { ok: true, events };
  }

  if (action.type === 'improve') {
    const blocker = improveBlocker(state, unit, action.improvement, side);
    if (blocker) return fail(blocker);
    const task = startTask(unit, action.improvement);
    endTurn(unit);
    events.push({ type: 'work_started', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: action.improvement, turns: task.turnsLeft });
    return { ok: true, events };
  }

  return fail('unknown-action');
}

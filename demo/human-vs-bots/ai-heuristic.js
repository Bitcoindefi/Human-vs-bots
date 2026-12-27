// The heuristic AI: unit orders and the city build order. Pure: it reads
// only the view it is given (a side's fogView in the game and the sim), and
// any randomness comes from the rng the caller passes (seeded per match), so
// the same seed plays the same game.

import { costQueue, HEX_DIRS, hexDistance, key } from './hex.js';
import { beaconTaken, bestMilitaryUnit, bordersShare, canQueueItem, chooseAutoBuild, foundCityBlocker, isCivilian, workersWanted } from './empire.js';
import { favourNow } from './encargos.js';
import { isOpen, placeAt, placeOptions } from './lugares.js';
import { improvementBlocker, isBridge, isTilled, stepCost } from './terrain-work.js';
import { besiegedNow, combatPreview, mpMaxOf, queueContext, SIEGE, siegeLeft, THIRDS } from './rules.js';
import { atPeace, isCalm, isWorld, landOf } from './mundo.js';

function enemyOf(side) {
  return side === 'human' ? 'bot' : 'human';
}

// M8: raiders the view shows (in sight) and raider camps it knows.
function raidersIn(view) {
  return (view?.barbarians || []).filter(u => u.alive !== false);
}

function campsIn(view) {
  return (view?.camps || []).filter(camp => !camp.cleared);
}

// Soldiers go after raiders and camps this close to them or to an own city.
export const BARBARIAN_REACH = 5;

export function nearestOf(unit, targets) {
  let target = null;
  let dist = Infinity;
  for (const candidate of targets) {
    if (candidate.alive === false) continue;
    const d = hexDistance(unit.q, unit.r, candidate.q, candidate.r);
    if (d < dist) {
      target = candidate;
      dist = d;
    }
  }
  return { target, dist };
}

// The nearest hex of `cells` (the whole map, in map order) the side has
// never seen (ties in map order), or null. Scouts walk toward it.
export function nearestUnseenHex(unit, cells, seen) {
  if (!seen) return null;
  let pick = null;
  let pickDist = Infinity;
  for (const cell of cells || []) {
    if (seen.has(key(cell.q, cell.r))) continue;
    const d = hexDistance(unit.q, unit.r, cell.q, cell.r);
    if (d < pickDist) {
      pick = cell;
      pickDist = d;
    }
  }
  return pick;
}

const byDistanceTo = goal => (a, b) => hexDistance(a.q, a.r, goal.q, goal.r) - hexDistance(b.q, b.r, goal.q, goal.r);

// Settler: found a city when legal; otherwise step toward the best site,
// away from existing cities and clear of enemy units.
export function chooseSettlerAction(unit, side, legalActions, view) {
  const found = legalActions.find(action => action.type === 'found_city');
  const calm = isCalm(view, side);
  if (found && (!calm || leavesSpace(view, side, unit.q, unit.r))) return found;
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');
  if (!moves.length) return wait;

  const enemy = enemyOf(side);
  const enemies = threatsTo(side, view);
  const knownCities = view.cities || [];
  const ownCities = knownCities.filter(city => city.owner === side);

  // M8: a site with resources around it is worth more.
  const resourcesNear = (q, r) => [{ q, r }, ...HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }))]
    .filter(h => view.mapByKey?.[key(h.q, h.r)]?.resource).length;

  const isSite = (q, r) => !foundCityBlocker(view.mapByKey || {}, knownCities, q, r, side) && (!calm || leavesSpace(view, side, q, r));
  const score = (q, r) => {
    const nearestCity = knownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const nearestOwn = ownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const threat = enemies.filter(other => hexDistance(other.q, other.r, q, r) <= 1).length;
    let value = Math.min(nearestCity, 3) * 10 - threat * 25;
    if (isSite(q, r)) value += 40 + resourcesNear(q, r) * 6;
    if (Number.isFinite(nearestOwn)) value += nearestOwn <= 5 ? nearestOwn : 5 - (nearestOwn - 5) * 2;
    return value;
  };

  // Nowhere left to settle that leaves its neighbour room: it waits at home.
  if (calm && !(view.mapCells || []).some(cell => isSite(cell.q, cell.r))) return wait;

  // Nowhere to found within this turn's walk: head for the best site it
  // knows, its worth against the way there. (Judged by the hexes at hand
  // alone, some settlers stood between two cities for the rest of the match.)
  if (!moves.some(move => isSite(move.q, move.r))) {
    const costs = travelCosts(view, unit);
    let goal = null;
    let goalValue = -Infinity;
    for (const cell of view.mapCells || []) {
      const travel = costs.get(key(cell.q, cell.r));
      if (!Number.isFinite(travel) || !isSite(cell.q, cell.r)) continue;
      const value = score(cell.q, cell.r) - travel;
      if (value > goalValue) {
        goal = cell;
        goalValue = value;
      }
    }
    const step = goal && stepToward(view, unit, goal, moves);
    if (step) return step;
  }

  let best = moves[0];
  let bestValue = score(best.q, best.r);
  for (const move of moves.slice(1)) {
    const value = score(move.q, move.r);
    if (value > bestValue) {
      best = move;
      bestValue = value;
    }
  }
  return best;
}

// Who a settler or a worker keeps away from: soldiers of the other side, but for
// the ones of a neighbour at peace, and raiders.
function threatsTo(side, view) {
  const rivals = atPeace(view, side) ? [] : (side === 'human' ? view.bots : view.humans) || [];
  return [...rivals.filter(u => u.alive && !isCivilian(u.unitType)), ...raidersIn(view)];
}

// Travel cost (thirds) from `from` to every known land hex of the view where a
// unit of the same side (mover's, or else from's) could stop, with road costs.
// Its own people are walked past; units of others block. `from` itself and
// `mover` never count as somebody in the way.
export function travelCosts(view, from, { ignoreUnits = false, mover = null } = {}) {
  const blocked = new Set();
  const mates = new Set();
  if (!ignoreUnits) {
    const side = (mover || from).kind;
    for (const list of [view.humans || [], view.bots || []]) {
      for (const u of list) if (u.alive) (u.kind === side ? mates : blocked).add(key(u.q, u.r));
    }
  }
  const start = key(from.q, from.r);
  blocked.delete(start);
  for (const hex of [from, mover]) if (hex) mates.delete(key(hex.q, hex.r));
  const best = new Map([[start, 0]]);
  const frontier = costQueue();
  frontier.push({ q: from.q, r: from.r, cost: 0 });
  for (let cur = frontier.pop(); cur; cur = frontier.pop()) {
    const curKey = key(cur.q, cur.r);
    if (cur.cost > best.get(curKey)) continue;
    const here = view.mapByKey?.[curKey];
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = view.mapByKey?.[k];
      if (!cell || blocked.has(k)) continue;
      const cost = cur.cost + stepCost(here, cell);
      if (!Number.isFinite(cost) || (best.has(k) && best.get(k) <= cost)) continue;
      best.set(k, cost);
      frontier.push({ q, r, cost });
    }
  }
  for (const k of mates) best.delete(k);
  return best;
}

// The move that leaves the shortest way to `goal`, or null when none gets
// closer than where the unit stands.
function stepToward(view, unit, goal, moves) {
  const costs = travelCosts(view, goal, { mover: unit });
  const remaining = hex => costs.get(key(hex.q, hex.r)) ?? Infinity;
  const step = [...moves].sort((a, b) => remaining(a) - remaining(b) || a.r - b.r || a.q - b.q)[0];
  return step && remaining(step) < remaining(unit) ? step : null;
}

// The cheapest known paths out of a hex, ignoring units: hex -> the one before
// it. Used to plan roads between cities.
function roadsFrom(view, from) {
  const best = new Map([[key(from.q, from.r), 0]]);
  const parent = new Map();
  const frontier = costQueue();
  frontier.push({ q: from.q, r: from.r, cost: 0 });
  for (let cur = frontier.pop(); cur; cur = frontier.pop()) {
    const curKey = key(cur.q, cur.r);
    if (cur.cost > best.get(curKey)) continue;
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = view.mapByKey?.[k];
      if (!cell || (cell.terrain === 'water' && !isBridge(cell))) continue;
      // Plan on terrain cost, a little cheaper where a road already runs.
      const cost = cur.cost + (cell.road ? 2 : (cell.terrain === 'forest' || cell.terrain === 'hill' ? 6 : 3));
      if (best.has(k) && best.get(k) <= cost) continue;
      best.set(k, cost);
      parent.set(k, curKey);
      frontier.push({ q, r, cost });
    }
  }
  return parent;
}

const ROAD_REACH = 8;

// Jobs a worker of `side` could take, best first: { q, r, improvement, score }.
// Each city first gets as many farms and mines around it as it has people
// (up to 3), then roads go down on the cheapest path from the capital to
// every own city within ROAD_REACH hexes, then the rest of the ring.
export function workerJobs(view, side) {
  const own = (view.cities || []).filter(city => city.owner === side);
  const researched = view.research?.[side]?.researched || [];
  const cityAt = (q, r) => (view.cities || []).some(city => city.q === q && city.r === r);
  const jobs = new Map();
  const add = (q, r, improvement, score) => {
    const cell = view.mapByKey?.[key(q, r)];
    if (!cell || !view.rules?.improvements?.[improvement]) return;
    if (improvementBlocker(cell, improvement, { side, researched, cityHere: cityAt(q, r) })) return;
    if (improvement !== 'road' && placeAt(view, q, r)) return;
    const k = `${key(q, r)}|${improvement}`;
    if (!jobs.has(k) || jobs.get(k).score < score) jobs.set(k, { q, r, improvement, score });
  };
  for (const city of own) {
    const ring = HEX_DIRS.map(([dq, dr]) => ({ q: city.q + dq, r: city.r + dr }));
    const improved = ring.filter(h => isTilled(view.mapByKey?.[key(h.q, h.r)])).length;
    const urgent = improved < Math.max(1, Math.min(city.pop, 3));
    for (const { q, r } of ring) {
      // M8: improve a resource hex first (the city works it anyway).
      const rich = view.mapByKey?.[key(q, r)]?.resource ? 4 : 0;
      add(q, r, 'mine', (urgent ? 60 : 30) + city.pop * 2 + rich);
      add(q, r, 'farm', (urgent ? 56 : 26) + city.pop * 2 + rich);
    }
  }
  const capital = own.find(city => city.capital) || own[0];
  if (capital && own.length > 1) {
    const parent = roadsFrom(view, capital);
    for (const city of own) {
      if (city === capital || hexDistance(city.q, city.r, capital.q, capital.r) > ROAD_REACH) continue;
      for (let k = parent.get(key(city.q, city.r)); k; k = parent.get(k)) {
        const [q, r] = k.split(',').map(Number);
        add(q, r, 'road', 40 - hexDistance(q, r, capital.q, capital.r));
      }
    }
  }
  // Somebody asked for a road, or for a piece of land to be put to work.
  const favour = side === 'human' && isWorld(view) ? favourNow(view) : null;
  if (favour?.do === 'work') for (const id of ['mine', 'farm']) add(favour.q, favour.r, id, 90);
  if (favour?.do === 'road') {
    const { target: city } = nearestOf(favour, own);
    const parent = city ? roadsFrom(view, city) : new Map();
    for (let k = parent.get(key(favour.q, favour.r)); k; k = parent.get(k)) {
      const [q, r] = k.split(',').map(Number);
      add(q, r, 'road', 80 - hexDistance(q, r, city.q, city.r));
    }
  }
  return [...jobs.values()].sort((a, b) => b.score - a.score || a.r - b.r || a.q - b.q || a.improvement.localeCompare(b.improvement));
}

// A worker: keep working; step away from an enemy soldier close by; else
// take the best job it can reach (scored by worth minus travel), build it
// when standing on it, or walk there.
export function chooseWorkerAction(unit, side, legalActions, view) {
  const wait = legalActions.find(action => action.type === 'wait') || null;
  if (unit.task) return wait;
  const moves = legalActions.filter(action => action.type === 'move');
  const threats = threatsTo(side, view);
  const near = nearestOf(unit, threats);
  if (near.target && near.dist <= 2 && moves.length) {
    const away = [...moves].sort((a, b) => nearestOf(b, threats).dist - nearestOf(a, threats).dist || a.r - b.r || a.q - b.q)[0];
    if (nearestOf(away, threats).dist > near.dist) return away;
  }
  const costs = travelCosts(view, unit);
  const busy = new Set();
  for (const other of (side === 'human' ? view.humans : view.bots) || []) {
    if (other.alive && other.id !== unit.id && other.unitType === 'worker') busy.add(key(other.q, other.r));
  }
  let best = null;
  let bestValue = -Infinity;
  for (const job of workerJobs(view, side)) {
    const k = key(job.q, job.r);
    if (busy.has(k)) continue;
    const travel = costs.get(k);
    if (!Number.isFinite(travel)) continue;
    const value = job.score - travel * 1.5;
    if (value > bestValue) {
      best = job;
      bestValue = value;
    }
  }
  // With no work left, there is always something to look at.
  if (!best) return visitNear(unit, side, legalActions, view) || wait;
  if (best.q === unit.q && best.r === unit.r) {
    return legalActions.find(action => action.type === 'improve' && action.improvement === best.improvement) || wait;
  }
  if (!moves.length) return wait;
  return stepToward(view, unit, best, moves) || wait;
}

// ---- Places ------------------------------------------------------------------
// What is worth a detour (lugares.js), and which of its two ways.

// Hexes a soldier goes out of its way for a place, by how it plays; with nobody
// to fight, further. With a rival soldier this close it has other things to do.
export const PLACE_REACH = Object.freeze({ balanced: 5, aggressive: 4, defensive: 5, swarm: 5, calm: 8 });
export const PLACE_REACH_IDLE = 12;
const PLACE_SAFE = 3;

/** What one way of dealing with a place is worth to this unit now, about in production. */
export function optionWorth(unit, { cost, gives, later }) {
  const soldier = !isCivilian(unit.unitType);
  const missing = (unit.hpMax || 0) - unit.hp;
  let worth = (gives.prod || 0) + (gives.sci || 0) + (gives.food || 0) * 0.7 + (gives.people || 0) * 14;
  if (gives.work) worth += gives.work.prod * gives.work.turns * 0.75;
  if (gives.heal) worth += missing * 0.12;
  if (gives.level) worth += soldier ? 11 : 3;
  worth += (gives.show || 0) * 1.3 + (gives.watch || 0) * 3.5;
  if (gives.point) worth += 8;
  if (gives.joins) worth += 17;
  if (gives.good) worth += 13;
  if (gives.pass) worth += 16;
  // A raider at one's heels is worse for whoever is hurt already, or cannot fight.
  worth -= (gives.wakes || 0) * (soldier && unit.hp > unit.hpMax / 2 ? 6 : 30);
  worth -= (cost.prod || 0) + (cost.food || 0) * 0.7 + (cost.life || 0) * (soldier ? 0.25 : 0.8) + (cost.turns || 0) * 2.5;
  return worth + (later === 'friend' ? 3 : later === 'cross' ? -1 : 0);
}

/** The best of the visits a unit can make from where it stands, or null. */
export function bestVisit(unit, legalActions, view) {
  let pick = null;
  let best = 0;
  for (const action of legalActions) {
    if (action.type !== 'visit') continue;
    const place = (view.places || []).find(other => other.id === action.placeId);
    const option = place && placeOptions(view, unit, place).find(other => other.choice === action.choice);
    const worth = option ? optionWorth(unit, option) : 0;
    if (worth > best) { pick = action; best = worth; }
  }
  return pick;
}

// The nearest open place this unit should see to: within reach, and none of its
// own who could go is nearer.
function placeFor(unit, side, view, reach) {
  const mates = ((side === 'human' ? view.humans : view.bots) || []).filter(u => u.alive && u.id !== unit.id && u.unitType !== 'settler' && !u.task);
  let pick = null;
  let best = reach + 1;
  for (const place of view.places || []) {
    if (!isOpen(place)) continue;
    const d = hexDistance(place.q, place.r, unit.q, unit.r);
    if (d >= best) continue;
    if (mates.some(mate => { const near = hexDistance(place.q, place.r, mate.q, mate.r); return near < d || (near === d && mate.id < unit.id); })) continue;
    pick = place;
    best = d;
  }
  return pick;
}

/**
 * What a unit does about the favour somebody waits for in a world (encargos.js):
 * whoever is nearest goes, whoever carries something takes it where it belongs.
 * null when it is not its business. Roads and fields are in workerJobs.
 */
export function favourAction(unit, side, legalActions, view) {
  const favour = side === 'human' && isWorld(view) ? favourNow(view) : null;
  if (!favour || ['road', 'work'].includes(favour.do)) return null;
  const own = ['carry', 'take'].includes(favour.do) ? favour.unitId === unit.id : null;
  if (own === false) return null;
  const spot = { q: favour.q, r: favour.r };
  const d = hexDistance(unit.q, unit.r, spot.q, spot.r);
  if (own === null) {
    const wanted = favour.do === 'gather' ? 3 : 1;
    const nearer = view.humans.filter(u => u.alive && u.id !== unit.id && !isCivilian(u.unitType) && (hexDistance(u.q, u.r, spot.q, spot.r) - d || u.id - unit.id) < 0).length;
    if (nearer >= wanted) return null;
  }
  const wait = legalActions.find(action => action.type === 'wait') || null;
  if (favour.do === 'visit') return bestVisit(unit, legalActions.filter(action => action.placeId === favour.steps[favour.step].placeId), view) || goThere(unit, view, spot, legalActions);
  if (favour.do === 'flag') return legalActions.find(action => action.type === 'conquer' && action.q === spot.q && action.r === spot.r) || goThere(unit, view, spot, legalActions);
  if (favour.do === 'clear') return goThere(unit, view, spot, legalActions);
  // On the way it does not stop for anything else; once there, it stays put.
  return d <= (favour.do === 'take' ? 0 : 1) ? wait : goThere(unit, view, spot, legalActions) || null;
}

const goThere = (unit, view, spot, legalActions) => {
  const moves = legalActions.filter(action => action.type === 'move' && !(view.cities || []).some(city => city.owner !== unit.kind && city.q === action.q && city.r === action.r));
  return moves.length ? stepToward(view, unit, spot, moves) : null;
};

/** Sees to a place at hand, or takes a step toward the nearest one, or null. */
export function visitNear(unit, side, legalActions, view, { reach = PLACE_REACH_IDLE } = {}) {
  if (isCalm(view, side)) return null;
  const visit = bestVisit(unit, legalActions, view);
  if (visit) return visit;
  const place = placeFor(unit, side, view, reach);
  const moves = place ? legalActions.filter(action => action.type === 'move' && !(view.cities || []).some(city => city.owner !== side && city.q === action.q && city.r === action.r)) : [];
  if (!moves.length) return null;
  return stepToward(view, unit, place, moves);
}

// ---- Sieges ------------------------------------------------------------------

// Siege attempts a soldier can make and still stand.
export function blowsLeft(unit) {
  return Math.max(0, Math.ceil(unit.hp / SIEGE.blow) - 1);
}

// The move that lays siege to an empty rival city, or null when none is worth
// it. The soldiers a turn away have to be able to make every attempt the city
// has left, and, with rival soldiers as near, to make them all this turn:
// otherwise one of them walks in and the HP was spent for nothing. Never the
// attempt that kills the soldier. An aggressive one (bold) does not count.
export function siegeMove(unit, side, moves, view, { bold = false } = {}) {
  if (!blowsLeft(unit)) return null;
  let pick = null;
  let pickLeft = Infinity;
  for (const action of moves) {
    const city = (view.cities || []).find(c => c.owner !== side && c.q === action.q && c.r === action.r);
    if (!city) continue;
    const left = siegeLeft(city, view.turn);
    const hurried = soldiersNear(city, enemyOf(side), view).length > 0;
    const attempts = soldiersNear(city, side, view)
      .reduce((sum, u) => sum + (hurried ? Math.min(1, blowsLeft(u)) : blowsLeft(u)), 0);
    if (left < pickLeft && (bold || left <= attempts)) {
      pick = action;
      pickLeft = left;
    }
  }
  return pick;
}

// The soldiers of `side` who can be next to the city within a turn.
function soldiersNear(city, side, view) {
  return ((side === 'human' ? view.humans : view.bots) || [])
    .filter(u => u.alive && !isCivilian(u.unitType) && hexDistance(u.q, u.r, city.q, city.r) <= mpMaxOf(u) / THIRDS + 1);
}

// How far from a besieged city soldiers still turn toward it: to relieve one
// of their own, or to join in.
export const RELIEF_REACH = 8;

// The besieged city of `side` this soldier should see to: the one about to
// fall first, then the nearest. null when there is none close enough.
function cityToRelieve(unit, ownCities, view) {
  return ownCities
    .filter(city => besiegedNow(city, view.turn) && hexDistance(unit.q, unit.r, city.q, city.r) <= RELIEF_REACH)
    .sort((a, b) => siegeLeft(a, view.turn) - siegeLeft(b, view.turn)
      || hexDistance(unit.q, unit.r, a.q, a.r) - hexDistance(unit.q, unit.r, b.q, b.r) || a.id - b.id)[0] || null;
}

// Orders for one unit from its legal actions (rules.js legalActionsFor).
// opts.style: the side's play style (balanced, aggressive, defensive,
// swarm); opts.rng: a seeded random function; opts.explore: the hex to
// scout toward when no enemy is known (nearestUnseenHex).
export function chooseHeuristicAction(unit, side, legalActions, view, { style = 'balanced', rng = Math.random, explore = null } = {}) {
  if (unit.unitType === 'settler') return chooseSettlerAction(unit, side, legalActions, view);
  if (unit.unitType === 'worker') return chooseWorkerAction(unit, side, legalActions, view);
  if (style === 'calm' || isCalm(view, side)) return chooseCalmAction(unit, side, legalActions, view, { rng, explore });
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');

  const enemy = enemyOf(side);
  const enemies = ((enemy === 'human' ? view.humans : view.bots) || []).filter(u => u.alive);
  const enemyCities = (view.cities || []).filter(city => city.owner === enemy);
  // M8: raiders and camps near the unit or near an own city are targets too.
  const ownCities = (view.cities || []).filter(city => city.owner === side);
  const close = target => hexDistance(unit.q, unit.r, target.q, target.r) <= BARBARIAN_REACH
    || ownCities.some(city => hexDistance(city.q, city.r, target.q, target.r) <= BARBARIAN_REACH);
  const barbarians = [...raidersIn(view), ...campsIn(view)].filter(close);
  if (!enemies.length && !enemyCities.length && !barbarians.length) {
    const errand = favourAction(unit, side, legalActions, view) || visitNear(unit, side, legalActions, view);
    if (errand) return errand;
    // No enemy in sight: walk toward the nearest hex this side never saw.
    if (!explore || !moves.length) return wait;
    return closerOrWait(unit, [...moves].sort(byDistanceTo(explore))[0], explore, wait);
  }

  // Nobody can besiege a city with a soldier inside: the first who gets there
  // walks in, and stays while there is somebody to keep out.
  const besieged = cityToRelieve(unit, ownCities, view);
  const enter = besieged && moves.find(action => action.q === besieged.q && action.r === besieged.r);
  if (enter) return enter;

  // The attempt that takes the city comes before any fight; the others, after.
  const siege = siegeMove(unit, side, moves, view, { bold: style === 'aggressive' });
  if (siege && siegeLeft(enemyCities.find(city => city.q === siege.q && city.r === siege.r), view.turn) === 1) return siege;
  const attack = bestAttack(unit, legalActions, view);
  if (attack) return attack;
  if (guards(unit, ownCities, enemies)) return wait;
  if (siege) return siege;
  const pressed = besieged || enemies.some(foe => !isCivilian(foe.unitType) && hexDistance(foe.q, foe.r, unit.q, unit.r) <= PLACE_SAFE);
  const visit = !pressed && (favourAction(unit, side, legalActions, view) || visitNear(unit, side, legalActions, view, { reach: PLACE_REACH[style] ?? PLACE_REACH.balanced }));
  if (visit) return visit;

  const conquerChance = style === 'defensive' ? 0.7 : style === 'swarm' ? 0.55 : 0.4;
  const conquer = legalActions.find(action => action.type === 'conquer');
  if (conquer && rng() < conquerChance) return conquer;

  const { target: unitTarget, dist: unitDist } = nearestOf(unit, enemies);
  const { target: cityTarget, dist: cityDist } = nearestOf(unit, enemyCities);
  const { target: barbTarget, dist: barbDist } = nearestOf(unit, barbarians);
  let target = cityTarget && cityDist <= unitDist ? cityTarget : unitTarget || cityTarget;
  if (barbTarget && (!target || barbDist < hexDistance(unit.q, unit.r, target.q, target.r))) target = barbTarget;
  if (style === 'aggressive' && cityTarget) target = cityTarget;
  // A siege under way close by draws soldiers in, on either side of it.
  const joined = nearestOf(unit, enemyCities.filter(city => besiegedNow(city, view.turn)));
  if (joined.target && joined.dist <= RELIEF_REACH) target = joined.target;
  // Next to a city it cannot take yet, a soldier goes for whoever defends it,
  // or rests there until company comes.
  if (target && target === cityTarget && cityDist === 1) target = unitTarget && unitDist <= RIVALS_AT_HAND ? unitTarget : null;
  // The defensive side does not go looking for a fight: it fills its cities.
  if (style === 'defensive') target = postFor(unit, side, ownCities, view);
  if (besieged) target = besieged;
  const steps = moves.filter(action => !enemyCities.some(city => city.q === action.q && city.r === action.r));
  if (!target || !steps.length || (target.q === unit.q && target.r === unit.r)) return wait;
  return closerOrWait(unit, [...steps].sort(byDistanceTo(target))[0], target, wait);
}

// A soldier in a city of its own stays put with an enemy soldier this close,
// and one next to a rival city it cannot take goes for units this close.
const GUARD_REACH = 2;
const RIVALS_AT_HAND = 4;

function guards(unit, ownCities, enemies) {
  return ownCities.some(city => city.q === unit.q && city.r === unit.r)
    && enemies.some(enemy => !isCivilian(enemy.unitType) && hexDistance(unit.q, unit.r, enemy.q, enemy.r) <= GUARD_REACH);
}

// Where a soldier of a defensive side belongs: the nearest city of its own
// with no other soldier in it, or beside the nearest one when all are full.
// null when it is there already.
function postFor(unit, side, ownCities, view) {
  const others = ((side === 'human' ? view.humans : view.bots) || []).filter(u => u.alive && u.id !== unit.id);
  const open = ownCities.filter(city => !others.some(u => u.q === city.q && u.r === city.r));
  const { target, dist } = nearestOf(unit, open.length ? open : ownCities);
  return dist <= (open.length ? 0 : GUARD_REACH) ? null : target;
}

// ---- The calm way of playing (a world, mundo.js) ---------------------------------
// It settles where there is room for two, keeps its people off the land of the
// others, sees to raiders, and lifts a hand only against whoever hit it lately
// (rules.js does not even offer it anything else). It never besieges a city.

// Hexes it leaves between a city of its own and one of somebody else, how close
// to home it claims land, and the share of the island it stops growing at.
export const CALM_SPACE = 6;
export const CALM_HOME = 3;
export const CALM_SHARE = 0.3;

function leavesSpace(view, side, q, r) {
  return (view.cities || []).every(city => city.owner === side || hexDistance(city.q, city.r, q, r) >= CALM_SPACE);
}

function chooseCalmAction(unit, side, legalActions, view, { rng = Math.random, explore = null } = {}) {
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const rivals = ((side === 'human' ? view.bots : view.humans) || []).filter(u => u.alive);
  const own = (view.cities || []).filter(city => city.owner === side);
  const nearHome = (hex, reach) => own.some(city => hexDistance(city.q, city.r, hex.q, hex.r) <= reach);
  const angry = isCalm(view, side) ? !atPeace(view, side) : false;
  const attack = bestAttack(unit, legalActions.filter(action => action.type !== 'attack' || angry || !rivals.some(u => u.id === action.targetId)), view);
  if (attack) return attack;

  const land = hex => view.mapByKey?.[key(hex.q, hex.r)];
  const theirs = hex => land(hex)?.owner === enemyOf(side) || (view.cities || []).some(city => city.owner !== side && city.q === hex.q && city.r === hex.r);
  const moves = legalActions.filter(action => action.type === 'move' && !theirs(action));
  const toward = goal => (moves.length ? closerOrWait(unit, [...moves].sort(byDistanceTo(goal))[0], goal, wait) : wait);

  const besieged = cityToRelieve(unit, own, view);
  if (besieged) return unit.q === besieged.q && unit.r === besieged.r ? wait : toward(besieged);
  const callers = [...raidersIn(view), ...campsIn(view), ...(angry ? rivals.filter(u => !isCivilian(u.unitType)) : [])].filter(foe => nearHome(foe, BARBARIAN_REACH));
  const { target: caller } = nearestOf(unit, callers);
  if (caller) return toward(caller);
  const visit = favourAction(unit, side, legalActions, view) || visitNear(unit, side, legalActions, view, { reach: PLACE_REACH.calm });
  if (visit) return visit;

  const conquer = legalActions.find(action => action.type === 'conquer' && nearHome(action, CALM_HOME) && leavesSpace(view, side, action.q, action.r));
  if (conquer && rng() < 0.4) return conquer;
  // One in three goes out to see the world; the others stay with their own.
  if (explore && moves.length && unit.id % 3 === 0) return toward(explore);
  const post = postFor(unit, side, own, view);
  return post ? toward(post) : wait;
}

// The attack worth making (M8): the most damage dealt minus damage taken,
// a kill counting double (a kill draws no counter-blow). Never one whose
// counter-blow would kill the unit, nor one that costs more HP than it
// deals. null when none is worth it.
export function bestAttack(unit, legalActions, view) {
  // Without the M8 combat rules there is no counter-blow: the first attack.
  if (!view?.rules?.combat) return legalActions.find(action => action.type === 'attack') || null;
  let pick = null;
  let pickValue = -Infinity;
  for (const action of legalActions) {
    if (action.type !== 'attack') continue;
    const target = targetIn(view, action.targetId);
    if (!target) {
      if (!pick) pick = action;
      continue;
    }
    let value = 0;
    try {
      const { preview } = combatPreview(view, unit, target);
      const kills = !!preview.kills;
      if (!kills && preview.defenderDamage >= unit.hp) continue;
      value = preview.attackerDamage * (kills ? 2 : 1) - preview.defenderDamage;
      if (value <= 0) continue;
    } catch {
      value = 0;
    }
    if (value > pickValue) {
      pick = action;
      pickValue = value;
    }
  }
  return pick;
}

function targetIn(view, id) {
  return [...(view.humans || []), ...(view.bots || []), ...(view.barbarians || [])].find(u => u.id === id && u.alive !== false)
    || (view.camps || []).find(camp => camp.id === id)
    || null;
}

// A unit that already moved this turn stops rather than step to a hex no
// closer to its goal (road moves leave small change that used to make units
// pace back and forth).
function closerOrWait(unit, move, goal, wait) {
  if (!move || !Number.isFinite(unit.movesLeft) || !Number.isFinite(unit.mpMax) || unit.movesLeft >= unit.mpMax) return move;
  return hexDistance(move.q, move.r, goal.q, goal.r) < hexDistance(unit.q, unit.r, goal.q, goal.r) ? move : wait;
}

// The order an AI side's units are asked in (M7): units next to a visible
// enemy first, then settlers, then the rest, each group in roster order.
export function orderUnitsForAi(units, side, view) {
  const enemy = enemyOf(side);
  const enemies = [...((enemy === 'human' ? view?.humans : view?.bots) || []).filter(u => u.alive), ...raidersIn(view)];
  const rank = unit => {
    if (enemies.some(other => hexDistance(other.q, other.r, unit.q, unit.r) === 1)) return 0;
    return unit.unitType === 'settler' ? 1 : 2;
  };
  return units
    .map((unit, index) => ({ unit, index, rank: rank(unit) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(entry => entry.unit);
}

/** What chooseCityBuild answers when a city of a world has all it needs. */
export const REST = 'rest';

// The produce action for the heuristic's pick (chooseCityBuild), else the
// first legal one (a military unit comes first in the production list). null
// for REST: the city is left alone.
export function produceActionFor(legalActions, itemId) {
  if (itemId === REST) return null;
  const produce = (legalActions || []).filter(action => action.type === 'produce');
  return produce.find(action => action.itemId === itemId) || produce[0] || null;
}

// The research action for the heuristic's pick (chooseBotResearch), else
// the first legal one.
export function researchActionFor(legalActions, techId) {
  const research = (legalActions || []).filter(action => action.type === 'research');
  return research.find(action => action.techId === techId) || research[0] || null;
}

// The build a side's AI queues in an idle city (the bot build order, also
// used for the AI-run human side and for one-click suggestions). The
// capital builds the Beacon as soon as Deep Signal opens it. turn (optional):
// with it, a city under siege arms itself before anything else. state (optional):
// with the one of a world, the order for a world (chooseWorldBuild).
export function chooseCityBuild({ city, side, cities, units, beacons, turn = null, state = null }) {
  if (isWorld(state)) return chooseWorldBuild(state, city, side);
  const own = (cities || []).filter(candidate => candidate.owner === side);
  const roster = (units || []).filter(unit => unit.kind === side && unit.alive);
  const queued = (test) => own.reduce((sum, c) => sum + c.queue.items.filter(test).length, 0);
  const settlersPending = roster.filter(u => u.unitType === 'settler').length + queued(item => item.unitType === 'settler');
  const militaryCount = roster.filter(u => !isCivilian(u.unitType)).length
    + queued(item => item.kind === 'unit' && !isCivilian(item.unitType));
  const workerCount = roster.filter(u => u.unitType === 'worker').length + queued(item => item.unitType === 'worker');
  const beaconHome = own.find(c => c.capital) || own[0] || null;
  const beaconCity = !!beaconHome && beaconHome.id === city.id && !beaconTaken(beacons, cities, side);
  const available = city.queue.options.map(option => option.id);
  if (turn != null && besiegedNow(city, turn)) return bestMilitaryUnit(side, available);
  return chooseAutoBuild({ side, city, cityCount: own.length, settlersPending, militaryCount, workerCount, available, beaconCity });
}

// ---- What a city builds in a world ----------------------------------------------
// Nobody is going to win, so nothing is built for its own sake: hands for the
// land, a pioneer while there is somewhere to settle, enough soldiers to keep
// the raiders out, every building once, the Beacon for whoever plays (it is the
// tallest thing on the island), and then the city rests.

const WORLD_BUILD_ORDER = ['granary', 'workshop', 'library', 'market', 'walls', 'datahall'];

export function chooseWorldBuild(state, city, side) {
  const ctx = queueContext(state, side);
  const can = id => canQueueItem(city, id, ctx).ok;
  const own = state.cities.filter(c => c.owner === side);
  const roster = (side === 'human' ? state.humans : state.bots).filter(u => u.alive);
  const queued = type => own.reduce((sum, c) => sum + c.queue.items.filter(item => item.unitType === type).length, 0);
  const soldiers = roster.filter(u => !isCivilian(u.unitType)).length
    + own.reduce((sum, c) => sum + c.queue.items.filter(item => item.kind === 'unit' && !isCivilian(item.unitType)).length, 0);
  const workers = roster.filter(u => u.unitType === 'worker').length + queued('worker');
  const pioneers = roster.filter(u => u.unitType === 'settler').length + queued('settler');
  const military = bestMilitaryUnit(side, city.queue.options.map(option => option.id));
  const calm = isCalm(state, side);

  if (besiegedNow(city, state.turn) && can(military)) return military;
  if (!calm && can('beacon')) return 'beacon';
  if (workers < workersWanted(own.length) && can('worker')) return 'worker';
  if (!pioneers && can('settler') && roomToSettle(state, side)) return 'settler';
  if (soldiers <= own.length && can(military)) return military;
  return WORLD_BUILD_ORDER.find(can) || REST;
}

// Whether a city of a world with nothing on its list is fine as it is: there is
// nothing left for it to raise, and either nobody else fits or it has it all.
// Nobody nags about a city that rests.
export function cityRests(state, city) {
  if (!isWorld(state)) return false;
  const ctx = queueContext(state, city.owner);
  if (city.queue.options.some(option => option.kind !== 'unit' && canQueueItem(city, option.id, ctx).ok)) return false;
  return ctx.room <= 0 || WORLD_BUILD_ORDER.every(id => city.buildings.includes(id));
}

// Whether the side knows of a place for one more city that a pioneer can walk
// to. The calm rival stops at its share of the island and leaves space around
// the cities of the others.
export function roomToSettle(state, side) {
  const calm = isCalm(state, side);
  if (calm && bordersShare(state.mapCells, state.cities, side) >= CALM_SHARE) return false;
  return landOf(state, side, state.fog?.[side]?.seen).some(({ q, r }) => !foundCityBlocker(state.mapByKey, state.cities, q, r, side)
    && (!calm || leavesSpace(state, side, q, r)));
}

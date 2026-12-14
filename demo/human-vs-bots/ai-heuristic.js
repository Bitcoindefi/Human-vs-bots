// The heuristic AI: unit orders and the city build order. Pure: it reads
// only the view it is given (a side's fogView in the game and the sim), and
// any randomness comes from the rng the caller passes (seeded per match), so
// the same seed plays the same game.

import { hexDistance, key } from './hex.js';
import { beaconTaken, chooseAutoBuild, foundCityBlocker } from './empire.js';

function enemyOf(side) {
  return side === 'human' ? 'bot' : 'human';
}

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
  if (found) return found;
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');
  if (!moves.length) return wait;

  const enemy = enemyOf(side);
  const enemies = ((enemy === 'human' ? view.humans : view.bots) || []).filter(u => u.alive && u.unitType !== 'settler');
  const knownCities = view.cities || [];
  const ownCities = knownCities.filter(city => city.owner === side);

  const score = (q, r) => {
    const nearestCity = knownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const nearestOwn = ownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const threat = enemies.filter(other => hexDistance(other.q, other.r, q, r) <= 1).length;
    const legalSite = !foundCityBlocker(view.mapByKey || {}, knownCities, q, r, side);
    let value = Math.min(nearestCity, 3) * 10 - threat * 25;
    if (legalSite) value += 40;
    if (Number.isFinite(nearestOwn)) value += nearestOwn <= 5 ? nearestOwn : 5 - (nearestOwn - 5) * 2;
    return value;
  };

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

// Orders for one unit from its legal actions (rules.js legalActionsFor).
// opts.style: the side's play style (balanced, aggressive, defensive,
// swarm); opts.rng: a seeded random function; opts.explore: the hex to
// scout toward when no enemy is known (nearestUnseenHex).
export function chooseHeuristicAction(unit, side, legalActions, view, { style = 'balanced', rng = Math.random, explore = null } = {}) {
  if (unit.unitType === 'settler') return chooseSettlerAction(unit, side, legalActions, view);
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');

  const enemy = enemyOf(side);
  const enemies = ((enemy === 'human' ? view.humans : view.bots) || []).filter(u => u.alive);
  const enemyCities = (view.cities || []).filter(city => city.owner === enemy);
  if (!enemies.length && !enemyCities.length) {
    // No enemy in sight: walk toward the nearest hex this side never saw.
    if (!explore || !moves.length) return wait;
    return [...moves].sort(byDistanceTo(explore))[0];
  }

  const attack = legalActions.find(action => action.type === 'attack');
  if (attack) return attack;

  // Walking into an empty enemy city captures it.
  const capture = moves.find(action => enemyCities.some(city => city.q === action.q && city.r === action.r));
  if (capture) return capture;

  const conquerChance = style === 'defensive' ? 0.7 : style === 'swarm' ? 0.55 : 0.4;
  const conquer = legalActions.find(action => action.type === 'conquer');
  if (conquer && rng() < conquerChance) return conquer;

  const { target: unitTarget, dist: unitDist } = nearestOf(unit, enemies);
  const { target: cityTarget, dist: cityDist } = nearestOf(unit, enemyCities);
  const target = cityTarget && cityDist <= unitDist ? cityTarget : unitTarget || cityTarget;
  if (!target || !moves.length) return wait;

  const toward = byDistanceTo(target);
  const sorted = [...moves].sort(style === 'defensive' ? (a, b) => toward(b, a) : toward);
  return sorted[0];
}

// The build a side's AI queues in an idle city (the bot build order, also
// used for the AI-run human side and for one-click suggestions). The
// capital builds the Beacon as soon as Deep Signal opens it.
export function chooseCityBuild({ city, side, cities, units, beacons }) {
  const own = (cities || []).filter(candidate => candidate.owner === side);
  const roster = (units || []).filter(unit => unit.kind === side && unit.alive);
  const queued = (test) => own.reduce((sum, c) => sum + c.queue.items.filter(test).length, 0);
  const settlersPending = roster.filter(u => u.unitType === 'settler').length + queued(item => item.unitType === 'settler');
  const militaryCount = roster.filter(u => u.unitType !== 'settler').length
    + queued(item => item.kind === 'unit' && item.unitType !== 'settler');
  const beaconHome = own.find(c => c.capital) || own[0] || null;
  const beaconCity = !!beaconHome && beaconHome.id === city.id && !beaconTaken(beacons, cities, side);
  const available = city.queue.options.map(option => option.id);
  return chooseAutoBuild({ side, city, cityCount: own.length, settlersPending, militaryCount, available, beaconCity });
}

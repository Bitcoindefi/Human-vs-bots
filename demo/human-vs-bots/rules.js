// The rules engine: movement points, reachable hexes, legal actions and
// applying an action. Pure: no DOM, no randomness, no clock. The human click
// path, every AI and the headless simulator (turn.js) all go through applyAction, so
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
//
// M8: neutral raiders (state.barbarians, kind 'barbarian') and their camps
// (state.camps) stand on the map: they block hexes for everyone and can be
// attacked by both sides. With state.rules.combat set, attacks resolve through
// the engine's combat-model on the hex distance (terrain defence, unit-family
// counters, flanking, counter-damage, XP and promotions, city, Ramparts,
// fortify and camp bonuses); a military unit that waits with all its moves
// fortifies. Older states without rules.combat fight exactly as before.
//
// 0.12: whoever is on or next to a place of the island (lugares.js) can see to
// it (visit), in one of its two ways. It costs what it says and the rest of the
// turn, and it is done for both sides.

import { CITY_BUILDINGS } from '../engine/city-model.js';
import { applyCombatResult, calculateCombatPreview, formatCombatPreview } from '../engine/combat-model.js';
import { createBarbarianUnit } from '../engine/barbarian-model.js';
import { costQueue, HEX_DIRS, hexDistance, key } from './hex.js';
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
  unitDisplayName,
} from './empire.js';
import { atPeace, crowdOf, isCalm, isWorld, landOf } from './mundo.js';
import { atPlace, buildOver, cityNear, goodSpot, isOpen, JOINS, placeAt, placeById, placeOptions, plantBeyond, settlePlace, shownBy, standBy } from './lugares.js';
import { findTech, getAvailableTechs, selectResearch } from './tech-tree.js';

export { MOVE_COST, moveCost, stepCost } from './terrain-work.js';

export const THIRDS = 3;

// Moves per turn, in whole hexes of open ground: 3 on foot, 6 for the fast
// units (the tier 2 and tier 3 units of both sides), 2 for raiders.
export const UNIT_MOVES = Object.freeze({
  warrior: 3,
  robot: 3,
  settler: 3,
  worker: 3,
  car: 6,
  robot_mk2: 6,
  tank: 6,
  sentinel: 6,
  raider: 2,
});

// Legal move actions offered per unit: the nearest MOVE_CAP reachable hexes,
// plus the best step toward each goal (the nearest known enemy city, the
// nearest city of its own under siege and any goal the caller adds, such as
// the nearest unseen hex).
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

// Gives a unit its full moves for a new turn. One that has to stay where it is
// (unit.stays, turns: a visit can ask for them) has none.
export function refreshMoves(unit) {
  unit.mpMax = mpMaxOf(unit);
  if (unit.stays > 0) {
    unit.stays -= 1;
    endTurn(unit);
    return unit;
  }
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

export const BARBARIAN = 'barbarian';

function rosterOf(state, side) {
  if (side === BARBARIAN) return state.barbarians || [];
  return (side === 'human' ? state.humans : state.bots) || [];
}

function byPosOf(state, side) {
  if (side === BARBARIAN) {
    if (!state.barbariansByPos) state.barbariansByPos = {};
    return state.barbariansByPos;
  }
  return side === 'human' ? state.humansByPos : state.botsByPos;
}

function unitById(state, id) {
  return rosterOf(state, 'human').find(unit => unit.id === id)
    || rosterOf(state, 'bot').find(unit => unit.id === id)
    || rosterOf(state, BARBARIAN).find(unit => unit.id === id)
    || null;
}

export function unitAt(state, q, r, side) {
  const id = (side === BARBARIAN ? state.barbariansByPos : side === 'human' ? state.humansByPos : state.botsByPos)?.[key(q, r)];
  if (id == null) return null;
  const unit = rosterOf(state, side).find(candidate => candidate.id === id);
  return unit?.alive ? unit : null;
}

// A living raider on (q, r), or null.
export function raiderAt(state, q, r) {
  return unitAt(state, q, r, BARBARIAN);
}

// A raider camp on (q, r) (state.camps, or the camps a fogView knows), or null.
export function campAt(state, q, r) {
  const id = state.campsByPos?.[key(q, r)];
  const list = state.camps || [];
  if (id != null) return list.find(camp => camp.id === id && !camp.cleared) || null;
  return list.find(camp => camp.q === q && camp.r === r && !camp.cleared) || null;
}

function campById(state, id) {
  return (state.camps || []).find(camp => camp.id === id && !camp.cleared) || null;
}

// The single occupancy test (M8): a human, bot or raider unit, or a camp.
export function isOccupied(state, q, r) {
  return !!unitAt(state, q, r, 'human') || !!unitAt(state, q, r, 'bot') || !!raiderAt(state, q, r) || !!campAt(state, q, r);
}

function occupied(state, q, r) {
  return isOccupied(state, q, r);
}

// What a soldier next to (q, r) may attack there that belongs to no side:
// the raider standing on it, else the camp itself.
export function barbarianTargetAt(state, q, r) {
  return raiderAt(state, q, r) || campAt(state, q, r);
}

export function cityAt(state, q, r) {
  const id = state.cityByPos?.[key(q, r)];
  if (id != null) return (state.cities || []).find(city => city.id === id) || null;
  return (state.cities || []).find(city => city.q === q && city.r === r) || null;
}

// ---- Who comes into the world -------------------------------------------------

/** Base numbers of every unit: the same for both sides, every rival and every difficulty. */
export const UNIT_STATS = Object.freeze({
  warrior: { hp: 95, atk: 16 },
  car: { hp: 130, atk: 23 },
  tank: { hp: 170, atk: 31 },
  robot: { hp: 120, atk: 20 },
  robot_mk2: { hp: 135, atk: 24 },
  sentinel: { hp: 165, atk: 30 },
  settler: { hp: 40, atk: 0 },
  worker: { hp: 40, atk: 0 },
});

/** A living unit of `side` with all its moves, not yet anywhere. */
export function createUnit(state, side, unitType) {
  const { hp, atk } = UNIT_STATS[unitType];
  return {
    id: state.nextId++,
    kind: side,
    unitType,
    q: 0,
    r: 0,
    hp,
    hpMax: hp,
    atk,
    // Movement points in thirds: 3 per hex of open ground.
    mpMax: movePoints(unitType),
    movesLeft: movePoints(unitType),
    acted: false,
    alive: true,
  };
}

/** Puts a new unit on a hex. */
export function spawnUnit(state, side, unitType, q, r) {
  const unit = createUnit(state, side, unitType);
  unit.q = q;
  unit.r = r;
  rosterOf(state, side).push(unit);
  byPosOf(state, side)[key(q, r)] = unit.id;
  return unit;
}

/**
 * A free land hex next to the city (never inside a rival city), else the city
 * itself when nobody stands in it, else null.
 */
export function spawnHex(state, city) {
  for (const [dq, dr] of HEX_DIRS) {
    const q = city.q + dq;
    const r = city.r + dr;
    const cell = state.mapByKey[key(q, r)];
    if (!cell || cell.terrain === 'water' || isOccupied(state, q, r)) continue;
    const other = state.cities.find(c => c.q === q && c.r === r);
    if (other && other.owner !== city.owner) continue;
    return { q, r };
  }
  return isOccupied(state, city.q, city.r) ? null : { q: city.q, r: city.r };
}

/**
 * A raider on a hex, of a camp or on its own. The engine's raider (hp 70,
 * strength 22, defence 10) keeps its hp and defence; its strength is already on
 * combat-model's scale, so its attack here is 22 / STRENGTH_SCALE.
 */
export function addRaider(state, at, { campId = null, turn = state.turn ?? 0 } = {}) {
  const made = createBarbarianUnit({ id: campId, x: at.q, y: at.r }, state.nextId++, turn);
  const mp = movePoints('raider');
  const unit = {
    id: made.id,
    kind: BARBARIAN,
    unitType: 'raider',
    q: made.x,
    r: made.y,
    hp: made.hp,
    hpMax: made.hp,
    atk: Math.round(made.atk / STRENGTH_SCALE),
    def: made.def,
    campId: made.campId,
    spawnedTurn: made.spawnedTurn,
    mpMax: mp,
    movesLeft: mp,
    acted: false,
    alive: true,
  };
  if (!state.barbarians) state.barbarians = [];
  state.barbarians.push(unit);
  byPosOf(state, BARBARIAN)[key(unit.q, unit.r)] = unit.id;
  return unit;
}

// ---- Movement --------------------------------------------------------------

// Somebody of `side` stands on (q, r): its own people walk past, and cannot
// stop there. A camp is no way through, not even for its raiders.
export function matesAt(state, side, q, r) {
  return !!unitAt(state, q, r, side) && !campAt(state, q, r);
}

// Every hex the unit can end its move on this turn, keyed by hex key:
// { q, r, cost, capture, prev } with the cheapest cost in thirds and the key
// of the hex it is entered from. A unit walks past its own people but never
// stops on top of them: the hexes it only crosses are in reach.through, with
// the same fields, and are nowhere to go. Rivals, raiders, camps and water shut
// the way. A rival city with nobody in it is a target, not a way through:
// `capture` marks it, and a move there is a siege (see besiege), made from a
// hex the soldier can stand on; settlers and workers never get one. Hexes
// missing from state.mapByKey (never seen, in a fogView) are not entered.
// until: a hex key: the search may stop once the way there is known for good.
export function reachable(state, unit, { until = null } = {}) {
  const budget = movesLeftOf(unit);
  if (budget <= 0) return new Map();
  return walk(state, unit, { budget, full: budget >= mpMaxOf(unit), until });
}

// The hexes of `reach` (what reachable gave) a unit crosses to get to `hex`,
// its own hex first: [{ q, r }, ...]. null when `hex` is not in reach.
export function pathTo(reach, unit, hex) {
  const start = key(unit.q, unit.r);
  const out = [];
  for (let k = key(hex.q, hex.r); k !== start;) {
    const step = reach.get(k) || reach.through?.get(k);
    if (!step) return null;
    out.push({ q: step.q, r: step.r });
    k = step.prev;
  }
  out.push({ q: unit.q, r: unit.r });
  return out.reverse();
}

// The cheapest way for `unit` to `to` with no limit of moves, as pathTo
// gives it, or null when there is none. Same doors as reachable: water,
// units of others and hexes the view does not hold are closed, and nobody walks
// through a rival city. `to` itself may be taken by someone (who may be gone
// by the time the unit arrives) or be a rival city, for a soldier.
export function cheapestPath(view, unit, to) {
  const goal = key(to.q, to.r);
  return pathTo(walk(view, unit, { goal }), unit, to);
}

// The search behind both (Dijkstra). full: a unit with all its moves can
// always take one step. goal: stop once this hex is settled.
function walk(state, unit, { budget = Infinity, full = false, goal = null, until = goal }) {
  const out = new Map();
  const through = new Map();
  out.through = through;
  const side = unit.kind;
  const civilian = isCivilian(unit.unitType);
  // Asked for thousands of times a turn: who has a city where, once.
  const cityOn = new Map((state.cities || []).map(city => [key(city.q, city.r), city]));
  const best = new Map([[key(unit.q, unit.r), 0]]);
  const frontier = costQueue();
  frontier.push({ q: unit.q, r: unit.r, cost: 0 });
  for (let cur = frontier.pop(); cur; cur = frontier.pop()) {
    const curKey = key(cur.q, cur.r);
    if (curKey === until) break;
    if (cur.cost > best.get(curKey)) continue;
    const here = cellAt(state, cur.q, cur.r);
    const crossing = through.has(curKey);
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = cellAt(state, q, r);
      if (!cell) continue;
      const step = stepCost(here, cell, side);
      if (!Number.isFinite(step)) continue;
      const mate = k !== goal && matesAt(state, side, q, r);
      if (k !== goal && !mate && occupied(state, q, r)) continue;
      const city = cityOn.get(k);
      // Raiders never enter a city (they plunder from next to it).
      if (city && side === BARBARIAN) continue;
      const capture = !!city && city.owner !== side;
      // Nobody besieges a city standing on somebody else's shoulders.
      if (capture && (civilian || crossing)) continue;
      let cost = cur.cost + step;
      if (cost > budget) {
        // A unit with all its moves can always take one step.
        if (cur.cost === 0 && full) cost = budget;
        else continue;
      }
      if (best.has(k) && best.get(k) <= cost) continue;
      best.set(k, cost);
      (mate ? through : out).set(k, { q, r, cost, capture, prev: curKey });
      if (k === goal || (!capture && cost < budget)) frontier.push({ q, r, cost });
    }
  }
  return out;
}

// The hex closest to `goal` (ties: cheaper, then the first one).
function bestStepToward(hexes, goal) {
  let pick = null;
  for (const hex of hexes) {
    if (!pick) { pick = hex; continue; }
    const d = hexDistance(hex.q, hex.r, goal.q, goal.r) - hexDistance(pick.q, pick.r, goal.q, goal.r);
    if (d < 0 || (d === 0 && hex.cost < pick.cost)) pick = hex;
  }
  return pick;
}

function nearestTo(unit, places) {
  let pick = null;
  let pickDist = Infinity;
  for (const place of places) {
    const d = hexDistance(unit.q, unit.r, place.q, place.r);
    if (d < pickDist) { pick = place; pickDist = d; }
  }
  return pick;
}

function nearestKnownEnemyCity(state, unit) {
  return nearestTo(unit, (state.cities || []).filter(city => city.owner !== unit.kind));
}

// The nearest city of its own under siege, for a soldier.
function besiegedHome(state, unit) {
  if (isCivilian(unit.unitType)) return null;
  return nearestTo(unit, (state.cities || []).filter(city => city.owner === unit.kind && besiegedNow(city, state.turn ?? 0)));
}

// Why this worker may not build `id` where it stands, or null when it may.
// `state` is the full state or a fogView (both carry rules and the side's
// own research).
export function improveBlocker(state, unit, id, side = unit?.kind) {
  if (!state.rules?.improvements?.[id]) return 'unknown-improvement';
  if (unit?.unitType !== 'worker') return 'not-a-worker';
  // Nobody ploughs or digs up a place; a road or a fence goes past it.
  if (['farm', 'mine'].includes(id) && placeAt(state, unit.q, unit.r)) return 'place-here';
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
  // The calm rival of a world besieges nobody and never throws the first blow.
  const calm = isCalm(state, side);
  const peace = atPeace(state, side);

  const reach = reachable(state, unit);
  const hexes = [...reach.values()].filter(hex => !(calm && hex.capture));
  const ordered = [...hexes].sort((a, b) => (
    hexDistance(unit.q, unit.r, a.q, a.r) - hexDistance(unit.q, unit.r, b.q, b.r)
    || a.cost - b.cost || a.r - b.r || a.q - b.q
  ));
  const chosen = new Set(ordered.slice(0, MOVE_CAP).map(hex => key(hex.q, hex.r)));
  const city = nearestKnownEnemyCity(state, unit);
  for (const goal of [city, besiegedHome(state, unit), ...goals].filter(Boolean)) {
    const step = bestStepToward(hexes, goal);
    if (step) chosen.add(key(step.q, step.r));
  }
  for (const hex of ordered) {
    if (chosen.has(key(hex.q, hex.r))) actions.push({ type: 'move', unitId: unit.id, q: hex.q, r: hex.r });
  }

  if (!isCivilian(unit.unitType)) {
    for (const [dq, dr] of HEX_DIRS) {
      const q = unit.q + dq;
      const r = unit.r + dr;
      const target = (!peace && unitAt(state, q, r, enemy)) || barbarianTargetAt(state, q, r);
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

  // The calm neighbour of a world leaves things where they are.
  for (const place of calm ? [] : state.places || []) {
    if (!isOpen(place) || !atPlace(unit, place)) continue;
    for (const option of placeOptions(state, unit, place)) {
      if (option.ok) actions.push({ type: 'visit', unitId: unit.id, placeId: place.id, choice: option.choice });
    }
  }

  actions.push({ type: 'wait', unitId: unit.id });
  return actions;
}

// ---- Empire decisions (M7) ------------------------------------------------

// Whether a pioneer still has somewhere to walk to, as far as the side knows:
// land it has not seen may be good.
function landToSettle(state, side) {
  const seen = state.fog?.[side]?.seen;
  return landOf(state, side).some(({ q, r }) => (seen && !seen.has(key(q, r))) || !foundCityBlocker(state.mapByKey, state.cities, q, r, side));
}

// What canQueueItem needs to know beyond the city: whether the side has its
// Beacon under way and, in a world, how many more people it has room for and
// whether there is land left for a city.
export function queueContext(state, side) {
  const taken = beaconTaken(state.beacons || {}, state.cities || [], side);
  if (!isWorld(state)) return { beaconTaken: taken };
  const { room, pioneerRoom, full } = crowdOf(state, side);
  return { beaconTaken: taken, room, pioneerRoom, full, land: landToSettle(state, side) };
}

// What a city may start building: one produce action per production item
// its side has unlocked (productionOptionsFor) that the city can queue now
// (canQueueItem: a settler needs pop 2, a building is built once, one Beacon
// per side, and in a world there has to be room for one more).
export function getLegalCityActions(state, city) {
  if (!city?.queue) return [];
  const side = city.owner;
  const researched = state.research?.[side]?.researched || null;
  const ctx = queueContext(state, side);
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
  const queued = queueItem(city, action.itemId, queueContext(state, side));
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

// ---- Combat (M8) -------------------------------------------------------------
// Units are projected onto combat-model as { type, owner, x: q, y: r, atk,
// def, hp, xp, level } and the results written back. Attack values in this
// game are on a smaller scale than combat-model's strengths, so they are
// multiplied by STRENGTH_SCALE (a warrior's 16 becomes 22.4, close to the
// model's 22 to 28 range); defence values below are already on its scale.

export const STRENGTH_SCALE = 1.4;

// The unit families: infantry beats mounted, mounted beats armor, armor
// beats infantry (combat-model's spear, cavalry and sword counters).
export const UNIT_FAMILY = Object.freeze({
  warrior: 'infantry', settler: 'infantry', worker: 'infantry', robot: 'infantry', raider: 'infantry',
  car: 'mounted', robot_mk2: 'mounted',
  tank: 'armor', sentinel: 'armor',
  camp: 'fort',
});
export const FAMILY_LABEL = Object.freeze({ infantry: 'Infantry', mounted: 'Mounted', armor: 'Armor', fort: 'Camp' });
const FAMILY_TYPE = { infantry: 'spearman', mounted: 'cavalry', armor: 'swordsman', fort: 'warrior' };

export const UNIT_DEFENSE = Object.freeze({
  warrior: 10, car: 11, tank: 18, robot: 12, robot_mk2: 13, sentinel: 18,
  settler: 4, worker: 4, raider: 10, camp: 12,
});

export const CITY_DEFENSE = 0.25;
export const FORTIFY_DEFENSE = 0.25;
export const CAMP_DEFENSE = 0.25;
// A camp hits back weakly (its watchmen), on the same scale as unit attack.
export const CAMP_ATTACK = 9;
// Clearing a camp: production for the nearest own city's next build.
export const CAMP_REWARD = 15;
// Rest: a unit that neither moved nor fought heals this share of its HP
// each turn, more inside its own borders.
export const HEAL_FIELD = 0.1;
export const HEAL_HOME = 0.15;

const MODIFIER_LABELS = { 'Type advantage': 'Counter', 'Defender type advantage': 'Defender counter' };

export function defenseOf(unit) {
  return Number.isFinite(unit?.def) ? unit.def : (UNIT_DEFENSE[unit?.unitType] ?? 10);
}

export function familyOf(unit) {
  return UNIT_FAMILY[unit?.unitType] || 'infantry';
}

// A camp as a combatant (it is not a unit; it has hp and a fixed defence).
function campCombatUnit(camp) {
  return { id: camp.id, kind: BARBARIAN, unitType: 'camp', q: camp.q, r: camp.r, hp: camp.hp, hpMax: camp.hpMax, atk: CAMP_ATTACK, alive: true };
}

function project(unit) {
  return {
    id: unit.id,
    type: FAMILY_TYPE[familyOf(unit)],
    owner: unit.kind,
    x: unit.q,
    y: unit.r,
    hp: unit.hp,
    xp: unit.xp || 0,
    level: unit.level || 1,
    atk: (Number(unit.atk) || 0) * STRENGTH_SCALE,
    def: defenseOf(unit),
  };
}

const hexMeasure = (a, b) => hexDistance(a.x, a.y, b.x, b.y);

// Defence bonuses on top of terrain: city (+25%) and its Ramparts
// (city-model walls defense 15 = +15%) for a unit in its own city, fortified
// (+25%) for a soldier that rested, camp (+25%) for a camp or a raider on it.
export function defenseBonuses(state, defender) {
  const out = [];
  if (defender.unitType === 'camp') {
    out.push({ label: 'Camp', value: CAMP_DEFENSE });
    return out;
  }
  const city = cityAt(state, defender.q, defender.r);
  if (city && city.owner === defender.kind) {
    out.push({ label: 'City', value: CITY_DEFENSE });
    const walls = (city.buildings || []).reduce((sum, id) => sum + (CITY_BUILDINGS[id]?.defense || 0), 0);
    if (walls) out.push({ label: 'Ramparts', value: walls / 100 });
  }
  if (defender.fortified && !isCivilian(defender.unitType) && defender.kind !== BARBARIAN) out.push({ label: 'Fortified', value: FORTIFY_DEFENSE });
  if (defender.kind === BARBARIAN && campAt(state, defender.q, defender.r)) out.push({ label: 'Camp', value: CAMP_DEFENSE });
  return out;
}

function combatTarget(state, id) {
  const unit = unitById(state, id);
  if (unit) return unit;
  const camp = campById(state, id);
  return camp ? campCombatUnit(camp) : null;
}

function nameOf(unit) {
  if (unit.unitType === 'camp') return 'Raider camp';
  if (unit.kind === BARBARIAN) return 'Raider';
  return unitDisplayName(unit.kind, unit.unitType);
}

// The fight `attacker` -> `defender` would give now: combat-model's preview
// ({ attackerDamage, defenderDamage, modifiers, inRange, ... }) plus the
// projected combatants and a one-line text (formatCombatPreview, with this
// game's unit names). A blow that destroys the defender draws no
// counter-blow: preview.kills is true and defenderDamage is 0. Reads the
// full state or a fogView.
export function combatPreview(state, attacker, defender) {
  const target = defender.unitType === 'camp' || defender.alive !== undefined ? defender : campCombatUnit(defender);
  const a = project(attacker);
  const d = project(target);
  const others = [...rosterOf(state, 'human'), ...rosterOf(state, 'bot'), ...rosterOf(state, BARBARIAN)]
    .filter(u => u.alive && u.id !== attacker.id && u.id !== target.id && hexDistance(u.q, u.r, target.q, target.r) <= 1)
    .map(project);
  const terrain = cellAt(state, target.q, target.r)?.terrain || 'plains';
  const raw = calculateCombatPreview(a, d, {
    map: { [target.r]: { [target.q]: terrain } },
    units: [a, d, ...others],
    distance: hexMeasure,
    extraDefense: defenseBonuses(state, target),
  });
  const kills = !!raw.inRange && raw.attackerDamage >= target.hp;
  const preview = {
    ...raw,
    defenderDamage: kills ? 0 : raw.defenderDamage,
    kills,
    modifiers: raw.modifiers.map(mod => ({ ...mod, label: MODIFIER_LABELS[mod.label] || mod.label })),
    attackerLabel: nameOf(attacker),
    defenderLabel: nameOf(target),
  };
  return { preview, a, d, text: previewText(preview) };
}

// formatCombatPreview, saying so when the blow destroys the target:
// "Warrior deals 16 and destroys it, no counter (Hill defense)".
function previewText(preview) {
  const text = formatCombatPreview(preview);
  if (!preview.kills) return text;
  return text.replace(`deals ${preview.attackerDamage}, no counter`, `deals ${preview.attackerDamage} and destroys it, no counter`);
}

// Short tags for the modifiers that mattered ('Hill defense', 'Counter').
export function modifierLabels(preview) {
  return (preview?.modifiers || []).map(mod => mod.label);
}

function clearCamp(state, camp, side, events) {
  camp.hp = 0;
  camp.cleared = true;
  state.camps = (state.camps || []).filter(other => other.id !== camp.id);
  if (state.campsByPos && state.campsByPos[key(camp.q, camp.r)] === camp.id) delete state.campsByPos[key(camp.q, camp.r)];
  const city = side === BARBARIAN ? null : cityNear(state, side, camp.q, camp.r);
  if (city) city.prodBonus = (city.prodBonus || 0) + CAMP_REWARD;
  if (side === 'human' && isWorld(state)) state.world = { ...state.world, cleared: (state.world?.cleared || 0) + 1 };
  events.push({ type: 'camp_cleared', side, campId: camp.id, q: camp.q, r: camp.r, cityId: city?.id ?? null, cityName: city?.name ?? null, reward: city ? CAMP_REWARD : 0 });
}

// The calm rival of a world remembers when the other side last hit it. What
// raiders do to it is no quarrel with its neighbour.
function noteBlow(state, victim, by) {
  if (by !== BARBARIAN && isCalm(state, victim)) state.world = { ...state.world, hurt: state.turn ?? 0 };
}

// A level more hits harder and holds longer.
function toughen(unit) {
  const def = defenseOf(unit);
  unit.atk = Math.max((unit.atk || 0) + 1, Math.round((unit.atk || 0) * 1.08));
  unit.def = Math.max(def + 1, Math.round(def * 1.06));
}

function resolveAttack(state, unit, target, side, events) {
  noteBlow(state, target.kind, side);
  const { preview, a, d, text } = combatPreview(state, unit, target);
  const result = applyCombatResult(a, d, preview);
  const camp = target.unitType === 'camp' ? campById(state, target.id) : null;
  if (camp) camp.hp = d.hp;
  else target.hp = d.hp;
  unit.hp = a.hp;
  unit.xp = a.xp;
  unit.level = a.level;
  unit.fortified = false;
  events.push({
    type: 'attacked',
    unitId: unit.id,
    targetId: target.id,
    side,
    targetSide: target.kind,
    dmg: preview.attackerDamage,
    counter: preview.defenderDamage,
    modifiers: modifierLabels(preview),
    text,
  });
  if (result.attackerPromoted) toughen(unit);
  if (d.hp <= 0) {
    if (camp) clearCamp(state, camp, side, events);
    else {
      killUnit(state, target);
      events.push({ type: 'destroyed', unitId: target.id, side: target.kind, by: unit.id });
    }
  }
  if (unit.hp <= 0) {
    killUnit(state, unit);
    events.push({ type: 'destroyed', unitId: unit.id, side: unit.kind, by: target.id, counter: true });
  } else {
    endTurn(unit);
    if (result.attackerPromoted) events.push({ type: 'promoted', unitId: unit.id, side, level: unit.level });
  }
}

// Rest (M8, with state.rules.combat): every living unit of `side` that
// stayed fortified heals (HEAL_HOME inside its own borders, else
// HEAL_FIELD). Call once per completed turn, before moves are refreshed.
export function healUnits(state, side) {
  const healed = [];
  for (const unit of rosterOf(state, side)) {
    if (!unit.alive || !unit.fortified || unit.hp >= unit.hpMax) continue;
    const home = cellAt(state, unit.q, unit.r)?.owner === side;
    const gain = Math.max(1, Math.round(unit.hpMax * (home ? HEAL_HOME : HEAL_FIELD)));
    unit.hp = Math.min(unit.hpMax, unit.hp + gain);
    healed.push({ unitId: unit.id, gain });
  }
  return healed;
}

// ---- Sieges ------------------------------------------------------------------
// A rival city with nobody in it does not fall to the first soldier who walks
// up: it holds out. Each attempt, made from the next hex, takes 1 off what
// the city has left and SIEGE.blow HP off the soldier, and ends its turn.
// At 0 the soldier walks in. A whole turn without an attempt and the city is
// as strong as ever.

export const SIEGE = Object.freeze({ base: 6, walls: 4, popShare: 2, blow: 12 });

// How many attempts a city holds out for: 6, plus 4 with Ramparts, plus 1
// for every 2 people.
export function siegeMax(city) {
  const walls = (city.buildings || []).includes('walls') ? SIEGE.walls : 0;
  return SIEGE.base + walls + Math.floor((city.pop || 0) / SIEGE.popShare);
}

// True while somebody lays siege to the city: an attempt this turn or the
// last one.
export function besiegedNow(city, turn) {
  return !!city?.siege && turn - city.siege.turn <= 1;
}

// How many attempts the city can still take.
export function siegeLeft(city, turn) {
  const max = siegeMax(city);
  return besiegedNow(city, turn) ? Math.min(max, city.siege.left) : max;
}

// ---- Applying actions (full state only) ---------------------------------

export function attackDamage(attacker, defenderCell) {
  const defense = TERRAIN_DEFENSE[defenderCell?.terrain] || 1;
  return Math.max(MIN_DAMAGE, Math.round(attacker.atk / defense));
}

function setPos(state, unit, q, r) {
  const byPos = byPosOf(state, unit.kind);
  delete byPos[key(unit.q, unit.r)];
  unit.q = q;
  unit.r = r;
  byPos[key(q, r)] = unit.id;
}

function killUnit(state, unit) {
  unit.alive = false;
  if (unit.task) unit.task = null;
  const byPos = byPosOf(state, unit.kind);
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
  buildOver(state, q, r);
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
    events.push({ type: 'razed', cityId: city.id, cityName: city.name, from, by: unit.kind, unitId: unit.id, q: city.q, r: city.r });
    return;
  }
  Object.assign(city, result.city);
  transferCityTerritory(state.mapCells, city);
  claimCityTerritory(state.mapByKey, city);
  events.push({ type: 'captured', cityId: city.id, cityName: city.name, from, by: unit.kind, unitId: unit.id, q: city.q, r: city.r, pop: city.pop });
}

function walkTo(state, unit, path, cost, side, events) {
  const from = path[0];
  const to = path[path.length - 1];
  setPos(state, unit, to.q, to.r);
  unit.fortified = false;
  spend(unit, cost);
  events.push({ type: 'moved', unitId: unit.id, side, from, to, path, cost });
}

// A soldier sent at an empty rival city: it walks up to the hex next to it
// and makes one attempt (see SIEGE). The attempt that leaves the city at 0
// also takes the soldier in, if it lives through it.
function besiege(state, unit, reach, dest, side, events) {
  const city = cityAt(state, dest.q, dest.r);
  const path = pathTo(reach, unit, dest);
  const stand = path.slice(0, -1);
  if (stand.length > 1) walkTo(state, unit, stand, reach.get(dest.prev).cost, side, events);
  const turn = state.turn ?? 0;
  noteBlow(state, city.owner, side);
  const max = siegeMax(city);
  const left = Math.max(0, siegeLeft(city, turn) - 1);
  city.siege = { turn, left };
  unit.hp = Math.max(0, unit.hp - SIEGE.blow);
  unit.fortified = false;
  events.push({ type: 'besieged', unitId: unit.id, side, cityId: city.id, q: city.q, r: city.r, left, max, dmg: SIEGE.blow });
  if (unit.hp <= 0) {
    killUnit(state, unit);
    events.push({ type: 'destroyed', unitId: unit.id, side, by: null });
  } else if (left === 0) {
    city.siege = null;
    walkTo(state, unit, path.slice(-2), dest.cost - (reach.get(dest.prev)?.cost ?? 0), side, events);
    captureCityWith(state, unit, city, events);
  }
  endTurn(unit);
}

// ---- Places --------------------------------------------------------------------

// A little science for whoever was shown something and had seen it all.
const NOTHING_NEW = 6;

// Sees to a place in one of its ways (an option of lugares.placeOptions, open).
// The event says what came of it: { type: 'visited', unitId, side, placeId, kind,
// tale, choice, q, r, cityId, cityName, cost, gives, later, shows: [hex keys],
// joined: the id of who came along, woke: [ids of raiders], good: { q, r,
// resource }, beyond: the id of the place behind a bridge }.
function visit(state, unit, place, option, side, events) {
  const { cost } = option;
  const gives = { ...option.gives };
  const city = (state.cities || []).find(candidate => candidate.id === option.cityId) || null;
  if (unit.task) {
    events.push({ type: 'work_stopped', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: unit.task.improvement, reason: 'moved' });
    unit.task = null;
  }
  if (cost.life) unit.hp -= cost.life;
  if (cost.food) city.food -= cost.food;
  if (cost.prod) {
    // What a camp left there goes first, then the build under way.
    const spare = Math.min(city.prodBonus || 0, cost.prod);
    city.prodBonus = (city.prodBonus || 0) - spare;
    city.queue = { ...city.queue, progress: city.queue.progress - (cost.prod - spare) };
  }
  settlePlace(state, place, option, side);
  if (side === 'human' && isWorld(state)) state.world = { ...state.world, visits: (state.world?.visits || 0) + 1 };
  const shows = shownBy(state, side, place, gives);
  if (gives.point && !shows.length) gives.sci = (gives.sci || 0) + NOTHING_NEW;
  if (gives.prod) city.prodBonus = (city.prodBonus || 0) + gives.prod;
  if (gives.food) city.food = (city.food || 0) + gives.food;
  if (gives.people) city.pop += gives.people;
  if (gives.sci) {
    const research = state.research[side];
    state.research = { ...state.research, [side]: { ...research, progress: (research.progress || 0) + gives.sci } };
  }
  if (gives.heal) unit.hp = unit.hpMax;
  if (gives.level) {
    unit.level = (unit.level || 1) + gives.level;
    toughen(unit);
  }
  const event = {
    type: 'visited', unitId: unit.id, side, placeId: place.id, kind: place.kind, tale: place.tale, choice: option.choice, q: place.q, r: place.r,
    cityId: city?.id ?? null, cityName: city?.name ?? null, cost: { ...cost }, gives, later: option.later, shows, joined: null, woke: [], good: null, beyond: null,
  };
  if (gives.good) {
    const spot = goodSpot(state, city);
    if (spot) {
      spot.cell.resource = spot.resource;
      event.good = { q: spot.cell.q, r: spot.cell.r, resource: spot.resource };
    } else city.food = (city.food || 0) + NOTHING_NEW * 2;
  }
  if (gives.pass) {
    cellAt(state, place.q, place.r).road = true;
    event.beyond = plantBeyond(state)?.id ?? null;
  }
  const taken = (q, r) => isOccupied(state, q, r);
  if (gives.joins) {
    const at = standBy(state, place, taken) || (city && spawnHex(state, city));
    if (at) {
      const friend = spawnUnit(state, side, JOINS[gives.joins][side], at.q, at.r);
      endTurn(friend);
      event.joined = friend.id;
    }
  }
  for (let i = 0; i < (gives.wakes || 0); i++) {
    const at = standBy(state, place, taken);
    if (at) event.woke.push(addRaider(state, at).id);
  }
  unit.fortified = false;
  if (cost.turns) unit.stays = cost.turns;
  endTurn(unit);
  events.push(event);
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
    // M8: a unit that waits with all its moves rests (fortified): a soldier
    // defends at +25%, and any unit heals at the end of the turn.
    const rests = !!state.rules?.combat && side !== BARBARIAN && movesLeftOf(unit) >= mpMaxOf(unit);
    if (rests) unit.fortified = true;
    endTurn(unit);
    events.push(rests ? { type: 'waited', unitId: unit.id, side, fortified: true } : { type: 'waited', unitId: unit.id, side });
    return { ok: true, events };
  }

  if (movesLeftOf(unit) <= 0) return fail('no-moves');

  if (action.type === 'move') {
    const reach = reachable(state, unit, { until: key(action.q, action.r) });
    const dest = reach.get(key(action.q, action.r));
    if (!dest) return fail('unreachable');
    if (dest.capture) {
      if (isCalm(state, side)) return fail('calm');
      besiege(state, unit, reach, dest, side, events);
      return { ok: true, events };
    }
    // Walking away from a job drops it.
    if (unit.task) {
      events.push({ type: 'work_stopped', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: unit.task.improvement, reason: 'moved' });
      unit.task = null;
    }
    walkTo(state, unit, pathTo(reach, unit, dest), dest.cost, side, events);
    return { ok: true, events };
  }

  if (action.type === 'attack') {
    if (isCivilian(unit.unitType)) return fail(`${unit.unitType}-cannot-attack`);
    const target = combatTarget(state, action.targetId);
    if (!target?.alive || target.kind === side) return fail('no-target');
    if (target.kind !== BARBARIAN && atPeace(state, side)) return fail('calm');
    if (hexDistance(unit.q, unit.r, target.q, target.r) !== 1) return fail('not-adjacent');
    // A camp is attacked only when no raider stands on it.
    if (target.unitType === 'camp' && raiderAt(state, target.q, target.r)) return fail('camp-guarded');
    if (state.rules?.combat) {
      resolveAttack(state, unit, target, side, events);
      return { ok: true, events };
    }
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

  if (action.type === 'visit') {
    const place = placeById(state, action.placeId);
    if (!isOpen(place)) return fail('no-place');
    if (!atPlace(unit, place)) return fail('not-adjacent');
    if (isCalm(state, side)) return fail('calm');
    const option = placeOptions(state, unit, place).find(candidate => candidate.choice === action.choice);
    if (!option) return fail('no-choice');
    if (!option.ok) return fail(option.why);
    visit(state, unit, place, option, side, events);
    return { ok: true, events };
  }

  return fail('unknown-action');
}

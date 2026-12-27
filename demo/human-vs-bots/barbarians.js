// Raider camps, raiders and resources on the axial hex map (M8). A thin
// adapter over the engine's barbarian-model and resource-model, which are used
// unchanged: they work on a square grid map[y][x], so toGrid lays the hex map
// out as an offset grid (one row per r) with 'water' in every missing cell,
// and the results are mapped back to q, r. Pure: no DOM, no clock; the only
// randomness is barbarian-model's generator seeded from the map seed.
//
// Barbarians are always this heuristic: they never use an LLM call. Every
// raider move and attack goes through rules.applyAction with side
// 'barbarian', so the same occupancy and combat rules hold for everyone.
//
// There are no dice to put away with a match: where the camps go comes from the
// map seed and the turn they appear in (planCampsHex), and the raiders never roll.

import { createBarbarianUnit, planBarbarianCamps, shouldSpawnFromCamp } from '../engine/barbarian-model.js';
import { generateResourceMap, RESOURCE_DEFS } from '../engine/resource-model.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { applyAction, BARBARIAN, cityAt, isOccupied, movePoints, raiderAt, reachable, STRENGTH_SCALE } from './rules.js';
import { stepCost } from './terrain-work.js';

export { BARBARIAN };

// Camps appear in the barbarian phase of this turn, in the fog when they can.
export const CAMP_START_TURN = 8;
export const CAMP_MIN_CAPITAL_DISTANCE = 5;
export const CAMP_MIN_CITY_DISTANCE = 3;
export const CAMP_SPACING = 4;
export const CAMP_COUNT = Object.freeze({ small: 2, standard: 3, large: 4 });
// Turns between two raiders from one camp (shouldSpawnFromCamp cadence).
export const SPAWN_CADENCE = Object.freeze({ easy: 6, normal: 5, hard: 4 });
export const RAIDERS_PER_CAMP = 2;
export const CAMP_HP = 40;
// Plunder is a raid, not a siege: a raider next to an undefended city takes
// up to PLUNDER_PROD of the build in progress but never more than half of it
// (or PLUNDER_FOOD food when nothing is in production). The city cannot be
// plundered again for PLUNDER_COOLDOWN turns, and the raider rides back
// toward its camp for as long, so the build always gets out.
export const PLUNDER_PROD = 8;
export const PLUNDER_FOOD = 4;
export const PLUNDER_COOLDOWN = 3;

export function canPlunder(city, turn) {
  return city.lastPlunderedTurn == null || turn - city.lastPlunderedTurn >= PLUNDER_COOLDOWN;
}

export function campCount(mapSize) {
  return CAMP_COUNT[mapSize] ?? CAMP_COUNT.standard;
}

export function spawnCadence(difficulty) {
  return SPAWN_CADENCE[difficulty] ?? SPAWN_CADENCE.normal;
}

// ---- The offset grid -------------------------------------------------------

// grid[y][x] with y = r - minR and x = q + floor(r / 2) - minX, so the
// game's axial rectangle becomes a plain rectangle; missing cells are water.
export function toGrid(mapCells) {
  const col = (q, r) => q + Math.floor(r / 2);
  let minR = Infinity;
  let maxR = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const cell of mapCells || []) {
    const x = col(cell.q, cell.r);
    if (cell.r < minR) minR = cell.r;
    if (cell.r > maxR) maxR = cell.r;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  if (!Number.isFinite(minR)) return { grid: [], width: 0, height: 0, toXY: () => null, toHex: () => null };
  const width = maxX - minX + 1;
  const height = maxR - minR + 1;
  const grid = Array.from({ length: height }, () => Array(width).fill('water'));
  for (const cell of mapCells) grid[cell.r - minR][col(cell.q, cell.r) - minX] = cell.terrain;
  return {
    grid,
    width,
    height,
    toXY: (q, r) => ({ x: col(q, r) - minX, y: r - minR }),
    toHex: (x, y) => {
      const r = y + minR;
      return { q: x + minX - Math.floor(r / 2), r };
    },
  };
}

// ---- Resources -------------------------------------------------------------

// Each capital is promised this many resources within CAPITAL_RESOURCE_RANGE
// hexes: resource-model's capital ring looks only for its two kinds on a
// square neighbourhood, so a capital without hills or deserts nearby could
// start with none. The top-up uses any kind the terrain allows.
export const CAPITAL_RESOURCES = 2;
export const CAPITAL_RESOURCE_RANGE = 2;
const TOP_UP_ORDER = { human: ['iron', 'gems', 'horses', 'spices'], bot: ['horses', 'spices', 'iron', 'gems'] };

// Places resources with generateResourceMap on the grid (two near each
// capital, then a scatter) and writes cell.resource, then tops each capital
// up to CAPITAL_RESOURCES nearby. Returns the placed list [{ q, r, resource }].
// Only allowed terrain; never on a city.
export function placeResourcesHex(state, { targetCount = null } = {}) {
  const g = toGrid(state.mapCells);
  const land = (state.mapCells || []).filter(cell => cell.terrain !== 'water').length;
  const target = targetCount ?? Math.max(8, Math.round(land / 12));
  const capitals = (state.cities || []).filter(city => city.capital).map(city => ({ ...g.toXY(city.q, city.r), owner: city.owner === 'human' ? 'player' : 'bot' }));
  const placed = generateResourceMap({ map: g.grid, cities: capitals, width: g.width, height: g.height, targetCount: target });
  const out = [];
  for (const item of placed) {
    const { q, r } = g.toHex(item.x, item.y);
    const cell = state.mapByKey?.[key(q, r)];
    const def = RESOURCE_DEFS[item.key];
    if (!cell || !def || !def.terrains.includes(cell.terrain)) continue;
    if ((state.cities || []).some(city => city.q === q && city.r === r)) continue;
    cell.resource = item.key;
    out.push({ q, r, resource: item.key });
  }
  for (const city of (state.cities || []).filter(c => c.capital)) {
    const near = cell => hexDistance(cell.q, cell.r, city.q, city.r) <= CAPITAL_RESOURCE_RANGE;
    let have = (state.mapCells || []).filter(cell => cell.resource && near(cell)).length;
    const spots = (state.mapCells || [])
      .filter(cell => near(cell) && !cell.resource && cell.terrain !== 'water' && !(state.cities || []).some(c => c.q === cell.q && c.r === cell.r))
      .sort((a, b) => hexDistance(a.q, a.r, city.q, city.r) - hexDistance(b.q, b.r, city.q, city.r) || a.r - b.r || a.q - b.q);
    for (const cell of spots) {
      if (have >= CAPITAL_RESOURCES) break;
      const kind = (TOP_UP_ORDER[city.owner] || TOP_UP_ORDER.human).find(id => RESOURCE_DEFS[id].terrains.includes(cell.terrain));
      if (!kind) continue;
      cell.resource = kind;
      out.push({ q: cell.q, r: cell.r, resource: kind });
      have += 1;
    }
  }
  return out;
}

// ---- Camps -------------------------------------------------------------------

export function rebuildBarbarianIndex(state) {
  state.barbariansByPos = {};
  for (const unit of state.barbarians || []) if (unit.alive) state.barbariansByPos[key(unit.q, unit.r)] = unit.id;
  state.campsByPos = {};
  for (const camp of state.camps || []) if (!camp.cleared) state.campsByPos[key(camp.q, camp.r)] = camp.id;
}

// Hexes for `count` camps: planBarbarianCamps is asked for every land hex
// (it returns them in seeded random order; its safe zones use Manhattan
// distance on the grid, so they are not used) and the list is filtered here
// by hex distance: at least CAMP_MIN_CAPITAL_DISTANCE from every capital and
// CAMP_MIN_CITY_DISTANCE from every city, CAMP_SPACING apart, on a free land
// hex. Hexes in `avoid` (what any side sees now) are used only when the fog
// has no room left.
export function planCampsHex(state, { seed = state.seed, turn = state.turn, count = 3, avoid = null } = {}) {
  const g = toGrid(state.mapCells);
  const cities = state.cities || [];
  const capitals = cities.filter(city => city.capital);
  const all = planBarbarianCamps({ map: g.grid, seed: `${seed}:camps:${turn}`, count: g.width * g.height, safeZones: [], minDistance: 0 });
  const taken = (state.camps || []).filter(camp => !camp.cleared).map(camp => ({ q: camp.q, r: camp.r }));
  const pick = [];
  const spare = [];
  const spaced = (list, q, r) => list.every(other => hexDistance(other.q, other.r, q, r) >= CAMP_SPACING);
  for (const candidate of all) {
    const { q, r } = g.toHex(candidate.x, candidate.y);
    const cell = state.mapByKey?.[key(q, r)];
    if (!cell || cell.terrain === 'water') continue;
    if (capitals.some(city => hexDistance(city.q, city.r, q, r) < CAMP_MIN_CAPITAL_DISTANCE)) continue;
    if (cities.some(city => hexDistance(city.q, city.r, q, r) < CAMP_MIN_CITY_DISTANCE)) continue;
    if (isOccupied(state, q, r) || cityAt(state, q, r)) continue;
    if (avoid?.has(key(q, r))) {
      spare.push({ q, r });
      continue;
    }
    if (!spaced([...taken, ...pick], q, r)) continue;
    pick.push({ q, r });
    if (pick.length >= count) return pick;
  }
  for (const hex of spare) {
    if (pick.length >= count) break;
    if (spaced([...taken, ...pick], hex.q, hex.r)) pick.push(hex);
  }
  return pick;
}

// A free hex for a new raider: the camp itself, else a free land neighbour
// that is not a city.
function raiderSpawnHex(state, camp) {
  if (!raiderAt(state, camp.q, camp.r) && !unitOnHex(state, camp.q, camp.r)) return { q: camp.q, r: camp.r };
  for (const [dq, dr] of HEX_DIRS) {
    const q = camp.q + dq;
    const r = camp.r + dr;
    const cell = state.mapByKey?.[key(q, r)];
    if (!cell || cell.terrain === 'water' || isOccupied(state, q, r) || cityAt(state, q, r)) continue;
    return { q, r };
  }
  return null;
}

function unitOnHex(state, q, r) {
  const k = key(q, r);
  return state.humansByPos?.[k] != null || state.botsByPos?.[k] != null;
}

// createBarbarianUnit, mapped to this game's unit shape. The model's raider
// (hp 70, strength 22, defence 10) keeps its hp and defence; its strength is
// already on combat-model's scale, so its attack here is 22 / STRENGTH_SCALE.
export function spawnRaider(state, camp, turn = state.turn) {
  const at = raiderSpawnHex(state, camp);
  if (!at) return null;
  const made = createBarbarianUnit({ id: camp.id, x: at.q, y: at.r }, state.nextId++, turn);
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
  if (!state.barbariansByPos) state.barbariansByPos = {};
  state.barbariansByPos[key(unit.q, unit.r)] = unit.id;
  camp.lastSpawnTurn = turn;
  return unit;
}

export function raidersOf(state, camp) {
  return (state.barbarians || []).filter(unit => unit.alive && unit.campId === camp.id);
}

// Plants the camps (once, from CAMP_START_TURN) and lets every camp spawn on
// its cadence. A new camp starts with one raider. Returns events.
export function campPhase(state, { turn = state.turn, mapSize = state.mapSize, difficulty = 'normal', avoid = null } = {}) {
  const events = [];
  if (!state.barbarianInfo) state.barbarianInfo = { planted: false };
  if (!state.camps) state.camps = [];
  if (!state.barbarians) state.barbarians = [];
  rebuildBarbarianIndex(state);
  if (!state.barbarianInfo.planted && turn >= CAMP_START_TURN) {
    state.barbarianInfo.planted = true;
    for (const hex of planCampsHex(state, { turn, count: campCount(mapSize), avoid })) {
      const camp = { id: state.nextId++, q: hex.q, r: hex.r, hp: CAMP_HP, hpMax: CAMP_HP, lastSpawnTurn: turn, cleared: false, foundedTurn: turn };
      state.camps.push(camp);
      state.campsByPos[key(camp.q, camp.r)] = camp.id;
      events.push({ type: 'camp_founded', campId: camp.id, q: camp.q, r: camp.r });
      const raider = spawnRaider(state, camp, turn);
      if (raider) events.push({ type: 'raider_spawned', unitId: raider.id, campId: camp.id, q: raider.q, r: raider.r });
    }
    return events;
  }
  const cadence = spawnCadence(difficulty);
  for (const camp of state.camps) {
    if (camp.cleared || raidersOf(state, camp).length >= RAIDERS_PER_CAMP) continue;
    if (!shouldSpawnFromCamp(camp, turn, cadence)) continue;
    const raider = spawnRaider(state, camp, turn);
    if (raider) events.push({ type: 'raider_spawned', unitId: raider.id, campId: camp.id, q: raider.q, r: raider.r });
  }
  return events;
}

// ---- Raiders -------------------------------------------------------------------

// The city a raider heads for: the nearest one by hex distance (ties: lower id)
// it can get to, and with a fence around every one of them the nearest all the
// same: it goes nowhere.
export function raiderTarget(state, unit, costCache = new Map()) {
  const cities = state.cities || [];
  if (!(state.mapCells || []).some(cell => cell.improvement === 'fence')) return nearestCity(cities, unit);
  const reached = cities.filter(city => {
    if (hexDistance(unit.q, unit.r, city.q, city.r) === 1) return true;
    const id = `city:${city.id}`;
    if (!costCache.has(id)) costCache.set(id, costsTo(state, city));
    return costCache.get(id).has(key(unit.q, unit.r));
  });
  return nearestCity(reached.length ? reached : cities, unit);
}

function nearestCity(cities, unit) {
  let pick = null;
  let best = Infinity;
  for (const city of cities) {
    const d = hexDistance(unit.q, unit.r, city.q, city.r);
    if (d < best || (d === best && city.id < pick.id)) {
      pick = city;
      best = d;
    }
  }
  return pick;
}

// Travel cost (thirds) for a raider from every land hex to `goal` over known
// terrain, ignoring units (Dijkstra; roads count, and no fence is crossed).
export function costsTo(state, goal) {
  const best = new Map([[key(goal.q, goal.r), 0]]);
  const frontier = [{ q: goal.q, r: goal.r, cost: 0 }];
  while (frontier.length) {
    let pick = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].cost < frontier[pick].cost) pick = i;
    const cur = frontier.splice(pick, 1)[0];
    if (cur.cost > best.get(key(cur.q, cur.r))) continue;
    const here = state.mapByKey?.[key(cur.q, cur.r)];
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = state.mapByKey?.[k];
      if (!cell) continue;
      const cost = cur.cost + stepCost(cell, here, BARBARIAN);
      if (!Number.isFinite(cost) || (best.has(k) && best.get(k) <= cost)) continue;
      best.set(k, cost);
      frontier.push({ q, r, cost });
    }
  }
  return best;
}

function adjacentVictims(state, unit) {
  const out = [];
  for (const [dq, dr] of HEX_DIRS) {
    const q = unit.q + dq;
    const r = unit.r + dr;
    for (const side of ['human', 'bot']) {
      const id = (side === 'human' ? state.humansByPos : state.botsByPos)?.[key(q, r)];
      if (id == null) continue;
      const victim = (side === 'human' ? state.humans : state.bots).find(u => u.id === id && u.alive);
      if (victim) out.push(victim);
    }
  }
  // The weakest first (share of hp left), then the lowest id.
  return out.sort((a, b) => (a.hp / a.hpMax) - (b.hp / b.hpMax) || a.id - b.id);
}

// The order one raider gets: attack the weakest adjacent unit; after a raid
// (until unit.homeUntil) ride back toward its camp; plunder its target city
// when it stands next to it, nobody guards it and it was not plundered in
// the last PLUNDER_COOLDOWN turns (else that raid is over: ride home until
// the city can be raided again, action.homeUntil); else step toward that
// city; else wait.
export function raiderAction(state, unit, costCache = new Map(), turn = state.turn ?? 0) {
  const victims = adjacentVictims(state, unit);
  if (victims.length) return { type: 'attack', unitId: unit.id, targetId: victims[0].id };
  if (unit.homeUntil != null && turn < unit.homeUntil) return rideHome(state, unit, costCache, null);
  const city = raiderTarget(state, unit, costCache);
  if (!city) return { type: 'wait', unitId: unit.id };
  if (hexDistance(unit.q, unit.r, city.q, city.r) === 1) {
    if (canPlunder(city, turn)) return { type: 'plunder', unitId: unit.id, cityId: city.id };
    return { ...rideHome(state, unit, costCache, city), homeUntil: city.lastPlunderedTurn + PLUNDER_COOLDOWN };
  }
  return stepToward(state, unit, city, `city:${city.id}`, costCache);
}

// The move that lowers the travel cost to `goal` the most (ties: lower r, then
// q), or wait. It never ends in a city: reachable gives a raider none.
function stepToward(state, unit, goal, cacheKey, costCache) {
  if (!costCache.has(cacheKey)) costCache.set(cacheKey, costsTo(state, goal));
  const costs = costCache.get(cacheKey);
  const here = costs.get(key(unit.q, unit.r)) ?? Infinity;
  let pick = null;
  for (const hex of reachable(state, unit).values()) {
    const c = costs.get(key(hex.q, hex.r)) ?? Infinity;
    if (c >= here) continue;
    if (!pick || c < pick.c || (c === pick.c && (hex.r - pick.r || hex.q - pick.q) < 0)) pick = { ...hex, c };
  }
  return pick ? { type: 'move', unitId: unit.id, q: pick.q, r: pick.r } : { type: 'wait', unitId: unit.id };
}

// Back toward the raider's camp; with its camp gone, away from `from` (the
// city it raided, else the nearest city).
function rideHome(state, unit, costCache, from) {
  const camp = (state.camps || []).find(c => c.id === unit.campId && !c.cleared);
  if (camp) return stepToward(state, unit, camp, `camp:${camp.id}`, costCache);
  const away = from || raiderTarget(state, unit);
  if (!away) return { type: 'wait', unitId: unit.id };
  const here = hexDistance(unit.q, unit.r, away.q, away.r);
  let pick = null;
  for (const hex of reachable(state, unit).values()) {
    const d = hexDistance(hex.q, hex.r, away.q, away.r);
    if (d <= here) continue;
    if (!pick || d > pick.d || (d === pick.d && (hex.r - pick.r || hex.q - pick.q) < 0)) pick = { ...hex, d };
  }
  return pick ? { type: 'move', unitId: unit.id, q: pick.q, r: pick.r } : { type: 'wait', unitId: unit.id };
}

function plunder(state, unit, cityId, turn) {
  const city = (state.cities || []).find(c => c.id === cityId);
  if (!city) return null;
  let prod = 0;
  let food = 0;
  if (city.queue?.items?.length && city.queue.progress > 0) {
    prod = Math.min(PLUNDER_PROD, Math.ceil(city.queue.progress / 2));
    city.queue = { ...city.queue, progress: city.queue.progress - prod };
  } else {
    food = Math.min(PLUNDER_FOOD, city.food || 0);
    city.food = (city.food || 0) - food;
  }
  city.lastPlunderedTurn = turn;
  unit.homeUntil = turn + PLUNDER_COOLDOWN;
  unit.movesLeft = 0;
  unit.acted = true;
  return { type: 'plundered', unitId: unit.id, cityId: city.id, cityName: city.name, side: city.owner, q: city.q, r: city.r, prod, food };
}

// One raider's whole turn. Returns { action, events }.
export function playRaider(state, unit, costCache = new Map(), turn = state.turn ?? 0) {
  unit.movesLeft = unit.mpMax ?? movePoints('raider');
  unit.acted = false;
  const { homeUntil, ...action } = raiderAction(state, unit, costCache, turn);
  if (homeUntil != null) unit.homeUntil = homeUntil;
  if (action.type === 'plunder') {
    const ev = plunder(state, unit, action.cityId, turn);
    return { action, events: ev ? [ev] : [] };
  }
  const result = applyAction(state, action, BARBARIAN);
  if (!result.ok) {
    applyAction(state, { type: 'wait', unitId: unit.id }, BARBARIAN);
    return { action: { type: 'wait', unitId: unit.id }, events: [] };
  }
  if (unit.alive && !unit.acted) applyAction(state, { type: 'wait', unitId: unit.id }, BARBARIAN);
  return { action, events: result.events };
}

// The whole barbarian phase: camps plant and spawn, then every raider plays.
// onCamps(events) runs once camps planted and spawned, onAction(action,
// events, unit) after each raider (the browser uses them for the log, fog
// and animation). Returns every event.
export function runBarbarianPhase(state, { turn = state.turn, mapSize = state.mapSize, difficulty = 'normal', avoid = null, onCamps = null, onAction = null } = {}) {
  const events = campPhase(state, { turn, mapSize, difficulty, avoid });
  if (onCamps) onCamps([...events]);
  const costCache = new Map();
  for (const unit of [...(state.barbarians || [])]) {
    if (!unit.alive) continue;
    const played = playRaider(state, unit, costCache, turn);
    events.push(...played.events);
    if (onAction) onAction(played.action, played.events, unit);
  }
  // The dead leave the roster at the end of the phase.
  state.barbarians = (state.barbarians || []).filter(unit => unit.alive);
  return events;
}

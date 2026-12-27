// Cities on the axial hex map: founding, growth, production, borders and
// the Dominion share. Pure module: no DOM, no randomness, no clock.
// the engine's city-model and production-model are reused unchanged through
// the thin adapters below.

import { CITY_BUILDINGS, calculateCityEconomy, progressCityTurn } from '../engine/city-model.js';
import { createProductionQueue, enqueueProduction, progressProductionQueue } from '../engine/production-model.js';
import { hexDistance, hexesInRadius, key, neighbors } from './hex.js';
import { unlockedItemIds } from './tech-tree.js';
import { buildYieldTable, composeKey } from './terrain-work.js';

export { TERRAIN_YIELD } from './terrain-work.js';

export const SIDES = ['human', 'bot'];
export const FOUND_MIN_DISTANCE = 3;
export const SETTLER_MIN_POP = 2;
export const DOMINION_SHARE = 0.6;
export const DOMINION_HOLD_TURNS = 3;

export const CITY_NAMES = {
  human: ['Haven', 'Brightwater', 'Kestrel Point', 'Emberfield', 'Lowmarsh', 'Copperhill', 'Sunreach', 'Mossgate', 'Larkspur', 'Tidewell',
    'Quietwater', 'Lanternhill', 'Fernhollow', 'Oxbow', 'Longfurrow', 'Gull Rock', 'Thistledown', 'Windrow', 'Cinderbrook', 'Saltmarket'],
  bot: ['Node Prime', 'Relay Seven', 'Kernel', 'Vector Bay', 'Cache Hollow', 'Daemon Ridge', 'Socket', 'Array Nine', 'Loopback', 'Checksum',
    'Gate Four', 'Patch Harbor', 'Null Point', 'Cron Hill', 'Stack Yard', 'Bitfall'],
};

const BUILDING_LABELS = {
  granary: 'Grain Store',
  walls: 'Ramparts',
  library: 'Archive',
  market: 'Exchange',
  workshop: 'Workshop',
  datahall: 'Datahall',
};

// Buildings added by the tech tree on top of the engine's CITY_BUILDINGS.
// Their yields are added in cityEconomy.
export const EXTRA_BUILDINGS = {
  workshop: { name: 'Workshop', cost: 24, yields: { food: 0, prod: 2, sci: 0 } },
  datahall: { name: 'Datahall', cost: 36, yields: { food: 0, prod: 0, sci: 3 } },
};

// One-off projects. The Beacon is the Science victory: one per side.
export const PROJECTS = {
  beacon: { label: 'Beacon', cost: 120 },
};

const UNIT_OPTIONS = {
  human: [
    { id: 'warrior', label: 'Warrior', cost: 10, kind: 'unit', unitType: 'warrior' },
    { id: 'car', label: 'Car', cost: 18, kind: 'unit', unitType: 'car' },
    { id: 'tank', label: 'Tank', cost: 30, kind: 'unit', unitType: 'tank' },
    { id: 'settler', label: 'Pioneer', cost: 20, kind: 'unit', unitType: 'settler' },
    { id: 'worker', label: 'Worker', cost: 16, kind: 'unit', unitType: 'worker' },
  ],
  bot: [
    { id: 'robot', label: 'Robot', cost: 14, kind: 'unit', unitType: 'robot' },
    { id: 'robot_mk2', label: 'Robot Mk2', cost: 20, kind: 'unit', unitType: 'robot_mk2' },
    { id: 'sentinel', label: 'Sentinel', cost: 30, kind: 'unit', unitType: 'sentinel' },
    { id: 'settler', label: 'Seeder', cost: 20, kind: 'unit', unitType: 'settler' },
    { id: 'worker', label: 'Worker', cost: 16, kind: 'unit', unitType: 'worker' },
  ],
};

// Items the game can actually build today.
export const IMPLEMENTED = new Set([
  'warrior', 'car', 'tank', 'robot', 'robot_mk2', 'sentinel', 'settler', 'worker',
  'granary', 'walls', 'library', 'market', 'workshop', 'datahall', 'beacon',
]);

// Units that never attack, conquer or capture.
export const CIVILIAN_UNITS = Object.freeze(['settler', 'worker']);

export function isCivilian(unitType) {
  return CIVILIAN_UNITS.includes(unitType);
}

export const MILITARY_UNIT = { human: 'warrior', bot: 'robot' };

// Strongest military unit first, per side.
const MILITARY_TIERS = { human: ['tank', 'car', 'warrior'], bot: ['sentinel', 'robot_mk2', 'robot'] };

// The strongest military unit a side may build from `available` ids.
export function bestMilitaryUnit(side, available = null) {
  const tiers = MILITARY_TIERS[side] || [];
  if (!available) return MILITARY_UNIT[side];
  const set = new Set(available);
  return tiers.find(id => set.has(id)) || MILITARY_UNIT[side];
}

// Player-facing unit names. Internal ids stay 'settler'; each side calls
// its settler by its own name.
const UNIT_DISPLAY_NAMES = {
  warrior: 'Warrior',
  car: 'Car',
  tank: 'Tank',
  robot: 'Robot',
  robot_mk2: 'Robot Mk2',
  sentinel: 'Sentinel',
  worker: 'Worker',
};

export function unitDisplayName(kind, unitType) {
  if (unitType === 'settler') return kind === 'bot' ? 'Seeder' : 'Pioneer';
  if (UNIT_DISPLAY_NAMES[unitType]) return UNIT_DISPLAY_NAMES[unitType];
  const text = String(unitType || 'Unit');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function otherSide(side) {
  return side === 'human' ? 'bot' : 'human';
}

function allBuildings() {
  return [...Object.entries(CITY_BUILDINGS), ...Object.entries(EXTRA_BUILDINGS)];
}

// Production menu for a side: only implemented items, and with
// `researched` (a list of tech ids) only what those techs unlock plus the
// base items. Without it, every implemented item (used for labels).
export function productionOptionsFor(side, researched = null) {
  const units = (UNIT_OPTIONS[side] || []).map(option => ({ ...option }));
  const buildings = allBuildings().map(([id, def]) => ({
    id,
    label: BUILDING_LABELS[id] || def.name,
    cost: def.cost,
    kind: 'building',
    buildingId: id,
  }));
  const projects = Object.entries(PROJECTS).map(([id, def]) => ({
    id,
    label: def.label,
    cost: def.cost,
    kind: 'project',
    projectId: id,
  }));
  const all = [...units, ...buildings, ...projects].filter(option => IMPLEMENTED.has(option.id));
  if (!researched) return all;
  const allowed = unlockedItemIds(researched);
  return all.filter(option => allowed.has(option.id));
}

// Every id the tech tree may unlock, by kind (implemented or reserved).
export function catalogIds() {
  return {
    units: new Set([...UNIT_OPTIONS.human, ...UNIT_OPTIONS.bot].map(option => option.id)),
    buildings: new Set(allBuildings().map(([id]) => id)),
    projects: new Set(Object.keys(PROJECTS)),
  };
}

export function itemLabel(itemId, side = 'human') {
  const option = [...(UNIT_OPTIONS[side] || []), ...UNIT_OPTIONS.human, ...UNIT_OPTIONS.bot].find(o => o.id === itemId);
  if (option) return option.label;
  if (BUILDING_LABELS[itemId]) return BUILDING_LABELS[itemId];
  if (PROJECTS[itemId]) return PROJECTS[itemId].label;
  return itemId;
}

// Sparse {[r]: {[q]: yieldKey}} with the centre and its 6 axial neighbours.
// A yield key is the terrain, plus the farm or mine on it ('hill|mine').
// city-model scans a 3x3 square around (x, y); the two square corners
// (q+1, r+1) and (q-1, r-1) are hex distance 2 away and are left out, so the
// worked area is exactly hex radius 1.
export function hexCityMap(mapByKey, q, r) {
  const map = {};
  for (const pos of [{ q, r }, ...neighbors(q, r)]) {
    const cell = mapByKey[key(pos.q, pos.r)];
    if (!cell) continue;
    if (!map[pos.r]) map[pos.r] = {};
    map[pos.r][pos.q] = composeKey(cell);
  }
  return map;
}

export function createHexCity({ id, owner, name, q, r, pop = 1, capital = false, foundedTurn = 0, buildings = [], researched = null }) {
  return {
    id,
    owner,
    name,
    q,
    r,
    x: q,
    y: r,
    pop,
    food: 0,
    prod: 0,
    buildings: [...buildings],
    queue: createProductionQueue(productionOptionsFor(owner, researched)),
    capital,
    foundedTurn,
  };
}

// The production menu after research: new options, the queue untouched.
export function refreshQueueOptions(city, researched) {
  return { ...city, queue: { ...cloneQueue(city.queue), options: productionOptionsFor(city.owner, researched) } };
}

// the engine's economy over the composite yield keys, plus the tech-tree buildings and +1 science in a
// capital (its school starts the research).
export const CAPITAL_SCIENCE = 1;

export function cityEconomy(city, mapByKey, empireCityCount = 1) {
  const worked = hexCityMap(mapByKey, city.q, city.r);
  const table = buildYieldTable(new Set(Object.values(worked).flatMap(row => Object.values(row))));
  const economy = calculateCityEconomy(city, worked, table, empireCityCount);
  const extra = { food: 0, prod: 0, sci: city.capital ? CAPITAL_SCIENCE : 0 };
  for (const id of city.buildings || []) {
    const yields = EXTRA_BUILDINGS[id]?.yields;
    if (!yields) continue;
    extra.food += yields.food;
    extra.prod += yields.prod;
    extra.sci += yields.sci;
  }
  if (!extra.food && !extra.prod && !extra.sci) return economy;
  const add = y => ({ food: y.food + extra.food, prod: y.prod + extra.prod, sci: y.sci + extra.sci });
  return { ...economy, buildingYields: add(economy.buildingYields), totalYields: add(economy.totalYields) };
}

function cloneQueue(queue) {
  return {
    options: queue.options.map(option => ({ ...option })),
    items: queue.items.map(item => ({ ...item })),
    progress: queue.progress,
  };
}

// One city turn: grow through city-model, then put this turn's production
// through the queue (the only path production takes), then zero city.prod so
// nothing is counted twice. Returns a new city plus the completed items.
// M8: city.prodBonus (production won by clearing a raider camp) joins the
// queue with this turn's production, but only the part the queued items can
// still take; the rest stays in prodBonus for the next build (and waits
// while the queue is empty).
export function advanceCity(city, mapByKey, { empireCityCount = 1, prodMultiplier = 1 } = {}) {
  const economy = cityEconomy(city, mapByKey, empireCityCount);
  const grown = progressCityTurn(city, economy);
  const grew = grown.pop > city.pop;

  const scaled = grown.prod * prodMultiplier + (city.prodCarry || 0);
  const production = Math.floor(scaled + 1e-9);
  const carry = prodMultiplier === 1 ? 0 : Math.max(0, scaled - production);
  const stillNeeded = city.queue.items.reduce((sum, item) => sum + item.cost, 0) - (city.queue.progress || 0);
  const bonus = Math.min(Math.max(0, city.prodBonus || 0), Math.max(0, stillNeeded - production));

  const { queue, completed } = progressProductionQueue(city.queue, production + bonus);
  const next = { ...grown, queue: cloneQueue(queue), prod: 0, buildings: [...grown.buildings] };
  if (prodMultiplier !== 1 || city.prodCarry !== undefined) next.prodCarry = carry;
  if (city.prodBonus !== undefined) next.prodBonus = Math.max(0, (city.prodBonus || 0) - bonus);

  const done = [];
  const blocked = [];
  for (const item of completed) {
    if (item.unitType === 'settler') {
      if (next.pop < SETTLER_MIN_POP) {
        // Hold the finished settler at the front until the city has pop to spare.
        next.queue.items.unshift({ ...item });
        next.queue.progress = item.cost;
        blocked.push({ item, reason: 'settler-needs-pop-2' });
        continue;
      }
      next.pop -= 1;
      next.food = 0;
    }
    if (item.kind === 'building') {
      if (!next.buildings.includes(item.buildingId)) next.buildings.push(item.buildingId);
    }
    done.push({ ...item });
  }

  return { city: next, completed: done, blocked, economy, grew };
}

// ctx.beaconTaken: the side already has a Beacon transmitting or queued.
// ctx.room, ctx.pioneerRoom: how many more people the side has room for (a
// world, mundo.js crowdOf), and ctx.full, whether it is the island that is full;
// ctx.land: false when no place is left for another city. A match has no limit.
export function canQueueItem(city, itemId, { beaconTaken = false, room = Infinity, pioneerRoom = Infinity, full = false, land = true } = {}) {
  const option = city.queue.options.find(candidate => candidate.id === itemId);
  if (!option) return { ok: false, reason: 'unknown-item' };
  if (option.kind === 'project') {
    if (city.queue.items.some(item => item.id === option.id)) return { ok: false, reason: 'already-queued' };
    if (beaconTaken) return { ok: false, reason: 'beacon-taken' };
  }
  if (option.unitType === 'settler' && city.pop < SETTLER_MIN_POP) {
    return { ok: false, reason: 'settler-needs-pop-2' };
  }
  if (option.unitType === 'settler' && !land) return { ok: false, reason: 'no-land' };
  if (option.unitType === 'settler' && pioneerRoom <= 0) return { ok: false, reason: 'pioneers-out' };
  if (option.kind === 'unit' && option.unitType !== 'settler' && room <= 0) return { ok: false, reason: full ? 'island-full' : 'no-room' };
  if (option.kind === 'building') {
    if (city.buildings.includes(option.buildingId)) return { ok: false, reason: 'already-built' };
    if (city.queue.items.some(item => item.id === option.id)) return { ok: false, reason: 'already-queued' };
  }
  return { ok: true, reason: null };
}

export function queueItem(city, itemId, ctx = {}) {
  const check = canQueueItem(city, itemId, ctx);
  if (!check.ok) return { ...check, city };
  const queue = enqueueProduction(cloneQueue(city.queue), itemId);
  return { ok: true, reason: null, city: { ...city, queue } };
}

export function removeQueueItem(city, index) {
  const queue = cloneQueue(city.queue);
  if (index < 0 || index >= queue.items.length) return { ...city, queue };
  queue.items.splice(index, 1);
  if (index === 0) queue.progress = 0;
  return { ...city, queue };
}

export function cityAt(cities, q, r) {
  return (cities || []).find(city => city.q === q && city.r === r) || null;
}

// Why founding at (q, r) is not allowed, or null when it is.
export function foundCityBlocker(mapByKey, cities, q, r, side) {
  const cell = mapByKey[key(q, r)];
  if (!cell) return 'off-map';
  if (cell.terrain === 'water') return 'water';
  if ((cities || []).some(city => hexDistance(city.q, city.r, q, r) < FOUND_MIN_DISTANCE)) return 'too-close-to-city';
  if (cell.owner === otherSide(side)) return 'enemy-territory';
  return null;
}

export function canFoundCity(mapByKey, cities, q, r, side) {
  return foundCityBlocker(mapByKey, cities, q, r, side) === null;
}

// Why the Conquer Tile action may not claim `cell` for `side`, or null when
// it may. Conquer only takes loose tiles: a city tile or a hex inside any
// city's borders changes hands only through city capture.
export function conquerTileBlocker(cell, side) {
  if (!cell) return 'off-map';
  if (cell.terrain === 'water') return 'water';
  if (cell.owner === side) return 'already-owned';
  if (cell.cityId != null) return 'city-borders';
  return null;
}

export function borderRadius(city) {
  return city.pop >= 4 ? 2 : 1;
}

// Claims the city's borders: land hexes within radius 1 (2 at pop 4+).
// A hex already inside another city's borders is never taken.
export function claimCityTerritory(mapByKey, city) {
  const claimed = [];
  for (const pos of hexesInRadius(city.q, city.r, borderRadius(city))) {
    const cell = mapByKey[key(pos.q, pos.r)];
    if (!cell || cell.terrain === 'water') continue;
    if (cell.cityId != null && cell.cityId !== city.id) continue;
    if (cell.cityId === city.id && cell.owner === city.owner) continue;
    cell.cityId = city.id;
    cell.owner = city.owner;
    claimed.push(key(pos.q, pos.r));
  }
  return claimed;
}

export function transferCityTerritory(mapCells, city) {
  for (const cell of mapCells) {
    if (cell.cityId === city.id) cell.owner = city.owner;
  }
}

export function releaseCityTerritory(mapCells, cityId) {
  for (const cell of mapCells) {
    if (cell.cityId === cityId) {
      delete cell.cityId;
      cell.owner = 'neutral';
    }
  }
}

// A non-settler entering an empty enemy city: the city loses 1 pop and
// flips, or is razed at 0 pop.
export function captureCity(city, newOwner, researched = null) {
  const pop = city.pop - 1;
  if (pop <= 0) return { razed: true, city: { ...city, pop: 0 } };
  return {
    razed: false,
    city: {
      ...city,
      owner: newOwner,
      pop,
      food: 0,
      prod: 0,
      // A camp reward was won by the old owner: it does not change hands.
      prodBonus: 0,
      capital: false,
      queue: createProductionQueue(productionOptionsFor(newOwner, researched)),
    },
  };
}

export function nextCityName(side, cities) {
  // The name a renamed city was founded with is still its own.
  const used = new Set((cities || []).flatMap(city => [city.name, city.born]));
  const pool = CITY_NAMES[side] || [];
  const free = pool.find(name => !used.has(name));
  if (free) return free;
  let n = 2;
  while (used.has(`${pool[0]} ${n}`)) n++;
  return `${pool[0]} ${n}`;
}

// Workers an AI side keeps: one from the start, then one per two cities.
export function workersWanted(cityCount) {
  return Math.min(3, Math.max(1, Math.ceil(cityCount / 2)));
}

// Automatic build order used by the bot side (and the AI-run human side):
// the Beacon first in the city picked for it (beaconCity); a worker while
// the side has fewer than workersWanted (once Surveying opens it and the
// caller says how many it has); a settler while
// the side has fewer than 3 cities (counting settlers already out or
// queued) and pop >= 2; otherwise military until there are 2 per city;
// otherwise a Grain Store, then Ramparts, Archive, Exchange (with
// `available`, also the Workshop and Datahall, and only what is open).
const LEGACY_BUILD_ORDER = ['granary', 'walls', 'library', 'market'];
const BUILD_ORDER = ['granary', 'workshop', 'walls', 'library', 'datahall', 'market'];

export function chooseAutoBuild({ side, city, cityCount, settlersPending = 0, militaryCount = 0, workerCount = null, available = null, beaconCity = false }) {
  const open = available ? new Set(available) : null;
  if (beaconCity && open?.has('beacon')) return 'beacon';
  const military = bestMilitaryUnit(side, available);
  if (open?.has('worker') && workerCount != null && workerCount < workersWanted(cityCount)) return 'worker';
  if (cityCount + settlersPending < 3 && city.pop >= SETTLER_MIN_POP) return 'settler';
  if (militaryCount < 2 * Math.max(1, cityCount)) return military;
  for (const id of open ? BUILD_ORDER.filter(b => open.has(b)) : LEGACY_BUILD_ORDER) {
    if (!city.buildings.includes(id) && !city.queue.items.some(item => item.id === id)) return id;
  }
  return military;
}

export function landTileCount(mapCells) {
  return mapCells.filter(cell => cell.terrain !== 'water').length;
}

// Share of land hexes inside the side's city borders.
export function bordersShare(mapCells, cities, side) {
  const total = landTileCount(mapCells);
  if (!total) return 0;
  const owners = new Map((cities || []).map(city => [city.id, city.owner]));
  const inside = mapCells.filter(cell => cell.terrain !== 'water' && cell.cityId != null && owners.get(cell.cityId) === side).length;
  return inside / total;
}

export function updateDominionStreaks(streaks, shares, threshold = DOMINION_SHARE) {
  const next = {};
  for (const side of SIDES) {
    next[side] = (shares[side] || 0) >= threshold ? (streaks?.[side] || 0) + 1 : 0;
  }
  return next;
}

export function dominionWinner(streaks, hold = DOMINION_HOLD_TURNS) {
  return SIDES.find(side => (streaks?.[side] || 0) >= hold) || null;
}

// Conquest: a side is out when it has no cities and no living settler.
export function isSideEliminated(side, cities, units) {
  const hasCity = (cities || []).some(city => city.owner === side);
  const hasSettler = (units || []).some(unit => unit.alive && unit.kind === side && unit.unitType === 'settler');
  return !hasCity && !hasSettler;
}

// ---- Beacon (Science victory) -------------------------------------------
// beacons: { human: { cityId, turnsLeft } | null, bot: ... }. A finished
// Beacon transmits for BEACON_TURNS completed turns; the side wins when the
// countdown ends while it still owns the city. Losing the city cancels it.

export const BEACON_TURNS = 5;

export function startBeacon(beacons, side, cityId, turnsLeft = BEACON_TURNS) {
  return { ...beacons, [side]: { cityId, turnsLeft } };
}

// Sides whose Beacon stood in `cityId` lose it (capture or razing).
export function cancelBeaconsInCity(beacons, cityId) {
  const next = { ...beacons };
  const cancelled = [];
  for (const side of SIDES) {
    if (next[side] && next[side].cityId === cityId) {
      next[side] = null;
      cancelled.push(side);
    }
  }
  return { beacons: next, cancelled };
}

// One completed turn: every transmitting Beacon counts down.
export function advanceBeacons(beacons, cities) {
  const next = { ...beacons };
  const winners = [];
  const cancelled = [];
  for (const side of SIDES) {
    const beacon = next[side];
    if (!beacon) continue;
    const city = (cities || []).find(candidate => candidate.id === beacon.cityId);
    if (!city || city.owner !== side) {
      next[side] = null;
      cancelled.push(side);
      continue;
    }
    const turnsLeft = Math.max(0, beacon.turnsLeft - 1);
    next[side] = { ...beacon, turnsLeft };
    if (turnsLeft === 0) winners.push(side);
  }
  return { beacons: next, winners, cancelled };
}

// True when the side already has a Beacon transmitting or in any queue.
export function beaconTaken(beacons, cities, side) {
  if (beacons?.[side]) return true;
  return (cities || []).some(city => city.owner === side && city.queue.items.some(item => item.id === 'beacon'));
}

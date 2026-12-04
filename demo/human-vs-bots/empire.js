// Cities on the axial hex map: founding, growth, production, borders and
// the Dominion share. Pure module: no DOM, no randomness, no clock.
// civ-lite's city-model and production-model are reused unchanged through
// the thin adapters below.

import { CITY_BUILDINGS, calculateCityEconomy, progressCityTurn } from '../civ-lite/city-model.js';
import { createProductionQueue, enqueueProduction, progressProductionQueue } from '../civ-lite/production-model.js';
import { hexDistance, hexesInRadius, key, neighbors } from './hex.js';

export const TERRAIN_YIELD = {
  plains: { food: 2, prod: 1, sci: 1 },
  forest: { food: 1, prod: 2, sci: 0 },
  hill: { food: 0, prod: 2, sci: 1 },
  water: { food: 2, prod: 0, sci: 1 },
  desert: { food: 1, prod: 1, sci: 0 },
};

export const SIDES = ['human', 'bot'];
export const FOUND_MIN_DISTANCE = 3;
export const SETTLER_MIN_POP = 2;
export const DOMINION_SHARE = 0.6;
export const DOMINION_HOLD_TURNS = 3;

export const CITY_NAMES = {
  human: ['Haven', 'Brightwater', 'Kestrel Point', 'Emberfield', 'Lowmarsh', 'Copperhill', 'Sunreach', 'Mossgate', 'Larkspur', 'Tidewell'],
  bot: ['Node Prime', 'Relay Seven', 'Kernel', 'Vector Bay', 'Cache Hollow', 'Daemon Ridge', 'Socket', 'Array Nine', 'Loopback', 'Checksum'],
};

const BUILDING_LABELS = {
  granary: 'Grain Store',
  walls: 'Ramparts',
  library: 'Archive',
  market: 'Exchange',
};

const UNIT_OPTIONS = {
  human: [
    { id: 'warrior', label: 'Warrior', cost: 10, kind: 'unit', unitType: 'warrior' },
    { id: 'car', label: 'Car', cost: 18, kind: 'unit', unitType: 'car' },
    { id: 'settler', label: 'Pioneer (settler)', cost: 20, kind: 'unit', unitType: 'settler' },
  ],
  bot: [
    { id: 'robot', label: 'Robot', cost: 14, kind: 'unit', unitType: 'robot' },
    { id: 'settler', label: 'Seeder (settler)', cost: 20, kind: 'unit', unitType: 'settler' },
  ],
};

export const MILITARY_UNIT = { human: 'warrior', bot: 'robot' };

// Player-facing unit names. Internal ids stay 'settler'; each side calls
// its settler by its own name.
const UNIT_DISPLAY_NAMES = {
  warrior: 'Warrior',
  car: 'Car',
  robot: 'Robot',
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

// Production menu for a side. `unlocks` is reserved for the tech tree (M4):
// when given, only ids in it (plus the base list) are offered.
export function productionOptionsFor(side, unlocks = null) {
  const units = (UNIT_OPTIONS[side] || []).map(option => ({ ...option }));
  const buildings = Object.entries(CITY_BUILDINGS).map(([id, def]) => ({
    id,
    label: BUILDING_LABELS[id] || def.name,
    cost: def.cost,
    kind: 'building',
    buildingId: id,
  }));
  const all = [...units, ...buildings];
  if (!unlocks) return all;
  const allowed = new Set(unlocks);
  return all.filter(option => allowed.has(option.id));
}

// Sparse {[r]: {[q]: terrain}} with the centre and its 6 axial neighbours.
// city-model scans a 3x3 square around (x, y); the two square corners
// (q+1, r+1) and (q-1, r-1) are hex distance 2 away and are left out, so the
// worked area is exactly hex radius 1.
export function hexCityMap(mapByKey, q, r) {
  const map = {};
  for (const pos of [{ q, r }, ...neighbors(q, r)]) {
    const cell = mapByKey[key(pos.q, pos.r)];
    if (!cell) continue;
    if (!map[pos.r]) map[pos.r] = {};
    map[pos.r][pos.q] = cell.terrain;
  }
  return map;
}

export function createHexCity({ id, owner, name, q, r, pop = 1, capital = false, foundedTurn = 0, buildings = [] }) {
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
    queue: createProductionQueue(productionOptionsFor(owner)),
    capital,
    foundedTurn,
  };
}

export function cityEconomy(city, mapByKey, empireCityCount = 1) {
  return calculateCityEconomy(city, hexCityMap(mapByKey, city.q, city.r), TERRAIN_YIELD, empireCityCount);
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
export function advanceCity(city, mapByKey, { empireCityCount = 1, prodMultiplier = 1 } = {}) {
  const economy = cityEconomy(city, mapByKey, empireCityCount);
  const grown = progressCityTurn(city, economy);
  const grew = grown.pop > city.pop;

  const scaled = grown.prod * prodMultiplier + (city.prodCarry || 0);
  const production = Math.floor(scaled + 1e-9);
  const carry = prodMultiplier === 1 ? 0 : Math.max(0, scaled - production);

  const { queue, completed } = progressProductionQueue(city.queue, production);
  const next = { ...grown, queue: cloneQueue(queue), prod: 0, buildings: [...grown.buildings] };
  if (prodMultiplier !== 1 || city.prodCarry !== undefined) next.prodCarry = carry;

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

export function canQueueItem(city, itemId) {
  const option = city.queue.options.find(candidate => candidate.id === itemId);
  if (!option) return { ok: false, reason: 'unknown-item' };
  if (option.unitType === 'settler' && city.pop < SETTLER_MIN_POP) {
    return { ok: false, reason: 'settler-needs-pop-2' };
  }
  if (option.kind === 'building') {
    if (city.buildings.includes(option.buildingId)) return { ok: false, reason: 'already-built' };
    if (city.queue.items.some(item => item.id === option.id)) return { ok: false, reason: 'already-queued' };
  }
  return { ok: true, reason: null };
}

export function queueItem(city, itemId) {
  const check = canQueueItem(city, itemId);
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
export function captureCity(city, newOwner) {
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
      capital: false,
      queue: createProductionQueue(productionOptionsFor(newOwner)),
    },
  };
}

export function nextCityName(side, cities) {
  const used = new Set((cities || []).map(city => city.name));
  const pool = CITY_NAMES[side] || [];
  const free = pool.find(name => !used.has(name));
  if (free) return free;
  let n = 2;
  while (used.has(`${pool[0]} ${n}`)) n++;
  return `${pool[0]} ${n}`;
}

// Automatic build order used by the bot side (and the AI-run human side):
// a settler while the side has fewer than 3 cities (counting settlers
// already out or queued) and pop >= 2; otherwise military until there are
// 2 per city; otherwise a Grain Store, then Ramparts, Archive, Exchange.
export function chooseAutoBuild({ side, city, cityCount, settlersPending = 0, militaryCount = 0 }) {
  if (cityCount + settlersPending < 3 && city.pop >= SETTLER_MIN_POP) return 'settler';
  if (militaryCount < 2 * Math.max(1, cityCount)) return MILITARY_UNIT[side];
  for (const id of ['granary', 'walls', 'library', 'market']) {
    if (!city.buildings.includes(id) && !city.queue.items.some(item => item.id === id)) return id;
  }
  return MILITARY_UNIT[side];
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

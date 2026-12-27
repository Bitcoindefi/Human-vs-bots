// What workers do to the land: roads, farms, mines, watchtowers and fences.
// Pure: no DOM, no randomness, no clock.
//
// A road lives in cell.road (true) and the rest in cell.improvement ('farm' |
// 'mine' | 'tower' | 'fence'), so one hex can carry a road and one of them: a
// fence with a road is a gate. A tower is eyes that stay (obra.js towersOf) and a
// fence is what no raider crosses (stepCost); neither gives a yield. cell.terrain never changes:
// yields reach the cities through composite keys such as 'hill|mine'
// (composeKey, buildYieldTable). A worker's job is unit.task
// { improvement, turnsLeft }; tickWork counts it down once per city phase of
// its side and writes the result to the cell.
//
// M8: a resource (cell.resource, a resource-model key such as 'horses') adds
// its yield through the same composite key: 'plains|farm@horses'.

import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { HEX_DIRS, key } from './hex.js';

export const TERRAIN_YIELD = {
  plains: { food: 2, prod: 1, sci: 1 },
  forest: { food: 1, prod: 2, sci: 0 },
  hill: { food: 0, prod: 2, sci: 1 },
  water: { food: 2, prod: 0, sci: 1 },
  desert: { food: 1, prod: 1, sci: 0 },
};

// field: which cell field it fills; tech: the research it needs (or null);
// guard: it looks after the land instead of working it.
export const IMPROVEMENTS = Object.freeze({
  farm: Object.freeze({
    id: 'farm', label: 'Farm', field: 'improvement', turns: 3, terrains: Object.freeze(['plains', 'desert']),
    yields: Object.freeze({ food: 1, prod: 0, sci: 0 }), tech: null,
  }),
  mine: Object.freeze({
    id: 'mine', label: 'Mine', field: 'improvement', turns: 4, terrains: Object.freeze(['hill']),
    yields: Object.freeze({ food: 0, prod: 1, sci: 0 }), tech: 'smeltery',
  }),
  road: Object.freeze({
    id: 'road', label: 'Road', field: 'road', turns: 2, terrains: Object.freeze(['plains', 'desert', 'forest', 'hill']),
    yields: Object.freeze({ food: 0, prod: 0, sci: 0 }), tech: null,
  }),
  tower: Object.freeze({
    id: 'tower', label: 'Watchtower', field: 'improvement', turns: 3, terrains: Object.freeze(['plains', 'desert', 'forest', 'hill']),
    yields: Object.freeze({ food: 0, prod: 0, sci: 0 }), tech: null, guard: true,
  }),
  fence: Object.freeze({
    id: 'fence', label: 'Fence', field: 'improvement', turns: 1, terrains: Object.freeze(['plains', 'desert', 'forest', 'hill']),
    yields: Object.freeze({ food: 0, prod: 0, sci: 0 }), tech: null, guard: true,
  }),
});

export const IMPROVEMENT_IDS = Object.freeze(Object.keys(IMPROVEMENTS));

/** Whether a hex is worked: a farm or a mine, not a tower nor a fence. */
export function isTilled(cell) {
  return !!cell?.improvement && !IMPROVEMENTS[cell.improvement]?.guard;
}

// ---- Movement costs (thirds) -------------------------------------------------

export const MOVE_COST = Object.freeze({ plains: 3, desert: 3, forest: 6, hill: 6 });
export const ROAD_COST = 1;

/** A hex of water one can walk over. */
export const isBridge = cell => cell?.terrain === 'water' && !!cell.road;

export function moveCost(terrain) {
  return MOVE_COST[terrain] ?? Infinity;
}

// Cost of the step from one cell to a neighbour: 1 when both carry a road,
// else the terrain cost of the cell entered. Water stays closed, but where it
// has a road: that is a bridge (lugares.js), and it is level ground. A fence is
// closed for raiders (side: who walks).
export function stepCost(from, to, side = null) {
  const base = moveCost(isBridge(to) ? 'plains' : to?.terrain);
  if (!Number.isFinite(base)) return Infinity;
  if (side === 'barbarian' && to.improvement === 'fence') return Infinity;
  return from?.road && to?.road ? ROAD_COST : base;
}

// ---- Yields --------------------------------------------------------------------

// The yield key of a cell: the terrain, plus '|farm' or '|mine', plus
// '@<resource>' (M8). Water is never improved and never holds a resource,
// so its key stays 'water' (city-model tests for it).
export function composeKey(cell) {
  const base = cell.improvement ? `${cell.terrain}|${cell.improvement}` : cell.terrain;
  return cell.resource && RESOURCE_DEFS[cell.resource] ? `${base}@${cell.resource}` : base;
}

const NO_YIELD = Object.freeze({ food: 0, prod: 0, sci: 0 });

// { key: { food, prod, sci } } for the given composite keys.
export function buildYieldTable(keys) {
  const out = {};
  for (const composite of keys) {
    const [land, resource] = composite.split('@');
    const [terrain, improvement] = land.split('|');
    const base = TERRAIN_YIELD[terrain] || NO_YIELD;
    const extra = IMPROVEMENTS[improvement]?.yields || NO_YIELD;
    const bonus = RESOURCE_DEFS[resource]?.yield || NO_YIELD;
    out[composite] = {
      food: base.food + extra.food + bonus.food,
      prod: base.prod + extra.prod + bonus.prod,
      sci: base.sci + extra.sci + bonus.sci,
    };
  }
  return out;
}

// What one cell gives a city that works it, by the same table.
export function cellYield(cell) {
  const composite = composeKey(cell);
  return buildYieldTable([composite])[composite];
}

// '+2 production' for a resource key, '' when unknown.
export function resourceYieldText(resource) {
  const names = { food: 'food', prod: 'production', sci: 'science' };
  return Object.entries(RESOURCE_DEFS[resource]?.yield || {}).filter(([, n]) => n > 0).map(([k, n]) => `+${n} ${names[k]}`).join(', ');
}

// '+1 food', '+1 prod', or '' for a road, a tower or a fence.
export function yieldText(id) {
  const names = { food: 'food', prod: 'production', sci: 'science' };
  return Object.entries(IMPROVEMENTS[id]?.yields || {}).filter(([, n]) => n > 0).map(([k, n]) => `+${n} ${names[k]}`).join(', ');
}

// ---- Rules ----------------------------------------------------------------------

// Why `side` may not build improvement `id` on `cell`, or null when it may.
// researched: the side's tech ids. cityHere: a city stands on the cell.
export function improvementBlocker(cell, id, { side, researched = [], cityHere = false } = {}) {
  const def = IMPROVEMENTS[id];
  if (!def) return 'unknown-improvement';
  if (!cell) return 'off-map';
  if (cell.terrain === 'water') return 'water';
  if (cityHere) return 'city-tile';
  if (!def.terrains.includes(cell.terrain)) return 'wrong-terrain';
  if (cell[def.field]) return 'already-built';
  if ((cell.owner === 'human' || cell.owner === 'bot') && cell.owner !== side) return 'enemy-territory';
  if (def.tech && !(researched || []).includes(def.tech)) return 'needs-tech';
  return null;
}

export function applyImprovement(cell, id) {
  const def = IMPROVEMENTS[id];
  if (!def || !cell) return false;
  cell[def.field] = def.field === 'road' ? true : id;
  return true;
}

export function startTask(unit, id) {
  unit.task = { improvement: id, turnsLeft: IMPROVEMENTS[id].turns };
  return unit.task;
}

// A unit in the middle of a job; it keeps working until the job is done, it
// moves away or it dies.
export function isWorking(unit) {
  return !!unit?.alive && !!unit.task;
}

// One turn of work for every busy worker of `side`. Finished jobs change the
// cell; a job whose hex is no longer allowed (it fell inside a rival's
// borders, a city now stands there) stops. Returns events:
// { type: 'improved' | 'work_stopped', unitId, side, q, r, improvement, reason? }.
export function tickWork(state, side) {
  const events = [];
  for (const unit of (side === 'human' ? state.humans : state.bots) || []) {
    if (!isWorking(unit)) continue;
    const id = unit.task.improvement;
    const cell = state.mapByKey?.[key(unit.q, unit.r)];
    const reason = improvementBlocker(cell, id, {
      side,
      researched: state.research?.[side]?.researched,
      cityHere: (state.cities || []).some(city => city.q === unit.q && city.r === unit.r),
    });
    if (reason) {
      unit.task = null;
      events.push({ type: 'work_stopped', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: id, reason });
      continue;
    }
    const turnsLeft = unit.task.turnsLeft - 1;
    if (turnsLeft > 0) {
      unit.task = { ...unit.task, turnsLeft };
      continue;
    }
    applyImprovement(cell, id);
    // Whoever puts up a tower or a fence on nobody's land stays with the land:
    // somebody has to look from it.
    if (IMPROVEMENTS[id].guard && cell.owner !== side) cell.owner = side;
    unit.task = null;
    events.push({ type: 'improved', unitId: unit.id, side, q: unit.q, r: unit.r, improvement: id });
  }
  return events;
}

// ---- Reading the map --------------------------------------------------------------

/** How far a watchtower sees, one more on a hill. */
export const TOWER_SIGHT = 5;

/** The watchtowers of a side, as eyes: [{ q, r, sight }]. */
export function towersOf(mapCells, side) {
  const out = [];
  for (const cell of mapCells || []) {
    if (cell.improvement === 'tower' && cell.owner === side) out.push({ q: cell.q, r: cell.r, sight: TOWER_SIGHT + (cell.terrain === 'hill' ? 1 : 0) });
  }
  return out;
}

// { roads, farms, mines, towers, fences } on hexes owned by `side`.
export function countWorks(mapCells, side) {
  const out = { roads: 0, farms: 0, mines: 0, towers: 0, fences: 0 };
  for (const cell of mapCells || []) {
    if (cell.owner !== side) continue;
    if (cell.road) out.roads += 1;
    if (cell.improvement === 'farm') out.farms += 1;
    else if (cell.improvement === 'mine') out.mines += 1;
    else if (cell.improvement === 'tower') out.towers += 1;
    else if (cell.improvement === 'fence') out.fences += 1;
  }
  return out;
}

const CODES = Object.freeze({ farm: 'f', mine: 'm', tower: 't', fence: 'e' });

// What stands on a cell, as a short code: '' | 'r' | 'f' | 'm' | 't' | 'e' (a
// fence), and 'rf', 'rm' and so on with a road. A side remembers this code for
// the hexes it saw (fog.js), and the renderers compare the codes of all hexes to
// know when to redraw.
export function workCode(cell) {
  return (cell?.road ? 'r' : '') + (CODES[cell?.improvement] || '');
}

export function decodeWork(code) {
  const text = String(code || '');
  return { road: text.includes('r'), improvement: Object.keys(CODES).find(id => text.includes(CODES[id])) || null };
}

// Direction indexes (HEX_DIRS) in which a road hex meets another road hex (or a
// fence another fence).
// Drawing only (movement never uses it): with isCity given, two road hexes
// that both touch the same city meet through the city, not directly, so a
// road passing a city does not draw a triangle.
export function roadLinks(q, r, hasRoad, isCity = null) {
  const out = [];
  HEX_DIRS.forEach(([dq, dr], i) => {
    if (!hasRoad(q + dq, r + dr)) return;
    if (isCity && !isCity(q, r) && !isCity(q + dq, r + dr)) {
      const viaCity = [(i + 5) % 6, (i + 1) % 6].some(j => {
        const [cq, cr] = HEX_DIRS[j];
        return isCity(q + cq, r + cr) && hasRoad(q + cq, r + cr);
      });
      if (viaCity) return;
    }
    out.push(i);
  });
  return out;
}

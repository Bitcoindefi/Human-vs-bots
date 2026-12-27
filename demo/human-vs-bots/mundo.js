/**
 * The two ways to play, and what is only true in one of them. Pure: no DOM, no
 * clock, no randomness.
 *
 *   match  against a rival, with victories and a turn limit.
 *   world  an island to live on: no turn limit, nobody wins and nobody loses.
 *          Raiders still ride. There is no rival, or a calm one that settles,
 *          keeps its distance and defends itself.
 *
 * What the turn engine has to do for a world, and nothing else:
 *   state.mode = mode                  before the first city is placed
 *   state.world = newWorld({ rival })  in a world; null in a match
 *   no bot capital and no bot units    when hasRival(state) is false
 *   closeWorldTurn(state)  (metas.js)  once, as the round closes, after the
 *                                      turn counter went up; it returns the
 *                                      news of the turn
 * state.world is plain data: it can be saved and hashed as it is.
 */

import { key, neighbors } from './hex.js';
import { isBridge } from './terrain-work.js';

/**
 * What createMatch takes for each mode. turnLimit undefined: by map size;
 * victories null: all of them; []: none.
 * rival: 'full' plays to win, 'calm' lives next door, 'none' is nobody.
 */
export const MODES = Object.freeze({
  match: Object.freeze({ turnLimit: undefined, victories: null, rival: 'full' }),
  world: Object.freeze({ turnLimit: null, victories: Object.freeze([]), rival: 'none' }),
});

export function normalizeMode(mode) {
  return Object.hasOwn(MODES, mode) ? mode : 'match';
}

export function isWorld(state) {
  return state?.mode === 'world';
}

/** 'full' in a match; 'calm' or 'none' in a world. */
export function rivalKind(state) {
  if (!isWorld(state)) return MODES.match.rival;
  return state.world?.rival === 'calm' ? 'calm' : MODES.world.rival;
}

export function hasRival(state) {
  return rivalKind(state) !== 'none';
}

/**
 * state.world as a world begins. hurt: the last turn somebody hit the calm
 * rival; cleared, visits, favoursDone: camps the player cleared, places seen to and
 * favours done; quiet: since when there is no camp; told, arrived: the tales of
 * the places that are gone and the kinds that turned up (lugares.js); the rest is
 * what metas.js writes.
 */
export function newWorld({ rival = MODES.world.rival } = {}) {
  return { rival: rival === 'calm' ? 'calm' : 'none', hurt: null, cleared: 0, visits: 0, favoursDone: 0, quiet: null, told: [], arrived: [], done: [], idea: null, rested: 0, shelved: [], favour: null, favours: [], fresh: 5, last: null, known: 0 };
}

/**
 * The land a side can get to on foot from its first city, as [{ q, r }]. An
 * islet nobody can walk to is no part of its world. known: a Set of hex
 * keys to stay in, or null for all the land there is.
 */
export function landOf(state, side = 'human', known = null) {
  const home = (state.cities || []).find(city => city.owner === side);
  if (!home) return [];
  const seen = new Set([key(home.q, home.r)]);
  const walk = [{ q: home.q, r: home.r }];
  const out = [];
  for (const at of walk) {
    // One walks over a bridge, and there is no land on it.
    if (!isBridge(state.mapByKey[key(at.q, at.r)])) out.push(at);
    for (const next of neighbors(at.q, at.r)) {
      const k = key(next.q, next.r);
      const cell = state.mapByKey[k];
      if (seen.has(k) || !cell || (cell.terrain === 'water' && !isBridge(cell)) || (known && !known.has(k))) continue;
      seen.add(k);
      walk.push({ q: next.q, r: next.r });
    }
  }
  return out;
}

// ---- How many people a side can keep -------------------------------------------

export const PEOPLE_CAP = Object.freeze({ base: 2, perCity: 2, popPerHead: 3, hexesPerHead: 4 });

// The land there is never changes: counted once per board.
const landCount = new WeakMap();
function islandHolds(state) {
  const cells = state.mapCells || [];
  if (!landCount.has(cells)) landCount.set(cells, cells.filter(cell => cell.terrain !== 'water').length);
  return Math.floor(landCount.get(cells) / PEOPLE_CAP.hexesPerHead);
}

/**
 * How many units a side has room for: 2, plus 2 for every city, plus 1 for
 * every 3 people who live in them. Cities never stop growing and the island
 * does: past one for every 4 hexes of land there is no room, however big they
 * are. A match has no such limit: Infinity.
 */
export function peopleCap(state, side = 'human') {
  if (!isWorld(state)) return Infinity;
  const own = (state.cities || []).filter(city => city.owner === side);
  const pop = own.reduce((sum, city) => sum + (city.pop || 0), 0);
  return Math.min(islandHolds(state), PEOPLE_CAP.base + PEOPLE_CAP.perCity * own.length + Math.floor(pop / PEOPLE_CAP.popPerHead));
}

/**
 * What a side has against its cap: { people, cap, room, pioneers, pioneerRoom,
 * full }. full: it is the island that has no room, not the cities. Whoever is being trained counts already. Pioneers take no room, or a full
 * house could never found the city that makes some; there is one per city at
 * most, so they do not fill the island either.
 */
export function crowdOf(state, side = 'human') {
  const cap = peopleCap(state, side);
  if (cap === Infinity) return { people: 0, cap, room: Infinity, pioneers: 0, pioneerRoom: Infinity, full: false };
  const own = state.cities.filter(city => city.owner === side);
  const roster = (side === 'human' ? state.humans : state.bots).filter(unit => unit.alive);
  const types = [...roster.map(unit => unit.unitType), ...own.flatMap(city => city.queue.items.filter(item => item.kind === 'unit').map(item => item.unitType))];
  const pioneers = types.filter(type => type === 'settler').length;
  const people = types.length - pioneers;
  return { people, cap, room: cap - people, pioneers, pioneerRoom: own.length - pioneers, full: cap >= islandHolds(state) };
}

// ---- The calm rival ----------------------------------------------------------------

/** For how many turns after a blow the calm rival hits back. */
export const GRUDGE_TURNS = 4;

/** Whether this side is the calm rival of a world: it never besieges a city. */
export function isCalm(state, side) {
  return side === 'bot' && rivalKind(state) === 'calm';
}

/** Whether somebody hit the calm rival lately. */
export function isHurt(state) {
  const hurt = state?.world?.hurt;
  return hurt != null && (state.turn ?? 0) - hurt <= GRUDGE_TURNS;
}

/** Whether this side may not lift a hand against the other one now. */
export function atPeace(state, side) {
  return isCalm(state, side) && !isHurt(state);
}

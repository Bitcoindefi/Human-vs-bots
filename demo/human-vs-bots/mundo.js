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

/** state.world as a world begins. */
export function newWorld({ rival = MODES.world.rival } = {}) {
  return { rival: rival === 'calm' ? 'calm' : 'none' };
}

// ---- How many people a side can keep -------------------------------------------

export const PEOPLE_CAP = Object.freeze({ base: 2, perCity: 2, popPerHead: 3 });

/**
 * How many units a side has room for: 2, plus 2 for every city, plus 1 for
 * every 3 people who live in them. A match has no such limit: Infinity.
 */
export function peopleCap(state, side = 'human') {
  if (!isWorld(state)) return Infinity;
  const own = (state.cities || []).filter(city => city.owner === side);
  const pop = own.reduce((sum, city) => sum + (city.pop || 0), 0);
  return PEOPLE_CAP.base + PEOPLE_CAP.perCity * own.length + Math.floor(pop / PEOPLE_CAP.popPerHead);
}

/**
 * What there is to do in a world with no victory: goals somebody of yours
 * comes up with, one at a time, and the record of what you got done. None of
 * them is a duty: one that is left alone gives way to another, and one nobody
 * proposed counts just the same. Between one and the next the island goes on:
 * when it has been quiet for a while, somebody you met asks for a favour
 * (encargos.js) or a place turns up that nobody had seen (lugares.js), a little
 * at a time and for as long as you stay. Pure: no DOM, no clock; the only chance
 * in it comes from the seed.
 *
 *   closeWorldTurn(state)  once per turn, as the round closes. Writes
 *                          state.world and returns the news of the turn:
 *     { type: 'goal', id, who, turn, have, need, q, r, place, other }  done
 *     { type: 'idea', ... the same }   somebody proposes it
 *     { type: 'camps_back', who, turn }                    the raiders are back
 *     { type: 'favour', id, who, turn, step, have, need, q, r, home, ... }
 *                          somebody asks for one, or step > 0, its second half
 *     { type: 'favour_done', ..., gives }  and { type: 'favour_gone', ... }
 *     { type: 'place', why: 'new', who, kind, tale, n, q, r, home }
 *   worldGoal(state)       what is asked or proposed now, or null: a favour
 *                          (favour: true) comes before an idea
 *                          { id, who, since, have, need, q, r, place, other }
 *   worldIdea(state), worldFavour(state)   each of the two on its own
 *   worldRecord(state)     what got done, oldest first: [{ id, turn, place, other }]
 * who: 'alba' | 'bruno' | 'ines' | 'tomas', never the one the player is.
 * q, r: where to look, or null. place, other: the cities it is about, by name,
 * or null.
 *
 * The words are in textos.js: aim.<id> (its name), aim.<id>.ask (the idea, and
 * .brief in one line) and aim.<id>.done (the news); aimText and aimHow say them,
 * and favours and places too.
 */

import { foundCityBlocker } from './empire.js';
import { askFavour, favourNow, favourText, payFavour, stepFavour } from './encargos.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { isOpen, placeArrives, rumourLine } from './lugares.js';
import { isWorld, landOf, rivalKind } from './mundo.js';
import { createSeededRng } from './rng.js';
import { unlockedItemIds, TECHS } from './tech-tree.js';
import { IMPROVEMENTS, isTilled } from './terrain-work.js';
import { cityName, t } from './textos.js';
import { STANDS_IN } from './voces.js';

/** Turns an idea is on the table before somebody comes up with another one. */
export const IDEA_TURNS = 40;
/** Turns between something done and the next idea: each one has its moment. */
export const IDEA_REST = 2;
/** Turns of peace after the last camp before the raiders come back. */
export const CAMPS_BACK = 40;
/** Turns with nothing new to do until something turns up: this many, and up to QUIET_MORE more. */
export const QUIET = 6;
export const QUIET_MORE = 4;

const SIDE = 'human';
const TRADES = Object.freeze({ pioneer: ['settler'], worker: ['worker'], warrior: ['warrior'], driver: ['car', 'tank'] });

// ---- Looking at the island ---------------------------------------------------------

const citiesOf = state => state.cities.filter(city => city.owner === SIDE);
const peopleOf = state => state.humans.filter(unit => unit.alive);
const knows = (state, tech) => state.research[SIDE].researched.includes(tech);
const biggest = state => citiesOf(state).reduce((best, city) => (!best || city.pop > best.pop ? city : best), null);
const isLand = cell => !!cell && cell.terrain !== 'water';
const BUILDINGS = ['granary', 'walls', 'library', 'market', 'workshop', 'datahall'];

// Groups of cities joined by road, the biggest first.
export function roadGroups(state) {
  const left = new Set(citiesOf(state).map(city => key(city.q, city.r)));
  const byKey = new Map(citiesOf(state).map(city => [key(city.q, city.r), city]));
  const groups = [];
  while (left.size) {
    const [start] = left;
    const reached = new Set([start]);
    const group = [];
    for (const k of reached) {
      if (left.delete(k)) group.push(byKey.get(k));
      const [q, r] = k.split(',').map(Number);
      for (const [dq, dr] of HEX_DIRS) {
        const next = key(q + dq, r + dr);
        if (state.mapByKey[next]?.road) reached.add(next);
      }
    }
    groups.push(group);
  }
  return groups.sort((a, b) => b.length - a.length);
}

// The two cities of yours a road would join first: the closest pair with none.
function pairToJoin(state) {
  const groups = roadGroups(state);
  let pick = null;
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      for (const a of groups[i]) for (const b of groups[j]) {
        const d = hexDistance(a.q, a.r, b.q, b.r);
        if (!pick || d < pick.d) pick = { a, b, d };
      }
    }
  }
  return pick;
}

const at = place => (place ? { q: place.q, r: place.r } : {});
const about = city => (city ? { place: city.name, ...at(city) } : {});

// How much of the land around a city is worked: { have, need }.
function fieldsOf(state, city) {
  const ring = HEX_DIRS.map(([dq, dr]) => state.mapByKey[key(city.q + dq, city.r + dr)])
    .filter(cell => isLand(cell) && Object.values(IMPROVEMENTS).some(def => def.field === 'improvement' && !def.guard && def.terrains.includes(cell.terrain)));
  return { have: ring.filter(isTilled).length, need: ring.length, ...about(city) };
}

function roomForACity(state) {
  return landOf(state, SIDE, state.fog[SIDE].seen).some(({ q, r }) => !foundCityBlocker(state.mapByKey, state.cities, q, r, SIDE));
}

// Percent of the land one can walk to that is inside the borders of your cities.
function shareOf(state) {
  const land = landOf(state);
  const ours = new Set(citiesOf(state).map(city => city.id));
  return Math.floor((land.filter(({ q, r }) => ours.has(state.mapByKey[key(q, r)].cityId)).length / Math.max(1, land.length)) * 100);
}

const placesKnown = state => (state.places || []).filter(place => state.fog[SIDE].places?.[place.id] && isOpen(place));
const crossingOf = state => state.mapInfo?.crossing || null;
const bridgeUp = state => !!crossingOf(state) && !!state.mapByKey[key(crossingOf(state).bridge.q, crossingOf(state).bridge.r)].road;
const popOf = state => citiesOf(state).reduce((sum, city) => sum + city.pop, 0);
const GOODS = ['iron', 'horses', 'gems', 'spices'];

// ---- The goals ---------------------------------------------------------------------

// Each one, in the order they are proposed: who brings it up; look: how far it
// is, { have, need } and what it is about; ready: whether it makes sense to
// bring it up now (never, for the ones that only time brings).
const GOALS = [
  {
    id: 'neighbours', who: 'tomas',
    look: s => ({ have: citiesOf(s).length, need: 2, ...about(citiesOf(s).at(-1)) }),
    ready: () => true,
  },
  {
    id: 'field', who: 'ines',
    look: s => {
      const cell = s.mapCells.find(c => c.owner === SIDE && isTilled(c));
      return { have: cell ? 1 : 0, need: 1, ...at(cell) };
    },
    ready: s => knows(s, 'surveying'),
  },
  {
    id: 'road', who: 'bruno',
    look: s => {
      const [joined = []] = roadGroups(s);
      const pair = pairToJoin(s);
      const [a, b] = joined.length > 1 ? joined : [pair?.a, pair?.b];
      return { have: joined.length > 1 ? 1 : 0, need: 1, ...about(a), other: b?.name ?? null };
    },
    ready: s => knows(s, 'surveying') && citiesOf(s).length > 1,
  },
  {
    id: 'camps', who: 'bruno',
    look: s => {
      const camp = Object.values(s.fog[SIDE].camps || {})[0];
      const done = s.barbarianInfo?.planted && !s.camps.length && s.world.cleared > 0;
      return { have: done ? 1 : 0, need: 1, ...at(camp) };
    },
    ready: s => Object.keys(s.fog[SIDE].camps || {}).length > 0,
  },
  {
    id: 'finds', who: 'alba',
    look: s => ({ have: Math.min(5, s.world.visits || 0), need: 5, ...at(placesKnown(s)[0]) }),
    ready: s => (s.world.visits || 0) > 0,
  },
  {
    id: 'trades', who: 'ines',
    look: s => {
      const types = new Set(peopleOf(s).map(unit => unit.unitType));
      return { have: Object.values(TRADES).filter(list => list.some(type => types.has(type))).length, need: 4 };
    },
    ready: s => knows(s, 'surveying'),
  },
  {
    id: 'robot', who: 'ines',
    look: s => {
      const one = peopleOf(s).find(unit => unit.unitType === 'robot');
      return { have: one ? 1 : 0, need: 1, ...at(one || placesKnown(s).find(place => place.kind === 'sleeper')) };
    },
    ready: s => placesKnown(s).some(place => place.kind === 'sleeper'),
  },
  {
    id: 'four', who: 'alba',
    look: s => ({ have: citiesOf(s).length, need: 4, ...about(citiesOf(s).at(-1)) }),
    ready: s => citiesOf(s).length > 1 && roomForACity(s),
  },
  {
    id: 'island', who: 'alba',
    look: s => {
      const land = landOf(s);
      const seen = land.filter(hex => s.fog[SIDE].seen.has(key(hex.q, hex.r))).length;
      return { have: land.length && seen === land.length ? 100 : Math.min(99, Math.floor((seen / Math.max(1, land.length)) * 100)), need: 100 };
    },
    ready: () => true,
  },
  {
    id: 'herd', who: 'alba',
    look: s => {
      const herd = (s.herds || []).find(one => one.home != null && one.by === SIDE);
      return { have: herd ? 1 : 0, need: 1, ...about(herd && s.cities.find(city => city.id === herd.home)) };
    },
    ready: s => (s.herds || []).some(herd => herd.home == null && s.fog[SIDE].visible.has(key(herd.q, herd.r))),
  },
  {
    id: 'bridge', who: 'bruno',
    look: s => ({ have: bridgeUp(s) ? 1 : 0, need: 1, ...at(crossingOf(s)?.bridge) }),
    ready: s => placesKnown(s).some(place => place.kind === 'bridge'),
  },
  {
    id: 'ten', who: 'tomas',
    look: s => ({ have: Math.min(10, biggest(s)?.pop ?? 0), need: 10, ...about(biggest(s)) }),
    ready: s => (biggest(s)?.pop ?? 0) >= 4,
  },
  {
    id: 'neighbour', who: 'alba',
    look: s => {
      const met = s.cities.find(city => city.owner !== SIDE && s.fog[SIDE].seen.has(key(city.q, city.r)));
      return { have: met ? 1 : 0, need: 1, ...about(met) };
    },
    ready: s => rivalKind(s) === 'calm',
  },
  {
    id: 'fields', who: 'ines',
    look: s => citiesOf(s).map(city => fieldsOf(s, city)).filter(f => f.need > 2)
      .sort((a, b) => (a.need - a.have) - (b.need - b.have))[0] || { have: 0, need: 6 },
    ready: s => knows(s, 'smeltery') && s.mapCells.some(c => c.owner === SIDE && isTilled(c)) && citiesOf(s).some(city => fieldsOf(s, city).need > 2),
  },
  {
    id: 'roads', who: 'bruno',
    look: s => {
      const pair = pairToJoin(s);
      const all = citiesOf(s).length;
      return { have: all < 3 ? 0 : roadGroups(s)[0].length, need: Math.max(3, all), ...about(pair?.a), other: pair?.b.name ?? null };
    },
    ready: s => citiesOf(s).length > 2,
  },
  {
    id: 'lights', who: 'tomas',
    look: s => ({ have: Math.min(3, (s.places || []).filter(place => place.lit && place.by === SIDE).length), need: 3 }),
    ready: s => (s.places || []).some(place => place.lit && place.by === SIDE),
  },
  {
    id: 'islet', who: 'tomas',
    look: s => {
      const islet = crossingOf(s)?.islet || [];
      const city = citiesOf(s).find(own => islet.some(hex => hex.q === own.q && hex.r === own.r));
      return { have: city ? 1 : 0, need: 1, ...(city ? about(city) : at(islet.find(hex => !foundCityBlocker(s.mapByKey, s.cities, hex.q, hex.r, SIDE)))) };
    },
    ready: s => bridgeUp(s) && crossingOf(s).islet.some(hex => !foundCityBlocker(s.mapByKey, s.cities, hex.q, hex.r, SIDE)),
  },
  {
    id: 'goods', who: 'ines',
    look: s => {
      const ours = new Set(citiesOf(s).map(city => city.id));
      // One lucky capital is no feat.
      return { have: ours.size < 3 ? 0 : GOODS.filter(good => s.mapCells.some(cell => cell.resource === good && ours.has(cell.cityId))).length, need: 4 };
    },
    ready: s => citiesOf(s).length > 2,
  },
  {
    id: 'whole', who: 'ines',
    look: s => {
      const best = citiesOf(s).map(city => ({ city, n: BUILDINGS.filter(id => city.buildings.includes(id)).length })).sort((a, b) => b.n - a.n)[0];
      return { have: best?.n ?? 0, need: BUILDINGS.length, ...about(best?.city) };
    },
    ready: s => { const open = unlockedItemIds(s.research[SIDE].researched); return BUILDINGS.every(id => open.has(id)); },
  },
  {
    id: 'beacon', who: 'tomas',
    look: s => ({ have: s.beacons[SIDE] ? 1 : 0, need: 1, ...about(s.cities.find(city => city.id === s.beacons[SIDE]?.cityId)) }),
    ready: s => knows(s, 'thrust_theory') || knows(s, 'relay_networks'),
  },
  {
    id: 'six', who: 'alba',
    look: s => ({ have: Math.min(6, citiesOf(s).length), need: 6, ...about(citiesOf(s).at(-1)) }),
    ready: s => citiesOf(s).length > 3 && roomForACity(s),
  },
  {
    id: 'longroad', who: 'bruno',
    look: s => ({ have: Math.min(25, s.mapCells.filter(cell => cell.road && cell.owner !== 'bot' && !s.cityByPos[key(cell.q, cell.r)]).length), need: 25 }),
    ready: s => roadGroups(s)[0]?.length > 1,
  },
  {
    id: 'saber', who: 'tomas',
    look: s => ({ have: s.research[SIDE].researched.length, need: TECHS.length }),
    ready: s => s.research[SIDE].researched.length >= 8,
  },
  {
    id: 'fifty', who: 'alba',
    look: s => ({ have: Math.min(50, popOf(s)), need: 50 }),
    ready: s => popOf(s) >= 20,
  },
  {
    id: 'favours', who: 'tomas',
    look: s => ({ have: Math.min(10, s.world.favoursDone || 0), need: 10 }),
    ready: s => (s.world.favoursDone || 0) >= 3,
  },
  {
    id: 'half', who: 'bruno',
    look: s => ({ have: Math.min(50, shareOf(s)), need: 50 }),
    ready: s => shareOf(s) >= 25,
  },
  {
    id: 'twenty', who: 'tomas',
    look: s => ({ have: Math.min(20, biggest(s)?.pop ?? 0), need: 20, ...about(biggest(s)) }),
    ready: s => (biggest(s)?.pop ?? 0) >= 12,
  },
  {
    id: 'tencamps', who: 'bruno',
    look: s => ({ have: Math.min(10, s.world.cleared), need: 10, ...at(Object.values(s.fog[SIDE].camps || {})[0]) }),
    ready: s => s.world.cleared >= 4,
  },
  {
    id: 'museum', who: 'alba',
    look: s => ({ have: Math.min(15, s.world.visits || 0), need: 15, ...at(placesKnown(s)[0]) }),
    ready: s => (s.world.visits || 0) >= 8,
  },
  {
    id: 'eighty', who: 'bruno',
    look: s => ({ have: Math.min(80, popOf(s)), need: 80 }),
    ready: s => popOf(s) >= 50,
  },
  { id: 'hundred', who: 'tomas', look: s => ({ have: Math.min(100, s.turn - 1), need: 100 }), ready: () => false },
  { id: 'twohundred', who: 'bruno', look: s => ({ have: Math.min(200, s.turn - 1), need: 200 }), ready: () => false },
  { id: 'year', who: 'alba', look: s => ({ have: Math.min(365, s.turn - 1), need: 365 }), ready: () => false },
];

const BY_ID = new Map(GOALS.map(goal => [goal.id, goal]));
export const GOAL_IDS = Object.freeze(GOALS.map(goal => goal.id));

const isDone = ({ have, need }) => have >= need;

// Whoever the player is does not bring news to themselves: the other one of the
// same trade does.
const teller = (who, state) => (who === state.person ? STANDS_IN[who] : who);

function news(type, goal, seen, state) {
  const { turn } = state;
  return { type, id: goal.id, who: teller(goal.who, state), turn, have: seen.have, need: seen.need, q: seen.q ?? null, r: seen.r ?? null, place: seen.place ?? null, other: seen.other ?? null };
}

/**
 * What somebody says about a goal, from a piece of news, worldGoal or a line of
 * the record. part: 'ask', 'brief', 'done', or '' for its name.
 */
export function aimText(entry, part = '') {
  if (entry.type === 'camps_back') return t('aim.camps.back');
  if (entry.type === 'place') return rumourLine(entry, part === 'brief' ? part : '');
  if (entry.favour) return favourText(entry, entry.type === 'favour_gone' ? 'gone' : part);
  return t(`aim.${entry.id}${part ? `.${part}` : ''}`, { have: entry.have, need: entry.need, place: cityName(entry.place), other: cityName(entry.other) });
}

/** How far it is, in a few words: '3 of 4', or '' when it is done in one go. */
export function aimHow({ id, have, need, favour = false }) {
  if (need < 2) return '';
  return t(!favour && id === 'island' || id === 'half' ? 'aim.how.share' : 'aim.how', { have, need });
}

const favourOf = state => {
  const { who, city, other, place, ...now } = favourNow(state);
  return { favour: true, id: now.id, n: now.n, who: teller(who, state), since: now.since, step: now.step, have: now.have, need: now.need, q: now.q, r: now.r, home: now.home, city, other, place, unitId: now.unitId };
};

/** The favour somebody is waiting for, or null. */
export function worldFavour(state) {
  return isWorld(state) && state.world?.favour ? favourOf(state) : null;
}

/** What is asked or proposed now, a favour first, with how far it is, or null. */
export const worldGoal = state => worldFavour(state) || worldIdea(state);

/** The idea on the table, with how far it is, or null. */
export function worldIdea(state) {
  const idea = isWorld(state) ? state.world?.idea : null;
  const goal = idea && BY_ID.get(idea.id);
  if (!goal) return null;
  const seen = goal.look(state);
  return { id: goal.id, who: teller(goal.who, state), since: idea.since, have: seen.have, need: seen.need, q: seen.q ?? null, r: seen.r ?? null, place: seen.place ?? null, other: seen.other ?? null };
}

/** What got done, oldest first. */
export function worldRecord(state) {
  return isWorld(state) ? [...(state.world?.done || [])] : [];
}

// The next idea: the first that makes sense now and was not left alone before;
// with none of those, the one that was left alone the longest.
function nextIdea(state, done, shelved) {
  const open = GOALS.filter(goal => !done.has(goal.id) && goal.ready(state));
  return open.find(goal => !shelved.includes(goal.id)) || BY_ID.get(shelved.find(id => open.some(goal => goal.id === id))) || null;
}

/** Closes a turn of a world: see the top. */
export function closeWorldTurn(state) {
  if (!isWorld(state)) return [];
  const out = [];
  const world = { ...state.world, done: [...state.world.done], shelved: [...state.world.shelved] };
  state.world = world;
  const { turn } = state;
  const done = new Set(world.done.map(entry => entry.id));

  for (const goal of GOALS) {
    if (done.has(goal.id)) continue;
    const seen = goal.look(state);
    if (!isDone(seen)) continue;
    const told = news('goal', goal, seen, state);
    out.push(told);
    done.add(goal.id);
    world.done.push({ id: goal.id, turn, place: told.place, other: told.other });
    world.shelved = world.shelved.filter(id => id !== goal.id);
    if (world.idea?.id === goal.id) world.idea = null;
    world.rested = turn;
  }

  // Nobody insists: what is left alone for long enough goes back on the shelf,
  // unless there is nothing else to talk about.
  if (world.idea && turn - world.idea.since >= IDEA_TURNS) {
    const { id } = world.idea;
    world.shelved = [...world.shelved.filter(other => other !== id), id];
    const other = nextIdea(state, done, world.shelved);
    world.idea = other?.id === id ? { id, since: turn } : null;
  }
  if (!world.idea && turn - world.rested >= IDEA_REST) {
    const goal = nextIdea(state, done, world.shelved);
    if (goal) {
      if (!world.shelved.includes(goal.id)) world.fresh = turn;
      world.idea = { id: goal.id, since: turn };
      out.push(news('idea', goal, goal.look(state), state));
    }
  }

  // The raiders leave you alone for a while after the last camp, and come back.
  if (state.barbarianInfo?.planted) {
    if (!state.camps.length) {
      world.quiet ??= turn;
      if (turn - world.quiet >= CAMPS_BACK) {
        state.barbarianInfo = { ...state.barbarianInfo, planted: false };
        world.quiet = turn;
      }
    } else if (world.quiet != null) {
      world.quiet = null;
      world.fresh = turn;
      out.push({ type: 'camps_back', who: teller('bruno', state), turn });
    }
  }
  goOn(state, world, out);
  return out;
}

// The island goes on by itself: the favour somebody waits for, and, when nothing
// new has come up for a while, one more or a place nobody had seen.
function goOn(state, world, out) {
  const { turn } = state;
  const tell = (type, more = {}) => out.push({ type, turn, ...favourOf(state), ...more });
  if (world.favour) {
    const { favour, what } = stepFavour(state, world.favour);
    if (what === 'done') {
      // What is said of it is about where it ended.
      const { gives } = payFavour(state, favour);
      tell('favour_done', { gives });
      world.favour = null;
      world.favoursDone += 1;
    } else if (what === 'gone') {
      tell('favour_gone');
      world.favour = null;
    } else {
      world.favour = favour;
      if (what === 'next') {
        tell('favour');
        world.fresh = turn;
      }
    }
  }
  // Whoever comes upon a place while walking has something to do too.
  const known = Object.keys(state.fog?.[SIDE]?.places || {}).length;
  if (known > world.known) world.fresh = turn;
  world.known = known;

  const patience = QUIET + Math.floor(createSeededRng(`${state.seed}:quiet:${world.fresh}`)() * QUIET_MORE);
  if (turn - world.fresh < patience || !citiesOf(state).length) return;
  const offers = {
    favour() {
      const favour = world.favour ? null : askFavour(state);
      if (!favour) return false;
      world.favour = favour;
      world.favours = [...world.favours, favour.id];
      tell('favour');
      return true;
    },
    place() {
      const ev = placeArrives(state);
      if (!ev) return false;
      out.push({ ...ev, who: teller(ev.kind === 'hermit' || ev.kind === 'ruin' ? 'alba' : 'bruno', state), turn });
      world.known += 1;
      return true;
    },
  };
  // One and then the other.
  const [first, second] = world.last === 'favour' ? ['place', 'favour'] : ['favour', 'place'];
  const came = offers[first]() ? first : offers[second]() ? second : null;
  if (!came) return;
  world.last = came;
  world.fresh = turn;
}

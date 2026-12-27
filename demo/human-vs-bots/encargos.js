/**
 * Favours: short things that the people you met on the island ask for (the
 * hermit, whoever keeps the tower or the forge, the robot that woke up), or your
 * own people when you met nobody yet. One at a time, most of them in two steps,
 * and the one who waits too long manages without you. Only in a world. Pure: no
 * DOM, no clock; which one comes and where follows from the seed and the turn.
 *
 *   askFavour(state)            a new one that makes sense now, or null
 *   stepFavour(state, favour)   a turn went by: { favour, what }. what: null, or
 *                               'next' (its second half), 'done' or 'gone'
 *   payFavour(state, favour)    what whoever asked leaves in return
 *   favourNow(state)            the one there is, for the board and for the AI:
 *                               { ..., do, q, r, need, have } or null
 *
 * state.world.favour, plain data:
 *   { id, n, who, step, got, since, steps: [{ do, q, r, ... }], city, other,
 *     unitId, stayed }
 *   got     the furthest step it ever got to: a thing can be dropped on the way
 *   who     who of yours brings it: 'alba' | 'bruno' | 'ines' | 'tomas'
 *   do      'go'     somebody of yours next to (q, r) as the turn closes
 *           'carry'  the same one who was at the step before (unitId)
 *           'stay'   somebody there, `turns` turns in all
 *           'gather' three of yours there at the same time
 *           'take'   that unit (unitId) with its feet almost in the water
 *           'road'   a road from a city of yours to (q, r)
 *           'work'   a farm or a mine on (q, r)
 *           'flag'   (q, r) is yours
 *           'clear'  the raider camp campId is gone
 *           'visit'  the place placeId is seen to
 *
 * The words are in textos.js: favour.<id> is its name, .ask and .next what is
 * asked, .brief the same in one line and .done how it ended.
 */

import { isBridge, isTilled, improvementBlocker } from './terrain-work.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { isCivilian } from './empire.js';
import { cityNear, isOpen } from './lugares.js';
import { atPeace, landOf } from './mundo.js';
import { createSeededRng } from './rng.js';
import { cityName, givesText, inRow, t } from './textos.js';

const SIDE = 'human';
/** Turns whoever asks waits; for a road or a field, longer. */
export const FAVOUR_TURNS = 22;
export const FAVOUR_TURNS_WORK = 36;

const citiesOf = state => state.cities.filter(city => city.owner === SIDE);
const peopleOf = state => state.humans.filter(unit => unit.alive);
const near = (a, b) => hexDistance(a.q, a.r, b.q, b.r);
const hexOf = ({ q, r }) => ({ q, r });

// ---- Who asks -------------------------------------------------------------------------

/** The ones you met who are still where you met them: the places you left alive. */
export function peopleMet(state) {
  return (state.places || []).filter(place => place.by === SIDE && place.lit);
}

const metBy = (state, kind, tale = null) => peopleMet(state).filter(place => place.kind === kind && (!tale || place.tale === tale));

// ---- Where -------------------------------------------------------------------------------

const pick = (list, rng) => (list.length ? list[Math.floor(rng() * list.length)] : null);

// A free hex of land at some distance of a spot, with nobody of yours by it, for
// something to be there.
function spotFor(state, from, rng, { least = 3, most = 8, fits = () => true } = {}) {
  const people = peopleOf(state);
  const land = landOf(state, SIDE).filter(hex => near(hex, from) >= least && near(hex, from) <= most
    && !state.cities.some(city => near(city, hex) === 0) && !state.places.some(place => near(place, hex) === 0)
    && !people.some(unit => near(unit, hex) <= 1) && fits(hex));
  return pick(land, rng);
}

const wet = (state, { q, r }) => HEX_DIRS.some(([dq, dr]) => {
  const cell = state.mapByKey[key(q + dq, r + dr)];
  return cell?.terrain === 'water' && !isBridge(cell);
});

// ---- The favours ---------------------------------------------------------------------------
// make(state, rng): { steps, city?, other?, unitId? }, or null when it makes no
// sense now. gives: what is left in return. who: who of yours brings it.

const FAVOURS = {
  kettle: {
    who: 'alba', gives: { sci: 12 },
    make: (state, rng) => fetchFor(state, rng, pick(metBy(state, 'hermit'), rng)),
  },
  martha: {
    who: 'ines', gives: { food: 14 },
    make: (state, rng) => fetchFor(state, rng, pick(metBy(state, 'hermit', 'goats'), rng)),
  },
  story: {
    who: 'tomas', gives: { sci: 10 },
    make: (state, rng) => stayAt(pick(metBy(state, 'hermit'), rng), 2),
  },
  path: {
    who: 'bruno', gives: { food: 16 },
    make: (state, rng) => roadTo(state, pick([...metBy(state, 'hermit'), ...metBy(state, 'workshop')].filter(place => wayLeft(state, place)), rng)),
  },
  nights: {
    who: 'tomas', gives: { prod: 13 },
    make: (state, rng) => stayAt(pick(metBy(state, 'tower'), rng), 3),
  },
  oil: {
    who: 'bruno', gives: { sci: 11 },
    make: (state, rng) => {
      const tower = pick(metBy(state, 'tower'), rng);
      const city = tower && cityNear(state, SIDE, tower.q, tower.r);
      return city && near(city, tower) > 2 ? { steps: [{ do: 'go', ...hexOf(city) }, { do: 'carry', ...hexOf(tower) }], city: city.name } : null;
    },
  },
  shine: {
    who: 'alba', gives: { prod: 12 },
    make: (state, rng) => {
      const tower = pick(metBy(state, 'tower'), rng);
      const hex = tower && spotFor(state, tower, rng, { least: 4, most: 9 });
      return hex ? { steps: [{ do: 'go', ...hexOf(hex) }] } : null;
    },
  },
  hammer: {
    who: 'bruno', gives: { prod: 14 },
    make: (state, rng) => {
      const forge = pick(metBy(state, 'workshop'), rng);
      const city = forge && pick(citiesOf(state).filter(own => near(own, forge) > 2), rng);
      return city ? { steps: [{ do: 'go', ...hexOf(city) }, { do: 'carry', ...hexOf(forge) }], city: city.name } : null;
    },
  },
  sea: {
    who: 'ines', gives: { sci: 13 },
    make: (state, rng) => {
      const robot = pick(peopleOf(state).filter(unit => unit.unitType === 'robot' && !wet(state, unit)), rng);
      const shore = robot && landOf(state, SIDE).filter(hex => wet(state, hex)).sort((a, b) => near(a, robot) - near(b, robot) || a.r - b.r || a.q - b.q)[0];
      return shore ? { steps: [{ do: 'take', ...hexOf(shore) }], unitId: robot.id } : null;
    },
  },
  seven: {
    who: 'tomas', gives: { sci: 13 },
    make: (state, rng) => fetchFor(state, rng, pick(metBy(state, 'sleeper'), rng)),
  },
  islet: {
    who: 'alba', gives: { prod: 11 },
    make: (state, rng) => {
      const { islet = [] } = state.mapInfo?.crossing || {};
      if (!metBy(state, 'bridge').length) return null;
      const hex = pick(islet.filter(spot => state.mapByKey[key(spot.q, spot.r)].owner !== SIDE && state.mapByKey[key(spot.q, spot.r)].cityId == null), rng);
      return hex ? { steps: [{ do: 'flag', ...hex }] } : null;
    },
  },
  songs: {
    who: 'bruno', gives: { prod: 10 },
    make: (state, rng) => {
      const known = Object.values(state.fog[SIDE].camps || {}).filter(camp => state.camps.some(other => other.id === camp.id));
      const camp = pick(known, rng);
      return camp ? { steps: [{ do: 'clear', q: camp.q, r: camp.r, campId: camp.id }] } : null;
    },
  },
  letter: {
    who: 'tomas', gives: { sci: 9 },
    make: (state, rng) => {
      const from = pick(citiesOf(state), rng);
      const to = pick(citiesOf(state).filter(city => city !== from), rng);
      return to ? { steps: [{ do: 'go', ...hexOf(from) }, { do: 'carry', ...hexOf(to) }], city: from.name, other: to.name } : null;
    },
  },
  idle: {
    who: 'ines', gives: { food: 13 },
    make: (state, rng) => {
      const researched = state.research[SIDE].researched;
      if (!researched.includes('surveying')) return null;
      const free = state.mapCells.filter(cell => cell.owner === SIDE && cell.cityId != null && !cell.improvement && !state.places.some(place => near(place, cell) === 0)
        && ['farm', 'mine'].some(id => !improvementBlocker(cell, id, { side: SIDE, researched, cityHere: state.cities.some(city => near(city, cell) === 0) })));
      const cell = pick(free, rng);
      return cell ? { steps: [{ do: 'work', ...hexOf(cell) }], city: cityNear(state, SIDE, cell.q, cell.r)?.name } : null;
    },
  },
  wall: {
    who: 'alba', gives: { sci: 9 },
    make: (state, rng) => {
      const ruin = pick(state.places.filter(place => place.kind === 'ruin' && place.by === SIDE && !place.lit), rng);
      return ruin ? { steps: [{ do: 'go', ...hexOf(ruin) }] } : null;
    },
  },
  jam: {
    who: 'ines', gives: { food: 12 },
    make: (state, rng) => {
      // Nobody takes jam to somebody they are fighting with.
      if (!atPeace(state, 'bot')) return null;
      const theirs = pick(state.cities.filter(city => city.owner !== SIDE && state.fog[SIDE].seen.has(key(city.q, city.r))), rng);
      const ours = theirs && cityNear(state, SIDE, theirs.q, theirs.r);
      return ours ? { steps: [{ do: 'go', ...hexOf(ours) }, { do: 'carry', ...hexOf(theirs) }], city: ours.name, other: theirs.name } : null;
    },
  },
  picnic: {
    who: 'bruno', gives: { people: 1 },
    make: (state, rng) => {
      const home = pick(citiesOf(state), rng);
      const hill = home && peopleOf(state).length > 4 && spotFor(state, home, rng, { least: 2, most: 5, fits: hex => state.mapByKey[key(hex.q, hex.r)].terrain !== 'desert' });
      return hill ? { steps: [{ do: 'gather', ...hexOf(hill) }], city: home.name } : null;
    },
  },
  boots: {
    who: 'tomas', gives: { prod: 11 },
    make: (state, rng) => {
      const home = pick(citiesOf(state), rng);
      const hex = home && spotFor(state, home, rng, { least: 4, most: 9 });
      return hex ? { steps: [{ do: 'go', ...hexOf(hex) }, { do: 'carry', ...hexOf(home) }], city: home.name } : null;
    },
  },
  curious: {
    who: 'alba', gives: { sci: 6 },
    make: (state, rng) => {
      const place = pick(state.places.filter(other => isOpen(other) && state.fog[SIDE].places[other.id] === 'known'), rng);
      return place ? { steps: [{ do: 'visit', ...hexOf(place), placeId: place.id }], place: `${place.kind}.${place.tale}` } : null;
    },
  },
};

export const FAVOUR_IDS = Object.freeze(Object.keys(FAVOURS));

// Something left somewhere, that has to be brought back to whoever lost it.
function fetchFor(state, rng, place) {
  const hex = place && spotFor(state, place, rng);
  return hex ? { steps: [{ do: 'go', ...hexOf(hex) }, { do: 'carry', ...hexOf(place) }] } : null;
}

const stayAt = (place, turns) => (place ? { steps: [{ do: 'stay', ...hexOf(place), turns }] } : null);

// The hexes of road that come from a city of yours, as a Set of keys.
function roadsOut(state) {
  const seen = new Set(citiesOf(state).map(city => key(city.q, city.r)));
  for (const k of seen) {
    const [q, r] = k.split(',').map(Number);
    for (const [dq, dr] of HEX_DIRS) {
      const next = key(q + dq, r + dr);
      if (state.mapByKey[next]?.road) seen.add(next);
    }
  }
  return seen;
}

const reached = (roads, { q, r }) => [[0, 0], ...HEX_DIRS].some(([dq, dr]) => roads.has(key(q + dq, r + dr)));

// Worth a road: not there yet, and not at the other end of the island.
function wayLeft(state, place) {
  const city = cityNear(state, SIDE, place.q, place.r);
  return !!city && near(city, place) <= 6 && near(city, place) > 2 && !reached(roadsOut(state), place);
}

const roadTo = (state, place) => (place && state.research[SIDE].researched.includes('surveying')
  ? { steps: [{ do: 'road', ...hexOf(place) }], city: cityNear(state, SIDE, place.q, place.r).name } : null);

/** A new favour that makes sense now: the one that was asked the longest ago, or never. */
export function askFavour(state) {
  const told = state.world.favours || [];
  const turn = state.turn ?? 0;
  const rng = createSeededRng(`${state.seed}:favour:${turn}`);
  const dice = new Map(FAVOUR_IDS.map(id => [id, rng()]));
  const order = [...FAVOUR_IDS].sort((a, b) => told.lastIndexOf(a) - told.lastIndexOf(b) || dice.get(a) - dice.get(b));
  for (const id of order) {
    const made = FAVOURS[id].make(state, rng);
    if (made) return { id, n: told.length, who: FAVOURS[id].who, step: 0, got: 0, since: turn, city: null, other: null, place: null, unitId: null, stayed: 0, ...made };
  }
  return null;
}

// ---- As turns go by ------------------------------------------------------------------------------

function isMet(state, favour, step) {
  const people = peopleOf(state);
  const there = people.filter(unit => near(unit, step) <= 1);
  switch (step.do) {
    // A soldier before a pioneer or a worker, who have their own things to do.
    case 'go': return there.sort((a, b) => isCivilian(a.unitType) - isCivilian(b.unitType) || !!a.task - !!b.task || a.id - b.id)[0] || null;
    case 'carry': return there.some(unit => unit.id === favour.unitId);
    case 'take': return people.some(unit => unit.id === favour.unitId && wet(state, unit));
    case 'gather': return there.length >= 3;
    case 'stay': return favour.stayed >= step.turns;
    case 'road': return reached(roadsOut(state), step);
    case 'work': return isTilled(state.mapByKey[key(step.q, step.r)]);
    case 'flag': return state.mapByKey[key(step.q, step.r)].owner === SIDE;
    case 'clear': return !state.camps.some(camp => camp.id === step.campId);
    case 'visit': return !isOpen(state.places.find(place => place.id === step.placeId));
    default: return false;
  }
}

/** What a turn did to a favour. It is a copy: nothing changes in the one given. */
export function stepFavour(state, before) {
  const favour = { ...before };
  const step = favour.steps[favour.step];
  const alive = id => peopleOf(state).some(unit => unit.id === id);
  if (step.do === 'take' && !alive(favour.unitId)) return { favour, what: 'gone' };
  // Whoever carried it fell: it is lying where it was found.
  if (step.do === 'carry' && !alive(favour.unitId)) {
    Object.assign(favour, { step: favour.step - 1, unitId: null });
    return { favour, what: null };
  }
  if (step.do === 'stay' && peopleOf(state).some(unit => near(unit, step) <= 1)) favour.stayed += 1;
  const met = isMet(state, favour, step);
  if (met) {
    if (met.id != null) favour.unitId = met.id;
    favour.step += 1;
    if (favour.step >= favour.steps.length) return { favour, what: 'done' };
    // Picked up again after somebody dropped it: that is no news, and no more time.
    if (favour.step <= favour.got) return { favour, what: null };
    Object.assign(favour, { got: favour.step, since: state.turn ?? 0 });
    return { favour, what: 'next' };
  }
  const wait = ['road', 'work'].includes(step.do) ? FAVOUR_TURNS_WORK : FAVOUR_TURNS;
  return { favour, what: (state.turn ?? 0) - favour.since >= wait ? 'gone' : null };
}

/** Leaves in the nearest city what was promised: { prod, food, sci, people } and the city's name. */
export function payFavour(state, favour) {
  const { gives } = FAVOURS[favour.id];
  const { q, r } = favour.steps.at(-1);
  const city = cityNear(state, SIDE, q, r);
  if (city) {
    city.prodBonus = (city.prodBonus || 0) + (gives.prod || 0);
    city.food = (city.food || 0) + (gives.food || 0);
    city.pop += gives.people || 0;
  }
  if (gives.sci) {
    const research = state.research[SIDE];
    state.research = { ...state.research, [SIDE]: { ...research, progress: (research.progress || 0) + gives.sci } };
  }
  return { gives: { ...gives }, home: city?.name ?? null };
}

/** The favour there is now, with the step it is on, or null. */
export function favourNow(state) {
  const favour = state.world?.favour;
  if (!favour) return null;
  const step = favour.steps[favour.step];
  return {
    ...favour,
    do: step.do,
    q: step.q,
    r: step.r,
    home: cityNear(state, SIDE, step.q, step.r)?.name ?? null,
    have: favour.step + (step.turns ? favour.stayed : 0),
    need: favour.steps.length - 1 + (step.turns || 1),
  };
}

// ---- The words -----------------------------------------------------------------------------------

/** What is said of a favour, from what favourNow gives. part: '', 'ask', 'brief', 'done' or 'gone'. */
export function favourText(entry, part = '') {
  if (part === 'gone') return t(`favour.gone.${entry.n % 3}`);
  const vars = {
    near: entry.home ? t('near', { city: cityName(entry.home) }) : '',
    city: cityName(entry.city),
    other: cityName(entry.other),
    place: entry.place ? t(`place.${entry.place}`) : '',
  };
  const line = part === 'ask' && entry.step > 0 ? 'next' : part;
  const said = t(`favour.${entry.id}${line ? `.${line}` : ''}`, vars);
  if (part !== 'done' || !entry.gives) return said;
  const what = entry.gives.people ? t('favour.thanks.people') : givesText(entry.gives);
  return inRow(said, ' ', t('favour.thanks', { what }));
}

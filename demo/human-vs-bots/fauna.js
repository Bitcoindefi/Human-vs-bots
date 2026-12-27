/**
 * The wild herds of the island: guanacos on high and dry ground, capybaras by
 * the water, rheas on open land. They graze, move house, grow, split, join up
 * and run from whoever comes near. They are part of the rules because they
 * feed: a soldier who ends the turn beside one hunts, and a pioneer or a worker
 * who does tames it. Pure: no DOM, no clock, and no dice of the match: what a
 * herd does follows from the seed, the turn and its own id, so a match with
 * herds asks the same luck of its dice as one without.
 *
 * What the turn engine (ciclo.js) has to do, and nothing else:
 *   state.herds = newHerds(state)   when the board is laid, after the capitals
 *   stepFauna(state)                once, as the round closes, before the turn
 *                                   counter goes up; it returns the news
 * state.herds is plain data in a fixed order: it is saved and hashed as it is.
 *   { id, kind, q, r, size,
 *     by     the side that is taming it, or has it: 'human' | 'bot' | null
 *     care   turns of care so far, up to TAME
 *     home   the city it belongs to once tamed, or null
 *     fear   turns it is still on the alert }
 *
 * The news, in the order things happened. side: whose deed it was.
 *   { type: 'herd_hunted', side, unitId, herdId, kind, q, r, food, left, cityId, cityName, from }
 *         from: the side whose tame herd it was, or null
 *   { type: 'herd_tended', side, unitId, herdId, kind, q, r, food, care, need, cityId, cityName }
 *   { type: 'herd_tamed', side, herdId, kind, q, r, cityId, cityName }
 *   { type: 'herd_fed', side, herdId, kind, food, cityId, cityName }
 *   { type: 'herd_fled', herdId, kind, q, r, to, unitId, side }
 *   { type: 'herd_split', herdId, kind, q, r, newId }
 *   { type: 'herd_joined', herdId, kind, q, r, into }
 *
 * For whoever shows them: herdAt(state, q, r), herdsNear, and herdDeed(state,
 * unit), what a unit would do to the herd beside it if the turn closed now.
 */

import { HEX_DIRS, hexDistance, key } from './hex.js';
import { cityName, inLine, t } from './textos.js';

/**
 * lands: how much each ground is to its taste. shore: how much more beside the
 * water. most: animals in a full herd. food: what one of them feeds. calm: how
 * much closer than the others it lets people come.
 */
export const HERDS = Object.freeze({
  guanaco: Object.freeze({ lands: Object.freeze({ hill: 3, desert: 2.4, plains: 1.4, forest: 0 }), shore: 0, most: 7, food: 4, calm: 0 }),
  capybara: Object.freeze({ lands: Object.freeze({ plains: 1.6, forest: 1.6, desert: 0.2, hill: 0 }), shore: 2.2, most: 8, food: 3, calm: 1 }),
  rhea: Object.freeze({ lands: Object.freeze({ plains: 3, desert: 2, forest: 0.4, hill: 0.2 }), shore: 0, most: 6, food: 3, calm: 0 }),
});
export const HERD_KINDS = Object.freeze(Object.keys(HERDS));

/** With this many left nobody hunts them: that is why they never run out. */
export const SPARED = 2;
/** Turns of care, one after another or not, that make a herd yours. */
export const TAME = 3;
/** How far from its city a tame herd grazes. */
const PASTURE = 2;
const HEXES_PER_HERD = 26;
const FEWEST = 3;
const MOST_HERDS = 11;
const GROWS_EVERY = 7;
const MOVES_EVERY = 3;
/** Turns a herd keeps one heading before it takes another. */
const SEASON = 18;

// ---- Chance that is nobody's dice ----------------------------------------------

/** 0 to 1, always the same for the same seed, herd, turn and question. */
function luck(state, ...of) {
  let h = 2166136261 ^ (state.seed | 0);
  for (const n of of) {
    h = Math.imul(h ^ (n | 0), 16777619);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 1540483477);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// ---- Looking around ---------------------------------------------------------------

const cellOf = (state, q, r) => state.mapByKey?.[key(q, r)] || null;
const around = (q, r) => HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
const CIVILIANS = new Set(['settler', 'worker']);
const ON_WHEELS = new Set(['car', 'tank']);

function everybody(state) {
  return [...(state.humans || []), ...(state.bots || []), ...(state.barbarians || [])].filter(unit => unit.alive);
}

/** The herd grazing on a hex, or null. */
export function herdAt(state, q, r) {
  return (state.herds || []).find(herd => herd.q === q && herd.r === r) || null;
}

/** The herds within `reach` hexes of a place, the nearest first. */
export function herdsNear(state, { q, r }, reach = 1) {
  return (state.herds || [])
    .map(herd => ({ herd, d: hexDistance(herd.q, herd.r, q, r) }))
    .filter(({ d }) => d <= reach)
    .sort((a, b) => a.d - b.d || a.herd.id - b.herd.id)
    .map(({ herd }) => herd);
}

const cityWith = (state, id) => (state.cities || []).find(city => city.id === id) || null;

function nearestCity(state, side, { q, r }) {
  let pick = null;
  for (const city of state.cities || []) {
    if (city.owner !== side) continue;
    const d = hexDistance(city.q, city.r, q, r);
    if (!pick || d < pick.d || (d === pick.d && city.id < pick.city.id)) pick = { city, d };
  }
  return pick?.city || null;
}

const ownerOf = (state, herd) => (herd.home == null ? null : cityWith(state, herd.home)?.owner ?? null);

/** How close a unit can come before a herd of this kind runs: 0 when it does not mind it. */
export function scareReach(unit, kind) {
  if (CIVILIANS.has(unit.unitType)) return unit.kind === 'bot' ? 1 : 0;
  const loud = unit.kind === 'bot' || ON_WHEELS.has(unit.unitType) ? 2 : 1;
  return Math.max(1, loud - HERDS[kind].calm);
}

// Nobody grazes on the sea, in a city, in a camp, on somebody else's feet or on
// another herd's hex. taken: the hexes of the other herds.
function canGraze(state, q, r, taken) {
  const cell = cellOf(state, q, r);
  const k = key(q, r);
  return !!cell && cell.terrain !== 'water' && !taken.has(k) && state.cityByPos?.[k] == null && state.campsByPos?.[k] == null
    && state.humansByPos?.[k] == null && state.botsByPos?.[k] == null && state.barbariansByPos?.[k] == null
    && !(state.places || []).some(place => place.q === q && place.r === r);
}

function tasteOf(state, kind, q, r) {
  const { lands, shore } = HERDS[kind];
  const cell = cellOf(state, q, r);
  const wet = shore > 0 && around(q, r).some(next => cellOf(state, next.q, next.r)?.terrain === 'water');
  return (lands[cell.terrain] ?? 0) + (wet ? shore : 0) - (cell.improvement ? 0.8 : 0);
}

// ---- The first herds ----------------------------------------------------------------

/**
 * The herds of a new board: one for every HEXES_PER_HERD of land, every kind at
 * least once, on the ground each likes best and away from the capitals and from
 * each other.
 */
export function newHerds(state) {
  const land = (state.mapCells || []).filter(cell => cell.terrain !== 'water');
  const count = Math.min(MOST_HERDS, Math.max(FEWEST, Math.round(land.length / HEXES_PER_HERD)));
  const herds = [];
  const taken = new Set();
  for (let i = 0; i < count; i++) {
    const kind = HERD_KINDS[(i + (state.seed >>> 0)) % HERD_KINDS.length];
    let best = null;
    for (const cell of land) {
      if (!canGraze(state, cell.q, cell.r, taken)) continue;
      const home = Math.min(9, ...(state.cities || []).map(city => hexDistance(city.q, city.r, cell.q, cell.r)));
      if (home < 2) continue;
      const crowd = Math.min(7, ...herds.map(herd => hexDistance(herd.q, herd.r, cell.q, cell.r)));
      // The first two are for the first walks: one near each capital.
      const near = i < 2 ? -Math.abs(home - 4) * 1.4 : Math.min(home, 5) * 0.3;
      const score = tasteOf(state, kind, cell.q, cell.r) * 1.2 + crowd * 0.7 + near + luck(state, i, cell.q, cell.r) * 2.4;
      if (!best || score > best.score) best = { cell, score };
    }
    if (!best) break;
    const { q, r } = best.cell;
    taken.add(key(q, r));
    herds.push({ id: i + 1, kind, q, r, size: 3 + Math.floor(luck(state, i, 77) * 3), by: null, care: 0, home: null, fear: 0 });
  }
  return herds;
}

// ---- A turn of the wild ----------------------------------------------------------------

// Whoever is beside the herd at the end of the turn, by what they do to it.
function visitorsOf(state, herd, people) {
  const beside = people.filter(unit => unit.kind !== 'barbarian' && hexDistance(unit.q, unit.r, herd.q, herd.r) <= 1);
  const owner = ownerOf(state, herd);
  return {
    hunter: herd.size > SPARED ? beside.find(unit => !CIVILIANS.has(unit.unitType) && unit.kind !== owner) || null : null,
    keeper: beside.find(unit => CIVILIANS.has(unit.unitType) && (owner === null || owner === unit.kind)) || null,
  };
}

/** What the city keeps of a herd in a turn, once it is tame. */
export const herdYield = herd => (herd.size >= 6 ? 2 : 1);

const freeCity = (state, side, herd) => {
  const city = nearestCity(state, side, herd);
  return city && !(state.herds || []).some(other => other.id !== herd.id && other.home === city.id) ? city : null;
};

/**
 * What a unit would do to the herd beside it if the turn closed where it
 * stands: null, or { deed: 'hunt' | 'tend' | 'spare', herd, food, city, left }.
 * left: with 'hunt', the animals that stay; with 'tend', the turns until it is
 * yours. spare: so few are left that nobody touches them.
 */
export function herdDeed(state, unit) {
  if (!unit?.alive || unit.kind === 'barbarian') return null;
  const civilian = CIVILIANS.has(unit.unitType);
  for (const herd of herdsNear(state, unit)) {
    const owner = ownerOf(state, herd);
    const city = nearestCity(state, unit.kind, herd);
    if (!city) return null;
    if (civilian) {
      if (owner !== null) continue;
      const care = herd.by === unit.kind ? herd.care : 0;
      return { deed: 'tend', herd, food: 1, city, left: Math.max(0, TAME - care) };
    }
    if (owner === unit.kind) continue;
    if (herd.size <= SPARED) return { deed: 'spare', herd, food: 0, city, left: herd.size };
    return { deed: 'hunt', herd, food: HERDS[herd.kind].food, city, left: herd.size - 1 };
  }
  return null;
}

function feed(city, food) {
  city.food = (city.food || 0) + food;
}

// The best hex among those one step away (and where it is), or null to stay.
function bestStep(state, herd, taken, scoreOf) {
  let pick = null;
  for (const { q, r } of around(herd.q, herd.r)) {
    if (!canGraze(state, q, r, taken)) continue;
    const score = scoreOf(q, r);
    if (!pick || score > pick.score) pick = { q, r, score };
  }
  return pick;
}

function goTo(herd, taken, { q, r }) {
  taken.delete(key(herd.q, herd.r));
  Object.assign(herd, { q, r });
  taken.add(key(q, r));
}

// Two steps away from whoever scares it, over the ground it can.
function flee(state, herd, taken, threats, news) {
  const from = { q: herd.q, r: herd.r };
  const far = (q, r) => threats.reduce((sum, { unit }) => sum + Math.min(6, hexDistance(unit.q, unit.r, q, r)), 0) / threats.length;
  for (let step = 0; step < 2; step++) {
    const here = far(herd.q, herd.r);
    const next = bestStep(state, herd, taken, (q, r) => far(q, r) * 3 + tasteOf(state, herd.kind, q, r) * 0.4 + luck(state, herd.id, state.turn, q, r));
    if (!next || far(next.q, next.r) < here) break;
    goTo(herd, taken, next);
  }
  if (herd.q === from.q && herd.r === from.r) return;
  const [{ unit }] = threats;
  news.push({ type: 'herd_fled', herdId: herd.id, kind: herd.kind, ...from, to: { q: herd.q, r: herd.r }, unitId: unit.id, side: unit.kind });
}

// Looks for better grass: its season's heading, what it likes, and room.
function wander(state, herd, taken, turn) {
  const season = Math.floor((turn + herd.id * 5) / SEASON);
  const heading = luck(state, herd.id, season, 41) * Math.PI * 2;
  const [hx, hz] = [Math.cos(heading), Math.sin(heading)];
  const home = herd.home == null ? null : cityWith(state, herd.home);
  const scoreOf = (q, r) => {
    const [dq, dr] = [q - herd.q, r - herd.r];
    const along = (Math.sqrt(3) * (dq + dr / 2) * hx + 1.5 * dr * hz) / Math.sqrt(3);
    const crowd = state.herds.some(other => other.id !== herd.id && hexDistance(other.q, other.r, q, r) <= 1 && other.size > SPARED) ? 1 : 0;
    const taste = tasteOf(state, herd.kind, q, r) + luck(state, herd.id, turn, q, r) * 1.6 - crowd * 1.4;
    if (home) return taste - Math.max(0, hexDistance(home.q, home.r, q, r) - PASTURE) * 4;
    const town = (state.cities || []).some(city => hexDistance(city.q, city.r, q, r) <= 1) ? 1.6 : 0;
    return taste + along * 1.5 - town;
  };
  const next = bestStep(state, herd, taken, scoreOf);
  if (next && next.score > scoreOf(herd.q, herd.r) - 0.4) goTo(herd, taken, next);
}

/** One turn of every herd, in the order of their ids. Changes state.herds and the food of cities; returns the news. */
export function stepFauna(state) {
  const news = [];
  if (!state.herds) state.herds = newHerds(state);
  state.herds = state.herds.map(herd => ({ ...herd }));
  const people = everybody(state).sort((a, b) => a.id - b.id);
  const taken = new Set(state.herds.map(herd => key(herd.q, herd.r)));
  const turn = state.turn ?? 0;

  for (const herd of state.herds) {
    // A city that fell or changed hands has no herd any more.
    if (herd.home != null && ownerOf(state, herd) !== herd.by) Object.assign(herd, { home: null, by: null, care: 0 });
    const spot = { q: herd.q, r: herd.r };
    const { hunter, keeper } = visitorsOf(state, herd, people);
    const about = { herdId: herd.id, kind: herd.kind, ...spot };

    if (hunter) {
      const city = nearestCity(state, hunter.kind, herd);
      const { food } = HERDS[herd.kind];
      const from = ownerOf(state, herd);
      herd.size -= 1;
      herd.fear = 3;
      Object.assign(herd, { home: null, by: null, care: 0 });
      if (city) feed(city, food);
      news.push({ type: 'herd_hunted', side: hunter.kind, unitId: hunter.id, ...about, food: city ? food : 0, left: herd.size, cityId: city?.id ?? null, cityName: city?.name ?? null, from });
    } else if (keeper && herd.home == null) {
      if (herd.by !== keeper.kind) Object.assign(herd, { by: keeper.kind, care: 0 });
      const city = nearestCity(state, keeper.kind, herd);
      herd.care = Math.min(TAME, herd.care + 1);
      herd.fear = 0;
      if (city) feed(city, 1);
      news.push({ type: 'herd_tended', side: keeper.kind, unitId: keeper.id, ...about, food: city ? 1 : 0, care: herd.care, need: TAME, cityId: city?.id ?? null, cityName: city?.name ?? null });
      const own = herd.care >= TAME && freeCity(state, keeper.kind, herd);
      if (own) {
        herd.home = own.id;
        news.push({ type: 'herd_tamed', side: keeper.kind, ...about, cityId: own.id, cityName: own.name });
      }
    }

    const owner = ownerOf(state, herd);
    if (owner && hexDistance(cityWith(state, herd.home).q, cityWith(state, herd.home).r, herd.q, herd.r) <= PASTURE + 1) {
      const city = cityWith(state, herd.home);
      const food = herdYield(herd);
      feed(city, food);
      news.push({ type: 'herd_fed', side: owner, ...about, food, cityId: city.id, cityName: city.name });
    }

    // Whoever it does not trust and is too close. The one taming it walks slowly.
    const threats = people
      .filter(unit => unit.kind !== owner && !(CIVILIANS.has(unit.unitType) && unit.kind === herd.by))
      .map(unit => ({ unit, d: hexDistance(unit.q, unit.r, herd.q, herd.r) }))
      .filter(({ unit, d }) => d <= Math.max(scareReach(unit, herd.kind), hunter?.id === unit.id ? 1 : 0))
      .sort((a, b) => a.d - b.d || a.unit.id - b.unit.id);
    if (threats.length && !(keeper && !hunter)) {
      herd.fear = Math.max(herd.fear, 2);
      flee(state, herd, taken, threats, news);
      continue;
    }
    if (herd.fear > 0) {
      herd.fear -= 1;
      continue;
    }
    if (!keeper && (turn + herd.id * 2) % MOVES_EVERY === 0) wander(state, herd, taken, turn);
    if ((turn + herd.id * 3) % GROWS_EVERY === 0 && tasteOf(state, herd.kind, herd.q, herd.r) > 0.5) herd.size = Math.min(HERDS[herd.kind].most, herd.size + 1);
  }
  partWays(state, taken, turn, news);
  return news;
}

// A full herd sends its young off, while there is room on the island; two small
// ones of a kind that meet go on as one.
function partWays(state, taken, turn, news) {
  const land = (state.mapCells || []).filter(cell => cell.terrain !== 'water').length;
  const room = Math.min(MOST_HERDS, Math.max(FEWEST, Math.round(land / HEXES_PER_HERD)) + 2);
  const gone = new Set();
  for (const herd of [...state.herds]) {
    if (gone.has(herd.id)) continue;
    if (herd.size <= SPARED && herd.home == null) {
      const into = state.herds.find(other => other.id !== herd.id && !gone.has(other.id) && other.kind === herd.kind
        && other.size + herd.size <= HERDS[herd.kind].most && hexDistance(other.q, other.r, herd.q, herd.r) <= 2);
      if (into) {
        into.size += herd.size;
        gone.add(herd.id);
        taken.delete(key(herd.q, herd.r));
        news.push({ type: 'herd_joined', herdId: herd.id, kind: herd.kind, q: herd.q, r: herd.r, into: into.id });
        continue;
      }
    }
    if (herd.size < HERDS[herd.kind].most || herd.fear || (turn + herd.id) % GROWS_EVERY !== 0 || state.herds.length - gone.size >= room) continue;
    const spot = bestStep(state, herd, taken, (q, r) => tasteOf(state, herd.kind, q, r) + luck(state, herd.id, turn, q, r));
    if (!spot) continue;
    const newId = Math.max(...state.herds.map(other => other.id)) + 1;
    const young = Math.floor(herd.size / 2);
    herd.size -= young;
    state.herds.push({ id: newId, kind: herd.kind, q: spot.q, r: spot.r, size: young, by: null, care: 0, home: null, fear: 0 });
    taken.add(key(spot.q, spot.r));
    news.push({ type: 'herd_split', herdId: herd.id, kind: herd.kind, q: spot.q, r: spot.r, newId });
  }
  if (gone.size) state.herds = state.herds.filter(herd => !gone.has(herd.id));
}

// ---- The words --------------------------------------------------------------------------

/** 'Guanacos'. */
export const herdName = ({ kind }) => t(`herd.${kind}`);

/** What one says of a herd: whose it is, how few are left, or what they are like. */
export const herdLine = (herd, city = null) => (city ? t('herd.tame', { city: cityName(city.name) }) : herd.size <= SPARED ? t('herd.few') : t(`herd.${herd.kind}.says`));

/** What a unit is about to do to the herd beside it (herdDeed), in a line, or ''. */
export function deedLine(deed) {
  if (!deed) return '';
  return deed.deed === 'spare' ? t('herd.few') : t(`herd.deed.${deed.deed}`, { n: deed.deed === 'hunt' ? deed.food : deed.left, city: cityName(deed.city.name) });
}

/** A piece of news in words. who: whoever did it, as the page calls them. '' when nobody needs to hear of it. */
export function herdNews(ev, who = '') {
  const herd = inLine(t(`herd.${ev.kind}`));
  const words = { who, herd, one: t(`herd.${ev.kind}.one`), n: ev.food ?? 0, city: cityName(ev.cityName) };
  if (ev.type === 'herd_hunted') return ev.food ? t(ev.left <= SPARED ? 'news.herd.hunted.two' : 'news.herd.hunted', words) : '';
  if (ev.type === 'herd_tended') return t('news.herd.tended', words);
  return ev.type === 'herd_tamed' ? t('news.herd.tamed', words) : '';
}

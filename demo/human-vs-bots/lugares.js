/**
 * The places of the island: what somebody left behind and somebody else finds.
 * A ruin, a workshop nobody works in, a hermit, a signal tower, a fallen
 * bridge, a robot asleep. Each one has a tale and two ways of dealing with it,
 * and what each way costs and gives is said beforehand. Pure: no DOM, no clock;
 * where they are and which tale each one tells comes from the seed of the map.
 *
 * state.places, plain data:
 *   { id, kind, tale, q, r,
 *     state    'hidden' nobody came upon it yet, 'known' or 'done'
 *     choice   what was chosen (a key of its tale), or null
 *     by, turn which side chose it and when
 *     lit      whether there is still life in it after that: the tower gives
 *              light, the forge smokes, the bridge can be crossed, the hermit has
 *              not moved out yet
 *     luck     0 to 3: some of what it gives
 *     watch    how far the side that lit it sees from there; 0, nothing
 *     left     turns of work a workshop still has
 *     back     the turn a hermit shows up somewhere else, or null; mood:
 *              'friend' or 'cross', what she thinks of whoever went
 *     since    the turn it appeared (0: it was always there) }
 *
 *   placeAt(state, q, r)             the place on a hex of a state or of a
 *                                    fogView, or null
 *   placesSeen(state, side)          the ones a side knows, as it last saw them:
 *                                    what fogView gives as view.places
 *   placeOptions(state, unit, place) its two ways, for this unit now:
 *     [{ choice, cost: { life, prod, food, turns }, gives: { prod, food, sci,
 *        people, heal, level, show, watch, point, joins, wakes, work, good, pass },
 *        later: null | 'friend' | 'cross', city, cityId, lit, ok, why }]
 *     why, when not ok: 'weak' | 'no-city' | 'no-prod' | 'no-food' | 'no-place'
 *   { type: 'visit', unitId, placeId, choice } is applied by rules.applyAction,
 *   from the hex of the place or the next one, and gives a 'visited' event.
 *
 * The words are in textos.js: place.<kind>.<tale> is its name, .says what one
 * finds there, .<choice> what the button says and .<choice>.done what came of
 * it. placeName, placeLine, optionName, optionCost, optionGives, whyNot and
 * visitLine say them.
 */

import { RESOURCE_DEFS } from '../engine/resource-model.js';
import { computeVisible } from './fog.js';
import { HEX_DIRS, hexDistance, hexesInRadius, key } from './hex.js';
import { hasRival, isWorld, landOf } from './mundo.js';
import { createSeededRng } from './rng.js';
import { cityName, givesText, listText, t } from './textos.js';

export { placesSeen } from './fog.js';

export const PLACE_KINDS = Object.freeze(['ruin', 'workshop', 'hermit', 'tower', 'bridge', 'sleeper']);

/** How many an island begins with, by size: from and to. */
export const PLACE_COUNT = Object.freeze({ small: [5, 7], standard: [10, 14], large: [14, 19] });
/** Hexes between two of them, and between one and a capital. */
export const PLACE_GAP = 3;
export const PLACE_CAPITAL_GAP = 4;
/** Turns until a hermit shows up again somewhere else. */
export const HERMIT_BACK = 12;
/** In a world: open places at most, and turns until one that is spent is only grass. */
export const PLACE_MOST = Object.freeze({ small: 5, standard: 8, large: 11 });
export const PLACE_FADES = 40;
// How many ways there are of hearing about a new one, by kind (place.new.*).
const RUMOURS = 3;

// ---- The tales --------------------------------------------------------------------
// Two ways each, and one of them always costs nothing but the turn. n: plus the
// luck of the place. What each key means is in the head of this file; point:
// 'place' puts another place on the map, 'rival' shows where the other side
// lives; joins: who comes along; wakes: how many raiders come after you; later:
// what the hermit thinks of it.

const TALES = {
  ruin: {
    school: { copy: { gives: { sci: 10 } }, bell: { gives: { prod: 14, wakes: 1 } } },
    cellar: { down: { cost: { life: 25 }, gives: { prod: 16 } }, cool: { gives: { food: 9 }, lit: true } },
    names: { carve: { gives: { level: 1 } }, stones: { gives: { prod: 10 } } },
    statue: { follow: { gives: { point: 'place' } }, sell: { gives: { prod: 9 } } },
    well: { drink: { gives: { heal: true, food: 4 } }, coin: { cost: { prod: 7 }, gives: { people: 1 } } },
  },
  workshop: {
    forge: { light: { cost: { prod: 6 }, gives: { work: { prod: 2, turns: 10 } }, lit: true }, tools: { gives: { prod: 9 } } },
    monday: { finish: { cost: { prod: 10 }, gives: { joins: 'car' } }, parts: { gives: { prod: 6, sci: 4 } } },
    seeds: { plant: { gives: { good: true } }, eat: { gives: { food: 12 } } },
    clocks: { wind: { gives: { sci: 10 }, lit: true }, melt: { gives: { prod: 10 } } },
    press: { print: { cost: { prod: 5 }, gives: { sci: 14 }, lit: true }, lead: { gives: { level: 1 } } },
  },
  hermit: {
    soup: { share: { cost: { food: 5 }, gives: { heal: true, sci: 7 }, later: 'friend' }, eat: { gives: { heal: true, food: 3 }, later: 'cross' } },
    maps: { truth: { gives: { show: 5 }, later: 'friend' }, lie: { gives: { show: 8 }, later: 'cross' } },
    radio: { wait: { cost: { turns: 1 }, gives: { sci: 12 }, later: 'friend' }, fix: { gives: { point: 'rival' }, later: 'cross' } },
    chess: { play: { cost: { turns: 1 }, gives: { level: 1 }, later: 'friend' }, cheat: { gives: { prod: 9 }, later: 'cross' } },
    goats: { count: { cost: { turns: 1 }, gives: { heal: true, food: 7 }, later: 'friend' }, buy: { gives: { food: 11 }, later: 'cross' } },
    // The second time: how it went the first one is why she says what she says.
    chairs: { gift: { gives: { prod: 13 }, later: 'friend' }, advice: { gives: { sci: 13 }, later: 'friend' } },
    feast: { sit: { gives: { heal: true, level: 1 }, later: 'friend' }, take: { gives: { food: 15 }, later: 'friend' } },
    spyglass: { ask: { gives: { watch: 4 }, lit: true }, look: { gives: { show: 8 }, later: 'friend' } },
    offended: { sorry: { cost: { food: 7 }, gives: { sci: 9 }, later: 'friend' }, deny: { gives: { food: 9, wakes: 1 } } },
    sign: { roof: { cost: { turns: 1 }, gives: { heal: true, sci: 9 }, later: 'friend' }, peek: { gives: { heal: true, food: 5 } } },
  },
  tower: {
    signal: { light: { cost: { prod: 6 }, gives: { watch: 4 }, lit: true }, climb: { gives: { show: 6 } } },
    nest: { quiet: { gives: { show: 4, food: 4 } }, move: { cost: { life: 15 }, gives: { watch: 4 }, lit: true } },
    mast: { listen: { cost: { turns: 1 }, gives: { point: 'rival', sci: 5 } }, copper: { gives: { prod: 10 } } },
    leaning: { prop: { cost: { prod: 4 }, gives: { watch: 3 }, lit: true }, push: { gives: { prod: 14, wakes: 1 } } },
    lamp: { clean: { cost: { turns: 2 }, gives: { watch: 5 }, lit: true }, lens: { gives: { sci: 10 } } },
  },
  bridge: {
    planks: { mend: { cost: { prod: 9 }, gives: { pass: true }, lit: true }, wood: { gives: { prod: 8 } } },
    forbidden: { build: { cost: { turns: 3 }, gives: { pass: true }, lit: true }, take: { gives: { prod: 5, sci: 4 } } },
    rope: { stretch: { cost: { food: 6 }, gives: { pass: true }, lit: true }, fish: { gives: { food: 11 } } },
    toll: { raise: { cost: { life: 30 }, gives: { pass: true }, lit: true }, coins: { gives: { prod: 9 } } },
  },
  sleeper: {
    flower: { wake: { cost: { prod: 8 }, gives: { joins: 'robot' } }, battery: { gives: { prod: 14, wakes: 1 } } },
    waterer: { untangle: { cost: { turns: 2 }, gives: { joins: 'worker' } }, pick: { gives: { food: 12 } } },
    counter: { answer: { gives: { sci: 11 }, lit: true }, hush: { cost: { life: 20 }, gives: { prod: 15 } } },
    guard: { relieve: { cost: { turns: 2 }, gives: { joins: 'robot' } }, around: { gives: { prod: 13, wakes: 1 } } },
    postman: { deliver: { cost: { turns: 1 }, gives: { people: 1 } }, open: { gives: { point: 'place', sci: 4 } } },
  },
};

// What a place gives more or less of, by its luck.
const LUCKY = new Set(['prod', 'food', 'sci']);
// The tales of a hermit who has met you, by what she thinks of you.
const AGAIN = Object.freeze({ friend: ['chairs', 'feast', 'spyglass'], cross: ['offended', 'sign'] });
const SECOND = new Set(Object.values(AGAIN).flat());
// Tales that only make sense while there is land nobody has seen.
const LOOKS = new Set(['statue', 'maps', 'radio', 'spyglass', 'signal', 'nest', 'mast', 'postman']);

export const TALE_IDS = Object.freeze(Object.fromEntries(PLACE_KINDS.map(kind => [kind, Object.freeze(Object.keys(TALES[kind]))])));

/** The two choices of a place, in the order they are offered. */
export const choicesOf = place => Object.keys(TALES[place.kind][place.tale]);

/** Who comes along, by side: each one gets on with its own kind. */
export const JOINS = Object.freeze({
  car: Object.freeze({ human: 'car', bot: 'robot_mk2' }),
  robot: Object.freeze({ human: 'robot', bot: 'robot' }),
  worker: Object.freeze({ human: 'worker', bot: 'worker' }),
});

// ---- Looking for them ------------------------------------------------------------------

export function placeAt(state, q, r) {
  return (state.places || []).find(place => place.q === q && place.r === r) || null;
}

export function placeById(state, id) {
  return (state.places || []).find(place => place.id === id) || null;
}

/** Whether there is still something to choose there. */
export const isOpen = place => !!place && place.state !== 'done';

/** The nearest city of a side to a hex (ties: the older one), or null. */
export function cityNear(state, side, q, r) {
  let pick = null;
  let best = Infinity;
  for (const city of state.cities || []) {
    if (city.owner !== side) continue;
    const d = hexDistance(city.q, city.r, q, r);
    if (d < best || (d === best && city.id < pick.id)) { pick = city; best = d; }
  }
  return pick;
}

/** The production a city can lay hands on: what a camp left it and the build under way. */
export const storeOf = city => (city.prodBonus || 0) + (city.queue?.progress || 0);

export const REACH = 1;

/** Whether the unit stands where it can see to the place. */
export function atPlace(unit, place) {
  return hexDistance(unit.q, unit.r, place.q, place.r) <= REACH;
}

/** The two ways of dealing with a place, for this unit: see the top. */
export function placeOptions(state, unit, place) {
  const tale = TALES[place?.kind]?.[place.tale];
  if (!tale) return [];
  const side = unit?.kind || 'human';
  const city = cityNear(state, side, place.q, place.r);
  return Object.entries(tale).map(([choice, { cost = {}, gives = {}, later = null, lit = false }]) => {
    const own = {};
    for (const [what, value] of Object.entries(gives)) own[what] = LUCKY.has(what) && value > 5 ? value + place.luck : value;
    if (own.point === 'rival' && !hasRival(state)) own.point = 'place';
    const why = whyBlocked(unit, city, cost, own);
    return { choice, cost: { ...cost }, gives: own, later, lit, city: city?.name ?? null, cityId: city?.id ?? null, ok: !why, why };
  });
}

function whyBlocked(unit, city, cost, gives) {
  if (cost.life && !((unit?.hp ?? Infinity) > cost.life)) return 'weak';
  const homely = cost.prod || cost.food || gives.prod || gives.food || gives.people || gives.good || gives.work;
  if (homely && !city) return 'no-city';
  if (cost.prod && storeOf(city) < cost.prod) return 'no-prod';
  if (cost.food && (city.food || 0) < cost.food) return 'no-food';
  return null;
}

// ---- Where they are -----------------------------------------------------------------------

const LIKES = { tower: 'hill', hermit: 'forest', workshop: 'plains', sleeper: 'desert' };

const shuffled = (list, rng) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

// The next tale of a kind: one nobody has heard, else the one told the longest ago.
function nextTale(state, kind, rng, { from = null, look = true } = {}) {
  const told = [...(state.world?.told || []), ...(state.places || []).map(place => `${place.kind}.${place.tale}`)];
  const list = shuffled((from || TALE_IDS[kind].filter(tale => !SECOND.has(tale))).filter(tale => look || !LOOKS.has(tale)), rng);
  const age = tale => told.lastIndexOf(`${kind}.${tale}`);
  return list.sort((a, b) => age(a) - age(b))[0];
}

function newPlace(state, { kind, tale, q, r }, rng, since = 0) {
  return {
    id: state.nextId++, kind, tale, q, r,
    state: 'hidden', choice: null, by: null, turn: null, lit: false,
    luck: Math.floor(rng() * 4), watch: 0, left: 0, back: null, mood: null, since,
  };
}

// Land one can walk to where nothing stands: no city near, no camp, no work, no
// other place around.
function freeLand(state, { gap = PLACE_GAP, cityGap = 2, avoid = null } = {}) {
  const side = state.cities.some(city => city.owner === 'human') ? 'human' : 'bot';
  return landOf(state, side).filter(({ q, r }) => {
    const cell = state.mapByKey[key(q, r)];
    if (cell.terrain === 'water' || cell.road || cell.improvement || avoid?.has(key(q, r))) return false;
    if (state.humansByPos[key(q, r)] != null || state.botsByPos[key(q, r)] != null || state.campsByPos?.[key(q, r)] != null) return false;
    if (state.cities.some(city => hexDistance(city.q, city.r, q, r) < (city.capital ? Math.max(cityGap, PLACE_CAPITAL_GAP) : cityGap))) return false;
    return state.places.every(place => hexDistance(place.q, place.r, q, r) >= gap);
  });
}

// Of a few hexes at random, the one furthest from the other places; a kind has
// the land it likes. near: { q, r, from, to }, where to look around, or null.
function pickHex(state, kind, options, rng, near = null) {
  const inRange = near ? options.filter(hex => { const d = hexDistance(hex.q, hex.r, near.q, near.r); return d >= near.from && d <= near.to; }) : options;
  const list = inRange.length ? inRange : options;
  let pick = null;
  let best = -Infinity;
  for (let i = 0; i < 8 && list.length; i++) {
    const hex = list[Math.floor(rng() * list.length)];
    const apart = state.places.reduce((least, place) => Math.min(least, hexDistance(place.q, place.r, hex.q, hex.r)), 9);
    const value = apart + (state.mapByKey[key(hex.q, hex.r)].terrain === LIKES[kind] ? 2 : 0);
    if (value > best) { pick = hex; best = value; }
  }
  return pick;
}

/**
 * Lays the places of a new match, out of everybody's sight: from ten to
 * fourteen on a medium island, half of them on each side of it. state needs its
 * cities and its first units.
 */
export function plantPlaces(state) {
  state.places = [];
  const rng = createSeededRng(`${state.seed}:places`);
  const [from, to] = PLACE_COUNT[state.mapSize] || PLACE_COUNT.standard;
  const count = from + Math.floor(rng() * (to - from + 1));
  const { capitals, crossing } = state.mapInfo;
  const avoid = new Set();
  for (const side of ['human', 'bot']) for (const k of computeVisible(state, side)) avoid.add(k);
  if (crossing) state.places.push(newPlace(state, { kind: 'bridge', tale: nextTale(state, 'bridge', rng), ...crossing.bridge }, rng));
  // Every kind once, and then as they come, never the same one twice running.
  const walkable = PLACE_KINDS.filter(kind => kind !== 'bridge');
  const deck = shuffled(walkable, rng);
  while (deck.length < count) deck.push(...shuffled(walkable, rng));
  const nearer = (hex, side) => {
    const d = other => hexDistance(hex.q, hex.r, capitals[other].q, capitals[other].r);
    return d(side) <= d(side === 'human' ? 'bot' : 'human');
  };
  let side = rng() < 0.5 ? 'human' : 'bot';
  for (const kind of deck) {
    if (state.places.length >= count) break;
    let options = [];
    // A small island is soon full: closer together then, on the other half and,
    // when there is no fog left to hide in, in plain sight.
    for (const tight of [{ gap: PLACE_GAP + 1, avoid }, { avoid }, { gap: 2, avoid }, { gap: 2 }]) {
      const all = freeLand(state, tight);
      const own = all.filter(hex => nearer(hex, side));
      options = own.length || tight.gap === PLACE_GAP + 1 ? own : all;
      if (options.length) break;
    }
    const hex = pickHex(state, kind, options, rng);
    side = side === 'human' ? 'bot' : 'human';
    if (!hex) continue;
    state.places.push(newPlace(state, { kind, tale: nextTale(state, kind, rng), q: hex.q, r: hex.r }, rng));
  }
  return state.places;
}

/** One more place, for a bridge that was mended: there is something on the other side. */
export function plantBeyond(state) {
  const { islet } = state.mapInfo?.crossing || {};
  if (!islet) return null;
  const rng = createSeededRng(`${state.seed}:beyond:${state.turn ?? 0}`);
  const { bridge } = state.mapInfo.crossing;
  const spots = islet.filter(hex => hexDistance(hex.q, hex.r, bridge.q, bridge.r) > 1 && !placeAt(state, hex.q, hex.r));
  const hex = spots[Math.floor(rng() * spots.length)];
  if (!hex) return null;
  const kind = ['ruin', 'workshop', 'hermit', 'sleeper'][Math.floor(rng() * 4)];
  const place = newPlace(state, { kind, tale: nextTale(state, kind, rng), ...hex }, rng, state.turn ?? 0);
  state.places.push(place);
  return place;
}

/** A city goes up on top of a place: what was there is part of the town now. */
export function buildOver(state, q, r) {
  if (placeAt(state, q, r)) state.places = state.places.filter(place => place.q !== q || place.r !== r);
}

// ---- As turns go by -------------------------------------------------------------------------

/**
 * The places at the end of a turn: a forge sends what it made, a hermit who left
 * shows up somewhere else and, in a world, grass grows over what is spent.
 * Returns the news: [{ type: 'place', why: 'back', placeId, kind, tale, q, r }].
 */
export function stepPlaces(state) {
  const news = [];
  if (!state.places) return news;
  const turn = state.turn ?? 0;
  for (const place of [...state.places]) {
    if (place.left > 0) {
      const { work } = TALES[place.kind][place.tale][place.choice].gives;
      const city = cityNear(state, place.by, place.q, place.r);
      if (city) city.prodBonus = (city.prodBonus || 0) + work.prod;
      place.left -= 1;
      if (!place.left) place.lit = false;
    }
    if (isWorld(state) && place.state === 'done' && !place.lit && place.back == null && turn - place.turn >= PLACE_FADES) {
      fade(state, place);
      continue;
    }
    // She does not move out while somebody is on the way to her with something.
    if (place.back != null && turn >= place.back && !state.world?.favour?.steps.some(step => step.q === place.q && step.r === place.r)) {
      Object.assign(place, { back: null, lit: false });
      const home = cityNear(state, place.by, place.q, place.r);
      if (!home) continue;
      const rng = createSeededRng(`${state.seed}:back:${place.id}:${turn}`);
      const hex = pickHex(state, 'hermit', freeLand(state, { gap: 2 }), rng, { q: home.q, r: home.r, from: 2, to: 6 });
      if (!hex) continue;
      const again = newPlace(state, { kind: 'hermit', tale: nextTale(state, 'hermit', rng, { from: AGAIN[place.mood] }), q: hex.q, r: hex.r }, rng, turn);
      state.places.push(again);
      news.push({ type: 'place', why: 'back', n: 0, placeId: again.id, kind: again.kind, tale: again.tale, q: again.q, r: again.r, home: home.name });
    }
  }
  return news;
}

function fade(state, place) {
  state.places = state.places.filter(other => other !== place);
  state.world.told = [...(state.world.told || []), `${place.kind}.${place.tale}`];
}

const openKnown = state => state.places.filter(place => isOpen(place) && state.fog?.human?.places?.[place.id]);

/**
 * In a world, one more place that nobody had seen, with its news, or null when
 * the island has no room: { type: 'place', why: 'new', n, ... }. The tales nobody
 * has heard come first. With too many waiting, the one that has waited the longest
 * is gone.
 */
export function placeArrives(state) {
  const turn = state.turn ?? 0;
  const rng = createSeededRng(`${state.seed}:arrives:${turn}`);
  const waiting = openKnown(state);
  if (waiting.length >= (PLACE_MOST[state.mapSize] || PLACE_MOST.standard)) {
    const old = waiting.filter(place => place.since > 0 && place.kind !== 'bridge').sort((a, b) => a.since - b.since || a.id - b.id)[0];
    if (old) fade(state, old);
  }
  const land = landOf(state, 'human');
  const seen = state.fog.human.seen;
  const look = land.filter(hex => !seen.has(key(hex.q, hex.r))).length > land.length / 10;
  // The kind nobody has seen turn up for the longest time.
  const arrived = state.world.arrived || [];
  const kinds = shuffled(PLACE_KINDS.filter(kind => kind !== 'bridge'), rng).sort((a, b) => arrived.lastIndexOf(a) - arrived.lastIndexOf(b));
  const { bridge } = state.mapInfo?.crossing || {};
  // The way to the islet is never lost for good.
  if (bridge && !state.mapByKey[key(bridge.q, bridge.r)].road && !placeAt(state, bridge.q, bridge.r)) kinds.unshift('bridge');
  for (const kind of kinds) {
    const tale = nextTale(state, kind, rng, { look });
    const hex = kind === 'bridge' ? bridge : pickHex(state, kind, freeLand(state).length ? freeLand(state) : freeLand(state, { gap: 2 }), rng);
    if (!tale || !hex) continue;
    const place = { ...newPlace(state, { kind, tale, q: hex.q, r: hex.r }, rng, turn), state: 'known' };
    state.places.push(place);
    // Word gets round: it is on the map before anybody goes.
    state.fog.human = { ...state.fog.human, places: { ...state.fog.human.places, [place.id]: 'known' } };
    state.world.arrived = [...arrived, kind];
    return { type: 'place', why: 'new', n: arrived.filter(other => other === kind).length % RUMOURS, placeId: place.id, kind, tale, q: place.q, r: place.r, home: cityNear(state, 'human', place.q, place.r)?.name ?? null };
  }
  return null;
}

// ---- What came of it: rules.js applies the rest ------------------------------------------------

/** Marks a place as dealt with. option: one of placeOptions. */
export function settlePlace(state, place, option, side) {
  const turn = state.turn ?? 0;
  Object.assign(place, {
    state: 'done',
    choice: option.choice,
    by: side,
    turn,
    lit: option.lit || !!option.later,
    watch: option.gives.watch || 0,
    left: option.gives.work?.turns || 0,
    // She moves once: the second time she stays, and asks for things (encargos.js).
    back: option.later && !SECOND.has(place.tale) ? turn + HERMIT_BACK + place.luck * 2 : null,
    mood: option.later,
  });
}

/** Whether a side knows of a place that is still there to be dealt with. */
const unheard = (state, side) => {
  const known = state.fog?.[side]?.places || {};
  return state.places.filter(place => isOpen(place) && !known[place.id]);
};

/**
 * The hexes a visit shows, as keys: around the place, or around what it points
 * at. Empty when there is nothing left to show.
 */
export function shownBy(state, side, place, { show = 0, point = null }) {
  const around = (at, radius) => hexesInRadius(at.q, at.r, radius).map(hex => key(hex.q, hex.r)).filter(k => state.mapByKey[k]);
  if (show) return around(place, show);
  if (!point) return [];
  const nearest = list => [...list].sort((a, b) => hexDistance(a.q, a.r, place.q, place.r) - hexDistance(b.q, b.r, place.q, place.r) || a.id - b.id)[0];
  const seen = state.fog?.[side]?.seen || new Set();
  if (point === 'rival') {
    const city = nearest(state.cities.filter(other => other.owner !== side && !seen.has(key(other.q, other.r))))
      || nearest(state.cities.filter(other => other.owner !== side));
    if (city) return around(city, 4);
  }
  const other = nearest(unheard(state, side));
  if (other) return around(other, 2);
  const dark = nearest(state.mapCells.filter(cell => cell.terrain !== 'water' && !seen.has(key(cell.q, cell.r))).map((cell, i) => ({ q: cell.q, r: cell.r, id: i })));
  return dark ? around(dark, 4) : [];
}

/** Where something worth having comes up near a city: { cell, resource }, or null. */
export function goodSpot(state, city) {
  const spots = hexesInRadius(city.q, city.r, 2).slice(1).map(hex => state.mapByKey[key(hex.q, hex.r)])
    .filter(cell => cell && cell.terrain !== 'water' && !cell.resource && !placeAt(state, cell.q, cell.r) && !state.cities.some(other => other.q === cell.q && other.r === cell.r)
      && (cell.cityId == null || cell.cityId === city.id));
  for (const cell of spots) {
    const resource = ['spices', 'horses', 'gems', 'iron'].find(id => RESOURCE_DEFS[id].terrains.includes(cell.terrain));
    if (resource) return { cell, resource };
  }
  return null;
}

/** A free hex of land by a place for somebody to stand on, or null. taken(q, r): whether somebody does. */
export function standBy(state, place, taken) {
  for (const [dq, dr] of [[0, 0], ...HEX_DIRS]) {
    const q = place.q + dq;
    const r = place.r + dr;
    const cell = state.mapByKey[key(q, r)];
    if (!cell || cell.terrain === 'water' || taken(q, r) || state.cities.some(city => city.q === q && city.r === r)) continue;
    return { q, r };
  }
  return null;
}

// ---- The words -----------------------------------------------------------------------------------

const wordOf = ({ kind, tale }) => `place.${kind}.${tale}`;

/** 'The old school'. */
export const placeName = place => t(wordOf(place));

/** 'A ruin': what it is, for whoever has not read its sign. */
export const placeKind = place => t(`place.${place.kind}`);

/** What one finds there. */
export const placeLine = place => t(`${wordOf(place)}.says`);

/** What the button of a way says. */
export const optionName = (place, option) => t(`${wordOf(place)}.${option.choice}`);

/** What it costs: '8 production of Haven', or 'only the turn'. */
export function optionCost({ cost, city }, { alone = false } = {}) {
  const list = [];
  if (cost.life) list.push(t('deal.life', { n: cost.life }));
  for (const what of ['prod', 'food']) if (cost[what]) list.push(t(alone ? `deal.only.${what}` : `deal.${what}`, { n: cost[what], city: cityName(city) }));
  if (cost.turns) list.push(t('deal.turns', { n: cost.turns }));
  return list.length ? listText(list) : t('deal.free');
}

/**
 * What it gives, one thing after another: '+14 production for Haven. a raider on our heels'.
 * alone: the player has a single city, which goes without saying.
 */
export function optionGives({ gives, later, city }, { alone = false } = {}) {
  const list = [];
  const home = givesText(gives);
  if (home) list.push(!alone && (gives.prod || gives.food) ? t('deal.for', { what: home, city: cityName(city) }) : home);
  if (gives.work) list.push(t('deal.work', { n: gives.work.turns, prod: gives.work.prod, city: cityName(city) }));
  if (gives.people) list.push(t('deal.people', { city: cityName(city) }));
  if (gives.good) list.push(t('deal.good', { city: cityName(city) }));
  if (gives.heal) list.push(t('deal.heal'));
  if (gives.level) list.push(t('deal.level'));
  if (gives.show) list.push(t('deal.show', { k: gives.show }));
  if (gives.watch) list.push(t('deal.watch', { k: gives.watch }));
  if (gives.point) list.push(t(`deal.point.${gives.point}`));
  if (gives.joins) list.push(t(`deal.joins.${gives.joins}`));
  if (gives.pass) list.push(t('deal.pass'));
  if (gives.wakes) list.push(t('deal.wakes'));
  if (later) list.push(t(`deal.later.${later}`));
  return list.join('. ');
}

/** Why a way is closed now, in a few words. */
export const whyNot = option => (option.why ? t(`deal.why.${option.why}`, { city: cityName(option.city) }) : '');

/** Word of a place that turned up, from its news. part: '' or 'brief'. */
export function rumourLine({ why, kind, n, home }, part = '') {
  const near = home ? t('near', { city: cityName(home) }) : '';
  if (why === 'back') return t(`place.back.${part || 'says'}`, { near });
  return t(`place.new.${kind}.${part || n}`, { near });
}

/** What came of a visit, from its event or from the place itself. */
export function visitLine({ kind, tale, choice, cityName: city = '' }) {
  return t(`${wordOf({ kind, tale })}.${choice}.done`, { city: cityName(city) });
}

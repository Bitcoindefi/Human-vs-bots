// Fog of war. Pure: no DOM, no randomness, no clock.
//
// Each side sees what its living units and its cities see right now
// (visible), and remembers every hex it has ever seen (seen). Terrain on a
// seen hex stays known; enemy units and cities show only while visible. Roads,
// farms and mines are remembered as they were when last seen (rememberWorks):
// what a rival builds in the fog shows only once someone looks again.
// fogView builds the state a side's AI is allowed to read, in the same shape
// ai-opponent.js expects from the full game state.
//
// M8: raiders show only while in sight; raider camps are remembered where
// the side last saw them (rememberCamps), like roads and farms. So are the places
// of lugares.js, open or dealt with (rememberPlaces), and a tower a side lit
// goes on seeing for it.

import { hexesInRadius, key } from './hex.js';
import { decodeWork, towersOf, workCode } from './terrain-work.js';

export const BASE_SIGHT = 3;
export const CITY_SIGHT = 3;

// Sight radius of one unit: 3, plus 1 for a car or tank, plus 1 standing
// on a hill.
export function sightRadius(unit, mapByKey) {
  let sight = BASE_SIGHT;
  if (unit.unitType === 'car' || unit.unitType === 'tank') sight += 1;
  if (mapByKey?.[key(unit.q, unit.r)]?.terrain === 'hill') sight += 1;
  return sight;
}

// The hexes of a map around each hex, by radius: a turn asks for the same few
// circles thousands of times.
const circles = new WeakMap(); // mapByKey -> { 'q,r,radius': [hex keys] }

function circleOf(mapByKey, q, r, radius) {
  let known = circles.get(mapByKey);
  if (!known) circles.set(mapByKey, known = new Map());
  const id = `${q},${r},${radius}`;
  let circle = known.get(id);
  if (!circle) {
    circle = hexesInRadius(q, r, radius).map(hex => key(hex.q, hex.r)).filter(k => mapByKey[k]);
    known.set(id, circle);
  }
  return circle;
}

function addCircle(out, mapByKey, q, r, radius) {
  for (const k of circleOf(mapByKey, q, r, radius)) out.add(k);
}

// Keys of every map hex that `side` sees this moment. state.sightBonus
// (optional, per side) adds research sight (Lenscraft) to every unit and city.
export function computeVisible(state, side) {
  const out = new Set();
  for (const [q, r, radius] of eyesOf(state, side)) addCircle(out, state.mapByKey || {}, q, r, radius);
  return out;
}

// Everybody of a side who looks, its watchtowers too: [q, r, how far].
function eyesOf(state, side) {
  const bonus = state.sightBonus?.[side] || 0;
  const roster = (side === 'human' ? state.humans : state.bots) || [];
  return [
    ...roster.filter(unit => unit.alive).map(unit => [unit.q, unit.r, sightRadius(unit, state.mapByKey) + bonus]),
    ...(state.cities || []).filter(city => city.owner === side).map(city => [city.q, city.r, CITY_SIGHT + bonus]),
    ...(state.places || []).filter(place => place.watch && place.by === side).map(place => [place.q, place.r, place.watch]),
    ...towersOf(state.mapCells, side).map(({ q, r, sight }) => [q, r, sight + bonus]),
  ];
}

// Keys of every map hex `unit` sees from each hex of `path` (what the moved
// event of rules.js carries): what it walks past, not only what it sees from
// where it stops. It counts as seen, never as in sight.
export function seeAlong(state, side, unit, path) {
  const out = new Set();
  const mapByKey = state.mapByKey || {};
  const bonus = state.sightBonus?.[side] || 0;
  for (const { q, r } of path || []) {
    addCircle(out, mapByKey, q, r, sightRadius({ unitType: unit.unitType, q, r }, mapByKey) + bonus);
  }
  return out;
}

// What a side knows after something changed, from what it knew (`prev`, its
// { visible, seen, works, camps, places }). along: the hexes it saw in passing
// (seeAlong), remembered like the ones in sight.
// walker: { unit, from } when all that happened is that one of its units walked.
export function updateFog(state, side, prev = null, along = null, walker = null) {
  const moved = walker?.unit && along?.size ? walkedSight(state, side, prev.visible, walker) : null;
  const visible = moved || countedSight(state, side);
  const looked = moved ? along : along?.size ? mergeSeen(along, visible) : visible;
  return {
    visible,
    seen: mergeSeen(prev?.seen, looked),
    works: rememberWorks(prev?.works, looked, state.mapByKey),
    camps: rememberCamps(prev?.camps, looked, state.camps),
    places: rememberPlaces(prev?.places, looked, state.places),
  };
}

// How many of a side's units and cities see each hex in sight. When one of them
// walks only its own circle is counted again: with thirty people about, that is
// most of the work of a step.
const watchers = new WeakMap(); // visible -> Map key -> how many

function countedSight(state, side) {
  const counts = new Map();
  const mapByKey = state.mapByKey || {};
  for (const [q, r, radius] of eyesOf(state, side)) {
    for (const k of circleOf(mapByKey, q, r, radius)) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const visible = new Set(counts.keys());
  watchers.set(visible, counts);
  return visible;
}

function walkedSight(state, side, before, { unit, from }) {
  const counts = watchers.get(before);
  if (!counts) return null;
  // The counts go with the new sight: the old one is only looked at from now on.
  watchers.delete(before);
  const bonus = state.sightBonus?.[side] || 0;
  const sees = ({ q, r }) => circleOf(state.mapByKey, q, r, sightRadius({ unitType: unit.unitType, q, r }, state.mapByKey) + bonus);
  const visible = new Set(before);
  for (const k of sees(unit)) {
    counts.set(k, (counts.get(k) || 0) + 1);
    visible.add(k);
  }
  for (const k of sees(from)) {
    const left = counts.get(k) - 1;
    counts.set(k, left);
    if (!(left > 0)) {
      counts.delete(k);
      visible.delete(k);
    }
  }
  watchers.set(visible, counts);
  return visible;
}

// Seen hexes never go back to unknown. With nothing new it is the same set.
export function mergeSeen(seen, visible) {
  let out = seen || new Set();
  for (const k of visible || []) {
    if (out.has(k)) continue;
    if (out === seen) out = new Set(seen);
    out.add(k);
  }
  return out;
}

// { hexKey: workCode } of every improved hex the side has seen, as it stood
// the last time the side saw it. prev is the side's last memory.
export function rememberWorks(prev, visible, mapByKey) {
  let out = prev || {};
  for (const k of visible || []) {
    const code = workCode(mapByKey[k]);
    if ((out[k] || '') === code) continue;
    if (out === prev) out = { ...prev };
    if (code) out[k] = code;
    else delete out[k];
  }
  return out;
}

// { hexKey: { id, q, r } } of every raider camp the side has seen, as it
// stood the last time the side looked at that hex. prev is the last memory.
export function rememberCamps(prev, visible, camps) {
  const out = { ...(prev || {}) };
  const looked = visible instanceof Set ? visible : new Set(visible || []);
  for (const k of Object.keys(out)) if (looked.has(k)) delete out[k];
  for (const camp of camps || []) {
    const k = key(camp.q, camp.r);
    if (!camp.cleared && looked.has(k)) out[k] = { id: camp.id, q: camp.q, r: camp.r };
  }
  return out;
}

// { placeId: 'known' | 'done' } of every place the side has seen, as it stood the
// last time it looked at that hex. With nothing new it is the same object.
export function rememberPlaces(prev, visible, places) {
  let out = prev || {};
  for (const place of places || []) {
    if (!visible.has(key(place.q, place.r))) continue;
    const now = place.state === 'done' ? 'done' : 'known';
    if (out[place.id] === now) continue;
    if (out === prev) out = { ...prev };
    out[place.id] = now;
  }
  return out;
}

// The places a side knows, as it last saw them: one somebody else dealt with in
// the fog looks as it did.
export function placesSeen(state, side, known = state.fog?.[side]?.places) {
  if (!known) return [];
  return (state.places || []).filter(place => known[place.id]).map(place => {
    if (known[place.id] === 'done' || place.state !== 'done') return place;
    return { ...place, state: 'known', choice: null, by: null, turn: null, lit: false, watch: 0, left: 0, back: null, mood: null };
  });
}

// The land a side knows, { mapCells, mapByKey }: each cell as it is while in
// sight, else (only when the memory differs) a copy with the remembered road and
// improvement. An AI asks for it with every decision and it only changes when
// the side sees something else, so the last one of each side is kept.
const lands = new WeakMap(); // seen -> { cells, visible, works, mapCells, mapByKey, stale }

function knownLand(cells, seen, visible, works) {
  let land = lands.get(seen);
  if (land?.cells !== cells || land.visible !== visible || land.works !== works) {
    const fresh = land?.cells === cells && !land.stale.length ? { ...land } : { cells, mapCells: [], mapByKey: null };
    if (!fresh.mapByKey) {
      fresh.mapByKey = {};
      for (const cell of cells) {
        const k = key(cell.q, cell.r);
        if (!seen.has(k)) continue;
        fresh.mapCells.push(cell);
        fresh.mapByKey[k] = cell;
      }
    }
    land = { ...fresh, visible, works, stale: [] };
    let copied = false;
    land.mapCells.forEach((cell, i) => {
      const k = key(cell.q, cell.r);
      if (visible.has(k)) return;
      const code = works?.[k] || '';
      if (workCode(cell) === code) return;
      if (!copied) {
        copied = true;
        land.mapCells = [...land.mapCells];
        land.mapByKey = { ...land.mapByKey };
      }
      const copy = { ...cell };
      land.stale.push([copy, cell, decodeWork(code)]);
      land.mapCells[i] = copy;
      land.mapByKey[k] = copy;
    });
    lands.set(seen, land);
  }
  // What is remembered is the works; who owns the hex is no secret.
  for (const [copy, cell, was] of land.stale) Object.assign(copy, cell, was);
  return land;
}

// 'visible', 'seen' or 'unknown' for one hex.
export function fogStatus(fog, q, r) {
  if (!fog) return 'visible';
  const k = key(q, r);
  if (fog.visible.has(k)) return 'visible';
  return fog.seen.has(k) ? 'seen' : 'unknown';
}

// One character per map cell (v, s or u), in map order: a cheap signature
// renderers compare to know when to redraw the fog.
export function fogSignature(fog, mapCells) {
  if (!fog) return '';
  let out = '';
  for (const cell of mapCells || []) out += fogStatus(fog, cell.q, cell.r)[0];
  return out;
}

const NO_CELLS = [];

// What `side` may know of the board. fog is { visible, seen, works } for
// that side; it is computed from state when omitted. With workers on
// (state.rules) the view also carries the rules and the side's own research.
export function fogView(state, side, fog = null) {
  const visible = fog?.visible || computeVisible(state, side);
  const seen = mergeSeen(fog?.seen, visible);
  const enemy = side === 'human' ? 'bot' : 'human';
  const { mapCells, mapByKey } = knownLand(state.mapCells || NO_CELLS, seen, visible, fog?.works);
  const shows = (owner, q, r) => owner !== enemy || visible.has(key(q, r));
  const humans = (state.humans || []).filter(u => shows(u.kind, u.q, u.r));
  const bots = (state.bots || []).filter(u => shows(u.kind, u.q, u.r));
  const byPos = list => {
    const out = {};
    for (const u of list) if (u.alive) out[key(u.q, u.r)] = u.id;
    return out;
  };
  const cities = (state.cities || []).filter(city => shows(city.owner, city.q, city.r));
  const cityByPos = {};
  for (const city of cities) cityByPos[key(city.q, city.r)] = city.id;
  // M8: raiders in sight; camps in sight or remembered (as last seen).
  const barbarianPart = {};
  if (Array.isArray(state.barbarians)) {
    const barbarians = state.barbarians.filter(u => u.alive && visible.has(key(u.q, u.r)));
    const live = new Map((state.camps || []).filter(camp => !camp.cleared).map(camp => [key(camp.q, camp.r), camp]));
    const camps = [];
    const known = new Set();
    for (const [k, camp] of live) {
      if (visible.has(k)) { camps.push(camp); known.add(k); }
    }
    for (const [k, memory] of Object.entries(fog?.camps || {})) {
      if (known.has(k) || visible.has(k)) continue;
      const camp = live.get(k);
      camps.push(camp && camp.id === memory.id ? camp : { id: memory.id, q: memory.q, r: memory.r, hp: 0, hpMax: 0, remembered: true });
    }
    camps.sort((a, b) => a.id - b.id);
    const campsByPos = {};
    for (const camp of camps) campsByPos[key(camp.q, camp.r)] = camp.id;
    Object.assign(barbarianPart, { barbarians, barbariansByPos: byPos(barbarians), camps, campsByPos });
  }
  return {
    turn: state.turn,
    matchMode: state.matchMode,
    viewer: side,
    ...(state.mode ? { mode: state.mode, world: state.world ?? null } : {}),
    mapCells,
    mapByKey,
    humans,
    bots,
    humansByPos: byPos(humans),
    botsByPos: byPos(bots),
    cities,
    cityByPos,
    ...barbarianPart,
    ...(state.places ? { places: placesSeen(state, side, fog?.places || rememberPlaces(null, visible, state.places)) } : {}),
    ...(state.rules ? { rules: state.rules, research: { [side]: state.research?.[side] } } : {}),
  };
}

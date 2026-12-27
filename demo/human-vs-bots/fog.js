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
// the side last saw them (rememberCamps), like roads and farms.

import { hexesInRadius, key } from './hex.js';
import { decodeWork, workCode } from './terrain-work.js';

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

// The hexes around 0,0 by radius: a walk asks for the same few circles
// thousands of times.
const circles = new Map();

function addCircle(out, mapByKey, q, r, radius) {
  if (!circles.has(radius)) circles.set(radius, hexesInRadius(0, 0, radius));
  for (const hex of circles.get(radius)) {
    const k = key(q + hex.q, r + hex.r);
    if (mapByKey[k]) out.add(k);
  }
}

// Keys of every map hex that `side` sees this moment. state.sightBonus
// (optional, per side) adds research sight (Lenscraft) to every unit and city.
export function computeVisible(state, side) {
  const out = new Set();
  const mapByKey = state.mapByKey || {};
  const bonus = state.sightBonus?.[side] || 0;
  const roster = side === 'human' ? state.humans : state.bots;
  for (const unit of roster || []) {
    if (unit.alive) addCircle(out, mapByKey, unit.q, unit.r, sightRadius(unit, mapByKey) + bonus);
  }
  for (const city of state.cities || []) {
    if (city.owner === side) addCircle(out, mapByKey, city.q, city.r, CITY_SIGHT + bonus);
  }
  return out;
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
// { visible, seen, works, camps }). along: the hexes it saw in passing
// (seeAlong), remembered like the ones in sight.
export function updateFog(state, side, prev = null, along = null) {
  const visible = computeVisible(state, side);
  const looked = along?.size ? mergeSeen(along, visible) : visible;
  return {
    visible,
    seen: mergeSeen(prev?.seen, looked),
    works: rememberWorks(prev?.works, looked, state.mapByKey),
    camps: rememberCamps(prev?.camps, looked, state.camps),
  };
}

// Seen hexes never go back to unknown.
export function mergeSeen(seen, visible) {
  const out = new Set(seen || []);
  for (const k of visible || []) out.add(k);
  return out;
}

// { hexKey: workCode } of every improved hex the side has seen, as it stood
// the last time the side saw it. prev is the side's last memory.
export function rememberWorks(prev, visible, mapByKey) {
  const out = { ...(prev || {}) };
  for (const k of visible || []) {
    const code = workCode(mapByKey[k]);
    if (code) out[k] = code;
    else delete out[k];
  }
  return out;
}

// { hexKey: { id, q, r } } of every raider camp the side has seen, as it
// stood the last time the side looked at that hex. prev is the last memory.
export function rememberCamps(prev, visible, camps) {
  const out = { ...(prev || {}) };
  const byKey = new Map();
  for (const camp of camps || []) if (!camp.cleared) byKey.set(key(camp.q, camp.r), camp);
  for (const k of visible || []) {
    const camp = byKey.get(k);
    if (camp) out[k] = { id: camp.id, q: camp.q, r: camp.r };
    else delete out[k];
  }
  return out;
}

// The cell as the side knows it: the cell itself while in sight, else (only
// when the memory differs) a copy with the remembered road and improvement.
function knownCell(cell, k, visible, works) {
  if (visible.has(k)) return cell;
  const code = works?.[k] || '';
  return workCode(cell) === code ? cell : { ...cell, ...decodeWork(code) };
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

// What `side` may know of the board. fog is { visible, seen, works } for
// that side; it is computed from state when omitted. With workers on
// (state.rules) the view also carries the rules and the side's own research.
export function fogView(state, side, fog = null) {
  const visible = fog?.visible || computeVisible(state, side);
  const seen = mergeSeen(fog?.seen, visible);
  const enemy = side === 'human' ? 'bot' : 'human';
  const mapCells = (state.mapCells || [])
    .filter(cell => seen.has(key(cell.q, cell.r)))
    .map(cell => knownCell(cell, key(cell.q, cell.r), visible, fog?.works));
  const mapByKey = {};
  for (const cell of mapCells) mapByKey[key(cell.q, cell.r)] = cell;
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
    ...(state.rules ? { rules: state.rules, research: { [side]: state.research?.[side] } } : {}),
  };
}

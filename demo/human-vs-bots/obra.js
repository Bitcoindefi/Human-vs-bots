/**
 * What the player does to the land by hand: the road or the fence drawn on the
 * board, which a Worker follows turn after turn; signs and little flags with the
 * player's own words; and the names of cities and people. Pure: no DOM, no clock,
 * no randomness.
 *
 *   planRoad(view, unit, to, work)   what a drawn line means: which hexes are
 *                                    still to be built and how many turns it takes
 *   nextWork(view, unit, order)      the next step of a Worker on a drawn line
 *   applyCraft(state, action, side)  signs, flags and names (ciclo.applyOrder)
 *
 * A drawn line is a promise of the page, like a trip (rumbo.js): game.js turns it
 * into plain moves and improvements, so the rules never hear of it. Signs, flags
 * and names are orders of the match, and go into its book (libro.js):
 *   { type: 'sign', unitId, text }   a Worker puts a sign up where it stands
 *   { type: 'flag', q, r, text }     the player plants a flag, with words or not
 *   { type: 'unmark', q, r }         either of them comes down
 *   { type: 'rename', id, name }     a city or somebody; '' is the old name back
 * They live in state.signs, [{ q, r, text, side, flag? }], city.name and unit.name.
 * What the player writes is only ever text: it is cleaned and cut here, and the
 * page writes it with textContent.
 */

import { improvementBlocker, IMPROVEMENTS, isBridge, isWorking } from './terrain-work.js';
import { cityAt, matesAt, mpMaxOf, movesLeftOf, stepCost } from './rules.js';
import { alarm, nextStep, routes, trace } from './rumbo.js';
import { HEX_DIRS, hexDistance, hexToPixelRaw, key } from './hex.js';

// ---- Words of the player ----------------------------------------------------------

/** The longest name, and the longest thing a sign says, in letters. */
export const NAME_MAX = 16;
export const SIGN_MAX = 32;
/** How many signs and flags a side can have up. */
export const MARKS_MAX = 40;

// Controls, marks that turn the text around, joiners and private signs: nothing
// that is not seen, and nothing that hides what comes after it.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu;

/** A text as it goes on a sign: one line, nothing that cannot be seen, and no longer than max. */
export function cleanText(text, max = SIGN_MAX) {
  const line = String(text ?? '').normalize('NFC').replace(/\s+/gu, ' ').replace(UNSEEN, '').trim();
  return [...line].slice(0, max).join('').trim();
}

/**
 * The same text in the letters an order of the book may have: small letters and
 * figures as they are, the rest as _ and two hexadecimal figures per byte.
 */
export function spell(text) {
  let out = '';
  for (const byte of new TextEncoder().encode(String(text))) {
    const letter = String.fromCharCode(byte);
    out += /[a-z0-9]/.test(letter) ? letter : `_${byte.toString(16).padStart(2, '0')}`;
  }
  return out;
}

/** What spell() wrote, or null when it is no such thing. */
export function unspell(word) {
  if (!/^(?:[a-z0-9]|_[0-9a-f]{2})*$/.test(word)) return null;
  const bytes = [];
  for (let i = 0; i < word.length; i += 1) {
    if (word[i] !== '_') bytes.push(word.charCodeAt(i));
    else {
      bytes.push(parseInt(word.slice(i + 1, i + 3), 16));
      i += 2;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

// ---- Signs, flags and names ----------------------------------------------------------

export const CRAFTS = Object.freeze(['sign', 'flag', 'unmark', 'rename']);

/** The sign or the flag of a side on a hex, or null. */
export function markAt(state, q, r, side = 'human') {
  return (state.signs || []).find(mark => mark.q === q && mark.r === r && mark.side === side) || null;
}

const seenBy = (state, side, q, r) => !state.fog?.[side] || state.fog[side].seen.has(key(q, r));
const unitsOf = (state, side) => (side === 'human' ? state.humans : state.bots) || [];

/** Why a Worker cannot put a sign up where it stands, or null. */
export function signBlocker(state, unit, side = unit?.kind) {
  if (!unit?.alive || unit.kind !== side) return 'no-unit';
  if (unit.unitType !== 'worker') return 'not-a-worker';
  if (cityAt(state, unit.q, unit.r)) return 'city-tile';
  if (!markAt(state, unit.q, unit.r, side) && marksOf(state, side).length >= MARKS_MAX) return 'too-many';
  return null;
}

const marksOf = (state, side) => (state.signs || []).filter(mark => mark.side === side);

function putUp(state, mark) {
  state.signs = [...(state.signs || []).filter(old => old.q !== mark.q || old.r !== mark.r || old.side !== mark.side), mark];
}

/** Applies one of CRAFTS for a side: { ok, reason?, events }, as rules.applyAction. */
export function applyCraft(state, action, side) {
  const no = reason => ({ ok: false, reason, events: [] });
  const said = action.type === 'rename' ? action.name : action.text ?? '';
  // Whoever writes a file by hand gets no more than whoever plays.
  if (action.type !== 'unmark' && said !== cleanText(said, action.type === 'rename' ? NAME_MAX : SIGN_MAX)) return no('bad-text');
  if (action.type === 'rename') return rename(state, action, side);
  if (action.type === 'sign') {
    const unit = unitsOf(state, side).find(candidate => candidate.id === action.unitId);
    const reason = signBlocker(state, unit, side) || (unit.acted || movesLeftOf(unit) <= 0 ? 'already-acted' : !said ? 'bad-text' : null);
    if (reason) return no(reason);
    const { q, r } = unit;
    putUp(state, { q, r, text: said, side });
    // It leaves whatever it was doing, and that is its day.
    unit.task = null;
    unit.movesLeft = 0;
    unit.acted = true;
    return { ok: true, events: [{ type: 'signed', unitId: unit.id, side, q, r, text: said }] };
  }
  const { q, r } = action;
  const there = markAt(state, q, r, side);
  if (action.type === 'unmark') {
    if (!there) return no('no-mark');
    state.signs = state.signs.filter(mark => mark !== there);
    return { ok: true, events: [{ type: 'unmarked', side, q, r, text: there.text }] };
  }
  if (!state.mapByKey?.[key(q, r)] || !seenBy(state, side, q, r)) return no('unseen');
  if (!there && marksOf(state, side).length >= MARKS_MAX) return no('too-many');
  putUp(state, { q, r, text: said, side, ...(there && !there.flag ? {} : { flag: true }) });
  return { ok: true, events: [{ type: 'flagged', side, q, r, text: said }] };
}

/** Why a side cannot call this city or unit that way, or null. */
export function nameBlocker(state, id, name, side = 'human') {
  const city = (state.cities || []).find(one => one.id === id && one.owner === side);
  const unit = city ? null : unitsOf(state, side).find(one => one.id === id && one.alive);
  if (!city && !unit) return 'no-one';
  // Two cities called the same and nobody knows which one the news is about.
  const goes = city && (name || city.born);
  if (goes && (state.cities || []).some(one => one !== city && (one.name === goes || one.born === goes))) return 'taken';
  return null;
}

function rename(state, { id, name }, side) {
  const reason = nameBlocker(state, id, name, side);
  if (reason) return { ok: false, reason, events: [] };
  const city = (state.cities || []).find(one => one.id === id);
  if (city) {
    const was = city.name;
    // The one it was founded with, to go back to.
    city.born ??= city.name;
    city.name = name || city.born;
    return { ok: true, events: [{ type: 'renamed', side, cityId: id, was, name: city.name }] };
  }
  const unit = unitsOf(state, side).find(one => one.id === id);
  const was = unit.name || '';
  if (name) unit.name = name;
  else delete unit.name;
  return { ok: true, events: [{ type: 'renamed', side, unitId: id, was, name }] };
}

/** What the player calls a place: the nearest sign or flag with words within `far` hexes, { text, dist } or null. */
export function placeName(state, q, r, { side = 'human', far = 3 } = {}) {
  let best = null;
  for (const mark of marksOf(state, side)) {
    const dist = hexDistance(mark.q, mark.r, q, r);
    if (mark.text && dist <= far && (!best || dist < best.dist)) best = { text: mark.text, dist };
  }
  return best;
}

// ---- Drawing a line --------------------------------------------------------------------

/** What can be drawn: a hex after another. */
export const DRAWN = Object.freeze(['road', 'fence']);
export const LINE_MAX = 48;

const cityOn = (view, q, r) => (view.cities || []).some(city => city.q === q && city.r === r);

/** Whether this work is still missing from a hex and may be done there. */
export function missing(view, { q, r }, work, side = 'human') {
  return improvementBlocker(view.mapByKey?.[key(q, r)], work, { side, researched: view.research?.[side]?.researched, cityHere: cityOn(view, q, r) }) === null;
}

// A line goes over what is already done, through cities and across bridges, never
// over water, land nobody has seen or a rival's.
function open(view, q, r, work, side) {
  const cell = view.mapByKey?.[key(q, r)];
  if (!cell || (cell.terrain === 'water' && !isBridge(cell))) return false;
  return (cell.owner !== 'human' && cell.owner !== 'bot') || cell.owner === side || !!cell[IMPROVEMENTS[work].field] || cityOn(view, q, r);
}

/**
 * The hexes from one to another, both included, along which this work is the
 * least: what is built already is free, and among equals the straightest. null
 * when there is no way.
 */
export function lineBetween(view, from, to, { work = 'road', side = 'human', shun = [] } = {}) {
  if (!open(view, to.q, to.r, work, side)) return null;
  const shut = new Set(shun.map(hex => key(hex.q, hex.r)));
  const a = hexToPixelRaw(from.q, from.r, 1);
  const b = hexToPixelRaw(to.q, to.r, 1);
  const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const drift = (q, r) => {
    const p = hexToPixelRaw(q, r, 1);
    return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / long;
  };
  const goal = key(to.q, to.r);
  const best = new Map([[key(from.q, from.r), { q: from.q, r: from.r, cost: 0, prev: null }]]);
  const frontier = [best.get(key(from.q, from.r))];
  while (frontier.length) {
    let pick = 0;
    for (let i = 1; i < frontier.length; i += 1) if (frontier[i].cost < frontier[pick].cost) pick = i;
    const at = frontier.splice(pick, 1)[0];
    const k = key(at.q, at.r);
    if (at.cost > best.get(k).cost) continue;
    if (k === goal) break;
    for (const [dq, dr] of HEX_DIRS) {
      const q = at.q + dq;
      const r = at.r + dr;
      const next = key(q, r);
      if (!open(view, q, r, work, side) || (shut.has(next) && next !== goal)) continue;
      const cost = at.cost + (missing(view, { q, r }, work, side) ? 1 : 0.35) + drift(q, r) * 0.02;
      if (best.has(next) && best.get(next).cost <= cost) continue;
      const hex = { q, r, cost, prev: k };
      best.set(next, hex);
      frontier.push(hex);
    }
  }
  if (!best.has(goal)) return null;
  const out = [];
  for (let hex = best.get(goal); hex; hex = hex.prev && best.get(hex.prev)) out.push({ q: hex.q, r: hex.r });
  return out.reverse();
}

/**
 * The line after the hand goes over a hex, or the same one when it cannot go
 * there. Going back over the last bit rubs it out; crossing an older one does not,
 * or a fence around a city would be gone as it closes. tap: the hex was tapped and
 * not drawn over: whatever comes after it is rubbed out.
 */
export function drawTo(view, line, hex, { work = 'road', side = 'human', tap = false } = {}) {
  if (!line.length) return open(view, hex.q, hex.r, work, side) ? [{ q: hex.q, r: hex.r }] : line;
  const at = line.findIndex(one => one.q === hex.q && one.r === hex.r);
  const last = line.length - 1;
  if (at >= 0) return at < last && (tap || at >= last - 2) ? line.slice(0, at + 1) : line;
  const end = line[last];
  if (hexDistance(end.q, end.r, hex.q, hex.r) === 1) {
    return open(view, hex.q, hex.r, work, side) && line.length < LINE_MAX ? [...line, { q: hex.q, r: hex.r }] : line;
  }
  // The hand went too fast, or the tap is far away: the rest is filled in.
  const way = lineBetween(view, end, hex, { work, side, shun: line }) || lineBetween(view, end, hex, { work, side });
  if (!way) return line;
  const seen = new Set(line.map(one => key(one.q, one.r)));
  const rest = way.slice(1).filter(one => !seen.has(key(one.q, one.r)));
  const next = [...line, ...rest].slice(0, LINE_MAX);
  return next.every((one, i) => !i || hexDistance(one.q, one.r, next[i - 1].q, next[i - 1].r) === 1) ? next : line;
}

// ---- What it takes ------------------------------------------------------------------------

/**
 * What a Worker has to do for a line: to is a hex (the line goes there from where
 * it stands) or the hexes drawn. Returns null when nothing can be done, or
 *   { work, line, todo, turns, path }
 * todo: the hexes still to be built, in order; turns: the ones it takes from now,
 * this one included; path: the way on foot to the first of them and then the rest
 * of the line, for the board.
 */
export function planRoad(view, unit, to, work = 'road') {
  const side = unit.kind;
  const line = Array.isArray(to) ? to : lineBetween(view, unit, to, { work, side });
  if (!line?.length) return null;
  const under = line.findIndex(hex => hex.q === unit.q && hex.r === unit.r);
  // The one it is on now, and how much of it is left.
  const busy = isWorking(unit) && unit.task.improvement === work && under >= 0 && missing(view, line[under], work, side);
  const first = busy ? under : line.findIndex(hex => missing(view, hex, work, side));
  if (first < 0) return null;
  const start = line[first];
  const tree = routes(view, unit);
  const on = start.q === unit.q && start.r === unit.r;
  const way = on ? { path: [{ q: unit.q, r: unit.r }] } : trace(view, unit, start, { tree });
  if (!way) return null;
  const full = Math.max(1, mpMaxOf(unit));
  // Somebody stands there now: it will be a step further.
  const clock = on ? tree.first : tree.clocks.get(key(start.q, start.r)) ?? tree.clocks.get(key(way.path.at(-1).q, way.path.at(-1).r)) + full;
  let turn = Math.max(1, Math.ceil(clock / full));
  let left = turn * full - clock;
  const todo = [];
  const built = new Set();
  const cellOf = hex => {
    const cell = view.mapByKey[key(hex.q, hex.r)];
    return work === 'road' && built.has(cell) ? { ...cell, road: true } : cell;
  };
  // The turn in which the last one is done.
  let done = 0;
  for (let i = first; i < line.length; i += 1) {
    if (i > first) {
      const step = stepCost(cellOf(line[i - 1]), cellOf(line[i]));
      if (step > left && left < full) { turn += 1; left = full; }
      left = Math.max(0, left - step);
    }
    if (!missing(view, line[i], work, side)) continue;
    if (busy && i === first) turn = 1 + unit.task.turnsLeft;
    else {
      if (left <= 0) { turn += 1; left = full; }
      turn += IMPROVEMENTS[work].turns;
    }
    todo.push(line[i]);
    built.add(view.mapByKey[key(line[i].q, line[i].r)]);
    left = full;
    done = turn - 1;
  }
  const from = way.path.at(-1);
  const path = [...way.path, ...line.slice(from.q === start.q && from.r === start.r ? first + 1 : first)];
  return { work, line, todo, turns: done, path };
}

/** How far along a line is: { done, total } hexes that have what it asks for. */
export function progressOf(view, { line, work }) {
  const field = IMPROVEMENTS[work].field;
  const has = hex => {
    const cell = view.mapByKey?.[key(hex.q, hex.r)];
    return cityOn(view, hex.q, hex.r) || (field === 'road' ? !!cell?.road : cell?.improvement === work);
  };
  return { done: line.filter(has).length, total: line.length };
}

/**
 * The next step of a Worker on a drawn line, as rumbo.nextStep: { action },
 * { wait } while it is at it, { wait, taken } when all that is left has somebody of
 * its own on it, or { stop }: 'done' when nothing is left to build, or why it
 * stopped on the way. order: a rumbo order with { work, line }.
 */
export function nextWork(view, unit, order) {
  const side = unit.kind;
  const { work, line } = order;
  const here = line.some(hex => hex.q === unit.q && hex.r === unit.r);
  if (isWorking(unit) && unit.task.improvement === work && here) return { wait: true };
  const todo = line.filter(hex => missing(view, hex, work, side));
  if (!todo.length) return { stop: 'done' };
  const taken = hex => (hex.q !== unit.q || hex.r !== unit.r) && matesAt(view, side, hex.q, hex.r);
  const next = todo.find(hex => !taken(hex));
  if (!next) return { wait: true, taken: todo[0] };
  const trip = { ...order, goal: next, path: null, left: null };
  if (next.q !== unit.q || next.r !== unit.r) return nextStep(view, unit, trip);
  // Somebody new in sight stops it before it starts on another hex.
  return alarm(view, unit, trip) || (movesLeftOf(unit) > 0 ? { action: { type: 'improve', unitId: unit.id, improvement: work } } : { wait: true });
}

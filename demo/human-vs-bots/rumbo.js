/**
 * Standing orders: where a unit is headed and how it gets there, turn by turn.
 * Pure: no DOM, no drawing, no clock. game.js keeps the orders and applies the
 * steps; everything here reads a side's fogView, so an order never knows more
 * than the player who gave it.
 *
 * An order is { kind: 'go' | 'explore', goal: { q, r }, hp, foes, left, path }:
 * what newOrder writes and look keeps up to date. left and path are what the
 * last step said was still ahead.
 *
 * Why not rules.cheapestPath: it finds the cheapest way, and the cheapest way
 * is not always the soonest. A unit with 3 thirds left cannot enter a wood
 * that costs 6, so the thirds are lost and the turn count changes. The routes
 * here count turns the way rules.applyAction spends them.
 */

import { cityAt, isOccupied, matesAt, mpMaxOf, movesLeftOf, stepCost, unitAt } from './rules.js';
import { foundCityBlocker } from './empire.js';
import { placeAt } from './lugares.js';
import { atPeace } from './mundo.js';
import { HEX_DIRS, hexDistance, hexToPixelRaw, key } from './hex.js';
import { cellYield, isBridge } from './terrain-work.js';
import { sightRadius } from './fog.js';

/** Under this share of its HP a unit that was hit stops for good. */
export const WEAK = 0.35;
/** A foe that comes into view this close stops the walk. */
export const WATCH = 5;
/** Raiders walk two hexes a turn: further than this they are no danger yet. */
export const WATCH_RAIDER = 3;
/** Whoever was sent at a rival city or at a foe expects company on the way: only the ones about to be touched stop it. */
export const WATCH_WAR = 2;
/** Somebody out of sight for longer than this is news again; a city or a camp never is. */
const FORGET_TURNS = 2;
const STAYS = new Set(['city', 'camp']);
/** A way around that costs this many turns more than expected is no way. */
const DETOUR_TURNS = 2;

// ---- Routes ------------------------------------------------------------------
// Time is counted in one number, the clock: whole turns times the moves of a
// full turn, plus the thirds already spent in the current one. It starts at
// what the unit has spent today, so the hexes with a clock up to one full turn
// are the ones it reaches today.

const roomAt = (clock, full) => full - (clock % full);

function clockAfter(clock, step, full) {
  const room = roomAt(clock, full);
  // Same rule as rules.reachable: what does not fit waits for the next turn,
  // and a unit with all its moves can always take one step.
  return step <= room ? clock + step : clock + (room === full ? 0 : room) + Math.min(step, full);
}

// A unit walks past its own people and never stops on top of them: a hex with
// one of them is crossed within a turn, with moves to spare to get off it. From
// a hex where it can rest that is now, or first thing in the next turn; from
// another crossing, now or never.
function clocksOnto(clock, step, full, { crossing, resting }) {
  const room = roomAt(clock, full);
  if (!crossing) return resting ? [clockAfter(clock, step, full)] : step <= room ? [clock + step] : [];
  const out = step < room ? [clock + step] : [];
  if (resting && room < full && step < full) out.push(clock + room + step);
  return out;
}

const turnsOf = (clock, full) => Math.max(1, Math.ceil(clock / full));

/**
 * Every hex the unit can walk to over the land its side knows, and when.
 * Hold on to it to trace several goals from the same spot. clocks: the hexes it
 * can stop on; across: the ones it only walks through, with a clock per turn.
 */
export function routes(view, unit) {
  const full = Math.max(1, mpMaxOf(unit));
  const start = key(unit.q, unit.r);
  const first = full - Math.min(full, movesLeftOf(unit));
  const clocks = new Map([[start, first]]);
  const across = new Map();
  // Clocks are small whole numbers: one list per clock is the whole queue.
  const queue = [];
  const push = (clock, hex) => (queue[clock] ||= []).push(hex);
  push(first, { q: unit.q, r: unit.r });
  for (let clock = first; clock < queue.length; clock++) {
    for (const { q: hq, r: hr } of queue[clock] || []) {
      const from = key(hq, hr);
      const resting = clocks.has(from);
      if (resting ? clocks.get(from) !== clock : !across.get(from).includes(clock)) continue;
      const here = view.mapByKey?.[from];
      for (const [dq, dr] of HEX_DIRS) {
        const q = hq + dq;
        const r = hr + dr;
        const k = key(q, r);
        const cell = view.mapByKey?.[k];
        if (!cell || k === start) continue;
        const step = stepCost(here, cell);
        if (!Number.isFinite(step)) continue;
        const crossing = matesAt(view, unit.kind, q, r);
        if (!crossing && closed(view, unit, q, r)) continue;
        for (const next of clocksOnto(clock, step, full, { crossing, resting })) {
          if (!crossing) {
            if (clocks.has(k) && clocks.get(k) <= next) continue;
            clocks.set(k, next);
          } else {
            // The soonest of each turn is the only one that counts.
            const known = across.get(k) || [];
            const turn = turnsOf(next, full);
            if (known.some(other => turnsOf(other, full) === turn && other <= next)) continue;
            across.set(k, [...known.filter(other => turnsOf(other, full) !== turn), next]);
          }
          push(next, { q, r });
        }
      }
    }
  }
  return { q: unit.q, r: unit.r, full, first, clocks, across };
}

// Hexes nobody stops on: somebody stands there, it is a bridge that has fallen,
// or it is a rival city, which is besieged from the next hex and never walked
// through.
function closed(view, unit, q, r) {
  if (isOccupied(view, q, r)) return true;
  const cell = view.mapByKey?.[key(q, r)];
  if (cell?.terrain === 'water' && !isBridge(cell)) return true;
  const city = cityAt(view, q, r);
  return !!city && city.owner !== unit.kind;
}

// The way back from a hex to the unit, as [{ q, r, clock }]. Hex grids are full
// of ties: the steps of `keep` win (the route the player was shown is the one
// that is walked), then the ones closest to the straight line, so it never
// zigzags for nothing.
function wayTo(view, tree, goal, keep) {
  const from = hexToPixelRaw(tree.q, tree.r, 1);
  const to = hexToPixelRaw(goal.q, goal.r, 1);
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const before = new Map((keep || []).slice(1).map((hex, i) => [key(hex.q, hex.r), key(keep[i].q, keep[i].r)]));
  const drift = (q, r, next) => {
    if (before.get(next) === key(q, r)) return -1;
    const p = hexToPixelRaw(q, r, 1);
    return Math.abs((p.x - from.x) * (to.y - from.y) - (p.y - from.y) * (to.x - from.x)) / len;
  };
  const start = key(tree.q, tree.r);
  const out = [{ q: goal.q, r: goal.r, clock: tree.clocks.get(key(goal.q, goal.r)) }];
  for (let at = out[0]; key(at.q, at.r) !== start; at = out[out.length - 1]) {
    const cell = view.mapByKey[key(at.q, at.r)];
    const crossing = tree.across.has(key(at.q, at.r));
    let pick = null;
    let best = Infinity;
    for (const [dq, dr] of HEX_DIRS) {
      const q = at.q + dq;
      const r = at.r + dr;
      const k = key(q, r);
      const resting = tree.clocks.has(k);
      for (const was of resting ? [tree.clocks.get(k)] : tree.across.get(k) || []) {
        if (was >= at.clock) continue;
        if (!clocksOnto(was, stepCost(view.mapByKey[k], cell), tree.full, { crossing, resting }).includes(at.clock)) continue;
        const off = drift(q, r, key(at.q, at.r));
        if (off < best - 1e-9) { best = off; pick = { q, r, clock: was }; }
      }
    }
    if (!pick) return null;
    out.push(pick);
  }
  return out.reverse();
}

/** Whether a goal is reached from the hex next to it: somebody is on it, or it is a rival city. */
export function besideOnly(view, unit, goal) {
  return !(goal.q === unit.q && goal.r === unit.r) && closed(view, unit, goal.q, goal.r);
}

/**
 * The route to a hex and how long it takes, or null when there is no way.
 * path[0] is where the unit stands and path[1] to path[today] are walked this
 * turn; `turns` counts this one (0 when the unit is already there). A goal
 * with somebody on it, a rival city or a fallen bridge is reached from the hex
 * next to it.
 * keep: a route to stay on wherever it is still one of the soonest.
 */
export function trace(view, unit, goal, { tree = routes(view, unit), keep = null } = {}) {
  const cell = view.mapByKey?.[key(goal.q, goal.r)];
  // Nobody goes into the water, but a fallen bridge is seen to from the shore.
  if (!cell || (cell.terrain === 'water' && !isBridge(cell) && !placeAt(view, goal.q, goal.r))) return null;
  let end = goal;
  if (besideOnly(view, unit, goal)) {
    end = null;
    let best = Infinity;
    let bestFar = Infinity;
    for (const [dq, dr] of HEX_DIRS) {
      const hex = { q: goal.q + dq, r: goal.r + dr };
      const clock = tree.clocks.get(key(hex.q, hex.r));
      if (clock === undefined) continue;
      const far = hexDistance(hex.q, hex.r, unit.q, unit.r);
      if (clock < best || (clock === best && far < bestFar)) { best = clock; bestFar = far; end = hex; }
    }
  }
  const clock = end ? tree.clocks.get(key(end.q, end.r)) : undefined;
  if (clock === undefined) return null;
  if (end.q === unit.q && end.r === unit.r) return { path: [{ q: unit.q, r: unit.r }], today: 0, turns: 0 };
  const way = wayTo(view, tree, end, keep);
  if (!way) return null;
  let today = 0;
  while (today + 1 < way.length && way[today + 1].clock <= tree.full) today += 1;
  return { path: way.map(({ q, r }) => ({ q, r })), today, turns: turnsOf(clock, tree.full) };
}

/**
 * When there is no way to a goal, the first of the unit's own people who shuts
 * it, or null: with them out of the way there would be one. Everybody walks past
 * their own, so whoever only stands by the road shuts nothing; when it takes
 * moving more than one, it is the one closest to the goal.
 */
export function ownInTheWay(view, unit, goal) {
  const mine = unit.kind === 'human' ? 'humansByPos' : 'botsByPos';
  const open = { ...view, [mine]: {} };
  const way = trace(open, unit, goal);
  if (!way) return null;
  const mates = way.path.slice(1).map(hex => unitAt(view, hex.q, hex.r, unit.kind)).filter(mate => mate && mate.id !== unit.id);
  return mates.find(mate => {
    const without = { ...view[mine] };
    delete without[key(mate.q, mate.r)];
    return trace({ ...view, [mine]: without }, unit, goal);
  }) || mates.at(-1) || null;
}

/**
 * The turns a route still has to be walked, for the player: a turn in which the
 * unit can walk no more does not count, so the number goes down once today's
 * part is done.
 */
export function turnsToWalk(route) {
  return route.today || !route.turns ? route.turns : route.turns - 1;
}

// ---- Orders ------------------------------------------------------------------

// Everything of the others a side sees now or remembers: rival units and
// cities, raiders and their camps. The people of a neighbour at peace (a world,
// mundo.js) stop nobody: only its cities are news, once.
function foesIn(view, side) {
  const out = [];
  const rivals = side === 'human' ? (atPeace(view, 'bot') ? [] : view.bots) : view.humans;
  for (const unit of rivals || []) if (unit.alive) out.push({ key: `unit:${unit.id}`, kind: 'unit', id: unit.id, unitType: unit.unitType, q: unit.q, r: unit.r });
  for (const unit of view.barbarians || []) if (unit.alive !== false) out.push({ key: `raider:${unit.id}`, kind: 'raider', id: unit.id, q: unit.q, r: unit.r });
  for (const camp of view.camps || []) if (!camp.cleared) out.push({ key: `camp:${camp.id}`, kind: 'camp', id: camp.id, q: camp.q, r: camp.r });
  for (const city of view.cities || []) if (city.owner !== side) out.push({ key: `city:${city.id}`, kind: 'city', id: city.id, name: city.name, q: city.q, r: city.r });
  return out;
}

/**
 * A new order. Whoever is in view now is known: the player saw them and went
 * on. met: keys ('city:3') of the places the side came upon before.
 */
export function newOrder(view, unit, { kind = 'go', goal = null, met = [] } = {}) {
  const turn = view.turn ?? 0;
  return {
    kind,
    goal,
    hp: unit.hp,
    foes: Object.fromEntries([...[...met].map(id => [id, Infinity]), ...foesIn(view, unit.kind).map(foe => [foe.key, STAYS.has(foe.kind) ? Infinity : turn])]),
    left: null,
    path: null,
  };
}

/**
 * The order after a look around: who is still there, the HP the unit has now
 * and what is still ahead (the way nextStep gave). Call it once nextStep has
 * said the unit may go on.
 */
export function look(view, unit, order, way = null) {
  const turn = view.turn ?? 0;
  const seen = new Set(foesIn(view, unit.kind).map(foe => foe.key));
  const foes = {};
  for (const [id, last] of Object.entries(order.foes || {})) {
    if (seen.has(id)) foes[id] = Math.max(last, turn);
    else if (turn - last <= FORGET_TURNS) foes[id] = last;
  }
  return { ...order, hp: unit.hp, foes, ...(way ? { left: way.turns, path: way.path } : {}) };
}

/** Why the unit should stop before its next step, or null: { stop, foe? }. */
export function alarm(view, unit, order) {
  if (Number.isFinite(order.hp) && unit.hp < order.hp) {
    return { stop: unit.hp / (unit.hpMax || unit.hp || 1) < WEAK ? 'weak' : 'hurt' };
  }
  let near = null;
  let dist = Infinity;
  const foes = foesIn(view, unit.kind);
  const war = !!order.goal && foes.some(foe => foe.q === order.goal.q && foe.r === order.goal.r);
  for (const foe of foes) {
    if (order.foes && foe.key in order.foes) continue;
    // What it was sent to is no surprise.
    if (STAYS.has(foe.kind) && foe.q === order.goal?.q && foe.r === order.goal?.r) continue;
    const d = hexDistance(foe.q, foe.r, unit.q, unit.r);
    const watch = war ? WATCH_WAR : foe.kind === 'raider' ? WATCH_RAIDER : WATCH;
    if (d <= watch && d < dist) { near = foe; dist = d; }
  }
  return near ? { stop: 'enemy', foe: near } : null;
}

/** The keys of the rival cities in this view: what a side has met for good. */
export function citiesIn(view, side) {
  return foesIn(view, side).filter(foe => foe.kind === 'city').map(foe => foe.key);
}

/** Whether the order is done: the unit is there, or next to a goal nobody can enter. */
export function arrived(view, unit, order) {
  const { goal } = order;
  if (!goal) return true;
  if (goal.q === unit.q && goal.r === unit.r) return true;
  return hexDistance(goal.q, goal.r, unit.q, unit.r) === 1 && besideOnly(view, unit, goal);
}

/**
 * The next step of an order: { action, way } to apply now (one hex, or more
 * when it walks past its own people: the event says which), { wait, way } when
 * the unit has no moves left for it today, or { stop } with the reason
 * ('arrived', 'enemy', 'hurt', 'weak', 'blocked') and the foe that caused it.
 * way: the trace of what is still ahead.
 */
export function nextStep(view, unit, order) {
  if (arrived(view, unit, order)) return { stop: 'arrived' };
  const why = alarm(view, unit, order);
  if (why) return why;
  const way = trace(view, unit, order.goal, { keep: order.path });
  if (!way || (order.left != null && way.turns > order.left + DETOUR_TURNS)) return { stop: 'blocked' };
  if (!way.today) return { wait: true, way };
  // Past its own people in one go: there is no stopping on top of them.
  const to = way.path.slice(1).find(hex => !matesAt(view, unit.kind, hex.q, hex.r));
  return { action: { type: 'move', unitId: unit.id, q: to.q, r: to.r }, way };
}

// ---- Goals the unit picks by itself --------------------------------------------

const discs = new Map();
function disc(radius) {
  if (!discs.has(radius)) {
    const out = [];
    for (let q = -radius; q <= radius; q++) for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) out.push([q, r]);
    discs.set(radius, out);
  }
  return discs.get(radius);
}

function newsAt(view, unit, unseen, q, r, bonus) {
  let news = 0;
  for (const [dq, dr] of disc(sightRadius({ unitType: unit.unitType, q, r }, view.mapByKey) + bonus)) {
    if (unseen.has(key(q + dq, r + dr))) news += 1;
  }
  return news;
}

/** How many unseen hexes the unit would see from (q, r). unseen: a Set of hex keys. */
export function newsFrom(view, unit, unseen, { q, r }, bonus = 0) {
  return newsAt(view, unit, unseen, q, r, bonus);
}

// Hexes of news that count, and what each is worth in thirds of a move.
const NEWS_CAP = 10;
const NEWS_WORTH = 0.8;

/**
 * Where an explorer goes next: the soonest hex that shows something new, with
 * a push for the ones that show more. null when nothing in reach does.
 */
export function scoutGoal(view, unit, unseen, { bonus = 0, tree = routes(view, unit) } = {}) {
  if (!unseen?.size) return null;
  let pick = null;
  let best = Infinity;
  for (const [k, clock] of tree.clocks) {
    // No amount of news makes up for a walk this much longer.
    if (clock - NEWS_CAP * NEWS_WORTH >= best) continue;
    const [q, r] = k.split(',').map(Number);
    if (q === unit.q && r === unit.r) continue;
    const news = newsAt(view, unit, unseen, q, r, bonus);
    if (!news) continue;
    const score = clock - Math.min(news, NEWS_CAP) * NEWS_WORTH;
    if (score < best) { best = score; pick = { q, r }; }
  }
  return pick;
}

/**
 * The nearest good hex where this pioneer may found a city, or null: among the
 * ones it reaches soonest, the one whose land gives the most. It can be the
 * hex it stands on.
 */
export function bestSite(view, unit) {
  if (unit?.unitType !== 'settler') return null;
  const tree = routes(view, unit);
  let pick = null;
  let best = null;
  for (const [k, clock] of tree.clocks) {
    const [q, r] = k.split(',').map(Number);
    const here = q === unit.q && r === unit.r;
    const turns = here ? 0 : turnsOf(clock, tree.full);
    if (best && turns > best.turns) continue;
    if (foundCityBlocker(view.mapByKey || {}, view.cities || [], q, r, unit.kind)) continue;
    const worth = landWorth(view, q, r);
    if (!best || turns < best.turns || worth > best.worth || (worth === best.worth && clock < best.clock)) {
      best = { turns, worth, clock };
      pick = { q, r };
    }
  }
  return pick;
}

// What the hex and the six around it give a turn, food first: a city that
// does not grow does nothing else either.
function landWorth(view, q, r) {
  let sum = 0;
  for (const [dq, dr] of [[0, 0], ...HEX_DIRS]) {
    const cell = view.mapByKey?.[key(q + dq, r + dr)];
    if (!cell || cell.terrain === 'water') continue;
    const y = cellYield(cell);
    sum += y.food * 1.5 + y.prod + y.sci;
  }
  return sum;
}

import assert from 'node:assert/strict';
import test from 'node:test';

import { applyAction, movePoints, refreshMoves } from './rules.js';
import { createHexCity, foundCityBlocker } from './empire.js';
import { computeVisible, fogView, mergeSeen, updateFog } from './fog.js';
import { createSeededRng } from './rng.js';
import { generate } from './mapgen.js';
import { hexDistance, key } from './hex.js';
import { newWorld } from './mundo.js';
import { alarm, arrived, bestSite, citiesIn, look, newOrder, newsFrom, nextStep, ownInTheWay, routes, scoutGoal, trace, turnsToWalk, WATCH, WATCH_RAIDER, WATCH_WAR } from './rumbo.js';

function world(cells) {
  const mapByKey = {};
  for (const cell of cells) mapByKey[key(cell.q, cell.r)] = cell;
  return {
    turn: 1, matchMode: 'human-vs-llm', mapCells: cells, mapByKey,
    humans: [], bots: [], humansByPos: {}, botsByPos: {}, barbarians: [], barbariansByPos: {}, camps: [], campsByPos: {},
    cities: [], cityByPos: {},
    research: { human: { researched: [] }, bot: { researched: [] } },
    beacons: { human: null, bot: null }, nextId: 100,
  };
}

// Rows of letters, q from 0 along each row (p plains, f forest, h hill, w water).
function board(rows) {
  const letters = { p: 'plains', f: 'forest', h: 'hill', w: 'water' };
  return world(rows.flatMap((row, r) => [...row].map((ch, q) => ({ q, r, terrain: letters[ch], owner: 'neutral' }))));
}

function put(state, kind, unitType, q, r, extra = {}) {
  const full = movePoints(unitType);
  const unit = { id: state.nextId++, kind, unitType, q, r, hp: 100, hpMax: 100, atk: 20, mpMax: full, movesLeft: full, acted: false, alive: true, ...extra };
  (kind === 'human' ? state.humans : kind === 'bot' ? state.bots : state.barbarians).push(unit);
  (kind === 'human' ? state.humansByPos : kind === 'bot' ? state.botsByPos : state.barbariansByPos)[key(q, r)] = unit.id;
  return unit;
}

function city(state, owner, q, r, pop = 3) {
  const c = createHexCity({ id: state.nextId++, owner, name: `${owner}-${q}-${r}`, q, r, pop });
  state.cities.push(c);
  state.cityByPos[key(q, r)] = c.id;
  return c;
}

const everything = state => ({ visible: new Set(Object.keys(state.mapByKey)), seen: new Set(Object.keys(state.mapByKey)) });

// Plays an order to its end the way game.js does: step by step through
// applyAction, a new turn whenever the unit can walk no further today.
// Returns { turns, stop, walked }.
function play(state, unit, order, { view = () => fogView(state, 'human', everything(state)), after = () => {}, onTurn = () => {}, limit = 200 } = {}) {
  let turns = 1;
  const walked = [{ q: unit.q, r: unit.r }];
  for (let guard = 0; guard < 2000; guard++) {
    const next = nextStep(view(), unit, order);
    if (next.stop) return { turns: walked.length > 1 ? turns : 0, stop: next.stop, foe: next.foe, walked };
    order = look(view(), unit, order, next.way);
    if (next.wait) {
      if (turns >= limit) return { turns, stop: 'never', walked };
      turns += 1;
      state.turn += 1;
      refreshMoves(unit);
      onTurn(turns);
      continue;
    }
    const result = applyAction(state, next.action, 'human');
    assert.ok(result.ok, `the step the order asks for is legal (${result.reason})`);
    walked.push(...result.events.find(ev => ev.type === 'moved').path.slice(1));
    after(result.events);
  }
  return { turns, stop: 'never', walked };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

function randomWorld(seed, rng) {
  const map = generate(seed, pick(rng, ['small', 'standard']));
  const state = world(map.cells.map(cell => ({ ...cell, owner: 'neutral' })));
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  // Some roads and a few people in the way.
  for (let i = 0; i < 25; i++) pick(rng, land).road = true;
  for (let i = 0; i < 24; i++) {
    const cell = pick(rng, land);
    if (!state.humansByPos[key(cell.q, cell.r)] && !state.botsByPos[key(cell.q, cell.r)]) put(state, i % 6 ? 'human' : 'bot', 'warrior', cell.q, cell.r);
  }
  return { state, land };
}

// Somebody of the unit's own on the way changes nothing but where it stops.
const crowd = (state, way) => way.path.filter(h => state.humansByPos[key(h.q, h.r)] != null).length > 1;

test('200 random orders take exactly the turns they announce', () => {
  let crossed = 0;
  const rng = createSeededRng('rumbo:200');
  const longest = { turns: 0, hexes: 0 };
  let orders = 0;
  for (let seed = 1; orders < 200; seed++) {
    const { state, land } = randomWorld(seed, rng);
    for (let i = 0; i < 10 && orders < 200; i++) {
      const from = pick(rng, land);
      const to = pick(rng, land);
      const taken = k => state.humansByPos[k] != null || state.botsByPos[k] != null;
      if (taken(key(from.q, from.r)) || taken(key(to.q, to.r)) || from === to) continue;
      const type = pick(rng, ['warrior', 'settler', 'worker', 'car', 'tank']);
      // Orders are given at any point of the turn, with whatever moves are left.
      const full = movePoints(type);
      const left = rng() < 0.5 ? full : Math.floor(rng() * (full + 1));
      const unit = put(state, 'human', type, from.q, from.r, { movesLeft: left, acted: left === 0 });
      const view = fogView(state, 'human', everything(state));
      const way = trace(view, unit, to);
      if (way) {
        orders += 1;
        assert.deepEqual(way.path[0], { q: from.q, r: from.r });
        assert.deepEqual(way.path.at(-1), { q: to.q, r: to.r });
        for (let n = 1; n < way.path.length; n++) {
          assert.equal(hexDistance(way.path[n - 1].q, way.path[n - 1].r, way.path[n].q, way.path[n].r), 1, 'the path goes from hex to hex');
        }
        let today = null;
        const done = play(state, unit, newOrder(view, unit, { goal: to }), { onTurn: () => { today ??= hexesBetween(way.path, unit); } });
        assert.equal(done.stop, 'arrived', `order ${orders}, seed ${seed}`);
        assert.equal(done.turns, way.turns, `order ${orders}: ${type} from ${from.q},${from.r} to ${to.q},${to.r}, seed ${seed}`);
        assert.equal(today ?? way.path.length - 1, way.today, `order ${orders}: hexes walked the first turn`);
        // Past somebody the rules take the cheapest way, which may be the twin of
        // the one shown: as long, and it ends at the same place.
        if (crowd(state, way)) crossed += 1;
        else assert.deepEqual(done.walked, way.path, `order ${orders}: the way walked is the way shown`);
        assert.equal(done.walked.length, way.path.length, `order ${orders}: as long as shown`);
        longest.turns = Math.max(longest.turns, done.turns);
        longest.hexes = Math.max(longest.hexes, done.walked.length - 1);
      }
      unit.alive = false;
      delete state.humansByPos[key(unit.q, unit.r)];
      state.humans.pop();
    }
  }
  assert.ok(longest.turns >= 8, `some orders are long (${longest.turns} turns, ${longest.hexes} hexes)`);
  assert.ok(crossed >= 20, `some walk past their own people (${crossed})`);
});

// How many hexes the unit has done when the first turn ends.
function hexesBetween(path, unit) {
  const at = path.findIndex(h => h.q === unit.q && h.r === unit.r);
  return at < 0 ? -1 : at;
}

test('with the fog on an order is never late, and it may find a shortcut', () => {
  const rng = createSeededRng('rumbo:fog');
  let orders = 0;
  for (let seed = 300; orders < 40; seed++) {
    const { state, land } = randomWorld(seed, rng);
    state.bots = [];
    state.botsByPos = {};
    const from = pick(rng, land);
    if (state.humansByPos[key(from.q, from.r)]) continue;
    const unit = put(state, 'human', 'warrior', from.q, from.r);
    let fog = { visible: computeVisible(state, 'human'), seen: new Set() };
    for (let i = 0; i < 6; i++) fog.seen = mergeSeen(fog.seen, computeVisible({ ...state, humans: [{ ...unit, ...pick(rng, land) }] }, 'human'));
    const view = () => fogView(state, 'human', fog);
    const goals = land.filter(cell => fog.seen.has(key(cell.q, cell.r)));
    const goal = pick(rng, goals);
    const way = trace(view(), unit, goal);
    if (!way || !way.turns) continue;
    orders += 1;
    const done = play(state, unit, newOrder(view(), unit, { goal }), { view, after: () => { fog = { ...fog, ...updateFog(state, 'human', fog) }; } });
    assert.equal(done.stop, 'arrived');
    assert.ok(done.turns <= way.turns, `seed ${seed}: ${done.turns} turns, ${way.turns} announced`);
  }
});

test('thirds that do not fit are lost: the route counts them', () => {
  const s = board(['pffffp']);
  const w = put(s, 'human', 'warrior', 0, 0, { mpMax: 9, movesLeft: 9 });
  const view = fogView(s, 'human', everything(s));
  // 9 thirds a turn and every wood costs 6: one wood a turn, not one and a half.
  const way = trace(view, w, { q: 4, r: 0 });
  assert.equal(way.turns, 4);
  assert.equal(way.today, 1);
});

test('a hex next door is this turn; the hex it stands on is no trip at all', () => {
  const s = board(['pppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0, { mpMax: 9, movesLeft: 9 });
  const view = fogView(s, 'human', everything(s));
  assert.deepEqual(trace(view, w, { q: 1, r: 0 }), { path: [{ q: 0, r: 0 }, { q: 1, r: 0 }], today: 1, turns: 1 });
  assert.deepEqual(trace(view, w, { q: 0, r: 0 }), { path: [{ q: 0, r: 0 }], today: 0, turns: 0 });
  assert.equal(trace(view, w, { q: 7, r: 0 }).turns, 3);
  // Out of moves: the whole route waits for the next turn, and this one counts.
  w.movesLeft = 0;
  w.acted = true;
  assert.deepEqual({ ...trace(view, w, { q: 1, r: 0 }), path: null }, { path: null, today: 0, turns: 2 });
  assert.equal(turnsToWalk(trace(view, w, { q: 1, r: 0 })), 1, 'one turn of walking, the next one');
  assert.equal(turnsToWalk(trace(view, w, { q: 0, r: 0 })), 0);
});

test('there is no route over water, to the unknown or past a wall of rivals', () => {
  const s = board(['ppwpp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const all = fogView(s, 'human', everything(s));
  assert.equal(trace(all, w, { q: 2, r: 0 }), null);
  assert.equal(trace(all, w, { q: 4, r: 0 }), null);
  assert.equal(trace(all, w, { q: 9, r: 9 }), null);
  const t = board(['ppppp']);
  const v = put(t, 'human', 'warrior', 0, 0);
  put(t, 'bot', 'robot', 2, 0);
  assert.equal(trace(fogView(t, 'human', everything(t)), v, { q: 4, r: 0 }), null);
  assert.equal(nextStep(fogView(t, 'human', everything(t)), v, newOrder(fogView(t, 'human', everything(t)), v, { goal: { q: 4, r: 0 } })).stop, 'blocked');
});

test('past its own people in one go: the step ends where nobody stands', () => {
  const state = board(['pppppppp']);
  const w = put(state, 'human', 'warrior', 0, 0);
  city(state, 'human', 1, 0);
  put(state, 'human', 'warrior', 1, 0);
  put(state, 'human', 'worker', 2, 0);
  const view = () => fogView(state, 'human', everything(state));
  const way = trace(view(), w, { q: 5, r: 0 });
  assert.deepEqual([way.path.length, way.today, way.turns], [6, 3, 2]);
  assert.deepEqual(nextStep(view(), w, newOrder(view(), w, { goal: { q: 5, r: 0 } })).action, { type: 'move', unitId: w.id, q: 3, r: 0 });
  // With two thirds too few to get off them it waits for the next turn, here.
  w.movesLeft = 6;
  assert.deepEqual([trace(view(), w, { q: 3, r: 0 }).today, trace(view(), w, { q: 3, r: 0 }).turns], [0, 2]);
  assert.ok(nextStep(view(), w, newOrder(view(), w, { goal: { q: 3, r: 0 } })).wait);
});

test('a longer wait on this side can be the sooner way across', () => {
  // The worker stands on the bridge. Today the warrior has moves for the near
  // bank and no more; it crosses first thing tomorrow, not from the bridge.
  const s = board(['pppfp']);
  const w = put(s, 'human', 'warrior', 0, 0, { mpMax: 9, movesLeft: 9 });
  put(s, 'human', 'worker', 2, 0);
  const view = fogView(s, 'human', everything(s));
  const way = trace(view, w, { q: 3, r: 0 });
  assert.deepEqual([way.today, way.turns], [1, 2]);
  const done = play(s, w, newOrder(view, w, { goal: { q: 4, r: 0 } }));
  assert.equal(done.stop, 'arrived');
  assert.deepEqual(done.walked.map(h => h.q), [0, 1, 2, 3, 4]);
});

test('with no way there, the one of ours who shuts it is named, and only when it would help', () => {
  // A neck of land with more of ours on it than a turn of walking.
  const state = board(['ppppp']);
  const car = put(state, 'human', 'warrior', 0, 0);
  city(state, 'human', 1, 0);
  const guard = put(state, 'human', 'warrior', 1, 0);
  put(state, 'human', 'warrior', 2, 0);
  put(state, 'human', 'warrior', 3, 0);
  const view = () => fogView(state, 'human', everything(state));
  assert.equal(trace(view(), car, { q: 4, r: 0 }), null);
  assert.equal(ownInTheWay(view(), car, { q: 4, r: 0 })?.id, guard.id);
  // A rival behind them shuts the way too: moving our own would not open it.
  put(state, 'bot', 'robot', 4, 0);
  state.mapByKey['5,0'] = { q: 5, r: 0, terrain: 'plains', owner: 'neutral' };
  state.mapCells.push(state.mapByKey['5,0']);
  assert.equal(ownInTheWay(view(), car, { q: 5, r: 0 }), null);
  assert.equal(ownInTheWay(view(), car, { q: 9, r: 9 }), null, 'off the map');
});

test('whoever stands by the road shuts nothing: the one at the gates is named', () => {
  // A corridor to a rival city: one of ours half way, and another on the only
  // hex next to it.
  const state = board(['ppppppp']);
  const tank = put(state, 'human', 'tank', 0, 0);
  city(state, 'human', 2, 0);
  put(state, 'human', 'warrior', 2, 0);
  const gate = put(state, 'human', 'tank', 5, 0);
  const place = city(state, 'bot', 6, 0);
  const view = fogView(state, 'human', everything(state));
  assert.equal(trace(view, tank, place), null);
  assert.equal(ownInTheWay(view, tank, place)?.id, gate.id);
});

test('a goal with somebody on it, or a rival city, is reached from the next hex', () => {
  const s = board(['pppppp', 'pppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  put(s, 'bot', 'robot', 4, 0);
  const view = fogView(s, 'human', everything(s));
  const way = trace(view, w, { q: 4, r: 0 });
  assert.equal(hexDistance(way.path.at(-1).q, way.path.at(-1).r, 4, 0), 1);
  const c = board(['pppppp', 'pppppp']);
  const u = put(c, 'human', 'warrior', 0, 0);
  city(c, 'bot', 4, 0);
  const done = play(c, u, newOrder(fogView(c, 'human', everything(c)), u, { goal: { q: 4, r: 0 } }));
  assert.equal(done.stop, 'arrived');
  assert.equal(hexDistance(u.q, u.r, 4, 0), 1, 'it stops beside the city');
  assert.equal(c.cities[0].owner, 'bot');
  assert.equal(c.cities[0].siege ?? null, null, 'and it does not start a siege by itself');
  assert.equal(u.hp, 100);
});

test('brake: a foe that comes into view stops the walk, one already known does not', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const near = put(s, 'bot', 'robot', 11, 0);
  const goal = { q: 9, r: 0 };
  const seeing = () => fogView(s, 'human', { visible: new Set(Object.keys(s.mapByKey).filter(k => Number(k.split(',')[0]) <= w.q + 3)), seen: new Set(Object.keys(s.mapByKey)) });
  const done = play(s, w, newOrder(seeing(), w, { goal }), { view: seeing });
  assert.equal(done.stop, 'enemy');
  assert.equal(done.foe.id, near.id);
  assert.equal(w.q, 8, 'it stops the moment it sees it');
  // The player saw it and sends the unit on: it goes.
  const again = play(s, w, newOrder(seeing(), w, { goal }), { view: seeing });
  assert.equal(again.stop, 'arrived');
  assert.equal(w.q, 9);
});

test('brake: the people of a neighbour at peace stop nobody, until somebody hits them', () => {
  const s = board(['pppppppppppp', 'pppppppppppp']);
  Object.assign(s, { mode: 'world', world: newWorld({ rival: 'calm' }) });
  const w = put(s, 'human', 'warrior', 0, 0);
  const view = () => fogView(s, 'human', everything(s));
  const order = newOrder(view(), w, { goal: { q: 10, r: 0 } });
  put(s, 'bot', 'robot', 3, 1);
  assert.equal(alarm(view(), w, order), null);
  city(s, 'bot', 4, 1);
  assert.equal(alarm(view(), w, order)?.foe.kind, 'city', 'its city is news, the first time');
  s.cities = [];
  s.world.hurt = s.turn;
  assert.equal(alarm(view(), w, order)?.foe.kind, 'unit');
  s.world = newWorld({ rival: 'none' });
  assert.equal(alarm(view(), w, order)?.foe.kind, 'unit');
});

test('brake: raiders, camps and rival cities count as foes; far ones do not', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const order = newOrder(fogView(s, 'human', everything(s)), w, { goal: { q: 9, r: 0 } });
  const raider = put(s, 'barbarian', 'raider', WATCH_RAIDER + 1, 0);
  assert.equal(alarm(fogView(s, 'human', everything(s)), w, order), null, 'too far to stop for');
  raider.q = WATCH_RAIDER;
  assert.deepEqual([alarm(fogView(s, 'human', everything(s)), w, order).stop, alarm(fogView(s, 'human', everything(s)), w, order).foe.kind], ['enemy', 'raider']);
  s.barbarians = [];
  s.camps = [{ id: 7, q: 3, r: 0, hp: 60, hpMax: 60 }];
  s.campsByPos = { '3,0': 7 };
  assert.equal(alarm(fogView(s, 'human', everything(s)), w, order).foe.kind, 'camp');
  s.camps = [];
  s.campsByPos = {};
  city(s, 'bot', 4, 0);
  assert.equal(alarm(fogView(s, 'human', everything(s)), w, order).foe.kind, 'city');
});

test('brake: whoever marches on a rival city stops only for the ones it is about to touch', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  city(s, 'bot', 9, 0);
  const view = () => fogView(s, 'human', everything(s));
  const march = newOrder(view(), w, { goal: { q: 9, r: 0 } });
  const stroll = newOrder(view(), w, { goal: { q: 7, r: 0 } });
  const robot = put(s, 'bot', 'robot', WATCH, 0);
  assert.equal(alarm(view(), w, stroll)?.stop, 'enemy');
  assert.equal(alarm(view(), w, march), null, 'it was sent there to fight');
  robot.q = WATCH_WAR;
  assert.equal(alarm(view(), w, march)?.foe.id, robot.id);
});

test('brake: hit since the last look, and badly hurt', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const view = () => fogView(s, 'human', everything(s));
  let order = newOrder(view(), w, { goal: { q: 9, r: 0 } });
  assert.ok(nextStep(view(), w, order).action);
  w.hp = 80;
  assert.equal(nextStep(view(), w, order).stop, 'hurt');
  w.hp = 34;
  assert.equal(nextStep(view(), w, order).stop, 'weak');
  // Sent on knowing it is hurt, it goes: that is how the wounded go home.
  order = newOrder(view(), w, { goal: { q: 9, r: 0 } });
  assert.ok(nextStep(view(), w, order).action);
  // Healing on the way is no reason to stop.
  w.hp = 60;
  assert.ok(nextStep(view(), w, order).action);
  order = look(view(), w, order);
  w.hp = 59;
  assert.equal(nextStep(view(), w, order).stop, 'hurt');
});

test('brake: the way gets blocked, or the only way left is a long detour', () => {
  const s = board(['pppppp', 'wwwwww']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const view = () => fogView(s, 'human', everything(s));
  let order = newOrder(view(), w, { goal: { q: 5, r: 0 } });
  const step = nextStep(view(), w, order);
  order = look(view(), w, order, step.way);
  assert.ok(step.action);
  put(s, 'bot', 'robot', 3, 0);
  // Known already, so that it is the way that stops it.
  order = { ...order, foes: newOrder(view(), w, { goal: order.goal }).foes };
  assert.equal(nextStep(view(), w, order).stop, 'blocked');

  const ring = ['ppppp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'pwwwp', 'ppppp'];
  const t = board(ring);
  const v = put(t, 'human', 'warrior', 0, 0, { mpMax: 9, movesLeft: 9 });
  const see = () => fogView(t, 'human', everything(t));
  let far = newOrder(see(), v, { goal: { q: 4, r: 0 } });
  far = look(see(), v, far, nextStep(see(), v, far).way);
  put(t, 'bot', 'robot', 2, 0);
  far = { ...far, foes: newOrder(see(), v, { goal: far.goal }).foes };
  assert.ok(trace(see(), v, { q: 4, r: 0 }).turns > 5, 'there is a way round');
  assert.equal(nextStep(see(), v, far).stop, 'blocked');
});

test('a foe that was gone for a while is news again', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const foe = put(s, 'bot', 'robot', 3, 0);
  const view = () => fogView(s, 'human', everything(s));
  let order = newOrder(view(), w, { goal: { q: 11, r: 0 } });
  foe.alive = false;
  for (let i = 0; i < 2; i++) { s.turn += 1; order = look(view(), w, order); }
  foe.alive = true;
  assert.equal(alarm(view(), w, order), null, 'two turns out of sight: still the same one');
  foe.alive = false;
  s.turn += 1;
  order = look(view(), w, order);
  foe.alive = true;
  assert.equal(alarm(view(), w, order)?.stop, 'enemy');
});

test('a city is news once in a match, and never when it is where the unit was sent', () => {
  const s = board(['pppppppppppp']);
  const w = put(s, 'human', 'warrior', 0, 0);
  const goal = { q: 11, r: 0 };
  const before = newOrder(fogView(s, 'human', everything(s)), w, { goal });
  const c = city(s, 'bot', 4, 0);
  const view = fogView(s, 'human', everything(s));
  assert.deepEqual(citiesIn(view, 'human'), [`city:${c.id}`]);
  assert.equal(alarm(view, w, before).foe.name, c.name);
  assert.equal(alarm(view, w, { ...before, goal: { q: 4, r: 0 } }), null);
  assert.equal(alarm(view, w, newOrder(fogView({ ...s, cities: [], cityByPos: {} }, 'human', everything(s)), w, { goal, met: [`city:${c.id}`] })), null);
  // However long it was out of sight.
  s.turn += 30;
  assert.equal(alarm(view, w, look({ ...view, cities: [], turn: s.turn }, w, newOrder(view, w, { goal }))), null);
});

test('arrived: on the hex, or beside a goal nobody can enter', () => {
  const s = board(['ppppp']);
  const w = put(s, 'human', 'warrior', 2, 0);
  const view = fogView(s, 'human', everything(s));
  assert.ok(arrived(view, w, { goal: { q: 2, r: 0 } }));
  assert.ok(!arrived(view, w, { goal: { q: 3, r: 0 } }));
  put(s, 'human', 'warrior', 3, 0);
  assert.ok(arrived(fogView(s, 'human', everything(s)), w, { goal: { q: 3, r: 0 } }));
});

test('an explorer goes where there is something new and stops when there is not', () => {
  const rng = createSeededRng('rumbo:explore');
  for (const seed of [11, 12, 13]) {
    const { state, land } = randomWorld(seed, rng);
    for (const list of [state.bots, state.humans]) list.length = 0;
    state.humansByPos = {};
    state.botsByPos = {};
    const from = pick(rng, land);
    const unit = put(state, 'human', 'warrior', from.q, from.r);
    let fog = updateFog(state, 'human');
    const unseen = () => new Set(Object.keys(state.mapByKey).filter(k => !fog.seen.has(k)));
    const start = fog.seen.size;
    let trips = 0;
    for (; trips < 200; trips++) {
      const view = fogView(state, 'human', fog);
      const goal = scoutGoal(view, unit, unseen());
      if (!goal) break;
      assert.ok(newsFrom(view, unit, unseen(), goal) > 0);
      const done = play(state, unit, newOrder(view, unit, { kind: 'explore', goal }), { view: () => fogView(state, 'human', fog), after: () => { fog = updateFog(state, 'human', fog); } });
      assert.equal(done.stop, 'arrived');
    }
    assert.ok(trips < 200, 'it ends');
    // Nothing it could still walk to would show anything new.
    const view = fogView(state, 'human', fog);
    const tree = routes(view, unit);
    for (const k of tree.clocks.keys()) {
      const [q, r] = k.split(',').map(Number);
      assert.equal(newsFrom(view, unit, unseen(), { q, r }), 0, k);
    }
    assert.ok(fog.seen.size > start * 2);
  }
});

test('the best site is legal, near, and the best land of the ones it reaches first', () => {
  const s = board(['ppppppppp', 'ppppppppp', 'ppppppppp', 'ppppppppp', 'ppppppppp']);
  const p = put(s, 'human', 'settler', 2, 2, { mpMax: 9, movesLeft: 9 });
  city(s, 'human', 1, 2);
  const view = fogView(s, 'human', everything(s));
  const site = bestSite(view, p);
  assert.equal(foundCityBlocker(view.mapByKey, view.cities, site.q, site.r, 'human'), null);
  assert.equal(trace(view, p, site).turns, 1);
  // It is not for soldiers, and with nowhere to go there is no site.
  assert.equal(bestSite(view, put(s, 'human', 'warrior', 5, 2)), null);
  const tiny = board(['pp']);
  const q = put(tiny, 'human', 'settler', 0, 0);
  city(tiny, 'human', 1, 0);
  assert.equal(bestSite(fogView(tiny, 'human', everything(tiny)), q), null);
});

test('rumbo.js stays pure and plain', async () => {
  const { readFileSync } = await import('node:fs');
  const code = readFileSync(new URL('./rumbo.js', import.meta.url), 'utf8');
  assert.ok(!/\b(document|window|navigator|performance)\.|Math\.random|Date\.now/.test(code));
  assert.ok(!/from '\.\/(game|render|ui|input)\.js'|from 'three/.test(code));
  assert.ok(/^[\x00-\x7f]*$/.test(code));
});

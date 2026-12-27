// Sieges (rules 0.10), point by point: who may lay one, what an attempt costs
// and takes, how long a city holds, how it falls and how it recovers. Then
// what each side's AI makes of them, and what the proof commits to.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyAction, besiegedNow, cheapestPath, legalActionsFor, movePoints, pathTo, reachable, refreshMoves, SIEGE, siegeLeft, siegeMax,
} from './rules.js';
import { blowsLeft, chooseCityBuild, chooseHeuristicAction, siegeMove } from './ai-heuristic.js';
import { createHexCity } from './empire.js';
import { fogView, seeAlong, updateFog } from './fog.js';
import { stateHash } from './proof.js';
import { serializeGameStateForAI } from './ai-opponent.js';
import { boardProblems, createMatch, playRound, refreshFog } from './turn.js';
import { hexDistance, key } from './hex.js';

// Rows of terrain, one letter per hex (p plains, f forest, h hill, w water).
function board(rows) {
  const letters = { p: 'plains', f: 'forest', h: 'hill', w: 'water' };
  const mapCells = [];
  rows.forEach((row, r) => [...row].forEach((ch, q) => mapCells.push({ q, r, terrain: letters[ch], owner: 'neutral' })));
  const mapByKey = Object.fromEntries(mapCells.map(cell => [key(cell.q, cell.r), cell]));
  return {
    turn: 5, mapCells, mapByKey, rules: { combat: true },
    humans: [], bots: [], humansByPos: {}, botsByPos: {}, cities: [], cityByPos: {},
    barbarians: [], barbariansByPos: {}, camps: [], campsByPos: {},
    research: { human: { researched: [] }, bot: { researched: [] } }, beacons: { human: null, bot: null }, nextId: 100,
  };
}

const HP = { warrior: 95, car: 130, tank: 170, robot: 120, robot_mk2: 135, settler: 40, worker: 40 };

function put(state, kind, unitType, q, r, extra = {}) {
  const hp = HP[unitType];
  const unit = {
    id: state.nextId++, kind, unitType, q, r, hp, hpMax: hp, atk: ['settler', 'worker'].includes(unitType) ? 0 : 20,
    mpMax: movePoints(unitType), movesLeft: movePoints(unitType), acted: false, alive: true, ...extra,
  };
  (kind === 'human' ? state.humans : state.bots).push(unit);
  (kind === 'human' ? state.humansByPos : state.botsByPos)[key(q, r)] = unit.id;
  return unit;
}

function city(state, owner, q, r, pop = 1, buildings = []) {
  const made = createHexCity({ id: state.nextId++, owner, name: `${owner}-${q}-${r}`, q, r, pop, buildings });
  state.cities.push(made);
  state.cityByPos[key(q, r)] = made.id;
  return made;
}

const order = (state, unit, hex) => applyAction(state, { type: 'move', unitId: unit.id, q: hex.q, r: hex.r }, unit.kind);
const types = result => result.events.map(ev => ev.type);

// One attempt a turn by the same soldier until the city falls or it does.
function siegeAlone(state, unit, target, limit = 30) {
  let attempts = 0;
  while (unit.alive && target.owner !== unit.kind && state.cities.includes(target) && attempts < limit) {
    refreshMoves(unit);
    assert.equal(order(state, unit, target).ok, true);
    attempts += 1;
    state.turn += 1;
  }
  return attempts;
}

test('1. only soldiers lay siege: pioneers, workers and raiders never get the city as a move', () => {
  const s = board(['ppppp', 'ppppp', 'ppppp']);
  const target = city(s, 'bot', 2, 1, 3);
  const soldier = put(s, 'human', 'warrior', 0, 1);
  assert.equal(reachable(s, soldier).get('2,1').capture, true);
  for (const type of ['settler', 'worker']) {
    const civilian = put(s, 'human', type, type === 'settler' ? 1 : 3, 2);
    assert.equal(reachable(s, civilian).has('2,1'), false, type);
    assert.equal(cheapestPath(s, civilian, target), null, type);
    assert.equal(order(s, civilian, target).reason, 'unreachable', type);
  }
  const raider = { id: 900, kind: 'barbarian', unitType: 'raider', q: 1, r: 1, hp: 70, hpMax: 70, atk: 16, def: 10, mpMax: 6, movesLeft: 6, acted: false, alive: true };
  s.barbarians.push(raider);
  s.barbariansByPos['1,1'] = raider.id;
  assert.equal(reachable(s, raider).has('2,1'), false);
  assert.equal(order(s, raider, target).ok, false);
  assert.equal(siegeLeft(target, s.turn), siegeMax(target));
});

test('2. a city with somebody in it is not besieged: the defender comes first', () => {
  const s = board(['pppp', 'pppp']);
  const target = city(s, 'bot', 2, 0, 2);
  const guard = put(s, 'bot', 'robot', 2, 0, { hp: 1 });
  const soldier = put(s, 'human', 'warrior', 1, 0);
  assert.equal(reachable(s, soldier).has('2,0'), false);
  assert.equal(order(s, soldier, target).ok, false);
  assert.equal(target.siege, undefined);
  assert.equal(applyAction(s, { type: 'attack', unitId: soldier.id, targetId: guard.id }, 'human').ok, true);
  assert.equal(guard.alive, false);
  refreshMoves(soldier);
  assert.deepEqual(types(order(s, soldier, target)), ['besieged']);
});

test('3. the soldier walks up to the next hex, makes one attempt and stays there', () => {
  const s = board(['pppppp']);
  const target = city(s, 'bot', 5, 0, 3);
  const car = put(s, 'human', 'car', 0, 0);
  const result = order(s, car, target);
  assert.deepEqual(types(result), ['moved', 'besieged']);
  const [moved, besieged] = result.events;
  assert.deepEqual(moved.path, [0, 1, 2, 3, 4].map(q => ({ q, r: 0 })));
  assert.deepEqual([moved.from, moved.to, moved.cost], [{ q: 0, r: 0 }, { q: 4, r: 0 }, 12]);
  assert.deepEqual([car.q, car.r, s.humansByPos['4,0'], s.humansByPos['0,0']], [4, 0, car.id, undefined]);
  assert.deepEqual(besieged, { type: 'besieged', unitId: car.id, side: 'human', cityId: target.id, q: 5, r: 0, left: 6, max: 7, dmg: 12 });
  assert.equal(target.owner, 'bot');
  // From right next to it nobody walks, and there is no moved event.
  refreshMoves(car);
  assert.deepEqual(types(order(s, car, target)), ['besieged']);
});

test('4. an attempt takes 1 off the city and 12 HP off the soldier, and ends its turn', () => {
  const s = board(['ppp']);
  const target = city(s, 'bot', 1, 0, 1);
  const car = put(s, 'human', 'car', 0, 0, { fortified: true });
  order(s, car, target);
  assert.equal(SIEGE.blow, 12);
  assert.deepEqual([car.hp, car.acted, car.movesLeft, car.fortified], [118, true, 0, false]);
  assert.equal(siegeLeft(target, s.turn), siegeMax(target) - 1);
  assert.equal(order(s, car, target).reason, 'already-acted', 'one attempt a turn');
  // The attempt that kills the soldier still counts.
  const weak = put(s, 'human', 'warrior', 2, 0, { hp: 12 });
  const last = order(s, weak, target);
  assert.deepEqual(types(last), ['besieged', 'destroyed']);
  assert.equal(last.events[1].by, null);
  assert.deepEqual([weak.alive, weak.hp, s.humansByPos['2,0']], [false, 0, undefined]);
  assert.equal(siegeLeft(target, s.turn), 4);
});

test('5. a city holds for 6 attempts, 4 more with Ramparts and 1 more for every 2 people', () => {
  const at = (pop, buildings = []) => siegeMax({ pop, buildings });
  assert.deepEqual([at(1), at(2), at(3), at(4), at(9)], [6, 7, 7, 8, 10]);
  assert.equal(at(4, ['granary', 'walls']), 12);
  // What it has left never passes what it can hold: people leave, walls stay.
  assert.equal(siegeLeft({ pop: 1, buildings: [], siege: { turn: 5, left: 7 } }, 5), 6);
});

test('6. at 0 the soldier walks in and the city changes hands as ever', () => {
  const s = board(['pppp']);
  const target = city(s, 'bot', 2, 0, 3);
  target.siege = { turn: 5, left: 1 };
  s.beacons.bot = { cityId: target.id, turnsLeft: 3 };
  const car = put(s, 'human', 'car', 0, 0);
  const result = order(s, car, target);
  assert.deepEqual(types(result), ['moved', 'besieged', 'moved', 'beacon_lost', 'captured']);
  assert.equal(result.events[1].left, 0);
  assert.deepEqual(result.events[2].path, [{ q: 1, r: 0 }, { q: 2, r: 0 }]);
  assert.deepEqual([target.owner, target.pop, target.siege], ['human', 2, null]);
  assert.deepEqual([car.q, car.acted, car.hp], [2, true, 118]);
  assert.equal(siegeLeft(target, s.turn), siegeMax(target), 'the new owner gets it whole');
  // At pop 1 it is razed.
  const s2 = board(['ppp']);
  const hamlet = city(s2, 'bot', 1, 0, 1);
  hamlet.siege = { turn: 4, left: 1 };
  assert.deepEqual(types(order(s2, put(s2, 'human', 'car', 0, 0), hamlet)), ['besieged', 'moved', 'razed']);
  assert.equal(s2.cities.length, 0);
  // Whoever dies on the last attempt does not walk in; the next one does.
  const s3 = board(['ppp']);
  const town = city(s3, 'bot', 1, 0, 3);
  town.siege = { turn: 5, left: 1 };
  assert.deepEqual(types(order(s3, put(s3, 'human', 'warrior', 0, 0, { hp: 5 }), town)), ['besieged', 'destroyed']);
  assert.deepEqual([town.owner, siegeLeft(town, 5)], ['bot', 0]);
  order(s3, put(s3, 'human', 'warrior', 2, 0), town);
  assert.equal(town.owner, 'human');
});

test('7. a whole turn without an attempt and the city is as strong as ever', () => {
  const s = board(['ppp']);
  const target = city(s, 'bot', 1, 0, 1);
  const car = put(s, 'human', 'car', 0, 0);
  order(s, car, target);
  assert.deepEqual([besiegedNow(target, 5), siegeLeft(target, 5)], [true, 5]);
  s.turn = 6;
  assert.deepEqual([besiegedNow(target, 6), siegeLeft(target, 6)], [true, 5], 'the next turn it still counts');
  refreshMoves(car);
  order(s, car, target);
  assert.equal(siegeLeft(target, 6), 4);
  s.turn = 8;
  assert.deepEqual([besiegedNow(target, 8), siegeLeft(target, 8)], [false, 6]);
  refreshMoves(car);
  assert.equal(order(s, car, target).events[0].left, 5);
});

test('a small city falls to three soldiers in two turns, or to one in six who ends up nearly dead', () => {
  const s = board(['ppp', 'ppp', 'ppp']);
  const target = city(s, 'bot', 1, 1, 1);
  const three = [put(s, 'human', 'warrior', 0, 1), put(s, 'human', 'warrior', 2, 1), put(s, 'human', 'warrior', 1, 0)];
  for (const u of three) order(s, u, target);
  assert.equal(siegeLeft(target, s.turn), 3);
  s.turn += 1;
  for (const u of three) { refreshMoves(u); order(s, u, target); }
  assert.equal(s.cities.length, 0);

  const alone = board(['ppp']);
  const robot = put(alone, 'bot', 'robot', 0, 0);
  assert.equal(siegeAlone(alone, robot, city(alone, 'human', 1, 0, 1)), 6);
  assert.deepEqual([robot.alive, robot.hp], [true, 48]);
  const lone = board(['ppp']);
  const warrior = put(lone, 'human', 'warrior', 0, 0);
  assert.equal(siegeAlone(lone, warrior, city(lone, 'bot', 1, 0, 1)), 6);
  assert.deepEqual([warrior.alive, warrior.hp], [true, 23]);
});

test('a lone warrior does not take a walled city of 4', () => {
  const s = board(['ppp']);
  const target = city(s, 'bot', 1, 0, 4, ['walls']);
  const warrior = put(s, 'human', 'warrior', 0, 0);
  assert.equal(siegeAlone(s, warrior, target), 8);
  assert.deepEqual([warrior.alive, target.owner], [false, 'bot']);
});

// ---- The way there -----------------------------------------------------------

test('every reachable hex carries the way to it, and cheapestPath gives the same one', () => {
  const { state } = createMatch(11);
  let checked = 0;
  for (const unit of [...state.humans, ...state.bots]) {
    const reach = reachable(state, unit);
    for (const hex of reach.values()) {
      const path = pathTo(reach, unit, hex);
      assert.deepEqual([path[0], path.at(-1)], [{ q: unit.q, r: unit.r }, { q: hex.q, r: hex.r }]);
      for (let i = 1; i < path.length; i++) {
        assert.equal(hexDistance(path[i - 1].q, path[i - 1].r, path[i].q, path[i].r), 1);
        assert.notEqual(state.mapByKey[key(path[i].q, path[i].r)].terrain, 'water');
      }
      assert.deepEqual(cheapestPath(state, unit, hex), path);
      checked += 1;
    }
    assert.equal(pathTo(reach, unit, { q: 99, r: 99 }), null);
    assert.deepEqual(pathTo(reach, unit, unit), [{ q: unit.q, r: unit.r }]);
  }
  assert.ok(checked > 60, `checked ${checked}`);
});

test('cheapestPath has no limit of moves, goes round units and cities, and says when there is no way', () => {
  const s = board(['pppppppppp', 'pppppppppp', 'wwwwwwwwww', 'pppppppppp']);
  const warrior = put(s, 'human', 'warrior', 0, 1);
  assert.equal(cheapestPath(s, warrior, { q: 9, r: 1 }).length, 10);
  put(s, 'bot', 'robot', 4, 1);
  const town = city(s, 'bot', 6, 1);
  const round = cheapestPath(s, warrior, { q: 9, r: 1 }).map(h => key(h.q, h.r));
  assert.ok(!round.includes('4,1') && !round.includes('6,1'), round.join(' '));
  // Its own people are no detour: it walks past them.
  put(s, 'human', 'worker', 2, 1);
  assert.ok(cheapestPath(s, warrior, { q: 3, r: 1 }).some(h => h.q === 2 && h.r === 1));
  assert.equal(cheapestPath(s, warrior, { q: 5, r: 3 }), null, 'across the water');
  assert.equal(cheapestPath(s, warrior, { q: 50, r: 3 }), null, 'off the map');
  // The goal itself may be a rival city, for a soldier, or be taken now.
  assert.deepEqual(cheapestPath(s, warrior, town).at(-1), { q: 6, r: 1 });
  assert.deepEqual(cheapestPath(s, warrior, { q: 4, r: 1 }).at(-1), { q: 4, r: 1 });
});

test('what a soldier walks past stays seen, but not in sight', () => {
  const s = board(['pppppppppppppppp']);
  const car = put(s, 'human', 'car', 0, 0);
  s.mapByKey['9,0'].road = true;
  refreshFog(s);
  assert.ok(!s.fog.human.seen.has('8,0'));
  const result = order(s, car, { q: 6, r: 0 });
  const along = seeAlong(s, 'human', car, result.events[0].path);
  assert.deepEqual([along.has('0,0'), along.has('10,0'), along.has('11,0')], [true, true, false]);
  // There and back: only the walk saw the far end.
  order(s, Object.assign(car, { movesLeft: 18, acted: false }), { q: 0, r: 0 });
  const fog = updateFog(s, 'human', s.fog.human, along);
  assert.ok(fog.seen.has('9,0') && !fog.visible.has('9,0'));
  assert.equal(fog.works['9,0'], 'r', 'a road seen in passing is remembered');
  assert.ok(!updateFog(s, 'human', s.fog.human).seen.has('9,0'));
  // The simulator does it on its own from the events.
  refreshFog(s, result.events);
  assert.ok(s.fog.human.seen.has('9,0') && !s.fog.bot.seen.has('9,0'));
});

// ---- What the AI makes of a siege ---------------------------------------------

const decide = (state, unit, opts = {}) => {
  const view = fogView(state, unit.kind);
  return chooseHeuristicAction(unit, unit.kind, legalActionsFor(view, unit, unit.kind), view, { rng: () => 0.99, ...opts });
};

test('with rival soldiers as near, the heuristic besieges only what it can take this turn, else it goes for them', () => {
  const s = board(['pppppp', 'pppppp', 'pppppp', 'pppppp']);
  const target = city(s, 'bot', 2, 1, 1);
  const robot = put(s, 'bot', 'robot', 4, 1);
  const first = put(s, 'human', 'warrior', 1, 1);
  const moves = legalActionsFor(s, first, 'human').filter(a => a.type === 'move');
  assert.equal(siegeMove(first, 'human', moves, s), null, 'six attempts, one soldier, and a robot who would walk in');
  const chase = decide(s, first);
  assert.equal(chase.type, 'move');
  assert.ok(hexDistance(chase.q, chase.r, robot.q, robot.r) < 3 && !(chase.q === 2 && chase.r === 1), JSON.stringify(chase));
  // One attempt from falling: that one comes before anything else.
  target.siege = { turn: 5, left: 1 };
  assert.deepEqual(siegeMove(first, 'human', moves, s), { type: 'move', unitId: first.id, q: 2, r: 1 });
  assert.deepEqual(decide(s, first), { type: 'move', unitId: first.id, q: 2, r: 1 });
  // An aggressive side does not count soldiers.
  target.siege = null;
  assert.deepEqual(decide(s, first, { style: 'aggressive' }), { type: 'move', unitId: first.id, q: 2, r: 1 });
});

test('a defensive side fills its cities instead of walking away from the enemy', () => {
  const s = board(['pppppppp', 'pppppppp', 'pppppppp']);
  city(s, 'bot', 6, 1, 2);
  const robot = put(s, 'bot', 'robot', 4, 1);
  put(s, 'human', 'warrior', 1, 1);
  const go = decide(s, robot, { style: 'defensive' });
  assert.deepEqual(go, { type: 'move', unitId: robot.id, q: 6, r: 1 });
  order(s, robot, go);
  refreshMoves(robot);
  assert.equal(decide(s, robot, { style: 'defensive' }).type, 'wait');
});

test('the heuristic lays siege when the soldiers at hand can finish it, and never on its last legs', () => {
  assert.deepEqual([95, 25, 24, 13, 12, 1].map(hp => blowsLeft({ hp })), [7, 2, 1, 1, 0, 0]);
  const s = board(['pppp', 'pppp', 'pppp']);
  const target = city(s, 'bot', 2, 1, 4, ['walls']);
  const first = put(s, 'human', 'warrior', 1, 1);
  const moves = unit => legalActionsFor(s, unit, unit.kind).filter(a => a.type === 'move');
  assert.equal(siegeMove(first, 'human', moves(first), s), null, 'twelve attempts are too many for one warrior');
  assert.equal(decide(s, first).type, 'wait', 'it waits for company next to the city');
  const second = put(s, 'human', 'warrior', 1, 2);
  assert.deepEqual(decide(s, first), { type: 'move', unitId: first.id, q: 2, r: 1 });
  second.hp = 12;
  assert.equal(siegeMove(second, 'human', moves(second), s), null);
  // Under way, only what is left counts.
  target.siege = { turn: 5, left: 3 };
  assert.deepEqual(decide(s, first), { type: 'move', unitId: first.id, q: 2, r: 1 });
});

test('the heuristic sends the first soldier who can into its besieged city, and he stays', () => {
  const s = board(['pppppppp', 'pppppppp', 'pppppppp']);
  const home = city(s, 'bot', 2, 1, 2);
  put(s, 'human', 'warrior', 1, 1);
  const robot = put(s, 'bot', 'robot', 5, 1);
  home.siege = { turn: 4, left: 4 };
  assert.deepEqual(decide(s, robot), { type: 'move', unitId: robot.id, q: 2, r: 1 });
  assert.equal(order(s, robot, home).ok, true);
  assert.equal(reachable(s, s.humans[0]).has('2,1'), false, 'nobody lays siege to a guarded city');
  refreshMoves(robot);
  assert.ok(['wait', 'attack'].includes(decide(s, robot).type));
  // The besieger a few hexes away, it does not step out while the siege is fresh.
  s.humans[0].q = -1;
  delete s.humansByPos['1,1'];
  assert.equal(decide(s, robot).type, 'wait');
  s.humans[0].q = 1;
  s.humansByPos['1,1'] = s.humans[0].id;
  // Too far to get in this turn: it heads there anyway.
  const far = put(s, 'bot', 'robot', 7, 1);
  delete s.botsByPos['2,1'];
  robot.alive = false;
  const step = decide(s, far);
  assert.equal(step.type, 'move');
  assert.ok(hexDistance(step.q, step.r, 2, 1) < 5);
});

test('a besieged city with an idle queue arms itself first', () => {
  const home = createHexCity({ id: 1, owner: 'bot', name: 'Kernel', q: 0, r: 0, pop: 1 });
  const units = Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, kind: 'bot', unitType: 'robot', alive: true }));
  const pick = turn => chooseCityBuild({ city: home, side: 'bot', cities: [home], units, beacons: {}, turn });
  home.queue.options = home.queue.options.filter(option => ['robot', 'granary'].includes(option.id));
  assert.equal(pick(5), 'granary');
  home.siege = { turn: 5, left: 3 };
  assert.equal(pick(5), 'robot');
  assert.equal(pick(9), 'granary');
});

// ---- What travels ---------------------------------------------------------------

test('a model reads what every city it knows can still hold', () => {
  const s = board(['pppp']);
  const target = city(s, 'bot', 2, 0, 4, ['walls']);
  const car = put(s, 'human', 'car', 0, 0);
  const read = () => serializeGameStateForAI({ gameState: s, unit: car, teamKind: 'human', legalActions: [] }).cities[0];
  assert.deepEqual([read().siegeLeft, read().siegeMax], [12, 12]);
  order(s, car, target);
  assert.deepEqual([read().siegeLeft, read().siegeMax], [11, 12]);
});

test('the proof commits to a siege under way, and to nothing once it is over', () => {
  const s = board(['pppp']);
  const target = city(s, 'bot', 2, 0, 2);
  const clean = stateHash(s);
  target.siege = { turn: 5, left: 4 };
  const four = stateHash(s);
  target.siege = { turn: 5, left: 3 };
  const three = stateHash(s);
  target.siege = { turn: 4, left: 3 };
  assert.equal(new Set([clean, four, three, stateHash(s)]).size, 4);
  target.siege = { turn: 3, left: 3 };
  assert.equal(stateHash(s), clean);
});

test('sieges happen in play, and the board holds', () => {
  let attempts = 0;
  for (const seed of [2, 5]) {
    const match = createMatch(seed);
    for (let t = 0; t < 45 && !match.over; t++) {
      playRound(match);
      attempts += match.state.cities.filter(c => besiegedNow(c, match.state.turn)).length;
      assert.deepEqual(boardProblems(match.state), []);
      for (const c of match.state.cities) if (besiegedNow(c, match.state.turn)) assert.ok(c.siege.left >= 0 && c.siege.left < siegeMax(c) + 1);
    }
  }
  assert.ok(attempts > 0, 'nobody besieged anything');
});

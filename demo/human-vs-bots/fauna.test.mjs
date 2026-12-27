// The herds: they last, they never crowd the island, they mind who comes near,
// and they feed whoever hunts or tames them. All of it without the match's dice.
import assert from 'node:assert/strict';
import test from 'node:test';

import { deedLine, HERD_KINDS, HERDS, herdAt, herdDeed, herdLine, herdName, newHerds, scareReach, SPARED, stepFauna, TAME } from './fauna.js';
import { hexDistance, key } from './hex.js';
import { createMatch, playRound } from './turn.js';
import { spawnUnit } from './ciclo.js';
import { stateHash } from './proof.js';

const world = (seed, size = 'small', rival = 'none') => createMatch(seed, size, { mode: 'world', styles: { human: 'calm', bot: rival } });
const total = state => state.herds.reduce((sum, herd) => sum + herd.size, 0);

function problems(state) {
  const out = [];
  const taken = new Set();
  for (const herd of state.herds) {
    const k = key(herd.q, herd.r);
    const cell = state.mapByKey[k];
    if (!cell || cell.terrain === 'water') out.push(`${herd.kind} ${herd.id} in the sea`);
    if (taken.has(k)) out.push(`two herds on ${k}`);
    taken.add(k);
    if (herd.size < SPARED || herd.size > HERDS[herd.kind].most) out.push(`${herd.kind} ${herd.id}: ${herd.size}`);
  }
  return out;
}

// A board with one herd and nobody around, to put people beside it.
function meadow(over = {}) {
  const { state } = world(3);
  state.humans.length = 0;
  state.humansByPos = {};
  const [city] = state.cities;
  const spot = state.mapCells.find(cell => cell.terrain === 'plains' && hexDistance(cell.q, cell.r, city.q, city.r) === 3 && [[1, 0], [-1, 0]].every(([dq, dr]) => state.mapByKey[key(cell.q + dq, cell.r + dr)]?.terrain !== 'water'));
  state.herds = [{ id: 1, kind: 'rhea', q: spot.q, r: spot.r, size: 5, by: null, care: 0, home: null, fear: 0, ...over }];
  state.places = [];
  return { state, city, herd: state.herds[0], beside: { q: spot.q + 1, r: spot.r } };
}

test('every island has herds of every kind, on land, apart from each other and from the capitals', () => {
  for (const size of ['small', 'standard', 'large']) {
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = world(seed, size, 'calm');
      assert.deepEqual(problems(state), [], `${size} ${seed}`);
      assert.deepEqual(new Set(state.herds.map(herd => herd.kind)), new Set(HERD_KINDS), `${size} ${seed}`);
      for (const herd of state.herds) for (const city of state.cities) assert.ok(hexDistance(herd.q, herd.r, city.q, city.r) >= 2);
    }
  }
});

test('two hundred days: no kind dies out, they never overrun the island, and they do move house', () => {
  for (const [seed, rival] of [[1, 'none'], [2, 'calm'], [3, 'none']]) {
    const match = world(seed, 'small', rival);
    const { state } = match;
    const land = state.mapCells.filter(cell => cell.terrain !== 'water').length;
    let walked = 0;
    let least = Infinity;
    while (state.turn <= 200) {
      const before = new Map(state.herds.map(herd => [herd.id, key(herd.q, herd.r)]));
      playRound(match);
      walked += state.herds.filter(herd => before.has(herd.id) && before.get(herd.id) !== key(herd.q, herd.r)).length;
      least = Math.min(least, total(state));
      assert.deepEqual(problems(state), [], `seed ${seed}, turn ${state.turn}`);
      assert.ok(total(state) < land * 0.45, `seed ${seed}: ${total(state)} animals on ${land} hexes`);
    }
    assert.ok(least >= 6, `seed ${seed}: down to ${least}`);
    assert.deepEqual(new Set(state.herds.map(herd => herd.kind)), new Set(HERD_KINDS), `seed ${seed}`);
    assert.ok(walked > 60, `seed ${seed}: moved ${walked} times`);
  }
});

test('a match with herds is the same every time, and asks nothing of its dice', () => {
  const play = seed => {
    const match = world(seed);
    for (let i = 0; i < 25; i++) playRound(match);
    return match.state;
  };
  assert.equal(stateHash(play(8)), stateHash(play(8)));
  const { state } = world(8);
  const dice = JSON.stringify(state.dice);
  for (let i = 0; i < 20; i++) stepFauna(state);
  assert.equal(JSON.stringify(state.dice), dice);
  const other = structuredClone(state);
  other.herds[0].size += 1;
  assert.notEqual(stateHash(state), stateHash(other), 'the seal knows of them');
});

test('a soldier who ends the day beside a herd hunts: its city eats and the rest run', () => {
  const { state, city, herd, beside } = meadow();
  const soldier = spawnUnit(state, 'human', 'warrior', beside.q, beside.r);
  const deed = herdDeed(state, soldier);
  assert.deepEqual([deed.deed, deed.city.id, deed.left], ['hunt', city.id, 4]);
  assert.match(deedLine(deed), /meat/);
  const food = city.food;
  const news = stepFauna(state);
  const [hunted] = news.filter(ev => ev.type === 'herd_hunted');
  assert.deepEqual([hunted.unitId, hunted.left, hunted.cityId], [soldier.id, 4, city.id]);
  assert.equal(city.food - food, HERDS.rhea.food);
  assert.ok(hexDistance(state.herds[0].q, state.herds[0].r, beside.q, beside.r) > 1, 'they are off');
  assert.notEqual(key(state.herds[0].q, state.herds[0].r), key(herd.q, herd.r));
});

test('nobody hunts the last two', () => {
  const { state, city, beside } = meadow({ size: SPARED });
  const soldier = spawnUnit(state, 'human', 'warrior', beside.q, beside.r);
  assert.equal(herdDeed(state, soldier).deed, 'spare');
  assert.match(herdLine(state.herds[0]), /two left/);
  assert.equal(herdName(state.herds[0]), 'Rheas');
  const food = city.food;
  assert.ok(!stepFauna(state).some(ev => ev.type === 'herd_hunted'));
  assert.deepEqual([state.herds[0].size, city.food], [SPARED, food]);
});

test('whoever sits down with them tames them, and then they live in the city and feed it', () => {
  const { state, city, beside } = meadow();
  const keeper = spawnUnit(state, 'human', 'worker', beside.q, beside.r);
  for (let day = 1; day <= TAME; day++) {
    assert.equal(herdDeed(state, keeper).left, TAME - day + 1);
    const news = stepFauna(state);
    assert.equal(news.find(ev => ev.type === 'herd_tended')?.care, day);
    assert.equal(news.some(ev => ev.type === 'herd_tamed'), day === TAME);
  }
  assert.equal(state.herds[0].home, city.id);
  // Their own soldiers do not scare or hunt them.
  spawnUnit(state, 'human', 'warrior', state.herds[0].q + 1, state.herds[0].r);
  const food = city.food;
  const news = stepFauna(state);
  assert.deepEqual(news.map(ev => ev.type), ['herd_fed']);
  assert.ok(city.food > food);
  for (let i = 0; i < 30; i++) {
    state.turn += 1;
    stepFauna(state);
  }
  assert.ok(hexDistance(state.herds[0].q, state.herds[0].r, city.q, city.r) <= 2, 'it stays close to home');
  // Taken by the others, the city has no herd.
  city.owner = 'bot';
  stepFauna(state);
  assert.equal(state.herds[0].home, null);
});

test('people scare them less than robots, and nothing scares a capybara much', () => {
  const person = { kind: 'human', unitType: 'warrior' };
  const car = { kind: 'human', unitType: 'car' };
  const robot = { kind: 'bot', unitType: 'robot' };
  const pioneer = { kind: 'human', unitType: 'settler' };
  assert.deepEqual([pioneer, person, car, robot].map(unit => scareReach(unit, 'guanaco')), [0, 1, 2, 2]);
  assert.deepEqual([person, car, robot].map(unit => scareReach(unit, 'capybara')), [1, 1, 1]);
  const { state, herd, beside } = meadow();
  spawnUnit(state, 'bot', 'robot', beside.q + 1, beside.r);
  const news = stepFauna(state);
  assert.equal(news[0].type, 'herd_fled');
  assert.notEqual(key(state.herds[0].q, state.herds[0].r), key(herd.q, herd.r));
});

test('full ones split and the last two of a kind join their own', () => {
  const { state, herd } = meadow({ size: HERDS.rhea.most });
  let split = null;
  for (let i = 0; i < 40 && !split; i++) {
    state.turn += 1;
    split = stepFauna(state).find(ev => ev.type === 'herd_split');
  }
  assert.ok(split);
  assert.equal(total(state), HERDS.rhea.most);
  assert.equal(new Set(state.herds.map(one => one.id)).size, 2);
  const [a, b] = state.herds;
  Object.assign(a, { size: 2, q: herd.q, r: herd.r });
  Object.assign(b, { size: 3 });
  const joined = stepFauna(state).find(ev => ev.type === 'herd_joined');
  assert.equal(joined?.into, b.id);
  assert.equal(state.herds.length, 1);
  assert.equal(herdAt(state, state.herds[0].q, state.herds[0].r), state.herds[0]);
});

test('newHerds changes nothing but what it gives', () => {
  const { state } = world(4);
  const before = JSON.stringify(state.mapCells);
  assert.deepEqual(newHerds(state).map(herd => herd.id), newHerds(state).map(herd => herd.id));
  assert.equal(JSON.stringify(state.mapCells), before);
});

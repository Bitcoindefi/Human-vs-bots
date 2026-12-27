// What the player does to the land by hand (obra.js): the line a Worker follows, the
// signs and flags with the player's words, and the names.
import assert from 'node:assert/strict';
import test from 'node:test';

import { runBarbarianPhase } from './barbarians.js';
import { giveOrder, newMatch, refreshFog, round, spawnUnit, viewOf, play } from './ciclo.js';
import { layPhoto, photoOf } from './foto.js';
import { hexDistance, key, neighbors } from './hex.js';
import { actionFor, bookText, openBook, playBook, readBook, wordFor } from './libro.js';
import { cleanText, drawTo, LINE_MAX, lineBetween, MARKS_MAX, NAME_MAX, nextWork, placeName, planRoad, progressOf, SIGN_MAX, spell, unspell } from './obra.js';
import { stateHash } from './proof.js';
import { newOrder } from './rumbo.js';
import { TOWER_SIGHT } from './terrain-work.js';

const land = cell => cell && cell.terrain !== 'water';

// A world with nobody else, all of it seen, and a Worker by the capital.
function world(seed = 7, { barbarians = false } = {}) {
  const match = newMatch({ seed, size: 'standard', mode: 'world', barbarians });
  const { state } = match;
  const [home] = state.cities;
  const at = neighbors(home.q, home.r).find(({ q, r }) => land(state.mapByKey[key(q, r)]) && !state.humansByPos[key(q, r)]);
  const worker = spawnUnit(state, 'human', 'worker', at.q, at.r);
  for (const cell of state.mapCells) state.fog.human.seen.add(key(cell.q, cell.r));
  refreshFog(state);
  return { match, state, home, worker };
}

const isLine = line => line.every((hex, i) => !i || hexDistance(hex.q, hex.r, line[i - 1].q, line[i - 1].r) === 1);

// Somewhere to go from the capital, this many hexes away.
function goalFrom(state, home, far) {
  return state.mapCells.find(cell => land(cell) && hexDistance(cell.q, cell.r, home.q, home.r) === far && lineBetween(state, home, cell)?.length === far + 1);
}

// Plays a drawn line to its end; how many turns it took.
function follow(match, worker, plan) {
  let order = { ...newOrder(viewOf(match, 'human'), worker), kind: 'work', work: plan.work, line: plan.line };
  for (let turns = 0; turns < 200; turns += 1) {
    for (let guard = 0; guard < 40; guard += 1) {
      const next = nextWork(viewOf(match, 'human'), worker, order);
      if (next.stop) return { turns, stop: next.stop };
      if (next.wait) break;
      assert.ok(giveOrder(match, next.action).ok, JSON.stringify(next.action));
      order = { ...order, hp: worker.hp };
    }
    play(match, round(match));
  }
  return { turns: Infinity, stop: null };
}

test('a drawn road is built hex by hex, and it takes the turns it said', () => {
  for (const [seed, far, work] of [[7, 4, 'road'], [11, 6, 'road'], [23, 9, 'road'], [7, 5, 'fence'], [31, 7, 'fence']]) {
    const { match, state, home, worker } = world(seed);
    for (const unit of state.humans) if (unit !== worker) unit.alive = false;
    state.humansByPos = { [key(worker.q, worker.r)]: worker.id };
    const goal = goalFrom(state, home, far);
    const line = lineBetween(viewOf(match, 'human'), home, goal, { work });
    assert.ok(isLine(line));
    const plan = planRoad(viewOf(match, 'human'), worker, line, work);
    assert.equal(plan.line.length, far + 1);
    // The city has its own streets.
    assert.equal(plan.todo.length, far);
    assert.ok(isLine(plan.path), 'the board draws it in one go');
    assert.deepEqual([plan.path[0].q, plan.path[0].r], [worker.q, worker.r]);
    const { turns, stop } = follow(match, worker, plan);
    assert.equal(stop, 'done');
    assert.equal(turns, plan.turns, `seed ${seed}, ${work}`);
    for (const hex of plan.todo) {
      const cell = state.mapByKey[key(hex.q, hex.r)];
      assert.ok(work === 'road' ? cell.road : cell.improvement === 'fence');
    }
    assert.deepEqual(progressOf(state, plan), { done: far + 1, total: far + 1 });
    assert.equal(planRoad(viewOf(match, 'human'), worker, line, work), null, 'nothing left to do');
  }
});

test('to a single hex the road goes the shortest way, over what is already road', () => {
  const { match, state, home, worker } = world(7);
  const goal = goalFrom(state, home, 6);
  const plan = planRoad(viewOf(match, 'human'), worker, goal);
  assert.ok(isLine(plan.line) && plan.line.length <= 9);
  assert.deepEqual([plan.line[0].q, plan.line.at(-1).q, plan.line.at(-1).r], [worker.q, goal.q, goal.r]);
  for (const hex of plan.line.slice(0, 4)) state.mapByKey[key(hex.q, hex.r)].road = true;
  refreshFog(state);
  const again = planRoad(viewOf(match, 'human'), worker, goal);
  assert.ok(again.todo.length < plan.todo.length && again.turns < plan.turns);
  assert.equal(planRoad(viewOf(match, 'human'), worker, state.mapCells.find(cell => cell.terrain === 'water')), null);
});

test('nobody draws over water, over land they have not seen or over a rival\'s', () => {
  const match = newMatch({ seed: 5, size: 'small', rival: 'balanced', barbarians: false });
  const { state } = match;
  const view = viewOf(match, 'human');
  const [home] = state.cities;
  const sea = state.mapCells.find(cell => cell.terrain === 'water' && view.mapByKey[key(cell.q, cell.r)]);
  if (sea) assert.equal(lineBetween(view, home, sea), null);
  const unseen = state.mapCells.find(cell => land(cell) && !view.mapByKey[key(cell.q, cell.r)]);
  assert.equal(lineBetween(view, home, unseen), null);
  const line = [{ q: home.q, r: home.r }];
  assert.equal(drawTo(view, line, unseen), line);
  const near = neighbors(home.q, home.r).map(({ q, r }) => state.mapByKey[key(q, r)]).find(land);
  near.owner = 'bot';
  assert.equal(drawTo(viewOf(match, 'human'), line, near), line);
});

test('a road goes on over a mended bridge, and never over the water beside it', () => {
  const { state, home } = world(7);
  const wet = state.mapCells.find(cell => cell.terrain === 'water' && neighbors(cell.q, cell.r).filter(({ q, r }) => land(state.mapByKey[key(q, r)])).length > 1);
  const [from, to] = neighbors(wet.q, wet.r).map(({ q, r }) => state.mapByKey[key(q, r)]).filter(land);
  const line = [{ q: from.q, r: from.r }];
  assert.equal(drawTo(state, line, wet), line);
  wet.road = true;
  const over = drawTo(state, drawTo(state, line, wet), to);
  assert.deepEqual(over.map(({ q, r }) => key(q, r)), [from, wet, to].map(({ q, r }) => key(q, r)));
  assert.deepEqual(progressOf(state, { line: [wet], work: 'road' }), { done: 1, total: 1 });
  assert.ok(home);
});

test('the hand draws hex after hex, rubs out what it goes back over, and closes a ring', () => {
  const { state, home } = world(7);
  const [a, b, c, d, e, f] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]].map(([q, r]) => ({ q: home.q + q, r: home.r + r }));
  for (const hex of [a, b, c, d, e, f]) Object.assign(state.mapByKey[key(hex.q, hex.r)], { terrain: 'plains', owner: 'neutral', improvement: null });
  let line = drawTo(state, [], a, { work: 'fence' });
  assert.deepEqual(line, [a]);
  for (const hex of [b, c]) line = drawTo(state, line, hex, { work: 'fence' });
  assert.deepEqual(line, [a, b, c]);
  assert.equal(drawTo(state, line, c, { work: 'fence' }), line, 'standing still draws nothing');
  assert.deepEqual(drawTo(state, line, b, { work: 'fence' }), [a, b]);
  for (const hex of [d, e, f]) line = drawTo(state, line, hex, { work: 'fence' });
  assert.equal(drawTo(state, line, a, { work: 'fence' }), line, 'the ring closes and nothing is lost');
  assert.deepEqual(drawTo(state, line, b, { work: 'fence', tap: true }), [a, b], 'a tap on the line cuts it there');
  // A hand that went too fast: the gap is filled in, and it is still one line.
  const goal = goalFrom(state, home, 5);
  const quick = drawTo(state, [a], goal);
  assert.ok(isLine(quick) && quick.length > 3 && quick.at(-1).q === goal.q);
  assert.ok(drawTo(state, Array.from({ length: LINE_MAX }, (_, i) => ({ q: i, r: 0 })), { q: LINE_MAX, r: 0 }).length <= LINE_MAX);
});

test('one of its own standing on the line is worked around, and waited for at the end', () => {
  const { match, state, home, worker } = world(7);
  for (const unit of state.humans) if (unit !== worker) unit.alive = false;
  state.humansByPos = { [key(worker.q, worker.r)]: worker.id };
  const plan = planRoad(viewOf(match, 'human'), worker, goalFrom(state, home, 4));
  const at = plan.todo.at(-2);
  spawnUnit(state, 'human', 'warrior', at.q, at.r);
  refreshFog(state);
  const order = { ...newOrder(viewOf(match, 'human'), worker), kind: 'work', work: 'road', line: plan.line };
  let next = null;
  for (let turns = 0; turns < 30 && !next?.taken; turns += 1) {
    for (next = nextWork(viewOf(match, 'human'), worker, order); next.action; next = nextWork(viewOf(match, 'human'), worker, order)) assert.ok(giveOrder(match, next.action).ok);
    play(match, round(match));
  }
  assert.deepEqual(next, { wait: true, taken: at });
  assert.equal(progressOf(state, plan).done, plan.line.length - 1);
});

test('somebody who comes into view stops the Worker, and the line is still there to go on with', () => {
  const { match, state, home, worker } = world(7);
  const plan = planRoad(viewOf(match, 'human'), worker, goalFrom(state, home, 5));
  const order = { ...newOrder(viewOf(match, 'human'), worker), kind: 'work', work: 'road', line: plan.line };
  const at = neighbors(worker.q, worker.r).map(({ q, r }) => state.mapByKey[key(q, r)]).find(cell => land(cell) && !state.humansByPos[key(cell.q, cell.r)] && !(cell.q === home.q && cell.r === home.r));
  state.barbarians = [{ id: 99, kind: 'barbarian', unitType: 'raider', q: at.q, r: at.r, hp: 70, hpMax: 70, alive: true }];
  state.barbariansByPos = { [key(at.q, at.r)]: 99 };
  assert.equal(nextWork(viewOf(match, 'human'), worker, order).stop, 'enemy');
  assert.ok(planRoad(viewOf(match, 'human'), worker, plan.line));
});

test('a watchtower sees further than anybody, and goes on seeing', () => {
  const { match, state, home, worker } = world(7);
  state.fog = null;
  refreshFog(state);
  const at = { q: worker.q, r: worker.r };
  const seen = () => [...state.fog.human.visible].filter(k => hexDistance(...k.split(',').map(Number), at.q, at.r) === TOWER_SIGHT).length;
  const before = seen();
  assert.ok(giveOrder(match, { type: 'improve', unitId: worker.id, improvement: 'tower' }).ok);
  for (let i = 0; i < 3; i += 1) play(match, round(match));
  const all = state.mapCells.filter(cell => hexDistance(cell.q, cell.r, at.q, at.r) === TOWER_SIGHT).length;
  assert.equal(seen(), all);
  assert.ok(all > before);
  // It needs nobody up there.
  worker.alive = false;
  delete state.humansByPos[key(at.q, at.r)];
  refreshFog(state);
  assert.equal(seen(), all);
  assert.ok(home);
});

test('raiders go around a fence, and leave alone a city with one all around', () => {
  const { state, home } = world(7, { barbarians: true });
  const ring = neighbors(home.q, home.r).map(({ q, r }) => state.mapByKey[key(q, r)]).filter(land);
  const far = state.mapCells.filter(cell => land(cell) && lineBetween(state, home, cell)).sort((a, b) => hexDistance(b.q, b.r, home.q, home.r) - hexDistance(a.q, a.r, home.q, home.r))[0];
  const ride = turns => {
    state.barbarianInfo.planted = true;
    state.camps = [{ id: 500, q: far.q, r: far.r, hp: 40, hpMax: 40, lastSpawnTurn: 1, cleared: false }];
    state.barbarians = [];
    let plundered = 0;
    for (let turn = 10; turn < 10 + turns; turn += 1) {
      state.turn = turn;
      plundered += runBarbarianPhase(state, { turn }).filter(ev => ev.type === 'plundered').length;
      for (const raider of state.barbarians) assert.notEqual(state.mapByKey[key(raider.q, raider.r)].improvement, 'fence');
    }
    return plundered;
  };
  // Nobody at home: they do as they please.
  for (const unit of state.humans) unit.alive = false;
  state.humansByPos = {};
  assert.ok(ride(40) > 0);
  // Two hexes away, every hex of land: the city works its own as before.
  const around = state.mapCells.filter(cell => land(cell) && hexDistance(cell.q, cell.r, home.q, home.r) === 2);
  for (const cell of around) cell.improvement = 'fence';
  assert.equal(ride(40), 0);
  assert.ok(ring.length);
});

test('what the player writes is one line, seen, and never longer than it may', () => {
  assert.equal(cleanText('  Paso \n del\tOso  '), 'Paso del Oso');
  assert.equal(cleanText('a\u202egnp.exe\u0000\u200b'), 'agnp.exe');
  assert.equal([...cleanText('\u{1f43b}'.repeat(80))].length, SIGN_MAX);
  assert.equal(cleanText('<img src=x onerror=alert(1)>', NAME_MAX), '<img src=x onerr');
  assert.equal(cleanText(null), '');
  for (const text of ['Paso del Oso', '\u00d1and\u00fa', '<b>&"\'</b>', '\u{1f43b} caf\u00e9', '', 'a_41', ';. ,:']) {
    assert.match(spell(text), /^[a-z0-9_]*$/);
    assert.equal(unspell(spell(text)), text);
  }
  for (const bad of ['A', '_4', '_zz', '_ff', 'a b', '_c3']) assert.equal(unspell(bad), null, bad);
});

test('signs, flags and names are orders of the book, one word each', () => {
  const orders = [
    { type: 'sign', unitId: 12, text: 'Paso del Oso' },
    { type: 'flag', q: 3, r: -4, text: '' },
    { type: 'flag', q: -3, r: 4, text: 'Ac\u00e1, \u00bfno?' },
    { type: 'unmark', q: 3, r: -4 },
    { type: 'rename', id: 5, name: 'Pueblo Chico' },
    { type: 'rename', id: 5, name: '' },
  ];
  const words = orders.map(wordFor);
  assert.deepEqual([words[1], words[3], words[5]], ['b:3,-4,', 'd:3,-4', 'n5']);
  for (const word of words) assert.match(word, /^[a-z]\d*(:[a-z0-9_,-]+)?$/);
  assert.deepEqual(words.map(actionFor), orders);
  for (const bad of ['b:3,-4,_zz', 'b:3', 'd:3', 'd:3,4,5', 'n', 'n5:A', 's12:a,b']) assert.equal(actionFor(bad), null, bad);
});

test('a sign takes a Worker its day; a flag goes anywhere the player has seen; both come down', () => {
  const { match, state, home, worker } = world(7);
  assert.equal(giveOrder(match, { type: 'sign', unitId: state.humans[0].id, text: 'Hola' }).reason, 'not-a-worker');
  assert.equal(giveOrder(match, { type: 'sign', unitId: worker.id, text: '' }).reason, 'bad-text');
  assert.equal(giveOrder(match, { type: 'sign', unitId: worker.id, text: 'x'.repeat(SIGN_MAX + 1) }).reason, 'bad-text');
  assert.ok(giveOrder(match, { type: 'sign', unitId: worker.id, text: 'La Ca\u00f1ada' }).ok);
  assert.deepEqual(state.signs, [{ q: worker.q, r: worker.r, text: 'La Ca\u00f1ada', side: 'human' }]);
  assert.equal(worker.acted, true);
  assert.equal(giveOrder(match, { type: 'sign', unitId: worker.id, text: 'Otro' }).reason, 'already-acted');
  // Its words can be changed from afar, and it is still a sign.
  assert.ok(giveOrder(match, { type: 'flag', q: worker.q, r: worker.r, text: 'El Ba\u00f1ado' }).ok);
  assert.deepEqual(state.signs.map(mark => [mark.text, !!mark.flag]), [['El Ba\u00f1ado', false]]);
  assert.deepEqual(placeName(state, worker.q, worker.r + 1), { text: 'El Ba\u00f1ado', dist: 1 });
  assert.equal(placeName(state, worker.q + 9, worker.r), null);
  assert.ok(giveOrder(match, { type: 'flag', q: home.q, r: home.r, text: '' }).ok);
  state.fog.human.seen.delete(key(state.mapCells[0].q, state.mapCells[0].r));
  assert.equal(giveOrder(match, { type: 'flag', q: state.mapCells[0].q, r: state.mapCells[0].r, text: '' }).reason, 'unseen');
  assert.ok(giveOrder(match, { type: 'unmark', q: home.q, r: home.r }).ok);
  assert.equal(giveOrder(match, { type: 'unmark', q: home.q, r: home.r }).reason, 'no-mark');
  const free = state.mapCells.filter(cell => state.fog.human.seen.has(key(cell.q, cell.r)));
  for (let i = 0; state.signs.length < MARKS_MAX; i += 1) giveOrder(match, { type: 'flag', q: free[i].q, r: free[i].r, text: '' });
  assert.equal(giveOrder(match, { type: 'flag', q: free.at(-1).q, r: free.at(-1).r, text: '' }).reason, 'too-many');
});

test('cities and people take the name the player gives them, and give it back', () => {
  const { match, state, home, worker } = world(7);
  const was = home.name;
  assert.ok(giveOrder(match, { type: 'rename', id: home.id, name: 'Villa Mate' }).ok);
  assert.equal(home.name, 'Villa Mate');
  assert.ok(giveOrder(match, { type: 'rename', id: worker.id, name: 'Rulo' }).ok);
  assert.equal(worker.name, 'Rulo');
  assert.equal(worker.acted, false, 'a name costs nothing');
  assert.equal(giveOrder(match, { type: 'rename', id: 12345, name: 'X' }).reason, 'no-one');
  assert.equal(giveOrder(match, { type: 'rename', id: worker.id, name: 'x'.repeat(NAME_MAX + 1) }).reason, 'bad-text');
  assert.ok(giveOrder(match, { type: 'rename', id: home.id, name: '' }).ok);
  assert.equal(home.name, was);
  assert.ok(giveOrder(match, { type: 'rename', id: worker.id, name: '' }).ok);
  assert.equal('name' in worker, false);
  state.cities.push({ ...home, id: 777, name: 'Lagunita' });
  assert.equal(giveOrder(match, { type: 'rename', id: home.id, name: 'Lagunita' }).reason, 'taken');
});

test('words, names and works are in the saved match, in its photo and in its hash', () => {
  const { match, state, home, worker } = world(7);
  // Only what an order can do: this one is played again from nothing.
  const clean = newMatch({ seed: 7, size: 'standard', mode: 'world', barbarians: false });
  const book = openBook(clean, { clock: () => 1.8e9 });
  const [city] = clean.state.cities;
  const before = stateHash(clean.state);
  assert.ok(giveOrder(clean, { type: 'rename', id: city.id, name: 'Ca\u00f1ada <b>9</b>'.slice(0, NAME_MAX) }).ok);
  assert.ok(giveOrder(clean, { type: 'rename', id: clean.state.humans[1].id, name: 'La Turca' }).ok);
  assert.ok(giveOrder(clean, { type: 'flag', q: city.q, r: city.r + 1, text: 'Ac\u00e1 \u{1f43b}' }).ok);
  play(clean, round(clean));
  assert.notEqual(stateHash(clean.state), before);
  const { file, trouble } = readBook(bookText(book));
  assert.equal(trouble, undefined);
  const again = playBook(file);
  assert.equal(again.trouble, null);
  assert.equal(stateHash(again.match.state), stateHash(clean.state));
  assert.deepEqual(again.match.state.signs, clean.state.signs);
  assert.equal(again.match.state.humans[1].name, 'La Turca');
  // A sign in a file with more letters than it may have is not a match any more.
  const long = JSON.parse(JSON.stringify(file));
  long.turns[0] = long.turns[0].replace(/b:(\S+),/, `b:$1,${'a'.repeat(60)}`);
  assert.equal(playBook(long).trouble, 'touched');
  // The photo of the turn.
  giveOrder(match, { type: 'flag', q: home.q, r: home.r, text: 'Casa' });
  state.mapByKey[key(worker.q, worker.r)].improvement = 'tower';
  refreshFog(state);
  const photo = JSON.parse(JSON.stringify(photoOf(state)));
  const other = newMatch({ seed: 7, size: 'standard', mode: 'world', barbarians: false });
  layPhoto(other, photo);
  assert.deepEqual(other.state.signs, state.signs);
  assert.equal(stateHash(other.state), stateHash(state));
});

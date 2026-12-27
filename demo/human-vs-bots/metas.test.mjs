// The goals of a world: one idea at a time, nobody insists, and what got done
// stays written with its turn (metas.js).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createMatch, playRound } from './turn.js';
import { addCity } from './rules.js';
import { aimHow, aimText, CAMPS_BACK, closeWorldTurn, GOAL_IDS, IDEA_REST, IDEA_TURNS, roadGroups, worldFavour, worldGoal, worldIdea, worldRecord } from './metas.js';
import { play, round, spawnUnit } from './ciclo.js';
import { foundCityBlocker } from './empire.js';
import { hexDistance, key } from './hex.js';
import { landOf } from './mundo.js';
import { PEOPLE } from './voces.js';
import { setLanguage, TEXTS } from './textos.js';

const start = (seed = 3, rival = 'none') => createMatch(seed, 'small', { mode: 'world', styles: { human: 'calm', bot: rival } }).state;
const close = state => { state.turn += 1; return closeWorldTurn(state); };
const ids = (news, type = 'goal') => news.filter(ev => ev.type === type).map(ev => ev.id);

// One more city of the player's, somewhere legal.
function settle(state, pop = 1) {
  const cell = landOf(state).find(c => !foundCityBlocker(state.mapByKey, state.cities, c.q, c.r, 'human'));
  const city = addCity(state, 'human', cell.q, cell.r);
  city.pop = pop;
  return city;
}

// Lays road from one city to another, over land.
function lay(state, from, to) {
  let at = from;
  for (let guard = 0; guard < 60 && (at.q !== to.q || at.r !== to.r); guard++) {
    at = state.mapCells.filter(c => c.terrain !== 'water' && hexDistance(c.q, c.r, at.q, at.r) === 1)
      .sort((a, b) => hexDistance(a.q, a.r, to.q, to.r) - hexDistance(b.q, b.r, to.q, to.r))[0];
    at.road = true;
  }
}

test('a match has no goals of this kind', () => {
  const { state } = createMatch(3, 'small');
  assert.deepEqual([state.world, closeWorldTurn(state), worldGoal(state), worldRecord(state)], [null, [], null, []]);
});

test('every goal has somebody who says it, in both languages, and no hole is left empty', () => {
  const state = start();
  for (const id of GOAL_IDS) {
    for (const part of ['', '.ask', '.brief', '.done']) {
      if (['.ask', '.brief'].includes(part) && ['hundred', 'twohundred', 'year'].includes(id)) continue;
      assert.ok(TEXTS[`aim.${id}${part}`], `aim.${id}${part}`);
      // A phone has two lines of some 26 letters.
      if (part === '.brief') for (const line of TEXTS[`aim.${id}${part}`]) assert.ok(line.length <= 48, line);
    }
  }
  const seen = new Set();
  for (let i = 0; i < 30; i++) for (const ev of close(state)) if (ev.id) seen.add(ev.who);
  for (const who of seen) assert.ok(PEOPLE[who], who);
  setLanguage('es');
  try {
    assert.equal(aimText({ id: 'road', place: 'Haven', other: 'Brightwater' }, 'done'), 'Puerto Alba y Aguaclara ya tienen su camino. Se llega en nada.');
    assert.equal(aimText({ type: 'camps_back' }), 'Humo a lo lejos. Volvieron los saqueadores.');
  } finally {
    setLanguage('en');
  }
  assert.equal(aimHow({ id: 'ten', have: 4, need: 10 }), '4 of 10');
  assert.equal(aimHow({ id: 'island', have: 62, need: 100 }), '62% of 100%');
  assert.equal(aimHow({ id: 'beacon', have: 0, need: 1 }), '');
});

test('one idea at a time; done, it is told once, written with its turn, and the next one waits a little', () => {
  const state = start();
  const first = close(state);
  assert.deepEqual(first.map(ev => [ev.type, ev.id, ev.who]), [['idea', 'neighbours', 'tomas']]);
  assert.deepEqual([worldGoal(state).have, worldGoal(state).need], [1, 2]);
  const town = settle(state);
  const second = close(state);
  assert.deepEqual(second.map(ev => [ev.type, ev.id, ev.place]), [['goal', 'neighbours', town.name]]);
  assert.deepEqual([second[0].q, second[0].r], [town.q, town.r], 'it says where to look');
  assert.equal(worldGoal(state), null);
  assert.deepEqual(worldRecord(state), [{ id: 'neighbours', turn: 3, place: town.name, other: null }]);
  const quiet = [];
  for (let i = 0; i < IDEA_REST; i++) quiet.push(...close(state));
  assert.equal(ids(quiet, 'idea').length, 1);
  assert.deepEqual(ids(quiet), [], 'never told twice');
});

test('whoever the player is does not bring news to themselves', () => {
  for (const person of ['alba', 'bruno', 'ines', 'tomas']) {
    const state = start();
    state.person = person;
    const told = [];
    for (let i = 0; i < 90; i++) {
      told.push(...close(state));
      if (worldGoal(state)) assert.notEqual(worldGoal(state).who, person);
      if (i === 30) settle(state, 10);
    }
    assert.ok(told.length > 3);
    assert.ok(told.every(ev => PEOPLE[ev.who] && ev.who !== person), person);
  }
});

test('nobody insists: an idea left alone gives way to another, and comes back when there is no other', () => {
  const state = start();
  close(state);
  const [asked] = [worldIdea(state).id];
  const later = [];
  for (let i = 0; i < IDEA_TURNS + IDEA_REST; i++) later.push(...close(state));
  const next = worldIdea(state).id;
  assert.notEqual(next, asked);
  assert.deepEqual(ids(later, 'idea'), [next], 'and it is said once, not every turn');
  assert.ok(state.world.shelved.includes(asked));
  // Dropped or not, it counts the day it gets done.
  settle(state);
  assert.deepEqual(ids(close(state)), ['neighbours']);
  assert.ok(!state.world.shelved.includes(asked));
});

test('two cities joined by road, and then all of them', () => {
  const state = start();
  const [capital] = state.cities;
  const second = settle(state);
  close(state);
  assert.deepEqual(roadGroups(state).map(group => group.length), [1, 1]);
  lay(state, capital, second);
  const [group] = roadGroups(state);
  assert.equal(group.length, 2);
  const told = close(state).find(ev => ev.id === 'road');
  assert.deepEqual([told.type, new Set([told.place, told.other])], ['goal', new Set([capital.name, second.name])]);
  const third = settle(state);
  assert.ok(!ids(close(state)).includes('roads'), 'one is missing');
  lay(state, second, third);
  assert.ok(ids(close(state)).includes('roads'));
});

test('the whole island, a city of ten, the four trades, the last camp and the Beacon', () => {
  const state = start();
  const [capital] = state.cities;
  close(state);
  // The island: all the land one can walk to, islets aside.
  assert.ok(!worldRecord(state).some(entry => entry.id === 'island'));
  state.fog.human.seen = new Set(Object.keys(state.mapByKey));
  assert.ok(ids(close(state)).includes('island'));
  capital.pop = 10;
  const ten = close(state).find(ev => ev.id === 'ten');
  assert.equal(ten.place, capital.name);
  const land = state.mapCells.filter(c => c.terrain !== 'water' && !state.humansByPos[key(c.q, c.r)]);
  assert.equal(worldRecord(state).some(entry => entry.id === 'trades'), false);
  spawnUnit(state, 'human', 'worker', land[0].q, land[0].r);
  assert.ok(ids(close(state)).includes('trades'), 'a pioneer, a warrior, a car and now a worker');
  // Nobody cleared anything yet: an island without camps is no feat.
  state.barbarianInfo = { planted: true };
  assert.ok(!ids(close(state)).includes('camps'));
  state.world.cleared = 1;
  assert.ok(ids(close(state)).includes('camps'));
  state.beacons.human = { cityId: capital.id, turnsLeft: 5 };
  assert.equal(close(state).find(ev => ev.id === 'beacon').place, capital.name);
});

test('the finds, the bridge, the islet, the lights and the favours count too', () => {
  const state = start();
  close(state);
  state.world.visits = 5;
  assert.ok(ids(close(state)).includes('finds'));
  const { bridge, islet } = state.mapInfo.crossing;
  assert.ok(!worldRecord(state).some(entry => entry.id === 'bridge'));
  state.mapByKey[key(bridge.q, bridge.r)].road = true;
  assert.ok(ids(close(state)).includes('bridge'));
  const city = addCity(state, 'human', islet[0].q, islet[0].r);
  assert.equal(close(state).find(ev => ev.id === 'islet').place, city.name);
  for (const place of state.places.slice(0, 3)) Object.assign(place, { state: 'done', by: 'human', lit: true, turn: state.turn });
  assert.ok(ids(close(state)).includes('lights'));
  state.world.favoursDone = 10;
  assert.ok(ids(close(state)).includes('favours'));
});

test('a world that goes on: never more than twelve turns without something new to do, even for whoever does nothing', () => {
  for (const [seed, rival, lazy] of [[3, 'none', false], [8, 'calm', false], [12, 'none', true]]) {
    const match = createMatch(seed, 'small', { mode: 'world', styles: { human: 'balanced', bot: rival } });
    const { tell, state } = match;
    const came = [1];
    const asked = new Set();
    match.tell = (news, data) => {
      tell(news, data);
      for (const ev of news === 'world' ? data.news : []) {
        const again = ev.type === 'idea' && asked.has(ev.id);
        if (ev.type === 'idea') asked.add(ev.id);
        if (['idea', 'favour', 'place', 'camps_back'].includes(ev.type) && !again) came.push(state.turn);
        assert.doesNotMatch(aimText(ev, ['goal', 'favour_done'].includes(ev.type) ? 'done' : 'ask'), /  |^ | [.,?]|undefined|null|\{/, ev.id);
      }
    };
    for (let i = 0; i < 160; i++) {
      if (lazy) play(match, round(match));
      else playRound(match);
      const favour = worldFavour(state);
      if (favour) assert.deepEqual(worldGoal(state), favour, 'whoever waits goes first');
    }
    const gaps = came.slice(1).map((turn, i) => turn - came[i]);
    assert.ok(Math.max(...gaps, state.turn - came.at(-1)) <= 12, `seed ${seed}: ${gaps.join()}`);
    if (!lazy) assert.ok(state.world.favoursDone >= 4, `${state.world.favoursDone}`);
  }
});

test('the raiders leave you alone for a while after the last camp, and come back once', () => {
  const state = start();
  state.barbarianInfo = { planted: true };
  state.camps = [];
  let quiet = 0;
  while (state.barbarianInfo.planted && quiet < 200) { close(state); quiet += 1; }
  assert.equal(quiet, CAMPS_BACK + 1);
  state.barbarianInfo = { planted: true };
  state.camps = [{ id: 1, q: 0, r: 0 }];
  assert.deepEqual(close(state).filter(ev => ev.type === 'camps_back').map(ev => ev.who), ['bruno']);
  assert.ok(!close(state).some(ev => ev.type === 'camps_back'));
});

test('the world is plain data, and played along it finds something to do for a long time', () => {
  const match = createMatch(4, 'small', { mode: 'world', styles: { human: 'balanced' } });
  const ideas = [];
  const { tell } = match;
  match.tell = (news, data) => {
    tell(news, data);
    if (news === 'world') ideas.push(...data.news);
  };
  for (let t = 0; t < 110; t++) playRound(match);
  assert.deepEqual(JSON.parse(JSON.stringify(match.state.world)), match.state.world);
  // Every line said on the way has its cities in it.
  for (const ev of ideas) if (ev.id) assert.doesNotMatch(aimText(ev, ev.type === 'goal' ? 'done' : 'ask'), /  |^ | [.,?]|undefined|\{/, ev.id);
  const done = worldRecord(match.state);
  assert.ok(done.length >= 8, done.map(entry => entry.id).join());
  assert.deepEqual(done.map(entry => entry.turn), done.map(entry => entry.turn).sort((a, b) => a - b));
  assert.ok(done.some(entry => entry.id === 'hundred' && entry.turn === 101));
  assert.equal(new Set(ids(ideas)).size, ids(ideas).length);
});

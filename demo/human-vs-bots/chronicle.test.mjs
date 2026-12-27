import test from 'node:test';
import assert from 'node:assert/strict';

import { createChronicle, kindForEvent, LOG_FILTERS, lossTone, matchesFilter, normalizeFilter, normalizeKind, toastWorthy } from './chronicle.js';

test('entries are grouped by turn, newest turn and newest entry first', () => {
  const c = createChronicle();
  c.add({ text: 'a', turn: 1, kind: 'move' });
  c.add({ text: 'b', turn: 1, kind: 'combat' });
  c.add({ text: 'c', turn: 2, kind: 'city' });
  c.add({ text: 'd', turn: 3, kind: 'research' });
  const groups = c.groups();
  assert.deepEqual(groups.map(g => g.turn), [3, 2, 1]);
  assert.deepEqual(groups[2].entries.map(e => e.text), ['b', 'a']);
});

test('filters: combat, cities (with the Beacon), research (with the Beacon)', () => {
  const c = createChronicle();
  for (const kind of ['move', 'combat', 'city', 'research', 'beacon', 'turn', 'system']) c.add({ text: kind, kind, turn: 1 });
  assert.deepEqual(c.list('combat').map(e => e.kind), ['combat']);
  assert.deepEqual(c.list('cities').map(e => e.kind).sort(), ['beacon', 'city']);
  assert.deepEqual(c.list('research').map(e => e.kind).sort(), ['beacon', 'research']);
  assert.equal(c.list('all').length, 7);
  assert.deepEqual(c.counts(), { all: 7, combat: 1, cities: 2, research: 2, goals: 0 });
});

test('a filtered view drops empty turns', () => {
  const c = createChronicle();
  c.add({ text: 'walk', kind: 'move', turn: 1 });
  c.add({ text: 'hit', kind: 'combat', turn: 2 });
  assert.deepEqual(c.groups('combat').map(g => g.turn), [2]);
});

test('the chronicle keeps at most `limit` entries, dropping the oldest', () => {
  const c = createChronicle({ limit: 3 });
  for (let i = 1; i <= 5; i++) c.add({ text: `e${i}`, turn: i });
  assert.equal(c.size, 3);
  assert.deepEqual(c.list().map(e => e.text), ['e5', 'e4', 'e3']);
});

test('what you got done in a world stays however long it is, with its turn and who told it', () => {
  const c = createChronicle({ limit: 5 });
  c.add({ text: 'We have neighbours', kind: 'goal', side: 'human', turn: 3, who: 'tomas' });
  for (let i = 4; i < 400; i++) c.add({ text: `e${i}`, kind: 'move', turn: i });
  c.add({ text: 'A whole year', kind: 'goal', turn: 366, who: 'alba' });
  assert.equal(c.size, 5);
  assert.deepEqual(c.groups('goals').map(g => [g.turn, g.entries[0].text, g.entries[0].who]), [[366, 'A whole year', 'alba'], [3, 'We have neighbours', 'tomas']]);
  assert.ok(toastWorthy({ kind: 'goal' }));
  // Nothing but goals: they still have to fit.
  const only = createChronicle({ limit: 2 });
  for (let i = 1; i <= 4; i++) only.add({ text: `g${i}`, kind: 'goal', turn: i });
  assert.deepEqual(only.list().map(e => e.text), ['g4', 'g3']);
});

test('unknown kinds, sides, tones and filters fall back safely', () => {
  const c = createChronicle();
  const e = c.add({ text: 7, kind: 'weird', side: 'aliens', tone: 'loud', turn: 'x' });
  assert.equal(e.text, '7');
  assert.equal(e.kind, 'system');
  assert.equal(e.side, null);
  assert.equal(e.tone, '');
  assert.equal(e.turn, 0);
  assert.equal(normalizeKind('combat'), 'combat');
  assert.equal(normalizeFilter('nope'), 'all');
  assert.equal(normalizeFilter('toString'), 'all');
  assert.ok(matchesFilter({ kind: 'move' }, 'nope'));
  assert.ok(Object.isFrozen(LOG_FILTERS));
});

test('rules events map to log kinds', () => {
  assert.equal(kindForEvent('moved'), 'move');
  assert.equal(kindForEvent('work_started'), 'work');
  assert.equal(kindForEvent('improved'), 'work');
  assert.equal(kindForEvent('work_stopped'), 'work');
  assert.ok(matchesFilter({ kind: 'work' }, 'cities'), 'workers show under Cities');
  assert.ok(!matchesFilter({ kind: 'work' }, 'combat'));
  assert.equal(kindForEvent('attacked'), 'combat');
  assert.equal(kindForEvent('besieged'), 'combat');
  assert.equal(kindForEvent('destroyed'), 'combat');
  assert.equal(kindForEvent('captured'), 'city');
  assert.equal(kindForEvent('founded'), 'city');
  assert.equal(kindForEvent('conquered'), 'city');
  assert.equal(kindForEvent('razed'), 'city');
  assert.equal(kindForEvent('beacon_lost'), 'beacon');
  assert.equal(kindForEvent('something'), 'system');
});

test('only key events become toasts', () => {
  assert.ok(toastWorthy({ kind: 'combat' }));
  assert.ok(toastWorthy({ kind: 'city' }));
  assert.ok(toastWorthy({ kind: 'beacon' }));
  assert.ok(toastWorthy({ kind: 'research' }));
  assert.ok(!toastWorthy({ kind: 'move' }));
  assert.ok(!toastWorthy({ kind: 'system' }));
});

test('clear empties the chronicle', () => {
  const c = createChronicle();
  c.add({ text: 'x' });
  c.clear();
  assert.equal(c.size, 0);
  assert.deepEqual(c.groups(), []);
});

test('losing a unit is bad news whoever did it; only your own kill is good news', () => {
  for (const by of ['bot', 'barbarian', undefined]) assert.equal(lossTone('human', by), 'warn');
  assert.equal(lossTone('bot', 'human'), 'ok');
  assert.equal(lossTone('barbarian', 'human'), 'ok');
  assert.equal(lossTone('bot', 'barbarian'), '');
  assert.equal(lossTone('barbarian', 'bot'), '');
  // Two machines playing each other, seen from the bot side.
  assert.equal(lossTone('bot', 'human', 'bot'), 'warn');
  assert.equal(lossTone('human', 'bot', 'bot'), 'ok');
});

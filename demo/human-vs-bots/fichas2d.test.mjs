// The pieces of the flat map: every one has its portrait printed, whose it is
// shows by its shape, and the ground says how it is doing.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';

import { blockOutline, CITY, createPieces, groundOfPiece, PIECE } from './fichas2d.js';
import { herdSubject, placeSubject, subjectOf } from './retratos.js';
import { sheetOf } from './retratos-hojas.js';
import { PEOPLE } from './voces.js';

// A canvas that only writes down what is asked of it.
function pad() {
  const calls = [];
  return new Proxy({ calls }, {
    get: (own, name) => (name === 'calls' ? calls : name in own ? own[name] : (...args) => calls.push([name, ...args])),
    set: (own, name, value) => { own[name] = value; calls.push([`${name}=`, value]); return true; },
  });
}

globalThis.Image ??= class { set src(value) { this.at = value; } };

test('everybody who can stand on the map has a portrait', () => {
  const subjects = new Set([...Object.keys(PEOPLE), 'unit-raider']);
  for (const owner of ['human', 'bot']) for (const pop of [1, 5, 12]) subjects.add(subjectOf({ id: 1, owner, pop, buildings: ['walls'] }));
  for (const kind of ['guanaco', 'capybara', 'rhea']) subjects.add(herdSubject({ kind, tame: 'human' }));
  for (const kind of ['ruin', 'workshop', 'hermit', 'tower', 'bridge', 'sleeper']) subjects.add(placeSubject({ kind, tale: 'any' }));
  for (const unitType of ['warrior', 'car', 'tank']) subjects.add(subjectOf({ kind: 'human', unitType }));
  for (const unitType of ['robot', 'robot_mk2', 'sentinel', 'settler', 'worker']) subjects.add(subjectOf({ kind: 'bot', unitType }));
  for (const subject of subjects) assert.ok(existsSync(new URL(`../assets/portraits/${sheetOf(subject)}.webp`, import.meta.url)), subject);
});

test('the ground says how somebody is doing', () => {
  const grounds = [{}, { selected: true }, { hpPct: 0.2 }, { working: { improvement: 'farm' } }].map(groundOfPiece);
  assert.equal(new Set(grounds).size, 4);
  assert.equal(groundOfPiece({ selected: true, hpPct: 0.2 }), groundOfPiece({ selected: true }));
});

test('two blocks are never cut alike, and one always comes out the same', () => {
  assert.deepEqual(blockOutline(0, 0, 30, 28, 4), blockOutline(0, 0, 30, 28, 4));
  assert.notDeepEqual(blockOutline(0, 0, 30, 28, 4), blockOutline(0, 0, 30, 28, 5));
  for (const [x, y] of blockOutline(0, 0, 30, 28, 9)) assert.ok(x > -3 && x < 33 && y > -3 && y < 31);
});

test('people, machines and raiders are drawn with different shapes', () => {
  const shapes = ['human', 'bot', 'barbarian'].map(kind => {
    const ctx = pad();
    createPieces({ ctx, invalidate() {} }).drawUnit({ id: 7, kind, unitType: 'warrior', modelId: 'unit-warrior', hpPct: 1 }, { x: 0, y: 0 });
    for (const [name, ...args] of ctx.calls) assert.ok(!args.some(Number.isNaN), `${kind} ${name}`);
    return ctx.calls.filter(([name]) => name === 'fillRect' || name === 'lineTo').map(([name]) => name).join();
  });
  assert.equal(new Set(shapes).size, 3);
  assert.ok(PIECE.w > 0 && CITY.w > PIECE.w);
});

test('a camp that is only remembered has no fire', () => {
  const inks = remembered => {
    const ctx = pad();
    createPieces({ ctx, invalidate() {} }).drawCamp({ id: 1, remembered }, { x: 0, y: 0 }, 30);
    return ctx.calls.filter(([name]) => name === 'fillStyle=').length;
  };
  assert.ok(inks(false) > inks(true));
});

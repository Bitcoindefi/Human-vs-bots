import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fogStatus } from './fog.js';
import { hexToPixelRaw, key } from './hex.js';
import { createEscort, createUncover, PER_STEP } from './uncover.js';

const cells = [];
for (let q = 0; q < 20; q++) for (let r = 0; r < 12; r++) cells.push({ q, r, terrain: 'plains', ...hexToPixelRaw(q, r, 34) });
const all = cells.map(c => key(c.q, c.r));
const fogOf = keys => ({ visible: new Set(keys), seen: new Set(keys) });
const frameOf = (fog, more = {}) => ({
  mapVersion: 1, cells, fog, fogSignature: fog ? `${fog.seen.size}` : '',
  cities: [{ q: 19, r: 11 }], units: [{ q: 0, r: 0 }, { q: 18, r: 11 }],
  camps: [{ q: 17, r: 11 }], campsSignature: 'c', resources: [{ q: 16, r: 11 }], resourcesSignature: 'r',
  works: new Map([['19,10', 'f']]), worksSignature: 'w', ...more,
});
const shownIn = frame => cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown').length;

test('a few new hexes are shown at once, with the frame as it is', () => {
  const u = createUncover();
  const first = frameOf(fogOf(all.slice(0, 30)));
  assert.deepEqual(u.slice(first), { frame: first, more: false });
  const next = frameOf(fogOf(all.slice(0, 60)));
  assert.equal(u.slice(next).frame, next);
});

test('a whole map comes to light over several frames and ends as it is', () => {
  const u = createUncover();
  u.slice(frameOf(fogOf(all.slice(0, 30))));
  const whole = frameOf(null, { fogSignature: '' });
  let known = 30;
  let steps = 0;
  const signatures = new Set();
  for (;;) {
    const { frame, more } = u.slice(whole, { from: cells[0], lastMs: 50 });
    if (!more) { assert.equal(frame, whole); break; }
    const now = shownIn(frame);
    assert.ok(now > known && now - known <= 25, `${known} to ${now}`);
    known = now;
    signatures.add(frame.fogSignature);
    // Nothing stands on a hex that is still covered.
    for (const list of [frame.cities, frame.units, frame.camps, frame.resources]) for (const it of list) assert.notEqual(fogStatus(frame.fog, it.q, it.r), 'unknown');
    for (const k of frame.works.keys()) assert.ok(frame.fog.seen.has(k));
    steps += 1;
    assert.equal(signatures.size, steps);
    assert.ok(steps < 40);
  }
  assert.ok(steps > 4);
  // And it is done: the same frame passes from now on.
  assert.equal(u.slice(whole).more, false);
});

test('quick frames uncover more, and frames that stay slow get the rest at once', () => {
  // ms: how long each frame took, in order; the last value goes on.
  const run = (...ms) => {
    const u = createUncover();
    u.slice(frameOf(fogOf(all.slice(0, 5))));
    let n = 0;
    while (u.slice(frameOf(null), { lastMs: ms[Math.min(n, ms.length - 1)] }).more) n += 1;
    return n;
  };
  assert.ok(run(10) < run(50));
  // Slow even with the fewest hexes: two slices, then all of it.
  assert.equal(run(200), 2);
  // One slow frame alone only makes the next slices smaller.
  assert.ok(run(50, 200, 50) > run(50));
});

test('another map is shown whole from the start', () => {
  const u = createUncover();
  u.slice(frameOf(fogOf(all.slice(0, 5))));
  const other = frameOf(null, { mapVersion: 2 });
  assert.equal(u.slice(other).frame, other);
});

test('while somebody walks the land opens around it, a few hexes per frame', () => {
  const e = createEscort();
  const at = (q, r) => ({ id: 7, q, r });
  const before = frameOf(fogOf(all.filter(k => Number(k.split(',')[0]) < 4)), { fogSignature: 'a' });
  assert.equal(e.follow(before, []), before);
  // The rules already know all of the way, and the walker itself is over there.
  const after = frameOf(fogOf(all.filter(k => Number(k.split(',')[0]) < 11)), { fogSignature: 'b', units: [{ id: 7, q: 8, r: 5 }, { id: 8, q: 9, r: 5 }] });
  let known = shownIn(before);
  for (let i = 0; i < 24; i++) {
    const f = e.follow(after, [at(1, 5)]);
    const now = shownIn(f);
    assert.ok(now - known <= PER_STEP, `${known} to ${now}`);
    known = now;
    assert.deepEqual(f.units.map(u => u.id), [7], 'the walker is always there, the other one not yet');
  }
  const near = known;
  // Standing still in the walk nothing else opens; further on, more does.
  assert.equal(shownIn(e.follow(after, [at(1, 5)])), near);
  for (let i = 0; i < 3; i++) known = shownIn(e.follow(after, [at(5, 5)]));
  assert.ok(known > near);
  // Slow land comes one hex at a time.
  for (let i = 0; i < 5; i++) e.took(60);
  known = shownIn(e.follow(after, [at(6, 5)]));
  for (let i = 0; i < 9; i++) {
    const now = shownIn(e.follow(after, [at(6, 5)]));
    assert.ok(now - known <= 1);
    known = now;
  }
  // When it gets there the rest follows, still bit by bit, and ends as it is.
  let left = 0;
  while (e.follow(after, []) !== after) {
    assert.ok(e.going);
    left += 1;
    assert.ok(left < 200);
  }
  assert.ok(left > 3 && !e.going);
  assert.equal(e.follow(after, [at(8, 5)]), after, 'nothing new to see');
});

test('another map, or no fog, is never held back', () => {
  const e = createEscort();
  e.follow(frameOf(fogOf(all.slice(0, 5))), []);
  const other = frameOf(fogOf(all), { mapVersion: 2, fogSignature: 'z' });
  assert.equal(e.follow(other, [{ id: 1, q: 0, r: 0 }]), other);
});

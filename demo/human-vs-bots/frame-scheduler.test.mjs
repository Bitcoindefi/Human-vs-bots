import assert from 'node:assert/strict';
import test from 'node:test';

import { createFrameScheduler } from './frame-scheduler.js';

function fakeRaf() {
  let id = 0;
  const queue = new Map();
  return {
    raf: fn => { id += 1; queue.set(id, fn); return id; },
    caf: handle => { queue.delete(handle); },
    flush() {
      const pending = [...queue.entries()];
      queue.clear();
      for (const [, fn] of pending) fn(0);
      return pending.length;
    },
    get size() { return queue.size; },
    get requested() { return id; },
  };
}

test('three invalidates make one raf and one render', () => {
  const r = fakeRaf();
  let renders = 0;
  const s = createFrameScheduler({ raf: r.raf, caf: r.caf, render: () => { renders += 1; } });
  s.invalidate();
  s.invalidate();
  s.invalidate();
  assert.equal(r.requested, 1);
  assert.equal(r.flush(), 1);
  assert.equal(renders, 1);
  assert.equal(s.frameCount, 1);
});

test('idle requests no frames', () => {
  const r = fakeRaf();
  let renders = 0;
  createFrameScheduler({ raf: r.raf, caf: r.caf, render: () => { renders += 1; } });
  assert.equal(r.flush(), 0);
  assert.equal(r.requested, 0);
  assert.equal(renders, 0);
});

test('invalidate during render schedules exactly one more frame', () => {
  const r = fakeRaf();
  let renders = 0;
  let s;
  s = createFrameScheduler({
    raf: r.raf,
    caf: r.caf,
    render: () => {
      renders += 1;
      if (renders === 1) { s.invalidate(); s.invalidate(); }
    },
  });
  s.invalidate();
  r.flush();
  assert.equal(r.size, 1);
  r.flush();
  assert.equal(renders, 2);
  assert.equal(r.flush(), 0);
});

test('dispose cancels a pending frame and ignores later invalidates', () => {
  const r = fakeRaf();
  let renders = 0;
  const s = createFrameScheduler({ raf: r.raf, caf: r.caf, render: () => { renders += 1; } });
  s.invalidate();
  s.dispose();
  assert.equal(r.flush(), 0);
  s.invalidate();
  assert.equal(r.flush(), 0);
  assert.equal(renders, 0);
});

test('render info marks back-to-back frames', () => {
  const r = fakeRaf();
  let clock = 0;
  const infos = [];
  const s = createFrameScheduler({ raf: r.raf, caf: r.caf, now: () => clock, render: info => infos.push(info) });
  s.invalidate();
  clock = 16;
  r.flush();
  clock = 20;
  s.invalidate();
  clock = 32;
  r.flush();
  clock = 1000;
  s.invalidate();
  r.flush();
  assert.equal(infos[1].backToBack, true);
  assert.equal(infos[1].time - infos[1].requestedAt, 12);
  assert.equal(infos[2].backToBack, false);
});

test('flush renders at once and cancels the pending frame', () => {
  const r = fakeRaf();
  let renders = 0;
  const s = createFrameScheduler({ raf: r.raf, caf: r.caf, render: () => { renders += 1; } });
  s.invalidate();
  s.flush();
  assert.equal(renders, 1);
  assert.equal(r.flush(), 0);
});

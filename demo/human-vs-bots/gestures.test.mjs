import assert from 'node:assert/strict';
import test from 'node:test';

import { createGestureRecognizer } from './gestures.js';

const DEG = Math.PI / 180;
const mouse = (id, x, y, extra = {}) => ({ id, x, y, button: 0, pointerType: 'mouse', ...extra });
const touch = (id, x, y) => ({ id, x, y, button: 0, pointerType: 'touch' });
const types = list => list.map(i => i.type);

function threeD() {
  const g = createGestureRecognizer();
  g.setCapabilities({ rotate: true, tilt: true });
  return g;
}

test('a click under 6 px is one tap', () => {
  const g = createGestureRecognizer();
  assert.deepEqual(g.down(mouse(1, 100, 100)), []);
  assert.deepEqual(g.move(mouse(1, 103, 102)), []);
  const out = g.up(mouse(1, 103, 102));
  assert.deepEqual(out, [{ type: 'tap', x: 103, y: 102 }]);
});

test('a drag pans and never taps', () => {
  const g = createGestureRecognizer();
  g.down(mouse(1, 100, 100));
  const a = g.move(mouse(1, 110, 100));
  assert.deepEqual(types(a), ['start', 'pan']);
  assert.equal(a[1].dx, 10);
  const b = g.move(mouse(1, 115, 90));
  assert.deepEqual(b, [{ type: 'pan', dx: 5, dy: -10, x: 115, y: 90 }]);
  assert.deepEqual(types(g.up(mouse(1, 115, 90))), ['end']);
});

test('mouse right drag rotates and tilts in 3D, no pan; ignored in 2D', () => {
  const g = threeD();
  g.down(mouse(1, 100, 100, { button: 2 }));
  const out = g.move(mouse(1, 120, 110, { button: 2 }));
  assert.deepEqual(types(out), ['start', 'rotate', 'tilt']);
  assert.ok(Math.abs(out[1].delta - 20 * 0.3 * DEG) < 1e-12);
  assert.ok(Math.abs(out[2].delta - 10 * 0.25 * DEG) < 1e-12);
  assert.ok(!types(g.up(mouse(1, 120, 110))).includes('tap'));

  const flat = createGestureRecognizer();
  flat.down(mouse(1, 100, 100, { button: 2 }));
  assert.deepEqual(types(flat.move(mouse(1, 130, 100))), ['start']);
  assert.deepEqual(types(flat.up(mouse(1, 130, 100))), ['end']);
});

test('alt + left drag orbits too', () => {
  const g = threeD();
  g.down(mouse(1, 0, 0, { altKey: true }));
  assert.ok(types(g.move(mouse(1, 30, 0, { altKey: true }))).includes('rotate'));
});

test('two-finger pinch zooms by about the distance ratio', () => {
  const g = createGestureRecognizer();
  g.down(touch(1, 100, 200));
  g.down(touch(2, 200, 200));
  let factor = 1;
  for (let step = 1; step <= 10; step++) {
    const out = [...g.move(touch(1, 100 - step * 5, 200)), ...g.move(touch(2, 200 + step * 5, 200))];
    for (const i of out) if (i.type === 'zoom') factor *= i.factor;
    assert.ok(!types(out).includes('tap'));
  }
  assert.ok(Math.abs(factor - 2) < 0.01, `factor ${factor}`);
});

test('a 30 degree twist rotates about 30 degrees; under 4 degrees does nothing', () => {
  const g = threeD();
  g.down(touch(1, 100, 100));
  g.down(touch(2, 200, 100));
  let total = 0;
  const c = { x: 150, y: 100 };
  for (let deg = 3; deg <= 30; deg += 3) {
    const a = deg * DEG;
    const p1 = { x: c.x - 50 * Math.cos(a), y: c.y - 50 * Math.sin(a) };
    const p2 = { x: c.x + 50 * Math.cos(a), y: c.y + 50 * Math.sin(a) };
    for (const i of [...g.move(touch(1, p1.x, p1.y)), ...g.move(touch(2, p2.x, p2.y))]) if (i.type === 'rotate') total += i.delta;
  }
  assert.ok(Math.abs(total - 30 * DEG) < 1.5 * DEG, `total ${total / DEG}`);

  const h = threeD();
  h.down(touch(1, 100, 100));
  h.down(touch(2, 200, 100));
  const a = 3 * DEG;
  const out = [
    ...h.move(touch(1, 150 + 12 - 50 * Math.cos(a), 100 - 50 * Math.sin(a))),
    ...h.move(touch(2, 150 + 12 + 50 * Math.cos(a), 100 + 50 * Math.sin(a))),
  ];
  assert.ok(types(out).includes('pan'));
  assert.ok(!types(out).includes('rotate'));
});

test('two fingers moving vertically together lock to tilt in 3D and pan in 2D', () => {
  const g = threeD();
  g.down(touch(1, 100, 300));
  g.down(touch(2, 200, 300));
  const out = [];
  for (let y = 296; y >= 260; y -= 4) out.push(...g.move(touch(1, 100, y)), ...g.move(touch(2, 200, y)));
  assert.ok(types(out).includes('tilt'));
  assert.ok(!types(out).includes('pan'));
  assert.ok(!types(out).includes('zoom'));

  const flat = createGestureRecognizer();
  flat.down(touch(1, 100, 300));
  flat.down(touch(2, 200, 300));
  const out2 = [];
  for (let y = 296; y >= 260; y -= 4) out2.push(...flat.move(touch(1, 100, y)), ...flat.move(touch(2, 200, y)));
  assert.ok(types(out2).includes('pan'));
  assert.ok(!types(out2).includes('tilt'));
});

test('tilt still locks when one finger jumps more than 10 px before the other moves', () => {
  const g = threeD();
  g.down(touch(1, 100, 300));
  g.down(touch(2, 200, 300));
  const out = [];
  for (let y = 284; y >= 236; y -= 16) out.push(...g.move(touch(1, 100, y)), ...g.move(touch(2, 200, y)));
  assert.ok(types(out).includes('tilt'));
  assert.ok(!types(out).includes('pan'));
  assert.ok(!types(out).includes('zoom'));
});

test('a pinch with one finger still is not held back for long', () => {
  const g = threeD();
  g.down(touch(1, 100, 300));
  g.down(touch(2, 200, 300));
  const out = [];
  for (let x = 210; x <= 260; x += 10) out.push(...g.move(touch(2, x, 300)));
  assert.ok(types(out).includes('zoom'));
});

test('one finger left after a pinch pans and never taps', () => {
  const g = createGestureRecognizer();
  g.down(touch(1, 100, 100));
  g.down(touch(2, 200, 100));
  g.move(touch(2, 260, 100));
  g.up(touch(2, 260, 100));
  const out = g.move(touch(1, 140, 100));
  assert.deepEqual(types(out), ['pan']);
  assert.ok(!types(g.up(touch(1, 140, 100))).includes('tap'));
});

test('a lifted finger right after a second touch never taps', () => {
  const g = createGestureRecognizer();
  g.down(touch(1, 100, 100));
  g.down(touch(2, 200, 100));
  g.up(touch(2, 200, 100));
  assert.ok(!types(g.up(touch(1, 100, 100))).includes('tap'));
});

test('pointercancel never taps', () => {
  const g = createGestureRecognizer();
  g.down(touch(1, 100, 100));
  assert.deepEqual(g.cancel(touch(1, 100, 100)), []);
});

test('wheel zooms; shift + wheel rotates in 3D and zooms in 2D', () => {
  const g = threeD();
  const z = g.wheel({ x: 5, y: 6, deltaY: -100, deltaMode: 0 });
  assert.equal(z[0].type, 'zoom');
  assert.ok(z[0].factor > 1);
  const r = g.wheel({ x: 5, y: 6, deltaY: 100, deltaMode: 0, shiftKey: true });
  assert.deepEqual(r, [{ type: 'rotate', delta: 15 * DEG }]);
  const sideways = g.wheel({ x: 5, y: 6, deltaY: 0, deltaX: -50, deltaMode: 0, shiftKey: true });
  assert.deepEqual(sideways, [{ type: 'rotate', delta: -15 * DEG }]);
  const flat = createGestureRecognizer();
  assert.equal(flat.wheel({ x: 0, y: 0, deltaY: 100, shiftKey: true })[0].type, 'zoom');
});

test('while drawing, one finger draws and never pans; a tap is still a tap', () => {
  for (const kind of [mouse, touch]) {
    const g = threeD();
    g.setDrawing(true);
    g.down(kind(1, 100, 100));
    assert.deepEqual(g.up(kind(1, 102, 100)), [{ type: 'tap', x: 102, y: 100 }]);
    g.down(kind(1, 100, 100));
    assert.deepEqual(g.move(kind(1, 120, 100)), [{ type: 'draw', phase: 'start', x: 100, y: 100 }, { type: 'draw', phase: 'move', x: 120, y: 100 }]);
    assert.deepEqual(g.move(kind(1, 130, 104)), [{ type: 'draw', phase: 'move', x: 130, y: 104 }]);
    assert.deepEqual(g.up(kind(1, 130, 104)), [{ type: 'draw', phase: 'end', x: 130, y: 104 }]);
    g.setDrawing(false);
    g.down(kind(1, 100, 100));
    assert.deepEqual(types(g.move(kind(1, 120, 100))), ['start', 'pan']);
    g.up(kind(1, 120, 100));
  }
});

test('while drawing, a second finger lifts the pencil and moves the map; the right button still turns it', () => {
  const g = threeD();
  g.setDrawing(true);
  g.down(touch(1, 100, 100));
  g.move(touch(1, 130, 100));
  assert.deepEqual(g.down(touch(2, 200, 100)), [{ type: 'draw', phase: 'lift', x: 130, y: 100 }, { type: 'start' }]);
  g.move(touch(1, 130, 140));
  const out = g.move(touch(2, 200, 140));
  assert.ok(types(out).every(type => type !== 'draw'));
  // The finger that stays goes on moving the map.
  g.up(touch(2, 200, 140));
  assert.deepEqual(types(g.move(touch(1, 150, 160))), ['pan']);
  assert.deepEqual(types(g.up(touch(1, 150, 160))), ['end']);
  g.down(mouse(3, 10, 10, { button: 2 }));
  assert.deepEqual(types(g.move(mouse(3, 40, 10, { button: 2 }))), ['start', 'rotate', 'tilt']);
});

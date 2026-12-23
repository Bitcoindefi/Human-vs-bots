import assert from 'node:assert/strict';
import test from 'node:test';

import { createTiles } from './tiles2d.js';

const context = () => new Proxy({ copies: [] }, { get: (o, k) => (k in o ? o[k] : k === 'drawImage' ? (_, x, y) => o.copies.push([x, y]) : () => {}) });
function make({ slow = false } = {}) {
  const painted = [];
  let clock = 0;
  const tiles = createTiles({
    paint: (c, box, scale) => { painted.push({ ...box, scale }); if (slow) clock += 100; },
    makeCanvas: () => { const c = context(); return { width: 0, height: 0, getContext: () => c }; },
    now: () => clock,
  });
  return { tiles, painted };
}
const view = { x: 0, y: 0, px: 2, width: 1000, height: 600 };

test('after a zoom the whole map shows first, then the close pictures cover the view', () => {
  const { tiles, painted } = make();
  let under = 0;
  assert.equal(tiles.draw(context(), view, () => { under += 1; }), true);
  assert.deepEqual([under, painted.length], [1, 0]);
  const c = context();
  assert.equal(tiles.draw(c, view, () => { under += 1; }), false);
  assert.equal(under, 1);
  assert.deepEqual(c.copies.sort((a, b) => a[1] - b[1] || a[0] - b[0]), [[0, 0], [512, 0], [0, 512], [512, 512]]);
  assert.deepEqual(painted.find(p => p.x0 === 256 && p.y0 === 0), { x0: 256, y0: 0, x1: 512, y1: 256, scale: 2 });
});

test('moving the map draws nothing again, and a new edge only its own pictures', () => {
  const { tiles, painted } = make();
  for (let i = 0; i < 2; i++) tiles.draw(context(), view, () => {});
  painted.length = 0;
  tiles.draw(context(), { ...view, x: -20.4, y: -10 }, () => {});
  assert.equal(painted.length, 0);
  tiles.draw(context(), { ...view, x: -200 }, () => {});
  assert.equal(painted.length, 2);
});

test('slow drawing is spread over the frames, one picture at least', () => {
  const { tiles, painted } = make({ slow: true });
  let frames = 0;
  while (tiles.draw(context(), view, () => {})) frames += 1;
  assert.equal(painted.length, 4);
  assert.equal(frames, 4);
});

test('a change draws only the part it covers', () => {
  const { tiles, painted } = make();
  for (let i = 0; i < 2; i++) tiles.draw(context(), view, () => {});
  painted.length = 0;
  tiles.refresh([{ x0: 250, y0: 10, x1: 260, y1: 20 }]);
  assert.deepEqual(painted.map(({ x0, x1, y0, y1 }) => [x0, x1, y0, y1]).sort((a, b) => a[0] - b[0]), [[250, 256, 10, 20], [256, 260, 10, 20]]);
  tiles.clear();
  assert.equal(tiles.draw(context(), view, () => {}), false);
  assert.equal(painted.length, 6);
});

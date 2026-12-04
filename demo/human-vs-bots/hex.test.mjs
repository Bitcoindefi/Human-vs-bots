import assert from 'node:assert/strict';
import test from 'node:test';

import { HEX_DIRS, hexDistance, hexesInRadius, hexToPixelRaw, key, neighbors, parseKey, pixelToHex } from './hex.js';

test('pixelToHex(hexToPixelRaw(q, r)) round-trips over a 30x20 sweep', () => {
  for (const size of [34, 1, 12.5]) {
    for (let r = -2; r < 18; r++) {
      for (let q = -5; q < 25; q++) {
        const p = hexToPixelRaw(q, r, size);
        assert.deepEqual(pixelToHex(p.x, p.y, size), { q, r });
      }
    }
  }
});

test('hexToPixelRaw has no screen offset and pixelToHex picks the containing hex', () => {
  assert.deepEqual(hexToPixelRaw(0, 0, 34), { x: 0, y: 0 });
  const size = 34;
  const centre = hexToPixelRaw(4, 3, size);
  // Points well inside the hex (70% of the inradius) in all six directions.
  const inner = size * Math.sqrt(3) / 2 * 0.7;
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI / 6) * i;
    assert.deepEqual(pixelToHex(centre.x + inner * Math.cos(a), centre.y + inner * Math.sin(a), size), { q: 4, r: 3 });
  }
  // One full step along each neighbour direction lands in that neighbour.
  for (const n of neighbors(4, 3)) {
    const p = hexToPixelRaw(n.q, n.r, size);
    assert.deepEqual(pixelToHex(p.x, p.y, size), n);
  }
});

test('HEX_DIRS keeps the ai-opponent order', () => {
  assert.deepEqual(HEX_DIRS, [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]);
});

test('key and parseKey round-trip', () => {
  assert.equal(key(3, -2), '3,-2');
  assert.deepEqual(parseKey('3,-2'), { q: 3, r: -2 });
});

test('hexDistance is symmetric and zero on the same hex', () => {
  const pairs = [[0, 0, 3, -1], [2, 5, -4, 1], [7, 7, 7, 7], [1, 0, 0, 1]];
  for (const [aq, ar, bq, br] of pairs) {
    assert.equal(hexDistance(aq, ar, bq, br), hexDistance(bq, br, aq, ar));
  }
  assert.equal(hexDistance(4, 4, 4, 4), 0);
  assert.equal(hexDistance(0, 0, 1, 1), 2);
  assert.equal(hexDistance(0, 0, -1, -1), 2);
  assert.equal(hexDistance(0, 0, 1, -1), 1);
});

test('neighbors returns 6 hexes in HEX_DIRS order, all at distance 1', () => {
  const result = neighbors(5, 3);
  assert.equal(result.length, 6);
  assert.deepEqual(result, HEX_DIRS.map(([dq, dr]) => ({ q: 5 + dq, r: 3 + dr })));
  for (const n of result) assert.equal(hexDistance(5, 3, n.q, n.r), 1);
});

test('hexesInRadius has 1, 7 and 19 entries for radius 0, 1 and 2', () => {
  assert.equal(hexesInRadius(2, 2, 0).length, 1);
  assert.equal(hexesInRadius(2, 2, 1).length, 7);
  assert.equal(hexesInRadius(2, 2, 2).length, 19);
  const r2 = hexesInRadius(2, 2, 2);
  assert.deepEqual(r2[0], { q: 2, r: 2 });
  assert.equal(new Set(r2.map(h => key(h.q, h.r))).size, 19);
  for (const h of r2) assert.ok(hexDistance(2, 2, h.q, h.r) <= 2);
});

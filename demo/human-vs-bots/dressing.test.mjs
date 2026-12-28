import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { arrangementOf, dressHex, landmarkAt, SHAPES } from './dressing.js';
import { EDGE_DIRS, HEX_INRADIUS } from './scene-layout.js';

const LAND = ['forest', 'hill', 'desert', 'plains'];
const board = [];
for (let r = -12; r < 24; r++) for (let q = -12; q < 24; q++) board.push({ q, r });
const DEG = Math.PI / 180;
const apart = (a, b) => Math.abs(((((a - b) / DEG) % 360) + 540) % 360 - 180);
const picture = pieces => pieces.map(p => `${p.shape}@${Math.round(p.dx * 50)},${Math.round(p.dz * 50)}`).sort().join(' ');

test('neighbours never have the same arrangement, on any part of the board', () => {
  const seen = new Set();
  for (const { q, r } of board) {
    const mine = arrangementOf(q, r);
    seen.add(mine);
    for (const [dq, dr] of EDGE_DIRS) assert.notEqual(arrangementOf(q + dq, r + dr), mine, `${q},${r}`);
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4, 5]);
});

test('each terrain has at least three clearly different arrangements', () => {
  for (const terrain of ['forest', 'hill', 'desert']) {
    const kinds = new Map();
    for (const { q, r } of board) {
      const shapes = dressHex({ q, r, terrain }).map(p => p.shape).sort().join(',');
      kinds.set(arrangementOf(q, r), shapes);
    }
    assert.ok(new Set(kinds.values()).size >= 3, terrain);
  }
});

test('the largest pieces of two neighbours differ in shape, turn or size', () => {
  for (const terrain of LAND) {
    for (const { q, r } of board) {
      const [a] = dressHex({ q, r, terrain });
      assert.ok(a.main);
      for (const [dq, dr] of EDGE_DIRS.slice(0, 3)) {
        const [b] = dressHex({ q: q + dq, r: r + dr, terrain });
        const alike = a.shape === b.shape && apart(a.yaw, b.yaw) < 30 && Math.abs(a.size / b.size - 1) < 0.1;
        assert.ok(!alike, `${terrain} ${q},${r}: ${a.shape}`);
      }
    }
  }
});

test('the same hex always looks the same, and few hexes share a picture', () => {
  for (const terrain of LAND) {
    const pictures = new Set();
    for (const { q, r } of board) {
      const pieces = dressHex({ q, r, terrain });
      assert.deepEqual(pieces, dressHex({ q, r, terrain }));
      pictures.add(picture(pieces));
    }
    assert.ok(pictures.size > board.length * 0.8, `${terrain}: ${pictures.size}`);
  }
});

test('nothing stands on water, and nothing leaves its hex', () => {
  assert.deepEqual(dressHex({ q: 3, r: 3, terrain: 'water' }), []);
  for (const terrain of LAND) {
    for (const { q, r } of board) {
      for (const p of dressHex({ q, r, terrain })) {
        for (let i = 0; i < 6; i++) {
          const out = p.dx * Math.cos(i * 60 * DEG) + p.dz * Math.sin(i * 60 * DEG);
          assert.ok(out + p.reach * 0.4 <= HEX_INRADIUS, `${terrain} ${p.shape}`);
        }
        assert.ok(SHAPES[p.shape]);
        assert.match(p.color, /^#[0-9a-f]{6}$/);
      }
    }
  }
});

test('a unit, a resource marker, a road, a river and the beach keep their room', () => {
  const marker = { dx: 0.52, dz: 0.3 };
  let left = 0;
  for (const terrain of LAND) {
    for (const { q, r } of board) {
      const unit = dressHex({ q, r, terrain }, { unit: true });
      for (const p of unit) assert.ok(Math.hypot(p.dx, p.dz) - p.reach >= 0.46, `${terrain} ${p.shape} under a unit`);
      left += unit.length;
      for (const p of dressHex({ q, r, terrain }, { marker })) assert.ok(Math.hypot(p.dx - marker.dx, p.dz - marker.dz) - p.reach >= 0.19, 'under a marker');
      // A road going east and west.
      for (const p of dressHex({ q, r, terrain }, { road: true, roads: [0, 3] })) assert.ok(Math.abs(p.dz) >= 0.15, 'on the road');
      // A river along the west.
      for (const p of dressHex({ q, r, terrain }, { riverAt: dx => Math.abs(dx + 0.4) })) assert.ok(Math.abs(p.dx + 0.4) >= 0.05, 'in the river');
      // The sea to the east.
      for (const p of dressHex({ q, r, terrain }, { shore: [true, false, false, false, false, false] })) assert.ok(HEX_INRADIUS - p.dx >= 0.24, 'on the sand');
    }
  }
  assert.ok(left / (board.length * LAND.length) > 1, 'a hex with a unit still shows its terrain');
});

test('the desert has room to breathe, and there are never two landmarks together', () => {
  const count = board.map(({ q, r }) => dressHex({ q, r, terrain: 'desert' }).length);
  const bare = count.filter(n => n <= 2).length / count.length;
  assert.ok(bare > 0.3 && bare < 0.6, `${(bare * 100).toFixed(0)} % of the sand is open`);
  for (const terrain of ['desert', 'plains']) {
    const known = board.filter(({ q, r }) => landmarkAt(q, r, terrain));
    const share = known.length / board.length;
    assert.ok(share > 0.03 && share < 0.15, `${terrain}: ${share}`);
    for (const { q, r } of known) {
      for (const [dq, dr] of EDGE_DIRS) assert.ok(!landmarkAt(q + dq, r + dr, terrain), `${terrain} ${q},${r}`);
      // Whoever comes to stand there does not make it go away.
      const [main] = dressHex({ q, r, terrain }, { unit: true });
      assert.ok(main.main && SHAPES[main.shape].look > SHAPES[main.shape].reach, `${terrain} ${q},${r}`);
      assert.ok(main.dz < -0.4, 'at the back');
    }
  }
  assert.ok(!board.some(({ q, r }) => landmarkAt(q, r, 'forest') || landmarkAt(q, r, 'water')));
});

test('neither the pieces nor the borders use random numbers or the clock', () => {
  for (const file of ['dressing.js', 'borders.js', 'yields.js', 'props2d.js', 'props3d.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now/.test(src), file);
  }
});

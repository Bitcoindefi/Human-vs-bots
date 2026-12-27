import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { key, pixelToHex } from './hex.js';
import {
  cellColor,
  cellPosition3d,
  clampRest,
  createLayout,
  layoutCells,
  markerSpot,
  mixColor,
  REST_REACH,
  topHeight,
  unitAnchor,
} from './scene-layout.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

function grid(cols = 18, rows = 13, terrainOf = () => 'plains') {
  const cells = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) cells.push({ q, r, terrain: terrainOf(q, r), owner: 'neutral' });
  return cells;
}

test('cell positions follow the axial layout with hex size 1', () => {
  const o = cellPosition3d(0, 0);
  close(o.x, 0);
  close(o.z, 0);
  close(cellPosition3d(1, 0).x, Math.sqrt(3));
  close(cellPosition3d(1, 0).z, 0);
  close(cellPosition3d(0, 1).x, Math.sqrt(3) / 2);
  close(cellPosition3d(0, 1).z, 1.5);
});

test('pixelToHex(cellPosition3d(q, r), 1) round-trips on an 18x13 sweep', () => {
  for (let r = 0; r < 13; r++) {
    for (let q = 0; q < 18; q++) {
      const p = cellPosition3d(q, r);
      assert.deepEqual(pixelToHex(p.x, p.z, 1), { q, r });
    }
  }
});

test('terrain heights are ordered and unknown terrain falls back to plains', () => {
  assert.ok(topHeight('water') < topHeight('desert'));
  assert.ok(topHeight('desert') <= topHeight('plains'));
  assert.ok(topHeight('plains') < topHeight('forest'));
  assert.ok(topHeight('forest') < topHeight('hill'));
  assert.equal(topHeight('lava'), topHeight('plains'));
  const [cell] = layoutCells([{ q: 0, r: 0, terrain: 'lava' }]);
  assert.equal(cell.terrain, 'plains');
});

test('layoutCells keeps index order so an entry maps back to q, r', () => {
  const cells = grid(5, 4, (q, r) => (q + r) % 2 ? 'hill' : 'water');
  const laid = layoutCells(cells);
  laid.forEach((c, i) => {
    assert.equal(c.index, i);
    assert.equal(c.q, cells[i].q);
    assert.equal(c.r, cells[i].r);
  });
  const layout = createLayout(cells);
  assert.equal(layout.maxTop, topHeight('hill'));
  assert.equal(layout.byKey[key(2, 1)].q, 2);
});

test('unit anchors sit on the hex top and shift off a city', () => {
  const plain = unitAnchor(2, 3, 'hill');
  close(plain.y, topHeight('hill'));
  const onCity = unitAnchor(2, 3, 'hill', { onCity: true });
  close(Math.hypot(onCity.x - plain.x, onCity.z - plain.z), 0.35);
});

test('ownership tints the cell colour', () => {
  assert.equal(cellColor({ terrain: 'plains', owner: 'neutral' }), '#6fae4f');
  assert.equal(cellColor({ terrain: 'plains', owner: 'human' }), mixColor('#6fae4f', '#3b82f6', 0.18));
  assert.notEqual(cellColor({ terrain: 'plains', owner: 'bot' }), cellColor({ terrain: 'plains', owner: 'human' }));
});

test('scene-layout.js uses no Math.random or Date.now', () => {
  const src = readFileSync(new URL('./scene-layout.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random'));
  assert.ok(!src.includes('Date.now'));
});

test('a resource marker takes the front right corner, unless high ground hides it', () => {
  const cell = { x: 4, z: 6 };
  const flat = markerSpot(cell, () => 0.25, 1.4);
  assert.deepEqual([flat.x, flat.y, flat.z], [4.52, 0.25, 6.3]);
  // A peak right in front of that corner.
  const peak = (x, z) => (x > 4.2 && z > 6.7 ? 1.6 : 0.25);
  assert.ok(markerSpot(cell, peak, 1.4).x < 4);
  // Hidden from every corner: still inside the hex, at the least hidden one.
  const wall = markerSpot(cell, (x, z) => (z > 6.7 ? 9 : 0.25), 1.4);
  assert.ok(Math.hypot(wall.x - 4, wall.z - 6) < 0.7);
});

test('a unit stands where the player tapped, near the middle; in a city it has its own spot', () => {
  const centre = cellPosition3d(3, 2);
  const at = unitAnchor(3, 2, 'plains', { rest: { dx: 0.1, dz: -0.2 } });
  close(at.x, centre.x + 0.1);
  close(at.z, centre.z - 0.2);
  const far = clampRest({ dx: 3, dz: 4 });
  close(Math.hypot(far.dx, far.dz), REST_REACH);
  close(far.dx / far.dz, 0.75);
  for (const none of [null, undefined, {}, { dx: NaN, dz: 1 / 0 }]) assert.deepEqual(clampRest(none), { dx: 0, dz: 0 });
  assert.deepEqual(unitAnchor(3, 2, 'plains', { onCity: true, rest: { dx: 0.1, dz: 0 } }), unitAnchor(3, 2, 'plains', { onCity: true }));
});

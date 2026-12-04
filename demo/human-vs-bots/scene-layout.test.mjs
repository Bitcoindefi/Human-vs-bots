import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { hexesInRadius, key, pixelToHex } from './hex.js';
import {
  borderEdges,
  borderQuad,
  cellColor,
  cellPosition3d,
  createLayout,
  HEX_INRADIUS,
  layoutCells,
  mixColor,
  propsFor,
  PROP_MAX_OFFSET,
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

test('layoutCells keeps index order so an instance id maps back to q, r', () => {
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

function territory(cells, centre, radius, owner) {
  const byKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
  for (const h of hexesInRadius(centre.q, centre.r, radius)) {
    if (byKey[key(h.q, h.r)]) byKey[key(h.q, h.r)].owner = owner;
  }
  return byKey;
}

test('a radius-1 territory has 18 border edges', () => {
  const cells = grid(9, 9);
  const byKey = territory(cells, { q: 4, r: 4 }, 1, 'human');
  const edges = borderEdges(cells, byKey);
  assert.equal(edges.length, 18);
  assert.ok(edges.every(e => e.owner === 'human'));
});

test('two touching territories each draw the shared edge', () => {
  const cells = grid(9, 9);
  const byKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
  byKey[key(3, 4)].owner = 'human';
  byKey[key(4, 4)].owner = 'bot';
  const edges = borderEdges(cells, byKey);
  assert.equal(edges.filter(e => e.owner === 'human').length, 6);
  assert.equal(edges.filter(e => e.owner === 'bot').length, 6);
  // The human east edge (0) and the bot west edge (3) are the shared one.
  assert.ok(edges.some(e => e.owner === 'human' && e.edge === 0));
  assert.ok(edges.some(e => e.owner === 'bot' && e.edge === 3));
});

test('border quads sit inside the hex, along their edge', () => {
  const quad = borderQuad(0, 0, 0);
  for (const p of quad) assert.ok(Math.hypot(p.x, p.z) < 1);
  // Edge 0 faces +x (the (1, 0) neighbour).
  assert.ok(quad.every(p => p.x > 0.6));
});

test('propsFor is deterministic and stays inside 0.6 of the inradius', () => {
  for (const terrain of ['forest', 'hill', 'desert', 'plains', 'water']) {
    for (let q = 0; q < 18; q++) {
      for (let r = 0; r < 13; r++) {
        const a = propsFor({ q, r, terrain });
        const b = propsFor({ q, r, terrain });
        assert.deepEqual(a, b);
        for (const p of a) assert.ok(Math.hypot(p.dx, p.dz) <= PROP_MAX_OFFSET + 1e-9);
        if (terrain === 'forest') assert.equal(a.filter(p => p.part === 'tree').length, 3);
        if (terrain === 'hill') assert.equal(a.filter(p => p.part === 'rock').length, 1);
        if (terrain === 'plains' || terrain === 'water') assert.equal(a.length, 0);
      }
    }
  }
  assert.ok(PROP_MAX_OFFSET <= 0.6 * HEX_INRADIUS + 1e-12);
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

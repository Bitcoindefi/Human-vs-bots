import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildFogField,
  FOG_RIM,
  FOG_SHEET,
  FOG_SHEET_DEEP,
  FOG_TILE,
  fogCoverPixels,
  fogNoise,
  fogSheetTile,
  hexDistance,
} from './fog-field.js';
import { key } from './hex.js';
import { cellPosition3d, HEX_INRADIUS, hexAtPoint, hexCorner, TERRAIN_STYLE } from './scene-layout.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const cells = [];
for (let r = 0; r < 12; r++) for (let c = 0; c < 16; c++) cells.push({ q: c - (r - (r & 1)) / 2, r });
const onMap = new Set(cells.map(c => key(c.q, c.r)));
// A patch by the west edge: its core in sight, a ring around it only seen.
const statusOf = (q, r) => {
  const p = cellPosition3d(q, r);
  const d = Math.hypot(p.x - 4, p.z - 8);
  return d < 4 ? 'visible' : d < 6.2 ? 'seen' : 'unknown';
};
const field = buildFogField(cells, statusOf);

function eachPoint(f, visit) {
  for (let j = 0; j < f.height; j++) {
    for (let i = 0; i < f.width; i++) {
      const x = f.minX + ((i + 0.5) / f.width) * f.spanX;
      const z = f.minZ + ((j + 0.5) / f.height) * f.spanZ;
      visit(x, z, (j * f.width + i) * 4);
    }
  }
}

test('hexDistance is zero on the edge, negative inside, and exact past a corner', () => {
  close(hexDistance(0, 0), -HEX_INRADIUS);
  close(hexDistance(HEX_INRADIUS, 0), 0);
  close(hexDistance(HEX_INRADIUS + 0.4, 0.2), 0.4);
  for (let i = 0; i < 6; i++) {
    close(hexDistance(...Object.values(hexCorner(0, 0, i))), 0);
    close(hexDistance(...Object.values(hexCorner(0, 0, i, 1.7))), 0.7);
  }
});

test('the sheet covers every point of every unknown hex, rough edge included', () => {
  const alpha = fogCoverPixels(field, fogNoise());
  let points = 0;
  eachPoint(field, (x, z, o) => {
    const { q, r } = hexAtPoint(x, z);
    if (!onMap.has(key(q, r)) || statusOf(q, r) !== 'unknown') return;
    assert.equal(field.data[o], 255);
    assert.equal(alpha[o + 3], 255);
    points += 1;
  });
  assert.ok(points > 500);
});

test('the middle of a known hex is always clear and its rim is cut, with a soft edge of a point or so', () => {
  const alpha = fogCoverPixels(field, fogNoise());
  let partial = 0;
  eachPoint(field, (x, z, o) => {
    const { q, r } = hexAtPoint(x, z);
    if (!onMap.has(key(q, r)) || statusOf(q, r) === 'unknown') return;
    const p = cellPosition3d(q, r);
    if (Math.hypot(x - p.x, z - p.z) < HEX_INRADIUS - FOG_RIM) assert.equal(alpha[o + 3], 0, `${q},${r}`);
    if (alpha[o + 3] > 20 && alpha[o + 3] < 235) partial += 1;
  });
  assert.ok(partial > 10 && partial < 60, `${partial} points in between`);
});

test('only seen hexes are marked to dim', () => {
  eachPoint(field, (x, z, o) => {
    const { q, r } = hexAtPoint(x, z);
    if (onMap.has(key(q, r))) assert.equal(field.data[o + 1], statusOf(q, r) === 'seen' ? 255 : 0);
  });
});

test('the grid ends fully covered, so nothing shows past it', () => {
  const { width, height, data } = field;
  for (let i = 0; i < width; i++) for (const j of [0, height - 1]) assert.equal(data[(j * width + i) * 4], 255);
  for (let j = 0; j < height; j++) for (const i of [0, width - 1]) assert.equal(data[(j * width + i) * 4], 255);
});

test('the map ends under the sheet: known hexes by its edge fade out too', () => {
  // The hexes by the west edge are in sight and the map stops beside them.
  const alpha = fogCoverPixels(field, fogNoise());
  let edge = 0;
  eachPoint(field, (x, z, o) => {
    const { q, r } = hexAtPoint(x, z);
    if (!onMap.has(key(q, r))) assert.equal(alpha[o + 3], 255, `${q},${r}`);
    else if (!onMap.has(key(q - 1, r)) && statusOf(q, r) !== 'unknown' && x < cellPosition3d(q, r).x - 0.6) {
      assert.ok(field.data[o] > 0, `${q},${r}`);
      edge += 1;
    }
  });
  assert.ok(edge > 5, `${edge} points by the edge`);
  assert.equal(buildFogField([], statusOf), null);
});

test('the sheet is one tile that repeats without a seam', () => {
  const { size, data } = fogSheetTile(fogNoise(), 4);
  assert.equal(size, Math.round(FOG_TILE * 4));
  assert.equal(data.length, size * size * 4);
  const step = (a, b) => Math.abs(data[a] - data[b]);
  const row = (j, i) => (j * size + i) * 4;
  // Across the seam nothing jumps more than it does inside the tile.
  let inside = 0;
  let seam = 0;
  for (let i = 0; i < size; i++) {
    for (let j = 1; j < size; j += 7) inside = Math.max(inside, step(row(j, i), row(j - 1, i)));
    seam = Math.max(seam, step(row(0, i), row(size - 1, i)), step(row(i, 0), row(i, size - 1)));
  }
  assert.ok(seam <= inside + 2, `${seam} across the seam, ${inside} inside`);
});

test('a field worked out from the one before equals a new one', () => {
  const later = (q, r) => {
    const p = cellPosition3d(q, r);
    const d = Math.hypot(p.x - 7, p.z - 9);
    return d < 4 ? 'visible' : d < 6.2 || statusOf(q, r) !== 'unknown' ? 'seen' : 'unknown';
  };
  const fresh = buildFogField(cells, later);
  const step = buildFogField(cells, later, { previous: buildFogField(cells, statusOf) });
  assert.deepEqual(step.data, fresh.data);
  assert.deepEqual(step.status, fresh.status);
  // Another map: nothing of the last one stays.
  const small = cells.slice(0, 32);
  assert.deepEqual(buildFogField(small, later, { previous: step }).data, buildFogField(small, later).data);
});

test('the sheet is paper: light, even, and far from every terrain colour', () => {
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = hex => rgb(hex).map(v => (v / 255) ** 2.2).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const gap = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  assert.ok(gap(FOG_SHEET, FOG_SHEET_DEEP) < 30);
  for (const tone of [FOG_SHEET, FOG_SHEET_DEEP]) {
    for (const [terrain, { color }] of Object.entries(TERRAIN_STYLE)) {
      assert.ok(lum(tone) > lum(color) * 1.1, terrain);
      assert.ok(gap(tone, color) > 60, terrain);
    }
  }
});

test('the noise repeats without a seam and is the same every time', () => {
  const size = 64;
  const n = fogNoise(size);
  assert.deepEqual(n, fogNoise(size));
  for (let i = 0; i < size; i++) {
    assert.ok(Math.abs(n[i * size] - n[i * size + size - 1]) < 0.1);
    assert.ok(Math.abs(n[i] - n[(size - 1) * size + i]) < 0.1);
  }
  const src = readFileSync(new URL('./fog-field.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random') && !src.includes('Date.now'));
});

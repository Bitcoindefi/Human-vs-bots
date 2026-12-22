import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildFogField,
  FOG_BEYOND,
  FOG_RIM,
  FOG_SHEET,
  FOG_SHEET_DEEP,
  fogCoverPixels,
  fogNoise,
  fogSheetPixels,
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

test('the middle of a known hex is always clear and its rim fades', () => {
  const alpha = fogCoverPixels(field, fogNoise());
  let partial = 0;
  eachPoint(field, (x, z, o) => {
    const { q, r } = hexAtPoint(x, z);
    if (!onMap.has(key(q, r)) || statusOf(q, r) === 'unknown') return;
    const p = cellPosition3d(q, r);
    if (Math.hypot(x - p.x, z - p.z) < HEX_INRADIUS - FOG_RIM) assert.equal(alpha[o + 3], 0, `${q},${r}`);
    if (alpha[o + 3] > 20 && alpha[o + 3] < 235) partial += 1;
  });
  assert.ok(partial > 40, `${partial} points in between`);
});

test('only seen hexes, and the open sea beside them, are marked to dim', () => {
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

test('the sheet itself is the same whatever the player knows', () => {
  const noise = fogNoise();
  const other = buildFogField(cells, () => 'unknown');
  assert.deepEqual(fogSheetPixels(field, noise, 4).data, fogSheetPixels(other, noise, 4).data);
  assert.equal(buildFogField([], statusOf), null);
});

test('the sheet is dark, even, and far from every terrain colour', () => {
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = hex => rgb(hex).map(v => (v / 255) ** 2.2).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const gap = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
  assert.ok(gap(FOG_SHEET, FOG_SHEET_DEEP) < 30);
  for (const tone of [FOG_SHEET, FOG_SHEET_DEEP, FOG_BEYOND]) {
    for (const [terrain, { color }] of Object.entries(TERRAIN_STYLE)) {
      assert.ok(lum(tone) < lum(color) * 0.5, terrain);
      assert.ok(gap(tone, color) > 60, terrain);
    }
  }
});

test('the noise repeats without a seam and is the same every time', () => {
  const size = 64;
  const n = fogNoise(size);
  assert.deepEqual(n, fogNoise(size));
  for (let i = 0; i < size; i++) {
    assert.ok(Math.abs(n[i * size] - n[i * size + size - 1]) < 24);
    assert.ok(Math.abs(n[i] - n[(size - 1) * size + i]) < 24);
  }
  const src = readFileSync(new URL('./fog-field.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('Math.random') && !src.includes('Date.now'));
});

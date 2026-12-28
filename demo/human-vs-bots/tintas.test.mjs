import assert from 'node:assert/strict';
import test from 'node:test';
import { INKS, inkFor, inkTable, STEPS } from './tintas.js';

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

test('an ink is printed as itself', () => {
  for (const hex of INKS) assert.equal(inkFor(rgb(hex)).hex, hex);
  assert.equal(new Set(INKS).size, INKS.length);
});

test('the sides keep their colours apart, in the light and in the shade', () => {
  const family = ([r, g, b]) => (b > r + 20 ? 'blue' : r > b + 60 ? 'red' : 'other');
  for (const share of [1, 0.8, 0.6]) {
    assert.equal(family(inkFor(rgb('#3568b4').map(v => v * share)).rgb), 'blue', `blue at ${share}`);
    assert.equal(family(inkFor(rgb('#e0472e').map(v => v * share)).rgb), 'red', `red at ${share}`);
  }
});

test('the table has the ink of every colour, blue by squares', () => {
  const table = inkTable();
  assert.equal(table.length, STEPS ** 3 * 4);
  const top = 255 / (STEPS - 1);
  for (const [r, g, b] of [[0, 0, 0], [31, 31, 31], [4, 20, 9], [28, 11, 3], [9, 15, 25]]) {
    const at = (g * STEPS * STEPS + b * STEPS + r) * 4;
    assert.deepEqual([...table.slice(at, at + 3)], inkFor([r * top, g * top, b * top]).rgb);
  }
});

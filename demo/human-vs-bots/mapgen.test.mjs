import assert from 'node:assert/strict';
import test from 'node:test';

import { hexDistance, key } from './hex.js';
import {
  CAPITAL_MIN_DISTANCE,
  columnOf,
  DEFAULT_MAP_SIZE,
  generate,
  landPathLength,
  MAP_SIZES,
  MAX_ATTEMPTS,
  mapProblem,
  normalizeMapSize,
  normalizeSeed,
  TERRAINS,
} from './mapgen.js';

const byKeyOf = cells => Object.fromEntries(cells.map(cell => [key(cell.q, cell.r), cell]));

test('the same seed gives a deep-equal map and different seeds differ', () => {
  assert.deepEqual(generate(42, 'standard'), generate(42, 'standard'));
  assert.deepEqual(generate('42', 'small'), generate(42, 'small'));
  const a = generate(42, 'standard').cells.map(c => c.terrain).join('');
  const b = generate(43, 'standard').cells.map(c => c.terrain).join('');
  assert.notEqual(a, b);
});

test('every size has the right dimensions and an ocean ring', () => {
  for (const [size, { cols, rows }] of Object.entries(MAP_SIZES)) {
    const map = generate(7, size);
    assert.equal(map.cells.length, cols * rows, size);
    assert.equal(new Set(map.cells.map(c => key(c.q, c.r))).size, cols * rows);
    for (const cell of map.cells) {
      const col = columnOf(cell.q, cell.r);
      assert.ok(col >= 0 && col < cols && cell.r >= 0 && cell.r < rows);
      if (col === 0 || col === cols - 1 || cell.r === 0 || cell.r === rows - 1) assert.equal(cell.terrain, 'water', `${size} ${cell.q},${cell.r}`);
    }
  }
});

test('only the five terrain strings appear, and the island is mostly land', () => {
  const map = generate(1234, 'large');
  for (const cell of map.cells) assert.ok(TERRAINS.includes(cell.terrain), cell.terrain);
  const land = map.cells.filter(c => c.terrain !== 'water').length;
  assert.ok(land > map.cells.length * 0.35, `land ${land} of ${map.cells.length}`);
  for (const terrain of ['plains', 'forest', 'hill', 'desert']) {
    assert.ok(map.cells.some(c => c.terrain === terrain), terrain);
  }
});

test('capitals are at least 8 apart with a land path, on land, human west of bot', () => {
  for (const size of Object.keys(MAP_SIZES)) {
    const map = generate(99, size);
    const { human, bot } = map.capitals;
    const byKey = byKeyOf(map.cells);
    assert.ok(hexDistance(human.q, human.r, bot.q, bot.r) >= CAPITAL_MIN_DISTANCE);
    assert.ok(landPathLength(byKey, human, bot) >= CAPITAL_MIN_DISTANCE);
    assert.notEqual(byKey[key(human.q, human.r)].terrain, 'water');
    assert.notEqual(byKey[key(bot.q, bot.r)].terrain, 'water');
    assert.ok(columnOf(human.q, human.r) < columnOf(bot.q, bot.r));
  }
});

test('every size validates within 8 attempts on its own seed across 50 seeds', () => {
  for (const size of Object.keys(MAP_SIZES)) {
    for (let seed = 0; seed < 50; seed++) {
      const map = generate(seed, size);
      assert.equal(mapProblem(map), null);
      assert.equal(map.usedSeed, seed, `${size} seed ${seed} fell back`);
      assert.ok(map.attempts <= MAX_ATTEMPTS);
    }
  }
});

test('mapProblem catches a broken ring, close capitals and capitals with no land path', () => {
  const map = generate(5, 'small');
  const ringCell = map.cells.find(c => c.r === 0);
  assert.equal(mapProblem({ ...map, cells: map.cells.map(c => (c === ringCell ? { ...c, terrain: 'plains' } : c)) }), 'ring');
  assert.equal(mapProblem({ ...map, cells: map.cells.map(c => ({ ...c, terrain: c.terrain === 'water' ? 'water' : 'lava' })) }), 'terrain');
  const near = map.cells.find(c => c.terrain !== 'water' && hexDistance(c.q, c.r, map.capitals.human.q, map.capitals.human.r) === 3);
  assert.equal(mapProblem({ ...map, capitals: { human: map.capitals.human, bot: { q: near.q, r: near.r } } }), 'distance');
  // A channel of water down the middle column splits the island in two.
  const cut = map.cells.map(c => {
    const col = columnOf(c.q, c.r);
    const midCol = Math.round(map.cols / 2);
    return col === midCol ? { ...c, terrain: 'water' } : c;
  });
  assert.equal(mapProblem({ ...map, cells: cut }), 'path');
});

test('seeds and sizes normalise', () => {
  assert.equal(normalizeSeed(''), null);
  assert.equal(normalizeSeed('  '), null);
  assert.equal(normalizeSeed(null), null);
  assert.equal(normalizeSeed('42'), 42);
  assert.equal(normalizeSeed(' 42 '), 42);
  assert.equal(normalizeSeed('4294967297'), 1);
  assert.equal(normalizeSeed('red island'), normalizeSeed('red island'));
  assert.ok(Number.isInteger(normalizeSeed('red island')));
  assert.equal(normalizeMapSize('large'), 'large');
  assert.equal(normalizeMapSize('huge'), DEFAULT_MAP_SIZE);
  assert.equal(normalizeMapSize('toString'), DEFAULT_MAP_SIZE);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { cityEconomy, createHexCity } from './empire.js';
import { hexDistance, key } from './hex.js';
import { generate } from './mapgen.js';
import { cellYield, workCode } from './terrain-work.js';
import { placePlates } from './yield-marks.js';
import { FOUND_REACH, WORK_REACH, yieldFocus, yieldMarks } from './yields.js';

const everything = () => true;

function board() {
  const { cells } = generate(42, 'small');
  const byKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
  const workAt = (q, r) => workCode(byKey[key(q, r)]);
  const inland = cells.find(c => c.terrain === 'plains' && cells.filter(n => hexDistance(n.q, n.r, c.q, c.r) <= 2 && n.terrain !== 'water').length >= 16);
  return { cells, byKey, workAt, q: inland.q, r: inland.r };
}

test('the marks show for a Pioneer, a free Worker and an open city, and for nothing else', () => {
  const at = { q: 3, r: 4 };
  assert.deepEqual(yieldFocus({ unit: { unitType: 'settler', ...at } }), { for: 'found', ...at });
  assert.deepEqual(yieldFocus({ unit: { unitType: 'worker', ...at } }), { for: 'work', ...at });
  assert.equal(yieldFocus({ unit: { unitType: 'worker', task: { id: 'farm' }, ...at } }), null, 'it already has work');
  assert.equal(yieldFocus({ unit: { unitType: 'warrior', ...at }, city: at }), null);
  const worked = new Set([key(3, 4)]);
  assert.deepEqual(yieldFocus({ city: at, worked }), { for: 'city', ...at, worked });
  assert.equal(yieldFocus(), null);
  assert.deepEqual(yieldMarks({ cells: board().cells, focus: null }), []);
});

test('around a Pioneer: every known land hex in reach, the ones a new city works stand out', () => {
  const { cells, workAt, q, r } = board();
  const marks = yieldMarks({ cells, focus: { for: 'found', q, r }, isKnown: everything, workAt });
  const want = cells.filter(c => c.terrain !== 'water' && hexDistance(c.q, c.r, q, r) <= FOUND_REACH);
  assert.deepEqual(marks.map(m => key(m.q, m.r)), want.map(c => key(c.q, c.r)));
  for (const m of marks) assert.equal(m.strong, hexDistance(m.q, m.r, q, r) <= 1);
});

test('a mark never lies on an unknown hex or on the sea', () => {
  const { cells, byKey, workAt } = board();
  const isKnown = (q, r) => (q * 7 + r * 3) % 4 !== 0;
  for (const c of cells) {
    for (const why of ['found', 'work', 'city']) {
      for (const m of yieldMarks({ cells, focus: { for: why, q: c.q, r: c.r }, isKnown, workAt })) {
        assert.ok(isKnown(m.q, m.r));
        assert.notEqual(byKey[key(m.q, m.r)].terrain, 'water');
      }
    }
  }
});

test('a mark says what a city is paid for that hex', () => {
  const { cells, byKey, workAt, q, r } = board();
  const near = cells.filter(c => hexDistance(c.q, c.r, q, r) <= 1);
  near.find(c => c.terrain === 'plains').improvement = 'farm';
  // A resource adds its own, whatever the ground.
  near.find(c => c.terrain !== 'water' && !c.improvement).resource = 'iron';
  const economy = cityEconomy(createHexCity({ id: 1, owner: 'human', name: 'A', q, r, pop: 6 }), byKey);
  const marks = yieldMarks({ cells, focus: { for: 'city', q, r }, isKnown: everything, workAt });
  const by = new Map(marks.map(({ q: mq, r: mr, food, prod, sci }) => [key(mq, mr), { food, prod, sci }]));
  assert.ok(economy.workedTiles.length > 4);
  const total = { food: 0, prod: 0, sci: 0 };
  for (const tile of economy.workedTiles) {
    const mark = by.get(key(tile.x, tile.y));
    assert.deepEqual(mark, tile.yields);
    for (const kind of Object.keys(total)) total[kind] += mark[kind];
  }
  assert.deepEqual(total, economy.baseYields);
});

test('a mark tells only what the player knows was built there', () => {
  const { cells, byKey, q, r } = board();
  const cell = byKey[key(q, r)];
  const plain = cellYield({ terrain: cell.terrain, resource: cell.resource });
  cell.improvement = 'farm';
  const [mark] = yieldMarks({ cells: [cell], focus: { for: 'found', q, r }, isKnown: everything, workAt: () => '' });
  assert.deepEqual([mark.food, mark.prod, mark.sci], [plain.food, plain.prod, plain.sci]);
});

test('a Worker sees its own land and free land, not land of the rival', () => {
  const { cells, workAt, q, r } = board();
  for (const c of cells) if (c.terrain !== 'water') c.owner = c.q > q ? 'bot' : c.q === q ? 'human' : 'neutral';
  const marks = yieldMarks({ cells, focus: { for: 'work', q, r }, isKnown: everything, workAt });
  assert.ok(marks.length > 4);
  assert.ok(marks.every(m => m.q <= q && hexDistance(m.q, m.r, q, r) <= WORK_REACH));
  for (const m of marks) assert.equal(m.strong, m.q === q);
});

test('an open city marks the hexes it works', () => {
  const { cells, workAt, q, r } = board();
  const worked = new Set([key(q, r), key(q + 1, r)]);
  const marks = yieldMarks({ cells, focus: { for: 'city', q, r, worked }, isKnown: everything, workAt });
  assert.ok(marks.every(m => hexDistance(m.q, m.r, q, r) <= 1));
  assert.deepEqual(marks.filter(m => m.strong).map(m => key(m.q, m.r)).sort(), [...worked].sort());
});

test('a plate steps aside for a city tag and for the plates already there', () => {
  const plate = (x, y) => ({ x, w: 40, h: 20, rows: [y, y - 10, y + 10, y - 20, y + 20] });
  assert.deepEqual(placePlates([plate(0, 0), plate(50, 0)], []), [0, 0], 'nothing in the way: all at their best');
  const tag = { x: -30, y: -5, w: 60, h: 20 };
  const clear = (x, y, b) => x + 20 <= b.x || x - 20 >= b.x + b.w || y + 10 <= b.y || y - 10 >= b.y + b.h;
  const plates = [plate(0, 0), plate(10, -22)];
  const at = placePlates(plates, [tag]);
  plates.forEach((p, i) => assert.ok(p.rows.includes(at[i]) && clear(p.x, at[i], tag)));
  assert.ok(Math.abs(at[0] - at[1]) >= 20, 'and off each other');
  // No row is free: the one that covers least.
  assert.deepEqual(placePlates([plate(0, 0)], [{ x: -50, y: -100, w: 100, h: 118 }]), [20]);
});

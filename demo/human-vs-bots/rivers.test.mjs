import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { hexDistance as axialDistance, key } from './hex.js';
import { generate } from './mapgen.js';
import { RIVER_MIN, riverCourses, riversOf } from './rivers.js';

const hexDistance = (a, b) => axialDistance(a.q, a.r, b.q, b.r);
const MAPS = [1, 7, 42, 99, 2024].flatMap(seed => ['small', 'standard', 'large'].map(size => ({ seed, size, cells: generate(seed, size).cells })));
const byKeyOf = cells => new Map(cells.map(c => [key(c.q, c.r), c]));
const hexesOf = rivers => new Set(rivers.flatMap(r => r.hexes.map(h => key(h.q, h.r))));
// What is known after seeing `radius` hexes around some places.
const seenFrom = (places, radius) => (q, r) => places.some(p => hexDistance(p, { q, r }) <= radius);

test('the same map gives the same rivers, whatever the order of its hexes', () => {
  let count = 0;
  for (const { cells } of MAPS) {
    const rivers = riversOf(cells);
    count += rivers.length;
    assert.deepEqual(riversOf(cells), rivers);
    assert.deepEqual(riversOf([...cells].reverse()), rivers);
  }
  assert.ok(count >= MAPS.length, `${count} rivers on ${MAPS.length} maps`);
});

test('a river rises on a hill, crosses land from hex to neighbour and ends in the sea or in another river', () => {
  for (const { cells } of MAPS) {
    const byKey = byKeyOf(cells);
    const earlier = new Set();
    for (const { hexes, mouth, joins } of riversOf(cells)) {
      assert.equal(byKey.get(key(hexes[0].q, hexes[0].r)).terrain, 'hill');
      assert.equal(new Set(hexes.map(h => key(h.q, h.r))).size, hexes.length, 'it never crosses itself');
      const way = mouth ? [...hexes, mouth] : hexes;
      for (let i = 1; i < way.length; i++) assert.equal(hexDistance(way[i - 1], way[i]), 1);
      for (const h of hexes) assert.notEqual(byKey.get(key(h.q, h.r)).terrain, 'water');
      if (joins) assert.ok(earlier.has(key(hexes.at(-1).q, hexes.at(-1).r)));
      else {
        assert.equal(byKey.get(key(mouth.q, mouth.r)).terrain, 'water');
        assert.ok(hexes.length >= RIVER_MIN);
      }
      for (const h of hexes) earlier.add(key(h.q, h.r));
    }
  }
});

test('an unknown hex changes nothing, so a river cannot give it away', () => {
  let cut = 0;
  for (const { cells } of MAPS) {
    const byKey = byKeyOf(cells);
    for (const start of riversOf(cells).map(r => r.hexes[0])) {
      const isKnown = seenFrom([start], 3);
      const rivers = riversOf(cells, isKnown);
      for (const terrain of ['water', 'hill', 'plains']) {
        const other = cells.map(c => (isKnown(c.q, c.r) ? c : { ...c, terrain }));
        assert.deepEqual(riversOf(other, isKnown), rivers);
      }
      for (const { hexes, mouth } of rivers) {
        for (const h of hexes) assert.ok(isKnown(h.q, h.r));
        if (mouth) assert.ok(isKnown(mouth.q, mouth.r));
        else {
          cut += 1;
          // It goes on only from hexes with every neighbour known.
          for (const h of hexes.slice(0, -1)) for (const n of byKey.values()) if (hexDistance(h, n) === 1) assert.ok(isKnown(n.q, n.r));
        }
      }
    }
  }
  assert.ok(cut > 0, 'some rivers were cut at the edge of the known land');
});

test('rivers only grow as the map opens up', () => {
  let grown = 0;
  for (const { cells } of MAPS) {
    const full = hexesOf(riversOf(cells));
    const places = riversOf(cells).slice(0, 2).map(r => r.hexes[0]);
    let before = new Set();
    for (let radius = 1; radius < 14; radius++) {
      const now = hexesOf(riversOf(cells, seenFrom(places, radius)));
      for (const k of before) assert.ok(now.has(k), `${k} went dry at sight ${radius}`);
      for (const k of now) assert.ok(full.has(k));
      before = now;
    }
    grown += before.size;
  }
  assert.ok(grown > 20);
});

test('no hex known, no river; a map without hills has none', () => {
  const { cells } = MAPS[0];
  assert.deepEqual(riversOf(cells, () => false), []);
  assert.deepEqual(riversOf(cells.map(c => ({ ...c, terrain: c.terrain === 'hill' ? 'plains' : c.terrain }))), []);
});

test('a course is one unbroken line that stays in its hexes and out of the way of the units', () => {
  for (const { cells } of MAPS) {
    const rivers = riversOf(cells);
    riverCourses(rivers).forEach((points, i) => {
      const own = new Set([...rivers[i].hexes, rivers[i].mouth].filter(Boolean).map(h => key(h.q, h.r)));
      points.forEach((p, j) => {
        assert.ok([p.x, p.z, p.width, p.alpha].every(Number.isFinite));
        assert.ok(p.width > 0 && p.width < 0.3 && p.alpha >= 0 && p.alpha <= 1);
        assert.ok(own.has(key(p.q, p.r)));
        const x = Math.sqrt(3) * (p.q + p.r / 2);
        const away = Math.hypot(p.x - x, p.z - 1.5 * p.r);
        assert.ok(away < 1.05, `${away} from the middle of its hex`);
        if (j) assert.ok(Math.hypot(p.x - points[j - 1].x, p.z - points[j - 1].z) < 0.45);
      });
      assert.equal(points[0].alpha, 0);
    });
  }
});

test('nothing here rolls dice or reads the clock', () => {
  for (const file of ['rivers.js', 'ground.js', 'terrain2d.js', 'terrain3d.js']) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8'), /Math\.random|Date\.now|performance\.now/, file);
  }
});

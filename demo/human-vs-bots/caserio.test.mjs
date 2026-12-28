// What a city looks like: how big, what stands where, and that it only grows.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { grewInto, LOTS, MOST_HOUSES, SQUARE, TOWN_AT, townPlan, townSize, WALL_AT } from './caserio.js';
import { borderRadius, productionOptionsFor } from './empire.js';

const vendor = new URL('../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export const resolve = (id, context, next) => id === 'three' ? { url: '${vendor}build/three.module.min.js', shortCircuit: true }
    : id.startsWith('three/addons/') ? { url: '${vendor}examples/jsm/' + id.slice(13), shortCircuit: true } : next(id, context);
`)}`, import.meta.url);
globalThis.self ??= globalThis;
const { flagOf, roofOf, townShape } = await import('./caserio3d.js');

const city = (pop, extra = {}) => ({ q: 4, r: 7, owner: 'human', pop, buildings: [], ...extra });
const EVERYTHING = Object.keys(LOTS).concat('walls');

test('a village, a town and a city, by who lives there', () => {
  assert.deepEqual([1, 3, 4, 8, 9, 40].map(pop => townSize({ pop })), [0, 0, 1, 1, 2, 2]);
  assert.equal(townSize({}), 0);
  assert.deepEqual([3, 4, 5, 8, 9, 10].map(pop => grewInto({ pop })), [0, 1, 0, 0, 2, 0]);
  // It is a town the day it takes more land.
  assert.equal(borderRadius({ pop: TOWN_AT[1] - 1 }) < borderRadius({ pop: TOWN_AT[1] }), true);
});

test('one more house for everybody who moves in, and the others stay where they are', () => {
  let last = townPlan(city(1));
  for (let pop = 2; pop <= 30; pop++) {
    const next = townPlan(city(pop));
    assert.ok(next.houses.length === Math.min(MOST_HOUSES, last.houses.length + 1));
    last.houses.forEach((house, i) => assert.deepEqual([next.houses[i].x, next.houses[i].z], [house.x, house.z], `${pop}: ${i}`));
    last = next;
  }
  assert.ok(last.houses[0].old && !last.houses[4].old, 'the first ones are from when it was a village');
});

test('every building a city can have is there to be seen, in a corner of its own', () => {
  const buildings = productionOptionsFor('human').filter(option => option.kind !== 'unit').map(option => option.id);
  assert.deepEqual(new Set(buildings), new Set(EVERYTHING));
  const plan = townPlan(city(12, { buildings: EVERYTHING }));
  assert.equal(plan.lots.length, EVERYTHING.length - 1);
  assert.ok(plan.wall.stone);
  assert.ok(!townPlan(city(2, { buildings: ['walls'] })).wall.stone, 'a village has a fence of stakes');
  const taken = plan.lots.map(({ x, z }) => [x, z]);
  for (let i = 0; i < taken.length; i++) for (let j = i + 1; j < taken.length; j++) assert.ok(Math.hypot(taken[i][0] - taken[j][0], taken[i][1] - taken[j][1]) > 0.5);
});

test('nothing stands on the square, over a road or on the other side of the wall', () => {
  for (const owner of ['human', 'bot']) {
    for (let q = 0; q < 12; q++) {
      const plan = townPlan(city(30, { q, owner, buildings: EVERYTHING }), { roads: [0, 2] });
      for (const { x, z, w, d } of plan.houses) {
        assert.ok(Math.hypot(x - SQUARE.x, z - SQUARE.z) > SQUARE.radius, `${q}: ${x},${z}`);
        for (let side = 0; side < 6; side++) assert.ok(x * Math.cos(side * Math.PI / 3) + z * Math.sin(side * Math.PI / 3) + Math.min(w, d) / 2 < WALL_AT + 0.03, `${q}: ${x},${z}`);
        for (const side of [0, 2]) {
          const along = x * Math.cos(side * Math.PI / 3) + z * Math.sin(side * Math.PI / 3);
          const aside = Math.abs(x * Math.sin(side * Math.PI / 3) - z * Math.cos(side * Math.PI / 3));
          assert.ok(along < 0.45 || aside > 0.2, `${q}: on the road ${x},${z}`);
        }
      }
    }
  }
});

test('the plan says when something changed, and nothing else does', () => {
  const key = (pop, extra, roads) => townPlan(city(pop, extra), { roads }).key;
  assert.equal(key(5), key(5));
  assert.notEqual(key(5), key(6));
  assert.notEqual(key(5), key(5, { buildings: ['market'] }));
  assert.notEqual(key(5), key(5, {}, [3]));
  assert.notEqual(key(5), key(5, { owner: 'bot' }));
});

test('a city is one mesh, light enough to have twenty in sight, and it fits its hex', () => {
  for (const owner of ['human', 'bot']) {
    for (const [pop, most] of [[1, 1000], [5, 2600], [12, 7000], [30, 8000]]) {
      const shape = townShape(townPlan(city(pop, { owner, buildings: pop > 5 ? EVERYTHING : pop > 1 ? ['granary'] : [] })));
      const triangles = shape.attributes.position.count / 3;
      assert.ok(triangles < most, `${owner} ${pop}: ${triangles}`);
      assert.equal(shape.attributes.life.count, shape.attributes.position.count);
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox;
      assert.ok(max.x < 1.02 && min.x > -1.02 && max.z < 1.06 && min.z > -1.06, `${owner} ${pop}: ${JSON.stringify([min, max])}`);
      assert.ok(max.y < 1.95); // the mast of a full city: no higher than a robot
    }
  }
});

test('with everybody who moves in, what stands in the middle goes up', () => {
  for (const owner of ['human', 'bot']) {
    for (const at of TOWN_AT) {
      const [few, more] = [at, at + 2].map(pop => townPlan(city(pop, { owner })));
      assert.equal(few.size, more.size);
      assert.ok(roofOf(more) > roofOf(few) * 1.1, `${owner} ${at}`);
      assert.ok(flagOf(few) > roofOf(few), 'the flag flies over the roof');
    }
    const [village, town, large] = TOWN_AT.map(pop => roofOf(townPlan(city(pop, { owner }))));
    assert.ok(village < large && town < large, `${owner}: ${[village, town, large]}`);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyImprovement,
  buildYieldTable,
  cellYield,
  composeKey,
  countWorks,
  decodeWork,
  improvementBlocker,
  IMPROVEMENTS,
  isTilled,
  isWorking,
  moveCost,
  roadLinks,
  ROAD_COST,
  startTask,
  stepCost,
  TERRAIN_YIELD,
  tickWork,
  TOWER_SIGHT,
  towersOf,
  workCode,
} from './terrain-work.js';
import { key } from './hex.js';

const cell = (terrain, extra = {}) => ({ q: 0, r: 0, terrain, owner: 'neutral', ...extra });

function smallState() {
  const mapCells = [
    { q: 0, r: 0, terrain: 'plains', owner: 'human' },
    { q: 1, r: 0, terrain: 'hill', owner: 'human' },
    { q: 2, r: 0, terrain: 'forest', owner: 'neutral' },
  ];
  return {
    mapCells,
    mapByKey: Object.fromEntries(mapCells.map(c => [key(c.q, c.r), c])),
    humans: [
      { id: 1, kind: 'human', unitType: 'worker', q: 0, r: 0, alive: true },
      { id: 2, kind: 'human', unitType: 'worker', q: 1, r: 0, alive: true },
    ],
    bots: [],
    cities: [],
    research: { human: { researched: ['smeltery'] }, bot: { researched: [] } },
  };
}

test('cellYield reads one cell from the same table the cities use', () => {
  for (const terrain of Object.keys(TERRAIN_YIELD)) assert.deepEqual(cellYield(cell(terrain)), TERRAIN_YIELD[terrain], terrain);
  for (const extra of [{ improvement: 'mine' }, { improvement: 'mine', road: true }, { resource: 'iron' }, { improvement: 'mine', resource: 'iron' }]) {
    const c = cell('hill', extra);
    assert.deepEqual(cellYield(c), buildYieldTable([composeKey(c)])[composeKey(c)]);
  }
  assert.ok(cellYield(cell('hill', { improvement: 'mine' })).prod > TERRAIN_YIELD.hill.prod);
});

test('a mine is allowed only on hills, and only with Smeltery', () => {
  for (const terrain of ['plains', 'desert', 'forest', 'water']) {
    assert.ok(improvementBlocker(cell(terrain), 'mine', { side: 'human', researched: ['smeltery'] }), terrain);
  }
  assert.equal(improvementBlocker(cell('hill'), 'mine', { side: 'human', researched: ['smeltery'] }), null);
  assert.equal(improvementBlocker(cell('hill'), 'mine', { side: 'human', researched: [] }), 'needs-tech');
});

test('a farm is not allowed on forest or hill, only on plains and desert', () => {
  assert.equal(improvementBlocker(cell('forest'), 'farm', { side: 'human' }), 'wrong-terrain');
  assert.equal(improvementBlocker(cell('hill'), 'farm', { side: 'human' }), 'wrong-terrain');
  assert.equal(improvementBlocker(cell('water'), 'farm', { side: 'human' }), 'water');
  assert.equal(improvementBlocker(cell('plains'), 'farm', { side: 'human' }), null);
  assert.equal(improvementBlocker(cell('desert'), 'farm', { side: 'human' }), null);
});

test('roads go on any land; nothing twice, nothing on a city or rival land', () => {
  for (const terrain of ['plains', 'desert', 'forest', 'hill']) assert.equal(improvementBlocker(cell(terrain), 'road', { side: 'bot' }), null, terrain);
  assert.equal(improvementBlocker(cell('plains', { road: true }), 'road', { side: 'bot' }), 'already-built');
  assert.equal(improvementBlocker(cell('plains', { improvement: 'farm' }), 'farm', { side: 'bot' }), 'already-built');
  // A farm and a road share a hex.
  assert.equal(improvementBlocker(cell('plains', { improvement: 'farm' }), 'road', { side: 'bot' }), null);
  assert.equal(improvementBlocker(cell('plains'), 'farm', { side: 'bot', cityHere: true }), 'city-tile');
  assert.equal(improvementBlocker(cell('plains', { owner: 'human' }), 'road', { side: 'bot' }), 'enemy-territory');
  assert.equal(improvementBlocker(cell('plains', { owner: 'bot' }), 'road', { side: 'bot' }), null);
  assert.equal(improvementBlocker(cell('plains'), 'canal', { side: 'bot' }), 'unknown-improvement');
});

test('turns count down once per city phase and the improvement then applies', () => {
  const state = smallState();
  const [farmer, miner] = state.humans;
  startTask(farmer, 'farm');
  startTask(miner, 'mine');
  assert.deepEqual(farmer.task, { improvement: 'farm', turnsLeft: IMPROVEMENTS.farm.turns });
  assert.equal(IMPROVEMENTS.farm.turns, 3);
  assert.equal(IMPROVEMENTS.mine.turns, 4);
  assert.equal(IMPROVEMENTS.road.turns, 2);
  const done = [];
  for (let turn = 1; turn <= 4; turn++) {
    for (const ev of tickWork(state, 'human')) done.push({ turn, ...ev });
    if (turn < 3) assert.equal(state.mapByKey['0,0'].improvement, undefined);
  }
  assert.deepEqual(done.map(d => [d.turn, d.type, d.improvement]), [[3, 'improved', 'farm'], [4, 'improved', 'mine']]);
  assert.equal(state.mapByKey['0,0'].improvement, 'farm');
  assert.equal(state.mapByKey['1,0'].improvement, 'mine');
  assert.equal(isWorking(farmer), false);
  // The other side's workers are not touched.
  assert.deepEqual(tickWork(state, 'bot'), []);
});

test('a job stops when its hex falls to the rival', () => {
  const state = smallState();
  startTask(state.humans[0], 'farm');
  tickWork(state, 'human');
  state.mapByKey['0,0'].owner = 'bot';
  const events = tickWork(state, 'human');
  assert.equal(events[0].type, 'work_stopped');
  assert.equal(events[0].reason, 'enemy-territory');
  assert.equal(state.humans[0].task, null);
});

test('road to road costs 1 third; otherwise the terrain cost; water stays closed, but for a bridge', () => {
  assert.equal(ROAD_COST, 1);
  const road = terrain => cell(terrain, { road: true });
  assert.equal(stepCost(road('plains'), road('hill')), 1);
  assert.equal(stepCost(road('forest'), road('forest')), 1);
  assert.equal(stepCost(cell('plains'), road('hill')), 6);
  assert.equal(stepCost(road('plains'), cell('forest')), 6);
  assert.equal(stepCost(road('plains'), cell('desert')), 3);
  assert.equal(stepCost(road('plains'), cell('water')), Infinity);
  assert.equal(stepCost(cell('plains'), road('water')), 3);
  assert.equal(stepCost(road('plains'), road('water')), 1);
  assert.equal(stepCost(road('water'), cell('forest')), 6);
  assert.equal(moveCost('hill'), 6);
});

test('composite keys and the yield table: +1 food on a farm, +1 prod on a mine', () => {
  assert.equal(composeKey(cell('hill', { improvement: 'mine' })), 'hill|mine');
  assert.equal(composeKey(cell('plains', { road: true })), 'plains');
  assert.equal(composeKey(cell('water')), 'water');
  const table = buildYieldTable(['plains', 'plains|farm', 'desert|farm', 'hill|mine', 'water']);
  assert.deepEqual(table.plains, TERRAIN_YIELD.plains);
  assert.deepEqual(table['plains|farm'], { food: 3, prod: 1, sci: 1 });
  assert.deepEqual(table['desert|farm'], { food: 2, prod: 1, sci: 0 });
  assert.deepEqual(table['hill|mine'], { food: 0, prod: 3, sci: 1 });
  assert.deepEqual(table.water, TERRAIN_YIELD.water);
});

test('work codes round-trip and count by owner; road links follow HEX_DIRS', () => {
  for (const c of [cell('plains'), cell('plains', { road: true }), cell('hill', { road: true, improvement: 'mine' }), cell('desert', { improvement: 'farm' }), cell('hill', { improvement: 'tower' }), cell('forest', { road: true, improvement: 'fence' })]) {
    assert.deepEqual(decodeWork(workCode(c)), { road: !!c.road, improvement: c.improvement || null });
  }
  const c = cell('plains');
  applyImprovement(c, 'road');
  applyImprovement(c, 'farm');
  assert.equal(workCode(c), 'rf');
  assert.deepEqual(countWorks([{ ...c, owner: 'human' }, { ...c, owner: 'bot' }, { q: 1, r: 1, terrain: 'hill', improvement: 'mine', owner: 'human' }], 'human'), { roads: 1, farms: 1, mines: 1, towers: 0, fences: 0 });
  const roads = new Set(['1,0', '0,1']);
  assert.deepEqual(roadLinks(0, 0, (q, r) => roads.has(key(q, r))), [0, 5]);
});

test('roadLinks (drawing): two roads beside the same city meet through it, not directly', () => {
  // City at 0,0 (a road of its own); roads at 1,0 and 1,-1 both touch it and each other.
  const roads = new Set(['0,0', '1,0', '1,-1', '2,-1']);
  const has = (q, r) => roads.has(key(q, r));
  const isCity = (q, r) => q === 0 && r === 0;
  // From 1,0: direction 1 (1,-1) leads to 2,-1, a plain link; direction 2
  // (0,-1) leads to 1,-1, which also touches the city: dropped; direction 3
  // leads to the city itself: kept.
  assert.deepEqual(roadLinks(1, 0, has), [1, 2, 3]);
  assert.deepEqual(roadLinks(1, 0, has, isCity), [1, 3]);
  // The city keeps every link.
  assert.deepEqual(roadLinks(0, 0, has, isCity), roadLinks(0, 0, has));
});

test('a watchtower and a fence go on any land, give nothing, take the place of a farm and stay with whoever built them', () => {
  for (const id of ['tower', 'fence']) {
    for (const terrain of ['plains', 'desert', 'forest', 'hill']) {
      assert.equal(improvementBlocker(cell(terrain), id, { side: 'human' }), null, `${id} ${terrain}`);
      assert.deepEqual(cellYield(cell(terrain, { improvement: id })), TERRAIN_YIELD[terrain]);
    }
    assert.equal(improvementBlocker(cell('plains', { improvement: 'farm' }), id, { side: 'human' }), 'already-built');
    assert.equal(improvementBlocker(cell('plains', { road: true }), id, { side: 'human' }), null);
    assert.equal(isTilled(cell('plains', { improvement: id })), false);
  }
  assert.ok(isTilled(cell('plains', { improvement: 'farm' })));
  assert.equal(isTilled(cell('plains')), false);
  // On nobody's land: it is theirs from now on, and whoever holds the land looks from the tower.
  const state = smallState();
  state.humans[0].q = 2;
  startTask(state.humans[0], 'tower');
  for (let i = 0; i < IMPROVEMENTS.tower.turns; i++) tickWork(state, 'human');
  assert.deepEqual([state.mapByKey['2,0'].improvement, state.mapByKey['2,0'].owner], ['tower', 'human']);
  assert.deepEqual(towersOf(state.mapCells, 'human'), [{ q: 2, r: 0, sight: TOWER_SIGHT }]);
  state.mapByKey['2,0'].owner = 'bot';
  assert.deepEqual([towersOf(state.mapCells, 'human').length, towersOf(state.mapCells, 'bot').length], [0, 1]);
  assert.equal(towersOf([cell('hill', { improvement: 'tower', owner: 'bot' })], 'bot')[0].sight, TOWER_SIGHT + 1);
});

test('a fence is shut to raiders and to nobody else, road or no road', () => {
  const gate = cell('plains', { improvement: 'fence', road: true });
  assert.equal(stepCost(cell('plains'), gate, 'barbarian'), Infinity);
  for (const side of ['human', 'bot', null]) assert.equal(stepCost(cell('plains'), gate, side), moveCost('plains'));
  assert.equal(stepCost(cell('plains', { road: true }), gate, 'human'), ROAD_COST);
  assert.equal(stepCost(gate, cell('plains'), 'barbarian'), moveCost('plains'));
});

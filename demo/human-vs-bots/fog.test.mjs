import assert from 'node:assert/strict';
import test from 'node:test';

import { getLegalUnitActions, serializeGameStateForAI } from './ai-opponent.js';
import { computeVisible, fogSignature, fogStatus, fogView, mergeSeen, rememberWorks, seeAlong, sightRadius } from './fog.js';
import { hexDistance, key } from './hex.js';

// A 15 x 9 plains board (axial rectangle) with optional hills.
function board({ hills = [] } = {}) {
  const mapCells = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 15; c++) {
      const q = c - Math.floor(r / 2);
      mapCells.push({ q, r, terrain: hills.includes(key(q, r)) ? 'hill' : 'plains', owner: 'neutral' });
    }
  }
  const mapByKey = Object.fromEntries(mapCells.map(cell => [key(cell.q, cell.r), cell]));
  return { mapCells, mapByKey };
}

function unit(id, kind, unitType, q, r) {
  return { id, kind, unitType, q, r, hp: 50, hpMax: 50, alive: true, acted: false };
}

function gameState({ humans = [], bots = [], cities = [], hills = [] } = {}) {
  const { mapCells, mapByKey } = board({ hills });
  const byPos = list => Object.fromEntries(list.filter(u => u.alive).map(u => [key(u.q, u.r), u.id]));
  return {
    turn: 3,
    matchMode: 'human-vs-llm',
    mapCells,
    mapByKey,
    humans,
    bots,
    humansByPos: byPos(humans),
    botsByPos: byPos(bots),
    cities,
    cityByPos: Object.fromEntries(cities.map(city => [key(city.q, city.r), city.id])),
  };
}

test('visibility follows the hex radius: 3 for a warrior, 4 for a car or on a hill', () => {
  const state = gameState({ humans: [unit(1, 'human', 'warrior', 5, 4)] });
  const visible = computeVisible(state, 'human');
  for (const cell of state.mapCells) {
    assert.equal(visible.has(key(cell.q, cell.r)), hexDistance(5, 4, cell.q, cell.r) <= 3, `${cell.q},${cell.r}`);
  }
  assert.equal(visible.size, 37);

  const car = unit(2, 'human', 'car', 5, 4);
  assert.equal(sightRadius(car, state.mapByKey), 4);
  assert.equal(computeVisible({ ...state, humans: [car] }, 'human').size, 61);

  const hilly = gameState({ humans: [unit(1, 'human', 'warrior', 5, 4)], hills: ['5,4'] });
  assert.equal(sightRadius(hilly.humans[0], hilly.mapByKey), 4);
  const carOnHill = unit(3, 'human', 'car', 5, 4);
  assert.equal(sightRadius(carOnHill, hilly.mapByKey), 5);
});

test('cities see 3 hexes; dead units see nothing; the other side sees separately', () => {
  const dead = { ...unit(1, 'human', 'warrior', 2, 2), alive: false };
  const state = gameState({ humans: [dead], cities: [{ id: 9, owner: 'human', q: 8, r: 4, pop: 1 }] });
  const visible = computeVisible(state, 'human');
  assert.equal(visible.size, 37);
  assert.ok(visible.has('8,4') && !visible.has('2,2'));
  assert.equal(computeVisible(state, 'bot').size, 0);
});

test('the edge of the map clips the circle', () => {
  const state = gameState({ humans: [unit(1, 'human', 'warrior', 0, 0)] });
  const visible = computeVisible(state, 'human');
  assert.ok(visible.size < 37);
  for (const k of visible) assert.ok(state.mapByKey[k]);
});

test('seen persists after the unit leaves', () => {
  const warrior = unit(1, 'human', 'warrior', 2, 4);
  const state = gameState({ humans: [warrior] });
  let seen = mergeSeen(new Set(), computeVisible(state, 'human'));
  warrior.q = 9;
  const visible = computeVisible(state, 'human');
  seen = mergeSeen(seen, visible);
  const fog = { visible, seen };
  assert.equal(fogStatus(fog, 2, 4), 'seen');
  assert.equal(fogStatus(fog, 9, 4), 'visible');
  assert.equal(fogStatus(fog, 14, 0), 'unknown');
  assert.equal(fogStatus(null, 14, 0), 'visible');
  const signature = fogSignature(fog, state.mapCells);
  assert.equal(signature.length, state.mapCells.length);
  assert.match(signature, /^[vsu]+$/);
  assert.ok(signature.includes('v') && signature.includes('s') && signature.includes('u'));
});

test('fogView omits an enemy 4 hexes away, and so does serializeGameStateForAI', () => {
  const warrior = unit(1, 'human', 'warrior', 3, 4);
  const far = unit(2, 'bot', 'robot', 7, 4);
  const near = unit(3, 'bot', 'robot', 4, 4);
  const farCity = { id: 8, owner: 'bot', name: 'Far', q: 9, r: 2, pop: 1 };
  const state = gameState({ humans: [warrior], bots: [far, near], cities: [farCity] });
  assert.equal(hexDistance(3, 4, 7, 4), 4);
  const view = fogView(state, 'human');
  assert.deepEqual(view.bots.map(u => u.id), [3]);
  assert.deepEqual(Object.values(view.botsByPos), [3]);
  assert.deepEqual(view.cities, []);
  assert.ok(view.mapCells.every(cell => hexDistance(3, 4, cell.q, cell.r) <= 3));
  assert.equal(view.mapByKey['7,4'], undefined);

  const legalActions = getLegalUnitActions({ gameState: view, unit: warrior, teamKind: 'human' });
  const serialized = serializeGameStateForAI({ gameState: view, unit: warrior, teamKind: 'human', legalActions });
  assert.ok(!serialized.units.some(u => u.id === 2));
  assert.ok(serialized.units.some(u => u.id === 3));
  assert.ok(!serialized.cells.some(c => c.q === 7 && c.r === 4));
  assert.deepEqual(serialized.cities, []);
});

test('fogView keeps seen terrain and own units and cities, but drops enemies there', () => {
  const warrior = unit(1, 'human', 'warrior', 3, 4);
  const scout = unit(5, 'human', 'warrior', 12, 0);
  const enemy = unit(2, 'bot', 'robot', 10, 4);
  const ownCity = { id: 7, owner: 'human', name: 'Home', q: 1, r: 4, pop: 2 };
  const state = gameState({ humans: [warrior, scout], bots: [enemy], cities: [ownCity] });
  const seen = new Set(['10,4', '10,5']);
  const view = fogView(state, 'human', { visible: computeVisible(state, 'human'), seen });
  assert.ok(view.mapByKey['10,4']);
  assert.deepEqual(view.humans.map(u => u.id), [1, 5]);
  assert.deepEqual(view.bots, []);
  assert.deepEqual(view.cities.map(c => c.id), [7]);
  assert.equal(view.viewer, 'human');
});

test('legal actions under fogView are identical for adjacent targets', () => {
  const warrior = unit(1, 'human', 'warrior', 5, 4);
  const settler = unit(4, 'human', 'settler', 2, 6);
  const adjacent = unit(2, 'bot', 'robot', 6, 4);
  const far = unit(3, 'bot', 'robot', 11, 2);
  const state = gameState({
    humans: [warrior, settler],
    bots: [adjacent, far],
    cities: [{ id: 9, owner: 'bot', name: 'Rival', q: 10, r: 6, pop: 1 }],
  });
  for (const active of [warrior, settler]) {
    const full = getLegalUnitActions({ gameState: state, unit: active, teamKind: 'human' });
    const fogged = getLegalUnitActions({ gameState: fogView(state, 'human'), unit: active, teamKind: 'human' });
    assert.deepEqual(fogged, full);
  }
  const botFull = getLegalUnitActions({ gameState: state, unit: adjacent, teamKind: 'bot' });
  const botFogged = getLegalUnitActions({ gameState: fogView(state, 'bot'), unit: adjacent, teamKind: 'bot' });
  assert.deepEqual(botFogged, botFull);
  assert.ok(botFull.some(a => a.type === 'attack' && a.targetId === 1));
});

test('a research sight bonus widens units and cities of that side only; a tank sees like a car', () => {
  const state = gameState({ humans: [unit(1, 'human', 'warrior', 5, 4)], bots: [unit(2, 'bot', 'robot', 9, 4)] });
  assert.equal(computeVisible(state, 'human').size, 37);
  const boosted = { ...state, sightBonus: { human: 1, bot: 0 } };
  assert.equal(computeVisible(boosted, 'human').size, 61);
  assert.equal(computeVisible(boosted, 'bot').size, computeVisible(state, 'bot').size);
  const withCity = { ...boosted, humans: [], cities: [{ id: 9, owner: 'human', q: 5, r: 4 }] };
  assert.equal(computeVisible(withCity, 'human').size, 61);
  assert.equal(sightRadius(unit(3, 'human', 'tank', 5, 4), state.mapByKey), 4);
});

test('seeAlong gives what a unit sees from each hex it walks, hills and research included', () => {
  const state = gameState({ hills: ['5,4'] });
  const warrior = unit(1, 'human', 'warrior', 7, 4);
  const at = path => seeAlong(state, 'human', warrior, path);
  assert.equal(at([]).size, 0);
  assert.equal(at([{ q: 7, r: 4 }]).size, 37);
  const walk = at([{ q: 3, r: 4 }, { q: 4, r: 4 }, { q: 5, r: 4 }, { q: 6, r: 4 }, { q: 7, r: 4 }]);
  assert.ok(walk.has('0,4') && walk.has('10,4'));
  // The hill on the way sees 4 hexes; the unit's own place now does not count.
  assert.ok(hexDistance(5, 4, 5, 0) === 4 && walk.has('5,0'));
  const wide = seeAlong({ ...state, sightBonus: { human: 1, bot: 0 } }, 'human', warrior, [{ q: 7, r: 4 }]);
  assert.ok(wide.size > 37);
  assert.equal(seeAlong({ ...state, sightBonus: { human: 1, bot: 0 } }, 'bot', warrior, [{ q: 7, r: 4 }]).size, 37);
});

test('works are remembered as last seen: a rival road built in the fog stays hidden until looked at', () => {
  const state = gameState({ humans: [unit(1, 'human', 'warrior', 2, 4)] });
  state.mapByKey[key(3, 4)].road = true;
  state.mapByKey[key(12, 4)].improvement = 'farm';
  const visible = computeVisible(state, 'human');
  const seen = mergeSeen(null, visible);
  seen.add(key(12, 4));
  let works = rememberWorks(null, visible, state.mapByKey);
  assert.equal(works[key(3, 4)], 'r');
  assert.equal(works[key(12, 4)], undefined, 'never in sight');
  let view = fogView(state, 'human', { visible, seen, works });
  assert.equal(view.mapByKey[key(3, 4)].road, true);
  assert.equal(view.mapByKey[key(12, 4)].improvement, null, 'a farm seen nowhere is not known');
  // The unit walks away; the road is removed in the fog... and a farm appears.
  state.humans[0].q = 9;
  state.humansByPos = { [key(9, 4)]: 1 };
  state.mapByKey[key(3, 4)].road = false;
  state.mapByKey[key(2, 4)].improvement = 'farm';
  const later = computeVisible(state, 'human');
  works = rememberWorks(works, later, state.mapByKey);
  view = fogView(state, 'human', { visible: later, seen: mergeSeen(seen, later), works });
  assert.equal(view.mapByKey[key(3, 4)].road, true, 'still remembered');
  assert.ok(!view.mapByKey[key(2, 4)].improvement, 'built out of sight');
  assert.equal(state.mapByKey[key(3, 4)].road, false, 'the real map is untouched');
  // In sight again: the memory catches up.
  works = rememberWorks(works, new Set([key(3, 4), key(2, 4)]), state.mapByKey);
  assert.equal(works[key(3, 4)], undefined);
  assert.equal(works[key(2, 4)], 'f');
});

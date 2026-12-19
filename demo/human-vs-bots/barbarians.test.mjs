// M8: raider camps, raiders and resources on the hex map (barbarians.js),
// over civ-lite's barbarian-model and resource-model.
import assert from 'node:assert/strict';
import test from 'node:test';

import { shouldSpawnFromCamp } from '../civ-lite/barbarian-model.js';
import { RESOURCE_DEFS } from '../civ-lite/resource-model.js';
import {
  CAMP_MIN_CAPITAL_DISTANCE,
  CAPITAL_RESOURCE_RANGE,
  CAPITAL_RESOURCES,
  CAMP_SPACING,
  CAMP_START_TURN,
  campCount,
  campPhase,
  costsTo,
  placeResourcesHex,
  playRaider,
  raiderAction,
  raiderTarget,
  RAIDERS_PER_CAMP,
  rebuildBarbarianIndex,
  spawnCadence,
  SPAWN_CADENCE,
  toGrid,
} from './barbarians.js';
import { cityEconomy, createHexCity } from './empire.js';
import { boardProblems, createMatch, playRound } from './headless.js';
import { hexDistance, key } from './hex.js';
import { isOccupied } from './rules.js';

const SEEDS = [1, 42, 777, 2024, 31337];

function landCells(state) {
  return state.mapCells.filter(cell => cell.terrain !== 'water');
}

test('toGrid lays the axial rectangle out as a plain grid and maps back', () => {
  const { state } = createMatch(7, 'small', { barbarians: false });
  const g = toGrid(state.mapCells);
  assert.equal(g.grid.length, g.height);
  for (const row of g.grid) assert.equal(row.length, g.width);
  for (const cell of state.mapCells) {
    const { x, y } = g.toXY(cell.q, cell.r);
    assert.equal(g.grid[y][x], cell.terrain);
    assert.deepEqual(g.toHex(x, y), { q: cell.q, r: cell.r });
  }
  // A missing cell reads as water.
  const holed = state.mapCells.filter(cell => !(cell.q === state.mapCells[5].q && cell.r === state.mapCells[5].r));
  const h = toGrid(holed);
  const { x, y } = h.toXY(state.mapCells[5].q, state.mapCells[5].r);
  assert.equal(h.grid[y][x], 'water');
  assert.deepEqual(toGrid([]).grid, []);
});

test('camps: none before turn 8, then land only, at least 5 hexes from every capital, spaced apart', () => {
  for (const seed of SEEDS) {
    for (const size of ['small', 'standard', 'large']) {
      const { state } = createMatch(seed, size);
      assert.deepEqual(campPhase(state, { turn: CAMP_START_TURN - 1, mapSize: size }), []);
      assert.equal(state.camps.length, 0);
      const events = campPhase(state, { turn: CAMP_START_TURN, mapSize: size });
      assert.equal(state.camps.length, campCount(size), `seed ${seed} ${size}`);
      assert.equal(events.filter(e => e.type === 'camp_founded').length, campCount(size));
      const capitals = state.cities.filter(city => city.capital);
      for (const camp of state.camps) {
        const cell = state.mapByKey[key(camp.q, camp.r)];
        assert.ok(cell, `camp ${camp.id} on a missing cell`);
        assert.notEqual(cell.terrain, 'water', `camp ${camp.id} on water`);
        for (const cap of capitals) assert.ok(hexDistance(cap.q, cap.r, camp.q, camp.r) >= CAMP_MIN_CAPITAL_DISTANCE, `seed ${seed} ${size}: camp ${key(camp.q, camp.r)} near ${cap.name}`);
        for (const other of state.camps) if (other !== camp) assert.ok(hexDistance(other.q, other.r, camp.q, camp.r) >= CAMP_SPACING);
      }
      // Each new camp starts with one raider; camps plant only once.
      assert.equal(state.barbarians.length, campCount(size));
      campPhase(state, { turn: CAMP_START_TURN + 1, mapSize: size });
      assert.equal(state.camps.length, campCount(size));
      assert.deepEqual(boardProblems(state), []);
    }
  }
});

test('camps prefer hexes nobody sees', () => {
  const { state } = createMatch(42, 'standard');
  const seen = new Set();
  for (const side of ['human', 'bot']) for (const k of state.fog[side].visible) seen.add(k);
  campPhase(state, { turn: CAMP_START_TURN, avoid: seen });
  assert.equal(state.camps.length, campCount('standard'));
  for (const camp of state.camps) assert.equal(seen.has(key(camp.q, camp.r)), false);
});

test('spawn cadence matches shouldSpawnFromCamp, by difficulty, up to the cap per camp', () => {
  assert.deepEqual(SPAWN_CADENCE, { easy: 6, normal: 5, hard: 4 });
  assert.equal(spawnCadence('unknown'), SPAWN_CADENCE.normal);
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const { state } = createMatch(1, 'small');
    campPhase(state, { turn: CAMP_START_TURN, mapSize: 'small', difficulty });
    const camp = state.camps[0];
    const spawns = [];
    for (let turn = CAMP_START_TURN + 1; turn <= 40; turn++) {
      const before = { ...camp };
      // Clear this camp's raiders so the cap never hides a spawn.
      for (const unit of state.barbarians) if (unit.campId === camp.id) unit.alive = false;
      state.barbarians = state.barbarians.filter(u => u.alive);
      rebuildBarbarianIndex(state);
      const expected = shouldSpawnFromCamp(before, turn, spawnCadence(difficulty));
      const events = campPhase(state, { turn, mapSize: 'small', difficulty });
      const spawned = events.some(e => e.type === 'raider_spawned' && e.campId === camp.id);
      assert.equal(spawned, expected, `${difficulty} turn ${turn}`);
      if (spawned) spawns.push(turn);
    }
    const gap = spawnCadence(difficulty);
    assert.deepEqual(spawns.slice(0, 3), [CAMP_START_TURN + gap, CAMP_START_TURN + 2 * gap, CAMP_START_TURN + 3 * gap]);
  }
  // With raiders alive the camp stops at RAIDERS_PER_CAMP.
  const { state } = createMatch(1, 'small');
  campPhase(state, { turn: CAMP_START_TURN, mapSize: 'small' });
  for (let turn = CAMP_START_TURN + 1; turn <= 60; turn++) campPhase(state, { turn, mapSize: 'small' });
  for (const camp of state.camps) assert.ok(state.barbarians.filter(u => u.campId === camp.id).length <= RAIDERS_PER_CAMP);
});

test('a raider steps toward the nearest city and never into one', () => {
  let checked = 0;
  let closer = 0;
  for (const seed of SEEDS) {
    const { state } = createMatch(seed, 'standard');
    campPhase(state, { turn: CAMP_START_TURN });
    for (const unit of state.barbarians) {
      const city = raiderTarget(state, unit);
      const nearest = Math.min(...state.cities.map(c => hexDistance(unit.q, unit.r, c.q, c.r)));
      assert.equal(hexDistance(unit.q, unit.r, city.q, city.r), nearest);
      const action = raiderAction(state, unit);
      if (action.type !== 'move') continue;
      // Toward = a lower travel cost to the city (around water when needed).
      const costs = costsTo(state, city);
      const before = costs.get(key(unit.q, unit.r));
      playRaider(state, unit);
      assert.ok(costs.get(key(unit.q, unit.r)) < before, `seed ${seed}: raider ${unit.id} moved away`);
      closer += hexDistance(unit.q, unit.r, city.q, city.r) < nearest ? 1 : 0;
      assert.equal(state.cities.some(c => c.q === unit.q && c.r === unit.r), false);
      checked += 1;
    }
  }
  assert.ok(checked >= 5, `only ${checked} raider steps checked`);
  // A step can go sideways round a forest or a hill (same distance, cheaper
  // path), so only most steps need to get closer as the crow flies.
  assert.ok(closer * 2 >= checked, `${closer} of ${checked} steps got closer as the crow flies`);
});

test('a raider next to a guarded city attacks the garrison; next to an empty one it plunders', () => {
  const { state } = createMatch(42, 'standard');
  const cap = state.cities.find(c => c.owner === 'human' && c.capital);
  const ring = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]
    .map(([dq, dr]) => state.mapByKey[key(cap.q + dq, cap.r + dr)])
    .filter(cell => cell && cell.terrain !== 'water' && !isOccupied(state, cell.q, cell.r));
  // Clear the capital's own hex of units so it is undefended.
  const onCap = state.humans.find(u => u.alive && u.q === cap.q && u.r === cap.r);
  if (onCap) {
    onCap.alive = false;
    delete state.humansByPos[key(cap.q, cap.r)];
  }
  for (const u of state.humans) if (u.alive && hexDistance(u.q, u.r, cap.q, cap.r) <= 2) {
    u.alive = false;
    delete state.humansByPos[key(u.q, u.r)];
  }
  const at = ring[0];
  const unit = { id: state.nextId++, kind: 'barbarian', unitType: 'raider', q: at.q, r: at.r, hp: 70, hpMax: 70, atk: 16, def: 10, mpMax: 3, movesLeft: 3, alive: true, campId: null };
  state.barbarians.push(unit);
  rebuildBarbarianIndex(state);
  cap.food = 6;
  const played = playRaider(state, unit);
  assert.equal(played.action.type, 'plunder');
  const ev = played.events[0];
  assert.equal(ev.type, 'plundered');
  assert.equal(ev.cityId, cap.id);
  assert.ok(ev.prod > 0 || ev.food > 0);
  // Now a warrior guards the capital: the raider attacks it.
  const guard = { id: state.nextId++, kind: 'human', unitType: 'warrior', q: cap.q, r: cap.r, hp: 100, hpMax: 100, atk: 16, def: 10, mpMax: 3, movesLeft: 3, alive: true };
  state.humans.push(guard);
  state.humansByPos[key(cap.q, cap.r)] = guard.id;
  const fight = playRaider(state, unit);
  assert.equal(fight.action.type, 'attack');
  assert.equal(fight.action.targetId, guard.id);
  const hit = fight.events.find(e => e.type === 'attacked');
  assert.ok(hit.modifiers.includes('City'));
});

test('resources sit only on allowed terrain, never on a city, the same for the same map', () => {
  for (const seed of SEEDS) {
    const { state } = createMatch(seed, 'standard');
    const placed = state.mapCells.filter(cell => cell.resource);
    assert.ok(placed.length >= 8, `seed ${seed}: ${placed.length} resources`);
    for (const cell of placed) {
      const def = RESOURCE_DEFS[cell.resource];
      assert.ok(def, cell.resource);
      assert.ok(def.terrains.includes(cell.terrain), `${cell.resource} on ${cell.terrain}`);
      assert.equal(state.cities.some(c => c.q === cell.q && c.r === cell.r), false);
    }
    // Each capital starts with CAPITAL_RESOURCES within CAPITAL_RESOURCE_RANGE.
    for (const cap of state.cities.filter(c => c.capital)) {
      const near = placed.filter(cell => hexDistance(cell.q, cell.r, cap.q, cap.r) <= CAPITAL_RESOURCE_RANGE).length;
      assert.ok(near >= CAPITAL_RESOURCES, `seed ${seed}: ${near} resources near ${cap.name}`);
    }
    const again = createMatch(seed, 'standard').state.mapCells.filter(cell => cell.resource).map(cell => `${key(cell.q, cell.r)}:${cell.resource}`);
    assert.deepEqual(again, placed.map(cell => `${key(cell.q, cell.r)}:${cell.resource}`));
    assert.ok(landCells(state).length > placed.length);
  }
  // placeResourcesHex never writes onto water even when asked for many.
  const { state } = createMatch(5, 'small', { barbarians: false });
  for (const cell of state.mapCells) delete cell.resource;
  const out = placeResourcesHex(state, { targetCount: 200 });
  for (const item of out) assert.notEqual(state.mapByKey[key(item.q, item.r)].terrain, 'water');
});

test('a resource yield reaches cityEconomy through the composite key', () => {
  const terrain = { '2,2': 'plains', '3,2': 'forest', '3,1': 'hill', '2,1': 'desert', '1,2': 'desert', '1,3': 'water', '2,3': 'desert' };
  const cells = [];
  for (let q = 0; q < 5; q++) for (let r = 0; r < 5; r++) cells.push({ q, r, terrain: terrain[key(q, r)] || 'water', owner: 'neutral' });
  const mapByKey = Object.fromEntries(cells.map(cell => [key(cell.q, cell.r), cell]));
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 });
  const before = cityEconomy(city, mapByKey).totalYields;
  mapByKey['3,1'].resource = 'iron';
  const iron = cityEconomy(city, mapByKey).totalYields;
  assert.deepEqual(iron, { ...before, prod: before.prod + RESOURCE_DEFS.iron.yield.prod });
  // A mine on the iron hill stacks: +1 more prod.
  mapByKey['3,1'].improvement = 'mine';
  assert.deepEqual(cityEconomy(city, mapByKey).totalYields, { ...iron, prod: iron.prod + 1 });
});

test('a played match: camps by turn 12 and raiders that close in on cities', () => {
  for (const seed of SEEDS.slice(0, 3)) {
    const match = createMatch(seed, 'standard');
    for (let t = 0; t < 12; t++) playRound(match, { keepPlaying: true });
    assert.equal(match.barbs.firstCampTurn, CAMP_START_TURN);
    assert.ok(match.state.camps.length >= 1, `seed ${seed}: no camp by turn 12`);
    assert.ok(match.barbs.spawned >= campCount('standard'));
    const steps = match.barbs.raiderSteps;
    assert.ok(steps.length >= 1, `seed ${seed}: no raider moved`);
    assert.deepEqual(boardProblems(match.state), []);
  }
});

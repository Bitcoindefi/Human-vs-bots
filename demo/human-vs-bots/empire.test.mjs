import assert from 'node:assert/strict';
import test from 'node:test';

import {
  advanceBeacons,
  advanceCity,
  BEACON_TURNS,
  beaconTaken,
  bestMilitaryUnit,
  bordersShare,
  cancelBeaconsInCity,
  canFoundCity,
  canQueueItem,
  captureCity,
  chooseAutoBuild,
  cityEconomy,
  claimCityTerritory,
  conquerTileBlocker,
  createHexCity,
  dominionWinner,
  foundCityBlocker,
  hexCityMap,
  isSideEliminated,
  nextCityName,
  productionOptionsFor,
  queueItem,
  releaseCityTerritory,
  refreshQueueOptions,
  removeQueueItem,
  startBeacon,
  TERRAIN_YIELD,
  transferCityTerritory,
  unitDisplayName,
  updateDominionStreaks,
} from './empire.js';
import { key } from './hex.js';

function makeMap(width, height, terrainAt = () => 'plains') {
  const cells = [];
  for (let q = 0; q < width; q++) {
    for (let r = 0; r < height; r++) {
      cells.push({ q, r, terrain: terrainAt(q, r), owner: 'neutral' });
    }
  }
  return { cells, mapByKey: Object.fromEntries(cells.map(cell => [key(cell.q, cell.r), cell])) };
}

// Centre (2,2) plains; hex neighbours forest, hill, desert x3 and water.
// The two square corners (3,3) and (1,1) are plains and must not be worked.
function sevenHexFixture() {
  const terrain = {
    '2,2': 'plains',
    '3,2': 'forest',
    '3,1': 'hill',
    '2,1': 'desert',
    '1,2': 'desert',
    '1,3': 'water',
    '2,3': 'desert',
    '3,3': 'plains',
    '1,1': 'plains',
  };
  return makeMap(5, 5, (q, r) => terrain[key(q, r)] || 'water');
}

test('TERRAIN_YIELD covers the five terrains with food, prod and sci', () => {
  assert.deepEqual(Object.keys(TERRAIN_YIELD).sort(), ['desert', 'forest', 'hill', 'plains', 'water']);
  for (const yields of Object.values(TERRAIN_YIELD)) {
    assert.deepEqual(Object.keys(yields).sort(), ['food', 'prod', 'sci']);
  }
});

test('hexCityMap has exactly 7 entries and excludes the square corners', () => {
  const { mapByKey } = sevenHexFixture();
  const map = hexCityMap(mapByKey, 2, 2);
  const entries = Object.entries(map).flatMap(([r, row]) => Object.keys(row).map(q => `${q},${r}`));
  assert.equal(entries.length, 7);
  assert.deepEqual(entries.sort(), ['1,2', '1,3', '2,1', '2,2', '2,3', '3,1', '3,2']);
  assert.equal(map[3]?.[3], undefined);
  assert.equal(map[1]?.[1], undefined);
  assert.equal(map[2][2], 'plains');
});

test('createHexCity mirrors q,r into x,y and starts an empty queue', () => {
  const city = createHexCity({ id: 4, owner: 'human', name: 'Haven', q: 6, r: 3, capital: true, foundedTurn: 1 });
  assert.equal(city.x, 6);
  assert.equal(city.y, 3);
  assert.equal(city.pop, 1);
  assert.equal(city.prod, 0);
  assert.deepEqual(city.buildings, []);
  assert.deepEqual(city.queue.items, []);
  assert.equal(city.queue.progress, 0);
  assert.equal(city.capital, true);
});

test('cityEconomy matches the hand-computed yields on the 7-hex fixture', () => {
  const { mapByKey } = sevenHexFixture();
  // pop 2: centre plains (2/1/1) + forest (1/2/0) + hill (0/2/1)
  const pop2 = cityEconomy(createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 }), mapByKey);
  assert.deepEqual(pop2.totalYields, { food: 3, prod: 5, sci: 2 });
  assert.equal(pop2.workedTiles.length, 3);
  // pop 3 adds one desert (1/1/0); the plains corners are never worked.
  const pop3 = cityEconomy(createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 3 }), mapByKey);
  assert.deepEqual(pop3.totalYields, { food: 4, prod: 6, sci: 2 });
  assert.equal(pop3.workedTiles.some(tile => (tile.x === 3 && tile.y === 3) || (tile.x === 1 && tile.y === 1)), false);
});

test('a city grows when stored food reaches 8 * pop', () => {
  const { mapByKey } = makeMap(5, 5);
  let city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 });
  // pop 1 works centre + 1 plains: 4 food a turn, needs 8.
  city = advanceCity(city, mapByKey).city;
  assert.equal(city.pop, 1);
  assert.equal(city.food, 4);
  const second = advanceCity(city, mapByKey);
  assert.equal(second.grew, true);
  assert.equal(second.city.pop, 2);
  assert.equal(second.city.food, 0);
  // pop 2 needs 16: 6 food a turn takes 3 turns.
  city = second.city;
  city = advanceCity(city, mapByKey).city;
  city = advanceCity(city, mapByKey).city;
  assert.equal(city.pop, 2);
  city = advanceCity(city, mapByKey).city;
  assert.equal(city.pop, 3);
});

test('a 10-cost warrior completes on turn 4 and city.prod stays 0 (no double count)', () => {
  const { mapByKey } = makeMap(5, 5);
  let city = queueItem(createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 }), 'warrior').city;
  // prod per turn: 2, 2, 3 (pop 2 from turn 3), 3 -> 10 on turn 4.
  const progress = [];
  let completedOn = null;
  for (let turn = 1; turn <= 5 && !completedOn; turn++) {
    const result = advanceCity(city, mapByKey);
    city = result.city;
    assert.equal(city.prod, 0);
    progress.push(city.queue.progress);
    if (result.completed.some(item => item.id === 'warrior')) completedOn = turn;
  }
  assert.deepEqual(progress, [2, 4, 7, 0]);
  assert.equal(completedOn, 4);
  assert.deepEqual(city.queue.items, []);
});

test('a production multiplier scales output and carries fractions', () => {
  const { mapByKey } = makeMap(5, 5);
  let city = queueItem(createHexCity({ id: 1, owner: 'bot', name: 'B', q: 2, r: 2 }), 'robot').city;
  city = advanceCity(city, mapByKey, { prodMultiplier: 1.25 }).city; // 2 * 1.25 = 2.5
  assert.equal(city.queue.progress, 2);
  assert.equal(city.prodCarry, 0.5);
  city = advanceCity(city, mapByKey, { prodMultiplier: 1.25 }).city; // 2.5 + 0.5 = 3
  assert.equal(city.queue.progress, 5);
});

test('completed buildings are added once', () => {
  const { mapByKey } = makeMap(5, 5);
  let city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 });
  city = queueItem(city, 'granary').city;
  assert.equal(canQueueItem(city, 'granary').reason, 'already-queued');
  city.queue.progress = 11;
  const result = advanceCity(city, mapByKey);
  assert.deepEqual(result.city.buildings, ['granary']);
  assert.equal(canQueueItem(result.city, 'granary').reason, 'already-built');
});

test('a settler requires pop >= 2 and consumes 1 pop', () => {
  const { mapByKey } = makeMap(5, 5);
  const small = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 });
  assert.equal(canQueueItem(small, 'settler').ok, false);
  assert.equal(queueItem(small, 'settler').reason, 'settler-needs-pop-2');

  let city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 });
  const queued = queueItem(city, 'settler');
  assert.equal(queued.ok, true);
  city = queued.city;
  city.queue.progress = 19;
  const result = advanceCity(city, mapByKey);
  assert.deepEqual(result.completed.map(item => item.unitType), ['settler']);
  assert.equal(result.city.pop, 1);
});

test('a finished settler waits at the front of the queue while pop is 1', () => {
  const { mapByKey } = makeMap(5, 5);
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 1 });
  city.queue.items.push({ ...city.queue.options.find(option => option.id === 'settler') });
  city.queue.progress = 19;
  const result = advanceCity(city, mapByKey);
  assert.deepEqual(result.completed, []);
  assert.equal(result.blocked[0].reason, 'settler-needs-pop-2');
  assert.equal(result.city.queue.items[0].id, 'settler');
  assert.equal(result.city.pop, 1);
});

test('removeQueueItem drops an item and resets progress only for the head', () => {
  let city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 });
  city = queueItem(city, 'warrior').city;
  city = queueItem(city, 'car').city;
  city.queue.progress = 5;
  const tailRemoved = removeQueueItem(city, 1);
  assert.deepEqual(tailRemoved.queue.items.map(item => item.id), ['warrior']);
  assert.equal(tailRemoved.queue.progress, 5);
  const headRemoved = removeQueueItem(city, 0);
  assert.deepEqual(headRemoved.queue.items.map(item => item.id), ['car']);
  assert.equal(headRemoved.queue.progress, 0);
});

test('productionOptionsFor lists every implemented item with the spec costs', () => {
  const human = productionOptionsFor('human');
  const bot = productionOptionsFor('bot');
  const costs = options => Object.fromEntries(options.map(option => [option.id, option.cost]));
  const buildings = { granary: 12, library: 16, walls: 14, market: 14, workshop: 24, datahall: 36, beacon: 120 };
  assert.deepEqual(costs(human), { warrior: 10, car: 18, tank: 30, settler: 20, worker: 16, ...buildings });
  assert.deepEqual(costs(bot), { robot: 14, robot_mk2: 20, sentinel: 30, settler: 20, worker: 16, ...buildings });
  const labels = Object.fromEntries(human.filter(o => o.kind === 'building').map(o => [o.id, o.label]));
  assert.deepEqual(labels, { granary: 'Grain Store', walls: 'Ramparts', library: 'Archive', market: 'Exchange', workshop: 'Workshop', datahall: 'Datahall' });
  // Workers (M6) come with Surveying.
  assert.ok(!productionOptionsFor('human', []).some(o => o.id === 'worker'));
  assert.ok(productionOptionsFor('human', ['seed_saving', 'surveying']).some(o => o.id === 'worker'));
  assert.ok(productionOptionsFor('bot', ['seed_saving', 'surveying']).some(o => o.id === 'worker'));
});

test('research gates the menu: car is not offered before Smeltery', () => {
  const ids = researched => productionOptionsFor('human', researched).map(o => o.id);
  assert.deepEqual(ids([]), ['warrior', 'settler']);
  assert.deepEqual(productionOptionsFor('bot', []).map(o => o.id), ['robot', 'settler']);
  assert.ok(!ids(['stoneshaping']).includes('car'));
  assert.ok(ids(['stoneshaping']).includes('walls'));
  assert.ok(ids(['stoneshaping', 'smeltery']).includes('car'));
  assert.ok(productionOptionsFor('bot', ['stoneshaping', 'smeltery']).some(o => o.id === 'robot_mk2'));
  assert.ok(!productionOptionsFor('bot', ['stoneshaping', 'smeltery']).some(o => o.id === 'car'));
  assert.ok(ids(['deep_signal']).includes('beacon'));
  let city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, researched: [] });
  assert.equal(canQueueItem(city, 'car').reason, 'unknown-item');
  city = refreshQueueOptions(city, ['stoneshaping', 'smeltery']);
  assert.equal(canQueueItem(city, 'car').ok, true);
  assert.deepEqual(captureCity({ ...city, pop: 3 }, 'bot', []).city.queue.options.map(o => o.id), ['robot', 'settler']);
});

test('the library adds science through CITY_BUILDINGS, the Workshop and Datahall through EXTRA_BUILDINGS', () => {
  const { mapByKey } = sevenHexFixture();
  const base = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 });
  assert.equal(cityEconomy(base, mapByKey).totalYields.sci, 2);
  assert.equal(cityEconomy({ ...base, buildings: ['library'] }, mapByKey).totalYields.sci, 4);
  assert.deepEqual(cityEconomy({ ...base, buildings: ['workshop', 'datahall'] }, mapByKey).totalYields, { food: 3, prod: 7, sci: 5 });
  // A capital adds 1 science.
  assert.equal(cityEconomy({ ...base, capital: true }, mapByKey).totalYields.sci, 3);
});

test('the Beacon: one per side, counts down 5 turns, and capture cancels it', () => {
  let city = createHexCity({ id: 7, owner: 'human', name: 'A', q: 2, r: 2, pop: 3 });
  const other = createHexCity({ id: 8, owner: 'human', name: 'B', q: 6, r: 2, pop: 3 });
  city = queueItem(city, 'beacon').city;
  assert.equal(beaconTaken({ human: null, bot: null }, [city], 'human'), true);
  assert.equal(canQueueItem(other, 'beacon', { beaconTaken: true }).reason, 'beacon-taken');
  assert.equal(canQueueItem(city, 'beacon').reason, 'already-queued');
  city.queue.progress = 119;
  const done = advanceCity(city, sevenHexFixture().mapByKey);
  assert.deepEqual(done.completed.map(item => item.id), ['beacon']);
  assert.ok(!done.city.buildings.includes('beacon'));

  let beacons = startBeacon({ human: null, bot: null }, 'human', 7);
  assert.equal(beacons.human.turnsLeft, BEACON_TURNS);
  let winners = [];
  for (let turn = 1; turn <= BEACON_TURNS; turn++) {
    const step = advanceBeacons(beacons, [city]);
    beacons = step.beacons;
    winners = step.winners;
    if (turn < BEACON_TURNS) assert.deepEqual(winners, [], 'turn ' + turn);
  }
  assert.deepEqual(winners, ['human']);

  beacons = startBeacon({ human: null, bot: null }, 'human', 7);
  beacons = advanceBeacons(beacons, [city]).beacons;
  const captured = advanceBeacons(beacons, [{ ...city, owner: 'bot' }]);
  assert.equal(captured.beacons.human, null);
  assert.deepEqual(captured.cancelled, ['human']);
  assert.deepEqual(captured.winners, []);
  const cancelled = cancelBeaconsInCity(startBeacon({ human: null, bot: null }, 'human', 7), 7);
  assert.deepEqual(cancelled.cancelled, ['human']);
  assert.equal(cancelled.beacons.human, null);
});

test('a mined hill adds +1 prod to a city working it, a farm +1 food', () => {
  const { mapByKey } = sevenHexFixture();
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 });
  const before = cityEconomy(city, mapByKey).totalYields;
  mapByKey['3,1'].improvement = 'mine';
  assert.equal(hexCityMap(mapByKey, 2, 2)[1][3], 'hill|mine');
  const mined = cityEconomy(city, mapByKey).totalYields;
  assert.deepEqual(mined, { ...before, prod: before.prod + 1 });
  // A farm on a worked desert hex: +1 food (pop 3 works one desert).
  const pop3 = { ...city, pop: 3 };
  const dry = cityEconomy(pop3, mapByKey).totalYields;
  for (const k of ['2,1', '1,2', '2,3']) mapByKey[k].improvement = 'farm';
  assert.deepEqual(cityEconomy(pop3, mapByKey).totalYields, { ...dry, food: dry.food + 1 });
  // A road changes no yield.
  mapByKey['3,2'].road = true;
  assert.deepEqual(cityEconomy(pop3, mapByKey).totalYields, { ...dry, food: dry.food + 1 });
});

test('chooseAutoBuild: a worker once Surveying opens it, while short of workersWanted', () => {
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 2 });
  const available = ['warrior', 'settler', 'worker', 'granary'];
  assert.equal(chooseAutoBuild({ side: 'human', city, cityCount: 1, militaryCount: 3, workerCount: 0, available }), 'worker');
  assert.equal(chooseAutoBuild({ side: 'human', city, cityCount: 1, militaryCount: 3, workerCount: 1, available }), 'settler');
  assert.equal(chooseAutoBuild({ side: 'human', city, cityCount: 4, militaryCount: 9, workerCount: 1, available }), 'worker');
  // Callers that do not count workers (and the legacy menu) never get one.
  assert.equal(chooseAutoBuild({ side: 'human', city, cityCount: 1, militaryCount: 3, available }), 'settler');
});

test('chooseAutoBuild with research: best unit, new buildings, Beacon first in its city', () => {
  const city = createHexCity({ id: 1, owner: 'bot', name: 'B', q: 2, r: 2, pop: 1 });
  const available = ['robot', 'robot_mk2', 'settler', 'granary', 'workshop', 'beacon'];
  assert.equal(bestMilitaryUnit('bot', available), 'robot_mk2');
  assert.equal(bestMilitaryUnit('human', ['warrior', 'car', 'tank']), 'tank');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 3, militaryCount: 1, available }), 'robot_mk2');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 3, militaryCount: 9, available }), 'granary');
  assert.equal(chooseAutoBuild({ side: 'bot', city: { ...city, buildings: ['granary'] }, cityCount: 3, militaryCount: 9, available }), 'workshop');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 3, militaryCount: 9, available: ['robot', 'settler'] }), 'robot');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, militaryCount: 0, available, beaconCity: true }), 'beacon');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, militaryCount: 0, available: ['robot'], beaconCity: true }), 'robot');
});

test('canFoundCity rejects water, tiles within distance 2 of a city, and enemy tiles', () => {
  const { mapByKey } = makeMap(9, 5, q => (q === 8 ? 'water' : 'plains'));
  const cities = [{ id: 1, owner: 'human', q: 1, r: 2 }];
  assert.equal(canFoundCity(mapByKey, cities, 8, 2, 'bot'), false);
  assert.equal(foundCityBlocker(mapByKey, cities, 8, 2, 'bot'), 'water');
  assert.equal(canFoundCity(mapByKey, cities, 3, 2, 'bot'), false);
  assert.equal(foundCityBlocker(mapByKey, cities, 3, 1, 'bot'), 'too-close-to-city');
  assert.equal(canFoundCity(mapByKey, cities, 4, 2, 'bot'), true);
  mapByKey['5,2'].owner = 'human';
  assert.equal(canFoundCity(mapByKey, cities, 5, 2, 'bot'), false);
  assert.equal(foundCityBlocker(mapByKey, cities, 5, 2, 'bot'), 'enemy-territory');
  assert.equal(canFoundCity(mapByKey, cities, 5, 2, 'human'), true);
  assert.equal(canFoundCity(mapByKey, cities, 20, 20, 'human'), false);
});

test('claimCityTerritory claims radius 1, grows to radius 2 at pop 4, never takes enemy-city tiles', () => {
  const { cells, mapByKey } = makeMap(10, 7);
  const home = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 3 });
  const enemy = createHexCity({ id: 2, owner: 'bot', name: 'B', q: 5, r: 3 });
  assert.equal(claimCityTerritory(mapByKey, enemy).length, 7);
  assert.equal(claimCityTerritory(mapByKey, home).length, 7);

  home.pop = 4;
  claimCityTerritory(mapByKey, home);
  const homeTiles = cells.filter(cell => cell.cityId === 1);
  assert.ok(homeTiles.length > 7 && homeTiles.length <= 19);
  // (4,3) is distance 2 from home but sits inside the enemy city's borders.
  assert.equal(mapByKey['4,3'].cityId, 2);
  assert.equal(mapByKey['4,3'].owner, 'bot');
  assert.equal(cells.filter(cell => cell.cityId === 2).length, 7);
  assert.ok(cells.every(cell => cell.cityId !== 1 || cell.owner === 'human'));
});

test('conquerTileBlocker never lets Conquer Tile take a city tile or city borders', () => {
  const { mapByKey } = makeMap(10, 7, (q, r) => (q === 0 && r === 0 ? 'water' : 'plains'));
  const enemy = createHexCity({ id: 2, owner: 'bot', name: 'B', q: 5, r: 3 });
  claimCityTerritory(mapByKey, enemy);
  assert.equal(conquerTileBlocker(mapByKey['5,3'], 'human'), 'city-borders');
  assert.equal(conquerTileBlocker(mapByKey['4,3'], 'human'), 'city-borders');
  assert.equal(conquerTileBlocker(mapByKey['5,3'], 'bot'), 'already-owned');
  assert.equal(conquerTileBlocker(mapByKey['0,0'], 'human'), 'water');
  assert.equal(conquerTileBlocker(undefined, 'human'), 'off-map');
  assert.equal(conquerTileBlocker(mapByKey['1,1'], 'human'), null);
  // A loose tile the rival painted earlier can still be taken back.
  mapByKey['1,2'].owner = 'bot';
  assert.equal(conquerTileBlocker(mapByKey['1,2'], 'human'), null);
});

test('claimCityTerritory skips water', () => {
  const { cells, mapByKey } = makeMap(5, 5, q => (q >= 3 ? 'water' : 'plains'));
  claimCityTerritory(mapByKey, createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2 }));
  assert.equal(cells.some(cell => cell.terrain === 'water' && cell.cityId != null), false);
});

test('captureCity flips a city and costs 1 pop, and razes it at 0 pop', () => {
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 3, capital: true });
  const taken = captureCity(city, 'bot');
  assert.equal(taken.razed, false);
  assert.equal(taken.city.owner, 'bot');
  assert.equal(taken.city.pop, 2);
  assert.equal(taken.city.capital, false);
  assert.ok(taken.city.queue.options.some(option => option.id === 'robot'));

  const razed = captureCity(createHexCity({ id: 2, owner: 'human', name: 'B', q: 5, r: 2, pop: 1 }), 'bot');
  assert.equal(razed.razed, true);
});

test('transfer and release keep borders in step with city ownership', () => {
  const { cells, mapByKey } = makeMap(6, 6);
  const city = createHexCity({ id: 7, owner: 'human', name: 'A', q: 2, r: 2 });
  claimCityTerritory(mapByKey, city);
  city.owner = 'bot';
  transferCityTerritory(cells, city);
  assert.ok(cells.filter(cell => cell.cityId === 7).every(cell => cell.owner === 'bot'));
  releaseCityTerritory(cells, 7);
  assert.equal(cells.some(cell => cell.cityId === 7), false);
  assert.equal(mapByKey['2,2'].owner, 'neutral');
});

test('chooseAutoBuild: settler while under 3 cities at pop 2, then military, then Grain Store and Ramparts', () => {
  const city = createHexCity({ id: 1, owner: 'bot', name: 'B', q: 2, r: 2, pop: 2 });
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, settlersPending: 0, militaryCount: 5 }), 'settler');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 2, settlersPending: 1, militaryCount: 1 }), 'robot');
  city.pop = 1;
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, militaryCount: 1 }), 'robot');
  assert.equal(chooseAutoBuild({ side: 'human', city, cityCount: 1, militaryCount: 1 }), 'warrior');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, militaryCount: 2 }), 'granary');
  city.buildings.push('granary');
  assert.equal(chooseAutoBuild({ side: 'bot', city, cityCount: 1, militaryCount: 2 }), 'walls');
});

test('Dominion: 60% of land inside city borders held for 3 turns', () => {
  const { cells, mapByKey } = makeMap(5, 2);
  const cities = [createHexCity({ id: 1, owner: 'human', name: 'A', q: 1, r: 0 })];
  claimCityTerritory(mapByKey, cities[0]);
  const share = bordersShare(cells, cities, 'human');
  assert.equal(share, 5 / 10);
  assert.equal(bordersShare(cells, cities, 'bot'), 0);

  let streaks = { human: 0, bot: 0 };
  streaks = updateDominionStreaks(streaks, { human: 0.6, bot: 0.1 });
  streaks = updateDominionStreaks(streaks, { human: 0.7, bot: 0.1 });
  assert.equal(dominionWinner(streaks), null);
  const broken = updateDominionStreaks(streaks, { human: 0.59, bot: 0 });
  assert.deepEqual(broken, { human: 0, bot: 0 });
  streaks = updateDominionStreaks(streaks, { human: 0.61, bot: 0 });
  assert.deepEqual(streaks, { human: 3, bot: 0 });
  assert.equal(dominionWinner(streaks), 'human');
});

test('isSideEliminated: no cities and no living settler', () => {
  const cities = [{ id: 1, owner: 'human' }];
  const units = [{ kind: 'bot', unitType: 'settler', alive: true }, { kind: 'bot', unitType: 'robot', alive: true }];
  assert.equal(isSideEliminated('human', cities, []), false);
  assert.equal(isSideEliminated('bot', cities, units), false);
  assert.equal(isSideEliminated('bot', cities, [{ kind: 'bot', unitType: 'robot', alive: true }]), true);
  assert.equal(isSideEliminated('bot', cities, [{ kind: 'bot', unitType: 'settler', alive: false }]), true);
});

test('nextCityName uses original per-side names without repeats', () => {
  const first = nextCityName('human', []);
  const second = nextCityName('human', [{ name: first }]);
  assert.notEqual(first, second);
  assert.notEqual(nextCityName('bot', []), first);
  // A renamed city can have its first name back: nobody else gets it meanwhile.
  assert.equal(nextCityName('human', [{ name: 'Old Kettle', born: first }]), second);
  for (const banned of ['Ath' + 'ens', 'Baby' + 'lon', 'Mem' + 'phis', 'Ur' + 'uk']) {
    assert.notEqual(first, banned);
  }
});

test('unitDisplayName names each side and never says Settler', () => {
  assert.equal(unitDisplayName('human', 'settler'), 'Pioneer');
  assert.equal(unitDisplayName('bot', 'settler'), 'Seeder');
  assert.equal(unitDisplayName('human', 'warrior'), 'Warrior');
  assert.equal(unitDisplayName('human', 'car'), 'Car');
  assert.equal(unitDisplayName('bot', 'robot'), 'Robot');
  for (const kind of ['human', 'bot']) {
    for (const unitType of ['settler', 'warrior', 'car', 'robot', 'tank', 'robot_mk2', 'sentinel']) {
      assert.ok(!/settler/i.test(unitDisplayName(kind, unitType)));
    }
  }
});

test('production menu labels never say settler', () => {
  for (const side of ['human', 'bot']) {
    const labels = productionOptionsFor(side).map(option => option.label);
    assert.ok(labels.includes(side === 'human' ? 'Pioneer' : 'Seeder'));
    for (const label of labels) assert.ok(!/settler/i.test(label), label);
  }
});

// ---- M8 review: the camp reward is not lost to a nearly finished build ---------

function plainsAround(q, r) {
  const mapByKey = {};
  for (const [dq, dr] of [[0, 0], [1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) {
    mapByKey[key(q + dq, r + dr)] = { q: q + dq, r: r + dr, terrain: 'plains', owner: 'human' };
  }
  return mapByKey;
}

const WARRIOR_ITEM = { id: 'warrior', label: 'Warrior', cost: 10, kind: 'unit', unitType: 'warrior' };

test('M8 review: a nearly finished build takes only what it needs from a camp reward; the rest waits', () => {
  const mapByKey = plainsAround(2, 2);
  const base = createHexCity({ id: 1, owner: 'human', name: 'A', q: 2, r: 2, pop: 1, capital: true });
  const withQueue = (progress, prodBonus) => ({ ...base, prodBonus, queue: { ...base.queue, items: [{ ...WARRIOR_ITEM }], progress } });
  const production = advanceCity(withQueue(0, 0), mapByKey).city.queue.progress;
  assert.ok(production >= 1 && production < 10, `production ${production}`);
  // Warrior at 9 of 10: this turn's production finishes it; all 15 wait.
  const nearly = advanceCity(withQueue(9, 15), mapByKey);
  assert.equal(nearly.completed.length, 1);
  assert.equal(nearly.city.queue.items.length, 0);
  assert.equal(nearly.city.prodBonus, 15);
  // From scratch the Warrior takes only what it still needs; the rest waits.
  const fresh = advanceCity(withQueue(0, 15), mapByKey);
  assert.equal(fresh.completed.length, 1);
  assert.equal(fresh.city.prodBonus, 15 - (10 - production));
  // With an empty queue the whole reward waits, and the next build gets it.
  const idle = advanceCity({ ...base, prodBonus: 15 }, mapByKey);
  assert.equal(idle.city.prodBonus, 15);
  const big = { ...idle.city, queue: { ...idle.city.queue, items: [{ ...WARRIOR_ITEM, cost: 40 }], progress: 0 } };
  const next = advanceCity(big, mapByKey).city;
  assert.equal(next.queue.progress, production + 15);
  assert.equal(next.prodBonus, 0);
});

test('M8 review: a captured city does not hand its camp reward to the captor', () => {
  const city = { ...createHexCity({ id: 3, owner: 'human', name: 'C', q: 4, r: 2, pop: 3 }), prodBonus: 15 };
  assert.equal(captureCity(city, 'bot').city.prodBonus, 0);
});

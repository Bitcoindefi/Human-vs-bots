// The world: no end, room for so many people, and a neighbour that never
// throws the first blow (mundo.js, and what rules.js and ai-heuristic.js do
// with it).
import assert from 'node:assert/strict';
import test from 'node:test';

import { boardProblems, createMatch, playRound } from './turn.js';
import { chooseCityBuild, cityRests, produceActionFor, REST, roomToSettle } from './ai-heuristic.js';
import { applyAction, getLegalCityActions, legalActionsFor, queueContext, refreshMoves } from './rules.js';
import { atPeace, crowdOf, GRUDGE_TURNS, hasRival, isCalm, isHurt, isWorld, landOf, MODES, newWorld, normalizeMode, peopleCap, rivalKind } from './mundo.js';
import { evaluateVictory, victoryToggles } from './victory.js';
import { canQueueItem, productionOptionsFor } from './empire.js';
import { fogView } from './fog.js';
import { hexDistance, key, neighbors } from './hex.js';
import { t } from './textos.js';
import { spawnUnit } from './ciclo.js';
import { stateHash } from './proof.js';

const world = (seed, { rival = 'none', human = 'calm', size = 'small' } = {}) => createMatch(seed, size, { mode: 'world', styles: { human, bot: rival } });
const everywhere = state => ({ visible: new Set(Object.keys(state.mapByKey)), seen: new Set(Object.keys(state.mapByKey)) });

test('a match has a rival, victories and a limit; a world has none of them', () => {
  assert.equal(MODES.match.rival, 'full');
  assert.deepEqual({ ...MODES.world, victories: [...MODES.world.victories] }, { turnLimit: null, victories: [], rival: 'none' });
  assert.deepEqual(victoryToggles(MODES.match.victories), { conquest: true, dominion: true, science: true });
  assert.deepEqual(victoryToggles(MODES.world.victories), { conquest: false, dominion: false, science: false });
  assert.deepEqual(victoryToggles(['science']), { conquest: false, dominion: false, science: true });
  assert.equal(normalizeMode('world'), 'world');
  assert.equal(normalizeMode('toString'), 'match');
  assert.equal(isWorld(null), false);
  assert.deepEqual([rivalKind({ mode: 'match' }), rivalKind({}), rivalKind({ mode: 'world' })], ['full', 'full', 'none']);
  assert.equal(newWorld({ rival: 'swarm' }).rival, 'none', 'nobody plays to win in a world');
});

test('a world starts with one side, never ends and never says who wins', () => {
  const { state } = world(3);
  assert.equal(state.mode, 'world');
  assert.equal(hasRival(state), false);
  assert.deepEqual([...new Set(state.cities.map(city => city.owner))], ['human']);
  assert.equal(state.bots.length, 0);
  state.turn = 5000;
  state.scienceWinner = 'human';
  state.dominion = { human: 900, bot: 0 };
  assert.equal(evaluateVictory(state, { victories: state.victories, turnLimit: state.turnLimit }), null);
});

test('in a world the Beacon is a light and land is land: nothing counts down to a win', () => {
  const match = world(3);
  const { state } = match;
  const [capital] = state.cities;
  capital.queue.options = productionOptionsFor('human', ['deep_signal']);
  assert.ok(applyAction(state, { type: 'produce', cityId: capital.id, itemId: 'beacon' }, 'human').ok);
  capital.queue.progress = 120;
  for (const cell of state.mapCells) if (cell.terrain !== 'water') Object.assign(cell, { owner: 'human', cityId: capital.id });
  for (let i = 0; i < 8; i++) playRound(match);
  assert.deepEqual(state.beacons.human, { cityId: capital.id, turnsLeft: 0 });
  assert.deepEqual(state.dominion, { human: 0, bot: 0 });
  assert.equal(match.over, false);
});

test('room for people: 2, plus 2 a city, plus 1 every 3 who live there; a match has no limit', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  capital.pop = 1;
  assert.equal(peopleCap(state), 4);
  capital.pop = 3;
  assert.equal(peopleCap(state), 5);
  state.cities.push({ ...capital, id: 900, pop: 6 });
  assert.equal(peopleCap(state), 2 + 4 + 3);
  // Cities never stop growing, and the island does: one for every 4 hexes.
  capital.pop = 900;
  const land = state.mapCells.filter(cell => cell.terrain !== 'water').length;
  assert.equal(peopleCap(state), Math.floor(land / 4));
  assert.ok(crowdOf(state).full);
  assert.equal(canQueueItem(capital, 'warrior', { room: 0, full: true }).reason, 'island-full');
  assert.equal(canQueueItem(capital, 'warrior', { room: 0 }).reason, 'no-room');
  assert.equal(peopleCap({ ...state, mode: 'match' }), Infinity);
  assert.equal(crowdOf({ ...state, mode: 'match' }).room, Infinity);
  assert.deepEqual(Object.keys(queueContext({ ...state, mode: 'match' }, 'human')), ['beaconTaken']);
});

test('whoever is being trained counts, and a full house trains nobody but a pioneer', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  assert.deepEqual(crowdOf(state), { people: 3, cap: 4, room: 1, pioneers: 1, pioneerRoom: 0, full: false });
  const train = itemId => applyAction(state, { type: 'produce', cityId: capital.id, itemId }, 'human');
  assert.ok(train('warrior').ok);
  assert.equal(crowdOf(state).room, 0);
  assert.equal(train('warrior').reason, 'no-room');
  assert.ok(!getLegalCityActions(state, capital).some(action => action.itemId === 'warrior'));
  // The pioneer who is out has to settle before the next one leaves.
  capital.pop = 2;
  assert.equal(train('settler').reason, 'pioneers-out');
  state.humans.find(unit => unit.unitType === 'settler').alive = false;
  assert.ok(train('settler').ok, 'a full house can still found the city that makes room');
  assert.equal(peopleCap(state), 4);
});

test('with no place left for another city no pioneer is trained; land nobody has seen may be one', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  capital.pop = 2;
  for (const unit of state.humans) if (unit.unitType === 'settler') unit.alive = false;
  const land = state.mapCells.filter(cell => cell.terrain !== 'water');
  state.cities.push(...land.map((cell, i) => ({ ...capital, id: 1000 + i, q: cell.q, r: cell.r, queue: { options: [], items: [], progress: 0 } })));
  const settler = () => canQueueItem(capital, 'settler', queueContext(state, 'human'));
  assert.ok(settler().ok, 'most of the island is still to be seen');
  for (const cell of land) state.fog.human.seen.add(key(cell.q, cell.r));
  assert.equal(settler().reason, 'no-land');
  assert.ok(t('short.no-land') && t('why.queue.no-land'));
});

// A calm neighbour with a robot of its own next to a warrior of the player's.
function sideBySide() {
  const match = world(5, { rival: 'calm' });
  const { state } = match;
  const free = state.mapCells.find(cell => cell.terrain === 'plains' && neighbors(cell.q, cell.r).filter(n => state.mapByKey[key(n.q, n.r)]?.terrain === 'plains').length > 1
    && [cell, ...neighbors(cell.q, cell.r)].every(n => !state.humansByPos[key(n.q, n.r)] && !state.botsByPos[key(n.q, n.r)] && !state.cityByPos[key(n.q, n.r)]));
  const next = neighbors(free.q, free.r).find(n => state.mapByKey[key(n.q, n.r)]?.terrain === 'plains');
  return { match, state, robot: spawnUnit(state, 'bot', 'robot', free.q, free.r), warrior: spawnUnit(state, 'human', 'warrior', next.q, next.r) };
}

test('the calm neighbour never throws the first blow, and hits back for a while', () => {
  const { state, robot, warrior } = sideBySide();
  const hits = () => legalActionsFor(fogView(state, 'bot', everywhere(state)), robot, 'bot').filter(action => action.type === 'attack' && action.targetId === warrior.id).length;
  assert.ok(isCalm(state, 'bot') && !isCalm(state, 'human'));
  assert.ok(atPeace(state, 'bot'));
  assert.equal(hits(), 0);
  assert.equal(applyAction(state, { type: 'attack', unitId: robot.id, targetId: warrior.id }, 'bot').reason, 'calm');
  // The player is free to start one.
  assert.ok(legalActionsFor(fogView(state, 'human', everywhere(state)), warrior, 'human').some(action => action.targetId === robot.id));
  assert.ok(applyAction(state, { type: 'attack', unitId: warrior.id, targetId: robot.id }, 'human').ok);
  assert.ok(isHurt(state));
  assert.equal(hits(), 1);
  state.turn += GRUDGE_TURNS;
  assert.equal(hits(), 1);
  state.turn += 1;
  assert.equal(hits(), 0, 'and lets it go');
});

test('what raiders do to it is no quarrel with its neighbour', () => {
  const { state, robot } = sideBySide();
  const spot = neighbors(robot.q, robot.r).find(n => state.mapByKey[key(n.q, n.r)]?.terrain !== 'water' && !state.humansByPos[key(n.q, n.r)]);
  const raider = { id: 7777, kind: 'barbarian', unitType: 'raider', q: spot.q, r: spot.r, hp: 70, hpMax: 70, atk: 16, def: 10, mpMax: 6, movesLeft: 6, acted: false, alive: true };
  state.barbarians.push(raider);
  state.barbariansByPos[key(raider.q, raider.r)] = raider.id;
  assert.ok(applyAction(state, { type: 'attack', unitId: raider.id, targetId: robot.id }, 'barbarian').ok);
  assert.equal(isHurt(state), false);
});

test('it never besieges a city, not even an angry one next to an empty gate', () => {
  const { state, robot } = sideBySide();
  const [home] = state.cities.filter(city => city.owner === 'human');
  for (const unit of state.humans) { unit.alive = false; delete state.humansByPos[key(unit.q, unit.r)]; }
  const gate = neighbors(home.q, home.r).find(n => state.mapByKey[key(n.q, n.r)]?.terrain !== 'water');
  delete state.botsByPos[key(robot.q, robot.r)];
  Object.assign(robot, { q: gate.q, r: gate.r });
  state.botsByPos[key(gate.q, gate.r)] = robot.id;
  state.world.hurt = state.turn;
  refreshMoves(robot);
  assert.ok(!legalActionsFor(state, robot, 'bot').some(action => action.type === 'move' && action.q === home.q && action.r === home.r));
  assert.equal(applyAction(state, { type: 'move', unitId: robot.id, q: home.q, r: home.r }, 'bot').reason, 'calm');
  assert.equal(home.siege ?? null, null);
});

test('it settles apart from the others, stops at its share, and nobody loses a city', () => {
  const match = world(1, { rival: 'calm' });
  const fights = [];
  const { tell } = match;
  match.tell = (news, data) => {
    tell(news, data);
    if (news !== 'events') return;
    for (const ev of data.events) if ((ev.type === 'captured' || ev.type === 'razed') && ev.from === 'human') fights.push(ev);
  };
  const near = [];
  for (let t = 0; t < 60; t++) {
    const before = new Set(match.state.cities.map(city => city.id));
    const others = match.state.cities.filter(city => city.owner === 'human').map(city => ({ q: city.q, r: city.r, id: city.id }));
    playRound(match);
    for (const city of match.state.cities) {
      // The ones the neighbour could see when it settled.
      if (before.has(city.id) || city.owner !== 'bot') continue;
      for (const other of others) if (match.state.fog.bot.visible.has(key(other.q, other.r))) near.push(hexDistance(city.q, city.r, other.q, other.r));
    }
  }
  assert.deepEqual(fights, []);
  assert.ok(near.every(d => d >= 4), `${near}`);
  assert.ok(match.state.cities.filter(city => city.owner === 'bot').length > 1, 'it lives: it has more than one city');
});

test('a city of a world that has it all rests instead of training one more', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  const build = () => chooseCityBuild({ city: capital, side: 'human', cities: state.cities, units: state.humans, beacons: state.beacons, turn: state.turn, state });
  assert.notEqual(build(), 'warrior', 'three soldiers are plenty for one city');
  capital.buildings = ['granary', 'walls', 'library', 'market', 'workshop', 'datahall'];
  assert.equal(build(), REST);
  assert.equal(produceActionFor(getLegalCityActions(state, capital), REST), null);
});

test('nobody nags about a city with nothing left to raise, and only then', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  assert.equal(cityRests(state, capital), false, 'the first morning there is room for one more');
  state.humans.push({ id: 800, kind: 'human', unitType: 'warrior', alive: true, q: 90, r: 90 });
  assert.equal(crowdOf(state).room, 0);
  assert.equal(cityRests(state, capital), true, 'no room and nothing learned yet');
  capital.queue.options = productionOptionsFor('human', ['seed_saving']);
  assert.equal(cityRests(state, capital), false, 'there is a Grain Store to raise');
  capital.buildings = ['granary'];
  assert.equal(cityRests(state, capital), true);
  assert.equal(cityRests({ ...state, mode: 'match' }, capital), false);
});

test('land across the water is no room for a city: no pioneer is trained to stare at it', () => {
  const { state } = world(3);
  const [capital] = state.cities;
  const land = landOf(state);
  assert.ok(land.length > 20 && land.every(({ q, r }) => state.mapByKey[key(q, r)].terrain !== 'water'));
  assert.equal(new Set(land.map(({ q, r }) => key(q, r))).size, land.length);
  state.fog.human = everywhere(state);
  assert.equal(roomToSettle(state, 'human'), true);
  // The sea closes round the capital: the rest of the island is another one.
  for (const cell of state.mapCells) if (hexDistance(cell.q, cell.r, capital.q, capital.r) === 3) cell.terrain = 'water';
  assert.ok(landOf(state).every(({ q, r }) => hexDistance(q, r, capital.q, capital.r) < 3));
  assert.equal(roomToSettle(state, 'human'), false);
  assert.deepEqual(landOf({ ...state, cities: [] }), []);
});

test('200 turns with nobody at the page: the board holds, the house is never overfull, and it plays the same twice', () => {
  const play = () => {
    const match = world(1, { human: 'balanced' });
    const wrong = [];
    for (let t = 0; t < 200; t++) {
      playRound(match);
      const { people, cap } = crowdOf(match.state);
      if (people > cap) wrong.push(`turn ${match.state.turn}: ${people} of ${cap}`);
      if (t % 20 === 0) wrong.push(...boardProblems(match.state));
    }
    return { match, wrong };
  };
  const one = play();
  assert.deepEqual(one.wrong.slice(0, 5), []);
  assert.equal(one.match.over, false);
  assert.equal(one.match.state.turn, 201);
  assert.equal(stateHash(play().match.state), stateHash(one.match.state));
});

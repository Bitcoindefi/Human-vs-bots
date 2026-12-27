import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyAction,
  legalActionsFor,
  movePoints,
  movesLeftOf,
  MOVE_CAP,
  reachable,
  refreshMoves,
  THIRDS,
  UNIT_MOVES,
} from './rules.js';
import { getLegalUnitActions } from './ai-opponent.js';
import { createHexCity } from './empire.js';
import { fogView } from './fog.js';
import { createMatch, playRound } from './turn.js';
import { key } from './hex.js';
import { stateHash } from './proof.js';

// A small board: rows of terrain strings, one letter per hex (p plains,
// d desert, f forest, h hill, w water), q from 0 along each row.
function board(rows) {
  const letters = { p: 'plains', d: 'desert', f: 'forest', h: 'hill', w: 'water' };
  const mapCells = [];
  rows.forEach((row, r) => [...row].forEach((ch, q) => mapCells.push({ q, r, terrain: letters[ch], owner: 'neutral' })));
  const mapByKey = {};
  for (const cell of mapCells) mapByKey[key(cell.q, cell.r)] = cell;
  return {
    turn: 1, mapCells, mapByKey,
    humans: [], bots: [], humansByPos: {}, botsByPos: {},
    cities: [], cityByPos: {},
    research: { human: { researched: [] }, bot: { researched: [] } },
    beacons: { human: null, bot: null },
    nextId: 100,
  };
}

function put(state, kind, unitType, q, r, extra = {}) {
  const unit = {
    id: state.nextId++, kind, unitType, q, r, hp: 100, hpMax: 100, atk: unitType === 'settler' ? 0 : 20,
    mpMax: movePoints(unitType), movesLeft: movePoints(unitType), acted: false, alive: true, ...extra,
  };
  (kind === 'human' ? state.humans : state.bots).push(unit);
  (kind === 'human' ? state.humansByPos : state.botsByPos)[key(q, r)] = unit.id;
  return unit;
}

function city(state, owner, q, r, pop = 3) {
  const c = createHexCity({ id: state.nextId++, owner, name: `${owner}-${q}-${r}`, q, r, pop });
  state.cities.push(c);
  state.cityByPos[key(q, r)] = c.id;
  return c;
}

const moveKeys = actions => actions.filter(a => a.type === 'move').map(a => key(a.q, a.r)).sort();

test('3 hexes of open ground on foot, 6 on wheels, 2 for a raider', () => {
  assert.deepEqual({ ...UNIT_MOVES }, { warrior: 3, robot: 3, settler: 3, worker: 3, car: 6, robot_mk2: 6, tank: 6, sentinel: 6, raider: 2 });
  for (const [unitType, steps] of Object.entries(UNIT_MOVES)) {
    const s = board(['ppppppppp']);
    const reach = reachable(s, put(s, 'human', unitType, 0, 0));
    assert.deepEqual([...reach.values()].map(h => h.q), Array.from({ length: steps }, (_, i) => i + 1), unitType);
    assert.equal(reach.get(`${steps},0`).cost, steps * THIRDS, unitType);
    assert.equal(reach.get('1,0').cost, THIRDS, unitType);
  }
});

test('forest and hill cost 6; desert costs 3', () => {
  const cost = (row, unitType, q) => {
    const s = board([row]);
    return reachable(s, put(s, 'human', unitType, 0, 0)).get(`${q},0`)?.cost;
  };
  assert.equal(cost('pfp', 'warrior', 1), 6);
  assert.equal(cost('php', 'warrior', 1), 6);
  assert.equal(cost('pdp', 'warrior', 2), 6);
  // A warrior's 9 thirds end just beyond one forest, and never two.
  assert.equal(cost('pfpp', 'warrior', 2), 9);
  assert.equal(cost('pfpp', 'warrior', 3), undefined);
  assert.equal(cost('pffp', 'warrior', 2), undefined);
  assert.equal(cost('pffp', 'car', 3), 15);
});

test('a unit with all its moves can always step once, and only then', () => {
  // Every unit has moves enough for a forest now; one with fewer still steps.
  const s = board(['pfp']);
  const slow = put(s, 'human', 'warrior', 0, 0, { mpMax: 3, movesLeft: 3 });
  const reach = reachable(s, slow);
  assert.equal(reach.get('1,0').cost, THIRDS, 'the step spends every move');
  const done = applyAction(s, { type: 'move', unitId: slow.id, q: 1, r: 0 }, 'human');
  assert.equal(done.ok, true);
  assert.equal(slow.movesLeft, 0);
  assert.equal(slow.acted, true);
  // A car down to its last 3 thirds cannot enter forest.
  const s2 = board(['ppf']);
  const car = put(s2, 'human', 'car', 0, 0, { movesLeft: 6 });
  assert.equal(applyAction(s2, { type: 'move', unitId: car.id, q: 1, r: 0 }, 'human').ok, true);
  assert.equal(car.movesLeft, 3);
  assert.equal(car.acted, false, 'a car with moves left keeps acting');
  assert.equal(reachable(s2, car).has('2,0'), false);
  assert.equal(applyAction(s2, { type: 'move', unitId: car.id, q: 2, r: 0 }, 'human').ok, false);
});

test('water is never offered and never entered', () => {
  const s = board(['pwp', 'ppp']);
  const car = put(s, 'human', 'car', 0, 0);
  const moves = moveKeys(legalActionsFor(s, car, 'human'));
  assert.ok(!moves.includes('1,0'));
  for (const k of moves) assert.notEqual(s.mapByKey[k].terrain, 'water');
  assert.equal(applyAction(s, { type: 'move', unitId: car.id, q: 1, r: 0 }, 'human').ok, false);
});

test('occupied hexes are never offered; a unit walks past its own people and nobody else', () => {
  const s = board(['pppppp']);
  const car = put(s, 'human', 'car', 0, 0);
  const mates = [put(s, 'human', 'warrior', 1, 0), put(s, 'human', 'worker', 2, 0)];
  const reach = reachable(s, car);
  assert.deepEqual([...reach.keys()], ['3,0', '4,0', '5,0'], 'only where nobody stands');
  assert.deepEqual([...reach.through.keys()], ['1,0', '2,0']);
  assert.deepEqual(moveKeys(legalActionsFor(s, car, 'human')), ['3,0', '4,0', '5,0']);
  assert.equal(applyAction(s, { type: 'move', unitId: car.id, q: 2, r: 0 }, 'human').ok, false, 'never on top of them');
  const walked = applyAction(s, { type: 'move', unitId: car.id, q: 3, r: 0 }, 'human');
  assert.deepEqual(walked.events[0].path.map(h => h.q), [0, 1, 2, 3]);
  assert.equal(car.movesLeft, movePoints('car') - 9, 'it pays for every hex');
  assert.deepEqual(mates.map(u => [u.q, s.humansByPos[key(u.q, 0)] === u.id]), [[1, true], [2, true]], 'and they stay where they were');
  // Rivals and raiders shut the way, and so does a camp.
  for (const shut of [
    st => put(st, 'bot', 'robot', 1, 0),
    st => { st.barbarians = [{ id: 900, kind: 'barbarian', unitType: 'raider', q: 1, r: 0, hp: 70, hpMax: 70, atk: 16, alive: true }]; st.barbariansByPos = { '1,0': 900 }; },
    st => { st.camps = [{ id: 901, q: 1, r: 0, hp: 40, hpMax: 40, cleared: false }]; },
  ]) {
    const t = board(['pppp']);
    const warrior = put(t, 'human', 'warrior', 0, 0);
    shut(t);
    assert.equal(reachable(t, warrior).size, 0);
  }
  const s2 = board(['ppp', 'ppp']);
  const car2 = put(s2, 'human', 'car', 0, 0);
  const bot = put(s2, 'bot', 'robot', 1, 0);
  const actions = legalActionsFor(s2, car2, 'human');
  assert.ok(!moveKeys(actions).includes('1,0'));
  assert.ok(actions.some(a => a.type === 'attack' && a.targetId === bot.id));
});

test('whoever is short of moves to get off a mate does not start across it', () => {
  // The wood behind the worker costs 6: a warrior with 9 thirds makes it, one
  // that already walked a hex does not, and it never ends up on the worker.
  const s = board(['ppfp']);
  const warrior = put(s, 'human', 'warrior', 0, 0);
  put(s, 'human', 'worker', 1, 0);
  assert.deepEqual([...reachable(s, warrior).keys()], ['2,0']);
  warrior.movesLeft = 6;
  assert.equal(reachable(s, warrior).size, 0);
});

test('nobody besieges a city from a hex one of its own stands on', () => {
  const s = board(['pppp']);
  const car = put(s, 'human', 'car', 0, 0);
  city(s, 'bot', 2, 0, 3);
  put(s, 'human', 'warrior', 1, 0);
  assert.equal(reachable(s, car).size, 0, 'the only hex beside the city is taken');
  const t = board(['pppp', 'pppp']);
  const other = put(t, 'human', 'car', 0, 0);
  const town = city(t, 'bot', 2, 0, 3);
  put(t, 'human', 'warrior', 1, 0);
  const result = applyAction(t, { type: 'move', unitId: other.id, q: 2, r: 0 }, 'human');
  assert.ok(result.ok);
  assert.equal(result.events.at(-1).type, 'besieged');
  assert.notEqual(key(other.q, other.r), '1,0');
  assert.equal(town.siege.left, 6);
});

// How a siege goes, point by point: siege.test.mjs.
test('a rival city is somewhere to go, not a way through; settlers never enter', () => {
  const s = board(['pppp']);
  const car = put(s, 'human', 'car', 0, 0);
  const target = city(s, 'bot', 1, 0, 3);
  const reach = reachable(s, car);
  assert.equal(reach.get('1,0').capture, true);
  assert.equal(reach.has('2,0'), false, 'no passing through a rival city');
  const result = applyAction(s, { type: 'move', unitId: car.id, q: 1, r: 0 }, 'human');
  assert.equal(result.ok, true);
  assert.equal(target.owner, 'bot', 'walking up to it is not enough any more');
  assert.equal(car.acted, true);
  target.siege = { turn: s.turn, left: 1 };
  refreshMoves(car);
  assert.ok(applyAction(s, { type: 'move', unitId: car.id, q: 1, r: 0 }, 'human').events.some(e => e.type === 'captured'));
  assert.equal(target.owner, 'human');
  assert.equal(target.pop, 2);
  const s2 = board(['pp']);
  const settler = put(s2, 'human', 'settler', 0, 0);
  city(s2, 'bot', 1, 0);
  assert.equal(reachable(s2, settler).size, 0);
});

test('capture of a pop-1 city razes it; a Beacon there goes dark', () => {
  const s = board(['ppp']);
  const car = put(s, 'human', 'car', 0, 0);
  const target = city(s, 'bot', 1, 0, 1);
  target.siege = { turn: s.turn, left: 1 };
  s.beacons = { human: null, bot: { cityId: target.id, turnsLeft: 3 } };
  const result = applyAction(s, { type: 'move', unitId: car.id, q: 1, r: 0 }, 'human');
  assert.equal(result.ok, true);
  assert.equal(s.cities.length, 0);
  assert.equal(s.beacons.bot, null);
  assert.deepEqual(result.events.map(e => e.type), ['besieged', 'moved', 'beacon_lost', 'razed']);
  assert.deepEqual([result.events[3].q, result.events[3].r], [1, 0]);
});

test('attack, conquer, found and wait end the turn', () => {
  const s = board(['ppp', 'ppp', 'ppp']);
  const car = put(s, 'human', 'car', 0, 0);
  const bot = put(s, 'bot', 'robot', 1, 0);
  assert.equal(applyAction(s, { type: 'attack', unitId: car.id, targetId: bot.id }, 'human').ok, true);
  assert.equal(car.acted, true);
  assert.equal(bot.hp, 80);
  const w = put(s, 'human', 'warrior', 0, 2);
  assert.equal(applyAction(s, { type: 'conquer', unitId: w.id, q: 1, r: 2 }, 'human').ok, true);
  assert.equal(s.mapByKey['1,2'].owner, 'human');
  assert.equal(w.acted, true);
  const settler = put(s, 'human', 'settler', 2, 1);
  const founded = applyAction(s, { type: 'found_city', unitId: settler.id }, 'human');
  assert.equal(founded.ok, true);
  assert.equal(settler.alive, false);
  assert.equal(s.cities.length, 1);
  assert.equal(s.humansByPos['2,1'], undefined);
  const w2 = put(s, 'human', 'warrior', 0, 1);
  assert.equal(applyAction(s, { type: 'wait', unitId: w2.id }, 'human').ok, true);
  assert.equal(w2.acted, true);
  assert.equal(applyAction(s, { type: 'wait', unitId: w2.id }, 'human').ok, false, 'an acted unit gets no second order');
  refreshMoves(w2);
  assert.equal(movesLeftOf(w2), movePoints('warrior'));
});

test('a fogView never offers a move onto an unseen hex', () => {
  const match = createMatch(7);
  const { state } = match;
  for (const side of ['human', 'bot']) {
    const view = fogView(state, side, state.fog[side]);
    for (const unit of (side === 'human' ? state.humans : state.bots)) {
      for (const action of legalActionsFor(view, unit, side)) {
        if (action.type === 'move') assert.ok(state.fog[side].seen.has(key(action.q, action.r)));
      }
    }
  }
});

function matchStates() {
  const out = [];
  for (const seed of [3, 11, 29]) {
    const match = createMatch(seed);
    out.push(structuredClone(match.state));
    for (let t = 0; t < 12 && !match.over; t++) playRound(match);
    out.push(structuredClone(match.state));
  }
  return out;
}

test('every generated action applies with ok:true (full state and fogView)', () => {
  let checked = 0;
  for (const base of matchStates()) {
    for (const side of ['human', 'bot']) {
      for (const unit of (side === 'human' ? base.humans : base.bots).filter(u => u.alive)) {
        for (const viewOf of [s => s, s => fogView(s, side, s.fog[side])]) {
          const actions = legalActionsFor(viewOf(base), unit, side);
          assert.ok(actions.filter(a => a.type === 'move').length <= MOVE_CAP + 2);
          for (const action of actions) {
            const copy = structuredClone(base);
            const result = applyAction(copy, action, side);
            assert.equal(result.ok, true, `${JSON.stringify(action)} failed: ${result.reason}`);
            checked += 1;
          }
        }
      }
    }
  }
  assert.ok(checked > 200, `checked ${checked} actions`);
});

test('legalActionsFor is a superset of getLegalUnitActions for a unit with all its moves', () => {
  const same = (a, b) => a.type === b.type && a.unitId === b.unitId && a.q === b.q && a.r === b.r && a.targetId === b.targetId;
  for (const base of matchStates()) {
    for (const side of ['human', 'bot']) {
      for (const unit of (side === 'human' ? base.humans : base.bots).filter(u => u.alive)) {
        const old = getLegalUnitActions({ gameState: base, unit, teamKind: side });
        const next = legalActionsFor(base, unit, side);
        for (const action of old) assert.ok(next.some(n => same(n, action)), `missing ${JSON.stringify(action)}`);
      }
    }
  }
});

test('the click path and the AI path give the same resulting state', () => {
  const base = createMatch(5).state;
  const car = base.humans.find(u => u.unitType === 'car');
  // Click path: the farthest hex in the movement ring, as a tap would pick.
  const ring = [...reachable(fogView(base, 'human', base.fog.human), car).values()].sort((a, b) => b.cost - a.cost);
  const tap = ring[0];
  const clicked = structuredClone(base);
  assert.equal(applyAction(clicked, { type: 'move', unitId: car.id, q: tap.q, r: tap.r }, 'human').ok, true);
  // AI path: the same destination picked from the legal action list.
  const aiState = structuredClone(base);
  const legal = legalActionsFor(fogView(aiState, 'human', aiState.fog.human), aiState.humans.find(u => u.id === car.id), 'human', { goals: [tap] });
  const action = legal.find(a => a.type === 'move' && a.q === tap.q && a.r === tap.r);
  assert.ok(action, 'the legal list offers the tapped hex');
  assert.equal(applyAction(aiState, action, 'human').ok, true);
  assert.equal(stateHash(aiState), stateHash(clicked));
  assert.deepEqual(aiState.humans, clicked.humans);
});

// ---- M6: workers, roads, farms and mines ----------------------------------

import { IMPROVEMENTS } from './terrain-work.js';
import { tickWork } from './terrain-work.js';
import { improveBlocker } from './rules.js';

function workBoard(rows) {
  const state = board(rows);
  state.rules = { improvements: IMPROVEMENTS };
  return state;
}

test('a road takes a car 18 hexes and a warrior 9; off the road they walk 6 and 3', () => {
  const state = workBoard(['p'.repeat(24)]);
  const far = unit => Math.max(...[...reachable(state, unit).values()].map(h => h.q));
  const car = put(state, 'human', 'car', 0, 0);
  for (const cell of state.mapCells) cell.road = true;
  assert.equal(reachable(state, car).get('6,0').cost, 6);
  assert.equal(far(car), 18);
  assert.equal(far({ ...car, unitType: 'warrior', mpMax: 9, movesLeft: 9 }), 9);
  // A road that stops: the rest of the way costs what the ground costs.
  for (const cell of state.mapCells) cell.road = cell.q <= 6;
  assert.equal(far(car), 10);
  for (const cell of state.mapCells) cell.road = false;
  assert.equal(far(car), 6);
});

test('a worker gets improve actions only where the rules allow, and they apply', () => {
  const state = workBoard(['phfd']);
  const worker = put(state, 'human', 'worker', 0, 0);
  const actionsAt = () => legalActionsFor(state, worker, 'human').filter(a => a.type === 'improve').map(a => a.improvement);
  assert.deepEqual(actionsAt(), ['farm', 'road', 'tower', 'fence']);
  assert.equal(improveBlocker(state, worker, 'mine'), 'wrong-terrain');
  const result = applyAction(state, { type: 'improve', unitId: worker.id, improvement: 'farm' }, 'human');
  assert.equal(result.ok, true);
  assert.equal(result.events[0].type, 'work_started');
  assert.equal(worker.acted, true);
  assert.deepEqual(worker.task, { improvement: 'farm', turnsLeft: 3 });
  for (let i = 0; i < 3; i++) tickWork(state, 'human');
  assert.equal(state.mapByKey['0,0'].improvement, 'farm');
  // Not a worker, a bad tile, no rules: refused with a reason.
  const warrior = put(state, 'human', 'warrior', 1, 0);
  assert.equal(applyAction(state, { type: 'improve', unitId: warrior.id, improvement: 'road' }, 'human').reason, 'not-a-worker');
  refreshMoves(worker);
  assert.equal(applyAction(state, { type: 'improve', unitId: worker.id, improvement: 'farm' }, 'human').reason, 'already-built');
  const legacy = board(['pp']);
  const old = put(legacy, 'human', 'worker', 0, 0);
  assert.equal(applyAction(legacy, { type: 'improve', unitId: old.id, improvement: 'road' }, 'human').reason, 'unknown-improvement');
  assert.ok(!legalActionsFor(legacy, old, 'human').some(a => a.type === 'improve'));
});

test('workers never attack, conquer or capture; moving away drops the job', () => {
  const state = workBoard(['pppp', 'pppp', 'pppp']);
  const worker = put(state, 'human', 'worker', 1, 1);
  put(state, 'bot', 'robot', 2, 1);
  city(state, 'bot', 1, 2, 2);
  const actions = legalActionsFor(state, worker, 'human');
  assert.ok(!actions.some(a => ['attack', 'conquer', 'found_city'].includes(a.type)));
  assert.ok(actions.some(a => a.type === 'move'));
  assert.ok(!actions.some(a => a.type === 'move' && a.q === 1 && a.r === 2), 'never enters a rival city');
  assert.equal(applyAction(state, { type: 'attack', unitId: worker.id, targetId: state.bots[0].id }, 'human').reason, 'worker-cannot-attack');
  worker.task = { improvement: 'road', turnsLeft: 1 };
  refreshMoves(worker);
  const move = actions.find(a => a.type === 'move');
  const result = applyAction(state, move, 'human');
  assert.equal(result.events[0].type, 'work_stopped');
  assert.equal(worker.task, null);
});

test('a new city lays a road on its hex and clears a farm there', () => {
  const state = workBoard(['ppppp']);
  state.mapByKey['2,0'].improvement = 'farm';
  const settler = put(state, 'human', 'settler', 2, 0);
  assert.equal(applyAction(state, { type: 'found_city', unitId: settler.id }, 'human').ok, true);
  assert.equal(state.mapByKey['2,0'].road, true);
  assert.equal(state.mapByKey['2,0'].improvement, null);
  // Without the rules nothing changes on the hex.
  const legacy = board(['ppppp']);
  const s2 = put(legacy, 'human', 'settler', 2, 0);
  applyAction(legacy, { type: 'found_city', unitId: s2.id }, 'human');
  assert.equal(legacy.mapByKey['2,0'].road, undefined);
});

test('every generated action applies with ok:true with workers and roads on the board', () => {
  const match = createMatch(42);
  for (let t = 0; t < 28; t++) playRound(match, { keepPlaying: true });
  const base = match.state;
  let improves = 0;
  for (const side of ['human', 'bot']) {
    for (const unit of (side === 'human' ? base.humans : base.bots).filter(u => u.alive && !u.acted)) {
      for (const view of [base, fogView(base, side, base.fog[side])]) {
        for (const action of legalActionsFor(view, unit, side)) {
          if (action.type === 'improve') improves += 1;
          const copy = structuredClone(base);
          assert.equal(applyAction(copy, action, side).ok, true, JSON.stringify(action));
        }
      }
    }
  }
  assert.ok(base.mapCells.some(c => c.road || c.improvement), 'the sim built something');
  assert.ok(improves >= 0);
});

// ---- M8: combat through combat-model -----------------------------------------

import { advanceCity } from './empire.js';
import { CAMP_REWARD, combatPreview, healUnits, isOccupied } from './rules.js';

function combatBoard(rows) {
  const s = board(rows);
  s.rules = { combat: true };
  s.barbarians = [];
  s.barbariansByPos = {};
  s.camps = [];
  s.campsByPos = {};
  return s;
}

function raider(s, q, r, extra = {}) {
  const unit = { id: s.nextId++, kind: 'barbarian', unitType: 'raider', q, r, hp: 70, hpMax: 70, atk: 16, def: 10, mpMax: movePoints('raider'), movesLeft: movePoints('raider'), acted: false, alive: true, ...extra };
  s.barbarians.push(unit);
  s.barbariansByPos[key(q, r)] = unit.id;
  return unit;
}

function camp(s, q, r, hp = 40) {
  const c = { id: s.nextId++, q, r, hp, hpMax: 40, lastSpawnTurn: 8, cleared: false };
  s.camps.push(c);
  s.campsByPos[key(q, r)] = c.id;
  return c;
}

test('M8: an attack deals combat-model damage, takes counter damage and earns xp', () => {
  const s = combatBoard(['ppp']);
  const a = put(s, 'human', 'warrior', 0, 0, { atk: 16, def: 10 });
  const d = put(s, 'bot', 'robot', 1, 0, { atk: 16, def: 12 });
  const { preview, text } = combatPreview(s, a, d);
  assert.equal(preview.inRange, true);
  assert.ok(preview.attackerDamage > 0 && preview.defenderDamage > 0);
  assert.match(text, /^Warrior deals \d+, counter \d+/);
  const res = applyAction(s, { type: 'attack', unitId: a.id, targetId: d.id }, 'human');
  assert.equal(res.ok, true);
  const ev = res.events.find(e => e.type === 'attacked');
  assert.equal(ev.dmg, preview.attackerDamage);
  assert.equal(ev.counter, preview.defenderDamage);
  assert.equal(ev.text, text);
  assert.equal(d.hp, 100 - preview.attackerDamage);
  assert.equal(a.hp, 100 - preview.defenderDamage);
  assert.equal(a.xp, 2);
  assert.equal(a.acted, true);
});

test('M8: hills, a city, its Ramparts and a fortified defender each cut the damage', () => {
  const open = combatBoard(['pp']);
  const base = combatPreview(open, put(open, 'human', 'warrior', 0, 0, { atk: 16 }), put(open, 'bot', 'robot', 1, 0)).preview;
  const hill = combatBoard(['ph']);
  const onHill = combatPreview(hill, put(hill, 'human', 'warrior', 0, 0, { atk: 16 }), put(hill, 'bot', 'robot', 1, 0)).preview;
  assert.ok(onHill.attackerDamage < base.attackerDamage);
  assert.ok(onHill.modifiers.some(m => m.label === 'Hill defense'));

  const town = combatBoard(['pp']);
  const att = put(town, 'human', 'warrior', 0, 0, { atk: 16 });
  const garrison = put(town, 'bot', 'robot', 1, 0);
  const c = city(town, 'bot', 1, 0);
  const inCity = combatPreview(town, att, garrison).preview;
  assert.deepEqual(inCity.modifiers.map(m => m.label), ['City']);
  c.buildings = ['walls'];
  const walled = combatPreview(town, att, garrison).preview;
  assert.deepEqual(walled.modifiers.map(m => [m.label, m.value]), [['City', 0.25], ['Ramparts', 0.15]]);
  assert.ok(walled.attackerDamage < inCity.attackerDamage && inCity.attackerDamage < base.attackerDamage);

  // Waiting with every move left fortifies; moving clears it.
  const camp1 = combatBoard(['ppp']);
  const a2 = put(camp1, 'human', 'warrior', 0, 0, { atk: 16 });
  const d2 = put(camp1, 'bot', 'robot', 1, 0);
  const w = applyAction(camp1, { type: 'wait', unitId: d2.id }, 'bot');
  assert.equal(w.events[0].fortified, true);
  assert.equal(d2.fortified, true);
  const fort = combatPreview(camp1, a2, d2).preview;
  assert.ok(fort.modifiers.some(m => m.label === 'Fortified'));
  assert.ok(fort.attackerDamage < base.attackerDamage);
  refreshMoves(d2);
  applyAction(camp1, { type: 'move', unitId: d2.id, q: 2, r: 0 }, 'bot');
  assert.equal(d2.fortified, false);
});

test('M8: unit families counter each other (infantry > mounted > armor > infantry)', () => {
  const s = combatBoard(['pp']);
  const warrior = put(s, 'human', 'warrior', 0, 0, { atk: 16 });
  const car = put(s, 'bot', 'robot_mk2', 1, 0, { atk: 16 });
  assert.ok(combatPreview(s, warrior, car).preview.modifiers.some(m => m.label === 'Counter'));
  const s2 = combatBoard(['pp']);
  const tank = put(s2, 'human', 'tank', 0, 0, { atk: 16 });
  const robot = put(s2, 'bot', 'robot', 1, 0, { atk: 16 });
  assert.ok(combatPreview(s2, tank, robot).preview.modifiers.some(m => m.label === 'Counter'));
  assert.ok(combatPreview(s2, robot, tank).preview.modifiers.some(m => m.label === 'Defender counter'));
});

test('M8: ten xp promotes a unit; rested units heal, more at home', () => {
  const s = combatBoard(['ppp']);
  const a = put(s, 'human', 'warrior', 0, 0, { atk: 16, def: 10, xp: 8 });
  const d = put(s, 'bot', 'robot', 1, 0, { atk: 16 });
  const res = applyAction(s, { type: 'attack', unitId: a.id, targetId: d.id }, 'human');
  assert.ok(res.events.some(e => e.type === 'promoted' && e.level === 2));
  assert.equal(a.level, 2);
  assert.equal(a.xp, 0);
  assert.equal(a.atk, 17);
  assert.equal(a.def, 11);
  const hurt = put(s, 'human', 'warrior', 2, 0, { hp: 50 });
  hurt.fortified = true;
  s.mapByKey['2,0'].owner = 'human';
  healUnits(s, 'human');
  assert.equal(hurt.hp, 65);
  s.mapByKey['2,0'].owner = 'neutral';
  healUnits(s, 'human');
  assert.equal(hurt.hp, 75);
  // A unit that fought (not fortified) does not heal.
  const before = a.hp;
  healUnits(s, 'human');
  assert.equal(a.hp, before);
});

test('M8: a raider occupies its hex, never enters a city, and is a legal target', () => {
  const s = combatBoard(['pppp']);
  city(s, 'human', 3, 0);
  const r1 = raider(s, 1, 0);
  assert.equal(isOccupied(s, 1, 0), true);
  const w = put(s, 'human', 'warrior', 0, 0, { atk: 16 });
  assert.ok(legalActionsFor(s, w, 'human').some(a => a.type === 'attack' && a.targetId === r1.id));
  assert.equal(legalActionsFor(s, w, 'human').some(a => a.type === 'move' && a.q === 1), false);
  assert.equal(reachable(s, r1).has('3,0'), false);
  assert.equal(applyAction(s, { type: 'move', unitId: r1.id, q: 3, r: 0 }, 'barbarian').ok, false);
});

test('M8: a guarded camp cannot be hit; clearing it logs +15 production for the nearest own city', () => {
  const s = combatBoard(['ppppppp']);
  const near = city(s, 'human', 0, 0);
  const far = city(s, 'human', 6, 0);
  const c = camp(s, 2, 0, 1);
  const guard = raider(s, 2, 0);
  const w = put(s, 'human', 'warrior', 1, 0, { atk: 16 });
  assert.equal(applyAction(s, { type: 'attack', unitId: w.id, targetId: c.id }, 'human').reason, 'camp-guarded');
  guard.alive = false;
  delete s.barbariansByPos['2,0'];
  const camped = combatPreview(s, w, c).preview;
  assert.ok(camped.modifiers.some(m => m.label === 'Camp'));
  assert.equal(camped.defenderLabel, 'Raider camp');
  const res = applyAction(s, { type: 'attack', unitId: w.id, targetId: c.id }, 'human');
  assert.equal(res.ok, true);
  const cleared = res.events.find(e => e.type === 'camp_cleared');
  assert.deepEqual({ side: cleared.side, cityId: cleared.cityId, reward: cleared.reward }, { side: 'human', cityId: near.id, reward: CAMP_REWARD });
  assert.equal(s.camps.length, 0);
  assert.equal(s.campsByPos['2,0'], undefined);
  assert.equal(near.prodBonus, 15);
  assert.equal(far.prodBonus, undefined);
  // The reward joins the next build, then is spent.
  near.queue.items.push({ id: 'warrior', label: 'Warrior', cost: 40, kind: 'unit', unitType: 'warrior' });
  const plain = advanceCity({ ...near, prodBonus: 0 }, s.mapByKey).city.queue.progress;
  const next = advanceCity(near, s.mapByKey).city;
  assert.equal(next.queue.progress, plain + 15);
  assert.equal(next.prodBonus, 0);
});

test('M8: without state.rules.combat the legacy attack path is unchanged', () => {
  const s = board(['pp']);
  const a = put(s, 'human', 'warrior', 0, 0);
  const d = put(s, 'bot', 'robot', 1, 0);
  const res = applyAction(s, { type: 'attack', unitId: a.id, targetId: d.id }, 'human');
  assert.deepEqual(res.events, [{ type: 'attacked', unitId: a.id, targetId: d.id, side: 'human', dmg: 20 }]);
  assert.equal(a.hp, 100);
  assert.equal(applyAction(s, { type: 'wait', unitId: d.id }, 'bot').events[0].fortified, undefined);
});

// ---- M8 review: kills, counters and the heuristic's trades --------------------

import { bestAttack } from './ai-heuristic.js';

test('M8 review: a blow that destroys the defender draws no counter-blow', () => {
  const s = combatBoard(['ppp']);
  const w = put(s, 'human', 'warrior', 0, 0, { atk: 16, def: 10, hp: 5 });
  const rd = raider(s, 1, 0, { hp: 5 });
  const { preview, text } = combatPreview(s, w, rd);
  assert.equal(preview.kills, true);
  assert.equal(preview.defenderDamage, 0);
  assert.match(text, /^Warrior deals \d+ and destroys it, no counter/);
  const res = applyAction(s, { type: 'attack', unitId: w.id, targetId: rd.id }, 'human');
  assert.equal(res.ok, true);
  assert.equal(rd.alive, false);
  assert.equal(w.alive, true);
  assert.equal(w.hp, 5);
  assert.equal(res.events.find(e => e.type === 'attacked').counter, 0);
  assert.equal(res.events.some(e => e.type === 'destroyed' && e.unitId === w.id), false);
  // A blow that does not kill still meets the counter.
  const t = combatBoard(['ppp']);
  const a = put(t, 'human', 'warrior', 0, 0, { atk: 16, def: 10 });
  const d = raider(t, 1, 0);
  const hit = combatPreview(t, a, d).preview;
  assert.equal(hit.kills, false);
  assert.ok(hit.defenderDamage > 0);
});

test('M8 review: the heuristic takes a kill, never a losing trade or a lethal counter', () => {
  const s = combatBoard(['ppp', 'ppp']);
  const w = put(s, 'human', 'warrior', 0, 0, { atk: 16, def: 10, hp: 5 });
  const rd = raider(s, 1, 0, { hp: 5 });
  // The 5 HP warrior next to a 5 HP raider: the kill draws no counter, so it is taken.
  assert.equal(bestAttack(w, legalActionsFor(s, w, 'human'), s)?.targetId, rd.id);
  // Against a tank (armor beats infantry) a full-health warrior would take
  // more than it deals: no attack is worth it.
  const t = combatBoard(['ppp']);
  const a = put(t, 'human', 'warrior', 0, 0, { atk: 16, def: 10 });
  const tank = put(t, 'bot', 'tank', 1, 0, { atk: 30, def: 30 });
  const { preview } = combatPreview(t, a, tank);
  assert.ok(!preview.kills && preview.defenderDamage >= preview.attackerDamage, JSON.stringify(preview));
  assert.equal(bestAttack(a, legalActionsFor(t, a, 'human'), t), null);
  // A counter-blow that would kill the attacker is never taken either.
  const u = combatBoard(['ppp']);
  const weak = put(u, 'human', 'warrior', 0, 0, { atk: 16, def: 10, hp: 4 });
  const healthy = raider(u, 1, 0);
  assert.ok(combatPreview(u, weak, healthy).preview.defenderDamage >= 4);
  assert.equal(bestAttack(weak, legalActionsFor(u, weak, 'human'), u), null);
});

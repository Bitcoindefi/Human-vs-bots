import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { getAntiFarmMetadata } from './ai-opponent.js';
import { buildProofSnapshot, canonicalJson, fnv1a, hashInput, RULES_VERSION, stateHash } from './proof.js';

const here = new URL('./', import.meta.url);

function sampleState() {
  return {
    turn: 4,
    seed: 42,
    mapSize: 'standard',
    selectedAI: 'gpt-4o',
    selectedDifficulty: 'normal',
    walletless: true,
    aiOpponent: { provider: 'heuristic' },
    mapCells: [
      { q: 0, r: 0, x: 1, y: 2, terrain: 'water', owner: 'neutral' },
      { q: 1, r: 0, x: 3, y: 2, terrain: 'plains', owner: 'human', cityId: 1 },
      { q: 2, r: 0, x: 5, y: 2, terrain: 'forest', owner: 'bot', cityId: 2 },
      { q: 1, r: 1, x: 4, y: 4, terrain: 'hill', owner: 'human' },
    ],
    humans: [
      { id: 3, kind: 'human', unitType: 'warrior', q: 1, r: 1, hp: 50, hpMax: 50, alive: true, acted: true, selected: true },
      { id: 5, kind: 'human', unitType: 'car', q: 0, r: 1, hp: 0, hpMax: 60, alive: false },
    ],
    bots: [{ id: 4, kind: 'bot', unitType: 'robot', q: 2, r: 1, hp: 41, hpMax: 55, alive: true }],
    cities: [
      { id: 1, owner: 'human', name: 'Harbor', q: 1, r: 0, pop: 3, buildings: ['granary', 'walls'], queue: { items: [] } },
      { id: 2, owner: 'bot', name: 'Node', q: 2, r: 0, pop: 1, buildings: [] },
    ],
  };
}

test('canonicalJson sorts keys at every level and keeps array order', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: null } }), '{"a":{"c":null,"d":[3,{"x":2,"y":1}]},"b":1}');
  assert.equal(canonicalJson({ a: undefined, b: 2 }), '{"b":2}');
  assert.equal(canonicalJson('x'), '"x"');
});

test('fnv1a matches the reference values', () => {
  assert.equal(fnv1a(''), '811c9dc5');
  assert.equal(fnv1a('a'), 'e40c292c');
  assert.equal(fnv1a('foobar'), 'bf9cf968');
});

test('stateHash is stable across key order and storage order', () => {
  const state = sampleState();
  const shuffled = {
    cities: [...state.cities].reverse().map(city => Object.fromEntries(Object.entries(city).reverse())),
    bots: state.bots,
    humans: [...state.humans].reverse().map(u => Object.fromEntries(Object.entries(u).reverse())),
    mapCells: [...state.mapCells].reverse(),
    turn: state.turn,
  };
  assert.equal(stateHash(shuffled), stateHash(state));
  assert.match(stateHash(state), /^[0-9a-f]{8}$/);
  // UI-only fields do not count.
  state.humans[0].selected = false;
  state.mapCells[0].x = 99;
  assert.equal(stateHash(state), stateHash(sampleState()));
});

test('stateHash changes when any unit hp, an owner, a city, the turn, a road, a farm or a job changes', () => {
  const base = stateHash(sampleState());
  for (const change of [
    s => { s.humans[0].hp -= 1; },
    s => { s.bots[0].hp -= 1; },
    s => { s.mapCells[3].owner = 'bot'; },
    s => { s.cities[1].pop += 1; },
    s => { s.humans[0].q = 0; },
    s => { s.turn += 1; },
    s => { s.cities[0].buildings.push('library'); },
    s => { s.mapCells[1].road = true; },
    s => { s.mapCells[3].improvement = 'mine'; },
    s => { s.humans[0].task = { improvement: 'road', turnsLeft: 2 }; },
  ]) {
    const state = sampleState();
    change(state);
    assert.notEqual(stateHash(state), base);
  }
  // A dead unit is not part of the board.
  const state = sampleState();
  state.humans[1].hp = 7;
  assert.equal(stateHash(state), base);
  assert.equal(hashInput(sampleState()).units.length, 2);
});

test('the snapshot keeps the legacy fields, antiFarm, and adds seed, rules version and stateHash', () => {
  const state = sampleState();
  const antiFarm = getAntiFarmMetadata({ matchMode: 'human-vs-llm', aiControlsHumanSide: false, opponentProvider: 'heuristic', walletless: true });
  const snap = buildProofSnapshot(state, { tag: 'turn', antiFarm, timestamp: '2026-12-13T00:00:00.000Z' });
  assert.deepEqual(snap.antiFarm, antiFarm);
  assert.equal(snap.antiFarm.rewardEligible, false);
  assert.equal(snap.seed, 42);
  assert.equal(snap.mapSize, 'standard');
  assert.equal(snap.rulesVersion, RULES_VERSION);
  assert.equal(RULES_VERSION, '0.12');
  assert.equal(snap.stateHash, stateHash(state));
  assert.equal(snap.timestamp, '2026-12-13T00:00:00.000Z');
  assert.equal(snap.humansAlive, 1);
  assert.equal(snap.botsAlive, 1);
  assert.equal(snap.humanTerritory, 2);
  assert.equal(snap.botTerritory, 1);
  assert.equal(snap.humanCities, 1);
  assert.equal(snap.botCities, 1);
  assert.equal(snap.humanPop, 3);
  assert.equal(snap.botPop, 1);
  assert.equal(snap.proofInputHash, Buffer.from('4|2|1|gpt-4o').toString('base64'));
  assert.deepEqual(buildProofSnapshot(state, { antiFarm, timestamp: 't' }), { ...snap, timestamp: 't' });
  assert.deepEqual(snap.works, Object.fromEntries(['human', 'bot'].map(side => [side, { roads: 0, farms: 0, mines: 0, towers: 0, fences: 0 }])));
});

test('the pure rules modules never read Math.random or Date.now', () => {
  for (const file of ['hex.js', 'empire.js', 'mapgen.js', 'fog.js', 'proof.js', 'rng.js', 'barbarians.js', 'rules.js', 'terrain-work.js']) {
    const src = readFileSync(new URL(file, here), 'utf8');
    assert.ok(!src.includes('Math.random'), `Math.random in ${file}`);
    assert.ok(!src.includes('Date.now'), `Date.now in ${file}`);
  }
});

test('M8: raiders, camps, resources, promotions, fortify and a camp reward are in the hash', () => {
  const base = stateHash(sampleState());
  const tweak = fn => { const s = sampleState(); fn(s); return stateHash(s); };
  assert.notEqual(tweak(s => { s.barbarians = [{ id: 90, kind: 'barbarian', unitType: 'raider', q: 0, r: 0, hp: 70, alive: true, campId: 91 }]; }), base);
  assert.notEqual(tweak(s => { s.camps = [{ id: 91, q: 1, r: 1, hp: 40 }]; }), base);
  assert.notEqual(tweak(s => { s.mapCells[0].resource = 'iron'; }), base);
  assert.notEqual(tweak(s => { s.humans[0].level = 2; }), base);
  assert.notEqual(tweak(s => { s.humans[0].fortified = true; }), base);
  assert.notEqual(tweak(s => { s.cities[0].prodBonus = 15; }), base);
  // Dead raiders and empty lists hash like no raiders at all.
  assert.equal(tweak(s => { s.barbarians = [{ id: 90, q: 0, r: 0, hp: 0, alive: false }]; s.camps = []; }), base);
});

test('0.11: what shapes the next turns is in the hash too: queues, stores, moves, the dice, the next id, the mode and what was seen', () => {
  const full = () => Object.assign(sampleState(), {
    dice: 7,
    nextId: 6,
    fog: { human: { visible: new Set(['1,0']), seen: new Set(['1,0']), works: {}, camps: {} }, bot: { visible: new Set(), seen: new Set(), works: {}, camps: {} } },
  });
  const base = stateHash(full());
  assert.equal(stateHash(full()), base);
  for (const change of [
    s => { s.dice = 8; },
    s => { s.nextId = 7; },
    s => { s.mode = 'world'; },
    s => { s.barbarianInfo = { planted: true }; },
    s => { s.scienceCarry = { human: 0, bot: 0.5 }; },
    s => { s.cities[0].food = 3; },
    s => { s.cities[0].prodCarry = 0.25; },
    s => { s.cities[0].queue = { items: [{ id: 'warrior' }], progress: 0 }; },
    s => { s.cities[0].queue = { items: [], progress: 2 }; },
    s => { s.bots[0].movesLeft = 3; },
    s => { s.fog.human.seen.add('2,0'); },
    s => { s.fog.human.works = { '1,0': 'r' }; },
    s => { s.fog.human.camps = { '1,0': { id: 9, q: 1, r: 0 } }; },
  ]) {
    const state = full();
    change(state);
    assert.notEqual(stateHash(state), base, change.toString());
  }
});

test('research, era and a transmitting Beacon are in the hash and the snapshot', () => {
  const base = stateHash(sampleState());
  const withTech = sampleState();
  withTech.research = { human: { researched: ['tally_marks'], current: 'ledgerkeeping', progress: 3 }, bot: { researched: [], current: null, progress: 0 } };
  assert.notEqual(stateHash(withTech), base);
  const reordered = sampleState();
  reordered.research = { human: { researched: ['tally_marks'], current: 'ledgerkeeping', progress: 3 }, bot: { researched: [], current: null, progress: 0 } };
  assert.equal(stateHash(reordered), stateHash(withTech));
  const beacon = sampleState();
  beacon.beacons = { human: { cityId: 1, turnsLeft: 4 }, bot: null };
  assert.notEqual(stateHash(beacon), base);
  withTech.research.human.researched = ['ledgerkeeping', 'tally_marks'];
  withTech.beacons = { human: { cityId: 1, turnsLeft: 4 }, bot: null };
  const snap = buildProofSnapshot(withTech, { timestamp: null });
  assert.deepEqual(snap.techs, { human: ['ledgerkeeping', 'tally_marks'], bot: [] });
  assert.deepEqual(snap.era, { human: 1, bot: 0 });
  assert.deepEqual(snap.beacons, { human: { cityId: 1, turnsLeft: 4 }, bot: null });
  assert.equal(snap.testFlags, undefined);
  withTech.testFlags = ['fastsci'];
  assert.deepEqual(buildProofSnapshot(withTech).testFlags, ['fastsci']);
});

test('aiStats and the handicap go into the snapshot but never into the hash (M7)', () => {
  const state = { turn: 3, mapCells: [], humans: [], bots: [], cities: [] };
  const before = stateHash(state);
  state.aiStats = { human: { calls: 0, fallbacks: 0, timeouts: 0, auto: 0 }, bot: { calls: 12, fallbacks: 2, timeouts: 1, auto: 5, capped: 3, ms: 900 } };
  state.handicap = { side: 'bot', multiplier: 1.15, difficulty: 'hard' };
  assert.equal(stateHash(state), before);
  const snap = buildProofSnapshot(state);
  assert.deepEqual(snap.aiStats, { human: { calls: 0, fallbacks: 0, timeouts: 0, auto: 0, capped: 0 }, bot: { calls: 12, fallbacks: 2, timeouts: 1, auto: 5, capped: 3 } });
  assert.deepEqual(snap.handicap, { side: 'bot', multiplier: 1.15, difficulty: 'hard' });
  assert.equal('aiStats' in buildProofSnapshot({ turn: 1 }) && buildProofSnapshot({ turn: 1 }).aiStats !== undefined, false);
});

test('M8 review: a promoted raider and the raid clocks change the hash', () => {
  const raider = { id: 90, kind: 'barbarian', unitType: 'raider', q: 0, r: 0, hp: 70, hpMax: 70, atk: 16, def: 10, xp: 2, level: 1, alive: true, campId: 91 };
  const withRaider = extra => {
    const s = sampleState();
    s.barbarians = [{ ...raider, ...extra }];
    return stateHash(s);
  };
  const base = withRaider({});
  assert.notEqual(withRaider({ level: 2, atk: 17, def: 11 }), base);
  assert.notEqual(withRaider({ level: 2 }), base);
  assert.notEqual(withRaider({ atk: 17 }), base);
  assert.notEqual(withRaider({ def: 11 }), base);
  assert.notEqual(withRaider({ hpMax: 80 }), base);
  assert.notEqual(withRaider({ homeUntil: 12 }), base);
  const plundered = sampleState();
  plundered.cities[0].lastPlunderedTurn = 9;
  assert.notEqual(stateHash(plundered), stateHash(sampleState()));
});


test('M9: snapshots carry both scores, the turn limit and the result; the hash commits to the goals', () => {
  const state = sampleState();
  state.research = { human: { researched: ['tally_marks'] }, bot: { researched: [] } };
  const snap = buildProofSnapshot(state, { timestamp: null });
  // Humans: pop 3 + 2 x 1 tech + 3 x 1 city; Bots: pop 1 + 3 x 1 city.
  assert.deepEqual(snap.score, { human: 8, bot: 4 });
  assert.equal(snap.turnLimit, null);
  assert.equal(snap.victory, null);
  state.turnLimit = 75;
  state.victory = { winner: 'human', reason: 'score', turn: 75, extra: 'ignored' };
  const end = buildProofSnapshot(state, { tag: 'end', timestamp: null });
  assert.equal(end.turnLimit, 75);
  assert.deepEqual(end.victory, { winner: 'human', reason: 'score', turn: 75 });
  const base = stateHash(sampleState());
  const tweak = fn => { const s = sampleState(); fn(s); return stateHash(s); };
  assert.notEqual(tweak(s => { s.turnLimit = 60; }), base);
  assert.notEqual(tweak(s => { s.victories = { conquest: true, dominion: false, science: true }; }), base);
  assert.notEqual(tweak(s => { s.dominion = { human: 1, bot: 0 }; }), base);
  // Zero streaks hash like no streaks at all.
  assert.equal(tweak(s => { s.dominion = { human: 0, bot: 0 }; }), base);
  // Ended from the menu: no winner, the side ahead on the score apart.
  state.victory = { winner: null, reason: 'ended', turn: 4, ahead: 'bot' };
  assert.deepEqual(buildProofSnapshot(state, { tag: 'end', timestamp: null }).victory, { winner: null, reason: 'ended', turn: 4, ahead: 'bot' });
});

test('M9: victory.js, briefing.js and turn.js never read Math.random or Date.now', () => {
  for (const file of ['victory.js', 'briefing.js', 'turn.js', 'ciclo.js', 'sello.js', 'foto.js']) {
    const src = readFileSync(new URL(file, here), 'utf8');
    assert.ok(!src.includes('Math.random'), `Math.random in ${file}`);
    assert.ok(!src.includes('Date.now'), `Date.now in ${file}`);
  }
});

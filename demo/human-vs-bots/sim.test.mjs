// Headless heuristic-vs-heuristic games over mapgen, rules, empire, fog and
// tech-tree (turn.js, the pure turn engine): 5 seeds, 80 turns each. Guards the rules engine.
import assert from 'node:assert/strict';
import test from 'node:test';

import { boardProblems, createMatch, playRound } from './turn.js';
import { stateHash } from './proof.js';

const SEEDS = [1, 42, 777, 2024, 31337];
const TURNS = 80;

// Plays all TURNS rounds; a victory is recorded (match.winner) but play
// goes on, so every seed exercises the rules for the full 80 turns.
function play(seed) {
  const match = createMatch(seed);
  const problems = [];
  for (let t = 0; t < TURNS; t++) {
    playRound(match, { keepPlaying: true });
    for (const p of boardProblems(match.state)) problems.push(`turn ${match.state.turn}: ${p}`);
  }
  return { match, problems, hash: stateHash(match.state) };
}

const runs = new Map();
function run(seed) {
  if (!runs.has(seed)) runs.set(seed, play(seed));
  return runs.get(seed);
}

for (const seed of SEEDS) {
  test(`seed ${seed}: ${TURNS} turns, no throws, the board stays consistent`, () => {
    const { match, problems } = run(seed);
    assert.deepEqual(problems.slice(0, 5), []);
    assert.equal(match.state.turn, TURNS + 1);
  });
}

test('the same seed played twice gives the same final stateHash', () => {
  for (const seed of SEEDS.slice(0, 2)) {
    assert.equal(play(seed).hash, run(seed).hash, `seed ${seed}`);
  }
});

test('each side founds at least 2 cities by turn 20 on at least 4 of 5 seeds', () => {
  const good = SEEDS.filter(seed => {
    const { match } = run(seed);
    const by20 = match.foundedBy[20] || match.founded;
    return by20.human >= 2 && by20.bot >= 2;
  });
  const detail = SEEDS.map(seed => `${seed}: ${JSON.stringify(run(seed).match.foundedBy[20] || run(seed).match.founded)}`).join('; ');
  assert.ok(good.length >= 4, detail);
});

test('the heuristic finishes at least one road, farm or mine per side by turn 30 on every seed', () => {
  const detail = SEEDS.map(seed => `${seed}: ${JSON.stringify(run(seed).match.improvedBy[30])}`).join('; ');
  for (const seed of SEEDS) {
    const by30 = run(seed).match.improvedBy[30];
    assert.ok(by30.human >= 1 && by30.bot >= 1, detail);
  }
});

// M8: the runs above play with barbarians on (createMatch's default).
test('barbarians on: camps from turn 8 on every seed, raiders spawn and fight, camps get cleared', () => {
  const detail = SEEDS.map(seed => {
    const { barbs } = run(seed).match;
    return `${seed}: ${JSON.stringify({ ...barbs, raiderSteps: barbs.raiderSteps.length })}`;
  }).join('; ');
  let cleared = 0;
  let kills = 0;
  for (const seed of SEEDS) {
    const { barbs } = run(seed).match;
    assert.equal(barbs.firstCampTurn, 8, detail);
    assert.ok(barbs.camps >= 2 && barbs.spawned >= barbs.camps, detail);
    assert.ok(barbs.raiderSteps.length >= 1, detail);
    cleared += barbs.cleared.human + barbs.cleared.bot;
    kills += barbs.kills;
  }
  assert.ok(cleared >= SEEDS.length, detail);
  assert.ok(kills >= SEEDS.length, detail);
});

// M7: LLM vs LLM with a mock provider that answers a random legal action,
// and garbage 10% of the time (bad JSON, unknown types, wrong ids, a thrown
// error, a unit order for a city), every decision through the AI controller
// with a 12-call turn budget. Nothing it returns may fail to apply.
import { createAIOpponentController, createTurnBudget } from './ai-opponent.js';
import { heuristicDecider, legalUnitActionsFor, playControlledRound } from './turn.js';
import { createSeededRng } from './rng.js';

const GARBAGE = [
  () => 'not json at all',
  () => '{"type":"fly","unitId":1}',
  () => ({ type: 'move', unitId: 99999, q: 0, r: 0 }),
  () => null,
  () => { throw new Error('provider exploded'); },
  () => '```json\n{"type":"wait"}\n```',
  () => ({ type: 'produce', cityId: -1, itemId: 'beacon' }),
  () => ({ type: 'research', techId: 'warp_drive' }),
  () => ({ type: 'wait', unitId: 1, reason: 42 }),
  () => ({ action: { type: 'attack', unitId: 2, targetId: 3 }, reason: 'x'.repeat(500) }),
];

function mockProvider(rng) {
  // asks: provider asks per unit this side-turn (reset by the test).
  const stats = { calls: 0, garbage: 0, asks: new Map(), maxAsks: 0 };
  return {
    stats,
    provider: {
      id: 'mock-llm',
      async decideTurn({ gameState, legalActions }) {
        stats.calls += 1;
        const unitId = gameState?.activeUnit?.id;
        if (unitId != null) {
          const n = (stats.asks.get(unitId) || 0) + 1;
          stats.asks.set(unitId, n);
          stats.maxAsks = Math.max(stats.maxAsks, n);
        }
        if (rng() < 0.1) {
          stats.garbage += 1;
          return GARBAGE[Math.floor(rng() * GARBAGE.length)]();
        }
        const pick = legalActions[Math.floor(rng() * legalActions.length)];
        return { ...pick, reason: 'random pick' };
      },
    },
  };
}

test('LLM vs LLM with a random-legal mock provider plus 10% garbage: 60 turns, 0 illegal applications', async () => {
  const match = createMatch(4242);
  const mocks = { human: mockProvider(createSeededRng('mock:human')), bot: mockProvider(createSeededRng('mock:bot')) };
  const turnStats = [];
  const controllerFor = (side, m) => {
    const budget = createTurnBudget({ maxCalls: 12, maxMs: 1e9 });
    turnStats.push(budget);
    mocks[side].stats.asks.clear();
    return createAIOpponentController({
      provider: mocks[side].provider,
      fallbackDecider: heuristicDecider(m, side),
      getLegalActions: legalUnitActionsFor(m),
      timeoutMs: 2000,
      budget,
    });
  };
  const problems = [];
  for (let t = 0; t < 60; t++) {
    await playControlledRound(match, { controllerFor, keepPlaying: true });
    for (const p of boardProblems(match.state)) problems.push(`turn ${match.state.turn}: ${p}`);
  }
  const ai = match.ai;
  assert.equal(match.state.turn, 61);
  assert.deepEqual(problems.slice(0, 5), []);
  assert.equal(ai.illegal, 0, JSON.stringify(ai.failures));
  assert.ok(mocks.human.stats.garbage > 10 && mocks.bot.stats.garbage > 10, JSON.stringify([mocks.human.stats, mocks.bot.stats]));
  // Every kind of decision happened, garbage fell back, the budget overflowed to auto.
  assert.ok(ai.byKind.unit > 500 && ai.byKind.city > 10 && ai.byKind.research > 5, JSON.stringify(ai.byKind));
  assert.ok(ai.bySource.fallback > 10 && ai.bySource['mock-llm'] > 500, JSON.stringify(ai.bySource));
  assert.ok(turnStats.every(b => b.calls <= 12), 'a turn went over 12 provider calls');
  assert.ok((ai.bySource.auto || 0) > 0, JSON.stringify(ai.bySource));
  // As in the browser: no unit asks the provider more than 3 times a turn;
  // past that, and for working workers, the local heuristic decides.
  assert.ok(mocks.human.stats.maxAsks <= 3 && mocks.bot.stats.maxAsks <= 3, `${mocks.human.stats.maxAsks} / ${mocks.bot.stats.maxAsks}`);
  assert.ok((ai.local.work || 0) > 0, `working workers never asked the local controller: ${JSON.stringify(ai.local)}`);
  // The random players still found cities and research techs.
  const researched = side => match.state.research[side].researched.length;
  assert.ok(researched('human') >= 3 && researched('bot') >= 3, `${researched('human')} / ${researched('bot')}`);
});


// M9: pacing bands on small ("compact") maps, heuristic vs heuristic, every
// victory on: each match ends by the turn limit with a reason, each side has
// at least 2 cities by turn 15 and reaches the Foundry era by turn 25.
import { eraIndex } from './tech-tree.js';
import { turnLimitFor } from './victory.js';

const PACING_SEEDS = [1, 42, 777];

function pace(seed) {
  const match = createMatch(seed, 'small');
  const limit = match.state.turnLimit;
  const at = {};
  for (let t = 0; t < limit + 5 && !match.over; t++) {
    playRound(match);
    const played = match.state.turn - 1;
    const cities = side => match.state.cities.filter(c => c.owner === side).length;
    const era = side => eraIndex(match.state.research[side].researched);
    if (played === 15) at.cities15 = { human: cities('human'), bot: cities('bot') };
    if (played === 25) at.era25 = { human: era('human'), bot: era('bot') };
  }
  return { match, limit, at };
}

const paced = new Map();
function paceRun(seed) {
  if (!paced.has(seed)) paced.set(seed, pace(seed));
  return paced.get(seed);
}

test('M9 pacing: small matches end by the turn limit (60) with a reason', () => {
  assert.equal(turnLimitFor('small'), 60);
  for (const seed of PACING_SEEDS) {
    const { match, limit } = paceRun(seed);
    assert.equal(limit, 60);
    assert.ok(match.over, `seed ${seed} still running at turn ${match.state.turn}`);
    assert.ok(['conquest', 'dominion', 'science', 'score'].includes(match.reason), `seed ${seed}: reason ${match.reason}`);
    // winnerTurn is the turn victory.js reports (as the browser and the proof
    // do): a score ending names the limit, the last turn played; a victory
    // settled as the last turn closes may read limit + 1.
    assert.ok(match.winnerTurn <= limit + 1, `seed ${seed} ended at ${match.winnerTurn}`);
    if (match.reason === 'score') assert.equal(match.winnerTurn, limit);
  }
});

test('M9 pacing: each side has 2 cities by turn 15 and the Foundry era by turn 25 (or the match already ended)', () => {
  const detail = PACING_SEEDS.map(seed => `${seed}: ${JSON.stringify({ ...paceRun(seed).at, end: paceRun(seed).match.winnerTurn, reason: paceRun(seed).match.reason })}`).join('; ');
  for (const seed of PACING_SEEDS) {
    const { at, match } = paceRun(seed);
    if (match.winnerTurn > 15) assert.ok(at.cities15 && at.cities15.human >= 2 && at.cities15.bot >= 2, detail);
    if (match.winnerTurn > 25) assert.ok(at.era25 && at.era25.human >= 1 && at.era25.bot >= 1, detail);
  }
});

test('M9: a match with every victory off runs to the turn limit and ends on the score', () => {
  const match = createMatch(42, 'small', { victories: { conquest: false, dominion: false, science: false } });
  for (let t = 0; t < 70 && !match.over; t++) playRound(match);
  assert.equal(match.reason, 'score');
  // The turn limit, as on the end card, not the counter after it (61).
  assert.equal(match.winnerTurn, 60);
  assert.equal(match.state.turn, 61);
  assert.ok(['human', 'bot', 'draw'].includes(match.winner));
});

test('M9: the same seed ends the same way twice (winner, reason, turn)', () => {
  const again = pace(42).match;
  const first = paceRun(42).match;
  assert.deepEqual([again.winner, again.reason, again.winnerTurn], [first.winner, first.reason, first.winnerTurn]);
});

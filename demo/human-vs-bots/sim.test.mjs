// Headless heuristic-vs-heuristic games over mapgen, rules, empire, fog and
// tech-tree (headless.js): 5 seeds, 80 turns each. Guards the rules engine.
import assert from 'node:assert/strict';
import test from 'node:test';

import { boardProblems, createMatch, playRound } from './headless.js';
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

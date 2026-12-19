import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  beaconTurnsDone,
  compareScores,
  evaluateVictory,
  goalsModel,
  outcomeHeadline,
  playerResult,
  scoreBoard,
  scoreLeader,
  scoreOf,
  timelineFrom,
  TURN_LIMITS,
  turnLimitFor,
  turnsLeft,
  victoryToggles,
} from './victory.js';

// A tiny island: 10 land hexes, a capital each, a settler each.
function sampleState(extra = {}) {
  const mapCells = [];
  for (let q = 0; q < 10; q++) mapCells.push({ q, r: 0, terrain: 'plains', owner: 'neutral', cityId: null });
  mapCells.push({ q: 10, r: 0, terrain: 'water', owner: 'neutral', cityId: null });
  const state = {
    turn: 10,
    mapCells,
    cities: [
      { id: 1, owner: 'human', name: 'Haven', q: 1, r: 0, pop: 3, buildings: [] },
      { id: 2, owner: 'bot', name: 'Node', q: 8, r: 0, pop: 2, buildings: [] },
    ],
    humans: [{ id: 3, kind: 'human', unitType: 'warrior', q: 2, r: 0, alive: true }],
    bots: [{ id: 4, kind: 'bot', unitType: 'robot', q: 7, r: 0, alive: true }],
    research: { human: { researched: ['tally_marks', 'seed_saving'] }, bot: { researched: ['tally_marks'] } },
    beacons: { human: null, bot: null },
    dominion: { human: 0, bot: 0 },
    scienceWinner: null,
    ...extra,
  };
  return state;
}

const ALL = { conquest: true, dominion: true, science: true };
const NONE = { conquest: false, dominion: false, science: false };

test('turn limits by map size: small 60, standard 75, large 90 (standard for unknown sizes)', () => {
  assert.deepEqual({ ...TURN_LIMITS }, { small: 60, standard: 75, large: 90 });
  assert.equal(turnLimitFor('small'), 60);
  assert.equal(turnLimitFor('large'), 90);
  assert.equal(turnLimitFor('weird'), 75);
  assert.equal(turnsLeft(60, 60), 1);
  assert.equal(turnsLeft(61, 60), 0);
  assert.equal(turnsLeft(1, 60), 60);
});

test('victory toggles come from setup-model normalizeGameSetup: all on by default, each can be switched off', () => {
  assert.deepEqual(victoryToggles(), ALL);
  assert.deepEqual(victoryToggles({ dominion: false }), { conquest: true, dominion: false, science: true });
  assert.deepEqual(victoryToggles(NONE), NONE);
  assert.deepEqual(victoryToggles({ science: 0, conquest: 1 }), { conquest: true, dominion: true, science: false });
});

test('score = pop + 2 per tech + 3 per city + 10 per Beacon turn transmitted', () => {
  const state = sampleState({ beacons: { human: { cityId: 1, turnsLeft: 3 }, bot: null } });
  assert.equal(beaconTurnsDone(null), 0);
  assert.equal(beaconTurnsDone({ turnsLeft: 5 }), 0);
  assert.equal(beaconTurnsDone({ turnsLeft: 0 }), 5);
  assert.deepEqual(scoreOf(state, 'human'), { pop: 3, techs: 2, cities: 1, beaconTurns: 2, total: 3 + 4 + 3 + 20 });
  assert.deepEqual(scoreOf(state, 'bot'), { pop: 2, techs: 1, cities: 1, beaconTurns: 0, total: 2 + 2 + 3 });
  assert.equal(scoreBoard(state).human.total, 30);
});

test('nothing fires mid-match', () => {
  assert.equal(evaluateVictory(sampleState(), { victories: ALL, turnLimit: 60 }), null);
});

test('Conquest fires when a side has no city and no settler; both out is a draw', () => {
  const lost = sampleState();
  lost.cities = lost.cities.filter(c => c.owner !== 'bot');
  const result = evaluateVictory(lost, { victories: ALL, turnLimit: 60 });
  assert.equal(result.winner, 'human');
  assert.equal(result.reason, 'conquest');
  assert.equal(result.draw, false);
  assert.equal(outcomeHeadline(result), 'Humans Win by Conquest');
  // A living settler keeps the side in the match.
  lost.bots.push({ id: 9, kind: 'bot', unitType: 'settler', q: 6, r: 0, alive: true });
  assert.equal(evaluateVictory(lost, { victories: ALL, turnLimit: 60 }), null);
  const both = sampleState({ cities: [], humans: [], bots: [] });
  const draw = evaluateVictory(both, { victories: ALL, turnLimit: 60 });
  assert.equal(draw.winner, null);
  assert.equal(draw.draw, true);
  assert.equal(outcomeHeadline(draw), 'Draw');
});

test('Science fires from the finished Beacon countdown; two at once is a draw', () => {
  const result = evaluateVictory(sampleState({ scienceWinner: 'bot' }), { victories: ALL });
  assert.equal(result.winner, 'bot');
  assert.equal(result.reason, 'science');
  assert.equal(outcomeHeadline(result, { human: 'LLM A Wins', bot: 'Opponent LLM Wins' }), 'Opponent LLM Wins by Science');
  const draw = evaluateVictory(sampleState({ scienceWinner: 'draw' }), { victories: ALL });
  assert.equal(draw.winner, null);
  assert.equal(outcomeHeadline(draw), 'Draw by Science');
});

test('Dominion fires once a side has held the share for the hold turns', () => {
  assert.equal(evaluateVictory(sampleState({ dominion: { human: 2, bot: 0 } }), { victories: ALL }), null);
  const result = evaluateVictory(sampleState({ dominion: { human: 3, bot: 0 } }), { victories: ALL });
  assert.equal(result.winner, 'human');
  assert.equal(result.reason, 'dominion');
  assert.equal(outcomeHeadline(result), 'Humans Win by Dominion');
});

test('the score decides once the turn limit has been played, and reports the limit as the turn', () => {
  const state = sampleState({ turn: 60 });
  assert.equal(evaluateVictory(state, { victories: ALL, turnLimit: 60 }), null);
  state.turn = 61;
  const result = evaluateVictory(state, { victories: ALL, turnLimit: 60 });
  assert.equal(result.reason, 'score');
  assert.equal(result.winner, 'human');
  assert.equal(result.turn, 60);
  assert.equal(result.scores.human.total, 3 + 4 + 3);
  assert.equal(outcomeHeadline(result), 'Humans Win by Score');
  // No limit, no score win.
  assert.equal(evaluateVictory(state, { victories: ALL, turnLimit: null }), null);
});

test('disabled victories never fire, whatever the board says', () => {
  const state = sampleState({ scienceWinner: 'human', dominion: { human: 0, bot: 9 } });
  state.cities = state.cities.filter(c => c.owner !== 'human');
  assert.equal(evaluateVictory(state, { victories: NONE, turnLimit: 60 }), null);
  // Only the turn limit ends such a match.
  state.turn = 61;
  assert.equal(evaluateVictory(state, { victories: NONE, turnLimit: 60 }).reason, 'score');
  // With Conquest off but Science on, Science fires.
  assert.equal(evaluateVictory(state, { victories: { conquest: false, dominion: false, science: true }, turnLimit: 60 }).reason, 'science');
});

test('order: Conquest beats Science beats Dominion beats the score', () => {
  const state = sampleState({ turn: 99, scienceWinner: 'bot', dominion: { human: 3, bot: 0 } });
  assert.equal(evaluateVictory(state, { victories: ALL, turnLimit: 60 }).reason, 'science');
  state.cities = state.cities.filter(c => c.owner !== 'bot');
  assert.equal(evaluateVictory(state, { victories: ALL, turnLimit: 60 }).reason, 'conquest');
  state.scienceWinner = null;
  state.cities.push({ id: 2, owner: 'bot', name: 'Node', q: 8, r: 0, pop: 2 });
  assert.equal(evaluateVictory(state, { victories: ALL, turnLimit: 60 }).reason, 'dominion');
});

test('the score tie-break is deterministic: score, cities, techs, pop, Beacon turns, land, then a draw', () => {
  const a = { total: 20, cities: 2, techs: 3, pop: 5, beaconTurns: 0, land: 0.2 };
  assert.equal(compareScores(a, { ...a, total: 19 }), 1);
  assert.equal(compareScores(a, { ...a, cities: 3 }), -1);
  assert.equal(compareScores(a, { ...a, techs: 2 }), 1);
  assert.equal(compareScores(a, { ...a, pop: 6 }), -1);
  assert.equal(compareScores(a, { ...a, beaconTurns: 1 }), -1);
  assert.equal(compareScores(a, { ...a, land: 0.1 }), 1);
  assert.equal(compareScores(a, { ...a }), 0);
  // Level scores: the side with more cities wins, every time, in either order.
  const board = { human: { total: 12, cities: 1, techs: 3, pop: 3, beaconTurns: 0 }, bot: { total: 12, cities: 2, techs: 1, pop: 4, beaconTurns: 0 } };
  for (let i = 0; i < 5; i++) assert.equal(scoreLeader(board), 'bot');
  assert.equal(scoreLeader({ human: board.bot, bot: board.human }), 'human');
  // Everything level but land.
  const same = { total: 10, cities: 1, techs: 2, pop: 3, beaconTurns: 0 };
  assert.equal(scoreLeader({ human: same, bot: same }, { human: 0.3, bot: 0.2 }), 'human');
  assert.equal(scoreLeader({ human: same, bot: same }, { human: 0.2, bot: 0.2 }), null);
  // A dead level board at the limit is a draw by Score.
  const state = sampleState({ turn: 61 });
  state.research.bot.researched = ['tally_marks', 'seed_saving'];
  state.cities[1].pop = 3;
  state.cities[1].q = 8;
  const result = evaluateVictory(state, { victories: ALL, turnLimit: 60 });
  assert.equal(result.winner, null);
  assert.equal(outcomeHeadline(result), 'Draw by Score');
});

test('playerResult maps the winner to the ux-model word, and nothing in LLM vs LLM', () => {
  assert.equal(playerResult('human'), 'victory');
  assert.equal(playerResult('bot'), 'defeat');
  assert.equal(playerResult(null), 'draw');
  assert.equal(playerResult('human', 'llm-vs-llm'), null);
});

test('goalsModel: four tracks, hidden rival values behind the fog, public era, Beacon, streak and score', () => {
  const scores = { human: { total: 30, cities: 2, techs: 4, pop: 6, beaconTurns: 0 }, bot: { total: 20, cities: 1, techs: 3, pop: 4, beaconTurns: 0 } };
  const model = goalsModel({
    scores,
    shares: { human: 0.3, bot: 0.45 },
    streaks: { human: 0, bot: 2 },
    eras: { human: 1, bot: 0 },
    beacons: { human: null, bot: { cityId: 2, turnsLeft: 3 } },
    turn: 12,
    turnLimit: 60,
    victories: { conquest: true, dominion: false, science: true },
    intel: { human: true, bot: false },
  });
  assert.deepEqual(model.cells.map(c => c.id), ['conquest', 'dominion', 'science', 'score']);
  const [conquest, dominion, science, score] = model.cells;
  assert.equal(conquest.text.human, '2');
  assert.equal(conquest.text.bot, '?');
  assert.equal(conquest.fill.bot, null);
  assert.equal(dominion.on, false);
  assert.equal(dominion.text.human, '30%');
  assert.equal(dominion.text.bot, '?');
  assert.equal(dominion.streak.bot, 2);
  assert.equal(dominion.fill.human, 0.5);
  assert.equal(science.era.human, 'Foundry');
  assert.equal(science.text.bot, 'B3');
  assert.equal(score.text.human, '30');
  assert.equal(score.text.bot, '20');
  assert.equal(score.fill.human, 1);
  assert.equal(score.left, 49);
});

test('goalsModel: the Conquest bar does not move when the hidden rival founds cities', () => {
  const board = botCities => ({ human: { total: 10, cities: 2, techs: 1, pop: 3, beaconTurns: 0 }, bot: { total: 9, cities: botCities, techs: 1, pop: 3, beaconTurns: 0 } });
  const fillFor = (botCities, sighted) => goalsModel({
    scores: board(botCities),
    shares: { human: 0.1, bot: 0.1 },
    intel: { human: true, bot: false },
    sighted: { human: 2, bot: sighted },
  }).cells[0];
  const one = fillFor(1, 0);
  const four = fillFor(4, 0);
  assert.equal(one.fill.human, four.fill.human);
  assert.equal(one.fill.bot, null);
  assert.equal(four.text.bot, '?');
  // Unseen, the rival counts as one city (it is still in the match).
  assert.equal(one.fill.human, 2 / 3);
  // A rival city in sight counts; the hidden ones still do not.
  assert.equal(fillFor(4, 2).fill.human, 2 / 4);
  assert.equal(fillFor(9, 2).fill.human, 2 / 4);
  // With full intel (match over, or LLM vs LLM) the true counts are used.
  const open = goalsModel({ scores: board(4), shares: { human: 0.1, bot: 0.1 }, intel: { human: true, bot: true } }).cells[0];
  assert.equal(open.fill.human, 2 / 6);
  assert.equal(open.fill.bot, 4 / 6);
});

test('timelineFrom: one point per turn from the proofs, plus era, Beacon and lost-city marks', () => {
  const proofs = [
    { turn: 1, tag: 'turn', score: { human: 5, bot: 5 }, era: { human: 0, bot: 0 }, beacons: { human: null, bot: null }, humanCities: 1, botCities: 1 },
    { turn: 2, tag: 'turn', score: { human: 8, bot: 6 }, era: { human: 1, bot: 0 }, beacons: { human: null, bot: null }, humanCities: 2, botCities: 1 },
    { turn: 2, tag: 'manual', score: { human: 8, bot: 6 }, era: { human: 1, bot: 0 }, beacons: { human: null, bot: null }, humanCities: 2, botCities: 1 },
    { turn: 3, tag: 'turn', score: { human: 20, bot: 4 }, era: { human: 1, bot: 0 }, beacons: { human: { cityId: 1, turnsLeft: 5 }, bot: null }, humanCities: 2, botCities: 0 },
    { turn: 4, tag: 'old proof without a score' },
  ];
  const t = timelineFrom(proofs);
  assert.deepEqual(t.points, [{ turn: 1, human: 5, bot: 5 }, { turn: 2, human: 8, bot: 6 }, { turn: 3, human: 20, bot: 4 }]);
  assert.equal(t.top, 20);
  assert.deepEqual(t.marks.map(m => `${m.turn}:${m.side}:${m.kind}`), ['2:human:era', '3:bot:lost', '3:human:beacon']);
  assert.equal(timelineFrom([]).points.length, 0);
});

test('victory.js and briefing.js are pure: no Math.random, Date.now or DOM', () => {
  for (const file of ['victory.js', 'briefing.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const banned of ['Math.random', 'Date.now', 'document.', 'window.']) assert.ok(!src.includes(banned), `${banned} in ${file}`);
  }
});

// The one cycle of a turn (ciclo.js): who does what and in what order, and that
// a match ends the moment somebody wins.
import assert from 'node:assert/strict';
import test from 'node:test';

import { beginMatch, choicesFor, DIFFICULTY_HANDICAP, giveOrder, heuristicAnswer, newMatch, play, refreshFog, round, setUp } from './ciclo.js';
import { stateHash } from './proof.js';
import { createSeededRng } from './rng.js';
import { playPerson, playRound, createMatch } from './turn.js';

test('a turn: the person closes, then the machine studies, builds and moves, then the raiders, then the turn counts', () => {
  const match = newMatch({ seed: 42, size: 'small' });
  const seen = [];
  match.tell = (news, data) => {
    if (news === 'side') seen.push(`side ${data.side}`);
    if (news === 'rested') seen.push(`rest ${data.side}`);
    if (news === 'camps') seen.push('raiders');
    if (news === 'turn') seen.push('turn');
  };
  beginMatch(match);
  assert.ok(match.state.research.human.current, 'a person starts with something to study');
  assert.equal(match.state.research.bot.current, null, 'the machine decides it in its turn');
  play(match, round(match), ask => {
    seen.push(`ask ${ask.side} ${ask.kind}`);
    return heuristicAnswer(match, ask);
  });
  const kinds = seen.filter((what, i) => what !== seen[i - 1]);
  assert.deepEqual(kinds, ['rest human', 'side bot', 'ask bot research', 'ask bot city', 'ask bot unit', 'raiders', 'turn']);
  assert.equal(match.state.turn, 2);
  // Two machines: each one plays its whole turn, the first one first.
  const two = newMatch({ seed: 42, size: 'small', human: 'ai' });
  beginMatch(two);
  assert.equal(two.state.research.human.current, null);
  const sides = [];
  play(two, round(two), ask => {
    if (sides.at(-1) !== ask.side) sides.push(ask.side);
    return heuristicAnswer(two, ask);
  });
  assert.deepEqual(sides, ['human', 'bot']);
});

test('it is over the moment somebody wins, in the middle of a turn, and nobody plays on', () => {
  const match = createMatch(42, 'small');
  const { state } = match;
  let over = null;
  const tell = match.tell;
  match.tell = (news, data) => {
    if (news === 'over') over = data.result;
    tell(news, data);
  };
  // The bots have one robot left, and no city.
  state.cities = state.cities.filter(city => city.owner === 'human');
  for (const unit of state.bots) if (unit.unitType === 'settler') unit.alive = false;
  const [soldier, other] = state.humans.filter(unit => unit.unitType === 'warrior');
  assert.equal(giveOrder(match, { type: 'wait', unitId: soldier.id }).ok, true);
  assert.deepEqual(over, { winner: 'human', reason: 'conquest', turn: 1 });
  assert.deepEqual(giveOrder(match, { type: 'wait', unitId: other.id }), { ok: false, reason: 'over', events: [] });
  play(match, round(match));
  assert.equal(state.turn, 1);
});

test('the setup can change while the island is on show, and the island stays', () => {
  const match = newMatch({ seed: 7, size: 'small' });
  const before = stateHash(match.state);
  setUp(match, { rival: 'swarm', difficulty: 'hard', victories: { science: false }, seed: 99, size: 'large' });
  assert.equal(match.choices.seed, 7);
  assert.equal(match.choices.size, 'small');
  assert.equal(match.choices.handicap, DIFFICULTY_HANDICAP.hard);
  assert.equal(match.styles.bot, 'swarm');
  assert.equal(match.state.victories.science, false);
  assert.notEqual(stateHash(match.state), before, 'the hash commits to the ways to win');
  assert.deepEqual(choicesFor({ mode: 'world', turnLimit: 60 }).victories, { conquest: false, dominion: false, science: false });
  assert.equal(choicesFor({ mode: 'world', turnLimit: 60 }).turnLimit, null);
});

test('the dice can be put away and go on from there', () => {
  const dice = createSeededRng('42:play');
  for (let i = 0; i < 10; i++) dice();
  const saved = dice.save();
  const next = [dice(), dice(), dice()];
  const back = createSeededRng(null, saved);
  assert.deepEqual([back(), back(), back()], next);
});

test('what only one side can have seen is worked out for that side only, and comes out the same', () => {
  const match = createMatch(5, 'small');
  const { state } = match;
  const tell = match.tell;
  let checked = 0;
  match.tell = (news, data) => {
    tell(news, data);
    if (news !== 'fog' || checked > 300) return;
    checked += 1;
    const quick = state.fog;
    refreshFog(state);
    for (const side of ['human', 'bot']) {
      assert.deepEqual([...quick[side].visible].sort(), [...state.fog[side].visible].sort());
      assert.deepEqual([...quick[side].seen].sort(), [...state.fog[side].seen].sort());
      assert.deepEqual(quick[side].works, state.fog[side].works);
      assert.deepEqual(quick[side].camps, state.fog[side].camps);
    }
    state.fog = quick;
  };
  for (let t = 0; t < 14; t++) playRound(match);
  assert.ok(checked > 200, `${checked}`);
  playPerson(match);
});

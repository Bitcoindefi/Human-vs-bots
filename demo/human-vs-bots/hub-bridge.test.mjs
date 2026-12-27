import assert from 'node:assert/strict';
import test from 'node:test';

import { connectHub, hubOrigin, matchScore } from './hub-bridge.js';

const match = overrides => ({ mode: 'human-vs-llm', winner: 'human', manual: false, turn: 20, difficulty: 'normal', humanCities: 3, ...overrides });

test('a win scores more on harder difficulties and in fewer turns', () => {
  assert.equal(matchScore(match()), 1000 + 250 + 400 + 150);
  assert.ok(matchScore(match({ difficulty: 'hard' })) > matchScore(match()));
  assert.ok(matchScore(match({ difficulty: 'easy' })) < matchScore(match()));
  assert.ok(matchScore(match({ turn: 10 })) > matchScore(match({ turn: 40 })));
  // The speed bonus bottoms out at zero instead of going negative.
  assert.equal(matchScore(match({ turn: 500, humanCities: 0 })), 1250);
});

test('a loss or a draw scores what was built, always below a win', () => {
  const loss = matchScore(match({ winner: 'bot' }));
  assert.equal(loss, 150 + 100);
  assert.equal(matchScore(match({ winner: null })), loss);
  assert.ok(matchScore(match({ winner: 'bot', turn: 999, humanCities: 10 })) < matchScore(match({ turn: 500, humanCities: 0, difficulty: 'easy' })));
});

test('simulations, worlds and manual endings do not count', () => {
  assert.equal(matchScore(match({ mode: 'world', winner: null })), null);
  assert.equal(matchScore(match({ mode: 'llm-vs-llm' })), null);
  assert.equal(matchScore(match({ manual: true })), null);
});

test('odd inputs never produce NaN or a negative score', () => {
  for (const bad of [undefined, null, 'x', -5, NaN]) {
    const score = matchScore(match({ turn: bad, humanCities: bad, difficulty: bad }));
    assert.ok(Number.isFinite(score) && score >= 0, String(bad));
  }
});

test('outside the hub the bridge stays silent', () => {
  const own = { postMessage: () => assert.fail('must not post') };
  own.parent = own;
  assert.equal(connectHub({ onGameEvent: () => assert.fail('must not listen'), snapshot: () => ({}), target: own }), false);
  assert.equal(connectHub({ onGameEvent: () => {}, snapshot: () => ({}), target: undefined }), false);
});

const HUB = 'https://stellargame.vercel.app';

test('only the hub counts as the hub', () => {
  assert.equal(hubOrigin(HUB, ''), HUB);
  assert.equal(hubOrigin(undefined, `${HUB}/es/play/human-vs-bots`), HUB);
  assert.equal(hubOrigin(undefined, 'https://stellargame-abc123-leocagli.vercel.app/en'), 'https://stellargame-abc123-leocagli.vercel.app');
  assert.equal(hubOrigin('http://localhost:3000', ''), 'http://localhost:3000');
  for (const other of ['https://evil.example', 'https://stellargame.vercel.app.evil.example', 'https://notstellargame.vercel.app', 'http://stellargame.vercel.app']) {
    assert.equal(hubOrigin(other, `${other}/page`), null, other);
  }
  assert.equal(hubOrigin(undefined, 'not a url'), null);
});

test('embedded in another site the bridge stays silent', () => {
  const target = {
    parent: { postMessage: () => assert.fail('must not post') },
    location: { ancestorOrigins: ['https://evil.example'] },
    document: { referrer: 'https://evil.example/' },
  };
  assert.equal(connectHub({ onGameEvent: () => assert.fail('must not listen'), snapshot: () => ({}), target }), false);
});

test('inside the hub it announces itself and reports finished matches', () => {
  const sent = [];
  const target = {
    parent: { postMessage: (message, origin) => sent.push([message, origin]) },
    location: {},
    document: { referrer: `${HUB}/es/play/human-vs-bots` },
  };
  let listener;
  assert.equal(connectHub({ onGameEvent: fn => { listener = fn; }, snapshot: () => match(), target }), true);
  assert.deepEqual(sent, [[{ type: 'sgh:ready' }, HUB]]);

  listener('turn.started', {});
  listener('match.finished', { winner: 'human', manual: true });
  assert.equal(sent.length, 1);

  listener('match.finished', { winner: 'human', manual: false });
  assert.deepEqual(sent[1], [{ type: 'sgh:gameover', score: 1800 }, HUB]);
});

// scripts/rejugar.mjs: a match that was really played adds up, and one that was
// not is told apart, with the reason in words and in the exit code.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { bookText, openBook } from '../demo/human-vs-bots/libro.js';
import { createMatch, playRound } from '../demo/human-vs-bots/turn.js';
import { check } from './rejugar.mjs';

function exported(turns = 6) {
  const match = createMatch(8, 'small', { handicap: null, styles: { bot: 'aggressive' } });
  const book = openBook(match, { clock: () => 1.8e9 });
  for (let t = 0; t < turns; t++) playRound(match);
  return bookText(book);
}

const run = (input, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./rejugar.mjs', import.meta.url)), ...args], { input, encoding: 'utf8' });

test('a match that was played adds up, and says what it was', () => {
  const r = check(exported());
  assert.equal(r.ok, true, r.why);
  assert.deepEqual([r.seed, r.size, r.rival, r.difficulty, r.turn, r.result], [8, 'small', 'aggressive', 'normal', 7, null]);
  assert.deepEqual(r.odd, []);
  assert.match(r.seal, /^[0-9a-f]{64}$/);
  const out = run(exported(), '-');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /YES {2}seed 8, small, against aggressive, normal/);
});

test('one that was not says why, and the exit code says no', () => {
  const file = JSON.parse(exported());
  file.turns[2] = file.turns[1];
  const out = run(JSON.stringify(file), '-');
  assert.equal(out.status, 1);
  assert.match(out.stdout, /NO {3}somebody changed it/);
  assert.match(run(JSON.stringify({ ...file, start: { ...file.start, rules: '0.9' } }), '-').stdout, /played by rules 0\.9/);
  assert.match(run('hello', '-').stdout, /not a match/);
  assert.equal(run('', 'no-such-file.json').status, 1);
  assert.equal(run('').status, 2);
});

test('a match with settings of its own adds up and says so', () => {
  const match = createMatch(8, 'small', { handicap: 0.5, victories: { conquest: false }, barbarians: false });
  const book = openBook(match);
  playRound(match);
  assert.deepEqual(check(bookText(book)).odd, ['handicap 0.5', 'no raiders', 'some victories off']);
});

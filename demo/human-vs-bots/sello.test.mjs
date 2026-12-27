// The seal of a match (sello.js): SHA-256 against its published values, and a
// chain where one changed order changes everything after it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { firstSeal, nextSeal, sealOf, sha256 } from './sello.js';

test('sha256 gives the published values, and the same as Node for any length', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  for (let n = 0; n < 200; n += 1) {
    const text = 'm12:3,4 \u00e1'.repeat(n).slice(0, n * 3);
    assert.equal(sha256(text), createHash('sha256').update(text, 'utf8').digest('hex'), `${n}`);
  }
});

test('one changed order changes its seal and every one after it, and nothing before', () => {
  const start = { seed: 42, size: 'small' };
  const lines = ['m1:2,3 .;aaaa;1', 'm1:2,4 .;bbbb;2', '.;cccc;3'];
  const chain = turns => turns.reduce((out, line) => [...out, nextSeal(out.at(-1), line)], [firstSeal(start)]);
  const was = chain(lines);
  const now = chain([lines[0], 'm1:3,4 .;bbbb;2', lines[2]]);
  assert.deepEqual(was.map((seal, i) => seal === now[i]), [true, true, false, false]);
  assert.equal(sealOf(start, lines), was.at(-1));
  assert.notEqual(sealOf({ ...start, seed: 43 }, lines), was.at(-1));
  // The order the fields were written in does not matter.
  assert.equal(firstSeal({ size: 'small', seed: 42 }), firstSeal(start));
});

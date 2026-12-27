/**
 * The seal of a match: one line that stands for how it was set up, every order
 * and what came of them. It is a chain: the seal of the start, then, for every
 * turn, the seal of the one before together with that turn's text (its orders
 * and the mark of the board it left). Change one order and every seal after it
 * is another one. Pure, and it needs no crypto of the browser, which a page
 * outside https does not have.
 */

import { canonicalJson } from './proof.js';

const words = text => text.match(/.{8}/g).map(word => parseInt(word, 16) | 0);
const START = words('6a09e667bb67ae853c6ef372a54ff53a510e527f9b05688c1f83d9ab5be0cd19');
const K = words([
  '428a2f9871374491b5c0fbcfe9b5dba53956c25b59f111f1923f82a4ab1c5ed5', 'd807aa9812835b01243185be550c7dc372be5d7480deb1fe9bdc06a7c19bf174',
  'e49b69c1efbe47860fc19dc6240ca1cc2de92c6f4a7484aa5cb0a9dc76f988da', '983e5152a831c66db00327c8bf597fc7c6e00bf3d5a7914706ca635114292967',
  '27b70a852e1b21384d2c6dfc53380d13650a7354766a0abb81c2c92e92722c85', 'a2bfe8a1a81a664bc24b8b70c76c51a3d192e819d6990624f40e3585106aa070',
  '19a4c1161e376c082748774c34b0bcb5391c0cb34ed8aa4a5b9cca4f682e6ff3', '748f82ee78a5636f84c878148cc7020890befffaa4506cebbef9a3f7c67178f2',
].join(''));

/** SHA-256 of a text (UTF-8), as 64 hex digits. */
export function sha256(text) {
  const bytes = new TextEncoder().encode(String(text));
  const block = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
  block.set(bytes);
  block[bytes.length] = 0x80;
  const view = new DataView(block.buffer);
  view.setUint32(block.length - 8, Math.floor(bytes.length / 536870912));
  view.setUint32(block.length - 4, (bytes.length << 3) >>> 0);
  const h = [...START];
  const w = new Int32Array(64);
  const roll = (x, n) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < block.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      w[i] = w[i - 16] + w[i - 7] + (roll(x, 7) ^ roll(x, 18) ^ (x >>> 3)) + (roll(y, 17) ^ roll(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, z] = h;
    for (let i = 0; i < 64; i++) {
      const one = (z + (roll(e, 6) ^ roll(e, 11) ^ roll(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const two = ((roll(a, 2) ^ roll(a, 13) ^ roll(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      z = g; g = f; f = e; e = (d + one) | 0;
      d = c; c = b; b = a; a = (one + two) | 0;
    }
    [a, b, c, d, e, f, g, z].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  return h.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

/** The first link: what the match is played with and the rules it is played by. */
export function firstSeal(start) {
  return sha256(canonicalJson(start));
}

/** The next link, for one more turn. */
export function nextSeal(seal, line) {
  return sha256(`${seal}\n${line}`);
}

/** The seal of a start and the lines of its turns. */
export function sealOf(start, lines) {
  return lines.reduce(nextSeal, firstSeal(start));
}

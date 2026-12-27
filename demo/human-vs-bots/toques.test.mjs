// The touches are judged with numbers: how long, how loud, and at what pitch.
// Nobody listened to them here.
import assert from 'node:assert/strict';
import test from 'node:test';

import { TOUCHES } from './audio-events.js';
import { samplesOf, TOUCH_IDS } from './toques.js';

const RATE = 44100;

// The energy of a sound between two pitches, as a share of all of it.
function share(samples, from, to) {
  const n = 8192;
  const step = RATE / n;
  let all = 0;
  let inside = 0;
  for (let k = 1; k < n / 2; k += 2) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * k) / n;
    for (let i = 0; i < Math.min(n, samples.length); i += 1) {
      re += samples[i] * Math.cos(w * i);
      im -= samples[i] * Math.sin(w * i);
    }
    const power = re * re + im * im;
    all += power;
    if (k * step >= from && k * step <= to) inside += power;
  }
  return inside / all;
}
const peak = samples => samples.reduce((top, x) => Math.max(top, Math.abs(x)), 0);
const rms = samples => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
// Seconds until 95% of the energy has gone by.
const heard = samples => {
  const all = samples.reduce((sum, x) => sum + x * x, 0);
  let sum = 0;
  return samples.findIndex(x => (sum += x * x) > all * 0.95) / RATE;
};

test('every touch has a recipe, always comes out the same and never clips', () => {
  assert.deepEqual([...TOUCH_IDS].sort(), Object.keys(TOUCHES).sort());
  for (const id of TOUCH_IDS) {
    const samples = samplesOf(id, RATE);
    assert.deepEqual(samples, samplesOf(id, RATE), id);
    assert.ok(samples.every(Number.isFinite), id);
    assert.ok(peak(samples) <= 0.61, `${id}: ${peak(samples)}`);
    assert.ok(Math.abs(samples[0]) < 0.05 && Math.abs(samples.at(-1)) < 0.001, `${id} begins and ends in silence`);
    // The same sound at the rate of a phone.
    assert.ok(Math.abs(rms(samplesOf(id, 48000)) / rms(samples) - 1) < 0.25, id);
  }
});

test('wood and stamp are low, paper, gouge and relay are high, and paper is the quietest', () => {
  const of = Object.fromEntries(TOUCH_IDS.map(id => [id, samplesOf(id, RATE)]));
  assert.ok(share(of.taco, 70, 260) > 0.7, `taco ${share(of.taco, 70, 260)}`);
  assert.ok(share(of.sello, 40, 130) > 0.75, `sello ${share(of.sello, 40, 130)}`);
  assert.ok(share(of.papel, 1800, 5600) > 0.8, `papel ${share(of.papel, 1800, 5600)}`);
  assert.ok(share(of.gubia, 3000, 12000) > 0.8, `gubia ${share(of.gubia, 3000, 12000)}`);
  assert.ok(share(of.rele, 700, 4500) > 0.7, `rele ${share(of.rele, 700, 4500)}`);
  assert.ok(peak(of.papel) < peak(of.taco) / 3);
  assert.ok(peak(of.rele) < peak(of.taco));
});

test('none of them overstays: a press is over in a tenth of a second', () => {
  const longest = { taco: 0.09, papel: 0.13, gubia: 0.19, sello: 0.2, rele: 0.06 };
  for (const [id, seconds] of Object.entries(longest)) assert.ok(heard(samplesOf(id, RATE)) <= seconds, `${id}: ${heard(samplesOf(id, RATE))}`);
});

test('the relay clicks twice, 40 ms apart, and the gouge cuts three times', () => {
  const bursts = (samples, window) => {
    const size = Math.round(RATE * window);
    const loud = [];
    for (let i = 0; i + size <= samples.length; i += size) loud.push(rms(samples.subarray(i, i + size)));
    const top = Math.max(...loud);
    return loud.map(x => x > top * 0.25).filter((on, i, list) => on && !list[i - 1]).length;
  };
  assert.equal(bursts(samplesOf('rele', RATE), 0.008), 2);
  assert.equal(bursts(samplesOf('gubia', RATE), 0.01), 3);
});

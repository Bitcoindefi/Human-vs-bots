import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ALL_SOUND_IDS,
  createSoundGate,
  finalGain,
  normalizeAudioSettings,
  outcomeSound,
  soundForEvent,
  touchForEvent,
  TOUCHES,
} from './audio-events.js';

const manifest = JSON.parse(readFileSync(new URL('../assets/audio/manifest.json', import.meta.url), 'utf8'));

test('every table sound exists in the audio manifest and every manifest id is used', () => {
  const ids = manifest.sounds.map(s => s.id);
  assert.equal(ids.length, 20);
  assert.deepEqual([...ALL_SOUND_IDS].sort(), [...ids].sort());
});

test('side mapping for move, attack and destroyed', () => {
  assert.equal(soundForEvent('unit.moved', { side: 'human' }).id, 'move_human');
  assert.equal(soundForEvent('unit.moved', { side: 'bot' }).id, 'move_bot');
  assert.equal(soundForEvent('unit.attacked', { side: 'bot' }).id, 'attack_bot');
  assert.equal(soundForEvent('unit.destroyed', { side: 'human' }).id, 'destroyed_human');
  assert.equal(soundForEvent('unit.moved', { side: 'bot' }, { aiPhase: true }).throttleMs, 400);
  assert.equal(soundForEvent('unit.moved', { side: 'human' }).throttleMs, 250);
  assert.equal(soundForEvent('nothing.happened'), null);
});

test('per-sound throttle with a fake clock', () => {
  const gate = createSoundGate();
  const move = soundForEvent('unit.moved', { side: 'human' });
  assert.equal(gate.allow(move, 1000), true);
  assert.equal(gate.allow(move, 1100), false);
  assert.equal(gate.allow(move, 1260), true);
});

test('global cap of 4 per 500 ms, higher priority still gets through', () => {
  const gate = createSoundGate();
  const ids = ['ui_click', 'unit_select', 'city_grow', 'production_done'];
  const reqs = ids.map(id => ({ id, throttleMs: 0, priority: 1 }));
  reqs.forEach((r, i) => assert.equal(gate.allow(r, 1000 + i), true));
  assert.equal(gate.allow({ id: 'building_done', throttleMs: 0, priority: 1 }, 1010), false);
  assert.equal(gate.allow(soundForEvent('city.captured', { side: 'human' }), 1011), true);
  assert.equal(gate.allow(soundForEvent('match.finished', { winner: 'human' }), 1012), true);
  assert.equal(gate.allow({ id: 'research_done', throttleMs: 0, priority: 1 }, 1013), false);
  // The window slides.
  assert.equal(gate.allow({ id: 'research_done', throttleMs: 0, priority: 1 }, 1600), true);
});

test('bot city growth is silent in human-vs-llm and audible in llm-vs-llm', () => {
  assert.equal(soundForEvent('city.grew', { side: 'bot' }, { mode: 'human-vs-llm' }), null);
  assert.equal(soundForEvent('city.grew', { side: 'human' }, { mode: 'human-vs-llm' }).id, 'city_grow');
  assert.equal(soundForEvent('city.grew', { side: 'bot' }, { mode: 'llm-vs-llm' }).id, 'city_grow');
  assert.equal(soundForEvent('production.unit', { side: 'bot' }, { mode: 'human-vs-llm' }), null);
  assert.equal(soundForEvent('production.building', { side: 'human' }).id, 'building_done');
});

test('outcomeSound for each case', () => {
  assert.equal(outcomeSound({ winner: 'human', mode: 'human-vs-llm' }), 'victory');
  assert.equal(outcomeSound({ winner: 'bot', mode: 'human-vs-llm' }), 'defeat');
  assert.equal(outcomeSound({ winner: null, mode: 'human-vs-llm' }), null);
  assert.equal(outcomeSound({ winner: 'draw' }), null);
  assert.equal(outcomeSound({ winner: 'human', manual: true }), null);
  assert.equal(outcomeSound({ winner: 'bot', mode: 'llm-vs-llm' }), 'victory');
  assert.equal(outcomeSound({ winner: null, mode: 'llm-vs-llm' }), null);
  assert.equal(soundForEvent('match.finished', { winner: 'bot' }).id, 'defeat');
});

test('mute gives gain 0; gains multiply row and bus volume', () => {
  assert.equal(finalGain({ muted: true, music: 1, sfx: 1 }, 'sfx', 1), 0);
  assert.equal(finalGain({ muted: false, music: 0.5, sfx: 0.8, touch: 0.6 }, 'sfx', 0.5), 0.4);
  assert.equal(finalGain({ muted: false, music: 0.5, sfx: 0.8, touch: 0.6 }, 'music', 1), 0.5);
});

test('normalizeAudioSettings clamps and rounds to 0.01', () => {
  assert.deepEqual(normalizeAudioSettings({ muted: 'yes', music: 1.7, sfx: 0.12345 }), { muted: false, music: 1, sfx: 0.12, touch: 0.6 });
  assert.deepEqual(normalizeAudioSettings({ music: -1, sfx: 'loud' }), { muted: false, music: 0, sfx: 0.8, touch: 0.6 });
  assert.deepEqual(normalizeAudioSettings(null), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
});

test('the touches of the page have their own sounds, their own bus and their own volume', () => {
  assert.equal(touchForEvent('touch.press').id, 'taco');
  assert.equal(touchForEvent('touch.press', { machine: true }).id, 'rele');
  assert.equal(touchForEvent('touch.sheet').id, 'papel');
  assert.equal(touchForEvent('touch.route').id, 'gubia');
  assert.equal(touchForEvent('city.founded').id, 'sello');
  assert.equal(touchForEvent('unit.moved'), null);
  assert.ok(Object.keys(TOUCHES).every(id => !ALL_SOUND_IDS.includes(id)));
  // A click of the old kind is silent: the button already sounded as it went down.
  assert.equal(soundForEvent('ui.click'), null);
  assert.equal(finalGain({ muted: false, music: 0.5, sfx: 0.8, touch: 0.25 }, 'touch'), 0.25);
  assert.equal(finalGain({ muted: true, touch: 1 }, 'touch'), 0);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  chooseInitialRenderer,
  loadAudioSettings,
  loadFallbackFlag,
  LEGACY_AUDIO_KEY,
  loadRenderer,
  parseUrlOptions,
  safeStorage,
  saveAudioSettings,
  saveFallbackFlag,
  saveRenderer,
  SETTINGS_KEYS,
  translateLegacyAudio,
} from './settings.js';

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

test('defaults when storage is empty', () => {
  const store = safeStorage(() => fakeStorage());
  assert.equal(loadRenderer(store), null);
  assert.equal(loadFallbackFlag(store), null);
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
});

test('renderer, fallback flag and audio settings round trip', () => {
  const raw = fakeStorage();
  const store = safeStorage(() => raw);
  assert.equal(saveRenderer(store, '3d'), true);
  assert.equal(loadRenderer(store), '3d');
  assert.equal(raw.map.get(SETTINGS_KEYS.renderer), '3d');
  saveFallbackFlag(store, 'slow');
  assert.equal(loadFallbackFlag(store), 'slow');
  saveFallbackFlag(store, null);
  assert.equal(loadFallbackFlag(store), null);
  assert.equal(raw.map.has(SETTINGS_KEYS.fallback), false);
  saveAudioSettings(store, { muted: true, music: 0.333, sfx: 2 });
  assert.deepEqual(loadAudioSettings(store), { muted: true, music: 0.33, sfx: 1, touch: 0.6 });
});

test('throwing storage and a throwing getter give defaults and never throw', () => {
  const throwing = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); },
  };
  for (const getter of [() => throwing, () => { throw new Error('SecurityError'); }, () => null, null]) {
    const store = safeStorage(getter);
    assert.equal(loadRenderer(store), null);
    assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
    assert.equal(saveRenderer(store, '2d'), false);
    assert.equal(saveAudioSettings(store, { muted: true }), false);
    assert.doesNotThrow(() => saveFallbackFlag(store, 'slow'));
    assert.equal(loadFallbackFlag(store), null);
  }
});

test('invalid JSON and invalid renderer values fall back', () => {
  const raw = fakeStorage();
  raw.setItem(SETTINGS_KEYS.audio, '{not json');
  raw.setItem(SETTINGS_KEYS.renderer, 'webgpu');
  raw.setItem(SETTINGS_KEYS.fallback, 'fast');
  const store = safeStorage(() => raw);
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
  assert.equal(loadRenderer(store), null);
  assert.equal(loadFallbackFlag(store), null);
  assert.equal(saveRenderer(store, 'vr'), false);
});

test('M10: the prototype sound preference is read when hvb-audio-v1 is missing', () => {
  assert.equal(LEGACY_AUDIO_KEY, 'civ-lite-audio-settings-v1');
  const raw = fakeStorage();
  raw.setItem(LEGACY_AUDIO_KEY, JSON.stringify({ muted: true, musicEnabled: true, masterVolume: 0.5, musicVolume: 0.6, sfxVolume: 0.8 }));
  const store = safeStorage(() => raw);
  assert.deepEqual(loadAudioSettings(store), { muted: true, music: 0.3, sfx: 0.4, touch: 0.6 });
  // Read only: the old key is neither removed nor rewritten.
  assert.equal(raw.map.size, 1);
  // The first save writes the new key, which wins from then on.
  saveAudioSettings(store, { ...loadAudioSettings(store), muted: false });
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.3, sfx: 0.4, touch: 0.6 });
  assert.ok(raw.map.has(LEGACY_AUDIO_KEY));
  // A present but broken new key does not fall back to the old one.
  raw.setItem(SETTINGS_KEYS.audio, '{not json');
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
});

test('M10: translating the prototype sound settings', () => {
  assert.deepEqual(translateLegacyAudio({ musicEnabled: false, masterVolume: 1, musicVolume: 0.9, sfxVolume: 0.25 }), { muted: false, music: 0, sfx: 0.25, touch: 0.6 });
  assert.deepEqual(translateLegacyAudio({ muted: true }), { muted: true, music: 0.5, sfx: 0.8, touch: 0.6 });
  assert.deepEqual(translateLegacyAudio({ masterVolume: 7, musicVolume: -1, sfxVolume: 'loud' }), { muted: false, music: 0, sfx: 0.8, touch: 0.6 });
  for (const bad of [null, 'x', 3]) assert.deepEqual(translateLegacyAudio(bad), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
  const raw = fakeStorage();
  raw.setItem(LEGACY_AUDIO_KEY, '{broken');
  assert.deepEqual(loadAudioSettings(safeStorage(() => raw)), { muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });
});

test('chooseInitialRenderer priority order', () => {
  const gl = { ok: true, caveat: false };
  const soft = { ok: true, caveat: true };
  const none = { ok: false, caveat: false };
  assert.equal(chooseInitialRenderer({ urlView: '3d', stored: '3d', webgl: none }), '2d');
  assert.equal(chooseInitialRenderer({ urlView: '3d', fallbackFlag: 'slow', webgl: soft }), '3d');
  assert.equal(chooseInitialRenderer({ urlView: '2d', stored: '3d', webgl: gl }), '2d');
  assert.equal(chooseInitialRenderer({ fallbackFlag: 'slow', stored: '3d', webgl: gl }), '2d');
  assert.equal(chooseInitialRenderer({ stored: '3d', webgl: soft }), '3d');
  assert.equal(chooseInitialRenderer({ stored: '2d', webgl: gl }), '2d');
  assert.equal(chooseInitialRenderer({ webgl: soft }), '2d');
  assert.equal(chooseInitialRenderer({ webgl: gl }), '3d');
  assert.equal(chooseInitialRenderer(), '2d');
});

test('parseUrlOptions reads view, quality and perf flags', () => {
  assert.deepEqual(parseUrlOptions('?view=3d&quality=low&perf=off'), { view: '3d', quality: 'low', perf: 'off' });
  assert.deepEqual(parseUrlOptions('?view=4d&quality=ultra'), { view: null, quality: null, perf: 'on' });
  assert.deepEqual(parseUrlOptions(''), { view: null, quality: null, perf: 'on' });
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  chooseInitialRenderer,
  loadAudioSettings,
  loadFallbackFlag,
  loadRenderer,
  parseUrlOptions,
  safeStorage,
  saveAudioSettings,
  saveFallbackFlag,
  saveRenderer,
  SETTINGS_KEYS,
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
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8 });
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
  assert.deepEqual(loadAudioSettings(store), { muted: true, music: 0.33, sfx: 1 });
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
    assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8 });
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
  assert.deepEqual(loadAudioSettings(store), { muted: false, music: 0.5, sfx: 0.8 });
  assert.equal(loadRenderer(store), null);
  assert.equal(loadFallbackFlag(store), null);
  assert.equal(saveRenderer(store, 'vr'), false);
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

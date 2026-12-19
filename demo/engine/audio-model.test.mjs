import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  AUDIO_EVENTS,
  AUDIO_STORAGE_KEY,
  LEGACY_AUDIO_STORAGE_KEY,
  MUSIC_THEMES,
  createAudioSettings,
  createAudioSystem,
  describeSoundCue,
  normalizeAudioSettings,
  parseAudioSettings,
  serializeAudioSettings,
} from './audio-model.js';

test('creates safe persisted audio defaults', () => {
  const settings = createAudioSettings();

  assert.equal(settings.muted, false);
  assert.equal(settings.musicEnabled, true);
  assert.equal(settings.masterVolume, 0.75);
  assert.equal(settings.musicVolume, 0.55);
  assert.equal(settings.sfxVolume, 0.8);
});

test('normalizes stored settings before applying them', () => {
  const settings = normalizeAudioSettings({
    muted: 'yes',
    musicEnabled: false,
    masterVolume: 4,
    musicVolume: -2,
    sfxVolume: 0.333,
  });

  assert.equal(settings.muted, true);
  assert.equal(settings.musicEnabled, false);
  assert.equal(settings.masterVolume, 1);
  assert.equal(settings.musicVolume, 0);
  assert.equal(settings.sfxVolume, 0.33);
});

test('round trips settings through localStorage strings', () => {
  const source = normalizeAudioSettings({
    muted: true,
    masterVolume: 0.6,
    musicVolume: 0.25,
    sfxVolume: 0.5,
  });

  const stored = serializeAudioSettings(source);
  assert.deepEqual(parseAudioSettings(stored), source);
  assert.deepEqual(parseAudioSettings('{bad json'), createAudioSettings());
});

test('maps gameplay events to distinct sound cues', () => {
  assert.deepEqual(Object.keys(AUDIO_EVENTS).sort(), [
    'attack',
    'build',
    'click',
    'defeat',
    'endTurn',
    'move',
    'select',
    'victory',
  ]);

  assert.equal(describeSoundCue('move').waveform, 'triangle');
  assert.equal(describeSoundCue('attack').waveform, 'sawtooth');
  assert.ok(describeSoundCue('victory').notes.length > describeSoundCue('click').notes.length);
});

test('defines separate menu and gameplay music themes', () => {
  assert.equal(MUSIC_THEMES.menu.loop, true);
  assert.equal(MUSIC_THEMES.game.loop, true);
  assert.notDeepEqual(MUSIC_THEMES.menu.progression, MUSIC_THEMES.game.progression);
});

// M10: retargeted from the retired legacy page to the game page, whose Sound
// group (soundGroup) holds the mute button, the music and effects sliders,
// and the quick mute in the top bar.
test('renders audio controls in the game menu', async () => {
  const html = await readFile(new URL('../human-vs-bots/index.html', import.meta.url), 'utf8');

  for (const id of [
    'soundGroup',
    'btnMute',
    'btnQuickMute',
    'musicVolume',
    'sfxVolume',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});

function memoryStorage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  };
}

test('M10: audio settings use the new key and fall back to the legacy key', () => {
  assert.equal(AUDIO_STORAGE_KEY, 'hvb-audio-settings-v1');
  const legacy = serializeAudioSettings(normalizeAudioSettings({ muted: true, sfxVolume: 0.3 }));
  const storage = memoryStorage({ [LEGACY_AUDIO_STORAGE_KEY]: legacy });
  const system = createAudioSystem({ storage, AudioContextCtor: null });
  assert.equal(system.getSettings().muted, true);
  assert.equal(system.getSettings().sfxVolume, 0.3);
  system.updateSettings({ musicVolume: 0.2 });
  const saved = parseAudioSettings(storage.data.get(AUDIO_STORAGE_KEY));
  assert.equal(saved.muted, true);
  assert.equal(saved.musicVolume, 0.2);
  // The new key wins once it exists.
  const both = memoryStorage({
    [AUDIO_STORAGE_KEY]: serializeAudioSettings(normalizeAudioSettings({ muted: false })),
    [LEGACY_AUDIO_STORAGE_KEY]: legacy,
  });
  assert.equal(createAudioSystem({ storage: both, AudioContextCtor: null }).getSettings().muted, false);
});

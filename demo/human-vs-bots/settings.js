// Persistent player settings. Pure: storage is injected, and every access
// (the storage getter itself, getItem, setItem, removeItem, JSON parsing)
// sits inside try/catch, so a blocked or broken localStorage only means
// defaults and no-op writes.

import { DEFAULT_AUDIO_SETTINGS, normalizeAudioSettings } from './audio-events.js';

export const SETTINGS_KEYS = Object.freeze({
  renderer: 'hvb-renderer-v1',
  fallback: 'hvb-renderer-fallback-v1',
  audio: 'hvb-audio-v1',
  motion: 'hvb-motion-v1',
  language: 'hvb-language-v1',
  quality: 'hvb-quality-v1',
  person: 'hvb-person-v1',
  minimap: 'hvb-minimap-v1',
});

// The retired prototype saved its sound settings here as
// { muted, musicEnabled, masterVolume, musicVolume, sfxVolume }. It is read
// (never written or removed) only while hvb-audio-v1 does not exist yet.
export const LEGACY_AUDIO_KEY = 'civ-lite-audio-settings-v1';

const RENDERERS = ['2d', '3d'];

// getStorage: () => Storage-like object ({ getItem, setItem, removeItem }).
export function safeStorage(getStorage) {
  function storage() {
    try {
      const s = typeof getStorage === 'function' ? getStorage() : null;
      return s && typeof s.getItem === 'function' ? s : null;
    } catch {
      return null;
    }
  }
  return {
    get(key) {
      const s = storage();
      if (!s) return null;
      try {
        const value = s.getItem(key);
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      const s = storage();
      if (!s) return false;
      try {
        s.setItem(key, String(value));
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      const s = storage();
      if (!s) return false;
      try {
        if (typeof s.removeItem === 'function') s.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function normalizeRenderer(value) {
  return RENDERERS.includes(value) ? value : null;
}

export function loadRenderer(store) {
  return normalizeRenderer(store.get(SETTINGS_KEYS.renderer));
}

export function saveRenderer(store, mode) {
  const value = normalizeRenderer(mode);
  if (!value) return false;
  return store.set(SETTINGS_KEYS.renderer, value);
}

export function loadFallbackFlag(store) {
  return store.get(SETTINGS_KEYS.fallback) === 'slow' ? 'slow' : null;
}

export function saveFallbackFlag(store, flag) {
  if (flag === 'slow') return store.set(SETTINGS_KEYS.fallback, 'slow');
  return store.remove(SETTINGS_KEYS.fallback);
}

export function loadAudioSettings(store) {
  const raw = store.get(SETTINGS_KEYS.audio);
  if (!raw) return loadLegacyAudioSettings(store);
  try {
    return normalizeAudioSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

// The prototype's master volume scaled both buses and musicEnabled: false
// silenced the music; the game has no master, so it is folded into each bus.
export function translateLegacyAudio(old) {
  if (!old || typeof old !== 'object') return { ...DEFAULT_AUDIO_SETTINGS };
  const vol = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
  const master = vol(old.masterVolume, 1);
  return normalizeAudioSettings({
    muted: old.muted === true,
    music: old.musicEnabled === false ? 0 : master * vol(old.musicVolume, DEFAULT_AUDIO_SETTINGS.music),
    sfx: master * vol(old.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfx),
  });
}

function loadLegacyAudioSettings(store) {
  const raw = store.get(LEGACY_AUDIO_KEY);
  if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    return translateLegacyAudio(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(store, settings) {
  return store.set(SETTINGS_KEYS.audio, JSON.stringify(normalizeAudioSettings(settings)));
}

// URL flags for testing; never persisted.
export function parseUrlOptions(search = '') {
  let params;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams('');
  }
  const view = normalizeRenderer(params.get('view'));
  const quality = ['low', 'high'].includes(params.get('quality')) ? params.get('quality') : null;
  const perf = params.get('perf') === 'off' ? 'off' : 'on';
  return { view, quality, perf };
}

// ?motion=full|fast|off (see motion.js), or null.
export function motionFromUrl(search = '') {
  let value = null;
  try {
    value = new URLSearchParams(search).get('motion');
  } catch {
    value = null;
  }
  return ['full', 'fast', 'off'].includes(value) ? value : null;
}

// Starting renderer, in priority order: no WebGL 2 -> 2d; URL ?view ->
// that; stored 'slow' fallback flag -> 2d; stored choice -> that;
// software-only WebGL (major performance caveat) -> 2d; else 3d.
export function chooseInitialRenderer({ urlView = null, stored = null, fallbackFlag = null, webgl = { ok: false, caveat: false } } = {}) {
  if (!webgl?.ok) return '2d';
  const fromUrl = normalizeRenderer(urlView);
  if (fromUrl) return fromUrl;
  if (fallbackFlag === 'slow') return '2d';
  const fromStore = normalizeRenderer(stored);
  if (fromStore) return fromStore;
  if (webgl.caveat) return '2d';
  return '3d';
}

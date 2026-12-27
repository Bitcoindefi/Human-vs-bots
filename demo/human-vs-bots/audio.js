// Browser audio adapter. Nothing is created or fetched before unlock(),
// which the host calls inside the first user gesture. Music and the ambient
// loop stream through media elements routed into Web Audio gain nodes (iOS
// ignores HTMLMediaElement.volume); one-shot sounds are decoded buffers, and
// the touches of the page are worked out here (toques.js), with no files.
// Every failure is one console.warn and silence, never an exception.

import {
  AMBIENT_ID,
  AMBIENT_RELATIVE_VOLUME,
  createSoundGate,
  DEFAULT_AUDIO_SETTINGS,
  MUSIC_ID,
  normalizeAudioSettings,
  SFX,
  soundForEvent,
  touchForEvent,
} from './audio-events.js';
import { samplesOf, TOUCH_IDS } from './toques.js';

const MAX_VOICES = 6;
const DUCK_LEVEL = 0.3;
const DUCK_MS = 4000;
const LOG_LIMIT = 200;

export function createAudioEngine({ baseUrl = '../assets/audio/', settings = DEFAULT_AUDIO_SETTINGS, now = () => performance.now() } = {}) {
  let current = normalizeAudioSettings(settings);
  let ctx = null;
  let master = null;
  let musicBus = null;
  let sfxBus = null;
  let touchBus = null;
  let duckGain = null;
  let ambientGain = null;
  let musicEl = null;
  let ambientEl = null;
  let unlocked = false;
  let ambientWanted = false;
  let hidden = false;
  let duckTimer = null;
  const buffers = new Map();
  const voices = [];
  const warned = new Set();
  const gate = createSoundGate();
  const touchGate = createSoundGate({ cap: 6 });
  const log = [];

  function warnOnce(key, ...args) {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(...args);
  }

  function setGain(node, value) {
    if (!node || !ctx) return;
    try {
      node.gain.setTargetAtTime(value, ctx.currentTime, 0.03);
    } catch {
      node.gain.value = value;
    }
  }

  function applySettings() {
    setGain(master, current.muted ? 0 : 1);
    setGain(musicBus, current.music);
    setGain(sfxBus, current.sfx);
    setGain(touchBus, current.touch);
  }

  function mediaLoop(id, destination) {
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.src = `${baseUrl}${id}.mp3`;
    el.addEventListener('error', () => warnOnce(`media-${id}`, `Audio ${id} failed to load; it stays silent.`));
    try {
      const source = ctx.createMediaElementSource(el);
      source.connect(destination);
    } catch (error) {
      warnOnce(`route-${id}`, `Audio ${id} could not be routed.`, error?.message || error);
      el.volume = 0;
    }
    return el;
  }

  function playMedia(el, id) {
    if (!el || hidden) return;
    try {
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(error => warnOnce(`play-${id}`, `Audio ${id} did not start.`, error?.message || error));
    } catch (error) {
      warnOnce(`play-${id}`, `Audio ${id} did not start.`, error?.message || error);
    }
  }

  async function loadBuffer(id) {
    try {
      const res = await fetch(`${baseUrl}${id}.mp3`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.arrayBuffer();
      const buffer = await new Promise((resolve, reject) => {
        const p = ctx.decodeAudioData(data, resolve, reject);
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      });
      buffers.set(id, buffer);
    } catch (error) {
      warnOnce(`sfx-${id}`, `Sound ${id} could not be loaded; it stays silent.`, error?.message || error);
    }
  }

  function loadAllSfx() {
    const queue = Object.keys(SFX);
    const worker = async () => {
      while (queue.length) await loadBuffer(queue.shift());
    };
    for (let i = 0; i < 4; i++) worker();
  }

  // Before the first press is over: they are short, and it takes a moment.
  function makeTouches() {
    for (const id of TOUCH_IDS) {
      try {
        const samples = samplesOf(id, ctx.sampleRate);
        const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.getChannelData(0).set(samples);
        buffers.set(id, buffer);
      } catch (error) {
        warnOnce(`touch-${id}`, `Sound ${id} could not be made; it stays silent.`, error?.message || error);
      }
    }
  }

  function playTouch(request) {
    const buffer = buffers.get(request.id);
    if (!buffer) return false;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(touchBus);
    source.start();
    return true;
  }

  function onVisibility() {
    hidden = document.visibilityState === 'hidden';
    if (!ctx) return;
    if (hidden) {
      ctx.suspend?.().catch?.(() => {});
      musicEl?.pause();
      ambientEl?.pause();
    } else {
      ctx.resume?.().catch?.(() => {});
      playMedia(musicEl, MUSIC_ID);
      if (ambientWanted) playMedia(ambientEl, AMBIENT_ID);
    }
  }

  // A one-sample silent buffer started inside a gesture is what finally
  // wakes the context on some phones (older iOS Safari in particular).
  function kickSilent() {
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch { /* nothing to wake */ }
  }

  // Must run inside a user gesture (pointerdown, keydown or touchend). The
  // host keeps calling it on every gesture until needsGesture is false.
  function unlock() {
    if (unlocked) {
      if (ctx && ctx.state !== 'running' && !hidden) {
        ctx.resume().catch(() => {});
        kickSilent();
        if (musicEl?.paused) playMedia(musicEl, MUSIC_ID);
        if (ambientWanted && ambientEl?.paused) playMedia(ambientEl, AMBIENT_ID);
      }
      return;
    }
    unlocked = true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) {
      warnOnce('no-webaudio', 'Web Audio is not available; the game stays silent.');
      return;
    }
    try {
      ctx = new AC();
    } catch (error) {
      warnOnce('ctx', 'Audio could not start; the game stays silent.', error?.message || error);
      ctx = null;
      return;
    }
    master = ctx.createGain();
    musicBus = ctx.createGain();
    duckGain = ctx.createGain();
    sfxBus = ctx.createGain();
    touchBus = ctx.createGain();
    ambientGain = ctx.createGain();
    ambientGain.gain.value = AMBIENT_RELATIVE_VOLUME;
    musicBus.connect(duckGain);
    duckGain.connect(master);
    sfxBus.connect(master);
    touchBus.connect(master);
    ambientGain.connect(musicBus);
    master.connect(ctx.destination);
    master.gain.value = current.muted ? 0 : 1;
    musicBus.gain.value = current.music;
    sfxBus.gain.value = current.sfx;
    touchBus.gain.value = current.touch;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    kickSilent();
    document.addEventListener('visibilitychange', onVisibility);
    hidden = document.visibilityState === 'hidden';
    musicEl = mediaLoop(MUSIC_ID, musicBus);
    playMedia(musicEl, MUSIC_ID);
    if (ambientWanted) startAmbient();
    makeTouches();
    loadAllSfx();
  }

  function startAmbient() {
    ambientWanted = true;
    if (!ctx) return;
    if (!ambientEl) ambientEl = mediaLoop(AMBIENT_ID, ambientGain);
    playMedia(ambientEl, AMBIENT_ID);
  }

  function stopAmbient() {
    ambientWanted = false;
    if (ambientEl) {
      ambientEl.pause();
      try { ambientEl.currentTime = 0; } catch { /* not seekable yet */ }
    }
  }

  function duckMusic() {
    if (!ctx || !duckGain) return;
    setGain(duckGain, DUCK_LEVEL);
    clearTimeout(duckTimer);
    duckTimer = setTimeout(() => setGain(duckGain, 1), DUCK_MS);
  }

  function startVoice(request) {
    const buffer = buffers.get(request.id);
    if (!ctx || !buffer) return false;
    // Voice limit: drop the new sound unless it outranks the oldest voice.
    while (voices.length && voices[0].ended) voices.shift();
    if (voices.length >= MAX_VOICES) {
      if (request.priority <= voices[0].priority) return false;
      const oldest = voices.shift();
      try { oldest.source.stop(); } catch { /* already stopped */ }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = request.volume;
    source.connect(gain);
    gain.connect(sfxBus);
    const voice = { source, priority: request.priority, ended: false };
    source.onended = () => {
      voice.ended = true;
      const i = voices.indexOf(voice);
      if (i >= 0) voices.splice(i, 1);
      try { gain.disconnect(); } catch { /* gone */ }
    };
    voices.push(voice);
    source.start();
    return true;
  }

  function note(id, at, played) {
    log.push({ id, at, played });
    if (log.length > LOG_LIMIT) log.shift();
  }

  // context: { mode, aiPhase }
  function handleEvent(type, payload = {}, context = {}) {
    if (type === 'match.started') startAmbient();
    if (type === 'match.finished' || type === 'match.reset') stopAmbient();
    if (!unlocked || !ctx) return;
    const at = now();
    const touch = touchForEvent(type, payload);
    if (touch && !current.muted && current.touch > 0 && touchGate.allow(touch, at)) note(touch.id, at, playTouch(touch));
    const request = soundForEvent(type, payload, context);
    if (!request) return;
    if (!gate.allow(request, at)) return;
    note(request.id, at, startVoice(request));
    if (request.id === 'victory' || request.id === 'defeat') duckMusic();
  }

  return {
    unlock,
    handleEvent,
    startAmbient,
    stopAmbient,
    setSettings(next) {
      current = normalizeAudioSettings(next);
      applySettings();
      return current;
    },
    get settings() { return { ...current }; },
    get unlocked() { return unlocked; },
    get hasContext() { return !!ctx; },
    // True while another user gesture could still help: never unlocked, or
    // the context exists but the browser has not let it run yet.
    get needsGesture() { return !unlocked || (!!ctx && ctx.state !== 'running'); },
    getLog: () => log.map(entry => ({ ...entry })),
    loadedCount: () => buffers.size,
  };
}

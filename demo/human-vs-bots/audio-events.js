// Game event -> sound mapping, throttling and audio settings. Pure: no DOM,
// no Web Audio, no clock (callers pass `now` in ms).

export const DEFAULT_AUDIO_SETTINGS = Object.freeze({ muted: false, music: 0.5, sfx: 0.8, touch: 0.6 });

export const MUSIC_ID = 'theme_main';
export const AMBIENT_ID = 'ambient_grassland';
export const AMBIENT_RELATIVE_VOLUME = 0.6;

// Priority for the global cap (higher wins).
export const PRIORITY = Object.freeze({ other: 1, founded: 2, attack: 3, destroyed: 4, captured: 5, outcome: 6 });

// Every one-shot sound with its row volume, per-sound throttle and priority.
export const SFX = Object.freeze({
  ui_click: { volume: 0.45, throttleMs: 80, priority: PRIORITY.other },
  end_turn: { volume: 0.8, throttleMs: 1000, priority: PRIORITY.other },
  bot_turn: { volume: 0.6, throttleMs: 1500, priority: PRIORITY.other },
  unit_select: { volume: 0.6, throttleMs: 120, priority: PRIORITY.other },
  move_human: { volume: 0.55, throttleMs: 250, aiThrottleMs: 400, priority: PRIORITY.other },
  move_bot: { volume: 0.5, throttleMs: 250, aiThrottleMs: 400, priority: PRIORITY.other },
  attack_human: { volume: 0.8, throttleMs: 200, priority: PRIORITY.attack },
  attack_bot: { volume: 0.8, throttleMs: 200, priority: PRIORITY.attack },
  destroyed_human: { volume: 0.85, throttleMs: 300, priority: PRIORITY.destroyed },
  destroyed_bot: { volume: 0.85, throttleMs: 300, priority: PRIORITY.destroyed },
  city_founded: { volume: 0.8, throttleMs: 1500, priority: PRIORITY.founded },
  city_grow: { volume: 0.5, throttleMs: 1200, priority: PRIORITY.other },
  production_done: { volume: 0.6, throttleMs: 1200, priority: PRIORITY.other },
  building_done: { volume: 0.6, throttleMs: 1200, priority: PRIORITY.other },
  city_captured: { volume: 0.9, throttleMs: 1500, priority: PRIORITY.captured },
  research_done: { volume: 0.7, throttleMs: 1500, priority: PRIORITY.other },
  victory: { volume: 1.0, throttleMs: 0, priority: PRIORITY.outcome },
  defeat: { volume: 1.0, throttleMs: 0, priority: PRIORITY.outcome },
});

// The small sounds of the page itself (toques.js), on a bus of their own with
// its own volume. A press answers at once: its throttle is short.
export const TOUCHES = Object.freeze({
  taco: { volume: 1, throttleMs: 45 },
  papel: { volume: 1, throttleMs: 160 },
  gubia: { volume: 1, throttleMs: 260 },
  sello: { volume: 1, throttleMs: 500 },
  rele: { volume: 1, throttleMs: 60 },
});

/**
 * The touch that goes with something that happened, or null.
 * 'touch.press' { machine }: a button goes down, of wood or of the machine;
 * 'touch.sheet' { machine }: a card or a sheet comes in; 'touch.route': a route
 * is drawn. The stamp falls with a city that changes hands or begins, on top of
 * its own sound.
 */
export function touchForEvent(type, payload = {}) {
  const id = {
    'touch.press': payload.machine ? 'rele' : 'taco',
    'touch.sheet': payload.machine ? 'rele' : 'papel',
    'touch.route': 'gubia',
    'city.founded': 'sello',
    'city.captured': 'sello',
    'turn.botStarted': 'rele',
    // Something of the player's stays on the land, or was settled there.
    'mark.planted': 'sello',
    'place.visited': payload.side === 'human' ? 'sello' : null,
    'place.sighted': 'papel',
  }[type];
  return id ? { id, bus: 'touch', priority: PRIORITY.other, ...TOUCHES[id] } : null;
}

export const ALL_SOUND_IDS = Object.freeze([...Object.keys(SFX), AMBIENT_ID, MUSIC_ID]);

function sided(prefix, side) {
  return `${prefix}_${side === 'bot' ? 'bot' : 'human'}`;
}

// The human player's own side in human-vs-llm; null in spectator mode.
function ownSide(mode) {
  return mode === 'llm-vs-llm' ? null : 'human';
}

// Economy sounds (growth, production) only for the player's side in
// human-vs-llm; both sides in llm-vs-llm.
function economyAudible(side, mode) {
  const own = ownSide(mode);
  return own === null || side === own;
}

export function outcomeSound({ winner = null, mode = 'human-vs-llm', manual = false } = {}) {
  if (manual || !winner || winner === 'draw') return null;
  if (mode === 'llm-vs-llm') return 'victory';
  return winner === 'human' ? 'victory' : 'defeat';
}

// One game event to a sound request, or null when nothing should play.
// context: { mode, aiPhase }
export function soundForEvent(type, payload = {}, context = {}) {
  const mode = context.mode || 'human-vs-llm';
  const side = payload.side;
  let id = null;
  switch (type) {
    // Every button answers with its own touch now (touchForEvent).
    case 'ui.click': break;
    case 'turn.ended': id = 'end_turn'; break;
    case 'turn.botStarted': id = 'bot_turn'; break;
    case 'unit.selected': id = 'unit_select'; break;
    case 'unit.moved': id = sided('move', side); break;
    case 'unit.attacked': id = sided('attack', side); break;
    case 'unit.destroyed': id = sided('destroyed', side); break;
    case 'city.founded': id = 'city_founded'; break;
    case 'city.grew': id = economyAudible(side, mode) ? 'city_grow' : null; break;
    case 'production.unit': id = economyAudible(side, mode) ? 'production_done' : null; break;
    case 'work.done':
    case 'production.building': id = economyAudible(side, mode) ? 'building_done' : null; break;
    case 'city.captured':
    case 'city.razed': id = 'city_captured'; break;
    case 'favour.done':
    case 'goal.done': id = 'research_done'; break;
    case 'research.done': id = economyAudible(side, mode) ? 'research_done' : null; break;
    case 'match.finished': id = outcomeSound({ winner: payload.winner, mode, manual: payload.manual }); break;
    default: id = null;
  }
  if (!id) return null;
  const row = SFX[id];
  const throttleMs = context.aiPhase && row.aiThrottleMs ? row.aiThrottleMs : row.throttleMs;
  return { id, bus: 'sfx', volume: row.volume, throttleMs, priority: row.priority };
}

// Per-sound throttle plus a global cap of `cap` starts per `windowMs`. When
// the cap is full a sound only plays if it outranks the lowest-priority
// sound in the window, which it then replaces.
export function createSoundGate({ cap = 4, windowMs = 500 } = {}) {
  const lastById = new Map();
  let recent = [];
  return {
    allow(request, now) {
      if (!request) return false;
      const last = lastById.get(request.id);
      if (last !== undefined && request.throttleMs > 0 && now - last < request.throttleMs) return false;
      recent = recent.filter(entry => now - entry.at < windowMs);
      if (recent.length >= cap) {
        let lowest = 0;
        for (let i = 1; i < recent.length; i++) if (recent[i].priority < recent[lowest].priority) lowest = i;
        if (request.priority <= recent[lowest].priority) return false;
        recent.splice(lowest, 1);
      }
      recent.push({ id: request.id, at: now, priority: request.priority });
      lastById.set(request.id, now);
      return true;
    },
    reset() {
      lastById.clear();
      recent = [];
    },
  };
}

function clamp01(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

export function normalizeAudioSettings(input) {
  const s = input && typeof input === 'object' ? input : {};
  return {
    muted: s.muted === true,
    music: clamp01(s.music, DEFAULT_AUDIO_SETTINGS.music),
    sfx: clamp01(s.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
    touch: clamp01(s.touch, DEFAULT_AUDIO_SETTINGS.touch),
  };
}

// Final gain = row volume * bus volume * (muted ? 0 : 1).
export function finalGain(settings, bus, rowVolume = 1) {
  const s = normalizeAudioSettings(settings);
  if (s.muted) return 0;
  const busVolume = { music: s.music, touch: s.touch }[bus] ?? s.sfx;
  return rowVolume * busVolume;
}

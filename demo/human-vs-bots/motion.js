// How the board moves: the path a unit walks, tween timing and easing, the
// pacing of an animated bot turn, and the motion setting. Pure: no DOM, no
// Three.js, no clock (callers pass elapsed milliseconds). Nothing here
// changes game state; the rules engine has already applied every action
// before it is animated.

import { HEX_DIRS, key } from './hex.js';
import { stepCost } from './rules.js';

// ---- Motion setting ----------------------------------------------------------
// full: units walk hex by hex, bot turns play out move by move with the camera
//       following, and the board breathes (water, smoke, clouds, idle bob).
// fast: quick tweens, no waiting between bot actions, ambient motion kept.
// off:  no tweens and no ambient motion (prefers-reduced-motion, automation).

export const MOTION_MODES = Object.freeze(['full', 'fast', 'off']);

export function normalizeMotion(value) {
  return MOTION_MODES.includes(value) ? value : null;
}

// Priority: URL ?motion=, then the stored choice, then 'off' when the player
// asked the system for reduced motion or the page is driven by automation
// (navigator.webdriver), else 'full'.
export function resolveMotion({ url = null, stored = null, reducedMotion = false, automated = false } = {}) {
  const fromUrl = normalizeMotion(url);
  if (fromUrl) return fromUrl;
  const fromStore = normalizeMotion(stored);
  if (fromStore) return fromStore;
  if (reducedMotion || automated) return 'off';
  return 'full';
}

// The Fast toggle: full <-> fast; from off it turns animation back on.
export function toggleFast(mode) {
  return mode === 'full' ? 'fast' : 'full';
}

export function animates(mode) {
  return mode === 'full' || mode === 'fast';
}

// ---- Paths -------------------------------------------------------------------

// The cheapest hex-by-hex path for `unit` from where it stands to `to`, over
// `state` (the side's fogView, the same view its movement ring used). Same
// costs as rules.reachable: water closed, other units block. Returns the hexes
// from start to `to` inclusive; when no path exists (or `to` is the start), a
// straight [start, to].
export function pathBetween(state, unit, to) {
  const start = { q: unit.q, r: unit.r };
  const goal = key(to.q, to.r);
  if (goal === key(start.q, start.r)) return [start];
  const blocked = new Set();
  for (const list of [state.humans || [], state.bots || []]) {
    for (const other of list) if (other.alive && other.id !== unit.id) blocked.add(key(other.q, other.r));
  }
  const best = new Map([[key(start.q, start.r), 0]]);
  const parent = new Map();
  const frontier = [{ q: start.q, r: start.r, cost: 0 }];
  while (frontier.length) {
    let pick = 0;
    for (let i = 1; i < frontier.length; i++) if (frontier[i].cost < frontier[pick].cost) pick = i;
    const cur = frontier.splice(pick, 1)[0];
    const curKey = key(cur.q, cur.r);
    if (curKey === goal) break;
    if (cur.cost > best.get(curKey)) continue;
    const here = state.mapByKey?.[curKey];
    for (const [dq, dr] of HEX_DIRS) {
      const q = cur.q + dq;
      const r = cur.r + dr;
      const k = key(q, r);
      const cell = state.mapByKey?.[k];
      if (!cell) continue;
      const step = stepCost(here, cell);
      if (!Number.isFinite(step)) continue;
      if (blocked.has(k) && k !== goal) continue;
      const cost = cur.cost + step;
      if (best.has(k) && best.get(k) <= cost) continue;
      best.set(k, cost);
      parent.set(k, curKey);
      frontier.push({ q, r, cost });
    }
  }
  if (!parent.has(goal)) return [start, { q: to.q, r: to.r }];
  const out = [];
  for (let k = goal; k; k = parent.get(k)) {
    const [q, r] = k.split(',').map(Number);
    out.push({ q, r });
    if (k === key(start.q, start.r)) break;
  }
  out.reverse();
  if (key(out[0].q, out[0].r) !== key(start.q, start.r)) out.unshift(start);
  return out;
}

// ---- Easing ------------------------------------------------------------------

export function clamp01(t) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

export function easeInOutCubic(t) {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
}

export function easeOutCubic(t) {
  const x = clamp01(t);
  return 1 - (1 - x) ** 3;
}

export function easeOutBack(t, s = 1.6) {
  const x = clamp01(t) - 1;
  return 1 + x * x * ((s + 1) * x + s);
}

// ---- Timings -----------------------------------------------------------------

export const TIMING = Object.freeze({
  full: Object.freeze({ step: 260, lunge: 440, hit: 380, die: 760, pulse: 900, puff: 520, build: 900 }),
  fast: Object.freeze({ step: 110, lunge: 220, hit: 220, die: 360, pulse: 500, puff: 320, build: 420 }),
  off: Object.freeze({ step: 0, lunge: 0, hit: 0, die: 0, pulse: 0, puff: 0, build: 0 }),
});

export function timingFor(mode) {
  return TIMING[mode] || TIMING.off;
}

export const HOP_HEIGHT = 0.07;

// Total time to walk a path (hexes including the start).
export function walkDuration(path, mode) {
  const steps = Math.max(0, (path?.length || 1) - 1);
  return steps * timingFor(mode).step;
}

// Where a walking unit is `elapsed` ms after it set off: the segment index i
// (from path[i] to path[i + 1]), the fraction f along it, the hop height and
// whether the walk is done. The whole walk eases in and out once, so a
// two-hex move accelerates, glides and settles instead of stopping per hex.
export function sampleWalk(path, mode, elapsed) {
  const steps = Math.max(0, (path?.length || 1) - 1);
  const duration = walkDuration(path, mode);
  if (!steps || duration <= 0 || elapsed >= duration) {
    return { i: Math.max(0, steps - 1), f: 1, hop: 0, done: true, progress: 1 };
  }
  const p = easeInOutCubic(Math.max(0, elapsed) / duration);
  const s = p * steps;
  const i = Math.min(steps - 1, Math.floor(s));
  const f = s - i;
  return { i, f, hop: Math.sin(Math.PI * f) * HOP_HEIGHT, done: false, progress: p };
}

// An attack lunge: how far toward the target (fraction of the hex distance)
// the attacker is `elapsed` ms in. Quick out, held a beat, eased back.
export const LUNGE_REACH = 0.38;

export function lungeOffset(mode, elapsed) {
  const total = timingFor(mode).lunge;
  if (total <= 0 || elapsed <= 0 || elapsed >= total) return 0;
  const t = elapsed / total;
  if (t < 0.35) return LUNGE_REACH * easeOutCubic(t / 0.35);
  if (t < 0.5) return LUNGE_REACH;
  return LUNGE_REACH * (1 - easeInOutCubic((t - 0.5) / 0.5));
}

// When the blow lands during a lunge (ms after it starts).
export function lungeImpactAt(mode) {
  return Math.round(timingFor(mode).lunge * 0.35);
}

// A hit target shakes sideways, decaying (hex units).
export function hitShake(mode, elapsed) {
  const total = timingFor(mode).hit;
  if (total <= 0 || elapsed <= 0 || elapsed >= total) return 0;
  const t = elapsed / total;
  return Math.sin(t * Math.PI * 7) * 0.06 * (1 - t);
}

// A destroyed unit tips, sinks and shrinks away.
export function deathPose(mode, elapsed) {
  const total = timingFor(mode).die;
  if (total <= 0 || elapsed >= total) return { sink: 0.6, scale: 0, tilt: 1.2, done: true };
  const t = clamp01(elapsed / total);
  return { sink: 0.6 * easeInOutCubic(t), scale: 1 - easeInOutCubic(Math.max(0, (t - 0.25) / 0.75)), tilt: 1.2 * easeOutCubic(t), done: false };
}

// An expanding ring (city captured or founded, Beacon lit): scale and opacity.
export function pulseRing(mode, elapsed) {
  const total = timingFor(mode).pulse;
  if (total <= 0 || elapsed >= total) return { scale: 1.8, opacity: 0, done: true };
  const t = clamp01(elapsed / total);
  return { scale: 0.6 + 1.2 * easeOutCubic(t), opacity: 0.9 * (1 - t), done: false };
}

// ---- Idle life -----------------------------------------------------------------

// A small stable phase per unit id, so idle units never bob in step.
export function idPhase(id) {
  let h = 2166136261;
  for (const ch of String(id)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

// Idle breathing: vertical offset (hex units) at time `t` ms. Hovering units
// (drones) bob more and slower.
export function idleBob(id, t, { hover = false } = {}) {
  const period = hover ? 2400 : 1900;
  const amp = hover ? 0.035 : 0.012;
  return Math.sin(((t / period) + idPhase(id)) * Math.PI * 2) * amp;
}

// A worker swinging its tool: the arm angle in radians (WORK_DOWN = the tool
// on the ground in front, WORK_UP = raised over the shoulder) for a phase in
// [0, 1): slow lift, quick blow, a short rest on the ground.
export const WORK_DOWN = 0.35;
export const WORK_UP = -1.25;
export const WORK_PERIOD_MS = 1150;
export function workPhase(id, t) {
  const x = t / WORK_PERIOD_MS + idPhase(id);
  return x - Math.floor(x);
}
export function workSwing(phase) {
  const span = WORK_DOWN - WORK_UP;
  if (phase < 0.5) return WORK_DOWN - span * easeInOutCubic(phase / 0.5);
  if (phase < 0.66) return WORK_UP + span * easeInQuad((phase - 0.5) / 0.16);
  return WORK_DOWN;
}
function easeInQuad(t) {
  const x = clamp01(t);
  return x * x;
}

// The puff of dust each blow raises: 0 to 1 over the rest of the cycle, or
// null while the tool is up.
export function workDust(phase) {
  return phase < 0.66 ? null : (phase - 0.66) / 0.34;
}

// Legs of a walking figure without a rig: swing angle along the walk.
export function strideSwing(progress, steps) {
  return Math.sin(progress * steps * Math.PI * 2) * 0.55;
}

// A new road, farm or mine: how far it has grown (0 to 1, with a little
// overshoot) `elapsed` ms after it was finished.
export function buildGrow(mode, elapsed) {
  const total = timingFor(mode).build;
  if (total <= 0 || elapsed >= total) return { k: 1, done: true };
  return { k: Math.max(0.001, easeOutBack(elapsed / total, 1.2)), done: false };
}

// The pulsing selection ring: scale factor at time t.
export function selectionPulse(t) {
  return 1 + Math.sin((t / 700) * Math.PI * 2) * 0.07;
}

// ---- Bot turn pacing -----------------------------------------------------------
// After each AI action the game waits for pauseFor(...) ms so the human can
// follow it. Only actions the viewer can see are paced; unseen ones are
// instant. Each pause is capped, and once the turn has spent most of its
// budget the pauses shrink, so a typical bot turn takes about 2 to 6 seconds
// however many units act.

export const PACE = Object.freeze({
  full: Object.freeze({ glide: 360, settle: 140, attack: 560, city: 700, cap: 1300, budget: 6000, floor: 160 }),
  fast: Object.freeze({ glide: 0, settle: 0, attack: 0, city: 0, cap: 0, budget: 0, floor: 0 }),
  off: Object.freeze({ glide: 0, settle: 0, attack: 0, city: 0, cap: 0, budget: 0, floor: 0 }),
});

export function createPacer(mode) {
  const pace = PACE[mode] || PACE.off;
  const timing = timingFor(mode);
  let spent = 0;
  return {
    mode,
    // kind: 'move' | 'attack' | 'city'; steps: hexes walked; glide: the camera
    // had to travel to the actor first.
    pauseFor({ kind = 'move', steps = 1, visible = true, glide = false } = {}) {
      if (!visible || pace.cap <= 0) return 0;
      let ms = pace.settle;
      if (glide) ms += pace.glide;
      if (kind === 'move') ms += Math.max(1, steps) * timing.step;
      else if (kind === 'attack') ms += pace.attack;
      else if (kind === 'city') ms += pace.city;
      ms = Math.min(ms, pace.cap);
      if (spent > pace.budget * 0.6) ms = Math.max(pace.floor, Math.round(ms * 0.35));
      if (spent > pace.budget) ms = pace.floor;
      spent += ms;
      return ms;
    },
    get spent() { return spent; },
    get glideMs() { return pace.glide; },
  };
}

// How far to push back the moves in progress after a gap between frames, so
// one slow frame never advances them by more than STALL_MS.
export const STALL_MS = 120;
export function stallShift(gap) {
  return Number.isFinite(gap) && gap > STALL_MS ? gap - STALL_MS : 0;
}

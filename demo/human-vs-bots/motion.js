// How the board moves: the path a unit walks, tween timing and easing, the
// pacing of an animated bot turn, and the motion setting. Pure: no DOM, no
// Three.js, no clock (callers pass elapsed milliseconds). Nothing here
// changes game state; the rules engine has already applied every action
// before it is animated.

import { hexDistance } from './hex.js';
import { cheapestPath } from './rules.js';
import { cellPosition3d, hexAtPoint } from './scene-layout.js';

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

// The way a unit goes to `to` over `state` (the view its movement was chosen on),
// both ends included: the path the rules charge, or straight there when they know
// of none. Only for what is drawn.
export function pathBetween(state, unit, to) {
  const start = { q: unit.q, r: unit.r };
  if (to.q === start.q && to.r === start.r) return [start];
  return cheapestPath(state, unit, to) || [start, { q: to.q, r: to.r }];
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

// walk: how much of the time of a gait (GAITS) a walk takes.
export const TIMING = Object.freeze({
  full: Object.freeze({ walk: 1, lunge: 440, hit: 380, die: 760, pulse: 900, puff: 520, build: 900 }),
  fast: Object.freeze({ walk: 0.42, lunge: 220, hit: 220, die: 360, pulse: 500, puff: 320, build: 420 }),
  off: Object.freeze({ walk: 0, lunge: 0, hit: 0, die: 0, pulse: 0, puff: 0, build: 0 }),
});

export function timingFor(mode) {
  return TIMING[mode] || TIMING.off;
}

// ---- Walks -------------------------------------------------------------------
// A walk is drawn along a line through the hexes of its path, and never leaves
// them: every hex is crossed from the middle of one side to the middle of another
// (all of it convex, so whatever joins two of its points stays inside). People
// round the corners; machines go straight from centre to centre and turn on the
// spot. The marks on the ground (huellas.js) lie on the same line.

// step: ms per hex at full pace. start, stop: how long the pace takes to build up
// and to die down. click: a machine turns 15 degrees every so many ms.
export const GAITS = Object.freeze({
  person: Object.freeze({ step: 430, start: 170, stop: 220 }),
  wheels: Object.freeze({ step: 230, start: 220, stop: 240 }),
  machine: Object.freeze({ step: 430, start: 60, stop: 0, click: 34 }),
  engine: Object.freeze({ step: 230, start: 50, stop: 0, click: 26 }),
});
export const TURN_RATE = 540; // degrees per second, for whoever rounds corners
export const TURN_FRAME = 12; // and never more than this in one frame
export const TURN_CLICK = 15;

const DEG = Math.PI / 180;
const HEX_STEP = Math.sqrt(3); // from one hex centre to the next, in hex radii
const FAST_WHEELS = new Set(['car', 'tank']);
const FAST_MACHINES = new Set(['robot_mk2', 'sentinel']);

export function gaitOf({ kind, unitType } = {}) {
  if (kind === 'bot') return FAST_MACHINES.has(unitType) ? 'engine' : 'machine';
  return FAST_WHEELS.has(unitType) ? 'wheels' : 'person';
}

// The turn from one angle to another, the short way round.
export function angleGap(from, to) {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

// The heading after `ms` of turning from `yaw` toward `want`.
export function turnToward(yaw, want, ms) {
  const most = Math.min(TURN_FRAME, (TURN_RATE * Math.max(0, ms)) / 1000) * DEG;
  const gap = angleGap(yaw, want);
  return Math.abs(gap) <= most ? want : yaw + Math.sign(gap) * most;
}

const SLICES = 14;

// path: hexes from the start on. from, to: where in the first and in the last one
// the walk begins and ends ({ x, z }, their centres when left out). pull(hex): the
// point a crossing bends toward (the centre). straight: a machine's way.
// Returns { points: [{ x, z, d, yaw }], middle, length }: d is the way walked so
// far, and middle[i] how much of it brings the unit to the middle of path[i].
export function walkLine(path, { from = null, to = null, pull = null, straight = false } = {}) {
  const at = path.map(h => cellPosition3d(h.q, h.r));
  const last = at.length - 1;
  const a = from || at[0];
  const b = to || at[last];
  const points = [{ x: a.x, z: a.z, d: 0, yaw: null }];
  const middle = [0];
  const add = (x, z, yaw = null) => {
    const p = points[points.length - 1];
    const step = Math.hypot(x - p.x, z - p.z);
    if (step < 1e-6) return;
    const along = Math.atan2(x - p.x, z - p.z);
    if (p.yaw === null) p.yaw = along;
    points.push({ x, z, d: p.d + step, yaw: yaw ?? along });
  };
  const far = () => points[points.length - 1].d;
  const next = path.every((h, i) => !i || hexDistance(h.q, h.r, path[i - 1].q, path[i - 1].r) === 1);
  if (straight || !next) {
    for (let i = 1; i <= last; i++) {
      const p = i === last ? b : at[i];
      add(p.x, p.z);
      middle.push(far());
    }
  } else if (last > 0) {
    const side = i => ({ x: (at[i].x + at[i + 1].x) / 2, z: (at[i].z + at[i + 1].z) / 2, nx: (at[i + 1].x - at[i].x) / HEX_STEP, nz: (at[i + 1].z - at[i].z) / HEX_STEP });
    const bend = (p0, c, p1) => {
      const half = far();
      for (let s = 1; s <= SLICES; s++) {
        const t = s / SLICES;
        const u = 1 - t;
        const tx = u * (c.x - p0.x) + t * (p1.x - c.x);
        const tz = u * (c.z - p0.z) + t * (p1.z - c.z);
        add(u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, u * u * p0.z + 2 * u * t * c.z + t * t * p1.z, Math.hypot(tx, tz) > 1e-6 ? Math.atan2(tx, tz) : null);
      }
      return (half + far()) / 2;
    };
    // Off: the first piece leaves square to the side it crosses, and the last one
    // comes in square and then bends to where the unit will stand.
    let gate = side(0);
    const way = (p, g) => ((g.x - p.x) * g.nx + (g.z - p.z) * g.nz) / 2;
    const off = way(a, gate);
    bend(a, { x: gate.x - gate.nx * off, z: gate.z - gate.nz * off }, gate);
    for (let i = 1; i < last; i++) {
      const out = side(i);
      middle.push(bend(gate, pull?.(path[i]) || at[i], out));
      gate = out;
    }
    const home = -way(b, gate);
    bend(gate, { x: gate.x + gate.nx * home, z: gate.z + gate.nz * home }, b);
    middle.push(far());
  }
  if (points[0].yaw === null) points[0].yaw = 0;
  return { points, middle, length: far() };
}

// The point of a line after `d` of way: { x, z, yaw }.
export function pointOn({ points }, d) {
  if (d <= 0 || points.length < 2) return points[0];
  let lo = 0;
  let hi = points.length - 1;
  if (d >= points[hi].d) return points[hi];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].d <= d) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const t = (d - a.d) / (b.d - a.d);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + angleGap(a.yaw, b.yaw) * t };
}

// Which hex of the path a unit is in after `d` of way, as an index. A path may
// come through the same hex twice: the visit nearest to that point of the way.
export function hexOn(path, line, d) {
  const p = pointOn(line, d);
  const h = hexAtPoint(p.x, p.z);
  let best = 0;
  let gap = Infinity;
  path.forEach((x, i) => {
    const off = Math.abs(line.middle[i] - d);
    if (x.q !== h.q || x.r !== h.r || off >= gap) return;
    best = i;
    gap = off;
  });
  return best;
}

// A walk from its first moment to the last. yaw: where the unit faces before it
// sets off (it turns first when it has its back to the way). speed: the pace it
// already has (hex radii per ms), when it walks on from another walk.
// at(ms) gives { x, z, yaw, d, speed, push, done }: yaw is where the way goes, push
// is 1 while the pace builds up, -1 while it dies down, else 0.
export function createWalk({ path, gait = 'person', mode = 'full', from = null, to = null, pull = null, yaw = null, speed = 0 }) {
  const pace = GAITS[gait] || GAITS.person;
  const k = timingFor(mode).walk;
  const straight = !!pace.click;
  const line = walkLine(path, { from, to, pull, straight });
  if (!(k > 0) || line.length <= 0) {
    const end = line.points[line.points.length - 1];
    return { path, gait, line, top: 0, duration: 0, at: () => ({ x: end.x, z: end.z, yaw: end.yaw, d: line.length, speed: 0, push: 0, done: true }) };
  }
  const top = HEX_STEP / (pace.step * k);

  // One stretch without a stop: how far after t ms.
  const stretch = (length, v0) => {
    let up = pace.start * k * Math.max(0, 1 - v0 / top);
    let down = pace.stop * k;
    const ramps = ((v0 + top) / 2) * up + (top / 2) * down;
    // Too short to get to full pace: the same moves, quicker.
    if (ramps > length) { up *= length / ramps; down *= length / ramps; }
    const upWay = ((v0 + top) / 2) * up;
    const flat = Math.max(0, length - upWay - (top / 2) * down) / top;
    const total = up + flat + down;
    return {
      total,
      at(t) {
        if (t < up) {
          const v = v0 + ((top - v0) * t) / up;
          return { d: ((v0 + v) / 2) * t, speed: v, push: 1 };
        }
        if (t < up + flat) return { d: upWay + top * (t - up), speed: top, push: 0 };
        if (t < total) {
          const v = (top * (total - t)) / down;
          return { d: length - (v / 2) * (total - t), speed: v, push: -1 };
        }
        return { d: length, speed: 0, push: 0 };
      },
    };
  };

  // What happens, in order: { at, ms, turn: { from, to } } or { at, ms, d, run }.
  const acts = [];
  let clock = 0;
  const act = a => { acts.push({ ...a, at: clock }); clock += a.ms; };
  if (straight) {
    const click = pace.click * k;
    const turn = (a, b) => {
      const gap = angleGap(a, b);
      const clicks = Math.ceil(Math.abs(gap) / (TURN_CLICK * DEG) - 1e-6);
      if (clicks > 0) act({ ms: clicks * click, turn: { from: a, gap, click }, d: null });
    };
    let facing = yaw ?? line.points[0].yaw;
    let i = 0;
    while (i < line.points.length - 1) {
      // Hexes in a row make one leg.
      let j = i + 1;
      const heading = line.points[j].yaw;
      while (j < line.points.length - 1 && Math.abs(angleGap(heading, line.points[j + 1].yaw)) < 1e-3) j++;
      turn(facing, heading);
      facing = heading;
      const run = stretch(line.points[j].d - line.points[i].d, i === 0 ? Math.min(speed, top) : 0);
      act({ ms: run.total, run, d: line.points[i].d, yaw: heading });
      i = j;
    }
  } else {
    // With the way behind its back a unit turns round before it goes.
    const behind = yaw === null || speed > 0 ? 0 : Math.abs(angleGap(yaw, line.points[0].yaw)) / DEG - 55;
    if (behind > 0) act({ ms: ((behind * 1000) / TURN_RATE) * k, d: null, yaw: line.points[0].yaw });
    const run = stretch(line.length, Math.min(speed, top));
    act({ ms: run.total, run, d: 0 });
  }
  const end = line.points[line.points.length - 1];
  const lastYaw = acts[acts.length - 1].yaw ?? end.yaw;
  return {
    path,
    gait,
    line,
    top, // full pace, in hex radii per ms
    duration: clock,
    at(ms) {
      const t = Math.max(0, ms);
      if (t >= clock) return { x: end.x, z: end.z, yaw: lastYaw, d: line.length, speed: 0, push: 0, done: true };
      let i = acts.length - 1;
      while (i > 0 && acts[i].at > t) i--;
      const now = acts[i];
      const since = t - now.at;
      if (!now.run) {
        const d = acts[i + 1].d;
        const { x, z } = pointOn(line, d);
        const { turn } = now;
        const facing = turn ? turn.from + Math.sign(turn.gap) * Math.min(Math.abs(turn.gap), (Math.floor(since / turn.click) + 1) * TURN_CLICK * DEG) : now.yaw;
        return { x, z, yaw: facing, d, speed: 0, push: 0, done: false };
      }
      const s = now.run.at(since);
      const d = now.d + s.d;
      const p = pointOn(line, d);
      return { x: p.x, z: p.z, yaw: now.yaw ?? p.yaw, d, speed: s.speed, push: s.push, done: false };
    },
  };
}

// How long a path takes to walk, before any turn on the spot.
export function walkDuration(path, mode, gait = 'person') {
  if (!(path?.length > 1)) return 0;
  return createWalk({ path, gait, mode }).duration;
}

// How a body carries its pace: { pitch, roll } in radians, pitch over zero leans
// forward. push: from createWalk. turn: how fast it turns, in degrees per second.
export function bodyLean(gait, { push = 0, turn = 0, ratio = 0 } = {}) {
  const bank = Math.max(-1, Math.min(1, turn / TURN_RATE)) * ratio;
  if (gait === 'person') return { pitch: push > 0 ? 0.2 : push < 0 ? -0.15 : 0.09 * ratio, roll: -0.13 * bank };
  if (gait === 'wheels') return { pitch: push > 0 ? -0.12 : push < 0 ? 0.13 : 0, roll: 0.11 * bank };
  return { pitch: 0, roll: 0 };
}

// A machine stops dead, and its weight rocks it on the spot in a few steps.
export const ROCK_MS = 260;
export function machineRock(elapsed) {
  if (!(elapsed >= 0) || elapsed >= ROCK_MS) return 0;
  return [0.13, 0.07, -0.05, 0.02][Math.floor((elapsed / ROCK_MS) * 4)];
}

// The legs follow the ground: how many ms of its walk clip a rigged model plays
// per hex radius of way. Measured on the clips (the foot on the ground goes 1.14,
// 1.04 and 1.24 per loop of 2.37 s, at the height the models get), and drawn with a
// longer stride than the clip has (render3d.js).
export const LEG_REACH = 1.55;
const CLIP_WAY = Object.freeze({ 'unit-warrior': 1.42, 'unit-pioneer': 1.3, 'unit-robot': 1.55 });
export function clipMsFor(modelId, way) {
  return (way * 2370) / ((CLIP_WAY[modelId] || 1.42) * LEG_REACH);
}

// Legs and wheels made in code (no skeleton): the swing of a leg after `way`, and
// the little hop of each step. Two steps per turn of the legs.
export const LEG_TURN = 1.05;
export function strideSwing(way, ratio = 1) {
  return Math.sin((way / LEG_TURN) * Math.PI * 2) * 0.72 * ratio;
}
export const HOP_HEIGHT = 0.05;
export function stepHop(way, ratio = 1) {
  return Math.abs(Math.sin((way / LEG_TURN) * Math.PI * 2)) * HOP_HEIGHT * ratio;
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

// A new road, farm or mine: how far it has grown (0 to 1, with a little
// overshoot) `elapsed` ms after it was finished.
export function buildGrow(mode, elapsed) {
  const total = timingFor(mode).build;
  if (total <= 0 || elapsed >= total) return { k: 1, done: true };
  return { k: Math.max(0.001, easeOutBack(elapsed / total, 1.2)), done: false };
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
    // kind: 'move' | 'attack' | 'city'; steps: hexes walked, and how (gaitOf);
    // glide: the camera had to travel to the actor first.
    pauseFor({ kind = 'move', steps = 1, gait = 'machine', visible = true, glide = false } = {}) {
      if (!visible || pace.cap <= 0) return 0;
      let ms = pace.settle;
      if (glide) ms += pace.glide;
      if (kind === 'move') ms += Math.max(1, steps) * (GAITS[gait] || GAITS.machine).step * timing.walk;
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

// When frames stay a little slow the view gives something up, one thing at a time,
// and does not ask for it back in this session: level 1, the shadows stop following
// what moves; level 2, the picture gets coarser. feed(ms, work) takes the time
// between two frames in a row, and how much of it went into working the frame out,
// and returns true when the level went up. Fewer pixels only help who waits for the
// graphics card: where the time goes into the work, level 2 never comes.
export const BRAKE_SLOW = 21; // ms between frames, on average
export const BRAKE_AFTER = 2500; // for this long
export function createBrakes(levels = 2) {
  let level = 0;
  let spent = 0;
  let worked = 0;
  let frames = 0;
  return {
    get level() { return level; },
    feed(ms, work = 0) {
      if (!(ms > 0) || ms > 400 || level >= levels) return false;
      spent += ms;
      worked += work;
      frames += 1;
      if (spent < BRAKE_AFTER) return false;
      const slow = spent / frames > BRAKE_SLOW && (!level || worked < spent / 2);
      spent = 0;
      worked = 0;
      frames = 0;
      if (slow) level += 1;
      return slow;
    },
  };
}

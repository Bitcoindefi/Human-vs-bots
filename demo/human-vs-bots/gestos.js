/**
 * The timing of the portraits: breath, blinks, glances, blows. Every function
 * takes seconds and a seed, so the same face at the same time is always the
 * same drawing and no two faces move in step. Pure.
 */

/** Drawings per second: people move like cut paper, machines in steps. */
export const DRAWINGS = Object.freeze({ people: 12, machine: 15 });

const TAU = Math.PI * 2;
const clamp01 = x => Math.min(1, Math.max(0, x));

/** 0 to 1, always the same for the same numbers. */
export function chance(n, seed = 0) {
  const x = Math.sin(n * 127.1 + seed * 311.7 + 1.7) * 43758.5453;
  return x - Math.floor(x);
}

export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/** -1 to 1, one cycle every `period` seconds. */
export const wave = (t, period, shift = 0) => Math.sin((t / period + shift) * TAU);

/** 0 outside [start, start + length], a hill up to 1 inside. */
export function bump(t, start, length) {
  const x = (t - start) / length;
  return x <= 0 || x >= 1 ? 0 : Math.sin(x * Math.PI);
}

/** 1 while the eyes are shut: one blink in every 2.6 seconds at no fixed time, sometimes two. */
export function blink(t, seed = 0) {
  const turn = Math.floor(t / 2.6);
  const at = turn * 2.6 + 0.3 + chance(turn, seed) * 1.7;
  const shut = from => t >= from && t < from + 0.13;
  return shut(at) || (chance(turn, seed + 9) > 0.7 && shut(at + 0.27)) ? 1 : 0;
}

/** Where the eyes wander: -1, 0 or 1, a new place about every two seconds. */
export function glance(t, seed = 0) {
  const span = 1.9;
  const turn = Math.floor(t / span);
  const pick = n => (n <= 0 ? 0 : [-1, 0, 1, 0.5, -0.5][Math.floor(chance(n, seed + 3) * 5)]);
  const from = pick(turn - 1);
  return from + (pick(turn) - from) * smooth((t - turn * span) / 0.22);
}

/** The same wandering for a machine: whole steps of 15 degrees, no easing. */
export function sweep(t, seed = 0, reach = 2) {
  const turn = Math.floor(t / 1.15);
  const pick = n => (n <= 0 ? 0 : Math.round((chance(n, seed + 5) * 2 - 1) * reach));
  const from = pick(turn - 1);
  const to = pick(turn);
  const steps = Math.floor((t - turn * 1.15) / 0.066);
  return from + Math.sign(to - from) * Math.min(Math.abs(to - from), steps);
}

/** A failing light: true while it is on. */
export const flicker = (t, seed = 0) => chance(Math.floor(t * 9), seed + 7) > 0.42;

/** The shake of a blow: -1 to 1, dying out in `length` seconds. */
export function shudder(t, length = 0.8) {
  const left = 1 - t / length;
  return left <= 0 ? 0 : Math.sin(t * 34) * left * left;
}

/**
 * One blow with a tool every `period` seconds: lifted slowly, held, dropped in
 * one drawing. Returns { lift: 0 down to 1 up, hit: 1 right after the blow }.
 */
export function swing(t, period = 1.35) {
  const x = ((t % period) + period) % period / period;
  if (x < 0.42) return { lift: smooth(x / 0.42), hit: 0 };
  if (x < 0.62) return { lift: 1, hit: 0 };
  if (x < 0.68) return { lift: 0.35, hit: 0 };
  return { lift: 0, hit: clamp01(1 - (x - 0.68) / 0.2) };
}

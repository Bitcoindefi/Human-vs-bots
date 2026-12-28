/**
 * The portraits where nobody draws in 3D: the 2D view, a browser without WebGL
 * or the seconds before the board is ready. Each face has one small sheet of key
 * drawings, printed beforehand from the same figures (scripts/portrait-sheets.html)
 * and fetched only when that face shows. They change like a flip book: held,
 * then swapped, with the same breath and blinks as the living ones.
 */

import { blink, chance, glance, shudder, sweep, swing, wave } from './gestos.js';

const BASE = new URL('../assets/portraits/', import.meta.url);

/** The side of one drawing of a sheet, in pixels. They are stacked in one column. */
export const CELL = 200;

/** The big faces of the cover have a drawing of their own size too. */
export const POSTERS = Object.freeze({ side: 640, from: 300, subjects: ['alba', 'bruno', 'ines', 'tomas', 'balanced', 'aggressive', 'defensive', 'swarm'] });

const PEOPLE = ['alba', 'tomas', 'ines', 'bruno'];
const LOOKS = ['calm', 'left', 'right', 'blink', 'chosen', 'weak', 'hit', 'fallen'];
const TURNS = ['calm', 'turn2', 'turn3']; // what moves by itself: a flag, a sack, some lamps

/** The sheet a face is on: a city has one for each size, a herd and a place one for each kind. */
export const sheetOf = subject => {
  const [what, kind, more] = subject.split('-');
  if (what === 'city') return `city-${kind}-${more || 2}`;
  return what === 'herd' || what === 'place' ? `${what}-${kind}` : subject;
};

/** The drawings on the sheet of a subject, from top to bottom. */
export function posesOf(subject) {
  if (PEOPLE.includes(subject)) return [...LOOKS, 'work', 'work2', 'think'];
  if (subject.startsWith('herd-')) return [...TURNS, 'chosen', 'work', 'hit', 'weak'];
  if (subject.startsWith('place-hermit')) return ['calm', 'left', 'right', 'blink', 'chosen', 'work', 'lit', 'done'];
  if (subject.startsWith('place-')) return [...TURNS, ...(subject.startsWith('place-sleeper') ? ['chosen'] : []), 'lit', 'done'];
  if (subject.startsWith('city-')) return [...TURNS, 'hit', 'hit2', 'fallen'];
  if (['balanced', 'aggressive', 'defensive', 'swarm'].includes(subject)) return [...LOOKS, 'think'];
  if (/^unit-(robot|mk2|sentinel)-/.test(subject)) return ['calm', 'left', 'right', 'chosen', 'weak', 'hit', 'fallen', 'think'];
  if (subject === 'unit-warrior') return [...LOOKS, 'think'];
  if (subject === 'unit-digger') return ['calm', 'chosen', 'hit', 'fallen', 'work', 'work2'];
  if (subject.startsWith('unit-')) return ['calm', 'chosen', 'hit', 'fallen'];
  return [...TURNS, 'work', 'work2', 'work3'];
}

/** Which drawing goes at this moment, by name. */
export function poseAt(subject, { mood, seconds, progress = 0 }) {
  const poses = posesOf(subject);
  const has = (...names) => names.find(name => poses.includes(name)) || 'calm';
  if (mood === 'work' && poses.includes('work3')) return progress < 0.34 ? 'work' : progress < 0.75 ? 'work2' : 'work3';
  if (mood === 'work') return PEOPLE.slice(2).includes(subject) || subject === 'unit-digger' ? (swing(seconds).lift > 0.5 ? has('work') : has('work2')) : has('work');
  if (mood === 'hit') return poses.includes('hit2') && Math.floor(seconds * 3) % 2 ? 'hit2' : has('hit');
  if (mood !== 'calm' && poses.includes(mood)) return mood;
  if (poses.includes('turn2')) return TURNS[Math.floor(seconds * 2.5) % 3];
  if (!poses.includes('left')) return 'calm';
  if (poses.includes('blink') && blink(seconds, 1)) return 'blink';
  const look = PEOPLE.includes(subject) || subject === 'unit-warrior' || subject.startsWith('place-') ? glance(seconds, 2) : sweep(seconds, 2);
  return look < -0.6 ? 'left' : look > 0.6 ? 'right' : 'calm';
}

const files = new Map(); // name -> { image, ready, missing }

function fileOf(name) {
  if (!files.has(name)) {
    const image = new Image();
    const file = { image, ready: false, missing: false };
    image.onload = () => { file.ready = true; };
    image.onerror = () => { file.missing = true; };
    image.fetchPriority = 'high'; // a face on screen goes before the files of the 3D view
    image.src = new URL(`${name}.webp`, BASE).href;
    files.set(name, file);
  }
  return files.get(name);
}

/** Draws the moment of an order (retratos.js) on its canvas; false while the file is on its way. */
export function drawSheet(ctx, side, order, px) {
  const { subject, mood, seconds } = order;
  const poster = px >= POSTERS.from && POSTERS.subjects.includes(subject);
  const file = fileOf(poster ? `${subject}-poster` : sheetOf(subject));
  if (!file.ready) return file.missing; // the name is always written beside it
  const row = poster ? 0 : posesOf(subject).indexOf(poseAt(subject, order));
  const cell = poster ? POSTERS.side : CELL;
  const breathes = PEOPLE.includes(subject) && mood !== 'fallen';
  const breath = breathes ? wave(seconds, mood === 'weak' ? 1.5 : 3.2) * 0.008 : 0;
  const jolt = mood === 'hit' && !subject.startsWith('city-') ? shudder(seconds) * side * 0.08 : 0;
  const tilt = jolt ? (chance(Math.floor(seconds * 12)) - 0.5) * 0.04 : 0;
  ctx.clearRect(0, 0, side, side);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  // Feet on the edge of the card: it grows and shakes from there.
  ctx.translate(side / 2 + jolt, side);
  ctx.rotate(tilt);
  ctx.scale(1, 1 + breath);
  // The feet of the drawing above end where this one begins: a hair of them
  // would show over the hat.
  const hair = row ? 1 : 0;
  ctx.drawImage(file.image, 0, row * cell + hair, cell, cell - hair, -side / 2, -side, side, side);
  ctx.restore();
  return true;
}

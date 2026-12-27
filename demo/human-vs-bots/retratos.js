/**
 * Living portraits, the side of the page: which face goes with a unit, a city
 * or a rival, in what mood, and the canvas where it shows. It never touches
 * three.js: retratos3d.js draws, and only render3d.js loads it.
 */

/** Puts a portrait in a node. Returns { mood(name), remove() }. */
export function mount(node, options) {
  return { mood() {}, remove() {} };
}

/** 'calm' | 'chosen' | 'work' | 'hit' | 'weak' | 'think' | 'fallen' */
export function moodOf(unit) {
  return 'calm';
}

/** The subject of a unit: 'alba', 'bruno', 'ines', 'tomas' or the name of its model. */
export function subjectOf(unit) {
  return unit?.type ?? null;
}

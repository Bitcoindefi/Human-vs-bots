// Every face there is, by name. A figure is { group, frame, pose(mood, seconds,
// progress) } plus what the filter needs to know: machine (stamped plate or
// carved print), skin, ink.

import { BOARD_MODELS, boardFigure } from './nucleo.js';
import { BUILDINGS, building } from './edificios.js';
import { PEOPLE, person } from './personas.js';
import { RIVALS, rival } from './rivales.js';

const MACHINES = new Set(['unit-robot', 'unit-seeder', 'unit-digger', 'city-bot', ...RIVALS]);

export const SUBJECTS = Object.freeze([...Object.keys(PEOPLE), ...RIVALS, ...BOARD_MODELS, ...BUILDINGS]);

/** A number that is always the same for a name: two faces never blink together. */
export function seedOf(name) {
  let n = 7;
  for (const letter of name) n = (n * 31 + letter.charCodeAt(0)) % 9973;
  return n / 100;
}

/** The figure of a subject, or null while the board has not loaded its model. */
export function figureOf(subject, lib) {
  const seed = seedOf(subject);
  const made = PEOPLE[subject] ? person(subject, seed)
    : RIVALS.includes(subject) ? rival(subject, seed)
      : BUILDINGS.includes(subject) ? building(subject)
        : BOARD_MODELS.includes(subject) ? boardFigure(subject, lib, seed) : null;
  return made && Object.assign(made, { subject, machine: MACHINES.has(subject) });
}

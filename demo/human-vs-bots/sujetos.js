// Every face there is, by name. A figure is { group, frame, pose(mood, seconds,
// progress) } plus what the filter needs to know: machine (stamped plate or
// carved print), skin, ink.
//
// Some names say more than what it is: 'city-human-1-gl' is a town with a grain
// store and an archive, 'herd-rhea-human' a tame herd of yours, and
// 'place-ruin-well' the ruin with the well (retratos.js, subjectOf).

import { townFigure, BOARD_MODELS, boardFigure } from './nucleo.js';
import { BEAST_KINDS } from './bichos.js';
import { BUILDINGS, building } from './edificios.js';
import { herdPortrait } from './manadas.js';
import { PEOPLE, person } from './personas.js';
import { PLACES, placePortrait } from './parajes.js';
import { sleeperPortrait } from './durmiente.js';
import { RIVALS, rival } from './rivales.js';

const MACHINES = new Set(['unit-seeder', 'unit-digger', ...RIVALS]);
const isMachine = subject => MACHINES.has(subject) || /^(city-bot|unit-robot|unit-mk2|unit-sentinel)/.test(subject);

const TOWNS = ['human', 'bot'].flatMap(side => [0, 1, 2].map(size => `city-${side}-${size}`));
const HERDS = BEAST_KINDS.map(kind => `herd-${kind}`);
const FINDS = PLACES.map(kind => `place-${kind}`);
/** One of each: every one of these has its printed sheet (retratos-hojas.js). */
export const SUBJECTS = Object.freeze([...Object.keys(PEOPLE), ...RIVALS, ...BOARD_MODELS, ...TOWNS, ...BUILDINGS, ...HERDS, ...FINDS]);

/** A number that is always the same for a name: two faces never blink together. */
export function seedOf(name) {
  let n = 7;
  for (const letter of name) n = (n * 31 + letter.charCodeAt(0)) % 9973;
  return n / 100;
}

function make(subject, lib, seed) {
  const [what, kind, more = '', rest = ''] = subject.split('-');
  if (what === 'city') return townFigure(kind, more === '' ? 2 : Number(more), rest);
  if (what === 'herd') return herdPortrait(kind, more || null, seed);
  if (what === 'place') return kind === 'hermit' ? person('hermit', seed) : kind === 'sleeper' ? sleeperPortrait(more, seed) : placePortrait(kind, more || FIRST[kind]);
  if (PEOPLE[subject]) return person(subject, seed);
  if (RIVALS.includes(subject)) return rival(subject, seed);
  if (BUILDINGS.includes(subject)) return building(subject);
  return BOARD_MODELS.includes(subject) ? boardFigure(subject, lib, seed) : null;
}
// The tale of a place whose name does not say it.
const FIRST = { ruin: 'school', workshop: 'forge', tower: 'signal', bridge: 'planks' };

/** The figure of a subject, or null while the board has not loaded its model. */
export function figureOf(subject, lib) {
  const made = make(subject, lib, seedOf(subject));
  return made && Object.assign(made, { subject, machine: isMachine(subject) });
}

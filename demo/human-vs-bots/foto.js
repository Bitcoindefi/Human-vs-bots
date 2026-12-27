/**
 * A photo of the board at the start of a turn, as plain data: with it a match
 * that goes on for hundreds of turns opens at once, without playing them again.
 * The orders (libro.js) are still what the match is: a photo is only believed
 * when its board has the very mark the book says that turn left, and whoever has
 * none plays the orders. It never leaves the browser that took it. Pure.
 */

import { rebuildBarbarianIndex } from './barbarians.js';
import { refreshFog } from './ciclo.js';
import { productionOptionsFor } from './empire.js';
import { key } from './hex.js';

// What is kept as it is. The rest of the board is the island, which comes from
// the seed, or can be worked out from these.
const KEPT = ['turn', 'research', 'sightBonus', 'beacons', 'barbarians', 'camps', 'barbarianInfo', 'signs', 'nextId', 'dominion', 'scienceCarry', 'scienceWinner', 'world', 'dice', 'humans', 'bots', 'places', 'herds'];
const SIDES = ['human', 'bot'];

/** The photo of a board. It is still the same objects: write it down before anybody moves. */
export function photoOf(state) {
  return {
    ...Object.fromEntries(KEPT.map(name => [name, state[name] ?? null])),
    // What a city may build follows from what its side knows.
    cities: state.cities.map(({ queue, ...city }) => ({ ...city, queue: { items: queue.items, progress: queue.progress } })),
    cells: state.mapCells.map(cell => [cell.owner, cell.cityId ?? null, cell.road ? 1 : 0, cell.improvement ?? null, cell.resource ?? null]),
    fog: Object.fromEntries(SIDES.map(side => [side, { seen: [...state.fog[side].seen], works: state.fog[side].works, camps: state.fog[side].camps, places: state.fog[side].places }])),
  };
}

/** Lays a photo over a match that has just been made with the same start. */
export function layPhoto(match, photo) {
  const { state } = match;
  // A copy: the match goes on and the photo stays.
  const { cells, cities, fog, ...rest } = structuredClone(photo);
  if (cells.length !== state.mapCells.length) throw new Error('the photo is of another island');
  for (const name of KEPT) state[name] = rest[name];
  state.mapCells.forEach((cell, i) => {
    const [owner, cityId, road, improvement, resource] = cells[i];
    Object.assign(cell, { owner, cityId, road: !!road, improvement, resource });
  });
  state.cities = cities.map(city => ({ ...city, queue: { ...city.queue, options: productionOptionsFor(city.owner, state.research[city.owner].researched) } }));
  state.cityByPos = Object.fromEntries(state.cities.map(city => [key(city.q, city.r), city.id]));
  const places = units => Object.fromEntries(units.filter(unit => unit.alive).map(unit => [key(unit.q, unit.r), unit.id]));
  state.humansByPos = places(state.humans);
  state.botsByPos = places(state.bots);
  rebuildBarbarianIndex(state);
  state.fog = Object.fromEntries(SIDES.map(side => [side, { ...fog[side], visible: new Set(), seen: new Set(fog[side].seen) }]));
  refreshFog(state);
}

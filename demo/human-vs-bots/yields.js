// What the hexes give, for the marks on the map: which hexes, and how much.
// Pure: no DOM, no clock. The numbers are the ones the cities are paid with
// (cellYield in terrain-work.js), read from what the player knows of a hex.

import { cityEconomy } from './empire.js';
import { fogStatus } from './fog.js';
import { hexDistance, key } from './hex.js';
import { cellYield, decodeWork } from './terrain-work.js';

// How far around a Pioneer and a Worker the marks go, in hexes. A city works
// the hexes next to it.
export const FOUND_REACH = 3;
export const WORK_REACH = 2;
const CITY_REACH = 1;

// Why the player needs the yields now, or null when they stay hidden:
// { for: 'found' | 'work' | 'city', q, r, worked? }. unit: the selected one;
// city: the player's own city whose card is open; worked: the keys it works.
export function yieldFocus({ unit = null, city = null, worked = null } = {}) {
  if (unit?.unitType === 'settler') return { for: 'found', q: unit.q, r: unit.r };
  if (unit?.unitType === 'worker' && !unit.task) return { for: 'work', q: unit.q, r: unit.r };
  if (!unit && city) return { for: 'city', q: city.q, r: city.r, worked };
  return null;
}

// The marks: [{ q, r, food, prod, sci, far, strong }]. Land only (a city never works
// the sea) and never a hex the player does not know. workAt(q, r): the works
// the player knows there, as a code. far: hexes from the unit or the city.
// strong: the hexes that count most: the
// ones a new city would work, the ones the open city works, or the hex of the
// Worker and the player's own land around it.
export function yieldMarks({ cells, focus, side = 'human', isKnown, workAt }) {
  if (!focus) return [];
  const reach = { found: FOUND_REACH, work: WORK_REACH, city: CITY_REACH }[focus.for];
  const out = [];
  for (const { q, r, terrain, resource, owner } of cells) {
    const far = hexDistance(q, r, focus.q, focus.r);
    if (far > reach || terrain === 'water' || !isKnown(q, r)) continue;
    const mine = owner === side;
    if (focus.for === 'work' && !mine && owner && owner !== 'neutral') continue;
    const strong = focus.for === 'found' ? far <= CITY_REACH : focus.for === 'work' ? far === 0 || mine : !!focus.worked?.has(key(q, r));
    out.push({ q, r, ...cellYield({ terrain, resource, ...decodeWork(workAt(q, r)) }), far, strong });
  }
  return out;
}

// The marks of this moment, while the player decides where to found a city or
// what a Worker or a city does. playing: the player's own turn is running.
// unit: the selected one; city: the one whose card is open; fog and works: what
// the player knows (fog null: everything).
export function shownYields({ playing, unit = null, city = null, cells, mapByKey, fog = null, works }) {
  if (!playing) return [];
  const own = city?.owner === 'human' ? city : null;
  const worked = own && new Set(cityEconomy(own, mapByKey).workedTiles.map(tile => key(tile.x, tile.y)));
  return yieldMarks({
    cells,
    focus: yieldFocus({ unit, city: own, worked }),
    isKnown: (q, r) => fogStatus(fog, q, r) !== 'unknown',
    workAt: (q, r) => works.get(key(q, r)) || '',
  });
}

// What the hexes give, for the marks on the map: which hexes, and how much.
// Pure: no DOM, no clock. The numbers are the ones the cities are paid with
// (cellYield in terrain-work.js), read from what the player knows of a hex.

import { fogStatus } from './fog.js';
import { hexDistance, key } from './hex.js';
import { cellYield, decodeWork } from './terrain-work.js';

// How far around a Pioneer and a Worker the marks go, in hexes. They walk
// further than that in a turn, but a board full of numbers says nothing.
export const FOUND_REACH = 2;
export const WORK_REACH = 2;

// Why the player needs the yields now, or null when they stay hidden:
// { for: 'found' | 'work', q, r }. unit: the selected one. Only the two trades
// that choose land by what it gives.
export function yieldFocus({ unit = null } = {}) {
  if (unit?.unitType === 'settler') return { for: 'found', q: unit.q, r: unit.r };
  if (unit?.unitType === 'worker' && !unit.task) return { for: 'work', q: unit.q, r: unit.r };
  return null;
}

// The marks: [{ q, r, food, prod, sci, far, strong }]. Land only (a city never works
// the sea) and never a hex the player does not know. workAt(q, r): the works
// the player knows there, as a code. far: hexes from the unit.
// strong: the hexes that count most: the ones a new city would work, or the
// hex of the Worker and the player's own land around it.
export function yieldMarks({ cells, focus, side = 'human', isKnown, workAt }) {
  if (!focus) return [];
  const reach = focus.for === 'found' ? FOUND_REACH : WORK_REACH;
  const out = [];
  for (const { q, r, terrain, resource, owner } of cells) {
    const far = hexDistance(q, r, focus.q, focus.r);
    if (far > reach || terrain === 'water' || !isKnown(q, r)) continue;
    const mine = owner === side;
    if (focus.for === 'work' && !mine && owner && owner !== 'neutral') continue;
    const strong = focus.for === 'found' ? far <= 1 : far === 0 || mine;
    out.push({ q, r, ...cellYield({ terrain, resource, ...decodeWork(workAt(q, r)) }), far, strong });
  }
  return out;
}

// The marks of this moment, while the player decides where to found a city or
// what a Worker does. playing: the player's own turn is running. unit: the
// selected one; fog and works: what the player knows (fog null: everything).
export function shownYields({ playing, unit = null, cells, fog = null, works }) {
  if (!playing) return [];
  return yieldMarks({
    cells,
    focus: yieldFocus({ unit }),
    isKnown: (q, r) => fogStatus(fog, q, r) !== 'unknown',
    workAt: (q, r) => works.get(key(q, r)) || '',
  });
}

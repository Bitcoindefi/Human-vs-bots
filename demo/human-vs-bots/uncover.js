// When a lot of the map comes to light at once (the end of a match, the whole
// map view) the land is uncovered over a few frames, from the middle of the
// view outwards, so the board never stands still. Until its turn a hex stays
// under the fog, with everything on it. Where frames stay slow the rest comes
// at once. Pure: takes a frame and gives a frame.

import { fogSignature, fogStatus } from './fog.js';
import { hexDistance, key } from './hex.js';

// Up to this many new hexes are shown in one go.
const AT_ONCE = 40;
// Hexes per frame: the first time, the fewest, and how long a frame may take
// (ms) before the next one gets less, or should take to get more.
const FIRST = 20;
const FEWEST = 10;
const SLOW = 70;
const QUICK = 35;

// The frame with only the hexes in `shown` (keys) out of the fog, and nothing on
// the others but the units in `keep` (ids).
function partOf(frame, known, shown, keep = null) {
  const has = item => shown.has(key(item.q, item.r));
  const fog = { ...frame.fog, visible: new Set(), seen: new Set() };
  for (const c of known) {
    if (!has(c)) continue;
    const k = key(c.q, c.r);
    fog.seen.add(k);
    if (fogStatus(frame.fog, c.q, c.r) === 'visible') fog.visible.add(k);
  }
  const part = `:${shown.size}`;
  return {
    ...frame,
    fog,
    fogSignature: `part:${fogSignature(fog, frame.cells)}`,
    cities: frame.cities.filter(has),
    units: frame.units.filter(u => has(u) || keep?.has(u.id)),
    camps: (frame.camps || []).filter(has),
    campsSignature: `${frame.campsSignature}${part}`,
    resources: (frame.resources || []).filter(has),
    resourcesSignature: `${frame.resourcesSignature}${part}`,
    works: new Map([...(frame.works || [])].filter(([k]) => shown.has(k))),
    worksSignature: `${frame.worksSignature}${part}`,
  };
}

// While somebody walks: the rules see all of the way at once, but the land comes
// out of the fog as the walkers get to it, a few hexes per frame.
export const PER_STEP = 8;
const EYES = 3; // how far around a walker, in hexes

export function createEscort() {
  let shown = new Set();
  let mapVersion = null;
  let signature = null;
  return {
    // walkers: [{ id, q, r }], where each one is drawn right now. Returns the frame
    // to draw: as it is when nobody walks.
    follow(frame, walkers) {
      const all = () => {
        if (frame.mapVersion !== mapVersion || frame.fogSignature !== signature) {
          mapVersion = frame.mapVersion;
          signature = frame.fogSignature;
          shown = new Set(frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown').map(c => key(c.q, c.r)));
        }
        return frame;
      };
      if (!walkers.length || frame.mapVersion !== mapVersion || frame.fogSignature === signature) return all();
      const known = frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown');
      const fresh = known.filter(c => !shown.has(key(c.q, c.r)));
      if (!fresh.length) return all();
      const far = c => Math.min(...walkers.map(w => hexDistance(c.q, c.r, w.q, w.r)));
      const now = fresh.map(c => ({ c, d: far(c) })).filter(({ d }) => d <= EYES).sort((a, b) => a.d - b.d).slice(0, PER_STEP);
      if (now.length === fresh.length) return all();
      for (const { c } of now) shown.add(key(c.q, c.r));
      return partOf(frame, known, shown, new Set(walkers.map(w => w.id)));
    },
  };
}

export function createUncover() {
  let shown = new Set();
  let mapVersion = null;
  let batch = FIRST;

  return {
    // frame: a FrameModel. from: the hex in the middle of the view, { x, y }
    // like the cells of the frame. lastMs: how long the last frame took.
    // Returns { frame, more }: more is true while there is land to uncover.
    slice(frame, { from = { x: 0, y: 0 }, lastMs = 0 } = {}) {
      const known = frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown');
      const fresh = known.filter(c => !shown.has(key(c.q, c.r)));
      const all = () => {
        shown = new Set(known.map(c => key(c.q, c.r)));
        batch = FIRST;
        return { frame, more: false };
      };
      if (frame.mapVersion !== mapVersion || !shown.size) {
        mapVersion = frame.mapVersion;
        return all();
      }
      const going = batch !== FIRST;
      if (fresh.length <= (going ? batch : AT_ONCE)) return all();
      if (going) {
        // Still slow with the fewest hexes: the time goes into the frame and
        // not into the new land, so many small slices would only make the
        // wait longer. The rest comes in one go.
        if (lastMs > SLOW && batch === FEWEST) return all();
        batch = lastMs > SLOW ? Math.max(FEWEST, batch >> 1) : lastMs < QUICK ? batch * 2 : batch;
      } else batch = FIRST + 1;
      const far = c => (c.x - from.x) ** 2 + (c.y - from.y) ** 2;
      fresh.sort((a, b) => far(a) - far(b));
      for (const c of fresh.slice(0, batch)) shown.add(key(c.q, c.r));
      return { more: true, frame: partOf(frame, known, shown) };
    },
  };
}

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

// The fog with only the hexes in `shown` (keys) out of it.
function fogOf(frame, known, shown) {
  const fog = { ...frame.fog, visible: new Set(), seen: new Set() };
  for (const c of known) {
    const k = key(c.q, c.r);
    if (!shown.has(k)) continue;
    fog.seen.add(k);
    if (fogStatus(frame.fog, c.q, c.r) === 'visible') fog.visible.add(k);
  }
  return { fog, fogSignature: `part:${fogSignature(fog, frame.cells)}` };
}

// The frame with only the hexes in `shown` (keys) out of the fog, and nothing on
// the others but the units in `keep` (ids). fogs: what fogOf gave.
function partOf(frame, shown, fogs, keep = null) {
  const has = item => shown.has(key(item.q, item.r));
  const part = `:${shown.size}`;
  return {
    ...frame,
    ...fogs,
    cities: frame.cities.filter(has),
    units: frame.units.filter(u => has(u) || keep?.has(u.id)),
    herds: (frame.herds || []).filter(has),
    // A place under the paper still has its birds.
    places: (frame.places || []).filter(place => place.stage === 'hidden' || has(place)),
    placesSignature: `${frame.placesSignature || ''}${part}`,
    camps: (frame.camps || []).filter(has),
    campsSignature: `${frame.campsSignature}${part}`,
    resources: (frame.resources || []).filter(has),
    resourcesSignature: `${frame.resourcesSignature}${part}`,
    works: new Map([...(frame.works || [])].filter(([k]) => shown.has(k))),
    worksSignature: `${frame.worksSignature}${part}`,
  };
}

// While somebody walks: the rules see all of the way at once, but the land comes
// out of the fog as the walkers get to it. The ground of every new hex, and of those
// around it, is shaped again, so they come a few at a time, side by side, and not in
// every frame: fewer when the last ones took long (mountains do), more when not.
export const PER_STEP = 4;
const FIRST_STEP = 3;
const EVERY = 2;
const LONG = 20; // ms
const SHORT = 9;
const EYES = 3; // how far around a walker, in hexes
// More than this at once is not the doing of a walk (createUncover takes care).
const TOO_MANY = 90;

export function createEscort() {
  let shown = new Set();
  let mapVersion = null;
  let signature = null;
  let been = new Map(); // the hexes the walkers were seen in, while land is waiting
  let wait = 0;
  let step = FIRST_STEP;
  let going = false;
  let cut = null; // the fog of the last frame, while nothing new comes out of it
  return {
    // True while there is land left to show, also after the walk.
    get going() { return going; },
    // How long it took to draw what was new in the last frame.
    took(ms) {
      if (ms > LONG) step = Math.max(1, step - 1);
      else if (ms < SHORT) step = Math.min(PER_STEP, step + 1);
    },
    // walkers: [{ id, q, r }], where each one is drawn right now. Returns the frame
    // to draw: as it is when nobody walks.
    follow(frame, walkers) {
      const all = () => {
        if (frame.mapVersion !== mapVersion || frame.fogSignature !== signature) {
          mapVersion = frame.mapVersion;
          signature = frame.fogSignature;
          shown = new Set(frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown').map(c => key(c.q, c.r)));
        }
        been.clear();
        going = false;
        return frame;
      };
      if ((!walkers.length && !going) || frame.mapVersion !== mapVersion || frame.fogSignature === signature) return all();
      const known = frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown');
      const fresh = known.filter(c => !shown.has(key(c.q, c.r)));
      if (!fresh.length || fresh.length > TOO_MANY) return all();
      going = true;
      for (const w of walkers) been.set(key(w.q, w.r), w);
      wait -= 1;
      if (wait <= 0) {
        // The nearest to the way so far, and those beside it: neighbours share work.
        const eyes = [...been.values()];
        const far = c => Math.min(...eyes.map(w => hexDistance(c.q, c.r, w.q, w.r)));
        const near = fresh.map(c => ({ c, d: far(c) })).filter(({ d }) => !walkers.length || d <= EYES).sort((a, b) => a.d - b.d).map(({ c }) => c);
        const [first] = near;
        const now = near.sort((a, b) => hexDistance(a.q, a.r, first.q, first.r) - hexDistance(b.q, b.r, first.q, first.r)).slice(0, step);
        if (now.length === fresh.length) return all();
        for (const c of now) shown.add(key(c.q, c.r));
        if (now.length) wait = EVERY;
      }
      const id = `${frame.fogSignature}:${shown.size}`;
      if (cut?.id !== id) cut = { id, fogs: fogOf(frame, known, shown) };
      return partOf(frame, shown, cut.fogs, new Set(walkers.map(w => w.id)));
    },
  };
}

export function createUncover() {
  let shown = new Set();
  let mapVersion = null;
  let signature = null; // of the last fog that was shown whole
  let batch = FIRST;

  return {
    // frame: a FrameModel. from: the hex in the middle of the view, { x, y }
    // like the cells of the frame. lastMs: how long the last frame took.
    // Returns { frame, more }: more is true while there is land to uncover.
    slice(frame, { from = { x: 0, y: 0 }, lastMs = 0 } = {}) {
      if (frame.mapVersion === mapVersion && frame.fogSignature === signature) return { frame, more: false };
      const known = frame.cells.filter(c => fogStatus(frame.fog, c.q, c.r) !== 'unknown');
      const fresh = known.filter(c => !shown.has(key(c.q, c.r)));
      const all = () => {
        shown = new Set(known.map(c => key(c.q, c.r)));
        signature = frame.fogSignature;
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
      return { more: true, frame: partOf(frame, shown, fogOf(frame, known, shown)) };
    },
  };
}

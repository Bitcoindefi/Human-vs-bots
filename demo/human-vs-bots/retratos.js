/**
 * Living portraits, the side of the page: which face goes with a unit, a city,
 * a building or a rival, in what mood, and the canvas where it shows. It never
 * touches three.js: retratos3d.js draws, and only render3d.js loads it. Where
 * nobody draws in 3D (the 2D view, no WebGL) it shows printed sheets instead
 * (retratos-hojas.js).
 */

import { chance, DRAWINGS } from './gestos.js';
import { townSize } from './caserio.js';
import { modelIdFor } from './model-manifest.js';
import { animates, resolveMotion } from './motion.js';
import { drawSheet } from './retratos-hojas.js';
import { drawSeal, SEAL_SECONDS } from './retratos-sello.js';
import { motionFromUrl, safeStorage, SETTINGS_KEYS } from './settings.js';

// ---- Who is who ------------------------------------------------------------------

/** The people of each trade, in the order they appear. */
export const TRADES = Object.freeze({ settler: ['alba', 'tomas'], worker: ['ines', 'bruno'] });

/** The four rivals, one per way of playing. */
export const RIVALS = Object.freeze(['balanced', 'aggressive', 'defensive', 'swarm']);

const MACHINES = new Set(['unit-seeder', 'unit-digger', ...RIVALS]);
const ROBOTS = new Set(['unit-robot', 'unit-mk2', 'unit-sentinel']);
/** Whether it is one of the robots, which have the head of their rival: 'unit-mk2-swarm'. */
export const isRobot = subject => ROBOTS.has(String(subject).split('-', 2).join('-'));

/** True for what is printed on dark plate, which fills its square; people have no background. */
export const isMachine = subject => MACHINES.has(subject) || isRobot(subject) || String(subject).startsWith('city-bot');

// Who holds which face. A new person takes the face with fewest living owners,
// so none repeats until the third one of a trade.
const faces = new Map(); // unit id -> { unit, trade, face }

function faceOf(unit, trade) {
  const known = faces.get(unit.id);
  if (known?.unit === unit) return known.face;
  if (known) faces.clear(); // ids start again with every match
  const owners = Object.fromEntries(TRADES[trade].map(face => [face, 0]));
  let last = null;
  for (const [id, held] of faces) {
    if (held.unit.alive === false || !(held.unit.hp > 0)) faces.delete(id);
    else if (held.trade === trade) {
      owners[held.face] += 1;
      last = held.face;
    }
  }
  const least = Math.min(...Object.values(owners));
  const free = TRADES[trade].filter(face => owners[face] === least);
  const face = free.find(name => name !== last) || free[0];
  faces.set(unit.id, { unit, trade, face });
  return face;
}

/**
 * The subject of a unit, a city or something a city can build: 'alba', 'bruno',
 * 'ines', 'tomas', the name of its model, or the id of a building. `side` tells
 * whose a production option is. A city that says how many live in it is drawn as
 * it stands ('city-human-1-gl': a town with a grain store and an archive). The
 * herds of fauna.js ({ kind, size }) and the places of lugares.js ({ kind, tale })
 * have theirs: herdSubject and placeSubject.
 */
export function subjectOf(unit, side = 'human') {
  if (!unit) return null;
  if (typeof unit === 'string') return unit;
  if (unit.person) return unit.person;
  if (unit.kind === 'building' || unit.kind === 'project') return unit.buildingId || unit.id;
  if (unit.type === 'city' || (unit.owner && !unit.unitType)) return citySubject(unit);
  const kind = unit.kind === 'unit' || !unit.kind ? side : unit.kind;
  if (kind === 'human' && TRADES[unit.unitType]) {
    return Number.isFinite(unit.id) ? faceOf(unit, unit.unitType) : TRADES[unit.unitType][0];
  }
  const own = OWN_FACE[unit.unitType] || modelIdFor({ kind, unitType: unit.unitType });
  return ROBOTS.has(own) ? `${own}-${foe}` : own;
}

// The rival of this match. Its robots have its face.
let foe = RIVALS[0];
/** Says who the robots play for; render.js does, with every frame. */
export function setFoe(style) {
  if (RIVALS.includes(style)) foe = style;
  return foe;
}

// They share a model with another one, and not a face.
const OWN_FACE = { tank: 'unit-tank', robot_mk2: 'unit-mk2', sentinel: 'unit-sentinel' };

/** The letter of each building in the name of a city's portrait, in this order. */
export const BUILT = Object.freeze({ granary: 'g', walls: 'w', library: 'l', market: 'm', workshop: 'k', datahall: 'd', beacon: 'b' });

function citySubject(city) {
  const model = modelIdFor({ type: 'city', owner: city.owner });
  if (city.pop == null) return `${model}-2`;
  const built = Object.keys(BUILT).filter(id => (city.buildings || []).includes(id)).map(id => BUILT[id]).join('');
  return `${model}-${townSize(city)}${built ? `-${built}` : ''}`;
}

/** The face of a herd: 'herd-guanaco', or 'herd-guanaco-human' once it belongs to somebody. */
export const herdSubject = ({ kind, home = null, by = null, tame = home == null ? null : by }) => `herd-${kind}${tame ? `-${tame}` : ''}`;

/** The face of a place, with the thing its tale left there: 'place-ruin-well'. */
export const placeSubject = ({ kind, tale }) => `place-${kind}${tale ? `-${tale}` : ''}`;

/** How a herd is: scared, the last ones of it, or calm. */
export const herdMood = ({ fear = 0, size = 3 }) => (fear > 1 ? 'hit' : size <= 2 ? 'weak' : 'calm');

/** How a place stands: 'calm' while nobody has seen to it, then 'lit' or 'done'. */
export const placeMood = ({ state, stage, lit = stage === 'lit' }) => (state === 'done' || stage === 'spent' || stage === 'lit' ? (lit ? 'lit' : 'done') : 'calm');

/** 'calm' | 'chosen' | 'work' | 'hit' | 'weak' | 'think' | 'fallen', for a unit or a city. */
export function moodOf(unit) {
  if (!unit) return 'calm';
  if (unit.owner && !unit.unitType) return unit.siege ? 'hit' : unit.selected ? 'chosen' : 'calm';
  if (unit.alive === false || unit.hp <= 0) return 'fallen';
  const share = unit.hpPct ?? (unit.hpMax > 0 ? unit.hp / unit.hpMax : 1);
  if (share < 0.35) return 'weak';
  if (unit.task || unit.working || unit.stays) return 'work';
  return unit.selected ? 'chosen' : 'calm';
}

// ---- Mounted portraits -------------------------------------------------------------

export const MOODS = Object.freeze(['calm', 'chosen', 'work', 'hit', 'weak', 'think', 'fallen', 'talk', 'cheer', 'lit', 'done']);

const HIT_MS = 900; // a blow passes; a siege stays
const MAX_SIDE = 640;
const SHARP_SIDE = 640; // bigger faces are drawn once per pixel, not twice
// The drawing that stands for a mood when nothing moves.
const POSED_AT = { calm: 0, chosen: 1.2, work: 0.7, hit: 0.1, weak: 0.9, think: 0.5, fallen: 4, talk: 0.1, cheer: 0.2, lit: 0.4, done: 2 };

const slots = new Set();
// The last picture of each one: a new portrait of theirs starts with it, not empty.
const lastSeen = new Map();
let count = 0;

let readMotion = () => {
  let stored = null;
  let reducedMotion = false;
  try { stored = safeStorage(() => window.localStorage).get(SETTINGS_KEYS.motion); } catch { stored = null; }
  try { reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { reducedMotion = false; }
  return resolveMotion({ url: motionFromUrl(globalThis.location?.search), stored, reducedMotion, automated: !!globalThis.navigator?.webdriver });
};
let motionOn = true;
let motionReadAt = -Infinity;

/** The page can hand over its own motion setting: followMotion(() => 'full' | 'fast' | 'off'). */
export function followMotion(read) {
  readMotion = read;
  motionReadAt = -Infinity;
  wake();
}

function moves(now) {
  if (now - motionReadAt > 700) {
    motionReadAt = now;
    motionOn = animates(readMotion());
  }
  return motionOn;
}

// How the page is doing, from the time between frames. When it falls behind the
// portraits give way first: eight simpler drawings a second under 48 frames, and
// none under 25. A screen that is held at 30 to save power keeps its faces alive.
const pace = { from: 0, frames: 0, last: 0, good: 0, ease: 0 };
const PACE_MS = 2000;

function measure(now) {
  const gap = now - pace.last;
  pace.last = now;
  if (gap > 250) { // another tab, or the loop was asleep
    pace.from = now;
    pace.frames = 0;
    return;
  }
  pace.frames += 1;
  if (now - pace.from < PACE_MS) return;
  const each = (now - pace.from) / pace.frames;
  pace.from = now;
  pace.frames = 0;
  if (each > (pace.ease ? 40 : 20.8)) {
    pace.ease = Math.min(2, pace.ease + 1);
    pace.good = 0;
  } else if (pace.ease && each < (pace.ease === 2 ? 34 : 20.2)) {
    pace.good += 1;
    if (pace.good < 3) return;
    pace.ease -= 1;
    pace.good = 0;
  } else {
    pace.good = 0;
  }
}

/** 0: every drawing; 1: eight simpler drawings a second; 2: still. For tests and tools. */
export const easing = () => pace.ease;

// Under the menu or off the screen a portrait rests.
function inView(node, canvas, covered) {
  if (!canvas.isConnected) return false;
  if (canvas.checkVisibility && !canvas.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return false;
  const box = canvas.getBoundingClientRect();
  if (!box.width || box.right <= 0 || box.bottom <= 0 || box.left >= window.innerWidth || box.top >= window.innerHeight) return false;
  if (covered) return true;
  const x = Math.min(window.innerWidth - 1, Math.max(0, box.left + box.width / 2));
  const y = Math.min(window.innerHeight - 1, Math.max(0, box.top + box.height / 2));
  const over = document.elementFromPoint(x, y)?.closest('aside, dialog, [role="dialog"], [aria-modal="true"]');
  return !over || over.contains(node);
}

function createSlot(node, { subject, mood = 'calm', px = 96, live = true, progress = 0 }) {
  const canvas = document.createElement('canvas');
  const machine = isMachine(subject);
  const side = Math.max(16, Math.min(MAX_SIDE, 2 * Math.round(px * Math.min(2, window.devicePixelRatio || 1) / 2)));
  canvas.width = side;
  canvas.height = side;
  canvas.className = 'portrait';
  canvas.dataset.subject = subject;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { display: 'block', width: `${px}px`, height: `${px}px`, pointerEvents: 'none' });
  node.appendChild(canvas);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (lastSeen.has(subject)) ctx.drawImage(lastSeen.get(subject), 0, 0, side, side);
  const offset = chance(count++, 3) * 40; // two copies of a face do not move together
  const point = node.closest('button, a, label') || node;
  let base = mood === 'hit' ? 'calm' : mood; // where a blow leaves it
  let current = mood;
  let since = performance.now();
  let drawn = NaN; // the drawing on the canvas, counted from the start of the mood
  let pointed = false;
  let seen = false;
  let own = false; // it has a picture of its own size, and not the last one of theirs made bigger
  let lookedAt = -Infinity;
  let lostAt = 0;
  let waitUntil = 0;
  let gone = false;

  const enter = () => { pointed = true; wake(); };
  const leave = () => { pointed = false; drawn = NaN; wake(); };
  if (!live) {
    point.addEventListener('pointerenter', enter);
    point.addEventListener('pointerleave', leave);
  }

  // A city that falls changes its flag; everybody else gets a stamp.
  const seal = age => { if (!subject.startsWith('city-')) drawSeal(ctx, side, { machine, low: machine || subject === 'unit-car' }, age); };

  const passes = () => current === 'hit' && !subject.startsWith('city-');

  function set(next, now = performance.now()) {
    if (next === current) return;
    current = next;
    since = now;
    drawn = NaN;
    canvas.dataset.mood = next;
  }
  canvas.dataset.mood = current;

  const slot = {
    px,
    subject,
    canvas,
    moving: false,
    born: since,
    look(now) {
      if (now - lookedAt > (seen ? 500 : 80)) {
        lookedAt = now;
        // Whoever changes behind a sheet is drawn once all the same: it shows through.
        seen = inView(node, canvas, !own);
        if (canvas.isConnected) lostAt = 0;
        else if (!lostAt) lostAt = now;
        else if (now - lostAt > 30000) slot.remove(); // thrown away without a goodbye
      }
      return seen;
    },
    /** What to draw now, or null: { slot, subject, mood, seconds, progress, size, sharp, late }. */
    order(now) {
      if (passes() && now - since > HIT_MS) set(base, now);
      const age = Math.max(0, now - since) / 1000;
      const settled = current === 'fallen' && age > SEAL_SECONDS;
      const alive = moves(now) && pace.ease < 2 && !settled && (live || pointed || current !== 'calm');
      const rate = pace.ease ? 8 : machine ? DRAWINGS.machine : DRAWINGS.people;
      slot.moving = alive;
      const turn = alive ? Math.floor(age * rate) : -1;
      if (turn === drawn) return null;
      return {
        slot, subject, mood: current, progress, turn,
        seconds: alive ? turn / rate + (current === 'calm' ? offset : 0) : POSED_AT[current] ?? 0,
        age: alive ? age : POSED_AT[current] ?? 0,
        size: side,
        sharp: side <= SHARP_SIDE && !pace.ease,
        late: Number.isNaN(drawn) ? Infinity : turn - drawn,
      };
    },
    taken(order) { drawn = order.turn; },
    /** A picture from the 3D side: { data } of side x side pixels. */
    show(pixels, order) {
      if (gone || pixels.width !== side) return;
      ctx.putImageData(pixels, 0, 0);
      own = true;
      if (order.mood === 'fallen') seal(order.age);
      else lastSeen.set(subject, canvas);
    },
    /** The model is not loaded yet: the printed sheet serves until then. */
    wait(now) {
      waitUntil = now + 500;
      drawn = NaN;
    },
    waiting: now => now < waitUntil,
    sheet(order) {
      if (!drawSheet(ctx, side, order, px)) {
        drawn = NaN; // the file is on its way
        return;
      }
      // The 3D side is still to come: this one was only the printed sheet.
      own = !desk.painter;
      if (order.mood === 'fallen') seal(order.age);
    },
    /** A new mood; `built` (0 to 1) is how far along a building is. */
    mood(name, built = progress) {
      const next = MOODS.includes(name) ? name : 'calm';
      if (built !== progress) {
        progress = built;
        drawn = NaN;
      }
      if (next !== 'hit' || subject.startsWith('city-')) base = next;
      set(next);
      wake();
    },
    remove() {
      gone = true;
      slots.delete(slot);
      canvas.remove();
      point.removeEventListener('pointerenter', enter);
      point.removeEventListener('pointerleave', leave);
    },
  };
  return slot;
}

// ---- The desk: whose turn it is ------------------------------------------------------

let handle = 0;
let sleeping = 0;
let lastPaint = -Infinity;
let lastTurn = -Infinity;

/** Between this side and retratos3d.js. painter: { step(now), waiting } while a 3D board is up. */
export const desk = {
  painter: null,
  painted(now) { lastPaint = now; },
  /** The portrait that has waited longest for a new drawing, or null: never two in the same frame. */
  next(now) {
    if (Math.abs(now - lastTurn) < 6) return null;
    let best = null;
    for (const slot of slots) {
      if (slot.waiting(now) || !slot.look(now)) continue;
      const order = slot.order(now);
      if (order && (!best || order.late > best.late)) best = order;
    }
    if (!best) return null;
    lastTurn = now;
    best.slot.taken(best);
    return best;
  },
};

function wake() {
  if (handle || !slots.size) return;
  clearTimeout(sleeping);
  sleeping = 0;
  handle = requestAnimationFrame(turn);
}

function turn() {
  handle = 0;
  const now = performance.now();
  measure(now);
  // The board draws one in each of its frames; this fills the ones it skips.
  if (desk.painter && now - lastPaint > 24) desk.painter.step(now);
  let busy = !!desk.painter?.waiting;
  for (const slot of slots) {
    if (!slot.look(now)) {
      busy ||= now - slot.born < 1000; // a card is placed a frame after it is made
      continue;
    }
    const order = slot.order(now);
    if (!order) {
      busy ||= slot.moving || slot.waiting(now);
      continue;
    }
    busy = true;
    if (!desk.painter || slot.waiting(now)) {
      slot.taken(order);
      slot.sheet(order);
    }
  }
  if (busy) wake();
  else if (slots.size) sleeping ||= setTimeout(() => { sleeping = 0; wake(); }, 250);
}

/**
 * Puts a portrait in a node. subject: see subjectOf, or a rival; px: its side in
 * CSS pixels; live: false keeps it still while it is calm, until it is pointed
 * at; progress: 0 to 1, how far along a building is (mood 'work').
 * Returns { mood(name, progress), remove() }.
 */
export function mount(node, options) {
  const slot = createSlot(node, options);
  slots.add(slot);
  wake();
  return { mood: slot.mood, remove: slot.remove, canvas: slot.canvas };
}

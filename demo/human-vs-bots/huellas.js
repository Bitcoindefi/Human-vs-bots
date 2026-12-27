// What the interface draws on the land: the route of the chosen unit, the edge of
// what it reaches today, the ring around it, the rings on what it can attack or
// claim, the flag at the end of the way and the cuts that count what a city under
// siege still holds. Pure: no DOM, no Three.js. The 3D board lays them on the
// ground (huellas3d.js) and the flat map paints them (render2d.js).
//
// Every mark is one cut of a gouge, ochre or paper with an ink rim: ochre alone
// cannot be seen on grass or sand.

import { hexDistance, key } from './hex.js';
import { cellPosition3d, clampRest, EDGE_DIRS, hexCorner } from './scene-layout.js';
import { pointOn, walkLine } from './motion.js';
import { t } from './textos.js';

export const PIGMENT = Object.freeze({
  ink: '#1d1a15',
  paper: '#ebe2cd',
  ochre: '#c99a2e',
  minio: '#a9341f',
  bottle: '#2f6b4f',
});
// No more marks than this at once: the ones that matter most come first.
export const MAX_MARKS = 240;

// The outline of a cut, from tip to tip: along (0 to 1) and across (-1 to 1).
export const CHIP = Object.freeze([[0, 0], [0.28, 1], [0.62, 0.9], [1, 0], [0.62, -0.8], [0.28, -1]].map(Object.freeze));

// In hex radii: how wide the marks are, and how far from the unit the route begins.
const WIDE = Object.freeze({ today: 0.165, later: 0.125, reach: 0.085, ring: 0.105, target: 0.12 });
export const RING = 0.52;
const CLEAR = 0.6;
// Where a hex radius takes fewer px than this there is one cut less per side and
// per step, or they would touch.
const SMALL = 44;

// The point a crossing bends toward: past a city a unit keeps to the side it
// stands on when it is in there.
export function pullAt(cityKeys, anchorOf) {
  return hex => (cityKeys?.has(key(hex.q, hex.r)) ? anchorOf(hex) : null);
}

// n cuts around a point, tip after tail.
function ring(id, at, radius, n, wide, tone, cover, turn = 0.06) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + turn;
    const b = a + ((Math.PI * 2) / n) * cover;
    return { key: `${id}:${i}`, order: i * 0.4, tone, wide, over: 0.22, about: at, x0: at.x + Math.cos(a) * radius, z0: at.z + Math.sin(a) * radius, x1: at.x + Math.cos(b) * radius, z1: at.z + Math.sin(b) * radius };
  });
}

// `per` cuts per hex along a walk line. from: way already behind the unit. today:
// how many hexes of the path it walks this turn. last: leave room for the flag.
function route(path, line, { from = 0, today = Infinity, last = true, order = 0, per = 3 }) {
  const out = [];
  for (let i = 0; i < path.length - 1; i++) {
    const start = line.middle[i];
    const way = line.middle[i + 1] - start;
    for (let j = 0; j < per; j++) {
      const d0 = start + (way * (j + 0.12)) / per;
      const d1 = start + (way * (j + 0.8)) / per;
      if (d0 < from || (last && d1 > line.length - 0.02)) continue;
      const a = pointOn(line, d0);
      const b = pointOn(line, d1);
      const now = i < today;
      out.push({ key: `way:${key(path[i].q, path[i].r)}>${key(path[i + 1].q, path[i + 1].r)}:${j}`, order: order + out.length, tone: now ? PIGMENT.ochre : PIGMENT.paper, wide: now ? WIDE.today : WIDE.later, over: 0.5, x0: a.x, z0: a.z, x1: b.x, z1: b.z });
    }
  }
  return out;
}

// The edge around some hexes: two cuts per side, just inside it.
function edge(hexes, per) {
  const inside = new Set(hexes.map(h => key(h.q, h.r)));
  const out = [];
  for (const h of hexes) {
    const { x, z } = cellPosition3d(h.q, h.r);
    EDGE_DIRS.forEach(([dq, dr], i) => {
      if (inside.has(key(h.q + dq, h.r + dr))) return;
      const a = hexCorner(x, z, i, 0.95);
      const b = hexCorner(x, z, i + 1, 0.95);
      for (let j = 0; j < per; j++) {
        const [t0, t1] = [(j + 0.2) / per, (j + 0.8) / per];
        out.push({ key: `edge:${key(h.q, h.r)}:${i}:${j}`, order: 0, tone: PIGMENT.paper, wide: WIDE.reach, over: 0.3, x0: a.x + (b.x - a.x) * t0, z0: a.z + (b.z - a.z) * t0, x1: a.x + (b.x - a.x) * t1, z1: a.z + (b.z - a.z) * t1 });
      }
    });
  }
  return out;
}

const steps = n => t('turns', { n });

// Everything to draw for a frame.
// spotOf(hex): where a unit stands in a hex, { x, z }. foot: where the chosen unit
// is drawn right now, and around: how far off its ring lies. walk: { path, line,
// d } while it is on its way. scale: CSS px per hex radius on the screen.
// Returns { marks, flag }: marks as { key, order, tone, wide, over, x0, z0, x1, z1 }
// in hex radii (over: how much of what stands in front of it a mark ignores; about:
// the point a ring goes round, so it stays level on a slope), and flag as
// { x, z, text } or null.
export function tracksOf(frame, { spotOf, foot = null, walk = null, pull = null, around = RING, scale = 60 }) {
  const h = frame.highlights || {};
  const chosen = frame.units.find(u => u.selected);
  const city = frame.cities.find(c => c.selected);
  const marks = [];
  let flag = null;
  const per = scale < SMALL ? 2 : 3;
  if (chosen) {
    const at = foot || spotOf(chosen);
    marks.push(...ring(`ring:${chosen.id}`, at, around, per * 4, WIDE.ring, PIGMENT.ochre, 0.76));
    if (walk) marks.push(...route(walk.path, walk.line, { from: walk.d + CLEAR, last: false, per }));
    const { trail } = frame;
    if (trail?.unitId === chosen.id && trail.path?.length > 1) {
      const goal = trail.path[trail.path.length - 1];
      const line = walkLine(trail.path, { from: spotOf(chosen), to: spotOf(goal), pull });
      marks.push(...route(trail.path, line, { from: walk ? 0.1 : CLEAR, today: trail.today, order: 3, per }));
      const end = line.points[line.points.length - 1];
      if (trail.turns > 0) flag = { x: end.x, z: end.z, text: steps(trail.turns) };
    }
  }
  if (city) {
    const at = cellPosition3d(city.q, city.r);
    marks.push(...ring(`city:${city.id}`, at, 0.84, 18, WIDE.ring, PIGMENT.ochre, 0.7));
  }
  const target = (id, list, tone, radius, n) => {
    for (const hex of list || []) marks.push(...ring(`${id}:${key(hex.q, hex.r)}`, cellPosition3d(hex.q, hex.r), radius, n, WIDE.target, tone, 0.62));
  };
  target('hit', h.attack, PIGMENT.minio, 0.66, 9);
  target('siege', (h.move || []).filter(m => m.capture), PIGMENT.minio, 0.84, 12);
  target('claim', h.conquer, PIGMENT.ochre, 0.7, 6);
  // Where the keyboard points: a cut for every corner of the hex.
  if (h.cursor) marks.push(...ring(`cursor:${key(h.cursor.q, h.cursor.r)}`, cellPosition3d(h.cursor.q, h.cursor.r), 0.92, 6, WIDE.today, PIGMENT.paper, 0.46, Math.PI / 6 - 0.24));
  // The edge of the reach waits until the unit stands still, and gives way when
  // there is no room for all of it.
  const reach = chosen && !walk ? (h.move || []).filter(m => !m.capture) : [];
  if (reach.length) {
    const all = [...reach, chosen];
    const room = MAX_MARKS - marks.length;
    let sides = edge(all, per - 1);
    if (sides.length > room) sides = edge(all, 1);
    for (const m of sides) m.order = hexDistance(chosen.q, chosen.r, ...m.key.slice(5).split(':')[0].split(',').map(Number));
    marks.push(...sides);
  }
  marks.length = Math.min(marks.length, MAX_MARKS);
  return { marks, flag };
}

// ---- The flag and the cuts of a siege, in CSS px ------------------------------

const line = points => `M${points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`;

// One cut as an outline, from one tip to the other.
export function chipPath(x0, y0, x1, y1, wide) {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const long = Math.hypot(dx, dy) || 1;
  const [nx, ny] = [(-dy / long) * wide * 0.5, (dx / long) * wide * 0.5];
  return line(CHIP.map(([t, s]) => [x0 + dx * t + nx * s, y0 + dy * t + ny * s]));
}

export const FLAG_FONT = "20px Gubia, 'Trebuchet MS', sans-serif";

// The flag, with the foot of its pole at 0, 0 and up as negative y; it flies to the
// right, and mirrored when there is no room there. wide: how much room its words
// take. The outline is cut by hand: no side is square.
export function flagShape(wide) {
  const w = Math.round(wide) + 27;
  return {
    width: w + 4,
    height: 66,
    ink: [chipPath(0, 3, 2.6, -63, 6.5), line([[1.2, -65.4], [w * 0.45, -66.3], [w + 2.2, -64.8], [w - 5.6, -52.4], [w + 2.8, -38.2], [w * 0.5, -37], [2, -37.8]])],
    face: line([[4.6, -62.4], [w * 0.5, -63], [w - 2.6, -61.7], [w - 9.4, -52.2], [w - 2, -41], [4.9, -40.4]]),
    text: { x: 11, y: -44.6 },
  };
}

// The cuts that count how much a city still holds: full ones in green, spent ones
// only as an outline. Its box starts at 0, 0. Two rows when there are many.
export function siegeShape({ left, max }) {
  const n = Math.max(0, Math.min(24, Math.round(max)));
  const row = n > 12 ? Math.ceil(n / 2) : n;
  const cuts = Array.from({ length: n }, (_, i) => {
    const x = 6 + (i % row) * 7.5;
    const y = Math.floor(i / row) * 15;
    const wobble = ((i * 37) % 7) / 7;
    return { path: chipPath(x - 0.6 + wobble, y + 14.6 - wobble, x + 3.6 + wobble, y + 3.2 + wobble, 5.4), full: i < left };
  });
  const [w, h] = [row * 7.5 + 7, n > row ? 33 : 18];
  return { width: w, height: h, plate: line([[0.8, 0.6], [w * 0.6, 0], [w - 0.4, 1], [w, h - 0.8], [w * 0.4, h], [0, h - 0.6]]), cuts };
}

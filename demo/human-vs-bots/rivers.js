// Rivers: a quiet detail of the map, from high ground to the sea. Pure and
// deterministic: no DOM, no Three.js, no random numbers, no clock, and no
// effect on any rule.
//
// Only hexes the viewer knows are ever read. A river leaves a hex when all
// of that hex's neighbours are known, so what is drawn never says anything
// about an unknown hex, and a river only grows longer as the map opens up: it
// is never moved.
//
// The way down is a fixed value per hex: how many rows or columns it lies from
// the edge of the board (always sea) plus less than one step of chance. Every
// step goes to a lower value, so a river cannot run in a circle and always
// comes to the sea.

import { key } from './hex.js';
import { cellHash, EDGE_DIRS } from './scene-layout.js';

const SPRING_SHARE = 0.17;
// Fewer land hexes than this and it is a trickle, not worth a line.
export const RIVER_MIN = 3;
// Going over more high ground, or through dry land, is the second choice.
const RELUCTANCE = { hill: 2.4, desert: 0.7, plains: 0, forest: 0.15 };

function boardOf(cells) {
  const rows = new Map();
  let last = 0;
  for (const { q, r } of cells) {
    const row = rows.get(r);
    if (!row) rows.set(r, { from: q, to: q });
    else {
      row.from = Math.min(row.from, q);
      row.to = Math.max(row.to, q);
    }
    last = Math.max(last, r);
  }
  return { rows, last };
}

function level(board, q, r) {
  const row = board.rows.get(r);
  if (!row) return 0;
  return Math.min(r, board.last - r, q - row.from, row.to - q) + cellHash(q, r, 211) * 0.95;
}

// cells: the whole board, [{ q, r, terrain }]. isKnown(q, r): does the viewer
// know this hex. Returns [{ hexes: [{ q, r }], mouth }]: the land hexes from
// the spring down, and the sea hex it ends in ({ q, r }), or null while its way
// on is not known. Rivers that meet share the rest of their way: the later
// one ends in the first hex they have in common (joins: true).
export function riversOf(cells, isKnown = () => true) {
  const board = boardOf(cells);
  const known = new Map();
  for (const cell of cells) if (isKnown(cell.q, cell.r)) known.set(key(cell.q, cell.r), cell);
  const around = cell => EDGE_DIRS.map(([dq, dr]) => known.get(key(cell.q + dq, cell.r + dr)));

  const springs = [];
  for (const cell of known.values()) {
    if (cell.terrain !== 'hill') continue;
    const luck = cellHash(cell.q, cell.r, 212);
    if (luck > SPRING_SHARE) continue;
    const next = around(cell);
    if (next.some(n => !n || n.terrain === 'water')) continue;
    // One spring for each group of hills.
    if (next.some(n => n.terrain === 'hill' && cellHash(n.q, n.r, 212) < luck)) continue;
    springs.push({ cell, luck });
  }
  springs.sort((a, b) => a.luck - b.luck || a.cell.r - b.cell.r || a.cell.q - b.cell.q);

  // The way down from each hex, worked out alone: it does not depend on which
  // rivers there are.
  const wayDown = cell => {
    const next = around(cell);
    if (next.some(n => !n)) return null;
    const here = level(board, cell.q, cell.r);
    const cost = n => level(board, n.q, n.r) + (n.terrain === 'water' ? -9 : RELUCTANCE[n.terrain] ?? 0);
    return next.filter(n => n.terrain === 'water' || level(board, n.q, n.r) < here).sort((a, b) => cost(a) - cost(b) || a.r - b.r || a.q - b.q)[0] || null;
  };

  const taken = new Set();
  const out = [];
  for (const { cell } of springs) {
    const hexes = [];
    let at = cell;
    let mouth = null;
    let joins = false;
    while (at) {
      hexes.push({ q: at.q, r: at.r });
      if (taken.has(key(at.q, at.r))) {
        joins = true;
        break;
      }
      const next = wayDown(at);
      if (next?.terrain === 'water') {
        mouth = { q: next.q, r: next.r };
        break;
      }
      at = next;
    }
    if (hexes.length < (joins ? 2 : RIVER_MIN)) continue;
    for (const h of hexes) taken.add(key(h.q, h.r));
    out.push({ hexes, mouth, joins });
  }
  return out;
}

const centreOf = (q, r) => ({ x: Math.sqrt(3) * (q + r / 2), z: 1.5 * r });

// Where a river crosses the side between two hexes: near its middle, the same
// from both.
function crossing(a, b) {
  const p = centreOf(a.q, a.r);
  const n = centreOf(b.q, b.r);
  const [first, second] = a.q < b.q || (a.q === b.q && a.r < b.r) ? [a, b] : [b, a];
  const slide = (cellHash(first.q * 31 + second.q, first.r * 31 + second.r, 213) - 0.5) * 0.34;
  const along = first === a ? 1 : -1;
  return { x: (p.x + n.x) / 2 - ((n.z - p.z) / Math.sqrt(3)) * slide * along, z: (p.z + n.z) / 2 + ((n.x - p.x) / Math.sqrt(3)) * slide * along };
}

// The course of a river as points { x, z, width, alpha, q, r }, in hex radii,
// `steps` per hex. It bends around the middle of each hex, where units and
// cities stand; it starts thin and grows; an end that is not a mouth
// fades out. meet: where it runs into another river, for one that joins.
function riverCourse(river, steps, meet) {
  const { hexes, mouth, joins } = river;
  const out = [];
  const total = hexes.length;
  hexes.forEach((hex, i) => {
    const c = centreOf(hex.q, hex.r);
    const next = hexes[i + 1] || mouth;
    const last = i === total - 1;
    let from = i ? crossing(hexes[i - 1], hex) : null;
    let to = next ? crossing(hex, next) : null;
    const side = cellHash(hex.q, hex.r, 214) < 0.5 ? -1 : 1;
    const open = !to;
    // Straight across every side, so the pieces join without a corner.
    const away = other => {
      const p = centreOf(other.q, other.r);
      return { x: ((p.x - c.x) / Math.sqrt(3)) * 0.9, z: ((p.z - c.z) / Math.sqrt(3)) * 0.9 };
    };
    let start = null;
    let end = null;
    if (i) {
      const back = away(hexes[i - 1]);
      start = { x: -back.x, z: -back.z };
    }
    if (to) end = away(next);
    if (!from) {
      // The spring: at the foot of the peaks, a little to one side.
      from = { x: c.x + end.x * 0.42 - end.z * 0.22 * side, z: c.z + end.z * 0.42 + end.x * 0.22 * side };
      start = { x: end.x * 0.4, z: end.z * 0.4 };
    }
    if (open) {
      to = joins && meet ? meet : { x: c.x + (from.x - c.x) * 0.45, z: c.z + (from.z - c.z) * 0.45 };
      end = { x: (to.x - from.x) * 0.6, z: (to.z - from.z) * 0.6 };
    }
    const pieces = [];
    const chord = { x: to.x - from.x, z: to.z - from.z };
    if (i && !open) {
      // Around the middle of the hex, on the side it already leans to.
      const mid = { x: (from.x + to.x) / 2 - c.x, z: (from.z + to.z) / 2 - c.z };
      const off = Math.hypot(mid.x, mid.z);
      const len = Math.hypot(chord.x, chord.z) || 1;
      const way = off > 0.2 ? { x: mid.x / off, z: mid.z / off } : { x: (-chord.z / len) * side, z: (chord.x / len) * side };
      const k = Math.max(0.4, Math.min(off, 0.56));
      const via = { x: c.x + way.x * k, z: c.z + way.z * k };
      const half = { x: chord.x * 0.5, z: chord.z * 0.5 };
      pieces.push([from, start, via, half], [via, half, to, end]);
    } else pieces.push([from, start, to, end]);
    for (let s = i ? 1 : 0; s <= steps; s++) {
      const t = s / steps;
      const n = Math.min(pieces.length - 1, Math.floor(t * pieces.length));
      const [p, v, w, u] = pieces[n];
      const f = t * pieces.length - n;
      // Cubic Hermite from p (way v) to w (way u).
      const h1 = (1 + 2 * f) * (1 - f) * (1 - f);
      const h2 = f * (1 - f) * (1 - f);
      const h3 = f * f * (3 - 2 * f);
      const h4 = f * f * (f - 1);
      const run = i + t;
      out.push({
        x: p.x * h1 + v.x * h2 + w.x * h3 + u.x * h4,
        z: p.z * h1 + v.z * h2 + w.z * h3 + u.z * h4,
        width: 0.05 + 0.075 * Math.min(1, run / 6),
        alpha: Math.min(1, run / 0.6) * (last && open && !joins ? 1 - t : 1),
        q: hex.q,
        r: hex.r,
      });
    }
  });
  if (mouth) {
    const a = out[out.length - steps] || out[0];
    const b = out[out.length - 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    for (const [d, w, alpha] of [[0.08, 1.35, 0.85], [0.17, 1.9, 0]]) out.push({ x: b.x + ((b.x - a.x) / len) * d, z: b.z + ((b.z - a.z) / len) * d, width: b.width * w, alpha, q: mouth.q, r: mouth.r });
  }
  return out;
}

// The courses of all the rivers of riversOf, in the same order.
export function riverCourses(rivers, steps = 10) {
  const out = [];
  for (const river of rivers) {
    const end = river.hexes.at(-1);
    let meet = null;
    if (river.joins) {
      const there = out.flat().filter(p => p.q === end.q && p.r === end.r);
      const p = there[Math.floor(there.length / 2)];
      if (p) meet = { x: p.x, z: p.z };
    }
    out.push(riverCourse(river, steps, meet));
  }
  return out;
}

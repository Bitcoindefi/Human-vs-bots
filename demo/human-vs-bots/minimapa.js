/**
 * The little map: the island as somebody would print it on paper, ink and four
 * pigments, with what the player knows and nothing else. In the corner of the board
 * on a computer, and in the notebook everywhere. Touching it goes there.
 *
 * sheetFor, landOf and marksOf are pure (node tests cover them); drawMap paints on a
 * canvas what they say. The land is printed once and kept: only what moves is
 * painted again.
 */

import { decodeWork, roadLinks } from './terrain-work.js';
import { HEX_DIRS, hexToPixelRaw, key, pixelToHex } from './hex.js';
import { INKS, seedOf } from './piel.js';
import { gouge } from './iconos.js';

const SQRT3 = Math.sqrt(3);

/**
 * How the island lies on a sheet of w x h px: { size, w, h, at(q, r), hexAt(x, y),
 * world(x, y) }, size being the px of a hex radius. world takes a point of the board
 * in hex radii.
 */
export function sheetFor(cells, w, h, margin = 9) {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const cell of cells) {
    const p = hexToPixelRaw(cell.q, cell.r, 1);
    minX = Math.min(minX, p.x - SQRT3 / 2);
    maxX = Math.max(maxX, p.x + SQRT3 / 2);
    minY = Math.min(minY, p.y - 1);
    maxY = Math.max(maxY, p.y + 1);
  }
  if (!Number.isFinite(minX)) [minX, minY, maxX, maxY] = [0, 0, 1, 1];
  const size = Math.max(0.5, Math.min((w - margin * 2) / (maxX - minX), (h - margin * 2) / (maxY - minY)));
  const x0 = w / 2 - ((minX + maxX) / 2) * size;
  const y0 = h / 2 - ((minY + maxY) / 2) * size;
  const world = (x, y) => ({ x: x0 + x * size, y: y0 + y * size });
  return {
    size,
    w,
    h,
    world,
    at: (q, r) => { const p = hexToPixelRaw(q, r, 1); return world(p.x, p.y); },
    hexAt: (x, y) => pixelToHex((x - x0) / size, (y - y0) / size, 1),
  };
}

/** How tall a sheet as wide as w has to be for these cells. */
export function tallFor(cells, w, margin = 9) {
  const probe = sheetFor(cells, w, 1e6, margin);
  let top = Infinity;
  let bottom = -Infinity;
  for (const cell of cells) {
    const { y } = probe.at(cell.q, cell.r);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return Number.isFinite(top) ? Math.round(bottom - top + probe.size * 2 + margin * 2) : 0;
}

// The side of a hex that looks to HEX_DIRS[i], as its two corners in hex radii.
const SIDES = HEX_DIRS.map(([dq, dr]) => {
  const p = hexToPixelRaw(dq, dr, 1);
  const a = Math.atan2(p.y, p.x);
  return [a - Math.PI / 6, a + Math.PI / 6].map(angle => [Math.cos(angle), Math.sin(angle)]);
});

/**
 * What the player knows of the land, ready to print:
 *   { hexes: [{ q, r, terrain, dim }], coast, own, theirs, roads, fences }
 * dim: out of sight now. coast, own and theirs: sides of a hex, [q, r, i]. What
 * nobody has seen is not in it: that is blank paper.
 */
export function landOf(frame) {
  const { fog, works } = frame;
  const known = (q, r) => { const k = key(q, r); return !!frame.mapByKey[k] && (!fog || fog.seen.has(k)); };
  const hexes = [];
  const coast = [];
  const own = [];
  const theirs = [];
  const roads = [];
  const fences = [];
  for (const cell of frame.cells) {
    const { q, r, terrain, owner } = cell;
    if (!known(q, r)) continue;
    const k = key(q, r);
    hexes.push({ q, r, terrain, dim: !!fog && !fog.visible.has(k) });
    const work = decodeWork(works?.get(k));
    if (terrain === 'water' && !work.road) continue;
    // A road over the water is a bridge.
    if (work.road) roads.push({ q, r, links: roadLinks(q, r, (a, b) => (works.get(key(a, b)) || '').includes('r')).filter(i => i < 3) });
    if (work.improvement === 'fence') fences.push({ q, r, links: roadLinks(q, r, (a, b) => (works.get(key(a, b)) || '').includes('e')).filter(i => i < 3) });
    if (terrain === 'water') continue;
    HEX_DIRS.forEach(([dq, dr], i) => {
      const next = frame.mapByKey[key(q + dq, r + dr)];
      if (!next || (known(q + dq, r + dr) && next.terrain === 'water')) coast.push([q, r, i]);
      if ((owner === 'human' || owner === 'bot') && next?.owner !== owner) (owner === 'human' ? own : theirs).push([q, r, i]);
    });
  }
  return { hexes, coast, own, theirs, roads, fences };
}

/**
 * What stands on the land, from the bottom up: [{ kind, q, r, ... }]. kind: 'place'
 * (done), 'camp', 'sign', 'flag', 'tower', 'city' (side, pop), 'unit' (side,
 * selected), 'aim' (where somebody asked to go). Only what the frame of the board shows, which is what the player knows.
 */
export function marksOf(frame) {
  const out = [];
  for (const [k, code] of frame.works || []) if (code.includes('t')) { const [q, r] = k.split(',').map(Number); out.push({ kind: 'tower', q, r }); }
  // The ones nobody has come upon yet are only birds in the sky (paisaje.js).
  for (const place of frame.places || []) if (place.stage !== 'hidden') out.push({ kind: 'place', q: place.q, r: place.r, done: place.stage !== 'open' });
  for (const camp of frame.camps || []) out.push({ kind: 'camp', q: camp.q, r: camp.r });
  for (const mark of frame.signs || []) out.push({ kind: mark.flag ? 'flag' : 'sign', q: mark.q, r: mark.r });
  for (const city of frame.cities) out.push({ kind: 'city', q: city.q, r: city.r, side: city.owner, pop: city.pop });
  for (const unit of frame.units) {
    // Whoever is at home is with the city.
    if (!unit.onCity || unit.selected) out.push({ kind: 'unit', q: unit.q, r: unit.r, side: unit.kind, selected: unit.selected });
  }
  if (frame.aim) out.push({ kind: 'aim', q: frame.aim.q, r: frame.aim.r });
  return out;
}

// ---- The printing --------------------------------------------------------------------

// A chance that is always the same for the same hex.
const luck = (q, r, n) => (seedOf(`${q},${r}/${n}`) % 97) / 97;

const GROUND = { plains: INKS.work, forest: INKS.work, hill: INKS.hurt, desert: INKS.paper, water: INKS.calm };

function hexPath(c, { x, y }, size) {
  c.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    c.lineTo(x + Math.cos(a) * size, y + Math.sin(a) * size);
  }
  c.closePath();
}

function sides(c, sheet, list, inset = 1) {
  c.beginPath();
  for (const [q, r, i] of list) {
    const { x, y } = sheet.at(q, r);
    const [[ax, ay], [bx, by]] = SIDES[i];
    const s = sheet.size * inset;
    c.moveTo(x + ax * s, y + ay * s);
    c.lineTo(x + bx * s, y + by * s);
  }
  c.stroke();
}

function links(c, sheet, list) {
  c.beginPath();
  for (const { q, r, links: to } of list) {
    const a = sheet.at(q, r);
    if (!to.length) { c.moveTo(a.x - 0.5, a.y); c.lineTo(a.x + 0.5, a.y); }
    for (const i of to) {
      const b = sheet.at(q + HEX_DIRS[i][0], r + HEX_DIRS[i][1]);
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
    }
  }
  c.stroke();
}

// What every printed map has, seen or not: its frame with the marks of the scale,
// the folds of the paper and a rose where there is room for one.
function printSheet(c, sheet, land) {
  const { w, h } = sheet;
  const m = 2.5;
  c.strokeStyle = INKS.ink;
  c.lineWidth = 1;
  c.strokeRect(m, m, w - m * 2, h - m * 2);
  c.fillStyle = INKS.ink;
  const step = w / 14;
  for (let i = 0; i * step < w - m * 2; i += 2) {
    c.fillRect(m + i * step, m, Math.min(step, w - m * 2 - i * step), 2.2);
    c.fillRect(m + i * step, h - m - 2.2, Math.min(step, w - m * 2 - i * step), 2.2);
  }
  c.strokeStyle = INKS.hurt;
  c.lineWidth = 1.6;
  c.beginPath();
  for (const x of [w / 3, (w * 2) / 3]) { c.moveTo(x, m + 4); c.lineTo(x + 0.6, h - m - 4); }
  c.moveTo(m + 2, h / 2);
  c.lineTo(w - m - 2, h / 2 + 0.6);
  c.stroke();
  // The rose goes in the corner where nobody has been, if there is one left.
  const rad = Math.max(8, Math.min(17, w * 0.062));
  const near = ({ x, y }) => land.hexes.some(hex => { const p = sheet.at(hex.q, hex.r); return Math.hypot(p.x - x, p.y - y) < rad * 1.7; });
  const spot = [[1, 0], [1, 1], [0, 0], [0, 1]].map(([a, b]) => ({ x: a ? w - rad * 1.9 : rad * 1.9, y: b ? h - rad * 2 : rad * 2 })).find(at => !near(at));
  if (!spot) return;
  c.fillStyle = INKS.ink;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    const long = i === 0 ? rad * 1.25 : rad * 0.8;
    c.fill(new Path2D(gouge(spot.x, spot.y, spot.x + Math.sin(a) * long, spot.y - Math.cos(a) * long, rad * 0.42)));
  }
  c.strokeStyle = INKS.ink;
  c.lineWidth = 1;
  c.beginPath();
  c.arc(spot.x, spot.y, rad * 0.46, 0, Math.PI * 2);
  c.stroke();
}

/** Prints the land on a canvas context, in px of the sheet. */
export function printLand(c, sheet, land) {
  const { size } = sheet;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  printSheet(c, sheet, land);
  for (const { q, r, terrain } of land.hexes) {
    c.fillStyle = GROUND[terrain] || INKS.work;
    // A plate badly laid: the colour goes a little past its edge, or paper shows.
    hexPath(c, sheet.at(q, r), size * 1.04);
    c.fill();
  }
  // The cuts of the gouge: waves, trees, hills and sand.
  const cuts = { water: '', forest: '', hill: '', desert: '' };
  const w = Math.max(0.8, size * 0.17);
  for (const { q, r, terrain } of land.hexes) {
    if (!(terrain in cuts)) continue;
    const { x, y } = sheet.at(q, r);
    const s = size;
    const jog = (luck(q, r, 1) - 0.5) * s * 0.4;
    if (terrain === 'water') {
      if (luck(q, r, 2) < 0.42) cuts.water += gouge(x - s * 0.7, y + jog, x + s * 0.7, y + jog - s * 0.12, w);
    } else if (terrain === 'forest') {
      cuts.forest += tree(x - s * 0.34, y + s * 0.42 + jog * 0.4, s) + tree(x + s * 0.36, y + s * 0.2 - jog * 0.4, s);
    } else if (terrain === 'hill') {
      cuts.hill += gouge(x - s * 0.72, y + s * 0.42, x + jog * 0.3, y - s * 0.5, w * 1.5) + gouge(x + s * 0.72, y + s * 0.42, x + jog * 0.3, y - s * 0.5, w * 2.3);
    } else if (luck(q, r, 3) < 0.6) {
      cuts.desert += gouge(x - s * 0.36, y + jog, x - s * 0.02, y + jog - s * 0.06, w) + gouge(x + s * 0.12, y - jog + s * 0.3, x + s * 0.46, y - jog + s * 0.24, w);
    }
  }
  for (const [terrain, color] of [['water', INKS.off], ['desert', INKS.ochre], ['forest', INKS.bottle], ['hill', INKS.ink]]) {
    if (!cuts[terrain]) continue;
    c.fillStyle = color;
    c.fill(new Path2D(cuts[terrain]));
  }
  // What is out of sight is printed lighter.
  c.fillStyle = INKS.paper;
  c.globalAlpha = 0.34;
  for (const hex of land.hexes) {
    if (!hex.dim) continue;
    hexPath(c, sheet.at(hex.q, hex.r), size * 1.02);
    c.fill();
  }
  c.globalAlpha = 1;
  const line = (color, width, draw) => { c.strokeStyle = color; c.lineWidth = width; draw(); };
  line(INKS.ink, Math.max(1.2, size * 0.24), () => sides(c, sheet, land.coast));
  line(INKS.pencil, Math.max(0.9, size * 0.2), () => links(c, sheet, land.roads));
  line(INKS.ink, Math.max(1.4, size * 0.3), () => links(c, sheet, land.fences));
  line(INKS.paper, Math.max(0.8, size * 0.14), () => { c.setLineDash([size * 0.3, size * 0.3]); links(c, sheet, land.fences); c.setLineDash([]); });
  line(INKS.red, Math.max(1.3, size * 0.3), () => sides(c, sheet, land.theirs, 0.86));
  line(INKS.indigo, Math.max(1.3, size * 0.3), () => sides(c, sheet, land.own, 0.86));
}

function tree(x, y, s) {
  const f = n => n.toFixed(1);
  return `M${f(x - s * 0.28)},${f(y)}L${f(x + s * 0.02)},${f(y - s * 0.82)}L${f(x + s * 0.3)},${f(y - s * 0.04)}Z`;
}

const shape = (c, points, x, y, k) => {
  c.beginPath();
  for (const [a, b] of points) c.lineTo(x + a * k, y + b * k);
  c.closePath();
};
const HOUSE = [[-1, 1], [-1, -0.15], [-1.25, -0.15], [0.05, -1.25], [1.25, -0.1], [1, -0.1], [0.95, 1]];
const PLATE = [[-1.05, -1.05], [1.05, -1.05], [1.05, 1.05], [-1.05, 1.05]];
const DROP = [[-0.75, 0.6], [0, -0.95], [0.75, 0.55], [0, 0.95]];
const TOWER = [[-0.55, 1], [-0.32, -0.35], [-0.72, -0.4], [-0.62, -1.15], [0.62, -1.2], [0.72, -0.4], [0.32, -0.35], [0.55, 1]];
const PENNANT = [[0, -2.1], [1.7, -1.55], [0.05, -0.95]];
const BOARD = [[-1.1, -1.5], [1.15, -1.62], [1.1, -0.6], [-1.05, -0.5]];
const LOZENGE = [[0, -1.2], [1.1, 0], [0, 1.2], [-1.1, 0]];

// How big a mark is, in px, for hexes this size: it stays readable on a small sheet.
const markSize = size => Math.max(3, Math.min(8, size * 0.72));

/** Paints what stands on the land and the edge of what the board shows. */
export function paintMarks(c, sheet, marks, view = null) {
  const k = markSize(sheet.size);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const inked = (fill, line = INKS.ink, width = Math.max(1.1, k * 0.3)) => {
    c.strokeStyle = line;
    c.lineWidth = width * 2;
    c.stroke();
    c.fillStyle = fill;
    c.fill();
  };
  const pole = (x, y) => {
    c.strokeStyle = INKS.ink;
    c.lineWidth = Math.max(1.2, k * 0.34);
    c.beginPath();
    c.moveTo(x, y + k * 0.7);
    c.lineTo(x, y - k * 2);
    c.stroke();
  };
  for (const mark of marks) {
    const { x, y } = sheet.at(mark.q, mark.r);
    if (mark.kind === 'city') {
      const big = k * (mark.pop >= 10 ? 1.35 : mark.pop >= 5 ? 1.18 : 1);
      shape(c, mark.side === 'bot' ? PLATE : HOUSE, x, y, big * (mark.side === 'bot' ? 0.9 : 1));
      if (mark.side === 'bot') inked(INKS.watching, INKS.metal);
      else inked(INKS.indigo, INKS.paper, Math.max(1.3, k * 0.34));
    } else if (mark.kind === 'unit') {
      shape(c, mark.side === 'human' ? DROP : LOZENGE, x, y, k * (mark.selected ? 1.05 : 0.72));
      if (mark.side === 'human') inked(mark.selected ? INKS.ochre : INKS.indigo, mark.selected ? INKS.ink : INKS.paper);
      else inked(mark.side === 'bot' ? INKS.watching : INKS.red, INKS.metal);
    } else if (mark.kind === 'camp') {
      for (const [color, width] of [[INKS.paper, k * 0.95], [INKS.red, k * 0.5]]) {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        for (const [a, b] of [[-1, -1], [1, -1]]) { c.moveTo(x + a * k * 0.7, y + b * k * 0.7); c.lineTo(x - a * k * 0.7, y - b * k * 0.7); }
        c.stroke();
      }
    } else if (mark.kind === 'aim') {
      for (const [color, width] of [[INKS.paper, k * 0.95], [INKS.ink, k * 0.62], [INKS.ochre, k * 0.34]]) {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        c.arc(x, y, k * 1.75, 0, Math.PI * 2);
        c.stroke();
      }
    } else if (mark.kind === 'place') {
      shape(c, LOZENGE, x, y, k * 0.86);
      inked(mark.done ? INKS.paper : INKS.chosen);
    } else if (mark.kind === 'tower') {
      shape(c, TOWER, x, y, k * 0.95);
      inked(INKS.ink, INKS.paper);
    } else if (mark.kind === 'flag') {
      pole(x, y);
      shape(c, PENNANT, x, y, k);
      inked(INKS.ochre, INKS.ink, Math.max(0.9, k * 0.2));
    } else if (mark.kind === 'sign') {
      pole(x, y);
      shape(c, BOARD, x, y, k);
      inked(INKS.paper, INKS.ink, Math.max(0.9, k * 0.2));
    }
  }
  if (!view) return;
  c.save();
  c.beginPath();
  c.rect(3, 3, sheet.w - 6, sheet.h - 6);
  c.clip();
  // What the board shows now: a frame laid over the paper.
  for (const [color, width] of [[INKS.paper, 4], [INKS.ink, 1.8]]) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const p of view) { const { x, y } = sheet.world(p.x, p.y); c.lineTo(x, y); }
    c.closePath();
    c.stroke();
  }
  c.restore();
}

/**
 * The corners of what the board shows, in hex radii: camera is state.camera ({ x, y,
 * zoom } in world px), view the size of the board in CSS px; yaw and pitch, only in
 * relief. A leaning view sees further at the top than at the bottom.
 */
export function viewOnMap({ camera, view, hexSize, yaw = 0, pitch = Math.PI / 2 }) {
  const halfW = view.width / 2 / camera.zoom / hexSize;
  const halfH = view.height / 2 / camera.zoom / hexSize / Math.max(0.35, Math.sin(pitch));
  const lean = Math.cos(pitch) * 0.35;
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const [cx, cy] = [camera.x / hexSize, camera.y / hexSize];
  return [[-1 - lean, -1 - lean], [1 + lean, -1 - lean], [1 - lean, 1 - lean], [-1 + lean, 1 - lean]].map(([a, b]) => {
    const [x, y] = [a * halfW, b * halfH];
    return { x: cx + x * cos + y * sin, y: cy - x * sin + y * cos };
  });
}

// ---- On the page -----------------------------------------------------------------------

/**
 * A map on a canvas. go(hex, { done }) is called while the pointer goes over it, and
 * with done once it lets go. draw(frame, view, stamp) paints it again only when
 * something of it changed; stamp: a text that changes with the land.
 */
export function createMap(canvas, { go = () => {} } = {}) {
  let sheet = null;
  let printed = null;
  let landKey = '';
  let shownKey = '';
  let fitted = null; // the cells the sheet was laid for
  let [w, h] = [0, 0];

  // Asking a node for its size costs a layout, and this runs with every frame: the
  // canvas says when it changes.
  const measure = () => { [w, h, fitted] = [canvas.clientWidth, canvas.clientHeight, null]; };
  if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(canvas);

  function fit(cells) {
    if (!w || !h) measure();
    if (!w || !h) return false;
    if (fitted === cells) return true;
    fitted = cells;
    const dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    landKey = '';
    shownKey = '';
    sheet = { ...sheetFor(cells, w, h), dpr };
    return true;
  }

  let holding = false;
  const point = (event, done) => {
    if (!sheet) return;
    const box = canvas.getBoundingClientRect();
    go(sheet.hexAt(((event.clientX - box.left) / box.width) * sheet.w, ((event.clientY - box.top) / box.height) * sheet.h), { done });
  };
  canvas.addEventListener('pointerdown', event => {
    if (event.button) return;
    holding = true;
    try { canvas.setPointerCapture(event.pointerId); } catch { /* a pointer made by a test */ }
  });
  canvas.addEventListener('pointermove', event => { if (holding && event.pointerType === 'mouse') point(event, false); });
  canvas.addEventListener('pointerup', event => {
    if (!holding) return;
    holding = false;
    point(event, true);
  });
  canvas.addEventListener('pointercancel', () => { holding = false; });

  return {
    draw(frame, view, stamp) {
      if (!fit(frame.cells)) return;
      const { dpr } = sheet;
      const nextLand = `${stamp}|${w}x${h}@${dpr}`;
      if (nextLand !== landKey) {
        landKey = nextLand;
        shownKey = '';
        printed ||= document.createElement('canvas');
        printed.width = canvas.width;
        printed.height = canvas.height;
        const c = printed.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        printLand(c, sheet, landOf(frame));
      }
      const marks = marksOf(frame);
      const next = `${JSON.stringify(marks)}|${view ? view.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') : ''}`;
      if (next === shownKey) return;
      shownKey = next;
      const c = canvas.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.drawImage(printed, 0, 0);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintMarks(c, sheet, marks, view);
    },
  };
}

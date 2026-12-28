// The pieces of dressing.js and the mountains of ground.js on the flat map:
// small pictures of the shapes the 3D board uses, in the same places and the
// same colours, seen a little from the front so they read. Used by render2d.js.

import { COATS, SHAPES } from './dressing.js';
import { darken, mixColor } from './scene-layout.js';

const lighter = (color, t) => mixColor(color, '#fff6d8', t);

// Fills a closed shape given as x, y pairs.
function fill(c, color, points) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
}

function ball(c, color, x, y, rx, ry) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}

// Each draws a piece standing on (0, 0): w is half its width, h its height, and
// mirror 1 or -1. The light comes from the left, as on the 3D board.
const DRAW = {
  pine(c, w, h, color) {
    fill(c, '#5a4028', [-w * 0.13, 0, w * 0.13, 0, w * 0.13, -h * 0.2, -w * 0.13, -h * 0.2]);
    for (const [low, high, wide, light] of [[0.12, 0.6, 1, 0], [0.38, 0.82, 0.78, 0.08], [0.62, 1, 0.54, 0.16]]) {
      fill(c, darken(color, 0.32), [-w * wide, -h * low, w * wide, -h * low, 0, -h * high]);
      fill(c, lighter(color, light), [-w * wide, -h * low, w * wide * 0.12, -h * (low - 0.03), 0, -h * high]);
    }
  },
  leafy(c, w, h, color, mirror) {
    fill(c, '#5a4028', [-w * 0.12, 0, w * 0.12, 0, w * 0.08, -h * 0.4, -w * 0.08, -h * 0.4]);
    ball(c, darken(color, 0.3), w * 0.1, -h * 0.56, w * 0.95, h * 0.4);
    ball(c, color, -w * 0.08, -h * 0.62, w * 0.78, h * 0.36);
    ball(c, darken(color, 0.12), w * 0.5 * mirror, -h * 0.42, w * 0.46, h * 0.24);
    ball(c, lighter(color, 0.2), -w * 0.28, -h * 0.74, w * 0.36, h * 0.18);
  },
  boulder(c, w, h, color) {
    fill(c, darken(color, 0.3), [-w, 0, w, 0, w * 0.86, -h * 0.55, w * 0.3, -h, -w * 0.5, -h * 0.9, -w * 0.95, -h * 0.4]);
    fill(c, lighter(color, 0.12), [-w * 0.95, -h * 0.4, -w * 0.5, -h * 0.9, w * 0.3, -h, w * 0.05, -h * 0.5, -w * 0.4, -h * 0.25]);
  },
  shard(c, w, h, color, mirror) {
    for (const [x, tall, wide, lean] of [[-0.5, 0.45, 0.34, -0.2], [0.5, 0.62, 0.38, 0.22], [-0.02, 1, 0.48, 0.3]]) {
      const at = x * w * mirror;
      const top = at + lean * w * mirror;
      const half = wide * w * 0.75;
      fill(c, darken(color, 0.34), [at - half, 0, at + half, 0, top + half * 0.5, -h * tall, top - half * 0.45, -h * tall * 0.95]);
      fill(c, lighter(color, 0.12), [at - half, 0, at + half * 0.05, 0, top + half * 0.05, -h * tall * 0.93, top - half * 0.45, -h * tall * 0.95]);
    }
  },
  mesa(c, w, h, color) {
    fill(c, darken(color, 0.3), [-w, 0, w, 0, w * 0.82, -h * 0.72, -w * 0.82, -h * 0.72]);
    fill(c, color, [-w, 0, w * 0.1, 0, w * 0.08, -h * 0.72, -w * 0.82, -h * 0.72]);
    c.fillStyle = darken(color, 0.42);
    for (const y of [0.22, 0.48]) c.fillRect(-w * 0.93 + y * w * 0.16, -h * (y + 0.05), w * (1.86 - y * 0.32), h * 0.07);
    ball(c, lighter(color, 0.24), 0, -h * 0.74, w * 0.82, h * 0.24);
  },
  cactus(c, w, h, color, mirror) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const line = (style, wide, points) => {
      c.strokeStyle = style;
      c.lineWidth = wide;
      c.beginPath();
      for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
      c.stroke();
    };
    const arms = [[0, -h * 0.05, 0, -h * 0.95], [0, -h * 0.36, w * 0.75 * mirror, -h * 0.4, w * 0.75 * mirror, -h * 0.72], [0, -h * 0.5, -w * 0.7 * mirror, -h * 0.54, -w * 0.7 * mirror, -h * 0.82]];
    for (const [i, arm] of arms.entries()) line(darken(color, 0.3), w * (i ? 0.38 : 0.56), arm);
    for (const [i, arm] of arms.entries()) line(lighter(color, 0.08), w * (i ? 0.2 : 0.3), arm.map((v, k) => (k % 2 ? v : v - w * 0.07)));
    c.lineCap = 'butt';
  },
  arch(c, w, h, color) {
    const span = (tone, x) => {
      c.strokeStyle = tone;
      c.lineWidth = w * 0.34;
      c.beginPath();
      c.moveTo(-w * 0.76 + x, 0);
      c.quadraticCurveTo(-w * 0.7 + x, -h * 1.02, w * 0.1 + x, -h * 0.84);
      c.quadraticCurveTo(w * 0.72 + x, -h * 0.7, w * 0.76 + x, 0);
      c.stroke();
    };
    span(darken(color, 0.32), w * 0.05);
    c.save();
    c.translate(-w * 0.05, -h * 0.03);
    span(lighter(color, 0.1), 0);
    c.restore();
  },
  oak(c, w, h, color, mirror) {
    fill(c, '#5a4028', [-w * 0.2, 0, w * 0.2, 0, w * 0.1, -h * 0.5, -w * 0.1, -h * 0.5]);
    ball(c, darken(color, 0.32), w * 0.04, -h * 0.62, w * 0.98, h * 0.3);
    ball(c, color, -w * 0.08, -h * 0.7, w * 0.8, h * 0.28);
    ball(c, darken(color, 0.12), w * 0.52 * mirror, -h * 0.54, w * 0.42, h * 0.17);
    ball(c, lighter(color, 0.2), -w * 0.28, -h * 0.82, w * 0.4, h * 0.14);
  },
  scrub(c, w, h, color) {
    for (const [x, tall, light] of [[-0.75, 0.7, 0], [0.75, 0.65, 0], [-0.3, 0.95, 0.12], [0.32, 1, 0.12]]) fill(c, light ? lighter(color, light) : darken(color, 0.22), [w * x * 0.3 - w * 0.2, 0, w * x * 0.3 + w * 0.2, 0, w * x, -h * tall]);
  },
};

// Things stand taller here than from straight above.
const STANDS = 0.92;

// ---- The pieces, from a sheet -------------------------------------------------

// Every shape in every colour is drawn once, on one sheet per size on screen;
// the map is made of copies. Sizes in px per hex radius: a copy is never larger
// than its original, and at most half as large again smaller.
const SHEET_SIZES = [40, 60, 90, 135, 200, 300];
const DRAWN = 1.4; // the size of the pieces on the sheet
// What a picture takes around its foot, in half widths and heights.
const SIDE = 1.5;
const OVER = 1.1;
const UNDER = 0.5;
const PAD = 2;
const TURNS = new Set(['leafy', 'shard', 'cactus', 'oak']); // look another way when mirrored
const sheets = new Map(); // size -> { canvas, places }

const placeKey = (shape, color, mirror) => `${shape}${color}${TURNS.has(shape) ? mirror : 1}`;

function sheetFor(px) {
  const size = SHEET_SIZES.find(s => s >= px) || SHEET_SIZES.at(-1);
  if (sheets.has(size)) return sheets.get(size);
  const list = new Map();
  for (const coats of Object.values(COATS)) {
    for (const [shape, colors] of Object.entries(coats)) for (const color of colors) for (const mirror of [1, -1]) list.set(placeKey(shape, color, mirror), { shape, color, mirror });
  }
  // Row by row, the tall ones first.
  const items = [...list].map(([id, item]) => {
    const w = (SHAPES[item.shape].look ?? SHAPES[item.shape].reach) * DRAWN * size;
    const h = SHAPES[item.shape].tall * DRAWN * STANDS * size;
    return { id, ...item, half: w, high: h, w: Math.ceil(w * SIDE * 2) + PAD * 2, h: Math.ceil(h * OVER + w * UNDER) + PAD * 2 };
  }).sort((a, b) => b.h - a.h);
  const width = Math.ceil(Math.max(...items.map(i => i.w), Math.sqrt(items.reduce((sum, i) => sum + i.w * i.h, 0)) * 1.1));
  let x = 0;
  let y = 0;
  let row = 0;
  for (const item of items) {
    if (x + item.w > width) {
      x = 0;
      y += row;
      row = 0;
    }
    Object.assign(item, { x, y });
    x += item.w;
    row = Math.max(row, item.h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = y + row;
  const c = canvas.getContext('2d');
  const places = new Map();
  for (const { id, shape, color, mirror, half, high, ...at } of items) {
    const foot = { x: at.w / 2, y: at.h - PAD - half * UNDER };
    c.save();
    c.translate(at.x + foot.x, at.y + foot.y);
    ball(c, 'rgba(18, 26, 14, 0.28)', half * 0.35, 0, half * 1.05, half * 0.42);
    DRAW[shape](c, half, high, color, mirror);
    c.restore();
    places.set(id, { ...at, foot });
  }
  const sheet = { size, canvas, places };
  // Two sizes are enough: the picture of the whole map and the close view.
  if (sheets.size > 1) sheets.delete(sheets.keys().next().value);
  sheets.set(size, sheet);
  return sheet;
}

// Draws the pieces of one hex (dressing.js), in the order they come: the far
// ones first. x, y: the hex centre; hexSize: a hex radius in the units of the
// context; px: the same in pixels.
export function drawPieces(c, x, y, pieces, hexSize, px) {
  const { size, canvas, places } = sheetFor(px);
  for (const piece of pieces) {
    const at = places.get(placeKey(piece.shape, piece.color, piece.dx < 0 ? -1 : 1));
    const k = ((piece.size / DRAWN) * hexSize) / size;
    const wide = k * piece.wide;
    c.drawImage(canvas, at.x, at.y, at.w, at.h,
      x + piece.dx * hexSize - at.foot.x * wide, y + (piece.dz + piece.reach * 0.3) * hexSize - at.foot.y * k,
      at.w * wide, at.h * k);
  }
}

// ---- The mountains ------------------------------------------------------------

const ROCK_LIGHT = ['#b3a896', '#a89f90', '#b9a98f'];
const ROCK_DARK = ['#6f665d', '#665f5a', '#75685a'];
const SNOW_LIGHT = '#f6fafc';
const SNOW_DARK = '#c3d2df';
// The height the snow starts at, and how tall a height is drawn.
const SNOW_AT = 0.5;
const RISES = 0.68;

// How far from its middle a peak still is at a share `s` of its height.
const flank = (s, round) => (1 - s) ** 0.92 * (1 - round) + Math.sqrt(Math.max(0, 1 - s ** 1.9)) * round;

// Draws the mountain of one hex: its peaks (peaksOf in ground.js), the far ones
// first. Lit from the left, like everything else.
export function drawPeaks(c, x, y, peaks, hexSize) {
  for (const { x: px, z, reach, height, round, phase } of peaks) {
    const w = reach * hexSize * 0.92;
    const h = height * hexSize * RISES;
    const foot = w * 0.34;
    // The same small steps for the same peak, every time.
    const jag = i => Math.sin(phase * 3 + i * 2.4) * (1 - round * 0.8);
    const lean = jag(1) * 0.1;
    const steps = [0, 0.2, 0.42, 0.66, 0.86, 1];
    const edge = side => steps.map((s, i) => [side * w * (flank(s, round) + (i && i < 5 ? jag(i + side * 3) * 0.055 : 0)) + lean * w * s, -h * s]);
    const left = edge(-1);
    const right = edge(1);
    // Where the light and the dark side meet, from the top to the foot.
    const ridge = steps.map((s, i) => [w * (lean * s + (i < 5 ? 0.1 + jag(i * 2) * 0.09 : 0)) * (1 - s * 0.6), -h * s + foot * (1 - s)]);
    ridge[5] = left[5];
    const tone = Math.floor(phase * 7) % 3;
    const path = points => { c.beginPath(); for (const [a, b] of points) c.lineTo(a, b); c.closePath(); c.fill(); };
    c.save();
    c.translate(x + px * hexSize, y + (z + reach * 0.28) * hexSize);
    ball(c, 'rgba(18, 24, 18, 0.26)', w * 0.3, foot * 0.25, w * 1.08, foot * 0.95);
    c.fillStyle = ROCK_LIGHT[tone];
    path([[-w * 0.52, foot * 0.62], ...left, ...[...ridge].reverse().slice(1)]);
    c.fillStyle = ROCK_DARK[tone];
    path([...ridge, [w * 0.62, foot * 0.55], ...right]);
    // A fold on each side.
    c.fillStyle = 'rgba(70, 60, 50, 0.3)';
    path([left[4], [-w * 0.42 + jag(6) * w * 0.08, foot * 0.5], [-w * 0.2, foot * 0.7], ridge[3]]);
    c.fillStyle = 'rgba(198, 186, 166, 0.22)';
    path([right[4], [w * 0.5 + jag(7) * w * 0.08, foot * 0.4], [w * 0.36, foot * 0.62], ridge[3]]);
    const from = SNOW_AT / height;
    if (from < 0.86 && round < 0.5) {
      const line = side => { const s = Math.min(0.9, from + 0.05 * jag(8 + side)); return [side * w * flank(s, round) + lean * w * s, -h * s]; };
      const [a, b] = [line(-1), line(1)];
      const mid = [w * lean * 0.6 + w * 0.05, -h * (from - 0.12)];
      c.fillStyle = SNOW_LIGHT;
      path([left[5], a, [a[0] * 0.62, a[1] + h * 0.09], [a[0] * 0.34, a[1] - h * 0.03], mid]);
      c.fillStyle = SNOW_DARK;
      path([left[5], mid, [b[0] * 0.4, b[1] + h * 0.0], [b[0] * 0.66, b[1] + h * 0.1], b]);
    }
    c.restore();
  }
}

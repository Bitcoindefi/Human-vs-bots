// The pieces of dressing.js on the flat map: small pictures of the shapes the
// 3D board uses, in the same places and the same colours, seen a little from
// the front so they read. Used by render2d.js.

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
  scrub(c, w, h, color) {
    for (const [x, tall, light] of [[-0.75, 0.7, 0], [0.75, 0.65, 0], [-0.3, 0.95, 0.12], [0.32, 1, 0.12]]) fill(c, light ? lighter(color, light) : darken(color, 0.22), [w * x * 0.3 - w * 0.2, 0, w * x * 0.3 + w * 0.2, 0, w * x, -h * tall]);
  },
};

// Things stand taller here than from straight above.
const STANDS = 0.92;

// Draws the pieces of one hex (dressing.js), the far ones first. x, y: the hex
// centre; hexSize: px per hex radius.
export function drawPieces(c, x, y, pieces, hexSize) {
  for (const piece of [...pieces].sort((a, b) => a.dz - b.dz)) {
    const w = piece.reach * hexSize;
    const h = piece.tall * hexSize * STANDS;
    c.save();
    c.translate(x + piece.dx * hexSize, y + piece.dz * hexSize + w * 0.3);
    ball(c, 'rgba(18, 26, 14, 0.28)', w * 0.35, 0, w * 1.05, w * 0.42);
    DRAW[piece.shape](c, w, h, piece.color, piece.dx < 0 ? -1 : 1);
    c.restore();
  }
}

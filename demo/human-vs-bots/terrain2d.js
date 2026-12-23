// The ground of the 2D map: the same land and sea as the 3D board (ground.js),
// painted from straight above into one picture, and the rivers over it. The
// mountains are drawn over it too (props2d.js), so they stay sharp. Hexes are
// painted again only when they changed. Used by render2d.js.

import { key } from './hex.js';
import { createGround, createSeaField, SEA_REACH } from './ground.js';
import { HEX_INRADIUS, WATER_Y } from './scene-layout.js';

// Pixels of the picture: half the width of a hex, from one row to the next, and
// half its height. Whole numbers, so every hex covers the same pattern of
// pixels around its centre.
const HALF = 24;
const ROW = 42;
const TALL = 28;
const PER_X = HALF / HEX_INRADIUS;
const PER_Z = ROW / 1.5;
// Triangles along each side of a hex.
const RINGS = 6;
// The 3D board's light, from the north-west.
const SUN = (() => { const l = Math.hypot(-0.5, 1, 0.35); return [-0.5 / l, 1 / l, 0.35 / l]; })();
const SUNLIGHT = [1, 0.88, 0.67].map(v => (v * 2) / Math.PI);
const SKY = [0.71, 0.82, 0.99].map(v => (v * 1.4) / Math.PI);
const GROUND_GLOW = [0.069, 0.054, 0.032].map(v => (v * 1.4) / Math.PI);
const lightOf = (k, nx, ny, nz) => SUNLIGHT[k] * Math.max(0, nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) + GROUND_GLOW[k] + (SKY[k] - GROUND_GLOW[k]) * (0.5 + 0.5 * ny);
const LEVEL_LIGHT = [0, 1, 2].map(k => lightOf(k, 0, 1, 0));

// Seen flat, without models that stand out from it, the land is a little
// lighter and stronger in colour than in 3D.
const LIFT = 1.12;
const VIVID = 1.18;

const smooth = (lo, hi, v) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const linear = hex => [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const SHALLOW = linear('#6fc0bd');
const MIDDLE = linear('#2f86a8');
const DEEP = linear('#1f5c88');
const FOAM = linear('#f2f8f6');
const RIVER = '#4c9fbd';
const RIVER_RIM = 'rgba(143, 201, 198, 0.55)';

// Linear light to a screen byte, from a table.
const SCREEN = Uint8ClampedArray.from({ length: 4097 }, (_, i) => { const v = i / 4096; return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); });
const toScreen = v => SCREEN[v >= 1 ? 4096 : (v * 4096 + 0.5) | 0];

// The colour of the sea far from any land.
export const OPEN_SEA = `rgb(${DEEP.map((v, k) => toScreen(v * LEVEL_LIGHT[k])).join(', ')})`;

// Soft noise, 0 to 1, in a square picture that repeats: `bumps` along a side.
const TILE = 256;
function noiseTile(bumps, salt) {
  const lattice = (x, y) => {
    let h = ((x % bumps) * 374761393 + (y % bumps) * 668265263 + salt * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const out = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y++) {
    const fy = (y / TILE) * bumps;
    const y0 = Math.floor(fy);
    const ty = smooth(0, 1, fy - y0);
    for (let x = 0; x < TILE; x++) {
      const fx = (x / TILE) * bumps;
      const x0 = Math.floor(fx);
      const tx = smooth(0, 1, fx - x0);
      const top = lattice(x0, y0) * (1 - tx) + lattice(x0 + 1, y0) * tx;
      const low = lattice(x0, y0 + 1) * (1 - tx) + lattice(x0 + 1, y0 + 1) * tx;
      out[y * TILE + x] = top * (1 - ty) + low * ty;
    }
  }
  return out;
}
let tiles = null;

// The pixels of a hex, from its centre, and the triangle of the grid under each
// one: its three points and their weights.
function hexPixels(grid) {
  const list = [];
  const found = [0, 0, 0, 0, 0, 0];
  for (let j = -TALL; j < TALL; j++) {
    for (let i = -HALF; i < HALF; i++) {
      const x = (i + 0.5) / PER_X;
      const z = (j + 0.5) / PER_Z;
      if (Math.abs(z) + Math.abs(x) / Math.sqrt(3) > 1) continue;
      list.push([i, j, ...grid.locate(x, z, found)]);
    }
  }
  const of = (n, Type) => Type.from(list, p => p[n]);
  return { count: list.length, i: of(0, Int16Array), j: of(1, Int16Array), a: of(2, Uint16Array), b: of(3, Uint16Array), c: of(4, Uint16Array), u: of(5, Float32Array), v: of(6, Float32Array), w: of(7, Float32Array) };
}

export function createGroundPicture() {
  let board = null;

  function start(cells) {
    tiles ||= { wave: noiseTile(8, 22), fine: noiseTile(28, 23), grain: noiseTile(83, 21) };
    // The pixel at the centre of each hex.
    const at = new Map(cells.map(({ q, r }) => [key(q, r), { x: (2 * q + r) * HALF, y: r * ROW }]));
    const xs = [...at.values()].map(p => p.x);
    const ys = [...at.values()].map(p => p.y);
    const left = Math.min(...xs) - HALF;
    const top = Math.min(...ys) - TALL;
    const width = Math.max(...xs) + HALF - left;
    const height = Math.max(...ys) + TALL - top;
    for (const p of at.values()) {
      p.x -= left;
      p.y -= top;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ground = createGround(cells, { rings: RINGS, mountains: false });
    board = { ground, hex: hexPixels(ground.grid), lit: new Float32Array(ground.grid.count * 3), field: createSeaField(cells), at, minX: left / PER_X, minZ: top / PER_Z, width, height, canvas, pixels: new ImageData(width, height), signature: '' };
  }

  // The land of a hex as it is lit, per point of its grid.
  function light({ color, normal }) {
    const { lit } = board;
    for (let o = 0; o < lit.length; o += 3) {
      const grey = 0.2126 * color[o] + 0.7152 * color[o + 1] + 0.0722 * color[o + 2];
      for (let k = 0; k < 3; k++) lit[o + k] = Math.max(0, grey + (color[o + k] - grey) * VIVID) * LIFT * lightOf(k, normal[o], normal[o + 1], normal[o + 2]);
    }
  }

  function paintHex(spot) {
    const { hex, lit, at, width, height, pixels: { data }, field, minX, minZ } = board;
    const { x: cx, y: cy } = at.get(key(spot.q, spot.r));
    if (!spot.known) {
      for (let n = 0; n < hex.count; n++) data[((cy + hex.j[n]) * width + cx + hex.i[n]) * 4 + 3] = 0;
      return;
    }
    const position = spot.mesh?.position;
    if (position) light(spot.mesh);
    const { wave: waves, fine: fines, grain: grains } = tiles;
    const sea = field.data;
    const kx = field.width / field.spanX;
    const kz = field.height / field.spanZ;
    for (let n = 0; n < hex.count; n++) {
      const px = cx + hex.i[n];
      const py = cy + hex.j[n];
      const o = (py * width + px) * 4;
      const t = (py % TILE) * TILE + (px % TILE);
      data[o + 3] = 255;
      if (position) {
        const a = hex.a[n] * 3;
        const b = hex.b[n] * 3;
        const c = hex.c[n] * 3;
        const u = hex.u[n];
        const v = hex.v[n];
        const w = hex.w[n];
        if (position[a + 1] * u + position[b + 1] * v + position[c + 1] * w > WATER_Y) {
          const grain = 0.955 + grains[t] * 0.09;
          data[o] = toScreen((lit[a] * u + lit[b] * v + lit[c] * w) * grain);
          data[o + 1] = toScreen((lit[a + 1] * u + lit[b + 1] * v + lit[c + 1] * w) * grain);
          data[o + 2] = toScreen((lit[a + 2] * u + lit[b + 2] * v + lit[c + 2] * w) * grain);
          continue;
        }
      }
      // How far the land is, in hex radii, between the points of the sea field.
      const fx = Math.min(field.width - 1.001, Math.max(0, (minX + (px + 0.5) / PER_X - field.minX) * kx - 0.5));
      const fz = Math.min(field.height - 1.001, Math.max(0, (minZ + (py + 0.5) / PER_Z - field.minZ) * kz - 0.5));
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const s = (j * field.width + i) * 2;
      const below = s + field.width * 2;
      const top = sea[s] + (sea[s + 2] - sea[s]) * (fx - i);
      const low = sea[below] + (sea[below + 2] - sea[below]) * (fx - i);
      const far = ((top + (low - top) * (fz - j)) / 255) * SEA_REACH;
      const wave = waves[t];
      const deep = far + (wave - 0.5) * 0.4 * smooth(0, 0.6, far);
      const a = smooth(0, 0.62, deep);
      const c = smooth(0.4, 1.45, deep);
      const shade = 0.94 + 0.12 * wave;
      let foam = 0;
      if (far < 0.4) {
        const fine = fines[t];
        const run = (1 - smooth(0, 0.045, Math.abs(far + (fine - 0.5) * 0.14 - 0.27))) * smooth(0.4, 0.65, wave);
        foam = Math.min(0.92, (1 - smooth(0, 0.07 + 0.13 * fine, far)) * 0.85 + run * 0.5);
      }
      for (let k = 0; k < 3; k++) {
        const near = SHALLOW[k] + (MIDDLE[k] - SHALLOW[k]) * a;
        const tone = (near + (DEEP[k] - near) * c) * shade;
        data[o + k] = toScreen((tone + (FOAM[k] - tone) * foam) * LEVEL_LIGHT[k]);
      }
    }
  }

  return {
    // known: what groundOf (ground.js) read from the frame. newBoard: another
    // map. Brings the picture up to date and returns the hexes painted again.
    update(cells, known, newBoard) {
      if (newBoard || !board) start(cells);
      if (known.signature === board.signature) return [];
      board.signature = known.signature;
      const { ground, field, at } = board;
      const before = new Set([...ground.spots()].filter(s => s.known));
      const changed = ground.update(known.factsOf);
      const paint = new Set([...changed, ...field.update(changed)]);
      for (const s of ground.spots()) if (s.known !== before.has(s)) paint.add(s);
      if (!paint.size) return [];
      const box = { x0: Infinity, y0: Infinity, x1: 0, y1: 0 };
      for (const s of paint) {
        paintHex(s);
        const { x, y } = at.get(key(s.q, s.r));
        box.x0 = Math.min(box.x0, x - HALF);
        box.x1 = Math.max(box.x1, x + HALF);
        box.y0 = Math.min(box.y0, y - TALL);
        box.y1 = Math.max(box.y1, y + TALL);
      }
      board.canvas.getContext('2d').putImageData(board.pixels, 0, 0, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      return [...paint];
    },
    riverAt: (x, z) => (board ? board.ground.riverAt(x, z) : Infinity),
    // Draws it into a context measured in world pixels (hexSize per radius).
    // box: the part to draw, { x0, y0, x1, y1 } in world pixels.
    draw(c, hexSize, box) {
      if (!board) return;
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(board.canvas, board.minX * hexSize, board.minZ * hexSize, (board.width / PER_X) * hexSize, (board.height / PER_Z) * hexSize);
      c.save();
      c.lineCap = 'round';
      for (const { points } of board.ground.rivers()) {
        for (const [wide, color] of [[1.9, RIVER_RIM], [1.15, RIVER]]) {
          c.strokeStyle = color;
          for (let i = 1; i < points.length; i++) {
            const p = points[i - 1];
            const n = points[i];
            const [x, y] = [p.x * hexSize, p.z * hexSize];
            if (x < box.x0 - hexSize || x > box.x1 + hexSize || y < box.y0 - hexSize || y > box.y1 + hexSize) continue;
            c.globalAlpha = Math.min(p.alpha, n.alpha);
            c.lineWidth = n.width * wide * hexSize;
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(n.x * hexSize, n.z * hexSize);
            c.stroke();
          }
        }
      }
      c.restore();
    },
  };
}

// The ground of the 2D map: the same land, sea and rivers as the 3D board
// (ground.js), painted from straight above into one picture. Hexes are painted
// again only when they changed. Used by render2d.js.

import { createGround, createSeaField, noise, SEA_REACH } from './ground.js';
import { createLayout, HEX_INRADIUS, WATER_Y } from './scene-layout.js';

// Pixels per hex radius of the picture.
const PER_HEX = 26;
// The 3D board's light, from the north-west.
const SUN = (() => { const l = Math.hypot(-0.5, 1, 0.35); return [-0.5 / l, 1 / l, 0.35 / l]; })();
const SUNLIGHT = [1, 0.88, 0.67].map(v => (v * 2) / Math.PI);
const SKY = [0.71, 0.82, 0.99].map(v => (v * 1.4) / Math.PI);
const GROUND_GLOW = [0.069, 0.054, 0.032].map(v => (v * 1.4) / Math.PI);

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
const toScreen = v => SCREEN[Math.min(4096, Math.max(0, Math.round(v * 4096)))];

export function createGroundPicture() {
  let board = null;

  function start(cells) {
    const { bounds } = createLayout(cells);
    const minX = bounds.minX - 1;
    const minZ = bounds.minZ - 1.1;
    const width = Math.ceil((bounds.maxX + 1 - minX) * PER_HEX);
    const height = Math.ceil((bounds.maxZ + 1.1 - minZ) * PER_HEX);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    board = { ground: createGround(cells, { rings: 8 }), field: createSeaField(cells), minX, minZ, width, height, canvas, pixels: new ImageData(width, height), signature: '' };
  }

  // How far the sea is from the land at a point, in hex radii.
  function seaAt(x, z) {
    const { minX, minZ, spanX, spanZ, width, height, data } = board.field;
    const u = Math.min(width - 1.001, Math.max(0, ((x - minX) / spanX) * width - 0.5));
    const v = Math.min(height - 1.001, Math.max(0, ((z - minZ) / spanZ) * height - 0.5));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const at = (a, b) => data[(b * width + a) * 2];
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * (u - i);
    const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * (u - i);
    return ((top + (low - top) * (v - j)) / 255) * SEA_REACH;
  }

  function paintHex(spot) {
    const { ground, minX, minZ, width, height, pixels } = board;
    const { grid } = ground;
    const { data } = pixels;
    const found = [0, 0, 0, 0, 0, 0];
    const mesh = spot.mesh;
    const j1 = Math.min(height, Math.ceil((spot.z + 1 - minZ) * PER_HEX - 0.5));
    for (let j = Math.max(0, Math.ceil((spot.z - 1 - minZ) * PER_HEX - 0.5)); j < j1; j++) {
      const z = minZ + (j + 0.5) / PER_HEX;
      const half = Math.min(HEX_INRADIUS, (1 - Math.abs(z - spot.z)) * Math.sqrt(3));
      const i1 = Math.min(width, Math.ceil((spot.x + half - minX) * PER_HEX - 0.5));
      for (let i = Math.max(0, Math.ceil((spot.x - half - minX) * PER_HEX - 0.5)); i < i1; i++) {
        const x = minX + (i + 0.5) / PER_HEX;
        const o = (j * width + i) * 4;
        if (!spot.known) {
          data[o + 3] = 0;
          continue;
        }
        let r;
        let g;
        let b;
        let nx = 0;
        let ny = 1;
        let nz = 0;
        let land = false;
        if (mesh) {
          grid.locate(x - spot.x, z - spot.z, found);
          const [p, q, s, u, v, w] = found;
          const read = (list, k) => list[p * 3 + k] * u + list[q * 3 + k] * v + list[s * 3 + k] * w;
          if (read(mesh.position, 1) > WATER_Y) {
            land = true;
            const grain = 1 + noise(x * 9, z * 9, 21) * 0.045;
            r = read(mesh.color, 0) * grain;
            g = read(mesh.color, 1) * grain;
            b = read(mesh.color, 2) * grain;
            const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r = Math.max(0, grey + (r - grey) * VIVID) * LIFT;
            g = Math.max(0, grey + (g - grey) * VIVID) * LIFT;
            b = Math.max(0, grey + (b - grey) * VIVID) * LIFT;
            nx = read(mesh.normal, 0);
            ny = read(mesh.normal, 1);
            nz = read(mesh.normal, 2);
          }
        }
        if (!land) {
          const far = seaAt(x, z);
          const wave = noise(x * 0.9, z * 0.9, 22) * 0.5 + 0.5;
          const fine = noise(x * 3.1, z * 3.1, 23) * 0.5 + 0.5;
          const deep = far + (wave - 0.5) * 0.4 * smooth(0, 0.6, far);
          const a = smooth(0, 0.62, deep);
          const c = smooth(0.4, 1.45, deep);
          const run = (1 - smooth(0, 0.045, Math.abs(far + (fine - 0.5) * 0.14 - 0.27))) * smooth(0.4, 0.65, wave);
          const foam = Math.min(0.92, (1 - smooth(0, 0.07 + 0.13 * fine, far)) * 0.85 + run * 0.5);
          const tone = k => { const t = SHALLOW[k] + (MIDDLE[k] - SHALLOW[k]) * a; const s = (t + (DEEP[k] - t) * c) * (0.94 + 0.12 * wave); return s + (FOAM[k] - s) * foam; };
          r = tone(0);
          g = tone(1);
          b = tone(2);
        }
        const l = Math.hypot(nx, ny, nz) || 1;
        const sun = Math.max(0, (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) / l);
        const up = 0.5 + (0.5 * ny) / l;
        data[o] = toScreen(r * (SUNLIGHT[0] * sun + GROUND_GLOW[0] + (SKY[0] - GROUND_GLOW[0]) * up));
        data[o + 1] = toScreen(g * (SUNLIGHT[1] * sun + GROUND_GLOW[1] + (SKY[1] - GROUND_GLOW[1]) * up));
        data[o + 2] = toScreen(b * (SUNLIGHT[2] * sun + GROUND_GLOW[2] + (SKY[2] - GROUND_GLOW[2]) * up));
        data[o + 3] = 255;
      }
    }
  }

  return {
    // known: what groundOf (ground.js) read from the frame. newBoard: another
    // map. Brings the picture up to date.
    update(cells, known, newBoard) {
      if (newBoard || !board) start(cells);
      if (known.signature === board.signature) return;
      board.signature = known.signature;
      const { ground, field } = board;
      const before = new Set([...ground.spots()].filter(s => s.known));
      const changed = ground.update(known.factsOf);
      const all = [...ground.spots()];
      const opened = all.filter(s => s.known !== before.has(s));
      if (!changed.length && !opened.length) return;
      field.update(all, changed);
      // The colour of the sea reaches two hexes out from the land.
      const paint = new Set(opened);
      for (const s of changed) for (const n of [s, ...s.near]) if (n) for (const m of [n, ...n.near]) if (m && (n === s || !m.land)) paint.add(m);
      for (const s of paint) paintHex(s);
      const g = board.canvas.getContext('2d');
      g.putImageData(board.pixels, 0, 0);
      g.setTransform(PER_HEX, 0, 0, PER_HEX, -board.minX * PER_HEX, -board.minZ * PER_HEX);
      g.lineCap = 'round';
      for (const { points } of ground.rivers()) {
        for (const [wide, color] of [[1.9, RIVER_RIM], [1.15, RIVER]]) {
          g.strokeStyle = color;
          for (let i = 1; i < points.length; i++) {
            const p = points[i - 1];
            const n = points[i];
            g.globalAlpha = Math.min(p.alpha, n.alpha);
            g.lineWidth = n.width * wide;
            g.beginPath();
            g.moveTo(p.x, p.z);
            g.lineTo(n.x, n.z);
            g.stroke();
          }
        }
      }
      g.globalAlpha = 1;
      g.setTransform(1, 0, 0, 1, 0, 0);
    },
    riverAt: (x, z) => (board ? board.ground.riverAt(x, z) : Infinity),
    // Draws it into a context measured in world pixels (hexSize per radius).
    draw(c, hexSize) {
      if (!board) return;
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = 'high';
      c.drawImage(board.canvas, board.minX * hexSize, board.minZ * hexSize, (board.width / PER_HEX) * hexSize, (board.height / PER_HEX) * hexSize);
    },
  };
}

// 2D canvas renderer (moved out of game.js). Draws one FrameModel per call;
// the frame scheduler calls render() only when something changed. Never
// applies game rules: picking returns q, r and the host decides.

import {
  cameraTransform,
  centerOn,
  panBy,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from './camera.js';
import { fogStatus } from './fog.js';
import { hexToPixelRaw, pixelToHex } from './hex.js';
import { buildFogField, FOG_TILE, fogCoverPixels, fogNoise, fogSheetTile, SEEN_FADE, SEEN_WASH } from './fog-field.js';
import { groundOf } from './ground.js';
import { createGroundPicture, OPEN_SEA } from './terrain2d.js';
import { DASH_SHARE, DASHES } from './borders.js';
import { createLand } from './land2d.js';
import { drawPeaks, drawPieces } from './props2d.js';
import { createTiles } from './tiles2d.js';
import { chipPath, FLAG_FONT, flagShape, PIGMENT, siegeShape, tracksOf } from './huellas.js';
import { clampRest, EDGE_DIRS } from './scene-layout.js';

const UNIT_LETTERS = { warrior: 'W', car: 'C', robot: 'R', settler: 'S', worker: 'K' };
const WORK_LABEL = { farm: 'FARM', mine: 'MINE', road: 'ROAD' };

// A small stable number per hex, so fields and stones vary but never flicker.
function hexHash(q, r) {
  let h = (q * 374761393 + r * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function sideColorOf(owner) {
  return owner === 'human' ? '#60a5fa' : '#f87171';
}

// The discs under the units and the tags of the cities, in the inks of piel.js.
const TOKEN = Object.freeze({ human: '#2b5fb0', bot: '#c2412a' });
const METAL = Object.freeze({ plate: '#15191c', glow: '#c9d3d8', rivet: '#99a6ad', watching: '#ff5a36' });
const TAG_READ = 13.5; // px on the screen, at least
const TAG_FONT = Object.freeze({
  human: "12.5px Gubia, 'Trebuchet MS', sans-serif",
  bot: "12.5px Troquel, 'Trebuchet MS', sans-serif",
  pop: "bold 11.5px Candara, 'Gill Sans', 'Trebuchet MS', sans-serif",
});

// M8: neutral raiders wear amber with a dark rim, apart from both sides.
const RAIDER_COLOR = '#f59e0b';
// Where the badge of a resource sits, from the hex centre in hex radii.
const BADGE = { dx: 0.43, dz: 0.4, r: 0.21 };
const RESOURCE_COLORS = { iron: '#c9d1d9', horses: '#d29554', gems: '#c084fc', spices: '#f59e0b' };

// deps: { canvas, hexSize, getCamera, setCamera, getCameraLimits, getAssets,
//         mapBounds, invalidate }
export function createRenderer2D(deps) {
  const { canvas, hexSize } = deps;
  const ctx = canvas.getContext('2d');
  const viewport = { width: 1, height: 1, dpr: 1 };
  const ground = createGroundPicture();
  const land = createLand();
  let groundVersion = -1;
  const tiles = createTiles({ paint: drawLand });
  const terrainCache = { canvas: null, signature: '', bounds: null, scale: 0, dpr: 0 };

  const hexToPixel = (q, r) => hexToPixelRaw(q, r, hexSize);

  function clientToScreen(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: (clientX - rect.left) * viewport.dpr, y: (clientY - rect.top) * viewport.dpr };
  }

  function hexPath(c, x, y, scale = 1) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      const px = x + hexSize * scale * Math.cos(a);
      const py = y + hexSize * scale * Math.sin(a);
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  }

  // The sheet over the unexplored area (fog-field.js): one repeating picture
  // in the same tones as the 3D board. Over the map it is cut out by what is
  // known; around it, it runs on to the edge of the view.
  const FOG_PER_HEX = 11;
  const fogLayer = { canvas: null, tile: null, noise: null, box: null, field: null };

  function pictureOf(width, height, data) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return c;
  }

  // The sheet as a fill, fixed to the world: x, y is where the world origin
  // lies and scale is px per hex radius.
  function sheetFill(c, scale, x = 0, y = 0) {
    const fill = c.createPattern(fogLayer.tile, 'repeat');
    const k = (FOG_TILE * scale) / fogLayer.tile.width;
    fill.setTransform(new DOMMatrix([k, 0, 0, k, x, y]));
    return fill;
  }

  function rebuildFogLayer(frame) {
    const field = frame.fog ? buildFogField(frame.cells, (q, r) => fogStatus(frame.fog, q, r), { perUnit: FOG_PER_HEX, previous: fogLayer.field }) : null;
    fogLayer.box = field && {
      x: field.minX * hexSize,
      y: field.minZ * hexSize,
      w: field.spanX * hexSize,
      h: field.spanZ * hexSize,
    };
    if (!field) return;
    fogLayer.field = field;
    if (!fogLayer.tile) {
      fogLayer.noise = fogNoise();
      const tile = fogSheetTile(fogLayer.noise);
      fogLayer.tile = pictureOf(tile.size, tile.size, tile.data);
    }
    const { width, height } = field;
    if (!fogLayer.canvas) fogLayer.canvas = document.createElement('canvas');
    fogLayer.canvas.width = width;
    fogLayer.canvas.height = height;
    const c = fogLayer.canvas.getContext('2d');
    c.putImageData(new ImageData(fogCoverPixels(field, fogLayer.noise), width, height), 0, 0);
    c.globalCompositeOperation = 'source-in';
    const scale = width / field.spanX;
    c.fillStyle = sheetFill(c, scale, -field.minX * scale, -field.minZ * scale);
    c.fillRect(0, 0, width, height);
  }

  function drawFogLayer(c) {
    const { canvas: layer, box } = fogLayer;
    if (box) c.drawImage(layer, box.x, box.y, box.w, box.h);
  }

  // Roads: packed earth from the hex centre to the middle of every edge it
  // shares with another road hex. A lone road hex shows a short stub, but only
  // in sight: a piece of road remembered on its own leads nowhere.
  function drawRoad(c, cell, sides, seen) {
    const { x, y } = cell;
    if (!sides.length && seen) return;
    const ends = sides.map(i => {
      const [dq, dr] = EDGE_DIRS[i];
      const n = hexToPixel(cell.q + dq, cell.r + dr);
      return { x: (x + n.x) / 2, y: (y + n.y) / 2 };
    });
    if (!ends.length) {
      const a = hexHash(cell.q, cell.r) * Math.PI;
      ends.push({ x: x + Math.cos(a) * hexSize * 0.42, y: y + Math.sin(a) * hexSize * 0.42 });
      ends.push({ x: x - Math.cos(a) * hexSize * 0.42, y: y - Math.sin(a) * hexSize * 0.42 });
    }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const [width, color] of [[hexSize * 0.3, 'rgba(58, 38, 20, 0.85)'], [hexSize * 0.2, '#c9a46a']]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      for (const end of ends) {
        c.moveTo(x, y);
        c.lineTo(end.x, end.y);
      }
      c.stroke();
    }
    // Wheel ruts.
    c.strokeStyle = 'rgba(120, 84, 44, 0.55)';
    c.lineWidth = 1;
    c.setLineDash([3, 3]);
    c.beginPath();
    for (const end of ends) {
      c.moveTo(x, y);
      c.lineTo(end.x, end.y);
    }
    c.stroke();
    c.setLineDash([]);
    c.lineCap = 'butt';
  }

  // A farm: two ploughed fields with crop rows and a small barn.
  function drawFarm(c, cell, owner) {
    const { x, y } = cell;
    const s = hexSize;
    const tilt = (hexHash(cell.q, cell.r) - 0.5) * 0.5;
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    const fields = [
      { x: -s * 0.62, y: -s * 0.08, w: s * 0.6, h: s * 0.56, base: '#d9b44a', row: '#a37f22' },
      { x: s * 0.04, y: -s * 0.08, w: s * 0.58, h: s * 0.56, base: '#8fbf4f', row: '#5d8a2a' },
      { x: -s * 0.3, y: s * 0.5, w: s * 0.62, h: s * 0.26, base: '#c7a043', row: '#94721f' },
    ];
    for (const f of fields) {
      c.fillStyle = f.base;
      c.strokeStyle = 'rgba(60, 40, 16, 0.75)';
      c.lineWidth = 1.2;
      c.beginPath();
      c.rect(f.x, f.y, f.w, f.h);
      c.fill();
      c.stroke();
      c.strokeStyle = f.row;
      c.lineWidth = 1.3;
      c.beginPath();
      for (let k = f.x + 4; k < f.x + f.w - 1; k += 4.5) {
        c.moveTo(k, f.y + 2);
        c.lineTo(k, f.y + f.h - 2);
      }
      c.stroke();
    }
    // Barn with a roof in the owner's colour.
    const bx = s * 0.08;
    const by = -s * 0.42;
    c.fillStyle = '#8b5a2b';
    c.fillRect(bx, by, s * 0.32, s * 0.22);
    c.fillStyle = owner === 'human' ? '#3b82f6' : owner === 'bot' ? '#ef4444' : '#9ca3af';
    c.beginPath();
    c.moveTo(bx - 2, by);
    c.lineTo(bx + s * 0.16, by - s * 0.16);
    c.lineTo(bx + s * 0.32 + 2, by);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(20, 12, 4, 0.8)';
    c.lineWidth = 1;
    c.strokeRect(bx, by, s * 0.32, s * 0.22);
    c.restore();
  }

  // A mine: a timber portal into the hill, rails and a heap of ore.
  function drawMine(c, cell) {
    const { x, y } = cell;
    const s = hexSize;
    c.save();
    c.translate(x + s * 0.06, y + s * 0.02);
    // Spoil heap behind the portal.
    c.fillStyle = '#6b5a4a';
    c.beginPath();
    c.ellipse(0, s * 0.02, s * 0.5, s * 0.34, 0, Math.PI, 0);
    c.fill();
    // Dark tunnel mouth.
    c.fillStyle = '#120d09';
    c.beginPath();
    c.moveTo(-s * 0.18, s * 0.12);
    c.lineTo(-s * 0.18, -s * 0.08);
    c.arc(0, -s * 0.08, s * 0.18, Math.PI, 0);
    c.lineTo(s * 0.18, s * 0.12);
    c.closePath();
    c.fill();
    // Timber frame.
    c.strokeStyle = '#b07a3c';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-s * 0.21, s * 0.13);
    c.lineTo(-s * 0.21, -s * 0.22);
    c.lineTo(s * 0.21, -s * 0.22);
    c.lineTo(s * 0.21, s * 0.13);
    c.stroke();
    // Rails out of the mouth.
    c.strokeStyle = '#3a3a40';
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(-s * 0.08, s * 0.12);
    c.lineTo(-s * 0.16, s * 0.48);
    c.moveTo(s * 0.08, s * 0.12);
    c.lineTo(s * 0.16, s * 0.48);
    for (let k = 0; k < 3; k++) {
      const t = s * (0.2 + k * 0.1);
      c.moveTo(-s * (0.1 + k * 0.025), t);
      c.lineTo(s * (0.1 + k * 0.025), t);
    }
    c.stroke();
    // Ore heap.
    for (const [ox, oy, color] of [[0.34, 0.26, '#9ca3af'], [0.42, 0.3, '#fbbf24'], [0.3, 0.34, '#d1d5db'], [0.4, 0.38, '#f59e0b']]) {
      c.fillStyle = color;
      c.beginPath();
      c.arc(s * ox, s * oy, s * 0.06, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function drawWorks(c, { cell, work, facts, seen }) {
    if (!work) return;
    if (work.includes('f')) drawFarm(c, cell, facts.owner);
    if (work.includes('m')) drawMine(c, cell);
    if (work.includes('r')) drawRoad(c, cell, facts.roads, seen);
  }

  // M8: a resource badge in the hex's lower right: a dark disc rimmed in the
  // resource's colour with a small glyph (ingot, horseshoe, gem, leaf).
  // dim: on land out of sight.
  function drawResource(c, cell, resource, dim) {
    const color = RESOURCE_COLORS[resource] || '#fbbf24';
    const s = hexSize;
    const x = cell.x + s * BADGE.dx;
    const y = cell.y + s * BADGE.dz;
    const rad = s * BADGE.r;
    c.save();
    c.fillStyle = 'rgba(11, 16, 32, 0.94)';
    c.strokeStyle = color;
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(x, y, rad, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = color;
    c.strokeStyle = color;
    const u = rad * 0.55;
    if (resource === 'iron') {
      // Two stacked ingots.
      for (const [dy, w] of [[0.35, 1], [-0.25, 0.75]]) {
        c.beginPath();
        c.moveTo(x - u * w, y + u * dy + u * 0.28);
        c.lineTo(x + u * w, y + u * dy + u * 0.28);
        c.lineTo(x + u * w * 0.7, y + u * dy - u * 0.28);
        c.lineTo(x - u * w * 0.7, y + u * dy - u * 0.28);
        c.closePath();
        c.fill();
      }
    } else if (resource === 'horses') {
      c.lineWidth = Math.max(1.4, u * 0.42);
      c.lineCap = 'round';
      c.beginPath();
      c.arc(x, y + u * 0.2, u * 0.68, Math.PI * 0.82, Math.PI * 2.18, false);
      c.stroke();
      c.fillStyle = 'rgba(11, 16, 32, 0.8)';
      for (const a of [1.05, 1.5, 1.95]) c.fillRect(x + Math.cos(Math.PI * a) * u * 0.68 - 0.7, y + u * 0.2 + Math.sin(Math.PI * a) * u * 0.68 - 0.7, 1.4, 1.4);
    } else if (resource === 'gems') {
      c.beginPath();
      c.moveTo(x, y + u);
      c.lineTo(x + u * 0.85, y - u * 0.15);
      c.lineTo(x + u * 0.45, y - u * 0.7);
      c.lineTo(x - u * 0.45, y - u * 0.7);
      c.lineTo(x - u * 0.85, y - u * 0.15);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(11, 16, 32, 0.7)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(x - u * 0.85, y - u * 0.15);
      c.lineTo(x + u * 0.85, y - u * 0.15);
      c.stroke();
    } else {
      // Spices: a leaf with its vein.
      c.beginPath();
      c.moveTo(x - u * 0.8, y + u * 0.7);
      c.quadraticCurveTo(x - u * 0.7, y - u * 0.8, x + u * 0.8, y - u * 0.75);
      c.quadraticCurveTo(x + u * 0.6, y + u * 0.6, x - u * 0.8, y + u * 0.7);
      c.fill();
      c.strokeStyle = 'rgba(11, 16, 32, 0.7)';
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(x - u * 0.6, y + u * 0.5);
      c.lineTo(x + u * 0.5, y - u * 0.5);
      c.stroke();
    }
    if (dim) {
      c.beginPath();
      c.arc(x, y, rad + 0.9, 0, Math.PI * 2);
      wash(c);
    }
    c.restore();
  }

  // Land seen and not in sight: fills the current outline so what is under it loses
  // its colour and a little of its light, as the shader of the 3D board does.
  function wash(c) {
    c.save();
    c.globalCompositeOperation = 'saturation';
    c.globalAlpha = SEEN_FADE;
    c.fillStyle = '#808080';
    c.fill();
    c.restore();
    c.fillStyle = SEEN_WASH;
    c.fill();
  }

  // ---- What lies on the ground ---------------------------------------------

  // strokes: land.lines.tints or land.lines.strokes. box: the part to draw.
  function drawBorders(c, strokes, box) {
    c.save();
    c.lineJoin = 'miter';
    c.lineCap = 'butt';
    const at = p => [p.x * hexSize, p.z * hexSize];
    const inBox = ({ from: { x, z } }) => x * hexSize > box.x0 - hexSize * 2 && x * hexSize < box.x1 + hexSize * 2 && z * hexSize > box.y0 - hexSize * 2 && z * hexSize < box.y1 + hexSize * 2;
    for (const { runs, wide, alpha, color, dashed } of strokes) {
      c.lineWidth = wide * hexSize;
      c.globalAlpha = alpha;
      c.strokeStyle = color;
      for (const { closed, steps } of runs) {
        if (dashed) {
          // Dash by dash along each side, one centred on every corner.
          c.lineJoin = 'round';
          for (const [i, s] of steps.entries()) {
            if (!inBox(s)) continue;
            const long = Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) * hexSize / DASHES;
            const n = steps[i + 1] || (closed ? steps[0] : null);
            const half = (long * DASH_SHARE) / 2;
            c.setLineDash([half * 2, long - half * 2]);
            c.lineDashOffset = half;
            c.beginPath();
            c.moveTo(...at(s.from));
            c.lineTo(...at(s.to));
            c.stroke();
            if (!n) continue;
            // The two halves around a corner, joined.
            const near = (p, q) => { const l = Math.hypot(q.x - p.x, q.z - p.z) * hexSize; return at({ x: p.x + (q.x - p.x) * (half / l), z: p.z + (q.z - p.z) * (half / l) }); };
            c.setLineDash([]);
            c.beginPath();
            c.moveTo(...near(s.to, s.from));
            c.lineTo(...at(s.to));
            c.lineTo(...near(n.from, n.to));
            c.stroke();
          }
          continue;
        }
        // Only the steps in the box, as unbroken pieces.
        const out = closed ? steps.findIndex(s => !inBox(s)) : 0;
        c.beginPath();
        if (out < 0) {
          c.moveTo(...at(steps[0].from));
          for (const s of steps) c.lineTo(...at(s.to));
          c.closePath();
        } else {
          let drawing = false;
          for (let i = 0; i < steps.length; i++) {
            const s = steps[(out + i) % steps.length];
            const show = inBox(s);
            if (show && !drawing) c.moveTo(...at(s.from));
            if (show) c.lineTo(...at(s.to));
            drawing = show;
          }
        }
        c.stroke();
      }
    }
    c.restore();
  }

  // Everything that lies on the ground in `box`, { x0, y0, x1, y1 } in the
  // world. px: how many pixels of `c` a world pixel takes.
  function drawLand(c, box, px) {
    const cells = [];
    // Trees and mountains rise into the row behind.
    for (const hex of land.hexes()) {
      const { x, y } = hex.cell;
      if (x > box.x0 - hexSize && x < box.x1 + hexSize && y > box.y0 - hexSize && y < box.y1 + hexSize * 1.5) cells.push(hex);
    }
    ground.draw(c, hexSize, box);
    // Under the woods, but over the roads.
    for (const hex of cells) drawWorks(c, hex);
    drawBorders(c, land.lines.tints, box);
    for (const { cell, pieces, peaks } of cells) {
      if (peaks.length) drawPeaks(c, cell.x, cell.y, peaks, hexSize);
      if (pieces.length) drawPieces(c, cell.x, cell.y, pieces, hexSize, hexSize * px);
    }
    for (const { cell, seen } of cells) {
      if (!seen) continue;
      hexPath(c, cell.x, cell.y);
      wash(c);
    }
    // As on the 3D board: a quiet line, dark on land and pale on the sea.
    c.lineWidth = 1;
    for (const { cell } of cells) {
      c.strokeStyle = cell.terrain === 'water' ? 'rgba(244, 241, 220, 0.1)' : 'rgba(23, 35, 28, 0.065)';
      hexPath(c, cell.x, cell.y);
      c.stroke();
    }
    // A border is as clear on land out of sight as on land in sight.
    drawBorders(c, land.lines.strokes, box);
    for (const { cell, resource, seen } of cells) if (resource) drawResource(c, cell, resource, seen);
  }

  // The ground, what stands on it and the hex lines are pre-rendered into an
  // offscreen canvas. Only the parts that changed are drawn again.
  function updateTerrainCache(changed) {
    const cache = terrainCache;
    const bounds = deps.mapBounds();
    const worldW = Math.max(1, bounds.maxX - bounds.minX);
    const worldH = Math.max(1, bounds.maxY - bounds.minY);
    let scale = Math.min(3, Math.max(1.5, viewport.dpr * 1.5));
    scale = Math.min(scale, 4096 / worldW, 4096 / worldH, Math.sqrt(12e6 / (worldW * worldH)));
    const [w, h] = [Math.ceil(worldW * scale), Math.ceil(worldH * scale)];
    const whole = { x0: 0, y0: 0, x1: w, y1: h };
    const same = cache.canvas && cache.scale === scale && cache.canvas.width === w && cache.canvas.height === h && cache.bounds.minX === bounds.minX && cache.bounds.minY === bounds.minY;
    cache.canvas ||= document.createElement('canvas');
    if (!same) {
      cache.canvas.width = w;
      cache.canvas.height = h;
    }
    Object.assign(cache, { bounds, scale, dpr: viewport.dpr });
    const parts = same && changed ? partsOf(changed, bounds, scale, whole) : [whole];
    const c = cache.canvas.getContext('2d');
    for (const { x0, y0, x1, y1 } of parts) {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.beginPath();
      c.rect(x0, y0, x1 - x0, y1 - y0);
      c.clip();
      c.clearRect(x0, y0, x1 - x0, y1 - y0);
      c.setTransform(scale, 0, 0, scale, -bounds.minX * scale, -bounds.minY * scale);
      drawLand(c, inWorld({ x0, y0, x1, y1 }, bounds, scale), scale);
      c.restore();
    }
    if (parts[0] === whole) tiles.clear();
    else tiles.refresh(parts.map(part => inWorld(part, bounds, scale)));
  }

  // A part of the picture, in the world.
  const inWorld = ({ x0, y0, x1, y1 }, { minX, minY }, scale) => ({ x0: x0 / scale + minX, y0: y0 / scale + minY, x1: x1 / scale + minX, y1: y1 / scale + minY });

  // The parts of the picture around some hexes, in whole pixels of it: a box for
  // each group, or all of it when they make up most of the map.
  function partsOf(keys, bounds, scale, whole) {
    const parts = [];
    for (const k of keys) {
      const p = hexToPixel(...k.split(',').map(Number));
      let box = {
        x0: Math.max(0, Math.floor((p.x - hexSize * 1.2 - bounds.minX) * scale)),
        y0: Math.max(0, Math.floor((p.y - hexSize * 1.6 - bounds.minY) * scale)),
        x1: Math.min(whole.x1, Math.ceil((p.x + hexSize * 1.2 - bounds.minX) * scale)),
        y1: Math.min(whole.y1, Math.ceil((p.y + hexSize * 1.1 - bounds.minY) * scale)),
      };
      for (let i = 0; i < parts.length; i++) {
        const b = parts[i];
        if (box.x0 >= b.x1 || b.x0 >= box.x1 || box.y0 >= b.y1 || b.y0 >= box.y1) continue;
        box = { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) };
        parts.splice(i, 1);
        i = -1; // the larger box may meet others
      }
      parts.push(box);
    }
    const area = parts.reduce((sum, b) => sum + Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0), 0);
    return area > whole.x1 * whole.y1 * 0.6 ? [whole] : parts;
  }

  // Returns true while the picture still has to get sharper.
  function drawTerrainLayer(frame, camera) {
    const fresh = frame.mapVersion !== groundVersion;
    const signature = `${frame.mapVersion}|${frame.ownerSignature}|${frame.fogSignature || ''}|${frame.worksSignature || ''}|${frame.cities.length}|${frame.campsSignature || ''}|${frame.resourcesSignature || ''}`;
    if (signature !== terrainCache.signature) {
      rebuildFogLayer(frame);
      const known = groundOf(frame);
      const painted = ground.update(frame.cells, known, fresh);
      groundVersion = frame.mapVersion;
      const changed = land.update(frame, known, { badge: BADGE, riverAt: ground.riverAt, reshaped: painted.map(s => `${s.q},${s.r}`), fresh });
      terrainCache.signature = signature;
      updateTerrainCache(fresh ? null : changed);
    } else if (terrainCache.dpr !== viewport.dpr) updateTerrainCache(null);
    const topLeft = screenToWorld({ x: 0, y: 0 }, camera, viewport);
    const bottomRight = screenToWorld({ x: canvas.width, y: canvas.height }, camera, viewport);
    if (fogLayer.box) {
      // Around the map the same sheet runs on, all the way out.
      const { x, y, w, h } = fogLayer.box;
      ctx.fillStyle = sheetFill(ctx, hexSize);
      ctx.beginPath();
      ctx.rect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
      ctx.rect(x + 1, y + 1, w - 2, h - 2);
      ctx.fill('evenodd');
    }
    const { canvas: layer, bounds } = terrainCache;
    const whole = () => {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(layer, bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    };
    // Zoomed in past the cache's density, a sharper picture of what is in view.
    const [px, , , , x, y] = cameraTransform(camera, viewport);
    const close = px > terrainCache.scale * 1.15;
    let more = false;
    if (close) more = tiles.draw(ctx, { x, y, px, width: canvas.width, height: canvas.height }, whole);
    else {
      tiles.clear();
      whole();
    }
    drawFogLayer(ctx);
    return more;
  }

  // Under the fog sheet, or with no fog the open sea around the map.
  function drawBackground(fog) {
    if (!fog) {
      ctx.fillStyle = OPEN_SEA;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, '#1c6faa');
    gradient.addColorStop(0.45, '#125785');
    gradient.addColorStop(1, '#0b365e');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (let i = 0; i < 22; i++) {
      const y = (i / 22) * canvas.height;
      const wobble = Math.sin(i * 1.37) * 8;
      ctx.fillRect(0, y + wobble, canvas.width, 1);
    }
    const glare = ctx.createRadialGradient(canvas.width * 0.25, canvas.height * 0.12, 20, canvas.width * 0.25, canvas.height * 0.12, canvas.width * 0.55);
    glare.addColorStop(0, 'rgba(255,255,255,0.11)');
    glare.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glare;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Where a unit stands in its hex, in the world. The picture of a unit in a city
  // lies over the middle of it.
  const standsAt = hex => {
    const p = hexToPixel(hex.q, hex.r);
    const { dx, dz } = clampRest(hex.onCity ? null : hex.rest);
    return { x: p.x + dx * hexSize, y: p.y + dz * hexSize };
  };

  // The marks of huellas.js, painted on the map as the 3D board lays them on the
  // ground.
  function drawTracks(frame, cam) {
    const { marks, flag } = tracksOf(frame, {
      spotOf: hex => {
        const { x, y } = standsAt(hex);
        return { x: x / hexSize, z: y / hexSize };
      },
      around: 0.63, // clear of the disc of the unit
      scale: hexSize * cam.zoom,
    });
    // The ink around a mark has the same width at any zoom.
    ctx.lineWidth = 3 / cam.zoom;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PIGMENT.ink;
    for (const m of marks) {
      const cut = new Path2D(chipPath(m.x0 * hexSize, m.z0 * hexSize, m.x1 * hexSize, m.z1 * hexSize, Math.max(m.wide * hexSize, 4 / cam.zoom)));
      ctx.stroke(cut);
      ctx.fillStyle = m.tone;
      ctx.fill(cut);
    }
    ctx.lineWidth = 1;
    routeAt = marks.filter(m => m.key.startsWith('way:')).map(m => ({ x: ((m.x0 + m.x1) / 2) * hexSize, y: ((m.z0 + m.z1) / 2) * hexSize }));
    return flag;
  }

  function drawFlag(flag, cam) {
    if (!flag) return;
    ctx.save();
    ctx.translate(flag.x * hexSize, flag.z * hexSize);
    ctx.scale(1 / cam.zoom, 1 / cam.zoom);
    ctx.font = FLAG_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const words = flag.text.toUpperCase();
    const wide = ctx.measureText(words).width;
    const { width, ink, face, text } = flagShape(wide);
    const x = worldToScreen({ x: flag.x * hexSize, y: flag.z * hexSize }, cam, viewport).x / viewport.dpr;
    const left = x + width > viewport.width - 4;
    if (left) ctx.scale(-1, 1);
    ctx.fillStyle = PIGMENT.ink;
    for (const d of ink) ctx.fill(new Path2D(d));
    ctx.fillStyle = PIGMENT.ochre;
    ctx.fill(new Path2D(face));
    ctx.fillStyle = PIGMENT.ink;
    if (left) ctx.scale(-1, 1);
    ctx.fillText(words, left ? -text.x - wide : text.x, text.y);
    ctx.restore();
  }

  // Under siege: black smoke off both ends of the city, and at the right of its
  // name how much it still holds.
  function drawSoot(city) {
    const { x, y } = hexToPixel(city.q, city.r);
    ctx.fillStyle = 'rgba(42, 36, 32, 0.82)';
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.ellipse(x + side * 19 + i * i * 0.9, y + side * 5 - 4 - i * 6.5, 3 + i * 1.3, 2.6 + i, 0.3 * i, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawSiege(siege, left, top) {
    const { width, height, plate, cuts } = siegeShape(siege);
    ctx.save();
    ctx.translate(left, top - (height - 18) / 2);
    ctx.fillStyle = PIGMENT.paper;
    ctx.fill(new Path2D(plate));
    ctx.strokeStyle = PIGMENT.ink;
    ctx.fillStyle = PIGMENT.bottle;
    for (const { path, full } of cuts) {
      const cut = new Path2D(path);
      ctx.globalAlpha = full ? 1 : 0.5;
      if (full) ctx.fill(cut);
      ctx.stroke(cut);
    }
    ctx.restore();
    return { x: left, y: top - (height - 18) / 2, w: width, h: height };
  }

  function drawCity(city, assets) {
    const pos = hexToPixel(city.q, city.r);
    const size = 50;
    // The city art follows its owner's era (Frontier .. Orbital).
    const sprite = assets.cityEras?.[city.era || 0] || assets.city;
    if (sprite) {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      // The art has blue roofs: a city of the rival is stained like its units.
      const picture = (city.owner === 'bot' && figureOf(sprite, true)?.canvas) || sprite;
      ctx.drawImage(picture, pos.x - size / 2, pos.y - size / 2, size, size);
    } else {
      ctx.fillStyle = sideColorOf(city.owner);
      ctx.fillRect(pos.x - 14, pos.y - 14, 28, 28);
    }
  }

  // The fort sprite stained to rough timber (drawn once, then cached).
  let campSpriteCache = null;
  function campSprite(fort) {
    if (!fort) return null;
    if (campSpriteCache?.source === fort) return campSpriteCache.canvas;
    const c = document.createElement('canvas');
    c.width = fort.width * 4;
    c.height = fort.height * 4;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(fort, 0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = 'rgba(146, 78, 30, 0.6)';
    g.fillRect(0, 0, c.width, c.height);
    campSpriteCache = { source: fort, canvas: c };
    return c;
  }

  // M8: a raider camp: the Unciv fort sprite on a scorched patch, a fire
  // with its glow at the front, a rust pennant, and its HP when hurt. A camp
  // remembered from the fog is drawn faded, without fire.
  function drawCamp(camp, assets) {
    const pos = hexToPixel(camp.q, camp.r);
    const s = hexSize;
    ctx.save();
    if (camp.remembered) ctx.globalAlpha = 0.55;
    ctx.fillStyle = 'rgba(40, 20, 8, 0.45)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + s * 0.12, s * 0.62, s * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    const sprite = campSprite(assets.fort);
    const size = s * 1.45;
    if (sprite) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sprite, pos.x - size / 2, pos.y - size / 2 - s * 0.05, size, size);
    } else {
      ctx.fillStyle = '#7c4a24';
      for (let i = -3; i <= 3; i++) ctx.fillRect(pos.x + i * s * 0.12 - 2, pos.y - s * 0.3, 4, s * 0.5);
    }
    // Pennant on a pole.
    const px = pos.x + s * 0.34;
    const py = pos.y - s * 0.52;
    ctx.strokeStyle = '#2b1d14';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px, py + s * 0.5);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.fillStyle = '#b4410f';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + s * 0.32, py + s * 0.09);
    ctx.lineTo(px, py + s * 0.19);
    ctx.closePath();
    ctx.fill();
    if (!camp.remembered) {
      // The fire: a warm glow and a two-tone flame.
      const fx = pos.x - s * 0.3;
      const fy = pos.y + s * 0.34;
      const glow = ctx.createRadialGradient(fx, fy, 1, fx, fy, s * 0.38);
      glow.addColorStop(0, 'rgba(255, 170, 60, 0.75)');
      glow.addColorStop(1, 'rgba(255, 120, 30, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fx, fy, s * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(fx - s * 0.09, fy + s * 0.05);
      ctx.quadraticCurveTo(fx - s * 0.1, fy - s * 0.12, fx, fy - s * 0.22);
      ctx.quadraticCurveTo(fx + s * 0.1, fy - s * 0.1, fx + s * 0.09, fy + s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.moveTo(fx - s * 0.04, fy + s * 0.04);
      ctx.quadraticCurveTo(fx - s * 0.04, fy - s * 0.05, fx, fy - s * 0.11);
      ctx.quadraticCurveTo(fx + s * 0.05, fy - s * 0.04, fx + s * 0.04, fy + s * 0.04);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    if (!camp.remembered && camp.hpPct < 1) {
      drawLife(pos.x, pos.y + s * 0.62, camp.hpPct);
    }
  }

  // Name plate, idle tag and pop badge: drawn after every unit so a unit on
  // or next to the city never covers them.
  const tags = []; // their boxes, in the world
  let onMap = null; // the cells of the last frame
  let routeAt = []; // the middle of every cut of the route, in the world
  function drawCityOverlay(city) {
    const pos = hexToPixel(city.q, city.r);
    const mine = city.owner === 'human';
    // The same tag as on the 3D board: paper for people, metal for the machine,
    // the people that live there on its own block.
    const label = (city.capital ? `${city.name} *` : city.name).toUpperCase();
    const pop = String(city.pop);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = mine ? TAG_FONT.human : TAG_FONT.bot;
    const labelWidth = ctx.measureText(label).width;
    const block = pop.length > 1 ? 19 : 15;
    const width = block + 5 + labelWidth + 5 + (city.idle ? 11 : 0);
    // Over the roofs: any higher and it would hide the units on the row behind.
    // From here on everything is measured from the foot of the tag, which does
    // not shrink with the map past what can be read.
    const foot = pos.y - 23;
    const k = Math.max(1, TAG_READ / (12.5 * deps.getCamera().zoom));
    const top = -16;
    const left = -width / 2;
    ctx.save();
    ctx.translate(pos.x, foot);
    ctx.scale(k, k);
    ctx.fillStyle = mine ? PIGMENT.ink : METAL.rivet;
    ctx.fillRect(left - 1.8, top - 1.8, width + 3.6, 19.6);
    ctx.fillStyle = mine ? PIGMENT.paper : METAL.plate;
    ctx.fillRect(left, top, width, 16);
    ctx.fillStyle = mine ? TOKEN.human : METAL.watching;
    ctx.fillRect(left, top, block, 16);
    if (city.idle) {
      // An ochre block: nothing in production.
      ctx.fillStyle = PIGMENT.ochre;
      ctx.fillRect(left + width - 11, top + 2.5, 8.5, 11);
    }
    ctx.fillStyle = mine ? PIGMENT.ink : METAL.glow;
    ctx.fillText(label, left + block + 5, top + 12.4);
    ctx.fillStyle = mine ? PIGMENT.paper : METAL.plate;
    ctx.textAlign = 'center';
    ctx.font = TAG_FONT.pop;
    ctx.fillText(pop, left + block / 2, top + 12.4);
    const boxes = [{ x: left, y: top, w: width, h: 16 }];
    if (city.siege) boxes.push(drawSiege(city.siege, left + width + 3, top - 1));
    ctx.restore();
    for (const box of boxes) tags.push({ x: pos.x + box.x * k, y: foot + box.y * k, w: box.w * k, h: box.h * k });
    ctx.lineWidth = 1;
  }

  // How much life is left: the bar of the 3D board.
  function drawLife(x, y, share) {
    const pct = Math.max(0, Math.min(1, share));
    ctx.fillStyle = PIGMENT.ink;
    ctx.fillRect(x - 16, y, 32, 6);
    ctx.fillStyle = PIGMENT.paper;
    ctx.fillRect(x - 14.5, y + 1.5, 29, 3);
    ctx.fillStyle = pct > 0.55 ? PIGMENT.bottle : pct > 0.3 ? PIGMENT.ochre : PIGMENT.minio;
    ctx.fillRect(x - 14.5, y + 1.5, 29 * pct, 3);
  }

  // The unit pictures keep their figure in one half of the frame: cut it out,
  // and stain the rival's own pixels (never the square around them).
  const figures = new Map();
  function figureOf(image, rival) {
    const id = `${image.src}|${rival}`;
    if (figures.has(id)) return figures.get(id);
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const box = { left: c.width, top: c.height, right: 0, bottom: 0 };
    for (let i = 3, n = 0; i < data.length; i += 4, n++) {
      if (data[i] < 40) continue;
      const x = n % c.width;
      const y = (n - x) / c.width;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
    }
    if (rival) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(190, 40, 40, 0.35)';
      g.fillRect(0, 0, c.width, c.height);
    }
    const out = box.right > box.left ? { canvas: c, x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top } : null;
    figures.set(id, out);
    return out;
  }

  function drawUnit(unit, assets) {
    const pos = standsAt(unit);
    const raider = unit.kind === 'barbarian';
    const image = raider ? null : assets.units[unit.unitType];
    ctx.fillStyle = raider ? RAIDER_COLOR : TOKEN[unit.kind];
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PIGMENT.ink;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.lineWidth = 1;
    if (image) {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      const figure = figureOf(image, unit.kind === 'bot' && unit.unitType !== 'settler');
      if (figure) {
        const k = Math.min(26 / figure.w, 27 / figure.h);
        ctx.drawImage(figure.canvas, figure.x, figure.y, figure.w, figure.h, pos.x - (figure.w * k) / 2, pos.y + 1 - (figure.h * k) / 2, figure.w * k, figure.h * k);
      }
      // Stronger units (tier 2 and 3) carry one or two gold pips.
      for (let i = 1; i < (unit.tier || 1); i++) {
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = 'rgba(11, 16, 32, 0.9)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pos.x + 14 - (i - 1) * 7, pos.y - 14, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.lineWidth = 1;
    } else if (raider) {
      drawRaiderGlyph(pos);
    } else {
      ctx.fillStyle = '#e5e7eb';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(UNIT_LETTERS[unit.unitType] || '?', pos.x, pos.y + 4);
    }
    // Whole and nobody chose it: nothing to say, as on the 3D board.
    if (unit.hpPct < 1 || unit.selected) drawLife(pos.x, pos.y - 24, unit.hpPct);
    if (unit.working) drawWorkPlate(unit, pos);
    // M8: a resting soldier carries a small bronze shield; a promoted one
    // a chevron per level past the first.
    if (unit.fortified) {
      const sx = pos.x - 15;
      const sy = pos.y + 9;
      ctx.fillStyle = '#c08a4a';
      ctx.strokeStyle = 'rgba(11, 16, 32, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy - 5);
      ctx.lineTo(sx + 5, sy - 5);
      ctx.lineTo(sx + 5, sy);
      ctx.quadraticCurveTo(sx + 4, sy + 5, sx, sy + 7);
      ctx.quadraticCurveTo(sx - 4, sy + 5, sx - 5, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    for (let i = 1; i < Math.min(4, unit.level || 1); i++) {
      const cx = pos.x + 14;
      const cy = pos.y + 13 - (i - 1) * 4;
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 2);
      ctx.lineTo(cx, cy - 1.5);
      ctx.lineTo(cx + 4, cy + 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  // M8: a raider on its amber disc: a hooded figure with an axe, an original
  // vector glyph (no side colour, so it never reads as either side).
  function drawRaiderGlyph(pos) {
    const { x, y } = pos;
    ctx.save();
    // The axe behind the shoulder.
    ctx.strokeStyle = '#5b3a1e';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 11);
    ctx.lineTo(x + 9, y - 9);
    ctx.stroke();
    ctx.fillStyle = '#e5e7eb';
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 8, y - 10);
    ctx.quadraticCurveTo(x + 16, y - 10, x + 14, y - 2);
    ctx.lineTo(x + 7, y - 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Cloak and hood.
    ctx.fillStyle = '#3b1a0a';
    ctx.beginPath();
    ctx.moveTo(x - 9, y + 12);
    ctx.quadraticCurveTo(x - 8, y, x - 5, y - 2);
    ctx.lineTo(x + 5, y - 2);
    ctx.quadraticCurveTo(x + 8, y, x + 9, y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 1);
    ctx.quadraticCurveTo(x - 7, y - 12, x, y - 13);
    ctx.quadraticCurveTo(x + 7, y - 12, x + 6, y - 1);
    ctx.closePath();
    ctx.fill();
    // The face in the hood's shadow, two ember eyes.
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath();
    ctx.ellipse(x, y - 6, 3.6, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fdba74';
    ctx.fillRect(x - 2.4, y - 7, 1.6, 1.4);
    ctx.fillRect(x + 0.8, y - 7, 1.6, 1.4);
    // A fur trim on the shoulders.
    ctx.strokeStyle = '#c8a46e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, y);
    ctx.quadraticCurveTo(x, y + 2.5, x + 6, y);
    ctx.stroke();
    ctx.restore();
  }

  // Under a busy worker: what it builds, turns left and a progress bar,
  // with the site staked out around it.
  function drawWorkPlate(unit, pos) {
    const { improvement, turnsLeft, turns } = unit.working;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = unit.kind === 'human' ? 'rgba(147, 197, 253, 0.9)' : 'rgba(252, 165, 165, 0.9)';
    ctx.lineWidth = 1.6;
    hexPath(ctx, pos.x, pos.y, 0.86);
    ctx.stroke();
    ctx.setLineDash([]);
    const text = `${WORK_LABEL[improvement] || 'WORK'} ${turnsLeft}`;
    ctx.font = "9.5px Gubia, 'Trebuchet MS', sans-serif";
    const w = Math.max(38, ctx.measureText(text).width + 10);
    const x = pos.x - w / 2;
    const y = pos.y + 19;
    ctx.fillStyle = PIGMENT.ink;
    ctx.fillRect(x, y, w, 13);
    ctx.fillStyle = PIGMENT.ochre;
    ctx.fillRect(x, y + 11, w * (1 - turnsLeft / Math.max(1, turns)), 2);
    ctx.fillStyle = PIGMENT.paper;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, pos.x, y + 9.5);
    ctx.restore();
  }

  const camera = {
    pan(dxCss, dyCss) {
      deps.setCamera(panBy(deps.getCamera(), dxCss * viewport.dpr, dyCss * viewport.dpr, viewport));
    },
    zoomAt(clientX, clientY, factor) {
      const cam = deps.getCamera();
      const anchor = clientToScreen(clientX, clientY);
      deps.setCamera(zoomAt(cam, anchor, cam.zoom * factor, viewport, deps.getCameraLimits()));
    },
    rotate() {},
    tilt() {},
    north() {},
    // A fit may look past the map edge: the frame is centred in the part of
    // the board the interface leaves free (see computeFit in render.js).
    fit({ camera: next }) {
      deps.setCamera(next, { touched: false, clamp: false });
    },
    centerOnHex(q, r) {
      deps.setCamera(centerOn(deps.getCamera(), hexToPixel(q, r)));
    },
  };

  return {
    kind: '2d',
    canvas,
    camera,
    mount() {
      canvas.hidden = false;
    },
    unmount() {
      canvas.hidden = true;
    },
    resize(next) {
      const dpr = next.dpr || 1;
      const changed = next.width !== viewport.width || next.height !== viewport.height || dpr !== viewport.dpr;
      viewport.width = next.width;
      viewport.height = next.height;
      viewport.dpr = dpr;
      const w = Math.round(next.width * dpr);
      const h = Math.round(next.height * dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      return changed;
    },
    render(frame) {
      onMap = frame.mapByKey;
      const cam = deps.getCamera();
      const assets = deps.getAssets();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawBackground(frame.fog);
      ctx.setTransform(...cameraTransform(cam, viewport));
      const more = drawTerrainLayer(frame, cam);
      const flag = drawTracks(frame, cam);
      for (const city of frame.cities) drawCity(city, assets);
      for (const city of frame.cities) if (city.siege) drawSoot(city);
      for (const camp of frame.camps || []) drawCamp(camp, assets);
      for (const unit of frame.units) drawUnit(unit, assets);
      tags.length = 0;
      for (const city of frame.cities) drawCityOverlay(city);
      drawFlag(flag, cam);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      return { active: more };
    },
    pickClient(clientX, clientY) {
      const world = screenToWorld(clientToScreen(clientX, clientY), deps.getCamera(), viewport);
      return pixelToHex(world.x, world.y, hexSize);
    },
    // The hex and the spot in it at a point of the page: { q, r, dx, dz } in hex
    // radii from its centre, no further than a unit may stand from it, or null.
    pointAt(clientX, clientY) {
      const world = screenToWorld(clientToScreen(clientX, clientY), deps.getCamera(), viewport);
      const { q, r } = pixelToHex(world.x, world.y, hexSize);
      if (!onMap?.[`${q},${r}`]) return null;
      const centre = hexToPixel(q, r);
      return { q, r, ...clampRest({ dx: (world.x - centre.x) / hexSize, dz: (world.y - centre.y) / hexSize }) };
    },
    hexToClient(q, r) {
      const rect = canvas.getBoundingClientRect();
      const s = worldToScreen(hexToPixel(q, r), deps.getCamera(), viewport);
      return { x: rect.left + s.x / viewport.dpr, y: rect.top + s.y / viewport.dpr };
    },
    // Where the in-map cards hang: a point `lift` hex radii above the hex
    // centre, in CSS px relative to the canvas, plus the on-screen hex radius.
    anchorClient(q, r, lift = 0) {
      const cam = deps.getCamera();
      const p = hexToPixel(q, r);
      const s = worldToScreen({ x: p.x, y: p.y - lift * hexSize }, cam, viewport);
      const x = s.x / viewport.dpr;
      const y = s.y / viewport.dpr;
      // Off screen with the same allowance as in the 3D view.
      const inView = (v, size) => v >= -0.1 * size && v <= 1.1 * size;
      return { x, y, scale: hexSize * cam.zoom, visible: inView(x, viewport.width) && inView(y, viewport.height) };
    },
    // What a mark on the map must not cover: units with their health bars, the
    // route, cities and their tags, resources and camps, as boxes on screen in CSS px
    // relative to the canvas.
    takenBoxes(frame) {
      const cam = deps.getCamera();
      const around = (list, left, top, w, h) => list.map(hex => {
        const p = standsAt(hex);
        return { x: p.x + left, y: p.y + top, w, h };
      });
      const badge = hexSize * BADGE.r;
      return [
        ...tags,
        ...around(frame.units, -17, -22, 34, 39),
        ...around(frame.units.filter(u => u.working), -19, 19, 38, 13),
        ...routeAt.map(({ x, y }) => ({ x: x - 5, y: y - 5, w: 10, h: 10 })),
        ...around(frame.cities, -25, -25, 50, 50),
        ...around(frame.camps, -hexSize * 0.7, -hexSize * 0.7, hexSize * 1.4, hexSize * 1.4),
        ...around(frame.resources, hexSize * BADGE.dx - badge, hexSize * BADGE.dz - badge, badge * 2, badge * 2),
      ].map(({ x, y, w, h }) => {
        const s = worldToScreen({ x, y }, cam, viewport);
        return { x: s.x / viewport.dpr, y: s.y / viewport.dpr, w: w * cam.zoom, h: h * cam.zoom };
      });
    },
    dispose() {},
  };
}

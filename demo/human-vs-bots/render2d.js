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
import { FOG_SEEN_DIM, FOG_UNKNOWN_COLOR } from './scene-layout.js';
import { roadLinks } from './terrain-work.js';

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

// deps: { canvas, hexSize, getCamera, setCamera, getCameraLimits, getAssets,
//         mapBounds, invalidate }
export function createRenderer2D(deps) {
  const { canvas, hexSize } = deps;
  const ctx = canvas.getContext('2d');
  const viewport = { width: 1, height: 1, dpr: 1 };
  const terrainCache = { canvas: null, signature: '', bounds: null, scale: 1, dpr: 0 };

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

  // An unknown hex: opaque dark parchment with a faint hatch, so it never
  // reads as water and gives no terrain away.
  function drawUnknownCell(c, x, y) {
    c.save();
    hexPath(c, x, y);
    c.clip();
    c.fillStyle = FOG_UNKNOWN_COLOR;
    c.fillRect(x - hexSize, y - hexSize, hexSize * 2, hexSize * 2);
    c.strokeStyle = 'rgba(214, 190, 140, 0.1)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (let d = -hexSize * 2; d <= hexSize * 2; d += 9) {
      c.moveTo(x + d - hexSize, y - hexSize);
      c.lineTo(x + d + hexSize, y + hexSize);
    }
    c.stroke();
    c.restore();
    c.strokeStyle = 'rgba(214, 190, 140, 0.12)';
    c.lineWidth = 1;
    hexPath(c, x, y);
    c.stroke();
  }

  // Roads: packed earth from the hex centre to the middle of every edge it
  // shares with another road hex; a lone road hex shows a short stub.
  function drawRoad(c, cell, works, cityKeys) {
    const { x, y } = cell;
    const links = roadLinks(cell.q, cell.r, (q, r) => (works.get(`${q},${r}`) || '').includes('r'), (q, r) => !!cityKeys?.has(`${q},${r}`));
    const ends = links.map(i => {
      const [dq, dr] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]][i];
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

  function drawWorks(c, cell, works, cityKeys) {
    const code = works?.get(`${cell.q},${cell.r}`);
    if (!code) return;
    if (code.includes('f')) drawFarm(c, cell, cell.owner);
    if (code.includes('m')) drawMine(c, cell);
    if (code.includes('r')) drawRoad(c, cell, works, cityKeys);
  }

  function drawHexCell(c, cell, assets, fog = null, works = null, cityKeys = null) {
    const { x, y, terrain } = cell;
    const status = fogStatus(fog, cell.q, cell.r);
    if (status === 'unknown') {
      drawUnknownCell(c, x, y);
      return;
    }
    const sprite = assets.terrains[terrain];
    c.save();
    hexPath(c, x, y);
    c.clip();
    if (sprite) {
      c.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high';
      const terrainSize = hexSize * 2.16;
      c.drawImage(sprite, x - terrainSize / 2, y - terrainSize / 2, terrainSize, terrainSize);
    } else {
      c.fillStyle = terrain === 'water'
        ? '#1e3a8a'
        : terrain === 'forest'
          ? '#14532d'
          : terrain === 'hill'
            ? '#6b7280'
            : terrain === 'desert'
              ? '#a16207'
              : '#166534';
      c.fillRect(x - hexSize, y - hexSize, hexSize * 2, hexSize * 2);
    }
    drawWorks(c, cell, works, cityKeys);
    if (cell.owner === 'human') {
      c.fillStyle = 'rgba(96, 165, 250, 0.18)';
      c.fillRect(x - hexSize, y - hexSize, hexSize * 2, hexSize * 2);
    } else if (cell.owner === 'bot') {
      c.fillStyle = 'rgba(248, 113, 113, 0.18)';
      c.fillRect(x - hexSize, y - hexSize, hexSize * 2, hexSize * 2);
    }
    if (status === 'seen') {
      c.fillStyle = `rgba(6, 8, 14, ${FOG_SEEN_DIM})`;
      c.fillRect(x - hexSize, y - hexSize, hexSize * 2, hexSize * 2);
    }
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.14)';
    c.lineWidth = 1;
    hexPath(c, x, y);
    c.stroke();
  }

  // Terrain, border tint and grid lines are pre-rendered into an offscreen
  // canvas and rebuilt only when the map, the borders, the sprites or the
  // screen density change.
  function rebuildTerrainCache(frame, signature, assets) {
    const bounds = deps.mapBounds();
    const worldW = Math.max(1, bounds.maxX - bounds.minX);
    const worldH = Math.max(1, bounds.maxY - bounds.minY);
    let scale = Math.min(3, Math.max(1.5, viewport.dpr * 1.5));
    scale = Math.min(scale, 4096 / worldW, 4096 / worldH, Math.sqrt(12e6 / (worldW * worldH)));
    const layer = terrainCache.canvas || document.createElement('canvas');
    layer.width = Math.ceil(worldW * scale);
    layer.height = Math.ceil(worldH * scale);
    const layerCtx = layer.getContext('2d');
    layerCtx.setTransform(1, 0, 0, 1, 0, 0);
    layerCtx.clearRect(0, 0, layer.width, layer.height);
    layerCtx.setTransform(scale, 0, 0, scale, -bounds.minX * scale, -bounds.minY * scale);
    const cityKeys = new Set(frame.cities.map(city => `${city.q},${city.r}`));
    for (const cell of frame.cells) drawHexCell(layerCtx, cell, assets, frame.fog, frame.works, cityKeys);
    Object.assign(terrainCache, { canvas: layer, signature, bounds, scale, dpr: viewport.dpr });
  }

  function drawTerrainLayer(frame, camera, assets) {
    const loaded = Object.values(assets.terrains).filter(Boolean).length;
    const signature = `${frame.mapVersion}|${loaded}|${viewport.dpr}|${frame.ownerSignature}|${frame.fogSignature || ''}|${frame.worksSignature || ''}|${frame.cities.length}`;
    if (signature !== terrainCache.signature || !terrainCache.canvas) rebuildTerrainCache(frame, signature, assets);
    const { canvas: layer, bounds } = terrainCache;
    // Zoomed in past the cache's density: draw only the visible hexes
    // straight from the sprites so the terrain stays sharp.
    if (camera.zoom * viewport.dpr > terrainCache.scale * 1.15) {
      const cityKeys = new Set(frame.cities.map(city => `${city.q},${city.r}`));
      const topLeft = screenToWorld({ x: 0, y: 0 }, camera, viewport);
      const bottomRight = screenToWorld({ x: canvas.width, y: canvas.height }, camera, viewport);
      for (const cell of frame.cells) {
        if (cell.x < topLeft.x - hexSize || cell.x > bottomRight.x + hexSize) continue;
        if (cell.y < topLeft.y - hexSize || cell.y > bottomRight.y + hexSize) continue;
        drawHexCell(ctx, cell, assets, frame.fog, frame.works, cityKeys);
      }
      return;
    }
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(layer, bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  }

  function drawBackground() {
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

  // Move, capture, attack and conquer hints for the selected unit.
  function drawHighlights(h) {
    for (const m of h.move) {
      const p = hexToPixel(m.q, m.r);
      ctx.fillStyle = m.capture ? 'rgba(251, 191, 36, 0.4)' : 'rgba(167, 243, 208, 0.32)';
      hexPath(ctx, p.x, p.y, 0.82);
      ctx.fill();
    }
    ctx.lineWidth = 3;
    for (const a of h.attack) {
      const p = hexToPixel(a.q, a.r);
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.95)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, hexSize * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const c of h.conquer) {
      const p = hexToPixel(c.q, c.r);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.95)';
      hexPath(ctx, p.x, p.y, 0.8);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  function drawCity(city, assets) {
    const pos = hexToPixel(city.q, city.r);
    const size = 50;
    if (city.selected) {
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, hexSize - 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    // The city art follows its owner's era (Frontier .. Orbital).
    const sprite = assets.cityEras?.[city.era || 0] || assets.city;
    if (sprite) {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sprite, pos.x - size / 2, pos.y - size / 2, size, size);
    } else {
      ctx.fillStyle = sideColorOf(city.owner);
      ctx.fillRect(pos.x - 14, pos.y - 14, 28, 28);
    }
  }

  // Name plate, idle tag and pop badge: drawn after every unit so a unit on
  // or next to the city never covers them.
  function drawCityOverlay(city) {
    const pos = hexToPixel(city.q, city.r);
    const sideColor = sideColorOf(city.owner);
    const idle = city.idle;
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const label = city.capital ? `${city.name} *` : city.name;
    const tag = idle ? 'IDLE' : '';
    const labelWidth = ctx.measureText(label).width;
    ctx.font = 'bold 9px system-ui';
    const tagWidth = tag ? ctx.measureText(tag).width + 10 : 0;
    const plateWidth = Math.max(40, labelWidth + 12 + (tag ? tagWidth + 4 : 0));
    const plateY = pos.y - hexSize - 4;
    const left = pos.x - plateWidth / 2;
    ctx.fillStyle = 'rgba(11, 16, 32, 0.9)';
    ctx.fillRect(left, plateY - 9, plateWidth, 16);
    ctx.fillStyle = sideColor;
    ctx.fillRect(left, plateY + 5, plateWidth, 2);
    if (idle) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(left - 0.75, plateY - 9.75, plateWidth + 1.5, 17.5);
      const tagX = left + plateWidth - 6 - tagWidth;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(tagX, plateY - 6, tagWidth, 11);
      ctx.fillStyle = '#1f1500';
      ctx.fillText(tag, tagX + tagWidth / 2, plateY + 3);
    }
    ctx.font = 'bold 11px system-ui';
    ctx.fillStyle = '#f8fafc';
    const labelCentre = idle ? left + 6 + labelWidth / 2 : pos.x;
    ctx.fillText(label, labelCentre, plateY + 3);

    const bx = pos.x - 18;
    const by = pos.y + 16;
    ctx.fillStyle = sideColor;
    ctx.beginPath();
    ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(11, 16, 32, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#0b1020';
    ctx.font = 'bold 11px system-ui';
    ctx.fillText(String(city.pop), bx, by + 4);
    ctx.lineWidth = 1;
  }

  function drawUnit(unit, assets) {
    const pos = hexToPixel(unit.q, unit.r);
    const image = assets.units[unit.unitType];
    ctx.fillStyle = unit.kind === 'human' ? '#60a5fa' : '#f87171';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 17, 0, Math.PI * 2);
    ctx.fill();
    if (image) {
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, pos.x - 18, pos.y - 18, 36, 36);
      if (unit.kind === 'bot' && unit.unitType !== 'settler') {
        ctx.fillStyle = 'rgba(248, 113, 113, 0.35)';
        ctx.fillRect(pos.x - 18, pos.y - 18, 36, 36);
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
    } else {
      ctx.fillStyle = '#e5e7eb';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(UNIT_LETTERS[unit.unitType] || '?', pos.x, pos.y + 4);
    }
    if (unit.selected) {
      if (assets.uiCrosshair) {
        ctx.globalAlpha = 0.5;
        ctx.drawImage(assets.uiCrosshair, pos.x - 30, pos.y - 28, 60, 54);
        ctx.globalAlpha = 1;
      } else {
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 21, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
    const hpPct = Math.max(0, Math.min(1, unit.hpPct));
    ctx.fillStyle = 'rgba(0,0,0,.58)';
    ctx.fillRect(pos.x - 16, pos.y - 22, 32, 5);
    ctx.fillStyle = hpPct > 0.55 ? '#22c55e' : hpPct > 0.3 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(pos.x - 16, pos.y - 22, 32 * hpPct, 5);
    if (unit.working) drawWorkPlate(unit, pos);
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
    ctx.font = 'bold 9px system-ui';
    const w = Math.max(38, ctx.measureText(text).width + 10);
    const x = pos.x - w / 2;
    const y = pos.y + 19;
    ctx.fillStyle = 'rgba(11, 16, 32, 0.9)';
    ctx.fillRect(x, y, w, 13);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(x, y + 11, w * (1 - turnsLeft / Math.max(1, turns)), 2);
    ctx.fillStyle = '#fde68a';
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
    fit(fit2d) {
      deps.setCamera(fit2d, { touched: false });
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
      if (dpr !== terrainCache.dpr) terrainCache.signature = '';
      return changed;
    },
    render(frame) {
      const cam = deps.getCamera();
      const assets = deps.getAssets();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawBackground();
      ctx.setTransform(...cameraTransform(cam, viewport));
      drawTerrainLayer(frame, cam, assets);
      drawHighlights(frame.highlights);
      for (const city of frame.cities) drawCity(city, assets);
      for (const unit of frame.units) drawUnit(unit, assets);
      for (const city of frame.cities) drawCityOverlay(city);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
    pickClient(clientX, clientY) {
      const world = screenToWorld(clientToScreen(clientX, clientY), deps.getCamera(), viewport);
      return pixelToHex(world.x, world.y, hexSize);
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
      return { x: s.x / viewport.dpr, y: s.y / viewport.dpr, scale: hexSize * cam.zoom, visible: true };
    },
    dispose() {},
  };
}

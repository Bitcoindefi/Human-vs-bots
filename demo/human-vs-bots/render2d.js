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

const UNIT_LETTERS = { warrior: 'W', car: 'C', robot: 'R', settler: 'S' };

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

  function drawHexCell(c, cell, assets, fog = null) {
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
    for (const cell of frame.cells) drawHexCell(layerCtx, cell, assets, frame.fog);
    Object.assign(terrainCache, { canvas: layer, signature, bounds, scale, dpr: viewport.dpr });
  }

  function drawTerrainLayer(frame, camera, assets) {
    const loaded = Object.values(assets.terrains).filter(Boolean).length;
    const signature = `${frame.mapVersion}|${loaded}|${viewport.dpr}|${frame.ownerSignature}|${frame.fogSignature || ''}`;
    if (signature !== terrainCache.signature || !terrainCache.canvas) rebuildTerrainCache(frame, signature, assets);
    const { canvas: layer, bounds } = terrainCache;
    // Zoomed in past the cache's density: draw only the visible hexes
    // straight from the sprites so the terrain stays sharp.
    if (camera.zoom * viewport.dpr > terrainCache.scale * 1.15) {
      const topLeft = screenToWorld({ x: 0, y: 0 }, camera, viewport);
      const bottomRight = screenToWorld({ x: canvas.width, y: canvas.height }, camera, viewport);
      for (const cell of frame.cells) {
        if (cell.x < topLeft.x - hexSize || cell.x > bottomRight.x + hexSize) continue;
        if (cell.y < topLeft.y - hexSize || cell.y > bottomRight.y + hexSize) continue;
        drawHexCell(ctx, cell, assets, frame.fog);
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

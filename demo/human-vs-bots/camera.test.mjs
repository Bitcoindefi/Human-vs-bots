import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cameraTransform,
  centerOn,
  clampPan,
  clampZoom,
  DEFAULT_LIMITS,
  fitToView,
  panBy,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from './camera.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('screenToWorld(worldToScreen(p)) == p at zoom 0.5/1/2.5 and DPR 1/2/3', () => {
  const points = [{ x: 0, y: 0 }, { x: 123.4, y: -56.7 }, { x: -800, y: 950.25 }];
  for (const zoom of [0.5, 1, 2.5]) {
    for (const dpr of [1, 2, 3]) {
      const camera = { x: 210, y: -35, zoom };
      const viewport = { width: 1100, height: 760, dpr };
      for (const p of points) {
        const back = screenToWorld(worldToScreen(p, camera, viewport), camera, viewport);
        close(back.x, p.x, 1e-6);
        close(back.y, p.y, 1e-6);
      }
    }
  }
});

test('worldToScreen puts the camera point at the viewport centre in device pixels', () => {
  const s = worldToScreen({ x: 50, y: 60 }, { x: 50, y: 60, zoom: 2 }, { width: 400, height: 300, dpr: 2 });
  assert.deepEqual(s, { x: 400, y: 300 });
});

test('cameraTransform matches worldToScreen', () => {
  const camera = { x: 77, y: 12, zoom: 1.7 };
  const viewport = { width: 390, height: 600, dpr: 3 };
  const [a, , , d, e, f] = cameraTransform(camera, viewport);
  const p = { x: -14, y: 230 };
  const s = worldToScreen(p, camera, viewport);
  close(a * p.x + e, s.x, 1e-6);
  close(d * p.y + f, s.y, 1e-6);
});

test('fitToView keeps the bounds inside the viewport', () => {
  const cases = [
    { bounds: { minX: -30, minY: -30, maxX: 1100, maxY: 650 }, viewport: { width: 1060, height: 790, dpr: 1 } },
    { bounds: { minX: 0, minY: 0, maxX: 1100, maxY: 650 }, viewport: { width: 390, height: 600, dpr: 3 } },
    { bounds: { minX: 100, minY: 100, maxX: 140, maxY: 120 }, viewport: { width: 800, height: 600, dpr: 2 } },
  ];
  for (const { bounds, viewport } of cases) {
    const margin = 12;
    const camera = fitToView(bounds, viewport, margin);
    assert.ok(camera.zoom <= DEFAULT_LIMITS.maxZoom);
    for (const corner of [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
      { x: bounds.maxX, y: bounds.minY },
    ]) {
      const s = worldToScreen(corner, camera, viewport);
      assert.ok(s.x >= margin * viewport.dpr - 1e-6 && s.x <= (viewport.width - margin) * viewport.dpr + 1e-6, `x ${s.x}`);
      assert.ok(s.y >= margin * viewport.dpr - 1e-6 && s.y <= (viewport.height - margin) * viewport.dpr + 1e-6, `y ${s.y}`);
    }
  }
});

test('zoomAt keeps the world point under the cursor fixed and clamps zoom', () => {
  const viewport = { width: 1000, height: 700, dpr: 2 };
  const camera = { x: 300, y: 200, zoom: 1 };
  const cursor = { x: 1500, y: 300 };
  const before = screenToWorld(cursor, camera, viewport);
  const zoomed = zoomAt(camera, cursor, 1.8, viewport);
  assert.equal(zoomed.zoom, 1.8);
  const after = screenToWorld(cursor, zoomed, viewport);
  close(after.x, before.x, 1e-6);
  close(after.y, before.y, 1e-6);
  assert.equal(zoomAt(camera, cursor, 99, viewport).zoom, DEFAULT_LIMITS.maxZoom);
  assert.equal(zoomAt(camera, cursor, 0.01, viewport).zoom, DEFAULT_LIMITS.minZoom);
  assert.equal(clampZoom(NaN), 1);
});

test('panBy moves the world with the pointer', () => {
  const viewport = { width: 500, height: 500, dpr: 2 };
  const camera = { x: 0, y: 0, zoom: 2 };
  const p = { x: 40, y: 40 };
  const s1 = worldToScreen(p, camera, viewport);
  const moved = panBy(camera, 30, -20, viewport);
  const s2 = worldToScreen(p, moved, viewport);
  close(s2.x - s1.x, 30, 1e-9);
  close(s2.y - s1.y, -20, 1e-9);
  assert.deepEqual(centerOn(camera, { x: 5, y: 6 }), { x: 5, y: 6, zoom: 2 });
});

test('clampPan keeps the map on screen', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
  const viewport = { width: 400, height: 300, dpr: 1 };
  const margin = 20;
  // Zoomed in: the view may not scroll past the bounds by more than margin.
  for (const camera of [{ x: -5000, y: -5000, zoom: 1 }, { x: 9000, y: 9000, zoom: 1 }, { x: 500, y: 300, zoom: 1 }]) {
    const c = clampPan(camera, bounds, viewport, margin);
    const topLeft = screenToWorld({ x: 0, y: 0 }, c, viewport);
    const bottomRight = screenToWorld({ x: viewport.width, y: viewport.height }, c, viewport);
    assert.ok(topLeft.x >= bounds.minX - margin - 1e-9 && bottomRight.x <= bounds.maxX + margin + 1e-9);
    assert.ok(topLeft.y >= bounds.minY - margin - 1e-9 && bottomRight.y <= bounds.maxY + margin + 1e-9);
  }
  // Inside the allowed range nothing changes.
  assert.deepEqual(clampPan({ x: 500, y: 300, zoom: 1 }, bounds, viewport, margin), { x: 500, y: 300, zoom: 1 });
  // Zoomed out so the whole map fits: the camera is centred.
  const out = clampPan({ x: -400, y: 900, zoom: 0.2 }, bounds, viewport, margin);
  assert.deepEqual(out, { x: 500, y: 300, zoom: 0.2 });
});

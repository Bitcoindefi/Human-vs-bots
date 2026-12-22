import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cameraTransform,
  centerOn,
  clampPan,
  clampZoom,
  clearestShift,
  DEFAULT_LIMITS,
  fitToView,
  freeRect,
  panBy,
  roomyRect,
  screenToWorld,
  shiftToRect,
  tapFriendlyFit,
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

test('clampPan with keep never snaps a camera left out of range, and only lets it move back', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
  const viewport = { width: 400, height: 300, dpr: 1 };
  const margin = 20;
  // At zoom 1 the hard range is x in [180, 820], y in [130, 470].
  const outside = { x: 60, y: 300, zoom: 1 };
  // Re-applying the clamp to the same camera keeps it (no snap after 3D -> 2D).
  assert.deepEqual(clampPan(outside, bounds, viewport, margin, outside), outside);
  // Moving further out is stopped at the current overshoot.
  assert.deepEqual(clampPan({ x: 10, y: 300, zoom: 1 }, bounds, viewport, margin, outside), outside);
  // Moving back toward the map is free, and the allowance shrinks with it.
  const back = clampPan({ x: 120, y: 300, zoom: 1 }, bounds, viewport, margin, outside);
  assert.equal(back.x, 120);
  assert.equal(clampPan({ x: 60, y: 300, zoom: 1 }, bounds, viewport, margin, back).x, 120);
  // A camera that was in range clamps exactly as without keep (zoom-out recentres).
  const inside = { x: 200, y: 300, zoom: 1 };
  assert.deepEqual(clampPan({ x: -400, y: 900, zoom: 0.2 }, bounds, viewport, margin, inside), { x: 500, y: 300, zoom: 0.2 });
  assert.deepEqual(clampPan({ x: 0, y: 300, zoom: 1 }, bounds, viewport, margin, inside), { x: 180, y: 300, zoom: 1 });
  // A bad keep is ignored.
  assert.deepEqual(clampPan({ x: 0, y: 300, zoom: 1 }, bounds, viewport, margin, { x: NaN, y: 1, zoom: 1 }), { x: 180, y: 300, zoom: 1 });
});

test('tapFriendlyFit leaves wide viewports alone', () => {
  const fit = { x: 400, y: 300, zoom: 0.5 };
  assert.deepEqual(tapFriendlyFit(fit, { width: 1070, height: 860, dpr: 1 }, { focus: { x: 100, y: 200 } }), fit);
});

test('tapFriendlyFit gives hexes of at least 44 CSS px at 390x664 and centres on the focus', () => {
  const hexWidthWorld = Math.sqrt(3) * 34;
  const fit = { x: 400, y: 300, zoom: 0.4 };
  const out = tapFriendlyFit(fit, { width: 390, height: 664, dpr: 3 }, { focus: { x: 120, y: 210 }, hexWidthWorld });
  assert.ok(out.zoom * hexWidthWorld >= 44 - 1e-9);
  assert.equal(out.x, 120);
  assert.equal(out.y, 210);
  // A fit that is already close enough is kept.
  const near = { x: 1, y: 2, zoom: 0.9 };
  assert.deepEqual(tapFriendlyFit(near, { width: 390, height: 664 }, { focus: { x: 5, y: 5 }, hexWidthWorld }), near);
});

test('tapFriendlyFit with land bounds pulls a coastal capital toward the island, keeping it on screen', () => {
  const hexWidthWorld = Math.sqrt(3) * 34;
  const viewport = { width: 390, height: 664, dpr: 3 };
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
  const focus = { x: 40, y: 300 };
  const out = tapFriendlyFit({ x: 500, y: 300, zoom: 0.3 }, viewport, { focus, bounds, hexWidthWorld });
  const halfW = viewport.width / (2 * out.zoom);
  // The view's left edge sits on the land edge instead of out at sea.
  close(out.x - halfW, bounds.minX);
  assert.ok(out.x > focus.x);
  assert.ok(Math.abs(focus.x - out.x) <= halfW);
  // On the short axis the island is smaller than the view: centred.
  assert.ok(Math.abs(out.y - 300) < 1e-9 || bounds.maxY - bounds.minY > viewport.height / out.zoom);
});

test('freeRect finds the best room between the panels for the shape asked for', () => {
  const view = { width: 1345, height: 740 };
  const status = { left: 9, top: 8, right: 1015, bottom: 35 };
  const briefing = { left: 9, top: 110, right: 348, bottom: 309 };
  const tools = { left: 1283, top: 8, right: 1336, bottom: 486 };
  const dock = { left: 960, top: 610, right: 1336, bottom: 732 };
  const panels = [status, briefing, tools, dock];
  const rect = freeRect(view, panels, { width: 600, height: 330 }, { gap: 10 });
  assert.deepEqual(rect, { left: 358, top: 45, right: 1273, bottom: 600 });
  for (const p of panels) assert.ok(p.left >= rect.right || p.right <= rect.left || p.top >= rect.bottom || p.bottom <= rect.top);
  // Nothing in the way: the whole view. Hardly any room: also the whole view.
  const whole = { left: 10, top: 10, right: 1335, bottom: 730 };
  assert.deepEqual(freeRect(view, [], { width: 1, height: 1 }), whole);
  assert.deepEqual(freeRect(view, [{ left: 100, top: 100, right: 1245, bottom: 640 }], { width: 1, height: 1 }), whole);
});

test('shiftToRect moves what the view centre showed to the middle of the rect', () => {
  const view = { width: 1000, height: 600, dpr: 2 };
  const rect = { left: 300, top: 100, right: 900, bottom: 500 };
  const moved = shiftToRect({ x: 50, y: 70, zoom: 1.5 }, view, rect);
  const at = worldToScreen({ x: 50, y: 70 }, moved, view);
  close(at.x / 2, 600);
  close(at.y / 2, 300);
});

test('clearestShift moves only as far as it pays off', () => {
  const view = { width: 390, height: 700 };
  const tools = { left: 320, top: 0, right: 390, bottom: 400 };
  const row = y => [40, 100, 160, 220, 280, 340].map(x => ({ x, y }));
  // The last column sits under the tools: a few px to the left clears it.
  assert.deepEqual(clearestShift([...row(200), ...row(260)], [tools], view), { x: -30, y: 0 });
  // Nothing covered: stay.
  assert.deepEqual(clearestShift(row(500), [tools], view), { x: 0, y: 0 });
  assert.deepEqual(clearestShift([], [tools], view), { x: 0, y: 0 });
});

test('roomyRect trades a covered corner for bigger hexes, and only then', () => {
  const view = { width: 1366, height: 760 };
  const want = { width: 1000, height: 900 };
  // A plate in the top left corner and a small one in the bottom right.
  const panels = [{ left: 8, top: 8, right: 700, bottom: 190 }, { left: 1150, top: 680, right: 1360, bottom: 750 }];
  const scale = r => Math.min((r.right - r.left) / want.width, (r.bottom - r.top) / want.height);
  const grid = weight => Array.from({ length: 100 }, (_, i) => ({ x: ((i % 10) + 0.5) / 10, y: (Math.floor(i / 10) + 0.5) / 10, weight: weight((i % 10) / 10, Math.floor(i / 10) / 10) }));
  const strict = freeRect(view, panels, want);
  // Nothing worth seeing under the plate: use the whole height.
  const open = roomyRect(view, panels, want, grid((x, y) => (y > 0.35 ? 1 : 0)));
  assert.ok(scale(open) > scale(strict) * 1.2);
  // All of it matters: stay clear of the plate.
  assert.deepEqual(roomyRect(view, panels, want, grid(() => 1), { price: 40 }), strict);
  assert.deepEqual(roomyRect(view, panels, want, []), strict);
});

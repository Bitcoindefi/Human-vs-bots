import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clampRig,
  distanceToZoom,
  fillView,
  fitRigToRect,
  panRig,
  PITCH_MAX,
  PITCH_MIN,
  placeRigAt,
  poseOf,
  rigFrom2D,
  rigTo2D,
  rotateRig,
  screenBoxOf,
  TARGET_Y,
  tiltRig,
  wrapYaw,
  zoomRigAt,
  zoomToDistance,
} from './camera3d.js';
import { projectPoint, rayPlaneY, screenRay } from './pick3d.js';

const DEG = Math.PI / 180;
const HEX = 34;
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('zoomToDistance and distanceToZoom are inverse', () => {
  for (const zoom of [0.35, 1, 2.5]) {
    for (const h of [400, 900]) {
      close(distanceToZoom(zoomToDistance(zoom, h, HEX), h, HEX), zoom, 1e-12);
    }
  }
  assert.ok(zoomToDistance(2, 800, HEX) < zoomToDistance(1, 800, HEX));
});

test('2D -> 3D -> 2D keeps x, y and zoom', () => {
  const vp = { width: 1000, height: 700 };
  for (const cam of [{ x: 0, y: 0, zoom: 1 }, { x: 345.6, y: 210.2, zoom: 0.62 }, { x: -50, y: 800, zoom: 2.4 }]) {
    const back = rigTo2D(rigFrom2D(cam, { yaw: 1.2, pitch: 0.9 }, vp, HEX), vp, HEX);
    close(back.x, cam.x);
    close(back.y, cam.y);
    close(back.zoom, cam.zoom);
  }
});

test('pitch clamps to 30..85 degrees and yaw wraps', () => {
  const rig = { tx: 0, tz: 0, distance: 10, yaw: 0, pitch: 55 * DEG };
  close(tiltRig(rig, 2).pitch, PITCH_MAX);
  close(tiltRig(rig, -2).pitch, PITCH_MIN);
  close(PITCH_MIN, 30 * DEG);
  close(PITCH_MAX, 85 * DEG);
  close(rotateRig(rig, 3 * Math.PI).yaw, Math.PI);
  close(wrapYaw(-0.5), 2 * Math.PI - 0.5);
  close(clampRig({ ...rig, pitch: 2 }).pitch, PITCH_MAX);
});

test('at yaw 0 the camera sits at +z of the target', () => {
  const pose = poseOf({ tx: 3, tz: 4, distance: 10, yaw: 0, pitch: 55 * DEG });
  close(pose.position.x, 3);
  assert.ok(pose.position.z > 4);
  assert.ok(pose.position.y > TARGET_Y);
  close(pose.target.y, TARGET_Y);
});

test('zoomRigAt keeps the ground point under the cursor fixed', () => {
  const vp = { width: 900, height: 600 };
  const rig = { tx: 5, tz: 4, distance: 12, yaw: 0.7, pitch: 50 * DEG };
  for (const point of [{ x: 450, y: 300 }, { x: 120, y: 500 }, { x: 800, y: 160 }]) {
    for (const factor of [1.5, 0.6]) {
      const before = rayPlaneY(screenRay(poseOf(rig), vp, point), TARGET_Y);
      const next = zoomRigAt(rig, vp, point, factor, { minDistance: 1, maxDistance: 100 });
      const after = rayPlaneY(screenRay(poseOf(next), vp, point), TARGET_Y);
      close(after.x, before.x, 1e-6);
      close(after.z, before.z, 1e-6);
      close(next.distance, rig.distance / factor, 1e-9);
    }
  }
});

test('zoom respects the distance limits', () => {
  const vp = { width: 900, height: 600 };
  const rig = { tx: 0, tz: 0, distance: 12, yaw: 0, pitch: 50 * DEG };
  assert.equal(zoomRigAt(rig, vp, { x: 450, y: 300 }, 100, { minDistance: 5, maxDistance: 20 }).distance, 5);
  assert.equal(zoomRigAt(rig, vp, { x: 450, y: 300 }, 0.01, { minDistance: 5, maxDistance: 20 }).distance, 20);
});

test('pan grabs the ground; with yaw 90 degrees it moves along the rotated axis', () => {
  const vp = { width: 900, height: 600 };
  const rig = { tx: 0, tz: 0, distance: 12, yaw: 0, pitch: 55 * DEG };
  const a = panRig(rig, vp, { x: 450, y: 300 }, { x: 550, y: 300 });
  assert.ok(a.tx < 0);
  close(a.tz, 0, 1e-9);
  const rotated = { ...rig, yaw: 90 * DEG };
  const b = panRig(rotated, vp, { x: 450, y: 300 }, { x: 550, y: 300 });
  close(b.tx, 0, 1e-9);
  assert.ok(Math.abs(b.tz) > 0.5);
  // The grabbed point ends under the pointer.
  const g0 = rayPlaneY(screenRay(poseOf(rotated), vp, { x: 450, y: 300 }), TARGET_Y);
  const g1 = rayPlaneY(screenRay(poseOf(b), vp, { x: 550, y: 300 }), TARGET_Y);
  close(g0.x, g1.x, 1e-9);
  close(g0.z, g1.z, 1e-9);
});

test('fitRigToRect fills the free rect with the ground box, centred, at several yaws', () => {
  const vp = { width: 1070, height: 860 };
  const bounds = { minX: 3.5, maxX: 25, minZ: 1.5, maxZ: 16.5 };
  const rect = { left: 360, top: 170, right: 1000, bottom: 640 };
  const corners = [3.5, 25].flatMap(x => [1.5, 16.5].flatMap(z => [0, 0.55].map(y => ({ x, y, z }))));
  for (const yaw of [0, 60 * DEG, 200 * DEG]) {
    const start = { tx: 0, tz: 0, distance: 9, yaw, pitch: 55 * DEG };
    const rig = fitRigToRect(start, vp, bounds, rect);
    close(rig.pitch, start.pitch);
    close(rig.yaw, yaw);
    const box = screenBoxOf(rig, vp, corners);
    close((box.left + box.right) / 2, 680, 2);
    close((box.top + box.bottom) / 2, 405, 2);
    const share = Math.max((box.right - box.left) / 640, (box.bottom - box.top) / 470);
    close(share, 1, 0.01);
  }
});

test('fitRigToRect draws a slanted patch bigger than its box would be', () => {
  const vp = { width: 1366, height: 740 };
  const bounds = { minX: 0, maxX: 20, minZ: 0, maxZ: 14 };
  const rect = { left: 380, top: 110, right: 1270, bottom: 700 };
  // Wide at the far side, narrow at the near one.
  const outline = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 0, z: 14 }, { x: 6, z: 14 }];
  const start = { tx: 0, tz: 0, distance: 9, yaw: 0, pitch: 55 * DEG };
  const rig = fitRigToRect(start, vp, bounds, rect, {}, { outline });
  assert.ok(rig.distance < fitRigToRect(start, vp, bounds, rect).distance);
  const box = screenBoxOf(rig, vp, outline.flatMap(p => [0, 0.55].map(y => ({ ...p, y }))));
  assert.ok(box.left > rect.left - 2 && box.right < rect.right + 2 && box.top > rect.top - 2 && box.bottom < rect.bottom + 2, JSON.stringify(box));
});

test('fitRigToRect stops at the zoom limits', () => {
  const vp = { width: 1070, height: 860 };
  const rect = { left: 0, top: 0, right: 1070, bottom: 860 };
  const start = { tx: 0, tz: 0, distance: 20, yaw: 0, pitch: 55 * DEG };
  const limits = { minDistance: 12, maxDistance: 30 };
  assert.equal(fitRigToRect(start, vp, { minX: 0, maxX: 1, minZ: 0, maxZ: 1 }, rect, limits).distance, 12);
  assert.equal(fitRigToRect(start, vp, { minX: 0, maxX: 400, minZ: 0, maxZ: 400 }, rect, limits).distance, 30);
});

test('placeRigAt draws a ground point at the asked screen point, at the same distance', () => {
  const vp = { width: 390, height: 760 };
  const rig = placeRigAt({ tx: 0, tz: 0, distance: 15, yaw: 0.4, pitch: 55 * DEG }, vp, 6, 9, { x: 160, y: 470 });
  assert.equal(rig.distance, 15);
  const box = screenBoxOf(rig, vp, [{ x: 6, y: TARGET_Y, z: 9 }]);
  close(box.left, 160, 1e-6);
  close(box.top, 470, 1e-6);
});

test('clampRig keeps the target inside the bounds plus 2', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 8 };
  const r = clampRig({ tx: 40, tz: -30, distance: 10, yaw: 0, pitch: 1 }, { bounds, pad: 2, minDistance: 1, maxDistance: 50 });
  assert.equal(r.tx, 12);
  assert.equal(r.tz, -2);
});

test('fillView moves over from the edge of the map, never past what it looked at', () => {
  const vp = { width: 390, height: 844 };
  const rect = { left: 0, right: 390, top: 50, bottom: 750 };
  // A map of 40 by 40; the view goes to its lower edge.
  const sheet = Array.from({ length: 41 }, (_, i) => i - 20).flatMap(z => [{ x: -20, z }, { x: 20, z }]);
  const lowest = rig => Math.max(...sheet.map(p => projectPoint(poseOf(rig), vp, { x: p.x, y: TARGET_Y, z: p.z })).filter(p => p.depth > 0).map(p => p.y));
  const rig = { tx: 0, tz: 19, distance: 14, yaw: 0, pitch: 55 * DEG };
  const blank = rect.bottom - lowest(rig);
  assert.ok(blank > 200, `there was blank paper: ${blank}`);
  const keep = { x: 0, z: 19, left: 100, right: 290, top: 220, bottom: 600 };
  const moved = fillView(rig, vp, sheet, rect, keep);
  const at = projectPoint(poseOf(moved), vp, { x: 0, y: TARGET_Y, z: 19 });
  assert.ok(rect.bottom - lowest(moved) < blank - 100, `${rect.bottom - lowest(moved)} of ${blank}`);
  assert.ok(at.y <= 604 && at.y > 500, `what it went to is at ${at.y}`);
  close(at.x, 195, 1e-6);
  // In the middle of the map there is nothing to fill, nor with a map smaller than the view.
  const inside = { ...rig, tz: 0 };
  assert.deepEqual(fillView(inside, vp, sheet, rect, keep), inside);
  const small = sheet.map(p => ({ x: p.x / 10, z: 19 + p.z / 10 }));
  assert.deepEqual(fillView(rig, vp, small, rect, keep), rig);
  assert.deepEqual(fillView(rig, vp, [], rect, keep), rig);
});

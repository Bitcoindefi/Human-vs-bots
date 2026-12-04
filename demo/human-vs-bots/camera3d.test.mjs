import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clampRig,
  cornersInside,
  distanceToZoom,
  fitRig,
  panRig,
  PITCH_MAX,
  PITCH_MIN,
  poseOf,
  rigFrom2D,
  rigTo2D,
  rotateRig,
  TARGET_Y,
  tiltRig,
  wrapYaw,
  zoomRigAt,
  zoomToDistance,
} from './camera3d.js';
import { rayPlaneY, screenRay } from './pick3d.js';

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

test('fitRig keeps every land corner inside the viewport at several yaws', () => {
  const vp = { width: 1070, height: 860 };
  const bounds = { minX: 3.5, maxX: 25, minZ: 1.5, maxZ: 16.5 };
  const fit2d = { x: ((bounds.minX + bounds.maxX) / 2) * HEX, y: ((bounds.minZ + bounds.maxZ) / 2) * HEX, zoom: 1.1 };
  for (const yaw of [0, 60 * DEG, 200 * DEG]) {
    const rig = fitRig(fit2d, { yaw, pitch: 40 * DEG }, vp, HEX, { bounds, margin: 16 });
    close(rig.pitch, 55 * DEG);
    close(rig.yaw, yaw);
    assert.ok(cornersInside(rig, vp, bounds, 16), `yaw ${yaw}`);
  }
});

test('clampRig keeps the target inside the bounds plus 2', () => {
  const bounds = { minX: 0, maxX: 10, minZ: 0, maxZ: 8 };
  const r = clampRig({ tx: 40, tz: -30, distance: 10, yaw: 0, pitch: 1 }, { bounds, pad: 2, minDistance: 1, maxDistance: 50 });
  assert.equal(r.tx, 12);
  assert.equal(r.tz, -2);
});

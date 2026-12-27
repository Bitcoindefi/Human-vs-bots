import assert from 'node:assert/strict';
import test from 'node:test';

import { poseOf, rigFrom2D } from './camera3d.js';
import { pickHex, pickSpot, projectPoint, rayCylinder, rayPlaneY, screenRay } from './pick3d.js';
import { cellPosition3d, createLayout, REST_REACH, topHeight } from './scene-layout.js';

const DEG = Math.PI / 180;
const HEX = 34;
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

function island() {
  const cells = [];
  const terrains = ['plains', 'forest', 'hill', 'desert', 'plains', 'forest'];
  for (let r = 0; r < 13; r++) {
    for (let q = 0; q < 18; q++) {
      const water = q <= 1 || q >= 16 || r === 0 || r === 12;
      cells.push({ q, r, terrain: water ? 'water' : terrains[(q * 7 + r * 3) % terrains.length], owner: 'neutral' });
    }
  }
  return createLayout(cells);
}

test('projectPoint then screenRay passes through the same point', () => {
  const vp = { width: 800, height: 600 };
  const pose = poseOf({ tx: 10, tz: 8, distance: 15, yaw: 0.8, pitch: 45 * DEG });
  for (const world of [{ x: 10, y: 0.25, z: 8 }, { x: 4, y: 0.55, z: 12 }, { x: 15, y: 0, z: 3 }]) {
    const s = projectPoint(pose, vp, world);
    assert.ok(s.visible);
    const ray = screenRay(pose, vp, s);
    const hit = rayPlaneY(ray, world.y);
    close(hit.x, world.x);
    close(hit.z, world.z);
  }
});

test('picking the projected top centre of every land hex returns that hex at 27 rigs', () => {
  const layout = island();
  const vp = { width: 1000, height: 760 };
  const centre = { x: ((layout.landBounds.minX + layout.landBounds.maxX) / 2) * HEX, y: ((layout.landBounds.minZ + layout.landBounds.maxZ) / 2) * HEX };
  let checked = 0;
  for (const yaw of [0, 60, 200]) {
    for (const pitch of [35, 55, 85]) {
      for (const zoom of [0.6, 1, 2]) {
        const rig = rigFrom2D({ ...centre, zoom }, { yaw: yaw * DEG, pitch: pitch * DEG }, vp, HEX);
        const pose = poseOf(rig);
        for (const cell of layout.cells) {
          if (cell.terrain === 'water') continue;
          const s = projectPoint(pose, vp, { x: cell.x, y: cell.top, z: cell.z });
          if (!s.visible || s.x < 0 || s.y < 0 || s.x > vp.width || s.y > vp.height) continue;
          const hit = pickHex(screenRay(pose, vp, s), layout, []);
          assert.deepEqual({ q: hit?.q, r: hit?.r }, { q: cell.q, r: cell.r }, `yaw ${yaw} pitch ${pitch} zoom ${zoom}`);
          checked += 1;
        }
      }
    }
  }
  assert.ok(checked > 1000, `checked ${checked}`);
});

test('a ray grazing a hill side returns the hill', () => {
  const cells = [];
  for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) cells.push({ q, r, terrain: q === 2 && r === 2 ? 'hill' : 'plains', owner: 'neutral' });
  const layout = createLayout(cells);
  const hill = cellPosition3d(2, 2);
  // Shallow ray from the south heading north, aimed at the hill's south face
  // half way up the side.
  const target = { x: hill.x, y: (topHeight('plains') + topHeight('hill')) / 2, z: hill.z + 0.8 };
  const origin = { x: hill.x, y: target.y + 3, z: target.z + 8 };
  const d = { x: target.x - origin.x, y: target.y - origin.y, z: target.z - origin.z };
  const len = Math.hypot(d.x, d.y, d.z);
  const ray = { origin, dir: { x: d.x / len, y: d.y / len, z: d.z / len } };
  assert.deepEqual(pickHex(ray, layout, []), { q: 2, r: 2, via: 'terrain' });
});

test('a ray through a unit cylinder returns the unit hex, not the hex behind', () => {
  const cells = [];
  for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) cells.push({ q, r, terrain: 'plains', owner: 'neutral' });
  const layout = createLayout(cells);
  const unitCell = cellPosition3d(2, 3);
  const behind = cellPosition3d(2, 2);
  const top = topHeight('plains');
  // Aim at the ground of the hex behind, passing through the unit's head.
  const head = { x: unitCell.x, y: top + 0.8, z: unitCell.z };
  const ground = { x: behind.x, y: top, z: behind.z };
  const d = { x: ground.x - head.x, y: ground.y - head.y, z: ground.z - head.z };
  const len = Math.hypot(d.x, d.y, d.z);
  const dir = { x: d.x / len, y: d.y / len, z: d.z / len };
  const origin = { x: head.x - dir.x * 10, y: head.y - dir.y * 10, z: head.z - dir.z * 10 };
  const ray = { origin, dir };
  assert.deepEqual(pickHex(ray, layout, []).q, 2);
  assert.deepEqual(pickHex(ray, layout, []).r, 2);
  const occupant = { q: 2, r: 3, x: unitCell.x, z: unitCell.z, radius: 0.45, y0: top, y1: top + 0.9 };
  assert.deepEqual(pickHex(ray, layout, [occupant]), { q: 2, r: 3, via: 'occupant' });
});

test('at low tilt a ray brushing the edge of a unit cylinder picks the hex behind', () => {
  const cells = [];
  for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) cells.push({ q, r, terrain: 'plains', owner: 'neutral' });
  const layout = createLayout(cells);
  const unitCell = cellPosition3d(2, 3);
  const behind = cellPosition3d(2, 2);
  const top = topHeight('plains');
  const occupant = { q: 2, r: 3, x: unitCell.x, z: unitCell.z, radius: 0.45, y0: top, y1: top + 0.9 };
  // Grazing ray (about 17 degrees) passing 0.35 to the side of the unit axis.
  const ground = { x: behind.x + 0.35, y: top, z: behind.z };
  const dir0 = { x: 0, y: -0.3, z: -1 };
  const len = Math.hypot(dir0.x, dir0.y, dir0.z);
  const dir = { x: dir0.x / len, y: dir0.y / len, z: dir0.z / len };
  const origin = { x: ground.x - dir.x * 12, y: ground.y - dir.y * 12, z: ground.z - dir.z * 12 };
  assert.deepEqual(pickHex({ origin, dir }, layout, [occupant]).via, 'terrain');
  // Straight down at the same offset the unit still wins.
  const down = { origin: { x: unitCell.x + 0.35, y: 10, z: unitCell.z }, dir: { x: 0, y: -1, z: 0 } };
  assert.deepEqual(pickHex(down, layout, [occupant]), { q: 2, r: 3, via: 'occupant' });
});

test('the spot of a tap: where in the hex, as far as a unit may stand; the centre on a unit', () => {
  const layout = island();
  const cell = layout.cells.find(c => c.terrain === 'plains');
  const down = (dx, dz) => ({ origin: { x: cell.x + dx, y: 10, z: cell.z + dz }, dir: { x: 0, y: -1, z: 0 } });
  const near = pickSpot(down(0.1, -0.15), layout);
  assert.deepEqual([near.q, near.r], [cell.q, cell.r]);
  close(near.dx, 0.1);
  close(near.dz, -0.15);
  const far = pickSpot(down(0.6, 0), layout);
  close(far.dx, REST_REACH);
  close(far.dz, 0);
  const occupant = { q: cell.q, r: cell.r, x: cell.x, z: cell.z, radius: 0.45, y0: cell.top, y1: cell.top + 0.9 };
  assert.deepEqual(pickSpot(down(0.1, 0.1), layout, [occupant]), { q: cell.q, r: cell.r, dx: 0, dz: 0 });
  assert.equal(pickSpot({ origin: { x: -40, y: 3, z: -40 }, dir: { x: 0, y: -1, z: 0 } }, layout), null);
});

test('rays that miss return null', () => {
  const layout = island();
  const up = { origin: { x: 5, y: 3, z: 5 }, dir: { x: 0, y: 1, z: 0 } };
  assert.equal(pickHex(up, layout, []), null);
  const offMap = { origin: { x: -40, y: 3, z: -40 }, dir: { x: 0, y: -1, z: 0 } };
  assert.equal(pickHex(offMap, layout, []), null);
});

test('rayCylinder hits the side and the caps', () => {
  const cyl = { x: 0, z: 0, radius: 1, y0: 0, y1: 2 };
  close(rayCylinder({ origin: { x: -5, y: 1, z: 0 }, dir: { x: 1, y: 0, z: 0 } }, cyl), 4);
  close(rayCylinder({ origin: { x: 0.2, y: 5, z: 0 }, dir: { x: 0, y: -1, z: 0 } }, cyl), 3);
  assert.equal(rayCylinder({ origin: { x: -5, y: 3, z: 0 }, dir: { x: 1, y: 0, z: 0 } }, cyl), null);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { poseOf } from './camera3d.js';
import { createGround, createSeaField, groundOf, HILL_FORMS, hillForm, SEA_REACH } from './ground.js';
import { hexDistance as axialDistance, key } from './hex.js';
import { generate } from './mapgen.js';
import { pickHex, projectPoint, screenRay } from './pick3d.js';
import { cellPosition3d, createLayout, EDGE_DIRS, topHeight, WATER_Y } from './scene-layout.js';

const hexDistance = (a, b) => axialDistance(a.q, a.r, b.q, b.r);
const { cells } = generate(42, 'small');
const byKey = new Map(cells.map(c => [key(c.q, c.r), c]));
const PLAIN = { owner: 'neutral', site: false, roads: [] };
const all = () => PLAIN;
const inside = c => EDGE_DIRS.every(([dq, dr]) => byKey.get(key(c.q + dq, c.r + dr)));
const middle = cells.filter(c => c.terrain === 'plains' && inside(c)).sort((a, b) => hexDistance(a, { q: 6, r: 6 }) - hexDistance(b, { q: 6, r: 6 }))[0];
const known = radius => (q, r) => (hexDistance(middle, { q, r }) <= radius ? PLAIN : null);

function built(factsOf = all, options) {
  const ground = createGround(cells, options);
  ground.update(factsOf);
  return ground;
}
const spotsByKey = ground => new Map([...ground.spots()].map(s => [key(s.q, s.r), s]));

test('both hexes of a side share its points, heights and light: there is no gap to see', () => {
  for (const rings of [6, 9]) {
    const ground = built(all, { rings });
    const spots = spotsByKey(ground);
    let checked = 0;
    for (const s of spots.values()) {
      if (!s.mesh) continue;
      for (const [dq, dr] of EDGE_DIRS.slice(0, 3)) {
        const n = spots.get(key(s.q + dq, s.r + dr));
        if (!n?.mesh) continue;
        const rim = new Map(ground.grid.rim.map(i => [`${n.mesh.position[i * 3].toFixed(3)},${n.mesh.position[i * 3 + 2].toFixed(3)}`, i]));
        let met = 0;
        for (const i of ground.grid.rim) {
          const j = rim.get(`${s.mesh.position[i * 3].toFixed(3)},${s.mesh.position[i * 3 + 2].toFixed(3)}`);
          if (j === undefined) continue;
          met += 1;
          assert.ok(Math.abs(s.mesh.position[i * 3 + 1] - n.mesh.position[j * 3 + 1]) < 1e-3);
          for (let c = 0; c < 3; c++) {
            assert.ok(Math.abs(s.mesh.normal[i * 3 + c] - n.mesh.normal[j * 3 + c]) < 0.02);
            assert.ok(Math.abs(s.mesh.color[i * 3 + c] - n.mesh.color[j * 3 + c]) < 0.08);
          }
        }
        assert.equal(met, rings + 1, 'every point of the side has its twin');
        checked += 1;
      }
    }
    assert.ok(checked > 100);
  }
});

test('units stand on a level spot at the height of their terrain', () => {
  const ground = built();
  for (const c of cells) {
    const { x, z } = cellPosition3d(c.q, c.r);
    const top = c.terrain === 'water' ? WATER_Y : topHeight(c.terrain);
    for (const [dx, dz] of [[0, 0], [0.16, 0], [-0.1, 0.12], [0, -0.16]]) {
      assert.ok(Math.abs(ground.heightAt(x + dx, z + dz) - top) < 0.012, `${c.terrain} ${c.q},${c.r}`);
    }
  }
});

test('hills rise well over the plains, and two next to each other never look the same', () => {
  const ground = built();
  const used = new Set();
  let hills = 0;
  for (const c of cells) {
    if (c.terrain !== 'hill') {
      if (c.terrain !== 'water') assert.ok(ground.heightAt(cellPosition3d(c.q, c.r).x, cellPosition3d(c.q, c.r).z) < 0.4);
      continue;
    }
    hills += 1;
    used.add(hillForm(c.q, c.r));
    assert.ok(ground.peakOf(c.q, c.r) > topHeight('hill') + 0.3);
  }
  assert.ok(hills > 0 && used.size >= Math.min(hills, 4));
  for (let q = -12; q < 12; q++) {
    for (let r = -12; r < 12; r++) {
      const form = hillForm(q, r);
      assert.ok(Number.isInteger(form) && form >= 0 && form < HILL_FORMS);
      for (const [dq, dr] of EDGE_DIRS) assert.notEqual(hillForm(q + dq, r + dr), form);
    }
  }
});

test('the land runs out into the sea: a beach, never a wall', () => {
  const ground = built();
  let shores = 0;
  for (const c of cells) {
    if (c.terrain === 'water') continue;
    for (const [dq, dr] of EDGE_DIRS) {
      if (byKey.get(key(c.q + dq, c.r + dr))?.terrain !== 'water') continue;
      const a = cellPosition3d(c.q, c.r);
      const b = cellPosition3d(c.q + dq, c.r + dr);
      const h = t => ground.heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      assert.ok(h(0.36) > WATER_Y);
      assert.equal(h(0.66), WATER_Y);
      shores += 1;
    }
  }
  assert.ok(shores > 10);
});

test('the shape and colour of known land say nothing about an unknown hex', () => {
  for (const radius of [1, 2, 3]) {
    const factsOf = known(radius);
    const spots = spotsByKey(built(factsOf));
    assert.ok([...spots.values()].filter(s => s.mesh).length >= 7);
    for (const terrain of ['water', 'hill', 'desert']) {
      const other = createGround(cells.map(c => (factsOf(c.q, c.r) ? c : { ...c, terrain })));
      other.update(factsOf);
      for (const s of other.spots()) {
        const mine = spots.get(key(s.q, s.r));
        assert.equal(!!s.mesh, !!mine.mesh);
        if (!factsOf(s.q, s.r)) assert.equal(s.mesh, null);
        if (s.mesh) assert.deepEqual(s.mesh, mine.mesh);
      }
    }
  }
});

test('a discovery touches only the hexes around it, and ends where a fresh start would', () => {
  const ground = built(known(2));
  assert.deepEqual(ground.update(known(2)), [], 'nothing new, nothing to do');
  const changed = ground.update(known(3));
  assert.ok(changed.length);
  for (const s of changed) assert.ok(hexDistance(middle, s) >= 2 || ground.rivers().length);
  const fresh = spotsByKey(built(known(3)));
  for (const s of ground.spots()) assert.deepEqual(s.mesh, fresh.get(key(s.q, s.r)).mesh);

  const owned = (q, r) => (q === middle.q && r === middle.r ? { ...PLAIN, owner: 'human' } : known(3)(q, r));
  assert.equal(ground.update(owned).length, 7, 'a new owner: the hex and its six neighbours');
});

test('uncovered a few hexes at a time, the land ends exactly as if it had come at once', () => {
  for (const seed of [21, 37]) {
    const land = generate(seed, 'small').cells;
    const seen = new Set();
    const factsOf = (q, r) => (seen.has(key(q, r)) ? { ...PLAIN, owner: (q + r) % 5 ? 'neutral' : 'human' } : null);
    const ground = createGround(land);
    const field = createSeaField(land);
    // Not in order: whoever comes later shapes the edge of whoever was there.
    const order = [...land].sort((a, b) => ((a.q * 31 + a.r * 17) % 23) - ((b.q * 31 + b.r * 17) % 23));
    for (let i = 0; i < order.length; i += 4) {
      for (const c of order.slice(i, i + 4)) seen.add(key(c.q, c.r));
      field.update(ground.update(factsOf));
      if (i % 40 && i + 4 < order.length) continue;
      const fresh = createGround(land);
      const sea = createSeaField(land);
      sea.update(fresh.update(factsOf));
      assert.deepEqual(field.data, sea.data, 'and so does the sea');
      const twins = spotsByKey(fresh);
      for (const s of ground.spots()) assert.deepEqual(s.mesh, twins.get(key(s.q, s.r)).mesh, `seed ${seed}, ${seen.size} hexes, ${s.q},${s.r}`);
    }
  }
});

test('a hex can be forgotten again: a new view starts from what it knows', () => {
  const ground = built(known(4));
  ground.update(known(1));
  const fresh = spotsByKey(built(known(1)));
  assert.equal([...fresh.values()].filter(s => s.known).length, 7);
  for (const s of ground.spots()) assert.deepEqual(s.mesh, fresh.get(key(s.q, s.r)).mesh);
});

test('a city, a farm or a camp gets level ground, and a road its way through', () => {
  const hill = cells.find(c => c.terrain === 'hill' && inside(c) && EDGE_DIRS.some(([dq, dr]) => byKey.get(key(c.q + dq, c.r + dr)).terrain === 'hill'));
  const { x, z } = cellPosition3d(hill.q, hill.r);
  const facts = extra => (q, r) => (q === hill.q && r === hill.r ? { ...PLAIN, ...extra } : PLAIN);
  const site = built(facts({ site: true }));
  for (let i = 0; i < 12; i++) assert.ok(Math.abs(site.heightAt(x + 0.6 * Math.cos(i / 2), z + 0.6 * Math.sin(i / 2)) - topHeight('hill')) < 0.03);
  const side = EDGE_DIRS.findIndex(([dq, dr]) => byKey.get(key(hill.q + dq, hill.r + dr)).terrain === 'hill');
  const road = built(facts({ roads: [side] }));
  const to = cellPosition3d(hill.q + EDGE_DIRS[side][0], hill.r + EDGE_DIRS[side][1]);
  for (const t of [0.1, 0.2, 0.3, 0.36]) assert.ok(road.heightAt(x + (to.x - x) * t, z + (to.z - z) * t) < topHeight('hill') + 0.06);
});

test('groundOf reads only what the frame shows, and signs what matters', () => {
  const fog = { visible: new Set([key(middle.q, middle.r)]), seen: new Set([key(middle.q, middle.r)]) };
  const frame = {
    ownerSignature: 'o', fogSignature: 'vsu', worksSignature: '', cities: [{ q: middle.q, r: middle.r }], camps: [], works: new Map(), fog,
    mapByKey: Object.fromEntries(cells.map(c => [key(c.q, c.r), { ...c, owner: 'human' }])),
  };
  const read = groundOf(frame);
  assert.deepEqual(read.factsOf(middle.q, middle.r), { owner: 'human', site: true, road: false, roads: [] });
  // A road says so even where it meets no other.
  const paved = groundOf({ ...frame, worksSignature: 'r', works: new Map([[key(middle.q, middle.r), 'r']]), cities: [] });
  assert.deepEqual(paved.factsOf(middle.q, middle.r), { owner: 'human', site: false, road: true, roads: [] });
  assert.equal(read.factsOf(middle.q + 1, middle.r), null);
  // Out of sight or in sight, the land keeps its shape.
  assert.equal(groundOf({ ...frame, fogSignature: 'vvu' }).signature, read.signature);
  assert.notEqual(groundOf({ ...frame, fogSignature: 'vvv' }).signature, read.signature);
  assert.notEqual(groundOf({ ...frame, cities: [] }).signature, read.signature);
});

test('riverAt tells how far the nearest known river of a hex is', () => {
  const land = generate(42, 'standard').cells;
  const read = factsOf => {
    const ground = createGround(land);
    ground.update(factsOf);
    return ground;
  };
  const ground = read(all);
  const [course] = ground.rivers();
  let wet = 0;
  for (const { x, z } of course.points) if (ground.riverAt(x, z) < 0.01) wet += 1;
  assert.ok(wet > course.points.length * 0.9, `${wet} of ${course.points.length}`);
  const dry = land.find(c => c.terrain !== 'water' && !ground.rivers().some(line => line.keys.has(key(c.q, c.r))));
  const { x, z } = cellPosition3d(dry.q, dry.r);
  assert.equal(ground.riverAt(x, z), Infinity);
  const { x: rx, z: rz } = course.points[Math.floor(course.points.length / 2)];
  assert.equal(read(() => null).riverAt(rx, rz), Infinity, 'an unknown river says nothing');
});

test('the sea knows how far the known land is, and nothing about the rest', () => {
  const read = (terrain, radius) => {
    const factsOf = known(radius);
    const ground = createGround(cells.map(c => (factsOf(c.q, c.r) ? c : { ...c, terrain })));
    const field = createSeaField(cells);
    field.update(ground.update(factsOf));
    return field;
  };
  assert.deepEqual(read('hill', 4).data, read('water', 4).data);
  assert.ok(read('hill', 4).data.includes(0));
  const ground = createGround(cells);
  const field = createSeaField(cells);
  field.update(ground.update(all));
  assert.equal(field.data.length, field.width * field.height * 2);
  const at = c => {
    const { x, z } = cellPosition3d(c.q, c.r);
    const i = Math.floor(((x - field.minX) / field.spanX) * field.width);
    const j = Math.floor(((z - field.minZ) / field.spanZ) * field.height);
    return (field.data[(j * field.width + i) * 2] / 255) * SEA_REACH;
  };
  for (const c of cells) {
    if (c.terrain !== 'water') assert.equal(at(c), 0);
    else if (EDGE_DIRS.some(([dq, dr]) => (byKey.get(key(c.q + dq, c.r + dr))?.terrain ?? 'water') !== 'water')) assert.ok(at(c) > 0.5 && at(c) < 1.1);
    else assert.ok(at(c) > 1.1);
  }
});

test('a tap picks the hex that is drawn under it, slopes and peaks included', () => {
  const ground = built();
  const layout = createLayout(cells);
  const { minX, maxX, minZ, maxZ } = layout.landBounds;
  layout.heightAt = ground.heightAt;
  layout.maxTop = Math.max(...cells.map(c => ground.peakOf(c.q, c.r)));
  const viewport = { width: 1000, height: 700 };
  for (const yaw of [0, 0.9, Math.PI]) {
    const pose = poseOf({ tx: (minX + maxX) / 2, tz: (minZ + maxZ) / 2, distance: 16, yaw, pitch: 52 * (Math.PI / 180) });
    let hills = 0;
    for (const c of cells) {
      const { x, z } = cellPosition3d(c.q, c.r);
      for (const [dx, dz] of [[0, 0], [0.5, 0.2], [-0.45, -0.3], [0, 0.55]]) {
        const spot = { x: x + dx, y: ground.heightAt(x + dx, z + dz), z: z + dz };
        const s = projectPoint(pose, viewport, spot);
        if (!s.visible || s.x < 0 || s.y < 0 || s.x > viewport.width || s.y > viewport.height) continue;
        const ray = screenRay(pose, viewport, s);
        // Is anything drawn in front of it?
        const away = Math.hypot(spot.x - ray.origin.x, spot.y - ray.origin.y, spot.z - ray.origin.z);
        let hidden = false;
        for (let t = away - 3; t < away - 0.12; t += 0.02) {
          const [px, py, pz] = [ray.origin.x + ray.dir.x * t, ray.origin.y + ray.dir.y * t, ray.origin.z + ray.dir.z * t];
          if (py < ground.heightAt(px, pz) + 0.02) hidden = true;
        }
        if (hidden) continue;
        const hit = pickHex(ray, layout, []);
        assert.ok(hit, `${c.q},${c.r}`);
        assert.deepEqual([hit.q, hit.r], [c.q, c.r], `${c.terrain} at yaw ${yaw}`);
        if (c.terrain === 'hill') hills += 1;
      }
    }
    assert.ok(hills > 3);
  }
});

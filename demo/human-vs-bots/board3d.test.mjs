// The 3D layers of the land without a graphics card: what they put in the scene
// for a frame. three.js comes from demo/vendor, as in the page's import map.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const vendor = new URL('../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export const resolve = (id, context, next) => id === 'three' ? { url: '${vendor}build/three.module.min.js', shortCircuit: true }
    : id.startsWith('three/addons/') ? { url: '${vendor}examples/jsm/' + id.slice(13), shortCircuit: true } : next(id, context);
`)}`, import.meta.url);

const THREE = await import('three');
const { createTerrainLayer } = await import('./terrain3d.js');
const { createFogLayer } = await import('./fog3d.js');
const { createPropsLayer } = await import('./props3d.js');
const { pixelRatioFor, TIERS } = await import('./render3d.js');
const { groundOf } = await import('./ground.js');
const { hexDistance, key } = await import('./hex.js');
const { generate } = await import('./mapgen.js');
const { pickHex, projectPoint, screenRay } = await import('./pick3d.js');
const { poseOf } = await import('./camera3d.js');
const { createLayout } = await import('./scene-layout.js');

const { cells: plain } = generate(42, 'small');
const middle = plain.filter(c => c.terrain === 'plains').sort((a, b) => hexDistance(a.q, a.r, 6, 6) - hexDistance(b.q, b.r, 6, 6))[0];
const away = c => hexDistance(c.q, c.r, middle.q, middle.r);

function frameOf({ known = 3, change = c => c } = {}) {
  const cells = plain.map(c => change({ ...c, owner: away(c) < 3 && c.terrain !== 'water' ? 'human' : c.terrain === 'water' ? 'neutral' : 'bot' }));
  const seen = new Set(cells.filter(c => away(c) <= known).map(c => key(c.q, c.r)));
  return { mapVersion: 1, cells, mapByKey: Object.fromEntries(cells.map(c => [key(c.q, c.r), c])), fog: { visible: seen, seen }, fogSignature: `${known}`, ownerSignature: '', units: [], cities: [], camps: [], resources: [], works: new Map() };
}

function board() {
  const scene = new THREE.Scene();
  const fog = createFogLayer();
  const terrain = createTerrainLayer({ scene, fog, rings: TIERS.low.rings, sheenTexture: null });
  const props = createPropsLayer({ scene });
  let layout = null;
  return {
    scene, terrain,
    build(frame) {
      layout = Object.assign(createLayout(frame.cells), { centre: { x: 0, z: 0 } });
      terrain.build(layout);
      return layout;
    },
    show(frame) {
      const known = groundOf(frame);
      terrain.update(known);
      terrain.setBorders(frame);
      props.update(frame, layout, known, terrain);
    },
    layer: name => scene.children.filter(o => o.userData.layer === name),
  };
}

// The triangles a mesh draws, as points.
function shape(mesh) {
  const { index, attributes: { position, sides }, drawRange } = mesh.geometry;
  const out = [];
  for (let i = 0; i < drawRange.count; i++) {
    const v = index.array[i];
    out.push(position.getX(v), position.getY(v), position.getZ(v), sides ? sides.getX(v) : 0);
  }
  return out;
}
const copies = mesh => [mesh.count, mesh.visible, [...mesh.instanceMatrix.array.slice(0, mesh.count * 16)]];

test('the lines and the pieces of the land tell nothing about an unknown hex', () => {
  const seen = change => {
    const b = board();
    const frame = frameOf({ change });
    b.build(frame);
    b.show(frame);
    return { human: b.layer('border-human').map(shape), bot: b.layer('border-bot').map(shape), props: b.layer('props').map(copies) };
  };
  const honest = seen(c => c);
  assert.ok(honest.human[0].length > 100 && honest.bot[0].length > 100 && honest.props.length > 2);
  const twisted = seen(c => (away(c) > 3 ? { ...c, owner: c.owner === 'bot' ? 'human' : 'bot', terrain: c.terrain === 'water' ? 'forest' : 'water' } : c));
  // Compared as text: a list of the differences would take minutes.
  for (const part of Object.keys(honest)) assert.ok(JSON.stringify(twisted[part]) === JSON.stringify(honest[part]), `${part} differ`);
});

test('the line shows through what hides it: both sides once more, faint, in one mesh', () => {
  const b = board();
  const frame = frameOf();
  b.build(frame);
  b.show(frame);
  const [through] = b.layer('fx');
  assert.equal(through.material.depthTest, false);
  // After the ground, and under everything that stands on it.
  for (const ground of [...b.layer('ground'), ...b.layer('ocean')]) assert.ok(ground.renderOrder < through.renderOrder);
  assert.ok(through.renderOrder < 0);
  assert.equal(through.material.transparent, false);
  assert.equal(through.geometry.drawRange.count, b.layer('border-human')[0].geometry.drawRange.count + b.layer('border-bot')[0].geometry.drawRange.count);
});

test('a line reaches the sides it stands for', () => {
  const b = board();
  const frame = frameOf();
  b.build(frame);
  b.show(frame);
  const points = shape(b.layer('border-human')[0]);
  const hexes = new Map();
  for (let i = 0; i < points.length; i += 4) {
    const k = points[i + 3];
    for (let side = 0; side < 6; side++) {
      if (!((k >> side) & 1)) continue;
      const a = (side * Math.PI) / 3;
      // How far out toward that side the points of its hexes go, from any centre.
      for (const c of plain) {
        if (away(c) >= 3 || c.terrain === 'water') continue;
        const [x, z] = [points[i] - Math.sqrt(3) * (c.q + c.r / 2), points[i + 2] - c.r * 1.5];
        if (Math.hypot(x, z) > 1.01) continue;
        const id = `${key(c.q, c.r)}/${side}`;
        hexes.set(id, Math.max(hexes.get(id) ?? 0, x * Math.cos(a) + z * Math.sin(a)));
      }
    }
  }
  assert.ok(hexes.size > 6);
  for (const [id, far] of hexes) assert.ok(far > 0.86, `${id}: ${far}`);
});

test('a tap finds the hex drawn under it on the board the renderer builds', () => {
  const b = board();
  const frame = frameOf({ known: 99 });
  const layout = b.build(frame);
  b.show(frame);
  assert.ok(layout.maxTop > 0.9, 'as high as the peaks');
  const viewport = { width: 1000, height: 700 };
  const { minX, maxX, minZ, maxZ } = layout.landBounds;
  const pose = poseOf({ tx: (minX + maxX) / 2, tz: (minZ + maxZ) / 2, distance: 16, yaw: 0, pitch: 0.9 });
  let peaks = 0;
  for (const c of layout.cells) {
    // The highest point of the hex.
    let top = null;
    for (let x = -0.7; x <= 0.7; x += 0.1) for (let z = -0.7; z <= 0.7; z += 0.1) {
      if (Math.hypot(x, z) > 0.75) continue;
      const y = b.terrain.heightAt(c.x + x, c.z + z);
      if (!top || y > top.y) top = { x: c.x + x, y, z: c.z + z };
    }
    // Just under the tip, so the ray does not graze it.
    const s = projectPoint(pose, viewport, { ...top, y: top.y - 0.07 });
    if (c.terrain !== 'hill' || !s.visible) continue;
    const hit = pickHex(screenRay(pose, viewport, s), layout, []);
    // Another peak may stand in front of it; never the hex behind.
    assert.ok(hit && hit.r >= c.r, `${c.q},${c.r}`);
    if (hit.q === c.q && hit.r === c.r) peaks += 1;
  }
  assert.ok(peaks > 3, `${peaks} peaks`);
});

test('another board leaves nothing of the last one behind', () => {
  const b = board();
  // A map with a river.
  let frame = null;
  for (let seed = 1; !b.layer('river').length; seed++) {
    assert.ok(seed < 20);
    const { cells } = generate(seed, 'small');
    for (const c of cells) if (c.terrain !== 'water') c.owner = c.q > 6 ? 'human' : 'bot';
    frame = { ...frameOf(), cells, mapByKey: Object.fromEntries(cells.map(c => [key(c.q, c.r), c])), fog: null };
    b.build(frame);
    b.show(frame);
  }
  const gone = new Set();
  const old = ['ground', 'river', 'border-human', 'border-bot', 'fx'].flatMap(l => b.layer(l));
  assert.ok(old.length >= 6, `${old.length} meshes`);
  for (const { geometry } of old) geometry.addEventListener('dispose', () => gone.add(geometry));
  const geometries = old.map(m => m.geometry);
  b.build({ ...frame, cells: generate(43, 'small').cells });
  for (const g of geometries) assert.ok(gone.has(g));
  assert.equal(b.layer('river').length, 0);
  assert.equal(b.layer('ground').length, 2);
});

test('a weak device gets the coarser land and the smaller shadows', () => {
  assert.ok(TIERS.low.rings <= 6 && TIERS.low.rings < TIERS.high.rings);
  assert.ok(TIERS.low.shadowSize <= 1024 && TIERS.low.pixels <= 2e6);
  // A phone gets a clean line, a large screen no more than it can pay for, and whoever asks for less gets less.
  const phone = { width: 390, height: 844, dpr: 3 };
  assert.ok(pixelRatioFor(TIERS.low, phone) >= 2);
  assert.equal(pixelRatioFor(TIERS.high, { width: 1440, height: 810, dpr: 1 }), 2);
  assert.equal(pixelRatioFor(TIERS.high, { width: 3840, height: 2160, dpr: 1 }), 1);
  assert.ok(pixelRatioFor(TIERS.low, phone, 1) < pixelRatioFor(TIERS.low, phone));
  assert.equal(pixelRatioFor(TIERS.low, phone, 2), 1);
});

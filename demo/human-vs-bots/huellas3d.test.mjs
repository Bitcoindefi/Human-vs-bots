// The marks on the ground, and that whoever walks along them never leaves the
// hexes of the path.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const vendor = new URL('../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export const resolve = (id, context, next) => id === 'three' ? { url: '${vendor}build/three.module.min.js', shortCircuit: true } : next(id, context);
`)}`, import.meta.url);

const { createDust, createTracks } = await import('./huellas3d.js');
const { chipPath, flagShape, MAX_MARKS, PIGMENT, siegeShape, tracksOf } = await import('./huellas.js');
const { createWalk, GAITS, hexOn, walkLine } = await import('./motion.js');
const { hexDistance, key } = await import('./hex.js');
const { generate } = await import('./mapgen.js');
const { createSeededRng } = await import('./rng.js');
const { cheapestPath } = await import('./rules.js');
const { cellPosition3d, hexAtPoint, REST_REACH, unitAnchor } = await import('./scene-layout.js');

const spotOf = hex => unitAnchor(hex.q, hex.r, 'plains', { onCity: hex.onCity, rest: hex.rest });
const around = (q, r, n) => {
  const out = [];
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (hexDistance(0, 0, a, b) <= n && (a || b)) out.push({ q: q + a, r: r + b });
  return out;
};
const frameOf = (more = {}) => ({ units: [{ id: 1, q: 0, r: 0, selected: true }], cities: [], highlights: { move: [], attack: [], conquer: [] }, ...more });
const row = n => Array.from({ length: n + 1 }, (_, q) => ({ q, r: 0 }));

test('10,000 points of walks on 20 maps, and none outside the hexes of its path', () => {
  let points = 0;
  let walks = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { cells } = generate(seed, 'standard');
    const mapByKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
    const view = { mapCells: cells, mapByKey, humans: [], bots: [], barbarians: [], camps: [], cities: [], cityByPos: {}, humansByPos: {}, botsByPos: {} };
    const land = cells.filter(c => c.terrain !== 'water');
    const rng = createSeededRng(`walk:${seed}`);
    const pick = () => land[Math.floor(rng() * land.length)];
    const spot = () => {
      const [a, far] = [rng() * Math.PI * 2, rng() * REST_REACH];
      return { dx: Math.cos(a) * far, dz: Math.sin(a) * far };
    };
    let mine = 0;
    for (let tries = 0; mine < 520 && tries < 400; tries++) {
      const start = pick();
      const unit = { id: 1, kind: 'human', unitType: 'warrior', q: start.q, r: start.r, alive: true };
      const path = cheapestPath(view, unit, pick());
      if (!path || path.length < 2) continue;
      const hexes = new Set(path.map(h => key(h.q, h.r)));
      const check = (p, note) => {
        const h = hexAtPoint(p.x, p.z);
        points += 1;
        mine += 1;
        assert.ok(hexes.has(key(h.q, h.r)), `seed ${seed}, ${note}: ${p.x},${p.z} is in ${h.q},${h.r}`);
        assert.notEqual(mapByKey[key(h.q, h.r)].terrain, 'water');
      };
      const [from, to] = [spotOf({ ...path[0], rest: spot() }), spotOf({ ...path.at(-1), rest: spot() })];
      const gait = Object.keys(GAITS)[walks % 4];
      const walk = createWalk({ path, gait, from, to, yaw: rng() * 6 });
      const steps = Math.min(40, path.length * 6);
      for (let i = 0; i <= steps; i++) check(walk.at((walk.duration * i) / steps), gait);
      // Half way there it is sent on somewhere else.
      const cut = walk.at(walk.duration * rng());
      const at = path.slice(hexOn(path, walk.line, cut.d));
      const more = cheapestPath(view, { ...unit, ...path.at(-1) }, pick());
      if (more) {
        const on = [...at, ...more.slice(1)];
        for (const h of on) hexes.add(key(h.q, h.r));
        const next = createWalk({ path: on, gait, from: { x: cut.x, z: cut.z }, speed: cut.speed });
        for (let i = 0; i <= 12; i++) check(next.at((next.duration * i) / 12), `${gait} sent on`);
      }
      walks += 1;
    }
  }
  assert.ok(points >= 10000, `${points} points`);
  assert.ok(walks > 200, `${walks} walks`);
});

test('the route: ochre for today, paper for later, clear of the unit and of the flag', () => {
  const path = row(6);
  const { marks, flag } = tracksOf(frameOf({ trail: { unitId: 1, path, today: 2, turns: 3 } }), { spotOf });
  const way = marks.filter(m => m.key.startsWith('way:'));
  assert.ok(way.length >= 15 && way.length <= 18, `${way.length}`);
  const centre = i => cellPosition3d(path[i].q, 0).x;
  for (const m of way) {
    const today = (m.x0 + m.x1) / 2 < centre(2);
    assert.equal(m.tone, today ? PIGMENT.ochre : PIGMENT.paper);
    assert.ok(m.x0 > 0.55 && m.x1 < centre(6) + 1e-9);
  }
  assert.ok(way[0].wide > way.at(-1).wide, 'the way of today is the bolder one');
  assert.deepEqual([flag.text, flag.x], ['3 turns', centre(6)]);
  assert.equal(tracksOf(frameOf({ trail: { unitId: 1, path, today: 6, turns: 1 } }), { spotOf }).flag.text, '1 turn');
});

test('the marks lie on the line the unit walks', () => {
  const path = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }, { q: 0, r: 2 }];
  const line = walkLine(path);
  const { marks } = tracksOf(frameOf({ trail: { unitId: 1, path, today: 3, turns: 1 } }), { spotOf });
  for (const m of marks.filter(x => x.key.startsWith('way:'))) {
    for (const [x, z] of [[m.x0, m.z0], [m.x1, m.z1]]) assert.ok(Math.min(...line.points.map(p => Math.hypot(p.x - x, p.z - z))) < 0.09);
  }
});

test('while it walks, the unit takes in the marks it steps on and the reach waits', () => {
  const path = row(3);
  const line = walkLine(path);
  const frame = frameOf({ units: [{ id: 1, q: 3, r: 0, selected: true }], highlights: { move: around(3, 0, 2) } });
  const at = d => tracksOf(frame, { spotOf, foot: { x: d, z: 0 }, walk: { path, line, d } }).marks.filter(m => m.key.startsWith('way:'));
  const [early, late] = [at(0.2), at(3)];
  assert.ok(late.length < early.length);
  for (const m of late) assert.ok(m.x0 > 3);
  const still = tracksOf(frame, { spotOf }).marks;
  assert.ok(still.some(m => m.key.startsWith('edge:')));
  assert.ok(!tracksOf(frame, { spotOf, foot: { x: 0, z: 0 }, walk: { path, line, d: 0 } }).marks.some(m => m.key.startsWith('edge:')));
});

test('the edge of the reach goes round all of it once, and never through it', () => {
  const move = around(0, 0, 3);
  const { marks } = tracksOf(frameOf({ highlights: { move } }), { spotOf });
  const edge = marks.filter(m => m.key.startsWith('edge:'));
  assert.equal(edge.length, 42 * 2); // 42 sides around 37 hexes
  const far = tracksOf(frameOf({ highlights: { move } }), { spotOf, scale: 34 }).marks;
  assert.equal(far.filter(m => m.key.startsWith('edge:')).length, 42, 'one per side where hexes are small');
  for (const m of edge) assert.equal(hexDistance(0, 0, ...Object.values(hexAtPoint((m.x0 + m.x1) / 2, (m.z0 + m.z1) / 2))), 3);
});

test('at most 240 marks: the reach gives way first, the ring and the route stay', () => {
  const path = row(20);
  // A ragged reach: every hex on its own.
  const move = around(0, 0, 9).filter(h => (h.q - h.r) % 3 === 0);
  const { marks } = tracksOf(frameOf({ highlights: { move, attack: around(0, 0, 1), conquer: [] }, trail: { unitId: 1, path, today: 6, turns: 4 } }), { spotOf });
  assert.equal(marks.length, MAX_MARKS);
  assert.equal(MAX_MARKS, 240);
  assert.equal(marks.filter(m => m.key.startsWith('ring:')).length, 12);
  assert.ok(marks.filter(m => m.key.startsWith('way:')).length > 55);
  assert.equal(new Set(marks.map(m => m.key)).size, marks.length, 'every mark is one of a kind');
});

test('nothing chosen, nothing drawn; a frame without the new data is fine', () => {
  assert.deepEqual(tracksOf(frameOf({ units: [{ id: 1, q: 0, r: 0 }] }), { spotOf }), { marks: [], flag: null });
  assert.equal(tracksOf({ units: [], cities: [] }, { spotOf }).marks.length, 0);
  // The route of somebody else, or of nobody.
  for (const trail of [null, undefined, { unitId: 9, path: row(3), today: 1, turns: 2 }, { unitId: 1, path: row(0), today: 0, turns: 0 }]) {
    const { marks, flag } = tracksOf(frameOf({ trail }), { spotOf });
    assert.equal(marks.length, 12);
    assert.equal(flag, null);
  }
});

test('minio only where there is a blow: attack and siege', () => {
  const { marks } = tracksOf(frameOf({ highlights: { move: [{ q: 2, r: 0, capture: true }], attack: [{ q: 1, r: 0 }], conquer: [{ q: 0, r: 1 }] } }), { spotOf });
  const tones = id => new Set(marks.filter(m => m.key.startsWith(id)).map(m => m.tone));
  assert.deepEqual([...tones('hit:')], [PIGMENT.minio]);
  assert.deepEqual([...tones('siege:')], [PIGMENT.minio]);
  assert.deepEqual([...tones('claim:')], [PIGMENT.ochre]);
  assert.ok(!marks.some(m => m.key.startsWith('edge:')), 'a city is besieged, not walked into');
});

test('on the board: one mesh for all of it, cut one after the other, at once with motion off', () => {
  const tracks = createTracks();
  const { marks } = tracksOf(frameOf({ highlights: { move: around(0, 0, 3) }, trail: { unitId: 1, path: row(6), today: 3, turns: 2 } }), { spotOf });
  assert.ok(tracks.object.isMesh);
  assert.equal(tracks.object.geometry.instanceCount, 0);
  assert.equal(Array.isArray(tracks.object.material), false); // one draw call
  const lay = (now, on, list = marks) => tracks.set(list, { heightAt: () => 0.25, now, on });
  lay(5000, true);
  assert.equal(tracks.object.geometry.instanceCount, marks.length);
  assert.equal(tracks.tick(5010, 0.001), true);
  assert.equal(tracks.tick(8000, 0.001), false);
  // The same marks again are not cut again; new ones are.
  lay(9000, true);
  assert.equal(tracks.tick(9001, 0.001), false);
  lay(9000, true, [...marks, { ...marks[0], key: 'another' }]);
  assert.equal(tracks.tick(9001, 0.001), true);
  // A ring stays level where the ground does not.
  const [first] = marks.filter(m => m.key.startsWith('ring:'));
  tracks.set([first], { heightAt: x => x * 9, now: 9400, on: true });
  assert.ok(Math.abs(tracks.object.geometry.attributes.tipA.getY(0)) < 0.1);
  lay(9500, true, []);
  assert.equal(tracks.object.geometry.instanceCount, 0);
  lay(9600, false);
  assert.equal(tracks.tick(9600, 0.001), false);
  for (const tone of [PIGMENT.ochre, PIGMENT.paper]) assert.notEqual(tone, PIGMENT.ink);
  tracks.dispose();
});

test('the dust settles, and there is never more of it than there is room for', () => {
  const dust = createDust();
  for (let i = 0; i < 200; i++) dust.kick(i, 0, 0, 100, 1, '#d9c9a2');
  assert.equal(dust.tick(200), true);
  assert.ok(dust.object.count <= 64);
  assert.equal(dust.tick(2000), false);
  assert.equal(dust.object.count, 0);
});

test('the flag fits its words and the cuts of a siege count what is left', () => {
  assert.ok(flagShape(90).width > flagShape(60).width);
  const { cuts, height } = siegeShape({ left: 4, max: 7 });
  assert.deepEqual(cuts.map(c => c.full), [true, true, true, true, false, false, false]);
  assert.ok(siegeShape({ left: 13, max: 14 }).height > height, 'a long count takes two rows');
  for (const path of [chipPath(0, 0, 10, 4, 3), ...flagShape(60).ink, flagShape(60).face]) assert.match(path, /^M[-\d.,L]+Z$/);
});

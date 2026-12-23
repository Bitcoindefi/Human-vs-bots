import assert from 'node:assert/strict';
import test from 'node:test';

import { cityEconomy, createHexCity } from './empire.js';
import { hexDistance, hexToPixelRaw, key } from './hex.js';
import { generate } from './mapgen.js';
import { cellYield, workCode } from './terrain-work.js';
import { createYieldMarks, insideHex, placePlates } from './yield-marks.js';
import { FOUND_REACH, shownYields, WORK_REACH, yieldFocus, yieldMarks } from './yields.js';

const everything = () => true;

function board() {
  const { cells } = generate(42, 'small');
  const byKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
  const workAt = (q, r) => workCode(byKey[key(q, r)]);
  const inland = cells.find(c => c.terrain === 'plains' && cells.filter(n => hexDistance(n.q, n.r, c.q, c.r) <= 2 && n.terrain !== 'water').length >= 16);
  return { cells, byKey, workAt, q: inland.q, r: inland.r };
}

test('the marks show for a Pioneer, a free Worker and an open city, and for nothing else', () => {
  const at = { q: 3, r: 4 };
  assert.deepEqual(yieldFocus({ unit: { unitType: 'settler', ...at } }), { for: 'found', ...at });
  assert.deepEqual(yieldFocus({ unit: { unitType: 'worker', ...at } }), { for: 'work', ...at });
  assert.equal(yieldFocus({ unit: { unitType: 'worker', task: { id: 'farm' }, ...at } }), null, 'it already has work');
  assert.equal(yieldFocus({ unit: { unitType: 'warrior', ...at }, city: at }), null);
  const worked = new Set([key(3, 4)]);
  assert.deepEqual(yieldFocus({ city: at, worked }), { for: 'city', ...at, worked });
  assert.equal(yieldFocus(), null);
  assert.deepEqual(yieldMarks({ cells: board().cells, focus: null }), []);
});

test('around a Pioneer: every known land hex in reach, the ones a new city works stand out', () => {
  const { cells, workAt, q, r } = board();
  const marks = yieldMarks({ cells, focus: { for: 'found', q, r }, isKnown: everything, workAt });
  const want = cells.filter(c => c.terrain !== 'water' && hexDistance(c.q, c.r, q, r) <= FOUND_REACH);
  assert.deepEqual(marks.map(m => key(m.q, m.r)), want.map(c => key(c.q, c.r)));
  for (const m of marks) assert.equal(m.strong, hexDistance(m.q, m.r, q, r) <= 1);
});

test('a mark never lies on an unknown hex or on the sea', () => {
  const { cells, byKey, workAt } = board();
  const isKnown = (q, r) => (q * 7 + r * 3) % 4 !== 0;
  for (const c of cells) {
    for (const why of ['found', 'work', 'city']) {
      for (const m of yieldMarks({ cells, focus: { for: why, q: c.q, r: c.r }, isKnown, workAt })) {
        assert.ok(isKnown(m.q, m.r));
        assert.notEqual(byKey[key(m.q, m.r)].terrain, 'water');
      }
    }
  }
});

test('a mark says what a city is paid for that hex', () => {
  const { cells, byKey, workAt, q, r } = board();
  const near = cells.filter(c => hexDistance(c.q, c.r, q, r) <= 1);
  near.find(c => c.terrain === 'plains').improvement = 'farm';
  // A resource adds its own, whatever the ground.
  near.find(c => c.terrain !== 'water' && !c.improvement).resource = 'iron';
  const economy = cityEconomy(createHexCity({ id: 1, owner: 'human', name: 'A', q, r, pop: 6 }), byKey);
  const marks = yieldMarks({ cells, focus: { for: 'city', q, r }, isKnown: everything, workAt });
  const by = new Map(marks.map(({ q: mq, r: mr, food, prod, sci }) => [key(mq, mr), { food, prod, sci }]));
  assert.ok(economy.workedTiles.length > 4);
  const total = { food: 0, prod: 0, sci: 0 };
  for (const tile of economy.workedTiles) {
    const mark = by.get(key(tile.x, tile.y));
    assert.deepEqual(mark, tile.yields);
    for (const kind of Object.keys(total)) total[kind] += mark[kind];
  }
  assert.deepEqual(total, economy.baseYields);
});

test('a mark tells only what the player knows was built there', () => {
  const { cells, byKey, q, r } = board();
  const cell = byKey[key(q, r)];
  const plain = cellYield({ terrain: cell.terrain, resource: cell.resource });
  cell.improvement = 'farm';
  const [mark] = yieldMarks({ cells: [cell], focus: { for: 'found', q, r }, isKnown: everything, workAt: () => '' });
  assert.deepEqual([mark.food, mark.prod, mark.sci], [plain.food, plain.prod, plain.sci]);
});

test('a Worker sees its own land and free land, not land of the rival', () => {
  const { cells, workAt, q, r } = board();
  for (const c of cells) if (c.terrain !== 'water') c.owner = c.q > q ? 'bot' : c.q === q ? 'human' : 'neutral';
  const marks = yieldMarks({ cells, focus: { for: 'work', q, r }, isKnown: everything, workAt });
  assert.ok(marks.length > 4);
  assert.ok(marks.every(m => m.q <= q && hexDistance(m.q, m.r, q, r) <= WORK_REACH));
  for (const m of marks) assert.equal(m.strong, m.q === q);
});

test('an open city marks the hexes it works', () => {
  const { cells, workAt, q, r } = board();
  const worked = new Set([key(q, r), key(q + 1, r)]);
  const marks = yieldMarks({ cells, focus: { for: 'city', q, r, worked }, isKnown: everything, workAt });
  assert.ok(marks.every(m => hexDistance(m.q, m.r, q, r) <= 1));
  assert.deepEqual(marks.filter(m => m.strong).map(m => key(m.q, m.r)).sort(), [...worked].sort());
});

test('the marks show on the turn of the player only, and never past the fog', () => {
  const { cells, byKey, q, r } = board();
  const near = (radius, set = new Set()) => { for (const c of cells) if (hexDistance(c.q, c.r, q, r) <= radius) set.add(key(c.q, c.r)); return set; };
  const fog = { visible: near(1), seen: near(2) };
  const now = { playing: true, unit: { unitType: 'settler', q, r }, cells, mapByKey: byKey, fog, works: new Map() };
  const marks = shownYields(now);
  assert.ok(marks.length > 7 && marks.every(m => fog.seen.has(key(m.q, m.r))), 'three hexes away is still unknown');
  assert.ok(shownYields({ ...now, fog: null }).some(m => m.far === 3));
  assert.deepEqual(shownYields({ ...now, playing: false }), []);
  assert.deepEqual(shownYields({ ...now, unit: { unitType: 'warrior', q, r } }), []);

  // Out of sight a farm counts as far as the player remembers it.
  const farm = cells.find(c => c.terrain === 'plains' && hexDistance(c.q, c.r, q, r) === 2);
  const food = works => shownYields({ ...now, works }).find(m => m.q === farm.q && m.r === farm.r).food;
  const plain = food(new Map());
  farm.improvement = 'farm';
  assert.equal(food(new Map()), plain);
  assert.ok(food(new Map([[key(farm.q, farm.r), 'f']])) > plain);
});

test('an open city shows the hexes it works, a city of the rival nothing', () => {
  const { cells, byKey, q, r } = board();
  const city = createHexCity({ id: 1, owner: 'human', name: 'A', q, r, pop: 3 });
  const now = { playing: true, city, cells, mapByKey: byKey, works: new Map() };
  const worked = cityEconomy(city, byKey).workedTiles.map(tile => key(tile.x, tile.y));
  assert.deepEqual(shownYields(now).filter(m => m.strong).map(m => key(m.q, m.r)).sort(), worked.sort());
  assert.deepEqual(shownYields({ ...now, city: { ...city, owner: 'bot' } }), []);
});

const covers = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 3 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 3;

test('a plate keeps off what stands on the board and off the other plates, or is not shown', () => {
  const plate = (x, y, more) => ({ w: 40, h: 20, spots: [y, y - 12, y + 12, y - 24, y + 24].map(at => ({ x, y: at })), ...more });
  assert.deepEqual(placePlates([plate(0, 0), plate(50, 0)]), [0, 0], 'nothing in the way: all at their best');
  const tag = { x: -30, y: -5, w: 60, h: 20 };
  const plates = [plate(0, 0), plate(10, -30)];
  const at = placePlates(plates, [tag]);
  const boxes = plates.map(({ w, h, spots }, i) => ({ x: spots[at[i]].x - w / 2, y: spots[at[i]].y - h / 2, w, h }));
  assert.ok(boxes.every(box => !covers(box, tag)) && !covers(...boxes));
  assert.deepEqual(placePlates([plate(0, 0)], [{ x: -50, y: -60, w: 100, h: 120 }]), [-1], 'no free spot: hidden');
  assert.deepEqual(placePlates([plate(0, 0), plate(0, 0, { strong: true, spots: [{ x: 0, y: 0 }] })]), [3, 0], 'the ones that count most choose first');
  assert.deepEqual(placePlates([plate(0, 0, { keep: 2 })]), [2], 'and a plate stays where it is while it can');
  assert.deepEqual(placePlates([{ w: 9, h: 9, spots: [null, { x: 0, y: 0 }], keep: 0 }]), [1], 'never on a spot outside its hex');
});

test('a mark sits in its own hex at every turn of the camera, and a tap on it is a tap on that hex', () => {
  const layer = fakeLayer();
  const { cells, workAt, q, r } = board();
  const marks = yieldMarks({ cells, focus: { for: 'found', q, r }, isKnown: everything, workAt });
  const scale = 27;
  for (const yaw of [0, 0.7, 2.4, Math.PI]) {
    for (const tilt of [0.6, 0.8, 1]) {
      const plates = createYieldMarks(layer);
      const at = (hq, hr) => {
        const p = hexToPixelRaw(hq, hr, scale);
        return { x: p.x * Math.cos(yaw) - p.y * Math.sin(yaw), y: (p.x * Math.sin(yaw) + p.y * Math.cos(yaw)) * tilt, scale, visible: true };
      };
      const unit = { ...at(q, r), w: 26, h: 34 };
      const body = { x: unit.x - unit.w / 2, y: unit.y - 26, w: unit.w, h: unit.h };
      // What stands on the board hides nothing, and nothing hides it.
      plates.update(marks, { anchor: at, tilt, yaw, taken: [body] });
      const boxes = layer.children.map(el => boxOf(el));
      assert.ok(boxes.length >= 7, `${boxes.length} marks`);
      for (const [i, box] of boxes.entries()) {
        assert.ok(!covers(box, body));
        for (const other of boxes.slice(i + 1)) assert.ok(!covers(box, other));
        const hex = plates.hexAt(box.x + box.w / 2, box.y + box.h / 2);
        const c = at(hex.q, hex.r);
        assert.ok(insideHex(box.x + box.w / 2 - c.x, box.y + box.h / 2 - c.y, { scale, tilt, yaw }));
      }
      assert.equal(plates.hexAt(unit.x, unit.y - 10), null);
      plates.update([], { anchor: at });
      assert.equal(layer.children.length, 0);
    }
  }
});

test('a mark never sits on a mountain drawn in front of its hex, and small hexes show less', () => {
  const layer = fakeLayer();
  const plates = createYieldMarks(layer);
  const mark = (q, r, far, strong) => ({ q, r, food: 2, prod: 1, sci: 1, far, strong });
  const at = scale => (q, r) => { const p = hexToPixelRaw(q, r, scale); return { x: p.x, y: p.y, scale, visible: true }; };
  // The front half of the hex is behind the mountain of its neighbour.
  plates.update([mark(0, 0, 0, true)], { anchor: at(40), hexAt: (x, y) => (y > -5 ? { q: 0, r: 1 } : { q: 0, r: 0 }) });
  const box = boxOf(layer.children[0]);
  assert.ok(box.y + box.h / 2 <= -5);
  const all = [mark(0, 0, 0, true), mark(2, 0, 1, false), mark(4, 0, 3, false)];
  const count = scale => { plates.update(all, { anchor: at(scale) }); return layer.children.length; };
  assert.deepEqual([count(50), count(30), count(20)], [3, 2, 1]);
});

// Just enough of a page for the marks: elements that keep their class, their
// children and where they were moved to.
function fakeLayer() {
  const element = () => ({
    className: '', textContent: '', children: [], parent: null,
    style: { setProperty() {} },
    classList: { toggle() {} },
    replaceChildren(...list) { this.children = list; },
    prepend(node) { this.children.unshift(node); node.parent = this; },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
  });
  globalThis.document = { createElement: element };
  return element();
}

function boxOf(el) {
  const [x, y] = el.style.transform.match(/-?\d+/g).map(Number);
  const [w, h] = [el.children.length * 10, 19]; // icon and number, on hexes 47 px wide
  return { x: x - w / 2, y: y - h / 2, w, h };
}

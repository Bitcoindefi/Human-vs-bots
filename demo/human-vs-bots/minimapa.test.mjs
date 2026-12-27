// The little map: where every hex goes on the sheet, and nothing on it that the
// player does not know.
import assert from 'node:assert/strict';
import test from 'node:test';

import { hexDistance, key } from './hex.js';
import { generate } from './mapgen.js';
import { landOf, marksOf, sheetFor, tallFor, viewOnMap } from './minimapa.js';

const cells = generate(7, 'standard').cells.map(({ q, r, terrain }) => ({ q, r, terrain, owner: 'neutral' }));
const middle = cells.filter(c => c.terrain !== 'water').sort((a, b) => hexDistance(a.q, a.r, 6, 9) - hexDistance(b.q, b.r, 6, 9))[0];
const mapByKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));

function frameOf(far = 4, more = {}) {
  const seen = new Set(cells.filter(c => hexDistance(c.q, c.r, middle.q, middle.r) <= far).map(c => key(c.q, c.r)));
  const visible = new Set([...seen].filter(k => hexDistance(...k.split(',').map(Number), middle.q, middle.r) <= 2));
  return { cells, mapByKey, fog: { seen, visible }, works: new Map(), cities: [], units: [], camps: [], signs: [], places: [], ...more };
}

test('the whole island fits on the sheet, and a touch finds the hex that is there', () => {
  for (const [w, h] of [[210, 130], [350, 220], [150, 300]]) {
    const sheet = sheetFor(cells, w, h);
    for (const { q, r } of cells) {
      const { x, y } = sheet.at(q, r);
      assert.ok(x > sheet.size * 0.8 && x < w - sheet.size * 0.8 && y > sheet.size * 0.8 && y < h - sheet.size * 0.8, `${q},${r} in ${w}x${h}`);
      assert.deepEqual(sheet.hexAt(x + sheet.size * 0.4, y - sheet.size * 0.3), { q, r });
    }
  }
  // As tall as it needs to be: the width decides the size of the hexes.
  const tall = tallFor(cells, 210);
  assert.ok(Math.abs(sheetFor(cells, 210, tall).size - sheetFor(cells, 210, 1e5).size) < 0.02);
  assert.ok(tall > 100 && tall < 160);
  assert.equal(tallFor([], 210), 0);
});

test('what nobody has seen is blank paper: no land, no coast, no border and no works', () => {
  const far = c => hexDistance(c.q, c.r, middle.q, middle.r) > 4;
  const honest = landOf(frameOf());
  assert.ok(honest.hexes.length > 20 && honest.hexes.length < cells.length / 2);
  assert.ok(honest.hexes.some(hex => hex.dim) && honest.hexes.some(hex => !hex.dim));
  const twisted = cells.map(c => (far(c) ? { ...c, terrain: c.terrain === 'water' ? 'plains' : 'water', owner: 'bot' } : c));
  const told = landOf(frameOf(4, { cells: twisted, mapByKey: Object.fromEntries(twisted.map(c => [key(c.q, c.r), c])) }));
  assert.deepEqual(told.hexes, honest.hexes);
  assert.deepEqual(told.coast, honest.coast);
  assert.equal(told.theirs.length, 0);
});

test('a border goes round the land of each side, and roads and fences join', () => {
  const [a, b] = [[1, 0], [0, 1]].map(([q, r]) => key(middle.q + q, middle.r + r));
  const own = cells.map(c => (hexDistance(c.q, c.r, middle.q, middle.r) <= 1 ? { ...c, terrain: 'plains', owner: 'human' } : c));
  const frame = frameOf(4, { cells: own, mapByKey: Object.fromEntries(own.map(c => [key(c.q, c.r), c])), works: new Map([[key(middle.q, middle.r), 'r'], [a, 'r'], [b, 'e']]) });
  const land = landOf(frame);
  // Seven hexes together have eighteen sides out.
  assert.equal(land.own.length, 18);
  assert.equal(land.roads.length, 2);
  assert.equal(land.roads.reduce((sum, road) => sum + road.links.length, 0), 1, 'the stretch between two roads is drawn once');
  assert.deepEqual(land.fences.map(fence => fence.links.length), [0]);
});

test('a bridge is on the map, and the water around it stays water', () => {
  const wet = cells.find(c => c.terrain === 'water' && hexDistance(c.q, c.r, middle.q, middle.r) <= 6 && cells.some(n => n.terrain !== 'water' && hexDistance(c.q, c.r, n.q, n.r) === 1));
  const bare = landOf(frameOf(9));
  const crossed = landOf(frameOf(9, { works: new Map([[key(wet.q, wet.r), 'r']]) }));
  assert.equal(bare.roads.length, 0);
  assert.deepEqual(crossed.roads.map(({ q, r }) => ({ q, r })), [{ q: wet.q, r: wet.r }]);
  assert.deepEqual(crossed.coast, bare.coast);
});

test('the marks: what the board shows, nobody hidden under a roof, and no birds given away', () => {
  const at = (q, r) => ({ q: middle.q + q, r: middle.r + r });
  const marks = marksOf(frameOf(4, {
    works: new Map([[key(middle.q, middle.r + 2), 't'], [key(middle.q, middle.r + 1), 'rf']]),
    cities: [{ ...at(0, 0), owner: 'human', pop: 6 }],
    units: [{ ...at(0, 0), kind: 'human', onCity: true }, { ...at(1, 0), kind: 'human', onCity: false, selected: true }, { ...at(2, 0), kind: 'barbarian', onCity: false }],
    camps: [at(3, 0)],
    signs: [{ ...at(0, 1), text: 'x' }, { ...at(0, 2), text: '', flag: true }],
    places: [{ ...at(-1, 0), stage: 'open' }, { ...at(-2, 0), stage: 'spent' }, { ...at(-3, 0), stage: 'hidden' }],
  }));
  assert.deepEqual(marks.map(mark => mark.kind), ['tower', 'place', 'place', 'camp', 'sign', 'flag', 'city', 'unit', 'unit']);
  assert.deepEqual(marks.filter(mark => mark.kind === 'place').map(mark => mark.done), [false, true]);
  assert.equal(marks.find(mark => mark.selected)?.side, 'human');
  assert.deepEqual(marksOf(frameOf(4, { aim: at(1, 1) })), [{ kind: 'aim', ...at(1, 1) }]);
  assert.ok(!JSON.stringify(marks).includes('"x"'), 'what a sign says is not for the map');
});

test('the frame of the view is where the camera looks, and turns with it', () => {
  const view = { width: 1000, height: 600 };
  const flat = viewOnMap({ camera: { x: 340, y: 170, zoom: 2 }, view, hexSize: 34 });
  const xs = flat.map(p => p.x);
  const ys = flat.map(p => p.y);
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 10) < 1e-9 && Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - 5) < 1e-9);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 1000 / 2 / 34) < 1e-9);
  const turned = viewOnMap({ camera: { x: 340, y: 170, zoom: 2 }, view, hexSize: 34, yaw: Math.PI / 2 });
  assert.ok(Math.max(...turned.map(p => p.y)) - Math.min(...turned.map(p => p.y)) > 14);
  // Leaning, it sees more at the top.
  const lean = viewOnMap({ camera: { x: 0, y: 0, zoom: 1 }, view, hexSize: 34, pitch: Math.PI / 4 });
  assert.ok(lean[1].x - lean[0].x > lean[2].x - lean[3].x);
});

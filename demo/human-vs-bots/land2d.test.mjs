import assert from 'node:assert/strict';
import test from 'node:test';

import { groundOf } from './ground.js';
import { hexDistance, key } from './hex.js';
import { createLand } from './land2d.js';
import { generate } from './mapgen.js';
import { EDGE_DIRS } from './scene-layout.js';

const badge = { dx: 0.43, dz: 0.4 };
const { cells: plain } = generate(42, 'small');
const middle = plain.filter(c => c.terrain === 'plains').sort((a, b) => hexDistance(a.q, a.r, 6, 6) - hexDistance(b.q, b.r, 6, 6))[0];

// A frame over the map; change(cell) edits a copy of each hex. known: the hexes
// the player has seen, by distance from the middle.
function frameOf({ known = 3, change = c => c, works = new Map(), resources = [], cities = [] } = {}) {
  const cells = plain.map(c => change({ ...c, owner: hexDistance(c.q, c.r, middle.q, middle.r) < 6 && c.terrain !== 'water' ? 'human' : 'neutral' }));
  const seen = new Set(cells.filter(c => hexDistance(c.q, c.r, middle.q, middle.r) <= known).map(c => key(c.q, c.r)));
  return { cells, mapByKey: Object.fromEntries(cells.map(c => [key(c.q, c.r), c])), fog: { visible: seen, seen }, works, resources, cities };
}
function drawn(frame, land = createLand()) {
  const changed = land.update(frame, groundOf(frame), { badge });
  return { changed, hexes: [...land.hexes()].map(({ k, state, pieces, peaks, resource, work }) => ({ k, state, pieces, peaks, resource, work })), lines: structuredClone(land.lines) };
}

// Compared as text: a list of the differences would take minutes.
const same = (a, b, what) => assert.ok(JSON.stringify(a) === JSON.stringify(b), `${what} differ`);

test('what lies on the flat map tells nothing about an unknown hex', () => {
  const far = c => hexDistance(c.q, c.r, middle.q, middle.r) > 3;
  const honest = drawn(frameOf());
  const twisted = drawn(frameOf({
    change: c => (far(c) ? { ...c, owner: 'bot', terrain: c.terrain === 'water' ? 'plains' : 'water' } : c),
    works: new Map(plain.filter(far).map(c => [key(c.q, c.r), 'fr'])),
    resources: plain.filter(far).map(c => ({ q: c.q, r: c.r, resource: 'iron' })),
  }));
  assert.ok(honest.hexes.length > 20);
  same(twisted.hexes, honest.hexes, 'the hexes');
  same(twisted.lines, honest.lines, 'the lines');
});

test('a line runs where known land of two owners meets, and only there', () => {
  const steps = lines => lines.strokes.flatMap(s => s.runs).flatMap(r => r.steps).length;
  // All that is known belongs to one side: no line at the edge of the known.
  assert.equal(steps(drawn(frameOf({ known: 1 })).lines), 0);
  const split = frameOf({ known: 2, change: c => (c.q > middle.q ? { ...c, owner: 'bot' } : c) });
  const { strokes } = drawn(split).lines;
  assert.ok(steps({ strokes }) > 0);
  const lines = strokes.filter(s => s.alpha === 1);
  assert.deepEqual(lines.map(s => !!s.dashed), [false, true], 'the two differ without colour');
});

test('only the hexes around a change are worked out again, and the result is that of a fresh start', () => {
  const land = createLand();
  drawn(frameOf({ known: 2 }), land);
  assert.equal(drawn(frameOf({ known: 2 }), land).changed.size, 0);
  const extra = frameOf({ known: 2 });
  const spot = extra.cells.find(c => hexDistance(c.q, c.r, middle.q, middle.r) === 3);
  extra.fog.seen.add(key(spot.q, spot.r));
  const step = drawn(extra, land);
  const allowed = new Set([key(spot.q, spot.r), ...EDGE_DIRS.map(([dq, dr]) => key(spot.q + dq, spot.r + dr))]);
  assert.ok(step.changed.size > 0);
  for (const k of step.changed) assert.ok(allowed.has(k), k);
  same(step.hexes, drawn(extra).hexes, 'the hexes');
});

test('hills carry mountains, a city leaves only their foot, and nothing stands on a city', () => {
  const hill = plain.find(c => c.terrain === 'hill');
  const at = frame => drawn(frame).hexes.find(h => h.k === key(hill.q, hill.r));
  const free = at(frameOf({ known: 99 }));
  const city = at(frameOf({ known: 99, cities: [{ q: hill.q, r: hill.r }] }));
  const tall = peaks => Math.max(0, ...peaks.map(p => p.height));
  assert.ok(tall(free.peaks) > 0.4);
  assert.ok(tall(city.peaks) < tall(free.peaks) * 0.6);
  assert.equal(city.pieces.length, 0);
});

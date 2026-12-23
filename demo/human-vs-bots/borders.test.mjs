import assert from 'node:assert/strict';
import test from 'node:test';

import { BORDER, BORDER_WIDTH, borderLines, borderSides, DASHES } from './borders.js';
import { key, pixelToHex } from './hex.js';
import { EDGE_DIRS, HEX_INRADIUS } from './scene-layout.js';

const everything = () => true;

// A 9 by 9 board; owners: { human: [[q, r], ...], bot: [...] }.
function board(owners) {
  const cells = [];
  for (let r = 0; r < 9; r++) for (let q = 0; q < 9; q++) cells.push({ q, r, terrain: 'plains', owner: 'neutral' });
  const byKey = Object.fromEntries(cells.map(c => [key(c.q, c.r), c]));
  for (const [owner, list] of Object.entries(owners)) for (const [q, r] of list) byKey[key(q, r)].owner = owner;
  return { cells, byKey };
}
const count = sides => sides.toString(2).replaceAll('0', '').length;
const around = (q, r) => [[q, r], ...EDGE_DIRS.map(([dq, dr]) => [q + dq, r + dr])];
const same = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1e-9;
const joined = ({ closed, steps }) => steps.every((step, i) => {
  if (i === steps.length - 1 && !closed) return true;
  return same(step.to, steps[(i + 1) % steps.length].from);
});

test('a city with its six hexes has 18 border sides, in one closed line', () => {
  const { cells, byKey } = board({ human: around(4, 4) });
  const list = borderSides(cells, byKey, everything);
  assert.equal(list.reduce((n, h) => n + count(h.sides), 0), 18);
  assert.ok(list.every(h => h.owner === 'human'));
  assert.ok(!list.some(h => h.q === 4 && h.r === 4), 'the middle hex has none');
  const lines = borderLines(list, 0.08);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].closed, true);
  assert.equal(lines[0].steps.length, 18);
  assert.ok(joined(lines[0]));
});

test('every line goes on around its corners, bends inward too, at any inset', () => {
  // An L of land, a hole in the middle, and a lone hex.
  const shapes = [
    [[2, 2], [3, 2], [4, 2], [4, 3], [4, 4]],
    around(4, 4).slice(1),
    [[1, 7]],
  ];
  for (const human of shapes) {
    const { cells, byKey } = board({ human });
    const list = borderSides(cells, byKey, everything);
    for (const inset of [0, BORDER.gap, BORDER.gap + BORDER_WIDTH.human, BORDER.reach]) {
      const lines = borderLines(list, inset);
      assert.ok(lines.every(line => line.closed && joined(line)));
      assert.equal(lines.reduce((n, line) => n + line.steps.length, 0), list.reduce((n, h) => n + count(h.sides), 0));
    }
  }
  const { cells, byKey } = board({ human: around(4, 4).slice(1) });
  assert.equal(borderLines(borderSides(cells, byKey, everything), 0.05).length, 2, 'a ring has a line outside and one inside');
});

test('a line stays on the land it belongs to, so two players never cross', () => {
  const { cells, byKey } = board({ human: [[3, 4], [3, 3], [4, 3]], bot: [[4, 4], [5, 3], [5, 4]] });
  const list = borderSides(cells, byKey, everything);
  const west = list.find(h => h.q === 3 && h.r === 4);
  const east = list.find(h => h.q === 4 && h.r === 4);
  assert.equal(west.sides & 1, 1, 'the human line on the shared side');
  assert.equal((east.sides >> 3) & 1, 1, 'the bot line on the same side');
  for (const inset of [BORDER.gap, BORDER.gap + BORDER_WIDTH.human]) {
    for (const { owner, steps } of borderLines(list, inset)) {
      for (const { from, to } of steps) {
        for (const t of [0.02, 0.5, 0.98]) {
          const x = from.x + (to.x - from.x) * t;
          const z = from.z + (to.z - from.z) * t;
          const at = pixelToHex(x, z, 1);
          assert.equal(byKey[key(at.q, at.r)]?.owner, owner);
        }
      }
    }
  }
  assert.ok(BORDER.gap - BORDER.rim > 0, 'the dark rims do not touch either');
});

test('the line stops where the known map ends, and says nothing about what is behind', () => {
  const owned = around(4, 4);
  const isKnown = q => q <= 4;
  const a = board({ human: owned });
  const b = board({ human: owned, bot: [[6, 3], [6, 4], [5, 5]] });
  const c = board({ human: [...owned, [6, 3], [6, 4], [5, 5]] });
  const sides = borderSides(a.cells, a.byKey, isKnown);
  assert.ok(sides.every(h => isKnown(h.q)));
  for (const { q, r, sides: bits } of sides) {
    EDGE_DIRS.forEach(([dq, dr], i) => {
      if ((bits >> i) & 1) assert.ok(isKnown(q + dq), `side ${i} of ${q},${r} is against an unknown hex`);
    });
  }
  assert.deepEqual(borderSides(b.cells, b.byKey, isKnown), sides);
  assert.deepEqual(borderSides(c.cells, c.byKey, isKnown), sides);
  const lines = borderLines(sides, 0.08);
  assert.ok(lines.length > 0 && lines.every(line => !line.closed && joined(line)));
});

test('the edge of the board closes the land', () => {
  const { cells, byKey } = board({ bot: [[0, 0]] });
  assert.deepEqual(borderSides(cells, byKey, everything), [{ q: 0, r: 0, owner: 'bot', sides: 63 }]);
});

test('the tint fades out inside the hex, and the two lines differ in width as well as in dashes', () => {
  assert.ok(BORDER.reach < HEX_INRADIUS);
  for (const wide of Object.values(BORDER_WIDTH)) assert.ok(BORDER.gap + wide + BORDER.rim < BORDER.reach);
  assert.ok(BORDER_WIDTH.human > BORDER_WIDTH.bot * 1.2);
  assert.ok(Number.isInteger(DASHES));
});

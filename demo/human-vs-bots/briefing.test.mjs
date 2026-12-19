import assert from 'node:assert/strict';
import test from 'node:test';

import { BRIEFING_MAX, buildBriefing, newlySighted } from './briefing.js';

test('at most three items, most urgent first, one per kind', () => {
  const items = buildBriefing([
    { kind: 'grew', city: 'Haven', pop: 3, q: 1, r: 1 },
    { kind: 'built', city: 'Haven', item: 'Archive', q: 1, r: 1 },
    { kind: 'tech', name: 'Smeltery', opens: ['Car', 'Mines', 'Ramparts'], era: 'Foundry' },
    { kind: 'sighted', what: 'Bot Robot', near: 'Haven', q: 4, r: 2 },
    { kind: 'grew', city: 'Forge', pop: 2, q: 6, r: 3 },
  ]);
  assert.equal(BRIEFING_MAX, 3);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(i => i.kind), ['sighted', 'tech', 'grew']);
  assert.equal(items[0].text, 'Bot Robot sighted near Haven');
  assert.deepEqual([items[0].focus, items[0].q, items[0].r], ['hex', 4, 2]);
  assert.equal(items[1].text, 'Foundry era: Smeltery researched, opens Car and Mines');
  assert.equal(items[1].focus, 'research');
  assert.equal(items[2].text, 'Haven and Forge grew');
  assert.equal(items[2].count, 2);
  assert.deepEqual([items[2].q, items[2].r], [1, 1]);
});

test('threats come before everything else', () => {
  const items = buildBriefing([
    { kind: 'grew', city: 'Haven', pop: 3, q: 1, r: 1 },
    { kind: 'plundered', city: 'Haven', loss: '-6 production', q: 1, r: 1 },
    { kind: 'lost', what: 'Warrior', near: 'Haven', q: 2, r: 1 },
    { kind: 'captured', city: 'Forge', by: 'Bots', q: 5, r: 5 },
  ]);
  assert.deepEqual(items.map(i => i.text), ['Forge fell to Bots', 'Warrior lost near Haven', 'Raiders raided Haven: -6 production']);
});

test('several of a kind merge into one line with a count', () => {
  const [sighted] = buildBriefing([
    { kind: 'sighted', what: 'Raider', near: 'Haven', q: 3, r: 0 },
    { kind: 'sighted', what: 'Bot Robot', near: 'Forge', q: 9, r: 9 },
    { kind: 'sighted', what: 'Raider camp', near: '', q: 7, r: 7 },
  ]);
  assert.equal(sighted.text, '3 foes sighted, nearest: Raider near Haven');
  assert.equal(sighted.count, 3);
  const [built] = buildBriefing([
    { kind: 'built', city: 'Haven', item: 'Archive', q: 1, r: 1 },
    { kind: 'built', city: 'Forge', item: 'Warrior', q: 6, r: 3 },
  ]);
  assert.equal(built.text, 'Haven built Archive and Forge built Warrior');
  const [tech] = buildBriefing([{ kind: 'tech', name: 'Tally Marks', opens: [] }, { kind: 'tech', name: 'Seed Saving', opens: ['Grain Store'] }]);
  assert.equal(tech.text, 'Tally Marks and Seed Saving researched, opens Grain Store');
});

test('intro items keep their own text and focus; unknown kinds are dropped; max is honoured', () => {
  const items = buildBriefing([
    { kind: 'intro', text: 'Found a city with your Pioneer', focus: 'unit', id: 7, q: 2, r: 3 },
    { kind: 'intro', text: 'Pick what Haven builds', focus: 'city', id: 1, q: 1, r: 1 },
    { kind: 'party' },
    null,
    { kind: 'grew', city: 'Haven', pop: 2, q: 1, r: 1 },
  ], { max: 2 });
  assert.deepEqual(items.map(i => [i.kind, i.focus, i.id]), [['intro', 'unit', 7], ['intro', 'city', 1]]);
  assert.deepEqual(buildBriefing([]), []);
  assert.deepEqual(buildBriefing([{ kind: 'grew', city: 'A', pop: 2, q: 0, r: 0 }], { max: 0 }), []);
});

test('newlySighted keeps the foes not in view before, in the order given', () => {
  const before = [{ key: 'unit:4' }, { key: 'city:2' }];
  const now = [{ key: 'unit:9', what: 'Raider' }, { key: 'unit:4' }, { key: 'camp:3', what: 'Raider camp' }];
  assert.deepEqual(newlySighted(before, now).map(f => f.key), ['unit:9', 'camp:3']);
  assert.deepEqual(newlySighted(null, [{ key: 'a' }]).map(f => f.key), ['a']);
  assert.deepEqual(newlySighted([{ key: 'a' }], null), []);
});

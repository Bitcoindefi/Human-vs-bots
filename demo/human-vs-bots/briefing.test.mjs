import assert from 'node:assert/strict';
import test from 'node:test';

import { BRIEFING_MAX, buildBriefing, newlySighted } from './briefing.js';
import { setLanguage } from './textos.js';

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

test('a siege is told by its last blow, right after a city lost', () => {
  const items = buildBriefing([
    { kind: 'lost', what: 'Warrior', near: 'Haven', q: 2, r: 1 },
    { kind: 'besieged', city: 'Haven', left: 6, max: 7, q: 1, r: 1 },
    { kind: 'besieged', city: 'Haven', left: 5, max: 7, q: 1, r: 1 },
    { kind: 'captured', city: 'Forge', by: 'Bots', q: 5, r: 5 },
  ]);
  assert.deepEqual(items.map(i => i.kind), ['captured', 'besieged', 'lost']);
  assert.equal(items[1].text, 'Haven is under siege: 5 of 7 left');
  assert.deepEqual([items[1].focus, items[1].q, items[1].count], ['hex', 1, 1]);
  const [two] = buildBriefing([{ kind: 'besieged', city: 'Haven', left: 6, max: 7 }, { kind: 'besieged', city: 'Forge', left: 2, max: 7 }]);
  assert.equal(two.text, 'Haven and Forge are under siege');
  const fell = buildBriefing([{ kind: 'besieged', city: 'Forge', left: 1, max: 7 }, { kind: 'captured', city: 'Forge', by: 'Bots', q: 5, r: 5 }]);
  assert.deepEqual(fell.map(i => i.kind), ['captured'], 'a city that fell is under siege no more');
});

test('a trip that stopped leads to its unit, before the news that can wait', () => {
  const items = buildBriefing([
    { kind: 'arrived', text: 'Worker got there', id: 5, q: 1, r: 2 },
    { kind: 'sighted', what: 'Rival Robot', near: '', q: 4, r: 4 },
    { kind: 'halted', text: 'Pioneer stopped: a rival Robot in sight', id: 9, q: 3, r: 3 },
  ]);
  assert.deepEqual(items.map(i => [i.kind, i.focus, i.id ?? null]), [['halted', 'unit', 9], ['sighted', 'hex', null], ['arrived', 'unit', 5]]);
  assert.equal(items[0].text, 'Pioneer stopped: a rival Robot in sight');
  const [both] = buildBriefing([{ kind: 'halted', text: 'Pioneer stopped: it was hit', id: 9, q: 3, r: 3 }, { kind: 'halted', text: 'Warrior stopped: it was hit', id: 2, q: 1, r: 1 }]);
  assert.equal(both.text, '2 trips cut short. Pioneer stopped: it was hit');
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

test('something you got done is told by one of your people, after what hurts and before the rest', () => {
  const items = buildBriefing([
    { kind: 'built', city: 'Haven', item: 'Archive', q: 1, r: 1 },
    { kind: 'goal', text: 'We have neighbours.', who: 'tomas', q: 4, r: 2 },
    { kind: 'idea', text: 'We could be four cities.', who: 'alba', q: null, r: null },
    { kind: 'lost', what: 'Warrior', near: '', q: 2, r: 1 },
  ]);
  assert.deepEqual(items.map(i => [i.kind, i.who ?? null, i.focus]), [['lost', null, 'hex'], ['goal', 'tomas', 'hex'], ['idea', 'alba', null]]);
  const [two] = buildBriefing([{ kind: 'goal', text: 'One.', who: 'ines' }, { kind: 'goal', text: 'Two.', who: 'bruno' }]);
  assert.deepEqual([two.text, two.who, two.count], ['One. Two.', 'ines', 2]);
});

test('the briefing speaks both languages', () => {
  setLanguage('es');
  try {
    const items = buildBriefing([
      { kind: 'captured', city: 'Haven', by: 'Los bots', q: 1, r: 1 },
      { kind: 'grew', city: 'Brightwater', pop: 3, q: 1, r: 1 },
      { kind: 'grew', city: 'Lowmarsh', pop: 2, q: 1, r: 1 },
      { kind: 'plundered', city: 'Brightwater', loss: '' },
    ]);
    assert.deepEqual(items.map(i => i.text), ['Puerto Alba cayó en manos de Los bots', 'Saquearon Aguaclara', 'Crecieron Aguaclara y Bajo Hondo']);
    assert.equal(buildBriefing([{ kind: 'built', city: 'Haven', item: 'granary' }])[0].text, 'Puerto Alba terminó un granero');
    assert.equal(buildBriefing([{ kind: 'captured', city: 'Haven', by: 'Ariete', razed: true }])[0].text, 'Ariete: Puerto Alba quedó arrasada');
  } finally {
    setLanguage('en');
  }
});

test('newlySighted keeps the foes not in view before, in the order given', () => {
  const before = [{ key: 'unit:4' }, { key: 'city:2' }];
  const now = [{ key: 'unit:9', what: 'Raider' }, { key: 'unit:4' }, { key: 'camp:3', what: 'Raider camp' }];
  assert.deepEqual(newlySighted(before, now).map(f => f.key), ['unit:9', 'camp:3']);
  assert.deepEqual(newlySighted(null, [{ key: 'a' }]).map(f => f.key), ['a']);
  assert.deepEqual(newlySighted([{ key: 'a' }], null), []);
});

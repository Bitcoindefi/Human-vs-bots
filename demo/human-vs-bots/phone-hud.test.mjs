import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { unitCardModel } from './context-actions.js';
import { barResources, mainAction, PHONE_QUERY, placeToast, shortToast, tapIsStale } from './phone-hud.js';

test('short messages keep the first statement and never cut a word', () => {
  assert.equal(shortToast('Idle production: Haven. Tap the city to pick what it builds.'), 'Idle production: Haven');
  assert.equal(shortToast('Raider camp sighted at 7,13: clear it for +15 production'), 'Raider camp sighted at 7,13');
  assert.equal(shortToast('Raiders plundered Haven (Humans): -4 food'), 'Raiders plundered Haven: -4 food');
  assert.equal(shortToast('Haven grew to pop 2'), 'Haven grew to pop 2');
  assert.equal(shortToast('Match started | details'), 'Match started');
  const long = 'Extraordinarily long single statement without any clause to drop';
  assert.equal(shortToast(long), long);
  for (const word of shortToast('Humans researched Tally Marks: Archive, Granary, Watchtower, Workshop').split(/[ :,]+/)) {
    assert.ok('Humans researched Tally Marks Archive Granary Watchtower Workshop'.split(' ').includes(word), word);
  }
  assert.equal(shortToast(undefined), '');
});

test('the top bar adds up what the cities make', () => {
  assert.deepEqual(barResources([{ food: 3, prod: 2 }, { food: 1, prod: 4 }], 5).map(r => [r.id, r.value]), [['food', 4], ['prod', 6], ['sci', 5]]);
  assert.deepEqual(barResources().map(r => r.value), [0, 0, 0]);
});

const card = (unit, extra = {}) => unitCardModel({ unit: { name: 'U', kind: 'human', acted: false, hpPct: 1, ...unit }, canPlay: true, ...extra }).actions;

test('the main action follows the selection', () => {
  const pick = (actions, extra = {}) => mainAction({ canPlay: true, actions, ...extra })?.id ?? null;
  assert.equal(pick(card({ unitType: 'settler' })), 'act:found');
  assert.equal(pick(card({ unitType: 'settler' }, { foundReason: 'Too close.' })), 'act:wait');
  assert.equal(pick(card({ unitType: 'warrior' }, { conquerTargets: 2 })), 'act:wait');
  // While others wait, the button keeps cycling: Wait never takes its place.
  assert.equal(pick(card({ unitType: 'warrior' }, { otherIdle: 2 })), 'act:next');
  assert.equal(mainAction({ canPlay: true, actions: card({ unitType: 'warrior' }, { conquerTargets: 2, captureMode: true }) }).label, 'Cancel conquest');
  assert.equal(pick(card({ unitType: 'worker' }, { improvements: [{ id: 'road', label: 'Road', turns: 2, reason: null, effect: '' }, { id: 'farm', label: 'Farm', turns: 3, reason: null, effect: '' }] })), 'act:improve:farm');
  assert.equal(pick(card({ unitType: 'warrior', acted: true }, { otherIdle: 1 })), 'act:next');
  // The last unit is done: the city that builds nothing comes next.
  assert.equal(pick(card({ unitType: 'warrior', acted: true }), { idleCities: [{ id: 7, name: 'Haven' }] }), 'city:7');
});

test('with nothing selected the main action is the next thing left to do', () => {
  const cities = [{ id: 1, name: 'Haven' }];
  assert.equal(mainAction({ canPlay: true, idleUnits: 3, idleCities: cities }).label, 'Next unit (3)');
  assert.equal(mainAction({ canPlay: true, idleCities: cities }).label, 'Haven: pick a build');
  assert.equal(mainAction({ canPlay: true, idleCities: [...cities, { id: 2, name: 'Forge' }] }).label, '2 cities idle');
  assert.equal(mainAction({ canPlay: true }), null);
  assert.equal(mainAction({ canPlay: false, idleUnits: 3 }), null);
});

test('a quick second tap does not give the order that replaced the button', () => {
  assert.ok(tapIsStale('act:found', 1000, 1200));
  assert.ok(!tapIsStale('act:found', 1000, 1400));
  assert.ok(!tapIsStale('next', 1000, 1001));
});

test('a message goes to the top, and moves away from what it must not cover', () => {
  const box = { boxW: 390, boxH: 700, w: 200, h: 30 };
  const bar = { x: 0, y: 640, w: 390, h: 60 };
  const clear = (p, b) => p.x >= b.x + b.w || p.x + 200 <= b.x || p.y >= b.y + b.h || p.y + 30 <= b.y;
  assert.deepEqual(placeToast({ ...box, avoid: [bar] }), { x: 95, y: 6 });
  const card = { x: 20, y: 0, w: 300, h: 120 };
  const unit = { x: 150, y: 130, w: 60, h: 60 };
  const spot = placeToast({ ...box, avoid: [bar, card, unit] });
  for (const b of [bar, card, unit]) assert.ok(clear(spot, b), JSON.stringify([spot, b]));
  assert.equal(placeToast({ ...box, avoid: [{ x: 0, y: 0, w: 390, h: 700 }] }), null);
});

test('styles.css uses the same phone query as the code', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`@media ${PHONE_QUERY} {`));
});

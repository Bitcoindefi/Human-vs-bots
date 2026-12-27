import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextIdleUnit,
  nearestPlace,
  placeCard,
  screenWay,
  slideForCard,
  tapMeaning,
  turnButtonModel,
  turnsLabel,
  turnsToBuild,
  unitCardModel,
} from './context-actions.js';

const warrior = { name: 'Warrior', kind: 'human', unitType: 'warrior', acted: false, hpPct: 1 };
const pioneer = { name: 'Pioneer', kind: 'human', unitType: 'settler', acted: false, hpPct: 0.5 };
const ids = model => model.actions.map(action => action.id);
const act = (model, id) => model.actions.find(action => action.id === id);

test('unitCardModel: no unit, no card', () => {
  assert.equal(unitCardModel({ unit: null, canPlay: true }), null);
});

test('unitCardModel: a pioneer offers Found city, enabled only where allowed', () => {
  const ok = unitCardModel({ unit: pioneer, canPlay: true, foundReason: null });
  assert.deepEqual(ids(ok), ['goto', 'explore', 'found', 'wait', 'close']);
  assert.equal(act(ok, 'found').enabled, true);
  assert.equal(act(ok, 'found').primary, true);
  assert.match(ok.hint, /Found a city here/);

  const blocked = unitCardModel({ unit: pioneer, canPlay: true, foundReason: 'Too close.' });
  assert.equal(act(blocked, 'found').enabled, false);
  assert.equal(act(blocked, 'found').reason, 'Too close.');
  assert.match(blocked.hint, /Too close\./);
});

test('unitCardModel: a soldier offers Claim only with a target, and Cancel while picking', () => {
  const none = unitCardModel({ unit: warrior, canPlay: true, conquerTargets: 0 });
  assert.deepEqual(ids(none), ['goto', 'explore', 'conquer', 'wait', 'close']);
  assert.equal(act(none, 'conquer').enabled, false);
  assert.ok(act(none, 'conquer').reason);

  const some = unitCardModel({ unit: warrior, canPlay: true, conquerTargets: 2 });
  assert.equal(act(some, 'conquer').enabled, true);
  assert.equal(act(some, 'conquer').label, 'Claim');
  assert.equal(act(some, 'wait').label, 'Rest');

  const picking = unitCardModel({ unit: warrior, canPlay: true, conquerTargets: 0, captureMode: true });
  assert.equal(act(picking, 'conquer').label, 'Cancel');
  assert.equal(act(picking, 'conquer').enabled, true);
  assert.equal(act(picking, 'conquer').active, true);
  assert.match(picking.hint, /gold outline/);
});

test('unitCardModel: an acted unit can still be sent somewhere for the turns to come', () => {
  const done = unitCardModel({ unit: { ...warrior, acted: true }, canPlay: true, otherIdle: 2 });
  assert.deepEqual(ids(done), ['goto', 'next', 'close']);
  assert.equal(act(done, 'next').primary, true);
  assert.equal(done.status, 'done');
  assert.match(done.hint, /2 units can still act/);

  const last = unitCardModel({ unit: { ...warrior, acted: true }, canPlay: true, otherIdle: 0 });
  assert.deepEqual(ids(last), ['goto', 'close']);
  assert.match(last.hint, /next turn/);
});

test('unitCardModel: Go to stays pressed until a place is tapped', () => {
  const model = unitCardModel({ unit: warrior, canPlay: true, goTo: true });
  assert.equal(act(model, 'goto').active, true);
  assert.match(model.hint, /Tap the place to go/);
  assert.ok(!act(unitCardModel({ unit: warrior, canPlay: true }), 'goto').active);
});

test('unitCardModel: a unit under way says how long is left and offers Stop', () => {
  const going = unitCardModel({ unit: { ...pioneer, acted: true }, canPlay: true, foundReason: 'Too close.', order: { kind: 'go', turns: 3 }, otherIdle: 1 });
  assert.equal(going.status, 'going');
  assert.deepEqual(ids(going), ['goto', 'halt', 'next', 'close']);
  assert.match(going.hint, /3 turns to go/);
  assert.match(unitCardModel({ unit: warrior, canPlay: true, order: { kind: 'go', turns: 1 } }).hint, /1 turn to go/);
  const scout = unitCardModel({ unit: warrior, canPlay: true, order: { kind: 'explore', turns: 1 } });
  assert.deepEqual(ids(scout), ['goto', 'halt', 'conquer', 'wait', 'close']);
  assert.match(scout.hint, /Exploring/);
});

test('unitCardModel: a soldier at the gates of an empty rival city offers Besiege, with its price', () => {
  const siege = { name: 'Node Prime', left: 4, max: 7, blow: 12, reason: null };
  const model = unitCardModel({ unit: warrior, canPlay: true, siege, conquerTargets: 1 });
  assert.deepEqual(ids(model), ['goto', 'explore', 'besiege', 'wait', 'close']);
  assert.equal(act(model, 'besiege').primary, true);
  assert.match(act(model, 'besiege').detail, /4 of 7 left, -12 HP/);
  assert.match(model.hint, /Node Prime holds out for 4 more blows/);
  const tired = unitCardModel({ unit: warrior, canPlay: true, siege: { ...siege, reason: 'Not enough moves left.' } });
  assert.equal(act(tired, 'besiege').enabled, false);
  assert.equal(tired.why, 'Not enough moves left.');
});

test('unitCardModel: outside the player turn there are no orders', () => {
  const model = unitCardModel({ unit: warrior, canPlay: false, otherIdle: 3 });
  assert.deepEqual(ids(model), ['close']);
  assert.match(model.hint, /Wait for your turn/);
});

test('unitCardModel: clamps hp', () => {
  assert.equal(unitCardModel({ unit: { ...warrior, hpPct: 1.7 }, canPlay: true }).hpPct, 1);
  assert.equal(unitCardModel({ unit: { ...warrior, hpPct: -1 }, canPlay: true }).hpPct, 0);
});

test('turnButtonModel: before, during and after a match', () => {
  assert.equal(turnButtonModel({ inMatch: false }).label, 'Start match');
  assert.equal(turnButtonModel({ inMatch: false }).action, 'start');
  assert.equal(turnButtonModel({ inMatch: false, matchOver: true }).label, 'New match');
  assert.equal(turnButtonModel({ inMatch: false, startInFlight: true }).disabled, true);

  const ready = turnButtonModel({ inMatch: true, phase: 'player', idleUnits: 0, idleCities: 0 });
  assert.equal(ready.label, 'End turn');
  assert.equal(ready.tone, 'end-ready');
  assert.equal(ready.disabled, false);

  const pending = turnButtonModel({ inMatch: true, phase: 'player', idleUnits: 1 });
  assert.equal(pending.tone, 'end');
  assert.equal(pending.note, '1 unit can still act.');
  assert.equal(turnButtonModel({ inMatch: true, phase: 'player', idleCities: 2 }).note, '2 cities are not building anything.');

  const bots = turnButtonModel({ inMatch: true, phase: 'bot' });
  assert.equal(bots.disabled, true);
  assert.equal(bots.busy, true);
  assert.equal(bots.action, null);
  assert.equal(turnButtonModel({ inMatch: true, phase: 'player', roundInFlight: true }).disabled, true);
});

test('turnButtonModel: LLM vs LLM runs rounds', () => {
  assert.equal(turnButtonModel({ inMatch: true, manual: false }).label, 'Run round');
  const running = turnButtonModel({ inMatch: true, manual: false, roundInFlight: true });
  assert.equal(running.disabled, true);
  assert.equal(running.label, 'Round running');
});

test('nextIdleUnit cycles by id and skips dead or acted units', () => {
  const units = [
    { id: 7, alive: true, acted: false },
    { id: 3, alive: true, acted: false },
    { id: 5, alive: true, acted: true },
    { id: 9, alive: false, acted: false },
  ];
  assert.equal(nextIdleUnit(units).id, 3);
  assert.equal(nextIdleUnit(units, 3).id, 7);
  assert.equal(nextIdleUnit(units, 7).id, 3);
  assert.equal(nextIdleUnit(units, 5).id, 7);
  assert.equal(nextIdleUnit([{ id: 1, alive: true, acted: true }]), null);
  assert.equal(nextIdleUnit(units, null, unit => unit.id === 3).id, 7, 'one under way is not waiting for an order');
});

test('turnsToBuild and turnsLabel', () => {
  assert.equal(turnsToBuild(10, 4, 3), 2);
  assert.equal(turnsToBuild(10, 10, 3), 0);
  assert.equal(turnsToBuild(10, 0, 0), null);
  assert.equal(turnsLabel(null), 'no production');
  assert.equal(turnsLabel(0), 'next turn');
  assert.equal(turnsLabel(1), '1 turn');
  assert.equal(turnsLabel(4), '4 turns');
});

test('placeCard: above when it fits, below near the top, always inside the box', () => {
  const above = placeCard({ anchorX: 200, anchorY: 300, cardW: 100, cardH: 60, boxW: 800, boxH: 600 });
  assert.deepEqual(above, { x: 150, y: 230, side: 'above' });

  const below = placeCard({ anchorX: 200, anchorY: 40, cardW: 100, cardH: 60, boxW: 800, boxH: 600 });
  assert.equal(below.side, 'below');
  assert.equal(below.y, 64);

  const edge = placeCard({ anchorX: 5, anchorY: 300, cardW: 100, cardH: 60, boxW: 800, boxH: 600 });
  assert.equal(edge.x, 8);
  const right = placeCard({ anchorX: 799, anchorY: 300, cardW: 100, cardH: 60, boxW: 800, boxH: 600 });
  assert.equal(right.x, 692);

  const reserved = placeCard({ anchorX: 200, anchorY: 100, cardW: 100, cardH: 60, boxW: 800, boxH: 600, top: 50 });
  assert.equal(reserved.side, 'below');
});

test('placeCard: keeps the avoid area clear, above first', () => {
  const ring = { top: 240, bottom: 360, left: 340, right: 460 };
  const p = placeCard({ anchorX: 400, anchorY: 300, avoid: ring, cardW: 200, cardH: 100, boxW: 800, boxH: 600 });
  assert.deepEqual(p, { x: 300, y: 130, side: 'above' });
  assert.ok(p.y + 100 <= ring.top);
});

test('placeCard: a short map puts the card beside the area', () => {
  const right = placeCard({
    anchorX: 400, anchorY: 150, avoid: { top: 90, bottom: 210, left: 340, right: 460 },
    cardW: 200, cardH: 100, boxW: 800, boxH: 300,
  });
  assert.deepEqual(right, { x: 470, y: 100, side: 'right' });
  const left = placeCard({
    anchorX: 700, anchorY: 150, avoid: { top: 90, bottom: 210, left: 640, right: 760 },
    cardW: 200, cardH: 100, boxW: 800, boxH: 300,
  });
  assert.equal(left.side, 'left');
  assert.equal(left.x, 430);
});

test('placeCard: prefer side tries right then left first', () => {
  const city = { top: 270, bottom: 330, left: 270, right: 330 };
  const p = placeCard({ anchorX: 300, anchorY: 300, avoid: city, prefer: 'side', cardW: 320, cardH: 400, boxW: 1000, boxH: 700 });
  assert.deepEqual(p, { x: 340, y: 100, side: 'right' });
  const nearRight = placeCard({ anchorX: 900, anchorY: 300, avoid: { top: 270, bottom: 330, left: 870, right: 930 }, prefer: 'side', cardW: 320, cardH: 400, boxW: 1000, boxH: 700 });
  assert.equal(nearRight.side, 'left');
  assert.equal(nearRight.x, 870 - 10 - 320);
});

test('placeCard: skips sides that would cover a blocked box', () => {
  const ring = { top: 240, bottom: 360, left: 140, right: 260 };
  // Below is free of the ring but the turn button sits there.
  const dock = { x: 100, y: 380, w: 300, h: 200 };
  const p = placeCard({ anchorX: 200, anchorY: 300, avoid: ring, blocked: [dock], cardW: 200, cardH: 150, boxW: 800, boxH: 600, top: 120 });
  assert.equal(p.side, 'right');
  assert.equal(p.x, 270);
});

test('placeCard: a free corner when every side is taken', () => {
  const ring = { top: 200, bottom: 380, left: 60, right: 330 };
  const dock = { x: 200, y: 420, w: 190, h: 170 };
  const p = placeCard({ anchorX: 195, anchorY: 290, avoid: ring, blocked: [dock], cardW: 260, cardH: 150, boxW: 390, boxH: 600, top: 40 });
  assert.equal(p.side, 'corner');
  assert.ok(!(p.x < 200 + 190 && p.x + 260 > 200 && p.y < 420 + 170 && p.y + 150 > 420), JSON.stringify(p));
  assert.ok(p.y >= 48 && p.y + 150 <= 592);
});

test('placeCard: no room anywhere still stays inside the box', () => {
  const p = placeCard({ anchorX: 150, anchorY: 100, avoid: { top: 40, bottom: 160, left: 60, right: 240 }, cardW: 280, cardH: 180, boxW: 300, boxH: 200 });
  assert.ok(p.x >= 8 && p.x + 280 <= 300 - 8 + 1);
  assert.ok(p.y >= 8 && p.y + 180 <= 200);
  assert.ok(p.side === 'above' || p.side === 'below');
});

const workerUnit = { name: 'Worker', kind: 'human', unitType: 'worker', acted: false, hpPct: 1 };
const offers = [
  { id: 'farm', label: 'Farm', turns: 3, reason: null, effect: '+1 food for the city working this hex' },
  { id: 'road', label: 'Road', turns: 2, reason: null, effect: 'units move fast between road hexes' },
];

test('unitCardModel: a worker offers Road and the farm or mine this hex takes', () => {
  const model = unitCardModel({ unit: workerUnit, canPlay: true, improvements: offers });
  assert.deepEqual(ids(model), ['goto', 'explore', 'improve:road', 'improve:farm', 'wait', 'close']);
  const [, , road, farm] = model.actions;
  assert.equal(farm.primary, true);
  assert.equal(farm.key, 'I');
  assert.equal(road.key, 'R');
  assert.equal(farm.detail, '3 turns');
  assert.match(model.hint, /Farm here: \+1 food/);
  const blocked = unitCardModel({ unit: workerUnit, canPlay: true, improvements: [{ ...offers[0], reason: 'A farm needs plains or desert.' }, { ...offers[1], reason: 'This hex already has a road.' }] });
  assert.ok(blocked.actions.filter(a => a.id.startsWith('improve:')).every(a => !a.enabled && a.reason));
  assert.match(blocked.hint, /A farm needs plains or desert\./);
});

test('unitCardModel: a working worker shows its job and can only be sent away from it', () => {
  const task = { label: 'Farm', turnsLeft: 2 };
  const fresh = unitCardModel({ unit: workerUnit, canPlay: true, improvements: offers, task, otherIdle: 1 });
  assert.equal(fresh.status, 'working');
  assert.deepEqual(ids(fresh), ['goto', 'next', 'close']);
  assert.match(fresh.hint, /Building a farm: 2 turns left\. Moving away stops the work\./);
  const today = unitCardModel({ unit: { ...workerUnit, acted: true }, canPlay: true, task: { label: 'Road', turnsLeft: 1 } });
  assert.deepEqual(ids(today), ['close'], 'not on the turn it started');
  assert.match(today.hint, /Building a road: 1 turn left\./);
});


// M9: the End turn payoff.
import { payoffText } from './context-actions.js';

test('payoffText names the soonest completions, one per label, at most two', () => {
  assert.equal(payoffText([]), '');
  assert.equal(payoffText([{ label: 'Archive', turns: 1 }]), 'Archive in 1');
  assert.equal(payoffText([{ label: 'Smeltery', turns: 2 }, { label: 'Warrior', turns: 4 }, { label: 'Archive', turns: 1 }]), 'Archive in 1, Smeltery in 2');
  // A build already paid for still finishes at the end of this turn.
  assert.equal(payoffText([{ label: 'Archive', turns: 0 }]), 'Archive in 1');
  assert.equal(payoffText([{ label: 'Warrior', turns: 3 }, { label: 'Warrior', turns: 1 }, { label: 'Grain Store', turns: 2 }]), 'Warrior in 1, Grain Store in 2');
  assert.equal(payoffText([{ label: 'A', turns: 2 }, { label: 'B', turns: 2 }, { label: 'C', turns: 1 }], 3), 'C in 1, A in 2, B in 2');
  assert.equal(payoffText([{ label: 'X', turns: null }, null, { turns: 1 }]), '');
});

test('turnButtonModel carries the payoff on End turn only; the label stays End turn', () => {
  const model = turnButtonModel({ inMatch: true, phase: 'player', payoff: 'Archive in 1' });
  assert.equal(model.label, 'End turn');
  assert.equal(model.payoff, 'Archive in 1');
  assert.equal(turnButtonModel({ inMatch: true, phase: 'player' }).payoff, '');
  assert.equal(turnButtonModel({ inMatch: true, phase: 'bot', payoff: 'Archive in 1' }).payoff, undefined);
  assert.equal(turnButtonModel({ inMatch: false, payoff: 'Archive in 1' }).payoff, undefined);
});

test('unitCardModel: says why the unit cannot give its own order here', () => {
  assert.equal(unitCardModel({ unit: pioneer, canPlay: true, foundReason: 'Too close.' }).why, 'Too close.');
  assert.equal(unitCardModel({ unit: pioneer, canPlay: true }).why, '');
  const worker = { ...pioneer, unitType: 'worker' };
  const farm = { id: 'farm', label: 'Farm', turns: 3, effect: '', reason: 'No farm on water.' };
  assert.equal(unitCardModel({ unit: worker, canPlay: true, improvements: [farm] }).why, 'No farm on water.');
  assert.equal(unitCardModel({ unit: worker, canPlay: true, improvements: [{ ...farm, reason: null }] }).why, '');
  assert.equal(unitCardModel({ unit: warrior, canPlay: true }).why, '');
});

const soldier = { acted: false, canAttack: true };
const trader = { acted: false, canAttack: false };

test('a tap with a unit selected is an order to go, near or far, and only its own hex or water let go of it', () => {
  assert.equal(tapMeaning({ me: soldier, dist: 1 }), 'go');
  assert.equal(tapMeaning({ me: soldier, dist: 30 }), 'go');
  assert.equal(tapMeaning({ me: trader, dist: 30 }), 'go');
  assert.equal(tapMeaning({ me: { ...soldier, acted: true }, dist: 30 }), 'go', 'it goes next turn');
  assert.equal(tapMeaning({ me: soldier, dist: 5, foe: true }), 'go', 'next to it');
  assert.equal(tapMeaning({ me: soldier, dist: 0, self: true }), 'release');
  assert.equal(tapMeaning({ me: soldier, dist: 4, water: true }), 'release');
  // A tap never makes a Worker walk off the job it has just begun.
  assert.equal(tapMeaning({ me: { ...trader, acted: true, working: true }, dist: 4 }), 'release');
});

test('a tap on a foe next to a unit that can attack is an attack, in its city too', () => {
  assert.equal(tapMeaning({ me: soldier, dist: 1, foe: true }), 'attack');
  assert.equal(tapMeaning({ me: soldier, dist: 1, foe: true, city: 'rival' }), 'attack');
  assert.equal(tapMeaning({ me: trader, dist: 1, foe: true }), 'unarmed');
  assert.equal(tapMeaning({ me: { ...soldier, acted: true }, dist: 1, foe: true }), 'release');
});

test('a rival city is besieged from the next hex, with a tap of its own', () => {
  assert.equal(tapMeaning({ me: soldier, dist: 6, city: 'rival' }), 'go');
  assert.equal(tapMeaning({ me: soldier, dist: 1, city: 'rival' }), 'besiege');
  for (const me of [null, trader, { ...soldier, acted: true }]) assert.equal(tapMeaning({ me, dist: 1, city: 'rival' }), 'city');
});

test('a tap on what is the player\'s own selects it or opens it', () => {
  assert.equal(tapMeaning({ me: soldier, dist: 3, mate: { acted: false } }), 'select');
  assert.equal(tapMeaning({ me: soldier, dist: 3, city: 'own' }), 'city');
  assert.equal(tapMeaning({ me: soldier, dist: 1, city: 'own' }), 'go', 'into the city next door');
  assert.equal(tapMeaning({ me: soldier, dist: 2, city: 'own', mate: { acted: false } }), 'select');
  assert.equal(tapMeaning({ me: soldier, dist: 2, city: 'own', mate: { acted: true } }), 'city');
  assert.equal(tapMeaning({ me: soldier, self: true, dist: 0, city: 'own' }), 'city', 'the second tap opens the city it stands in');
  assert.equal(tapMeaning({ city: 'own' }), 'city');
  assert.equal(tapMeaning({ city: 'own', mate: { acted: false } }), 'select');
  assert.equal(tapMeaning({ mate: { acted: true } }), 'select');
  assert.equal(tapMeaning(), 'none');
});

test('with Go to pressed the tap is the place, whatever is on it', () => {
  for (const on of [{}, { mate: { acted: false } }, { foe: true }, { city: 'own' }, { city: 'rival' }]) {
    assert.equal(tapMeaning({ me: soldier, goTo: true, dist: 1, ...on }), 'go');
  }
  assert.equal(tapMeaning({ me: soldier, goTo: true, water: true, dist: 2 }), 'release');
  assert.equal(tapMeaning({ me: soldier, claiming: true, dist: 1 }), 'claim');
  assert.equal(tapMeaning({ me: soldier, claiming: true, dist: 1, city: 'rival' }), 'claim');
});

test('screenWay names the side of the screen', () => {
  assert.deepEqual([[10, 0], [8, 8], [0, 9], [-8, 8], [-5, 0], [-8, -8], [0, -9], [8, -8]].map(p => screenWay(...p)),
    ['right', 'lower right', 'below', 'lower left', 'left', 'upper left', 'above', 'upper right']);
});

test('a card stands beside its anchor, not in a far corner of the map, when it can', () => {
  const beside = { placed: { side: 'right' } };
  const corner = { placed: { side: 'corner' } };
  const over = { placed: { side: 'above', fallback: true } };
  assert.equal(nearestPlace([beside, over]), beside);
  assert.equal(nearestPlace([corner, beside]), beside);
  assert.equal(nearestPlace([over, corner]), corner, 'the last one asks for least');
  assert.equal(nearestPlace([{ placed: null }, over]), over);
  assert.equal(nearestPlace([]), null);
  // Keeping off the moves of a unit in the middle of a wide map, its card is
  // never more than those moves away from it.
  const args = { anchorX: 640, anchorY: 360, avoid: { left: 500, right: 780, top: 230, bottom: 490 }, cardW: 260, cardH: 120, boxW: 1366, boxH: 760 };
  const { placed } = nearestPlace([{ placed: placeCard(args) }]);
  assert.equal(placed.side, 'above');
  assert.ok(360 - (placed.y + 120) <= 360 - 230 + 10);
});

test('slideForCard finds the least slide that gives the card a clean side', () => {
  const args = {
    anchorX: 600, anchorY: 400, avoid: { left: 540, right: 660, top: 340, bottom: 460 },
    cardW: 320, cardH: 600, boxW: 1366, boxH: 760, prefer: 'side',
    blocked: [{ x: 900, y: 600, w: 466, h: 160 }, { x: 0, y: 0, w: 300, h: 200 }],
  };
  assert.ok(placeCard(args).fallback);
  const by = slideForCard(args);
  assert.ok(by && Math.hypot(by.dx, by.dy) < 200, JSON.stringify(by));
  const avoid = { left: 540 + by.dx, right: 660 + by.dx, top: 340 + by.dy, bottom: 460 + by.dy };
  const spot = placeCard({ ...args, anchorX: 600 + by.dx, anchorY: 400 + by.dy, avoid });
  assert.ok(!spot.fallback);
  assert.ok(spot.x >= avoid.right || spot.x + 320 <= avoid.left);
  // No room for it anywhere: leave the map alone.
  assert.equal(slideForCard({ ...args, cardW: 1300 }), null);
});

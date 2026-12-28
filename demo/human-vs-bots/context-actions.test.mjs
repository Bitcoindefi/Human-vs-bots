import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayOpensOn,
  nextIdleUnit,
  screenWay,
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
  assert.match(unitCardModel({ unit: warrior, canPlay: true, order: { kind: 'go', turns: null, waiting: true } }).hint, /^Waiting for your own people/);
  const scout = unitCardModel({ unit: warrior, canPlay: true, order: { kind: 'explore', turns: 1 } });
  assert.deepEqual(ids(scout), ['goto', 'halt', 'conquer', 'wait', 'close']);
  assert.match(scout.hint, /Exploring/);
  // Nothing new to walk to: the order stays there and says why.
  const done = unitCardModel({ unit: warrior, canPlay: true, explored: true }).actions.find(action => action.id === 'explore');
  assert.deepEqual([done.enabled, done.reason], [false, 'There is nothing new left to see.']);
});

test('unitCardModel: a soldier at the gates of an empty rival city offers Besiege, with its price', () => {
  const siege = { name: 'Node Prime', left: 4, max: 7, blow: 12, reason: null };
  const model = unitCardModel({ unit: warrior, canPlay: true, siege, conquerTargets: 1 });
  assert.deepEqual(ids(model), ['goto', 'explore', 'besiege', 'wait', 'close']);
  assert.equal(act(model, 'besiege').primary, true);
  assert.match(act(model, 'besiege').detail, /4 of 7 left, -12 life/);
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

test('a day opens on something of the player only when none of it is in sight', () => {
  const city = { id: 'a', q: 1, r: 1 };
  const idleCity = { id: 'b', q: 5, r: 1 };
  const unit = { id: 4, alive: true, acted: false, q: 2, r: 3 };
  const away = { units: [unit], waiting: [unit], cities: [city, idleCity], idleCities: [idleCity], inView: () => false };
  assert.equal(dayOpensOn({ ...away, inView: at => at === unit }), null);
  assert.equal(dayOpensOn(away), unit);
  assert.equal(dayOpensOn({ ...away, besieged: one => one === city }), city);
  assert.equal(dayOpensOn({ ...away, waiting: [] }), idleCity);
  assert.equal(dayOpensOn({ ...away, waiting: [], idleCities: [] }), city);
  assert.equal(dayOpensOn({ inView: () => false }), null);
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

const workerUnit = { name: 'Worker', kind: 'human', unitType: 'worker', acted: false, hpPct: 1 };
const offers = [
  { id: 'farm', label: 'Farm', turns: 3, reason: null, effect: '+1 food for the city working this hex' },
  { id: 'road', label: 'Road', turns: 2, reason: null, effect: 'units move fast between road hexes' },
];

test('unitCardModel: a worker offers Road and the farm or mine this hex takes', () => {
  const model = unitCardModel({ unit: workerUnit, canPlay: true, improvements: offers });
  assert.deepEqual(ids(model), ['goto', 'draw:road', 'improve:farm', 'explore', 'wait', 'close']);
  const [, road, farm] = model.actions;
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
  const task = { label: 'Farm', a: 'a farm', turnsLeft: 2 };
  const fresh = unitCardModel({ unit: workerUnit, canPlay: true, improvements: offers, task, otherIdle: 1 });
  assert.equal(fresh.status, 'working');
  assert.deepEqual(ids(fresh), ['goto', 'next', 'close']);
  assert.match(fresh.hint, /Building a farm: 2 turns left\. Moving away stops the work\./);
  const today = unitCardModel({ unit: { ...workerUnit, acted: true }, canPlay: true, task: { label: 'Road', a: 'a road', turnsLeft: 1 } });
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

test('unitCardModel: a worker has what looks after the land too, and a drawn work can be left at any time', () => {
  const all = [...offers, { id: 'tower', label: 'Watchtower', turns: 3, reason: null, effect: 'it sees far' }, { id: 'fence', label: 'Fence', turns: 1, reason: 'There is a farm here already.', effect: 'no raiders' }];
  const model = unitCardModel({ unit: workerUnit, canPlay: true, improvements: all, sign: { reason: null } });
  assert.deepEqual(ids(model), ['goto', 'draw:road', 'improve:farm', 'draw:fence', 'improve:tower', 'sign', 'explore', 'wait', 'close']);
  // What is drawn goes somewhere else than this hex: it always can.
  assert.ok(model.actions.filter(a => a.id.startsWith('draw:')).every(a => a.enabled));
  assert.deepEqual(model.actions.filter(a => a.primary).map(a => a.id), ['improve:farm']);
  assert.equal(new Set(model.actions.filter(a => a.key).map(a => a.key)).size, model.actions.filter(a => a.key).length, 'a key each');
  assert.equal(unitCardModel({ unit: workerUnit, canPlay: true, improvements: all, sign: { reason: 'No.' } }).actions.find(a => a.id === 'sign').enabled, false);
  const order = { kind: 'work', work: 'road', done: 3, total: 8, turns: 10 };
  const busy = unitCardModel({ unit: { ...workerUnit, acted: true }, canPlay: true, order, task: { label: 'Road', a: 'a road', turnsLeft: 1 } });
  assert.deepEqual(ids(busy), ['halt', 'close']);
  assert.match(busy.hint, /3 of 8.*10 turns/);
  assert.ok(!ids(unitCardModel({ unit: workerUnit, canPlay: true, improvements: all, order })).includes('explore'));
});

test('a place of the island: looking in comes first for whoever is beside it, and a tap opens it', () => {
  const soldier = { name: 'Warrior', kind: 'human', unitType: 'warrior', acted: false, hpPct: 1 };
  const model = unitCardModel({ unit: soldier, canPlay: true, conquerTargets: 1, find: { name: 'The cellar' } });
  assert.equal(model.actions[0].id, 'visit');
  assert.deepEqual(model.actions.filter(a => a.primary).map(a => a.id), ['visit']);
  assert.match(model.hint, /The cellar/);
  const settler = unitCardModel({ unit: { ...soldier, unitType: 'settler' }, canPlay: true, find: { name: 'The cellar' } });
  assert.deepEqual(settler.actions.filter(a => a.primary).map(a => a.id), ['visit'], 'one main order per card');
  assert.ok(!unitCardModel({ unit: { ...soldier, acted: true }, canPlay: true, find: { name: 'x' } }).actions.some(a => a.id === 'visit'));
  assert.match(unitCardModel({ unit: { ...soldier, acted: true }, canPlay: true, stays: 2 }).hint, /2 turns/);
  const me = { acted: false, canAttack: true, working: false };
  assert.equal(tapMeaning({ me, dist: 1, place: true }), 'place');
  assert.equal(tapMeaning({ me, dist: 3, place: true }), 'go');
  assert.equal(tapMeaning({ me, dist: 1, place: true, foe: true }), 'attack');
  assert.equal(tapMeaning({ me, dist: 1, place: true, goTo: true }), 'go');
  assert.equal(tapMeaning({ place: true }), 'place');
  assert.equal(tapMeaning({ place: true, mate: { acted: false } }), 'select');
});

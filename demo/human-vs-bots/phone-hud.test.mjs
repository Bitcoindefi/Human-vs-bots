import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { barResources, nextMessage, PHONE_QUERY, placeSheet, placeToast, pushMessage, roomFor, shortToast, standing, tapIsStale, winAlert } from './phone-hud.js';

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

test('the turn bar has what the cities keep, make and study', () => {
  const items = barResources({ yields: [{ food: 3, prod: 2 }, { food: 1, prod: 4 }], science: 5, store: 11, study: 7, people: 4 });
  assert.deepEqual(items.map(r => [r.id, r.value, r.gain]), [['food', 11, 4], ['prod', 6, null], ['sci', 7, 5], ['people', 4, null]]);
  // With nothing to study, science says what is made and going to waste.
  assert.deepEqual(barResources({ science: 5 }).map(r => [r.value, r.gain]), [[0, 0], [0, null], [5, null], [0, null]]);
  for (const item of items) assert.match(item.says, /^[A-Z][a-z]+: \d/);
});

test('whoever waits speaks: the first task, then the next unit, then idle hands', () => {
  const alba = { id: 3, name: 'Alba', unitType: 'settler' };
  const cities = [{ id: 7, name: 'Haven' }, { id: 8, name: 'Forge' }];
  const all = { canPlay: true, task: { unit: alba, text: 'Too close to home.', look: 'Look' }, unit: alba, idle: 3, cities };
  assert.equal(standing(all).text, 'Too close to home.');
  assert.equal(standing({ ...all, task: null }).text, 'Waiting for orders, and 2 more behind.');
  assert.match(standing({ ...all, task: null, idle: 1 }).text, /last one/);
  assert.equal(standing({ canPlay: true, cities }).id, 'city:7');
  assert.match(standing({ canPlay: true, cities }).text, /in 1 more/);
  assert.equal(standing({ canPlay: true }), null);
  // With the city under siege, or none left, whoever waits looks it.
  assert.equal(standing(all).mood, undefined);
  for (const alarm of ['siege', 'homeless']) assert.equal(standing({ ...all, alarm }).mood, 'think');
  assert.notEqual(standing({ ...all, alarm: 'siege' }).brief, standing(all).brief);
  // Nobody speaks over an open card, or in somebody else's turn.
  assert.equal(standing({ ...all, cardOpen: true }), null);
  assert.equal(standing({ ...all, canPlay: false }), null);
  // The selected unit is out of sight: first of all, the way back to it.
  assert.equal(standing({ ...all, away: alba }).id, 'show');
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

test('the board alert names the win under way, the rival first', () => {
  const bot = { side: 'bot', name: 'Bots', streak: 0, hold: 3, beacon: null };
  const human = { side: 'human', name: 'Humans', streak: 0, hold: 3, beacon: null };
  assert.equal(winAlert([bot, human]), null);
  assert.deepEqual(winAlert([{ ...bot, streak: 2 }, human]), { text: 'Bots: dominion 2/3', side: 'bot', more: 0, full: 'Bots: dominion held 2 of 3 turns' });
  const both = winAlert([{ ...bot, streak: 1, beacon: 4 }, { ...human, streak: 1 }]);
  assert.equal(both.text, 'Bots: Beacon 4');
  assert.equal(both.more, 2);
  assert.equal(winAlert([bot, { ...human, beacon: 1 }]).full, 'Humans: Beacon, 1 turn to a Science win');
});

test('news of a lost city is never pushed aside by a receipt', () => {
  const msg = (text, rank, at = 0) => ({ text, rank, at });
  const lost = msg('Bots captured Haven', 2);
  const queued = msg('Haven: queued Scout', 0);
  assert.deepEqual(pushMessage({ item: queued, shown: lost, shownFor: 2000 }), { show: false, queue: [queued] });
  // Important news takes the screen; what was there comes back only unread.
  assert.deepEqual(pushMessage({ item: lost, shown: queued, shownFor: 2000 }), { show: true, queue: [] });
  assert.deepEqual(pushMessage({ item: lost, shown: queued, shownFor: 200 }), { show: true, queue: [queued] });
  // A full queue drops the least important first.
  let queue = [lost, msg('a', 1), msg('b', 0), msg('c', 1)];
  ({ queue } = pushMessage({ item: msg('d', 1), shown: msg('e', 1), shownFor: 5000, queue }));
  assert.deepEqual(queue.map(m => m.text), ['Bots captured Haven', 'a', 'c']);
  // The screen is free: the most important first, and nothing stale.
  const next = nextMessage([msg('a', 1), queued, lost], 6000);
  assert.equal(next.item, lost);
  assert.deepEqual(next.queue.map(m => m.text), ['a']);
  assert.equal(nextMessage([msg('a', 1)], 20000).item, null);
});

// ---- Where a card goes ------------------------------------------------------

const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const DESK = { boxW: 1366, boxH: 820, blocked: [{ x: 0, y: 0, w: 474, h: 54 }, { x: 1090, y: 0, w: 276, h: 88 }, { x: 1090, y: 686, w: 250, h: 134 }] };
const PHONE = { boxW: 390, boxH: 844, margin: 9, order: ['below', 'above'], blocked: [{ x: 0, y: 0, w: 270, h: 50 }, { x: 306, y: 0, w: 84, h: 84 }, { x: 192, y: 746, w: 196, h: 98 }] };
const LANDSCAPE = { boxW: 844, boxH: 390, margin: 9, order: ['right', 'left', 'below', 'above'], blocked: [{ x: 0, y: 0, w: 270, h: 50 }, { x: 760, y: 0, w: 84, h: 84 }, { x: 646, y: 292, w: 196, h: 98 }] };
const unitAt = (x, y, r) => ({
  foot: { x, y },
  body: { x: x - r * 0.8, y: y - r * 1.3, w: r * 1.6, h: r * 1.85 },
  keep: [[1.73, 0], [0.87, 1.05], [-0.87, 1.05], [-1.73, 0], [-0.87, -1.05], [0.87, -1.05]].map(([dx, dy]) => ({ x: x + dx * r - r * 0.45, y: y + dy * r - r * 0.3, w: r * 0.9, h: r * 0.6 })),
});

test('a card never covers its unit, a control or the turn button, wherever the unit is', () => {
  let clean = 0;
  let all = 0;
  for (const [board, size, r] of [[DESK, { w: 366, h: 252, rise: 54 }, 56], [DESK, { w: 396, h: 404, rise: 8 }, 56], [PHONE, { w: 372, h: 172, rise: 50 }, 27], [LANDSCAPE, { w: 372, h: 172, rise: 50 }, 27]]) {
    for (let x = 60; x <= board.boxW - 60; x += 41) {
      for (let y = 110; y <= board.boxH - 120; y += 37) {
        const unit = unitAt(x, y, r);
        const spot = placeSheet({ ...board, ...size, ...unit });
        const card = { x: spot.x, y: spot.y, w: size.w, h: size.h };
        assert.ok(spot.x >= 0 && spot.y >= 0 && spot.x + size.w <= board.boxW && spot.y + size.h <= board.boxH, JSON.stringify([x, y, spot]));
        all += 1;
        if (spot.side === 'corner') continue;
        assert.ok(!hits(card, unit.body), `over its unit at ${x},${y}`);
        for (const box of board.blocked) assert.ok(!hits(card, box), `over a control at ${x},${y}`);
        if (!spot.fallback) {
          clean += 1;
          for (const box of unit.keep) assert.ok(!hits(card, box), `over a neighbour at ${x},${y}`);
          assert.ok(spot.point.side && spot.point.at > 0 && spot.point.at < 1);
        }
      }
    }
  }
  assert.ok(clean / all > 0.4, `${clean} clean places of ${all}`);
});

test('a card stays by its unit even in a crowd: it would rather hide somebody than drift away', () => {
  // People on every other hex around: no place near it is clear of them.
  const crowd = [];
  for (let x = 20; x < 1366; x += 90) for (let y = 60; y < 560; y += 80) crowd.push({ x, y, w: 40, h: 50 });
  for (const [x, y] of [[470, 160], [683, 300], [300, 420], [900, 250]]) {
    const unit = unitAt(x, y, 34);
    const spot = placeSheet({ ...DESK, w: 366, h: 252, rise: 54, ...unit, mind: crowd });
    const flat = spot.side === 'below' || spot.side === 'above';
    const [at, from, span] = flat ? [x, spot.x, 366] : [y, spot.y, 252];
    assert.ok(at > from - 20 && at < from + span + 20, `the card at ${spot.x},${spot.y} (${spot.side}) is out of reach of ${x},${y}`);
  }
});

test('a card goes over the sea rather than over where its unit can walk', () => {
  const unit = unitAt(683, 330, 40);
  const side = way => [1, 2, 3].flatMap(n => [-60, 0, 60].map(dy => ({ x: 683 + way * n * 90 - 16, y: 330 + dy, w: 32, h: 24 })));
  const at = way => placeSheet({ ...DESK, w: 366, h: 252, rise: 54, ...unit, ways: side(way) }).side;
  assert.equal(at(1), 'left');
  assert.equal(at(-1), 'right');
  // It does not jump to the other side of the same unit for a hex or two.
  assert.equal(placeSheet({ ...DESK, w: 366, h: 252, rise: 54, ...unit, ways: side(-1), last: 'left' }).side, 'left');
});

test('a card too tall for either side still leaves the controls alone', () => {
  const spot = placeSheet({ ...PHONE, w: 372, h: 633, ...unitAt(195, 400, 27) });
  assert.equal(spot.side, 'corner');
  for (const box of PHONE.blocked) assert.ok(!hits({ x: spot.x, y: spot.y, w: 372, h: 633 }, box), JSON.stringify([spot, box]));
});

test('the board slides just enough for the card to fit, and not at all when it fits', () => {
  assert.equal(roomFor({ ...DESK, w: 366, h: 252, rise: 54, ...unitAt(683, 410, 56) }), null);
  assert.equal(roomFor({ ...PHONE, w: 372, h: 172, rise: 50, ...unitAt(195, 400, 27) }), null);
  for (const [board, size, at] of [[PHONE, { w: 372, h: 330, rise: 0 }, [195, 420, 27]], [LANDSCAPE, { w: 372, h: 172, rise: 50 }, [422, 195, 27]]]) {
    const args = { ...board, ...size, ...unitAt(...at) };
    const by = roomFor(args);
    assert.ok(by, JSON.stringify(at));
    const moved = { ...args, ...unitAt(at[0] + by.dx, at[1] + by.dy, at[2]) };
    assert.ok(!placeSheet(moved).fallback);
  }
});

test('on a phone the card lies at the foot of the board, and the board slides under it', () => {
  const card = { ...PHONE, w: 372, h: 172, rise: 50, dock: true };
  const high = placeSheet({ ...card, ...unitAt(195, 260, 27) });
  assert.equal(high.side, 'dock');
  assert.ok(!high.fallback && high.point.side === null);
  for (const box of PHONE.blocked) assert.ok(!hits({ x: high.x, y: high.y, w: 372, h: 172 }, box));
  // Where it would hide its own, it asks for room, and with room it lies there again.
  const at = [195, high.y + 60, 27];
  const low = { ...card, ...unitAt(...at) };
  assert.ok(placeSheet(low).fallback);
  assert.notEqual(placeSheet(low).side, 'dock');
  const by = roomFor(low);
  assert.ok(by && by.dy < 0);
  const after = placeSheet({ ...low, ...unitAt(at[0] + by.dx, at[1] + by.dy, at[2]) });
  assert.deepEqual([after.side, after.fallback], ['dock', undefined]);
  // Once there it stays while somebody drags the board about.
  assert.equal(placeSheet({ ...low, last: 'dock' }).side, 'dock');
  // The goal of a long trip does not stop it.
  assert.ok(roomFor({ ...low, keep: [...low.keep, { x: 190, y: 2400, w: 112, h: 80 }] }));
  // Too tall to lie there: beside its own, as ever.
  assert.notEqual(placeSheet({ ...card, h: 520, ...unitAt(195, 260, 27) }).side, 'dock');
});

test('a card stays on its side while it can, so it does not jump as the board moves', () => {
  const args = { ...DESK, w: 366, h: 252, rise: 54, ...unitAt(683, 410, 56) };
  assert.equal(placeSheet(args).side, 'left');
  assert.equal(placeSheet({ ...args, last: 'right' }).side, 'right');
});

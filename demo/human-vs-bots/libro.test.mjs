// The book of a match (libro.js): written while it is played, played again to
// the same board and the same seal, and never a way to break the game.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createAIOpponentController } from './ai-opponent.js';
import { endByHand, giveOrder, heuristicAnswer, play, requestFor, round } from './ciclo.js';
import { layPhoto, photoOf } from './foto.js';
import { actionFor, bookText, openBook, playBook, readBook, sealNow, wordFor } from './libro.js';
import { stateHash } from './proof.js';
import { createSeededRng } from './rng.js';
import { boardProblems, createMatch, playPerson, playRound } from './turn.js';

const SIZES = ['small', 'standard', 'large'];
const RIVALS = ['balanced', 'aggressive', 'defensive', 'swarm'];

// A match played to its end, or for `turns`, with its book.
function record(seed, { size = 'small', turns = Infinity, ...choices } = {}) {
  const match = createMatch(seed, size, { handicap: null, ...choices });
  let now = 1.8e9;
  const book = openBook(match, { clock: () => (now += 61) });
  for (let t = 0; t < turns && !match.over; t++) playRound(match);
  return { match, book };
}

const copy = file => JSON.parse(JSON.stringify(file));
const fileOf = (book, more) => readBook(bookText(book, more)).file;

test('every order goes to a word and back', () => {
  const orders = [
    { type: 'move', unitId: 12, q: 3, r: 4 },
    { type: 'move', unitId: 7, q: -2, r: 11 },
    { type: 'attack', unitId: 12, targetId: 33 },
    { type: 'conquer', unitId: 1, q: 0, r: 0 },
    { type: 'found_city', unitId: 3 },
    { type: 'wait', unitId: 3 },
    { type: 'improve', unitId: 9, improvement: 'farm' },
    { type: 'produce', cityId: 5, itemId: 'robot_mk2' },
    { type: 'unqueue', cityId: 5, index: 0 },
    { type: 'research', techId: 'seed_saving' },
  ];
  const words = orders.map(wordFor);
  assert.deepEqual(words, ['m12:3,4', 'm7:-2,11', 'a12:33', 'c1:0,0', 'f3', 'w3', 'i9:farm', 'p5:robot_mk2', 'u5:0', 'r:seed_saving']);
  assert.deepEqual(words.map(actionFor), orders);
  for (const bad of ['', 'm', 'm12', 'm12:3', 'm12:3,4,5', 'm12:3,x', 'm12:1.5,2', 'f', 'f3:1', 'r3:seed_saving', 'p5', 'z1', 'M1:2,3', 'm12:3,4 ', '__proto__']) {
    assert.equal(actionFor(bad), null, bad);
  }
});

// Forty of them, whole, with: node scripts/rejugar.mjs --rehearse 40
test('matches of every size, rival and difficulty played again give the same board, the same result and the same seal', () => {
  for (let i = 0; i < 12; i++) {
    const { match, book } = record(300 + i, { size: SIZES[i % 5 === 4 ? 1 + (i % 2) : 0], rival: RIVALS[i % 4], difficulty: ['easy', 'normal', 'hard'][i % 3], turns: i % 4 === 0 ? Infinity : 16 });
    const file = fileOf(book);
    // As the page does it, and with the machine thinking it all over.
    const again = playBook(file, { strict: i % 2 === 0 });
    assert.equal(again.trouble, null, `seed ${300 + i} at turn ${again.turn}`);
    assert.equal(stateHash(again.match.state), stateHash(match.state));
    assert.equal(sealNow(again.book), sealNow(book));
    assert.deepEqual([again.match.winner, again.match.reason, again.match.winnerTurn], [match.winner, match.reason, match.winnerTurn]);
    assert.equal(bookText(again.book), bookText(book));
  }
});

test('one changed order gives another seal, and a file that says otherwise is found out', () => {
  const { book } = record(77, { turns: 12 });
  const file = fileOf(book);
  // The first step of the person after a few turns that could have been another one.
  const steps = file.turns.flatMap((line, i) => (i > 2 ? [...line.matchAll(/(?<=^|\s)m\d+:-?\d+,-?\d+/g)].map(([move]) => ({ at: i, move })) : []));
  const orders = line => line.split(';')[0].split(' ').filter(word => word[0] !== '>');
  let other = null;
  let at = 0;
  for (const [step, [dq, dr]] of steps.flatMap(one => [[1, 0], [0, 1], [-1, 0], [0, -1], [1, -1], [-1, 1]].map(way => [one, way]))) {
    const { move } = step;
    at = step.at;
    const { unitId, q, r } = actionFor(move);
    const changed = copy(file);
    changed.turns[at] = changed.turns[at].replace(move, wordFor({ type: 'move', unitId, q: q + dq, r: r + dr }));
    assert.equal(playBook(changed).trouble, 'touched', 'the marks and the seal are the ones of the real match');
    // The same changed order, played for real, is a match of its own.
    const match = createMatch(77, 'small', { handicap: null });
    let i = 0;
    const own = openBook(match, { clock: () => parseInt(file.turns[i].split(';')[2], 36) });
    let fits = true;
    for (; i <= at && fits; i++) {
      for (const word of orders(changed.turns[i])) {
        if (word === '.') play(match, round(match));
        else if (!giveOrder(match, actionFor(word)).ok) { fits = false; break; }
      }
    }
    if (fits) { other = own; break; }
  }
  assert.ok(other, 'some other step was legal');
  assert.notEqual(sealNow(other), book.seals[at + 1]);
  assert.equal(other.seals[at], book.seals[at]);
});

test('what the built-in AI decided cannot be changed either', () => {
  const { book } = record(77, { turns: 8 });
  const file = fileOf(book);
  // Its last machine stays home that night, and everything after is made to fit.
  const match = createMatch(77, 'small', { handicap: null });
  let i = 0;
  const own = openBook(match, { clock: () => parseInt(file.turns[i].split(';')[2], 36) });
  for (; i < 8; i++) {
    playPerson(match);
    play(match, round(match), ask => (i === 4 && ask.kind === 'unit' ? { type: 'wait', unitId: ask.id } : heuristicAnswer(match, ask)));
  }
  const lie = fileOf(own);
  assert.equal(playBook(lie).trouble, null, 'every order in it can be done');
  const checked = playBook(lie, { strict: true });
  assert.deepEqual([checked.trouble, checked.turn], ['touched', 5]);
});

test('a match cut anywhere goes on to the same end', () => {
  const whole = record(92, { turns: 14 });
  // In the middle of the person's turn: half of its orders given.
  const half = record(92, { turns: 9 });
  playPerson(half.match);
  const all = [...half.book.now];
  assert.ok(all.length > 3);
  const cut = copy(fileOf(half.book));
  cut.now = all.slice(0, 2).join(' ');
  const match = createMatch(92, 'small', { handicap: null });
  let now = 1.8e9;
  const part = openBook(match, { clock: () => (now += 61) });
  for (let t = 0; t < 9; t++) playRound(match);
  for (const word of all.slice(0, 2)) assert.ok(giveOrder(match, actionFor(word)).ok);
  const back = playBook(fileOf(part));
  assert.equal(back.trouble, null);
  assert.equal(stateHash(back.match.state), stateHash(match.state));
  assert.deepEqual(back.book.now, all.slice(0, 2));
  // The machine's turn had begun when the page was closed: it is played again.
  const closing = record(92, { turns: 9 });
  playPerson(closing.match);
  const moves = round(closing.match);
  let step = moves.next();
  for (let i = 0; i < 12; i++) step = moves.next(step.value.ask ? heuristicAnswer(closing.match, step.value.ask) : undefined);
  assert.ok(closing.book.now.some(word => word[0] === '>'));
  const file = fileOf(closing.book);
  assert.equal(file.now.at(-1), '.');
  const next = playBook(file);
  assert.equal(next.trouble, null);
  assert.equal(next.match.state.turn, 11);
  assert.equal(playBook(fileOf(next.book), { strict: true }).trouble, null, 'and it decided the same');
  assert.deepEqual(boardProblems(next.match.state), []);
  assert.equal(next.book.turns[9].split(';')[1], whole.book.turns[9].split(';')[1]);
});

test('with the photo of a turn a match opens without playing the ones before, and goes on the same', () => {
  for (const [seed, choices] of [[91, {}], [5, { mode: 'world' }], [17, { rival: 'swarm', size: 'standard' }]]) {
    const { match, book } = record(seed, { turns: 24, ...choices });
    // It goes to the browser and back as text.
    const photo = JSON.parse(JSON.stringify({ seal: book.seals.at(-1), board: photoOf(match.state) }));
    playPerson(match);
    const file = fileOf(book);
    let heard = 0;
    const quick = playBook(file, { photo, tell: news => { heard += news === 'turn'; } });
    const slow = playBook(file);
    assert.equal(quick.trouble, null);
    assert.equal(heard, 0, 'no turn was played');
    assert.equal(stateHash(quick.match.state), stateHash(slow.match.state));
    assert.deepEqual(boardProblems(quick.match.state), []);
    assert.equal(sealNow(quick.book), sealNow(slow.book));
    for (const side of ['human', 'bot']) assert.deepEqual([...quick.match.state.fog[side].visible].sort(), [...slow.match.state.fog[side].visible].sort());
    // Twelve turns more are the same twelve, and the whole of it adds up.
    for (const { match: one } of [quick, slow]) {
      one.hand = createSeededRng('after');
      one.book.clock = () => 1.9e9;
      play(one, round(one));
      for (let t = 0; t < 12 && !one.over; t++) playRound(one);
    }
    assert.equal(bookText(quick.book), bookText(slow.book));
    assert.equal(playBook(fileOf(quick.book), { strict: true }).trouble, null);
  }
});

test('a photo of something else is not believed: the orders are played', () => {
  const { match, book } = record(91, { turns: 9 });
  const file = fileOf(book);
  const good = JSON.parse(JSON.stringify({ seal: book.seals.at(-1), board: photoOf(match.state) }));
  const heardWith = photo => {
    let turns = 0;
    const out = playBook(file, { photo, tell: news => { turns += news === 'turn'; } });
    assert.equal(out.trouble, null);
    assert.equal(stateHash(out.match.state), stateHash(match.state));
    return turns;
  };
  assert.equal(heardWith(good), 0);
  const rich = JSON.parse(JSON.stringify(good));
  rich.board.cities[0].food += 50;
  const torn = JSON.parse(JSON.stringify(good));
  torn.board.cells.length = 40;
  for (const photo of [null, {}, { seal: good.seal }, { ...good, seal: book.seals[3] }, rich, torn, { seal: good.seal, board: { cells: 7 } }]) assert.equal(heardWith(photo), 9);
  // Whoever checks a match never looks at photos.
  let turns = 0;
  playBook(file, { photo: good, strict: true, tell: news => { turns += news === 'turn'; } });
  assert.equal(turns, 9);
  // Laying it twice, or over a match that went on, is the same board.
  playRound(match);
  layPhoto(match, good.board);
  layPhoto(match, good.board);
  assert.equal(stateHash(match.state), book.turns[8].split(';')[1]);
});

test('a match ended by hand says so, with the side ahead and no winner', () => {
  const { match, book } = record(12, { turns: 6 });
  endByHand(match);
  const file = fileOf(book);
  assert.deepEqual(Object.keys(file.end), ['winner', 'reason', 'turn', 'ahead']);
  assert.equal(file.end.reason, 'ended');
  assert.equal(file.turns.at(-1).split(';')[0], 'x');
  const again = playBook(file);
  assert.equal(again.trouble, null);
  assert.equal(again.match.reason, 'ended');
  file.end.ahead = file.end.ahead === 'bot' ? 'human' : 'bot';
  assert.equal(playBook(file).trouble, 'touched');
});

test('a world has nobody to beat and nothing to win, and its book plays again', () => {
  const { match, book } = record(5, { mode: 'world', turns: 30 });
  assert.equal(match.over, false);
  assert.equal(match.state.bots.length, 0);
  assert.equal(match.state.cities.every(city => city.owner === 'human'), true);
  assert.deepEqual(boardProblems(match.state), []);
  const again = playBook(fileOf(book));
  assert.equal(again.trouble, null);
  assert.equal(sealNow(again.book), sealNow(book));
});

// ---- A language model plays --------------------------------------------------

async function modelRound(match, controller, moves, step, limit = Infinity) {
  let asked = 0;
  while (!step.done) {
    let answer;
    if (step.value.ask) {
      if (asked >= limit) return { moves, step };
      asked += 1;
      answer = (await controller.decide(requestFor(match, step.value.ask))).action;
    }
    step = moves.next(answer);
  }
  return null;
}

test('what a language model decided is written down, and it is not asked again', async () => {
  const luck = createSeededRng('model');
  let calls = 0;
  const provider = { id: 'proxy', decideTurn: async ({ legalActions }) => { calls += 1; return luck() < 0.1 ? 'nonsense' : legalActions[Math.floor(luck() * legalActions.length)]; } };
  const match = createMatch(65, 'small', { handicap: null, asked: { provider: 'proxy', model: 'some-model' } });
  const own = createSeededRng('stand-in');
  const controller = createAIOpponentController({ provider, fallbackDecider: ({ unit, subject, legalActions, gameState }) => heuristicAnswer(match, { side: 'bot', ...subject, unit, legal: legalActions, view: gameState }, own) });
  const book = openBook(match, { clock: () => 1.8e9 });
  for (let t = 0; t < 14; t++) {
    playPerson(match);
    const moves = round(match);
    await modelRound(match, controller, moves, moves.next());
  }
  const before = calls;
  assert.ok(before > 30, `${before} calls`);
  assert.ok(book.turns.every(line => />/.test(line)));
  const again = playBook(fileOf(book));
  assert.equal(again.trouble, null, `turn ${again.turn}`);
  assert.equal(calls, before);
  assert.equal(sealNow(again.book), sealNow(book));

  // Closed while the model was playing: what it had said stands, and only the
  // rest of its turn is asked for.
  playPerson(match);
  const moves = round(match);
  const cut = await modelRound(match, controller, moves, moves.next(), 3);
  assert.ok(cut);
  const file = fileOf(book);
  assert.equal(file.now.split(' ').filter(word => word[0] === '>').length, 3);
  const back = playBook(file);
  assert.equal(back.trouble, null);
  assert.ok(back.waiting?.step.value.ask);
  assert.deepEqual(back.book.now, book.now);
  await modelRound(back.match, controller, back.waiting.moves, back.waiting.step);
  assert.equal(back.match.state.turn, 16);
  assert.deepEqual(boardProblems(back.match.state), []);
  assert.equal(playBook(fileOf(back.book)).trouble, null);
});

// ---- Files nobody should trust --------------------------------------------------

test('a broken file, one from other rules and one somebody touched are told apart, and none throws', () => {
  const { book } = record(33, { turns: 8 });
  const text = bookText(book, { savedAt: '2026-12-27T00:00:00.000Z', page: { trips: [] } });
  assert.equal(readBook(text).trouble, undefined);
  for (const bad of ['', '{', 'null', '[]', '42', '"x"', '{}', text.slice(0, 300), text.replace('human-vs-bots', 'chess'), undefined, null, 7]) {
    assert.equal(readBook(bad).trouble, 'broken', String(bad).slice(0, 40));
  }
  const edit = fn => { const file = JSON.parse(text); fn(file); return JSON.stringify(file); };
  assert.equal(readBook(edit(f => { f.start.rules = '0.10'; })).trouble, 'rules');
  assert.equal(readBook(edit(f => { f.book = 9; })).trouble, 'rules');
  for (const [name, fn] of Object.entries({
    turns: f => { f.turns = 'x'; },
    line: f => { f.turns[0] = null; },
    now: f => { delete f.now; },
    head: f => { f.head = null; },
  })) assert.equal(readBook(edit(fn)).trouble, 'broken', name);
  for (const [name, fn] of Object.entries({
    seed: f => { f.start.seed = 'red'; },
    size: f => { f.start.size = 'constructor'; },
    rival: f => { f.start.rival = '__proto__'; },
    handicap: f => { f.start.handicap = 0; },
    turn: f => { f.head.turn = 60; },
    order: f => { f.turns[3] = f.turns[2]; },
    page: f => { f.page.trips.push(1); },
  })) assert.equal(readBook(edit(fn)).trouble, 'touched', name);
});

test('a touched file whose sum was fixed too is still found out when it is played', () => {
  const { book } = record(33, { turns: 8 });
  const clean = fileOf(book);
  assert.equal(playBook(clean).trouble, null);
  for (const [name, fn] of Object.entries({
    seed: f => { f.start.seed += 1; },
    easier: f => { f.start.handicap = 0.5; },
    extra: f => { f.start.gold = 1; },
    nonsense: f => { f.turns[2] = 'hello;x;y'; },
    noMark: f => { f.turns[2] = '.'; },
    order: f => { f.turns[3] = `f99 ${f.turns[3]}`; },
    itemOfTheOther: f => { f.turns[0] = `p2:robot ${f.turns[0]}`; },
    unitOfTheOther: f => { f.turns[0] = `w8 ${f.turns[0]}`; },
    twice: f => { f.turns.splice(3, 0, f.turns[3]); },
    missing: f => { f.turns.splice(3, 1); },
    mark: f => { f.turns[5] = f.turns[5].replace(/;(.{8});/, ';00000000;'); },
    said: f => { f.turns[4] = f.turns[4].replace(';', ' >w8;'); },
    unsaid: f => { f.turns[4] = f.turns[4].replace(/ >[^ ;]*;/, ';'); },
    dice: f => { f.turns[4] = f.turns[4].replace(/;[^;]*$/, ';1'); },
    now: f => { f.now = 'm1:999,999'; },
    huge: f => { f.now = 'p1:warrior '.repeat(4000).trim(); },
    seal: f => { f.seal = '0'.repeat(64); },
    end: f => { f.end = { winner: 'human', reason: 'conquest', turn: 9 }; },
  })) {
    const file = copy(clean);
    fn(file);
    const { trouble } = playBook(file);
    assert.equal(trouble, 'touched', name);
  }
});

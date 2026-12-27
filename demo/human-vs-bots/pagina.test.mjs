// The page of the game (game.js) with nothing to draw on: a match keeps itself,
// is taken up again where it was, trips and all, and no file breaks it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { fakePage } from './fake-page.mjs';

// Two calls a decision to a model that is not there: the page thinks it is.
let calls = 0;
globalThis.HumanVsBotsMcp = { callTool: async (_, { legalActions }) => legalActions[(calls += 1) % legalActions.length] };
const { kept, node } = fakePage({ search: 'motion=off&view=2d&seed=42&size=small', values: { seedInput: '42' } });
const { endPlayerTurn, playAction, resetArena, routeTo, sendUnit, startGame, state, stopMatch } = await import('./game.js');
const { BOOK_KEY, PHOTO_KEY, bookTrouble, exportMatch, importMatch, playBook, readBook, resumeMatch, savedMatch } = await import('./libro.js');
const { canonicalJson, fnv1a } = await import('./proof.js');
const { boardProblems, playPerson } = await import('./turn.js');
const page = globalThis.HumanVsBotsDebug;

const settled = () => new Promise(resolve => setTimeout(resolve, 5));

async function turns(n) {
  for (let i = 0; i < n && state.inMatch; i++) {
    playPerson(page.getMatch());
    await endPlayerTurn();
  }
  await settled();
}

// The page is closed and opened again: the board is another one until Continue.
function reload() {
  state.inMatch = false;
  resetArena({ quiet: true });
  assert.equal(state.turn, 0);
}

const where = () => ({ turn: state.turn, phase: state.phase, hash: page.stateHash(), seal: page.getBook().seal, trips: page.getOrders().map(({ unitId, kind, goal, left }) => ({ unitId, kind, goal, left })) });

test('a match keeps itself: Continue finds the same board, the same seal and the people on their way', async () => {
  await startGame();
  await settled();
  assert.deepEqual([savedMatch().turn, savedMatch().city, savedMatch().mode], [1, 'Haven', 'match']);
  await turns(4);
  // Somebody far away from home, and half of the orders of the day given.
  const walker = state.humans.find(unit => unit.alive && !unit.acted && !['settler', 'worker'].includes(unit.unitType));
  const far = state.mapCells
    .filter(cell => cell.terrain !== 'water' && state.fog.human.seen.has(`${cell.q},${cell.r}`))
    .map(cell => ({ cell, turns: routeTo(walker, cell)?.turns || 0 }))
    .sort((a, b) => b.turns - a.turns)[0];
  assert.ok(far.turns > 1, `${far.turns} turns away`);
  assert.equal(sendUnit(walker, { q: far.cell.q, r: far.cell.r }).ok, true);
  const other = state.humans.find(unit => unit.alive && !unit.acted && unit.id !== walker.id);
  if (other) playAction({ type: 'wait', unitId: other.id });
  await settled();
  const before = where();
  assert.equal(before.trips.length, 1);
  assert.equal(state.proofs.length, 4);
  reload();
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  assert.deepEqual(where(), before);
  assert.equal(state.proofs.length, 4);
  assert.ok(page.getChronicle().length > 10, 'the event log has its last turns');
  // Without the photo of the turn it plays the orders, and it is the same.
  assert.ok(kept[PHOTO_KEY]);
  const { mark } = page.getMatch().book;
  for (const photo of [undefined, '{"seal":', JSON.stringify({ seal: page.getMatch().book.seals.at(-1), board: {} })]) {
    reload();
    if (photo) kept[PHOTO_KEY] = photo;
    else delete kept[PHOTO_KEY];
    assert.equal(resumeMatch(), true, bookTrouble());
    await settled();
    assert.deepEqual(where(), before);
    assert.equal(state.proofs.length, 4);
    assert.deepEqual([state.proofs[3].stateHash, page.getMatch().book.mark], [mark, mark]);
    assert.ok(page.getChronicle().length > 10);
  }
  await turns(1);
  assert.equal(state.turn, before.turn + 1);
  assert.deepEqual(boardProblems(state), []);
});

test('closed while the rival played, it opens at the start of the next turn', async () => {
  playPerson(page.getMatch());
  const { turn } = state;
  const night = endPlayerTurn();
  await Promise.resolve();
  const cut = kept[BOOK_KEY];
  assert.equal(readBook(cut).file.now.at(-1), '.');
  await night;
  await settled();
  const after = where();
  reload();
  kept[BOOK_KEY] = cut;
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  assert.equal(state.turn, turn + 1);
  assert.equal(page.stateHash(), after.hash);
  assert.equal(state.phase, 'player');
});

test('a file that is no good is said, breaks nothing, and another match starts', async () => {
  const good = kept[BOOK_KEY];
  const fix = file => { const { sum, ...rest } = file; return JSON.stringify({ ...rest, sum: fnv1a(canonicalJson(rest)) }); };
  const lie = JSON.parse(good);
  lie.turns[1] = lie.turns[1].replace(/;.{8};/, ';deadbeef;');
  for (const [text, why] of [['{"a":', 'broken'], [good.slice(0, 500), 'broken'], [good.replace('"0.12"', '"0.11"'), 'rules'], [good.replace('"turn":', '"turn":1'), 'touched'], [fix(lie), 'touched']]) {
    reload();
    kept[BOOK_KEY] = text;
    assert.equal(resumeMatch(), false);
    assert.equal(bookTrouble(), why);
    assert.equal(state.inMatch, false);
    assert.ok(state.mapCells.length && state.humans.length, 'there is an island to start on');
  }
  // Notes of the page that make no sense are left out; the match is the match.
  const odd = JSON.parse(good);
  odd.page = { trips: [null, 7, { id: 'x' }, { id: 1, kind: 'go', goal: ['a'] }], met: 3, rests: [[1], 'x'], budget: 'much', endpoint: {} };
  kept[BOOK_KEY] = fix(odd);
  assert.equal(resumeMatch(), true, bookTrouble());
  assert.deepEqual(page.getOrders(), []);
  reload();
  kept[BOOK_KEY] = '{"a":';
  await startGame();
  await settled();
  assert.equal(bookTrouble(), null);
  assert.equal(savedMatch().turn, 1);
});

test('what is exported has nothing of the page, plays again, and can be imported', async () => {
  await turns(3);
  const text = exportMatch();
  const { file } = readBook(text);
  assert.equal(file.page, undefined);
  assert.equal(playBook(file, { strict: true }).trouble, null);
  const before = where();
  reload();
  kept[BOOK_KEY] = 'something else';
  assert.deepEqual(importMatch('{}'), { ok: false, trouble: 'broken' });
  assert.equal(kept[BOOK_KEY], 'something else');
  assert.deepEqual(importMatch(text), { ok: true, trouble: null });
  assert.equal(resumeMatch(), true);
  await settled();
  assert.equal(where().seal, before.seal);
});

test('an import asks before it takes the place of another saved match', async () => {
  const other = exportMatch();
  await turns(1);
  const mine = kept[BOOK_KEY];
  const { turn } = state;
  reload();
  const asked = importMatch(other);
  assert.deepEqual([asked.ok, asked.trouble, asked.saved.turn], [false, 'saved', turn]);
  assert.equal(kept[BOOK_KEY], mine, 'nothing was touched');
  // A file that is no good is said at once, and the very same match needs no asking.
  assert.equal(importMatch('{}').trouble, 'broken');
  assert.deepEqual(importMatch(mine), { ok: true, trouble: null });
  // The sheet: chosen once it asks, and Import again goes on with that file.
  node('btnMatchImport');
  const { initPause } = await import('./pausa.js');
  assert.equal(typeof initPause, 'function');
  node('matchFile').files = [{ text: async () => other }];
  node('matchFile').dispatchEvent({ type: 'change' });
  await settled();
  assert.match(node('roomSays').textContent, new RegExp(`turn ${turn}`));
  assert.equal(state.inMatch, false);
  node('btnMatchImport').click();
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.equal(state.inMatch, true, node('roomSays').textContent);
  assert.equal(state.turn, turn - 1);
});

test('a match that is over is not there to go on with, and can still be exported', async () => {
  assert.equal(stopMatch(), true);
  await settled();
  assert.equal(state.victory.reason, 'ended');
  assert.equal(savedMatch(), null);
  assert.equal(kept[PHOTO_KEY], undefined);
  assert.equal(resumeMatch(), false);
  const text = exportMatch();
  assert.equal(readBook(text).file.end.reason, 'ended');
  assert.deepEqual(importMatch(text), { ok: false, trouble: 'over' });
});

test('World: no rival and no end, and it is taken up again as a world', async () => {
  await startGame({ mode: 'world', person: 'ines' });
  assert.equal(state.humans.find(unit => unit.unitType === 'settler').person, 'ines', 'the first pioneer is the player');
  await turns(6);
  assert.equal(state.bots.length, 0);
  assert.equal(state.turnLimit, null);
  const before = where();
  reload();
  assert.deepEqual([savedMatch().mode, savedMatch().person, savedMatch().rival], ['world', 'ines', 'none']);
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  assert.deepEqual(where(), before);
  assert.equal(state.person, 'ines');
  stopMatch();
});

test('a new match asks before it takes the place of the saved one, and a double click is one press', async () => {
  await startGame();
  await turns(2);
  reload();
  state.setupOpen = true;
  const press = async (id, after = 0) => {
    if (after) await new Promise(resolve => setTimeout(resolve, after));
    node(id).click();
    await settled();
    return [state.inMatch, savedMatch().turn];
  };
  assert.deepEqual(await press('btnStart'), [false, 3]);
  assert.deepEqual(await press('btnStart'), [false, 3]);
  // The other button has not been asked yet.
  assert.deepEqual(await press('btnWorld', 450), [false, 3]);
  assert.match(node('worldName').textContent, /Sure/);
  assert.match(node('worldLine').textContent, /turn 3/);
  assert.deepEqual(await press('btnWorld', 450), [true, 1]);
  assert.equal(state.mode, 'world');
  // Nothing is lost by leaving a match on its first turn.
  reload();
  assert.deepEqual(await press('btnStart'), [true, 1]);
  assert.equal(state.mode, 'match');
  state.inMatch = false;
});

test('a language model is not asked again for what it said', async () => {
  state.mode = 'match';
  node('aiProviderSelect').value = 'mcp';
  node('aiModelInput').value = 'decideTurn';
  await startGame({ mode: 'match' });
  await turns(3);
  assert.ok(calls > 5, `${calls} calls`);
  const before = where();
  const asked = calls;
  const spent = { ...state.aiStats.bot };
  assert.ok(spent.calls > 5);
  reload();
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  assert.deepEqual(where(), before);
  assert.equal(calls, asked);
  assert.equal(state.aiOpponent.provider, 'mcp');
  assert.deepEqual(state.aiStats.bot, spent);
  // And it goes on asking from there.
  await turns(1);
  assert.ok(calls > asked);
});

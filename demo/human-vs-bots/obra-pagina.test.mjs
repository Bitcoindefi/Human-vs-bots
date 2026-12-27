// The page of the game with nothing to draw on (fake-page.mjs): a Worker sent along a
// drawn line goes on by itself, the page finds it again after it was closed, the
// names and signs of the player stay, and what was said changes language.
import assert from 'node:assert/strict';
import test from 'node:test';

import { fakePage } from './fake-page.mjs';

fakePage({ search: 'motion=off&view=2d&seed=7&size=small', values: { seedInput: '7' } });
const { drawnOn, endPlayerTurn, haltUnit, isUnderWay, lineLeft, orderOf, playAction, resetArena, sendWork, startGame, state, workPlan } = await import('./game.js');
const { chronicle } = await import('./ui.js');
const { refreshFog, spawnUnit } = await import('./ciclo.js');
const { key, neighbors } = await import('./hex.js');
const { bookTrouble, resumeMatch } = await import('./libro.js');
const { drawTo } = await import('./obra.js');
const { setLanguage } = await import('./textos.js');
const page = globalThis.HumanVsBotsDebug;

const settled = () => new Promise(resolve => setTimeout(resolve, 5));
const land = cell => cell && cell.terrain !== 'water';

// Drawn by hand from the city, over land the player knows.
function line(length) {
  const [home] = state.cities;
  let out = [{ q: home.q, r: home.r }];
  for (let guard = 0; guard < 40 && out.length < length; guard += 1) {
    const end = out.at(-1);
    const next = neighbors(end.q, end.r).find(({ q, r }) => land(state.mapByKey[key(q, r)]) && !out.some(hex => hex.q === q && hex.r === r) && !state.humansByPos[key(q, r)]);
    out = drawTo(drawnOn(), out, next);
  }
  return out;
}

const roadOn = hexes => hexes.filter(({ q, r }) => state.mapByKey[key(q, r)].road).length;

test('a drawn road is laid turn by turn, is found again after the page was closed, and is told once at its end', async () => {
  await startGame({ mode: 'world', person: 'alba' });
  await settled();
  // The capital makes a Worker sooner or later: here it is made at once, by hand, so
  // the match cannot be played again from its book, only taken up from its photo.
  const [home] = state.cities;
  const at = neighbors(home.q, home.r).find(({ q, r }) => land(state.mapByKey[key(q, r)]) && !state.humansByPos[key(q, r)]);
  const worker = spawnUnit(state, 'human', 'worker', at.q, at.r);
  refreshFog(state);
  const drawn = line(4);
  assert.equal(drawn.length, 4);
  const plan = workPlan(worker, drawn, 'road');
  assert.equal(plan.todo.length, 3);
  assert.equal(sendWork(worker, drawn, 'road').ok, true);
  assert.ok(isUnderWay(worker), 'nobody asks what it does next');
  assert.deepEqual([orderOf(worker).kind, orderOf(worker).done, orderOf(worker).total], ['work', 1, 4]);
  await endPlayerTurn();
  await endPlayerTurn();
  assert.ok(roadOn(drawn) >= 2, 'the first hex is done');
  // Closed and opened again.
  await settled();
  const before = page.getOrders().find(order => order.unitId === worker.id);
  state.inMatch = false;
  resetArena({ quiet: true });
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  const back = state.humans.find(unit => unit.id === worker.id);
  assert.deepEqual(page.getOrders().find(order => order.unitId === worker.id)?.line, before.line);
  for (let i = 0; i < plan.turns && isUnderWay(back); i += 1) await endPlayerTurn();
  assert.equal(roadOn(drawn), 4);
  assert.equal(isUnderWay(back), false);
  assert.equal(chronicle.list().filter(entry => / finished the road/.test(entry.text)).length, 1);
});

test('what was left half way is kept, and goes on where it was', async () => {
  const worker = state.humans.find(unit => unit.unitType === 'worker');
  const drawn = line(5);
  assert.equal(sendWork(worker, drawn, 'fence').ok, true);
  assert.equal(haltUnit(worker), true);
  assert.equal(isUnderWay(worker), false);
  assert.deepEqual(lineLeft(worker), { work: 'fence', line: drawn });
  await settled();
  state.inMatch = false;
  resetArena({ quiet: true });
  assert.equal(resumeMatch(), true, bookTrouble());
  const back = state.humans.find(unit => unit.id === worker.id);
  assert.deepEqual(lineLeft(back)?.line, drawn);
  assert.equal(sendWork(back, lineLeft(back).line, 'fence').ok, true);
  assert.equal(lineLeft(back), null);
});

test('the names and the signs of the player come back with the match, and the news uses them', async () => {
  const [home] = state.cities;
  const settler = state.humans.find(unit => unit.unitType === 'settler');
  assert.ok(playAction({ type: 'rename', id: home.id, name: 'Lagunita' }).ok);
  assert.ok(playAction({ type: 'rename', id: settler.id, name: 'La Turca' }).ok);
  assert.ok(playAction({ type: 'flag', q: home.q, r: home.r, text: 'Ac\u00e1 empez\u00f3' }).ok);
  await settled();
  state.inMatch = false;
  resetArena({ quiet: true });
  assert.equal(state.signs.length, 0);
  assert.equal(resumeMatch(), true, bookTrouble());
  assert.equal(state.cities[0].name, 'Lagunita');
  assert.equal(state.humans.find(unit => unit.id === settler.id).name, 'La Turca');
  assert.deepEqual(state.signs.map(mark => mark.text), ['Ac\u00e1 empez\u00f3']);
  await endPlayerTurn();
  while (!chronicle.list().some(entry => entry.text.startsWith('Lagunita grew')) && state.turn < 30) await endPlayerTurn();
  assert.ok(state.turn < 30);
});

test('changing the language says again what the event log and the notebook had said', () => {
  const texts = () => chronicle.list().map(entry => entry.text);
  const english = texts();
  setLanguage('es');
  try {
    const spanish = texts();
    assert.ok(spanish.some(text => /^Lagunita creci/.test(text)), spanish.join(' | '));
    assert.ok(spanish.some(text => /termin\u00f3 el camino/.test(text)), 'also what was said before the page was closed');
    const same = spanish.filter((text, i) => text === english[i]);
    assert.ok(same.length < english.length * 0.1, `still in English: ${same.join(' | ')}`);
    for (const item of state.briefing) assert.ok(item.say, item.text);
  } finally {
    setLanguage('en');
  }
  assert.deepEqual(texts(), english);
});

// A world on the page itself (game.js), with nothing to draw on: the calm
// neighbour, what your people say, and the record of what got done, also after
// Continue.
import assert from 'node:assert/strict';
import test from 'node:test';

import { fakePage } from './fake-page.mjs';

fakePage({ search: 'motion=off&view=2d&seed=7&size=small', values: { seedInput: '7' } });
const { addToQueue, endPlayerTurn, idleHumanCities, resetArena, startGame, state } = await import('./game.js');
const { bookTrouble, resumeMatch, savedMatch } = await import('./libro.js');
const { crowdOf } = await import('./mundo.js');
const { worldRecord } = await import('./metas.js');
const { boardProblems, playPerson } = await import('./turn.js');
const { t } = await import('./textos.js');
const page = globalThis.HumanVsBotsDebug;

const settled = () => new Promise(resolve => setTimeout(resolve, 5));

async function turns(n) {
  for (let i = 0; i < n && state.inMatch; i++) {
    playPerson(page.getMatch());
    await endPlayerTurn();
  }
  await settled();
}

const record = () => page.getChronicle('goals').map(entry => [entry.turn, entry.text, entry.who]).sort((a, b) => a[0] - b[0]);

test('fifty turns next to a calm neighbour: it lives, nobody wins, and each thing done is in the log once', async () => {
  state.worldRival = 'calm';
  await startGame({ mode: 'world', person: 'alba' });
  await settled();
  assert.deepEqual([state.mode, state.world.rival, state.turnLimit], ['world', 'calm', null]);
  assert.ok(state.bots.length > 0);
  // Whoever stands in for the player leaves the neighbour alone too.
  page.getMatch().styles.human = 'calm';
  await turns(50);
  assert.equal(state.inMatch, true);
  assert.equal(state.turn, 51);
  assert.deepEqual(boardProblems(state), []);
  assert.ok(state.cities.some(city => city.owner === 'bot'));
  assert.ok(state.cities.some(city => city.owner === 'human' && city.capital), 'and it took nothing of ours');
  const done = worldRecord(state);
  assert.ok(done.length >= 5, done.map(entry => entry.id).join());
  assert.deepEqual(record().map(([turn]) => turn), done.map(entry => entry.turn));
  assert.ok(record().every(([, text, who]) => text.length > 10 && !/aim\.|undefined|\{/.test(text) && ['bruno', 'ines', 'tomas'].includes(who)));
});

test('taken up again, the record is whole, from the first turn', async () => {
  const before = record();
  const hash = page.stateHash();
  assert.deepEqual([savedMatch().mode, savedMatch().rival], ['world', 'calm']);
  state.inMatch = false;
  resetArena({ quiet: true });
  assert.equal(resumeMatch(), true, bookTrouble());
  await settled();
  assert.equal(page.stateHash(), hash);
  assert.deepEqual(record(), before);
});

test('with the house full, asking for one more is answered in words, and a city that has it all is not called idle', async () => {
  const [city] = state.cities.filter(c => c.owner === 'human');
  const { room } = crowdOf(state);
  const spare = state.humans.find(unit => unit.alive && unit.unitType !== 'settler');
  for (let i = 0; i < room; i++) state.humans.push({ ...spare, id: 90000 + i, q: 500 + i, r: 500 });
  assert.equal(crowdOf(state).room, 0);
  state.selectedCityId = city.id;
  const queued = city.queue.items.length;
  addToQueue('warrior');
  assert.equal(city.queue.items.length, queued);
  assert.ok([t('why.queue.no-room'), t('why.queue.island-full')].includes(page.getChronicle()[0].text), page.getChronicle()[0].text);
  city.queue.items = [];
  city.buildings = ['granary', 'walls', 'library', 'market', 'workshop', 'datahall'];
  state.beacons.human ||= { cityId: city.id, turnsLeft: 0 };
  assert.ok(!idleHumanCities().includes(city));
});

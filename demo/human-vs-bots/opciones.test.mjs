// What was picked on the cover is there the next time the page opens (game.js),
// and an address that says otherwise wins.
import assert from 'node:assert/strict';
import test from 'node:test';

import { fakePage } from './fake-page.mjs';

const KEY = 'hvb-choices-v1';
const { kept, node } = fakePage({
  search: 'motion=off&view=2d&seed=9',
  kept: { [KEY]: JSON.stringify({ watch: false, rival: 'swarm', self: 'nobody', difficulty: 'hard', size: 'large', victories: { science: false }, neighbour: 'calm' }) },
});
const { startGame, state } = await import('./game.js');

test('the rival, the difficulty, the size and the neighbour come back, and what makes no sense does not', () => {
  assert.deepEqual([state.selectedAI, state.selectedDifficulty, state.worldRival, state.mapSize], ['swarm', 'hard', 'calm', 'large']);
  assert.equal(state.selectedHumanModel, 'balanced');
  assert.equal(node('difficultySelect').value, 'hard');
});

test('they are written down as a match starts', async () => {
  node('aiSelect').value = 'defensive';
  node('mapSizeSelect').value = 'small';
  state.selectedAI = 'defensive';
  await startGame({ mode: 'match' });
  const now = JSON.parse(kept[KEY]);
  assert.deepEqual([now.rival, now.size, now.difficulty, now.neighbour], ['defensive', 'small', 'hard', 'calm']);
  assert.equal('seed' in now || 'provider' in now, false, 'neither the seed nor a model that may cost money');
  state.inMatch = false;
});

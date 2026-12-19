import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FACTIONS,
  createDiplomacy,
  createGameSetup,
  getPersonalityPlan,
  getRelation,
  normalizeGameSetup,
} from './setup-model.js';

test('normalizeGameSetup clamps map, difficulty, seed and victory settings', () => {
  const setup = normalizeGameSetup({
    mapSize: 'huge',
    difficulty: 'nightmare',
    seed: 'alpha-42',
    victories: { domination: true, territory: false, science: true },
  });

  assert.equal(setup.mapSize, 'standard');
  assert.equal(setup.difficulty, 'normal');
  assert.equal(setup.seed, 42);
  assert.deepEqual(setup.victories, { domination: true, territory: false, science: true });
  assert.deepEqual(normalizeGameSetup({}).victories, { domination: true, territory: true, science: true });
});

test('createGameSetup creates the two original factions, Humans and Bots (M10)', () => {
  const setup = createGameSetup({ mapSize: 'wide', seed: 77 });

  assert.equal(setup.map.width, 30);
  assert.equal(setup.map.height, 18);
  assert.deepEqual(setup.factions.map(faction => faction.id), ['human', 'bot']);
  assert.deepEqual(setup.factions.map(faction => faction.name), ['Humans', 'Bots']);
  assert.deepEqual(FACTIONS.map(faction => faction.owner), ['human', 'bot']);
  setup.factions[0].name = 'changed';
  assert.equal(FACTIONS[0].name, 'Humans');
});

test('createDiplomacy puts the rival sides at war and same-side pairs at peace', () => {
  const setup = createGameSetup({});

  assert.equal(getRelation(setup.diplomacy, 'human', 'bot').status, 'war');
  assert.equal(getRelation(setup.diplomacy, 'bot', 'human').provoked, false);
  const allies = createDiplomacy([{ id: 'bot', owner: 'bot' }, { id: 'bot2', owner: 'bot' }]);
  assert.equal(getRelation(allies, 'bot', 'bot2').status, 'peace');
  assert.equal(getRelation(allies, 'bot', 'bot').status, 'self');
});

test('personality plans bias AI target selection differently', () => {
  assert.deepEqual(getPersonalityPlan('aggressive').targetOrder, ['unit', 'city']);
  assert.deepEqual(getPersonalityPlan('expansive').targetOrder, ['city', 'unit']);
  assert.equal(getPersonalityPlan('scientific').risk, 'low');
});

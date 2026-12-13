import assert from 'node:assert/strict';
import test from 'node:test';

import {
  advanceResearch,
  BASE_UNLOCKS,
  chooseBotResearch,
  CIV1_TECH_DENYLIST,
  CIV1_UNIT_DENYLIST,
  createResearchState,
  ERAS,
  eraIndex,
  eraName,
  getAvailableTechs,
  selectResearch,
  sightBonus,
  TECHS,
  techsUnlocking,
  turnsToResearch,
  unlockedItemIds,
} from './tech-tree.js';
import { catalogIds, productionOptionsFor, unitDisplayName } from './empire.js';

const byId = new Map(TECHS.map(t => [t.id, t]));

test('every prerequisite exists and the tree has no cycles', () => {
  for (const t of TECHS) for (const p of t.prereqs) assert.ok(byId.has(p), `${t.id} needs unknown ${p}`);
  // Kahn's topological sort visits every tech exactly once.
  const indegree = new Map(TECHS.map(t => [t.id, t.prereqs.length]));
  const queue = TECHS.filter(t => t.prereqs.length === 0).map(t => t.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const t of TECHS) {
      if (!t.prereqs.includes(id)) continue;
      indegree.set(t.id, indegree.get(t.id) - 1);
      if (indegree.get(t.id) === 0) queue.push(t.id);
    }
  }
  assert.equal(order.length, TECHS.length);
});

test('four non-empty eras with the planned costs, and prereqs never come from a later era', () => {
  assert.deepEqual(ERAS.map(e => e.name), ['Frontier', 'Foundry', 'Circuit', 'Orbital']);
  assert.deepEqual(ERAS.map(e => e.cost), [14, 28, 45, 70]);
  for (let era = 0; era < ERAS.length; era++) {
    const techs = TECHS.filter(t => t.era === era);
    assert.ok(techs.length > 0, `era ${era} is empty`);
    for (const t of techs) assert.equal(t.cost, ERAS[era].cost);
  }
  for (const t of TECHS) for (const p of t.prereqs) assert.ok(byId.get(p).era <= t.era, `${t.id} <- ${p}`);
  for (const t of TECHS) assert.ok(t.flavor && t.flavor.length > 10, `${t.id} has a blurb`);
});

test('exactly 3 techs are available at the start', () => {
  const available = getAvailableTechs(createResearchState()).map(t => t.id).sort();
  assert.deepEqual(available, ['seed_saving', 'stoneshaping', 'tally_marks']);
});

test('deep_signal is reachable by always researching an available tech', () => {
  for (const personality of ['balanced', 'military', 'science', 'expansion']) {
    let state = createResearchState();
    for (let i = 0; i < TECHS.length && !state.researched.includes('deep_signal'); i++) {
      state = selectResearch(state, chooseBotResearch(state, personality));
      state = advanceResearch(state, 999).state;
    }
    assert.ok(state.researched.includes('deep_signal'), personality);
  }
});

test('every unlock id exists in the unit, building or project catalogs', () => {
  const catalog = catalogIds();
  for (const t of TECHS) {
    for (const [kind, ids] of Object.entries(t.unlocks)) {
      for (const id of ids) assert.ok(catalog[kind]?.has(id), `${t.id} unlocks unknown ${kind} ${id}`);
    }
  }
  for (const id of BASE_UNLOCKS.units) assert.ok(catalog.units.has(id), id);
});

test('no tech name or unit label matches the denylists', () => {
  const techDeny = new Set(CIV1_TECH_DENYLIST.map(name => name.toLowerCase()));
  for (const t of TECHS) assert.ok(!techDeny.has(t.name.toLowerCase()), t.name);
  const unitDeny = new Set(CIV1_UNIT_DENYLIST.map(name => name.toLowerCase()));
  for (const side of ['human', 'bot']) {
    for (const option of productionOptionsFor(side)) assert.ok(!unitDeny.has(option.label.toLowerCase()), option.label);
    for (const unitType of ['warrior', 'car', 'robot', 'robot_mk2', 'tank', 'sentinel', 'settler']) {
      assert.ok(!unitDeny.has(unitDisplayName(side, unitType).toLowerCase()), unitType);
    }
  }
});

test('overflow carries into the next tech, and switching keeps progress', () => {
  let state = selectResearch(createResearchState(), 'tally_marks');
  const step = advanceResearch(state, 20);
  assert.deepEqual(step.completed, ['tally_marks']);
  assert.equal(step.state.progress, 6);
  state = selectResearch(step.state, 'ledgerkeeping');
  assert.equal(state.progress, 6);
  state = selectResearch(state, 'stoneshaping');
  assert.equal(state.progress, 6);
});

test('unlocks, eras, sight and turn estimates', () => {
  assert.ok(!unlockedItemIds([]).has('car'));
  assert.ok(unlockedItemIds(['stoneshaping', 'smeltery']).has('car'));
  assert.ok(unlockedItemIds(['not-a-tech']).has('warrior'));
  assert.deepEqual(techsUnlocking('beacon').map(t => t.id), ['deep_signal']);
  assert.equal(eraIndex([]), 0);
  assert.equal(eraName(['tally_marks', 'ledgerkeeping']), 'Foundry');
  assert.equal(eraName(['deep_signal']), 'Orbital');
  assert.equal(sightBonus(['lenscraft']), 1);
  assert.equal(sightBonus(['tally_marks']), 0);
  assert.equal(turnsToResearch('tally_marks', 5, 3), 3);
  assert.equal(turnsToResearch('tally_marks', 5, 0), null);
});

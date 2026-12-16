import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createAIOpponentController,
  createLocalOpenAIProvider,
  createMcpProvider,
  createProxyProvider,
  getAntiFarmMetadata,
  getLegalUnitActions,
  isLegalAction,
  normalizeAction,
  serializeGameStateForAI,
  trimTrailingSlashes,
} from './ai-opponent.js';
import { canFoundCity } from './empire.js';

function makeFixture() {
  const cells = [
    { q: 0, r: 0, terrain: 'plains', owner: 'bot' },
    { q: 1, r: 0, terrain: 'plains', owner: 'neutral' },
    { q: 0, r: 1, terrain: 'forest', owner: 'human' },
    { q: 1, r: -1, terrain: 'water', owner: 'neutral' },
  ];
  return {
    turn: 4,
    selectedAI: 'gpt-4o',
    selectedDifficulty: 'normal',
    matchMode: 'human-vs-llm',
    mapCells: cells,
    humans: [{ id: 7, kind: 'human', unitType: 'warrior', q: 0, r: 1, hp: 80, hpMax: 95, alive: true }],
    bots: [{ id: 3, kind: 'bot', unitType: 'robot', q: 0, r: 0, hp: 90, hpMax: 120, alive: true }],
    mapByKey: Object.fromEntries(cells.map(cell => [`${cell.q},${cell.r}`, cell])),
    humansByPos: { '0,1': 7 },
    botsByPos: { '0,0': 3 },
  };
}

test('getLegalUnitActions lists only adjacent legal bot actions', () => {
  const gameState = makeFixture();
  const unit = gameState.bots[0];

  const actions = getLegalUnitActions({ gameState, unit, teamKind: 'bot' });

  assert.deepEqual(actions, [
    { type: 'move', unitId: 3, q: 1, r: 0 },
    { type: 'conquer', unitId: 3, q: 1, r: 0 },
    { type: 'attack', unitId: 3, targetId: 7 },
    { type: 'wait', unitId: 3 },
  ]);
});

test('conquer is never offered on a city tile or inside enemy city borders', () => {
  const gameState = makeFixture();
  // (1,0) becomes an enemy (human) city border hex; (1,-1) stays water.
  gameState.mapByKey['1,0'].owner = 'human';
  gameState.mapByKey['1,0'].cityId = 42;
  const unit = gameState.bots[0];
  const actions = getLegalUnitActions({ gameState, unit, teamKind: 'bot' });
  assert.equal(actions.some(action => action.type === 'conquer'), false);
  assert.ok(actions.some(action => action.type === 'move' && action.q === 1 && action.r === 0));
});

test('trimTrailingSlashes removes only final slash runs', () => {
  assert.equal(trimTrailingSlashes('http://localhost:11434/v1///'), 'http://localhost:11434/v1');
  assert.equal(trimTrailingSlashes('http://localhost:11434/v1/chat/completions'), 'http://localhost:11434/v1/chat/completions');
});

test('AI controller accepts valid structured JSON from provider', async () => {
  const gameState = makeFixture();
  const unit = gameState.bots[0];
  const controller = createAIOpponentController({
    provider: {
      id: 'mock-provider',
      decideTurn: async () => ({ type: 'move', unitId: 3, q: 1, r: 0 }),
    },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
  });

  const decision = await controller.decideUnitAction({ gameState, unit, teamKind: 'bot' });

  assert.equal(decision.source, 'mock-provider');
  assert.deepEqual(decision.action, { type: 'move', unitId: 3, q: 1, r: 0 });
});

test('AI controller falls back when provider returns an illegal action', async () => {
  const gameState = makeFixture();
  const unit = gameState.bots[0];
  const controller = createAIOpponentController({
    provider: {
      id: 'bad-provider',
      decideTurn: async () => ({ type: 'move', unitId: 3, q: 9, r: 9 }),
    },
    fallbackDecider: () => ({ type: 'attack', unitId: 3, targetId: 7 }),
  });

  const decision = await controller.decideUnitAction({ gameState, unit, teamKind: 'bot' });

  assert.equal(decision.source, 'fallback');
  assert.match(decision.reason, /not legal/);
  assert.deepEqual(decision.action, { type: 'attack', unitId: 3, targetId: 7 });
});

test('serializeGameStateForAI exposes compact public state without secrets', () => {
  const gameState = makeFixture();

  const serialized = serializeGameStateForAI({
    gameState,
    unit: gameState.bots[0],
    teamKind: 'bot',
    legalActions: [{ type: 'wait', unitId: 3 }],
  });

  assert.deepEqual(serialized, {
    turn: 4,
    mode: 'human-vs-llm',
    team: 'bot',
    activeUnit: { id: 3, kind: 'bot', unitType: 'robot', q: 0, r: 0, hp: 90, hpMax: 120 },
    units: [
      { id: 7, kind: 'human', unitType: 'warrior', q: 0, r: 1, hp: 80, hpMax: 95 },
      { id: 3, kind: 'bot', unitType: 'robot', q: 0, r: 0, hp: 90, hpMax: 120 },
    ],
    cells: [
      { q: 0, r: 0, terrain: 'plains', owner: 'bot' },
      { q: 1, r: 0, terrain: 'plains', owner: 'neutral' },
      { q: 0, r: 1, terrain: 'forest', owner: 'human' },
      { q: 1, r: -1, terrain: 'water', owner: 'neutral' },
    ],
    legalActions: [{ type: 'wait', unitId: 3 }],
  });
  assert.equal(JSON.stringify(serialized).includes('apiKey'), false);
});

test('proxy provider posts compact state to backend without browser authorization headers', async () => {
  const calls = [];
  const provider = createProxyProvider({
    endpoint: '/api/ai-opponent/decide',
    model: 'claude-3-5-sonnet',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({ action: { type: 'wait', unitId: 3 } }),
      };
    },
  });

  const action = await provider.decideTurn({
    gameState: { turn: 1 },
    legalActions: [{ type: 'wait', unitId: 3 }],
  });

  assert.deepEqual(action, { type: 'wait', unitId: 3 });
  assert.equal(calls[0].url, '/api/ai-opponent/decide');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'claude-3-5-sonnet',
    gameState: { turn: 1 },
    legalActions: [{ type: 'wait', unitId: 3 }],
  });
});

test('local OpenAI-compatible provider extracts structured JSON action from chat response', async () => {
  const provider = createLocalOpenAIProvider({
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.1',
    fetchImpl: async (url, options) => {
      assert.equal(url, 'http://localhost:11434/v1/chat/completions');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, undefined);
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '{"type":"attack","unitId":3,"targetId":7}' } }],
        }),
      };
    },
  });

  const action = await provider.decideTurn({
    gameState: { turn: 1 },
    legalActions: [{ type: 'attack', unitId: 3, targetId: 7 }],
  });

  assert.deepEqual(action, { type: 'attack', unitId: 3, targetId: 7 });
});

test('MCP provider calls configured decideTurn tool', async () => {
  const provider = createMcpProvider({
    toolName: 'decideTurn',
    mcpClient: {
      callTool: async (name, payload) => {
        assert.equal(name, 'decideTurn');
        assert.deepEqual(payload.legalActions, [{ type: 'wait', unitId: 3 }]);
        return { content: [{ text: '{"type":"wait","unitId":3}' }] };
      },
    },
  });

  const action = await provider.decideTurn({
    gameState: { turn: 1 },
    legalActions: [{ type: 'wait', unitId: 3 }],
  });

  assert.deepEqual(action, { type: 'wait', unitId: 3 });
});

test('anti-farm metadata marks AI-controlled human side as not reward eligible', () => {
  assert.deepEqual(getAntiFarmMetadata({
    matchMode: 'human-vs-llm',
    aiControlsHumanSide: false,
    opponentProvider: 'local-openai',
  }), {
    aiControlsHumanSide: false,
    aiVsAi: false,
    opponentProvider: 'local-openai',
    rewardEligible: true,
  });

  assert.deepEqual(getAntiFarmMetadata({
    matchMode: 'llm-vs-llm',
    aiControlsHumanSide: true,
    opponentProvider: 'mcp',
  }), {
    aiControlsHumanSide: true,
    aiVsAi: true,
    opponentProvider: 'mcp',
    rewardEligible: false,
  });
});

// ---- M1: cities, settlers, found_city, fences, timeout, reason ----

function makeCityFixture() {
  const cells = [];
  for (let q = 0; q <= 6; q++) {
    for (let r = 0; r <= 4; r++) {
      cells.push({ q, r, terrain: q === 6 ? 'water' : 'plains', owner: 'neutral' });
    }
  }
  const mapByKey = Object.fromEntries(cells.map(cell => [`${cell.q},${cell.r}`, cell]));
  mapByKey['5,2'].owner = 'human';
  return {
    turn: 2,
    matchMode: 'human-vs-llm',
    mapCells: cells,
    mapByKey,
    cities: [{ id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1 }],
    humans: [{ id: 9, kind: 'human', unitType: 'warrior', q: 4, r: 1, hp: 95, hpMax: 95, alive: true }],
    bots: [{ id: 4, kind: 'bot', unitType: 'settler', q: 3, r: 2, hp: 40, hpMax: 40, alive: true }],
    humansByPos: { '4,1': 9 },
    botsByPos: { '3,2': 4 },
  };
}

function placeBot(gameState, unit, q, r) {
  delete gameState.botsByPos[`${unit.q},${unit.r}`];
  unit.q = q;
  unit.r = r;
  gameState.botsByPos[`${q},${r}`] = unit.id;
}

test('found_city is legal for a settler on a valid tile and never for other units', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];
  const actions = getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' });
  assert.deepEqual(actions.at(-2), { type: 'found_city', unitId: 4 });
  assert.deepEqual(actions.at(-1), { type: 'wait', unitId: 4 });

  const warrior = gameState.humans[0];
  const humanActions = getLegalUnitActions({ gameState, unit: warrior, teamKind: 'human' });
  assert.equal(humanActions.some(action => action.type === 'found_city'), false);
});

test('found_city is not legal within distance 2 of a city, on enemy land, or without cities', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];

  placeBot(gameState, settler, 2, 2);
  assert.equal(getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' }).some(a => a.type === 'found_city'), false);

  placeBot(gameState, settler, 5, 2);
  assert.equal(getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' }).some(a => a.type === 'found_city'), false);

  placeBot(gameState, settler, 3, 2);
  const noCities = { ...gameState };
  delete noCities.cities;
  assert.equal(getLegalUnitActions({ gameState: noCities, unit: settler, teamKind: 'bot' }).some(a => a.type === 'found_city'), false);
});

test('found_city legality matches empire.canFoundCity on every tile', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];
  for (const cell of gameState.mapCells) {
    if (gameState.humansByPos[`${cell.q},${cell.r}`]) continue;
    placeBot(gameState, settler, cell.q, cell.r);
    const legal = getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' }).some(a => a.type === 'found_city');
    assert.equal(legal, canFoundCity(gameState.mapByKey, gameState.cities, cell.q, cell.r, 'bot'), `tile ${cell.q},${cell.r}`);
  }
});

test('a settler adjacent to an enemy gets no attack and no conquer actions', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];
  placeBot(gameState, settler, 4, 2);
  const actions = getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' });
  assert.ok(actions.length > 1);
  assert.equal(actions.some(action => action.type === 'attack'), false);
  assert.equal(actions.some(action => action.type === 'conquer'), false);
});

test('a settler cannot move into an enemy city', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];
  placeBot(gameState, settler, 1, 2);
  const actions = getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' });
  assert.equal(actions.some(action => action.type === 'move' && action.q === 0 && action.r === 2), false);
});

test('found_city round-trips through normalizeAction and isLegalAction', () => {
  const gameState = makeCityFixture();
  const settler = gameState.bots[0];
  const legalActions = getLegalUnitActions({ gameState, unit: settler, teamKind: 'bot' });
  const action = normalizeAction('{"type":"FOUND_CITY","unitId":"4"}');
  assert.deepEqual(action, { type: 'found_city', unitId: 4 });
  assert.equal(isLegalAction(action, legalActions), true);
  assert.equal(isLegalAction({ type: 'found_city', unitId: 9 }, legalActions), false);
});

test('serializeGameStateForAI includes cities only when the state has them', () => {
  const gameState = makeCityFixture();
  const withCities = serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions: [] });
  assert.deepEqual(withCities.cities, [{ id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1 }]);

  const without = { ...gameState };
  delete without.cities;
  const noCities = serializeGameStateForAI({ gameState: without, unit: gameState.bots[0], teamKind: 'bot', legalActions: [] });
  assert.equal('cities' in noCities, false);
});

test('normalizeAction accepts a fenced JSON reply', () => {
  const fence = '`'.repeat(3);
  assert.deepEqual(normalizeAction(`${fence}json\n{"type":"wait","unitId":3}\n${fence}`), { type: 'wait', unitId: 3 });
  assert.deepEqual(normalizeAction(`${fence}\n{"type":"move","unitId":3,"q":1,"r":0}\n${fence}`), { type: 'move', unitId: 3, q: 1, r: 0 });
});

test('AI controller accepts a fenced JSON reply from a provider', async () => {
  const gameState = makeFixture();
  const fence = '`'.repeat(3);
  const controller = createAIOpponentController({
    provider: { id: 'fenced', decideTurn: async () => `${fence}json\n{"type":"move","unitId":3,"q":1,"r":0}\n${fence}` },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
  });
  const decision = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(decision.source, 'fenced');
  assert.deepEqual(decision.action, { type: 'move', unitId: 3, q: 1, r: 0 });
});

test('a never-resolving provider falls back with reason timeout within timeoutMs', async () => {
  const gameState = makeFixture();
  const controller = createAIOpponentController({
    provider: { id: 'stuck', decideTurn: () => new Promise(() => {}) },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
    timeoutMs: 40,
  });
  const started = Date.now();
  const decision = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  const elapsed = Date.now() - started;
  assert.equal(decision.source, 'fallback');
  assert.equal(decision.reason, 'timeout');
  assert.deepEqual(decision.action, { type: 'wait', unitId: 3 });
  assert.ok(elapsed < 1000, `took ${elapsed}ms`);
});

test('provider reason lands in decision.rationale, trimmed, and not in the action', async () => {
  const gameState = makeFixture();
  const longReason = `  ${'x'.repeat(200)}  `;
  const controller = createAIOpponentController({
    provider: { id: 'chatty', decideTurn: async () => ({ type: 'attack', unitId: 3, targetId: 7, reason: longReason }) },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
  });
  const decision = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.deepEqual(decision.action, { type: 'attack', unitId: 3, targetId: 7 });
  assert.equal('reason' in decision.action, false);
  assert.equal(decision.rationale, 'x'.repeat(120));
});

test('reason survives a provider that normalizes JSON text itself', async () => {
  const gameState = makeFixture();
  const fence = '`'.repeat(3);
  const provider = createLocalOpenAIProvider({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ choices: [{ message: { content: `${fence}json\n{"type":"wait","unitId":3,"reason":"Hold the line"}\n${fence}` } }] }),
    }),
  });
  const controller = createAIOpponentController({ provider, fallbackDecider: () => null });
  const decision = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(decision.source, 'local-openai');
  assert.deepEqual(decision.action, { type: 'wait', unitId: 3 });
  assert.equal(decision.rationale, 'Hold the line');
});

test('walletless anti-farm metadata is never reward eligible', () => {
  assert.deepEqual(getAntiFarmMetadata({
    matchMode: 'human-vs-llm',
    aiControlsHumanSide: false,
    opponentProvider: 'heuristic',
    walletless: true,
  }), {
    aiControlsHumanSide: false,
    aiVsAi: false,
    opponentProvider: 'heuristic',
    rewardEligible: false,
    walletless: true,
  });
  assert.equal('walletless' in getAntiFarmMetadata({ matchMode: 'human-vs-llm', walletless: false }), false);
});

test('an injected getLegalActions is honoured for the legal list, the provider and the fallback', async () => {
  const gameState = makeFixture();
  const unit = gameState.bots[0];
  const custom = [
    { type: 'move', unitId: 3, q: 5, r: 5 },
    { type: 'wait', unitId: 3 },
  ];
  const seen = [];
  const controller = createAIOpponentController({
    provider: {
      id: 'test',
      decideTurn: async ({ legalActions }) => {
        seen.push(legalActions);
        return { type: 'move', unitId: 3, q: 5, r: 5 };
      },
    },
    getLegalActions: ({ unit: actor, teamKind }) => {
      assert.equal(actor.id, 3);
      assert.equal(teamKind, 'bot');
      return custom;
    },
  });
  const decision = await controller.decideUnitAction({ gameState, unit, teamKind: 'bot' });
  assert.deepEqual(decision.legalActions, custom);
  assert.deepEqual(seen[0], custom);
  assert.deepEqual(decision.action, { type: 'move', unitId: 3, q: 5, r: 5 });

  // An action the default generator would allow is illegal under the custom list.
  const strict = createAIOpponentController({
    provider: { id: 'test', decideTurn: async () => ({ type: 'move', unitId: 3, q: 1, r: 0 }) },
    getLegalActions: () => custom,
  });
  const fallback = await strict.decideUnitAction({ gameState, unit, teamKind: 'bot' });
  assert.equal(fallback.source, 'fallback');
  assert.deepEqual(fallback.action, { type: 'wait', unitId: 3 });
});

test('serializeGameStateForAI passes movement points when units have them', () => {
  const gameState = makeFixture();
  gameState.bots[0].movesLeft = 3;
  gameState.bots[0].mpMax = 6;
  const serialized = serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions: [] });
  assert.equal(serialized.activeUnit.movesLeft, 3);
  assert.equal(serialized.activeUnit.mpMax, 6);
  assert.equal('movesLeft' in serialized.units[0], false);
});

// M6: workers improve their own tile once the state carries the rules.
import { IMPROVEMENTS, improvementBlocker } from './terrain-work.js';

function workerFixture(terrain = 'plains', { rules = true, researched = [], owner = 'neutral' } = {}) {
  const state = makeFixture();
  state.mapByKey['1,0'].terrain = terrain;
  state.mapByKey['1,0'].owner = owner;
  state.bots.push({ id: 9, kind: 'bot', unitType: 'worker', q: 1, r: 0, hp: 40, hpMax: 40, alive: true });
  state.botsByPos['1,0'] = 9;
  if (rules) state.rules = { improvements: IMPROVEMENTS };
  state.research = { bot: { researched } };
  return { state, worker: state.bots[1] };
}

const improves = actions => actions.filter(a => a.type === 'improve').map(a => a.improvement);

test('improve is legal only for a worker on an allowed tile', () => {
  let { state, worker } = workerFixture('plains');
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['farm', 'road']);
  ({ state, worker } = workerFixture('hill'));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['road']);
  ({ state, worker } = workerFixture('hill', { researched: ['smeltery'] }));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['mine', 'road']);
  ({ state, worker } = workerFixture('forest'));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['road']);
  ({ state, worker } = workerFixture('plains', { owner: 'human' }));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), []);
  // A robot on the same tile never gets one; without rules nobody does.
  ({ state } = workerFixture('plains'));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: state.bots[0], teamKind: 'bot' })), []);
  ({ state, worker } = workerFixture('plains', { rules: false }));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), []);
  // Workers never attack, even next to an enemy.
  ({ state, worker } = workerFixture('plains'));
  state.humans[0].q = 1; state.humans[0].r = 1;
  state.mapCells.push({ q: 1, r: 1, terrain: 'plains', owner: 'neutral' });
  state.mapByKey['1,1'] = state.mapCells.at(-1);
  state.humansByPos = { '1,1': 7 };
  const actions = getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' });
  assert.ok(!actions.some(a => a.type === 'attack' || a.type === 'conquer'));
});

test('the inline improve rule matches terrain-work on every terrain, owner and tech', () => {
  for (const terrain of ['plains', 'desert', 'forest', 'hill']) {
    for (const owner of ['neutral', 'bot', 'human']) {
      for (const researched of [[], ['smeltery']]) {
        const { state, worker } = workerFixture(terrain, { owner, researched });
        const got = improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' }));
        const want = Object.keys(IMPROVEMENTS).filter(id => !improvementBlocker(state.mapByKey['1,0'], id, { side: 'bot', researched }));
        assert.deepEqual(got, want, `${terrain} ${owner} ${researched}`);
      }
    }
  }
});

test('the old robot fixture still yields exactly the original actions, with or without rules', () => {
  const original = [
    { type: 'move', unitId: 3, q: 1, r: 0 },
    { type: 'conquer', unitId: 3, q: 1, r: 0 },
    { type: 'attack', unitId: 3, targetId: 7 },
    { type: 'wait', unitId: 3 },
  ];
  const plain = makeFixture();
  assert.deepEqual(getLegalUnitActions({ gameState: plain, unit: plain.bots[0], teamKind: 'bot' }), original);
  const withRules = { ...makeFixture(), rules: { improvements: IMPROVEMENTS } };
  assert.deepEqual(getLegalUnitActions({ gameState: withRules, unit: withRules.bots[0], teamKind: 'bot' }), original);
});

test('normalizeAction keeps a per-type field whitelist; improve round-trips', () => {
  assert.deepEqual(normalizeAction({ type: 'IMPROVE', unitId: '9', improvement: 'Farm', q: 4, extra: 1 }), { type: 'improve', unitId: 9, improvement: 'farm' });
  assert.deepEqual(normalizeAction({ type: 'move', unitId: 3, q: '1', r: 0, improvement: 'farm' }), { type: 'move', unitId: 3, q: 1, r: 0 });
  assert.deepEqual(normalizeAction({ type: 'attack', unitId: 3, targetId: '7', q: 1 }), { type: 'attack', unitId: 3, targetId: 7 });
  assert.equal(normalizeAction({ type: 'fly', unitId: 3 }), null);
  const { state, worker } = workerFixture('plains');
  const legal = getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' });
  assert.equal(isLegalAction(normalizeAction('{"type":"improve","unitId":9,"improvement":"farm"}'), legal), true);
  assert.equal(isLegalAction(normalizeAction({ type: 'improve', unitId: 9, improvement: 'mine' }), legal), false);
});

test('serializeGameStateForAI shows roads, improvements and jobs only where they exist', () => {
  const { state, worker } = workerFixture('plains');
  state.mapByKey['0,0'].road = true;
  state.mapByKey['0,0'].improvement = 'farm';
  worker.task = { improvement: 'road', turnsLeft: 2 };
  const out = serializeGameStateForAI({ gameState: state, unit: worker, teamKind: 'bot', legalActions: [] });
  assert.deepEqual(out.cells.find(c => c.q === 0 && c.r === 0), { q: 0, r: 0, terrain: 'plains', owner: 'bot', road: true, improvement: 'farm' });
  assert.deepEqual(out.cells.find(c => c.q === 1 && c.r === -1), { q: 1, r: -1, terrain: 'water', owner: 'neutral' });
  assert.deepEqual(out.activeUnit.task, { improvement: 'road', turnsLeft: 2 });
  assert.equal('rules' in out, false);
  assert.equal('research' in out, false);
});

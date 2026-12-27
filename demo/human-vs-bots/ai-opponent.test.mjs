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
  assert.deepEqual(withCities.cities, [{ id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1, siegeLeft: 6, siegeMax: 6 }]);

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

// Watchtowers and fences go on any land.
const GUARDS = ['tower', 'fence'];

test('improve is legal only for a worker on an allowed tile', () => {
  let { state, worker } = workerFixture('plains');
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['farm', 'road', ...GUARDS]);
  ({ state, worker } = workerFixture('hill'));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['road', ...GUARDS]);
  ({ state, worker } = workerFixture('hill', { researched: ['smeltery'] }));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['mine', 'road', ...GUARDS]);
  ({ state, worker } = workerFixture('forest'));
  assert.deepEqual(improves(getLegalUnitActions({ gameState: state, unit: worker, teamKind: 'bot' })), ['road', ...GUARDS]);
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

// ---- M7: production, research, the turn budget and contract v2 ----
import { createTurnBudget, DEFAULT_BUDGET, PROVIDER_PROMPT, SUBJECT_ACTION_TYPES } from './ai-opponent.js';
import { createHexCity } from './empire.js';
import { applyAction, getLegalCityActions, getLegalResearchActions } from './rules.js';
import { createResearchState } from './tech-tree.js';

function empireFixture() {
  const state = makeCityFixture();
  state.research = { human: createResearchState(), bot: createResearchState({ researched: ['seed_saving'] }) };
  state.beacons = { human: null, bot: null };
  const home = createHexCity({ id: 60, owner: 'bot', name: 'Relay Prime', q: 4, r: 3, pop: 2, capital: true, researched: ['seed_saving'] });
  const rival = createHexCity({ id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1, capital: true, researched: [] });
  rival.queue.items.push({ ...rival.queue.options.find(o => o.id === 'warrior') });
  state.cities = [rival, home];
  return { state, home, rival };
}

test('produce is legal only for the items the city can queue now', () => {
  const { state, home } = empireFixture();
  const legal = getLegalCityActions(state, home);
  const items = legal.map(a => a.itemId);
  assert.ok(items.includes('robot') && items.includes('settler') && items.includes('granary'), items.join());
  assert.ok(!items.includes('library'), 'Archive needs Tally Marks');
  assert.ok(!items.includes('warrior'), 'a bot city never builds human units');
  assert.ok(legal.every(a => a.type === 'produce' && a.cityId === 60));
  assert.equal(isLegalAction(normalizeAction({ type: 'produce', cityId: '60', itemId: 'Robot' }), legal), true);
  assert.equal(isLegalAction({ type: 'produce', cityId: 60, itemId: 'library' }, legal), false);
  assert.equal(isLegalAction({ type: 'produce', cityId: 50, itemId: 'robot' }, legal), false);
  // A settler needs pop 2; once the granary is queued it is not offered again.
  home.pop = 1;
  assert.ok(!getLegalCityActions(state, home).some(a => a.itemId === 'settler'));
  home.pop = 2;
  assert.equal(applyAction(state, { type: 'produce', cityId: 60, itemId: 'granary' }, 'bot').ok, true);
  assert.deepEqual(home.queue.items.map(i => i.id), ['granary']);
  assert.ok(!getLegalCityActions(state, home).some(a => a.itemId === 'granary'));
  // Another side's city never takes the order.
  assert.equal(applyAction(state, { type: 'produce', cityId: 50, itemId: 'warrior' }, 'bot').ok, false);
});

test('research is legal only for available techs', () => {
  const { state } = empireFixture();
  const legal = getLegalResearchActions(state, 'bot');
  const ids = legal.map(a => a.techId).sort();
  assert.deepEqual(ids, ['stoneshaping', 'surveying', 'tally_marks']);
  assert.equal(isLegalAction(normalizeAction('{"type":"RESEARCH","techId":"Tally_Marks"}'), legal), true);
  assert.equal(isLegalAction({ type: 'research', techId: 'deep_signal' }, legal), false);
  assert.equal(isLegalAction({ type: 'research', techId: 'seed_saving' }, legal), false);
  assert.equal(applyAction(state, { type: 'research', techId: 'deep_signal' }, 'bot').ok, false);
  assert.equal(applyAction(state, { type: 'research', techId: 'surveying' }, 'bot').ok, true);
  assert.equal(state.research.bot.current, 'surveying');
  // The tech in progress stays a legal choice.
  assert.ok(getLegalResearchActions(state, 'bot').some(a => a.techId === 'surveying'));
});

test('normalizeAction keeps exactly the produce and research fields', () => {
  assert.deepEqual(normalizeAction({ type: 'produce', cityId: '60', itemId: ' Sentinel ', unitId: 4, q: 1 }), { type: 'produce', cityId: 60, itemId: 'sentinel' });
  assert.deepEqual(normalizeAction({ action: { type: 'research', techId: 'Deep_Signal', cityId: 3 }, reason: 'Race for the Beacon' }), { type: 'research', techId: 'deep_signal' });
  assert.equal(normalizeAction({ type: 'produce', itemId: 'robot' }), null);
  assert.deepEqual(SUBJECT_ACTION_TYPES.city, ['produce']);
  assert.deepEqual(SUBJECT_ACTION_TYPES.research, ['research']);
});

test('decide() handles city and research subjects with reason, and an illegal pick falls back', async () => {
  const { state, home } = empireFixture();
  const seen = [];
  const controller = createAIOpponentController({
    provider: {
      id: 'mock-llm',
      decideTurn: async ({ gameState, legalActions }) => {
        seen.push(gameState);
        if (gameState.subject.kind === 'research') return { type: 'research', techId: 'tally_marks', reason: 'Archives first' };
        return { type: 'produce', cityId: 60, itemId: 'settler', reason: 'expand east' };
      },
    },
    fallbackDecider: ({ legalActions }) => legalActions[0],
  });
  const city = await controller.decide({ gameState: state, subject: { kind: 'city', id: 60 }, teamKind: 'bot', legalActions: getLegalCityActions(state, home) });
  assert.equal(city.source, 'mock-llm');
  assert.deepEqual(city.action, { type: 'produce', cityId: 60, itemId: 'settler' });
  assert.equal(city.rationale, 'expand east');
  assert.deepEqual(seen[0].subject, { kind: 'city', id: 60, name: 'Relay Prime' });
  assert.equal('activeUnit' in seen[0], false);
  const research = await controller.decide({ gameState: state, subject: { kind: 'research', id: 'bot' }, teamKind: 'bot', legalActions: getLegalResearchActions(state, 'bot') });
  assert.deepEqual(research.action, { type: 'research', techId: 'tally_marks' });
  assert.equal(research.rationale, 'Archives first');

  const wrong = createAIOpponentController({
    provider: { id: 'mock-llm', decideTurn: async () => ({ type: 'produce', cityId: 60, itemId: 'deep_signal' }) },
    fallbackDecider: ({ legalActions }) => legalActions.find(a => a.itemId === 'robot'),
  });
  const fell = await wrong.decide({ gameState: state, subject: { kind: 'city', id: 60 }, teamKind: 'bot', legalActions: getLegalCityActions(state, home) });
  assert.equal(fell.source, 'fallback');
  assert.match(fell.reason, /not legal/);
  assert.deepEqual(fell.action, { type: 'produce', cityId: 60, itemId: 'robot' });
  // A unit order is never accepted for a city decision.
  const confused = createAIOpponentController({ provider: { id: 'mock-llm', decideTurn: async () => ({ type: 'wait', unitId: 4 }) } });
  const odd = await confused.decide({ gameState: state, subject: { kind: 'city', id: 60 }, teamKind: 'bot', legalActions: getLegalCityActions(state, home) });
  assert.equal(odd.source, 'fallback');
  assert.equal(odd.action.type, 'produce');
});

test('a counting mock provider stops at maxCalls; the remaining decisions are source auto', async () => {
  const gameState = makeFixture();
  let calls = 0;
  const budget = createTurnBudget({ maxCalls: 3, maxMs: 60000 });
  const controller = createAIOpponentController({
    provider: { id: 'counting', decideTurn: async () => { calls += 1; return { type: 'wait', unitId: 3 }; } },
    fallbackDecider: () => ({ type: 'move', unitId: 3, q: 1, r: 0 }),
    budget,
  });
  const decisions = [];
  for (let i = 0; i < 7; i++) decisions.push(await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' }));
  assert.equal(calls, 3);
  assert.deepEqual(decisions.map(d => d.source), ['counting', 'counting', 'counting', 'auto', 'auto', 'auto', 'auto']);
  assert.ok(decisions.slice(3).every(d => d.reason === 'budget'));
  assert.deepEqual(decisions[5].action, { type: 'move', unitId: 3, q: 1, r: 0 });
  assert.deepEqual(budget.snapshot().calls, 3);
  assert.equal(budget.snapshot().auto, 4);
  assert.deepEqual({ ...DEFAULT_BUDGET }, { maxCalls: 12, maxMs: 20000 });
});

test('the time budget caps the turn: past maxMs every decision is auto, and a slow call is cut short', async () => {
  const gameState = makeFixture();
  let clock = 0;
  const budget = createTurnBudget({ maxCalls: 12, maxMs: 1000, now: () => clock });
  const controller = createAIOpponentController({
    provider: { id: 'slow', decideTurn: async () => { clock += 600; return { type: 'wait', unitId: 3 }; } },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
    budget,
  });
  const a = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  const b = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  const c = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.deepEqual([a.source, b.source, c.source], ['slow', 'slow', 'auto']);
  assert.equal(budget.snapshot().ms, 1200);

  // A provider that never answers is cut at the time left in the budget.
  const tight = createTurnBudget({ maxCalls: 12, maxMs: 30 });
  const stuck = createAIOpponentController({
    provider: { id: 'stuck', decideTurn: () => new Promise(() => {}) },
    fallbackDecider: () => ({ type: 'wait', unitId: 3 }),
    timeoutMs: 8000,
    budget: tight,
  });
  const started = Date.now();
  const d = await stuck.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(d.reason, 'timeout');
  assert.ok(Date.now() - started < 2000);
  assert.equal(tight.snapshot().timeouts, 1);
  assert.equal(tight.snapshot().fallbacks, 1);
  const e = await stuck.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(e.source, 'auto');
});

test('serialize with extra carries only the own empire, never the rival queue or research', () => {
  const { state } = empireFixture();
  state.research.human = createResearchState({ researched: ['tally_marks', 'stoneshaping'], current: 'smeltery', progress: 9 });
  const unit = state.bots[0];
  const out = serializeGameStateForAI({
    gameState: state,
    unit,
    teamKind: 'bot',
    legalActions: [],
    extra: { turn: 2, era: 0, cities: state.cities, research: state.research, availableTechs: [{ id: 'surveying', name: 'Surveying', cost: 14, era: 0, flavor: 'x' }] },
  });
  assert.deepEqual(out.myCities.map(c => c.id), [60]);
  assert.deepEqual(out.myCities[0].queue, []);
  assert.deepEqual(out.myResearch, { current: null, progress: 0, researched: ['seed_saving'] });
  assert.deepEqual(out.availableTechs, [{ id: 'surveying', name: 'Surveying', cost: 14, era: 0 }]);
  const text = JSON.stringify(out);
  assert.equal(text.includes('smeltery'), false, 'rival research leaked');
  assert.equal(text.includes('tally_marks'), false, 'rival research leaked');
  // A human warrior is on the board (units list), so look for the queue
  // itself: the rival city's ["warrior"] queue must not appear anywhere.
  assert.equal(text.includes('["warrior"]'), false, 'rival queue leaked');
  assert.ok(out.cities.every(city => !('queue' in city)), 'public cities carry no queue');
  // Whatever shape a queue might take: no queue or items key anywhere
  // outside out.myCities, and every myCities entry is the deciding side's.
  const queueKeys = [];
  const walk = (node, path) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'queue' || k === 'items') && path[0] !== 'myCities') queueKeys.push([...path, k].join('.'));
      walk(v, [...path, k]);
    }
  };
  walk(out, []);
  assert.deepEqual(queueKeys, [], 'a queue outside myCities');
  const ownerOf = id => state.cities.find(c => c.id === id)?.owner;
  assert.ok(out.myCities.every(c => ownerOf(c.id) === 'bot'), 'myCities holds a rival city');
  // The public city list stays the legacy one (no queues).
  assert.deepEqual(out.cities.find(c => c.id === 50), { id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1, siegeLeft: 6, siegeMax: 6 });
});

test('serialize without extra deep-equals the legacy output', () => {
  const gameState = makeCityFixture();
  const legalActions = [{ type: 'wait', unitId: 4 }];
  assert.deepEqual(serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions }), {
    turn: 2,
    mode: 'human-vs-llm',
    team: 'bot',
    activeUnit: { id: 4, kind: 'bot', unitType: 'settler', q: 3, r: 2, hp: 40, hpMax: 40 },
    units: [
      { id: 9, kind: 'human', unitType: 'warrior', q: 4, r: 1, hp: 95, hpMax: 95 },
      { id: 4, kind: 'bot', unitType: 'settler', q: 3, r: 2, hp: 40, hpMax: 40 },
    ],
    cells: gameState.mapCells.map(c => ({ q: c.q, r: c.r, terrain: c.terrain, owner: c.owner })),
    legalActions,
    cities: [{ id: 50, owner: 'human', name: 'Haven', q: 0, r: 2, pop: 1, siegeLeft: 6, siegeMax: 6 }],
  });
  // An explicit unit subject is the same as none.
  assert.deepEqual(
    serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions, subject: { kind: 'unit', id: 4 } }),
    serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions }),
  );
});

test('the provider prompt tells a model how a siege works, and never that walking in takes a city', () => {
  for (const word of ['lays siege', 'siegeLeft', 'siegeMax', '12 HP', 'keeps it safe']) assert.ok(PROVIDER_PROMPT.includes(word), word);
  assert.ok(!/captures it/.test(PROVIDER_PROMPT));
});

test('in a world a model is told it is a neighbour, and nothing changes in a match', () => {
  const state = makeFixture();
  const read = mode => serializeGameStateForAI({ gameState: { ...state, mode }, unit: state.bots[0], teamKind: 'bot', legalActions: [] });
  assert.equal(read('world').world, true);
  assert.ok(!('world' in read('match')));
  assert.ok(PROVIDER_PROMPT.includes('calm neighbour'));
});

test('the provider prompt describes contract v2: subjects, produce, research and reason', () => {
  for (const word of ['produce', 'research', 'reason', 'legalActions', 'subject', 'JSON only']) {
    assert.ok(PROVIDER_PROMPT.includes(word), word);
  }
});

test('a timed-out network provider gets an abort signal; a direct call sends none', async () => {
  const gameState = makeFixture();
  const seen = [];
  const provider = createLocalOpenAIProvider({
    baseUrl: 'http://127.0.0.1:9/v1',
    fetchImpl: (url, options) => {
      seen.push(options);
      return new Promise((_, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    },
  });
  const controller = createAIOpponentController({ provider, fallbackDecider: () => ({ type: 'wait', unitId: 3 }), timeoutMs: 20 });
  const decision = await controller.decideUnitAction({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(decision.reason, 'timeout');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].signal.aborted, true);
  const direct = createLocalOpenAIProvider({ fetchImpl: async (url, options) => { seen.push(options); return { ok: true, json: async () => ({ choices: [{ message: { content: '{"type":"wait","unitId":3}' } }] }) }; } });
  await direct.decideTurn({ gameState: {}, legalActions: [] });
  assert.equal('signal' in seen[1], false);
});

import { orderUnitsForAi, produceActionFor, researchActionFor } from './ai-heuristic.js';

test('AI unit order: next to a visible enemy first, then settlers, then the rest (roster order within a group)', () => {
  const bots = [
    { id: 1, kind: 'bot', unitType: 'robot', q: 5, r: 5, alive: true },
    { id: 2, kind: 'bot', unitType: 'settler', q: 8, r: 0, alive: true },
    { id: 3, kind: 'bot', unitType: 'robot', q: 1, r: 0, alive: true },
    { id: 4, kind: 'bot', unitType: 'worker', q: 9, r: 9, alive: true },
    { id: 5, kind: 'bot', unitType: 'robot', q: 0, r: 1, alive: true },
  ];
  const view = { humans: [{ id: 9, kind: 'human', unitType: 'warrior', q: 0, r: 0, alive: true }, { id: 10, kind: 'human', unitType: 'warrior', q: 5, r: 7, alive: false }], bots };
  assert.deepEqual(orderUnitsForAi(bots, 'bot', view).map(u => u.id), [3, 5, 2, 1, 4]);
  // No enemy in sight: settlers first, the rest in roster order.
  assert.deepEqual(orderUnitsForAi(bots, 'bot', { humans: [], bots }).map(u => u.id), [2, 1, 3, 4, 5]);
});

test('the heuristic pick becomes a legal produce or research action, else the first legal one', () => {
  const produce = [{ type: 'produce', cityId: 4, itemId: 'robot' }, { type: 'produce', cityId: 4, itemId: 'granary' }];
  assert.deepEqual(produceActionFor(produce, 'granary'), produce[1]);
  assert.deepEqual(produceActionFor(produce, 'beacon'), produce[0]);
  assert.equal(produceActionFor([], 'robot'), null);
  const research = [{ type: 'research', techId: 'tally_marks' }, { type: 'research', techId: 'surveying' }];
  assert.deepEqual(researchActionFor(research, 'surveying'), research[1]);
  assert.deepEqual(researchActionFor(research, null), research[0]);
  assert.equal(researchActionFor([{ type: 'wait', unitId: 1 }], 'surveying'), null);
});

// ---- M8: raiders and camps -------------------------------------------------

test('M8: a raider adjacent to a bot unit yields an attack, and blocks the move there', () => {
  const gameState = makeFixture();
  gameState.barbarians = [{ id: 40, kind: 'barbarian', unitType: 'raider', q: 1, r: 0, hp: 70, hpMax: 70, alive: true }];
  gameState.barbariansByPos = { '1,0': 40 };
  const actions = getLegalUnitActions({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.deepEqual(actions, [
    { type: 'attack', unitId: 3, targetId: 40 },
    { type: 'attack', unitId: 3, targetId: 7 },
    { type: 'wait', unitId: 3 },
  ]);
  assert.equal(isLegalAction({ type: 'attack', unitId: 3, targetId: 40 }, actions), true);
});

test('M8: an empty camp next to a soldier is a target; a settler never attacks one', () => {
  const gameState = makeFixture();
  gameState.campsByPos = { '1,0': 41 };
  gameState.camps = [{ id: 41, q: 1, r: 0, hp: 40, hpMax: 40 }];
  const soldier = getLegalUnitActions({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.ok(soldier.some(a => a.type === 'attack' && a.targetId === 41));
  assert.equal(soldier.some(a => a.type === 'move' && a.q === 1 && a.r === 0), false);
  gameState.bots[0].unitType = 'settler';
  const settler = getLegalUnitActions({ gameState, unit: gameState.bots[0], teamKind: 'bot' });
  assert.equal(settler.some(a => a.type === 'attack' && a.targetId === 41), false);
  assert.equal(settler.some(a => a.type === 'move' && a.q === 1 && a.r === 0), false);
});

test('M8: serialize lists raiders, camps and resources only when the game has them', () => {
  const plain = serializeGameStateForAI({ gameState: makeFixture(), unit: makeFixture().bots[0], teamKind: 'bot', legalActions: [] });
  assert.equal('barbarians' in plain, false);
  assert.equal('camps' in plain, false);
  const gameState = makeFixture();
  gameState.mapCells[1].resource = 'horses';
  gameState.barbarians = [{ id: 40, kind: 'barbarian', unitType: 'raider', q: 1, r: 0, hp: 70, hpMax: 70, alive: true }];
  gameState.barbariansByPos = { '1,0': 40 };
  gameState.camps = [{ id: 41, q: 1, r: -1, hp: 40, hpMax: 40 }];
  gameState.campsByPos = { '1,-1': 41 };
  const out = serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions: [] });
  assert.equal(out.barbarians.length, 1);
  assert.equal(out.barbarians[0].id, 40);
  assert.equal(out.camps.length, 1);
  assert.ok(JSON.stringify(out).includes('horses'));
});

test('M8 review: a camp out of sight is serialized as a memory, without HP', () => {
  const gameState = makeFixture();
  gameState.camps = [{ id: 41, q: 1, r: -1, hp: 40, hpMax: 40 }, { id: 42, q: 3, r: 0, hp: 0, hpMax: 0, remembered: true }];
  gameState.campsByPos = { '1,-1': 41, '3,0': 42 };
  const out = serializeGameStateForAI({ gameState, unit: gameState.bots[0], teamKind: 'bot', legalActions: [] });
  assert.deepEqual(out.camps, [{ id: 41, q: 1, r: -1, hp: 40, hpMax: 40 }, { id: 42, q: 3, r: 0, remembered: true }]);
});

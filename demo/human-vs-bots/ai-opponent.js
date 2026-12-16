const HEX_DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
];

function key(q, r) {
  return `${q},${r}`;
}

function getMapCell(gameState, q, r) {
  return gameState.mapByKey?.[key(q, r)]
    || gameState.mapCells?.find(cell => cell.q === q && cell.r === r)
    || null;
}

function getUnitById(gameState, id) {
  return [...(gameState.humans || []), ...(gameState.bots || [])]
    .find(unit => unit.id === id) || null;
}

function getCellUnit(gameState, q, r, kind) {
  const pos = key(q, r);
  const id = kind === 'human' ? gameState.humansByPos?.[pos] : gameState.botsByPos?.[pos];
  return id ? getUnitById(gameState, id) : null;
}

function isPassable(gameState, q, r) {
  const cell = getMapCell(gameState, q, r);
  return !!cell && cell.terrain !== 'water';
}

function isOccupied(gameState, q, r) {
  return !!getCellUnit(gameState, q, r, 'human') || !!getCellUnit(gameState, q, r, 'bot');
}

function getNeighbors(gameState, q, r) {
  return HEX_DIRS
    .map(([dq, dr]) => ({ q: q + dq, r: r + dr }))
    .filter(pos => getMapCell(gameState, pos.q, pos.r));
}

function compactUnit(unit) {
  const out = {
    id: unit.id,
    kind: unit.kind,
    unitType: unit.unitType,
    q: unit.q,
    r: unit.r,
    hp: unit.hp,
    hpMax: unit.hpMax,
  };
  // Movement points (thirds of a hex of open ground), when the game has them.
  if (Number.isFinite(unit.movesLeft)) out.movesLeft = unit.movesLeft;
  if (Number.isFinite(unit.mpMax)) out.mpMax = unit.mpMax;
  // A worker's job in progress, when it has one.
  if (unit.task) out.task = { improvement: unit.task.improvement, turnsLeft: unit.task.turnsLeft };
  return out;
}

// Units that never attack, conquer or capture (empire.CIVILIAN_UNITS).
const CIVILIANS = ['settler', 'worker'];

// Why this worker may not build improvement `id` where it stands, or null.
// Kept dependency-free here; a shared test pins it to terrain-work.js. Only
// states that carry rules.improvements know about workers at all.
function improveBlocked(gameState, unit, id, teamKind) {
  const def = gameState.rules?.improvements?.[id];
  if (!def || unit.unitType !== 'worker') return true;
  const cell = getMapCell(gameState, unit.q, unit.r);
  if (!cell || cell.terrain === 'water' || getCityAt(gameState, unit.q, unit.r)) return true;
  if (!def.terrains.includes(cell.terrain) || cell[def.field]) return true;
  if ((cell.owner === 'human' || cell.owner === 'bot') && cell.owner !== teamKind) return true;
  return !!def.tech && !(gameState.research?.[teamKind]?.researched || []).includes(def.tech);
}

// Cities closer than this (in hexes) block founding: no city within distance 2.
const FOUND_MIN_DISTANCE = 3;
const REASON_MAX_LENGTH = 120;
const DEFAULT_TIMEOUT_MS = 8000;

// Optional provider `reason` strings, kept off the action object itself so
// actions stay plain {type, unitId, ...} records.
const actionReasons = new WeakMap();

function hexDistance(aq, ar, bq, br) {
  const as = -aq - ar;
  const bs = -bq - br;
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(as - bs)) / 2;
}

function getCities(gameState) {
  return Array.isArray(gameState.cities) ? gameState.cities : null;
}

function getCityAt(gameState, q, r) {
  return getCities(gameState)?.find(city => city.q === q && city.r === r) || null;
}

function canFoundCityHere(gameState, unit, teamKind) {
  const cities = getCities(gameState);
  if (!cities) return false;
  const cell = getMapCell(gameState, unit.q, unit.r);
  if (!cell || cell.terrain === 'water') return false;
  if (cities.some(city => hexDistance(city.q, city.r, unit.q, unit.r) < FOUND_MIN_DISTANCE)) return false;
  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  return cell.owner !== enemyKind;
}

// The fields each action type carries after type and unitId, in order.
// normalizeAction keeps exactly these and actionsEqual compares exactly these.
const ACTION_FIELDS = {
  move: ['q', 'r'],
  conquer: ['q', 'r'],
  attack: ['targetId'],
  found_city: [],
  wait: [],
  improve: ['improvement'],
};
const TEXT_FIELDS = new Set(['improvement']);

function actionsEqual(a, b) {
  if (!a || !b || a.type !== b.type || a.unitId !== b.unitId) return false;
  const fields = ACTION_FIELDS[a.type];
  return !!fields && fields.every(field => a[field] === b[field]);
}

function stripJsonFences(text) {
  return text.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
}

function readReason(rawAction) {
  const reason = rawAction?.reason ?? actionReasons.get(rawAction);
  if (typeof reason !== 'string') return null;
  const trimmed = reason.trim().slice(0, REASON_MAX_LENGTH).trim();
  return trimmed || null;
}

function withReason(action, reason) {
  if (action && reason) actionReasons.set(action, reason);
  return action;
}

export function normalizeAction(rawAction) {
  if (typeof rawAction === 'string') {
    const parsed = JSON.parse(stripJsonFences(rawAction));
    return normalizeAction(parsed);
  }
  if (rawAction && typeof rawAction === 'object' && rawAction.action) {
    const inner = normalizeAction(rawAction.action);
    return withReason(inner, readReason(rawAction) || actionReasons.get(inner) || null);
  }
  if (!rawAction || typeof rawAction !== 'object') return null;

  const type = String(rawAction.type || '').toLowerCase();
  const unitId = Number(rawAction.unitId);
  if (!type || !Number.isFinite(unitId)) return null;
  const reason = readReason(rawAction);

  const fields = ACTION_FIELDS[type];
  if (!fields) return null;
  const action = { type, unitId };
  for (const field of fields) {
    action[field] = TEXT_FIELDS.has(field) ? String(rawAction[field] ?? '').toLowerCase() : Number(rawAction[field]);
  }
  return withReason(action, reason);
}

export function trimTrailingSlashes(value) {
  let result = String(value || '');
  while (result.endsWith('/')) {
    result = result.slice(0, -1);
  }
  return result;
}

function getFetch(fetchImpl) {
  if (fetchImpl) return fetchImpl;
  if (typeof fetch === 'function') return fetch;
  throw new Error('No fetch implementation is available for this AI provider.');
}

function providerPrompt() {
  return [
    'You are the opponent player in Human-vs-bots.',
    'Choose exactly one legal action from the supplied legalActions array.',
    'Return JSON only, with no markdown or prose.',
    'A settler can use found_city to found a new city on its current tile; moving a military unit into an empty enemy city captures it.',
    'Fast units can move several hexes; a unit with moves left is asked again after it moves.',
    'A worker can improve its own tile: road (units move fast between road hexes), farm (+1 food) or mine (+1 production); it works for several turns.',
    'You may add a short "reason" string (max 120 characters) next to the action fields.',
  ].join(' ');
}

function extractTextFromMcpResult(result) {
  if (typeof result === 'string') return result;
  if (result?.text) return result.text;
  const content = result?.content;
  if (Array.isArray(content)) {
    const textItem = content.find(item => typeof item?.text === 'string');
    if (textItem) return textItem.text;
  }
  return result;
}

async function readJsonResponse(response, label) {
  if (!response.ok) {
    const text = typeof response.text === 'function' ? await response.text() : '';
    throw new Error(`${label} failed with ${response.status || 'unknown'} ${text}`.trim());
  }
  return response.json();
}

export function createProxyProvider({ endpoint = '/api/ai-opponent/decide', model = 'default', fetchImpl } = {}) {
  return {
    id: 'proxy',
    async decideTurn({ gameState, legalActions }) {
      const doFetch = getFetch(fetchImpl);
      const response = await doFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, gameState, legalActions }),
      });
      const payload = await readJsonResponse(response, 'AI proxy request');
      return normalizeAction(payload);
    },
  };
}

export function createLocalOpenAIProvider({ baseUrl = 'http://localhost:11434/v1', model = 'llama3.1', apiKey = '', fetchImpl } = {}) {
  return {
    id: 'local-openai',
    async decideTurn({ gameState, legalActions }) {
      const doFetch = getFetch(fetchImpl);
      const endpoint = `${trimTrailingSlashes(baseUrl)}/chat/completions`;
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const response = await doFetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0,
          messages: [
            { role: 'system', content: providerPrompt() },
            { role: 'user', content: JSON.stringify({ gameState, legalActions }) },
          ],
        }),
      });
      const payload = await readJsonResponse(response, 'Local AI request');
      return normalizeAction(payload?.choices?.[0]?.message?.content ?? payload);
    },
  };
}

export function createMcpProvider({ mcpClient, toolName = 'decideTurn' } = {}) {
  return {
    id: 'mcp',
    async decideTurn({ gameState, legalActions }) {
      if (!mcpClient || typeof mcpClient.callTool !== 'function') {
        throw new Error('MCP client with callTool(name, payload) is not configured.');
      }
      const result = await mcpClient.callTool(toolName, { gameState, legalActions });
      return normalizeAction(extractTextFromMcpResult(result));
    },
  };
}

export function getAntiFarmMetadata({ matchMode, aiControlsHumanSide, opponentProvider, walletless }) {
  const aiVsAi = matchMode === 'llm-vs-llm' || !!aiControlsHumanSide;
  const metadata = {
    aiControlsHumanSide: !!aiControlsHumanSide,
    aiVsAi,
    opponentProvider: opponentProvider || 'heuristic',
    rewardEligible: !aiVsAi,
  };
  // Matches played without a wallet are practice only: never reward-eligible.
  if (walletless) {
    metadata.walletless = true;
    metadata.rewardEligible = false;
  }
  return metadata;
}

export function getLegalUnitActions({ gameState, unit, teamKind }) {
  if (!unit?.alive || unit.acted) return [];
  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const isSettler = CIVILIANS.includes(unit.unitType);
  const actions = [];

  for (const pos of getNeighbors(gameState, unit.q, unit.r)) {
    const enemy = getCellUnit(gameState, pos.q, pos.r, enemyKind);
    if (enemy?.alive) {
      // Settlers and workers never attack.
      if (!isSettler) actions.push({ type: 'attack', unitId: unit.id, targetId: enemy.id });
      continue;
    }

    if (!isPassable(gameState, pos.q, pos.r) || isOccupied(gameState, pos.q, pos.r)) continue;
    // Civilians cannot capture, so they cannot enter an enemy city either.
    if (isSettler && getCityAt(gameState, pos.q, pos.r)?.owner === enemyKind) continue;
    actions.push({ type: 'move', unitId: unit.id, q: pos.q, r: pos.r });

    const cell = getMapCell(gameState, pos.q, pos.r);
    // Conquer only claims loose tiles: a city tile or a hex inside a city's
    // borders changes hands only by capturing the city.
    if (!isSettler && cell && cell.owner !== teamKind && cell.cityId == null) {
      actions.push({ type: 'conquer', unitId: unit.id, q: pos.q, r: pos.r });
    }
  }

  if (unit.unitType === 'settler' && canFoundCityHere(gameState, unit, teamKind)) {
    actions.push({ type: 'found_city', unitId: unit.id });
  }

  if (unit.unitType === 'worker' && gameState.rules?.improvements) {
    for (const id of Object.keys(gameState.rules.improvements)) {
      if (!improveBlocked(gameState, unit, id, teamKind)) actions.push({ type: 'improve', unitId: unit.id, improvement: id });
    }
  }

  actions.push({ type: 'wait', unitId: unit.id });
  return actions;
}

export function serializeGameStateForAI({ gameState, unit, teamKind, legalActions }) {
  const serialized = {
    turn: gameState.turn,
    mode: gameState.matchMode,
    team: teamKind,
    activeUnit: compactUnit(unit),
    units: [...(gameState.humans || []), ...(gameState.bots || [])]
      .filter(candidate => candidate.alive)
      .map(compactUnit),
    cells: (gameState.mapCells || []).map(cell => {
      const out = { q: cell.q, r: cell.r, terrain: cell.terrain, owner: cell.owner };
      // Roads and improvements, only where there are some.
      if (cell.road) out.road = true;
      if (cell.improvement) out.improvement = cell.improvement;
      return out;
    }),
    legalActions,
  };
  const cities = getCities(gameState);
  if (cities) {
    serialized.cities = cities.map(city => ({
      id: city.id,
      owner: city.owner,
      name: city.name,
      q: city.q,
      r: city.r,
      pop: city.pop,
    }));
  }
  return serialized;
}

export function isLegalAction(action, legalActions) {
  return legalActions.some(legal => actionsEqual(action, legal));
}

class ProviderTimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'ProviderTimeoutError';
  }
}

// Resolves with the provider's answer, or rejects with 'timeout' once
// timeoutMs passes. The timer is always cleared.
async function callWithTimeout(task, timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return task();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ProviderTimeoutError()), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(task), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// getLegalActions({ gameState, unit, teamKind }) lists the unit's legal
// actions; the game passes the rules engine's generator (rules.js), which
// knows movement points. It defaults to getLegalUnitActions (one hex).
export function createAIOpponentController({
  provider,
  fallbackDecider,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  getLegalActions = getLegalUnitActions,
}) {
  const safeProvider = provider || { id: 'heuristic', decideTurn: async () => null };
  const safeFallback = fallbackDecider || (({ legalActions }) => legalActions.at(-1) || null);

  return {
    async decideUnitAction({ gameState, unit, teamKind }) {
      const legalActions = getLegalActions({ gameState, unit, teamKind }) || [];
      const fallback = (reason) => {
        const fallbackAction = normalizeAction(safeFallback({ gameState, unit, teamKind, legalActions }));
        const action = isLegalAction(fallbackAction, legalActions)
          ? fallbackAction
          : legalActions.find(candidate => candidate.type === 'wait') || null;
        return { source: 'fallback', reason, action, legalActions };
      };

      if (!legalActions.length) {
        return { source: 'none', reason: 'No legal actions available.', action: null, legalActions };
      }

      try {
        const aiState = serializeGameStateForAI({ gameState, unit, teamKind, legalActions });
        const rawAction = await callWithTimeout(
          () => safeProvider.decideTurn({ gameState: aiState, legalActions }),
          timeoutMs,
        );
        const action = normalizeAction(rawAction);
        if (!isLegalAction(action, legalActions)) {
          return fallback('Provider action is not legal for the current turn.');
        }
        const decision = { source: safeProvider.id || 'provider', action, legalActions };
        const rationale = actionReasons.get(action) || null;
        if (rationale) decision.rationale = rationale;
        return decision;
      } catch (error) {
        if (error instanceof ProviderTimeoutError) return fallback('timeout');
        return fallback(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

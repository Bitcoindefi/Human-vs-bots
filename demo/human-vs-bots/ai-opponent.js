import { isOpen, placeOptions } from './lugares.js';
import { isWorld } from './mundo.js';
import { siegeLeft, siegeMax } from './rules.js';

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

// M8 (optional): neutral raiders by hex (barbariansByPos) and raider camps
// by hex (campsByPos). Both block a hex; a soldier may attack either (the
// raider when one stands on the camp). States without them play as before.
function getBarbarianTarget(gameState, q, r) {
  const pos = key(q, r);
  const raiderId = gameState.barbariansByPos?.[pos];
  if (raiderId != null) {
    const raider = (gameState.barbarians || []).find(unit => unit.id === raiderId);
    if (!raider || raider.alive !== false) return { id: raiderId };
  }
  const campId = gameState.campsByPos?.[pos];
  return campId != null ? { id: campId } : null;
}

function isPassable(gameState, q, r) {
  const cell = getMapCell(gameState, q, r);
  return !!cell && cell.terrain !== 'water';
}

function isOccupied(gameState, q, r) {
  return !!getCellUnit(gameState, q, r, 'human') || !!getCellUnit(gameState, q, r, 'bot') || !!getBarbarianTarget(gameState, q, r);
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
  // M8: promotions and a fortified soldier, when there are any.
  if (Number(unit.level) > 1) out.level = unit.level;
  if (unit.fortified) out.fortified = true;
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

// Each action type: the numeric id it acts for (unitId for unit orders,
// cityId for a city's production, none for research) and the fields it
// carries after that id, in order. normalizeAction keeps exactly these and
// actionsEqual compares exactly these, so a unit action still normalizes to
// { type, unitId, ...fields } as it always did.
const ACTION_SPECS = {
  move: { id: 'unitId', fields: ['q', 'r'] },
  conquer: { id: 'unitId', fields: ['q', 'r'] },
  attack: { id: 'unitId', fields: ['targetId'] },
  found_city: { id: 'unitId', fields: [] },
  wait: { id: 'unitId', fields: [] },
  improve: { id: 'unitId', fields: ['improvement'] },
  visit: { id: 'unitId', fields: ['placeId', 'choice'] },
  produce: { id: 'cityId', fields: ['itemId'] },
  research: { id: null, fields: ['techId'] },
};
const TEXT_FIELDS = new Set(['improvement', 'choice', 'itemId', 'techId']);

// The action types a decision subject may answer with.
export const SUBJECT_ACTION_TYPES = Object.freeze({
  unit: Object.freeze(['move', 'conquer', 'attack', 'found_city', 'wait', 'improve', 'visit']),
  city: Object.freeze(['produce']),
  research: Object.freeze(['research']),
});

function actionsEqual(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  const spec = ACTION_SPECS[a.type];
  if (!spec || (spec.id && a[spec.id] !== b[spec.id])) return false;
  return spec.fields.every(field => a[field] === b[field]);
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
  const spec = ACTION_SPECS[type];
  if (!spec) return null;
  const action = { type };
  if (spec.id) {
    const id = Number(rawAction[spec.id]);
    if (!Number.isFinite(id)) return null;
    action[spec.id] = id;
  }
  const reason = readReason(rawAction);
  for (const field of spec.fields) {
    action[field] = TEXT_FIELDS.has(field) ? String(rawAction[field] ?? '').trim().toLowerCase() : Number(rawAction[field]);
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

// The system prompt every LLM provider gets (contract v2). The local proxy
// (scripts/ai-opponent-proxy.mjs) sends the same text; a test keeps the two
// identical.
export const PROVIDER_PROMPT = [
  'You are one side in Human-vs-bots, a hex strategy game, and you run the whole empire.',
  'Each request asks for one decision: gameState.subject says what it is for (a unit, a city\'s production, or research; a unit decision also has gameState.activeUnit).',
  'Choose exactly one action from the supplied legalActions array and copy its fields exactly.',
  'Return JSON only, with no markdown or prose.',
  'Unit actions: move, attack, conquer, wait, found_city (a settler founds a city on its tile), improve (a worker builds a road, farm or mine on its tile over several turns); moving a soldier onto an empty enemy city lays siege to it: it stops on the next hex and makes one attempt, which takes 1 off the city\'s siegeLeft, costs the soldier 12 HP and ends its turn; at 0 the soldier walks in and the city is yours, and a whole turn without an attempt puts siegeLeft back to siegeMax, so bring several soldiers at once; a city with an enemy unit inside cannot be besieged until that unit is beaten, so a soldier of yours inside your own city keeps it safe; visit (a unit on a place of gameState.places, or on the hex next to it, sees to it in one of its two ways: choice; the place says what each way costs and gives, it ends the turn of the unit, and nobody can do it again); a unit with moves left is asked again after it moves.',
  'City action: {"type":"produce","cityId":N,"itemId":"..."} queues a unit, building or project in that city. Research action: {"type":"research","techId":"..."} picks the technology to study; progress is kept when you switch.',
  'gameState.myCities, myResearch, availableTechs and era describe your own empire only; you never see the rival\'s queues or research.',
  'Win by Conquest (take every rival city), Dominion (60% of the land inside your borders for 3 turns) or Science (research Deep Signal and keep a Beacon transmitting for 5 turns).',
  'When gameState.world is true there is nothing to win and no last turn: you are the calm neighbour of somebody who lives on the same island. Settle, work the land and keep your distance; legalActions never offers a siege, and offers a blow against the other side only for a few turns after it hit you.',
  'Neutral raiders (gameState.barbarians) and their camps (gameState.camps) attack both sides; attack actions list them like any enemy, and clearing a camp gives your nearest city 15 production. A camp marked remembered: true is out of sight: it is where you last saw it, and its HP is unknown.',
  'Combat: the defender gains from hills, forests, its city, Ramparts and fortifying (a soldier that waits with all its moves), the attacker takes counter-damage unless its blow destroys the defender, infantry beats mounted, mounted beats armor and armor beats infantry.',
  'You may add a short "reason" string (max 120 characters) next to the action fields; it is shown to the players.',
].join(' ');

function providerPrompt() {
  return PROVIDER_PROMPT;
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
    async decideTurn({ gameState, legalActions, signal }) {
      const doFetch = getFetch(fetchImpl);
      const response = await doFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, gameState, legalActions }),
        ...(signal ? { signal } : {}),
      });
      const payload = await readJsonResponse(response, 'AI proxy request');
      return normalizeAction(payload);
    },
  };
}

export function createLocalOpenAIProvider({ baseUrl = 'http://localhost:11434/v1', model = 'llama3.1', apiKey = '', fetchImpl } = {}) {
  return {
    id: 'local-openai',
    async decideTurn({ gameState, legalActions, signal }) {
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
        ...(signal ? { signal } : {}),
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
    const barbarian = getBarbarianTarget(gameState, pos.q, pos.r);
    if (barbarian) {
      if (!isSettler) actions.push({ type: 'attack', unitId: unit.id, targetId: barbarian.id });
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

function compactYields(yields) {
  if (!yields) return undefined;
  return { food: Number(yields.food) || 0, prod: Number(yields.prod) || 0, sci: Number(yields.sci) || 0 };
}

// One of the side's own cities, for the `extra` block: its queue (item ids,
// first one in progress) and what it makes per turn.
function compactOwnCity(city) {
  const out = { id: city.id, name: city.name, q: city.q, r: city.r, pop: city.pop };
  const items = city.queue?.items;
  out.queue = Array.isArray(items) ? items.map(item => item.id) : [];
  out.progress = Number(city.queue?.progress) || 0;
  const yields = compactYields(city.yields);
  if (yields) out.yields = yields;
  if (Array.isArray(city.buildings)) out.buildings = [...city.buildings];
  return out;
}

function compactResearch(research) {
  if (!research) return null;
  return {
    current: research.current ?? null,
    progress: Number(research.progress) || 0,
    researched: [...(research.researched || [])],
  };
}

// The `extra` block, filtered to the deciding side: only its own cities
// (with their queues and yields) and only its own research. Whatever the
// caller passes for the other side never reaches the provider.
function ownEmpire(extra, teamKind) {
  const out = {};
  if (Number.isFinite(extra.turn)) out.turn = extra.turn;
  if (Number.isFinite(extra.era)) out.era = extra.era;
  if (Array.isArray(extra.cities)) {
    out.myCities = extra.cities.filter(city => city && city.owner === teamKind).map(compactOwnCity);
  }
  if (extra.research && typeof extra.research === 'object') {
    out.myResearch = compactResearch(extra.research[teamKind]);
  }
  if (Array.isArray(extra.availableTechs)) {
    out.availableTechs = extra.availableTechs.map(tech => ({ id: tech.id, name: tech.name, cost: tech.cost, era: tech.era }));
  }
  if (Number.isFinite(extra.science)) out.sciencePerTurn = extra.science;
  return out;
}

function compactSubject(gameState, subject) {
  if (subject.kind === 'city') {
    const city = getCities(gameState)?.find(candidate => candidate.id === subject.id);
    return { kind: 'city', id: subject.id, name: city?.name ?? null };
  }
  return { kind: subject.kind };
}

// The state a provider sees for one decision. Without `subject` (or for a
// unit) and without `extra`, the output is exactly the legacy shape. A city
// or research decision adds `subject` instead of `activeUnit`; `extra`
// (own cities' queues and yields, own research, available techs, era, turn)
// is spread in only when given, filtered to the deciding side.
export function serializeGameStateForAI({ gameState, unit, teamKind, legalActions, subject = null, extra = null }) {
  const unitDecision = !subject || subject.kind === 'unit';
  const serialized = {
    turn: gameState.turn,
    mode: gameState.matchMode,
    team: teamKind,
    ...(isWorld(gameState) ? { world: true } : {}),
  };
  if (unitDecision) serialized.activeUnit = compactUnit(unit);
  else serialized.subject = compactSubject(gameState, subject);
  Object.assign(serialized, {
    units: [...(gameState.humans || []), ...(gameState.bots || [])]
      .filter(candidate => candidate.alive)
      .map(compactUnit),
    cells: (gameState.mapCells || []).map(cell => {
      const out = { q: cell.q, r: cell.r, terrain: cell.terrain, owner: cell.owner };
      // Roads and improvements, only where there are some.
      if (cell.road) out.road = true;
      if (cell.improvement) out.improvement = cell.improvement;
      // M8: a resource on the hex (its yield goes to a city working it).
      if (cell.resource) out.resource = cell.resource;
      return out;
    }),
    legalActions,
  });
  const cities = getCities(gameState);
  if (cities) {
    serialized.cities = cities.map(city => ({
      id: city.id,
      owner: city.owner,
      name: city.name,
      q: city.q,
      r: city.r,
      pop: city.pop,
      // Siege attempts it can still take, and how many when it is whole.
      siegeLeft: siegeLeft(city, gameState.turn),
      siegeMax: siegeMax(city),
    }));
  }
  // M8: raiders and camps the side knows, only when the state has them.
  if (Array.isArray(gameState.barbarians)) {
    serialized.barbarians = gameState.barbarians
      .filter(raider => raider.alive !== false)
      .map(raider => ({ id: raider.id, kind: 'barbarian', unitType: raider.unitType || 'raider', q: raider.q, r: raider.r, hp: raider.hp, hpMax: raider.hpMax }));
  }
  if (Array.isArray(gameState.camps)) {
    // A camp out of sight is a memory (fogView marks it remembered): where
    // the side last saw it, with no HP it could know.
    serialized.camps = gameState.camps.map(camp => (camp.remembered
      ? { id: camp.id, q: camp.q, r: camp.r, remembered: true }
      : { id: camp.id, q: camp.q, r: camp.r, hp: camp.hp, hpMax: camp.hpMax }));
  }
  // The places the side knows and has not seen dealt with, and their two ways.
  if (Array.isArray(gameState.places)) {
    serialized.places = gameState.places.filter(isOpen).map(place => ({
      id: place.id,
      kind: place.kind,
      tale: place.tale,
      q: place.q,
      r: place.r,
      options: placeOptions(gameState, unit || { kind: teamKind }, place).map(({ choice, cost, gives, ok }) => ({ choice, cost, gives, ...(ok ? {} : { blocked: true }) })),
    }));
  }
  if (extra && typeof extra === 'object') Object.assign(serialized, ownEmpire(extra, teamKind));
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
// timeoutMs passes. The timer is always cleared. task(signal) gets an
// AbortSignal (when the runtime has AbortController) that fires on timeout,
// so a network provider can drop its request instead of leaving it open.
async function callWithTimeout(task, timeoutMs) {
  const abort = typeof AbortController === 'function' ? new AbortController() : null;
  const signal = abort ? abort.signal : undefined;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return task(signal);
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new ProviderTimeoutError());
      abort?.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => task(signal)), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const DEFAULT_BUDGET = Object.freeze({ maxCalls: 12, maxMs: 20000 });

function defaultNow() {
  return globalThis.performance?.now ? globalThis.performance.now() : new Date().getTime();
}

// One side's provider budget for one turn: at most maxCalls provider calls
// and maxMs milliseconds spent waiting on them. The controller asks
// canCall() before each call and records each one; once the budget is spent
// the remaining decisions go to the heuristic with source 'auto'. The
// counters double as the turn's stats (calls, ms, fallbacks, timeouts,
// auto).
export function createTurnBudget({ maxCalls = DEFAULT_BUDGET.maxCalls, maxMs = DEFAULT_BUDGET.maxMs, now = defaultNow } = {}) {
  const limitCalls = Number.isFinite(maxCalls) && maxCalls >= 0 ? Math.floor(maxCalls) : DEFAULT_BUDGET.maxCalls;
  const limitMs = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : DEFAULT_BUDGET.maxMs;
  const budget = {
    maxCalls: limitCalls,
    maxMs: limitMs,
    calls: 0,
    ms: 0,
    fallbacks: 0,
    timeouts: 0,
    auto: 0,
    now,
    canCall() {
      return budget.calls < budget.maxCalls && budget.maxMs - budget.ms >= 1;
    },
    remainingMs() {
      return Math.max(0, budget.maxMs - budget.ms);
    },
    record({ ms = 0, timeout = false, fallback = false } = {}) {
      budget.calls += 1;
      budget.ms += Math.max(0, Number(ms) || 0);
      if (timeout) budget.timeouts += 1;
      if (fallback) budget.fallbacks += 1;
    },
    overflow() {
      budget.auto += 1;
    },
    snapshot() {
      return { calls: budget.calls, ms: Math.round(budget.ms), fallbacks: budget.fallbacks, timeouts: budget.timeouts, auto: budget.auto, maxCalls: budget.maxCalls, maxMs: budget.maxMs };
    },
  };
  return budget;
}

function findUnit(gameState, id) {
  return getUnitById(gameState, id);
}

// getLegalActions({ gameState, unit, teamKind }) lists a unit's legal
// actions; the game passes the rules engine's generator (rules.js), which
// knows movement points. It defaults to getLegalUnitActions (one hex).
// budget (createTurnBudget, optional): caps provider calls and time for the
// side's turn; past it, decisions come from fallbackDecider with source
// 'auto' and reason 'budget'. A heuristic provider needs no budget.
export function createAIOpponentController({
  provider,
  fallbackDecider,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  getLegalActions = getLegalUnitActions,
  budget = null,
}) {
  const safeProvider = provider || { id: 'heuristic', decideTurn: async () => null };
  const safeFallback = fallbackDecider || (({ legalActions }) => legalActions.at(-1) || null);

  // One decision for a unit, a city's production or the side's research.
  // subject: { kind: 'unit' | 'city' | 'research', id }. legalActions: the
  // list to choose from (a unit's defaults to getLegalActions). extra: the
  // side's own empire for the provider (see serializeGameStateForAI).
  // Returns { source, action, legalActions, reason?, rationale? } where
  // source is the provider id, 'fallback' (timeout, error, illegal reply),
  // 'auto' (budget spent) or 'none' (nothing legal).
  async function decide({ gameState, subject = null, unit = null, teamKind, legalActions = null, extra = null }) {
    const kind = subject?.kind || 'unit';
    const actor = kind === 'unit' ? (unit || findUnit(gameState, subject?.id)) : null;
    const theSubject = subject || { kind: 'unit', id: actor?.id };
    const legal = legalActions || (kind === 'unit' && actor ? getLegalActions({ gameState, unit: actor, teamKind }) : []) || [];
    const fallback = (source, reason) => {
      const fallbackAction = normalizeAction(safeFallback({ gameState, unit: actor, teamKind, legalActions: legal, subject: theSubject }));
      let action = fallbackAction;
      if (!isLegalAction(fallbackAction, legal)) {
        action = kind === 'unit' ? legal.find(candidate => candidate.type === 'wait') || null : legal[0] || null;
      }
      return { source, reason, action, legalActions: legal };
    };

    if (!legal.length) {
      return { source: 'none', reason: 'No legal actions available.', action: null, legalActions: legal };
    }
    if (budget && !budget.canCall()) {
      budget.overflow();
      return fallback('auto', 'budget');
    }

    const started = budget ? budget.now() : 0;
    const limit = budget ? Math.min(timeoutMs, Math.max(1, budget.remainingMs())) : timeoutMs;
    let timedOut = false;
    let failed = false;
    try {
      const aiState = serializeGameStateForAI({ gameState, unit: actor, teamKind, legalActions: legal, subject: theSubject, extra });
      const rawAction = await callWithTimeout(
        signal => safeProvider.decideTurn(signal ? { gameState: aiState, legalActions: legal, signal } : { gameState: aiState, legalActions: legal }),
        limit,
      );
      const action = normalizeAction(rawAction);
      if (!isLegalAction(action, legal)) {
        failed = true;
        return fallback('fallback', 'Provider action is not legal for the current turn.');
      }
      const decision = { source: safeProvider.id || 'provider', action, legalActions: legal };
      const rationale = actionReasons.get(action) || null;
      if (rationale) decision.rationale = rationale;
      return decision;
    } catch (error) {
      failed = true;
      if (error instanceof ProviderTimeoutError) {
        timedOut = true;
        return fallback('fallback', 'timeout');
      }
      return fallback('fallback', error instanceof Error ? error.message : String(error));
    } finally {
      if (budget) budget.record({ ms: budget.now() - started, timeout: timedOut, fallback: failed });
    }
  }

  return {
    decide,
    async decideUnitAction({ gameState, unit, teamKind }) {
      return decide({ gameState, subject: { kind: 'unit', id: unit?.id }, unit, teamKind });
    },
  };
}

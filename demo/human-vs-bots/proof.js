// Proof snapshots and the reproducible state hash. Pure: the caller passes
// the timestamp and the anti-farm metadata, so the same match state always
// gives the same stateHash.

export const RULES_VERSION = '0.3';

// JSON with object keys sorted at every level; arrays keep their order.
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value === undefined ? null : value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

// 32-bit FNV-1a over the UTF-8 bytes, as 8 hex digits.
export function fnv1a(text) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(String(text))) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// The part of the match a hash commits to: the turn, who owns each hex,
// every living unit and every city. Lists are sorted so the order the game
// happened to store them in never changes the hash.
export function hashInput(state) {
  const cells = (state.mapCells || [])
    .map(cell => ({ q: cell.q, r: cell.r, owner: cell.owner || 'neutral', cityId: cell.cityId ?? null }))
    .sort((a, b) => a.r - b.r || a.q - b.q);
  const units = [...(state.humans || []), ...(state.bots || [])]
    .filter(unit => unit.alive)
    .map(unit => ({ id: unit.id, kind: unit.kind, unitType: unit.unitType, q: unit.q, r: unit.r, hp: unit.hp, hpMax: unit.hpMax }))
    .sort((a, b) => a.id - b.id);
  const cities = (state.cities || [])
    .map(city => ({
      id: city.id,
      owner: city.owner,
      name: city.name,
      q: city.q,
      r: city.r,
      pop: city.pop,
      buildings: [...(city.buildings || [])].sort(),
    }))
    .sort((a, b) => a.id - b.id);
  return { turn: state.turn, cells, units, cities };
}

export function stateHash(state) {
  return fnv1a(canonicalJson(hashInput(state)));
}

function territory(state, owner) {
  return (state.mapCells || []).filter(cell => cell.owner === owner).length;
}

function citiesOf(state, side) {
  return (state.cities || []).filter(city => city.owner === side);
}

function encodeBase64(text) {
  if (typeof globalThis.btoa === 'function') return globalThis.btoa(text);
  return Buffer.from(text, 'binary').toString('base64');
}

// One proof snapshot. Keeps every legacy field (proofInputHash included)
// and adds the seed, map size, rules version and stateHash.
export function buildProofSnapshot(state, { tag = 'turn', antiFarm = null, timestamp = null } = {}) {
  const humanTerritory = territory(state, 'human');
  const botTerritory = territory(state, 'bot');
  const humanCities = citiesOf(state, 'human');
  const botCities = citiesOf(state, 'bot');
  return {
    tag,
    turn: state.turn,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent?.provider,
    difficulty: state.selectedDifficulty,
    walletless: state.walletless,
    antiFarm,
    humansAlive: (state.humans || []).filter(u => u.alive).length,
    botsAlive: (state.bots || []).filter(u => u.alive).length,
    humanTerritory,
    botTerritory,
    humanCities: humanCities.length,
    botCities: botCities.length,
    humanPop: humanCities.reduce((sum, city) => sum + city.pop, 0),
    botPop: botCities.reduce((sum, city) => sum + city.pop, 0),
    seed: state.seed ?? null,
    mapSize: state.mapSize ?? null,
    rulesVersion: RULES_VERSION,
    stateHash: stateHash(state),
    timestamp,
    proofInputHash: encodeBase64(`${state.turn}|${humanTerritory}|${botTerritory}|${state.selectedAI}`),
  };
}

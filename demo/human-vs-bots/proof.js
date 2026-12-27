// Proof snapshots and the reproducible state hash. Pure: the caller passes
// the timestamp and the anti-farm metadata, so the same match state always
// gives the same stateHash.

import { besiegedNow, siegeLeft } from './rules.js';
import { eraIndex } from './tech-tree.js';
import { countWorks } from './terrain-work.js';
import { scoreBoard } from './victory.js';

// 0.5 (M5): movement points and multi-hex moves change which games are legal.
// 0.6 (M6): workers, roads (road to road costs 1 third), farms and mines; the
// hash commits to every improvement and every job in progress.
// 0.7 (M7): AI sides choose production and research through the legal-action
// engine (produce and research actions); difficulty is a disclosed production
// and science handicap on the bot side (no more per-model unit stats); proofs
// carry aiStats (provider calls, fallbacks, timeouts, auto = budget overflows,
// capped = unit orders past a unit's 3 provider asks).
// 0.8 (M8): combat through combat-model (terrain, rivers, support, counters,
// city, Ramparts, fortify and camp bonuses, counter damage, promotions,
// healing); resources on the map; raider camps and raiders. The hash commits
// to unit xp, level, attack, defence and fortify, to resources, to the
// production a cleared camp left in a city, and to every raider and camp.
// 0.9 (M9): matches end by Conquest, Dominion (60% held 3 turns), Science or
// the score at the turn limit (60/75/90 by map size; score = pop + 2 per
// tech + 3 per city + 10 per Beacon turn, fixed tie-break). The hash commits
// to the turn limit, the victory toggles and the dominion streaks;
// snapshots carry both scores and, once the match is over, its result.
// 0.10: units walk 3 hexes on foot and 6 on wheels (raiders 2) and see 3; an
// empty rival city is besieged before it falls (rules.js SIEGE). The hash
// commits to every siege under way: the turn of its last attempt and what the
// city has left.
// 0.11: one cycle for the browser and the simulator (ciclo.js) and a match can
// be played again from its orders (libro.js), so the hash commits to all that
// shapes what comes next: what each city builds and has stored, the moves each
// unit has left, what each side has seen, the dice, the next id and the mode
// (a world has no rival and no end).
// 0.12: the places of the island (lugares.js), an islet behind a fallen bridge
// and whatever lives on the island by itself. The hash commits to every place
// with its tale, what was chosen there and by whom, to what each side knows of
// them, and to the turns a unit has to stay where it is.
export const RULES_VERSION = '0.12';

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

function researchOf(state, side) {
  const research = state.research?.[side];
  const techs = [...(research?.researched || [])].sort();
  return { techs, current: research?.current ?? null, progress: research?.progress ?? 0, era: eraIndex(techs) };
}

function beaconOf(state, side) {
  const beacon = state.beacons?.[side];
  return beacon ? { cityId: beacon.cityId, turnsLeft: beacon.turnsLeft } : null;
}

// Provider usage per side (M7), copied for the snapshot. It is not part of
// the hash: how long a provider took never changes what was played.
function aiStatsOf(state) {
  const stats = state.aiStats;
  if (!stats) return undefined;
  const side = s => ({ calls: s?.calls || 0, fallbacks: s?.fallbacks || 0, timeouts: s?.timeouts || 0, auto: s?.auto || 0, capped: s?.capped || 0 });
  return { human: side(stats.human), bot: side(stats.bot) };
}

// What a side has seen and remembers, as one short text. cells: in a fixed order.
function memoryOf(fog, cells) {
  if (!fog) return null;
  let seen = '';
  for (const cell of cells) {
    const k = `${cell.q},${cell.r}`;
    seen += fog.seen.has(k) ? (fog.works?.[k] || '1') + (fog.camps?.[k]?.id ?? '') : '0';
  }
  const places = Object.entries(fog.places || {}).sort(([a], [b]) => a - b);
  return fnv1a(`${seen}|${places.map(([id, how]) => `${id}${how[0]}`).join(' ')}`);
}

// The part of the match a hash commits to: the turn, who owns each hex and
// what was built on it, every living unit and its job, every city and what it
// makes, each side's research and era, any transmitting Beacon, what each side
// has seen and the dice. Lists are sorted so the order the game happened to
// store them in never changes the hash.
export function hashInput(state) {
  const land = [...(state.mapCells || [])].sort((a, b) => a.r - b.r || a.q - b.q);
  // One word per hex: there are hundreds, and a match that is played again asks
  // for this once per turn.
  const cells = land.map(cell => `${cell.q},${cell.r}:${cell.owner || 'neutral'}:${cell.cityId ?? ''}:${cell.road ? 'r' : ''}:${cell.improvement ?? ''}:${cell.resource ?? ''}`).join(' ');
  const units = [...(state.humans || []), ...(state.bots || [])]
    .filter(unit => unit.alive)
    .map(unit => ({
      id: unit.id,
      kind: unit.kind,
      unitType: unit.unitType,
      q: unit.q,
      r: unit.r,
      hp: unit.hp,
      hpMax: unit.hpMax,
      atk: unit.atk ?? null,
      def: unit.def ?? null,
      xp: unit.xp || 0,
      level: unit.level || 1,
      fortified: !!unit.fortified,
      movesLeft: unit.acted ? 0 : unit.movesLeft ?? null,
      stays: unit.stays || 0,
      task: unit.task ? { improvement: unit.task.improvement, turnsLeft: unit.task.turnsLeft } : null,
      ...(unit.name ? { name: unit.name } : {}),
    }))
    .sort((a, b) => a.id - b.id);
  const barbarians = (state.barbarians || [])
    .filter(unit => unit.alive)
    .map(unit => ({
      id: unit.id,
      q: unit.q,
      r: unit.r,
      hp: unit.hp,
      hpMax: unit.hpMax ?? null,
      atk: unit.atk ?? null,
      def: unit.def ?? null,
      xp: unit.xp || 0,
      level: unit.level || 1,
      campId: unit.campId ?? null,
      homeUntil: unit.homeUntil ?? null,
    }))
    .sort((a, b) => a.id - b.id);
  const camps = (state.camps || [])
    .map(camp => ({ id: camp.id, q: camp.q, r: camp.r, hp: camp.hp, lastSpawnTurn: camp.lastSpawnTurn ?? null }))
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
      food: city.food || 0,
      queue: (city.queue?.items || []).map(item => item.id),
      progress: city.queue?.progress || 0,
      prodCarry: city.prodCarry || 0,
      prodBonus: city.prodBonus || 0,
      lastPlunderedTurn: city.lastPlunderedTurn ?? null,
      // A siege nobody kept up is over: it is the same as no siege.
      siege: besiegedNow(city, state.turn) ? { turn: city.siege.turn, left: siegeLeft(city, state.turn) } : null,
    }))
    .sort((a, b) => a.id - b.id);
  const research = { human: researchOf(state, 'human'), bot: researchOf(state, 'bot') };
  const beacons = { human: beaconOf(state, 'human'), bot: beaconOf(state, 'bot') };
  // M9: what decides how the match ends.
  const goals = {
    turnLimit: state.turnLimit ?? null,
    victories: state.victories ? { conquest: !!state.victories.conquest, dominion: !!state.victories.dominion, science: !!state.victories.science } : null,
    dominion: { human: state.dominion?.human || 0, bot: state.dominion?.bot || 0 },
  };
  // What is in nobody's sight and still decides how the match goes on.
  const hidden = {
    mode: state.mode || 'match',
    ...(state.world ? { world: state.world } : {}),
    nextId: state.nextId ?? null,
    dice: state.dice ?? null,
    planted: !!state.barbarianInfo?.planted,
    // What the player wrote on the land (obra.js).
    ...(state.signs?.length ? { signs: state.signs.map(({ q, r, text, side, flag }) => [q, r, side, flag ? 1 : 0, text]).sort() } : {}),
    scienceCarry: { human: state.scienceCarry?.human || 0, bot: state.scienceCarry?.bot || 0 },
    fog: { human: memoryOf(state.fog?.human, land), bot: memoryOf(state.fog?.bot, land) },
  };
  const places = [...(state.places || [])].sort((a, b) => a.id - b.id);
  const herds = [...(state.herds || [])].sort((a, b) => a.id - b.id);
  return { turn: state.turn, cells, units, cities, research, beacons, barbarians, camps, places, herds, goals, hidden };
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
// hash: the stateHash, when the caller has it already.
export function buildProofSnapshot(state, { tag = 'turn', antiFarm = null, timestamp = null, hash = stateHash(state) } = {}) {
  const humanTerritory = territory(state, 'human');
  const botTerritory = territory(state, 'bot');
  const humanCities = citiesOf(state, 'human');
  const botCities = citiesOf(state, 'bot');
  const scores = scoreBoard(state);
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
    mode: state.mode || 'match',
    techs: { human: researchOf(state, 'human').techs, bot: researchOf(state, 'bot').techs },
    era: { human: researchOf(state, 'human').era, bot: researchOf(state, 'bot').era },
    beacons: { human: beaconOf(state, 'human'), bot: beaconOf(state, 'bot') },
    works: { human: countWorks(state.mapCells, 'human'), bot: countWorks(state.mapCells, 'bot') },
    testFlags: state.testFlags?.length ? [...state.testFlags] : undefined,
    aiStats: aiStatsOf(state),
    handicap: state.handicap ? { ...state.handicap } : undefined,
    // M9: both scores every turn, the turn limit, and the result once the
    // match is over ({ winner, reason, turn }; winner null for a draw).
    score: { human: scores.human.total, bot: scores.bot.total },
    turnLimit: state.turnLimit ?? null,
    // A match ended from the menu has no winner; `ahead` names the side
    // leading on the score then (null when level).
    victory: state.victory ? {
      winner: state.victory.winner ?? null,
      reason: state.victory.reason,
      turn: state.victory.turn,
      ...(state.victory.reason === 'ended' ? { ahead: state.victory.ahead ?? null } : {}),
    } : null,
    rulesVersion: RULES_VERSION,
    stateHash: hash,
    timestamp,
    proofInputHash: encodeBase64(`${state.turn}|${humanTerritory}|${botTerritory}|${state.selectedAI}`),
  };
}

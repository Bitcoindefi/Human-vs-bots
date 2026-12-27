// The pure turn engine (M10: was headless.js). The browser game (game.js)
// takes its spawn placement and the handicapped science from here, and a
// headless heuristic-vs-heuristic match runs on it over the pure modules: mapgen,
// rules, empire, fog, tech-tree, terrain-work and ai-heuristic. No DOM and no clock; the
// only randomness is a generator seeded from the map seed, so the same seed
// always plays the same game. sim.test.mjs runs it to guard the rules
// engine; it follows the browser game's turn order (each side: cities, then
// units; then the turn closes and Beacons count down). Workers' jobs count
// down at the start of their side's city phase.
//
// M8: combat through combat-model (state.rules.combat), resources on the map
// from the start, and a barbarian phase after both sides each round (camps
// from turn 8, raiders on a cadence); resting units heal as the round closes.
//
// M9: every victory goes through victory.js, as in the browser: Conquest
// after each side's units and the raiders, then, as the round closes, the
// dominion streaks and Beacons advance and Science, Dominion and the score at
// the turn limit (60/75/90 by map size) are checked. match.reason says how
// the match ended.

import { generate } from './mapgen.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { addCity, applyAction, BARBARIAN, getLegalCityActions, getLegalResearchActions, healUnits, isOccupied, legalActionsFor, movePoints, refreshMoves } from './rules.js';
import { placeResourcesHex, rebuildBarbarianIndex, runBarbarianPhase } from './barbarians.js';
import {
  advanceBeacons,
  advanceCity,
  beaconTaken,
  claimCityTerritory,
  FOUND_MIN_DISTANCE,
  queueItem,
  refreshQueueOptions,
  startBeacon,
} from './empire.js';
import { advanceResearch, chooseBotResearch, createResearchState, eraIndex, getAvailableTechs, selectResearch, sightBonus } from './tech-tree.js';
import { fogView, seeAlong, updateFog } from './fog.js';
import { IMPROVEMENTS, isWorking, tickWork } from './terrain-work.js';
import {
  chooseCityBuild,
  chooseHeuristicAction,
  nearestUnseenHex,
  orderUnitsForAi,
  produceActionFor,
  researchActionFor,
} from './ai-heuristic.js';
import { createSeededRng } from './rng.js';
import { createAIOpponentController } from './ai-opponent.js';
import { evaluateVictory, nextDominion, turnLimitFor, victoryToggles } from './victory.js';

export const SIDES = ['human', 'bot'];

// Base unit stats (the browser game adds difficulty and model multipliers).
export const UNIT_STATS = Object.freeze({
  warrior: { hp: 95, atk: 16 },
  car: { hp: 130, atk: 23 },
  tank: { hp: 170, atk: 31 },
  robot: { hp: 120, atk: 20 },
  robot_mk2: { hp: 135, atk: 24 },
  sentinel: { hp: 165, atk: 30 },
  settler: { hp: 40, atk: 0 },
  worker: { hp: 40, atk: 0 },
});

const START_UNITS = { human: ['warrior', 'warrior', 'car'], bot: ['robot', 'robot', 'robot'] };
const STEPS_PER_UNIT = 8;

function rosterOf(state, side) {
  return side === 'human' ? state.humans : state.bots;
}

function occupied(state, q, r) {
  return isOccupied(state, q, r);
}

// walked: the events of the action just applied; its side remembers what the
// unit saw on the way, not only from where it stopped.
export function refreshFog(state, walked = null) {
  const along = {};
  for (const ev of walked || []) {
    if (ev.type !== 'moved' || !SIDES.includes(ev.side)) continue;
    const unit = rosterOf(state, ev.side).find(u => u.id === ev.unitId);
    if (!unit) continue;
    along[ev.side] ||= new Set();
    for (const k of seeAlong(state, ev.side, unit, ev.path)) along[ev.side].add(k);
  }
  const next = {};
  for (const side of SIDES) next[side] = updateFog(state, side, state.fog?.[side], along[side]);
  state.fog = next;
}

export function spawnUnit(state, side, unitType, q, r) {
  const stats = UNIT_STATS[unitType];
  const unit = {
    id: state.nextId++,
    kind: side,
    unitType,
    q,
    r,
    hp: stats.hp,
    hpMax: stats.hp,
    atk: stats.atk,
    mpMax: movePoints(unitType),
    movesLeft: movePoints(unitType),
    acted: false,
    alive: true,
  };
  rosterOf(state, side).push(unit);
  (side === 'human' ? state.humansByPos : state.botsByPos)[key(q, r)] = unit.id;
  return unit;
}

// A free land hex next to the city (never inside a rival city), else the
// city tile itself when empty (the game's availableSpawnHex).
export function spawnHex(state, city) {
  for (const [dq, dr] of HEX_DIRS) {
    const q = city.q + dq;
    const r = city.r + dr;
    const cell = state.mapByKey[key(q, r)];
    if (!cell || cell.terrain === 'water' || occupied(state, q, r)) continue;
    const other = state.cities.find(c => c.q === q && c.r === r);
    if (other && other.owner !== city.owner) continue;
    return { q, r };
  }
  return occupied(state, city.q, city.r) ? null : { q: city.q, r: city.r };
}

// The science a side keeps after a handicap multiplier, in whole points; the
// fraction carries over in state.scienceCarry to the next turn (like
// production does). The browser game applies the difficulty handicap with it.
export function scaleScience(state, side, science, multiplier = 1) {
  if (multiplier === 1) return science;
  const scaled = science * multiplier + (state.scienceCarry?.[side] || 0);
  const whole = Math.floor(scaled + 1e-9);
  state.scienceCarry = { ...state.scienceCarry, [side]: Math.max(0, scaled - whole) };
  return whole;
}

// The starting settler: 2 hexes from its capital, where the most room is
// (centre: the island centre, which breaks ties toward the middle).
export function settlerHex(state, city, centre) {
  const candidates = state.mapCells
    .filter(c => c.terrain !== 'water' && !occupied(state, c.q, c.r) && hexDistance(city.q, city.r, c.q, c.r) === 2)
    .map(c => {
      const room = HEX_DIRS
        .map(([dq, dr]) => state.mapByKey[key(c.q + dq, c.r + dr)])
        .filter(n => n && n.terrain !== 'water')
        .filter(n => state.cities.every(other => hexDistance(other.q, other.r, n.q, n.r) >= FOUND_MIN_DISTANCE))
        .length;
      return { c, room, centre: hexDistance(c.q, c.r, centre.q, centre.r) };
    })
    .sort((a, b) => (b.room - a.room) || (a.centre - b.centre));
  return candidates[0]?.c || spawnHex(state, city);
}

// A fresh match: { state, rng, founded, foundedBy, improved, improvedBy }
// where founded counts cities founded by settlers per side, improved counts
// finished roads, farms and mines per side, and the *By[turn] maps snapshot
// them. opts.barbarians (default true) turns raiders and camps on;
// match.barbs counts what they did.
// opts.victories: the victory toggles (all on by default); opts.turnLimit:
// turns before the score decides (default by map size; 0 turns it off).
// opts.styles: how each side's heuristic plays; opts.handicap: what the bot
// side's production and science are multiplied by, as the browser game does
// with the difficulty (DIFFICULTY_HANDICAP).
export function createMatch(seed, size = 'standard', { barbarians = true, difficulty = 'normal', victories = null, turnLimit = undefined, styles = null, handicap = 1 } = {}) {
  const map = generate(seed, size);
  const mapCells = map.cells.map(({ q, r, terrain }) => ({ q, r, terrain, owner: 'neutral' }));
  const mapByKey = {};
  for (const cell of mapCells) mapByKey[key(cell.q, cell.r)] = cell;
  const state = {
    seed: map.usedSeed,
    mapSize: map.size,
    turn: 1,
    mapCells,
    mapByKey,
    humans: [],
    bots: [],
    humansByPos: {},
    botsByPos: {},
    cities: [],
    cityByPos: {},
    research: { human: createResearchState(), bot: createResearchState() },
    sightBonus: { human: 0, bot: 0 },
    beacons: { human: null, bot: null },
    rules: { improvements: IMPROVEMENTS, combat: true },
    barbarians: [],
    barbariansByPos: {},
    camps: [],
    campsByPos: {},
    barbarianInfo: { planted: false },
    nextId: 1,
    fog: null,
    dominion: { human: 0, bot: 0 },
    scienceWinner: null,
    victories: victoryToggles(victories),
    turnLimit: turnLimit === undefined ? turnLimitFor(map.size) : turnLimit || null,
  };
  for (const side of SIDES) addCity(state, side, map.capitals[side].q, map.capitals[side].r, { capital: true, foundedTurn: 0 });
  placeResourcesHex(state);
  rebuildBarbarianIndex(state);
  const land = mapCells.filter(c => c.terrain !== 'water');
  const centre = {
    q: Math.round(land.reduce((s, c) => s + c.q, 0) / land.length),
    r: Math.round(land.reduce((s, c) => s + c.r, 0) / land.length),
  };
  for (const side of SIDES) {
    const capital = state.cities.find(c => c.owner === side);
    const spot = settlerHex(state, capital, centre);
    if (spot) spawnUnit(state, side, 'settler', spot.q, spot.r);
    for (const unitType of START_UNITS[side]) {
      const at = spawnHex(state, capital);
      if (at) spawnUnit(state, side, unitType, at.q, at.r);
    }
  }
  refreshFog(state);
  return {
    state,
    rng: createSeededRng(`${state.seed}:play`),
    founded: { human: 0, bot: 0 },
    foundedBy: {},
    improved: { human: 0, bot: 0 },
    improvedBy: {},
    barbarians,
    difficulty,
    styles: { human: 'balanced', bot: 'balanced', ...styles },
    handicap,
    barbs: { camps: 0, spawned: 0, cleared: { human: 0, bot: 0 }, plundered: 0, kills: 0, lost: 0, firstCampTurn: null, raiderSteps: [] },
    winner: null,
    reason: null,
    over: false,
  };
}

// Every hex either side sees right now (camps are planted outside them).
function seenNow(state) {
  const out = new Set();
  for (const side of SIDES) for (const k of state.fog?.[side]?.visible || []) out.add(k);
  return out;
}

// The barbarian phase (M8): camps and raiders, then the fog. Tallies what
// happened in match.barbs (raiderSteps: for each raider move, the distance to
// its target city before and after).
export function runBarbarians(match) {
  const { state } = match;
  if (!match.barbarians) return [];
  const tally = match.barbs;
  const events = runBarbarianPhase(state, {
    turn: state.turn,
    mapSize: state.mapSize,
    difficulty: match.difficulty,
    avoid: seenNow(state),
    onAction: (action, evs, unit) => {
      if (action.type === 'move') {
        const moved = evs.find(ev => ev.type === 'moved');
        if (moved && tally.raiderSteps.length < 400) tally.raiderSteps.push({ turn: state.turn, unitId: unit.id, from: moved.from, to: moved.to });
      }
    },
  });
  for (const ev of events) {
    if (ev.type === 'camp_founded') {
      tally.camps += 1;
      if (tally.firstCampTurn == null) tally.firstCampTurn = state.turn;
    } else if (ev.type === 'raider_spawned') tally.spawned += 1;
    else if (ev.type === 'plundered') tally.plundered += 1;
    else if (ev.type === 'destroyed' && ev.side !== BARBARIAN) tally.lost += 1;
  }
  refreshFog(state);
  return events;
}

// Kills of raiders and camps cleared by the sides, from rules events.
function tallyBarbarianEvents(match, events) {
  for (const ev of events) {
    if (ev.type === 'camp_cleared' && match.barbs.cleared[ev.side] != null) match.barbs.cleared[ev.side] += 1;
    if (ev.type === 'destroyed' && ev.side === BARBARIAN) match.barbs.kills += 1;
  }
}

// After research completes: new production options, sight and fog.
function afterResearch(state, side) {
  const researched = state.research[side].researched;
  for (const city of state.cities.filter(c => c.owner === side)) Object.assign(city, refreshQueueOptions(city, researched));
  state.sightBonus = { ...state.sightBonus, [side]: sightBonus(researched) };
  refreshFog(state);
}

// pick: false leaves the research idle once a tech completes (the overflow
// stays in progress), so an AI controller can choose the next one.
function runResearch(state, side, science, { pick = true } = {}) {
  const ensure = () => {
    const research = state.research[side];
    if (research.current || !pick) return;
    const choice = chooseBotResearch(research, 'balanced');
    if (choice) state.research[side] = selectResearch(research, choice);
  };
  ensure();
  let step = advanceResearch(state.research[side], science);
  state.research[side] = step.state;
  let done = step.completed.length;
  for (let guard = 0; guard < 20 && step.completed.length && pick; guard++) {
    ensure();
    step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done += step.completed.length;
  }
  ensure();
  if (done) afterResearch(state, side);
}

// One side's cities: workers' jobs advance, then queue the AI build when
// idle, grow, produce, spawn units, light a Beacon, then research.
// opts.autoBuild: false leaves idle queues empty (an AI controller already
// chose); opts.pickResearch: false leaves research idle after a completion.
export function runCityPhase(match, side, { autoBuild = true, pickResearch = true } = {}) {
  const { state } = match;
  for (const ev of tickWork(state, side)) if (ev.type === 'improved') match.improved[side] += 1;
  const own = state.cities.filter(c => c.owner === side);
  const multiplier = side === 'bot' ? match.handicap ?? 1 : 1;
  let science = 0;
  for (const city of own) {
    if (autoBuild && city.queue.items.length === 0) {
      const pick = chooseCityBuild({ city, side, cities: state.cities, units: rosterOf(state, side), beacons: state.beacons, turn: state.turn });
      const queued = queueItem(city, pick, { beaconTaken: beaconTaken(state.beacons, state.cities, side) });
      if (queued.ok) city.queue = queued.city.queue;
    }
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier: multiplier });
    science += result.economy.totalYields.sci;
    Object.assign(city, result.city);
    claimCityTerritory(state.mapByKey, city);
    for (const item of result.completed) {
      if (item.kind === 'unit') {
        const at = spawnHex(state, city);
        if (at) spawnUnit(state, side, item.unitType, at.q, at.r);
        else {
          city.queue.items.unshift({ ...item });
          city.queue.progress = item.cost;
        }
      } else if (item.kind === 'project' && item.id === 'beacon') {
        state.beacons = startBeacon(state.beacons, side, city.id);
      }
    }
  }
  refreshFog(state);
  runResearch(state, side, scaleScience(state, side, science, multiplier), { pick: pickResearch });
}

// One side's units, each asked until it has acted (STEPS_PER_UNIT at most),
// every decision read from the side's fogView and applied by rules.js. A
// worker busy on a job keeps at it without being asked.
export function runUnits(match, side) {
  const { state, rng } = match;
  for (const unit of rosterOf(state, side).filter(u => u.alive)) {
    if (isWorking(unit)) {
      applyAction(state, { type: 'wait', unitId: unit.id }, side);
      continue;
    }
    for (let step = 0; step < STEPS_PER_UNIT && unit.alive && !unit.acted; step++) {
      const view = fogView(state, side, state.fog[side]);
      const explore = nearestUnseenHex(unit, state.mapCells, state.fog[side].seen);
      const legal = legalActionsFor(view, unit, side, { goals: explore ? [explore] : [] });
      const action = chooseHeuristicAction(unit, side, legal, view, { style: match.styles[side], rng, explore });
      if (!action) break;
      const result = applyAction(state, action, side);
      if (!result.ok) break;
      for (const ev of result.events) if (ev.type === 'founded') match.founded[side] += 1;
      tallyBarbarianEvents(match, result.events);
      refreshFog(state, result.events);
    }
    if (unit.alive && !unit.acted) applyAction(state, { type: 'wait', unitId: unit.id }, side);
  }
}

// The match result now (victory.js), or null.
function verdict(state) {
  return evaluateVictory(state, { victories: state.victories, turnLimit: state.turnLimit });
}

// Records a result (the first one only); true when the match is over.
function settle(match) {
  const result = verdict(match.state);
  if (!result) return false;
  finish(match, result.winner ?? 'draw', result.reason, result.turn);
  return true;
}

// One full round. Returns the winner ('human', 'bot', 'draw') or null.
// keepPlaying: record the first win (match.winner, match.winnerTurn) but
// play the whole round anyway, so a simulation can run past a victory.
export function playRound(match, { keepPlaying = false } = {}) {
  const { state } = match;
  for (const side of SIDES) {
    runCityPhase(match, side);
    runUnits(match, side);
    if (settle(match) && !keepPlaying) return match.winner;
  }
  runBarbarians(match);
  if (settle(match) && !keepPlaying) return match.winner;
  return closeRound(match);
}

// ---- AI-controlled rounds (M7) -------------------------------------------
// The browser game's M7 turn order for an AI side: research if idle, a
// produce decision for every city with an empty queue, the city phase (and
// a research decision whenever a tech completes), then the units, those next
// to an enemy first, then settlers, then the rest. Every decision comes from
// an AI controller (ai-opponent.js createAIOpponentController) and is applied
// through rules.applyAction. match.ai counts decisions by source and every
// application that failed (`illegal`).

function aiTally(match) {
  if (!match.ai) match.ai = { decisions: 0, illegal: 0, failures: [], bySource: {}, byKind: {}, local: {} };
  return match.ai;
}

async function decideAndApply(match, side, controller, request) {
  const { state } = match;
  const decision = await controller.decide({ teamKind: side, ...request });
  const tally = aiTally(match);
  tally.decisions += 1;
  tally.bySource[decision.source] = (tally.bySource[decision.source] || 0) + 1;
  const kind = request.subject?.kind || 'unit';
  tally.byKind[kind] = (tally.byKind[kind] || 0) + 1;
  if (!decision.action) return { decision, result: null };
  const result = applyAction(state, decision.action, side);
  if (!result.ok) {
    tally.illegal += 1;
    if (tally.failures.length < 10) tally.failures.push({ turn: state.turn, side, action: decision.action, reason: result.reason, source: decision.source });
  }
  return { decision, result };
}

// The side's own empire for the provider (serializeGameStateForAI extra).
export function empireExtra(state, side) {
  return {
    turn: state.turn,
    era: eraIndex(state.research[side].researched),
    cities: state.cities.filter(city => city.owner === side),
    research: { [side]: state.research[side] },
    availableTechs: getAvailableTechs(state.research[side]),
  };
}

// Research decisions while the side is idle; overflow from the last tech is
// already in progress, so each pick may complete at once (then pick again).
async function decideResearch(match, side, controller) {
  const { state } = match;
  const done = [];
  for (let guard = 0; guard < 20 && !state.research[side].current; guard++) {
    const legalActions = getLegalResearchActions(state, side);
    if (!legalActions.length) break;
    const view = fogView(state, side, state.fog[side]);
    const { result } = await decideAndApply(match, side, controller, {
      gameState: view,
      subject: { kind: 'research', id: side },
      legalActions,
      extra: empireExtra(state, side),
    });
    if (!result?.ok) break;
    const step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done.push(...step.completed);
  }
  if (done.length) afterResearch(state, side);
}

async function decideProduction(match, side, controller) {
  const { state } = match;
  for (const city of state.cities.filter(c => c.owner === side)) {
    if (city.queue.items.length) continue;
    const legalActions = getLegalCityActions(state, city);
    if (!legalActions.length) continue;
    await decideAndApply(match, side, controller, {
      gameState: fogView(state, side, state.fog[side]),
      subject: { kind: 'city', id: city.id },
      legalActions,
      extra: empireExtra(state, side),
    });
  }
}

// As in the browser: a unit asks the side's controller at most
// PROVIDER_CALLS_PER_UNIT times a turn, then the local heuristic controller
// decides ('cap'); a worker on a job asks only the local controller whether
// to keep working ('work'), and may leave the job when a threat is near.
export const PROVIDER_CALLS_PER_UNIT = 3;

async function controlledUnits(match, side, controller, local) {
  const { state } = match;
  const roster = rosterOf(state, side).filter(u => u.alive);
  const ordered = orderUnitsForAi(roster, side, fogView(state, side, state.fog[side]));
  const tally = aiTally(match);
  for (const unit of ordered) {
    if (!unit.alive) continue;
    for (let step = 0; step < STEPS_PER_UNIT && unit.alive && !unit.acted; step++) {
      const view = fogView(state, side, state.fog[side]);
      const why = isWorking(unit) ? 'work' : step >= PROVIDER_CALLS_PER_UNIT ? 'cap' : null;
      const { decision, result } = await decideAndApply(match, side, why ? local : controller, {
        gameState: view,
        subject: { kind: 'unit', id: unit.id },
        unit,
        extra: why ? null : empireExtra(state, side),
      });
      if (why && decision.action) tally.local[why] = (tally.local[why] || 0) + 1;
      if (!decision.action || !result?.ok) break;
      for (const ev of result.events) if (ev.type === 'founded') match.founded[side] += 1;
      tallyBarbarianEvents(match, result.events);
      refreshFog(state, result.events);
    }
    if (unit.alive && !unit.acted) applyAction(state, { type: 'wait', unitId: unit.id }, side);
  }
}

// The heuristic answers for every subject (the controller's fallback and a
// free stand-in provider): unit orders from chooseHeuristicAction, builds
// from chooseCityBuild, research from chooseBotResearch.
export function heuristicDecider(match, side) {
  const { state, rng } = match;
  return ({ legalActions, subject, unit }) => {
    if (subject?.kind === 'city') {
      const city = state.cities.find(c => c.id === subject.id);
      const pick = city ? chooseCityBuild({ city, side, cities: state.cities, units: rosterOf(state, side), beacons: state.beacons, turn: state.turn }) : null;
      return produceActionFor(legalActions, pick);
    }
    if (subject?.kind === 'research') return researchActionFor(legalActions, chooseBotResearch(state.research[side], 'balanced'));
    const actor = unit || rosterOf(state, side).find(u => u.id === subject?.id);
    if (!actor) return null;
    const view = fogView(state, side, state.fog[side]);
    const explore = nearestUnseenHex(actor, state.mapCells, state.fog[side].seen);
    return chooseHeuristicAction(actor, side, legalActions, view, { style: match.styles[side], rng, explore });
  };
}

// The unit legal-action generator an AI controller should use: the rules
// engine's, read from the side's fogView, with the nearest unseen hex as a goal.
export function legalUnitActionsFor(match) {
  const { state } = match;
  return ({ gameState, unit, teamKind }) => {
    const explore = nearestUnseenHex(unit, state.mapCells, state.fog[teamKind].seen);
    return legalActionsFor(gameState, unit, teamKind, { goals: explore ? [explore] : [] });
  };
}

// The local controller of a side: the heuristic as its provider, no budget.
// It decides for units past their provider asks and for working workers.
export function localControllerFor(match, side) {
  const decide = heuristicDecider(match, side);
  return createAIOpponentController({
    provider: {
      id: 'heuristic',
      decideTurn: async ({ gameState, legalActions }) => {
        const subject = gameState?.subject || { kind: 'unit', id: gameState?.activeUnit?.id };
        return decide({ subject, legalActions });
      },
    },
    fallbackDecider: decide,
    getLegalActions: legalUnitActionsFor(match),
  });
}

// One round with every decision made by controllerFor(side, match) (a new
// controller per side per turn, so a turn budget can start fresh), in the
// browser's M7 turn order and with its per-unit provider cap.
export async function playControlledRound(match, { controllerFor, keepPlaying = false } = {}) {
  const { state } = match;
  for (const side of SIDES) {
    const controller = controllerFor(side, match);
    await decideResearch(match, side, controller);
    await decideProduction(match, side, controller);
    runCityPhase(match, side, { autoBuild: false, pickResearch: false });
    await decideResearch(match, side, controller);
    await controlledUnits(match, side, controller, localControllerFor(match, side));
    if (settle(match) && !keepPlaying) return match.winner;
  }
  runBarbarians(match);
  if (settle(match) && !keepPlaying) return match.winner;
  return closeRound(match);
}

function closeRound(match) {
  const { state } = match;
  if (state.rules?.combat) for (const side of SIDES) healUnits(state, side);
  for (const unit of [...state.humans, ...state.bots]) if (unit.alive) refreshMoves(unit);
  match.foundedBy[state.turn] = { ...match.founded };
  match.improvedBy[state.turn] = { ...match.improved };
  state.turn += 1;
  state.dominion = nextDominion(state);
  const beacons = advanceBeacons(state.beacons, state.cities);
  state.beacons = beacons.beacons;
  if (beacons.winners.length && !state.scienceWinner) state.scienceWinner = beacons.winners.length > 1 ? 'draw' : beacons.winners[0];
  settle(match);
  return match.over ? match.winner : null;
}

// winnerTurn is the turn victory.js reports, the one the browser shows on
// the end card and puts in the proof: a score ending reports the turn limit
// (the last turn played), not the turn counter after it closed.
function finish(match, winner, reason = null, turn = null) {
  if (!match.over) {
    match.winner = winner;
    match.reason = reason;
    match.winnerTurn = turn ?? match.state.turn;
    match.over = true;
  }
  return true;
}

export function runMatch(seed, turns, size = 'standard') {
  const match = createMatch(seed, size);
  for (let t = 0; t < turns && !match.over; t++) playRound(match);
  return match;
}

// Problems with the board, as strings (empty when everything holds).
export function boardProblems(state) {
  const problems = [];
  const seen = new Map();
  for (const side of SIDES) {
    const byPos = side === 'human' ? state.humansByPos : state.botsByPos;
    const alive = rosterOf(state, side).filter(u => u.alive);
    if (Object.keys(byPos).length !== alive.length) problems.push(`${side} byPos has ${Object.keys(byPos).length} entries for ${alive.length} units`);
    for (const unit of alive) {
      const k = key(unit.q, unit.r);
      if (byPos[k] !== unit.id) problems.push(`${side} unit ${unit.id} at ${k} missing from byPos`);
      if (seen.has(k)) problems.push(`units ${seen.get(k)} and ${unit.id} share ${k}`);
      seen.set(k, unit.id);
      const cell = state.mapByKey[k];
      if (!cell || cell.terrain === 'water') problems.push(`unit ${unit.id} stands on ${cell ? 'water' : 'no hex'} at ${k}`);
    }
  }
  // M8: raiders keep their own index, never share a hex with a unit or
  // another raider, never stand on water or in a city; a camp holds at most
  // its raider and never a unit.
  const raiders = (state.barbarians || []).filter(u => u.alive);
  const byPos = state.barbariansByPos || {};
  if (Object.keys(byPos).length !== raiders.length) problems.push(`barbariansByPos has ${Object.keys(byPos).length} entries for ${raiders.length} raiders`);
  for (const unit of raiders) {
    const k = key(unit.q, unit.r);
    if (byPos[k] !== unit.id) problems.push(`raider ${unit.id} at ${k} missing from barbariansByPos`);
    if (seen.has(k)) problems.push(`raider ${unit.id} shares ${k} with ${seen.get(k)}`);
    seen.set(k, unit.id);
    const cell = state.mapByKey[k];
    if (!cell || cell.terrain === 'water') problems.push(`raider ${unit.id} stands on ${cell ? 'water' : 'no hex'} at ${k}`);
    if (state.cities.some(c => c.q === unit.q && c.r === unit.r)) problems.push(`raider ${unit.id} stands in a city at ${k}`);
  }
  for (const camp of state.camps || []) {
    const k = key(camp.q, camp.r);
    const cell = state.mapByKey[k];
    if (!cell || cell.terrain === 'water') problems.push(`camp ${camp.id} on ${cell ? 'water' : 'no hex'} at ${k}`);
    if (state.humansByPos[k] != null || state.botsByPos[k] != null) problems.push(`a unit stands on camp ${camp.id} at ${k}`);
  }
  for (let i = 0; i < state.cities.length; i++) {
    for (let j = i + 1; j < state.cities.length; j++) {
      const a = state.cities[i];
      const b = state.cities[j];
      if (hexDistance(a.q, a.r, b.q, b.r) < FOUND_MIN_DISTANCE) problems.push(`cities ${a.id} and ${b.id} are within 2`);
    }
  }
  return problems;
}

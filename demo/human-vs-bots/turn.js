// The simulator: whole matches with nobody at the page, for the tests and to
// measure the rules. Everything a match does is in ciclo.js, the same for the
// browser; this file only plays the person's part with the built-in AI, counts
// what happened and checks the board. No DOM and no clock; the only randomness
// is seeded from the map seed, so the same seed always plays the same game.

import {
  beginMatch,
  heuristicAnswer,
  moveUnits,
  newMatch,
  pickBuilds,
  play,
  requestFor,
  round,
  SIDES,
} from './ciclo.js';
import { BARBARIAN } from './rules.js';
import { FOUND_MIN_DISTANCE } from './empire.js';
import { hexDistance, key } from './hex.js';
import { createSeededRng } from './rng.js';
import { isBridge } from './terrain-work.js';
import { createAIOpponentController } from './ai-opponent.js';

export { refreshFog } from './ciclo.js';

// Counts what the tests ask about, from the news of the match.
function tally(match) {
  match.founded = { human: 0, bot: 0 };
  match.foundedBy = {}; // turn -> how many each side had founded when it closed
  match.improved = { human: 0, bot: 0 };
  match.improvedBy = {};
  match.barbs = { camps: 0, spawned: 0, cleared: { human: 0, bot: 0 }, plundered: 0, kills: 0, lost: 0, firstCampTurn: null, raiderSteps: [] };
  const { barbs, state } = match;
  match.tell = (news, data) => {
    for (const ev of data?.events && news !== 'played' && news !== 'raider' ? data.events : []) {
      if (ev.type === 'founded') match.founded[ev.side] += 1;
      else if (ev.type === 'improved') match.improved[ev.side] += 1;
      else if (ev.type === 'camp_founded') {
        barbs.camps += 1;
        barbs.firstCampTurn ??= state.turn;
      } else if (ev.type === 'raider_spawned') barbs.spawned += 1;
      else if (ev.type === 'plundered') barbs.plundered += 1;
      else if (ev.type === 'camp_cleared' && barbs.cleared[ev.side] != null) barbs.cleared[ev.side] += 1;
      else if (ev.type === 'destroyed' && ev.side === BARBARIAN) barbs.kills += 1;
      else if (ev.type === 'destroyed' && data.by === 'barbarian') barbs.lost += 1;
    }
    if (news === 'raider' && data.action.type === 'move' && barbs.raiderSteps.length < 400) {
      const moved = data.events.find(ev => ev.type === 'moved');
      if (moved) barbs.raiderSteps.push({ turn: state.turn, unitId: data.unit.id, from: moved.from, to: moved.to });
    } else if (news === 'turn') {
      match.foundedBy[state.turn - 1] = { ...match.founded };
      match.improvedBy[state.turn - 1] = { ...match.improved };
    }
  };
}

// A fresh match. opts: the choices of ciclo.choicesFor, except that the
// handicap is 1 unless one is given; styles: how each side's AI plays.
export function createMatch(seed, size = 'standard', { styles = null, handicap = 1, ...choices } = {}) {
  const match = newMatch({ ...choices, seed, size, handicap, self: styles?.human ?? 'balanced', rival: styles?.bot ?? choices.rival ?? 'balanced' });
  tally(match);
  beginMatch(match);
  return match;
}

// The person's turn, played by the built-in AI: something to build in every
// idle city and an order for every unit, given like a person gives them.
export function playPerson(match, side = 'human') {
  // The person's own luck: the match's dice belong to the machine.
  match.hand ||= createSeededRng(`${match.state.seed}:hand`);
  const answer = ask => heuristicAnswer(match, ask, match.hand);
  play(match, pickBuilds(match, side, { asPerson: true }), answer);
  play(match, moveUnits(match, side, { asPerson: true }), answer);
}

// One full round. Returns the winner ('human', 'bot', 'draw') or null.
// keepPlaying: record the first win (match.winner, match.winnerTurn) but
// play the whole round anyway, so a simulation can run past a victory.
export function playRound(match, { keepPlaying = false } = {}) {
  match.runsOn = keepPlaying;
  if (match.hands.human === 'person') playPerson(match);
  play(match, round(match));
  return match.over ? match.winner : null;
}

// ---- Rounds with an AI controller (ai-opponent.js) ----------------------------
// Every decision of both sides comes from a controller, as in the browser when
// a language model plays. match.ai counts decisions by source and every
// application that failed (`illegal`).

export function heuristicDecider(match, side) {
  return ({ legalActions, subject, unit, gameState }) => heuristicAnswer(match, {
    side,
    kind: subject?.kind || 'unit',
    id: subject?.id,
    unit,
    view: gameState,
    legal: legalActions,
  });
}

// One round with every decision made by controllerFor(side, match) (a new
// controller per side per turn, so a turn budget can start fresh). What never
// goes to a provider (ask.local) is answered by the built-in AI.
export async function playControlledRound(match, { controllerFor, keepPlaying = false } = {}) {
  match.runsOn = keepPlaying;
  match.hands.human = 'ai';
  match.ai ||= { decisions: 0, illegal: 0, failures: [], bySource: {}, byKind: {}, local: {} };
  const count = (bag, k) => { bag[k] = (bag[k] || 0) + 1; };
  const controllers = {};
  const moves = round(match);
  let step = moves.next();
  let last = null;
  while (!step.done) {
    const { ask, turnOf, after, ok, action } = step.value;
    let answer;
    if (turnOf) {
      controllers[turnOf] = controllerFor(turnOf, match);
    } else if (ask) {
      const controller = ask.local
        ? createAIOpponentController({ provider: { id: 'heuristic', decideTurn: async () => heuristicAnswer(match, ask) } })
        : controllers[ask.side];
      last = await controller.decide(requestFor(match, ask));
      match.ai.decisions += 1;
      count(match.ai.bySource, last.source);
      count(match.ai.byKind, ask.kind);
      if (ask.local && last.action) count(match.ai.local, ask.local);
      answer = last.action;
    } else if (after && action && !ok) {
      match.ai.illegal += 1;
      if (match.ai.failures.length < 10) match.ai.failures.push({ turn: match.state.turn, side: after.side, action, source: last.source });
    }
    step = moves.next(answer);
  }
  return match.over ? match.winner : null;
}

// Problems with the board, as strings (empty when everything holds).
export function boardProblems(state) {
  const problems = [];
  const seen = new Map();
  for (const side of SIDES) {
    const byPos = side === 'human' ? state.humansByPos : state.botsByPos;
    const alive = (side === 'human' ? state.humans : state.bots).filter(u => u.alive);
    if (Object.keys(byPos).length !== alive.length) problems.push(`${side} byPos has ${Object.keys(byPos).length} entries for ${alive.length} units`);
    for (const unit of alive) {
      const k = key(unit.q, unit.r);
      if (byPos[k] !== unit.id) problems.push(`${side} unit ${unit.id} at ${k} missing from byPos`);
      if (seen.has(k)) problems.push(`units ${seen.get(k)} and ${unit.id} share ${k}`);
      seen.set(k, unit.id);
      const cell = state.mapByKey[k];
      if (!cell || (cell.terrain === 'water' && !isBridge(cell))) problems.push(`unit ${unit.id} stands on ${cell ? 'water' : 'no hex'} at ${k}`);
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
    if (!cell || (cell.terrain === 'water' && !isBridge(cell))) problems.push(`raider ${unit.id} stands on ${cell ? 'water' : 'no hex'} at ${k}`);
    if (state.cities.some(c => c.q === unit.q && c.r === unit.r)) problems.push(`raider ${unit.id} stands in a city at ${k}`);
  }
  for (const camp of state.camps || []) {
    const k = key(camp.q, camp.r);
    const cell = state.mapByKey[k];
    if (!cell || cell.terrain === 'water') problems.push(`camp ${camp.id} on ${cell ? 'water' : 'no hex'} at ${k}`);
    if (state.humansByPos[k] != null || state.botsByPos[k] != null) problems.push(`a unit stands on camp ${camp.id} at ${k}`);
  }
  // One place to a hex, on land one can stand next to; a bridge is on the water.
  const placed = new Set();
  for (const place of state.places || []) {
    const k = key(place.q, place.r);
    if (placed.has(k)) problems.push(`two places at ${k}`);
    placed.add(k);
    if ((state.mapByKey[k]?.terrain === 'water') !== (place.kind === 'bridge')) problems.push(`${place.kind} ${place.id} on ${state.mapByKey[k]?.terrain} at ${k}`);
    if (state.cities.some(city => city.q === place.q && city.r === place.r)) problems.push(`place ${place.id} under a city at ${k}`);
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

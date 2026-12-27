// Victory and pacing (M9). Pure: no DOM, no clock, no randomness. ciclo.js asks
// evaluateVictory after every action and when a turn closes.
//
// Four ways a match ends:
//  - Conquest: a side with no city and no living settler is out.
//  - Science: a Beacon kept transmitting for BEACON_TURNS completed turns.
//  - Dominion: DOMINION_SHARE of the land inside one side's city borders,
//    held for DOMINION_HOLD_TURNS completed turns.
//  - Score: when the turn limit has been played, the higher score wins
//    (pop + 2 per tech + 3 per city + 10 per Beacon turn transmitted), with a
//    fixed tie-break order and a draw only when every step is level.
// Victory toggles come from setup-model normalizeGameSetup; a disabled
// victory never fires. Score at the limit is always on: it is what makes
// every match end.

import { normalizeGameSetup } from '../engine/setup-model.js';
import {
  BEACON_TURNS,
  bordersShare,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  dominionWinner,
  isSideEliminated,
  updateDominionStreaks,
} from './empire.js';
import { isWorld } from './mundo.js';
import { ERAS } from './tech-tree.js';

export const SIDES = Object.freeze(['human', 'bot']);

// Turns per map size (owner decision pending: the plan's proposed default).
export const TURN_LIMITS = Object.freeze({ small: 60, standard: 75, large: 90 });

export const SCORE_WEIGHTS = Object.freeze({ pop: 1, tech: 2, city: 3, beaconTurn: 10 });

export const VICTORY_IDS = Object.freeze(['conquest', 'dominion', 'science']);

export const REASON_LABELS = Object.freeze({
  conquest: 'Conquest',
  dominion: 'Dominion',
  science: 'Science',
  score: 'Score',
  ended: 'End Game',
});

export function turnLimitFor(mapSize) {
  return TURN_LIMITS[mapSize] ?? TURN_LIMITS.standard;
}

// Victory toggles through setup-model (its names: domination = Conquest,
// territory = Dominion, science = Science). Missing keys stay on. A list
// (mundo.js MODES) names the ones that are on: [] is none.
export function victoryToggles(choice = null) {
  if (Array.isArray(choice)) return Object.fromEntries(VICTORY_IDS.map(id => [id, choice.includes(id)]));
  const picked = {};
  if (choice && typeof choice === 'object') {
    if (choice.conquest !== undefined) picked.domination = !!choice.conquest;
    if (choice.dominion !== undefined) picked.territory = !!choice.dominion;
    if (choice.science !== undefined) picked.science = !!choice.science;
  }
  const { victories } = normalizeGameSetup({ victories: picked });
  return { conquest: !!victories.domination, dominion: !!victories.territory, science: !!victories.science };
}

// Completed Beacon turns (0 to BEACON_TURNS) of a side's Beacon record.
export function beaconTurnsDone(beacon) {
  if (!beacon) return 0;
  const left = Math.max(0, Math.min(BEACON_TURNS, Number(beacon.turnsLeft) || 0));
  return BEACON_TURNS - left;
}

export function scoreOf(state, side) {
  const cities = (state.cities || []).filter(city => city.owner === side);
  const pop = cities.reduce((sum, city) => sum + (city.pop || 0), 0);
  const techs = (state.research?.[side]?.researched || []).length;
  const beaconTurns = beaconTurnsDone(state.beacons?.[side]);
  const total = SCORE_WEIGHTS.pop * pop + SCORE_WEIGHTS.tech * techs + SCORE_WEIGHTS.city * cities.length + SCORE_WEIGHTS.beaconTurn * beaconTurns;
  return { pop, techs, cities: cities.length, beaconTurns, total };
}

export function scoreBoard(state) {
  return { human: scoreOf(state, 'human'), bot: scoreOf(state, 'bot') };
}

// The tie-break order: score, then cities, then techs, then pop, then Beacon
// turns, then the share of land inside borders. Positive when `a` is ahead.
export const TIE_BREAK = Object.freeze(['total', 'cities', 'techs', 'pop', 'beaconTurns', 'land']);

export function compareScores(a, b) {
  for (const k of TIE_BREAK) {
    const d = (Number(a?.[k]) || 0) - (Number(b?.[k]) || 0);
    if (Math.abs(d) > 1e-9) return d > 0 ? 1 : -1;
  }
  return 0;
}

// 'human', 'bot', or null for a dead level board. shares: land inside
// borders per side, used only as the last tie-break.
export function scoreLeader(board, shares = null) {
  const a = { ...board.human, land: shares?.human ?? 0 };
  const b = { ...board.bot, land: shares?.bot ?? 0 };
  const c = compareScores(a, b);
  return c > 0 ? 'human' : c < 0 ? 'bot' : null;
}

export function landShares(state) {
  return {
    human: bordersShare(state.mapCells || [], state.cities || [], 'human'),
    bot: bordersShare(state.mapCells || [], state.cities || [], 'bot'),
  };
}

// The dominion streaks after one more completed turn. In a world nobody counts
// whose land it is.
export function nextDominion(state, threshold = DOMINION_SHARE) {
  if (isWorld(state)) return { human: 0, bot: 0 };
  return updateDominionStreaks(state.dominion, landShares(state), threshold);
}

// Turns still to play, counting the current one (0 once the limit passed).
export function turnsLeft(turn, turnLimit) {
  if (!turnLimit) return null;
  return Math.max(0, turnLimit - turn + 1);
}

// The match result, or null while it goes on. state needs cities, humans,
// bots, beacons, research, mapCells, turn, plus dominion (streaks) and
// scienceWinner ('human' | 'bot' | 'draw' | null) as the game keeps them.
// opts: { victories, turnLimit, hold }.
// Result: { winner: 'human'|'bot'|null, reason, draw, turn, scores }.
export function evaluateVictory(state, { victories = null, turnLimit = null, hold = DOMINION_HOLD_TURNS } = {}) {
  const on = victories || victoryToggles();
  const scores = scoreBoard(state);
  const done = (winner, reason, turn = state.turn) => ({ winner, reason, draw: winner == null, turn, scores });

  if (on.conquest) {
    const units = [...(state.humans || []), ...(state.bots || [])];
    const humanOut = isSideEliminated('human', state.cities, units);
    const botOut = isSideEliminated('bot', state.cities, units);
    if (humanOut && botOut) return done(null, 'conquest');
    if (botOut) return done('human', 'conquest');
    if (humanOut) return done('bot', 'conquest');
  }

  if (on.science && state.scienceWinner) {
    return done(state.scienceWinner === 'draw' ? null : state.scienceWinner, 'science');
  }

  if (on.dominion) {
    const winner = dominionWinner(state.dominion, hold);
    if (winner) return done(winner, 'dominion');
  }

  if (turnLimit && state.turn > turnLimit) {
    return done(scoreLeader(scores, landShares(state)), 'score', turnLimit);
  }
  return null;
}

// "Humans Win by Score", "Draw by Science", "Draw" (both sides out).
export function outcomeHeadline(result, labels = { human: 'Humans Win', bot: 'Bots Win' }) {
  if (!result) return '';
  const reason = REASON_LABELS[result.reason] || result.reason;
  if (result.winner) return `${labels[result.winner]} by ${reason}`;
  if (result.reason === 'conquest') return 'Draw';
  return `Draw by ${reason}`;
}

// The ux-model result word for the player ('victory' | 'defeat' | 'draw');
// null when nobody played (LLM vs LLM).
export function playerResult(winner, matchMode = 'human-vs-llm') {
  if (matchMode !== 'human-vs-llm') return null;
  if (winner === 'human') return 'victory';
  if (winner === 'bot') return 'defeat';
  return 'draw';
}

// ---- Goals strip --------------------------------------------------------
// One cell per victory track, both sides each. intel[side] is false when
// the viewer cannot see that side's cities and land (fog of war): those
// values come back null and the UI shows them as hidden. Era, Beacon,
// dominion streaks and score are public. sighted[side]: that side's cities
// the viewer can see now; the Conquest bar of a viewer whose rival is hidden
// counts only those (at least 1, since a side still in the match has a city
// or a settler), so the bar never gives away the hidden total.
// input: { scores, shares, streaks, eras, beacons, turn, turnLimit,
//          victories, intel, sighted, hold, share }
export function goalsModel({
  scores,
  shares,
  streaks = { human: 0, bot: 0 },
  eras = { human: 0, bot: 0 },
  beacons = { human: null, bot: null },
  turn = 1,
  turnLimit = null,
  victories = null,
  intel = { human: true, bot: true },
  sighted = null,
  hold = DOMINION_HOLD_TURNS,
  share = DOMINION_SHARE,
}) {
  const on = victories || victoryToggles();
  const side = fn => ({ human: fn('human'), bot: fn('bot') });
  const knownCities = s => (intel[s] ? (scores[s].cities || 0) : Math.max(1, Number(sighted?.[s]) || 0));
  const totalCities = knownCities('human') + knownCities('bot');
  const conquest = {
    id: 'conquest',
    label: 'Conquest',
    on: on.conquest,
    values: side(s => (intel[s] ? scores[s].cities : null)),
    fill: side(s => (intel[s] && totalCities ? scores[s].cities / totalCities : null)),
    text: side(s => (intel[s] ? `${scores[s].cities}` : '?')),
  };
  const dominion = {
    id: 'dominion',
    label: 'Dominion',
    on: on.dominion,
    values: side(s => (intel[s] ? Math.round(shares[s] * 100) : null)),
    fill: side(s => (intel[s] ? Math.min(1, shares[s] / share) : null)),
    text: side(s => (intel[s] ? `${Math.round(shares[s] * 100)}%` : '?')),
    streak: side(s => Math.min(hold, streaks?.[s] || 0)),
    hold,
    target: Math.round(share * 100),
  };
  const science = {
    id: 'science',
    label: 'Science',
    on: on.science,
    values: side(s => eras[s] + 1),
    fill: side(s => {
      const techs = scores[s].techs || 0;
      return Math.min(1, techs / 12);
    }),
    text: side(s => {
      const b = beacons?.[s];
      if (b) return b.turnsLeft > 0 ? `B${b.turnsLeft}` : 'B0';
      return ERAS[eras[s]]?.name || '?';
    }),
    era: side(s => ERAS[eras[s]]?.name || ''),
    beacon: side(s => (beacons?.[s] ? beacons[s].turnsLeft : null)),
  };
  const top = Math.max(1, scores.human.total, scores.bot.total);
  const score = {
    id: 'score',
    label: 'Score',
    on: true,
    values: side(s => scores[s].total),
    fill: side(s => scores[s].total / top),
    text: side(s => `${scores[s].total}`),
    turn,
    turnLimit,
    left: turnsLeft(turn, turnLimit),
  };
  return { cells: [conquest, dominion, science, score], turn, turnLimit };
}

// ---- End screen timeline ------------------------------------------------
// From the proof snapshots: the score of each side per completed turn, and
// a few marks (era reached, Beacon lit, a city lost).
export function timelineFrom(proofs = [], { maxMarks = 6 } = {}) {
  const byTurn = new Map();
  for (const proof of proofs) {
    if (!proof || proof.score == null || typeof proof.turn !== 'number') continue;
    byTurn.set(proof.turn, proof);
  }
  const ordered = [...byTurn.values()].sort((a, b) => a.turn - b.turn);
  const points = ordered.map(p => ({ turn: p.turn, human: p.score.human, bot: p.score.bot }));
  const marks = [];
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const cur = ordered[i];
    for (const s of SIDES) {
      const eraBefore = prev.era?.[s] ?? 0;
      const eraNow = cur.era?.[s] ?? 0;
      if (eraNow > eraBefore) marks.push({ turn: cur.turn, side: s, kind: 'era', era: ERAS[eraNow]?.name || '' });
      if (!prev.beacons?.[s] && cur.beacons?.[s]) marks.push({ turn: cur.turn, side: s, kind: 'beacon' });
      const citiesBefore = s === 'human' ? prev.humanCities : prev.botCities;
      const citiesNow = s === 'human' ? cur.humanCities : cur.botCities;
      if (typeof citiesBefore === 'number' && typeof citiesNow === 'number' && citiesNow < citiesBefore) marks.push({ turn: cur.turn, side: s, kind: 'lost' });
    }
  }
  // Keep the most telling marks: Beacons and losses first, then eras.
  const rank = { beacon: 0, lost: 1, era: 2 };
  const kept = [...marks].sort((a, b) => rank[a.kind] - rank[b.kind] || a.turn - b.turn).slice(0, maxMarks);
  kept.sort((a, b) => a.turn - b.turn || (a.side < b.side ? -1 : 1));
  const top = Math.max(1, ...points.map(p => Math.max(p.human, p.bot)));
  return { points, marks: kept, top };
}

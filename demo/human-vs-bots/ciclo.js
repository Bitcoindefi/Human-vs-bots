/**
 * The one place where a match is played: how it starts, what each side does in
 * its turn, in what order, and how the turn closes. The game page (game.js),
 * the simulator (turn.js) and the book that plays a saved match again
 * (libro.js) all go through here, so the three of them cannot disagree.
 * Pure: no DOM, no clock; the only randomness is the match's own dice, seeded
 * from the map seed.
 *
 * The order of a turn:
 *   1. The person gives orders (giveOrder), as many as they like. A side the
 *      machine runs has no such moment.
 *   2. round(): the person's side closes: whoever got no order rests, then its
 *      jobs, cities and research advance.
 *   3. The machine's side: research if idle, a build for every idle city, its
 *      jobs, cities and research, research again if something was learned, and
 *      then its units, one decision at a time.
 *   4. The raiders.
 *   5. The turn closes: rest heals, moves come back, the turn counts, and the
 *      dominion streaks and the Beacons advance.
 * Whether somebody won is asked after every action, never only at the end.
 *
 * round() is a generator. It stops where somebody outside has to do something:
 *   { ask }            a decision: { side, kind: 'unit' | 'city' | 'research',
 *                      id, unit?, city?, legal, view?, explore?, local }. The
 *                      last ones are worked out when somebody reads them.
 *                      Answer with next(action), null for none.
 *   { before, action } the action is about to be applied (a page can look there)
 *   { after, action, ok, events } it was (a page can wait a little)
 *   { turnOf }         a side the machine runs is about to play
 *   { plate }          everybody has played and the turn is about to close
 * play() drives it to the end with the built-in AI and never waits.
 *
 * match.tell(news, data) hears everything that happens on the way:
 *   'events' { events, by }     what the rules engine did. by: 'player' |
 *                               'order' | 'ai' | 'city' | 'barbarian'
 *   'played' { action, side, events, before }   after the fog knows of it
 *   'fog'                       somebody sees something else
 *   'side' { side }             a side's turn begins
 *   'rested' { side, count }    idle units that start to rest
 *   'grew' | 'built' | 'trained' | 'crowded' | 'waiting' | 'lit' { side, city, item }
 *   'researched' { side, techs, eraBefore }, 'studying' { side, tech, first }
 *   'camps' { events }, 'raider' { action, events, unit }
 *   'beacons' { cancelled, winners }, 'turn', 'over' { result }
 *   'world' { news }            what metas.closeWorldTurn says, in a world
 */

import { placeResourcesHex, rebuildBarbarianIndex, runBarbarianPhase } from './barbarians.js';
import { chooseCityBuild, chooseHeuristicAction, nearestUnseenHex, orderUnitsForAi, produceActionFor, researchActionFor } from './ai-heuristic.js';
import {
  advanceBeacons,
  advanceCity,
  cityEconomy,
  claimCityTerritory,
  FOUND_MIN_DISTANCE,
  refreshQueueOptions,
  removeQueueItem,
  startBeacon,
} from './empire.js';
import { fogView, seeAlong, updateFog } from './fog.js';
import { HEX_DIRS, hexDistance, key } from './hex.js';
import { generate } from './mapgen.js';
import { closeWorldTurn } from './metas.js';
import { isWorld, newWorld } from './mundo.js';
import { createSeededRng } from './rng.js';
import { addCity, applyAction, getLegalCityActions, getLegalResearchActions, healUnits, isOccupied, legalActionsFor, movePoints, refreshMoves } from './rules.js';
import { advanceResearch, chooseBotResearch, createResearchState, eraIndex, getAvailableTechs, selectResearch, sightBonus, STYLE_PERSONALITY } from './tech-tree.js';
import { IMPROVEMENTS, isWorking, tickWork } from './terrain-work.js';
import { applyCraft, CRAFTS } from './obra.js';
import { evaluateVictory, landShares, nextDominion, scoreBoard, scoreLeader, turnLimitFor, victoryToggles } from './victory.js';

export const SIDES = Object.freeze(['human', 'bot']);

/** Base numbers of every unit: the same for both sides, every rival and every difficulty. */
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

const START_UNITS = Object.freeze({ human: ['warrior', 'warrior', 'car'], bot: ['robot', 'robot', 'robot'] });

/** Decisions one unit may take in a turn, and how many of them are asked of a language model. */
export const STEPS_PER_UNIT = 8;
export const PROVIDER_CALLS_PER_UNIT = 3;

/**
 * The difficulty is a disclosed handicap on the bot side's production and
 * science, nothing else. Measured with the same player on both sides in the order
 * of a match (rules 0.11, medium island, 80 seeds): at 0.9 the bots win 44, the
 * humans 35 and one is a draw.
 */
export const DIFFICULTY_HANDICAP = Object.freeze({ easy: 0.75, normal: 0.9, hard: 1.05 });

const rosterOf = (state, side) => (side === 'human' ? state.humans : state.bots);
const citiesOf = (state, side) => state.cities.filter(city => city.owner === side);

// ---- What a match is played with -----------------------------------------------

const HANDS = ['person', 'ai'];

/**
 * Every choice a match is made of, with what was left out filled in:
 *   seed, size
 *   mode        'match', or 'world': no end, and nobody to beat (mundo.js)
 *   human       who plays the human side: 'person' or 'ai'
 *   rival       how the bots play (a style of ai-heuristic.js), or 'none'. In a
 *               world, 'calm' or 'none'
 *   self        how the human side plays when the machine runs it
 *   difficulty  and its handicap, unless one is given
 *   victories, turnLimit   (0 or null: no limit)
 *   asked       null, or { provider, model }: a language model decides for the machine
 *   science     what science is multiplied by (the page's test flag)
 *   barbarians  raiders and their camps
 */
export function choicesFor({
  seed = 0, size = 'standard', mode = 'match', human = 'person', rival = 'balanced', self = 'balanced',
  difficulty = 'normal', handicap = null, victories = null, turnLimit = undefined, asked = null, science = 1, barbarians = true,
} = {}) {
  const world = isWorld({ mode });
  return {
    seed,
    size,
    mode: world ? 'world' : 'match',
    human: HANDS.includes(human) ? human : 'person',
    rival: world ? newWorld({ rival }).rival : rival,
    self,
    difficulty,
    handicap: handicap ?? DIFFICULTY_HANDICAP[difficulty] ?? 1,
    victories: world ? { conquest: false, dominion: false, science: false } : victoryToggles(victories),
    turnLimit: world ? null : turnLimit === undefined ? turnLimitFor(size) : turnLimit || null,
    asked: asked ? { provider: String(asked.provider), model: String(asked.model ?? '') } : null,
    science,
    barbarians,
  };
}

/** A living unit of `side` with all its moves, not yet anywhere. */
export function createUnit(state, side, unitType) {
  const { hp, atk } = UNIT_STATS[unitType];
  return {
    id: state.nextId++,
    kind: side,
    unitType,
    q: 0,
    r: 0,
    hp,
    hpMax: hp,
    atk,
    // Movement points in thirds (rules.js): 3 per hex of open ground.
    mpMax: movePoints(unitType),
    movesLeft: movePoints(unitType),
    acted: false,
    alive: true,
  };
}

/** Puts a new unit on a hex. */
export function spawnUnit(state, side, unitType, q, r) {
  const unit = createUnit(state, side, unitType);
  unit.q = q;
  unit.r = r;
  rosterOf(state, side).push(unit);
  (side === 'human' ? state.humansByPos : state.botsByPos)[key(q, r)] = unit.id;
  return unit;
}

/**
 * A free land hex next to the city (never inside a rival city), else the city
 * itself when nobody stands in it, else null.
 */
export function spawnHex(state, city) {
  for (const [dq, dr] of HEX_DIRS) {
    const q = city.q + dq;
    const r = city.r + dr;
    const cell = state.mapByKey[key(q, r)];
    if (!cell || cell.terrain === 'water' || isOccupied(state, q, r)) continue;
    const other = state.cities.find(c => c.q === q && c.r === r);
    if (other && other.owner !== city.owner) continue;
    return { q, r };
  }
  return isOccupied(state, city.q, city.r) ? null : { q: city.q, r: city.r };
}

/**
 * Where the first settler stands: 2 hexes from its capital, on the side with
 * the most room to found (centre: the island's, which breaks ties), so one step
 * puts it on a legal site.
 */
export function settlerHex(state, city, centre) {
  const candidates = state.mapCells
    .filter(c => c.terrain !== 'water' && !isOccupied(state, c.q, c.r) && hexDistance(city.q, city.r, c.q, c.r) === 2)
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

/**
 * A match ready for its first turn. state: the object to lay the board on (the
 * page brings its own, with everything else it keeps there). tell: who hears
 * the news. Throws when no map can be made.
 */
export function newMatch(choices = {}, { state = {}, tell = () => {} } = {}) {
  const picked = choicesFor(choices);
  const map = generate(picked.seed, picked.size);
  const mapCells = map.cells.map(({ q, r, terrain }) => ({ q, r, terrain, owner: 'neutral' }));
  const mapByKey = {};
  for (const cell of mapCells) mapByKey[key(cell.q, cell.r)] = cell;
  const land = mapCells.filter(cell => cell.terrain !== 'water');
  const middle = pick => Math.round(land.reduce((sum, cell) => sum + cell[pick], 0) / Math.max(1, land.length));
  const centre = { q: middle('q'), r: middle('r') };
  Object.assign(state, {
    seed: map.usedSeed,
    mapSize: map.size,
    mapInfo: { cols: map.cols, rows: map.rows, capitals: map.capitals, centre },
    mode: picked.mode,
    world: isWorld(picked) ? newWorld(picked) : null,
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
    // Signs and flags with the player's words (obra.js).
    signs: [],
    barbarianInfo: { planted: false },
    nextId: 1,
    fog: null,
    dominion: { human: 0, bot: 0 },
    scienceCarry: { human: 0, bot: 0 },
    scienceWinner: null,
    victories: { ...picked.victories },
    turnLimit: picked.turnLimit,
  });
  const dice = createSeededRng(`${state.seed}:play`);
  state.dice = dice.save();
  const match = {
    state,
    choices: { ...picked, seed: map.usedSeed, size: map.size },
    sides: picked.rival === 'none' ? ['human'] : [...SIDES],
    hands: { human: picked.human, bot: 'ai' },
    styles: { human: picked.self, bot: picked.rival },
    dice,
    tell,
    // Who writes the match down (libro.js), or null.
    book: null,
    over: false,
    winner: null,
    reason: null,
    winnerTurn: null,
  };
  for (const side of match.sides) addCity(state, side, map.capitals[side].q, map.capitals[side].r, { capital: true, foundedTurn: 0 });
  // Resources, two near each capital.
  placeResourcesHex(state);
  rebuildBarbarianIndex(state);
  for (const side of match.sides) {
    const capital = citiesOf(state, side)[0];
    const spot = settlerHex(state, capital, centre);
    if (spot) spawnUnit(state, side, 'settler', spot.q, spot.r);
    for (const unitType of START_UNITS[side]) {
      const at = spawnHex(state, capital);
      if (at) spawnUnit(state, side, unitType, at.q, at.r);
    }
  }
  lookAround(match);
  return match;
}

/** The setup changed while the island was on show: everything that does not shape it. */
export function setUp(match, choices) {
  const picked = choicesFor({ ...choices, seed: match.choices.seed, size: match.choices.size, mode: match.choices.mode });
  match.choices = picked;
  match.hands.human = picked.human;
  match.styles = { human: picked.self, bot: picked.rival };
  Object.assign(match.state, { victories: { ...picked.victories }, turnLimit: picked.turnLimit });
}

/** The first turn begins: a person starts with something to study, which can be changed. */
export function beginMatch(match) {
  for (const side of match.sides) if (match.hands[side] === 'person') ensureResearch(match, side, { first: true });
}

// ---- What each side sees ----------------------------------------------------------

// What changes what both sides see or remember: cities, camps and works. For the
// rest, only whoever walked or fell sees something else.
const EVERYBODY_LOOKS = new Set(['founded', 'captured', 'razed', 'camp_founded', 'camp_cleared', 'improved', 'conquered']);

/**
 * What each side sees now, added to what it has seen. events: the ones of the
 * action just applied, when that is all that happened: whoever walked remembers
 * what it saw on the way, not only from where it stopped.
 */
export function refreshFog(state, events = null) {
  const next = {};
  const all = !events || events.some(ev => EVERYBODY_LOOKS.has(ev.type));
  for (const side of SIDES) {
    const was = state.fog?.[side];
    const own = (events || []).filter(ev => ev.side === side && (ev.type === 'moved' || ev.type === 'destroyed'));
    if (was && !all && !own.length) {
      next[side] = was;
      continue;
    }
    let along = null;
    for (const ev of own) {
      const unit = ev.type === 'moved' && rosterOf(state, side).find(u => u.id === ev.unitId);
      if (!unit) continue;
      along ||= new Set();
      for (const k of seeAlong(state, side, unit, ev.path)) along.add(k);
    }
    // One of them walked and nothing else changed: only its own eyes moved.
    const walker = was && !all && own.length === 1 && own[0].type === 'moved' ? { from: own[0].from, unit: rosterOf(state, side).find(u => u.id === own[0].unitId) } : null;
    next[side] = updateFog(state, side, was, along, walker);
  }
  state.fog = next;
}

function lookAround(match, events = null) {
  refreshFog(match.state, events);
  match.tell('fog');
}

/** The board as a side knows it: all any AI may read. */
export function viewOf(match, side) {
  return fogView(match.state, side, match.state.fog?.[side] || null);
}

// ---- Orders -------------------------------------------------------------------------

// The order nobody but a person gives: something out of a city's queue.
function unqueue(state, action, side) {
  const city = state.cities.find(c => c.id === action.cityId);
  const item = city?.owner === side ? city.queue.items[action.index] : null;
  if (!item) return { ok: false, reason: 'no-item', events: [] };
  city.queue = removeQueueItem(city, action.index).queue;
  return { ok: true, events: [{ type: 'unqueued', side, cityId: city.id, cityName: city.name, itemId: item.id, label: item.label }] };
}

/** Applies one action of any side: rules.applyAction, taking an item out of a queue, and the player's own signs and names. */
export function applyOrder(state, action, side) {
  if (CRAFTS.includes(action?.type)) return applyCraft(state, action, side);
  return action?.type === 'unqueue' ? unqueue(state, action, side) : applyAction(state, action, side);
}

// Applies it, tells it, and lets everybody look.
function act(match, action, side, by, quiet = false) {
  const { state } = match;
  const actor = action?.unitId == null ? null : rosterOf(state, side).find(u => u.id === action.unitId);
  const before = { q: actor?.q, r: actor?.r };
  const result = applyOrder(state, action, side);
  if (!result.ok) return result;
  if (!quiet) match.tell('events', { events: result.events, by });
  // Nothing a city or a side decides changes what anybody sees.
  if (actor) lookAround(match, result.events);
  if (!quiet) match.tell('played', { action, side, events: result.events, before });
  return result;
}

/**
 * One order of the person who plays. It goes into the book when it could be
 * done. quiet: nobody is told (a trip tells its steps as one walk).
 * Returns what rules.applyAction does: { ok, reason?, events }.
 */
export function giveOrder(match, action, { side = 'human', quiet = false } = {}) {
  if (stopped(match)) return { ok: false, reason: 'over', events: [] };
  const result = act(match, action, side, 'player', quiet);
  if (result.ok) {
    match.book?.order(action);
    settle(match);
  }
  return result;
}

// ---- Somebody won --------------------------------------------------------------------

// Nothing else is played: it is over, and nobody asked to see what comes next.
const stopped = match => match.over && !match.runsOn;

/** Records how the match ended, once. */
export function endMatch(match, { winner = null, reason, turn = null, ...rest }) {
  if (match.over) return;
  match.over = true;
  match.winner = winner ?? 'draw';
  match.reason = reason;
  match.winnerTurn = turn ?? match.state.turn;
  const result = { winner, reason, turn: match.winnerTurn, ...rest };
  match.book?.over(result);
  match.tell('over', { result });
}

/** The person ends it from the menu: nobody wins; ahead says who leads on the score. */
export function endByHand(match) {
  const { state } = match;
  endMatch(match, { reason: 'ended', ahead: scoreLeader(scoreBoard(state), landShares(state)) });
}

/**
 * Asks victory.js whether the match is over. The turn is the one it reports: a
 * score ending names the limit, the last turn played.
 */
export function settle(match) {
  if (match.over) return true;
  const { state } = match;
  const result = evaluateVictory(state, { victories: state.victories, turnLimit: state.turnLimit });
  if (!result) return false;
  endMatch(match, { winner: result.winner, reason: result.reason, turn: result.turn });
  return true;
}

// ---- Cities and research -------------------------------------------------------------

/**
 * The science a side keeps after a handicap, in whole points; the fraction
 * carries over to the next turn, like production does.
 */
export function scaleScience(state, side, science, multiplier = 1) {
  if (multiplier === 1) return science;
  const scaled = science * multiplier + (state.scienceCarry?.[side] || 0);
  const whole = Math.floor(scaled + 1e-9);
  state.scienceCarry = { ...state.scienceCarry, [side]: Math.max(0, scaled - whole) };
  return whole;
}

const handicapOf = (match, side) => (side === 'bot' ? match.choices.handicap : 1);

/** How a side picks its research when nobody picks for it. */
export function personalityOf(match, side) {
  return match.hands[side] === 'person' ? 'balanced' : STYLE_PERSONALITY[match.styles[side]] || 'balanced';
}

/** Starts a side with nothing to study on what suits it. first: the match begins. */
export function ensureResearch(match, side, { quiet = false, first = false } = {}) {
  const { state } = match;
  if (state.research[side].current) return;
  const pick = chooseBotResearch(state.research[side], personalityOf(match, side));
  if (!pick) return;
  state.research[side] = selectResearch(state.research[side], pick);
  if (!quiet) match.tell('studying', { side, tech: pick, first });
}

// New things to build, a longer sight: what a side has once it learned something.
function learned(match, side, techs, eraBefore) {
  const { state } = match;
  const { researched } = state.research[side];
  for (const city of citiesOf(state, side)) Object.assign(city, refreshQueueOptions(city, researched));
  const bonus = sightBonus(researched);
  if (bonus !== state.sightBonus[side]) {
    state.sightBonus = { ...state.sightBonus, [side]: bonus };
    lookAround(match);
  }
  match.tell('researched', { side, techs, eraBefore });
}

// pick: false (the machine) leaves the side idle when a tech is done, with what
// was left over kept, and the next one is a decision like any other.
function study(match, side, science, { pick }) {
  const { state } = match;
  if (pick) ensureResearch(match, side);
  const eraBefore = eraIndex(state.research[side].researched);
  const done = [];
  let points = science;
  // What is left over can finish the next one too.
  for (let guard = 0; guard < 20; guard++) {
    const step = advanceResearch(state.research[side], points);
    state.research[side] = step.state;
    done.push(...step.completed);
    if (!pick || !step.completed.length) break;
    ensureResearch(match, side, { quiet: true });
    points = 0;
  }
  if (done.length) learned(match, side, done, eraBefore);
}

function spawnFrom(match, city, item) {
  const { state } = match;
  const at = spawnHex(state, city);
  if (!at) {
    // Nowhere to stand: it stays ready at the head of the queue.
    city.queue.items.unshift({ ...item });
    city.queue.progress = item.cost;
    match.tell('crowded', { side: city.owner, city, item });
    return;
  }
  const unit = spawnUnit(state, city.owner, item.unitType, at.q, at.r);
  lookAround(match);
  match.tell('trained', { side: city.owner, city, item, unit });
}

/**
 * A side's jobs, cities and research move on one turn. Jobs go first, so a farm
 * finished now feeds the city this very turn. pick: whether research is picked
 * for the side when it runs out.
 */
export function runCities(match, side, { pick = true } = {}) {
  const { state } = match;
  const work = tickWork(state, side);
  if (work.length) {
    lookAround(match);
    match.tell('events', { events: work, by: 'city' });
  }
  const own = citiesOf(state, side);
  const multiplier = handicapOf(match, side);
  let science = 0;
  for (const city of own) {
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier: multiplier });
    science += result.economy.totalYields.sci;
    Object.assign(city, result.city);
    if (result.grew) match.tell('grew', { side, city });
    claimCityTerritory(state.mapByKey, city);
    for (const item of result.completed) {
      city.lastBuiltId = item.id;
      match.tell('built', { side, city, item });
      if (item.kind === 'unit') spawnFrom(match, city, item);
      else if (item.kind === 'project' && item.id === 'beacon') {
        // In a world nobody waits for it to win: it is lit, and that is that.
        state.beacons = startBeacon(state.beacons, side, city.id, isWorld(state) ? 0 : undefined);
        city.lastBuiltId = null;
        match.tell('lit', { side, city });
      }
    }
    if (result.blocked.length) match.tell('waiting', { side, city, item: result.blocked[0].item });
  }
  study(match, side, scaleScience(state, side, science, multiplier) * match.choices.science, { pick });
}

// ---- The machine decides ----------------------------------------------------------------

/**
 * The built-in AI's answer to an ask, always one of its legal actions. dice:
 * whose luck it uses.
 */
export function heuristicAnswer(match, ask, dice = match.dice) {
  const { state } = match;
  const { side, kind, legal } = ask;
  if (!legal.length) return null;
  if (kind === 'research') return researchActionFor(legal, chooseBotResearch(state.research[side], personalityOf(match, side)));
  if (kind === 'city') {
    const city = ask.city || state.cities.find(c => c.id === ask.id);
    return produceActionFor(legal, chooseCityBuild({ city, side, cities: state.cities, units: rosterOf(state, side), beacons: state.beacons, turn: state.turn, state }));
  }
  const unit = ask.unit || rosterOf(state, side).find(u => u.id === ask.id);
  if (!unit) return null;
  const pick = chooseHeuristicAction(unit, side, legal, ask.view || viewOf(match, side), {
    style: match.styles[side],
    rng: dice,
    explore: ask.explore ?? nearestUnseenHex(unit, state.mapCells, state.fog[side].seen),
  });
  return pick || legal.find(action => action.type === 'wait') || null;
}

// One decision, from the question to what it did. asPerson: the orders are a
// person's, and the book keeps them as such.
function* decide(match, ask, { asPerson = false } = {}) {
  const action = (yield { ask }) || null;
  if (stopped(match)) return false;
  if (asPerson) return !!action && giveOrder(match, action, { side: ask.side }).ok;
  match.book?.decision(action);
  yield { before: ask, action };
  const result = action ? act(match, action, ask.side, 'ai') : { ok: false, events: [] };
  yield { after: ask, action, ok: result.ok, events: result.events };
  return result.ok;
}

/** Research while a side is idle: what was left over may finish a cheap one at once. */
export function* pickResearch(match, side, how) {
  const { state } = match;
  const eraBefore = eraIndex(state.research[side].researched);
  const done = [];
  for (let guard = 0; guard < 20 && !state.research[side].current; guard++) {
    if (!getAvailableTechs(state.research[side]).length) break;
    const ok = yield* decide(match, { side, kind: 'research', id: side, get legal() { return getLegalResearchActions(state, side); } }, how);
    if (!ok) break;
    const step = advanceResearch(state.research[side], 0);
    state.research[side] = step.state;
    done.push(...step.completed);
  }
  if (done.length) learned(match, side, done, eraBefore);
}

/** A build for every city of a side that has nothing to do. */
export function* pickBuilds(match, side, how) {
  const { state } = match;
  for (const city of citiesOf(state, side)) {
    if (city.queue.items.length) continue;
    yield* decide(match, { side, kind: 'city', id: city.id, city, get legal() { return getLegalCityActions(state, city); } }, how);
  }
}

// What a unit may do, from what its side sees. A match that is played again from
// its book reads none of it, and it is most of the work.
function unitAsk(match, unit, local) {
  const { state } = match;
  const side = unit.kind;
  const once = {};
  return {
    side,
    kind: 'unit',
    id: unit.id,
    unit,
    local,
    get view() { return (once.view ||= viewOf(match, side)); },
    get explore() { return (once.explore ??= nearestUnseenHex(unit, state.mapCells, state.fog[side].seen)); },
    get legal() { return (once.legal ||= legalActionsFor(this.view, unit, side, { goals: this.explore ? [this.explore] : [] })); },
  };
}

/**
 * A side's units, the ones next to a foe first, then settlers, then the rest
 * (ai-heuristic.js). One with moves left is asked again. local: 'work' for a
 * worker on a job, 'cap' past PROVIDER_CALLS_PER_UNIT: the built-in AI answers
 * those, whoever plays the side. A decision that does nothing ends its turn.
 */
export function* moveUnits(match, side, how) {
  const { state } = match;
  const roster = rosterOf(state, side).filter(unit => unit.alive);
  for (const unit of orderUnitsForAi(roster, side, viewOf(match, side))) {
    for (let step = 0; step < STEPS_PER_UNIT && unit.alive && !unit.acted; step++) {
      const local = isWorking(unit) ? 'work' : step >= PROVIDER_CALLS_PER_UNIT ? 'cap' : false;
      const ok = yield* decide(match, unitAsk(match, unit, local), how);
      settle(match);
      if (stopped(match)) return;
      if (!ok) break;
    }
    if (how?.asPerson) continue;
    if (unit.alive && !unit.acted) applyAction(state, { type: 'wait', unitId: unit.id }, side);
  }
}

function* machineTurn(match, side) {
  yield* pickResearch(match, side);
  yield* pickBuilds(match, side);
  runCities(match, side, { pick: false });
  yield* pickResearch(match, side);
  yield* moveUnits(match, side);
}

/** An ask as ai-opponent.js wants it. What the side has goes along only when a language model answers. */
export function requestFor(match, ask) {
  const { state } = match;
  const { side, kind, id, unit = null, legal, local = false } = ask;
  return {
    teamKind: side,
    gameState: ask.view || viewOf(match, side),
    subject: { kind, id },
    unit,
    legalActions: legal,
    extra: match.choices.asked && !local ? empireOf(state, side) : null,
  };
}

// A side's own empire: its cities with queues and yields, its research, what it can study.
function empireOf(state, side) {
  const cities = citiesOf(state, side).map((city, i, own) => ({ ...city, yields: cityEconomy(city, state.mapByKey, own.length).totalYields }));
  return {
    turn: state.turn,
    era: eraIndex(state.research[side].researched),
    cities,
    research: { [side]: state.research[side] },
    availableTechs: getAvailableTechs(state.research[side]),
    science: cities.reduce((sum, city) => sum + city.yields.sci, 0),
  };
}

// ---- A whole turn ------------------------------------------------------------------------

// Whoever got no order rests: with all its moves left it digs in and heals.
function restIdle(match, side) {
  const { state } = match;
  let count = 0;
  for (const unit of rosterOf(state, side)) {
    if (!unit.alive || unit.acted) continue;
    const already = !!unit.fortified;
    const { events } = applyAction(state, { type: 'wait', unitId: unit.id }, side);
    if (!already && events.some(ev => ev.type === 'waited' && ev.fortified)) count += 1;
  }
  if (count) match.tell('rested', { side, count });
}

// Camps appear out of everybody's sight when they can; then each raider plays.
function runRaiders(match) {
  const { state, choices } = match;
  if (!choices.barbarians) return;
  const avoid = new Set();
  if (!state.barbarianInfo.planted) for (const side of match.sides) for (const k of state.fog[side].visible) avoid.add(k);
  runBarbarianPhase(state, {
    turn: state.turn,
    mapSize: state.mapSize,
    difficulty: choices.difficulty,
    avoid,
    onCamps: events => {
      lookAround(match);
      match.tell('camps', { events });
    },
    onAction: (action, events, unit) => {
      match.tell('events', { events, by: 'barbarian' });
      lookAround(match, events);
      match.tell('raider', { action, events, unit });
    },
  });
}

function closeTurn(match) {
  const { state } = match;
  for (const side of match.sides) healUnits(state, side);
  // The dead leave the roster: whoever looks for somebody goes through all of it.
  state.humans = state.humans.filter(unit => unit.alive);
  state.bots = state.bots.filter(unit => unit.alive);
  for (const side of match.sides) for (const unit of rosterOf(state, side)) refreshMoves(unit);
  state.turn += 1;
  state.dominion = nextDominion(state);
  const step = advanceBeacons(state.beacons, state.cities);
  state.beacons = step.beacons;
  if (step.winners.length && !state.scienceWinner) state.scienceWinner = step.winners.length > 1 ? 'draw' : step.winners[0];
  state.dice = match.dice.save();
  match.tell('beacons', { cancelled: step.cancelled, winners: step.winners });
  const news = closeWorldTurn(state);
  if (news.length) match.tell('world', { news });
  match.book?.turn();
  match.tell('turn');
}

/**
 * From the moment the person is done to the start of the next turn (see the
 * top). It ends early when somebody wins, unless match.runsOn is set: then the
 * first result stands and the play goes on (the simulator's long runs).
 */
export function* round(match) {
  const done = () => {
    settle(match);
    return stopped(match);
  };
  if (stopped(match)) return;
  match.book?.endTurn();
  for (const side of match.sides) {
    if (match.hands[side] === 'person') {
      restIdle(match, side);
      runCities(match, side);
    } else {
      match.tell('side', { side });
      yield { turnOf: side };
      yield* machineTurn(match, side);
    }
    if (done()) return;
  }
  runRaiders(match);
  if (done()) return;
  yield { plate: true };
  closeTurn(match);
  settle(match);
}

/**
 * Drives a round, or any part of one, to its end without waiting for anybody.
 * answer(ask): who decides; the built-in AI when left out.
 */
export function play(match, moves, answer = ask => heuristicAnswer(match, ask)) {
  let step = moves.next();
  while (!step.done) step = moves.next(step.value.ask ? answer(step.value.ask) : undefined);
}

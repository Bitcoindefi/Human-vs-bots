// The places of the island (lugares.js): where they are, their two ways, what
// each one costs and gives, and what is left of it afterwards.
import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeAction, serializeGameStateForAI } from './ai-opponent.js';
import { bestVisit, chooseHeuristicAction, visitNear } from './ai-heuristic.js';
import { planCampsHex } from './barbarians.js';
import { beginMatch, giveOrder, newMatch, play, refreshFog, round, spawnUnit } from './ciclo.js';
import { fogView } from './fog.js';
import { layPhoto, photoOf } from './foto.js';
import { hexDistance, HEX_DIRS, key } from './hex.js';
import { actionFor, wordFor } from './libro.js';
import {
  atPlace, choicesOf, HERMIT_BACK, optionCost, optionGives, optionName, PLACE_COUNT, PLACE_KINDS, placeAt, placeKind, placeLine, placeName, placeOptions,
  placesSeen, storeOf, TALE_IDS, visitLine, whyNot,
} from './lugares.js';
import { mapProblem } from './mapgen.js';
import { landOf } from './mundo.js';
import { stateHash } from './proof.js';
import { addCity, applyAction, improveBlocker, legalActionsFor, reachable } from './rules.js';
import { trace } from './rumbo.js';
import { isBridge } from './terrain-work.js';
import { setLanguage, TEXTS } from './textos.js';
import { boardProblems, createMatch, playRound } from './turn.js';

const begin = (seed = 5, size = 'small', more = {}) => {
  const match = newMatch({ seed, size, handicap: 1, ...more });
  beginMatch(match);
  return match;
};

// A match with one place of this tale and somebody standing on it (or on the
// shore, for a bridge), with a rich city behind.
function at(kind, tale, { unitType = 'warrior', side = 'human', seed = 5, luck = 0, size = 'small', ...more } = {}) {
  const match = begin(seed, size, more);
  const { state } = match;
  const place = state.places.find(other => (kind === 'bridge' ? other.kind === 'bridge' : other.kind !== 'bridge'));
  Object.assign(place, { kind, tale, luck });
  const land = new Set(landOf(state, 'human').map(hex => key(hex.q, hex.r)));
  const spot = kind === 'bridge' ? HEX_DIRS.map(([dq, dr]) => ({ q: place.q + dq, r: place.r + dr })).find(hex => land.has(key(hex.q, hex.r))) : place;
  const unit = spawnUnit(state, side, unitType, spot.q, spot.r);
  const city = state.cities.find(own => own.owner === side);
  Object.assign(city, { prodBonus: 40, food: 30 });
  refreshFog(state);
  return { match, state, place, unit, city };
}

const visit = ({ state, unit, place }, choice) => applyAction(state, { type: 'visit', unitId: unit.id, placeId: place.id, choice }, unit.kind);
const eventOf = result => result.events.find(ev => ev.type === 'visited');

// ---- Where they are ---------------------------------------------------------------------

test('200 islands: from 10 to 14 places on a medium one, out of sight, and every one can be got to', () => {
  const counts = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    const size = seed % 4 === 0 ? 'small' : seed % 4 === 1 ? 'large' : 'standard';
    const { state } = newMatch({ seed, size });
    const [from, to] = PLACE_COUNT[size];
    const { places } = state;
    assert.ok(places.length >= from && places.length <= to, `${size} ${seed}: ${places.length}`);
    if (size === 'standard') counts.add(places.length);
    if (size !== 'small') assert.ok(places.every(place => place.state === 'hidden'), `${size} ${seed}: in sight`);
    for (const kind of size === 'small' ? ['bridge'] : PLACE_KINDS) assert.ok(places.some(place => place.kind === kind), `${size} ${seed}: no ${kind}`);
    assert.equal(new Set(places.map(place => key(place.q, place.r))).size, places.length);
    // The same tale is never told twice on an island.
    assert.equal(new Set(places.map(place => `${place.kind}.${place.tale}`)).size, places.length, `${size} ${seed}`);
    for (const side of ['human', 'bot']) {
      const land = new Set(landOf(state, side).map(hex => key(hex.q, hex.r)));
      for (const place of places) {
        const near = [[0, 0], ...HEX_DIRS].some(([dq, dr]) => land.has(key(place.q + dq, place.r + dr)));
        assert.ok(place.kind === 'bridge' ? near : land.has(key(place.q, place.r)), `${size} ${seed}: ${side} cannot get to ${place.kind}`);
      }
      // The islet is another matter until somebody mends the bridge.
      assert.ok(state.mapInfo.crossing.islet.every(hex => !land.has(key(hex.q, hex.r))));
    }
    assert.deepEqual(boardProblems(state), []);
  }
  assert.ok(counts.size >= 4, 'and not always as many');
});

test('the same seed lays the same places; another one, others', () => {
  const lay = seed => newMatch({ seed, size: 'standard' }).state.places;
  assert.deepEqual(lay(12), lay(12));
  const tales = seed => lay(seed).map(place => `${place.kind}.${place.tale}`).sort().join();
  assert.equal(new Set([1, 2, 3, 4, 5, 6].map(tales)).size, 6);
});

test('the islet has at least three hexes and one of water before it, away from both capitals, and the map is still a good one', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { state } = newMatch({ seed, size: ['small', 'standard', 'large'][seed % 3] });
    const { capitals, crossing: { bridge, islet } } = state.mapInfo;
    assert.ok(islet.length >= 3);
    assert.equal(state.mapByKey[key(bridge.q, bridge.r)].terrain, 'water');
    assert.ok(islet.some(hex => hexDistance(hex.q, hex.r, bridge.q, bridge.r) === 1));
    for (const city of Object.values(capitals)) assert.ok(hexDistance(city.q, city.r, bridge.q, bridge.r) >= 4);
    assert.equal(mapProblem({ ...state.mapInfo, cells: state.mapCells }), null);
  }
});

test('camps keep off the places and off the islet nobody can walk to', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { state } = newMatch({ seed, size: 'standard' });
    const camps = planCampsHex(state, { count: 40 });
    assert.ok(camps.length > 3);
    assert.ok(camps.every(camp => !placeAt(state, camp.q, camp.r)));
    assert.ok(camps.every(camp => !state.mapInfo.crossing.islet.some(hex => hex.q === camp.q && hex.r === camp.r)));
  }
});

// ---- The tales ------------------------------------------------------------------------------

test('every tale has two ways, one of them free, and says it all in both languages', () => {
  const costs = new Set(['life', 'prod', 'food', 'turns']);
  const { state } = begin();
  const [unit] = state.humans;
  for (const kind of PLACE_KINDS) {
    assert.ok(TALE_IDS[kind].length >= 4, kind);
    for (const tale of TALE_IDS[kind]) {
      const place = { kind, tale, q: 0, r: 0, luck: 0 };
      const options = placeOptions(state, unit, place);
      assert.deepEqual(options.map(option => option.choice), choicesOf(place));
      assert.equal(options.length, 2, `${kind}.${tale}`);
      assert.ok(options.some(option => !Object.keys(option.cost).length && option.ok), `${kind}.${tale}: there is always something to do`);
      assert.notDeepEqual([options[0].cost, options[0].gives], [options[1].cost, options[1].gives]);
      for (const option of options) {
        assert.ok(Object.keys(option.cost).every(what => costs.has(what)), `${kind}.${tale}.${option.choice}`);
        assert.match(option.choice, /^[a-z]+$/, 'it goes into the book as it is');
        assert.ok(Object.keys(option.gives).length > 0);
        assert.ok(TEXTS[`place.${kind}.${tale}.${option.choice}`] && TEXTS[`place.${kind}.${tale}.${option.choice}.done`]);
        // What fits on a button, and in two lines of news.
        for (const label of TEXTS[`place.${kind}.${tale}.${option.choice}`]) assert.ok(label.length <= 24, label);
        for (const line of TEXTS[`place.${kind}.${tale}.${option.choice}.done`]) assert.ok(line.length <= 110, line);
      }
      for (const line of TEXTS[`place.${kind}.${tale}.says`]) assert.ok(line.length <= 90, line);
    }
  }
});

test('the words: its name, its deal and what came of it, with nothing left out', () => {
  for (const lang of ['en', 'es']) {
    setLanguage(lang);
    try {
      const { state } = begin();
      const [unit] = state.humans;
      for (const kind of PLACE_KINDS) {
        for (const tale of TALE_IDS[kind]) {
          const place = { kind, tale, q: 0, r: 0, luck: 1 };
          for (const option of placeOptions(state, unit, place)) {
            const said = [placeName(place), placeKind(place), placeLine(place), optionName(place, option), optionCost(option), optionGives(option), visitLine({ ...place, choice: option.choice, cityName: 'Haven' })];
            for (const line of said) assert.doesNotMatch(line, /place\.|deal\.|undefined|null|\{|  |^$/, `${kind}.${tale}.${option.choice}: ${line}`);
          }
        }
      }
    } finally {
      setLanguage('en');
    }
  }
  const { state, unit, place, city } = at('ruin', 'school');
  const [copy, bell] = placeOptions(state, unit, place);
  assert.equal(optionCost(copy), 'only the turn');
  assert.equal(optionGives(bell), `+14 production for ${city.name}. A raider comes after us.`);
  assert.equal(whyNot(copy), '');
});

// ---- Seeing to one --------------------------------------------------------------------------------

test('a visit is made from the hex of the place or the next one, by whoever has moves, and only once', () => {
  const { state, place, unit, city } = at('ruin', 'school', { luck: 2 });
  const words = legalActionsFor(fogView(state, 'human'), unit, 'human').filter(action => action.type === 'visit');
  assert.deepEqual(words, [{ type: 'visit', unitId: unit.id, placeId: place.id, choice: 'copy' }, { type: 'visit', unitId: unit.id, placeId: place.id, choice: 'bell' }]);
  const far = state.humans.find(other => !atPlace(other, place));
  assert.equal(applyAction(state, { ...words[0], unitId: far.id }, 'human').reason, 'not-adjacent');
  assert.equal(applyAction(state, { ...words[0], choice: 'burn' }, 'human').reason, 'no-choice');
  assert.equal(applyAction(state, { ...words[0], placeId: 999 }, 'human').reason, 'no-place');
  const before = state.research.human.progress;
  const result = visit({ state, unit, place }, 'copy');
  assert.equal(result.ok, true);
  const ev = eventOf(result);
  assert.deepEqual([ev.kind, ev.tale, ev.choice, ev.side, ev.cityName], ['ruin', 'school', 'copy', 'human', city.name]);
  assert.equal(state.research.human.progress, before + 12, 'ten, and two for luck');
  assert.deepEqual([place.state, place.choice, place.by, place.turn, unit.acted, unit.movesLeft], ['done', 'copy', 'human', 1, true, 0]);
  const other = spawnUnit(state, 'human', 'warrior', ...HEX_DIRS.map(([dq, dr]) => [place.q + dq, place.r + dr]).find(([q, r]) => state.mapByKey[key(q, r)].terrain !== 'water' && !state.humansByPos[key(q, r)]));
  assert.equal(visit({ state, unit: other, place }, 'bell').reason, 'no-place');
  assert.ok(!legalActionsFor(fogView(state, 'human'), other, 'human').some(action => action.type === 'visit'));
});

test('what it costs is paid: production, food, life and turns; what cannot be paid is closed and says why', () => {
  const forge = at('workshop', 'forge');
  assert.equal(visit(forge, 'light').ok, true);
  assert.equal(forge.city.prodBonus, 34);
  const cellar = at('ruin', 'cellar');
  visit(cellar, 'down');
  assert.deepEqual([cellar.unit.hp, cellar.city.prodBonus], [70, 56]);
  const soup = at('hermit', 'soup');
  soup.unit.hp = 40;
  visit(soup, 'share');
  assert.deepEqual([soup.unit.hp, soup.city.food], [95, 25]);

  const lamp = at('tower', 'lamp');
  visit(lamp, 'clean');
  assert.equal(lamp.unit.stays, 2);
  const free = [];
  for (let i = 0; i < 4; i++) {
    play(lamp.match, round(lamp.match));
    free.push(!lamp.unit.acted && lamp.unit.movesLeft > 0);
  }
  assert.deepEqual(free, [false, false, true, true], 'two whole turns there');

  const poor = at('workshop', 'forge');
  poor.city.prodBonus = 2;
  poor.city.queue.progress = 3;
  assert.equal(storeOf(poor.city), 5);
  const [light, tools] = placeOptions(poor.state, poor.unit, poor.place);
  assert.deepEqual([light.ok, light.why, tools.ok], [false, 'no-prod', true]);
  assert.match(whyNot(light), new RegExp(poor.city.name));
  assert.equal(visit(poor, 'light').reason, 'no-prod');
  assert.equal(poor.place.state, 'known', 'and nothing happened');
  // What a camp left goes first, then the build under way.
  poor.city.queue.progress = 9;
  assert.equal(visit(poor, 'light').ok, true);
  assert.deepEqual([poor.city.prodBonus, poor.city.queue.progress], [0, 5]);
  const weak = at('ruin', 'cellar');
  weak.unit.hp = 25;
  assert.equal(placeOptions(weak.state, weak.unit, weak.place)[0].why, 'weak');
  weak.unit.hp = 26;
  visit(weak, 'down');
  assert.deepEqual([weak.unit.hp, weak.unit.alive], [1, true], 'nobody dies of curiosity');
});

test('the forge works for its city while the coal lasts, and then goes cold', () => {
  const forge = at('workshop', 'forge');
  visit(forge, 'light');
  forge.city.queue.items = [];
  const before = forge.city.prodBonus;
  assert.equal(forge.place.lit, true);
  for (let i = 0; i < 10; i++) {
    forge.city.queue.items = [];
    play(forge.match, round(forge.match));
  }
  assert.equal(forge.city.prodBonus - before, 20);
  assert.deepEqual([forge.place.left, forge.place.lit], [0, false]);
});

test('a tower shows what is around it, once from the top or for good when it is lit', () => {
  const climbed = at('tower', 'signal', { size: 'standard' });
  const before = climbed.state.fog.human.seen.size;
  const { shows } = eventOf(giveOrder(climbed.match, { type: 'visit', unitId: climbed.unit.id, placeId: climbed.place.id, choice: 'climb' }));
  assert.ok(shows.length > 30);
  assert.ok(shows.every(k => climbed.state.fog.human.seen.has(k)));
  assert.ok(climbed.state.fog.human.seen.size > before);
  const lit = at('tower', 'signal', { size: 'standard' });
  giveOrder(lit.match, { type: 'visit', unitId: lit.unit.id, placeId: lit.place.id, choice: 'light' });
  applyAction(lit.state, { type: 'wait', unitId: lit.unit.id }, 'human');
  lit.unit.alive = false;
  delete lit.state.humansByPos[key(lit.unit.q, lit.unit.r)];
  refreshFog(lit.state);
  const near = lit.state.mapCells.filter(cell => hexDistance(cell.q, cell.r, lit.place.q, lit.place.r) <= 4);
  assert.ok(near.every(cell => lit.state.fog.human.visible.has(key(cell.q, cell.r))), 'with nobody there');
  assert.ok(near.some(cell => !lit.state.fog.bot.visible.has(key(cell.q, cell.r))), 'and only for whoever lit it');
});

test('the statue puts another place on the map; with a rival about, the mast shows where it lives', () => {
  const statue = at('ruin', 'statue', { size: 'standard' });
  const known = placesSeen(statue.state, 'human').length;
  giveOrder(statue.match, { type: 'visit', unitId: statue.unit.id, placeId: statue.place.id, choice: 'follow' });
  assert.ok(placesSeen(statue.state, 'human').length > known);
  const mast = at('tower', 'mast', { size: 'standard' });
  const theirs = mast.state.cities.find(city => city.owner === 'bot');
  assert.ok(!mast.state.fog.human.seen.has(key(theirs.q, theirs.r)));
  giveOrder(mast.match, { type: 'visit', unitId: mast.unit.id, placeId: mast.place.id, choice: 'listen' });
  assert.ok(mast.state.fog.human.seen.has(key(theirs.q, theirs.r)));
  // In a world with nobody else it points at another place, and it says so before.
  const alone = at('tower', 'mast', { mode: 'world' });
  assert.equal(placeOptions(alone.state, alone.unit, alone.place)[0].gives.point, 'place');
  // With everything seen there is a little science instead.
  alone.state.fog.human.seen = new Set(Object.keys(alone.state.mapByKey));
  for (const place of alone.state.places) alone.state.fog.human.places[place.id] = 'known';
  assert.equal(eventOf(visit(alone, 'listen')).gives.sci, 11);
});

test('the bridge: mended, one walks over to the islet, where there is something; its wood taken, nobody does', () => {
  const bridge = at('bridge', 'planks', { size: 'standard' });
  const { state, place, unit } = bridge;
  const { islet } = state.mapInfo.crossing;
  const land = () => new Set(landOf(state, 'human').map(hex => key(hex.q, hex.r)));
  assert.ok(islet.every(hex => !land().has(key(hex.q, hex.r))));
  // One goes to it, not into it.
  const walker = state.humans.find(other => !atPlace(other, place) && other.unitType === 'warrior');
  state.fog.human.seen = new Set(Object.keys(state.mapByKey));
  const way = trace({ ...fogView(state, 'human'), humansByPos: {} }, walker, place);
  assert.equal(hexDistance(way.path.at(-1).q, way.path.at(-1).r, place.q, place.r), 1);
  const ev = eventOf(visit(bridge, 'mend'));
  assert.equal(isBridge(state.mapByKey[key(place.q, place.r)]), true);
  assert.ok(islet.every(hex => land().has(key(hex.q, hex.r))));
  assert.ok(!land().has(key(place.q, place.r)), 'the bridge itself is no land');
  const beyond = state.places.find(other => other.id === ev.beyond);
  assert.ok(islet.some(hex => hex.q === beyond.q && hex.r === beyond.r));
  Object.assign(unit, { acted: false, movesLeft: 9 });
  assert.ok(reachable(state, unit).has(key(place.q, place.r)));
  assert.equal(applyAction(state, { type: 'move', unitId: unit.id, q: place.q, r: place.r }, 'human').ok, true);
  assert.deepEqual(boardProblems(state), []);
  assert.ok(islet.some(hex => reachable(state, Object.assign(unit, { acted: false, movesLeft: 9 })).has(key(hex.q, hex.r))));

  const wood = at('bridge', 'planks');
  visit(wood, 'wood');
  assert.equal(isBridge(wood.state.mapByKey[key(wood.place.q, wood.place.r)]), false);
  assert.equal(wood.city.prodBonus, 48);
});

test('the robot asleep wakes up a friend or an enemy, and which one is the choice of whoever wakes it', () => {
  const friend = at('sleeper', 'flower');
  const { joined } = eventOf(visit(friend, 'wake'));
  const robot = friend.state.humans.find(unit => unit.id === joined);
  assert.deepEqual([robot.unitType, robot.kind, robot.acted], ['robot', 'human', true]);
  assert.ok(hexDistance(robot.q, robot.r, friend.place.q, friend.place.r) <= 1);
  assert.deepEqual(boardProblems(friend.state), []);
  const enemy = at('sleeper', 'flower');
  const { woke } = eventOf(visit(enemy, 'battery'));
  const raider = enemy.state.barbarians.find(unit => unit.id === woke[0]);
  assert.equal(hexDistance(raider.q, raider.r, enemy.unit.q, enemy.unit.r) <= 2, true);
  assert.deepEqual(boardProblems(enemy.state), []);
  const { hp } = enemy.unit;
  play(enemy.match, round(enemy.match));
  assert.ok(enemy.unit.hp < hp || !enemy.unit.alive, 'and it comes after them');
  assert.equal(at('sleeper', 'waterer', { side: 'bot', unitType: 'robot' }).state.places.length > 0, true);
  const theirs = at('workshop', 'monday', { side: 'bot', unitType: 'robot' });
  const helper = eventOf(visit(theirs, 'finish')).joined;
  assert.equal(theirs.state.bots.find(unit => unit.id === helper).unitType, 'robot_mk2');
});

test('the hermit moves and shows up again, and remembers: a friend gives, whoever was rude is told off', () => {
  for (const [choice, moods] of [['share', ['chairs', 'feast', 'spyglass']], ['eat', ['offended', 'sign']]]) {
    const soup = at('hermit', 'soup', { size: 'standard' });
    visit(soup, choice);
    assert.equal(soup.place.back, 1 + HERMIT_BACK);
    let back = null;
    const { tell } = soup.match;
    soup.match.tell = (news, data) => {
      tell(news, data);
      if (news === 'places') [back] = data.news;
    };
    for (let i = 0; i < HERMIT_BACK && !back; i++) play(soup.match, round(soup.match));
    assert.equal(back?.why, 'back');
    const again = soup.state.places.find(place => place.id === back.placeId);
    assert.ok(moods.includes(again.tale), again.tale);
    assert.equal(soup.place.lit, false, 'nobody is where she was');
    assert.ok(landOf(soup.state, 'human').some(hex => hex.q === again.q && hex.r === again.r));
    // The second time she stays.
    const caller = spawnUnit(soup.state, 'human', 'warrior', again.q, again.r);
    soup.city.food = 30;
    visit({ state: soup.state, unit: caller, place: again }, choicesOf(again)[0]);
    assert.equal(again.back, null);
  }
});

test('seeds come up as something good near the city, and a coin in the well as one more neighbour', () => {
  const shed = at('workshop', 'seeds');
  const { good } = eventOf(visit(shed, 'plant'));
  assert.equal(shed.state.mapByKey[key(good.q, good.r)].resource, good.resource);
  assert.ok(hexDistance(good.q, good.r, shed.city.q, shed.city.r) <= 2);
  const well = at('ruin', 'well');
  const { pop } = well.city;
  visit(well, 'coin');
  assert.equal(well.city.pop, pop + 1);
  const wall = at('ruin', 'names');
  const { atk } = wall.unit;
  visit(wall, 'carve');
  assert.equal(wall.unit.level, 2);
  assert.ok(wall.unit.atk > atk);
});

// ---- What each side knows -----------------------------------------------------------------------------

test('a place one has not seen is not there, and one somebody else saw to looks as it did until one looks again', () => {
  const { state, place, unit } = at('ruin', 'school', { size: 'standard' });
  assert.ok(placeAt(fogView(state, 'human'), place.q, place.r));
  assert.equal(placeAt(fogView(state, 'bot'), place.q, place.r), null);
  assert.ok(state.places.some(other => other.state === 'hidden'));
  // The person walks away; a robot sees to it in the fog.
  unit.alive = false;
  delete state.humansByPos[key(unit.q, unit.r)];
  for (const other of state.humans) if (hexDistance(other.q, other.r, place.q, place.r) <= 6) { other.alive = false; delete state.humansByPos[key(other.q, other.r)]; }
  const robot = spawnUnit(state, 'bot', 'robot', place.q, place.r);
  refreshFog(state);
  assert.ok(!state.fog.human.visible.has(key(place.q, place.r)));
  visit({ state, unit: robot, place }, 'copy');
  refreshFog(state);
  const remembered = placesSeen(state, 'human').find(other => other.id === place.id);
  assert.deepEqual([remembered.state, remembered.choice, remembered.by], ['known', null, null]);
  assert.equal(place.by, 'bot');
  const spot = HEX_DIRS.map(([dq, dr]) => ({ q: place.q + dq, r: place.r + dr })).find(hex => state.mapByKey[key(hex.q, hex.r)]?.terrain !== 'water' && state.botsByPos[key(hex.q, hex.r)] == null);
  spawnUnit(state, 'human', 'warrior', spot.q, spot.r);
  refreshFog(state);
  assert.equal(placesSeen(state, 'human').find(other => other.id === place.id).state, 'done');
});

test('a city takes in what it is built on, and nobody ploughs a place', () => {
  const { state, place } = at('ruin', 'school', { size: 'standard' });
  const worker = spawnUnit(state, 'human', 'worker', ...HEX_DIRS.map(([dq, dr]) => [place.q + dq, place.r + dr]).find(([q, r]) => state.mapByKey[key(q, r)]?.terrain !== 'water'));
  Object.assign(worker, { q: place.q, r: place.r });
  state.mapByKey[key(place.q, place.r)].terrain = 'plains';
  assert.equal(improveBlocker(state, worker, 'farm'), 'place-here');
  assert.equal(improveBlocker(state, worker, 'road'), null);
  addCity(state, 'human', place.q, place.r);
  assert.equal(placeAt(state, place.q, place.r), null);
});

// ---- The match around them ------------------------------------------------------------------------------

test('the hash, the photo and the book have them', () => {
  const { match, state, place, unit } = at('ruin', 'school');
  const action = { type: 'visit', unitId: unit.id, placeId: place.id, choice: 'bell' };
  assert.equal(wordFor(action), `v${unit.id}:${place.id},bell`);
  assert.deepEqual(actionFor(wordFor(action)), action);
  for (const bad of ['v', 'v3', 'v3:bell', 'v3:4,5,bell', 'v:4,bell']) assert.equal(actionFor(bad), null, bad);
  const before = stateHash(state);
  place.tale = 'cellar';
  assert.notEqual(stateHash(state), before);
  place.tale = 'school';
  assert.equal(stateHash(state), before);
  state.fog.human.places = {};
  assert.notEqual(stateHash(state), before, 'and what each side knows of them');
  refreshFog(state);
  giveOrder(match, action);
  play(match, round(match));
  const photo = JSON.parse(JSON.stringify(photoOf(state)));
  const other = newMatch({ seed: 5, size: 'small', handicap: 1 });
  layPhoto(other, photo);
  assert.equal(stateHash(other.state), stateHash(state));
  assert.deepEqual(placesSeen(other.state, 'human'), placesSeen(state, 'human'));
});

test('a language model sees the open places it knows, with what each way costs and gives, and can answer', () => {
  const { state, place, unit } = at('sleeper', 'flower', { side: 'bot', unitType: 'robot' });
  const view = fogView(state, 'bot');
  const legalActions = legalActionsFor(view, unit, 'bot');
  const said = serializeGameStateForAI({ gameState: view, unit, teamKind: 'bot', legalActions });
  const shown = said.places.find(other => other.id === place.id);
  assert.deepEqual(shown, {
    id: place.id, kind: 'sleeper', tale: 'flower', q: place.q, r: place.r,
    options: [{ choice: 'wake', cost: { prod: 8 }, gives: { joins: 'robot' } }, { choice: 'battery', cost: {}, gives: { prod: 14, wakes: 1 } }],
  });
  assert.equal(said.places.length, placesSeen(state, 'bot').length);
  assert.deepEqual(normalizeAction(`{"type":"visit","unitId":"${unit.id}","placeId":${place.id},"choice":" Battery "}`), { type: 'visit', unitId: unit.id, placeId: place.id, choice: 'battery' });
});

test('the built-in AI goes out of its way for a place, picks the way that suits it, and the calm neighbour leaves it alone', () => {
  const { state, place, unit } = at('ruin', 'cellar', { size: 'standard' });
  const legal = () => legalActionsFor(fogView(state, 'human'), unit, 'human');
  assert.equal(bestVisit(unit, legal(), fogView(state, 'human')).choice, 'down');
  unit.hp = 20;
  assert.equal(bestVisit(unit, legal(), fogView(state, 'human')).choice, 'cool', 'not with that little life');
  unit.hp = 95;
  // Two hexes away it walks there.
  const from = state.mapCells.find(cell => cell.terrain !== 'water' && hexDistance(cell.q, cell.r, place.q, place.r) === 3 && trace(fogView(state, 'human'), { ...unit, q: cell.q, r: cell.r }, place)?.turns <= 2);
  delete state.humansByPos[key(unit.q, unit.r)];
  Object.assign(unit, { q: from.q, r: from.r });
  state.humansByPos[key(from.q, from.r)] = unit.id;
  refreshFog(state);
  const step = visitNear(unit, 'human', legal(), fogView(state, 'human'));
  assert.equal(step.type, 'move');
  assert.ok(hexDistance(step.q, step.r, place.q, place.r) < 3);

  const calm = at('ruin', 'school', { side: 'bot', unitType: 'robot', mode: 'world', rival: 'calm' });
  assert.ok(!legalActionsFor(fogView(calm.state, 'bot'), calm.unit, 'bot').some(action => action.type === 'visit'));
  assert.equal(visit(calm, 'copy').reason, 'calm');
  assert.notEqual(chooseHeuristicAction(calm.unit, 'bot', legalActionsFor(fogView(calm.state, 'bot'), calm.unit, 'bot'), fogView(calm.state, 'bot'))?.type, 'visit');
});

test('whole matches: both sides see to places, in more than one way, and the board holds', () => {
  const seen = { human: 0, bot: 0 };
  const ways = new Set();
  for (const seed of [2, 3, 4]) {
    const match = createMatch(seed, 'standard');
    const { tell } = match;
    match.tell = (news, data) => {
      tell(news, data);
      if (news === 'events') for (const ev of data.events) if (ev.type === 'visited') { seen[ev.side] += 1; ways.add(`${ev.kind}.${ev.tale}.${ev.choice}`); }
    };
    for (let t = 0; t < 40; t++) playRound(match, { keepPlaying: true });
    assert.deepEqual(boardProblems(match.state), []);
  }
  assert.ok(seen.human >= 9 && seen.bot >= 9, JSON.stringify(seen));
  assert.ok(ways.size >= 15, `${ways.size}`);
});

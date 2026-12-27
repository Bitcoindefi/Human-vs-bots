// Favours (encargos.js): each one can be asked, done and paid, and nobody waits
// for ever.
import assert from 'node:assert/strict';
import test from 'node:test';

import { favourAction, workerJobs } from './ai-heuristic.js';
import { spawnUnit, refreshFog } from './ciclo.js';
import { askFavour, FAVOUR_IDS, FAVOUR_TURNS, favourNow, favourText, payFavour, peopleMet, stepFavour } from './encargos.js';
import { fogView } from './fog.js';
import { hexDistance, HEX_DIRS, key } from './hex.js';
import { landOf } from './mundo.js';
import { addCity, legalActionsFor } from './rules.js';
import { foundCityBlocker } from './empire.js';
import { setLanguage, TEXTS } from './textos.js';
import { createMatch } from './turn.js';

// A world where everybody has been met and there is something of everything.
function busy() {
  const { state } = createMatch(6, 'standard', { mode: 'world', rival: 'calm' });
  state.turn = 60;
  for (let i = 0; i < 2; i++) {
    const cell = landOf(state).find(c => hexDistance(c.q, c.r, state.cities[0].q, state.cities[0].r) >= 3 && !foundCityBlocker(state.mapByKey, state.cities, c.q, c.r, 'human'));
    addCity(state, 'human', cell.q, cell.r);
  }
  state.research.human.researched = ['seed_saving', 'surveying'];
  const kinds = [['hermit', 'goats'], ['tower', 'signal'], ['workshop', 'forge'], ['sleeper', 'counter'], ['ruin', 'names'], ['ruin', 'school']];
  // The workshop is a good walk from the nearest city: worth a road.
  const away = place => Math.min(...state.cities.filter(city => city.owner === 'human').map(city => hexDistance(city.q, city.r, place.q, place.r)));
  const land = state.places.filter(place => place.kind !== 'bridge');
  const [far] = land.splice(land.findIndex(place => away(place) > 2 && away(place) < 7), 1);
  land.splice(2, 0, far);
  kinds.forEach(([kind, tale], i) => Object.assign(land[i], { kind, tale, by: 'human', turn: 50, state: i === 5 ? 'known' : 'done', lit: i < 4 }));
  land[5].by = null;
  state.fog.human.places = { [land[5].id]: 'known' };
  const { bridge } = state.mapInfo.crossing;
  Object.assign(state.places.find(place => place.kind === 'bridge'), { by: 'human', state: 'done', lit: true });
  state.mapByKey[key(bridge.q, bridge.r)].road = true;
  const inland = landOf(state).filter(hex => HEX_DIRS.every(([dq, dr]) => state.mapByKey[key(hex.q + dq, hex.r + dr)]?.terrain !== 'water') && state.humansByPos[key(hex.q, hex.r)] == null);
  spawnUnit(state, 'human', 'robot', inland[3].q, inland[3].r);
  spawnUnit(state, 'human', 'warrior', inland[9].q, inland[9].r);
  const camp = { id: 900, q: inland[20].q, r: inland[20].r, hp: 40, hpMax: 40, cleared: false };
  state.camps = [camp];
  state.campsByPos = { [key(camp.q, camp.r)]: camp.id };
  refreshFog(state);
  state.fog.human.camps = { [key(camp.q, camp.r)]: { id: camp.id, q: camp.q, r: camp.r } };
  state.fog.human.seen = new Set(Object.keys(state.mapByKey));
  return state;
}

const put = (state, unit, { q, r }) => {
  delete state.humansByPos[key(unit.q, unit.r)];
  Object.assign(unit, { q, r });
  state.humansByPos[key(q, r)] = unit.id;
};

// Does by hand what a step asks for.
function fulfil(state, favour) {
  const step = favour.steps[favour.step];
  const [one, two, three] = state.humans.filter(unit => unit.alive && !['settler', 'worker'].includes(unit.unitType));
  if (['go', 'stay'].includes(step.do)) put(state, one, step);
  else if (['carry', 'take'].includes(step.do)) put(state, state.humans.find(unit => unit.id === favour.unitId), step);
  else if (step.do === 'gather') [one, two, three].forEach((unit, i) => put(state, unit, i ? { q: step.q + HEX_DIRS[i][0], r: step.r + HEX_DIRS[i][1] } : step));
  else if (step.do === 'road') for (const hex of landOf(state)) state.mapByKey[key(hex.q, hex.r)].road = true;
  else if (step.do === 'work') state.mapByKey[key(step.q, step.r)].improvement = 'farm';
  else if (step.do === 'flag') state.mapByKey[key(step.q, step.r)].owner = 'human';
  else if (step.do === 'clear') state.camps = [];
  else if (step.do === 'visit') state.places.find(place => place.id === step.placeId).state = 'done';
}

test('every favour can come up, is done in a step or two, and is told whole in both languages', () => {
  const told = new Set();
  const state = busy();
  assert.equal(peopleMet(state).length, 5);
  for (let i = 0; i < FAVOUR_IDS.length; i++) {
    const world = busy();
    world.world.favours = [...told];
    const favour = askFavour(world);
    assert.ok(favour, `after ${[...told].join()}`);
    assert.ok(!told.has(favour.id), 'the ones nobody asked for come first');
    told.add(favour.id);
    assert.deepEqual(JSON.parse(JSON.stringify(favour)), favour);
    // Everybody far from there, so that nothing is done by chance.
    const corner = landOf(world).filter(hex => favour.steps.every(step => hexDistance(step.q, step.r, hex.q, hex.r) > 2));
    if (!['picnic', 'sea'].includes(favour.id)) world.humans.forEach((unit, at) => put(world, unit, corner[at * 5]));
    let now = favour;
    const said = [];
    for (let turn = 0; turn < 8; turn++) {
      world.world.favour = now;
      for (const lang of ['en', 'es']) {
        setLanguage(lang);
        for (const part of ['', 'ask', 'brief', 'done']) said.push(favourText(favourNow(world), part));
      }
      setLanguage('en');
      fulfil(world, now);
      const next = stepFavour(world, now);
      now = next.favour;
      if (next.what === 'done') break;
      assert.ok(turn < 7, `${favour.id} never ends`);
    }
    assert.equal(now.step, now.steps.length, favour.id);
    for (const line of said) assert.doesNotMatch(line, /favour\.|undefined|null|\{|  |^ | [.,?]/, `${favour.id}: ${line}`);
    const city = world.cities.filter(own => own.owner === 'human').map(own => [own.prodBonus || 0, own.food || 0, own.pop]);
    const { progress } = world.research.human;
    payFavour(world, now);
    const after = world.cities.filter(own => own.owner === 'human').map(own => [own.prodBonus || 0, own.food || 0, own.pop]);
    assert.ok(progress !== world.research.human.progress || JSON.stringify(city) !== JSON.stringify(after), `${favour.id} left nothing`);
  }
  assert.deepEqual([...told].sort(), [...FAVOUR_IDS].sort());
});

test('a line for each part, and the one for a phone is short', () => {
  for (const id of FAVOUR_IDS) {
    for (const part of ['', '.ask', '.brief', '.done']) assert.ok(TEXTS[`favour.${id}${part}`], `${id}${part}`);
    for (const line of TEXTS[`favour.${id}.brief`]) assert.ok(line.length <= 48, line);
  }
});

test('nobody waits for ever, and what somebody carried is where it was if they fall', () => {
  const state = busy();
  state.world.favours = FAVOUR_IDS.filter(id => id !== 'boots');
  const favour = askFavour(state);
  assert.equal(favour.id, 'boots');
  state.humans.forEach(unit => { unit.alive = false; });
  assert.equal(stepFavour(state, favour).what, null);
  state.turn += FAVOUR_TURNS;
  assert.equal(stepFavour(state, favour).what, 'gone');
  assert.match(favourText({ ...favour, n: 1 }, 'gone'), /\w/);
  state.turn -= FAVOUR_TURNS;
  const carrier = spawnUnit(state, 'human', 'warrior', favour.steps[0].q, favour.steps[0].r);
  const next = stepFavour(state, favour);
  assert.deepEqual([next.what, next.favour.step, next.favour.unitId], ['next', 1, carrier.id]);
  assert.equal(favour.step, 0, 'the one before is as it was');
  carrier.alive = false;
  const back = stepFavour(state, next.favour);
  assert.deepEqual([back.what, back.favour.step, back.favour.unitId], [null, 0, null]);
  // Somebody else picks it up: it is not told again, and nobody waits any longer for it.
  const heir = spawnUnit(state, 'human', 'warrior', favour.steps[0].q, favour.steps[0].r);
  state.turn += 3;
  const again = stepFavour(state, back.favour);
  assert.deepEqual([again.what, again.favour.step, again.favour.unitId, again.favour.since], [null, 1, heir.id, next.favour.since]);
});

test('whoever plays for the person sees to them: the nearest one goes, the worker lays the road', () => {
  const state = busy();
  state.world.favours = FAVOUR_IDS.filter(id => id !== 'boots');
  state.world.favour = askFavour(state);
  const spot = favourNow(state);
  const soldiers = state.humans.filter(unit => unit.alive && !['settler', 'worker'].includes(unit.unitType));
  const going = soldiers.filter(unit => favourAction(unit, 'human', legalActionsFor(fogView(state, 'human'), unit, 'human'), fogView(state, 'human'))?.type === 'move');
  assert.equal(going.length, 1);
  assert.ok(soldiers.every(unit => hexDistance(unit.q, unit.r, spot.q, spot.r) >= hexDistance(going[0].q, going[0].r, spot.q, spot.r)));
  state.world.favours = FAVOUR_IDS.filter(id => id !== 'path');
  state.world.favour = askFavour(state);
  assert.equal(state.world.favour.id, 'path');
  assert.ok(workerJobs(fogView(state, 'human'), 'human').some(job => job.improvement === 'road' && job.score > 60));
});

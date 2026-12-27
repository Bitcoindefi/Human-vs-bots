// What the board is told of the living world: only what the viewer knows of it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

import { PLACE_KINDS, TALE_IDS } from './lugares.js';
import { herdsFor, hourOf, landscapeOf, placesFor, RUMOUR, rumoursFor } from './paisaje.js';
import { herdMood, herdSubject, placeMood, placeSubject, subjectOf } from './retratos.js';
import { createTeller } from './cuentos.js';
import { hexDistance, key } from './hex.js';

const vendor = new URL('../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export const resolve = (id, context, next) => id === 'three' ? { url: '${vendor}build/three.module.min.js', shortCircuit: true }
    : id.startsWith('three/addons/') ? { url: '${vendor}examples/jsm/' + id.slice(13), shortCircuit: true } : next(id, context);
`)}`, import.meta.url);
globalThis.self ??= globalThis;
const { baked } = await import('./hecho.js');
const { placeSite, PLACES, STAGES } = await import('./parajes.js');
const { banksOf } = await import('./parajes3d.js');
const { lightAt } = await import('./luz3d.js');
const { spotsOf } = await import('./fauna3d.js');
const { KIT_IDS } = await import('./pertrechos.js');
const { HERD_KINDS, HERDS } = await import('./fauna.js');
const { BEAST_KINDS, beastShape } = await import('./bichos.js');

const place = (id, q, extra = {}) => ({ id, kind: 'ruin', tale: 'well', q, r: 0, state: 'hidden', choice: null, by: null, lit: false, ...extra });
const fogOf = (seen, visible = seen, places = {}) => ({ seen: new Set(seen.map(q => key(q, 0))), visible: new Set(visible.map(q => key(q, 0))), places });

test('a place nobody has come upon is only a rumour, and only from close by', () => {
  const state = { places: [place(1, 3), place(2, 9), place(3, 1, { state: 'done', lit: true, by: 'bot' })] };
  const fog = fogOf([0, 1], [0, 1], { 3: 'done' });
  assert.deepEqual(placesFor(state, fog).map(one => [one.id, one.stage, one.by]), [[3, 'lit', 'bot']]);
  assert.deepEqual(rumoursFor(state, fog), [{ id: 1, q: 3, r: 0 }], 'and it does not say what it is');
  assert.ok(hexDistance(1, 0, 3, 0) <= RUMOUR);
  assert.equal(placesFor(state, null).length, 3);
  assert.deepEqual(rumoursFor(state, null), []);
});

test('one that somebody saw to while nobody looked is as it was seen last', () => {
  const state = { places: [place(1, 3, { state: 'done', by: 'bot' })] };
  assert.deepEqual(placesFor(state, fogOf([0, 3], [0], { 1: 'known' })).map(one => [one.state, one.stage, one.by]), [['known', 'open', null]]);
  assert.deepEqual(placesFor(state, fogOf([0, 3], [0, 3], { 1: 'done' })).map(one => [one.state, one.stage]), [['done', 'spent']]);
});

test('herds are drawn where they are in sight, and nowhere else', () => {
  const state = { herds: [{ id: 1, kind: 'rhea', q: 0, r: 0, size: 3, fear: 0, home: 7, by: 'human' }, { id: 2, kind: 'guanaco', q: 5, r: 0, size: 3, fear: 0, home: null, by: 'human' }] };
  assert.deepEqual(herdsFor(state, fogOf([0, 5], [0])).map(herd => [herd.id, herd.tame]), [[1, 'human']]);
  assert.deepEqual(herdsFor(state, null).map(herd => herd.tame), ['human', null]);
});

test('the day goes with the orders and the night is for the others', () => {
  const units = done => done.map((acted, id) => ({ id, alive: true, acted }));
  const state = done => ({ inMatch: true, matchMode: 'human-vs-llm', phase: 'player', humans: units(done), bots: [] });
  assert.equal(hourOf(state([false, false])), 0);
  assert.equal(hourOf(state([true, false])), 0.5);
  assert.equal(hourOf(state([true, true])), 1);
  assert.equal(hourOf({ ...state([true]), phase: 'ai' }), 2);
  assert.ok(hourOf({ ...state([true]), phase: 'ai', matchMode: 'llm-vs-llm' }) < 1, 'nobody blinks at two machines');
  const frame = landscapeOf({ ...state([false]), herds: [], places: [] }, 'human', fogOf([0]));
  assert.deepEqual(Object.keys(frame), ['herds', 'places', 'placesSignature', 'rumours', 'rumoursSignature', 'hour']);
});

test('the light never leaps and the night can be read', () => {
  const at = hour => lightAt(hour, { sun: colour(), up: colour(), down: colour(), dir: vector() });
  const power = light => light.power + light.air;
  let last = at(0);
  const { power: noon, air } = at(0.35);
  for (let hour = 0.05; hour <= 2; hour += 0.05) {
    const light = at(hour);
    assert.ok(Math.abs(power(light) - power(last)) < 0.1, `${hour}`);
    assert.ok(light.dir.dot(last.dir) > 0.99, `${hour}`);
    last = light;
  }
  assert.ok(power(last) > (noon + air) * 0.65);
  assert.ok(last.dir.y > 0.7);
});
const THREE = await import('three');
const colour = () => new THREE.Color();
const vector = () => new THREE.Vector3();

test('every tale of every place leaves its own thing, and one that is over looks like it', () => {
  assert.deepEqual(new Set(PLACES), new Set(PLACE_KINDS));
  for (const kind of PLACES) {
    const plain = new Set();
    for (const tale of TALE_IDS[kind]) {
      const sizes = STAGES.map(stage => {
        const shape = baked(placeSite(kind, tale, stage).site);
        assert.ok(shape.attributes.position.count / 3 < 2600, `${kind} ${tale} ${stage}: ${shape.attributes.position.count / 3}`);
        shape.computeBoundingBox();
        assert.ok(shape.boundingBox.max.y < 1.4 && Math.abs(shape.boundingBox.max.x) < 1.05, `${kind} ${tale}`);
        return shape.attributes.position.count;
      });
      assert.notEqual(sizes[0], sizes[2], `${kind} ${tale}: spent looks the same`);
      plain.add(sizes[0]);
    }
    assert.ok(plain.size > TALE_IDS[kind].length / 2, `${kind}: its tales look alike`);
  }
});

test('a bridge joins the two banks that are furthest apart', () => {
  const land = sides => [0, 1, 2, 3, 4, 5].map(i => sides.includes(i));
  assert.deepEqual(banksOf(land([1, 4])), [1, 4]);
  assert.deepEqual(banksOf(land([0, 1, 3])), [0, 3]);
  assert.deepEqual(banksOf(land([2])), [2, 5]);
  assert.deepEqual(banksOf(land([])), [0, 3]);
});

test('each animal has its room in the hex, and makes some for whoever comes', () => {
  assert.deepEqual(new Set(BEAST_KINDS), new Set(HERD_KINDS));
  for (const kind of HERD_KINDS) {
    assert.ok(beastShape(kind).attributes.position.count / 3 < 900, kind);
    for (let id = 1; id < 9; id++) {
      const spots = spotsOf({ id, q: id, r: 2, size: HERDS[kind].most, kind });
      for (const a of spots) {
        assert.ok(Math.hypot(a.dx, a.dz) < 0.62);
        for (const b of spots) assert.ok(a === b || Math.hypot(a.dx - b.dx, a.dz - b.dz) > 0.1, `${kind} ${id}`);
      }
      for (const { dx, dz } of spotsOf({ id, q: id, r: 2, size: 4, kind }, { crowded: true })) assert.ok(Math.hypot(dx, dz) > 0.5, 'whoever stands in the middle has it');
    }
  }
});

test('the names of the portraits, and how each one is doing', () => {
  assert.equal(herdSubject({ kind: 'rhea' }), 'herd-rhea');
  assert.equal(herdSubject({ kind: 'rhea', home: 4, by: 'bot' }), 'herd-rhea-bot');
  assert.equal(herdSubject({ kind: 'rhea', home: null, by: 'human' }), 'herd-rhea', 'half tamed is still wild');
  assert.equal(placeSubject({ kind: 'ruin', tale: 'well' }), 'place-ruin-well');
  assert.deepEqual([{ state: 'known' }, { state: 'done', lit: true }, { state: 'done', lit: false }, { stage: 'spent' }].map(placeMood), ['calm', 'lit', 'done', 'done']);
  assert.deepEqual([{ size: 5 }, { size: 2 }, { size: 5, fear: 3 }].map(herdMood), ['calm', 'weak', 'hit']);
  assert.deepEqual(KIT_IDS.map(unitType => subjectOf({ id: 1, kind: unitType === 'tank' ? 'human' : 'bot', unitType })), ['unit-tank', 'unit-mk2', 'unit-sentinel']);
});

test('the page hears of a herd once, of what its people do to one, and of a village that grew', () => {
  const said = [];
  const state = { inMatch: true, herds: [{ id: 1, kind: 'capybara', q: 0, r: 0, size: 4 }, { id: 2, kind: 'capybara', q: 2, r: 0, size: 4 }] };
  const teller = createTeller({ state, log: text => said.push(text), inSight: q => q === 0, nearText: () => 'near Haven', cityNear: () => 'Haven', whoIs: () => 'Alba', unitById: () => ({}), pushFx() {}, ours: side => side === 'human' });
  teller.look();
  teller.look();
  assert.equal(said.length, 1);
  assert.match(said[0], /^Capybaras near Haven/);
  const ev = { herdId: 1, kind: 'capybara', q: 0, r: 0, unitId: 4, cityId: 9, cityName: 'Haven' };
  teller.fauna({ news: [{ ...ev, type: 'herd_hunted', side: 'bot', food: 3, left: 3, from: null }, { ...ev, type: 'herd_fled', side: 'bot' }, { ...ev, type: 'herd_tended', side: 'human', care: 2 }] });
  assert.equal(said.length, 1, 'none of that is ours to tell');
  teller.fauna({ news: [{ ...ev, type: 'herd_hunted', side: 'human', food: 3, left: 2, from: null }, { ...ev, type: 'herd_hunted', side: 'bot', food: 3, left: 3, from: 'human' }] });
  assert.match(said[1], /Alba .* two left/);
  assert.match(said[2], /Somebody hunted the capybaras of Haven/i);
  teller.grew({ side: 'human', city: { name: 'Haven', pop: 5 } });
  assert.equal(said.length, 3);
  teller.grew({ side: 'human', city: { name: 'Haven', pop: 4 } });
  assert.match(said[3], /Haven is a town/);
});

test('the new files are plain ASCII', () => {
  for (const file of ['fauna.js', 'fauna3d.js', 'bichos.js', 'manadas.js', 'caserio.js', 'caserio3d.js', 'pueblos3d.js', 'parajes.js', 'parajes3d.js', 'durmiente.js', 'pertrechos.js', 'paisaje.js', 'luz3d.js', 'vida3d.js', 'cuentos.js']) {
    assert.match(readFileSync(new URL(file, import.meta.url), 'utf8'), /^[\x00-\x7f]*$/, file);
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MODEL_IDS, modelIdFor, normalizeFit, parseManifest, resolveModel } from './model-manifest.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const manifestText = readFileSync(new URL('../assets/models/manifest.json', import.meta.url), 'utf8');

test('the shipped manifest parses and lists exactly the 10 ids, all available with a licence', () => {
  const raw = JSON.parse(manifestText);
  assert.deepEqual(Object.keys(raw.models).sort(), [...MODEL_IDS].sort());
  const m = parseManifest(manifestText);
  assert.deepEqual(Object.keys(m.models).sort(), [...MODEL_IDS].sort());
  for (const id of MODEL_IDS) {
    const entry = m.models[id];
    assert.equal(entry.file, `${id}.glb`);
    assert.equal(entry.available, true, id);
    assert.equal(entry.kind, id.split('-')[0], id);
    // Units and cities come from Tripo; terrain props are built from Polyfork models (CC BY 4.0).
    assert.match(entry.license, id.startsWith('prop-') ? /Polyfork.*CC BY 4\.0/ : /Tripo/, id);
    // What the manifest says must survive parsing (no silent fallback).
    assert.equal(entry.fit, raw.models[id].fit, id);
    assert.equal(entry.maxHeight, raw.models[id].maxHeight, id);
    assert.equal(entry.rotationY, raw.models[id].rotationY ?? 0, id);
  }
});

test('every unit type maps to a model of its own side', () => {
  const HUMAN_MODELS = ['unit-warrior', 'unit-car', 'unit-pioneer'];
  const BOT_MODELS = ['unit-robot', 'unit-seeder'];
  for (const unitType of ['warrior', 'car', 'robot', 'settler', 'unknown']) {
    assert.ok(HUMAN_MODELS.includes(modelIdFor({ kind: 'human', unitType })), `human ${unitType}`);
    assert.ok(BOT_MODELS.includes(modelIdFor({ kind: 'bot', unitType })), `bot ${unitType}`);
  }
});

test('modelIdFor covers units, cities, props and unknown types', () => {
  assert.equal(modelIdFor({ kind: 'human', unitType: 'warrior' }), 'unit-warrior');
  assert.equal(modelIdFor({ kind: 'human', unitType: 'car' }), 'unit-car');
  assert.equal(modelIdFor({ kind: 'human', unitType: 'settler' }), 'unit-pioneer');
  assert.equal(modelIdFor({ kind: 'bot', unitType: 'robot' }), 'unit-robot');
  assert.equal(modelIdFor({ kind: 'bot', unitType: 'settler' }), 'unit-seeder');
  // Workers are procedural (models3d.js), outside the GLB manifest.
  assert.equal(modelIdFor({ kind: 'human', unitType: 'worker' }), 'unit-worker');
  assert.equal(modelIdFor({ kind: 'bot', unitType: 'worker' }), 'unit-digger');
  assert.ok(!MODEL_IDS.includes('unit-worker') && !MODEL_IDS.includes('unit-digger'));
  assert.equal(modelIdFor({ kind: 'human', unitType: 'zeppelin' }), 'unit-warrior');
  assert.equal(modelIdFor({ kind: 'bot', unitType: 'zeppelin' }), 'unit-robot');
  assert.equal(modelIdFor({ type: 'city', owner: 'human' }), 'city-human');
  assert.equal(modelIdFor({ type: 'city', owner: 'bot' }), 'city-bot');
  assert.equal(modelIdFor({ type: 'prop', terrain: 'forest' }), 'prop-forest');
  assert.equal(modelIdFor({ type: 'prop', terrain: 'hill' }), 'prop-hill');
  assert.equal(modelIdFor({ type: 'prop', terrain: 'desert' }), 'prop-desert');
  assert.equal(modelIdFor({ type: 'prop', terrain: 'plains' }), null);
});

test('resolveModel: url only for available entries; unknown ids use the side placeholder', () => {
  const m = parseManifest(manifestText);
  assert.equal(resolveModel(m, 'unit-car').url, '../assets/models/unit-car.glb');
  const off = parseManifest({ models: { 'unit-car': { available: false } } });
  assert.equal(resolveModel(off, 'unit-car').url, null);
  assert.equal(resolveModel(off, 'unit-car').placeholder, 'unit-car');
  const on = parseManifest({ models: { 'unit-car': { available: true, scale: 2 } } });
  assert.equal(resolveModel(on, 'unit-car').url, '../assets/models/unit-car.glb');
  assert.equal(resolveModel(on, 'unit-car').transform.scale, 2);
  const unknown = resolveModel(on, 'unit-dragon-bot');
  assert.equal(unknown.url, null);
  assert.equal(unknown.placeholder, 'unit-robot');
  assert.equal(resolveModel(on, 'whatever').placeholder, 'unit-warrior');
});

test('parseManifest never throws on garbage', () => {
  for (const bad of [null, undefined, '{', '[]', 42, { models: 3 }, { models: { 'unit-car': { scale: NaN, fit: -1, offset: [1, 'x'], file: '../../evil.glb', kind: 'boat' } } }]) {
    const m = parseManifest(bad);
    assert.deepEqual(Object.keys(m.models).sort(), [...MODEL_IDS].sort());
    const car = m.models['unit-car'];
    assert.equal(car.scale, 1);
    assert.ok(car.fit > 0);
    assert.equal(car.file, 'unit-car.glb');
    assert.equal(car.kind, 'unit');
    assert.doesNotThrow(() => resolveModel(m, 'unit-car'));
  }
  assert.doesNotThrow(() => resolveModel(null, 'unit-car'));
  assert.equal(parseManifest({ models: { 'unit-car': { scale: 0 } } }).models['unit-car'].scale, 1);
});

test('normalizeFit respects fit and maxHeight and grounds min.y', () => {
  const entry = { fit: 0.55, maxHeight: 0.9 };
  const tall = normalizeFit({ min: { x: -1, y: 2, z: -1 }, max: { x: 1, y: 6, z: 1 } }, entry);
  // 2 x 4 x 2: height limits (0.9 / 4) before footprint (0.95 / 2).
  close(tall.scale, 0.9 / 4);
  close(tall.offset[1], -2 * tall.scale);
  close(tall.offset[0], 0);
  const flat = normalizeFit({ min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 0.5, z: 4 } }, entry);
  close(flat.scale, (0.55 * Math.sqrt(3)) / 4);
  assert.ok(flat.scale * 0.5 <= 0.9);
  close(flat.offset[0], -2 * flat.scale);
  close(flat.offset[2], -2 * flat.scale);
  const turned = normalizeFit({ min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, { ...entry, rotationY: 90, scale: 2, offset: [0, 0.1, 0] });
  close(turned.rotationY, Math.PI / 2);
  close(turned.offset[1], 0.1);
});

test('M8: raiders use the procedural raider model, outside the GLB manifest', () => {
  assert.equal(modelIdFor({ kind: 'barbarian', unitType: 'raider' }), 'unit-raider');
  assert.ok(!MODEL_IDS.includes('unit-raider'));
});

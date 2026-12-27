import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { aiPlayerName, BUILT_IN, inSentence, modelOptions, modeName, requestedModel, rivalId, rivalOptions, RIVALS, spectatedSides } from './rival-labels.js';
import { STYLE_PERSONALITY } from './tech-tree.js';

const names = { 'model-a': 'Model A', 'model-b': 'Model B', 'model-c': 'Model C' };

test('the heuristic is the built-in AI or its rival by name, never a model', () => {
  assert.equal(aiPlayerName({ provider: 'heuristic', model: 'model-a', names }), BUILT_IN);
  assert.equal(aiPlayerName({ provider: 'heuristic', model: 'model-b', names, style: 'aggressive' }), 'Ram');
  assert.equal(aiPlayerName(), BUILT_IN);
  assert.equal(inSentence(aiPlayerName({ style: 'swarm' })), 'Swarm');
});

test('a configured language model shows the model it is asked for', () => {
  assert.equal(aiPlayerName({ provider: 'proxy', model: 'model-a', names, style: 'balanced' }), 'Model A');
  assert.equal(aiPlayerName({ provider: 'local-openai', model: 'llama3.1', names }), 'llama3.1');
  assert.equal(aiPlayerName({ provider: 'proxy', model: ' ', names }), 'Language model');
  assert.equal(aiPlayerName({ provider: 'mcp', model: 'decideTurn', names }), 'MCP tool decideTurn');
  assert.equal(inSentence('Model A'), 'Model A');
});

test('the label names what each provider is really asked for', () => {
  assert.equal(requestedModel({ provider: 'heuristic', model: 'model-a', selected: 'model-a' }), '');
  assert.equal(requestedModel({ provider: 'proxy', model: '', selected: 'model-b' }), 'model-b');
  assert.equal(requestedModel({ provider: 'proxy', model: ' own-model ', selected: 'model-b' }), 'own-model');
  // An empty field asks a local server for llama3.1 and MCP for decideTurn,
  // never for the rival picked in the list.
  assert.equal(requestedModel({ provider: 'local-openai', model: '', selected: 'model-b' }), 'llama3.1');
  assert.equal(requestedModel({ provider: 'mcp', model: '', selected: 'model-b' }), 'decideTurn');
});

test('a model that never answered is not named as the player', () => {
  const ask = { provider: 'proxy', model: 'model-a', names };
  assert.equal(aiPlayerName({ ...ask, stats: { calls: 0, fallbacks: 0 } }), 'Model A');
  assert.equal(aiPlayerName({ ...ask, stats: { calls: 6, fallbacks: 2 } }), 'Model A');
  assert.equal(aiPlayerName({ ...ask, stats: { calls: 6, fallbacks: 6 } }), 'Built-in AI (Model A did not answer)');
  assert.equal(inSentence(aiPlayerName({ ...ask, stats: { calls: 1, fallbacks: 1 } })), 'built-in AI (Model A did not answer)');
});

test('the rival select lists the four rivals by how they play, whoever answers for them', () => {
  assert.deepEqual(rivalOptions().map(o => o.value), ['balanced', 'aggressive', 'defensive', 'swarm']);
  assert.deepEqual(rivalOptions().map(o => o.label), ['Ballast (balanced)', 'Ram (aggressive)', 'Deadbolt (defensive)', 'Swarm']);
  for (const [id, rival] of Object.entries(RIVALS)) {
    assert.equal(rival.id, id);
    assert.ok(rival.line.length > 10 && rival.line.endsWith('.'));
    assert.ok(STYLE_PERSONALITY[id], `${id} is a style the built-in AI knows`);
  }
  assert.deepEqual(modelOptions(names)[0], { value: 'model-a', label: 'Model A' });
});

test('a rival id from an old match or a stale page still finds its rival', () => {
  assert.equal(rivalId('swarm'), 'swarm');
  assert.equal(rivalId('clawbot-v2'), 'swarm');
  assert.equal(rivalId('claude-3-opus'), 'aggressive');
  for (const odd of ['', null, undefined, 'toString', 'no-such']) assert.equal(rivalId(odd), 'balanced');
  assert.equal(rivalId('', 'swarm'), 'swarm');
});

test('the game names no retired model, and its default is one of the list', () => {
  const code = readFileSync(new URL('./game.js', import.meta.url), 'utf8');
  const list = code.match(/export const LLM_MODELS = \{([\s\S]*?)\};/)[1];
  const ids = [...list.matchAll(/'([^']+)': '/g)].map(m => m[1]);
  assert.ok(ids.length >= 4);
  assert.ok(ids.includes(code.match(/export const DEFAULT_MODEL = '([^']+)'/)[1]));
  assert.doesNotMatch(list, /claude-3|gpt-4|o1-mini|clawbot/);
});

test('sides and modes say LLM only with a language model', () => {
  assert.deepEqual(spectatedSides(false), { human: 'AI A', bot: 'Opponent AI' });
  assert.deepEqual(spectatedSides(true), { human: 'LLM A', bot: 'Opponent LLM' });
  assert.equal(modeName('human-vs-llm', false), 'Human vs AI');
  assert.equal(modeName('llm-vs-llm', true), 'LLM vs LLM');
});

test('the page ships with no model named as a player', () => {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /sonnet|opus|gpt|o1-mini|clawbot/i);
});

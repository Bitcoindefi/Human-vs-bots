import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { aiPlayerName, BUILT_IN, inSentence, modeName, rivalOptions, spectatedSides } from './rival-labels.js';

const MODELS = {
  'model-a': { name: 'Model A', style: 'balanced' },
  'model-b': { name: 'Model B', style: 'aggressive' },
  'model-c': { name: 'Model C', style: 'balanced' },
};
const names = Object.fromEntries(Object.entries(MODELS).map(([id, m]) => [id, m.name]));

test('the heuristic is the built-in AI, whatever model id is selected', () => {
  assert.equal(aiPlayerName({ provider: 'heuristic', model: 'model-a', names }), BUILT_IN);
  assert.equal(aiPlayerName({ provider: 'heuristic', model: 'model-b', names, style: 'aggressive' }), 'Built-in AI (aggressive)');
  assert.equal(aiPlayerName(), BUILT_IN);
  assert.equal(inSentence(aiPlayerName({ style: 'swarm' })), 'built-in AI (swarm)');
});

test('a configured language model shows the model it is asked for', () => {
  assert.equal(aiPlayerName({ provider: 'proxy', model: 'model-a', names, style: 'balanced' }), 'Model A');
  assert.equal(aiPlayerName({ provider: 'local-openai', model: 'llama3.1', names }), 'llama3.1');
  assert.equal(aiPlayerName({ provider: 'proxy', model: ' ', names }), 'Language model');
  assert.equal(aiPlayerName({ provider: 'mcp', model: 'decideTurn', names }), 'MCP tool decideTurn');
  assert.equal(inSentence('Model A'), 'Model A');
});

test('the rival select lists styles for the built-in AI and names for models', () => {
  assert.deepEqual(rivalOptions(MODELS, { llm: true }).map(o => o.label), ['Model A', 'Model B', 'Model C']);
  const own = rivalOptions(MODELS, { selected: 'model-a' });
  assert.deepEqual(own, [{ value: 'model-a', label: 'Built-in AI, balanced' }, { value: 'model-b', label: 'Built-in AI, aggressive' }]);
  // The selected id survives even when another id has the same style.
  assert.deepEqual(rivalOptions(MODELS, { selected: 'model-c' }).map(o => o.value), ['model-c', 'model-b']);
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

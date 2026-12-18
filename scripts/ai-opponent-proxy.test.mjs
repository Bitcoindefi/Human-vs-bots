import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildProviderRequest,
  extractActionFromProviderResponse,
  PROMPT,
  resolveProxyConfig,
  trimTrailingSlashes,
} from './ai-opponent-proxy.mjs';
import { PROVIDER_PROMPT } from '../demo/human-vs-bots/ai-opponent.js';

test('the proxy PROMPT is the browser providers\' contract v2 prompt, word for word', () => {
  assert.equal(PROMPT, PROVIDER_PROMPT);
  for (const word of ['produce', 'research', 'reason', 'subject', 'legalActions', 'JSON only']) assert.ok(PROMPT.includes(word), word);
});

test('both provider requests carry the v2 prompt and forward produce and research payloads untouched', () => {
  const payload = {
    gameState: { turn: 5, subject: { kind: 'city', id: 4, name: 'Relay Prime' } },
    legalActions: [{ type: 'produce', cityId: 4, itemId: 'robot' }, { type: 'produce', cityId: 4, itemId: 'settler' }],
  };
  const openai = buildProviderRequest({ config: resolveProxyConfig({ AI_OPPONENT_PROVIDER: 'openai', OPENAI_API_KEY: 'k' }), payload });
  const openaiBody = JSON.parse(openai.options.body);
  assert.equal(openaiBody.messages[0].content, PROVIDER_PROMPT);
  assert.deepEqual(JSON.parse(openaiBody.messages[1].content), payload);
  const anthropic = buildProviderRequest({ config: resolveProxyConfig({ AI_OPPONENT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' }), payload });
  const anthropicBody = JSON.parse(anthropic.options.body);
  assert.equal(anthropicBody.system, PROVIDER_PROMPT);
  assert.deepEqual(JSON.parse(anthropicBody.messages[0].content), payload);
  assert.deepEqual(extractActionFromProviderResponse('openai', {
    choices: [{ message: { content: '```json\n{"type":"research","techId":"surveying","reason":"roads"}\n```' } }],
  }), { type: 'research', techId: 'surveying', reason: 'roads' });
});

test('trimTrailingSlashes removes final slash runs without touching the URL body', () => {
  assert.equal(trimTrailingSlashes('https://api.openai.com/v1///'), 'https://api.openai.com/v1');
  assert.equal(trimTrailingSlashes('https://api.anthropic.com'), 'https://api.anthropic.com');
});

test('resolveProxyConfig keeps provider secrets on the server side', () => {
  const config = resolveProxyConfig({
    AI_OPPONENT_PROVIDER: 'openai',
    OPENAI_API_KEY: 'server-only-key',
    AI_OPPONENT_MODEL: 'gpt-4o-mini',
    AI_OPPONENT_PORT: '8999',
  });

  assert.deepEqual(config, {
    provider: 'openai',
    model: 'gpt-4o-mini',
    port: 8999,
    openaiApiKey: 'server-only-key',
    anthropicApiKey: '',
    openaiBaseUrl: 'https://api.openai.com/v1',
    anthropicBaseUrl: 'https://api.anthropic.com',
  });
});

test('buildProviderRequest maps OpenAI requests to chat completions', () => {
  const request = buildProviderRequest({
    config: resolveProxyConfig({
      AI_OPPONENT_PROVIDER: 'openai',
      OPENAI_API_KEY: 'server-only-key',
      AI_OPPONENT_MODEL: 'gpt-4o-mini',
    }),
    payload: { gameState: { turn: 2 }, legalActions: [{ type: 'wait', unitId: 3 }] },
  });

  assert.equal(request.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(request.options.headers.Authorization, 'Bearer server-only-key');
  assert.equal(JSON.parse(request.options.body).model, 'gpt-4o-mini');
});

test('extractActionFromProviderResponse reads JSON action text from OpenAI and Anthropic shapes', () => {
  assert.deepEqual(extractActionFromProviderResponse('openai', {
    choices: [{ message: { content: '{"type":"wait","unitId":3}' } }],
  }), { type: 'wait', unitId: 3 });

  assert.deepEqual(extractActionFromProviderResponse('anthropic', {
    content: [{ type: 'text', text: '{"type":"attack","unitId":3,"targetId":7}' }],
  }), { type: 'attack', unitId: 3, targetId: 7 });
});

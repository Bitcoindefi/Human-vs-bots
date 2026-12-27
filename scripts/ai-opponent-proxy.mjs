import http from 'node:http';

// Contract v2 (M7): the same system prompt the browser providers send
// (PROVIDER_PROMPT in demo/human-vs-bots/ai-opponent.js); a test keeps the
// two identical. The proxy stays standalone, so the text is copied here.
export const PROMPT = [
  'You are one side in Human-vs-bots, a hex strategy game, and you run the whole empire.',
  'Each request asks for one decision: gameState.subject says what it is for (a unit, a city\'s production, or research; a unit decision also has gameState.activeUnit).',
  'Choose exactly one action from the supplied legalActions array and copy its fields exactly.',
  'Return JSON only, with no markdown or prose.',
  'Unit actions: move, attack, conquer, wait, found_city (a settler founds a city on its tile), improve (a worker builds a road, farm or mine on its tile over several turns); moving a soldier onto an empty enemy city lays siege to it: it stops on the next hex and makes one attempt, which takes 1 off the city\'s siegeLeft, costs the soldier 12 HP and ends its turn; at 0 the soldier walks in and the city is yours, and a whole turn without an attempt puts siegeLeft back to siegeMax, so bring several soldiers at once; a city with an enemy unit inside cannot be besieged until that unit is beaten, so a soldier of yours inside your own city keeps it safe; visit (a unit on a place of gameState.places, or on the hex next to it, sees to it in one of its two ways: choice; the place says what each way costs and gives, it ends the turn of the unit, and nobody can do it again); a unit with moves left is asked again after it moves.',
  'City action: {"type":"produce","cityId":N,"itemId":"..."} queues a unit, building or project in that city. Research action: {"type":"research","techId":"..."} picks the technology to study; progress is kept when you switch.',
  'gameState.myCities, myResearch, availableTechs and era describe your own empire only; you never see the rival\'s queues or research.',
  'Win by Conquest (take every rival city), Dominion (60% of the land inside your borders for 3 turns) or Science (research Deep Signal and keep a Beacon transmitting for 5 turns).',
  'When gameState.world is true there is nothing to win and no last turn: you are the calm neighbour of somebody who lives on the same island. Settle, work the land and keep your distance; legalActions never offers a siege, and offers a blow against the other side only for a few turns after it hit you.',
  'Neutral raiders (gameState.barbarians) and their camps (gameState.camps) attack both sides; attack actions list them like any enemy, and clearing a camp gives your nearest city 15 production. A camp marked remembered: true is out of sight: it is where you last saw it, and its HP is unknown.',
  'Combat: the defender gains from hills, forests, its city, Ramparts and fortifying (a soldier that waits with all its moves), the attacker takes counter-damage unless its blow destroys the defender, infantry beats mounted, mounted beats armor and armor beats infantry.',
  'You may add a short "reason" string (max 120 characters) next to the action fields; it is shown to the players.',
].join(' ');

function parseJson(text) {
  if (typeof text !== 'string') return text;
  const trimmed = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  return JSON.parse(trimmed);
}

export function trimTrailingSlashes(value) {
  let result = String(value || '');
  while (result.endsWith('/')) {
    result = result.slice(0, -1);
  }
  return result;
}

export function resolveProxyConfig(env = process.env) {
  return {
    provider: (env.AI_OPPONENT_PROVIDER || 'openai').toLowerCase(),
    model: env.AI_OPPONENT_MODEL || env.OPENAI_MODEL || env.ANTHROPIC_MODEL || 'gpt-4o-mini',
    port: Number(env.AI_OPPONENT_PORT || 8787),
    openaiApiKey: env.OPENAI_API_KEY || '',
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    openaiBaseUrl: env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    anthropicBaseUrl: env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com',
  };
}

export function buildProviderRequest({ config, payload }) {
  if (config.provider === 'anthropic') {
    if (!config.anthropicApiKey) throw new Error('ANTHROPIC_API_KEY is required for anthropic provider.');
    return {
      url: `${trimTrailingSlashes(config.anthropicBaseUrl)}/v1/messages`,
      options: {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          'x-api-key': config.anthropicApiKey,
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 160,
          temperature: 0,
          system: PROMPT,
          messages: [{ role: 'user', content: JSON.stringify(payload) }],
        }),
      },
    };
  }

  if (!config.openaiApiKey) throw new Error('OPENAI_API_KEY is required for openai provider.');
  return {
    url: `${trimTrailingSlashes(config.openaiBaseUrl)}/chat/completions`,
    options: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      }),
    },
  };
}

export function extractActionFromProviderResponse(provider, json) {
  if (provider === 'anthropic') {
    const text = json?.content?.find(item => item?.type === 'text' && typeof item.text === 'string')?.text;
    return parseJson(text);
  }
  return parseJson(json?.choices?.[0]?.message?.content);
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : {};
}

// The upstream call is cancelled when the browser gives up (it aborts its
// fetch after its own timeout, which closes this response) or after
// AI_OPPONENT_TIMEOUT_MS (default 15 s), so a dropped request stops costing
// provider tokens instead of running on in the background.
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 15000;

export async function handleDecideRequest(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }
  if (req.method !== 'POST' || !req.url.startsWith('/decide')) {
    sendJson(res, 404, { error: 'Use POST /decide.' });
    return;
  }

  const upstream = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) upstream.abort(new Error('client closed the request'));
  };
  res.on('close', onClose);
  const timeoutMs = Number(env.AI_OPPONENT_TIMEOUT_MS) > 0 ? Number(env.AI_OPPONENT_TIMEOUT_MS) : DEFAULT_UPSTREAM_TIMEOUT_MS;
  const timer = setTimeout(() => upstream.abort(new Error('upstream timeout')), timeoutMs);
  try {
    const payload = await readBody(req);
    const config = resolveProxyConfig(env);
    const request = buildProviderRequest({ config, payload });
    const providerResponse = await fetchImpl(request.url, { ...request.options, signal: upstream.signal });
    const providerJson = await providerResponse.json();
    if (!providerResponse.ok) {
      sendJson(res, providerResponse.status || 502, { error: providerJson });
      return;
    }
    sendJson(res, 200, { action: extractActionFromProviderResponse(config.provider, providerJson) });
  } catch (error) {
    if (upstream.signal.aborted && res.destroyed) return;
    const status = upstream.signal.aborted ? 504 : 500;
    sendJson(res, status, { error: error instanceof Error ? error.message : String(error) });
  } finally {
    clearTimeout(timer);
    res.off?.('close', onClose);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = resolveProxyConfig(process.env);
  const server = http.createServer((req, res) => {
    handleDecideRequest(req, res).catch(error => {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    });
  });
  server.listen(config.port, '127.0.0.1', () => {
    console.log(`AI opponent proxy listening on http://127.0.0.1:${config.port}/decide`);
  });
}

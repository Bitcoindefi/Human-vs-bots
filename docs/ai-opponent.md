# AI Opponent Provider

The browser demo can now route opponent turns through a real AI decision provider while keeping the existing rule-based bot as a safe fallback.

## Decision Contract

Each provider receives a compact public state:

- current turn and match mode
- active unit position and health
- visible living units
- visible map cells with terrain and owner
- an explicit `legalActions` array

When the game has cities, the state also carries `cities`: `[{ id, owner, name, q, r, pop }]`. Older states without cities serialize exactly as before.

The provider must return JSON only. The game validates the returned action against `legalActions`; invalid JSON, unavailable providers, timeouts, or illegal actions fall back to the built-in heuristic bot.

Replies wrapped in a markdown code fence (three backticks, optionally tagged `json`) are accepted: the fence is stripped before parsing, the same way the proxy's `parseJson` does it.

Example response:

```json
{ "type": "attack", "unitId": 3, "targetId": 7, "reason": "Finish the wounded warrior" }
```

Supported action types:

- `move`: `{ "type": "move", "unitId": 3, "q": 5, "r": 4 }`. Moving a military unit into an empty enemy city captures it (the city loses 1 pop and is razed at 0 pop).
- `conquer`: `{ "type": "conquer", "unitId": 3, "q": 5, "r": 4 }`. Only for a loose tile: never a city tile or a hex inside any other side's city borders (cells with a `cityId`). Cities change hands only by capture.
- `attack`: `{ "type": "attack", "unitId": 3, "targetId": 7 }`
- `found_city`: `{ "type": "found_city", "unitId": 3 }`. Only a settler gets it, on its own tile, when the tile is land, no city stands within 2 hexes, and the tile is not enemy-owned. The same rule lives in `empire.canFoundCity`, and a shared test keeps the two in step.
- `wait`: `{ "type": "wait", "unitId": 3 }`
- `improve`: `{ "type": "improve", "unitId": 3, "improvement": "farm" }`. Only a worker gets it, for `road`, `farm` or `mine` on its own tile when the terrain allows it, the tile has no such work yet, is neither a city tile nor owned by the other side, and the side knows any required tech (Smeltery for a mine). It is offered only when the game state carries `rules.improvements`, so older states and fixtures get exactly the actions they had before.

Settlers and workers never get `attack` or `conquer` entries and cannot move into an enemy city.

Replies are normalized per type: each action keeps `type`, `unitId` and only the fields its type lists (`q` and `r` for move and conquer, `targetId` for attack, `improvement` for improve), so extra fields never reach the legality check.

### Optional reason

A reply may carry a `reason` string next to the action fields (or next to `action` in the `{ "action": {...}, "reason": "..." }` shape). It is trimmed to 120 characters and returned as `decision.rationale`; it never becomes part of `decision.action`, so legality checks only ever see the action fields.

### Timeout

`createAIOpponentController({ provider, fallbackDecider, timeoutMs })` races every `provider.decideTurn` call against `timeoutMs` (default 8000 ms). When the provider does not answer in time, the controller returns the heuristic fallback with `source: 'fallback'` and `reason: 'timeout'`, and the game logs that the provider timed out. A slow answer that arrives later is ignored.

## Provider Modes

### Heuristic

Default mode, and the default on the public site. No network calls, credentials or API cost. Real LLMs are bring-your-own: the cloud proxy, a local OpenAI-compatible endpoint, or an MCP tool.

### Cloud Proxy

Use this for OpenAI or Anthropic without exposing API keys in the browser. Run the server-side proxy:

```bash
AI_OPPONENT_PROVIDER=openai \
AI_OPPONENT_MODEL=gpt-4o-mini \
OPENAI_API_KEY=... \
node scripts/ai-opponent-proxy.mjs
```

Then set the in-game endpoint to:

```text
http://127.0.0.1:8787/decide
```

For Anthropic:

```bash
AI_OPPONENT_PROVIDER=anthropic \
AI_OPPONENT_MODEL=claude-3-5-sonnet-latest \
ANTHROPIC_API_KEY=... \
node scripts/ai-opponent-proxy.mjs
```

Do not put production API keys into the static frontend. Keep them in the proxy process environment.

### Local OpenAI-Compatible

For Ollama, LM Studio, llama.cpp, or vLLM, select `Local OpenAI-compatible` and set:

```text
Endpoint: http://localhost:11434/v1
Model: llama3.1
```

The browser calls `/chat/completions` on the configured local endpoint. No key is sent unless that endpoint is already fronted by local infrastructure that requires one.

### MCP Tool

Select `MCP tool` and provide the tool name, defaulting to `decideTurn`. The page expects a browser-injected client:

```js
window.HumanVsBotsMcp = {
  async callTool(name, payload) {
    return { content: [{ text: '{"type":"wait","unitId":3}' }] };
  }
};
```

The tool receives `{ gameState, legalActions }` and must return one legal action as JSON text.

## Anti-Farm Metadata

Proof snapshots and `start_game` payloads include:

```json
{
  "antiFarm": {
    "aiControlsHumanSide": false,
    "aiVsAi": false,
    "opponentProvider": "local-openai",
    "rewardEligible": true
  }
}
```

`LLM vs LLM` and any match where AI controls the human side are marked `rewardEligible: false` so automated games cannot be treated as farmable reward activity.

Matches started without a connected wallet ("Start Game (no wallet)") are practice matches. Their metadata adds `"walletless": true` and forces `"rewardEligible": false`, and every proof snapshot carries a top-level `walletless` flag. No `start_game`, `submit_zk_proof` or `end_game` call is sent for them. When `walletless` is not set, the metadata is unchanged from before.

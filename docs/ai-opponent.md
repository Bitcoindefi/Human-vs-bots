# AI Opponent Provider

The browser game can route the opponent's decisions through a real AI decision provider while keeping the built-in heuristic as a safe fallback. Since M7 (contract v2) the AI runs the whole empire: what it researches, what each city builds, and every unit order.

## Decision Contract (v2)

An AI side plays its turn as a series of single decisions, in this order:

1. **Research**, when the side is not studying anything (at the start, and again whenever a tech completes).
2. **Production**, one decision for every own city whose queue is empty.
3. The city phase runs (cities grow, build and make science); a tech that completes here leads to another research decision.
4. **Units**, those next to a visible enemy first, then settlers, then the rest. A unit with moves left is asked again (up to 3 provider asks per unit per turn, then the heuristic).

Each decision is one request to the provider. The request carries a compact, fog-filtered public state:

- current turn, match mode and the deciding `team`
- what the decision is for: `activeUnit` for a unit decision, `subject` for a city or research decision
- the living units the side can see, the map cells it has seen (terrain, owner, and roads and improvements it knows of), and the cities it knows: `[{ id, owner, name, q, r, pop, siegeLeft, siegeMax }]` (the siege attempts the city can still take, and how many when it is whole)
- `places`: the places of the island the side knows and has not seen dealt with (`lugares.js`), `[{ id, kind, tale, q, r, options: [{ choice, cost, gives, blocked? }] }]`. `cost` is in `prod` and `food` of the nearest city, `life` of the unit and `turns` it stays there; `gives` has `prod`, `food`, `sci`, `people`, `heal`, `level`, `show` (hexes around it that are seen once), `watch` (the same, for good), `point` (another place, or where the rival lives), `joins` (who comes along), `wakes` (raiders that come after the unit), `work` (production per turn for some turns), `good` (a resource near the city) and `pass` (the bridge). `blocked: true` marks a way that cannot be paid now
- an explicit `legalActions` array
- since M8, when the state has them: `resource` on cells, the neutral `barbarians` (raiders, `kind: "barbarian"`) the side can see and the raider `camps` it knows, and `level` and `fortified` on units. Raiders and camps block their hex and appear as `attack` targets for soldiers; clearing a camp gives the side's nearest city 15 production. A state without them serializes as before.
- the side's own empire (only its own; never the rival's queues or research):
  - `myCities`: `[{ id, name, q, r, pop, queue: [itemId...], progress, yields: { food, prod, sci }, buildings }]`
  - `myResearch`: `{ current, progress, researched: [...] }`
  - `availableTechs`: `[{ id, name, cost, era }]`
  - `era` (0 to 3), `turn` and `sciencePerTurn`

A request without `subject` and without the empire block serializes exactly as contract v1 did (a unit decision), so v1 providers keep working for unit orders.

The provider must return JSON only. The game validates the returned action against `legalActions`; invalid JSON, unavailable providers, timeouts, or illegal actions fall back to the built-in heuristic. Replies wrapped in a markdown code fence (three backticks, optionally tagged `json`) are accepted: the fence is stripped before parsing, the same way the proxy's `parseJson` does it.

### Payload examples

A city decision (the request body the proxy and the local provider send, shortened):

```json
{
  "gameState": {
    "turn": 7,
    "mode": "human-vs-llm",
    "team": "bot",
    "subject": { "kind": "city", "id": 12, "name": "Relay Prime" },
    "units": [{ "id": 14, "kind": "bot", "unitType": "robot", "q": 9, "r": 4, "hp": 120, "hpMax": 120 }],
    "cells": [{ "q": 9, "r": 4, "terrain": "plains", "owner": "bot" }],
    "cities": [{ "id": 12, "owner": "bot", "name": "Relay Prime", "q": 9, "r": 5, "pop": 3, "siegeLeft": 7, "siegeMax": 7 }],
    "legalActions": [
      { "type": "produce", "cityId": 12, "itemId": "robot" },
      { "type": "produce", "cityId": 12, "itemId": "settler" },
      { "type": "produce", "cityId": 12, "itemId": "granary" }
    ],
    "era": 0,
    "myCities": [{ "id": 12, "name": "Relay Prime", "q": 9, "r": 5, "pop": 3, "queue": [], "progress": 0, "yields": { "food": 5, "prod": 4, "sci": 1 }, "buildings": [] }],
    "myResearch": { "current": "surveying", "progress": 6, "researched": ["seed_saving"] },
    "availableTechs": [{ "id": "stoneshaping", "name": "Stoneshaping", "cost": 14, "era": 0 }],
    "sciencePerTurn": 1
  },
  "legalActions": ["...the same list..."]
}
```

Reply:

```json
{ "type": "produce", "cityId": 12, "itemId": "settler", "reason": "Open land to the east" }
```

A research decision has `"subject": { "kind": "research" }` and research actions:

```json
{ "type": "research", "techId": "tally_marks", "reason": "Archives for the Beacon race" }
```

A unit decision has `activeUnit` (and no `subject`):

```json
{ "type": "attack", "unitId": 3, "targetId": 7, "reason": "Finish the wounded warrior" }
```

### Action types

- `produce`: `{ "type": "produce", "cityId": 12, "itemId": "settler" }`. Only for an own city, only for an item its side has unlocked and the city can queue now (a settler needs pop 2, a building is built once, one Beacon per side).
- `research`: `{ "type": "research", "techId": "surveying" }`. Only for a tech the side can study now (or the one in progress). Progress is kept when the side switches.
- `move`: `{ "type": "move", "unitId": 3, "q": 5, "r": 4 }`. Moving a soldier onto an empty enemy city lays siege to it: the soldier stops on the next hex and makes one attempt, which takes 1 off `siegeLeft`, costs it 12 HP and ends its turn. At 0 the soldier walks in and captures the city (it loses 1 pop and is razed at 0 pop). After a whole turn without an attempt `siegeLeft` is back at `siegeMax`. A city with an enemy unit inside cannot be besieged.
- In a world (`gameState.world: true`, the mode with no end and nobody to beat) the side is a calm neighbour: a `move` onto a rival city is never legal, and an `attack` on the other side only for 4 turns after it was hit.
- `conquer`: `{ "type": "conquer", "unitId": 3, "q": 5, "r": 4 }`. Only for a loose tile: never a city tile or a hex inside any other side's city borders (cells with a `cityId`). Cities change hands only by capture.
- `attack`: `{ "type": "attack", "unitId": 3, "targetId": 7 }`
- `found_city`: `{ "type": "found_city", "unitId": 3 }`. Only a settler gets it, on its own tile, when the tile is land, no city stands within 2 hexes, and the tile is not enemy-owned. The same rule lives in `empire.canFoundCity`, and a shared test keeps the two in step.
- `wait`: `{ "type": "wait", "unitId": 3 }`
- `improve`: `{ "type": "improve", "unitId": 3, "improvement": "farm" }`. Only a worker gets it, for `road`, `farm` or `mine` on its own tile when the terrain allows it, the tile has no such work yet, is neither a city tile nor owned by the other side, and the side knows any required tech (Smeltery for a mine). It is offered only when the game state carries `rules.improvements`, so older states and fixtures get exactly the actions they had before.

Settlers and workers never get `attack` or `conquer` entries and cannot move into an enemy city. A decision only ever lists actions of its own kind (a city decision lists only `produce` actions), so a unit order sent for a city decision is illegal and falls back.

- `visit`: `{ "type": "visit", "unitId": 3, "placeId": 41, "choice": "bell" }`. For a unit on the hex of an open place or on the next one, once for each of its two ways that can be paid. It ends the unit's turn, and the place is done for both sides. The calm rival of a world never gets it.

Replies are normalized per type with a field whitelist: each action keeps `type`, its id (`unitId` for unit orders, `cityId` for `produce`, none for `research`) and only the fields its type lists (`q` and `r` for move and conquer, `targetId` for attack, `improvement` for improve, `placeId` and `choice` for visit, `itemId` for produce, `techId` for research). Text fields are trimmed and lower-cased; extra fields never reach the legality check.

### Optional reason

A reply may carry a `reason` string next to the action fields (or next to `action` in the `{ "action": {...}, "reason": "..." }` shape). It is trimmed to 120 characters and returned as `decision.rationale`; it never becomes part of `decision.action`, so legality checks only ever see the action fields. The game shows it in the Opponent feed.

### Timeout

`createAIOpponentController({ provider, fallbackDecider, timeoutMs })` races every `provider.decideTurn` call against `timeoutMs` (default 8000 ms). When the provider does not answer in time, the controller returns the heuristic fallback with `source: 'fallback'` and `reason: 'timeout'`. The call also gets an `AbortSignal` (`decideTurn({ gameState, legalActions, signal })`) that fires on timeout; the proxy and local providers pass it to `fetch`, so a hung request is dropped instead of left open. The proxy (`scripts/ai-opponent-proxy.mjs`) in turn aborts its upstream OpenAI or Anthropic request when the browser closes the connection, or after `AI_OPPONENT_TIMEOUT_MS` (default 15000), so a dropped call stops costing provider tokens. A slow answer that arrives later is ignored.

### Budget

Each AI side gets a budget per turn: at most `maxCalls` provider calls (default 12) and `maxMs` milliseconds spent waiting on them (default 20000), both editable in the game's AI panel (Calls, Seconds). `createTurnBudget({ maxCalls, maxMs })` builds one; the controller takes it as `budget`, asks it before each call, cuts a call at the time left, and records each call (time, timeout, failure). Past the budget every remaining decision of that turn comes from the heuristic with `source: 'auto'` and `reason: 'budget'`. With the default settings a bot turn can never wait more than 20 s on its provider (and never more than `timeoutMs x maxCalls`). The heuristic provider needs no budget and makes no calls.

Apart from the budget, a unit asks the provider at most 3 times a turn; after that the heuristic decides it locally without a call (`unit cap`). A worker on a job asks only the heuristic whether to keep working (it keeps working unless a threat comes close; staying on the job is not shown in the feed).

The game adds the turn's numbers to `state.aiStats` per side: `calls`, `fallbacks` (timeouts, errors and illegal replies), `timeouts`, `auto` (decisions past the turn budget only) and `capped` (unit orders past a unit's 3 asks). Every proof snapshot carries them as `aiStats` (they are not part of the state hash: how long a provider took never changes what was played). The game log warns "the heuristic played the rest" only when a turn had fallbacks or budget overflows.

### Controller API

```js
const controller = createAIOpponentController({ provider, fallbackDecider, getLegalActions, timeoutMs, budget });
// One decision. subject: { kind: 'unit' | 'city' | 'research', id }.
const decision = await controller.decide({ gameState, subject, teamKind, legalActions, extra });
// decision: { source, action, legalActions, reason?, rationale? }
// source: the provider id, 'fallback' (timeout, error, illegal reply), 'auto' (budget spent) or 'none' (nothing legal).
// The v1 call still works and is a wrapper:
await controller.decideUnitAction({ gameState, unit, teamKind });
```

`rules.getLegalCityActions(state, city)` and `rules.getLegalResearchActions(state, side)` list the city and research choices; `rules.applyAction` applies `produce` and `research` like any unit order.

## The Opponent feed

Every decision appears in the game's Opponent feed (the list-icon pill in the status line) with a tag:

- `[LLM]`: the provider's own pick, with its reason.
- `[auto]`: the heuristic stood in, with why: `budget`, `timeout`, `illegal reply`, `provider error`, `unit cap` (a unit past its 3 asks this turn) or `worker` (a worker leaving its job because a threat came close).
- `[heuristic]`: the heuristic is the chosen provider.

For example `[LLM] Relay Prime: produce Sentinel - "raiders east"` or `[auto] Robot #14: move 2 hexes east toward Haven (budget)`. Unit orders name a direction and the nearest city the player knows, never raw coordinates. The open panel names what is being decided right now ("Bots are deciding: Relay Prime: production"), closes with Esc, a tap outside it, its close button or when the player selects a unit or city, and stays clear of the map tools and the turn dock.

Fog: in Human vs LLM the feed deliberately shows the rival's research and production choices (with the model's reasons), which the rival never sees of the player; the panel says so in its legend. A rival unit order is shown only if the unit started or ended it where the player can see; the others collapse into one "Other orders out of sight" line with no count, so the feed does not give away the size of a hidden army. In LLM vs LLM each side has its own tab and every line is shown.

## Difficulty

Difficulty no longer changes unit stats (the old per-model attack and hit point multipliers are gone, so models compare fairly). It is a disclosed handicap on the bot side's production and science: Easy 0.75, Normal 0.9, Hard 1.05. With the same player on both sides the bots, who move second, win 3 of 4 at 1 and it is even at 0.9. The status line shows it and every proof carries `handicap: { side, difficulty, multiplier }`.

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

The proxy forwards `{ gameState, legalActions }` untouched and sends the same system prompt as the browser providers (`PROVIDER_PROMPT` in `ai-opponent.js`; a test keeps the two identical). Do not put production API keys into the static frontend. Keep them in the proxy process environment.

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

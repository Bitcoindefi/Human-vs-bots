# Human-vs-bots

[![Godot Web build](https://github.com/Bitcoindefi/Human-vs-bots/actions/workflows/godot-build.yml/badge.svg)](https://github.com/Bitcoindefi/Human-vs-bots/actions/workflows/godot-build.yml)

Turn-based strategy game with a Web3-ready flow on Stellar.

## What this project is

`Human-vs-bots` is a browser game with:

- Hex map battles on a seeded random island (small, standard or large), played under fog of war
- Cities that grow and run production queues (units and buildings)
- Two battle modes:
  - **Human vs AI**: you against the built-in AI
  - **AI vs AI** simulation, which you watch
- The opponent runs its whole empire (research, what each city builds, every unit), played by the built-in heuristic AI (a real LLM only when you connect one yourself), with every decision and its reason in an Opponent feed and a per-turn call and time budget
- A disclosed difficulty handicap on the bots' production and science; units have the same stats for every side and model
- In-map controls: orders on a card over the selected unit, production on a card next to the selected city, and the turn button in the corner of the map
- A menu drawer for match setup, sound, the AI provider, stats and the event log

## Run locally (direct game entry)

From repo root:

```bash
python3 -m http.server 4180 --directory /workspaces/Human-vs-bots
"$BROWSER" http://127.0.0.1:4180/
```

Root (`/`) redirects directly to the game.

Main game route:

- `demo/human-vs-bots/index.html`

The old prototype route, `demo/civ-lite/`, was retired in M10 and now redirects to the game.

## Code layout

- `demo/human-vs-bots/`: the game page. `game.js` holds the state, the match lifecycle and the wiring (actions with their log and animation, the AI turns, cities and research with their news, proofs, sound, boot); `render.js` the map container, camera, sprites, frame model and the 2D / 3D switch (`render2d.js`, `render3d.js`, `fog-field.js` with `fog3d.js` for the look of the fog in both, and `ground.js` with `rivers.js` for the land, drawn by `terrain3d.js` and `terrain2d.js`); `ui.js` the HUD, panels, cards, goals strip, briefing and end card; `input.js` selection, pointer, touch, keyboard and every control listener. `phone-hud.js` (what the two phone bars show, which message goes first and where it goes), `map-tags.js` (where a city's name tag hides the least) and `rival-labels.js` (who is named as the player) are small pure modules with tests. The rules are pure modules next to them: `rules.js` (the one legal-action engine for taps, every AI and the simulator), `empire.js`, `victory.js`, `fog.js`, `terrain-work.js`, `barbarians.js`, `tech-tree.js`, and `turn.js`, the pure turn engine that the browser game shares and the headless simulator runs.
- `demo/engine/`: the reused pure models the game imports (city, production, tech, combat, barbarian, resource, setup, ux), each with its test. Sound lives in the game folder (`audio-events.js`, saved by `settings.js` under `hvb-audio-v1`). One level deep, so `demo/*/*.test.mjs` finds every test.
- `demo/assets/`: `unciv/` (the Unciv sprites, MPL-2.0, see `demo/assets/unciv/ATTRIBUTION.md`), `models/` (the 3D models and their credits) and `audio/`.
- `demo/vendor/three/`: three.js, vendored.

## Gameplay overview

- Select mode: **Human vs AI** or **AI vs AI** (they read Human vs LLM and LLM vs LLM once an LLM provider is connected)
- Choose the rival's style, difficulty (Easy: bots -15% production and science, Normal: no handicap, Hard: bots +15%; shown in the status line, which on a phone is in the menu, and written into every proof), map size and an optional map seed (the same seed and size always give the same island; blank picks a random one; `?seed=42&size=large` in the URL prefills both)
- Start the match from the setup card or the corner button, then play every turn on the map:
  - Tap one of your units: a card over it shows its orders (Found city, Conquer tile, Wait, Next unit) and its moves left. Green hexes are every hex it can still reach this turn, red rings are attacks. The card always keeps those hexes clear.
  - Movement: plains and desert cost 1 move, forest and hills 2, water is closed. Warriors, robots and settlers have 1 move; the Car, Tank, Robot Mk2 and Sentinel have 2, so they can cross two plains hexes in a turn or keep moving after a short step. A unit with all its moves can always step one hex, even into a forest. Entering an enemy city captures it and ends the move. With a mouse, hovering a green hex shows what the move costs.
  - Tap one of your cities (twice when a unit stands in it): a card next to it (a sheet along the bottom on phones) shows its stats, what it is building and how many turns are left, and a button for each thing it can build.
  - The corner button says what comes next: Start match, End turn (with how many units can still act, and a second line naming what finishes soonest, such as "Archive in 1, Seed Saving in 7"), or Bots are playing. Chips above it jump to the next idle unit ("Next unit (3 waiting)") or to a city with nothing to build.
  - Each of your turns opens with a briefing of up to three lines on what happened since your last turn (a city grew or finished a build, a tech was researched, a foe came into sight, a city was raided, lost or captured). Tap a line to look at it: the camera glides there and rings the spot, or the city or research menu opens. On a phone it waits in the menu, and the Menu button carries a small number while there is something new to read.
  - Workers (after Surveying) improve the hex they stand on: a road (2 turns, any land), a farm (3 turns, plains or desert, +1 food) or a mine (4 turns, hills, +1 production, needs Smeltery). Their card shows each order with its turns; a working worker keeps at it each turn until done. Moving from road to road (cities count as roads) costs a third of a move, so a car on a road chain crosses many hexes in one turn.
  - Keys: Enter or E ends the turn, Space or N selects the next unit (Shift + N faces north in 3D), B founds a city, C conquers a tile, H makes a unit wait, I builds a farm or mine and R a road with a Worker, Esc closes cards (the end card, the goals details and the briefing too, topmost first).
- Fog of war: each side sees 2 hexes around its units and cities (3 for cars and for units on hills) and remembers what it has seen. The unexplored area is one dark, even chart sheet with a soft edge, seen hexes are dimmed and lose some colour, and enemy units and cities show only while in sight. The AI, heuristic or LLM, gets the same fogged view; with no enemy in sight the heuristic scouts toward the nearest unseen hex. In AI vs AI the View select in the menu picks whose fog the board shows.
- Research: your cities make science (the capital +1, Archives and Datahalls more). Pick a tech in the Research panel of the menu, or with Change on a city card; if you pick nothing, the game picks one and says so in the log. Twelve original techs in four eras (Frontier, Foundry, Circuit, Orbital) unlock walls, granaries, Archives, markets, Workshops, Datahalls, stronger units (Car and Tank for humans, Robot Mk2 and Sentinel for bots), +1 sight, and finally the Beacon. Cities change look with each era.
- Combat: an attack shows its outcome before you commit ("Attack Raider: Warrior deals 16, counter 8 (Hill defense)") by the cursor with a mouse and on the unit card on touch. Hills and forest help the defender, cities add +25% (Ramparts +15% more), and waiting with all moves fortifies a unit (+25%). Infantry beats mounted units, mounted beat armor, armor beats infantry. The defender strikes back unless the blow destroys it, units gain experience and promotions (Lv on the unit), and wounded units that rest (Wait, or simply left without orders at End Turn) heal a little each turn, faster on their own land.
- Raiders and resources: from turn 8 raider camps appear in unseen land away from the capitals. Raiders ride out toward the nearest city, attack lone units and raid undefended cities next to them (up to half the build in progress, then they ride home; a city is raided at most once every 3 turns). Clearing a camp gives the nearest city +15 production for its next build. Iron, horses, gems and spices on the map add production, food or science to the city that works the hex; a mine on iron stacks.
- Win by conquest, by Dominion (60% of the land inside your city borders for 3 turns) or by Science: research Deep Signal, build the Beacon (120 production, one per side) and keep it transmitting for 5 turns. Capturing the Beacon's city cancels it. Each victory can be switched off in the setup card. Otherwise the match ends at the turn limit (60 turns on a small map, 75 standard, 90 large; phones start on the small map) and the higher score wins: pop + 2 per tech + 3 per city + 10 per Beacon turn, ties broken by cities, then techs, then pop.
- Phones: a slim bar on top has the turn, what your cities make and Menu; a bar at the bottom has the main action for what is selected and End turn; the board gets the rest. Goals, briefing, status, the Opponent feed, the map controls and the event log are in the menu. Held sideways, the menu is a sheet on the right.
- Goals: a strip under the status line (in the menu on a phone) shows the race on every track for both sides (cities, land share and hold streak, era and Beacon countdown, score and the turn limit; what the fog hides shows as "?"). Tap it for one sentence per track. The end screen says who won, how and when, with the final score and a chart of both scores per turn taken from the proofs, plus Play again, Export proofs and See the map.
- Animation: in 3D units walk hex by hex, attacks lunge and show the damage, and the opponent's turn plays move by move with the camera following each visible actor. Tap the map, press Esc or use Skip animation to play the rest at once. The play button on the map (or A) switches between full and fast; the Animation setting in the menu also turns it off. Motion starts off when the system asks for reduced motion.
- Opponent feed: the bronze list-icon pill in the status line (in the menu on a phone) opens a list of the AI's decisions per turn: what it researches, what each city builds and its unit orders, each with the stated reason and a tag. LLM means the model chose; auto means the heuristic stood in because the turn budget ran out, the provider timed out, returned an error or answered with an illegal move, or a unit had used up its 3 provider asks (unit cap); heuristic means the free heuristic is the chosen provider. In Human vs AI you see the rival's research and builds, but unit orders you could not see only show as one "Other orders out of sight" line. While the AI decides, the pill shows thinking dots and the open panel names what is being decided. Esc, a tap outside or the close button puts the panel away. In AI vs AI each side has a tab, and Auto-play (a chip above the corner button) runs rounds until you pause.
- AI budget: in the menu under AI provider, Calls and Seconds cap what each side may spend on its provider per turn (12 calls and 20 s by default; each call times out after 8 s). The panel shows the last turn's numbers.
- Event log: a chronicle grouped by turn, newest first, with an icon per kind and filters for Combat, Cities and Research.
- Map view: a 3D board (three.js, vendored, needs WebGL 2) or the flat 2D map, switched with the 2D and 3D buttons (on the map, or in the menu on a phone) or with V; 2D is the automatic fallback. Sound (music and effects, with sliders and mute) starts after the first click or key press; the speaker button in the top bar mutes it.

## Who plays the rival

The built-in heuristic AI plays every bot, and the page says so: the setup
card, the messages, the header and the end card name "built-in AI", with one of
four styles (balanced, aggressive, swarm or defensive). A style changes no unit
stat.

A model name shows only when you connect a language model yourself under AI
provider in the menu (a server-side proxy, a local OpenAI-compatible endpoint
or an MCP tool). The rival select then lists the models. See
[`docs/ai-opponent.md`](docs/ai-opponent.md) for the provider contract (v2),
the budget, configuration, and anti-farm metadata.

## Web3 / ZK flow in the demo

UI includes:

- Wallet connection
- Match lifecycle (`start_game`, turn progression, `end_game` with the winner, reason, turn and both scores; a match closed with End Game sends no winner, only the side ahead on the score)
- Proof snapshot generation and export (`JSON`). Each snapshot carries the map seed and size, `rulesVersion` (`0.9`), each side's techs, era, Beacon and score, the turn limit, the result once the match is over (winner, reason, turn), the difficulty handicap, `aiStats` (provider calls, fallbacks, timeouts, auto decisions past the turn budget and capped unit orders per side), and a `stateHash` (FNV-1a over the canonical JSON of the turn, hex owners, roads, improvements, units with their work and combat stats, cities, research, Beacons, resources, raiders and camps, the turn limit, the victory toggles and the dominion streaks), so a match state can be reproduced and checked. The exported JSON starts with the seed, map size, rulesVersion, turn limit, victories and result
- `?fastsci=1` multiplies science by 10 for local testing; those matches are tagged `fastsci` in the proof and never reported to the hub

The flow is aligned with Stellar hackathon architecture and is prepared for deeper contract integration.

## Stellar Game Hub leaderboard

The game is also published on [Stellar Game Hub](https://stellargame.vercel.app/games/human-vs-bots). When it runs inside
the hub's launcher, `demo/human-vs-bots/hub-bridge.js` reports the score of each finished **Human vs LLM** match and the
hub adds it to its leaderboard. A win is worth 1000, plus 250 on Normal or 500 on Hard, plus up to 600 for winning in
few turns and 50 per city held. A loss or a draw scores the cities held and the turns survived. LLM vs LLM simulations
and matches closed with End Game do not count. Opened on its own domain the bridge does nothing.

## Screenshots


![Main Gameplay](docs/screenshots/main-gameplay.png)


## Useful scripts

- `node --test demo/*/*.test.mjs scripts/*.test.mjs` runs every unit test, including `brand.test.mjs` (no legacy or trademarked naming under `demo/`) and `sim.test.mjs`, a headless heuristic-vs-heuristic simulation of 5 seeded matches of 80 turns each on the pure turn engine (`turn.js`) and the same rules engine (`rules.js`) that the human taps and every AI use, plus a 60-turn LLM vs LLM run where a mock provider answers random legal actions and 10% garbage through the AI controller and budget, with 0 illegal applications
- `scripts/serve-demos.sh`
- `scripts/serve-human-vs-bots.sh`
- `scripts/game-studio.sh`
- `scripts/ai-opponent-proxy.mjs`

## Godot project

The base Godot project lives in `godot/` and requires Godot 4.x.

To open it, import `godot/project.godot` from the Godot Project Manager or run:

```bash
godot4 --editor --path godot
```

If your Godot 4 executable is named `godot`, use that command instead.

Install the matching Godot export templates before exporting for the first time.
Then export the Web build from the repository root:

```bash
make godot-export
```

The command detects `godot4` or `godot`, runs the `Web` export preset in headless
mode, and writes the generated entry point to `dist/index.html`. The generated
`dist/` directory is intentionally not tracked.

Godot Web exports expose a defensive `WebBridge` autoload for asynchronous
wallet, Stellar commit/reveal, and ZK proof operations. The browser function,
callback, and payload contract is documented in
[`godot/web/README.md`](godot/web/README.md).

### Godot Web CI/CD

The [Godot Web build workflow](.github/workflows/godot-build.yml) runs for every
pull request and every push to `main`. Its `build` job installs and caches Godot
4.7.0 plus the matching Web export templates, calls `make godot-export`, and
uploads `dist/` as the GitHub Pages artifact.

For pushes to `main`, the `deploy` job publishes that artifact to the
`github-pages` environment with `actions/deploy-pages`. Pull requests build and
upload the artifact for validation but never deploy it. The repository's Pages
source must be set to **GitHub Actions** under **Settings → Pages**.

## Third-party references and licenses

- Unciv art (MPL-2.0): the 2D tree, city, camp and unit sprites in `demo/assets/unciv/`, listed with the license link in `demo/assets/unciv/ATTRIBUTION.md`
- Stellar/Game Studio quickstart alignment
- 3D units and cities (`demo/assets/models/unit-*.glb`, `city-*.glb`): generated with Tripo AI (tripo3d.ai) on a paid API account; see the Tripo terms of service.
- 3D terrain props (`demo/assets/models/prop-*.glb`): built from free [Polyfork](https://polyfork.dev) models under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified (placed together, scaled, joined, quantized). Not affiliated with or endorsed by Polyfork. Per-model credits:
  - `prop-forest.glb`: [Young Pine](https://polyfork.dev/asset/young-pine-0d7695), [Pine Tree](https://polyfork.dev/asset/pine-tree-3ea075), by Polyfork, CC BY 4.0, modified
  - `prop-hill.glb`: [Large Boulder](https://polyfork.dev/asset/large-boulder-a29b99), [Medium Rock](https://polyfork.dev/asset/medium-rock-e08405), [Small Rock](https://polyfork.dev/asset/small-rock-db33a7), by Polyfork, CC BY 4.0, modified
  - `prop-desert.glb`: [Sandstone Outcrop](https://polyfork.dev/asset/sandstone-outcrop-75800b), [Saguaro Cactus](https://polyfork.dev/asset/saguaro-cactus-6b27eb), by Polyfork, CC BY 4.0, modified
  Full credit lines are in `demo/assets/models/CREDITS.txt`; per-model notes are in `demo/assets/models/manifest.json`.
- three.js (MIT), vendored in `demo/vendor/three/`

License files in repo root:

- `THIRD_PARTY_UNCIV_LICENSE.txt`
- `THIRD_PARTY_STELLAR_LICENSE.txt`

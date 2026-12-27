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
- In-map controls: orders on a card tied to the selected unit, with its portrait, production on a card tied to the selected city, and the sun in the corner that ends the turn
- A notebook under the turn for the briefing, the ways to win, research, the rival's decisions and what happened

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

- `demo/human-vs-bots/`: the game page. `game.js` holds the state, the match lifecycle and the wiring (actions with their log and animation, the AI turns, cities and research with their news, proofs, sound, boot); `render.js` the map container, camera, sprites, frame model and the 2D / 3D switch (`render2d.js` with `fichas2d.js` for the pieces of the flat map, `render3d.js`, `fog-field.js` with `fog3d.js` for the look of the fog in both, and `ground.js` with `rivers.js` for the land, drawn by `terrain3d.js` and `terrain2d.js`); `portada.js` the cover, `pausa.js` the pause, the settings and the machine room; `ui.js` the turn bar, the cards, the notices with a face, the notebook and the end screen, drawn with `piel.js` (the skin: every frame, button and state, carved for people and stamped for the machine, one drawing per size and state), `iconos.js` (the icons) and `voces.js` (which line goes) with `textos.js` (every line, in both languages), over `styles.css` (where things go) and `piel.css` (how they look); `input.js` selection, pointer, touch, keyboard and every control listener. `phone-hud.js` (who speaks and when, which orders a card shows, where a card goes and which message comes first), `map-tags.js` (where a city's name tag hides the least) and `rival-labels.js` (who is named as the player) are small pure modules with tests. The rules are pure modules next to them: `rules.js` (the one legal-action engine for taps, every AI and the simulator), `empire.js`, `victory.js`, `fog.js`, `terrain-work.js`, `barbarians.js`, `tech-tree.js`, and `ciclo.js`, the one place where a turn is played, in the same order for the browser, for the headless simulator (`turn.js`) and for a match that is played again. `libro.js` writes a match down as its setup and its orders, which is how it is saved, exported and taken up again, and `sello.js` seals it: one changed order gives another seal. `foto.js` keeps the board of the turn under way in the browser, so a match of hundreds of turns opens at once; the orders are still what counts.
- `demo/engine/`: the reused pure models the game imports (city, production, tech, combat, barbarian, resource, setup, ux), each with its test. Sound lives in the game folder (`audio-events.js`, saved by `settings.js` under `hvb-audio-v1`). One level deep, so `demo/*/*.test.mjs` finds every test.
- `demo/assets/`: `unciv/` (the Unciv sprites, MPL-2.0, see `demo/assets/unciv/ATTRIBUTION.md`), `models/` (the 3D models and their credits) and `audio/`.
- `demo/vendor/three/`: three.js, vendored.

## Gameplay overview

- On the cover, pick who goes and who is against, and press Play; from there to moving somebody is three taps. Continue takes up the match you left, with the city, the turn and how long ago (it keeps itself after every order). There is one saved match: Play and World say so on the button itself and wait for a second press before they take its place. World is an island with no rival, no last turn and nothing to win
- The match, on the cover, has who plays (you against a rival, or two AIs while you watch), the difficulty (Easy: bots -25% production and science, Normal: -10%, Hard: +5%; shown in the notebook and written into every proof), the map size, the ways to win and whether a World has a calm neighbour
- In a World (`mundo.js`, `metas.js`) raiders still ride, and come back 40 turns after you clear the last camp. There is room for 2 people, 2 more with every city and 1 more with every 3 who live in them (pioneers do not count: one per city at most, and none once the island has no place left for a city); the notebook says how many there are and how many fit. One of your people has an idea now and then (join two cities by road, see the whole island, raise the Beacon): one at a time, never a duty, and another one comes along when it is left alone. What gets done stays in the notebook and in the event log with its turn. The island goes on for as long as you stay: when nothing new has come up for six to nine turns, somebody you met asks for a favour (`encargos.js`: the hermit's kettle, oil for the tower, a robot that wants to see the sea), or a place turns up that nobody had seen. Six worlds of 200 turns and one of 400 never went more than 10 turns without something new to do. The calm neighbour settles at least 6 hexes from the cities it knows of, stops at some 30% of the island, never besieges a city, and hits only whoever hit it in the last 4 turns
- Two languages, English and Spanish (`textos.js`): the one of the browser first, then the one picked in Settings; `?lang=es` in the URL wins over both
- Then play every turn on the map:
  - Tap one of your units: a card tied to it shows its face, how it is, its steps left and its orders (Go to, Explore, what its trade does, Rest; More when there are more than four). Go to folds the card into a strip under the bar, so the place behind it is in reach. Then tap where to go, near or far: the route is drawn with its turns, and the unit walks on by itself every time you end the turn, until it arrives or something stops it: a foe that comes into sight within 5 hexes (raiders within 3), a blow, or a shut way. Sent at a rival city, it stops only for the ones it is about to touch. When one of your own people shuts the only way, the board says who; somebody already on the way waits a couple of turns for it to clear. An order that cannot be given says why on its own button. Red rings are attacks. Tap the unit again, tap the water or press Esc to put it down.
  - Movement: plains and desert cost 1 move, forest and hills 2, water is closed. Units on foot have 3 moves; the Car, Tank, Robot Mk2 and Sentinel have 6; raiders have 2. A unit walks past its own people, and never stops on top of them; rivals, raiders and camps shut the way. A unit can stop half way and go on later in the turn with what it has left. An enemy city with nobody inside is besieged, not entered: a soldier walks up to it and makes one attempt, which takes 1 off what the city can hold, costs the soldier 12 HP and ends its turn. A city holds for 6 attempts, 4 more with Ramparts and 1 more for every 2 people; at 0 the soldier walks in and takes it, and a whole turn without an attempt makes it whole again. A soldier inside keeps a city from being besieged. With a mouse, pointing at a hex draws the route there with the turns it takes.
  - Tap one of your cities (twice when a unit stands in it): a card tied to it shows its portrait, what is on the bench and how many turns are left, what it holds out against a siege, and the faces of what it can build next. When there are more than four, More shows them all, with the city's figures. A tap on what waits its turn takes it off the list.
  - The sun in the corner ends the turn (Enter or E): it has a long ray for each unit that can still act, and its tooltip names what finishes soonest. Bottom left, whoever waits for orders says so, first the task a match starts with (found a second city, or walk to the land marked on the board where it can be founded), then a city with idle hands; a tap goes there. On a phone only the face shows, but the first task of a match is also said in words.
  - What happened since your last turn (a city grew or finished a build, a tech was researched, a foe came into sight, a city was raided, besieged, lost or captured) waits in the notebook, up to three lines, and the most urgent one is told over the board by somebody with a face. Tap a line, or Look, and the camera glides there. The turn block carries a mark while there is something new to read.
  - Workers (after Surveying) improve the hex they stand on: a road (2 turns, any land), a farm (3 turns, plains or desert, +1 food) or a mine (4 turns, hills, +1 production, needs Smeltery). A watchtower (3 turns, any land) sees 5 hexes around with nobody up there, 6 on a hill, and a fence (1 turn, any land) lets your own people through and no raider. Their card shows each order with its turns; a working worker keeps at it each turn until done. Roads and fences are drawn: press Road or Fence, drag over the map with a finger or the mouse (or tap where it ends, or pick hexes with the arrows), read how many hexes and turns it takes, and Do it; the Worker follows the line by itself, hex after hex, and stops when raiders come into sight (`obra.js`). Moving from road to road (cities count as roads) costs a third of a move, so a car on a road chain crosses many hexes in one turn.
  - Keys: Enter or E ends the turn, G picks a place to go, X explores, Space or N selects the next unit (Shift + N faces north in 3D), P opens the next city (Tab goes into its card), B founds a city, C claims land, H rests a unit, I builds a farm or mine, R draws a road, L a fence, T puts up a watchtower and K a sign with a Worker, Q looks in at a place and J plants a flag. With somebody picked the arrows point at a hex, in words too, and Enter gives the order there: go, attack, besiege, open the city. Esc closes cards and the notebook, topmost first, and with nothing open it pauses.
- Fog of war: each side sees 3 hexes around its units and cities (4 for cars and for units on hills) and remembers what it has seen, including what a unit walked past. The unexplored area is one even sheet of pale chart paper with a soft edge, seen hexes are dimmed and lose some colour, and enemy units and cities show only while in sight. The AI, heuristic or LLM, gets the same fogged view; with no enemy in sight the heuristic scouts toward the nearest unseen hex. In AI vs AI the machine room picks whose fog the board shows.
- Research: your cities make science (the capital +1, Archives and Datahalls more). Pick a tech in the Research panel of the menu, or with Change on a city card; if you pick nothing, the game picks one and says so in the log. Twelve original techs in four eras (Frontier, Foundry, Circuit, Orbital) unlock walls, granaries, Archives, markets, Workshops, Datahalls, stronger units (Car and Tank for humans, Robot Mk2 and Sentinel for bots), +1 sight, and finally the Beacon. Cities change look with each era.
- Combat: an attack shows its outcome before you commit ("Attack Raider: Warrior deals 16, counter 8 (Hill defense)") by the cursor with a mouse and on the unit card on touch. Hills and forest help the defender, cities add +25% (Ramparts +15% more), and waiting with all moves fortifies a unit (+25%). Infantry beats mounted units, mounted beat armor, armor beats infantry. The defender strikes back unless the blow destroys it, units gain experience and promotions (Lv on the unit), and wounded units that rest (Rest, or simply left without orders at End turn) heal a little each turn, faster on their own land.
- Places (`lugares.js`): a medium island hides from 10 to 14 of them in the fog (5 to 7 on a small one, 14 to 19 on a large one): ruins, workshops nobody works in, a hermit, signal towers, a fallen bridge, robots asleep. Each one has a tale and two ways of dealing with it, and what each way costs (production, food or life, or some turns there) and gives is said before you choose. Whoever is on it or on the next hex can do it; it takes the rest of its turn, and then it is done for everybody. What you choose stays: a tower you light goes on seeing for you, a forge works for the nearest city while its coal lasts, a robot wakes up a friend or an enemy, the bridge opens the way to an islet that is out of reach until then, and a hermit moves house and remembers you. Which places and which tales come out of the seed of the map, never the same one twice on an island
- Herds (`fauna.js`): guanacos on the high ground, capybaras by the water and rheas in the open graze, move house, grow, split and run from whoever comes near. A soldier who ends the turn beside one hunts (3 or 4 food for the nearest city), a pioneer or a Worker who does so three times tames it: from then on it stays by that city and feeds it every turn, one herd a city. The last two of a herd are never hunted, so they do not run out
- Words of the player: tap the name on a card to change what a city or somebody is called, let a Worker put up a sign with up to 32 letters, and plant flags anywhere you have seen. The news calls the places by those names, and all of it goes into the book of the match. The little map (`minimapa.js`), in the corner on a computer and in the notebook everywhere, has what you know of the island on it: touch it to go there
- A city looks like what it is (`caserio.js`, `caserio3d.js`): a village, from 4 people a town and from 9 a city, with one more house for everybody who moves in and each building it has raised standing in its own corner. A turn is a day (`luz3d.js`): the light goes gold as your people run out of things to do, and it is night while the others play. With less movement it is always the same clear hour
- Raiders and resources: from turn 8 raider camps appear in unseen land away from the capitals. Raiders ride out toward the nearest city, attack lone units and raid undefended cities next to them (up to half the build in progress, then they ride home; a city is raided at most once every 3 turns). Clearing a camp gives the nearest city +15 production for its next build. Iron, horses, gems and spices on the map add production, food or science to the city that works the hex; a mine on iron stacks.
- Win by conquest, by Dominion (60% of the land inside your city borders for 3 turns) or by Science: research Deep Signal, build the Beacon (120 production, one per side) and keep it transmitting for 5 turns. Capturing the Beacon's city cancels it. Each victory can be switched off in The match, on the cover. Otherwise the match ends at the turn limit (60 turns on a small map, 75 standard, 90 large; phones start on the small map) and the higher score wins: pop + 2 per tech + 3 per city + 10 per Beacon turn, ties broken by cities, then techs, then pop.
- Phones: the same pieces, smaller. The card goes under or over its unit with its four orders in a row, the rival is only its face (tap it to read what is known of it), its turn is one strip under the bar, and the news comes as a strip at the top when no card is open. Held sideways, the card goes beside its unit.
- Goals: a strip in the notebook shows the race on every track for both sides (cities, land share and hold streak, era and Beacon countdown, score and the turn limit; what the fog hides shows as "?"). Tap it for one sentence per track. The end screen says who won, how and when, with the final score and a chart of both scores per turn taken from the proofs, plus Play again, Export proofs and See the map.
- Animation: in 3D people round their corners and machines turn in clicks along the route, attacks lunge and show the damage, and the opponent's turn plays move by move (2 to 7 seconds) with the camera going to each visible actor that is off the view or under a card. Tap the map, press Esc or use Skip to play the rest at once. A switches between full and fast; Movement, in Settings, also turns it off. Motion starts off when the system asks for reduced motion.
- The rival: a plate at the top right has its face, its name and the most urgent thing you know of it. In its turn the plate grows, its eyes turn amber, a cell lights for each decision and it says what it was seen doing. All its decisions are in the notebook, by turn: what it researches, what each city builds and its unit orders, each with the stated reason and a tag. LLM means the model chose; auto means the heuristic stood in because the turn budget ran out, the provider timed out, returned an error or answered with an illegal move, or a unit had used up its 3 provider asks (unit cap); heuristic means the free heuristic is the chosen provider. In Human vs AI you see the rival's research and builds, but unit orders you could not see only show as one "Other orders out of sight" line. In AI vs AI each side has a tab, and Auto-play (beside the sun) runs rounds until you pause.
- Pause and settings: from the notebook, or with Esc when nothing is selected: back to the board, leave the match (it is saved), end it, three volumes (music, effects and the touches of the page), movement, view, detail and language. The cover opens the same settings.
- Machine room: what nobody needs to play, from the cover and from the settings: the match as a file (export and import) and its fingerprint, the seed of the island (the same seed and size always give the same one; `?seed=42&size=large` in the URL prefills both), who thinks for the rival, the snapshots of each turn, the wallet and the contract.
- AI budget: in the machine room, once a provider is picked, Calls and Seconds cap what each side may spend on its provider per turn (12 calls and 20 s by default; each call times out after 8 s). The panel shows the last turn's numbers.
- Event log: a chronicle grouped by turn, newest first, with filters for Combat, Cities, Research and, in a World, what you got done.
- Map view: a 3D board (three.js, vendored, needs WebGL 2) or the flat 2D map, switched in Settings or with V; 2D is the automatic fallback. Sound (music, effects and touches, with sliders and mute) starts after the first click or key press; the first button of the notebook mutes it. The touches (`toques.js`) are worked out by the browser, with no files.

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
- Proof snapshot generation and export (`JSON`). Each snapshot carries the map seed and size, `rulesVersion` (`0.12`), each side's techs, era, Beacon and score, the turn limit, the result once the match is over (winner, reason, turn), the difficulty handicap, `aiStats` (provider calls, fallbacks, timeouts, auto decisions past the turn budget and capped unit orders per side), and a `stateHash` (FNV-1a over the canonical JSON of the turn, hex owners, roads, improvements, units with their work and combat stats, cities, research, Beacons, resources, raiders and camps, the places and what each side knows of them, the herds, the turn limit, the victory toggles and the dominion streaks), so a match state can be reproduced and checked. The exported JSON starts with the seed, map size, rulesVersion, turn limit, victories and result
- `?fastsci=1` multiplies science by 10 for local testing; those matches are tagged `fastsci` in the proof and never reported to the hub

The flow is aligned with Stellar hackathon architecture and is prepared for deeper contract integration.

## Stellar Game Hub leaderboard

The game is also published on [Stellar Game Hub](https://stellargame.vercel.app/games/human-vs-bots). When it runs inside
the hub's launcher, `demo/human-vs-bots/hub-bridge.js` reports the score of each finished **Human vs LLM** match and the
hub adds it to its leaderboard. A win is worth 1000, plus 250 on Normal or 500 on Hard, plus up to 600 for winning in
few turns and 50 per city held. A loss or a draw scores the cities held and the turns survived. LLM vs LLM simulations
and matches closed with End Game do not count. Opened on its own domain the bridge does nothing.

## Screenshots


The cover:

![The cover: a pioneer on carved wood, the rival on stamped metal](docs/screenshots/cover.jpg)

A soldier at the gates of a rival city, with what the siege costs on its card:

![A warrior next to a rival city, with the orders Go to, Explore, Besiege and Rest](docs/screenshots/main-gameplay.jpg)

On a phone:

![The cover, a unit with its orders and the notebook of a world, on a phone](docs/screenshots/phone.jpg)


## Useful scripts

- `node --test demo/*/*.test.mjs scripts/*.test.mjs` runs every unit test, including `brand.test.mjs` (no legacy or trademarked naming under `demo/`) and `sim.test.mjs`, a headless heuristic-vs-heuristic simulation of 5 seeded matches of 80 turns each on the turn the browser plays (`turn.js` over `ciclo.js`) and the same rules engine (`rules.js`) that the human taps and every AI use, plus a 60-turn LLM vs LLM run where a mock provider answers random legal actions and 10% garbage through the AI controller and budget, with 0 illegal applications
- `node scripts/rejugar.mjs match.json` plays an exported match again, order by order, with the built-in AI thinking everything over, and says whether it adds up: the same board after every turn, the same result and the same seal (exit code 0 or 1). `--rehearse 40` plays 40 matches by itself and checks each one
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

- Unciv art (MPL-2.0): the 2D city, camp and unit sprites in `demo/assets/unciv/`, listed with the license link in `demo/assets/unciv/ATTRIBUTION.md`
- Stellar/Game Studio quickstart alignment
- 3D units and cities (`demo/assets/models/unit-*.glb`, `city-*.glb`): generated with Tripo AI (tripo3d.ai) on a paid API account; see the Tripo terms of service.
- 3D trees, rocks, mesas and scrub: shaped in code for this game (`demo/human-vs-bots/props3d.js`).
- three.js (MIT), vendored in `demo/vendor/three/`
- Alegreya Sans (SIL OFL 1.1), the running text of the game: version 2.524 from [huertatipografica/Alegreya-Sans](https://github.com/huertatipografica/Alegreya-Sans), cut down to the signs the game writes by `demo/human-vs-bots/letra/recorte.py` (15 kB a weight). License beside it, `demo/human-vs-bots/letra/OFL.txt`. Gubia and Troquel, the two display letters, are drawn in code for this game (`letra/fragua.py`).

License files in repo root:

- `THIRD_PARTY_UNCIV_LICENSE.txt`
- `THIRD_PARTY_STELLAR_LICENSE.txt`

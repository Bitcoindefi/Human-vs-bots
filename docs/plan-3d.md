# Human vs Bots: M2.5 "3D board and sound"

Design for the milestone that sits between M2 (viewport) and M3 (seeded map and fog).
It follows the conventions of docs/plan-4x.md: small pure modules that sit FLAT in
demo/human-vs-bots/ with a sibling *.test.mjs, game.js stays the orchestrator, one
milestone commit, no push. Owner decisions for this milestone override plan-4x.md where
they differ (for example, the 2D render code moves out of game.js now instead of in M10).

## Owner decisions (2026-12-03)

- Full 3D board with Three.js. The current 2D canvas renderer stays as a user option AND
  as the automatic fallback (no WebGL 2, a lost context, or very low frame rate).
- 3D models arrive later as Tripo GLB files named by id. Until a GLB exists, a procedural
  low-poly placeholder is drawn. Ids: unit-warrior, unit-car, unit-pioneer, unit-robot,
  unit-seeder, city-human, city-bot, prop-forest, prop-hill, prop-desert.
  Status (2026-12-04): all 10 GLBs ship in demo/assets/models/ with available: true (see
  section 3.5). The placeholders stay as the loading state and the fallback when a file
  fails.
- Audio: the 20 ElevenLabs files in /root/hvb-audio-staging/ (generated on the account's
  ElevenLabs grant tier; confirm the licence terms for that tier before commercial use)
  ship in the repo.
- No copying of any existing game's look, names or music. The IP rules of plan-4x.md hold.

## Goals and non-goals

Goals: a readable, battery-friendly 3D board on desktop and phones; one input and picking
path that feeds the existing click handler; models swappable by dropping in a GLB; sound
with sane defaults; the M2 review follow-ups.

Non-goals: no rule changes (except the nextId reset), no fog (M3), no animated rigs, no
post-processing, no WebGPU, no build step, no CDN at runtime.

## 1. Architecture

### 1.1 Module map

All new modules are flat in demo/human-vs-bots/. "Pure" means: no DOM, no Three.js, no
Math.random, no Date.now, importable by node --test.

| Module | Pure | Role |
| --- | --- | --- |
| game.js | no | Orchestrator, game rules (unchanged in substance), builds the FrameModel, owns state.camera, renderer host, input wiring, event emitter. |
| render2d.js | no | The current 2D canvas drawing, moved out of game.js: background, terrain cache, cities, units, city overlay, plus the new highlights. Exports createRenderer2D. |
| render3d.js | no | Three.js scene, renderer, lights, shadows, reconcile from FrameModel, HTML label overlay, context-loss handling, perf watchdog. Exports createRenderer3D. Loaded ONLY by dynamic import. |
| models3d.js | no | Three.js placeholder builders per model id, GLTFLoader loading, template cache, instancing of props. Imported only by render3d.js. |
| scene-layout.js | yes | 3D world layout: hex size 1, cell positions, terrain heights and colours, prop placement, border edges, unit anchor heights. |
| camera3d.js | yes | Orbit rig math: rig <-> pose, 2D camera <-> 3D rig conversion, pan, zoomAt, rotate, tilt, clamp, fit. |
| ground.js | yes | The land as one surface: height, colour and light of every point from the hexes the viewer knows, plus how far the sea is from the land. Used by terrain3d.js and terrain2d.js. |
| rivers.js | yes | Rivers from high ground to the sea, for the eye only: no rule reads them. |
| terrain3d.js | no | Meshes of the ground: low and high land, sea, rivers and the marks that lie on the land. Imported only by render3d.js. |
| terrain2d.js | no | The same ground painted from above into one picture, for render2d.js. |
| pick3d.js | yes | Screen ray from a pose, ray/plane, ray/cylinder, ray-march hex picking, point projection. Used by render3d.js for picking, labels and hexToClient. |
| gestures.js | yes | Pointer gesture recognizer: raw pointer and wheel events in, intents out (tap, pan, zoom, rotate, tilt). Shared by both renderers. |
| frame-scheduler.js | yes | Render-on-demand scheduler: invalidate() coalesces into one requestAnimationFrame; injectable raf for tests. |
| model-manifest.js | yes | Parse and validate demo/assets/models/manifest.json, modelIdFor(unit/city/prop), resolveModel, normalizeFit. |
| audio-events.js | yes | Sound table (game event -> sound id, bus, volume, throttle), side audibility filter, outcome mapping, sound gate (throttle plus global cap), audio settings normalisation. |
| audio.js | no | Browser adapter: AudioContext unlock on first gesture, buffer decoding, music and ambient through MediaElementSource, gain buses, visibility suspend. No-op when Web Audio is missing. |
| settings.js | yes | safeStorage wrapper (every access in try/catch), settings keys, load/save of renderer choice, fallback flag and audio settings, chooseInitialRenderer. |
| camera.js | yes | Existing. Gains tapFriendlyFit for the phone Fit rule. |
| empire.js | yes | Existing. Gains unitDisplayName(kind, unitType). |

Nothing in game.js imports Three.js. If the import map, the vendored files or WebGL fail,
the dynamic import rejects or WebGL detection fails, and the game keeps running in 2D.
2D-only visitors never download Three.js.

### 1.2 One interface for both renderers

```js
// Both createRenderer2D(deps) and createRenderer3D(deps) return this shape.
// deps: { container, hexSize, getCamera, setCamera, getView3d, setView3d,
//         cameraLimits, onContextLost, onSlow, invalidate }
{
  kind,                         // '2d' | '3d'
  canvas,                       // the renderer's own <canvas>
  mount(),                      // async for 3d: build scene, show canvas
  unmount(),                    // hide canvas, free resources (3d: dispose + forceContextLoss)
  resize(viewport),             // { width, height, dpr } in CSS px
  render(frame),                // draw ONE frame from a FrameModel; called only by the scheduler
  pickClient(clientX, clientY), // -> { q, r } or null; never applies rules
  hexToClient(q, r),            // -> { x, y } client px of the hex top centre, or null
  camera: {                     // intents from gestures.js and keys; write back via setCamera/setView3d
    pan(dxCss, dyCss, clientX, clientY),
    zoomAt(clientX, clientY, factor),
    rotate(dYawRad),            // 2d: no-op
    tilt(dPitchRad),            // 2d: no-op
    fit(),
    centerOnHex(q, r),
  },
}
```

Two canvases live in .arena-wrap: the existing #arena (2D) and #arena3d (created by
render3d.js on first mount). A canvas cannot switch from a 2d context to webgl, so they
are separate; the inactive one carries the hidden attribute. A ResizeObserver watches
.arena-wrap (not the canvas, which is 0x0 while hidden) and calls active.resize().

### 1.3 One input path and one picking path

- Pointer, wheel and contextmenu listeners move from the canvas to .arena-wrap (new id
  arenaWrap). They feed gestures.js, which emits intents.
- tap(clientX, clientY) -> active.pickClient() -> state.mapByKey lookup ->
  handlePlayerCellClick(cell). This is the ONLY route from the map to game rules, for both
  renderers. Renderers never call rule functions and never mutate game state.
- pan / zoom / rotate / tilt intents -> active.camera.*. The keyboard handler calls the same
  methods. Buttons (zoom, Fit, Center, rotate) call the same methods.
- 2D pickClient keeps today's math: clientToScreen -> screenToWorld -> pixelToHex.
- 3D pickClient: pick3d.screenRay(pose, viewport, point) -> pick3d.pickHex(ray, layout,
  occupants), all pure. It first tests unit and city proxy cylinders (so tapping a tall
  model's head selects its hex, not the hex behind it), then ray-marches the ground.
  No THREE.Raycaster, so node tests exercise exactly the code the browser runs.

### 1.4 State that both renderers read

- state.camera {x, y, zoom} stays the single source of truth for focus and scale, in 2D
  world px (HEX_SIZE 34). The 3D rig is derived from it plus state.view3d {yaw, pitch},
  and every 3D camera change writes back through setCamera. Switching renderers therefore
  keeps the focus point and the apparent zoom.
- state.view3d {yaw: 0, pitch: 55deg} is session only (not persisted) and kept across
  switches.
- FrameModel, built by game.js buildFrame() once per rendered frame:

```js
{
  mapVersion, ownerSignature,          // cache keys (terrain rebuild, border rebuild)
  cells: state.mapCells,               // {q,r,x,y,terrain,owner,cityId}
  cities: [{ id, q, r, owner, name, capital, pop, idle, selected }],
  units:  [{ id, q, r, kind, unitType, modelId, label, hpPct, damaged, selected, acted }],
  highlights: {
    selected: {q,r} | null,
    move:    [{q,r,capture:boolean}],  // adjacent legal steps for the selected unit
    attack:  [{q,r}],
    conquer: [{q,r}],                  // only while captureMode
    city:    {q,r} | null,             // selected city
  },
  phase, inMatch,
}
```

highlights is computed in game.js with the SAME helpers the click handler uses
(hexDistance === 1, isPassable, isOccupied, canUnitAttack, conquerTileBlocker, the
settler-into-enemy-city rule). It is a hint only; handlePlayerCellClick stays
authoritative. M5 rules.js will later make both read one legal-action list. 2D draws the
highlights too, so both views show the same thing.

### 1.5 Render on demand (both renderers)

frame-scheduler.js: `createFrameScheduler({ raf, render })` returns `invalidate(reason)`.
Any number of invalidate() calls before the next frame produce exactly one render. Nothing
renders while idle.

invalidate() is called by: syncUi() (covers every rule change), setCamera, setView3d,
resize, renderer switch, sprite load (2D), GLB load and manifest load (3D), label font
load. A short unit move tween in 3D (optional, 160 ms) keeps re-invalidating only while it
runs. The old requestAnimationFrame(gameLoop) loop is removed. A debug counter
HumanVsBotsDebug.getFrameCount() lets tests prove the board is idle.

### 1.6 Renderer host and fallback (in game.js)

```text
boot:
  webgl = detectWebGL2()            // { ok, caveat } via a throwaway canvas, getContext('webgl2')
                                    // first with failIfMajorPerformanceCaveat:true, then without
  mode  = chooseInitialRenderer({ urlView, stored, fallbackFlag, webgl })   // settings.js, pure
  start 2D immediately (instant first paint), then if mode === '3d': switchRenderer('3d')

switchRenderer(next, { reason, persist }):
  if next === '3d' and !webgl.ok -> stay 2d, note "3D needs WebGL 2, not available here."
  try { mod = await import('./render3d.js'); r = mod.createRenderer3D(deps); await r.mount() }
  catch (e) { console.warn(...); stay 2d; note "3D could not start; using 2D." }
  old.unmount(); active = r; active.resize(viewport); invalidate()
  if persist: save hvb-renderer-v1 = next (user clicks only), and clear the slow flag when next === '3d'
```

chooseInitialRenderer order: no WebGL 2 -> 2d; URL ?view=2d|3d -> that; stored fallback
flag 'slow' -> 2d; stored choice -> that; software-only WebGL (caveat) -> 2d; else 3d.

Fallback triggers while running in 3D:
- webglcontextlost: preventDefault, switch to 2D at once, log "3D view lost its graphics
  context; switched to 2D." Not persisted. No automatic switch back on restore; the user may
  press 3D again. A second loss in the same session keeps 2D for the session.
- Slow device (perf watchdog, section 2.8): first degrade quality, then switch to 2D and
  persist hvb-renderer-fallback-v1 = 'slow'.
- Every fallback writes a short line in #viewNote under the toggle and in the event log,
  using console.warn (never console.error) so legitimate fallbacks do not fail tests.

### 1.7 Import map (index.html)

Inline, in <head>, BEFORE any module script:

```html
<script type="importmap">
{
  "imports": {
    "three": "../vendor/three/build/three.module.min.js",
    "three/addons/": "../vendor/three/examples/jsm/"
  }
}
</script>
```

Paths are relative to /demo/human-vs-bots/index.html, so they resolve to /demo/vendor/three/.
render3d.js and models3d.js import 'three' and 'three/addons/loaders/GLTFLoader.js',
'three/addons/utils/BufferGeometryUtils.js', 'three/addons/utils/SkeletonUtils.js'.
Browsers without import maps (Safari before 16.4) fail the dynamic import and stay in 2D.

## 2. 3D renderer (render3d.js)

### 2.1 World and layout (scene-layout.js)

- 3D unit = hex circumradius 1. Cell centre: `{x, z} = hexToPixelRaw(q, r, 1)` (2D y becomes
  3D z). Conversion to 2D world px is a factor of HEX_SIZE (34). Same axial math as hex.js,
  so pixelToHex(x, z, 1) is the inverse.
- Ground: one surface, no prisms (ground.js, drawn by terrain3d.js). Each hex keeps a level
  spot in the middle, at the height below, where units, cities and markers stand. Around a
  shared side the two hexes flow into each other in height and colour (BLEND 0.25); at the
  sea the land runs out into a beach; at the end of the known land it breaks off under the
  fog sheet, the same way whatever lies beyond:

| terrain | top y | colour (top) | notes |
| --- | --- | --- | --- |
| water | 0.05 | #2b6f9e | lowest, no shadow receive |
| desert | 0.22 | #d8b56d | prop-desert |
| plains | 0.25 | #6fae4f | |
| forest | 0.28 | #3f7d3a | prop-forest (trees) |
| hill | 0.55 | #8c8270 | relief in ground.js, plus a small rock |

  Unknown terrain falls back to plains. Two meshes share one set of points with vertex
  colours: the low land, smooth, and the high land, in flat faces, which alone casts shadows.
  Each hex owns a fixed slot, so a change of fog, owner, road or site reshapes and uploads
  only that hex, its neighbours and the hexes of a river that grew.
- Mountains stand behind the level spot in six forms (hillForm); neighbours never share one.
- Hex lines: drawn by the shader of the land and of the sea, thin and quiet, stronger while a
  unit is selected.
- Rivers (rivers.js): from some hills down to the sea, worked out from known hexes only. They
  only grow as the map opens up, and they change no rule.
- Ownership tint: ground colour = mix(terrain colour, side colour, 0.18), updated only when
  ownerSignature changes.
- Borders: borderEdges(cells, mapByKey) returns {q, r, edge, owner} for every edge of an owned
  hex whose neighbour has a different owner (or none). render3d builds one merged ribbon
  geometry per side: a 0.08-wide strip inset 0.08 from the edge, laid on the ground in pieces.
- Sea: one large plane at y = 0.05. Its shader reads the distance to the known land from a
  small texture (createSeaField) for the depth, the foam and the glints. Scene
  background FOG_SHEET_DEEP with THREE.Fog starting beyond the map so the edge fades.
- Fog of war: no mesh of its own. The sea, the land and the props read a small map of what
  the player knows (fog-field.js) in their shader (fog3d.js) and turn into the dark chart
  sheet where nothing is known.
- Props: deterministic per cell from (q, r) with a small integer hash (no Math.random):
  forest 3 trees, hill 1 rock, desert 1 or 2 dunes, all inside 0.6 of the inradius so they
  never cover the unit spot at the centre. One InstancedMesh per prop part.
- Unit anchor: centre of the hex, y = top height. City anchor: same; a unit standing on a city
  is offset 0.35 toward the south-east so both stay visible.

### 2.2 Lighting and shadows (phone-tuned)

- HemisphereLight sky #dbeafe, ground #4a4232, intensity about 1.4.
- One DirectionalLight #fff1d6, intensity about 2.0, fixed in world space from (-0.5, 1, 0.35)
  so shadows do not swim when the camera rotates. Its orthographic shadow camera is fitted
  once to the map bounds.
- Units, cities, props and the high land cast; the land and the rivers receive; the sea does not.
- renderer.shadowMap.type = PCFShadowMap (not Soft). shadowMap.autoUpdate = false and
  shadowMap.needsUpdate = true only when units, cities or props change (cheap with on-demand
  rendering).
- Materials: MeshLambertMaterial for terrain and placeholders (cheap on mobile). GLB models
  keep their own materials.
- Quality tiers, chosen before the WebGLRenderer is created (antialias cannot change later):

| tier | when | pixelRatio | antialias | shadow map |
| --- | --- | --- | --- | --- |
| high | default desktop | min(dpr, 2) | yes | 2048 |
| low | pointer coarse and short side < 900 CSS px, or hardwareConcurrency <= 4, or deviceMemory <= 4 | min(dpr, 1.5) | no | 1024 |
| degraded | perf watchdog step 1 | 1 | as created | off |

  URL ?quality=low|high overrides for testing. powerPreference 'default'.

### 2.3 Camera rig (camera3d.js)

- PerspectiveCamera, vertical fov 40deg, near 0.1, far = distance * 6.
- rig = {tx, tz, distance, yaw, pitch}. pitch is the angle above the horizon. Camera position =
  target + distance * (cos(pitch) sin(yaw), sin(pitch), cos(pitch) cos(yaw)); lookAt target;
  up (0,1,0). At yaw 0 the camera sits south of the target looking north, so screen up
  matches the 2D map. Target y = 0.25 (mean land height).
- Limits: pitch 30deg to 85deg (default 55deg); yaw free, wrapped to [0, 2pi); distance from
  the 2D zoom limits through zoomToDistance; target clamped to land bounds plus 2 units.
- 2D <-> 3D: target = camera.{x,y} / HEX_SIZE; distance = viewport.height /
  (2 tan(fov/2) * zoom * HEX_SIZE); zoom = inverse. Round trip is exact.
- Pan (pointer): grab-the-ground. The ground points under the start and the current pointer
  (ray against plane y = 0.25) differ by delta; target moves by -delta. Keys pan by 80 CSS px
  equivalent along the yaw-rotated screen axes.
- zoomAt: G = ground point under the cursor; scale position and target about G by 1/factor
  (a homothety keeps G under the cursor exactly); then clamp.
- Rotate: orbit yaw about the target. Tilt: change pitch about the target, clamped.
- Fit: start from the 2D fit (with the phone rule of section 6), convert, keep yaw, set pitch
  to 55deg, then grow distance by 10% steps (max 10) until the projected land-bound corners
  sit inside the viewport minus the margin.
- centerOnHex: target = cell centre, distance unchanged.

### 2.4 Controls per input device

| Device | Input | 2D | 3D |
| --- | --- | --- | --- |
| Mouse | left click (< 6 px travel) | select / act | same (pick3d) |
| Mouse | left drag | pan | pan (grab ground) |
| Mouse | right drag, middle drag, or Alt/Ctrl + left drag | ignored | horizontal = rotate (0.3deg per px), vertical = tilt (0.25deg per px) |
| Mouse | wheel (and trackpad pinch, which sends ctrlKey wheel) | zoom at cursor | zoom at cursor |
| Mouse | Shift + wheel | zoom | rotate (15deg per notch) |
| Touch | one-finger tap | select / act | same |
| Touch | one-finger drag | pan | pan |
| Touch | two-finger pinch | zoom at midpoint | zoom at midpoint |
| Touch | two-finger twist | ignored | rotate (dead zone 4deg) |
| Touch | two fingers moving vertically in parallel | pan | tilt (locked for the gesture when, within the first 10 px, both fingers move mostly vertically, same direction, distance change < 10%) |
| Touch | two-finger midpoint move | pan | pan |
| Touch | finger left after a pinch | keeps panning, never selects | same |
| Keys | WASD / arrows | pan | pan along the camera's screen axes |
| Keys | + / - | zoom | zoom |
| Keys | F | Fit | Fit |
| Keys | Shift + Left / Right, or [ / ] | ignored | rotate 15deg |
| Keys | Shift + Up / Down, or PageUp / PageDown | ignored | tilt 5deg |
| Keys | N | ignored | north up: yaw 0, pitch 55deg |
| Keys | V | toggle 2D / 3D | toggle 2D / 3D |
| Keys | M | toggle mute | toggle mute |
| Keys | Enter / E, Esc, B | unchanged | unchanged |

E stays End Turn, so it is not a rotate key. The keyboard guard (inputs, selects, buttons,
summary, links, contenteditable) stays first in the handler. contextmenu is prevented on
.arena-wrap only. touch-action: none on both canvases and the wrap.

gestures.js is a pure state machine: `createGestureRecognizer({ dragThresholdPx: 6,
rotateDeadZoneDeg: 4, pinchDeadZone: 0.04 })` with `down(e)`, `move(e)`, `up(e)`,
`cancel(e)`, `wheel(e)`, each returning a list of intents. Events carry {id, x, y, button,
pointerType, shiftKey, ctrlKey, altKey} in client CSS px.

### 2.5 Picking (pick3d.js)

```js
screenRay(pose, viewport, point)        // pose {position, target, fovDeg}; point in canvas CSS px
projectPoint(pose, viewport, world)     // -> {x, y, visible}; exact inverse of screenRay
rayPlaneY(ray, y)                       // -> point or null
rayCylinder(ray, {x, z, radius, y0, y1})
pickHex(ray, layout, occupants)         // -> {q, r} | null
```

pickHex: (1) nearest hit among occupant cylinders (units radius 0.45, height = model height;
cities radius 0.7); (2) otherwise march the ray from y = maxTop down to y = -0.4 in steps of
0.05 world units; the first sample at or under the ground (layout.heightAt, or the flat top
of the hex when there is none) is the hit, so slopes and peaks can be tapped. Off-map
returns null. The math matches PerspectiveCamera.lookAt with up (0,1,0); pitch never reaches
90deg, so the basis is never degenerate.

hexToClient(q, r) in 3D = projectPoint of the hex top centre, plus the canvas rect offset.
HumanVsBotsDebug.hexToClient delegates to the active renderer, so existing browser tests
keep working.

### 2.6 Units, cities, labels, highlights

- Units: one Object3D per unit id, reconciled each render (add, move, remove; never rebuilt
  wholesale). Each unit has a side base disc (radius 0.42, side colour, slightly emissive)
  under the model, so sides read at a glance even after GLBs arrive. Facing: at spawn a
  three-quarter turn toward the default camera, humans toward +x and bots toward -x (yaw
  +45 and -45 degrees); afterwards the renderer turns a unit toward its last move (view-only data
  kept inside render3d.js). Acted units get 60% saturation (material colour multiply), mirroring
  "already acted".
- Cities: model at the anchor plus a side-coloured ring when selected.
- Labels: an HTML overlay <div id="mapLabels" class="map-labels" aria-hidden="true"> inside
  .arena-wrap, pointer-events: none, above the canvas and below the result banner. One
  element per city id, reused: name plate (name, " *" for capitals, side-colour underline),
  IDLE tag (amber, same rule as 2D isIdleHumanCity), pop badge. Positioned with
  transform: translate(...) from projectPoint(anchor + model height + 0.15). Hidden when not
  visible or behind the camera. HP bars use the same overlay for damaged units and the
  selected unit only. The label text comes from the FrameModel, the same data 2D draws.
- Highlights: selected unit ring (RingGeometry, #fde68a, MeshBasicMaterial), move targets
  (flat hexagon CircleGeometry(0.82, 6), #a7f3d0 at 35% opacity; capture moves #fbbf24),
  attack targets (ring #f87171), conquer targets (hex outline #fbbf24), selected city ring.
  All but the unit ring lie on the ground: they draw its own triangles again and cut the
  shape in the shader (mark in terrain3d.js), with polygonOffset to avoid z-fighting.
- Expected draw calls: land 2, sea 1, rivers 1, props 3 to 6, borders 2, highlights up to 4,
  then the units and cities.

### 2.7 Disposal

unmount(): remove listeners, dispose every geometry, material and texture created by the
renderer (models3d.js keeps a registry), renderer.dispose(), renderer.forceContextLoss(),
hide the canvas, clear #mapLabels. Switching 2D <-> 3D ten times must not grow
renderer.info.memory.geometries beyond the first mount's count.

### 2.8 Perf watchdog

Sample requestAnimationFrame-to-render deltas only when frames run back to back (during a
drag, pinch or tween). Window of 30 samples. If the median exceeds 50 ms (under 20 fps):
step 1, drop to the degraded tier (shadows off, pixelRatio 1) and reset the window; if it
happens again, call onSlow -> switch to 2D, persist the 'slow' flag, log "3D was slow on this
device; switched to 2D. You can switch back under Map view." ?perf=off disables the watchdog
(Playwright on SwiftShader is slow and must not trip it).

## 3. Model loader (models3d.js, model-manifest.js)

### 3.1 Manifest: demo/assets/models/manifest.json

```json
{
  "version": 1,
  "defaults": { "scale": 1, "offset": [0, 0, 0], "rotationY": 0 },
  "models": {
    "unit-warrior": { "kind": "unit", "file": "unit-warrior.glb", "available": false, "fit": 0.55, "maxHeight": 0.9 },
    "unit-car":     { "kind": "unit", "file": "unit-car.glb",     "available": false, "fit": 0.70, "maxHeight": 0.6 },
    "unit-pioneer": { "kind": "unit", "file": "unit-pioneer.glb", "available": false, "fit": 0.55, "maxHeight": 0.9 },
    "unit-robot":   { "kind": "unit", "file": "unit-robot.glb",   "available": false, "fit": 0.55, "maxHeight": 0.95 },
    "unit-seeder":  { "kind": "unit", "file": "unit-seeder.glb",  "available": false, "fit": 0.55, "maxHeight": 0.8 },
    "city-human":   { "kind": "city", "file": "city-human.glb",   "available": false, "fit": 0.85, "maxHeight": 1.1 },
    "city-bot":     { "kind": "city", "file": "city-bot.glb",     "available": false, "fit": 0.85, "maxHeight": 1.2 },
    "prop-forest":  { "kind": "prop", "file": "prop-forest.glb",  "available": false, "fit": 0.30, "maxHeight": 0.55 },
    "prop-hill":    { "kind": "prop", "file": "prop-hill.glb",    "available": false, "fit": 0.45, "maxHeight": 0.35 },
    "prop-desert":  { "kind": "prop", "file": "prop-desert.glb",  "available": false, "fit": 0.40, "maxHeight": 0.2 }
  }
}
```

Each entry may also carry scale, offset [x, y, z] (hex units), rotationY (degrees) and
license (free text, for the Tripo terms). "available": false means the loader never requests
the file. This matters: a 404 shows up as a console error in Chromium, which would fail the
"no console errors" check. Adding a model = drop <id>.glb in the folder and flip available.

### 3.2 Resolution and normalisation (pure, model-manifest.js)

- parseManifest(json) never throws: bad JSON, a missing models object, unknown ids,
  non-finite numbers, negative or zero scale are all replaced by defaults. Unknown kinds become
  'unit'.
- modelIdFor({kind, unitType}): human warrior -> unit-warrior, human car -> unit-car, human
  settler -> unit-pioneer, bot robot -> unit-robot, bot settler -> unit-seeder; any other unit
  -> unit-warrior (human) or unit-robot (bot). Cities: city-human / city-bot by owner. Props by
  terrain: forest, hill, desert; none otherwise.
- resolveModel(manifest, id) -> {id, url | null, transform, placeholder: id, fit, maxHeight}.
  url is null when not available. Unknown ids resolve to the side default placeholder.
- normalizeFit(bbox, entry): footprint target = fit * sqrt(3) (the hex width across flats).
  s = min(target / max(sizeX, sizeZ), maxHeight / sizeY) * entry.scale. Offset centres x and z
  on the hex, puts min.y on the ground, then adds entry.offset. Returns {scale, offset,
  rotationY}. Works on plain {min, max} objects, so node can test it.

### 3.3 Loading (models3d.js)

- fetch('../assets/models/manifest.json'); on any failure, use an empty manifest (all
  placeholders) and console.warn once.
- For available entries only: GLTFLoader.loadAsync, at most 2 in flight, after the first 3D
  frame (placeholders paint first). On success: compute Box3, apply normalizeFit, cache the
  template, invalidate(); the next render swaps placeholders for clones. Clone with
  SkeletonUtils.clone (safe for skinned GLBs; animations are ignored).
- Props from GLB: for each mesh in the template, one InstancedMesh with that mesh's
  geometry and material and per-cell matrices times the mesh's local matrix.
- Any load or parse error: console.warn once per id, keep the placeholder, never throw.
- No DRACOLoader, KTX2Loader or MeshoptDecoder in this milestone. Tripo exports must be plain
  GLB with embedded PNG or JPEG textures (max 1024 px, target under 1.5 MB per file). If a
  compressed GLB fails to parse it simply stays a placeholder. KHR_mesh_quantization is fine
  (GLTFLoader reads it natively).

### 3.5 Shipped models (2026-12-04)

Source: Tripo v3.1 text-to-model, one mesh and one 2048 px JPEG base colour each, kept
outside the repo. Generated with Tripo AI (tripo3d.ai) on a paid API account; see the Tripo
terms of service (recorded per entry in the manifest license field).

Pipeline (glTF-Transform 4.5.1 with sharp and the meshoptimizer simplifier, build time
only): dedup, prune, weld, simplify (units ratio 0.55 error 0.005, cities 0.65 / 0.003,
props 0.3 / 0.012), base colour resized to JPEG quality 82 (units and props 512 px, cities
1024 px), KHR_mesh_quantization (position 14, normal 10, texcoord 12 bits). No Draco,
meshopt compression or KTX2. assets.test.mjs checks every available file: valid GLB, under
1.5 MB, no forbidden extension, embedded textures at most 1024 px, folder under 4 MB.

Tripo models face +x, so units carry rotationY -90 (front to +z, the placeholder
convention). The warrior keeps its own small round base; it stands on the side disc and
reads as a miniature. Cities use fit 0.75 so the rectangular base stays inside the hex.
Props are one GLB patch per cell (the forest file already holds several trees), instanced
per mesh (one draw call per prop id), scaled by the cell hash and pulled toward the centre
when the patch would cross the hex edge.

### 3.5b Polyfork terrain props (2026-12-07, M2.8)

The three terrain props are now built from free Polyfork models (polyfork.dev, CC BY 4.0,
credited in demo/assets/models/CREDITS.txt, the manifest, the in-game credits and the README):
forest = Young Pine + two Pine Trees, hill = Large Boulder + Medium Rock + Small Rock, desert =
Sandstone Outcrop + Saguaro Cactus. Flat-shaded vertex colours, no textures and no ground disc,
so they match the hex prisms (the Tripo hill was a green mound on the grey hill tile). Built
with glTF-Transform: merge, flatten, bake node transforms, join into one mesh, weld,
KHR_mesh_quantization (normals 8 bits). Sources and the build script stay outside the repo.

Placement (glbPropPlacement in scene-layout.js, pure and tested): an empty hex gets the patch
near its centre; a hex with a unit gets it shrunk into the back corner (north-west, north or
north-east) farthest from where the unit faces, clear of the unit's disc plus a gap
(UNIT_CLEARANCE 0.46); a city hides it. render3d.js rebuilds the prop instances when the set of
occupied hexes changes. The prop radius comes from the vertices (horizontalReach in models3d.js),
so a patch turned any way stays inside its hex.

### 3.4 Placeholder geometry per id

Built from Three primitives, merged per model with BufferGeometryUtils.mergeGeometries into
ONE geometry with vertex colours and one MeshLambertMaterial (one draw call per instance),
flatShading for the low-poly look. Under 300 triangles each. Original shapes, no reference to
any existing game.

Palette: humans blue #3b82f6 with bronze #b0793a; bots red #dc3c3c with graphite #3a3f47.

| id | shape (hex units, ground at y = 0) |
| --- | --- |
| unit-warrior | Cylinder body r 0.16 to 0.20, h 0.42, blue; sphere head r 0.11 bronze; round shield (flat cylinder r 0.14) bronze on the left; spear (cylinder r 0.02, h 0.75) bronze on the right. Height about 0.75. |
| unit-car | Box chassis 0.62 x 0.20 x 0.36 blue; box cabin 0.30 x 0.16 x 0.30 bronze; four wheels (cylinder r 0.09, 8 segments) #222222. Height about 0.45. |
| unit-pioneer | Cone-topped cylinder body blue (h 0.40); bronze backpack box; pole (h 0.70) with a small bronze flag plane; reads as "carrying a settlement". Height about 0.75. |
| unit-robot | Box torso 0.30 x 0.32 x 0.22 graphite; red visor box across the front; two box legs graphite; antenna cylinder with a red sphere tip. Height about 0.80. |
| unit-seeder | Hovering drone: flattened icosahedron (r 0.22) graphite at y 0.35; red torus ring around it; small graphite pod sphere hanging below; thin red post to the ground so it reads as grounded. Height about 0.65. |
| city-human | Three cream (#e3d3b0) boxes of different heights with 4-sided cone roofs in bronze; low wall ring (cylinder 12 segments, open) cream; blue banner on a pole. Height about 1.0. |
| city-bot | Hexagonal tower (cylinder 6 segments) graphite, red emissive band (thin cylinder) near the top, dome cap; two low graphite blocks with red strips. Height about 1.1. |
| prop-forest | Per tree: trunk cylinder r 0.03 h 0.10 #6b4a2b plus a 6-sided cone r 0.13 h 0.32 #2f6b34 (instanced, 3 per cell, jittered by the cell hash). |
| prop-hill | Flattened dodecahedron rock r 0.20 #8a7d68, scaled y 0.6, slight random yaw from the hash. |
| prop-desert | One or two flattened spheres (dunes) #e2c27e scaled y 0.25, plus a small grey rock. |

## 4. 2D/3D toggle and persistence

- UI: in the Map view row of Match Control, a two-button group "2D | 3D" (ids btnView2d,
  btnView3d, aria-pressed). When WebGL 2 is missing, btnView3d is disabled with the title
  "3D needs WebGL 2, which this browser does not provide". A second row, shown only in 3D:
  btnRotateLeft, btnRotateRight, btnNorth (labels "Rotate L", "Rotate R", "North"). A line
  #viewNote (small, muted) explains any fallback.
- The phone action bar keeps its four buttons; the toggle lives in the drawer (V on keyboards).
- Persistence keys in section 7. The user's explicit click is the only thing that writes
  hvb-renderer-v1.
- Switching keeps match state untouched (renderers own no game state), keeps state.camera
  focus and zoom, keeps state.view3d for the next 3D entry, keeps the selection and
  highlights, and calls syncUi() plus invalidate().

## 5. Audio

### 5.1 Files

Copy /root/hvb-audio-staging/*.mp3 and manifest.json to demo/assets/audio/ unchanged (20
files, about 2.3 MB; theme_main.mp3 is 1.4 MB). Keep the manifest fields (generatedWith,
date, prompt) as provenance. Optional credits line: "Sound: original, made for this game".

### 5.2 Runtime (audio.js)

- Nothing audio-related is fetched before the first user gesture. A one-shot capture
  listener on document for pointerdown, keydown and touchend creates the AudioContext (or
  resumes it) inside the gesture, then:
  - starts theme_main through an HTMLAudioElement (loop, preload none until now) routed with
    createMediaElementSource into the music gain. Volume always goes through GainNodes,
    because iOS ignores HTMLMediaElement.volume;
  - fetches and decodes the 18 SFX into AudioBuffers in the background (small files).
- ambient_grassland (HTMLAudioElement, loop) starts on match.started and stops on
  match.finished and reset. It rides the music bus at 0.6 relative, so the Music slider
  controls all background audio and the SFX slider controls all one-shots.
- Buses: musicGain and sfxGain into masterGain (0 when muted, else 1) into destination.
- SFX voices: at most 6 at once; when full, the new sound is dropped unless its priority is
  higher than the oldest voice's.
- Music ducking: victory and defeat stings duck the music bus to 30% for 4 s.
- document visibilitychange: suspend the AudioContext and pause media elements when hidden,
  resume when visible (battery).
- Missing Web Audio, a decode failure or a 404: console.warn once, that sound becomes silent;
  never throws.

### 5.3 Event table (audio-events.js)

game.js emits `emitGameEvent(type, payload)`; listeners are audio.js and the debug log. Emit
sites are the existing functions, so no rule moves.

| game event (emit site) | payload | sound id | bus | vol | throttle (per sound id) | audible when |
| --- | --- | --- | --- | --- | --- | --- |
| ui.click (delegated click on buttons in .panel and .action-bar without data-sfx="none") | - | ui_click | sfx | 0.45 | 80 ms | always |
| turn.ended (endPlayerTurn start; LLM round start) | - | end_turn | sfx | 0.8 | 1000 ms | always |
| turn.botStarted (runBotTurn start; bot half of runSimulationRound) | - | bot_turn | sfx | 0.6 | 1500 ms | always |
| unit.selected (handlePlayerCellClick selects own unit) | side | unit_select | sfx | 0.6 | 120 ms | always |
| unit.moved (enterCell) | side | move_human / move_bot | sfx | 0.55 / 0.5 | 250 ms (400 ms during AI phases) | always |
| unit.attacked (attack) | attacker side | attack_human / attack_bot | sfx | 0.8 | 200 ms | always |
| unit.destroyed (attack, hp <= 0) | defender side | destroyed_human / destroyed_bot | sfx | 0.85 | 300 ms | always |
| city.founded (foundCity) | side | city_founded | sfx | 0.8 | 1500 ms | always |
| city.grew (runCityPhase, result.grew) | side | city_grow | sfx | 0.5 | 1200 ms | own side in human-vs-llm; both in llm-vs-llm |
| production.unit (runCityPhase, unit completed and spawned) | side | production_done | sfx | 0.6 | 1200 ms | same as city.grew |
| production.building (runCityPhase, building completed) | side | building_done | sfx | 0.6 | 1200 ms | same as city.grew |
| city.captured / city.razed (captureCityWith) | capturing side | city_captured | sfx | 0.9 | 1500 ms | always |
| research.done (reserved for M4, no emitter yet) | side | research_done | sfx | 0.7 | 1500 ms | own side |
| match.finished (finishMatch) | result, winner | victory / defeat / none | sfx | 1.0 | once per match | see below |
| match.started (startGame) | - | ambient_grassland start | music | 0.6 rel | - | - |
| first gesture | - | theme_main loop | music | 1.0 rel | - | - |

Buttons that already have their own sound carry data-sfx="none": btnEndTurn, btnBarEndTurn,
btnFound, btnBarFound, btnStart. Global cap: at most 4 SFX starts in any 500 ms window
(priority order: outcome > captured > destroyed > attack > founded > others). Final gain =
row volume * bus volume * (muted ? 0 : 1).

Outcome mapping (pure outcomeSound({winner, mode, manual})): human-vs-llm, winner human ->
victory; winner bot -> defeat; draw or manual End Game -> none. llm-vs-llm (spectator) ->
victory for any winner, none for a draw. finishMatch gains a second argument {winner,
manual} so the sound never depends on parsing the banner text.

### 5.4 Settings UI

New details group "Sound" (id soundGroup) after Match Control: a Mute toggle button
(btnMute, aria-pressed, label "Mute" / "Unmute"), Music slider (input type=range id
musicVolume, 0 to 100) and SFX slider (id sfxVolume, 0 to 100), each with a visible value.
44 px touch height on phones. Changes apply live and persist. Defaults: muted false, music
0.5, sfx 0.8.

## 6. M2 review follow-ups

1. Wording: replace "Settlers"/"settler" in player-facing log strings with side display names.
   Add empire.unitDisplayName(kind, unitType): human settler 'Pioneer', bot settler 'Seeder',
   warrior 'Warrior', car 'Car', robot 'Robot'. Use it in: 'Pioneers cannot attack'
   (game.js:699, 1244), 'Pioneers cannot conquer tiles' (769), 'Pioneers cannot capture
   cities' (1250), 'Select a Pioneer first', 'This Pioneer already acted this turn',
   '<city>: Pioneer ready, waiting for pop 2' (1170), and the unit names in the attack, move,
   destroyed, conquer and AI rationale logs (today they print unitType). Code comments and
   internal ids stay 'settler'.
2. nextId: set state.nextId = 1 at the top of every attempt in initializeArenaWithRetries,
   which covers Reset Arena and the New Game path (startGame calls resetArena).
3. 2D render on demand: render2d.js through frame-scheduler.js (section 1.5); gameLoop goes.
4. Phone Fit: camera.tapFriendlyFit(fit, viewport, {minHexCss: 44, hexWidthWorld: sqrt(3) *
   HEX_SIZE, narrowMaxWidth: 700, focus}) returns the fit unchanged on wide viewports; on
   narrow ones it raises zoom so a hex is at least 44 CSS px wide (zoom >= 0.75 with HEX_SIZE
   34) and centres on the human capital (focus) instead of the island centre. minZoom still
   lets the player pinch out to the whole island. Applies to both renderers (3D converts).
5. Result banner plate: the banner keeps its full-area dim, and the text sits in an inner
   .result-plate: background rgba(11, 16, 32, 0.92), 2px border in the winner's side colour
   (neutral #c8b893 otherwise), radius 12px, padding 16px 24px, max-width min(90%, 560px),
   font 1.6rem (1.2rem below 1101px), text shadow none. pointer-events stay none. finishMatch
   sets the border colour from winner.
6. Reset Arena: ui.btnReset.disabled = roundInFlight || startInFlight in syncUi (the click
   guard stays as a second line of defence).

## 7. Settings keys (settings.js)

All storage access goes through safeStorage(() => globalThis.localStorage): reading the
localStorage getter itself, getItem, setItem and JSON parsing are each inside try/catch;
failures return defaults and writes become no-ops.

| key | value | written when | default |
| --- | --- | --- | --- |
| hvb-renderer-v1 | '2d' or '3d' | user clicks the toggle or presses V | absent (auto) |
| hvb-renderer-fallback-v1 | 'slow' | perf watchdog falls back; removed when the user picks 3D | absent |
| hvb-audio-v1 | JSON {muted, music, sfx}, volumes 0..1 rounded to 0.01 | any sound control change | {muted:false, music:0.5, sfx:0.8} |

URL parameters (never persisted): ?view=2d|3d, ?quality=low|high, ?perf=off.
The legacy prototype key civ-lite-audio-settings-v1 is never written or removed; since M10, loadAudioSettings reads it (muted, the master volume folded into each bus, musicEnabled false as music 0) only while hvb-audio-v1 does not exist.

## 8. Vendoring Three.js

```sh
D=$(mktemp -d) && cd "$D" && npm pack three@0.170.0
# expected sha256 of three-0.170.0.tgz:
# 4a608a355dcaba72e0e5383cdc814303f5b6060b43c238cdf6932dceb699238d
tar xzf three-0.170.0.tgz
```

Copy, keeping the package-relative layout (GLTFLoader imports '../utils/BufferGeometryUtils.js'):

| from package/ | to demo/vendor/three/ | size |
| --- | --- | --- |
| LICENSE | LICENSE | MIT |
| build/three.module.min.js | build/three.module.min.js | 691 KB (about 171 KB gzip); self-contained in r170 (no three.core split, which starts in r171) |
| examples/jsm/loaders/GLTFLoader.js | examples/jsm/loaders/GLTFLoader.js | 110 KB |
| examples/jsm/utils/BufferGeometryUtils.js | examples/jsm/utils/BufferGeometryUtils.js | 32 KB |
| examples/jsm/utils/SkeletonUtils.js | examples/jsm/utils/SkeletonUtils.js | 9 KB |

Also add demo/vendor/three/VENDOR.txt: package name, version 0.170.0, npm tarball URL, the
tarball sha256 above, the sha256 of each copied file, and the date. Files are not edited.
OrbitControls is NOT vendored: the custom rig in camera3d.js is needed anyway for the shared
gesture path, the grab-pan, the 2D <-> 3D conversion and pure tests. Total vendored: about
850 KB raw, about 210 KB gzip, downloaded only when 3D is active. The node test glob
(demo/<dir>/*.test.mjs) does not reach demo/vendor/three/**, and no test file goes there.
Credits line in Quickstart: "3D: three.js (MIT)" linked to ../vendor/three/LICENSE.

## 9. Files touched

New: demo/human-vs-bots/{render2d.js, render3d.js, models3d.js, scene-layout.js,
camera3d.js, pick3d.js, gestures.js, frame-scheduler.js, model-manifest.js, audio-events.js,
audio.js, settings.js} and tests {scene-layout, camera3d, pick3d, gestures, frame-scheduler,
model-manifest, audio-events, settings, assets}.test.mjs; demo/vendor/three/** (section 8);
demo/assets/models/manifest.json; demo/assets/audio/{20 mp3, manifest.json}.

Changed: game.js (renderer host, buildFrame, highlights, events, input moved to gestures,
M2 follow-ups), camera.js and camera.test.mjs (tapFriendlyFit), empire.js and
empire.test.mjs (unitDisplayName), index.html (import map, arenaWrap id, #mapLabels, view
toggle, 3D camera row, #viewNote, Sound group, result plate, credits, key hint text),
styles.css (map-labels, view toggle, range inputs, result plate, hidden canvas). README gets
one line about 2D/3D and sound.

No non-ASCII glyphs in game.js, index.html, styles.css or the new modules (M2 rule); no
em dashes anywhere.

## 10. Test plan

### 10.1 Node (flat in demo/human-vs-bots/)

- scene-layout.test.mjs: cellPosition3d(0,0) is the origin, (1,0) is at x = sqrt(3), (0,1) at
  (sqrt(3)/2, 1.5); pixelToHex(cellPosition3d(q,r), 1) round-trips on an 18x13 sweep; top
  heights ordered water < desert <= plains < forest < hill; unknown terrain -> plains;
  layoutCells keeps index order (instance id -> q,r); borderEdges of a radius-1 territory
  gives 18 edges; two touching territories each draw the shared edge; propsFor is
  deterministic per (q,r) and stays inside 0.6 of the inradius; no Math.random/Date.now in the
  file (grep).
- camera3d.test.mjs: zoomToDistance/distanceToZoom are inverse at zoom 0.35/1/2.5 and heights
  400/900; 2D -> 3D -> 2D keeps x, y, zoom within 1e-9; pitch clamps to [30, 85] deg; yaw wraps;
  yaw 0 puts the camera at +z of the target; zoomAt keeps the ground point under the cursor
  fixed (via pick3d) within 1e-6; pan with yaw 90deg moves along the rotated axis; fitRig keeps
  every projected land corner inside the viewport at yaw 0/60/200; clampRig keeps the target
  inside bounds + 2.
- pick3d.test.mjs: projectPoint then screenRay hits the same point; for every land hex of an
  18x13 layout at 9 rigs (yaw 0/60/200 x pitch 35/55/85, zoom 0.6/1/2), projecting the top
  centre and picking returns that hex; a ray grazing a hill side returns the hill; a ray
  through a unit cylinder returns the unit's hex even when the hex behind is closer to the
  ray's ground point; rays that miss return null.
- gestures.test.mjs: tap under 6 px -> one tap intent; drag -> pan intents and no tap; mouse
  right drag -> rotate and tilt, no pan; two-pointer pinch -> zoom factor near the distance
  ratio; twist of 30deg -> rotate about 30deg, under 4deg -> none; parallel vertical two-finger
  move -> tilt lock; one finger left after a pinch -> pan, never tap; pointercancel -> no tap;
  Shift+wheel -> rotate, wheel -> zoom.
- frame-scheduler.test.mjs (fake raf): 3 invalidates -> 1 raf and 1 render; idle -> 0 rafs;
  invalidate during render schedules exactly one more; dispose cancels.
- model-manifest.test.mjs: the real demo/assets/models/manifest.json (read with fs) parses and
  lists exactly the 10 ids; modelIdFor covers all five unit/side pairs, both cities, the three
  props, and unknown types; resolveModel returns url null for available:false and for unknown
  ids, never throws on garbage (null, '{', {models: 3}, NaN scale); normalizeFit for a
  2 x 4 x 2 box and for a flat 4 x 0.5 x 4 box respects fit and maxHeight and grounds min.y.
- audio-events.test.mjs: every sound id in the table exists in demo/assets/audio/manifest.json
  and every manifest id is used; side mapping for move/attack/destroyed; throttle with a fake
  clock (second move_human at +100 ms blocked, at +260 ms allowed); global cap 4 per 500 ms
  with priority; bot city_grow inaudible in human-vs-llm, audible in llm-vs-llm; outcomeSound
  for each case; mute gives gain 0; normalize clamps volumes and rounds to 0.01.
- settings.test.mjs (fake storage on a Map): defaults when empty; round trip of renderer and
  audio; a storage whose getItem/setItem throw and a getter that throws both yield defaults
  and no exception; invalid JSON and invalid renderer values fall back; chooseInitialRenderer
  truth table (no WebGL, URL override, slow flag, stored choice, caveat, default 3d).
- assets.test.mjs: demo/vendor/three files from section 8 exist, LICENSE contains "MIT
  License", VENDOR.txt names 0.170.0 and its per-file sha256 values match; the import map in
  index.html parses as JSON and its targets exist; the 20 mp3 files exist and are non-empty;
  no em dash in any new or changed file of this milestone; game.js log strings contain no
  'Settler' (grep of log( calls).
- empire.test.mjs: unitDisplayName for every pair, never returns 'Settler'.
- camera.test.mjs: tapFriendlyFit leaves wide viewports alone, gives >= 44 CSS px hexes at
  390x664 and centres on the focus.

Target: the existing 108 stay green and unchanged except the additive cases above; scripts
tests (4) stay green.

### 10.2 Browser (Playwright from /root/sgh-verify)

Launch chromium with ['--use-gl=angle', '--use-angle=swiftshader',
'--enable-unsafe-swiftshader'] and open pages with ?perf=off. Before judging 3D, assert
in the page that document.createElement('canvas').getContext('webgl2') is non-null. Viewports
1440x900 and devices['iPhone 13']. Screenshots go to the scratchpad. Debug hooks added to
HumanVsBotsDebug: getRenderer(), setRenderer(mode), getFrameCount(), getView3d(),
rotate(deg), tilt(deg), loseContext(), getAudioLog() (played sound ids with timestamps),
getEventLog().

1. 3D renders: ?view=3d, wait for getRenderer() === '3d' and getFrameCount() > 0; a page
   screenshot clipped to #arena3d has more than 40 distinct colours and under 60% pixels
   equal to the clear colour. Use page screenshots (no preserveDrawingBuffer needed).
2. Picking after camera moves: Start; rotate 60deg, tilt to 40deg, zoom 1.5x; click
   hexToClient of a human unit -> selectedUnitId is that unit; click hexToClient of an empty
   adjacent plains hex -> the unit's q,r becomes that hex. Repeat on iPhone 13 with
   page.touchscreen.tap.
3. Render on demand: idle 2 s in each renderer -> getFrameCount() does not change; a pan
   changes it.
4. Toggle mid-match: Start, move a unit, switch 3D -> 2D -> 3D with the buttons; turn, unit
   positions, cities, selection and log are unchanged; state.camera x/y within one hex and
   zoom within 5% of the value before the switch; no console errors.
5. Fallback: launch WITHOUT the SwiftShader flags and WITH ['--disable-webgl',
   '--disable-3d-apis']; with and without ?view=3d: getRenderer() === '2d', btnView3d
   disabled, #viewNote explains, play two turns, no console errors.
6. Context loss: in 3D call loseContext(); within 1 s getRenderer() === '2d' and the match
   continues.
7. No console errors and scrollWidth <= innerWidth in both renderers at both viewports;
   #mapLabels never widens the page.
8. Sound: record page requests; before any gesture there are 0 requests for .mp3 and no
   AudioContext created (addInitScript spy on window.AudioContext / webkitAudioContext); after
   one click, an AudioContext exists and theme_main.mp3 is requested; ending a turn adds
   end_turn to getAudioLog(); 10 quick moves in an AI phase produce at most 1 move sound per
   400 ms; Mute and the sliders survive a reload (localStorage).
9. M2 follow-ups: logs say Pioneer/Seeder; after New Game getState().nextId is below 20;
   on iPhone 13 after Fit, the distance between hexToClient of two neighbours is >= 44 CSS px
   in both renderers; the result banner's .result-plate has an opaque-enough background
   (alpha >= 0.85); with the local-openai provider pointed at a dead port, btnReset is
   disabled during the bot turn.
10. Missing GLBs: with all manifest entries available:false there are no requests for .glb;
    flipping one entry to available:true for a file that does not exist (route-mocked 404)
    keeps the placeholder and logs only a warning.

## 11. Acceptance checklist

- [ ] node --test demo/**/*.test.mjs: all green (108 existing plus the new files);
      node --test scripts/*.test.mjs: 4 green.
- [ ] Three.js 0.170.0 vendored under demo/vendor/three/ with LICENSE and VENDOR.txt; import
      map in index.html; no CDN request at runtime (network log shows only same-origin).
- [ ] game.js does not import Three.js; a 2D-only session downloads no file from demo/vendor/.
- [ ] 3D board: prisms with per-terrain height and colour, borders, ocean, lights, shadows;
      units, cities with name plate, pop badge and IDLE tag; selection, move, attack and
      conquer highlights.
- [ ] Orbit controls per the table in 2.4 on mouse, wheel, touch and keys, with pitch and
      distance limits.
- [ ] 3D tap/click goes through pickClient -> handlePlayerCellClick; correct after rotate,
      tilt and zoom (browser check 2).
- [ ] Render on demand in both renderers (browser check 3).
- [ ] Model manifest with the 10 ids; placeholders distinct per id and side; GLB swap-in works
      by flipping available; missing files never throw or log errors.
- [ ] 2D/3D toggle persisted; automatic fallback for no WebGL 2, context loss and slow fps;
      switching keeps match state and camera focus.
- [ ] Audio in demo/assets/audio/; nothing loads before the first gesture; music and ambient
      loops; Music and SFX sliders plus mute, persisted; throttling and the global cap hold;
      works in both renderers.
- [ ] M2 follow-ups 1 to 6 done.
- [ ] Browser checks 1 to 10 pass at 1440x900 and iPhone 13; no console errors; no horizontal
      scroll.
- [ ] No em dashes; no non-ASCII glyphs in game.js, index.html, styles.css or new modules;
      IP rules of plan-4x.md respected (original shapes, colours and sounds).

## 12. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Bundle size | 850 KB raw JS for 3D; 2.3 MB of audio | Dynamic import only in 3D; static hosts gzip/brotli JS (about 210 KB); audio only after a gesture; theme streams via a media element (no full decode); SFX are small. |
| WebGL 2 required (Three r163+) | Old iOS (< 15) and some old Android GPUs | detectWebGL2 before import; 2D fallback; toggle disabled with an explanation. |
| Import maps unsupported (Safari < 16.4) | Bare 'three' fails | The failure is inside the dynamic import, caught -> 2D. game.js has no bare imports. |
| Mobile GPU cost and heat | Low fps, battery drain | Render on demand; pixelRatio cap 1.5/2; low tier without antialias and 1024 shadows; static shadow map updates; Lambert materials; under 50 draw calls; perf watchdog degrades, then falls back. |
| SwiftShader in CI is slow | Watchdog would fall back during tests | ?perf=off in tests; tests check WebGL availability before judging. |
| WebGL context loss (iOS tab switch, GPU reset, too many contexts) | Black canvas | webglcontextlost -> immediate 2D; full dispose plus forceContextLoss on unmount so switching never leaks contexts. |
| Memory leaks when switching | Growing GPU memory | Disposal registry; browser check that renderer.info.memory stays flat after 10 switches. |
| 404 noise for missing GLBs | Console errors fail checks | available:false in the manifest means no request; real failures use console.warn. |
| Tripo GLB variety (Draco, KTX2, meshopt, huge textures, rigs) | Parse failure or heavy files | Contract in 3.3 (plain GLB, 1024 px textures, under 1.5 MB); SkeletonUtils.clone for rigs; failures keep the placeholder. Check Tripo's licence terms for commercial use and record them in the manifest license field. |
| Picking drift between the math and the drawn scene | Wrong hex selected | One pose function feeds both the THREE camera and pick3d; node sweep test plus browser check 2. |
| Gesture ambiguity on two fingers | Accidental tilt or rotate | Dead zones and a tilt lock decided in the first 10 px; 2D ignores rotate and tilt. |
| Labels overlay cost | Layout thrash | One element per city reused, transform-only updates, HP bars only for damaged or selected units. |
| Audio autoplay rules and iOS volume | Silent or unmutable audio | Unlock inside the gesture; all volume through GainNodes; visibility suspend. |
| Scope creep into rules | Duplicate logic | Renderers read FrameModel only; highlights reuse the click-path helpers; M5 rules.js replaces them later. |
| Test glob | New tests silently skipped | All new test files flat in demo/human-vs-bots/; nothing under demo/vendor/ or demo/assets/ is a test. |

## 13. Implementation order (one milestone commit, no push)

1. Vendor Three.js (section 8), assets copy, import map; assets.test.mjs.
2. Pure modules and their tests: settings, frame-scheduler, gestures, scene-layout, camera3d,
   pick3d, model-manifest, audio-events; tapFriendlyFit; unitDisplayName.
3. Extract render2d.js from game.js; FrameModel; scheduler; input through gestures.js; M2
   follow-ups. Verify 2D parity in the browser before any 3D work.
4. render3d.js and models3d.js with placeholders; labels; highlights; watchdog; context loss.
5. Toggle, fallback, persistence, debug hooks.
6. audio.js, Sound group, event emit sites.
7. Full node suite, browser checks 1 to 10, screenshots, then commit
   "M2.5: 3D board and sound" with the test count before and after.

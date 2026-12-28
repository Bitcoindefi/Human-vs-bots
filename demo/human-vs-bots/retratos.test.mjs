// The portraits without a graphics card: every face in every mood is posed,
// projected through its own camera and filled in on a small grid, so an empty
// picture is caught here. The page side runs on a stand-in for the DOM.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import test from 'node:test';

const vendor = new URL('../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export const resolve = (id, context, next) => id === 'three' ? { url: '${vendor}build/three.module.min.js', shortCircuit: true }
    : id.startsWith('three/addons/') ? { url: '${vendor}examples/jsm/' + id.slice(13), shortCircuit: true } : next(id, context);
`)}`, import.meta.url);
globalThis.self ??= globalThis;

const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { bump, chance, DRAWINGS, swing } = await import('./gestos.js');
const { CUT } = await import('./hecho.js');
const { clipsByRole, createModelLibrary } = await import('./models3d.js');
const { MODEL_IDS, normalizeFit, parseManifest } = await import('./model-manifest.js');
const { figureOf, SUBJECTS } = await import('./sujetos.js');
const { TALE_IDS } = await import('./lugares.js');
const { createStudio } = await import('./retratos3d.js');
const page = await import('./retratos.js');
const { CELL, poseAt, posesOf, POSTERS, sheetOf } = await import('./retratos-hojas.js');
const { productionOptionsFor } = await import('./empire.js');

const here = new URL('./', import.meta.url);
const models = new URL('../assets/models/', import.meta.url);
const manifest = parseManifest(readFileSync(new URL('manifest.json', models), 'utf8'));
const MOODS = ['calm', 'chosen', 'work', 'hit', 'weak', 'think', 'fallen'];

// ---- The models of the board, without their textures ---------------------------

function withoutImages(buffer) {
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  json.materials = (json.materials || []).map(() => ({}));
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = buffer.subarray(20 + jsonLength);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([head, text, rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

async function templateOf(id) {
  const gltf = await new GLTFLoader().parseAsync(withoutImages(readFileSync(new URL(`${id}.glb`, models))), '');
  const clips = clipsByRole(gltf.animations);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const fit = normalizeFit(box, manifest.models[id]);
  gltf.scene.scale.setScalar(fit.scale);
  gltf.scene.position.set(...fit.offset);
  const object = new THREE.Group();
  object.add(gltf.scene);
  object.rotation.y = fit.rotationY;
  return { object, height: (box.max.y - box.min.y) * fit.scale, clips };
}

const templates = Object.fromEntries(await Promise.all(MODEL_IDS.map(async id => [id, await templateOf(id)])));
const library = createModelLibrary({ warn: () => {} });
const board = { createObject: library.createObject, template: id => templates[id] };

// ---- A picture on a small grid ----------------------------------------------------

const SIDE = 40;
const at = new THREE.Vector3();
const seen = node => { for (let n = node; n; n = n.parent) if (!n.visible) return false; return true; };

// Which cells the figure covers, and a number that changes when anything moves.
function draw(studio, figure, mood, seconds, progress) {
  figure.pose(mood, seconds, progress);
  studio.stage(figure, figure.alarm?.(mood));
  studio.scene.updateMatrixWorld(true);
  const cells = new Uint8Array(SIDE * SIDE);
  let moved = 0;
  figure.group.traverse(node => {
    if (!node.isMesh || !seen(node)) return;
    if (node.isSkinnedMesh) node.skeleton.update();
    const { position } = node.geometry.attributes;
    const { index } = node.geometry;
    const points = [];
    for (let i = 0; i < position.count; i++) {
      node.getVertexPosition(i, at).applyMatrix4(node.matrixWorld);
      const cut = node.material.clippingPlanes ? CUT.distanceToPoint(at) < 0 : false;
      at.project(studio.camera);
      const x = (at.x + 1) / 2 * SIDE;
      const y = (1 - at.y) / 2 * SIDE;
      points.push(cut ? null : [x, y]);
      moved += x * 7.3 + y * 3.1;
    }
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => points[index ? index.getX(i + k) : i + k]);
      if (a && b && c) fill(cells, a, b, c);
    }
  });
  return { covered: cells.reduce((sum, on) => sum + on, 0) / cells.length, moved, topped: cells.subarray(0, SIDE).some(Boolean) };
}

function fill(cells, a, b, c) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(area) < 1e-6) return;
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), Math.min(SIDE - 1, Math.ceil(Math.max(a[0], b[0], c[0])))];
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), Math.min(SIDE - 1, Math.ceil(Math.max(a[1], b[1], c[1])))];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (cells[y * SIDE + x]) continue;
      const [px, py] = [x + 0.5, y + 0.5];
      const u = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area;
      const v = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area;
      if (u >= 0 && v >= 0 && u + v <= 1) cells[y * SIDE + x] = 1;
    }
  }
}

const TIMES = { calm: [0, 1.7, 4.1, 9.3], chosen: [0, 0.4, 3], work: [0, 0.5, 0.95], hit: [0, 0.15, 0.6], weak: [0.4, 5], think: [0, 1.1], fallen: [0, 0.4, 1, 4], lit: [0, 1.3], done: [0, 2] };

for (const subject of SUBJECTS) {
  test(`${subject} shows something in every mood, from the first drawing to the last`, () => {
    const studio = createStudio();
    const figure = figureOf(subject, board);
    assert.ok(figure, 'has a figure');
    for (const mood of MOODS) {
      for (const seconds of TIMES[mood]) {
        for (const progress of mood === 'work' ? [0, 0.5, 1] : [0]) {
          const { covered } = draw(studio, figure, mood, seconds, progress);
          assert.ok(covered > 0.05, `${mood} at ${seconds} s covers ${(covered * 100).toFixed(1)} %`);
          assert.ok(covered < 0.96, `${mood} at ${seconds} s fills the picture: ${(covered * 100).toFixed(1)} %`);
        }
      }
    }
  });
}

test('nobody loses the top of the hat, the flag or the roof', () => {
  const studio = createStudio();
  const cut = [];
  for (const subject of SUBJECTS) {
    const figure = figureOf(subject, board);
    for (const mood of ['calm', 'chosen', 'weak', 'think']) {
      for (const seconds of [0, 0.5, 1.3, 2.9]) {
        if (draw(studio, figure, mood, seconds).topped) cut.push(`${subject} ${mood} ${seconds}`);
      }
    }
  }
  assert.deepEqual(cut, []);
});

test('people never hold still: every drawing of a calm second differs from the last', () => {
  const studio = createStudio();
  for (const subject of ['alba', 'tomas', 'ines', 'bruno', 'unit-warrior']) {
    const figure = figureOf(subject, board);
    const shown = Array.from({ length: DRAWINGS.people * 4 }, (_, i) => draw(studio, figure, 'calm', i / DRAWINGS.people).moved.toFixed(2));
    const changes = shown.filter((value, i) => i && value !== shown[i - 1]).length;
    assert.ok(changes / 4 >= 8, `${subject} changes ${changes / 4} times a second`);
  }
});

// How many of the drawings of the first seconds differ from the one before.
const liveliness = (studio, figure, mood, seconds = 4) => {
  const shown = Array.from({ length: DRAWINGS.people * seconds }, (_, i) => draw(studio, figure, mood, i / DRAWINGS.people).moved.toFixed(2));
  return shown.filter((value, i) => i && value !== shown[i - 1]).length / (shown.length - 1);
};

test('nothing in the gallery is a still picture: units, rivals, cities, buildings, herds and places', () => {
  const studio = createStudio();
  const still = SUBJECTS.map(subject => [subject, liveliness(studio, figureOf(subject, board), 'calm')]).filter(([, share]) => share < 0.3);
  assert.deepEqual(still, []);
});

test('every tale of every place moves however it stands, and fits in its picture', () => {
  const studio = createStudio();
  const wrong = [];
  for (const [kind, tales] of Object.entries(TALE_IDS)) {
    for (const tale of tales) {
      const figure = figureOf(`place-${kind}-${tale}`, board);
      for (const mood of ['calm', 'lit', 'done']) {
        if (liveliness(studio, figure, mood, 2) < 0.3) wrong.push(`${kind} ${tale} ${mood} is still`);
        for (const seconds of [0, 1.4, 3.9, 5.7]) if (draw(studio, figure, mood, seconds).topped) wrong.push(`${kind} ${tale} ${mood} ${seconds} loses its top`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('a building goes up with its real progress, scaffold and all', () => {
  const studio = createStudio();
  for (const subject of ['granary', 'walls', 'library', 'market', 'workshop', 'datahall', 'beacon']) {
    const figure = figureOf(subject, board);
    const heights = [0.05, 0.5, 0.95].map(progress => { draw(studio, figure, 'work', 0.5, progress); return CUT.constant; });
    assert.ok(heights[0] < heights[1] && heights[1] < heights[2], subject);
    draw(studio, figure, 'calm', 0);
    assert.ok(CUT.constant > 10, `${subject} is whole when it is done`);
  }
});

test('a city that falls changes its flag', () => {
  const studio = createStudio();
  const figure = figureOf('city-human', board);
  const colours = seconds => {
    draw(studio, figure, 'fallen', seconds);
    const out = new Set();
    figure.group.traverse(node => {
      if (!node.isMesh || !seen(node) || !node.geometry.attributes.color || node.geometry.attributes.position.count !== 36) return;
      const { color } = node.geometry.attributes;
      out.add(color.getX(0) > color.getZ(0) ? 'red' : 'blue');
    });
    return [...out];
  };
  assert.deepEqual(colours(0), ['blue']);
  assert.deepEqual(colours(3), ['red']);
});

// ---- On the board --------------------------------------------------------------------

test('a pioneer of the board gets the head of its portrait, on its shoulders in every clip', async () => {
  const { giveHead, headPlace } = await import('./gorros.js');
  const template = templates['unit-pioneer'];
  const { clone } = await import('three/addons/utils/SkeletonUtils.js');
  const material = new THREE.MeshLambertMaterial();
  for (const person of ['alba', 'tomas']) {
    const object = clone(template.object);
    const mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(template.clips.idle).play();
    mixer.update(0);
    const head = giveHead(object, person, headPlace(object, template.height), material);
    assert.equal(head.parent.name, 'Head');
    for (const role of ['idle', 'walk', 'hurt', 'fall']) {
      mixer.stopAllAction();
      const action = mixer.clipAction(template.clips[role]);
      action.play();
      for (const share of [0, 0.3, 0.6]) {
        action.time = share * action.getClip().duration;
        mixer.update(0);
        object.updateMatrixWorld(true);
        const middle = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
        const spine = object.getObjectByName('Spine02').getWorldPosition(new THREE.Vector3());
        const away = middle.distanceTo(spine) / template.height;
        assert.ok(away > 0.1 && away < 0.5, `${person}, ${role} at ${share}: ${away.toFixed(2)} of its height from the chest`);
      }
    }
  }
});

test('each worker of the board is somebody, in as many meshes as before', () => {
  const count = object => { let n = 0; object.traverse(node => { if (node.isMesh) n += 1; }); return n; };
  const plain = library.createObject('unit-worker');
  for (const person of ['ines', 'bruno']) {
    const worker = library.createObject('unit-worker', { person });
    assert.equal(count(worker.object), count(plain.object));
    assert.notEqual(worker.object.getObjectByName('body').geometry, plain.object.getObjectByName('body').geometry);
    assert.ok(worker.rig.arm && worker.rig.legL);
  }
});

// ---- Who is who ------------------------------------------------------------------------

test('a face does not repeat until the third person of a trade', () => {
  const unit = (id, unitType) => ({ id, unitType, kind: 'human', hp: 40, hpMax: 40, alive: true });
  const pioneers = [3, 8, 11, 15].map(id => unit(id, 'settler'));
  const workers = [9, 10].map(id => unit(id, 'worker'));
  const [a, b, c, d] = pioneers.map(u => page.subjectOf(u));
  assert.deepEqual([a, b].sort(), ['alba', 'tomas']);
  assert.deepEqual([c, d].sort(), ['alba', 'tomas']);
  assert.notEqual(page.subjectOf(workers[0]), page.subjectOf(workers[1]));
  assert.deepEqual(pioneers.map(u => page.subjectOf(u)), [a, b, c, d], 'and it never changes');
  // Whoever falls leaves the face free for the next one.
  pioneers[0].alive = false;
  pioneers[2].alive = false;
  const next = unit(20, 'settler');
  assert.equal(page.subjectOf(next), a);
});

test('every unit, city and thing to build has a portrait', () => {
  for (const side of ['human', 'bot']) {
    for (const option of productionOptionsFor(side)) assert.ok(SUBJECTS.includes(page.subjectOf(option, side)), `${side} ${option.id}`);
    for (const unitType of ['warrior', 'car', 'tank', 'robot', 'robot_mk2', 'sentinel', 'settler', 'worker']) {
      assert.ok(SUBJECTS.includes(page.subjectOf({ id: 77, kind: side, unitType, hp: 1, alive: true })), `${side} ${unitType}`);
    }
    // A city says how big it is and what it has; every size has its sheet.
    assert.equal(page.subjectOf({ id: 1, owner: side, buildings: [] }), `city-${side}-2`);
    assert.equal(page.subjectOf({ id: 1, owner: side, pop: 5, buildings: ['library', 'granary'] }), `city-${side}-1-gl`);
    for (const pop of [1, 5, 12]) assert.ok(SUBJECTS.includes(sheetOf(page.subjectOf({ id: 1, owner: side, pop, buildings: ['walls'] }))));
  }
  assert.equal(page.subjectOf({ id: 5, kind: 'barbarian', unitType: 'raider' }), 'unit-raider');
  assert.equal(page.subjectOf({ id: 5, kind: 'human', unitType: 'settler', person: 'tomas' }), 'tomas');
  for (const rival of page.RIVALS) assert.ok(SUBJECTS.includes(rival));
  assert.equal(page.subjectOf(null), null);
});

test('the mood of a unit says the worst that is happening to it', () => {
  const unit = { hp: 90, hpMax: 95, alive: true };
  assert.equal(page.moodOf(unit), 'calm');
  assert.equal(page.moodOf({ ...unit, selected: true }), 'chosen');
  assert.equal(page.moodOf({ ...unit, selected: true, task: { improvement: 'farm' } }), 'work');
  assert.equal(page.moodOf({ ...unit, hp: 33 }), 'weak');
  assert.equal(page.moodOf({ ...unit, hp: 34 }), 'calm');
  assert.equal(page.moodOf({ hpPct: 0.2, selected: true }), 'weak');
  assert.equal(page.moodOf({ ...unit, hp: 0 }), 'fallen');
  assert.equal(page.moodOf({ owner: 'human', siege: { left: 3, max: 6 } }), 'hit');
  assert.equal(page.moodOf({ owner: 'human', siege: null }), 'calm');
});

// ---- The page side, on a stand-in for the DOM -------------------------------------------

function fakePage() {
  const frames = [];
  const canvasOf = () => ({
    style: {}, dataset: {}, isConnected: true, width: 0, height: 0, attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    getContext: () => ({ putImageData() {}, clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {} }),
    getBoundingClientRect: () => ({ left: 10, top: 10, right: 110, bottom: 110, width: 100, height: 100 }),
    remove() { this.isConnected = false; },
  });
  const listeners = new Map();
  const node = { appendChild() {}, closest: () => null, contains: () => true, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener() {} };
  Object.assign(globalThis, {
    window: { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600, matchMedia: () => ({ matches: false }) },
    document: { createElement: canvasOf, elementFromPoint: () => null },
    requestAnimationFrame: fn => frames.push(fn),
    Image: class { set src(url) { this.url = url; } },
  });
  return { node, listeners };
}

test('one portrait at a time, and a still one draws once', () => {
  const { node, listeners } = fakePage();
  page.followMotion(() => 'full');
  const start = performance.now();
  const face = page.mount(node, { subject: 'alba', mood: 'chosen', px: 100 });
  const still = page.mount(node, { subject: 'granary', px: 70, live: false });
  assert.equal(face.canvas.attributes['aria-hidden'], 'true');
  const drawn = [];
  for (let t = 0; t < 1000; t += 16) {
    const order = page.desk.next(start + t);
    if (order) drawn.push(order.subject);
  }
  assert.equal(drawn.filter(s => s === 'granary').length, 1);
  assert.ok(drawn.filter(s => s === 'alba').length >= 8, `${drawn.length} drawings`);
  assert.ok(drawn.filter(s => s === 'alba').length <= DRAWINGS.people + 1);
  listeners.get('pointerenter')();
  assert.equal([1100, 1200, 1300, 1400].map(t => page.desk.next(start + t)?.subject).filter(s => s === 'granary').length >= 2, true, 'it moves under the pointer');
  // The board and the page may both ask in the same frame.
  const both = [2000, 2002].map(t => page.desk.next(start + t));
  assert.ok(both[0] && !both[1], 'one for each frame');
  still.remove();

  // A blow passes by itself and leaves the mood it found.
  const now = performance.now();
  face.mood('hit');
  assert.equal(page.desk.next(now + 50).mood, 'hit');
  assert.equal(page.desk.next(now + 1500).mood, 'chosen');
  face.remove();
  assert.equal(page.desk.next(now + 3000), null);
});

test('with less motion every mood is one drawing, held', () => {
  const { node } = fakePage();
  page.followMotion(() => 'off');
  const face = page.mount(node, { subject: 'ines', mood: 'calm', px: 100 });
  const start = performance.now();
  for (const mood of ['calm', 'work', 'weak', 'fallen']) {
    face.mood(mood);
    const orders = [100, 200, 300, 900].map(t => page.desk.next(start + t)).filter(Boolean);
    assert.equal(orders.length, 1, mood);
    assert.equal(orders[0].mood, mood);
  }
  face.remove();
  page.followMotion(() => 'full');
});

test('the page side never loads three.js', () => {
  const visited = new Set();
  const visit = file => {
    if (visited.has(file)) return;
    visited.add(file);
    const code = readFileSync(new URL(file, here), 'utf8');
    assert.ok(!/from 'three|import\('three/.test(code), file);
    for (const [, next] of code.matchAll(/from '\.\/([\w-]+\.js)'/g)) visit(next);
  };
  visit('retratos.js');
  assert.ok(visited.has('retratos-hojas.js'));
  assert.ok(!visited.has('retratos3d.js'));
});

// ---- The printed sheets --------------------------------------------------------------------

// Width and height of a lossless WebP.
function webpSize(url) {
  const bytes = readFileSync(url);
  assert.equal(bytes.toString('latin1', 0, 4), 'RIFF');
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  assert.equal(kind, 'VP8L');
  const bits = bytes.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
}

test('every face has its sheet for the views without 3D, and it is light', () => {
  const sheets = new URL('../assets/portraits/', import.meta.url);
  // A match loads the robots of one rival: the weight is what a player may download.
  const styles = ['balanced', 'aggressive', 'defensive', 'swarm'];
  const weight = Object.fromEntries(styles.map(style => [style, 0]));
  for (const subject of SUBJECTS) {
    const file = new URL(`${subject}.webp`, sheets);
    assert.ok(existsSync(file), subject);
    assert.deepEqual(webpSize(file), [CELL, CELL * posesOf(subject).length], subject);
    const { size } = statSync(file);
    assert.ok(size < 60 * 1024, `${subject}: ${size} bytes`);
    const [, only] = subject.match(/^unit-(?:robot|mk2|sentinel)-(\w+)$/) || [];
    for (const style of styles) if (!only || only === style) weight[style] += size;
    for (const mood of MOODS) {
      for (let t = 0; t < 12; t += 0.4) assert.ok(posesOf(subject).includes(poseAt(subject, { mood, seconds: t, progress: t / 12 })), `${subject} ${mood}`);
    }
  }
  for (const subject of POSTERS.subjects) assert.deepEqual(webpSize(new URL(`${subject}-poster.webp`, sheets)), [POSTERS.side, POSTERS.side], subject);
  for (const style of styles) assert.ok(weight[style] > 0 && weight[style] < 1150 * 1024, `${style}: ${weight[style]} bytes`);
});

test('the timing helpers stay in their range', () => {
  for (let t = 0; t < 40; t += 0.37) {
    assert.ok(chance(t) >= 0 && chance(t) < 1);
    const { lift, hit } = swing(t);
    assert.ok(lift >= 0 && lift <= 1 && hit >= 0 && hit <= 1);
    assert.ok(bump(t, 3, 4) >= 0 && bump(t, 3, 4) <= 1);
  }
});

test('the files of the portraits are plain ASCII', () => {
  for (const file of ['retratos.js', 'retratos3d.js', 'retratos-hojas.js', 'retratos-sello.js', 'gestos.js', 'hecho.js', 'personas.js', 'gorros.js', 'edificios.js', 'rivales.js', 'nucleo.js', 'sujetos.js', 'filtro.js']) {
    assert.ok(/^[\x00-\x7f]*$/.test(readFileSync(new URL(file, here), 'utf8')), file);
  }
});

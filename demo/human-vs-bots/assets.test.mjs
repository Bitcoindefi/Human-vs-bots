import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';

const here = new URL('./', import.meta.url);
const vendor = new URL('../vendor/three/', import.meta.url);
const audioDir = new URL('../assets/audio/', import.meta.url);

const VENDORED = [
  'LICENSE',
  'build/three.module.min.js',
  'examples/jsm/loaders/GLTFLoader.js',
  'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/utils/SkeletonUtils.js',
];

test('three.js 0.170.0 is vendored with its licence and checksums', () => {
  for (const file of VENDORED) assert.ok(existsSync(new URL(file, vendor)), file);
  assert.match(readFileSync(new URL('LICENSE', vendor), 'utf8'), /MIT License/);
  const record = readFileSync(new URL('VENDOR.txt', vendor), 'utf8');
  assert.match(record, /Version: 0\.170\.0/);
  for (const file of VENDORED) {
    const sha = createHash('sha256').update(readFileSync(new URL(file, vendor))).digest('hex');
    assert.ok(record.includes(`${sha}  ${file}`), `checksum of ${file}`);
  }
});

test('the import map in index.html parses and its targets exist', () => {
  const html = readFileSync(new URL('index.html', here), 'utf8');
  const match = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(match, 'import map present');
  const map = JSON.parse(match[1]);
  assert.ok(existsSync(new URL(map.imports.three, here)));
  assert.ok(existsSync(new URL(`${map.imports['three/addons/']}loaders/GLTFLoader.js`, here)));
  // The import map comes before the module script.
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'));
});

test('the 20 audio files exist and are not empty', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', audioDir), 'utf8'));
  assert.equal(manifest.sounds.length, 20);
  for (const sound of manifest.sounds) {
    const file = new URL(sound.file, audioDir);
    assert.ok(existsSync(file), sound.file);
    assert.ok(statSync(file).size > 1000, sound.file);
  }
});

const MILESTONE_FILES = [
  'game.js', 'index.html', 'styles.css', 'camera.js', 'empire.js',
  'render2d.js', 'render3d.js', 'models3d.js', 'scene-layout.js', 'camera3d.js', 'pick3d.js',
  'gestures.js', 'frame-scheduler.js', 'model-manifest.js', 'audio-events.js', 'audio.js', 'settings.js',
];

const EM_DASH = String.fromCharCode(0x2014);

test('no em dashes and no non-ASCII glyphs in the milestone files', () => {
  for (const file of MILESTONE_FILES) {
    const text = readFileSync(new URL(file, here), 'utf8');
    assert.ok(!text.includes(EM_DASH), `em dash in ${file}`);
    assert.ok(/^[\x00-\x7f]*$/.test(text), `non-ASCII in ${file}`);
  }
  for (const file of ['../assets/models/manifest.json', '../vendor/three/VENDOR.txt', '../../docs/plan-3d.md']) {
    assert.ok(!readFileSync(new URL(file, here), 'utf8').includes(EM_DASH), file);
  }
});

test('game.js log strings never say Settler', () => {
  const src = readFileSync(new URL('game.js', here), 'utf8');
  const calls = src.match(/log\((`[^`]*`|'[^']*')/g) || [];
  assert.ok(calls.length > 20);
  for (const call of calls) {
    // The internal id may be passed to unitDisplayName; the text may not say it.
    const text = call.replace(/unitDisplayName\([^)]*\)/g, '');
    assert.ok(!/settler/i.test(text), call);
  }
  const reasons = src.match(/QUEUE_REASON_TEXT = \{[\s\S]*?\};/)[0];
  assert.ok(!/A settler/i.test(reasons));
});

test('game.js never imports three.js directly', () => {
  const src = readFileSync(new URL('game.js', here), 'utf8');
  assert.ok(!/from 'three/.test(src));
  assert.ok(src.includes("import('./render3d.js')"));
});

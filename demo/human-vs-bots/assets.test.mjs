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

const modelsDir = new URL('../assets/models/', import.meta.url);
const MAX_GLB_BYTES = 1.5 * 1024 * 1024;
const MAX_MODELS_TOTAL = 4 * 1024 * 1024;
// The vendored r170 has GLTFLoader only: no DRACOLoader, meshopt decoder or
// KTX2Loader, so files needing them would never load.
const FORBIDDEN_EXTENSIONS = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_texture_basisu'];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Minimal GLB reader: header, JSON chunk and BIN chunk.
function readGlb(buffer) {
  assert.ok(buffer.length >= 20, 'GLB too short');
  assert.equal(buffer.readUInt32LE(0), 0x46546c67, 'magic glTF');
  assert.equal(buffer.readUInt32LE(4), 2, 'glTF version 2');
  assert.equal(buffer.readUInt32LE(8), buffer.length, 'declared length matches the file');
  const jsonLength = buffer.readUInt32LE(12);
  assert.equal(buffer.readUInt32LE(16), 0x4e4f534a, 'first chunk is JSON');
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  let bin = null;
  const binHeader = 20 + jsonLength;
  if (buffer.length >= binHeader + 8) {
    assert.equal(buffer.readUInt32LE(binHeader + 4), 0x004e4942, 'second chunk is BIN');
    bin = buffer.subarray(binHeader + 8, binHeader + 8 + buffer.readUInt32LE(binHeader));
  }
  return { json, bin };
}

// Pixel size of an embedded JPEG (SOF marker) or PNG (IHDR).
function imageSize(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) };
      }
      i += 2 + bytes.readUInt16BE(i + 2);
    }
  }
  return null;
}

test('every available model is a plain GLB under the size limit that GLTFLoader can read', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', modelsDir), 'utf8'));
  const available = Object.entries(manifest.models).filter(([, entry]) => entry.available === true);
  assert.ok(available.length > 0, 'at least one model is available');
  let total = 0;
  for (const [id, entry] of available) {
    const file = new URL(entry.file, modelsDir);
    assert.ok(existsSync(file), `${entry.file} exists for ${id}`);
    const buffer = readFileSync(file);
    total += buffer.length;
    assert.ok(buffer.length <= MAX_GLB_BYTES, `${entry.file} is ${buffer.length} bytes, over 1.5 MB`);
    const { json, bin } = readGlb(buffer);
    assert.equal(json.asset?.version, '2.0', `${entry.file} asset version`);
    for (const ext of [...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]) {
      assert.ok(!FORBIDDEN_EXTENSIONS.includes(ext), `${entry.file} uses ${ext}`);
    }
    assert.ok(json.meshes?.length > 0, `${entry.file} has a mesh`);
    // Embedded images only (no external files), in a type the loader decodes,
    // at most 1024 px.
    for (const image of json.images || []) {
      assert.ok(image.bufferView !== undefined && !image.uri, `${entry.file} image is embedded`);
      assert.ok(ALLOWED_IMAGE_TYPES.includes(image.mimeType), `${entry.file} image type ${image.mimeType}`);
      const view = json.bufferViews[image.bufferView];
      const size = imageSize(bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength));
      if (size) assert.ok(size.width <= 1024 && size.height <= 1024, `${entry.file} texture ${size.width}x${size.height}`);
    }
    for (const b of json.buffers || []) assert.ok(!b.uri, `${entry.file} has no external buffer`);
  }
  assert.ok(total <= MAX_MODELS_TOTAL, `models total ${total} bytes, over 4 MB`);
});

// M10: game.js was split into game.js, render.js, ui.js and input.js.
const PAGE_MODULES = ['game.js', 'render.js', 'ui.js', 'input.js'];
const pageSource = () => PAGE_MODULES.map(file => readFileSync(new URL(file, here), 'utf8')).join('\n');

const MILESTONE_FILES = [
  ...PAGE_MODULES, 'index.html', 'styles.css', 'camera.js', 'empire.js',
  'render2d.js', 'render3d.js', 'models3d.js', 'scene-layout.js', 'camera3d.js', 'pick3d.js',
  'gestures.js', 'frame-scheduler.js', 'model-manifest.js', 'audio-events.js', 'audio.js', 'settings.js',
  'context-actions.js', 'rng.js', 'mapgen.js', 'fog.js', 'proof.js', 'tech-tree.js',
  'rules.js', 'ai-heuristic.js', 'turn.js', 'motion.js', 'chronicle.js',
  'terrain-work.js', 'works3d.js', 'fog-field.js', 'fog3d.js',
  'ground.js', 'rivers.js', 'terrain3d.js', 'terrain2d.js',
  'borders.js', 'dressing.js', 'props3d.js', 'props2d.js', 'yields.js', 'yield-marks.js',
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

test('the page modules\' log strings never say Settler', () => {
  const src = pageSource();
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

test('the page modules never import three.js directly; render.js loads render3d.js lazily', () => {
  assert.ok(!/from 'three/.test(pageSource()));
  assert.ok(readFileSync(new URL('render.js', here), 'utf8').includes("import('./render3d.js')"));
});

// M10: the Unciv sprites moved to demo/assets/unciv/ with an ATTRIBUTION.md
// (MPL-2.0); every sprite the game loads must exist there.
const uncivDir = new URL('../assets/unciv/', import.meta.url);
const SPRITE_SOURCES = ['game.js', 'render.js'];

test('M10: every Unciv sprite the game loads exists under demo/assets/unciv', () => {
  const code = SPRITE_SOURCES.map(file => readFileSync(new URL(file, here), 'utf8')).join('\n');
  assert.match(code, /const ASSET_BASE = '\.\.\/assets\/unciv\/';/);
  const units = [...code.matchAll(/sprite: '([A-Za-z_]+\.png)'/g)].map(m => `units/${m[1]}`);
  const others = [...code.matchAll(/'([A-Z][A-Za-z_-]+\.png)'/g)].map(m => m[1]).filter(f => !units.includes(`units/${f}`));
  const files = [...new Set([...units, ...others])];
  assert.ok(files.length >= 13, `found ${files.length} sprites`);
  for (const file of files) assert.ok(existsSync(new URL(file, uncivDir)), file);
});

test('M10: the Unciv art carries its attribution and the license stays reachable', () => {
  const note = readFileSync(new URL('ATTRIBUTION.md', uncivDir), 'utf8');
  assert.match(note, /MPL-2\.0/);
  assert.match(note, /THIRD_PARTY_UNCIV_LICENSE\.txt/);
  assert.ok(existsSync(new URL('../../../THIRD_PARTY_UNCIV_LICENSE.txt', uncivDir)));
  const html = readFileSync(new URL('index.html', here), 'utf8');
  assert.match(html, /href="\.\.\/assets\/unciv\/ATTRIBUTION\.md"/);
  assert.match(html, /href="\/THIRD_PARTY_UNCIV_LICENSE\.txt"/);
});

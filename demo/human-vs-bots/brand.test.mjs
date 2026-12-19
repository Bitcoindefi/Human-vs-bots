// M10 brand guard: no legacy or trademarked naming anywhere under demo/.
// It greps every text file in demo/ (license files excluded) for the legacy
// prototype's name, the name of the game series it imitated, and the
// historical city names the prototype shipped. The words are assembled from
// parts so this file passes its own check. It sits in demo/human-vs-bots/ so
// the standard `node --test demo/*/*.test.mjs` runs it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const demo = fileURLToPath(new URL('../', import.meta.url));
const BANNED = [['CIV', ' Lite'], ['Civiliz', 'ation'], ['Ath', 'ens'], ['Baby', 'lon']].map(parts => parts.join(''));
const TEXT = /\.(m?js|html|css|md|json|txt|svg)$/i;
const LICENSE = /(^|[-_.])licen[cs]e/i;

function textFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) textFiles(path, out);
    else if (TEXT.test(name) && !LICENSE.test(name)) out.push(path);
  }
  return out;
}

test('M10: no legacy or trademarked naming under demo/ (license files excluded)', () => {
  const files = textFiles(demo);
  assert.ok(files.length > 50, `scanned ${files.length} files`);
  const hits = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8').toLowerCase();
    for (const word of BANNED) if (text.includes(word.toLowerCase())) hits.push(`${file.slice(demo.length)}: ${word}`);
  }
  assert.deepEqual(hits, []);
});

test('M10: the legacy route only redirects to the game', () => {
  const html = readFileSync(join(demo, 'civ-lite', 'index.html'), 'utf8');
  assert.match(html, /http-equiv="refresh" content="0; url=\/demo\/human-vs-bots\/"/);
  // Every link resolves to the game with or without the trailing slash
  // (the host serves /demo/civ-lite as the page itself, without a redirect).
  const targets = [...html.matchAll(/(?:url=|href=")(\/demo\/[^"]*|\.\.?\/[^"]*)"/g)].map(m => m[1]);
  assert.equal(targets.length, 3, targets.join(' '));
  for (const base of ['https://example.test/demo/civ-lite', 'https://example.test/demo/civ-lite/', 'https://example.test/demo/civ-lite/index.html']) {
    for (const t of targets) assert.equal(new URL(t, base).pathname, '/demo/human-vs-bots/', `${t} from ${base}`);
  }
  assert.deepEqual(readdirSync(join(demo, 'civ-lite')), ['index.html']);
});

test('M10: the engine folder holds only the reused models, their tests and fixtures', () => {
  const files = readdirSync(join(demo, 'engine')).sort();
  for (const file of files) assert.match(file, /^[a-z]+-model(\.test|\.fixture)?\.m?js$/, file);
  for (const name of ['city', 'production', 'tech', 'combat', 'barbarian', 'resource', 'setup', 'ux']) {
    assert.ok(files.includes(`${name}-model.js`), name);
    assert.ok(files.includes(`${name}-model.test.mjs`), `${name} test`);
  }
  // The engine is pure: no DOM at import time and no imports from the game page.
  for (const file of files.filter(f => f.endsWith('.js'))) {
    const src = readFileSync(join(demo, 'engine', file), 'utf8');
    assert.ok(!/from '\.\.\//.test(src), `${file} imports outside the engine`);
    assert.ok(!/^\s*document\./m.test(src), `${file} touches the DOM at load`);
  }
});

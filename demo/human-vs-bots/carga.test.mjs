// Every file of the game is asked for at once: a browser that finds them one
// inside the other waits for a trip per level. The list lives in index.html,
// between two marks; `UPDATE=1 node --test demo/human-vs-bots/carga.test.mjs`
// writes it again after a file comes or goes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = fileURLToPath(new URL('.', import.meta.url));
const page = join(here, 'index.html');
const html = readFileSync(page, 'utf8');
const vendor = JSON.parse(/<script type="importmap">([^]*?)<\/script>/.exec(html)[1]).imports;

function fileOf(name, from) {
  if (name.startsWith('.')) return join(dirname(from), name);
  const prefix = Object.keys(vendor).find(key => name === key || (key.endsWith('/') && name.startsWith(key)));
  assert.ok(prefix, `${name}, from ${from}`);
  return join(here, vendor[prefix], name.slice(prefix.length));
}

const STATIC = /(?:^|[\n;])\s*(?:import|export)\b[^'"();]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g;
const LATER = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(file, seen, later) {
  if (seen.has(file)) return;
  assert.ok(existsSync(file), file);
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  for (const m of source.matchAll(STATIC)) walk(fileOf(m[1] ?? m[2], file), seen, later);
  for (const m of source.matchAll(LATER)) later.push(fileOf(m[1], file));
}

test('index.html asks for every file of the game at once, and for the 3D view after them', () => {
  const now = new Set();
  const later = [];
  walk(join(here, 'game.js'), now, later);
  const all = new Set(now);
  for (const file of later) walk(file, all, []);
  assert.ok(now.size > 60 && all.size > now.size, `${now.size} and ${all.size}`);
  const link = (file, extra = '') => `    <link rel="modulepreload" href="${relative(here, file).replaceAll('\\', '/').replace(/^(?!\.)/, './')}"${extra}>`;
  const list = [...[...now].map(file => link(file)), ...[...all].filter(file => !now.has(file)).map(file => link(file, ' fetchpriority="low"'))].join('\n');
  const marks = /( *<!-- precarga -->\n)[^]*?( *<!-- \/precarga -->)/;
  const wanted = html.replace(marks, (_, open, close) => `${open}${list}\n${close}`);
  if (process.env.UPDATE) writeFileSync(page, wanted);
  else assert.equal(html, wanted, 'run it with UPDATE=1');
});

test('the title stands before the game arrives, and the game lifts the curtain', () => {
  assert.match(html, /class="setup-card telon"/);
  assert.match(readFileSync(join(here, 'portada.js'), 'utf8'), /classList\.remove\('telon'\)/);
});

test('a file that does not arrive is asked for again, and then said', () => {
  assert.match(html, /src="\.\/game\.js" onerror="faltaAlgo\(\)"/);
  assert.match(html, /window\.faltaAlgo = /);
});

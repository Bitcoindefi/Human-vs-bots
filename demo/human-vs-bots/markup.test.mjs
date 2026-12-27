// M10: markup guard for the game page. It replaces the legacy prototype's
// HUD-ids test (deleted with civ-model.test.mjs): every element the game's
// modules look up by id exists in index.html exactly once, and the panels
// the game is built around are present.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const here = new URL('./', import.meta.url);
const html = readFileSync(new URL('index.html', here), 'utf8');
const sources = readdirSync(here)
  .filter(file => file.endsWith('.js'))
  .map(file => ({ file, code: readFileSync(new URL(file, here), 'utf8') }));

function idCount(id) {
  return html.split(`id="${id}"`).length - 1;
}

test('M10: every id the game looks up exists once in index.html', () => {
  const looked = new Map();
  for (const { file, code } of sources) {
    for (const match of code.matchAll(/getElementById\('([A-Za-z0-9_-]+)'\)/g)) {
      if (!looked.has(match[1])) looked.set(match[1], file);
    }
  }
  assert.ok(looked.size >= 100, `found ${looked.size} ids`);
  const missing = [...looked].filter(([id]) => idCount(id) !== 1).map(([id, file]) => `${id} (${file}, ${idCount(id)} in html)`);
  assert.deepEqual(missing, []);
});

test('M10: no id is used twice in index.html', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(twice, []);
});

test('M10: the page is split into game, render, ui and input over a pure ciclo.js', () => {
  const code = Object.fromEntries(sources.map(({ file, code: text }) => [file, text]));
  for (const file of ['game.js', 'render.js', 'ui.js', 'input.js', 'turn.js']) assert.ok(code[file], file);
  for (const dep of ['./render.js', './ui.js', './input.js', './ciclo.js', './libro.js']) assert.ok(code['game.js'].includes(`from '${dep}'`), dep);
  assert.ok(code['game.js'].split('\n').length < 3100, 'game.js stays the wiring and match flow');
  // The cycle of a turn and the rules it runs touch no browser API and no page
  // module, and the page never plays a turn in some other order of its own.
  assert.ok(!/\b(advanceCity|runBarbarianPhase|healUnits|applyAction)\b/.test(code['game.js']), 'game.js plays only through ciclo.js');
  for (const file of ['ciclo.js', 'turn.js', 'sello.js', 'rules.js', 'empire.js', 'victory.js']) {
    assert.ok(!/\b(document|window|localStorage|navigator)\./.test(code[file]), `${file} uses a browser API`);
    assert.ok(!/from '\.\/(game|render|ui|input)\.js'/.test(code[file]), `${file} imports a page module`);
  }
  // Listeners are registered once, by initInput() at boot.
  assert.equal(code['game.js'].match(/^initInput\(\);$/gm)?.length, 1);
});

test('the settings have the sound with its three volumes, the movement, the view, the detail and the language', () => {
  for (const id of ['pauseSheet', 'soundGroup', 'btnMute', 'btnQuickMute', 'musicVolume', 'sfxVolume', 'touchVolume', 'motionSelect', 'btnView2d', 'btnView3d']) {
    assert.equal(idCount(id), 1, id);
  }
});

test('what is technical is in the machine room, and nowhere in the notebook', () => {
  const room = html.slice(html.indexOf('id="roomSheet"'), html.indexOf('id="panelDrawer"'));
  const book = html.slice(html.indexOf('id="panelDrawer"'));
  for (const id of ['seedInput', 'aiProviderSelect', 'btnMatchExport', 'btnMatchImport', 'roomPrint', 'btnProof', 'btnExportProofs', 'btnConnect', 'fogViewSelect']) {
    assert.ok(room.includes(`id="${id}"`), id);
    assert.ok(!book.includes(`id="${id}"`), id);
  }
});

test('the cover has its way back in, the World, who goes and who is against', () => {
  for (const id of ['btnStart', 'btnContinue', 'btnWorld', 'btnMoreOptions', 'btnSettings', 'btnMachine', 'whoPickFaces', 'rivalPickFaces']) assert.equal(idCount(id), 1, id);
});

test('M10: the game page has its map, HUD, cards, panels and turn controls', () => {
  for (const id of [
    'arena', 'arenaWrap', 'mapLabels',
    'goalsStrip', 'briefing', 'endCard',
    'unitCard', 'cityCard', 'btnTurn', 'dockChips',
    'aiFeed', 'researchGroup', 'soundGroup', 'logGroup', 'log',
    'btnStart', 'modeSelect', 'mapSizeSelect', 'seedInput',
    'btnExportProofs',
  ]) {
    assert.equal(idCount(id), 1, id);
  }
});

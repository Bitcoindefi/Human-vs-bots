// The skin: the same piece always comes out the same and no two alike, the
// colours are the ones of the sheet and can be read, the letters can write
// every sign the game asks of them, and nothing of the old look creeps back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { brotliDecompressSync } from 'node:zlib';

import { unitCardModel } from './context-actions.js';
import { iconMarkup, ICONS } from './iconos.js';
import { ordersShown } from './phone-hud.js';
import { BUTTON_STATES, BUTTON_TONES, cells, drawing, INKS, marks, poster } from './piel.js';
import { setLanguage, TEXTS } from './textos.js';
import { ago, cityLine, eta, etaShort, fighter, fightLine, firstTask, PEOPLE, rivalLine, seenDoing, shortWhy, speaker, unitLine } from './voces.js';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const css = { 'styles.css': read('./styles.css'), 'piel.css': read('./piel.css') };
const html = read('./index.html');
const KINDS = ['card', 'strip', 'block', 'band', 'slot', 'button', 'plate', 'switch', 'sun', 'stamp'];

// ---- The pieces ----------------------------------------------------------------

test('a piece always comes out the same, and two alike never do', () => {
  for (const kind of KINDS) assert.equal(drawing(kind, 180, 52, { seed: 'a' }).svg, drawing(kind, 180, 52, { seed: 'a' }).svg, kind);
  for (const kind of ['card', 'strip', 'block', 'band', 'slot', 'button', 'stamp']) {
    assert.notEqual(drawing(kind, 180, 52, { seed: 'rest' }).svg, drawing(kind, 180, 52, { seed: 'explore' }).svg, kind);
  }
});

test('every state of a button draws something of its own, in every tone', () => {
  for (const kind of ['button', 'switch']) {
    for (const tone of kind === 'button' ? Object.keys(BUTTON_TONES) : ['plain']) {
      const seen = new Map();
      for (const state of BUTTON_STATES) {
        const options = state === 'focus' ? { tone, focus: true } : { tone, state, progress: 0.5 };
        const { svg, vars } = drawing(kind, 160, 50, options);
        assert.ok(!/NaN|undefined/.test(svg), `${kind} ${tone} ${state}`);
        assert.ok(vars.letter && vars.sink, `${kind} ${tone} ${state} says where its letters go`);
        assert.ok(!seen.has(svg), `${kind} ${tone}: ${state} looks like ${seen.get(svg)}`);
        seen.set(svg, state);
      }
    }
  }
});

test('pressing changes the shape: the scored edge sinks by its whole height', () => {
  for (const [h, edge] of [[50, '6px'], [62, '9px']]) {
    assert.equal(drawing('button', 160, h, { state: 'rest' }).vars.sink, '0px');
    assert.equal(drawing('button', 160, h, { state: 'pressed' }).vars.sink, edge);
    assert.equal(drawing('button', 160, h, {}).vars.edge, edge);
  }
});

test('the sun has a long ray for each one that is done, and fills up when nobody waits', () => {
  const lit = (done, ready) => drawing('sun', 250, 108, { done, total: 7, ready }).svg.split(INKS.ochre).length - 1;
  assert.equal(lit(0, false), 0);
  assert.equal(lit(3, false), 3);
  assert.equal(lit(7, true), 8, 'its rays and its face');
});

test('life, steps and work are counted cuts', () => {
  const inked = svg => svg.split(`fill="${INKS.indigo}"`).length - 1;
  assert.equal(inked(marks(2, 3, { tone: 'indigo' })), 2);
  assert.equal(marks(2, 6, {}).split('<path').length - 1, 6);
  assert.equal(cells(4, 9).split(INKS.thinking).length - 1, 4);
});

test('the poster keeps its seam inside the page at any size', () => {
  for (const [w, h, o] of [[1366, 820, { u: 1 }], [1920, 1080, { u: 1.31 }], [1024, 768, { u: 0.75 }], [390, 844, { u: 1, tall: true, floor: 268 }], [844, 390, { u: 0.47 }]]) {
    const { svg, metal } = poster(w, h, o);
    assert.ok(!/NaN|undefined/.test(svg));
    const inside = metal.filter(([x]) => x > w * 0.12 && x < w * 0.9).length;
    assert.ok(inside >= 8, `${w}x${h}: ${inside}`);
  }
});

test('every icon draws, and the machine keeps its bridges', () => {
  assert.ok(Object.keys(ICONS).length >= 30);
  for (const [name, sign] of Object.entries(ICONS)) {
    const markup = iconMarkup(name, 22);
    assert.match(markup, /aria-hidden="true"/, name);
    assert.ok(!/NaN|undefined/.test(markup), name);
    if (sign.p) assert.ok(sign.b.length, `${name} has bridges`);
    else assert.ok(sign.m.length, name);
  }
  assert.equal(iconMarkup('no-such-icon'), '');
});

// ---- Colours ---------------------------------------------------------------------

const channel = v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const light = hex => [1, 3, 5].map(i => channel(parseInt(hex.slice(i, i + 2), 16) / 255)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [hi, lo] = [light(INKS[a] || a), light(INKS[b] || b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('piel.css and piel.js have the same inks', () => {
  const root = css['piel.css'].match(/:root \{([\s\S]*?)\n\}/)[1];
  const vars = Object.fromEntries([...root.matchAll(/--([a-z-]+): (#[0-9A-F]{6});/g)].map(m => [m[1], m[2]]));
  for (const [name, value] of Object.entries(INKS)) assert.equal(vars[name], value, name);
});

test('every pair of text and ground can be read: 4.5 or more', () => {
  const pairs = [
    ...['paper', 'calm', 'chosen', 'hurt', 'danger', 'work', 'ochre'].map(ground => ['ink', ground]),
    ...['paper', 'calm', 'chosen', 'hurt', 'work'].map(ground => ['pencil', ground]),
    ['paper', 'indigo'], ['paper', 'red'], ['paper', 'ink'], ['paper', 'bottle'], ['#2A6146', 'calm'],
    ['thinking', 'ink'], ['indigo', 'calm'], ['red', 'calm'],
    ['glow', 'metal'], ['rivet', 'metal'], ['watching', 'metal'], ['thinking', 'metal'], ['off', 'metal'], ['metal', 'watching'],
    ['glow', '#2a3238'], ['off', '#2a3238'], ['thinking', '#3a3a26'], ['#fff2cf', '#5a2a14'], ['metal', 'thinking'], ['off', '#0A0D0F'],
  ];
  const low = pairs.filter(([a, b]) => contrast(a, b) < 4.5).map(([a, b]) => `${a} on ${b}: ${contrast(a, b).toFixed(2)}`);
  assert.deepEqual(low, []);
});

test('no colour comes from a catalogue: only the inks and the shades of the metal', () => {
  const known = new Set([...Object.values(INKS), '#2A6146', '#0D1012', '#05080A', '#4A545A', '#0A0D0F'].map(c => c.toUpperCase()));
  for (const [file, text] of Object.entries(css)) {
    const strange = [...text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map(m => m[0].toUpperCase()).filter(c => !known.has(c) && !/^#HUD|^#AI/.test(c));
    assert.deepEqual([...new Set(strange)], [], file);
  }
});

// ---- What must not come back --------------------------------------------------------

test('no gradient, blur, soft shadow or round corner anywhere on the page', () => {
  const page = { ...css, 'index.html': html, 'ui.js': read('./ui.js'), 'portada.js': read('./portada.js'), 'pausa.js': read('./pausa.js'), 'renglon.js': read('./renglon.js'), 'map-tags.js': read('./map-tags.js'), 'piel.js': read('./piel.js'), 'iconos.js': read('./iconos.js') };
  for (const [file, text] of Object.entries(page)) {
    assert.doesNotMatch(text, /(linear|radial|conic)-?gradient/i, file);
    assert.doesNotMatch(text, /backdrop-filter|blur\(|drop-shadow\(/, file);
    for (const [, radius] of text.matchAll(/border-radius:\s*([^;]+);/g)) assert.match(radius, /^0$/, file);
    for (const [, shadow] of text.matchAll(/box-shadow:\s*([^;}]+)/g)) {
      if (shadow.trim() === 'none') continue;
      // offset, offset, blur: the third length is always 0.
      for (const one of shadow.split(/,(?![^(]*\))/)) assert.match(one.trim(), /^(inset )?-?\d+(px)? -?\d+(px)? 0 /, `${file}: ${shadow}`);
    }
  }
});

test('no letter under 14 px, and none of the letters everybody uses', () => {
  for (const [file, text] of Object.entries(css)) {
    for (const [line, size] of text.replace(/calc\([^;]*?\)\//g, '14px/').matchAll(/(?:font-size|font):[^;}]*?(\d+(?:\.\d+)?)px/g)) assert.ok(Number(size) >= 14, `${file}: ${line}`);
    assert.doesNotMatch(text, /system-ui|Inter\b|Roboto|Segoe|Georgia|Helvetica|monospace/, file);
  }
  // The running text has one name, in one place.
  assert.equal(css['piel.css'].split('Candara').length, 2);
  assert.ok(!css['styles.css'].includes('Candara'));
});

test('an icon never stands alone, and nothing asks for one that does not exist', () => {
  for (const [, tag, attrs, inside] of html.matchAll(/<(button|summary)([^>]*)>([\s\S]*?)<\/\1>/g)) {
    if (!inside.includes('data-ico')) continue;
    assert.ok(/data-t="|<(?:span|strong)[^>]* id="/.test(inside), `${tag} ${attrs}`);
  }
  for (const [, name] of html.matchAll(/data-ico="([^"]+)"/g)) assert.ok(ICONS[name], name);
  for (const [, name] of read('./ui.js').matchAll(/\bicon\('([a-z]+)'/g)) assert.ok(ICONS[name], name);
});

// ---- The letters ------------------------------------------------------------------------

// The signs of a woff2: its tables come one after the other in one brotli
// stream, and cmap is never transformed.
function signsOf(file) {
  const data = readFileSync(new URL(file, import.meta.url));
  assert.equal(data.toString('latin1', 0, 4), 'wOF2');
  const TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB'];
  let at = 48;
  const number = () => {
    let n = 0;
    for (;;) {
      const byte = data[at++];
      n = n * 128 + (byte & 127);
      if (byte < 128) return n;
    }
  };
  let from = 0;
  let cmap = null;
  for (let i = 0; i < data.readUInt16BE(12); i += 1) {
    const flags = data[at++];
    let tag = TAGS[flags & 63];
    if ((flags & 63) === 63) {
      tag = data.toString('latin1', at, at + 4);
      at += 4;
    }
    const length = number();
    const version = flags >> 6;
    const changed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0;
    const size = changed ? number() : length;
    if (tag === 'cmap') cmap = [from, size];
    from += size;
  }
  const table = brotliDecompressSync(data.subarray(at, at + data.readUInt32BE(20))).subarray(cmap[0], cmap[0] + cmap[1]);
  const signs = new Set();
  for (let i = 0; i < table.readUInt16BE(2); i += 1) {
    const sub = table.subarray(table.readUInt32BE(4 + i * 8 + 4));
    if (sub.readUInt16BE(0) !== 4) continue;
    const segments = sub.readUInt16BE(6) / 2;
    for (let s = 0; s < segments; s += 1) {
      const end = sub.readUInt16BE(14 + s * 2);
      const start = sub.readUInt16BE(16 + segments * 2 + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c += 1) signs.add(String.fromCharCode(c));
    }
  }
  return signs;
}

test('the letters of people and of the machine can write every label', () => {
  const cut = signsOf('./letra/Gubia.woff2');
  const punched = signsOf('./letra/Troquel.woff2');
  assert.ok(cut.size > 60 && punched.size > 50);
  // Whatever is set in one of the two, in both languages: names, orders,
  // buttons and titles. Lines of running text are not.
  const lines = prefix => Object.entries(TEXTS).filter(([key]) => prefix.test(key)).flatMap(([, pair]) => pair).map(line => line.replace(/\{\w+\}|\|/g, ''));
  const names = lines(/^(thing\.\w+|city\.[A-Z].*|person\.\w+|goal\.[a-z]+)$/);
  const people = [...names, ...lines(/^(order\.\w+|sun\.(end|start|again|round|rounding|wait)|cover\.\w+|pause\.\w+|set\.[\w.]+|more\.\w+|tools\.\w+|book\.\w+|look|wait\.\w+\.do|city\.(next|pick|idle|empty|drop|more|less|change)|brief\.(first|since)|end\.(again|map|victory|defeat|draw|ended|won|head.*|ahead.*|level)|bar\.(turn|menu)|book\.name|first\.flag|study\.name|log\.\w+|help\.name|chip\.\w+|status\.(against|world|watch)|turns|work\.\w+)$/).filter(line => line.length < 60), '0123456789+/%'];
  const machine = [...names, ...lines(/^(rival\.\w+|plate\.thinking|side\..*|ai\..*|cover\.machine|room\.(name|ai|match|seed|print|proofs|eyes|export|import|island|proof|chain)|room\.(ai\.test|proofs\.export|wallet\.do)|chip\.(skip|pause|auto)|city\.holds|end\.(export|head.*)|book\.close)$/), '0123456789'];
  for (const [signs, labels, name] of [[cut, people, 'Gubia'], [punched, machine, 'Troquel']]) {
    const missing = labels.flatMap(label => [...label].filter(c => c.trim() && !signs.has(c)).map(c => `${c} in ${label}`));
    assert.deepEqual(missing, [], name);
  }
});

test('the running text is Alegreya Sans, short enough to come at once', () => {
  let bytes = 0;
  for (const [weight, name] of [[500, 'Medium'], [700, 'Bold']]) {
    assert.ok(css['piel.css'].includes(`font-weight: ${weight}; src: url(letra/AlegreyaSans-${name}.woff2) format("woff2"); font-display: swap;`), name);
    const signs = signsOf(`./letra/AlegreyaSans-${name}.woff2`);
    const said = new Set(Object.values(TEXTS).flat().join('') + html);
    assert.deepEqual([...said].filter(c => c > ' ' && !signs.has(c)), [], name);
    // What somebody writes on a sign, in the languages of the neighbourhood.
    for (const c of '\u00d1\u00dc\u00e7\u00e3\u00e0\u00f6\u201c\u2019\u2026') assert.ok(signs.has(c), `${name}: ${c}`);
    bytes += readFileSync(new URL(`./letra/AlegreyaSans-${name}.woff2`, import.meta.url)).length;
  }
  assert.ok(bytes < 32000, `${bytes} bytes`);
  assert.match(read('./letra/OFL.txt'), /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.ok(html.includes('href="./letra/OFL.txt"'));
});

// ---- What the pieces say -------------------------------------------------------------------

test('a unit, a city and a wait are told in words', () => {
  assert.equal(unitLine({ trade: 'Pioneer', hp: 40, hpMax: 40 }), 'Pioneer, unhurt.');
  assert.equal(unitLine({ trade: 'Warrior', hp: 28, hpMax: 95, level: 2, dug: true }), 'Warrior, badly hurt: 28 of 95. Level 2, dug in.');
  assert.equal(unitLine({ hp: 74, hpMax: 130 }), 'Hurt: 74 of 130.');
  assert.equal(cityLine({ pop: 1, food: 0, need: 10, gain: 5 }), 'One soul. Two in 2 turns.');
  assert.equal(cityLine({ pop: 3, food: 9, need: 10, gain: 5 }), 'Three people. Four next turn.');
  assert.equal(cityLine({ pop: 14, food: 0, need: 10, gain: 0 }), '14 people. No food to spare.');
  assert.equal(eta(2), 'two turns more');
  assert.equal(eta(null), 'nobody works on it');
  assert.equal(etaShort(1), 'next turn');
  assert.equal(fightLine('upper right', { attackerDamage: 15, defenderDamage: 11 }), 'Upper right: deal 15, take 11');
  assert.equal(fightLine('left', { attackerDamage: 40, kills: true }), 'Left: deal 40, and it falls');
});

test('why an order cannot be given fits its button and talks about the world', () => {
  for (const [id, reason] of [['found', 'too-close-to-city'], ['found', 'water'], ['farm', 'wrong-terrain'], ['mine', 'wrong-terrain'], ['mine', 'needs-tech'], ['conquer', 'none'], ['road', 'already-built'], ['x', 'odd']]) {
    const why = shortWhy(id, reason);
    assert.ok(why.length > 4 && why.length <= 22, `${id} ${reason}: ${why}`);
  }
  assert.equal(shortWhy('found', null), '');
});

test('the plate of the rival says the most urgent thing first', () => {
  const all = { line: 'Comes straight at you.', beacon: 3, siege: 'Haven', streak: 1, units: 2, cities: 1, met: true };
  assert.equal(rivalLine(all), 'Its Beacon is sending. Three turns left.');
  assert.equal(rivalLine({ ...all, beacon: null }), 'It is at the gates of Haven.');
  assert.equal(rivalLine({ ...all, beacon: null, siege: '' }), 'It holds most of the land. Two turns more.');
  assert.equal(rivalLine({ units: 1 }), 'One of its machines is in sight.');
  assert.equal(rivalLine({ cities: 2 }), 'You know two of its cities.');
  assert.equal(rivalLine({ line: 'Comes straight at you.' }), 'Comes straight at you.');
  assert.equal(rivalLine({ met: true }), 'Out of sight, for now.');
});

test('what the rival was seen doing is told in passing, with no numbers of units', () => {
  assert.equal(seenDoing({ deed: 'research', what: 'Seed Saving' }), 'Studying Seed Saving');
  assert.equal(seenDoing({ deed: 'produce', who: 'Node Prime', what: 'a Robot' }), 'Node Prime starts on a Robot');
  assert.equal(seenDoing({ deed: 'attack', who: 'Robot', what: 'raiders' }), 'Robot attacks raiders');
  assert.equal(seenDoing({ deed: 'claim', who: 'Robot', city: 'Relay Seven' }), 'Robot claims land near Relay Seven');
  assert.equal(seenDoing({ deed: 'move', who: 'Robot', city: 'Kestrel Point' }), 'Robot moves near Kestrel Point');
  assert.equal(seenDoing({ deed: 'move', who: 'Robot' }), 'Robot moves on');
  assert.equal(seenDoing({ deed: 'move', who: 'Robot', city: 'Relay Seven', into: true }), 'Robot moves into Relay Seven');
  assert.equal(seenDoing({ deed: 'found', who: 'Seeder' }), 'Seeder founds a city');
  assert.equal(seenDoing({ who: 'Robot' }), 'Robot waits');
});

test('in Spanish the pieces agree with who says them, and count days', () => {
  setLanguage('es');
  try {
    assert.equal(unitLine({ trade: 'Pionera', hp: 40, hpMax: 40, person: 'alba' }), 'Pionera, entera.');
    assert.equal(unitLine({ trade: 'Obrero', hp: 10, hpMax: 40, person: 'bruno' }), 'Obrero, malherido: 10 de 40.');
    assert.equal(cityLine({ pop: 3, food: 9, need: 10, gain: 5 }), 'Son tres. Mañana, cuatro.');
    assert.equal(cityLine({ pop: 3, food: 0, need: 10, gain: 5 }), 'Son tres. Cuatro en 2 días.');
    assert.equal(eta(2), 'dos días más');
    assert.equal(fighter({ kind: 'human', unitType: 'warrior' }, { name: 'Guerrero' }), 'Tu guerrero');
    assert.equal(fighter({ kind: 'bot', unitType: 'settler' }, { name: 'Sembradora', a: 'una sembradora', hit: true }), 'una sembradora rival');
    assert.equal(fighter({ kind: 'bot', unitType: 'robot' }, { name: 'Robot', a: 'un robot' }), 'Un robot rival');
    assert.equal(fighter({ kind: 'bot', unitType: 'robot' }, { name: 'Robot', a: 'un robot', neighbour: true }), 'Un robot del vecino');
    assert.equal(rivalLine({ units: 2 }), 'Se ven dos máquinas suyas.');
    assert.equal(rivalLine({ beacon: 3 }), 'Su Faro está llamando. Quedan tres días.');
    assert.equal(firstTask({ here: false, steps: 1 }).text, 'Muy cerca de casa. Hay buena tierra a un paso: la marqué.');
    for (const reason of ['too-close-to-city', 'water', 'needs-tech', 'enemy-territory', 'already-built']) assert.ok(shortWhy('found', reason).length <= 22, reason);
  } finally {
    setLanguage('en');
  }
});

test('how long ago a match was left', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const said = minutes => ago(now - minutes * 60000, now);
  assert.deepEqual([0, 1, 5, 60, 180, 60 * 26, 60 * 24 * 4].map(said), ['just now', 'just now', '5 minutes ago', '1 hour ago', '3 hours ago', 'yesterday', '4 days ago']);
});

test('a fight is told by whose people they are', () => {
  const warrior = { kind: 'human', unitType: 'warrior' };
  assert.equal(fighter(warrior, { name: 'Warrior' }), 'Your Warrior');
  assert.equal(fighter({ ...warrior, person: 'alba' }, { name: 'Pioneer', hit: true }), 'Alba');
  // Whoever fell is told by the trade: the people of the notices go on talking.
  assert.equal(fighter({ ...warrior, person: 'ines' }, { name: 'Worker', trade: true }), 'Your Worker');
  assert.equal(fighter({ kind: 'bot', unitType: 'robot' }, { name: 'Robot' }), 'Rival Robot');
  assert.equal(fighter({ kind: 'bot', unitType: 'robot' }, { name: 'Robot', hit: true }), 'a rival Robot');
  assert.equal(fighter({ kind: 'barbarian', unitType: 'raider' }, { name: 'Raider', hit: true }), 'a raider');
  assert.equal(fighter({ unitType: 'camp' }, { hit: true }), 'a raider camp');
  assert.equal(fighter(warrior, { name: 'Warrior', of: 'AI A' }), 'Warrior of AI A');
});

test('bad news of a fight comes on the ground of danger', () => {
  assert.deepEqual(speaker({ kind: 'combat', cls: 'warn' }), { who: 'bruno', ground: 'danger' });
  assert.equal(speaker({ kind: 'city', cls: 'ok' }).ground, 'calm');
  for (const kind of ['combat', 'city', 'research', 'system', 'odd']) assert.ok(PEOPLE[speaker({ kind }).who]);
  // Nobody tells of themselves.
  assert.equal(speaker({ kind: 'move', me: 'alba', text: 'Alba got there' }).who, 'tomas');
  assert.equal(speaker({ kind: 'move', me: 'alba', text: 'Bruno got there' }).who, 'alba');
});

test('the first task never sends anybody to found where it cannot be done', () => {
  assert.match(firstTask({ here: true }).text, /right here/);
  assert.match(firstTask({ here: false, steps: 3 }).text, /three steps away.*marked/);
  assert.doesNotMatch(firstTask({ here: false, steps: null }).text, /marked|right here/);
});

test('a card shows four orders, and the fourth is More when there are others', () => {
  const card = (unit, extra) => unitCardModel({ unit: { name: 'U', kind: 'human', acted: false, hpPct: 1, ...unit }, canPlay: true, otherIdle: 2, ...extra }).actions;
  assert.deepEqual(ordersShown(card({ unitType: 'settler' })).map(a => a.id), ['goto', 'explore', 'found', 'wait']);
  const worker = card({ unitType: 'worker' }, { improvements: [{ id: 'road', label: 'Road', turns: 2, reason: null, effect: '' }, { id: 'farm', label: 'Farm', turns: 3, reason: null, effect: '' }, { id: 'mine', label: 'Mine', turns: 4, reason: 'No.', effect: '' }] });
  assert.deepEqual(ordersShown(worker).map(a => a.id), ['goto', 'draw:road', 'improve:farm', 'more']);
  assert.deepEqual(ordersShown(worker, 1).map(a => a.id), ['explore', 'wait', 'more']);
  assert.deepEqual(ordersShown(worker, 2), ordersShown(worker, 0));
});

test('a sheet taller than the screen scrolls inside it, by finger and by wheel', () => {
  // A row that grows with the sheet makes its max-height mean nothing.
  assert.match(css['styles.css'], /\.setup-more, \.hoja \{[^}]*grid-template-rows: minmax\(0, 1fr\)/);
  assert.match(css['styles.css'], /\.sheet-body \{[^}]*overflow-y: auto/);
  assert.match(read('./input.js'), /closest\('\.hud-card, \.setup-card, \.hoja'\)/);
});

// The words of the game: both languages say everything, with the same holes,
// and nothing the player reads is written anywhere else.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { CITY_NAMES, productionOptionsFor } from './empire.js';
import { canStamp, sealWord } from './retratos-sello.js';
import { ERAS, TECHS } from './tech-tree.js';
import { IMPROVEMENT_IDS } from './terrain-work.js';
import { BLOCKS, capital, cityName, eraWord, firstLanguage, givesText, howSaid, inLine, language, listText, sayAgain, setLanguage, t, techName, TEXTS, thing } from './textos.js';
import { createChronicle } from './chronicle.js';
import { workGives } from './voces.js';

const in_ = (lang, fn) => {
  setLanguage(lang);
  try {
    return fn();
  } finally {
    setLanguage('en');
  }
};

test('every line is said in both languages, with the same holes', () => {
  assert.ok(Object.keys(TEXTS).length > 500);
  for (const [key, pair] of Object.entries(TEXTS)) {
    assert.equal(pair.length, 2, key);
    const [en, es] = pair.map(line => [...new Set([...line.matchAll(/\{(\w+)\}/g)].map(m => (/^a$/i.test(m[1]) ? 'what' : m[1])))].sort().join());
    for (const line of pair) assert.ok(line.trim(), key);
    assert.equal(en, es, key);
    assert.equal(pair[0].split('|').length > 1, pair[1].split('|').length > 1, `${key}: one and many in both`);
  }
});

test('a key lives in one block only', () => {
  const all = Object.values(BLOCKS).flatMap(block => Object.keys(block));
  assert.deepEqual(all.filter((key, i) => all.indexOf(key) !== i), []);
});

test('the Spanish one counts days, speaks with voseo, and nobody uses a long dash', () => {
  for (const [key, [en, es]] of Object.entries(TEXTS)) {
    assert.doesNotMatch(en + es, /[\u2013\u2014]/, key);
    assert.doesNotMatch(es, /\bturnos?\b/i, `${key}: days, not turns`);
    assert.doesNotMatch(es, /\b(tienes|puedes|quieres|haz|elige|pulsa|haga|usted|aquí|vosotros|presiona|clic)\b|(?<![tl]e )\btoca\b/i, `${key}: ${es}`);
  }
});

test('one and many, holes and lines nobody wrote', () => {
  assert.equal(t('turns', { n: 1 }), '1 turn');
  assert.equal(t('turns', { n: 3 }), '3 turns');
  assert.equal(in_('es', () => t('turns', { n: 2 })), '2 días');
  assert.equal(t('order.key', { key: 'G' }), 'Key: G');
  assert.equal(t('no.such.line'), 'no.such.line');
});

test('in node it speaks English; on a page, the address first, then what was picked, then the browser', () => {
  assert.equal(language(), 'en');
  assert.equal(firstLanguage({ search: '?lang=es', stored: 'en', browser: ['en-US'] }), 'es');
  assert.equal(firstLanguage({ search: '?lang=fr', stored: 'es', browser: ['en-US'] }), 'es');
  assert.equal(firstLanguage({ browser: ['fr-FR', 'es-AR', 'en'] }), 'es');
  assert.equal(firstLanguage({ browser: ['de'] }), 'en');
  assert.equal(setLanguage('klingon'), 'en');
});

test('everything in the world has its name in both languages', () => {
  for (const side of ['human', 'bot']) {
    for (const { id, label } of productionOptionsFor(side)) {
      assert.equal(thing(id, { side }), label, id);
      assert.notEqual(in_('es', () => thing(id, { side, a: true })), id);
    }
    for (const name of CITY_NAMES[side]) {
      assert.equal(cityName(name), name);
      assert.ok(TEXTS[`city.${name}`], name);
    }
  }
  for (const id of IMPROVEMENT_IDS) assert.ok(thing(id, { a: true }) !== id, id);
  for (const { id, name, flavor } of TECHS) {
    assert.equal(techName(id), name);
    assert.equal(t(`tech.${id}.why`), flavor);
  }
  for (const era of ERAS) assert.equal(eraWord(era.id), era.name);
  assert.equal(in_('es', () => cityName('Haven 2')), 'Puerto Alba 2');
  assert.equal(cityName('Somewhere'), 'Somewhere');
  assert.equal(in_('es', () => thing('settler', { person: 'tomas' })), 'Pionero');
  assert.equal(in_('es', () => thing('settler', { side: 'bot' })), 'Sembradora');
});

test('names in a row, and what the land gives', () => {
  assert.equal(listText(['Haven']), 'Haven');
  assert.equal(listText(['A', 'B', 'C']), 'A, B and C');
  assert.equal(listText(['A', 'B'], { or: true }), 'A or B');
  assert.equal(in_('es', () => listText(['Alba', 'Inés'])), 'Alba e Inés');
  assert.equal(givesText({ food: 1, sci: 2 }), '+1 food, +2 science');
  assert.equal(capital('a rival'), 'A rival');
});

test('the stamp over the fallen can write its word in both languages', () => {
  for (const lang of ['en', 'es']) {
    for (const machine of [false, true]) {
      const word = in_(lang, () => sealWord(machine));
      assert.ok(canStamp(word), word);
      assert.ok(word.length <= 9, word);
    }
  }
  assert.equal(sealWord(false), 'FALLEN');
});

test('what was said can be said again in the other language, with everything it was made of', () => {
  const near = t('near', { city: cityName('Haven 2') });
  const line = t('news.work.done', { what: thing('road', { a: true }), near, gives: workGives('farm') });
  const lines = [
    line,
    t('news.captured', { city: cityName('Haven'), n: 3 }),
    t('who.yours', { what: inLine(thing('warrior')) }),
    capital(thing('fence', { a: true })),
    listText([cityName('Haven'), thing('road'), 'Lagunita']),
    givesText({ food: 1, sci: 2 }),
  ];
  // Kept as plain data: it goes along with a saved match.
  const kept = JSON.parse(JSON.stringify(lines.map(howSaid)));
  assert.deepEqual(in_('es', () => kept.map(sayAgain)), [
    'Ya hay un camino cerca de Puerto Alba 2: +1 de comida',
    in_('es', () => t('news.captured', { city: 'Puerto Alba', n: 3 })),
    in_('es', () => t('who.yours', { what: 'guerrero' })),
    'Un cerco',
    'Puerto Alba, Camino y Lagunita',
    '+1 de comida, +2 de saber',
  ]);
  assert.deepEqual(kept.map(sayAgain), lines);
  assert.equal(howSaid('Something nobody ever said'), null);
  assert.equal(sayAgain({ k: 'no.such.line' }), '');
  assert.equal(sayAgain({ f: 'nothing', x: 1 }), '');
});

test('the event log changes language with the page, and leaves alone what is not its own', () => {
  const log = createChronicle();
  log.add({ text: t('news.sign.none.such') });
  log.add({ text: 'Bruno: 3 a 1' });
  log.add({ text: t('news.grew', { city: cityName('Haven'), n: 4 }), kind: 'city', turn: 2 });
  const [line] = JSON.parse(JSON.stringify(log.list()));
  // A line that comes from a saved match brings how it was said.
  const later = createChronicle();
  later.add(line);
  in_('es', () => {
    for (const one of [log, later]) one.sayAgain();
    assert.equal(log.list()[0].text, t('news.grew', { city: 'Puerto Alba', n: 4 }));
    assert.equal(later.list()[0].text, log.list()[0].text);
    assert.equal(log.list()[1].text, 'Bruno: 3 a 1');
  });
});

// ---- Nothing said outside textos.js -------------------------------------------------

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');

// Every string of a module: no comments, and what a template computes left out.
function strings(code) {
  const out = [];
  let i = 0;
  const skipString = quote => {
    let text = '';
    for (i += 1; i < code.length && code[i] !== quote; i += 1) {
      if (code[i] === '\\') i += 1;
      else if (quote === '`' && code[i] === '$' && code[i + 1] === '{') {
        i += 2;
        inside('}');
        text += '\u0000';
        continue;
      }
      text += code[i];
    }
    i += 1;
    out.push(text);
  };
  // Reads code up to the bracket that closes it.
  function inside(end) {
    let depth = 0;
    let last = '';
    while (i < code.length) {
      const c = code[i];
      if (c === '/' && code[i + 1] === '/') while (i < code.length && code[i] !== '\n') i += 1;
      else if (c === '/' && code[i + 1] === '*') i = code.indexOf('*/', i) + 2;
      else if (c === '/' && /[=(,:!&|?{}\n;]|^$/.test(last)) {
        // A regular expression.
        let set = false;
        for (i += 1; i < code.length && (code[i] !== '/' || set); i += 1) {
          if (code[i] === '\\') i += 1;
          else if (code[i] === '[') set = true;
          else if (code[i] === ']') set = false;
        }
        i += 1;
        last = 'x';
      } else if (c === "'" || c === '"' || c === '`') {
        skipString(c);
        last = 'x';
      } else {
        if (c === end && depth === 0) return;
        if (c === '{') depth += 1;
        if (c === '}') depth -= 1;
        if (c.trim()) last = c;
        i += 1;
      }
    }
  }
  inside('');
  return out;
}

const KEYS = /^(Enter|Escape|Space|Esc|Arrow\w+|Page\w+|Troquel|Gubia|Backspace|Tab)$/;
// Words for a person: a capital and then small letters, or several words that
// end like a sentence.
const said = text => {
  const plain = text.replaceAll('\u0000', '0').trim();
  if (KEYS.test(plain) || /[<>{}=;]|^\S*[/#.]\S*$|\b(px|var|url|calc|translate|scaleX)\b/.test(plain)) return false;
  return /^[A-Z\u00bf\u00a1][a-z\u00e0-\u00ff']+([ .,:!?]|$)/.test(plain) || /[a-z]{2,} [a-z]{2,}.*[.!?]$/i.test(plain) || /^ ?(by|near|of|turns?) /.test(plain);
};

// What a module may write in English: the names of the models, and what is data.
// So are the labels of victory.js, empire.js, tech-tree.js and the like, which
// go into proofs and prompts: the page says them through thing(), t('goal...')
// and their neighbours.
const DATA = new Set(['Heuristic fallback ready', 'Type advantage', 'Defender counter', 'Defender type advantage', 'Arrow']);
const isData = text => DATA.has(text) || /^Claude /.test(text);
const MODULES = ['renglon.js', 'hallazgo.js', 'minimapa.js', 'map-tags.js', 'obra.js', 'ui.js', 'portada.js', 'pausa.js', 'voces.js', 'phone-hud.js', 'context-actions.js', 'rival-labels.js', 'piel.js', 'iconos.js', 'retratos-sello.js', 'huellas.js', 'fichas2d.js', 'render2d.js', 'render3d.js', 'game.js', 'input.js', 'render.js', 'briefing.js', 'metas.js', 'lugares.js', 'encargos.js', 'novedades.js', 'opciones.js', 'mundo.js', 'ciclo.js', 'libro.js', 'chronicle.js', 'retratos.js', 'rumbo.js', 'settings.js', 'audio.js'];

test('no module of the page writes a line of its own', () => {
  assert.deepEqual(strings("a('Hello there'); // 'no'\nb(`Turn ${n > 1 ? 'x y' : `z`} left`); /it's/.test(c)"), ['Hello there', 'x y', 'z', 'Turn \u0000 left']);
  assert.ok(said('Hello there') && said('Close') && said('it was hit.') && !said('card-title') && !said('Enter') && !said('ai-feed list'));
  const loose = [];
  for (const file of MODULES) {
    const code = read(file).replace(/\b(warn|warnOnce|error)\([^;]*;/g, '').replace(/new Error\([^)]*\)/g, '');
    loose.push(...strings(code).filter(text => said(text) && !isData(text)).map(text => `${file}: ${text}`));
  }
  assert.deepEqual(loose, []);
});

test('the page has no words of its own: every one is a data-t', () => {
  const html = read('index.html').replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
  const body = html.slice(html.indexOf('<body'));
  const names = /^(Human|vs|Bots|\d+%?|LLM|auto|MPL-2\.0|3D: three\.js \(MIT\)|Tripo AI|C[A-Z0-9]{55}|[().,\s]*)$/;
  const loose = [...body.matchAll(/>([^<]+)</g)].map(m => m[1].trim()).filter(text => !names.test(text));
  assert.deepEqual(loose, []);
  for (const attribute of ['title', 'aria-label', 'placeholder', 'alt']) assert.doesNotMatch(body, new RegExp(`\\s${attribute}="`), attribute);
  const keys = [...body.matchAll(/data-t(?:-title|-label|-hint)?="([^"]+)"/g)].map(m => m[1]);
  assert.ok(keys.length > 100);
  assert.deepEqual(keys.filter(key => !TEXTS[key]), []);
});

test('every line a module asks for exists', () => {
  const missing = [];
  for (const file of readdirSync(new URL('./', import.meta.url)).filter(name => name.endsWith('.js') && name !== 'textos.js')) {
    for (const [, key] of read(file).matchAll(/\b(?:t|say)\((?:[^()'`]*\? )?'([a-z][\w.-]*(?: \w+)*)'/g)) if (key.includes('.') && !TEXTS[key]) missing.push(`${key} in ${file}`);
    for (const [, one, other] of read(file).matchAll(/\bt\([^()]*\? '([\w.-]+)' : '([\w.-]+)'/g)) for (const key of [one, other]) if (key.includes('.') && !TEXTS[key]) missing.push(`${key} in ${file}`);
  }
  assert.deepEqual(missing, []);
});

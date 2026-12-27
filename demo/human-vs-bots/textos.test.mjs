// The words of the game: both languages say everything, with the same holes,
// and nothing the player reads is written anywhere else.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CITY_NAMES, productionOptionsFor } from './empire.js';
import { canStamp, sealWord } from './retratos-sello.js';
import { ERAS, TECHS } from './tech-tree.js';
import { IMPROVEMENT_IDS } from './terrain-work.js';
import { BLOCKS, capital, cityName, eraWord, firstLanguage, givesText, language, listText, setLanguage, t, techName, TEXTS, thing } from './textos.js';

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
    const [en, es] = pair.map(line => [...new Set([...line.matchAll(/\{(\w+)\}/g)].map(m => (m[1] === 'a' ? 'what' : m[1])))].sort().join());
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

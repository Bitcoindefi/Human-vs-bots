/**
 * One line of the player's own: what a city or somebody is called, what a sign says,
 * the words on a flag. A single form for all of them, at the top of the board, where
 * the keyboard of a phone never covers it. What is written goes through obra.cleanText
 * and is only ever shown as text.
 *
 *   askName(thing)    a city or a unit of the player's
 *   askSign(unit)     a Worker puts a sign up where it stands
 *   pickFlag()        the next tap on the map is where a flag goes
 *   askMark(q, r)     the words of a flag, or of a sign that is there already
 */

import { cleanText, markAt, MARKS_MAX, NAME_MAX, nameBlocker, SIGN_MAX } from './obra.js';
import { cityName, t } from './textos.js';
import { nameOf, PEOPLE } from './voces.js';
import { emitGameEvent, getCityById, getSelectedHuman, getUnitById, playAction, state, whoIs } from './game.js';
import { canGiveOrders, dropCursor, setPlanting } from './input.js';
import { enter, log, syncUi, ui } from './ui.js';
import { dress } from './piel.js';

let asked = null; // { kind, id | q, r, back }: what the form is about, or null

/** What the form is about now: 'name', 'sign', 'flag', 'pick', or null. */
export const wordsOpen = () => asked?.kind || null;

const letters = text => [...text].length;

function open(next, { title, note, value = '', max = 0, ok = '', off = false }) {
  const was = asked;
  const back = was?.back || (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  asked = { ...next, max, back, note };
  const picking = !max;
  ui.wordTitle.textContent = title;
  ui.wordInput.parentElement.hidden = picking;
  ui.wordInput.value = value;
  // A little more than it takes, so that a long name pasted in is cut by its end and
  // not by its spaces.
  if (max) ui.wordInput.maxLength = max * 2;
  ui.wordNote.dataset.tone = '';
  ui.wordNote.textContent = note;
  ui.wordNote.hidden = !note;
  ui.wordOk.hidden = picking;
  ui.wordOkText.textContent = ok || t('words.ok');
  ui.wordOff.hidden = !off;
  const first = ui.wordCard.hidden;
  ui.wordCard.hidden = false;
  dress(ui.wordSheet, { kind: 'card' });
  if (first) enter(ui.wordSheet);
  // The arrows have to reach the board to pick a hex.
  if (picking) document.activeElement?.blur?.();
  else {
    ui.wordInput.focus({ preventScroll: true });
    ui.wordInput.select();
  }
  syncUi();
}

export function closeWords() {
  if (!asked) return;
  const { back } = asked;
  asked = null;
  ui.wordCard.hidden = true;
  setPlanting(false);
  if (back?.isConnected && back.checkVisibility?.()) back.focus({ preventScroll: true });
  else document.activeElement?.blur?.();
  syncUi();
}

/** The form goes when it is not the player's turn any more, or whoever it is about is gone. */
export function renderWords() {
  if (!asked) return;
  const gone = !canGiveOrders()
    || (asked.kind === 'sign' && getSelectedHuman()?.id !== asked.id)
    || (asked.kind === 'name' && !getCityById(asked.id) && !getUnitById(asked.id)?.alive);
  if (gone) closeWords();
}

export function askName(one) {
  if (!one || !canGiveOrders()) return;
  const city = !!getCityById(one.id);
  const born = city ? cityName(one.born || one.name) : PEOPLE[one.person] || '';
  const now = city ? cityName(one.name) : nameOf(one);
  open({ kind: 'name', id: one.id }, {
    title: t('words.name'),
    note: born ? t('words.name.back', { name: born }) : '',
    value: now,
    max: NAME_MAX,
  });
}

export function askSign(unit) {
  if (!unit || !canGiveOrders()) return;
  const there = markAt(state, unit.q, unit.r);
  open({ kind: 'sign', id: unit.id }, { title: t('words.sign'), note: t('words.sign.note', { who: whoIs(unit) }), value: there?.text || '', max: SIGN_MAX, ok: t('words.put') });
}

export function pickFlag() {
  if (!canGiveOrders()) return;
  if (asked?.kind === 'pick') {
    closeWords();
    return;
  }
  open({ kind: 'pick' }, { title: t('words.flag'), note: t('map.flag.pick') });
  setPlanting(true);
}

export function askMark(q, r) {
  if (!canGiveOrders()) return;
  setPlanting(false);
  const there = markAt(state, q, r);
  const sign = there && !there.flag;
  open({ kind: 'flag', q, r }, {
    title: t(sign ? 'words.sign' : 'words.flag'),
    note: t(sign ? 'words.sign.edit' : 'words.flag.note'),
    value: there?.text || '',
    max: SIGN_MAX,
    ok: t(there ? 'words.ok' : 'words.put'),
    off: !!there,
  });
}

function refuse(reason) {
  ui.wordNote.dataset.tone = 'no';
  ui.wordNote.hidden = false;
  const key = { taken: 'words.no.taken', 'bad-text': 'words.no.empty', 'too-many': 'words.no.too-many', unseen: 'words.no.unseen', 'already-acted': 'words.no.already-acted', 'city-tile': 'words.no.city-tile' }[reason] || 'words.no.no';
  ui.wordNote.textContent = t(key, { n: MARKS_MAX });
  ui.wordInput.focus({ preventScroll: true });
}

const DOES = {
  name(text) {
    const city = getCityById(asked.id);
    const unit = city ? null : getUnitById(asked.id);
    // What it is called already, or its old name written out: nothing to change.
    const born = city ? cityName(city.born || city.name) : PEOPLE[unit.person] || '';
    const name = text === born ? '' : text;
    if ((city ? cityName(city.name) : nameOf(unit)) === (text || born)) return null;
    const was = city ? cityName(city.name) : whoIs(unit, { hit: true });
    const reason = nameBlocker(state, asked.id, name);
    if (reason) return reason;
    if (!playAction({ type: 'rename', id: asked.id, name }).ok) return 'no';
    if (city) log(t('news.named.city', { was, name: cityName(city.name) }), '', { kind: 'city', side: 'human', toast: false });
    else if (name) log(t('news.named.unit', { was, name }), '', { kind: 'move', side: 'human', toast: false });
    return null;
  },
  sign(text) {
    if (!text) return 'bad-text';
    const unit = getUnitById(asked.id);
    const out = playAction({ type: 'sign', unitId: asked.id, text });
    if (!out.ok) return out.reason;
    emitGameEvent('mark.planted', { side: 'human' });
    log(t('news.signed', { who: whoIs(unit), text }), 'ok', { kind: 'work', side: 'human', rank: 0 });
    return null;
  },
  flag(text) {
    const there = markAt(state, asked.q, asked.r);
    if (there && !there.flag && !text) return 'bad-text';
    if (there && there.text === text) return null;
    const out = playAction({ type: 'flag', q: asked.q, r: asked.r, text });
    if (!out.ok) return out.reason;
    emitGameEvent('mark.planted', { side: 'human' });
    return null;
  },
};

function submit() {
  if (!asked || !DOES[asked.kind] || !canGiveOrders()) return;
  dropCursor();
  const reason = DOES[asked.kind](cleanText(ui.wordInput.value, asked.max));
  if (reason) refuse(reason);
  else closeWords();
}

// How much room is left, once there is little of it.
const SHORT = 6;
function count() {
  const left = asked.max - letters(cleanText(ui.wordInput.value, 999));
  const said = ui.wordNote.dataset.tone === 'left';
  if (left > SHORT && !said && ui.wordNote.dataset.tone !== 'no') return;
  ui.wordNote.dataset.tone = left > SHORT ? '' : 'left';
  ui.wordNote.textContent = left > SHORT ? asked.note : t('words.left', { n: Math.max(0, left) });
  ui.wordNote.hidden = !ui.wordNote.textContent;
  // What does not fit is not written: nobody finds out afterwards.
  if (left < 0) {
    const at = ui.wordInput.selectionStart;
    ui.wordInput.value = [...ui.wordInput.value].slice(0, left).join('');
    ui.wordInput.setSelectionRange(at, at);
  }
}

export function initWords() {
  ui.wordCard.addEventListener('submit', event => {
    event.preventDefault();
    submit();
  });
  ui.wordInput.addEventListener('input', () => { if (asked) count(); });
  ui.wordLeave.addEventListener('click', closeWords);
  ui.wordOff.addEventListener('click', () => {
    if (asked?.kind === 'flag' && canGiveOrders()) playAction({ type: 'unmark', q: asked.q, r: asked.r });
    closeWords();
  });
  // The board hears no keys from here, and Escape is only for the form.
  ui.wordCard.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeWords();
    }
    event.stopPropagation();
  });
}

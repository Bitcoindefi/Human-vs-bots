/**
 * The book of a match: a seed, some options and the list of orders. Playing the
 * orders again gives the same board, so saving a match is writing its orders
 * down (ciclo.js plays them, sello.js seals them). The page keeps one match in
 * localStorage and writes it by itself: when a turn begins and after every
 * order. The same text is what is exported, imported and checked by
 * scripts/rejugar.mjs.
 *
 * What the pages of the game use:
 *   savedMatch()       null, or { mode, turn, city, person, rival, size, savedAt }
 *   resumeMatch()      builds the match again; false when the file is no good
 *   forgetMatch()
 *   exportMatch()      the text of the match on the board, or of the saved one
 *   importMatch(text)  reads one and saves it: { ok, trouble }; then resumeMatch()
 *   bookTrouble()      why the last file was no good: null, 'broken' (not a
 *                      match), 'rules' (from other rules) or 'touched' (it does
 *                      not play out the way it says)
 */

import { safeStorage } from './settings.js';

export const BOOK_KEY = 'hvb-match-v1';

const store = safeStorage(() => globalThis.localStorage);
let trouble = null;
// What the page does with a match: { open(text), text() } (game.js).
let desk = null;

/** The page says how a match is opened and what the one on the board is. */
export function keepBook(page) {
  desk = page;
}

export function bookTrouble() {
  return trouble;
}

function head(text) {
  try {
    const book = JSON.parse(text);
    return book && typeof book === 'object' && book.head ? book.head : null;
  } catch {
    return null;
  }
}

/** The saved match, for Continue, or null. */
export function savedMatch() {
  const text = store.get(BOOK_KEY);
  return text ? head(text) : null;
}

/** Builds the saved match again. False when there is none or it is no good. */
export function resumeMatch() {
  const text = store.get(BOOK_KEY);
  if (!text || !desk) return false;
  trouble = desk.open(text) || null;
  return !trouble;
}

export function forgetMatch() {
  store.remove(BOOK_KEY);
}

export function exportMatch() {
  return desk?.text() || store.get(BOOK_KEY) || '';
}

export function importMatch(text) {
  if (!head(text)) return { ok: false, trouble: trouble = 'broken' };
  store.set(BOOK_KEY, text);
  return { ok: true, trouble: null };
}

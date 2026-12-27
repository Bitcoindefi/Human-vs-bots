/**
 * The book of a match: how it was set up and the list of orders, turn by turn.
 * Playing the orders again (ciclo.js) gives the same board and the same seal
 * (sello.js), so saving a match is writing its orders down. The page keeps one
 * match in localStorage and writes it by itself: when a turn begins and after
 * every order. The same text is what is exported, imported and checked by
 * scripts/rejugar.mjs.
 *
 * What the pages of the game use:
 *   savedMatch()       null, or { mode, turn, city, person, rival, size, savedAt };
 *                      and done in a world, how many things got done
 *   resumeMatch()      builds the match again; false when the file is no good
 *   forgetMatch()
 *   exportMatch()      the text of the match on the board, or of the saved one
 *   importMatch(text, { over })   { ok, trouble }: checks it, order by order, and
 *                      saves it in place of the old one; then resumeMatch()
 *                      opens it. With another match saved that is past its first
 *                      turn it stops first, with trouble 'saved' and what
 *                      savedMatch() says of that one, unless over is true: the
 *                      player was asked
 *   bookTrouble()      why the saved match cannot be opened: null, 'broken' (it is not
 *                      a match), 'rules' (played by other rules), 'touched' (it
 *                      does not play out the way it says) or 'over' (nothing is
 *                      left to play)
 *
 * The text is JSON:
 *   { game, book, start, head, turns, now, end, seal, page, sum }
 *   start  what ciclo.choicesFor takes, the rules version, who plays and
 *          whether there was a wallet
 *   head   what savedMatch() says
 *   turns  one line per turn: "orders;mark;time;dice". The mark is
 *          proof.stateHash of the board the turn left; the time, in seconds, and
 *          where the dice of the match were left are in base 36
 *   now    the orders of the turn under way
 *   end    null, or { winner, reason, turn, ahead? }
 *   seal   of the start and every line
 *   page   what is not the match but is worth finding again (the trips under
 *          way); only in the browser's own copy
 *   sum    of all of the above, to tell a file somebody touched
 *
 * Orders, one word each:
 *   m12:3,4 move   a12:33 attack   c12:3,4 claim   f12 found a city
 *   i12:farm improve   w12 wait   p5:warrior build in city 5
 *   v12:33,bell see to place 33 in that way (lugares.js)
 *   u5:0 take the first thing out of the queue of city 5   r:smeltery study
 *   s12:_50aso put a sign up   b:3,4,_50aso plant a flag   d:3,4 take it down
 *   n5:_50aso rename (obra.js spell: what the player writes, letter by letter)
 *   .  the person is done and the others play   x  the match was ended by hand
 *   >m12:3,4 what the machine decided (">-": nothing). A language model is not
 *   asked twice: what it said is all there is. The built-in AI would decide the
 *   same again, and scripts/rejugar.mjs makes it; to go on with a match nobody
 *   needs to think it all over, which is most of the time a turn takes.
 */

import { beginMatch, endByHand, giveOrder, heuristicAnswer, newMatch, round } from './ciclo.js';
import { layPhoto } from './foto.js';
import { MAP_SIZES } from './mapgen.js';
import { spell, unspell } from './obra.js';
import { canonicalJson, fnv1a, RULES_VERSION, stateHash } from './proof.js';
import { createSeededRng } from './rng.js';
import { firstSeal, nextSeal } from './sello.js';
import { safeStorage } from './settings.js';

export const BOOK_KEY = 'hvb-match-v1';
// The photo of the board at the start of the turn (foto.js), apart: it is written
// once a turn and not with every order.
export const PHOTO_KEY = 'hvb-match-photo-v1';
export const GAME = 'human-vs-bots';
export const BOOK_VERSION = 1;
// A long match is some 40 kB; nobody plays one this big.
const TOO_BIG = 4e6;

// ---- Orders as words ---------------------------------------------------------------

const WORDS = {
  move: ['m', 'unitId', ['q', 'r']],
  attack: ['a', 'unitId', ['targetId']],
  conquer: ['c', 'unitId', ['q', 'r']],
  found_city: ['f', 'unitId', []],
  wait: ['w', 'unitId', []],
  improve: ['i', 'unitId', 'improvement'],
  visit: ['v', 'unitId', ['placeId'], 'choice'],
  produce: ['p', 'cityId', 'itemId'],
  unqueue: ['u', 'cityId', ['index']],
  research: ['r', null, 'techId'],
  // The last field is a text of the player's.
  sign: ['s', 'unitId', [], 'text'],
  flag: ['b', null, ['q', 'r'], 'text'],
  unmark: ['d', null, ['q', 'r']],
  rename: ['n', 'id', [], 'name'],
};
const TYPES = new Map(Object.entries(WORDS).map(([type, [letter]]) => [letter, type]));

/** An action as one word. */
export function wordFor(action) {
  const [letter, who, rest, text] = WORDS[action.type];
  const tail = Array.isArray(rest) ? [...rest.map(field => action[field]), ...(text ? [spell(action[text] ?? '')] : [])].join(',') : action[rest];
  return `${letter}${who ? action[who] : ''}${tail === '' ? '' : `:${tail}`}`;
}

/** The action a word stands for, or null. */
export function actionFor(word) {
  const match = /^([a-z])(\d*)(?::([a-z0-9_,-]+))?$/.exec(word);
  const type = match && TYPES.get(match[1]);
  if (!type) return null;
  const [, who, rest, text] = WORDS[type];
  const action = { type };
  if (!who !== !match[2]) return null;
  if (who) action[who] = Number(match[2]);
  if (!Array.isArray(rest)) {
    if (!match[3]) return null;
    action[rest] = match[3];
    return action;
  }
  const parts = match[3] ? match[3].split(',') : [];
  if (text) {
    // Nothing after the colon is an empty text.
    const said = unspell(parts.length > rest.length ? parts.pop() : '');
    if (said === null) return null;
    action[text] = said;
  }
  const values = parts.map(Number);
  if (values.length !== rest.length || !values.every(Number.isInteger)) return null;
  rest.forEach((field, i) => { action[field] = values[i]; });
  return action;
}

// ---- Writing ------------------------------------------------------------------------------

const partOf = (line, i) => parseInt(line.split(';')[i], 36) || 0;
const lineTime = line => partOf(line, 2);
const lineDice = line => partOf(line, 3);

/**
 * Starts the book of a match that is about to begin and hands it to it. who:
 * { person, walletless }. clock: seconds since 1970. markOf(i): the mark of turn
 * i when it is known already (a match that is played again).
 */
export function openBook(match, { person = 'alba', walletless = true, clock = () => 0, markOf = () => null } = {}) {
  const start = { rules: RULES_VERSION, ...match.choices, person, walletless };
  const book = {
    match,
    start,
    turns: [],
    seals: [firstSeal(start)],
    now: [],
    end: null,
    clock,
    order: action => { book.now.push(wordFor(action)); },
    decision: action => { book.now.push(action ? `>${wordFor(action)}` : '>-'); },
    endTurn: () => { book.now.push('.'); },
    turn: () => {
      const time = Math.floor(book.clock()).toString(36);
      book.mark = markOf(book.turns.length) || stateHash(match.state);
      const line = `${book.now.join(' ')};${book.mark};${time};${match.dice.save().toString(36)}`;
      book.turns.push(line);
      book.seals.push(nextSeal(book.seals.at(-1), line));
      book.now = [];
    },
    over: result => {
      if (result.reason === 'ended') book.now.push('x');
      if (book.now.length) book.turn();
      book.end = result;
    },
  };
  match.book = book;
  return book;
}

// The turn under way, as it is written. What the built-in AI has done of its turn
// is left out: it starts it over, with the dice where they were.
function nowText({ match, now }) {
  const done = match.choices.asked ? -1 : now.indexOf('.');
  return (done < 0 ? now : now.slice(0, done + 1)).join(' ');
}

/** The seal of everything written so far, the turn under way included. */
export function sealNow(book) {
  const last = book.seals.at(-1);
  const now = nowText(book);
  return now ? nextSeal(last, now) : last;
}

const sumOf = ({ sum, ...rest }) => fnv1a(canonicalJson(rest));

/** The book as text. page: what the browser wants to find again. */
export function bookText(book, { page = null, savedAt = null } = {}) {
  const { state } = book.match;
  const capital = state.cities.find(city => city.owner === 'human');
  const file = {
    game: GAME,
    book: BOOK_VERSION,
    start: book.start,
    head: {
      mode: book.start.mode,
      turn: state.turn,
      city: capital?.name ?? '',
      person: book.start.person,
      rival: book.start.rival,
      size: book.start.size,
      savedAt,
      // What got done in a world (metas.js), for the cover.
      ...(book.start.mode === 'world' ? { done: state.world?.done?.length ?? 0 } : {}),
    },
    turns: book.turns,
    now: nowText(book),
    end: book.end,
    seal: sealNow(book),
    ...(page ? { page } : {}),
  };
  return JSON.stringify({ ...file, sum: sumOf(file) });
}

// ---- Reading ---------------------------------------------------------------------------------

const isText = value => typeof value === 'string';
const isPlain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const oneOf = (...list) => value => list.includes(value);
const STARTS = {
  rules: isText,
  seed: value => Number.isInteger(value) && value >= 0 && value < 4294967296,
  size: value => Object.hasOwn(MAP_SIZES, value),
  mode: oneOf('match', 'world'),
  human: oneOf('person', 'ai'),
  rival: oneOf('balanced', 'aggressive', 'defensive', 'swarm', 'calm', 'none'),
  self: oneOf('balanced', 'aggressive', 'defensive', 'swarm'),
  difficulty: oneOf('easy', 'normal', 'hard'),
  handicap: value => Number.isFinite(value) && value > 0 && value <= 4,
  victories: value => isPlain(value) && ['conquest', 'dominion', 'science'].every(id => typeof value[id] === 'boolean'),
  turnLimit: value => value === null || (Number.isInteger(value) && value > 0 && value < 10000),
  asked: value => value === null || (isPlain(value) && isText(value.provider) && isText(value.model)),
  science: value => value === 1 || value === 10,
  barbarians: value => typeof value === 'boolean',
  person: oneOf('alba', 'bruno', 'ines', 'tomas'),
  walletless: value => typeof value === 'boolean',
};

/** Reads a text without playing it: { file } or { trouble }. */
export function readBook(text) {
  if (!isText(text) || text.length > TOO_BIG) return { trouble: 'broken' };
  let file = null;
  try { file = JSON.parse(text); } catch { return { trouble: 'broken' }; }
  if (!isPlain(file) || file.game !== GAME || !isPlain(file.start) || !isText(file.start.rules)) return { trouble: 'broken' };
  if (file.book !== BOOK_VERSION || file.start.rules !== RULES_VERSION) return { trouble: 'rules' };
  const whole = isPlain(file.head) && Array.isArray(file.turns) && file.turns.every(isText) && isText(file.now) && (file.end === null || isPlain(file.end));
  if (!whole) return { trouble: 'broken' };
  if (!Object.entries(STARTS).every(([field, fits]) => fits(file.start[field]))) return { trouble: 'touched' };
  if (file.sum !== sumOf(file)) return { trouble: 'touched' };
  return { file };
}

/**
 * Plays a file again from its first turn. strict: the built-in AI thinks it all
 * over, and what it decides has to be what the file says. photo: { seal, board }
 * (foto.js): when it is of this match and of its last whole turn, only the turn
 * under way is played. state, tell: as in ciclo.newMatch.
 * begin(match, laid): called once, before the first order; laid says whether a
 * photo saved playing the turns. before(turn, left): called
 * as each turn is about to be played; left counts the whole ones still to play,
 * that one included (0: the turn under way). Returns { trouble, turn } when it does not play out the way it
 * says, or { match, book, waiting }: the match as it was left, with its book
 * ready to go on. waiting: null, or a round that was under way and needs a
 * language model for its next decision, as { moves, step }.
 */
export function playBook(file, { state = {}, tell = () => {}, begin = () => {}, before = () => {}, strict = false, photo = null } = {}) {
  const lines = file.turns;
  const { person, walletless } = file.start;
  let match = null;
  const wrong = () => ({ trouble: 'touched', turn: match?.state.turn ?? 0 });
  try {
    // Nobody has to hear how the island is made.
    match = newMatch(file.start, { state });
    const seals = photo && !strict ? laySeals(match, file, photo) : null;
    // A photo that was of something else leaves the island as new.
    if (seals === false) match = newMatch(file.start, { state });
    match.tell = tell;
    let at = 0;
    const book = openBook(match, {
      person,
      walletless,
      clock: () => (at < lines.length ? lineTime(lines[at]) : 0),
      // The board is only looked at whole at the end: what went wrong on the way
      // shows there too, and the seal has every mark.
      markOf: i => (!strict && i < lines.length - 1 ? lines[i].split(';')[1] : null),
    });
    // The start in the file is the start it was played with, with nothing more.
    if (canonicalJson(book.start) !== canonicalJson(file.start)) return wrong();
    if (seals) {
      at = lines.length;
      Object.assign(book, { turns: [...lines], seals, mark: lines.at(-1).split(';')[1] });
    }
    begin(match, !!seals);
    if (!seals) beginMatch(match);
    let waiting = null;
    for (; at < lines.length; at++) {
      before(at + 1, lines.length - at);
      if (!strict) match.dice = createSeededRng(null, lineDice(lines[at]));
      if (feed(match, lines[at].slice(0, lines[at].indexOf(';')), { strict, whole: true })) return wrong();
      if (book.turns[at] !== lines[at]) return wrong();
    }
    if (file.now) {
      before(at + 1, 0);
      waiting = feed(match, file.now, { strict });
      if (waiting?.lost) return wrong();
      // Closed while the built-in AI was playing: it needs nobody, and the turn
      // is played to its end, past what the file says.
      if (!waiting && book.now.length && book.now.join(' ') !== file.now) return wrong();
    }
    if (canonicalJson(book.end) !== canonicalJson(file.end) && file.end) return wrong();
    if (file.seal !== sealAt(book, file)) return wrong();
    return { trouble: null, match, book, waiting };
  } catch {
    // Whatever a file says, it never takes the page down.
    return wrong();
  }
}

// Puts the board of a photo in place of playing the turns. Returns the seals of
// those turns, null when the photo is of another match or turn, or false when it
// said it was of this one and it is not.
function laySeals(match, { start, turns: lines }, photo) {
  if (!lines.length) return null;
  const seals = [firstSeal(start)];
  for (const line of lines) seals.push(nextSeal(seals.at(-1), line));
  if (photo.seal !== seals.at(-1)) return null;
  try {
    layPhoto(match, photo.board);
    match.dice = createSeededRng(null, lineDice(lines.at(-1)));
    return stateHash(match.state) === lines.at(-1).split(';')[1] ? seals : false;
  } catch {
    return false;
  }
}

// The seal the book had when the file was written.
function sealAt(book, file) {
  const last = book.seals[file.turns.length];
  return file.now ? nextSeal(last, file.now) : last;
}

// Plays the words of one turn. whole: they are all there. Returns nothing when
// they fit, { lost } when one cannot be done, or the round that needs somebody to
// decide.
function feed(match, text, { strict = false, whole = false } = {}) {
  const words = text ? text.split(' ') : [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === 'x') endByHand(match);
    else if (words[i] === '.') {
      const said = words.slice(i + 1);
      const moves = round(match);
      let step = moves.next();
      while (!step.done) {
        const { ask } = step.value;
        if (!ask) {
          step = moves.next();
          continue;
        }
        const built = match.choices.asked ? null : () => heuristicAnswer(match, ask);
        if (!said.length) {
          if (whole) return { lost: true };
          if (!built) return { moves, step };
          step = moves.next(built());
          continue;
        }
        const word = said.shift();
        const action = word[0] === '>' && word !== '>-' ? actionFor(word.slice(1)) : null;
        if (!action && word !== '>-') return { lost: true };
        if (strict && built) {
          const own = built();
          if (word !== (own ? `>${wordFor(own)}` : '>-')) return { lost: true };
        }
        step = moves.next(action);
      }
      return said.length ? { lost: true } : null;
    } else {
      const action = actionFor(words[i]);
      if (!action || !giveOrder(match, action).ok) return { lost: true };
    }
  }
  return null;
}

// ---- The match the browser keeps ------------------------------------------------------------------

const store = safeStorage(() => globalThis.localStorage);
let trouble = null;
let read = { text: null, result: null };
// The page: { open(file, photo), text() } (game.js).
let desk = null;

/**
 * The page says how a file becomes the match on the board (open, which returns
 * the trouble or null) and what the one on it is as text (text, '' for none).
 */
export function keepBook(page) {
  desk = page;
}

/** Keeps the photo of the turn that begins: { seal, board, page }. It can be lost: the orders are not. */
export function savePhoto(photo) {
  if (!store.set(PHOTO_KEY, JSON.stringify(photo))) store.remove(PHOTO_KEY);
}

function savedPhoto() {
  try {
    return JSON.parse(store.get(PHOTO_KEY)) || null;
  } catch {
    return null;
  }
}

/** Writes the match under way. False when the browser would not take it. */
export function saveMatch(text) {
  trouble = null;
  return store.set(BOOK_KEY, text);
}

function look() {
  const text = store.get(BOOK_KEY);
  if (!text) return null;
  if (read.text !== text) read = { text, result: readBook(text) };
  if (read.result.trouble) trouble = read.result.trouble;
  return read.result.file || null;
}

/** The saved match, for Continue, or null. */
export function savedMatch() {
  const file = look();
  return file && !file.end ? { ...file.head } : null;
}

export function resumeMatch() {
  const file = look();
  if (!file || !desk) return false;
  trouble = file.end ? 'over' : desk.open(file, savedPhoto());
  return !trouble;
}

export function forgetMatch() {
  trouble = null;
  store.remove(BOOK_KEY);
  store.remove(PHOTO_KEY);
}

export function exportMatch() {
  const live = desk?.text();
  if (live) return live;
  const file = look();
  if (!file) return '';
  const { page, sum, ...rest } = file;
  return JSON.stringify({ ...rest, sum: sumOf(rest) });
}

export function importMatch(text, { over = false } = {}) {
  const { file, trouble: why } = readBook(text);
  const kept = !why && !file.end && !over ? look() : null;
  if (kept && !kept.end && kept.head.turn > 1 && kept.seal !== file.seal) return { ok: false, trouble: 'saved', saved: { ...kept.head } };
  // Played through on a board of its own first: a bad file never costs the
  // match that was already saved.
  const bad = why || (file.end ? 'over' : playBook(file).trouble);
  return bad ? { ok: false, trouble: bad } : { ok: saveMatch(text), trouble: null };
}

export function bookTrouble() {
  return trouble;
}

// The cover: a poster split by a seam, wood and your people on the left, metal
// and the rival on the right. One big button plays with what is already picked;
// Continue takes up the match that was left (libro.js), World opens one with no
// rival. Who goes and who is against change the big faces. The rest of the match
// is on its own sheet, and the settings and the machine room are pausa.js.

import { normalizeMapSize } from './mapgen.js';
import { BOOK_KEY, bookTrouble, savedMatch, resumeMatch } from './libro.js';
import { rivalId, rivalOptions, RIVALS } from './rival-labels.js';
import { SETTINGS_KEYS } from './settings.js';
import { cityName, language, t } from './textos.js';
import { ago, PEOPLE } from './voces.js';
import { dress, poster } from './piel.js';
import { gouge } from './iconos.js';
import { turnLimitFor } from './victory.js';
import { aiName, askedModel, setMotion, startGame, startInFlight, state, stillBySystem, store, usesLlmProvider } from './game.js';
import { dropFace, el, enter, face, me, readVictoryToggles, resultText, syncUi, ui, victoryListText } from './ui.js';
import { openPause, openRoom } from './pausa.js';

const by = id => document.getElementById(id);
const dom = {
  art: by('posterArt'),
  human: by('posterHuman'),
  bot: by('posterBot'),
  foot: by('posterFoot'),
  outcome: by('setupOutcome'),
  goOn: by('btnContinue'),
  where: by('continueWhere'),
  world: by('btnWorld'),
  worldName: by('worldName'),
  worldLine: by('worldLine'),
  worldRival: by('worldRival'),
  options: by('btnMoreOptions'),
  sheet: by('setupMore'),
  sheetClose: by('btnMoreClose'),
  ways: by('setupWays'),
  matchRival: by('matchRival'),
  other: by('otherWays'),
  who: by('whoPickFaces'),
  rivalName: by('rivalPickName'),
  rivalLine: by('rivalPickLine'),
  rivals: by('rivalPickFaces'),
  whoLine: by('whoPickLine'),
  playHere: by('btnSetupPlay'),
  move: by('btnMove'),
};

// ---- Who plays, in the lists and in the notebook ------------------------------

let namesSignature = '';

function renderNames() {
  const watching = state.matchMode === 'llm-vs-llm';
  const world = state.mode === 'world' && (state.inMatch || state.matchOver);
  const line = world ? t('status.world')
    : watching ? t('status.watch', { a: aiName({ side: 'human', style: true }), b: aiName({ style: true }) })
      : t('status.against', { name: aiName({ style: true }) });
  if (ui.matchupLine.textContent !== line) ui.matchupLine.textContent = line;
  const signature = JSON.stringify([usesLlmProvider(), askedModel(), state.selectedAI, state.selectedHumanModel, language()]);
  if (signature === namesSignature) return;
  namesSignature = signature;
  const fill = (select, selected) => select.replaceChildren(...rivalOptions().map(({ value, label }) => new Option(label, value, false, value === selected)));
  fill(ui.aiSelect, rivalId(state.selectedAI));
  fill(ui.llmHumanSelect, rivalId(state.selectedHumanModel));
}

// ---- The sheet of the match -----------------------------------------------------

let sheetOpen = false;

function openSheet(open) {
  sheetOpen = open;
  dom.sheet.hidden = !open;
  dom.options.setAttribute('aria-expanded', String(open));
  if (open) {
    // Two machines were picked in there: it opens where it was left.
    dom.other.open = ui.modeSelect.value === 'llm-vs-llm';
    renderCover();
    enter(dom.sheet.firstElementChild);
    dom.sheetClose.focus({ preventScroll: true });
  } else {
    dropFace(dom.matchRival);
    dom.options.focus({ preventScroll: true });
  }
}

// What the buttons of the match look like: how many cuts a rival is good for,
// and how much land comes out of the sea.
const cuts = n => [0, 1, 2].map(i => `<path d="${gouge(11 + i * 14, 27, 19 + i * 14, 1, 8)}" ${i < n ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.6"'}/>`).join('');
const land = (shape, sea) => `<path fill="currentColor" d="${shape}${sea.map(line => gouge(...line)).join('')}"/>`;
const DRAWN = {
  difficultySelect: { easy: cuts(1), normal: cuts(2), hard: cuts(3) },
  mapSizeSelect: {
    small: land('M20,18L23,10L30,7L37,10L40,16L33,20L25,21Z', [[8, 23, 22, 25, 2.6], [36, 25, 52, 23, 2.6]]),
    standard: land('M7,18L11,9L20,4L31,6L40,10L43,17L34,21L20,22L11,21ZM47,8L52,5L56,9L51,12Z', [[4, 26, 24, 27, 2.6], [36, 26, 57, 23, 2.6]]),
    large: land('M1,16L4,7L13,2L24,4L33,1L46,3L56,7L59,14L54,20L42,22L30,20L19,23L7,21ZM27,9L25,14L31,16L37,13L34,9Z', [[3, 27, 26, 27, 2.6], [34, 27, 58, 25, 2.6]]),
  },
};
const drawing = inside => `<svg class="dibujo" xmlns="http://www.w3.org/2000/svg" width="60" height="29" viewBox="0 0 60 29" fill-rule="evenodd" aria-hidden="true" focusable="false">${inside}</svg>`;

// ---- Who goes, and against whom ----------------------------------------------------

function pickFaces(host, ids, { name, line, className, mark }) {
  host.replaceChildren(...ids.map(id => {
    const button = el('button', className);
    button.type = 'button';
    button.dataset[mark] = id;
    const slot = el('span', 'cara');
    slot.setAttribute('aria-hidden', 'true');
    button.append(slot);
    return button;
  }));
  sayFaces(host, { name, line, mark });
}

// The words of the faces, again after a change of language.
function sayFaces(host, { name, line, mark }) {
  for (const button of host.children) {
    const id = button.dataset[mark];
    button.setAttribute('aria-label', `${name(id)}. ${line(id)}`);
    button.title = name(id);
  }
}

const WHO = { name: id => PEOPLE[id], line: id => t(`person.${id}.line`), className: 'quien-btn', mark: 'person' };
const AGAINST = { name: id => RIVALS[id].name, line: id => RIVALS[id].line, className: 'placa rival-btn', mark: 'rival' };

function pickPerson(id) {
  if (!PEOPLE[id] || state.inMatch) return;
  state.person = id;
  store.set(SETTINGS_KEYS.person, id);
  syncUi();
}

// The lists of the match are out of sight: a button writes in its own, and the
// rest of the game (input.js) hears the change as ever.
function choose(select, value) {
  if (state.inMatch || select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

const pickRival = id => choose(ui.aiSelect, id);
const LISTED = { ...AGAINST, mark: 'value' };
const listsOf = () => [...dom.sheet.querySelectorAll('[data-list]')];
const facesOf = () => listsOf().filter(list => list.className === 'caras-fila');

// ---- The buttons -----------------------------------------------------------------------

// A new match takes the place of the saved one and nothing brings that back:
// once it is past its first turn the button asks, and only the next press means
// it. A double click is one press.
const ASK_MS = 6000;
let asked = '';
let askedAt = 0;
let askClock = 0;

function certain(mode) {
  const saved = savedMatch();
  if (saved && saved.turn > 1 && (asked !== mode || performance.now() - askedAt < 400)) {
    if (asked !== mode) askedAt = performance.now();
    asked = mode;
    clearTimeout(askClock);
    askClock = setTimeout(() => { asked = ''; renderCover(); }, ASK_MS);
    renderCover();
    return false;
  }
  clearTimeout(askClock);
  asked = '';
  return true;
}

// A phone starts on the small island, which is right for a match of sixty turns and
// soon runs out for a world without an end: that one is a medium one, unless the
// player picked a size or the address has one.
let sizePicked = new URLSearchParams(location.search).has('size');
let firstSize = ''; // what the page starts with (game.js)
function sizeFor(mode) {
  if (!sizePicked) ui.mapSizeSelect.value = mode === 'world' && firstSize === 'small' ? 'standard' : firstSize;
}

// Where and when the match was left: 'Haven, turn 14, yesterday', or 'World,
// turn 43, 12 done, yesterday'.
function whereLeft(saved) {
  const when = ago(Date.parse(saved.savedAt) || Number(saved.savedAt) || Date.now());
  if (saved.mode === 'world') return t(saved.done ? 'cover.continue.where.world' : 'cover.continue.new.world', { turn: saved.turn, n: saved.done, when });
  return t(saved.city ? 'cover.continue.where' : 'cover.continue.nowhere', { city: cityName(saved.city), n: saved.turn, when });
}

function goOn() {
  if (state.inMatch || startInFlight || dom.goOn.disabled) return;
  // Playing it all again takes a moment on a phone: it is said first.
  dom.goOn.disabled = true;
  dom.where.textContent = t('cover.making');
  requestAnimationFrame(() => setTimeout(() => {
    if (resumeMatch()) return;
    dom.where.textContent = t(bookTrouble() === 'rules' ? 'cover.continue.rules' : 'cover.continue.bad');
  }));
}

export function initCover() {
  const kept = store.get(SETTINGS_KEYS.person);
  state.person = PEOPLE[kept] ? kept : PEOPLE[state.person] ? state.person : 'alba';
  // Before input.js, which starts whatever the page says: the big button is
  // always a match.
  ui.btnStart.addEventListener('click', event => {
    if (certain('match')) {
      state.mode = 'match';
      sizeFor('match');
    } else event.stopImmediatePropagation();
  }, { capture: true });
  dom.goOn.addEventListener('click', goOn);
  dom.world.addEventListener('click', () => {
    if (!certain('world')) return;
    sizeFor('world');
    startGame({ mode: 'world', person: me() });
  });
  firstSize = ui.mapSizeSelect.value;
  ui.mapSizeSelect.addEventListener('change', () => { sizePicked = true; });
  dom.worldRival.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-value]') : null;
    if (!button || state.inMatch) return;
    state.worldRival = button.dataset.value;
    syncUi();
  });
  dom.options.addEventListener('click', () => openSheet(!sheetOpen));
  dom.sheetClose.addEventListener('click', () => openSheet(false));
  // The same as the big one, for whoever comes from choosing the match.
  dom.playHere.addEventListener('click', () => ui.btnStart.click());
  for (const list of facesOf()) pickFaces(list, Object.keys(RIVALS), LISTED);
  for (const list of listsOf()) {
    const drawn = DRAWN[list.dataset.list];
    if (drawn) for (const button of list.children) button.firstElementChild.insertAdjacentHTML('afterbegin', drawing(drawn[button.dataset.value]));
  }
  dom.sheet.addEventListener('click', event => {
    // A tap beside the sheet puts it away, as with the others (pausa.js).
    if (event.target === dom.sheet) return openSheet(false);
    const button = event.target instanceof Element ? event.target.closest('[data-list] [data-value]') : null;
    if (!button) return;
    choose(ui[button.closest('[data-list]').dataset.list], button.dataset.value);
    renderCover();
  });
  by('btnSettings').addEventListener('click', event => openPause(event.currentTarget));
  dom.move.addEventListener('click', () => {
    setMotion('full');
    syncUi();
    ui.btnStart.focus({ preventScroll: true });
  });
  by('btnMachine').addEventListener('click', event => openRoom(event.currentTarget));
  ui.setupCard.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !sheetOpen) return;
    event.stopPropagation();
    openSheet(false);
  });
  pickFaces(dom.who, Object.keys(PEOPLE), WHO);
  pickFaces(dom.rivals, Object.keys(RIVALS), AGAINST);
  for (const button of dom.who.children) dress(button, { kind: 'button', tone: 'face', smooth: true, seed: `who ${button.dataset.person}` });
  for (const [host, mark, pick] of [[dom.who, 'person', pickPerson], [dom.rivals, 'rival', pickRival]]) {
    host.addEventListener('click', event => {
      const button = event.target instanceof Element ? event.target.closest(`[data-${mark}]`) : null;
      if (button) pick(button.dataset[mark]);
    });
  }
}

// ---- The drawing ----------------------------------------------------------------------------

const POSTER = { w: 1366, h: 820, tallW: 390, tallH: 520 };
let coverSignature = '';

/** The poster is drawn again only when the room or somebody on it changes. */
export function drawCover({ again = false } = {}) {
  if (again) coverSignature = '';
  if (ui.setupCard.hidden) return;
  const w = ui.setupCard.clientWidth;
  const h = ui.setupCard.clientHeight;
  if (!w || !h) return;
  const tall = w <= 760 && h > w;
  ui.setupCard.classList.toggle('alto', tall);
  ui.setupCard.classList.toggle('bajo', !tall && h <= 540);
  dress(ui.rivalPick, { kind: 'plate', bleed: tall ? 'left right' : 'right bottom' });
  const foot = tall ? dom.foot.offsetHeight : 0;
  const u = tall ? Math.min(w / POSTER.tallW, (h - foot) / POSTER.tallH) : Math.min(w / POSTER.w, h / POSTER.h);
  const rival = rivalId(state.selectedAI);
  const signature = `${w}x${h}/${foot}/${rival}/${me()}`;
  if (signature === coverSignature) return;
  const same = coverSignature.startsWith(`${w}x${h}/${foot}/`);
  coverSignature = signature;
  let seam = [];
  if (!same) {
    const { style } = ui.setupCard;
    style.setProperty('--u', `${u}px`);
    style.setProperty('--ox', `${tall ? (w - POSTER.tallW * u) / 2 : 0}px`);
    style.setProperty('--foot', `${foot}px`);
    const { svg: art, metal } = poster(w, h, { u, tall, floor: foot });
    dom.art.setAttribute('viewBox', `0 0 ${w} ${h}`);
    dom.art.innerHTML = art.replaceAll('@', 'afiche-');
    seam = metal;
    if (tall) dress(dom.foot, { kind: 'card', tone: 'calm', seed: 'foot', bleed: 'left right bottom', hatch: null, line: 6 });
  }
  // A hat may brush the title, never cover it. The title ends at 207 of the
  // sheet, 212 with BOTS on an upright phone, and the picture has some air
  // over the hat.
  const room = tall ? h - foot + 16 - 212 * u : h - 178 * u;
  face(dom.human, { subject: me(), mood: 'calm', px: Math.round(Math.min((tall ? 392 : 668) * u, room)), live: true });
  face(dom.bot, { subject: rival, mood: 'chosen', px: Math.round(tall ? 330 * u : Math.min(Math.max(618 * u, w / 2 - 65 * u), 720 * u)), live: true });
  if (same) return;
  ui.setupCard.classList.remove('telon');
  // The machine never crosses the seam.
  const at = dom.bot.getBoundingClientRect();
  const own = ui.setupCard.getBoundingClientRect();
  dom.bot.style.clipPath = `polygon(${seam.map(([x, y]) => `${Math.round(x - at.left + own.left)}px ${Math.round(y - at.top + own.top)}px`).join(',')})`;
}

const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function renderPlay(saved) {
  const asks = asked === 'match' && saved;
  const label = startInFlight ? t('cover.making') : t(asks ? 'cover.sure' : state.matchOver ? 'cover.again' : 'cover.play');
  const small = saved && !startInFlight ? t(asks ? 'cover.sure.why' : 'cover.replace', { n: saved.turn }) : '';
  const says = `${label}/${small}`;
  if (ui.btnStart.dataset.says === says) return;
  ui.btnStart.dataset.says = says;
  const words = el('span', 'dos');
  words.append(el('span', 'jugar-tx', label));
  // The space is for whoever hears it instead of seeing two lines.
  if (small) words.append(' ', el('small', '', small));
  ui.btnStart.replaceChildren(words);
  ui.btnStart.classList.toggle('largo', label.length > 6);
  dom.playHere.textContent = '';
  dom.playHere.append(words.cloneNode(true));
}

function renderSheet(saved) {
  const size = normalizeMapSize(ui.mapSizeSelect.value);
  const limit = turnLimitFor(size);
  const ways = victoryListText(readVictoryToggles());
  write(dom.ways, t(ways ? 'more.note' : 'more.note.score', { limit, ways }));
  for (const list of listsOf()) {
    const { value } = ui[list.dataset.list];
    for (const button of list.children) button.setAttribute('aria-pressed', String(button.dataset.value === value));
    // More land, more days.
    if (list.dataset.list === 'mapSizeSelect') for (const button of list.children) write(button.querySelector('small'), t('turns', { n: turnLimitFor(button.dataset.value) }));
    if (list.className !== 'caras-fila') continue;
    const [name, style] = list.nextElementSibling.children;
    write(name, RIVALS[value]?.name || '');
    write(style, list.dataset.list === 'aiSelect' ? RIVALS[rivalId(value)].line : t(`rival.${rivalId(value)}.style`));
  }
  const calm = state.worldRival === 'calm';
  for (const button of dom.worldRival.children) button.setAttribute('aria-pressed', String((button.dataset.value === 'calm') === calm));
  const asks = asked === 'world' && saved;
  write(dom.worldName, t(asks ? 'cover.sure' : 'cover.world'));
  dom.world.classList.toggle('largo', !!asks);
  write(dom.worldLine, asks ? t('cover.sure.why', { n: saved.turn }) : t(calm ? 'cover.world.line.calm' : 'cover.world.line'));
}

let spoken = '';

export function renderCover() {
  const open = !state.inMatch && state.setupOpen;
  if (ui.setupCard.hidden === open) {
    ui.setupCard.hidden = !open;
    if (!open && sheetOpen) {
      sheetOpen = false;
      dropFace(dom.matchRival);
      dom.sheet.hidden = true;
      dom.options.setAttribute('aria-expanded', 'false');
    }
    dom.goOn.disabled = false;
    // The big faces give their place back to the board.
    if (!open) {
      asked = '';
      dropFace(dom.human);
      dropFace(dom.bot);
      coverSignature = '';
    }
  }
  renderNames();
  if (!open) return;
  ui.setupCard.classList.toggle('two-ais', ui.modeSelect.value === 'llm-vs-llm');
  // How the last one ended, or why the saved one cannot be opened (libro.js).
  const trouble = !savedMatch() && store.get(BOOK_KEY) ? bookTrouble() : null;
  const outcome = state.matchOver ? resultText() : trouble ? t(`saved.${trouble}`) : '';
  write(dom.outcome, outcome);
  dom.outcome.hidden = !outcome;
  const saved = savedMatch();
  dom.goOn.hidden = !saved;
  if (saved && !dom.goOn.disabled) {
    write(dom.where, whereLeft(saved));
    dom.goOn.title = saved.mode === 'world' ? t('cover.continue.world') : t('cover.continue.says', { rival: RIVALS[rivalId(saved.rival)].name });
  }
  ui.setupCard.classList.toggle('sigue', !!saved);
  dom.move.hidden = !stillBySystem();
  renderPlay(saved);
  renderSheet(saved);
  const rival = RIVALS[rivalId(state.selectedAI)];
  write(dom.rivalName, rival.name);
  write(dom.rivalLine, rival.line);
  write(dom.whoLine, `${WHO.name(me())}. ${WHO.line(me())}`);
  if (spoken !== language()) {
    spoken = language();
    sayFaces(dom.who, WHO);
    sayFaces(dom.rivals, AGAINST);
    for (const list of facesOf()) sayFaces(list, LISTED);
  }
  for (const button of dom.who.children) button.setAttribute('aria-pressed', String(button.dataset.person === me()));
  for (const button of dom.rivals.children) button.setAttribute('aria-pressed', String(button.dataset.rival === rival.id));
  drawCover();
  // After the cover, which says how much room each one has.
  for (const button of dom.who.children) face(button.querySelector('.cara'), { subject: button.dataset.person, mood: 'calm', px: Math.max(40, button.clientWidth - 6) });
  for (const button of dom.rivals.children) face(button.firstElementChild, { subject: button.dataset.rival, mood: 'calm', px: button.clientWidth || 70 });
  if (sheetOpen) face(dom.matchRival, { subject: rival.id, mood: 'chosen', px: ui.setupCard.classList.contains('alto') ? 104 : ui.setupCard.classList.contains('bajo') ? 132 : 210, live: true });
  if (sheetOpen) for (const button of facesOf().flatMap(list => [...list.children])) face(button.firstElementChild, { subject: button.dataset.value, mood: 'calm', px: button.clientWidth || 54 });
}

// The pause, the settings and the machine room. The pause is one sheet over the
// board: the way back, the way out and the settings, which are the same ones the
// cover opens. The machine room is on metal and has what nobody needs to play:
// the match as a file and its fingerprint, the seed of the island, who thinks
// for the rival, the snapshots, the wallet.

import { bookTrouble, exportMatch, importMatch, resumeMatch, savedMatch } from './libro.js';
import { SETTINGS_KEYS } from './settings.js';
import { language, onLanguage, setLanguage, t } from './textos.js';
import { RULES_VERSION } from './proof.js';
import { audioSettings, motion, resetArena, roundInFlight, setAudioSettings, state, store, urlOptions, usesLlmProvider } from './game.js';
import { activeRenderer, switchRenderer } from './render.js';
import { compactHud, dropFace, enter, face, me, openSetup, syncUi, ui } from './ui.js';
import { PEOPLE } from './voces.js';
import { canGiveOrders, draftNow, setDrawerOpen } from './input.js';
import { wordsOpen } from './renglon.js';
import { placeOpen } from './hallazgo.js';

const by = id => document.getElementById(id);
const dom = {
  pause: by('pauseSheet'),
  title: by('pauseTitle'),
  match: by('pauseMatch'),
  back: by('btnPauseBack'),
  leave: by('btnLeave'),
  touch: by('touchVolume'),
  touchValue: by('touchVolumeValue'),
  room: by('roomSheet'),
  exportMatch: by('btnMatchExport'),
  importMatch: by('btnMatchImport'),
  file: by('matchFile'),
  says: by('roomSays'),
  print: by('roomPrint'),
  rules: by('roomRules'),
  proofs: by('proofCount'),
  wallet: by('walletHint'),
  fields: by('aiModelFields'),
  work: by('workSheet'),
  workFace: by('workFace'),
  workName: by('workName'),
  workSays: by('workSays'),
};

// ---- Two sheets, one at a time ----------------------------------------------------

let open = null; // the sheet that is up
let from = null; // what opened it: the keyboard goes back there

// What lies under a sheet cannot be reached while it is up.
const under = () => [ui.hud, ui.setupCard, ui.panelDrawer, ui.resultBanner];

function show(sheet, opener) {
  if (open && open !== sheet) open.hidden = true;
  if (!open) from = opener || document.activeElement;
  open = sheet;
  sheet.hidden = false;
  for (const node of under()) node.inert = true;
  document.body.dataset.sheet = sheet === dom.room ? 'room' : 'pause';
  syncUi();
  enter(sheet.firstElementChild);
  sheet.querySelector('.sheet-body').scrollTop = 0;
  const first = sheet === dom.room ? by('btnRoomClose') : state.inMatch ? dom.back : by('btnPauseClose');
  first.focus({ preventScroll: true });
}

/** The pause of a match, or the settings when there is none. */
export function openPause(opener = null) {
  setDrawerOpen(false);
  dom.says.textContent = '';
  show(dom.pause, opener);
}

export function openRoom(opener = null) {
  setDrawerOpen(false);
  dom.says.textContent = '';
  waiting = null;
  show(dom.room, opener);
}

export function closeSheets() {
  if (!open) return;
  open.hidden = true;
  open = null;
  for (const node of under()) node.inert = false;
  delete document.body.dataset.sheet;
  syncUi();
  if (from?.isConnected && from.checkVisibility?.()) from.focus({ preventScroll: true });
  else document.activeElement?.blur?.();
  from = null;
}

// ---- The match, from here ------------------------------------------------------------

// The book has every order already (libro.js): leaving is only going away.
function leaveMatch() {
  if (!state.inMatch || roundInFlight || !savedMatch()) return;
  closeSheets();
  resetArena({ quiet: true });
  openSetup();
}

// ---- Choices with two or three buttons ---------------------------------------------------

const CHOICES = {
  motion: {
    now: () => motion,
    pick(value) {
      ui.motionSelect.value = value;
      ui.motionSelect.dispatchEvent(new Event('change', { bubbles: true }));
    },
  },
  quality: {
    now: () => urlOptions.quality || 'auto',
    pick(value) {
      urlOptions.quality = value === 'auto' ? null : value;
      if (value === 'auto') store.remove(SETTINGS_KEYS.quality);
      else store.set(SETTINGS_KEYS.quality, value);
      // The board in relief reads it as it is made: it is made again.
      if (activeRenderer?.kind === '3d') switchRenderer('2d').then(() => switchRenderer('3d')).then(() => syncUi());
    },
  },
  language: { now: () => language(), pick: value => setLanguage(value) },
};

function renderChoices() {
  for (const group of dom.pause.querySelectorAll('[data-set]')) {
    const now = CHOICES[group.dataset.set].now();
    for (const button of group.querySelectorAll('[data-value]')) button.setAttribute('aria-pressed', String(button.dataset.value === now));
  }
}

// ---- The match as a file --------------------------------------------------------------------

function fileOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function saveFile() {
  const text = exportMatch();
  if (!text) {
    dom.says.textContent = t('room.export.none');
    return;
  }
  const { start, head } = fileOf(text) || {};
  const name = `human-vs-bots-${start?.seed ?? state.seed}-${head?.turn ?? state.turn}.json`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  dom.says.textContent = t('room.export.done', { file: name });
}

// Going over a long match takes a slow phone some seconds, and the page can do
// nothing else meanwhile: somebody says so. The face is drawn before the work
// begins, and it moves with a transform, which goes on by itself.
const FACE_IN = 420; // ms for the face to be there
async function whileSomebodyWorks(line, job) {
  const who = me() === 'ines' ? 'bruno' : 'ines';
  dom.workName.textContent = PEOPLE[who];
  dom.workSays.textContent = line;
  dom.work.hidden = false;
  if (open) open.inert = true;
  face(dom.workFace, { subject: who, mood: 'talk', px: compactHud() ? 120 : 150 });
  await new Promise(resolve => setTimeout(resolve, FACE_IN));
  try {
    return job();
  } finally {
    dom.work.hidden = true;
    dropFace(dom.workFace);
    if (open) open.inert = false;
  }
}

// A file that would take the place of the saved match waits here: the player is
// asked, and Import pressed again means it (libro.js importMatch).
let waiting = null;

async function openFile(file) {
  if (!file || state.inMatch) return;
  await openText(await file.text().catch(() => ''));
}

async function openText(text, { over = false } = {}) {
  let read = over ? null : importMatch(text);
  waiting = read?.trouble === 'saved' ? text : null;
  if (waiting) {
    dom.says.textContent = t('room.import.saved', { n: read.saved.turn });
    syncUi();
    return;
  }
  const going = await whileSomebodyWorks(t('room.import.work'), () => {
    read = importMatch(text, { over: true });
    return read.ok && resumeMatch();
  });
  if (going) {
    dom.says.textContent = t('room.import.done');
    closeSheets();
    syncUi();
    return;
  }
  dom.says.textContent = t(`room.import.${read.trouble || bookTrouble() || 'broken'}`);
  syncUi();
}

// The first letters of the seal, in fours: enough to compare two at a glance.
const PRINT_LETTERS = 16;
const inFours = seal => seal.slice(0, PRINT_LETTERS).match(/.{1,4}/g).join(' ');

// ---- What the sheets show ------------------------------------------------------------------------

const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

export function renderPause() {
  if (!open) return;
  const playing = state.inMatch;
  if (open === dom.pause) {
    const over = !playing && !state.setupOpen;
    write(dom.title, t(playing ? 'pause.name' : 'set.name'));
    dom.match.hidden = !playing && !over;
    dom.back.hidden = !playing;
    ui.btnEnd.hidden = !playing;
    ui.btnOpenSetup.hidden = playing;
    dom.leave.hidden = !playing;
    dom.leave.disabled = roundInFlight || !savedMatch();
    const touch = Math.round((audioSettings.touch ?? 0) * 100);
    if (Number(dom.touch.value) !== touch) dom.touch.value = String(touch);
    write(dom.touchValue, `${touch}%`);
    renderChoices();
    return;
  }
  const text = exportMatch();
  const seal = fileOf(text)?.seal || '';
  write(dom.print, seal ? inFours(seal) : t('room.print.none'));
  dom.print.toggleAttribute('data-none', !seal);
  dom.print.title = seal;
  dom.exportMatch.disabled = !text;
  dom.importMatch.disabled = playing;
  write(dom.rules, t('room.rules', { v: RULES_VERSION }));
  write(dom.proofs, t('room.proofs.n', { n: state.proofs.length }));
  ui.btnExportProofs.disabled = !state.proofs.length;
  write(dom.wallet, t(state.connected ? 'room.wallet.on' : 'room.wallet.off'));
  ui.btnConnect.hidden = state.connected;
  dom.fields.hidden = !usesLlmProvider();
  dom.room.classList.toggle('two-ais', state.matchMode === 'llm-vs-llm');
  write(ui.aiConnectionState, playing ? t('room.ai.locked') : usesLlmProvider() ? state.aiOpponent.connectionState : t('room.ai.ready'));
}

export function initPause() {
  // The words of the sound buttons are written with the settings (game.js).
  onLanguage(() => setAudioSettings(audioSettings));
  // What was picked another day, unless the address says otherwise.
  urlOptions.quality ||= ['low', 'high'].find(value => value === store.get(SETTINGS_KEYS.quality)) || null;
  by('btnPause').addEventListener('click', event => openPause(event.currentTarget));
  ui.btnMenu.addEventListener('click', event => openPause(event.currentTarget));
  by('btnPauseClose').addEventListener('click', closeSheets);
  by('btnRoomClose').addEventListener('click', closeSheets);
  by('btnPauseMachine').addEventListener('click', () => openRoom());
  dom.back.addEventListener('click', closeSheets);
  dom.leave.addEventListener('click', leaveMatch);
  ui.btnOpenSetup.addEventListener('click', closeSheets);
  // It ended, or another island was made: there is something to see.
  ui.btnEnd.addEventListener('click', () => { if (!state.inMatch) closeSheets(); });
  dom.touch.addEventListener('input', () => {
    setAudioSettings({ ...audioSettings, touch: Number(dom.touch.value) / 100 });
    renderPause();
  });
  dom.exportMatch.addEventListener('click', saveFile);
  dom.importMatch.addEventListener('click', () => {
    if (waiting) openText(waiting, { over: true });
    else dom.file.click();
  });
  dom.file.addEventListener('change', () => {
    openFile(dom.file.files[0]);
    dom.file.value = '';
  });
  dom.pause.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-set] [data-value]') : null;
    if (!button) return;
    CHOICES[button.closest('[data-set]').dataset.set].pick(button.dataset.value);
    renderPause();
  });
  for (const sheet of [dom.pause, dom.room]) {
    // A tap beside the sheet puts it away.
    sheet.addEventListener('click', event => { if (event.target === sheet) closeSheets(); });
  }
  // Escape puts down what is held (input.js); with nothing in hand, it pauses.
  // While a sheet is up the board hears no keys: Enter would end the turn.
  document.addEventListener('keydown', event => {
    if (open) {
      if (event.key === 'Escape') closeSheets();
      if (event.key === 'Escape' || !open?.contains(event.target)) event.stopPropagation();
      return;
    }
    // Whoever watches two AIs gives no orders, and can pause between rounds.
    const free = canGiveOrders() || (state.inMatch && state.matchMode === 'llm-vs-llm' && !roundInFlight);
    if (event.key !== 'Escape' || event.repeat || !free) return;
    if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
    const busy = state.selectedUnitId != null || state.cityCardId != null || state.goTo || state.captureMode || !!draftNow() || !!wordsOpen() || !!placeOpen() || ui.panelDrawer.classList.contains('open');
    if (busy) return;
    event.stopPropagation();
    openPause();
  }, { capture: true });
}

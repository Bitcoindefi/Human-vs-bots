/**
 * The card of a place somebody left on the island (lugares.js): its face, what one
 * finds there, the two ways of dealing with it with what each one costs and gives,
 * and then what came of it. It is the same card whoever looks: with somebody of
 * yours beside the place the ways can be taken; with nobody there, it says who could
 * go; once it is done, it tells what was done.
 *
 *   openPlace(place, unit)   unit: the one who is there, or null just to look
 *   placeOpen()              the place the card is about, or null
 *   placeBeside(unit)        a place still to be seen to by this unit, or null
 */

import { atPlace, isOpen, optionCost, optionGives, optionName, placeLine, placeName, placeOptions, visitLine, whyNot } from './lugares.js';
import { capital, t } from './textos.js';
import { getNeighbors, getSelectedHuman, getUnitById, knownPlaceAt, playAction, routeTo, sendUnit, state, whoIs } from './game.js';
import { canGiveOrders, idleHumanUnits, selectUnit } from './input.js';
import { compactHud, dropFace, el, enter, face, makeRoom, syncUi, ui } from './ui.js';
import { dress } from './piel.js';

let shown = null; // { id, unitId, told: null | { line, gives } }
let signature = '';

const subjectOf = place => `place-${place.kind}-${place.tale}`;
// How it looks: untouched, with life in it, or spent (parajes.js).
const moodOf = place => (isOpen(place) ? 'calm' : place.lit ? 'lit' : 'done');

/** The place the card is about, as the player knows it, or null. */
export function placeOpen() {
  if (!shown) return null;
  const place = (state.places || []).find(one => one.id === shown.id);
  return place && knownPlaceAt(place.q, place.r);
}

/** The place this unit could see to from where it stands: its own hex first. */
export function placeBeside(unit) {
  if (!unit?.alive) return null;
  for (const { q, r } of [unit, ...getNeighbors(unit.q, unit.r)]) {
    const place = knownPlaceAt(q, r);
    if (isOpen(place) && atPlace(unit, place)) return place;
  }
  return null;
}

export function openPlace(place, unit = null, { focus = false } = {}) {
  if (!place) return;
  shown = { id: place.id, unitId: unit?.id ?? null, told: null };
  signature = '';
  state.cityCardId = null;
  state.goTo = false;
  state.captureMode = false;
  syncUi();
  makeRoom('place');
  if (focus) (ui.placeWays.querySelector('button:not([aria-disabled])') || ui.btnPlaceClose).focus({ preventScroll: true });
}

export function closePlace() {
  if (!shown) return false;
  shown = null;
  syncUi();
  return true;
}

// What a way leaves, thing by thing, each one a line of its own.
const sentences = text => text.split('. ').filter(Boolean).map((one, i) => (i ? capital(one) : one)).join('. ');

// Who could go when nobody is there: the one who gets there soonest.
function whoCouldGo(place) {
  let pick = null;
  for (const unit of idleHumanUnits()) {
    const route = routeTo(unit, place);
    if (route?.turns && (!pick || route.turns < pick.turns)) pick = { unit, turns: route.turns };
  }
  return pick;
}

/** Takes one of the two ways. */
export function takeWay(choice) {
  const place = placeOpen();
  const unit = place && getUnitById(shown.unitId);
  if (!unit || !canGiveOrders() || unit.acted) return false;
  const option = placeOptions(state, unit, place).find(one => one.choice === choice);
  if (!option?.ok) return false;
  const gives = capital(sentences(optionGives(option)));
  const out = playAction({ type: 'visit', unitId: unit.id, placeId: place.id, choice });
  if (!out.ok) return false;
  const event = out.events.find(ev => ev.type === 'visited');
  // The card stays to tell what came of it.
  shown.told = { line: event ? visitLine(event) : '', gives, stays: option.cost.turns || 0 };
  signature = '';
  syncUi();
  ui.placeWays.querySelector('button')?.focus({ preventScroll: true });
  if (document.activeElement && !document.activeElement.matches(':focus-visible')) document.activeElement.blur();
  return true;
}

/** The first or the second way, for the keys 1 and 2. */
export function takeWayAt(index) {
  const place = placeOpen();
  if (!place || shown.told) return false;
  const button = ui.placeWays.querySelectorAll('[data-way]')[index];
  return !!button && button.getAttribute('aria-disabled') !== 'true' && takeWay(button.dataset.way);
}

function wayNode(place, option, i, can) {
  const button = el('button', 'trato');
  button.type = 'button';
  button.dataset.way = option.choice;
  const open = can && option.ok;
  if (!open) button.setAttribute('aria-disabled', 'true');
  const why = option.ok ? '' : whyNot(option);
  const deal = el('small', 'trato-tx');
  deal.append(
    el('span', 'trato-cuesta', `${why ? t('find.not', { why }) : t('find.costs', { what: optionCost(option) })}. `),
    el('span', 'trato-deja', `${t('find.gives', { what: sentences(optionGives(option)) })}.`),
  );
  button.append(el('span', 'trato-que', optionName(place, option)), deal);
  if (can) button.title = t('order.key', { key: String(i + 1) });
  dress(button, { kind: 'button', smooth: true, seed: `${place.kind} ${place.tale} ${option.choice}` });
  return button;
}

function plainButton(id, label, tone = 'plain') {
  const button = el('button', 'trato-fin');
  button.type = 'button';
  button.dataset.do = id;
  button.append(el('span', '', label));
  dress(button, { kind: 'button', tone, seed: `find ${id}` });
  return button;
}

export function renderPlaceCard() {
  const place = placeOpen();
  if (!place || (!state.inMatch && !state.matchOver)) {
    shown = null;
    if (!ui.placeCard.hidden) dropFace(ui.placeFace);
    ui.placeCard.hidden = true;
    signature = '';
    return;
  }
  const unit = shown.unitId == null ? null : getUnitById(shown.unitId);
  const there = !!unit?.alive && atPlace(unit, place);
  if (unit && !there && !shown.told) shown.unitId = null;
  const can = there && canGiveOrders() && !unit.acted && !shown.told;
  const ways = isOpen(place) ? placeOptions(state, there ? unit : null, place) : [];
  const goer = isOpen(place) && !there && canGiveOrders() ? whoCouldGo(place) : null;
  const phone = compactHud();
  const next = JSON.stringify([place, shown, can, ways, goer && [goer.unit.id, goer.turns], phone, t('find.more')]);
  const opened = ui.placeCard.hidden;
  if (opened) ui.placeCard.style.visibility = 'hidden';
  ui.placeCard.hidden = false;
  if (next === signature) return;
  signature = next;
  if (opened) enter(ui.placeSheet);
  const told = shown.told || (isOpen(place) ? null : { line: visitLine(place), gives: '' });
  ui.placeSheet.dataset.tone = shown.told ? 'chosen' : 'calm';
  face(ui.placeFace, { subject: subjectOf(place), mood: moodOf(place), px: phone ? 104 : 172, live: true });
  ui.placeTitle.textContent = placeName(place);
  ui.placeSays.textContent = told ? told.line : placeLine(place);
  ui.placeSheet.classList.toggle('contado', !!told);
  const nodes = [];
  if (shown.told) nodes.push(plainButton('close', t('find.more'), 'main'));
  else if (!told) {
    nodes.push(...ways.map((option, i) => wayNode(place, option, i, can)));
    if (goer) nodes.push(plainButton('send', t('find.send', { who: whoIs(goer.unit, { hit: true }), turns: t('turns', { n: goer.turns }) }), 'main'));
  }
  for (const node of nodes) if (node.dataset.do === 'send') node.dataset.unit = String(goer.unit.id);
  ui.placeWays.replaceChildren(...nodes);
  const hint = shown.told?.gives || (told || can ? '' : there ? t('find.tomorrow', { who: whoIs(unit) }) : goer ? '' : t('find.nobody'));
  ui.placeHint.textContent = hint && `${hint.replace(/\.$/, '')}.`;
  ui.placeHint.hidden = !hint;
}

export function initPlaceCard() {
  ui.btnPlaceClose.addEventListener('click', closePlace);
  ui.placeWays.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    if (button.dataset.way) takeWay(button.dataset.way);
    else if (button.dataset.do === 'close') closePlace();
    else if (button.dataset.do === 'send') {
      const unit = getUnitById(Number(button.dataset.unit));
      const place = placeOpen();
      closePlace();
      if (!unit?.alive || !place || !canGiveOrders()) return;
      if (getSelectedHuman()?.id !== unit.id) selectUnit(unit);
      sendUnit(unit, { q: place.q, r: place.r });
      syncUi();
    }
  });
  ui.placeCard.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closePlace();
    } else if (event.key === '1' || event.key === '2') takeWayAt(Number(event.key) - 1);
  });
}

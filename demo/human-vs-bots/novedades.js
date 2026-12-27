/**
 * What the island does by itself, told to the player: the places somebody comes
 * upon (lugares.js), the favours the people one met ask for (encargos.js) and the
 * herds (fauna.js). game.js hears the match and hands over what is about these.
 *
 *   noteSightings()     after the fog moved: what is seen for the first time
 *   knowSightings()     a match taken up again: what was seen before is no news
 *   forgetSightings()   another match
 *   tellPlace(ev), tellFavour(ev), tellHerd(ev)   one piece of news
 */

import { emitGameEvent, fogViewer, getUnitById, inSight, log, nearText, ours, pushFx, state, whoIs } from './game.js';
import { placeName, placesSeen, rumourLine } from './lugares.js';
import { aimText } from './metas.js';
import { herdSubject, placeSubject } from './retratos.js';
import { capital, cityName, inLine, inRow, t } from './textos.js';
import { noteBriefing } from './ui.js';

// The first sight of a place, by its name: it is worth going to.
const placesSighted = new Set();
function notePlaces() {
  if (!state.inMatch) return;
  const viewer = fogViewer() || 'human';
  for (const place of placesSeen(state, viewer)) {
    if (placesSighted.has(place.id)) continue;
    placesSighted.add(place.id);
    const at = { q: place.q, r: place.r };
    if (place.state === 'done') {
      log(t('news.place.gone', { what: inLine(placeName(place)) }), '', { toast: false, kind: 'place', side: null, at });
      continue;
    }
    log(t('news.place.seen', { what: inLine(placeName(place)), near: nearText(place.q, place.r) }), 'ok', { kind: 'place', side: null, at, who: placeSubject(place) });
    emitGameEvent('place.sighted', { kind: place.kind, ...at });
  }
}

// A hermit who has met us moves in somewhere else: she sends word.
export function tellPlace(ev) {
  const place = state.places.find(other => other.id === ev.placeId);
  if (ev.why !== 'back' || !place || !inSight(ev.q, ev.r)) return;
  placesSighted.add(place.id);
  log(rumourLine(ev), 'ok', { kind: 'place', side: null, at: { q: ev.q, r: ev.r } });
}

// The first herd of each kind, with what one can do about it, and what the
// player's own people did beside one (fauna.js). What the others do is theirs.
const herdsSighted = new Set();
const deedsTold = new Set();
const herdName = kind => t(`herd.${kind}`);
function noteHerds() {
  if (!state.inMatch) return;
  for (const herd of state.herds || []) {
    if (herdsSighted.has(herd.kind) || !inSight(herd.q, herd.r)) continue;
    herdsSighted.add(herd.kind);
    log(t('news.herd.seen', { what: capital(herdName(herd.kind)), near: nearText(herd.q, herd.r) }), 'ok', { kind: 'place', side: null, at: { q: herd.q, r: herd.r }, who: herdSubject(herd) });
  }
}

export function tellHerd(ev) {
  const lost = ev.type === 'herd_hunted' && ev.from === 'human' && ev.side !== 'human';
  const deed = ev.type.slice('herd_'.length);
  if (!ours('human') || (!lost && (ev.side !== 'human' || !['hunted', 'tended', 'tamed'].includes(deed)))) return;
  const unit = getUnitById(ev.unitId);
  const vars = { what: herdName(ev.kind), who: unit ? whoIs(unit, { hit: deed === 'tended' }) : '', city: cityName(ev.cityName), food: ev.food, left: ev.left, care: ev.care, need: ev.need };
  // Once it is known how it goes, it is only for the notebook; what stays or is
  // lost is always worth saying.
  const loud = lost || deed === 'tamed' || !deedsTold.has(deed);
  deedsTold.add(deed);
  log(t(`news.herd.${lost ? 'lost' : deed}`, vars), lost ? 'warn' : 'ok', { toast: loud, kind: 'city', side: 'human', at: { q: ev.q, r: ev.r }, ...(deed === 'tamed' || lost ? { who: herdSubject({ kind: ev.kind, tame: lost ? null : 'human' }) } : {}) });
}

// Somebody asks for a favour, or got it, or a place turned up (metas.js): one of
// the player's people says it, like an idea.
export function tellFavour(ev) {
  const done = ev.type === 'favour_done';
  // Who carries it is worth knowing: nobody else can deliver it.
  const carrier = ev.type === 'favour' && ev.step > 0 ? getUnitById(ev.unitId) : null;
  const said = aimText(ev, done ? 'done' : 'ask');
  const text = carrier ? inRow(said, ' ', t('favour.carrier', { who: whoIs(carrier, { hit: true }) })) : said;
  const at = ev.q == null ? null : { q: ev.q, r: ev.r };
  if (ev.type === 'place') placesSighted.add(ev.placeId);
  if (ev.type === 'favour_gone') {
    log(text, '', { toast: false, kind: 'turn', side: 'human', who: ev.who });
    return;
  }
  noteBriefing({ kind: done ? 'goal' : 'idea', text, who: ev.who, ...at });
  log(text, done ? 'ok' : '', { toast: true, always: true, kind: done ? 'place' : 'turn', side: 'human', who: ev.who, at, ...(done ? {} : { brief: aimText(ev, 'brief') }) });
  if (!done) return;
  if (at && inSight(at.q, at.r)) pushFx({ type: 'pulse', ...at, tone: 'gold', size: 1.5 });
  emitGameEvent('favour.done', { side: 'human' });
}

export function noteSightings() {
  notePlaces();
  noteHerds();
}

export function knowSightings() {
  if (state.turn > 1) for (const herd of state.herds || []) herdsSighted.add(herd.kind);
  for (const place of placesSeen(state, fogViewer() || 'human')) placesSighted.add(place.id);
}

export function forgetSightings() {
  for (const seen of [placesSighted, herdsSighted, deedsTold]) seen.clear();
}

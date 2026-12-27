// The turn briefing (M9): at the start of the player's turn, at most three
// things that happened since the last one, most urgent first. Pure: game.js
// records plain events while the round runs and renders what comes back.
//
// Event shapes (q, r: the hex a click centres on):
//   { kind: 'captured', city, by, q, r }          a city of yours taken or razed
//   { kind: 'besieged', city, left, max, q, r }   a blow against a city of yours
//   { kind: 'lost', what, near, q, r }            a unit of yours destroyed
//   { kind: 'halted', text, id, q, r }            a trip that stopped on the way
//   { kind: 'plundered', city, loss, q, r }       raiders raided a city
//   { kind: 'sighted', what, near, q, r }         a rival or raider came into view
//   { kind: 'tech', name, opens: [], era }        research completed
//   { kind: 'arrived', text, id, q, r }           a trip that got there
//   { kind: 'goal', text, who, q, r }             something you got done (a world)
//   { kind: 'idea', text, who, q, r }             somebody proposes the next one
//   { kind: 'grew', city, pop, q, r }             a city grew
//   { kind: 'built', city, item, q, r }           a city finished a build
//   { kind: 'intro', text, focus, q, r, id }      turn 1 pointers
// Items: { kind, text, focus: 'hex'|'research'|'city'|'unit'|'goals'|null,
//          q, r, id, count, who? }. who: the one of your people who says it.
// city and item come as the match keeps them ('Haven', 'granary') and are named
// here in the words of the player (textos.js); what, by, near, name and text
// come said already.

import { cityName, inRow, listText, t, thing } from './textos.js';

export const BRIEFING_MAX = 3;

export const BRIEFING_PRIORITY = Object.freeze({
  intro: 0,
  captured: 1,
  besieged: 2,
  lost: 3,
  goal: 4,
  plundered: 5,
  halted: 6,
  sighted: 7,
  idea: 8,
  tech: 9,
  arrived: 10,
  grew: 11,
  built: 12,
});

function near(city) {
  return city ? t('near', { city }) : '';
}

function itemFor(kind, list) {
  const [first] = list;
  const named = e => cityName(e.city);
  const all = events => listText(events.map(named));
  const hex = { q: first.q ?? null, r: first.r ?? null };
  const focus = hex.q == null ? null : 'hex';
  const count = list.length;
  switch (kind) {
    case 'captured':
      return { kind, text: count === 1 ? t(first.razed ? 'brief.razed' : 'brief.captured', { city: named(first), who: first.by }) : t('brief.captured.many', { cities: all(list) }), focus, ...hex, count };
    case 'besieged': {
      // One line per city: the last blow says how long it still holds.
      const byCity = [...new Map(list.map(e => [e.city, e])).values()];
      const last = byCity.at(-1);
      return {
        kind,
        text: byCity.length === 1 ? t('brief.besieged', { ...last, city: named(last) }) : t('brief.besieged.many', { cities: all(byCity) }),
        focus,
        ...hex,
        count: byCity.length,
      };
    }
    case 'halted':
    case 'arrived':
      // Straight to the unit: it waits for an order.
      return { kind, text: count === 1 ? first.text : t(`brief.trips.${kind}`, { n: count, text: first.text }), focus: first.id != null ? 'unit' : focus, id: first.id ?? null, ...hex, count };
    case 'goal':
    case 'idea':
      return { kind, text: count === 1 ? first.text : inRow(...list.flatMap((e, i) => (i ? [' ', e.text] : [e.text]))), focus, ...hex, count, who: first.who ?? null };
    case 'lost':
      return { kind, text: count === 1 ? t('brief.lost', { who: first.what, near: near(first.near) }) : t('brief.lost.many', { n: count, near: near(first.near) }), focus, ...hex, count };
    case 'plundered':
      return {
        kind,
        text: count === 1 && first.loss ? t('brief.plundered', { city: named(first), loss: first.loss }) : t('brief.plundered.none', { city: all(list) }),
        focus,
        ...hex,
        count,
      };
    case 'sighted':
      return { kind, text: t(count === 1 ? 'brief.sighted' : 'brief.sighted.many', { n: count, who: first.what, near: near(first.near) }), focus, ...hex, count };
    case 'tech': {
      const last = list.at(-1);
      const era = list.find(e => e.era)?.era;
      const opens = (last.opens || []).slice(0, 2);
      const what = listText(list.map(e => e.name));
      const head = era ? t('brief.tech.era', { era, what }) : t('brief.tech', { what });
      return { kind, text: opens.length ? inRow(head, t('brief.tech.opens', { what: listText(opens) })) : head, focus: 'research', q: null, r: null, count };
    }
    case 'grew':
      return {
        kind,
        text: count === 1 ? t('brief.grew', { city: named(first), n: first.pop }) : t('brief.grew.many', { cities: all(list) }),
        focus,
        ...hex,
        count,
      };
    case 'built':
      return {
        kind,
        text: listText(list.map(e => t('brief.built', { city: named(e), what: thing(e.item, { a: true }) }))),
        focus,
        ...hex,
        count,
      };
    default:
      return null;
  }
}

// Groups the round's events by kind (one item per kind, the first event's
// hex as its focus), then keeps the `max` most urgent kinds. Intro events
// stay one item each.
export function buildBriefing(events = [], { max = BRIEFING_MAX } = {}) {
  const intro = [];
  const groups = new Map();
  // A city that fell this round is under siege no more.
  const fell = new Set(events.filter(ev => ev?.kind === 'captured').map(ev => ev.city));
  for (const ev of events) {
    if (!ev || !(ev.kind in BRIEFING_PRIORITY)) continue;
    if (ev.kind === 'besieged' && fell.has(ev.city)) continue;
    if (ev.kind === 'intro') {
      intro.push({ kind: 'intro', text: ev.text, focus: ev.focus || null, q: ev.q ?? null, r: ev.r ?? null, id: ev.id ?? null, count: 1 });
      continue;
    }
    if (!groups.has(ev.kind)) groups.set(ev.kind, []);
    groups.get(ev.kind).push(ev);
  }
  const kinds = [...groups.keys()].sort((a, b) => BRIEFING_PRIORITY[a] - BRIEFING_PRIORITY[b]);
  const items = [...intro];
  for (const kind of kinds) {
    const item = itemFor(kind, groups.get(kind));
    if (item) items.push(item);
  }
  return items.slice(0, Math.max(0, max));
}

// Foes in view now that were not in view before: `before` and `now` are
// lists of { key, ... } (key: a stable id such as 'unit:12' or 'city:3').
// Keeps the order of `now` (the caller sorts it nearest first).
export function newlySighted(before, now) {
  const seen = new Set((before || []).map(item => item.key));
  return (now || []).filter(item => !seen.has(item.key));
}

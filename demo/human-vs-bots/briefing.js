// The turn briefing (M9): at the start of the player's turn, at most three
// things that happened since the last one, most urgent first. Pure: game.js
// records plain events while the round runs and renders what comes back.
//
// Event shapes (q, r: the hex a click centres on):
//   { kind: 'lost', what, near, q, r }            a unit of yours destroyed
//   { kind: 'captured', city, by, q, r }          a city of yours taken or razed
//   { kind: 'plundered', city, loss, q, r }       raiders raided a city
//   { kind: 'sighted', what, near, q, r }         a rival or raider came into view
//   { kind: 'tech', name, opens: [], era }        research completed
//   { kind: 'grew', city, pop, q, r }             a city grew
//   { kind: 'built', city, item, q, r }           a city finished a build
//   { kind: 'intro', text, focus, q, r, id }      turn 1 pointers
// Items: { kind, text, focus: 'hex'|'research'|'city'|'unit'|'goals'|null,
//          q, r, id, count }.

export const BRIEFING_MAX = 3;

export const BRIEFING_PRIORITY = Object.freeze({
  intro: 0,
  captured: 1,
  lost: 2,
  plundered: 3,
  sighted: 4,
  tech: 5,
  grew: 6,
  built: 7,
});

function joinNames(names) {
  const unique = [...new Set(names)];
  if (unique.length <= 1) return unique[0] || '';
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')} and ${unique.at(-1)}`;
}

function near(text) {
  return text ? ` near ${text}` : '';
}

function itemFor(kind, list) {
  const first = list[0];
  const hex = { q: first.q ?? null, r: first.r ?? null };
  const focus = hex.q == null ? null : 'hex';
  const count = list.length;
  switch (kind) {
    case 'captured':
      return { kind, text: count === 1 ? `${first.city} fell to ${first.by}` : `${joinNames(list.map(e => e.city))} fell`, focus, ...hex, count };
    case 'lost':
      return { kind, text: count === 1 ? `${first.what} lost${near(first.near)}` : `${count} units lost, the last${near(first.near)}`, focus, ...hex, count };
    case 'plundered':
      return { kind, text: count === 1 ? `Raiders raided ${first.city}${first.loss ? `: ${first.loss}` : ''}` : `Raiders raided ${joinNames(list.map(e => e.city))}`, focus, ...hex, count };
    case 'sighted':
      return { kind, text: count === 1 ? `${first.what} sighted${near(first.near)}` : `${count} foes sighted, nearest: ${first.what}${near(first.near)}`, focus, ...hex, count };
    case 'tech': {
      const last = list.at(-1);
      const era = list.find(e => e.era)?.era;
      const opens = (last.opens || []).slice(0, 2);
      const names = joinNames(list.map(e => e.name));
      const head = era ? `${era} era: ${names} researched` : `${names} researched`;
      return { kind, text: opens.length ? `${head}, opens ${joinNames(opens)}` : head, focus: 'research', q: null, r: null, count };
    }
    case 'grew':
      return {
        kind,
        text: count === 1 ? `${first.city} grew to pop ${first.pop}` : `${joinNames(list.map(e => e.city))} grew`,
        focus,
        ...hex,
        count,
      };
    case 'built':
      return {
        kind,
        text: count === 1 ? `${first.city} built ${first.item}` : `${joinNames(list.map(e => `${e.city} built ${e.item}`))}`,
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
  for (const ev of events) {
    if (!ev || !(ev.kind in BRIEFING_PRIORITY)) continue;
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

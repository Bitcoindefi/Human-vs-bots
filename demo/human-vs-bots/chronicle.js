// The match chronicle behind the Event log: every line the game logs, with
// its turn, kind and side, grouped by turn (newest first) and filtered by the
// chips All, Combat, Cities, Research and, in a world, what you got done. Pure:
// no DOM, no clock.

import { howSaid, sayAgain } from './textos.js';

export const LOG_KINDS = Object.freeze(['move', 'combat', 'city', 'work', 'research', 'beacon', 'goal', 'place', 'turn', 'system']);

// Which kinds each filter chip shows. The Beacon belongs to both Cities and
// Research: it is a city project that ends the science race. Roads, farms and
// mines belong to Cities.
export const LOG_FILTERS = Object.freeze({
  all: null,
  combat: Object.freeze(['combat']),
  cities: Object.freeze(['city', 'work', 'beacon']),
  research: Object.freeze(['research', 'beacon']),
  goals: Object.freeze(['goal']),
});

// Kinds that stay in the log however long the match is: what you got done, with
// the turn you did it.
const KEPT = new Set(['goal']);

export function normalizeKind(kind) {
  return LOG_KINDS.includes(kind) ? kind : 'system';
}

export function normalizeFilter(filter) {
  return Object.prototype.hasOwnProperty.call(LOG_FILTERS, filter) ? filter : 'all';
}

export function matchesFilter(entry, filter = 'all') {
  const kinds = LOG_FILTERS[normalizeFilter(filter)];
  return !kinds || kinds.includes(entry.kind);
}

// The kind of a rules engine event (rules.applyAction events[].type).
export function kindForEvent(type) {
  switch (type) {
    case 'moved':
    case 'waited':
      return 'move';
    case 'attacked':
    case 'besieged':
    case 'destroyed':
    // M8: promotions, raider camps and plunder.
    case 'promoted':
    case 'camp_cleared':
    case 'plundered':
    case 'raider_spawned':
      return 'combat';
    case 'captured':
    case 'razed':
    case 'founded':
    case 'conquered':
      return 'city';
    case 'work_started':
    case 'work_stopped':
    case 'improved':
    case 'signed':
      return 'work';
    case 'visited':
      return 'place';
    case 'beacon_lost':
      return 'beacon';
    default:
      return 'system';
  }
}

// Key events float as a toast while the bot plays (combat, cities, the
// Beacon, research breakthroughs, something you got done); moves and system
// lines do not.
export function toastWorthy(entry) {
  return entry.kind === 'goal' || entry.kind === 'place' || entry.kind === 'combat' || entry.kind === 'city' || entry.kind === 'beacon' || entry.kind === 'research';
}

// The tone of "a unit was destroyed" for one side: bad news when the unit was
// its own, whoever did it; good news when it did it; plain news otherwise.
export function lossTone(lostBy, doneBy, side = 'human') {
  if (lostBy === side) return 'warn';
  return doneBy === side ? 'ok' : '';
}

export function createChronicle({ limit = 160 } = {}) {
  const entries = [];
  let seq = 0;
  return {
    // side: 'human' | 'bot' | null; tone: '' | 'ok' | 'warn' (the old log
    // classes, kept for colour); who: the one of your people who says it.
    // say: how it was said, when the line comes from a saved match.
    add({ text, kind = 'system', side = null, turn = 0, tone = '', who = null, say = howSaid(text) } = {}) {
      seq += 1;
      const entry = {
        id: seq,
        text: String(text ?? ''),
        kind: normalizeKind(kind),
        side: side === 'human' || side === 'bot' ? side : null,
        turn: Number.isFinite(turn) ? turn : 0,
        tone: tone === 'ok' || tone === 'warn' ? tone : '',
        ...(who ? { who } : {}),
        // How it was said, to say it in the other language one day.
        ...(say ? { say } : {}),
      };
      entries.unshift(entry);
      if (entries.length > limit) {
        const last = entries.findLastIndex(old => !KEPT.has(old.kind));
        entries.splice(last < 0 ? limit : last, 1);
      }
      return entry;
    },
    /** Every line in the language of now, as far as somebody remembers how it was said. */
    sayAgain() {
      for (const entry of entries) if (entry.say) entry.text = sayAgain(entry.say) || entry.text;
    },
    clear() {
      entries.length = 0;
    },
    get size() { return entries.length; },
    list(filter = 'all') {
      return entries.filter(entry => matchesFilter(entry, filter));
    },
    // [{ turn, entries }] newest turn first, newest entry first inside a turn.
    groups(filter = 'all') {
      const out = [];
      const byTurn = new Map();
      for (const entry of entries) {
        if (!matchesFilter(entry, filter)) continue;
        let group = byTurn.get(entry.turn);
        if (!group) {
          group = { turn: entry.turn, entries: [] };
          byTurn.set(entry.turn, group);
          out.push(group);
        }
        group.entries.push(entry);
      }
      out.sort((a, b) => b.turn - a.turn);
      return out;
    },
    counts() {
      const out = { all: entries.length };
      for (const filter of Object.keys(LOG_FILTERS)) if (filter !== 'all') out[filter] = entries.filter(e => matchesFilter(e, filter)).length;
      return out;
    },
  };
}

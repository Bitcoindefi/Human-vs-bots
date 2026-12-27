/**
 * What the pieces of the skin say, and who says it. Pure: node tests cover it.
 * The words are in textos.js, in both languages; here is which one goes.
 */

import { capital, genderOf, givesText, has, inLine, t } from './textos.js';
import { IMPROVEMENTS } from './terrain-work.js';

const PEOPLE_IDS = ['alba', 'bruno', 'ines', 'tomas'];

/** The people with a face. */
export const PEOPLE = Object.freeze(Object.fromEntries(PEOPLE_IDS.map(id => [id, t(`person.${id}`)])));

/** What somebody is called: the name the player gave, or their own. '' for whoever has none. */
export const nameOf = unit => unit?.name || PEOPLE[unit?.person] || '';

/** What a work is good for: '+1 food', or what a road, a tower or a fence does. */
export const workGives = id => givesText(IMPROVEMENTS[id]?.yields) || (has(`gives.${id}`) ? t(`gives.${id}`) : '');

/** 3 is 'Three'; past twelve, the figure. */
export function count(n) {
  return has(`num.${n}`) ? t(`num.${n}`) : String(n);
}

// The same, in the middle of a line in either language.
const small = n => count(n).toLowerCase();

/** 'two turns more', 'next turn', or why it does not move. */
export function eta(turns) {
  if (turns == null) return t('eta.none');
  return turns <= 1 ? t('turn.next') : t('eta.more', { n: turns, count: small(turns) });
}

/** The short form under a face to build: '4 turns'. */
export function etaShort(turns) {
  if (turns == null) return t('eta.short.none');
  return turns <= 1 ? t('turn.next') : t('turns', { n: turns });
}

/**
 * How somebody is: 'Pioneer, unhurt.' or 'Warrior, badly hurt: 28 of 95.'
 * Without a trade, when the title says it already: 'Badly hurt: 28 of 95.'
 * person and unitType: who it is, for the lines that agree with it.
 */
export function unitLine({ trade = '', hp, hpMax, level = 1, dug = false, person = '', unitType = '' }) {
  const own = genderOf({ person, unitType });
  const share = hpMax ? hp / hpMax : 1;
  const how = t(`state.${share >= 1 ? 'unhurt' : share > 0.66 ? 'scratched' : share >= 0.35 ? 'hurt' : 'bad'}.${own}`);
  const rest = capital([level > 1 ? t('state.level', { n: level }) : '', dug ? t(`state.dug.${own}`) : ''].filter(Boolean).join(', '));
  return `${trade ? `${trade}, ${how}` : capital(how)}${share >= 1 ? '' : `: ${t('state.life', { hp: Math.max(0, Math.round(hp)), max: hpMax })}`}.${rest ? ` ${rest}.` : ''}`;
}

/** One of several fights next door, short: 'Upper right: deal 15, take 11'. */
export function fightLine(way, { kills = false, attackerDamage = 0, defenderDamage = 0 } = {}) {
  const back = kills ? t('fight.falls') : defenderDamage > 0 ? t('fight.take', { n: defenderDamage }) : t('fight.nothing');
  return t('fight.line', { way: capital(way || t('way.here')), deal: attackerDamage, back });
}

/** 'Three people. Four next turn.' */
export function cityLine({ pop, food = 0, need = 0, gain = 0 }) {
  const who = pop === 1 ? t('city.one') : t('city.many', { n: inLine(count(pop)) });
  if (!(need > 0)) return who;
  if (!(gain > 0)) return `${who} ${t('city.full')}`;
  const turns = Math.max(1, Math.ceil((need - food) / gain));
  return `${who} ${turns === 1 ? t('city.grows', { n: inLine(count(pop + 1)) }) : t('city.grows.in', { n: count(pop + 1), turns: t('turns', { n: turns }) })}`;
}

/** Why an order cannot be given here, in the four words that fit its button. */
export function shortWhy(id, reason) {
  if (!reason) return '';
  if (reason === 'wrong-terrain') return t(['farm', 'mine'].includes(id) ? `short.${id}` : 'short.ground');
  if (id === 'conquer') return t('short.conquer');
  return t(has(`short.${reason}`) ? `short.${reason}` : 'short.no');
}

/**
 * What the plate of the rival says when it is not its turn: the most urgent
 * thing the player knows about it. Everything here is in sight or public.
 */
export function rivalLine({ line = '', cities = 0, units = 0, beacon = null, streak = 0, hold = 3, siege = '', met = false } = {}) {
  if (beacon != null) return beacon > 0 ? t('plate.beacon', { n: beacon, left: inLine(count(beacon)) }) : t('plate.beacon.done');
  if (siege) return t('plate.siege', { city: siege });
  if (streak > 0) return t('plate.streak', { n: Math.max(1, hold - streak), left: inLine(count(Math.max(1, hold - streak))) });
  if (units > 0) return t('plate.units', { n: units, count: inLine(count(units)) });
  if (cities > 0) return t('plate.cities', { n: cities, count: small(cities) });
  return met ? t('plate.met') : line || t('plate.unmet');
}

/**
 * What the rival was seen doing, for the small lines of its plate: 'Robot
 * attacks: raiders', 'Node Prime starts on Robot'. deed: 'research', 'produce',
 * 'attack', 'claim', 'found', 'improve', 'move' or 'wait'; who does it; what it
 * is about; city: the one it is near to, and into: whether it goes in.
 */
export function seenDoing({ deed = 'wait', who = '', what = '', city = '', into = false } = {}) {
  switch (deed) {
    case 'research': return t('seen.research', { what });
    case 'produce': return t('seen.produce', { city: who, what });
    case 'attack': return t('seen.attack', { who, foe: what });
    case 'improve': return t('seen.improve', { who, what });
    case 'claim': return t(city ? 'seen.claim.near' : 'seen.claim', { who, city });
    case 'found': return t('seen.found', { who });
    case 'move': return t(!city ? 'seen.move' : into ? 'seen.move.into' : 'seen.move.near', { who, city });
    default: return t('seen.wait', { who });
  }
}

/**
 * Who fought, in the news: 'Your Warrior', 'Alba', 'Rival Robot', 'Raider'.
 * name: what it is called, and a: the same with its article ('a Robot').
 * hit: the one that takes the blow, further on in the line ('a rival Robot');
 * of: the name of its side, when two AIs play; neighbour: the others are a calm
 * neighbour, not a rival. trade: by its trade also when it has a name; whoever
 * fell is not the one who goes on giving the news.
 */
export function fighter(unit, { name = '', a = '', hit = false, of = '', neighbour = false, trade = false } = {}) {
  if (!unit || unit.unitType === 'camp') return t(hit ? 'who.camp.hit' : 'who.camp');
  if (unit.kind === 'barbarian') return t(hit ? 'who.raider.hit' : 'who.raider');
  if (of) return t('who.of', { what: name, side: of });
  if (unit.kind === 'bot') {
    const own = neighbour ? 'who.neighbour' : 'who.rival';
    const one = a || inLine(name);
    return t(hit ? `${own}.hit` : own, { what: name, a: one, A: capital(one) });
  }
  return (!trade && nameOf(unit)) || t(hit ? 'who.yours.hit' : 'who.yours', { what: inLine(name) });
}

/** Nobody brings news of themselves: the other one of the same trade does. */
export const STANDS_IN = Object.freeze({ alba: 'tomas', tomas: 'alba', ines: 'bruno', bruno: 'ines' });

/**
 * Who brings a piece of news, and on what ground. me: who the player is, who
 * tells whatever is nobody's trade; text: the news, which starts with who it is
 * about; about: the person that is, when the player calls them something else.
 */
export function speaker({ text = '', about = '', ...news } = {}) {
  const { who, ground } = whoseTrade(news);
  return { who: about === who || text.split(/[ :,]/, 1)[0] === PEOPLE[who] ? STANDS_IN[who] : who, ground };
}

function whoseTrade({ kind = 'system', side = null, cls = '', me = 'tomas' }) {
  const bad = cls === 'warn';
  if (kind === 'combat') return { who: 'bruno', ground: bad ? 'danger' : 'calm' };
  if (kind === 'city' || kind === 'work') return { who: 'ines', ground: bad && side === 'bot' ? 'danger' : 'calm' };
  if (kind === 'beacon' && bad) return { who: 'bruno', ground: 'danger' };
  return { who: PEOPLE[me] ? me : 'tomas', ground: 'calm' };
}

/** The first line of a briefing item, for the one who tells it. */
export function newsGround(kind) {
  return ['captured', 'lost', 'plundered'].includes(kind) ? 'danger' : 'calm';
}

/**
 * The first thing to do in a match: found a second city here, or walk to the
 * land that is marked. here: it can be founded where the pioneer stands;
 * steps: how far the good land is, or null when there is none in reach.
 */
export function firstTask({ here, steps = null, turns = 1 }) {
  const look = t('look');
  if (here) return { text: t('first.here'), look };
  if (steps == null) return { text: t('first.far'), look };
  if (turns > 1) return { text: t('first.steps.turns', { steps: small(steps), turns: small(turns) }), look };
  return { text: t('first.steps', { n: steps, steps: small(steps) }), look };
}

/** How long ago the match was left: 'just now', '3 hours ago', 'yesterday'. */
export function ago(then, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - then) / 60000));
  if (minutes < 2) return t('ago.now');
  if (minutes < 60) return t('ago.minutes', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 20) return t('ago.hours', { n: hours });
  const days = Math.max(1, Math.round(hours / 24));
  return days === 1 ? t('ago.yesterday') : t('ago.days', { n: days });
}

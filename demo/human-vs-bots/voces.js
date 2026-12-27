/**
 * What the pieces of the skin say, and who says it. Pure: node tests cover it.
 * The lines talk about the world ("Too close to another city"), never about
 * the program, and every order has one name everywhere.
 */

/** The people with a face. */
export const PEOPLE = Object.freeze({ alba: 'Alba', bruno: 'Bruno', ines: 'In\u00e9s', tomas: 'Tom\u00e1s' });

const SMALL = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** 3 is 'Three'; past twelve, the figure. */
export function count(n) {
  return SMALL[n] || String(n);
}

export function plural(n, one, many = `${one}s`) {
  return n === 1 ? one : many;
}

/** 'two turns more', 'next turn', or why it does not move. */
export function eta(turns) {
  if (turns == null) return 'nobody works on it';
  if (turns <= 1) return 'next turn';
  return `${count(turns).toLowerCase()} turns more`;
}

/** The short form under a face to build: '4 turns'. */
export function etaShort(turns) {
  if (turns == null) return 'no hands';
  return turns <= 1 ? 'next turn' : `${turns} turns`;
}

/**
 * How somebody is: 'Pioneer, unhurt.' or 'Warrior, badly hurt: 28 of 95.'
 * Without a trade, when the title says it already: 'Badly hurt: 28 of 95.'
 */
export function unitLine({ trade = '', hp, hpMax, level = 1, dug = false }) {
  const share = hpMax ? hp / hpMax : 1;
  const how = share >= 1 ? 'unhurt' : share > 0.66 ? 'scratched' : share >= 0.35 ? 'hurt' : 'badly hurt';
  const rest = capital([level > 1 ? `level ${level}` : '', dug ? 'dug in' : ''].filter(Boolean).join(', '));
  return `${trade ? `${trade}, ${how}` : capital(how)}${share >= 1 ? '' : `: ${Math.max(0, Math.round(hp))} of ${hpMax}`}.${rest ? ` ${rest}.` : ''}`;
}

/** One of several fights next door, short: 'Upper right: deal 15, take 11'. */
export function fightLine(way, { kills = false, attackerDamage = 0, defenderDamage = 0 } = {}) {
  const back = kills ? 'and it falls' : defenderDamage > 0 ? `take ${defenderDamage}` : 'take nothing';
  return `${capital(way || 'here')}: deal ${attackerDamage}, ${back}`;
}

/** 'Three people. Four next turn.' */
export function cityLine({ pop, food = 0, need = 0, gain = 0 }) {
  const who = pop === 1 ? 'One soul.' : `${count(pop)} people.`;
  if (!(need > 0)) return who;
  if (!(gain > 0)) return `${who} No food to spare.`;
  const turns = Math.max(1, Math.ceil((need - food) / gain));
  return `${who} ${count(pop + 1)} ${turns === 1 ? 'next turn' : `in ${turns} turns`}.`;
}

/** Why an order cannot be given here, in the four words that fit its button. */
const SHORT_WHY = Object.freeze({
  'too-close-to-city': 'too near a city',
  'enemy-territory': 'this land is theirs',
  water: 'nothing but water',
  'off-map': 'nothing out there',
  'already-built': 'there is one already',
  'city-tile': 'the city stands here',
  'needs-tech': 'nobody knows how yet',
  'not-a-worker': 'it takes a worker',
  'settler-needs-pop-2': 'it takes two people',
  'already-queued': 'already on the list',
  'beacon-taken': 'one is enough',
});
export function shortWhy(id, reason) {
  if (!reason) return '';
  if (reason === 'wrong-terrain') return { farm: 'it takes flat land', mine: 'it takes a hill' }[id] || 'not on this ground';
  if (id === 'conquer') return 'no loose land near';
  return SHORT_WHY[reason] || 'not here';
}

/**
 * What the plate of the rival says when it is not its turn: the most urgent
 * thing the player knows about it. Everything here is in sight or public.
 */
export function rivalLine({ line = '', cities = 0, units = 0, beacon = null, streak = 0, hold = 3, siege = '', met = false } = {}) {
  if (beacon != null) return beacon > 0 ? `Its Beacon is sending. ${count(beacon)} ${plural(beacon, 'turn')} left.` : 'Its Beacon got through.';
  if (siege) return `It is at the gates of ${siege}.`;
  if (streak > 0) return `It holds most of the land. ${count(Math.max(1, hold - streak))} ${plural(hold - streak, 'turn')} more.`;
  if (units > 0) return `${count(units)} of its machines ${units === 1 ? 'is' : 'are'} in sight.`;
  if (cities > 0) return `You know ${cities === 1 ? 'one of its cities' : `${count(cities).toLowerCase()} of its cities`}.`;
  return met ? 'Out of sight, for now.' : line || 'Nobody has seen it yet.';
}

/**
 * What the rival was seen doing, for the small lines of its plate, from a row
 * of its decisions: 'Robot attacks raiders', 'Node Prime starts on Robot'.
 * The numbers of the units and the way they took stay in the notebook: the city
 * it is about says more in passing.
 */
export function seenDoing({ subject = '', text = '', kind = 'unit' } = {}) {
  const who = subject.replace(/ #\d+$/, '');
  const what = text.replace(/ #\d+\b/g, '');
  if (kind === 'research') return what.replace(/^study /, 'Studying ');
  if (kind === 'produce') return `${who} starts on ${what.replace(/^produce /, '')}`;
  const [verb, ...rest] = what.replace(/^claim (the|its) hex/, 'claim land').split(' ');
  return [who, `${verb}s`, ...rest].join(' ').replace(/ (\d+ hex(es)? )?(north|south|east|west)\w* (near|toward|at) /, ' $4 ').replace(/ moves at /, ' moves into ');
}

/**
 * Who fought, in the news: 'Your Warrior', 'Alba', 'Rival Robot', 'Raider'.
 * hit: the one that takes the blow, further on in the line ('a rival Robot');
 * of: the name of its side, when two AIs play.
 */
export function fighter(unit, { name = '', hit = false, of = '' } = {}) {
  if (!unit || unit.unitType === 'camp') return hit ? 'a raider camp' : 'Raider camp';
  if (unit.kind === 'barbarian') return hit ? 'a raider' : 'Raider';
  if (of) return `${name} of ${of}`;
  if (unit.kind === 'bot') return hit ? `a rival ${name}` : `Rival ${name}`;
  return PEOPLE[unit.person] || `${hit ? 'your' : 'Your'} ${name}`;
}

/** Who brings a piece of news, and on what ground. */
export function speaker({ kind = 'system', side = null, cls = '' } = {}) {
  const bad = cls === 'warn';
  if (kind === 'combat') return { who: 'bruno', ground: bad ? 'danger' : 'calm' };
  if (kind === 'city' || kind === 'work') return { who: 'ines', ground: bad && side === 'bot' ? 'danger' : 'calm' };
  if (kind === 'beacon' && bad) return { who: 'bruno', ground: 'danger' };
  return { who: 'tomas', ground: 'calm' };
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
  if (here) return { text: 'Good land. Let us settle right here.', look: 'Look' };
  if (steps == null) return { text: 'Too close to home. I will look for land further on.', look: 'Look' };
  return { text: `Too close to home. There is good land ${steps === 1 ? 'one step' : `${count(steps).toLowerCase()} steps`} away${turns > 1 ? `, ${count(turns).toLowerCase()} turns` : ''}: I marked it.`, look: 'Look' };
}

#!/usr/bin/env node
/**
 * Plays an exported match again, order by order, and says whether it adds up:
 * the same rules, the same island, the same orders, and after every turn the
 * same board as the file says. Needs nothing but Node.
 *
 *   node scripts/rejugar.mjs match.json [more.json ...]
 *   cat match.json | node scripts/rejugar.mjs -
 *   node scripts/rejugar.mjs --rehearse 40     plays 40 whole matches by itself
 *                                              and then plays each one again
 * --json: one line of JSON per match. It ends with 0 when every match adds up,
 * 1 when one does not and 2 when there was nothing to check.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { DIFFICULTY_HANDICAP } from '../demo/human-vs-bots/ciclo.js';
import { bookText, openBook, playBook, readBook, sealNow } from '../demo/human-vs-bots/libro.js';
import { RULES_VERSION, stateHash } from '../demo/human-vs-bots/proof.js';
import { createMatch, playRound } from '../demo/human-vs-bots/turn.js';
import { scoreBoard, turnLimitFor } from '../demo/human-vs-bots/victory.js';

const TROUBLE = {
  broken: () => 'it is not a match, or part of it is missing',
  rules: file => `it was played by rules ${file?.start?.rules ?? '?'} and these are ${RULES_VERSION}`,
  touched: (file, turn) => (turn ? `it does not play out the way it says: turn ${turn} is another one` : 'somebody changed it: its parts do not go together'),
};

/** What came of playing `text` again. Never throws. */
export function check(text) {
  const read = readBook(text);
  if (read.trouble) {
    let file = null;
    try { file = JSON.parse(text); } catch { /* said already */ }
    return { ok: false, trouble: read.trouble, why: TROUBLE[read.trouble](file, 0) };
  }
  const { file } = read;
  const played = playBook(file, { strict: true });
  if (played.trouble) return { ok: false, trouble: played.trouble, why: TROUBLE[played.trouble](file, played.turn) };
  const { match, book } = played;
  const { start } = book;
  const said = [...book.turns, book.now.join(' ')].reduce((sum, line) => sum + (line.match(/>/g) || []).length, 0);
  const odd = [];
  if (start.handicap !== DIFFICULTY_HANDICAP[start.difficulty]) odd.push(`handicap ${start.handicap}`);
  if (start.science !== 1) odd.push(`science x${start.science}`);
  if (!start.barbarians) odd.push('no raiders');
  if (start.mode === 'match' && start.turnLimit !== turnLimitFor(start.size)) odd.push(`turn limit ${start.turnLimit ?? 'none'}`);
  if (start.mode === 'match' && !Object.values(start.victories).every(Boolean)) odd.push('some victories off');
  const score = scoreBoard(match.state);
  return {
    ok: true,
    rules: start.rules,
    seed: start.seed,
    size: start.size,
    mode: start.mode,
    human: start.human,
    rival: start.rival,
    difficulty: start.difficulty,
    asked: start.asked,
    said,
    odd,
    turn: match.state.turn,
    orders: [...book.turns, book.now.join(' ')].join(' ').split(' ').filter(word => /^[macfwipur]/.test(word)).length,
    result: match.over ? { winner: match.winner, reason: match.reason, turn: match.winnerTurn } : null,
    score: { human: score.human.total, bot: score.bot.total },
    // The mark of the board the file leaves, which the browser shows too.
    mark: stateHash(match.state),
    seal: sealNow(book),
  };
}

function tell(name, r) {
  if (!r.ok) return `${name}\n  NO   ${r.why}`;
  const whom = r.mode === 'world' ? `a world, rival ${r.rival}` : `against ${r.rival}, ${r.difficulty}`;
  const how = !r.result ? `under way at turn ${r.turn}, score ${r.score.human} to ${r.score.bot}`
    : r.result.reason === 'ended' ? `ended by hand at turn ${r.result.turn}, score ${r.score.human} to ${r.score.bot}`
      : `${{ human: 'won by the humans', bot: 'won by the bots', draw: 'a draw' }[r.result.winner]}: ${r.result.reason}, turn ${r.result.turn}, score ${r.score.human} to ${r.score.bot}`;
  return [
    name,
    `  YES  seed ${r.seed}, ${r.size}, ${whom}${r.human === 'ai' ? ', two AIs' : `, ${r.orders} orders`}`,
    `       ${how}`,
    `       mark ${r.mark}  seal ${r.seal}`,
    r.asked
      ? `       ${r.asked.provider} ${r.asked.model} took ${r.said} decisions, kept as it gave them: nobody can ask it again`
      : '       the machine is the built-in AI, and it decided the same again',
    ...(r.odd.length ? [`       not a standard match: ${r.odd.join(', ')}`] : []),
  ].join('\n');
}

const RIVALS = ['balanced', 'aggressive', 'defensive', 'swarm'];
const SIZES = ['small', 'standard', 'small', 'large'];

/** Plays a whole match by itself and gives its text. */
function rehearse(i) {
  const match = createMatch(1000 + i, SIZES[i % SIZES.length], { handicap: null, difficulty: ['easy', 'normal', 'hard'][i % 3], styles: { bot: RIVALS[i % 4], human: RIVALS[(i >> 2) % 4] }, ...(i % 10 === 9 ? { mode: 'world', styles: null, rival: i % 20 === 9 ? 'calm' : 'none' } : {}) });
  let now = 1.8e9;
  const book = openBook(match, { clock: () => (now += 47) });
  for (let turn = 0; turn < 90 && !match.over; turn++) playRound(match);
  return { text: bookText(book), seal: sealNow(book), mark: stateHash(match.state) };
}

function main(args) {
  const json = args.includes('--json');
  const at = args.indexOf('--rehearse');
  const names = args.filter((arg, i) => arg !== '--json' && !(at >= 0 && (i === at || i === at + 1)));
  const count = at >= 0 ? Math.max(1, Math.floor(Number(args[at + 1])) || 1) : 0;
  if (!names.length && !count) {
    console.error('Give it an exported match: node scripts/rejugar.mjs match.json');
    return 2;
  }
  let bad = 0;
  const say = (name, r) => {
    if (!r.ok) bad += 1;
    console.log(json ? JSON.stringify({ name, ...r }) : tell(name, r));
  };
  for (const name of names) {
    let text = null;
    try {
      text = readFileSync(name === '-' ? 0 : name, 'utf8');
    } catch (error) {
      say(name, { ok: false, trouble: 'broken', why: error.message });
      continue;
    }
    say(name, check(text));
  }
  for (let i = 0; i < count; i++) {
    const first = rehearse(i);
    const again = check(first.text);
    if (again.ok && (again.seal !== first.seal || again.mark !== first.mark)) Object.assign(again, { ok: false, why: `another seal: ${again.seal} and not ${first.seal}` });
    say(`rehearsal ${i + 1}`, again);
  }
  if (names.length + count > 1 && !json) console.log(`${names.length + count - bad} of ${names.length + count} add up`);
  return bad ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));

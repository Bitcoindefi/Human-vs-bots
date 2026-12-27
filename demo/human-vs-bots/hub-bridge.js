// Bridge to Stellar Game Hub (https://stellargame.vercel.app), the launcher
// that also publishes this game.
//
// When the game runs inside the hub (in an iframe) it reports the score of
// each finished match over postMessage and the hub adds it to its
// leaderboard. Opened on its own domain the bridge does nothing.
//
// It speaks the hub SDK protocol (public/sdk/hub-sdk.js in the hub repo),
// written out here so no script is loaded from another domain. Only game
// events are sent, never player data:
//
//   game -> hub   { type: 'sgh:ready' }             on start
//                 { type: 'sgh:gameover', score }   a match ended

const DIFFICULTY_BONUS = { easy: 0, normal: 250, hard: 500 };

// Score of a finished match, or null when the match does not count:
//  - LLM vs LLM simulations (nobody played) and worlds (nobody wins),
//  - a manual "End Game" (it would let anyone pick the moment to stop).
// A win is worth 1000 plus the difficulty bonus, plus up to 600 for winning
// fast and 50 per city held. A loss or a draw still scores what was built,
// so every match played shows up on the board.
export function matchScore({ mode, winner, manual, turn, difficulty, humanCities }) {
  if (mode !== 'human-vs-llm' || manual) return null;
  const cities = Math.max(0, Math.floor(Number(humanCities) || 0)) * 50;
  const turns = Math.max(1, Math.floor(Number(turn) || 1));
  if (winner !== 'human') return cities + Math.min(200, turns * 5);
  return 1000 + (DIFFICULTY_BONUS[difficulty] ?? 0) + Math.max(0, 600 - turns * 10) + cities;
}

// The hub in production, its Vercel previews, and a hub running on a
// developer's machine.
const HUB_ORIGIN = /^https:\/\/stellargame(-[a-z0-9-]+)?\.vercel\.app$|^http:\/\/localhost(:\d+)?$/;

// Origin of the page embedding the game when that page is the hub, else null.
export function hubOrigin(ancestor, referrer) {
  let fromReferrer;
  try {
    fromReferrer = referrer ? new URL(referrer).origin : undefined;
  } catch {
    fromReferrer = undefined;
  }
  return [ancestor, fromReferrer].find(origin => typeof origin === 'string' && HUB_ORIGIN.test(origin)) ?? null;
}

// Connects the game to the hub. `onGameEvent` registers a listener for the
// game's own events and `snapshot` returns the bits of state a score needs.
// Does nothing unless the page embedding the game is the hub, and messages
// are addressed to the hub's origin only.
export function connectHub({ onGameEvent, snapshot, target = globalThis.window }) {
  if (!target || target.parent === target) return false;
  const origin = hubOrigin(target.location?.ancestorOrigins?.[0], target.document?.referrer ?? '');
  if (!origin) return false;
  const post = message => target.parent.postMessage(message, origin);
  onGameEvent((type, payload) => {
    if (type !== 'match.finished') return;
    const score = matchScore({ ...snapshot(), winner: payload.winner, manual: payload.manual });
    if (score !== null) post({ type: 'sgh:gameover', score });
  });
  post({ type: 'sgh:ready' });
  return true;
}

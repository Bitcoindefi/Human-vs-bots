// How the page tells what goes on around the player's people without them doing
// it: the herds (fauna.js) and a village that becomes a town (caserio.js). Only
// what is worth hearing: the first of each kind that comes in sight, whoever hunts
// or tames one of them, a tame one somebody else hunted, and the day a place has a
// bigger name. The rest is there to be seen. Pure: it is given all it touches.

import { townSize } from './caserio.js';
import { herdLine, herdName, herdNews } from './fauna.js';
import { cityName, inLine, t } from './textos.js';

/**
 * deps, from game.js: { state, log(text, tone, options), inSight(q, r),
 * nearText(q, r), cityNear(q, r) its name, whoIs(unit), unitById(id), pushFx(fx),
 * ours(side) }.
 */
export function createTeller({ state, log, inSight, nearText, cityNear, whoIs, unitById, pushFx, ours }) {
  const met = new Set(); // the kinds somebody saw already

  function herd(ev) {
    const at = { q: ev.q, r: ev.r };
    if (ev.type === 'herd_hunted' && ev.from === 'human' && ev.side !== 'human') {
      log(t('news.herd.robbed', { herd: inLine(herdName(ev)), city: cityNear(ev.q, ev.r) }), 'warn', { kind: 'turn', side: ev.side, at });
      return;
    }
    // Sitting down with them is news the first time, not every day.
    if (!ours(ev.side) || (ev.type === 'herd_tended' && ev.care > 1)) return;
    const text = herdNews(ev, ev.unitId == null ? '' : whoIs(unitById(ev.unitId)));
    if (!text) return;
    const tamed = ev.type === 'herd_tamed';
    log(text, 'ok', { kind: 'turn', side: 'human', at, rank: tamed ? 2 : 0 });
    if (inSight(ev.q, ev.r)) pushFx({ type: 'pulse', ...at, tone: tamed ? 'gold' : 'dust', size: tamed ? 1.4 : 0.8 });
  }

  return {
    /** Another match: nobody has seen anything yet. */
    reset: () => met.clear(),
    fauna: ({ news }) => news.forEach(herd),
    /** Whoever looks now may see a kind for the first time. */
    look() {
      if (!state.inMatch) return;
      for (const one of state.herds || []) {
        if (met.has(one.kind) || !inSight(one.q, one.r)) continue;
        met.add(one.kind);
        log(t('news.herd.seen', { herd: herdName(one), near: nearText(one.q, one.r), says: herdLine(one) }), '', { kind: 'turn', side: null, at: { q: one.q, r: one.r } });
      }
    },
    /** A city of the player's grew: is it something else now? */
    grew({ side, city }) {
      const size = townSize(city);
      if (ours(side) && size > townSize({ pop: city.pop - 1 })) log(t(`news.town.${size}`, { city: cityName(city.name) }), 'ok', { kind: 'city', side, rank: 1, at: { q: city.q, r: city.r } });
    },
  };
}

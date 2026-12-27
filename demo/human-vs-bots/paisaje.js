// What the board shows of the living world, for whoever looks: the herds in
// sight, the places as they were last seen, and the hour of the day. render.js
// adds it to the frame that both renderers draw. Pure: no DOM, no clock.
//
//   herds   [{ id, kind, q, r, size, fear, tame }], tame: 'human' | 'bot' | null
//   places  [{ id, kind, tale, q, r, stage, by }], stage:
//             'open'    somebody came upon it and nobody has seen to it
//             'lit'     it was seen to and there is life in it
//             'spent'   it was seen to and nothing is left
//             'hidden'  nobody has come upon it: only { id, q, r, stage }, and only
//                       within RUMOUR hexes of the land the viewer knows. The board
//                       draws the birds that circle over it, never what it is.
//   hour    0 a new day, 1 nobody has anything left to do, 2 the others' turn

import { hexesInRadius, key } from './hex.js';

/** How far beyond the known land the birds give a place away. */
export const RUMOUR = 2;

const stageOf = place => (place.state !== 'done' ? 'open' : place.lit ? 'lit' : 'spent');

/** The places a viewer knows, and the ones it is about to. fog: its fog, or null for all there is. */
export function placesFor(state, fog) {
  const out = [];
  for (const place of state.places || []) {
    const { id, kind, tale, q, r } = place;
    if (!fog) {
      out.push({ id, kind, tale, q, r, stage: stageOf(place), by: place.by ?? null });
      continue;
    }
    const known = fog.places?.[id];
    if (known || fog.visible.has(key(q, r))) {
      // Dealt with by somebody else while nobody looked: it still looks as it did.
      const done = known === 'done' || fog.visible.has(key(q, r));
      out.push({ id, kind, tale, q, r, stage: done ? stageOf(place) : 'open', by: done ? place.by ?? null : null });
    } else if (hexesInRadius(q, r, RUMOUR).some(hex => fog.seen.has(key(hex.q, hex.r)))) out.push({ id, q, r, stage: 'hidden' });
  }
  return out;
}

export function herdsFor(state, fog) {
  return (state.herds || []).filter(herd => !fog || fog.visible.has(key(herd.q, herd.r)))
    .map(({ id, kind, q, r, size, fear, home, by }) => ({ id, kind, q, r, size, fear, tame: home == null ? null : by }));
}

/** From the morning to the last order: a share of the viewer's people who are done for the day. */
export function hourOf(state, side = 'human') {
  // Before a match, and when two machines play each other, it is broad daylight.
  if (!state.inMatch || (state.matchMode && state.matchMode !== 'human-vs-llm')) return 0.35;
  if (state.phase && state.phase !== 'player') return 2;
  const own = ((side === 'human' ? state.humans : state.bots) || []).filter(unit => unit.alive);
  if (!own.length) return 0.35;
  return own.filter(unit => unit.acted).length / own.length;
}

/** All of it, for a frame. */
export function landscapeOf(state, viewer, fog) {
  const places = placesFor(state, fog);
  return {
    herds: herdsFor(state, fog),
    places,
    placesSignature: places.map(place => `${place.id}:${place.stage}`).join(';'),
    hour: hourOf(state, viewer || 'human'),
  };
}

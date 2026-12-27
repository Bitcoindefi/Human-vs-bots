// What the board shows of the living world, for whoever looks: the herds in
// sight, the places as they were last seen, and the hour of the day. render.js
// adds it to the frame that both renderers draw. Pure: no DOM, no clock.
//
//   herds   [{ id, kind, q, r, size, fear, tame }], tame: 'human' | 'bot' | null
//   places  [{ id, kind, tale, q, r, state, stage, by }] the ones the viewer knows.
//           state: 'known' | 'done', as in lugares.js; stage says a done one apart:
//             'open'    nobody has seen to it
//             'lit'     it was seen to and there is life in it
//             'spent'   it was seen to and nothing is left
//   rumours [{ id, q, r }] the ones it is about to: within RUMOUR hexes of the land
//           it knows. The board draws the birds that circle over them, and nothing
//           says what they are.
//   hour    0 a new day, 1 nobody has anything left to do, 2 the others' turn

import { placesSeen } from './fog.js';
import { hexesInRadius, key } from './hex.js';

/** How far beyond the known land the birds give a place away. */
export const RUMOUR = 2;

const asDrawn = (place, done) => ({
  id: place.id, kind: place.kind, tale: place.tale, q: place.q, r: place.r,
  state: done ? 'done' : 'known', stage: !done ? 'open' : place.lit ? 'lit' : 'spent', by: done ? place.by ?? null : null,
});

/** The places a viewer knows. fog: its fog, or null for all there is. */
export function placesFor(state, fog) {
  if (!fog) return (state.places || []).map(place => asDrawn(place, place.state === 'done'));
  // One that somebody else saw to while nobody looked is as it was seen last.
  return placesSeen(state, null, fog.places).map(place => asDrawn(place, place.state === 'done'));
}

/** The ones it is about to come upon. */
export function rumoursFor(state, fog) {
  if (!fog) return [];
  return (state.places || []).filter(place => !fog.places?.[place.id] && hexesInRadius(place.q, place.r, RUMOUR).some(hex => fog.seen.has(key(hex.q, hex.r)))).map(({ id, q, r }) => ({ id, q, r }));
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
  const rumours = rumoursFor(state, fog);
  return {
    herds: herdsFor(state, fog),
    places,
    placesSignature: places.map(place => `${place.id}:${place.stage}`).join(';'),
    rumours,
    rumoursSignature: rumours.map(place => place.id).join(','),
    hour: hourOf(state, viewer || 'human'),
  };
}

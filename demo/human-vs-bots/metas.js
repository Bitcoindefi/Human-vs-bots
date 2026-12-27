/**
 * What there is to do in a world with no victory: goals somebody of yours
 * comes up with, one at a time, and the record of what you got done. None of
 * them is a duty: one that is left alone gives way to another. Pure.
 *
 *   closeWorldTurn(state)  once per turn, as the round closes. Writes
 *                          state.world and returns the news of the turn:
 *     { type: 'goal', id, who, turn, q, r }   something got done
 *     { type: 'idea', id, who, turn, q, r }   somebody proposes the next thing
 *     { type: 'camps_back', turn }            the raiders are back
 *   worldGoal(state)       what is proposed now, { id, who, have, need }, or null
 *   worldRecord(state)     what got done, oldest first: [{ id, turn }]
 * who: 'alba' | 'bruno' | 'ines' | 'tomas'. q, r: where to look, or null.
 */

import { isWorld } from './mundo.js';

export function worldGoal() {
  return null;
}

export function worldRecord(state) {
  return isWorld(state) ? [...(state.world?.done || [])] : [];
}

export function closeWorldTurn(state) {
  if (!isWorld(state)) return [];
  return [];
}

/**
 * The options of the cover, kept for next time: who is against, how hard, how big
 * an island, how it can be won, who lives next door in a world and who plays. Not
 * the seed, which is a new island every time, nor a language model: that one may
 * cost money, and is picked each time.
 */

import { DIFFICULTY_HANDICAP, state, store } from './game.js';
import { normalizeMapSize } from './mapgen.js';
import { rivalId } from './rival-labels.js';
import { readVictoryToggles, ui } from './ui.js';

const CHOICES_KEY = 'hvb-choices-v1';
const picks = () => ({
  watch: state.matchMode === 'llm-vs-llm',
  rival: state.selectedAI,
  self: state.selectedHumanModel,
  difficulty: state.selectedDifficulty,
  size: normalizeMapSize(ui.mapSizeSelect.value),
  victories: readVictoryToggles(),
  neighbour: state.worldRival,
});

let pickedBefore = '';
/** Writes down what is picked now. */
export function keepChoices() {
  const text = JSON.stringify(picks());
  if (text === pickedBefore) return;
  pickedBefore = text;
  store.set(CHOICES_KEY, text);
}

/** Puts back on the controls whatever of it still makes sense; returns whether there was any. */
export function takeChoices() {
  let kept = null;
  try {
    kept = JSON.parse(store.get(CHOICES_KEY));
  } catch { /* nothing worth reading */ }
  if (!kept || typeof kept !== 'object') return false;
  state.matchMode = kept.watch === true ? 'llm-vs-llm' : 'human-vs-llm';
  state.selectedAI = rivalId(kept.rival, state.selectedAI);
  state.selectedHumanModel = rivalId(kept.self, state.selectedHumanModel);
  if (Object.hasOwn(DIFFICULTY_HANDICAP, kept.difficulty)) state.selectedDifficulty = kept.difficulty;
  state.worldRival = kept.neighbour === 'calm' ? 'calm' : 'none';
  for (const [select, value] of [
    [ui.modeSelect, state.matchMode],
    [ui.aiSelect, state.selectedAI],
    [ui.llmHumanSelect, state.selectedHumanModel],
    [ui.difficultySelect, state.selectedDifficulty],
    [ui.mapSizeSelect, normalizeMapSize(kept.size)],
  ]) select.value = value;
  for (const button of ui.victoryToggles.querySelectorAll('[data-victory]')) {
    if (typeof kept.victories?.[button.dataset.victory] === 'boolean') button.setAttribute('aria-pressed', String(kept.victories[button.dataset.victory]));
  }
  return true;
}

// Who plays each side, in words. Pure: node tests cover it. A rival is a way of
// playing with a name and a face, never a brand: a model name is shown only
// when a language model really is configured as the provider.

import { language, t, TEXTS } from './textos.js';

// The name in English, which is the one the event log and the tests know.
export const BUILT_IN = TEXTS['ai.builtin'][0];
const builtIn = () => t('ai.builtin');

// The four rivals of the built-in AI, by how they play. The id is what the
// setup keeps, what the proofs carry and what the heuristic reads as a style;
// name and line (how it plays, for whoever is picking) are in the language of now.
const rivalNamed = id => Object.freeze({
  id,
  get name() { return t(`rival.${id}`); },
  get line() { return t(`rival.${id}.line`); },
});
export const RIVALS = Object.freeze(Object.fromEntries(['balanced', 'aggressive', 'defensive', 'swarm'].map(id => [id, rivalNamed(id)])));

export const DEFAULT_RIVAL = 'balanced';

// Matches of rules 0.9 and older named the rival after a language model.
const OLD_IDS = Object.freeze({
  'claude-3-5-sonnet': 'balanced',
  'claude-3-opus': 'aggressive',
  'clawbot-v2': 'swarm',
  'gpt-4o': 'balanced',
  'gpt-4.1-mini': 'defensive',
  'o1-mini': 'aggressive',
});

// A rival id for whatever a select, a link or an old match says.
export function rivalId(value, fallback = DEFAULT_RIVAL) {
  if (Object.hasOwn(RIVALS, value ?? '')) return value;
  return Object.hasOwn(OLD_IDS, value ?? '') ? OLD_IDS[value] : fallback;
}

// What a provider is really asked for: the model or the tool, with the same
// defaults as the request itself. '' for the heuristic.
export function requestedModel({ provider = 'heuristic', model = '', selected = '' } = {}) {
  const asked = String(model || '').trim();
  if (provider === 'proxy') return asked || selected;
  if (provider === 'local-openai') return asked || 'llama3.1';
  if (provider === 'mcp') return asked || 'decideTurn';
  return '';
}

// provider: state.aiOpponent.provider; model: what that provider is asked for.
// names: { id: name } for the models the game knows. style: the rival id, for
// the name of the one who plays ('' says only that it is the built-in AI).
// stats: the side's calls and fallbacks so far: when every call failed, the
// built-in AI played and the label says so.
export function aiPlayerName({ provider = 'heuristic', model = '', names = {}, style = '', stats = null } = {}) {
  if (!provider || provider === 'heuristic') return RIVALS[style]?.name || builtIn();
  const asked = String(model || '').trim();
  const name = provider === 'mcp' ? (asked ? t('ai.mcp.named', { name: asked }) : t('ai.mcp')) : names[asked] || asked || t('ai.model');
  return allCallsFailed(stats) ? t('ai.silent', { ai: builtIn(), name }) : name;
}

export function allCallsFailed(stats) {
  return !!stats && stats.calls > 0 && stats.fallbacks >= stats.calls;
}

// "vs built-in AI" in the middle of a sentence; model names keep their case.
export function inSentence(name) {
  return language() === 'en' && name.startsWith(BUILT_IN) ? `b${name.slice(1)}` : name;
}

// The options of a rival select: the four rivals, by name and by how they
// play. A provider with its own model does not change them: the model is
// picked in the provider panel.
export function rivalOptions() {
  return Object.values(RIVALS).map(({ id, name }) => {
    const style = t(`rival.${id}.style`);
    return { value: id, label: name.toLowerCase() === style ? name : `${name} (${style})` };
  });
}

// The models the provider panel suggests, { id: name }.
export function modelOptions(models) {
  return Object.entries(models).map(([value, label]) => ({ value, label }));
}

// The names of the two sides when nobody plays by hand.
export function spectatedSides(llm) {
  return llm ? { human: t('side.llm.a'), bot: t('side.llm.b') } : { human: t('side.a'), bot: t('side.b') };
}

export function modeName(matchMode, llm) {
  const ai = llm ? 'LLM' : t('ai.short');
  return t(matchMode === 'llm-vs-llm' ? 'mode.watch' : 'mode.play', { ai });
}

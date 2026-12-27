// Who plays each side, in words. Pure: node tests cover it. A rival is a way of
// playing with a name and a face, never a brand: a model name is shown only
// when a language model really is configured as the provider.

export const BUILT_IN = 'Built-in AI';

// The four rivals of the built-in AI, by how they play. The id is what the
// setup keeps, what the proofs carry and what the heuristic reads as a style;
// line says how it plays, for the player who is picking.
export const RIVALS = Object.freeze({
  balanced: Object.freeze({ id: 'balanced', name: 'Ballast', line: 'A bit of everything, and never in a hurry.' }),
  aggressive: Object.freeze({ id: 'aggressive', name: 'Ram', line: 'Comes straight at you and waits for nobody.' }),
  defensive: Object.freeze({ id: 'defensive', name: 'Deadbolt', line: 'Shuts the door, studies and lets you come.' }),
  swarm: Object.freeze({ id: 'swarm', name: 'Swarm', line: 'Many cities, many hands, on every side at once.' }),
});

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
  if (!provider || provider === 'heuristic') return RIVALS[style]?.name || BUILT_IN;
  const asked = String(model || '').trim();
  const name = provider === 'mcp' ? (asked ? `MCP tool ${asked}` : 'MCP tool') : names[asked] || asked || 'Language model';
  return allCallsFailed(stats) ? `${BUILT_IN} (${name} did not answer)` : name;
}

export function allCallsFailed(stats) {
  return !!stats && stats.calls > 0 && stats.fallbacks >= stats.calls;
}

// "vs built-in AI" in the middle of a sentence; model names keep their case.
export function inSentence(name) {
  return name.startsWith(BUILT_IN) ? `b${name.slice(1)}` : name;
}

// The options of a rival select: the four rivals, by name and by how they
// play. A provider with its own model does not change them: the model is
// picked in the provider panel.
export function rivalOptions() {
  return Object.values(RIVALS).map(({ id, name }) => ({ value: id, label: name.toLowerCase() === id ? name : `${name} (${id})` }));
}

// The models the provider panel suggests, { id: name }.
export function modelOptions(models) {
  return Object.entries(models).map(([value, label]) => ({ value, label }));
}

// The names of the two sides when nobody plays by hand.
export function spectatedSides(llm) {
  return llm ? { human: 'LLM A', bot: 'Opponent LLM' } : { human: 'AI A', bot: 'Opponent AI' };
}

export function modeName(matchMode, llm) {
  const ai = llm ? 'LLM' : 'AI';
  return matchMode === 'llm-vs-llm' ? `${ai} vs ${ai}` : `Human vs ${ai}`;
}

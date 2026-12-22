// Who plays each side, in words. Pure: node tests cover it. A model name is
// shown only when a language model really is configured as the provider; the
// free heuristic is always called the built-in AI, whatever id the setup
// select carries (the ids stay in the proofs, whose format does not change).

export const BUILT_IN = 'Built-in AI';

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
// names: { id: name } for the models the game knows. style: the play style of
// the built-in AI ('' leaves it out). stats: the side's calls and fallbacks so
// far: when every call failed, the built-in AI played and the label says so.
export function aiPlayerName({ provider = 'heuristic', model = '', names = {}, style = '', stats = null } = {}) {
  if (!provider || provider === 'heuristic') return style ? `${BUILT_IN} (${style})` : BUILT_IN;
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

// The options of a rival select. With a language model: every model by name,
// plus the one typed by hand when the list does not have it (value ''), or
// only that one when the select cannot change it (fixed).
// With the built-in AI: one option per play style, the first id that has it
// (the selected id always stays, so changing the provider never changes it).
export function rivalOptions(models, { llm = false, selected = '', asked = '', fixed = false } = {}) {
  const entries = Object.entries(models);
  if (llm) {
    const typed = asked && (fixed || !models[asked]) ? [{ value: '', label: models[asked]?.name || asked }] : [];
    return fixed ? typed : [...typed, ...entries.map(([value, m]) => ({ value, label: m.name }))];
  }
  const byStyle = new Map();
  for (const [value, m] of entries) {
    if (!byStyle.has(m.style) || value === selected) byStyle.set(m.style, value);
  }
  return [...byStyle].map(([style, value]) => ({ value, label: `${BUILT_IN}, ${style}` }));
}

// The names of the two sides when nobody plays by hand.
export function spectatedSides(llm) {
  return llm ? { human: 'LLM A', bot: 'Opponent LLM' } : { human: 'AI A', bot: 'Opponent AI' };
}

export function modeName(matchMode, llm) {
  const ai = llm ? 'LLM' : 'AI';
  return matchMode === 'llm-vs-llm' ? `${ai} vs ${ai}` : `Human vs ${ai}`;
}

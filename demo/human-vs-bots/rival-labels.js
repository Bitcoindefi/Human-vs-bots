// Who plays each side, in words. Pure: node tests cover it. A model name is
// shown only when a language model really is configured as the provider; the
// free heuristic is always called the built-in AI, whatever id the setup
// select carries (the ids stay in the proofs, whose format does not change).

export const BUILT_IN = 'Built-in AI';

// provider: state.aiOpponent.provider; model: what that provider is asked for.
// names: { id: name } for the models the game knows. style: the play style of
// the built-in AI ('' leaves it out).
export function aiPlayerName({ provider = 'heuristic', model = '', names = {}, style = '' } = {}) {
  if (!provider || provider === 'heuristic') return style ? `${BUILT_IN} (${style})` : BUILT_IN;
  const asked = String(model || '').trim();
  if (provider === 'mcp') return asked ? `MCP tool ${asked}` : 'MCP tool';
  return names[asked] || asked || 'Language model';
}

// "vs built-in AI" in the middle of a sentence; model names keep their case.
export function inSentence(name) {
  return name.startsWith(BUILT_IN) ? `b${name.slice(1)}` : name;
}

// The options of a rival select. With a language model: every model by name.
// With the built-in AI: one option per play style, the first id that has it
// (the selected id always stays, so changing the provider never changes it).
export function rivalOptions(models, { llm = false, selected = '' } = {}) {
  const entries = Object.entries(models);
  if (llm) return entries.map(([value, m]) => ({ value, label: m.name }));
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

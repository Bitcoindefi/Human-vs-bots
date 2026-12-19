export const TECH_TREE = [
  {
    id: 'mining',
    name: 'Mining',
    cost: 10,
    prereqs: [],
    unlocks: { units: [], buildings: [], improvements: ['mine'] },
    flavor: 'Reveals productive hills and enables mine improvements.',
  },
  {
    id: 'archery',
    name: 'Archery',
    cost: 12,
    prereqs: [],
    unlocks: { units: ['archer'], buildings: [], improvements: [] },
    flavor: 'Unlocks ranged city defense and early skirmishers.',
  },
  {
    id: 'writing',
    name: 'Writing',
    cost: 14,
    prereqs: [],
    unlocks: { units: [], buildings: ['library'], improvements: [] },
    flavor: 'Turns science income into a focused research economy.',
  },
  {
    id: 'bronze_working',
    name: 'Bronze Working',
    cost: 16,
    prereqs: ['mining'],
    unlocks: { units: ['swordsman'], buildings: [], improvements: [] },
    flavor: 'Unlocks swordsmen for stronger melee assaults.',
  },
  {
    id: 'horseback_riding',
    name: 'Horseback Riding',
    cost: 18,
    prereqs: ['archery'],
    unlocks: { units: ['horseman'], buildings: [], improvements: ['pasture'] },
    flavor: 'Unlocks fast cavalry and pasture economies.',
  },
  {
    id: 'engineering',
    name: 'Engineering',
    cost: 22,
    prereqs: ['bronze_working', 'writing'],
    unlocks: { units: [], buildings: ['walls'], improvements: ['road'] },
    flavor: 'Adds defensive infrastructure and strategic movement.',
  },
];

const EMPTY_UNLOCKS = { units: [], buildings: [], improvements: [] };

export function createResearchState(seed = {}) {
  return {
    researched: [...(seed.researched || [])],
    current: seed.current || null,
    progress: Number(seed.progress || 0),
  };
}

// A tech model bound to any tree. prefs:
//   baseUnlocks:   what is unlocked with no research ({ units: [...], ... })
//   researchOrder: { [personality]: [techId, ...] } for chooseBotResearch
//   keepProgress:  when true, picking a new tech keeps the stored progress
//                  (so overflow and switching never throw science away)
export function createTechModel(tree, prefs = {}) {
  const byId = new Map(tree.map(tech => [tech.id, tech]));
  const base = prefs.baseUnlocks || { units: [], buildings: [], improvements: [] };
  const orders = prefs.researchOrder || {};
  const keepProgress = !!prefs.keepProgress;

  function getTech(id) {
    const tech = byId.get(id);
    if (!tech) throw new Error(`Unknown technology: ${id}`);
    return tech;
  }

  function isResearched(state, techId) {
    return state.researched.includes(techId);
  }

  function getTechStatus(state, techId) {
    const tech = getTech(techId);
    if (isResearched(state, tech.id)) return 'researched';
    if (state.current === tech.id) return 'in-progress';
    const unlocked = tech.prereqs.every(id => isResearched(state, id));
    return unlocked ? 'available' : 'blocked';
  }

  function getAvailableTechs(state) {
    return tree.filter(tech => getTechStatus(state, tech.id) === 'available');
  }

  function selectResearch(state, techId) {
    const status = getTechStatus(state, techId);
    if (status !== 'available' && status !== 'in-progress') {
      throw new Error(`Cannot research ${techId}: ${status}`);
    }
    return {
      ...state,
      current: techId,
      progress: keepProgress || state.current === techId ? state.progress : 0,
    };
  }

  function advanceResearch(state, sciencePerTurn) {
    if (!state.current) {
      return { state: createResearchState(state), completed: [] };
    }
    const tech = getTech(state.current);
    const total = state.progress + Math.max(0, Number(sciencePerTurn || 0));
    if (total < tech.cost) {
      return { state: { ...state, progress: total }, completed: [] };
    }
    const researched = Array.from(new Set([...state.researched, tech.id]));
    return {
      state: { researched, current: null, progress: total - tech.cost },
      completed: [tech.id],
    };
  }

  function getUnlockedContent(state) {
    const unlocks = {};
    for (const [kind, ids] of Object.entries(base)) unlocks[kind] = [...ids];
    for (const techId of state.researched) mergeUnlocks(unlocks, getTech(techId).unlocks || EMPTY_UNLOCKS);
    return unlocks;
  }

  function chooseBotResearch(state, personality = 'balanced') {
    const available = getAvailableTechs(state);
    if (available.length === 0) return null;
    const order = orders[personality] || orders.balanced || [];
    const rank = tech => {
      const index = order.indexOf(tech.id);
      return index === -1 ? order.length + tree.indexOf(tech) : index;
    };
    return [...available].sort((a, b) => rank(a) - rank(b))[0].id;
  }

  return {
    tree,
    createResearchState,
    getTech,
    isResearched,
    getTechStatus,
    getAvailableTechs,
    selectResearch,
    advanceResearch,
    getUnlockedContent,
    chooseBotResearch,
  };
}

function mergeUnlocks(target, incoming) {
  for (const [kind, values] of Object.entries(incoming)) {
    if (!Array.isArray(values)) continue;
    if (!target[kind]) target[kind] = [];
    for (const value of values) {
      if (!target[kind].includes(value)) target[kind].push(value);
    }
  }
}

// The named exports below are the classic civ-lite tree bound through
// createTechModel; their behaviour is unchanged.
const DEFAULT_MODEL = createTechModel(TECH_TREE, {
  baseUnlocks: { units: ['warrior'], buildings: [], improvements: [] },
  researchOrder: {
    military: ['archery', 'bronze_working', 'horseback_riding', 'engineering', 'mining', 'writing'],
    science: ['writing', 'mining', 'engineering', 'archery', 'bronze_working', 'horseback_riding'],
    expansion: ['mining', 'horseback_riding', 'writing', 'archery', 'bronze_working', 'engineering'],
    balanced: ['mining', 'writing', 'archery', 'bronze_working', 'horseback_riding', 'engineering'],
  },
});

export const {
  getTech,
  isResearched,
  getTechStatus,
  getAvailableTechs,
  selectResearch,
  advanceResearch,
  getUnlockedContent,
  chooseBotResearch,
} = DEFAULT_MODEL;

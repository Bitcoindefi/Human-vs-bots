export const MAP_SIZES = {
  compact: { width: 18, height: 12, label: 'Compact' },
  standard: { width: 24, height: 16, label: 'Standard' },
  wide: { width: 30, height: 18, label: 'Wide' },
};

// M10: the two original factions of Human vs Bots (the legacy prototype's
// historical city profiles are gone).
export const FACTIONS = [
  {
    id: 'human',
    name: 'Humans',
    owner: 'human',
    personality: 'human',
    color: '#44aaff',
  },
  {
    id: 'bot',
    name: 'Bots',
    owner: 'bot',
    personality: 'aggressive',
    color: '#ff5555',
  },
];

const DIFFICULTIES = new Set(['easy', 'normal', 'hard']);

const DEFAULT_VICTORIES = {
  domination: true,
  territory: true,
  science: true,
};

const PERSONALITY_PLANS = {
  aggressive: {
    label: 'Aggressive',
    targetOrder: ['unit', 'city'],
    risk: 'high',
  },
  expansive: {
    label: 'Expansive',
    targetOrder: ['city', 'unit'],
    risk: 'medium',
  },
  scientific: {
    label: 'Scientific',
    targetOrder: ['city', 'unit'],
    risk: 'low',
  },
  human: {
    label: 'Human',
    targetOrder: ['unit', 'city'],
    risk: 'manual',
  },
};

export function normalizeGameSetup(options = {}) {
  const mapSize = MAP_SIZES[options.mapSize] ? options.mapSize : 'standard';
  const difficulty = DIFFICULTIES.has(options.difficulty) ? options.difficulty : 'normal';
  const seed = normalizeSeed(options.seed);
  const victories = options.victories
    ? { ...DEFAULT_VICTORIES, ...options.victories }
    : { ...DEFAULT_VICTORIES };

  return { mapSize, difficulty, seed, victories };
}

export function createGameSetup(options = {}) {
  const normalized = normalizeGameSetup(options);
  const factions = FACTIONS.map(faction => ({ ...faction }));
  return {
    ...normalized,
    map: MAP_SIZES[normalized.mapSize],
    factions,
    diplomacy: createDiplomacy(factions),
  };
}

// Humans and Bots are always at war; any other pair starts at peace.
export function createDiplomacy(factions) {
  const relations = {};
  for (let i = 0; i < factions.length; i++) {
    for (let j = i + 1; j < factions.length; j++) {
      const a = factions[i];
      const b = factions[j];
      const rivals = a.owner !== b.owner;
      relations[relationKey(a.id, b.id)] = {
        a: a.id,
        b: b.id,
        status: rivals ? 'war' : 'peace',
        provoked: false,
      };
    }
  }
  return relations;
}

export function getRelation(diplomacy, ownerA, ownerB) {
  return diplomacy[relationKey(ownerA, ownerB)] || {
    a: ownerA,
    b: ownerB,
    status: ownerA === ownerB ? 'self' : 'peace',
    provoked: false,
  };
}

export function getPersonalityPlan(personality) {
  return PERSONALITY_PLANS[personality] || PERSONALITY_PLANS.aggressive;
}

export function relationKey(ownerA, ownerB) {
  return [ownerA, ownerB].sort((a, b) => a.localeCompare(b)).join(':');
}

function normalizeSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return Math.abs(Math.round(seed)) || 1;
  }

  const text = String(seed ?? '1');
  const digits = text.match(/\d+/g)?.join('');
  return digits ? Math.abs(Number.parseInt(digits, 10)) || 1 : 1;
}

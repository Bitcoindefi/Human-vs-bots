// The Human vs Bots research tree: four original eras (Frontier, Foundry,
// Circuit, Orbital), twelve techs, and the Beacon at the end of it. Pure
// module: no DOM, no randomness, no clock. The research rules come from
// civ-lite's tech-model through createTechModel.

import { createTechModel } from '../civ-lite/tech-model.js';

export const ERAS = [
  { id: 'frontier', name: 'Frontier', cost: 14 },
  { id: 'foundry', name: 'Foundry', cost: 28 },
  { id: 'circuit', name: 'Circuit', cost: 45 },
  { id: 'orbital', name: 'Orbital', cost: 70 },
];

function tech(id, name, era, prereqs, unlocks, flavor, effects = {}) {
  return {
    id,
    name,
    era,
    cost: ERAS[era].cost,
    prereqs,
    unlocks: { units: [], buildings: [], projects: [], ...unlocks },
    effects,
    flavor,
  };
}

export const TECHS = [
  tech('stoneshaping', 'Stoneshaping', 0, [], { buildings: ['walls'] },
    'Fitted stone and packed earth. Cities can raise Ramparts.'),
  tech('seed_saving', 'Seed Saving', 0, [], { buildings: ['granary'] },
    'Keep the best of each harvest for the lean months. Unlocks the Grain Store.'),
  tech('tally_marks', 'Tally Marks', 0, [], { buildings: ['library'] },
    'Notches on bone turn into records. Unlocks the Archive.'),
  tech('smeltery', 'Smeltery', 1, ['stoneshaping'], { units: ['car', 'robot_mk2'] },
    'Hot metal, poured true. Humans build the Car, Bots forge the Robot Mk2, and Workers can dig Mines.'),
  tech('ledgerkeeping', 'Ledgerkeeping', 1, ['tally_marks'], { buildings: ['market'] },
    'Who owes what, written down. Unlocks the Exchange.'),
  tech('surveying', 'Surveying', 1, ['seed_saving'], { units: ['worker'] },
    'Stakes, chains and level lines. Cities train Workers, who lay roads and improve the land.'),
  tech('lenscraft', 'Lenscraft', 2, ['ledgerkeeping'], {},
    'Ground glass on every tower. Units and cities see one hex farther.', { sight: 1 }),
  tech('dynamos', 'Dynamos', 2, ['smeltery'], { buildings: ['workshop'] },
    'Spinning coils drive the belts. The Workshop adds 2 production.'),
  tech('automata', 'Automata', 2, ['dynamos', 'ledgerkeeping'], { units: ['tank', 'sentinel'] },
    'Machines that steer themselves. Humans build the Tank, Bots the Sentinel.'),
  tech('relay_networks', 'Relay Networks', 3, ['lenscraft', 'dynamos'], { buildings: ['datahall'] },
    'Towers pass messages hill to hill. The Datahall adds 3 science.'),
  tech('thrust_theory', 'Thrust Theory', 3, ['automata', 'surveying'], {},
    'The math of lifting a payload off the ground. Needed for Deep Signal.'),
  tech('deep_signal', 'Deep Signal', 3, ['relay_networks', 'thrust_theory'], { projects: ['beacon'] },
    'A message strong enough to leave the world. Unlocks the Beacon.'),
];

// Production items open from the first turn.
export const BASE_UNLOCKS = { units: ['warrior', 'robot', 'settler'], buildings: [], projects: [] };

// The order an AI side researches in, by personality (only techs that are
// available are ever picked, so every order still reaches Deep Signal).
// Every personality opens Surveying early so its workers get going (M6).
export const BOT_RESEARCH_ORDER = {
  military: ['stoneshaping', 'seed_saving', 'surveying', 'smeltery', 'dynamos', 'automata', 'tally_marks', 'ledgerkeeping', 'lenscraft', 'relay_networks', 'thrust_theory', 'deep_signal'],
  science: ['tally_marks', 'seed_saving', 'surveying', 'ledgerkeeping', 'lenscraft', 'stoneshaping', 'smeltery', 'dynamos', 'relay_networks', 'automata', 'thrust_theory', 'deep_signal'],
  expansion: ['seed_saving', 'surveying', 'stoneshaping', 'tally_marks', 'ledgerkeeping', 'smeltery', 'dynamos', 'lenscraft', 'automata', 'relay_networks', 'thrust_theory', 'deep_signal'],
  balanced: ['seed_saving', 'surveying', 'tally_marks', 'stoneshaping', 'smeltery', 'ledgerkeeping', 'dynamos', 'lenscraft', 'automata', 'relay_networks', 'thrust_theory', 'deep_signal'],
};

// An AI side's personality from its model's play style.
export const STYLE_PERSONALITY = { aggressive: 'military', swarm: 'expansion', defensive: 'science', balanced: 'balanced' };

const MODEL = createTechModel(TECHS, { baseUnlocks: BASE_UNLOCKS, researchOrder: BOT_RESEARCH_ORDER, keepProgress: true });

export const {
  createResearchState,
  getTech,
  isResearched,
  getTechStatus,
  getAvailableTechs,
  selectResearch,
  advanceResearch,
  getUnlockedContent,
  chooseBotResearch,
} = MODEL;

const TECH_BY_ID = new Map(TECHS.map(t => [t.id, t]));

export function findTech(id) {
  return TECH_BY_ID.get(id) || null;
}

// Every production item id the researched techs open, plus the base items.
// Unknown tech ids are ignored.
export function unlockedItemIds(researched = []) {
  const ids = new Set([...BASE_UNLOCKS.units, ...BASE_UNLOCKS.buildings, ...BASE_UNLOCKS.projects]);
  for (const id of researched) {
    const t = TECH_BY_ID.get(id);
    if (!t) continue;
    for (const list of Object.values(t.unlocks)) for (const item of list) ids.add(item);
  }
  return ids;
}

// The techs that open a production item (empty for base items).
export function techsUnlocking(itemId) {
  return TECHS.filter(t => Object.values(t.unlocks).some(list => list.includes(itemId)));
}

// Era index (0 Frontier .. 3 Orbital): the latest era among researched techs.
export function eraIndex(researched = []) {
  let era = 0;
  for (const id of researched) {
    const t = TECH_BY_ID.get(id);
    if (t && t.era > era) era = t.era;
  }
  return era;
}

export function eraName(researched = []) {
  return ERAS[eraIndex(researched)].name;
}

// Extra sight radius from researched techs (Lenscraft).
export function sightBonus(researched = []) {
  return researched.reduce((sum, id) => sum + (TECH_BY_ID.get(id)?.effects?.sight || 0), 0);
}

// Turns to finish `techId` from `progress` at `science` per turn, or null.
export function turnsToResearch(techId, progress, science) {
  const t = TECH_BY_ID.get(techId);
  if (!t) return null;
  const left = Math.max(0, t.cost - progress);
  if (left === 0) return 0;
  return science > 0 ? Math.ceil(left / science) : null;
}

// Display names of what a tech unlocks, through a label lookup.
export function unlockLabels(techId, labelFor = id => id) {
  const t = TECH_BY_ID.get(techId);
  if (!t) return [];
  const out = [];
  for (const list of Object.values(t.unlocks)) for (const id of list) out.push(labelFor(id));
  if (t.effects?.sight) out.push(`+${t.effects.sight} sight`);
  return out;
}

// Names the tests keep out of the tree: technology and unit names from the
// 1991 original that inspired the genre. The game uses none of them.
export const CIV1_TECH_DENYLIST = [
  'Advanced Flight', 'Alphabet', 'Astronomy', 'Atomic Theory', 'Automobile', 'Banking', 'Bridge Building',
  'Bronze Working', 'Ceremonial Burial', 'Chemistry', 'Chivalry', 'Code of Laws', 'Combustion', 'Communism',
  'Computers', 'Conscription', 'Construction', 'Currency', 'Democracy', 'Economics', 'Electricity', 'Electronics',
  'Engineering', 'Explosives', 'Feudalism', 'Flight', 'Fusion Power', 'Genetic Engineering', 'Gunpowder',
  'Horseback Riding', 'Industrialization', 'Invention', 'Iron Working', 'Labor Union', 'Literacy', 'Magnetism',
  'Map Making', 'Masonry', 'Mass Production', 'Mathematics', 'Medicine', 'Metallurgy', 'Monarchy', 'Mysticism',
  'Navigation', 'Nuclear Fission', 'Nuclear Power', 'Philosophy', 'Physics', 'Plastics', 'Pottery', 'Railroad',
  'Recycling', 'Refining', 'Religion', 'Robotics', 'Rocketry', 'Sanitation', 'Seafaring', 'Space Flight',
  'Steam Engine', 'Steel', 'Superconductor', 'Tactics', 'The Corporation', 'The Republic', 'The Wheel',
  'Theology', 'Theory of Gravity', 'Trade', 'University', 'Writing', 'Amphibious Warfare', 'Mobile Warfare',
  'Leadership', 'Future Tech',
];

export const CIV1_UNIT_DENYLIST = [
  'Settlers', 'Militia', 'Phalanx', 'Legion', 'Chariot', 'Catapult', 'Knights', 'Musketeers', 'Cannon',
  'Cavalry', 'Riflemen', 'Alpine Troops', 'Armor', 'Artillery', 'Mech. Inf.', 'Fighter', 'Bomber', 'Trireme',
  'Sail', 'Frigate', 'Ironclad', 'Cruiser', 'Battleship', 'Carrier', 'Submarine', 'Transport', 'Nuclear',
  'Caravan', 'Diplomat',
];

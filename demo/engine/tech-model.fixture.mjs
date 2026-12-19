// Test fixture (M10): the legacy six-tech tree the tech-model tests were
// written against, with the research orders it used. It is never shipped in
// the game, whose original tree is demo/human-vs-bots/tech-tree.js.
import { createTechModel } from './tech-model.js';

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

export const LEGACY_MODEL = createTechModel(TECH_TREE, {
  baseUnlocks: { units: ['warrior'], buildings: [], improvements: [] },
  researchOrder: {
    military: ['archery', 'bronze_working', 'horseback_riding', 'engineering', 'mining', 'writing'],
    science: ['writing', 'mining', 'engineering', 'archery', 'bronze_working', 'horseback_riding'],
    expansion: ['mining', 'horseback_riding', 'writing', 'archery', 'bronze_working', 'engineering'],
    balanced: ['mining', 'writing', 'archery', 'bronze_working', 'horseback_riding', 'engineering'],
  },
});

// How big a city looks and what stands where in it: the plan both the board and
// its portrait are built from (caserio3d.js). Pure: no DOM, no Three.js, no
// clock, no effect on any rule.
//
//   townSize(city)  0 a village, 1 a town, 2 a city, by who lives there. A city
//                   takes more land the day it becomes a town (borderRadius).
//   townPlan(city)  every house, building and wall, in hex radii from the middle
//                   of the hex; x to the east, z to the south, toward the opening
//                   camera. There is one more house for everybody who moves in, and
//                   none of the others budges.
//
// The corners of the hex are for the buildings, one each and always the same, so
// that a city is read at a glance; its sides are for the roads and the houses
// along them; a square is left open where a unit stands (scene-layout.js).

import { cellHash, HEX_INRADIUS, UNIT_ON_CITY_OFFSET } from './scene-layout.js';

const DEG = Math.PI / 180;

/** How many people make a village, a town and a city. */
export const TOWN_AT = Object.freeze([1, 4, 9]);

// A two and a three are told apart from afar: its tower goes up with everybody who
// moves in, until it is a town and has another.
const RISE = 0.09;

/** 0 | 1 | 2: village, town, city. */
export function townSize(city) {
  const pop = city?.pop ?? 1;
  return pop >= TOWN_AT[2] ? 2 : pop >= TOWN_AT[1] ? 1 : 0;
}

/** What a city has just become with whoever was born or moved in: 1, 2, or 0 when it is still the same. */
export const grewInto = city => (townSize(city) > townSize({ pop: city.pop - 1 }) ? townSize(city) : 0);

/** Where the buildings go: the corner of the hex, in degrees (90 is south). */
export const LOTS = Object.freeze({ granary: 150, library: 210, datahall: 270, beacon: 330, workshop: 30, market: 90 });
const LOT_AT = 0.63;
const LOT_SIZE = Object.freeze({ granary: 0.43, library: 0.42, datahall: 0.4, beacon: 0.5, workshop: 0.4, market: 0.42 });

/** Where the wall runs, from the middle to each side; its towers stand at the corners. */
export const WALL_AT = HEX_INRADIUS - 0.075;

/** How a village stands: its front and one of its sides in sight. */
export const THREE_QUARTERS = 0.62;

/** Room for whoever stands in the city. */
export const SQUARE = Object.freeze({ x: UNIT_ON_CITY_OFFSET / Math.SQRT2, z: UNIT_ON_CITY_OFFSET / Math.SQRT2, radius: 0.2 });

const at = (way, far, aside = 0) => ({ x: Math.cos(way * DEG) * far - Math.sin(way * DEG) * aside, z: Math.sin(way * DEG) * far + Math.cos(way * DEG) * aside });

// The places for houses, in the order they are taken: first around the well, at
// its sides, where one sees them from above and they hide nothing,
// then two on each side of the hex. side: which road would run over it.
const PLACES = [
  ...[[177, 0.47], [354, 0.43], [243, 0.41], [302, 0.41], [130, 0.44]].map(([way, far]) => ({ ...at(way, far), way, side: null })),
  ...[3, 2, 4, 5, 0, 1].flatMap(side => [-1, 1].map(k => ({ ...at(side * 60, 0.69, k * 0.115), way: side * 60, side }))),
];
export const MOST_HOUSES = PLACES.length;

const housesFor = pop => Math.min(MOST_HOUSES, 2 + Math.max(1, Math.floor(pop)));

/**
 * The plan of a city: { size, side, rise, key, houses, lots, wall, roads }.
 *   rise    how much what stands in the middle has gone up with those who moved in
 *   houses  [{ x, z, yaw, w, d, h, old, tone }], old: from when it was a village
 *   lots    [{ id, x, z, yaw, scale }], what was built there
 *   wall    null, or { stone, gates: [side, ...] }
 * roads: the sides of the hex a road leaves by. key changes when anything does.
 */
export function townPlan(city, { roads = [] } = {}) {
  const size = townSize(city);
  const { q = 0, r = 0 } = city;
  const side = city.owner === 'bot' ? 'bot' : 'human';
  const square = side === 'bot'; // machines build to the grid
  const dice = (i, salt) => cellHash(q, r, 700 + i * 7 + salt);
  const free = PLACES.filter(place => place.side === null || !roads.includes(place.side));
  const houses = free.slice(0, housesFor(city.pop ?? 1)).map((place, i) => {
    const floors = size === 2 && !(i < 2) ? 1 + Math.floor(dice(i, 1) * 2.3) : 1;
    const jitter = square ? 0 : (dice(i, 2) - 0.5) * 0.5;
    // The ones by the road look at it. The first ones stand as the hall does, a
    // corner toward the camera: front on, all one sees from above is a roof.
    const yaw = square || place.side !== null ? -(place.way - 90) * DEG + jitter : THREE_QUARTERS + jitter * 0.7;
    return {
      x: place.x + (square ? 0 : (dice(i, 3) - 0.5) * 0.03),
      z: place.z + (square ? 0 : (dice(i, 4) - 0.5) * 0.03),
      yaw,
      w: 0.15 + dice(i, 5) * 0.035,
      d: 0.115 + dice(i, 6) * 0.02,
      h: 0.075 * floors + 0.015 + dice(i, 0) * 0.02,
      old: i < 2 || size === 0,
      tone: Math.floor(dice(i, 1) * 3),
    };
  });
  const built = city.buildings || [];
  const lots = Object.keys(LOTS).filter(id => built.includes(id)).map(id => ({ id, ...at(LOTS[id], LOT_AT), yaw: LOTS[id] === 90 || square ? 0 : Math.cos(LOTS[id] * DEG) * -0.35, scale: LOT_SIZE[id] }));
  const wall = built.includes('walls') ? { stone: size > 0, gates: [...roads] } : null;
  const rise = 1 + RISE * Math.min(4, Math.max(0, Math.floor(city.pop ?? 1) - TOWN_AT[size]));
  return { size, side, rise, houses, lots, wall, roads: roads.join(''), key: `${side}${size}+${Math.round(rise * 100)}:${houses.length}:${lots.map(lot => lot.id[0]).join('')}${wall ? 'W' : ''}:${roads.join('')}` };
}

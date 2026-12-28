// The shape and the colours of the land, for the 3D board and for the flat
// map. Pure: no DOM, no Three.js, no random numbers, no clock.
//
// The land is one surface: a height and a colour for every point, worked out
// from the hexes the viewer knows and nothing else. Around each side the two
// hexes flow into each other; toward the sea the land runs out into a beach;
// where the known land ends it breaks off right under the fog sheet, in the
// same way whatever lies beyond.
//
// Each hex keeps a level spot in the middle (its `top` in scene-layout.js),
// where units, cities and markers stand. High ground rises behind it.

import { HEX_DIRS, key } from './hex.js';
import { fogStatus } from './fog.js';
import { roadLinks } from './terrain-work.js';
import { cellColor, cellHash, cellPosition3d, EDGE_DIRS, hexAtPoint, HEX_INRADIUS, terrainStyle, WATER_Y } from './scene-layout.js';
import { hexDistance } from './fog-field.js';
import { riverCourses, riversOf } from './rivers.js';

// How far from a side the two hexes start to mix.
export const BLEND = 0.25;
const SEABED = -0.2;
// The sides wander this much, and the light at the rim is measured this far out.
const WANDER = 0.055;
const RIM_STEP = 0.09;
// All six sides as bits, and the hex itself.
const WHOLE = 64;
// The level spot: relief starts here and is complete there (from the centre).
// On low land it holds a unit's disc and the ring around it; mountains need the
// room, and start closer.
const PAD = [0.52, 0.78];
const PAD_HILL = [0.27, 0.5];
const PAD_SITE = [0.72, 0.86];

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function smooth(lo, hi, v) {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

function lattice(x, z, salt) {
  let h = (x * 374761393 + z * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Soft noise in -1 to 1, one bump per unit.
export function noise(x, z, salt) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const tx = fx * fx * (3 - 2 * fx);
  const tz = fz * fz * (3 - 2 * fz);
  const a = lattice(x0, z0, salt);
  const b = lattice(x0 + 1, z0, salt);
  const c = lattice(x0, z0 + 1, salt);
  const d = lattice(x0 + 1, z0 + 1, salt);
  return (a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz) * 2 - 1;
}

// ---- High ground ------------------------------------------------------------

// The forms of a mountain, as peaks: way from the centre (degrees, 270 is
// north), distance, reach, height, and how round it is. They stand behind the
// level spot as seen from the default camera.
const FORMS = Object.freeze([
  // A lone horn with two shoulders.
  [[268, 0.52, 0.6, 1.2, 0], [217, 0.64, 0.42, 0.56, 0.15], [323, 0.66, 0.4, 0.46, 0.2]],
  // Twins with a saddle between them.
  [[232, 0.58, 0.5, 0.86, 0], [306, 0.56, 0.54, 1.1, 0]],
  // A long crest.
  [[211, 0.68, 0.38, 0.54, 0.1], [240, 0.58, 0.45, 0.86, 0], [282, 0.56, 0.48, 1.0, 0], [322, 0.67, 0.4, 0.62, 0.1]],
  // A crag that leans to one side.
  [[228, 0.56, 0.56, 1.16, 0], [286, 0.6, 0.46, 0.72, 0.1], [325, 0.69, 0.36, 0.42, 0.3]],
  // A high table with a broken edge.
  [[298, 0.55, 0.58, 0.86, 0.6], [240, 0.6, 0.44, 0.68, 0.3], [211, 0.71, 0.34, 0.38, 0.4]],
  // Old round domes.
  [[256, 0.56, 0.6, 0.72, 0.9], [314, 0.63, 0.46, 0.56, 0.9], [213, 0.69, 0.38, 0.4, 0.9]],
]);
export const HILL_FORMS = FORMS.length;

// Neighbours never share a form: along every side q - r changes by one or
// two, so the three groups never meet themselves.
export function hillForm(q, r) {
  const group = (((q - r) % 3) + 3) % 3;
  return group + (cellHash(q, r, 221) < 0.5 ? 0 : 3);
}

// The mountain of a hex: { x, z, reach, height, round, ribs, phase } per peak,
// from the hex centre. Every hex turns, stretches and shifts its form a little.
export function peaksOf(q, r) {
  const turn = (cellHash(q, r, 222) - 0.5) * 34;
  const tall = 0.84 + cellHash(q, r, 223) * 0.32;
  return FORMS[hillForm(q, r)].map(([deg, dist, reach, height, round], i) => {
    const own = salt => cellHash(q, r, salt + i) - 0.5;
    const a = ((deg + turn + own(240) * 18) * Math.PI) / 180;
    const far = dist + own(244) * 0.1;
    return { x: Math.cos(a) * far, z: Math.sin(a) * far, reach: reach * (1 + own(248) * 0.16), height: height * tall * (1 + own(252) * 0.24), round, ribs: 3 + ((i + Math.floor(cellHash(q, r, 224) * 3)) % 3), phase: cellHash(q, r, 225 + i) * TAU };
  });
}

// Height of the peaks over the level spot, at (dx, dz) from the hex centre.
function mountain(peaks, dx, dz, rough) {
  let h = 0;
  for (const p of peaks) {
    const x = dx - p.x;
    // Steeper to the south, where it is seen from: the foot is one line and not a bay.
    const z = (dz - p.z) * (dz > p.z ? 1.35 : 1);
    const d = Math.sqrt(x * x + z * z);
    if (d >= p.reach * 1.25) continue;
    // Ribs run down the sides.
    const rib = 1 + 0.26 * (1 - p.round) * Math.cos(Math.atan2(z, x) * p.ribs + p.phase);
    const t = 1 - (d / p.reach) * rib + rough * 0.08;
    if (t <= 0) continue;
    const cone = t * (0.62 + 0.38 * t);
    const dome = 1 - (1 - Math.min(1, t)) ** 2.2;
    h = Math.max(h, p.height * (cone + (dome * 0.86 - cone) * p.round));
  }
  return h;
}

// ---- Colours ------------------------------------------------------------------

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const SAND = rgb('#e2c67c');
const WET_SAND = rgb('#a98f62');
const ROCK = [rgb('#8d8272'), rgb('#57504a')];
const SNOW = rgb('#eef3f7');
// Between the peaks there is grass: all of it grey, the foot of a mountain looked
// like the mouth of a cave.
const TURF = rgb('#86a552');
const DUNE = rgb('#ddba64');
const BANK = rgb('#4f7f43');
// A second tone each terrain wanders to.
const SECOND = { plains: rgb('#8fb552'), forest: rgb('#2f6a35'), desert: rgb('#c39a3c'), hill: rgb('#8d9a5e') };

function mixInto(c, to, t) {
  c[0] += (to[0] - c[0]) * t;
  c[1] += (to[1] - c[1]) * t;
  c[2] += (to[2] - c[2]) * t;
}

// Distance from a point to the nearest of some courses.
function nearestRiver(list, x, z) {
  let best = Infinity;
  for (const { points } of list) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (Math.abs(a.x - x) > 0.6 || Math.abs(a.z - z) > 0.6) continue;
      const ux = b.x - a.x;
      const uz = b.z - a.z;
      const t = clamp(((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz || 1), 0, 1);
      best = Math.min(best, Math.hypot(x - a.x - ux * t, z - a.z - uz * t));
    }
  }
  return best;
}

// ---- What the viewer knows of the land ------------------------------------------

const sideOf = i => EDGE_DIRS.findIndex(([q, r]) => q === HEX_DIRS[i][0] && r === HEX_DIRS[i][1]);

// Reads a FrameModel for createGround: { signature, factsOf, isField }. The
// signature changes when factsOf could give another answer.
export function groundOf(frame) {
  const cityKeys = new Set(frame.cities.map(c => key(c.q, c.r)));
  const level = new Set([...cityKeys, ...(frame.camps || []).map(c => key(c.q, c.r)), ...(frame.places || []).filter(p => p.kind !== 'bridge').map(p => key(p.q, p.r))]);
  const workAt = (q, r) => frame.works?.get(key(q, r)) || '';
  const isField = (q, r) => workAt(q, r).includes('f');
  const isRoad = (q, r) => workAt(q, r).includes('r');
  return {
    signature: `${frame.ownerSignature}|${(frame.fogSignature || '').replace(/s/g, 'v')}|${frame.worksSignature || ''}|${[...level].join(';')}`,
    isField,
    factsOf(q, r) {
      if (frame.fog && fogStatus(frame.fog, q, r) === 'unknown') return null;
      return {
        owner: frame.mapByKey?.[key(q, r)]?.owner,
        site: level.has(key(q, r)) || isField(q, r) || workAt(q, r).includes('m'),
        road: isRoad(q, r),
        roads: isRoad(q, r) ? roadLinks(q, r, isRoad, (a, b) => cityKeys.has(key(a, b))).map(sideOf) : [],
      };
    },
  };
}

// ---- The land ------------------------------------------------------------------

// cells: every hex of the board, { q, r, terrain }. rings: triangles along each
// side of a hex. mountains: false leaves the high ground level, for a view that
// draws the mountains itself. The land is empty until update() says what is
// known.
export function createGround(cells, { rings = 8, mountains = true } = {}) {
  const grid = makeGrid(rings);
  const spots = new Map();
  for (const cell of cells) {
    const { x, z } = cellPosition3d(cell.q, cell.r);
    spots.set(key(cell.q, cell.r), { q: cell.q, r: cell.r, x, z, terrain: cell.terrain, near: [], state: '', known: false, land: false, look: null, mesh: null });
  }
  for (const s of spots.values()) s.near = EDGE_DIRS.map(([dq, dr]) => spots.get(key(s.q + dq, s.r + dr)) || null);
  const found = [0, 0, 0, 0, 0, 0];
  const at = { height: 0, relief: 0, sea: 0 };
  const colour = [0, 0, 0];
  let courses = [];

  // Everything about one known land hex that shapes it.
  function lookOf(spot, { owner, site, roads }) {
    const { q, r, terrain } = spot;
    const style = terrainStyle(terrain);
    const main = rgb(cellColor({ terrain, owner }));
    const second = [...SECOND[terrain] || SECOND.plains];
    const untinted = rgb(style.color);
    const plain = { hill: TURF, desert: DUNE }[terrain] || untinted;
    for (let i = 0; i < 3; i++) main[i] = clamp(plain[i] + main[i] - untinted[i], 0, 1);
    // The second tone carries the owner's tint as well.
    for (let i = 0; i < 3; i++) second[i] = clamp(second[i] + main[i] - plain[i], 0, 1);
    return {
      top: style.top,
      terrain,
      main,
      second,
      light: 0.95 + cellHash(q, r, 7) * 0.1,
      pad: site ? PAD_SITE : terrain === 'hill' ? PAD_HILL : PAD,
      peaks: mountains && terrain === 'hill' ? peaksOf(q, r) : null,
      rocky: terrain === 'hill',
      dune: cellHash(q, r, 226) * 0.7 - 0.35,
      streams: [],
      roads: roads.map(i => {
        const [dq, dr] = EDGE_DIRS[i];
        const p = cellPosition3d(dq, dr);
        const len = Math.hypot(p.x, p.z);
        return { x: p.x / len, z: p.z / len };
      }),
    };
  }

  // Relief of one hex over its level spot at (dx, dz) from its centre.
  function reliefOf(look, dx, dz, x, z) {
    let free = smooth(look.pad[0], look.pad[1], Math.sqrt(dx * dx + dz * dz));
    if (free <= 0) return 0;
    // A road cuts its way through, and so does a river.
    for (const road of look.roads) {
      const along = dx * road.x + dz * road.z;
      if (along > 0) free = Math.min(free, smooth(0.15, 0.42, Math.abs(dx * road.z - dz * road.x)));
    }
    if (look.streams.length) free = Math.min(free, smooth(0.07, 0.34, nearestRiver(look.streams, x, z)));
    if (look.peaks) return (mountain(look.peaks, dx, dz, noise(x * 4.3, z * 4.3, 5)) + 0.02 * noise(x * 2.2, z * 2.2, 6)) * free;
    if (look.terrain === 'desert') {
      const turn = x * Math.sin(look.dune) + z * Math.cos(look.dune);
      const wave = Math.sin(turn * 7.5 + noise(x, z, 8) * 2.4);
      return (0.026 * wave * Math.abs(wave) + 0.02 * noise(x * 1.7, z * 1.7, 9)) * free;
    }
    return 0.03 * noise(x * 1.9, z * 1.9, 10) * free;
  }

  // Fills `at` (and `colour`) for a point in or next to a hex. near: the sides
  // (as bits) with a hex behind them close enough to matter here.
  function sample(spot, x, z, near, wantColour) {
    // The sides wander a little, so the land does not look cut by a ruler.
    const wx = x + WANDER * noise(x * 2.1, z * 2.1, 1);
    const wz = z + WANDER * noise(x * 2.1, z * 2.1, 2);
    let total = 0;
    let landTotal = 0;
    let height = 0;
    let relief = 0;
    let sea = 0;
    let edge = 1;
    let r = 0;
    let g = 0;
    let b = 0;
    let rock = 0;
    let light = 0;
    const patch = wantColour ? noise(x * 1.3, z * 1.3, 3) * 0.6 + noise(x * 4.1, z * 4.1, 4) * 0.4 : 0;
    // What the wind does to sand: long, all one way, thin at the ends.
    const drift = wantColour ? noise(x * 0.62 + z * 0.5, z * 3.1 - x * 0.9, 13) * 0.75 + noise(x * 1.6, z * 6.4 - x * 1.8, 14) * 0.25 : 0;
    for (let i = -1; i < 6; i++) {
      if (i >= 0 && !(near & (1 << i))) continue;
      const s = i < 0 ? spot : spot.near[i];
      if (!s || !s.known) {
        const c = s || { x: spot.x + EDGE_X[i], z: spot.z + EDGE_Z[i] };
        edge = Math.min(edge, hexDistance(x - c.x, z - c.z));
        continue;
      }
      const d = hexDistance(wx - s.x, wz - s.z);
      if (d >= BLEND) continue;
      const w = 1 - smooth(-BLEND, BLEND, d);
      total += w;
      if (!s.land) {
        sea += w;
        height += w * SEABED;
        continue;
      }
      const look = s.look;
      const up = reliefOf(look, x - s.x, z - s.z, x, z);
      landTotal += w;
      height += w * (look.top + up);
      relief += w * up;
      if (wantColour) {
        const t = look.terrain === 'desert' ? smooth(0.12, 0.3, drift) : smooth(-0.15, 0.75, patch);
        r += w * (look.main[0] + (look.second[0] - look.main[0]) * t);
        g += w * (look.main[1] + (look.second[1] - look.main[1]) * t);
        b += w * (look.main[2] + (look.second[2] - look.main[2]) * t);
        light += w * look.light;
        if (look.rocky) rock += w;
      }
    }
    if (total <= 0) {
      at.height = SEABED;
      at.relief = 0;
      at.sea = 1;
      return;
    }
    at.height = height / total + 0.012 * (sea / total) * noise(x * 6, z * 6, 11);
    // Off the known land: down, under the full cover of the fog sheet.
    if (edge < 0.08) at.height -= 0.6 * (1 - Math.max(0, edge) / 0.08);
    at.relief = relief / total;
    at.sea = sea / total;
    if (!wantColour) return;
    if (landTotal <= 0) {
      colour[0] = WET_SAND[0];
      colour[1] = WET_SAND[1];
      colour[2] = WET_SAND[2];
      return;
    }
    const k = 1 / landTotal;
    colour[0] = r * k;
    colour[1] = g * k;
    colour[2] = b * k;
    const fine = noise(x * 7.3, z * 7.3, 12);
    if (rock > 0) {
      const high = at.relief + 0.03 * fine;
      const share = rock * k;
      const bare = smooth(0.05, 0.2, high) * share;
      mixInto(colour, ROCK[0], bare * 0.85);
      mixInto(colour, ROCK[1], bare * smooth(-0.2, 0.6, fine) * 0.75);
      mixInto(colour, SNOW, smooth(0.52, 0.6, high + 0.07 * fine) * share);
    }
    mixInto(colour, SAND, smooth(0.015, 0.085, at.sea + 0.022 * fine));
    mixInto(colour, WET_SAND, smooth(0.1, 0.055, at.height) * smooth(0.02, 0.1, at.sea) * 0.8);
    const shade = (light * k) * (1 + 0.035 * fine);
    colour[0] *= shade;
    colour[1] *= shade;
    colour[2] *= shade;
  }

  // Shapes one hex: heights, normals and colours of its grid, and the
  // triangles that reach out of the sea. sides: the ones (as bits) behind which
  // something changed, or WHOLE when the hex itself did. A hex reaches only a
  // little way into the next one, so the points further in stay as they were.
  function shape(spot, sides = WHOLE) {
    const n = grid.count;
    const whole = !spot.mesh || sides >= WHOLE;
    const mesh = spot.mesh || (spot.mesh = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), color: new Float32Array(n * 3), slope: new Float32Array(grid.rim.length * 2), triangles: null, peak: 0 });
    const { position, normal, color, slope } = mesh;
    normal.fill(0);
    const water = spot.look?.streams || [];
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      if (!whole && !(grid.behind[i] & sides)) continue;
      const x = spot.x + grid.x[i];
      const z = spot.z + grid.z[i];
      sample(spot, x, z, grid.behind[i], true);
      if (water.length) {
        const bank = smooth(0.2, 0.05, nearestRiver(water, x, z));
        if (bank > 0) mixInto(colour, BANK, bank * 0.55 * (1 - smooth(0.02, 0.1, at.sea)));
      }
      // Rounded, so both hexes of a side get the very same corner points.
      position[o] = Math.round(x * 4096) / 4096;
      position[o + 1] = Math.round(at.height * 4096) / 4096;
      position[o + 2] = Math.round(z * 4096) / 4096;
      // The renderers light it in linear values.
      for (let c = 0; c < 3; c++) color[o + c] = colour[c] <= 0.04045 ? colour[c] / 12.92 : ((colour[c] + 0.055) / 1.055) ** 2.4;
    }
    const live = [];
    let peak = WATER_Y;
    for (let t = 0; t < grid.triangles.length; t += 3) {
      const a = grid.triangles[t];
      const b = grid.triangles[t + 1];
      const c = grid.triangles[t + 2];
      const ax = position[a * 3];
      const ay = position[a * 3 + 1];
      const az = position[a * 3 + 2];
      const bx = position[b * 3] - ax;
      const by = position[b * 3 + 1] - ay;
      const bz = position[b * 3 + 2] - az;
      const cx = position[c * 3] - ax;
      const cy = position[c * 3 + 1] - ay;
      const cz = position[c * 3 + 2] - az;
      const nx = by * cz - bz * cy;
      const ny = bz * cx - bx * cz;
      const nz = bx * cy - by * cx;
      for (let k = 0; k < 3; k++) {
        const v = grid.triangles[t + k] * 3;
        normal[v] += nx;
        normal[v + 1] += ny;
        normal[v + 2] += nz;
      }
      const high = Math.max(ay, ay + by, ay + cy);
      if (high > WATER_Y - 0.015) live.push(a, b, c);
      if (high > peak) peak = high;
    }
    // On the rim the neighbours count too: measured, so both hexes agree.
    const high = (x, z, near) => {
      sample(spot, x, z, near, false);
      return Math.max(at.height, -0.05);
    };
    for (let k = 0; k < grid.rim.length; k++) {
      const i = grid.rim[k];
      if (whole || grid.behind[i] & sides) {
        const x = spot.x + grid.x[i];
        const z = spot.z + grid.z[i];
        const near = grid.behind[i];
        slope[k * 2] = high(x - RIM_STEP, z, near) - high(x + RIM_STEP, z, near);
        slope[k * 2 + 1] = high(x, z - RIM_STEP, near) - high(x, z + RIM_STEP, near);
      }
      normal[i * 3] = slope[k * 2];
      normal[i * 3 + 1] = RIM_STEP * 2;
      normal[i * 3 + 2] = slope[k * 2 + 1];
    }
    for (let o = 0; o < n * 3; o += 3) {
      const l = Math.hypot(normal[o], normal[o + 1], normal[o + 2]) || 1;
      normal[o] /= l;
      normal[o + 1] /= l;
      normal[o + 2] /= l;
    }
    mesh.triangles = live;
    mesh.peak = peak;
  }

  return {
    grid,
    // factsOf(q, r) -> null for an unknown hex, else { owner, site, road, roads }:
    // site is true where something needs the whole hex level (a city, a farm,
    // a mine, a camp), road where there is one, and roads the sides (EDGE_DIRS)
    // it leaves by.
    // Reshapes only what changed and returns those hexes: { q, r, x, z, mesh },
    // mesh null where no land shows.
    update(factsOf) {
      const changed = new Set();
      for (const s of spots.values()) {
        const facts = factsOf(s.q, s.r);
        const state = facts ? `${facts.owner || ''}|${facts.site ? 1 : 0}|${facts.roads.join('')}` : '?';
        if (state === s.state) continue;
        s.state = state;
        s.known = !!facts;
        s.land = s.known && s.terrain !== 'water';
        s.look = s.land ? lookOf(s, facts) : null;
        changed.add(s);
      }
      if (!changed.size) return [];
      // What to shape again: a hex that changed, whole; one next to it, only
      // behind the side they share.
      const redo = new Map();
      const touch = s => {
        redo.set(s, WHOLE);
        for (const n of s.near) if (n && redo.get(n) !== WHOLE) redo.set(n, (redo.get(n) || 0) | (1 << n.near.indexOf(s)));
      };
      for (const s of changed) touch(s);
      const before = new Map(courses.map(c => [c.id, c]));
      const rivers = riversOf(cells, (q, r) => spots.get(key(q, r)).known);
      const lines = riverCourses(rivers);
      const moved = [];
      courses = rivers.map((river, i) => {
        const id = JSON.stringify(river);
        const course = before.get(id) || { id, points: lines[i], keys: new Set(river.hexes.map(h => key(h.q, h.r))) };
        if (!before.delete(id)) moved.push(course);
        return course;
      });
      for (const { keys } of [...moved, ...before.values()]) {
        for (const k of keys) touch(spots.get(k));
      }
      for (const s of redo.keys()) if (s.look) s.look.streams = courses.filter(c => c.keys.has(key(s.q, s.r)));
      const out = [];
      for (const [s, sides] of redo) {
        const shows = s.known && (s.land || s.near.some(n => n?.land));
        if (!shows && !s.mesh) continue;
        if (shows) shape(s, sides);
        else s.mesh = null;
        out.push(s);
      }
      return out;
    },
    // Height of the drawn surface (the sea included) at a point.
    heightAt(x, z) {
      const h = hexAtPoint(x, z);
      const s = spots.get(key(h.q, h.r));
      if (!s?.mesh) return WATER_Y;
      const [a, b, c, u, v, w] = grid.locate(x - s.x, z - s.z, found);
      const { position } = s.mesh;
      return Math.max(WATER_Y, position[a * 3 + 1] * u + position[b * 3 + 1] * v + position[c * 3 + 1] * w);
    },
    // The highest point of a hex.
    peakOf(q, r) {
      return spots.get(key(q, r))?.mesh?.peak ?? WATER_Y;
    },
    // How far the nearest river of the hex under a point is.
    riverAt(x, z) {
      const h = hexAtPoint(x, z);
      const streams = spots.get(key(h.q, h.r))?.look?.streams;
      return streams?.length ? nearestRiver(streams, x, z) : Infinity;
    },
    spots: () => spots.values(),
    // Courses of the rivers known so far: [{ points }] (rivers.js).
    rivers: () => courses,
  };
}

const EDGE_X = EDGE_DIRS.map(([dq, dr]) => cellPosition3d(dq, dr).x);
const EDGE_Z = EDGE_DIRS.map(([dq, dr]) => cellPosition3d(dq, dr).z);

// The points and triangles of one hex, relative to its centre: a lattice along
// two of its corners.
function makeGrid(n) {
  const x = [];
  const z = [];
  const index = new Map();
  const rim = [];
  for (let a = -n; a <= n; a++) {
    for (let b = Math.max(-n, -a - n); b <= Math.min(n, n - a); b++) {
      index.set(a * 64 + b, x.length);
      if (Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)) === n) rim.push(x.length);
      x.push((HEX_INRADIUS * (a + b)) / n);
      z.push((0.5 * (b - a)) / n);
    }
  }
  const id = (a, b) => index.get(a * 64 + b);
  // For each point, the sides (as bits) behind which a change is felt here.
  const reach = BLEND + WANDER * Math.SQRT2 + RIM_STEP + 1e-6;
  const behind = Uint8Array.from(x, (_, i) => EDGE_DIRS.reduce((bits, _dir, k) => bits | (hexDistance(x[i] - EDGE_X[k], z[i] - EDGE_Z[k]) < reach ? 1 << k : 0), 0));
  // Just past the rim: the nearest point of the hex.
  const nearest = (a, b) => {
    let k = id(a, b);
    for (let c = 1; k === undefined && c < 4; c++) k = id(a - Math.sign(a) * c, b) ?? id(a, b - Math.sign(b) * c) ?? id(a - Math.sign(a) * c, b - Math.sign(b) * c);
    return k ?? id(0, 0);
  };
  const triangles = [];
  for (let a = -n; a <= n; a++) {
    for (let b = -n; b <= n; b++) {
      const p = id(a, b);
      const right = id(a + 1, b);
      const up = id(a, b + 1);
      const far = id(a + 1, b + 1);
      if (right === undefined || up === undefined) continue;
      if (p !== undefined) triangles.push(p, up, right);
      if (far !== undefined) triangles.push(right, up, far);
    }
  }
  return {
    count: x.length,
    x,
    z,
    rim,
    behind,
    triangles,
    // The triangle under (dx, dz) from the centre: fills `out` with its three
    // points and their weights.
    locate(dx, dz, out) {
      const sum = (dx / HEX_INRADIUS) * n;
      const diff = dz * 2 * n;
      const a = (sum - diff) / 2;
      const b = (sum + diff) / 2;
      const a0 = Math.floor(a);
      const b0 = Math.floor(b);
      const fa = a - a0;
      const fb = b - b0;
      out[1] = nearest(a0 + 1, b0);
      out[2] = nearest(a0, b0 + 1);
      if (fa + fb <= 1) {
        out[0] = nearest(a0, b0);
        out[3] = 1 - fa - fb;
        out[4] = fa;
        out[5] = fb;
      } else {
        out[0] = nearest(a0 + 1, b0 + 1);
        out[3] = fa + fb - 1;
        out[4] = 1 - fb;
        out[5] = 1 - fa;
      }
      return out;
    },
  };
}

// ---- The sea ---------------------------------------------------------------------

// How far the sea reaches from the known land, for its colour and the foam: a
// small grid over the board, two bytes per point: 0 at the shore to 255 at
// SEA_REACH hex radii or more, and 255 on the board. Unknown hexes count as
// open sea.
export const SEA_REACH = 1.7;
const SEA_PER_UNIT = 6;
const NO_SHORES = new Set();
export function createSeaField(cells) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { q, r } of cells) {
    const { x, z } = cellPosition3d(q, r);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  minX -= 1.5;
  minZ -= 1.5;
  const spanX = maxX + 1.5 - minX;
  const spanZ = maxZ + 1.5 - minZ;
  const width = Math.ceil(spanX * SEA_PER_UNIT);
  const height = Math.ceil(spanZ * SEA_PER_UNIT);
  const kx = width / spanX;
  const kz = height / spanZ;
  const data = new Uint8Array(width * height * 2);
  for (let o = 0; o < data.length; o += 2) data[o] = 255;
  // Runs over the points of the grid that lie in a hex.
  const each = ({ x: cx, z: cz }, visit) => {
    const j1 = Math.ceil((cz + 1 - minZ) * kz - 0.5);
    for (let j = Math.ceil((cz - 1 - minZ) * kz - 0.5); j < j1; j++) {
      const z = minZ + ((j + 0.5) / height) * spanZ;
      const half = Math.min(HEX_INRADIUS, (1 - Math.abs(z - cz)) * Math.sqrt(3));
      const i1 = Math.ceil((cx + half - minX) * kx - 0.5);
      for (let i = Math.ceil((cx - half - minX) * kx - 0.5); i < i1; i++) visit((j * width + i) * 2, minX + ((i + 0.5) / width) * spanX, z);
    }
  };
  for (const { q, r } of cells) each(cellPosition3d(q, r), o => { data[o + 1] = 255; });
  const told = new Map(); // hex -> the shores its points were measured from
  return {
    minX, minZ, spanX, spanZ, width, height, data,
    // changed: the hexes of a ground that were reshaped. Returns the ones
    // around them where the sea is now another distance from the land.
    update(changed) {
      const out = new Set();
      const near = new Set();
      for (const s of changed) for (const n of [s, ...s.near]) if (n) for (const m of [n, ...n.near]) if (m) near.add(m);
      for (const s of near) {
        // Known land up to two hexes away; for land, itself.
        const shores = new Set();
        if (s.land) shores.add(s);
        else if (s.known) for (const n of [s, ...s.near]) if (n?.known) for (const m of [n, ...n.near]) if (m?.land) shores.add(m);
        const before = told.get(s) || NO_SHORES;
        if (before.size === shores.size && [...shores].every(m => before.has(m))) continue;
        told.set(s, shores);
        each(s, (o, x, z) => {
          let d = SEA_REACH;
          for (const m of shores) d = Math.min(d, hexDistance(x - m.x, z - m.z));
          const value = Math.round((clamp(d, 0, SEA_REACH) / SEA_REACH) * 255);
          if (data[o] !== value) out.add(s);
          data[o] = value;
        });
      }
      return out;
    },
  };
}

// What a city can build, made of plain shapes: each building has one thing that
// moves on its own (a sack on a pulley, a wheel, an awning) and goes up behind
// a scaffold while it is built.

import * as THREE from 'three';
import { ball, box, cone, CUT, gable, piece, pivot, rad, ring, smoke, solid, TAU, tube } from './hecho.js';
import { chance, smooth, swing, wave } from './gestos.js';

const WALL = '#d8cbae';
const STONE = '#a9a294';
const WOOD = '#8a5a34';
const TILE = '#3b6fb5';
const DARK = '#2a211a';
const STRAW = '#d9b04a';
const PAPER = '#efe6d0';
const STEEL = '#9aa4ab';
const RED = '#c8452b';
const GREEN = '#4f8a5c';
const LIGHT = '#ffe28a';
const SACK = '#dcc49a';
const GRASS = '#7da05a';

const sides = [-1, 1];
const UPRIGHT = [Math.PI / 2, 0, 0];
const plot = (color = GRASS) => piece(tube(0.62, 0.66, 0.06, 6), color, [0, -0.03, 0], { turn: [0, Math.PI / 6, 0] });

// A tied sack of grain that stands at (x, y, z).
const sackPieces = (x, y, z, size) => [
  piece(tube(0.06, 0.115, 0.13, 7), SACK, [x, y + 0.065 * size, z], { size: [size, size, size * 0.85] }),
  piece(tube(0.062, 0.03, 0.035, 7), SACK, [x, y + 0.155 * size, z], { size: [size, size, size] }),
  piece(tube(0.045, 0.045, 0.022, 7), RED, [x, y + 0.136 * size, z], { size: [size, size, size] }),
];

// Each builder adds its meshes to `site` and returns what moves, as move(seconds).
const cut = { cut: true };
const lamp = { cut: true, glow: true };

const BUILDERS = {
  granary(site) { // A wooden silo; a sack goes up and down on the pulley.
    solid(site, [
      piece(tube(0.24, 0.26, 0.5, 12), WOOD, [-0.1, 0.27, 0]),
      ...[0.12, 0.3, 0.46].map(y => piece(tube(0.272 - y * 0.04, 0.274 - y * 0.04, 0.032, 12), DARK, [-0.1, y, 0])),
      piece(cone(0.36, 0.34, 12), STRAW, [-0.1, 0.69, 0]),
      piece(box(0.14, 0.2, 0.04), DARK, [-0.02, 0.13, 0.245]),
      piece(box(0.42, 0.035, 0.035), WOOD, [0.22, 0.62, 0.12]),
      ...sackPieces(0.31, 0, 0.3, 1),
      ...sackPieces(0.12, 0, 0.42, 0.85),
    ], cut);
    const rope = solid(site, [piece(box(0.014, 1, 0.014), DARK)], { at: [0.4, 0.4, 0.12], ...cut });
    const sack = solid(site, sackPieces(0, -0.1, 0, 0.9), { at: [0.4, 0.3, 0.12], ...cut });
    return t => {
      const y = 0.33 + 0.17 * wave(t, 3.4);
      sack.position.y = y;
      sack.rotation.z = wave(t, 1.7) * 0.12;
      rope.scale.y = 0.62 - y;
      rope.position.y = (0.62 + y) / 2;
    };
  },
  walls(site) { // A gate between two towers, a banner and a lantern on its round.
    solid(site, [
      ...[-0.33, 0.33].flatMap(x => [
        piece(tube(0.15, 0.17, 0.62, 8), STONE, [x, 0.31, 0]),
        piece(tube(0.19, 0.17, 0.08, 8), WALL, [x, 0.64, 0]),
        ...[0, 1, 2, 3, 4, 5].map(i => piece(box(0.07, 0.07, 0.05), WALL, [x + Math.sin(i * TAU / 6) * 0.165, 0.71, Math.cos(i * TAU / 6) * 0.165], { turn: [0, i * TAU / 6, 0] })),
      ]),
      piece(box(0.44, 0.44, 0.16), STONE, [0, 0.22, 0]),
      ...[-0.15, 0, 0.15].map(x => piece(box(0.09, 0.08, 0.16), WALL, [x, 0.48, 0])),
      piece(box(0.22, 0.28, 0.02), DARK, [0, 0.14, 0.085]),
      ...[-0.06, 0, 0.06].map(x => piece(box(0.014, 0.28, 0.02), STEEL, [x, 0.14, 0.1])),
    ], cut);
    const banner = pivot(site, 0, 0.44, 0.1);
    const cloth = solid(banner, [piece(box(0.13, 0.24, 0.012), TILE)], { at: [0, -0.1, 0], ...cut });
    const lantern = solid(site, [piece(ball(0.045, 8, 6), LIGHT)], { at: [0, 0.56, 0.02], ...lamp });
    return t => {
      banner.rotation.x = wave(t, 2.8) * 0.12 - 0.08;
      cloth.rotation.y = wave(t, 1.4) * 0.15;
      lantern.position.set(wave(t, 5) * 0.2, 0.57 + Math.abs(wave(t, 1.25)) * 0.015, 0.02);
    };
  },
  library(site) { // Columns and a pediment; an enormous book turns its pages on the roof.
    solid(site, [
      piece(box(0.8, 0.06, 0.56), STONE, [0, 0.03, 0]),
      piece(box(0.62, 0.36, 0.38), WALL, [0, 0.24, -0.03]),
      ...[-0.3, -0.1, 0.1, 0.3].map(x => piece(tube(0.036, 0.042, 0.36, 8), PAPER, [x, 0.24, 0.22])),
      piece(box(0.78, 0.05, 0.54), PAPER, [0, 0.445, 0]),
      piece(gable(0.5, 0.17, 0.78), TILE, [0, 0.47, 0], { turn: [0, Math.PI / 2, 0] }),
      piece(box(0.13, 0.24, 0.02), DARK, [0, 0.18, 0.165]),
    ], cut);
    const book = pivot(site, 0, 0.7, 0.1);
    book.rotation.x = 0.65;
    solid(book, sides.flatMap(k => [
      piece(box(0.2, 0.02, 0.26), RED, [k * 0.1, 0, 0], { turn: [0, 0, k * 0.25] }),
      piece(box(0.18, 0.03, 0.23), PAPER, [k * 0.095, 0.022, 0], { turn: [0, 0, k * 0.25] }),
    ]), cut);
    const page = pivot(book, 0, 0.03, 0);
    solid(page, [piece(box(0.17, 0.006, 0.22), PAPER, [0.085, 0, 0])], cut);
    return t => {
      page.rotation.z = 0.25 + (Math.PI - 0.5) * smooth((t % 1.9) / 1.1);
      book.position.y = 0.7 + wave(t, 3) * 0.012;
    };
  },
  market(site) { // A striped awning that fills with wind, crates and a pair of scales.
    const stripe = i => (i % 2 ? PAPER : RED);
    solid(site, [
      ...[[-0.36, 0.2], [0.36, 0.2], [-0.36, -0.2], [0.36, -0.2]].map(([x, z]) => piece(box(0.035, 0.5, 0.035), WOOD, [x, 0.25, z])),
      piece(box(0.74, 0.2, 0.28), WOOD, [0, 0.1, 0.04]),
      piece(box(0.78, 0.03, 0.34), WALL, [0, 0.215, 0.04]),
      ...[[-0.24, RED], [-0.13, STRAW], [-0.02, GREEN]].flatMap(([x, color]) => [0, 1].map(k => piece(ball(0.05, 7, 5), color, [x, 0.27 + k * 0.03, 0.08 + k * 0.08]))),
      piece(box(0.018, 0.2, 0.018), DARK, [0.23, 0.32, 0.1]),
    ], cut);
    const strips = [0, 1, 2, 3, 4, 5].map(i => {
      const strip = pivot(site, -0.35 + i * 0.14, 0.62, -0.22);
      solid(strip, [
        piece(box(0.138, 0.025, 0.56), stripe(i), [0, -0.06, 0.27], { turn: [0.26, 0, 0] }),
        piece(box(0.138, 0.1, 0.02), stripe(i), [0, -0.18, 0.55]),
      ], cut);
      return strip;
    });
    const beam = pivot(site, 0.23, 0.41, 0.1);
    solid(beam, [piece(box(0.24, 0.018, 0.018), DARK)], cut);
    const pans = sides.map(k => solid(beam, [piece(tube(0.055, 0.03, 0.025, 10), STRAW)], { at: [k * 0.11, -0.08, 0], ...cut }));
    return t => {
      strips.forEach((strip, i) => { strip.rotation.x = wave(t, 2.6, i * 0.11) * 0.05; });
      beam.rotation.z = wave(t, 3.3) * 0.2;
      for (const pan of pans) pan.rotation.z = -beam.rotation.z;
    };
  },
  workshop(site) { // A smoking chimney and a brass gear that turns.
    solid(site, [
      piece(box(0.52, 0.32, 0.42), WALL, [-0.04, 0.16, 0]),
      piece(gable(0.6, 0.24, 0.52), TILE, [-0.04, 0.32, 0]),
      piece(box(0.12, 0.5, 0.12), RED, [-0.2, 0.52, -0.06]),
      piece(box(0.155, 0.04, 0.155), DARK, [-0.2, 0.78, -0.06]),
      piece(box(0.15, 0.22, 0.02), DARK, [-0.16, 0.11, 0.215]),
      piece(box(0.014, 0.11, 0.03), DARK, [0.06, 0.18, 0.22]),
    ], cut);
    solid(site, [piece(box(0.13, 0.11, 0.02), LIGHT, [0.06, 0.18, 0.215])], lamp);
    const gear = pivot(site, 0.3, 0.2, 0.27);
    solid(gear, [
      piece(tube(0.165, 0.165, 0.06, 16), STRAW, [0, 0, 0], { turn: UPRIGHT }),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => piece(box(0.075, 0.075, 0.06), STRAW, [Math.cos(i * TAU / 8) * 0.185, Math.sin(i * TAU / 8) * 0.185, 0], { turn: [0, 0, i * TAU / 8] })),
      ...[0, 1, 2, 3].map(i => piece(tube(0.034, 0.034, 0.02, 8), DARK, [Math.cos((i + 0.5) * TAU / 4) * 0.095, Math.sin((i + 0.5) * TAU / 4) * 0.095, 0.03], { turn: UPRIGHT })),
      piece(tube(0.035, 0.035, 0.05, 8), RED, [0, 0, 0.03], { turn: UPRIGHT }),
    ], cut);
    const drift = smoke(site, { at: [-0.2, 0.8, -0.06], size: 0.065, rise: 0.24, lean: 0.12, cut: true });
    return t => {
      gear.rotation.z = -t * 0.6;
      drift(t);
    };
  },
  datahall(site) { // Three tall cabinets full of lamps, a fan and a dish that listens.
    const cabinets = [[-0.27, 0.56, 0], [0.02, 0.72, -0.04], [0.31, 0.44, 0.02]];
    solid(site, [
      piece(box(0.98, 0.07, 0.56), STONE, [0.02, 0.035, 0]),
      ...cabinets.flatMap(([x, high, z]) => [
        piece(box(0.25, high, 0.34), TILE, [x, 0.07 + high / 2, z]),
        piece(box(0.19, high - 0.09, 0.02), DARK, [x, 0.07 + high / 2, z + 0.172]),
        piece(box(0.28, 0.035, 0.37), PAPER, [x, 0.085 + high, z]),
      ]),
      piece(tube(0.014, 0.018, 0.2, 6), DARK, [0.31, 0.62, 0.02]),
    ], cut);
    const rows = cabinets.flatMap(([x, high, z]) => Array.from({ length: Math.floor((high - 0.12) / 0.095) }, (_, k) => {
      const y = 0.17 + k * 0.095;
      return [0, 1].map(on => solid(site, [piece(box(on ? 0.15 : 0.05, 0.042, 0.012), on ? LIGHT : STEEL, [on ? 0 : -0.05, 0, 0])], { at: [x, y, z + 0.186], ...lamp }));
    }));
    const dish = pivot(site, 0.31, 0.74, 0.02);
    solid(dish, [
      piece(cone(0.15, 0.08, 14), PAPER, [0, 0, 0.02], { turn: [-Math.PI / 2 - 0.5, 0, 0] }),
      piece(tube(0.008, 0.008, 0.16, 5), DARK, [0, 0.05, 0.1], { turn: [Math.PI / 2 - 0.5, 0, 0] }),
      piece(ball(0.03, 8, 6), RED, [0, 0.09, 0.17]),
    ], cut);
    return t => {
      dish.rotation.y = Math.round(wave(t, 5) * 4) * rad(14);
      rows.forEach(([off, on], i) => {
        const busy = chance(Math.floor(t * 3.2 + i * 0.37), i) > 0.42;
        on.visible = busy;
        off.visible = !busy;
      });
    };
  },
  beacon(site) { // A lighthouse whose lamp turns.
    solid(site, [
      piece(tube(0.13, 0.24, 0.62, 10), PAPER, [0, 0.31, 0]),
      ...[0.16, 0.42].map(y => piece(tube(0.246 - y * 0.177, 0.262 - y * 0.177, 0.09, 10), TILE, [0, y, 0])),
      piece(tube(0.2, 0.17, 0.035, 10), DARK, [0, 0.64, 0]),
      piece(cone(0.15, 0.13, 10), RED, [0, 0.85, 0]),
      piece(box(0.09, 0.15, 0.02), DARK, [0, 0.075, 0.235]),
    ], cut);
    solid(site, [piece(tube(0.09, 0.09, 0.14, 8), LIGHT, [0, 0.72, 0])], lamp);
    const beam = pivot(site, 0, 0.72, 0);
    beam.name = 'beam';
    // Light as a gouge cuts it: rays that open, thinner and shorter toward the edges.
    solid(beam, sides.flatMap(k => [-2, -1, 0, 1, 2].map(i => {
      const long = 0.5 - Math.abs(i) * 0.08 - (i % 2 ? 0.05 : 0);
      const way = i * 0.14;
      return piece(tube(0.021 - Math.abs(i) * 0.002, 0.004, long, 4), '#fff0b8', [k * Math.cos(way) * (0.15 + long / 2), Math.sin(way) * (0.15 + long / 2), 0], { turn: [0, 0, k > 0 ? way - Math.PI / 2 : Math.PI / 2 - way] });
    })), lamp).name = 'beam';
    return t => { beam.rotation.y = t * 0.9; };
  },
};

export const BUILDINGS = Object.freeze(Object.keys(BUILDERS));

// The scaffold goes up one floor at a time and the hammer works at the edge of
// what is already built.
const FLOOR = 0.25;
function scaffold(site) {
  const floors = [0, 1, 2].map(i => {
    const y = i * FLOOR;
    return solid(site, [
      ...[[-0.46, 0.34], [-0.46, -0.36], [0.46, -0.36]].map(([x, z]) => piece(box(0.028, FLOOR, 0.028), WOOD, [x, y + FLOOR / 2, z])),
      piece(box(0.95, 0.024, 0.03), WOOD, [0, y + FLOOR, -0.36]),
      piece(box(0.03, 0.024, 0.72), WOOD, [-0.46, y + FLOOR, 0]),
      piece(box(0.98, 0.024, 0.026), WOOD, [0, y + FLOOR / 2, -0.36], { turn: [0, 0, i % 2 ? -0.25 : 0.25] }),
    ]);
  });
  const hammer = pivot(site, 0.16, 0, 0.3);
  solid(hammer, [
    piece(box(0.035, 0.27, 0.035), STRAW, [0, 0.13, 0]),
    piece(box(0.2, 0.1, 0.1), '#d3dade', [0, 0.28, 0]),
  ]);
  return (t, built) => {
    floors.forEach((floor, i) => { floor.visible = built >= i * 0.36 - 0.01; });
    const blow = swing(t, 0.95);
    hammer.position.y = 0.06 + built * 0.42;
    hammer.rotation.z = 0.15 + blow.lift * 0.9;
  };
}

/** What a building is made of, whole and at rest, with nothing around it: for the board (caserio3d.js). */
export function siteOf(id) {
  const site = new THREE.Group();
  BUILDERS[id](site)(0);
  return site;
}

/** The portrait of a building: { group, frame, pose(mood, seconds, progress) }. */
export function building(id) {
  const group = new THREE.Group();
  const site = pivot(group);
  solid(site, [plot(id === 'datahall' ? '#7b858c' : GRASS)]);
  const move = BUILDERS[id](site);
  const works = pivot(site);
  const raise = scaffold(works);
  const tall = id === 'workshop';
  return {
    group,
    frame: { at: [0, tall ? 0.52 : 0.38, 0], half: tall ? 0.69 : 0.58, fov: 22, yaw: 28, pitch: 20 },
    pose(mood, t, progress = 0.4) {
      const built = Math.min(1, Math.max(0, progress));
      works.visible = mood === 'work';
      CUT.constant = works.visible ? 0.12 + built * 0.72 : 99;
      if (works.visible) raise(t, built);
      move(works.visible ? 0 : t);
    },
  };
}

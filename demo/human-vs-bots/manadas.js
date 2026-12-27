// The portrait of a herd: one animal close by, two behind it. They are the ones
// of the board (bichos.js), bent here by hand, drawing by drawing, instead of by
// a shader. A tame one wears the ribbon of whose it is.

import * as THREE from 'three';
import { beastShape, BENDS } from './bichos.js';
import { ball, box, LIT, piece, pivot, solid, tube } from './hecho.js';
import { bump, chance, shudder, smooth, wave } from './gestos.js';

const RIBBONS = { human: '#2f6bd8', bot: '#d23c2f' };

/** One animal that can be posed: { group, bend({ down, look, step, gait, chew }) }. */
export function poseable(kind, owner = null) {
  const at = BENDS[kind];
  const geometry = beastShape(kind);
  const { position, part, color } = geometry.attributes;
  const rest = position.array.slice();
  const ribbon = new THREE.Color(RIBBONS[owner] || '#ffffff');
  for (let i = 0; i < part.count; i++) if (part.getZ(i) > 0.5) color.setXYZ(i, ribbon.r, ribbon.g, ribbon.b);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, LIT);
  mesh.frustumCulled = false;
  group.add(mesh);
  return {
    group,
    bend({ down = 0, look = 0, step = 0, gait = 0 }) {
      for (let i = 0; i < position.count; i++) {
        let [x, y, z] = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
        const [leg, head, tag] = [part.getX(i), part.getY(i), part.getZ(i)];
        if (tag > 0.5 && !owner) [x, y, z] = [0, at.y, at.z];
        if (leg) {
          const swing = step + (leg > 0 ? 0 : Math.PI);
          const low = Math.max(0, at.hip - y);
          z += Math.sin(swing) * low * 0.62 * gait;
          y += Math.max(0, Math.cos(swing)) * low * 0.3 * gait;
        }
        if (head > 0) {
          const bend = head * down * at.down;
          const [fy, fz] = [y - at.y, z - at.z];
          y = at.y + fy * Math.cos(bend) - fz * Math.sin(bend);
          z = at.z + fy * Math.sin(bend) + fz * Math.cos(bend);
          const turn = head * look;
          const [fx, gz] = [x, z - at.z];
          x = fx * Math.cos(turn) + gz * Math.sin(turn);
          z = at.z - fx * Math.sin(turn) + gz * Math.cos(turn);
        }
        position.setXYZ(i, x, y, z);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}

// How each kind fills its square, and where it stands in it.
const FRAMES = {
  guanaco: { at: [0.02, 0.31, 0.05], half: 0.315, yaw: 34 },
  capybara: { at: [-0.01, 0.15, 0.06], half: 0.215, yaw: 34 },
  rhea: { at: [0.02, 0.34, 0.03], half: 0.335, yaw: 34 },
};
const GROUND = '#7da05a';

/** Every so often it lifts its head and has a look round: 1 grazing, 0 looking. */
const grazing = (t, seed) => {
  const turn = Math.floor(t / 4.2);
  const x = t - turn * 4.2;
  const long = 1.6 + chance(turn, seed) * 1.2;
  return smooth(x / 0.5) * (1 - smooth((x - long) / 0.45));
};

export function herdPortrait(kind, owner = null, seed = 0) {
  const group = new THREE.Group();
  const flock = pivot(group);
  const far = kind === 'capybara' ? 0.75 : 1;
  const beasts = [
    { ...poseable(kind, owner), x: 0, z: 0.03, yaw: 0, size: 1, beat: 0 },
    { ...poseable(kind, owner), x: -0.24 * far, z: -0.34, yaw: 0.7, size: 0.94, beat: 1.7 },
    { ...poseable(kind, owner), x: kind === 'capybara' ? 0.0 : 0.1, z: -0.5, yaw: -0.45, size: 0.66, beat: 3.1 },
  ];
  for (const beast of beasts) {
    beast.group.position.set(beast.x, 0, beast.z);
    beast.group.rotation.y = beast.yaw;
    beast.group.scale.setScalar(beast.size);
    flock.add(beast.group);
  }
  solid(group, [
    piece(tube(0.62, 0.66, 0.05, 9), GROUND, [0, -0.03, -0.12]),
    ...[[-0.3, 0.16], [0.24, 0.2], [0.36, -0.05]].flatMap(([x, z]) => [0, 1, 2].map(i => piece(tube(0, 0.012, 0.09, 3), '#4f8a5c', [x + (i - 1) * 0.02, 0.03, z], { turn: [0, 0, (1 - i) * 0.35] }))),
  ]);
  // What whoever looks after them brings.
  const trough = solid(group, [piece(box(0.2, 0.06, 0.1), '#8a5a34', [0, 0.03, 0]), piece(ball(0.07, 7, 4), '#d9b04a', [0, 0.06, 0], { size: [1.2, 0.5, 0.6] })], { at: [0, 0, kind === 'guanaco' ? 0.33 : 0.31] });
  const { at, half, yaw } = FRAMES[kind];

  return {
    group,
    frame: { at, half, fov: 20, yaw, pitch: 7, deep: 1.2 },
    pose(mood, t) {
      trough.visible = mood === 'work';
      const jump = mood === 'hit' ? Math.abs(Math.sin(t * 9)) * (1 - smooth(t / 1.1)) : mood === 'cheer' ? Math.max(0, wave(t, 0.9)) * 0.35 : 0;
      flock.position.set(mood === 'hit' ? shudder(t) * 0.05 : 0, 0, 0);
      beasts.forEach((beast, i) => {
        const own = t + beast.beat;
        beast.group.visible = mood !== 'weak' || i === 0; // the last one of its herd
        let pose;
        if (mood === 'chosen') pose = { down: 0.12 * bump(t, 0.4, 0.5), look: i ? 0 : 0.42 * smooth(t / 0.25) };
        else if (mood === 'hit') pose = { down: 0, look: 0.5 * shudder(t), step: t * 24, gait: 1 - smooth(t / 1) };
        else if (mood === 'work') pose = { down: i ? grazing(own, seed + i) : 0.62 + 0.07 * wave(t, 0.45), look: 0 };
        else if (mood === 'weak') pose = { down: 0.3 + 0.06 * wave(t, 3), look: 0.35 * Math.sin(Math.floor(t / 1.8) * 2.4) };
        else if (mood === 'fallen') pose = { down: 0.25 * smooth(t / 0.6), look: 0 };
        else {
          const eats = grazing(own, seed + i);
          pose = { down: eats * (0.94 + 0.05 * wave(t, 0.5)), look: (1 - eats) * 0.5 * Math.sin(Math.floor(own / 1.4) * 2.4 + seed) };
        }
        beast.bend(pose);
        const down = mood === 'fallen' && !i ? smooth(t / 0.6) : 0;
        beast.group.position.y = jump * (kind === 'capybara' ? 0.07 : 0.028) * (i ? 0.7 : 1) + 0.004 * wave(own, 2.6);
        beast.group.rotation.set(0, beast.yaw + (mood === 'hit' && i ? smooth(t / 0.4) * 1.2 : 0), down * 1.4);
      });
    },
  };
}

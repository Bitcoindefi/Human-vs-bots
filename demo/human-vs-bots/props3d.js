// Trees, rocks, cacti and scrub on the 3D board: low-poly shapes built in
// code, one instanced mesh per shape. What stands where comes from dressing.js.
// Imported only by render3d.js.

import * as THREE from 'three';
import { dressHex, SHAPES } from './dressing.js';
import { VIEW_SLOPE } from './camera3d.js';
import { EDGE_DIRS, markerSpot } from './scene-layout.js';
import { key } from './hex.js';

const TAU = Math.PI * 2;
const BEHIND = [[0, -1], [1, -1]]; // the two hexes farther from the default camera

// ---- Shapes ----------------------------------------------------------------
// Faces with a brightness at each point; the colour comes with each copy.
// Bark, on a green tree, is a mix that turns the green to brown.
const BARK = [2.4, 0.5, 0.75];

function sculptor() {
  const position = [];
  const color = [];
  const put = (p, c) => {
    position.push(p[0], p[1], p[2]);
    if (Array.isArray(c)) color.push(c[0], c[1], c[2]);
    else color.push(c, c, c);
  };
  const face = (a, b, c, ca, cb = ca, cc = ca) => {
    put(a, ca);
    put(b, cb);
    put(c, cc);
  };
  // Points in a circle. rough: how uneven, always the same way.
  const ring = (x, y, z, radius, sides, { turn = 0, rough = 0, seed = 1 } = {}) => Array.from({ length: sides }, (_, i) => {
    const a = turn + (i / sides) * TAU;
    const k = radius * (1 + rough * Math.sin(seed * 12.9 + i * 4.7));
    return [x + Math.cos(a) * k, y + rough * radius * 0.6 * Math.sin(seed * 3.1 + i * 2.3), z + Math.sin(a) * k];
  });
  return {
    face,
    ring,
    // The hem of a branch: points that hang and notches between them.
    star(x, y, z, radius, points, { turn = 0, seed = 1 } = {}) {
      return Array.from({ length: points * 2 }, (_, i) => {
        const a = turn + (i / (points * 2)) * TAU;
        const k = radius * (i % 2 ? 0.66 : 1 + 0.1 * Math.sin(seed * 12.9 + i * 4.7));
        return [x + Math.cos(a) * k, y + (i % 2 ? 0.035 : 0), z + Math.sin(a) * k];
      });
    },
    // The sides between two rings, or up to a point.
    wall(low, high, dark, light) {
      const n = low.length;
      for (let i = 0; i < n; i++) {
        const a = low[i];
        const b = low[(i + 1) % n];
        if (typeof high[0] === 'number') {
          face(a, high, b, dark, light, dark);
          continue;
        }
        const c = high[i];
        const d = high[(i + 1) % n];
        face(a, c, b, dark, light, dark);
        face(b, c, d, dark, light, light);
      }
    },
    lid(points, shade) {
      for (let i = 1; i < points.length - 1; i++) face(points[0], points[i + 1], points[i], shade);
    },
    // A rough ball, squashed: twenty faces.
    ball(x, y, z, rx, ry, rz, { rough = 0, seed = 1, low = 0.6, high = 1.1 } = {}) {
      const g = new THREE.IcosahedronGeometry(1, 0);
      const p = g.attributes.position;
      const at = i => {
        const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
        const k = 1 + rough * Math.sin(seed * 7.7 + a * 5.1 + b * 8.3 + c * 6.7);
        return { p: [x + a * rx * k, y + b * ry * k, z + c * rz * k], c: low + (high - low) * (b * 0.5 + 0.5) };
      };
      for (let i = 0; i < p.count; i += 3) {
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
        face(a.p, b.p, c.p, a.c, b.c, c.c);
      }
      g.dispose();
    },
    done() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      g.computeVertexNormals();
      g.computeBoundingBox();
      g.computeBoundingSphere();
      return g;
    },
  };
}

const SCULPT = {
  pine(s) {
    s.wall(s.ring(0, -0.05, 0, 0.034, 3), s.ring(0, 0.12, 0, 0.026, 3), BARK, BARK);
    // Three skirts, each one light at its hem and dark where the next covers it: from
    // above that is what tells a pine from a green stone.
    s.wall(s.star(0, 0.09, 0, 0.158, 6, { seed: 1 }), [0.004, 0.36, 0], 1.12, 0.42);
    s.wall(s.star(0, 0.27, 0, 0.122, 6, { seed: 2, turn: 0.5 }), [-0.004, 0.52, 0.004], 1.24, 0.5);
    s.wall(s.star(0, 0.44, 0, 0.082, 5, { seed: 3, turn: 0.2 }), [0, 0.72, 0], 1.32, 1.05);
  },
  leafy(s) {
    s.wall(s.ring(0, -0.05, 0, 0.034, 4), s.ring(0, 0.16, 0, 0.024, 4), BARK, BARK);
    s.ball(0, 0.27, 0, 0.165, 0.15, 0.16, { rough: 0.1, seed: 1, low: 0.5, high: 1.2 });
    s.ball(0.115, 0.2, 0.05, 0.095, 0.085, 0.09, { rough: 0.12, seed: 2, low: 0.5, high: 1.05 });
    s.ball(-0.09, 0.21, -0.07, 0.1, 0.09, 0.1, { rough: 0.12, seed: 3, low: 0.5, high: 1.1 });
  },
  boulder(s) {
    s.ball(0, 0.045, 0, 0.15, 0.105, 0.125, { rough: 0.2, seed: 4, low: 0.6, high: 1.18 });
    s.ball(0.135, 0.015, 0.06, 0.06, 0.05, 0.055, { rough: 0.2, seed: 6, low: 0.65, high: 1.1 });
  },
  shard(s) {
    // [x, z, half width, height, lean]
    for (const [i, [x, z, w, h, lx, lz]] of [[-0.02, -0.02, 0.085, 0.36, 0.055, -0.02], [0.085, 0.04, 0.06, 0.22, 0.05, 0.03], [-0.09, 0.06, 0.05, 0.15, -0.045, 0.025]].entries()) {
      const low = s.ring(x, -0.05, z, w, 5, { rough: 0.16, seed: i + 2, turn: i });
      const high = s.ring(x + lx, h, z + lz, w * 0.42, 5, { rough: 0.3, seed: i + 5, turn: i });
      s.wall(low, high, 0.62, 1.05);
      s.lid(high, 1.25);
    }
  },
  mesa(s) {
    // A step somebody could sit on, and what is left standing on one side of it: with
    // the bands all round it was the stump of a tree.
    const block = (x, z, floors, seed) => {
      let low = s.ring(x, -0.05, z, floors[0][1] * 1.08, 7, { rough: 0.24, seed });
      for (const [y, r, shade] of floors) {
        const high = s.ring(x, y, z, r, 7, { rough: 0.24, seed });
        s.wall(low, high, shade * 0.8, shade);
        low = high;
      }
      s.lid(low, 1.24);
    };
    block(0.035, 0.03, [[0.04, 0.245, 0.8], [0.115, 0.215, 1.02]], 2);
    block(-0.055, -0.035, [[0.13, 0.15, 0.78], [0.2, 0.165, 1.1], [0.3, 0.125, 0.92]], 5);
  },
  cactus(s) {
    const stem = (x, z, y0, y1, r) => {
      const high = s.ring(x, y1 - r, z, r * 0.94, 5);
      s.wall(s.ring(x, y0, z, r, 5), high, 0.62, 1.05);
      s.wall(high, [x, y1, z], 1.05, 1.25);
    };
    stem(0, 0, -0.05, 0.4, 0.04);
    for (const [side, y, top] of [[1, 0.15, 0.31], [-1, 0.21, 0.35]]) {
      const x = side * 0.1;
      const z = side * 0.02;
      // The elbow, then the arm up.
      const from = s.ring(side * 0.02, y, 0, 0.024, 4, { turn: 0.4 });
      const to = s.ring(x, y + 0.02, z, 0.026, 4, { turn: 0.4 });
      s.wall(from, to, 0.7, 0.85);
      stem(x, z, y, top, 0.027);
    }
  },
  // Two feet and a lintel the wind has left, with the light coming through.
  arch(s) {
    const spine = [[-0.31, -0.05, 0.13], [-0.27, 0.16, 0.105], [-0.2, 0.36, 0.1], [-0.05, 0.5, 0.095], [0.12, 0.48, 0.085], [0.24, 0.33, 0.085], [0.28, 0.14, 0.095], [0.31, -0.05, 0.12]];
    const rings = spine.map(([x, y, r], i) => {
      const [a, b] = [spine[Math.max(0, i - 1)], spine[Math.min(spine.length - 1, i + 1)]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nx, ny] = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long];
      return Array.from({ length: 6 }, (_, k) => {
        const t = (k / 6) * TAU;
        const rough = r * (1 + 0.16 * Math.sin(i * 3.7 + k * 2.1));
        return [x + nx * Math.cos(t) * rough, y + ny * Math.cos(t) * rough, Math.sin(t) * rough * 0.92];
      });
    });
    // Bands of harder and softer stone, like the tables.
    for (let i = 0; i < rings.length - 1; i++) s.wall(rings[i], rings[i + 1], i % 2 ? 0.74 : 0.95, i % 2 ? 0.92 : 1.16);
    s.ball(0.2, 0.02, 0.17, 0.075, 0.06, 0.065, { rough: 0.2, seed: 5, low: 0.65, high: 1.1 });
  },
  // An old tree: a trunk one can see and a crown in four masses.
  oak(s) {
    s.wall(s.ring(0, -0.05, 0, 0.085, 6, { rough: 0.2, seed: 2 }), s.ring(0.02, 0.36, 0, 0.05, 6, { rough: 0.1, seed: 2 }), BARK, BARK);
    s.wall(s.ring(0.01, 0.24, 0, 0.036, 4), s.ring(0.17, 0.46, 0.05, 0.024, 4), BARK, BARK);
    s.ball(-0.03, 0.62, -0.03, 0.27, 0.2, 0.24, { rough: 0.12, seed: 1, low: 0.5, high: 1.25 });
    s.ball(0.22, 0.52, 0.05, 0.17, 0.13, 0.16, { rough: 0.14, seed: 2, low: 0.5, high: 1.1 });
    s.ball(-0.23, 0.5, 0.05, 0.16, 0.12, 0.15, { rough: 0.14, seed: 3, low: 0.5, high: 1.05 });
    s.ball(0.02, 0.5, 0.17, 0.15, 0.11, 0.13, { rough: 0.14, seed: 7, low: 0.55, high: 1.15 });
  },
  scrub(s) {
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4;
      const d = i ? 0.045 : 0;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      s.wall(s.ring(x, -0.02, z, 0.034, 3, { turn: a }), [x * 2.1, 0.1 - i * 0.008, z * 2.1], 0.6, 1.25);
    }
  },
};

function propShape(id) {
  const s = sculptor();
  SCULPT[id](s);
  return s.done();
}

// ---- The layer ---------------------------------------------------------------

export function createPropsLayer({ scene, dress = m => m }) {
  const material = dress(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { dims: true });
  const meshes = new Map(); // shape -> InstancedMesh
  const geometries = new Map();
  let signature = null;
  const tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), c: new THREE.Color() };

  // The mesh of a shape with room for `count` copies.
  function meshFor(id, count) {
    let mesh = meshes.get(id);
    if (mesh && mesh.instanceMatrix.count >= count) return mesh;
    if (mesh) {
      scene.remove(mesh);
      mesh.dispose();
    }
    if (!geometries.has(id)) geometries.set(id, propShape(id));
    mesh = new THREE.InstancedMesh(geometries.get(id), material, Math.ceil(count * 1.3));
    mesh.castShadow = id !== 'scrub';
    mesh.frustumCulled = false; // the copies are all over the board
    mesh.userData.layer = 'props';
    scene.add(mesh);
    meshes.set(id, mesh);
    return mesh;
  }

  // pieces: shape -> [{ at: Float32Array(16), color: [r, g, b] }].
  function place(pieces) {
    for (const [id, mesh] of meshes) if (!pieces.has(id)) mesh.visible = false;
    for (const [id, list] of pieces) {
      const mesh = meshFor(id, list.length);
      if (!mesh.instanceColor) mesh.setColorAt(0, tmp.c);
      const { instanceMatrix, instanceColor } = mesh;
      list.forEach(({ at, color }, i) => {
        instanceMatrix.array.set(at, i * 16);
        instanceColor.array.set(color, i * 3);
      });
      mesh.count = list.length;
      mesh.visible = true;
      instanceMatrix.needsUpdate = true;
      instanceColor.needsUpdate = true;
    }
  }

  // What stands on a hex, ready to be copied.
  function dressed(cell, around, terrain) {
    return dressHex(cell, around).map(piece => {
      const x = cell.x + piece.dx;
      const z = cell.z + piece.dz;
      tmp.q.setFromAxisAngle(tmp.up, piece.yaw);
      tmp.m.compose(tmp.p.set(x, terrain.heightAt(x, z), z), tmp.q, tmp.s.set(piece.size * piece.wide, piece.size, piece.size * piece.wide));
      return { shape: piece.shape, at: new Float32Array(tmp.m.elements), color: tmp.c.set(piece.color).toArray() };
    });
  }

  // Hex -> { taken, list }, while the land and its marks are the same: somebody who
  // walks only moves the trees of the hex it leaves and of the one it gets to.
  const hexes = new Map();
  let land = null;

  return {
    // known: what groundOf (ground.js) read from the frame. terrain: the land
    // the pieces stand on (terrain3d.js). Returns true when something changed.
    update(frame, layout, known, terrain) {
      // A herd is given room like anybody else.
      const units = new Set([...frame.units, ...(frame.herds || [])].map(u => key(u.q, u.r)));
      const next = `${frame.mapVersion}|${known.signature}|${[...units].sort().join(';')}|${frame.resourcesSignature || ''}`;
      if (next === signature) return false;
      signature = next;
      const now = `${frame.mapVersion}|${known.signature}|${frame.resourcesSignature || ''}`;
      if (now !== land) {
        land = now;
        hexes.clear();
      }
      const resources = new Set((frame.resources || []).map(item => key(item.q, item.r)));
      const pieces = new Map();
      for (const cell of layout.cells) {
        if (cell.terrain === 'water') continue;
        const { q, r } = cell;
        const k = key(q, r);
        const taken = units.has(k);
        let hex = hexes.get(k);
        if (!hex || hex.taken !== taken) {
          const facts = known.factsOf(q, r);
          const spot = facts && !facts.site && resources.has(k) ? markerSpot(cell, terrain.heightAt, VIEW_SLOPE) : null;
          // What stands at the back of a hex reaches over the next ones, and what nobody
          // has seen is paper: until they are known, it would be cut in half.
          const open = BEHIND.every(([dq, dr]) => !layout.byKey[key(q + dq, r + dr)] || known.factsOf(q + dq, r + dr));
          hex = { taken, list: !facts || facts.site ? [] : dressed(cell, {
            unit: taken,
            marker: spot && { dx: spot.x - cell.x, dz: spot.z - cell.z },
            shore: EDGE_DIRS.map(([dq, dr]) => layout.byKey[key(q + dq, r + dr)]?.terrain === 'water' && !!known.factsOf(q + dq, r + dr)),
            road: facts.road,
            roads: facts.roads,
            riverAt: (dx, dz) => terrain.riverAt(cell.x + dx, cell.z + dz),
          }, terrain).filter(piece => open || SHAPES[piece.shape].look === undefined) };
          hexes.set(k, hex);
        }
        for (const piece of hex.list) {
          if (!pieces.has(piece.shape)) pieces.set(piece.shape, []);
          pieces.get(piece.shape).push(piece);
        }
      }
      place(pieces);
      return true;
    },
    dispose() {
      for (const mesh of meshes.values()) {
        scene.remove(mesh);
        mesh.dispose();
      }
      meshes.clear();
      for (const g of geometries.values()) g.dispose();
      geometries.clear();
      material.dispose();
      hexes.clear();
      land = null;
      signature = null;
    },
  };
}

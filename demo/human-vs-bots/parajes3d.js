// The places of the island on the 3D board, as the viewer knows them (paisaje.js):
// each one is one mesh, baked from the same figure its portrait shows (parajes.js),
// and the smoke of all of them is another. One nobody has come upon is not drawn:
// the birds over it are (fauna3d.js). Imported only by render3d.js.

import * as THREE from 'three';

import { alive, baked, merged, piece, box, tube } from './hecho.js';
import { bridgeHalf, CHIMNEYS, placeSite } from './parajes.js';
import { easeOutBack } from './motion.js';
import { cellHash, EDGE_DIRS, SIDE_COLORS } from './scene-layout.js';
import { key } from './hex.js';
import { livingMaterial } from './vida3d.js';
import { LAID } from './tinta3d.js';

const PUFFS = 4; // over each fire
const MOST_FIRES = 10;
const COMES_UP = 620;
/** How high over the water the deck of a bridge is. */
export const DECK = 0.18;

// Somebody was here: a stake with a rag of their colour.
function stake(by) {
  const color = by === 'bot' ? SIDE_COLORS.bot : SIDE_COLORS.human;
  const rag = new THREE.BoxGeometry(0.16, 0.08, 0.006, 4, 1, 1).translate(0.08, 0, 0);
  return [
    alive(piece(tube(0.008, 0.011, 0.42, 5), '#6b4a2b', [0.5, 0.21, 0.28])),
    alive(piece(rag, color, [0.505, 0.37, 0.28]), { wave: x => Math.max(0, (x - 0.505) / 0.16) }),
    alive(piece(box(0.06, 0.03, 0.05), '#7d7668', [0.5, 0.012, 0.28])),
  ];
}

const turned = (parts, yaw) => parts.map(part => part.rotateY(yaw));

/** The two sides of the hex a bridge joins: the ones with land that are furthest apart. */
export function banksOf(land) {
  const sides = land.map((is, i) => (is ? i : -1)).filter(i => i >= 0);
  let pick = [0, 3];
  let best = -1;
  for (const a of sides) for (const b of sides) {
    const gap = Math.min((a - b + 6) % 6, (b - a + 6) % 6);
    if (b > a && gap > best) { best = gap; pick = [a, b]; }
  }
  return best > 0 ? pick : sides.length ? [sides[0], (sides[0] + 3) % 6] : pick;
}

function shapeOf({ kind, tale, stage, by }, banks) {
  if (kind !== 'bridge') {
    const main = baked(placeSite(kind, tale, stage).site, { skip: mesh => mesh.name === 'air' });
    return stage === 'open' ? main : merged([main, ...stake(by)]);
  }
  const whole = stage === 'lit';
  // Each half looks at its own bank: the way bends where the coast does.
  const halves = banks.flatMap(side => turned(bridgeHalf(1, whole), -side * Math.PI / 3)).map(part => alive(part));
  const middle = [piece(tube(0.13, 0.15, 0.17, 7), '#a9a294', [0, 0.05, 0]), piece(tube(0.17, 0.17, 0.03, 7), '#cfc7b4', [0, 0.135, 0])].map(part => alive(part));
  if (stage !== 'open') return merged([...halves, ...middle]);
  // What the tale left lies on the first bank.
  const left = baked(placeSite('bridge', tale, 'open').site, { skip: mesh => mesh.name === 'air' || mesh.name === 'base' });
  return merged([...halves, ...middle, ...(left ? turned([left], -banks[0] * Math.PI / 3) : [])]);
}

export function createPlacesLayer({ scene, dress, dust, pulse }) {
  const material = dress(livingMaterial(), { dims: true });
  const smokeMaterial = new THREE.MeshLambertMaterial({ color: '#d9d4cc', transparent: true, opacity: 0.62, depthWrite: false, flatShading: true, ...LAID });
  const smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), smokeMaterial, PUFFS * MOST_FIRES);
  smoke.frustumCulled = false;
  smoke.count = 0;
  smoke.userData.layer = 'places';
  scene.add(smoke);
  const entries = new Map(); // id -> { mesh, stamp, start, place }
  const shapes = new Map(); // stamp -> geometry: a place that goes under the paper comes back as it was
  let waiting = false;
  const spot = new THREE.Object3D();
  let signature = null;
  let growing = false;
  let version = 0;

  function remove(id) {
    const { mesh } = entries.get(id);
    scene.remove(mesh);
    entries.delete(id);
    version += 1;
  }

  function put(place, layout, ctx) {
    const cell = layout.byKey[key(place.q, place.r)];
    if (!cell) return;
    const bridge = place.kind === 'bridge';
    const banks = bridge ? place.banks || banksOf(EDGE_DIRS.map(([dq, dr]) => { const next = layout.byKey[key(place.q + dq, place.r + dr)]; return !!next && next.terrain !== 'water'; })) : null;
    const stamp = `${place.kind}|${place.tale}|${place.stage}|${place.by}|${banks || ''}`;
    let entry = entries.get(place.id);
    if (entry?.stamp === stamp) return;
    // One new shape in a frame.
    if (!shapes.has(stamp)) {
      if (ctx.made && ctx.on) {
        waiting = true;
        return;
      }
      ctx.made = true;
      shapes.set(stamp, shapeOf(place, banks));
    }
    const fresh = !entry;
    const geometry = shapes.get(stamp);
    if (fresh) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.layer = 'places';
      scene.add(mesh);
      entry = { mesh };
      entries.set(place.id, entry);
    } else entry.mesh.geometry = geometry;
    // Two ruins side by side do not face the same way.
    entry.mesh.position.set(cell.x, cell.top, cell.z);
    entry.mesh.rotation.y = bridge ? 0 : (cellHash(place.q, place.r, 900) - 0.5) * 0.7;
    Object.assign(entry, { stamp, place });
    version += 1;
    if (ctx.on && !fresh) {
      entry.start = ctx.now;
      pulse(place.q, place.r, 'gold', 1.1);
      for (let i = 0; i < 9; i++) dust(cell.x + Math.cos(i * 0.7) * 0.42, cell.top, cell.z + Math.sin(i * 0.7) * 0.36, 1.5);
    }
  }

  return {
    get growing() { return growing; },
    get version() { return version; },
    /** The place somebody could stand by, by hex: units keep out of its way. */
    at: (q, r) => [...entries.values()].find(({ place }) => place.q === q && place.r === r)?.place || null,
    // ctx: { now, on }
    update(frame, layout, given) {
      const ctx = { ...given, made: false };
      const next = `${frame.mapVersion}|${frame.placesSignature || ''}`;
      if (next !== signature || waiting) {
        signature = next;
        waiting = false;
        const known = frame.places || [];
        const seen = new Set(known.map(place => place.id));
        for (const id of [...entries.keys()]) if (!seen.has(id)) remove(id);
        for (const place of known) put(place, layout, ctx);
      }
      growing = waiting;
      let fires = 0;
      for (const [id, { mesh, place, start }] of entries) {
        const t = start == null || !ctx.on ? 1 : (ctx.now - start) / COMES_UP;
        mesh.scale.y = t < 1 ? Math.max(0.01, 0.55 + 0.45 * easeOutBack(t)) : 1;
        growing ||= t < 1;
        const from = (place.stage === 'lit' || (place.kind === 'hermit' && place.stage === 'open')) && CHIMNEYS[place.kind];
        if (!from || !ctx.on || fires >= MOST_FIRES || ctx.statusOf(frame, place.q, place.r) !== 'visible') continue;
        spot.position.set(...from).applyAxisAngle(spot.up, mesh.rotation.y).add(mesh.position);
        const [x, y, z] = [spot.position.x, spot.position.y, spot.position.z];
        for (let i = 0; i < PUFFS; i++) {
          const age = (ctx.now / 3200 + i / PUFFS + id * 0.137) % 1;
          spot.position.set(x + Math.sin(age * 5 + id) * 0.03 + age * age * 0.16, y + age * 0.62, z);
          spot.rotation.set(i, age * 2, 0);
          spot.scale.setScalar(0.022 + 0.07 * Math.sin(Math.PI * Math.min(1, age * 0.94 + 0.04)));
          spot.updateMatrix();
          smoke.setMatrixAt(fires * PUFFS + i, spot.matrix);
        }
        fires += 1;
      }
      smoke.count = fires * PUFFS;
      smoke.visible = fires > 0;
      if (fires) smoke.instanceMatrix.needsUpdate = true;
    },
    info: () => ({ places: entries.size, fires: smoke.count / PUFFS }),
    dispose() {
      for (const id of [...entries.keys()]) remove(id);
      for (const shape of shapes.values()) shape.dispose();
      shapes.clear();
      scene.remove(smoke);
      smoke.geometry.dispose();
      smoke.dispose();
      smokeMaterial.dispose();
      material.dispose();
    },
  };
}

// The ground of the 3D board: the land as one surface (ground.js), the sea,
// the rivers, the borders, and the marks that lie on the land. Draw calls: the
// low land, the high land (it alone casts shadows), the sea, the rivers, one per
// side with land, and one per kind of mark in use. Imported only by render3d.js.

import * as THREE from 'three';
import { createGround, createSeaField, SEA_REACH } from './ground.js';
import { BORDER, borderSides, BORDER_RIM, BORDER_TONE, BORDER_WIDTH, DASH_SHARE, DASHES } from './borders.js';
import { cellPosition3d, EDGE_DIRS, GROUND_Y, HEX_INRADIUS, terrainStyle, WATER_Y } from './scene-layout.js';
import { fogStatus } from './fog.js';
import { key } from './hex.js';

const RIVER_LIFT = 0.014;
// Over the crops of a farm (works3d.js).
const RIVER_LIFT_FIELD = 0.045;
// How far a field reaches toward the sides of its hex.
const FIELD_REACH = 0.73;

// Where a point is from the centre of its hex, and how far out toward the
// sides (0.8660254 on them).
const HEX_SPOT = `
  vec2 hexSpot( vec2 p ) {
    vec2 s = vec2( 1.7320508, 3.0 );
    vec2 a = mod( p, s ) - s * 0.5;
    vec2 b = mod( p - s * 0.5, s ) - s * 0.5;
    return dot( a, a ) < dot( b, b ) ? a : b;
  }
  float hexOut( vec2 p ) {
    vec2 g = abs( hexSpot( p ) );
    return max( g.x, g.x * 0.5 + g.y * 0.8660254 );
  }
`;

// A thin line between hexes, quiet, and stronger while a unit is chosen. It is
// dark on land and pale on the sea. share: GLSL for how much of it to keep.
const hexLine = share => `
  float hexInside = 0.8660254 - hexOut( vFogSpot );
  vec2 hexPixel = fwidth( vFogSpot );
  float hexSoft = max( hexPixel.x, hexPixel.y );
  float hexLine = 1.0 - smoothstep( uHexWide, uHexWide + hexSoft * 1.2, hexInside );
  hexLine *= min( 1.0, 0.055 / max( hexSoft, 0.0001 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, uHexTone, hexLine * uHexLine${share} );
`;

// Adds code to a material the fog layer already dressed. vertex: [head, body],
// the body right after the point is read.
function extend(material, id, uniforms, head, body, vertex = null) {
  const dressed = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    dressed(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${head}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`);
    if (vertex) {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', `${vertex[0]}\nvoid main() {`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex[1]}`);
    }
  };
  material.customProgramCacheKey = () => `fog-of-war-${id}`;
  return material;
}

export function createTerrainLayer({ scene, fog, rings, sheenTexture }) {
  const track = [];
  const own = thing => { track.push(thing); return thing; };
  const line = { uHexLine: { value: 0 }, uHexWide: { value: 0.012 } };
  const lineHead = `uniform float uHexLine;\nuniform float uHexWide;\nuniform vec3 uHexTone;\n${HEX_SPOT}`;

  // The high ground is drawn in flat faces, like the models on it: it reads as
  // rock. Everything else is smooth.
  const [lowMaterial, highMaterial] = [false, true].map(flatShading => {
    const material = own(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading, shadowSide: THREE.FrontSide }));
    fog.dress(material, { dims: true });
    return extend(material, 'land', { ...line, uHexTone: { value: new THREE.Color('#17231c') } }, lineHead, `
      float landGrain = texture2D( uFogNoise, vFogSpot * 0.83 ).r - 0.5;
      diffuseColor.rgb *= 1.0 + landGrain * 0.3;
      ${hexLine('')}
    `);
  });

  const sea = {
    uSea: { value: null },
    uSeaBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSeaTime: { value: 0 },
    uSheen: { value: sheenTexture },
    uShallow: { value: new THREE.Color('#6fc0bd') },
    uMiddle: { value: new THREE.Color('#2f86a8') },
    uDeep: { value: new THREE.Color('#1f5c88') },
    uFoam: { value: new THREE.Color('#f2f8f6') },
  };
  const seaMaterial = own(new THREE.MeshLambertMaterial());
  fog.dress(seaMaterial, { dims: true });
  extend(seaMaterial, 'sea', { ...line, ...sea, uHexTone: { value: new THREE.Color('#f4f1dc') } }, `${lineHead}
    uniform sampler2D uSea;
    uniform vec4 uSeaBox;
    uniform float uSeaTime;
    uniform sampler2D uSheen;
    uniform vec3 uShallow;
    uniform vec3 uMiddle;
    uniform vec3 uDeep;
    uniform vec3 uFoam;
  `, `
    vec2 seaUv = ( vFogSpot - uSeaBox.xy ) / uSeaBox.zw;
    vec2 seaRead = texture2D( uSea, clamp( seaUv, 0.0, 1.0 ) ).rg;
    float seaFar = seaRead.r * ${SEA_REACH.toFixed(2)};
    float seaWave = texture2D( uFogNoise, vFogSpot * 0.21 + vec2( uSeaTime * 0.011, 0.0 ) ).r;
    float seaFine = texture2D( uFogNoise, vFogSpot * 0.62 - vec2( 0.0, uSeaTime * 0.017 ) ).r;
    float seaDeep = seaFar + ( seaWave - 0.5 ) * 0.5 * smoothstep( 0.0, 0.6, seaFar );
    vec3 seaTone = mix( uShallow, uMiddle, smoothstep( 0.0, 0.62, seaDeep ) );
    seaTone = mix( seaTone, uDeep, smoothstep( 0.4, 1.45, seaDeep ) );
    seaTone *= 0.93 + 0.14 * seaWave;
    diffuseColor.rgb = seaTone;
    diffuseColor.rgb += texture2D( uSheen, vFogSpot / 2.9 + vec2( uSeaTime * 0.008, uSeaTime * 0.005 ) ).a * 0.055 * smoothstep( 0.3, 1.0, seaFar );
    ${hexLine(' * seaRead.g * 0.3')}
    // Foam: soft at the sand, then a broken line that breathes.
    float foamEdge = 1.0 - smoothstep( 0.0, 0.07 + 0.13 * seaFine, seaFar );
    float foamAt = 0.27 + 0.05 * sin( uSeaTime * 0.5 + seaWave * 9.0 );
    float foamRun = ( 1.0 - smoothstep( 0.0, 0.045, abs( seaFar + ( seaFine - 0.5 ) * 0.16 - foamAt ) ) ) * smoothstep( 0.42, 0.62, seaWave );
    diffuseColor.rgb = mix( diffuseColor.rgb, uFoam, min( 0.92, foamEdge * 0.85 + foamRun * 0.5 ) );
  `);

  const riverMaterial = own(new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  fog.dress(riverMaterial, { dims: true });

  const seaMesh = new THREE.Mesh(own(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2)), seaMaterial);
  seaMesh.userData.layer = 'ocean';
  seaMesh.position.y = WATER_Y;
  seaMesh.renderOrder = -2;
  scene.add(seaMesh);

  let board = null;
  let river = null;
  // Drawn over the land, each a list of its triangles: the kinds of mark, and
  // the borders of each side.
  const marks = new Map();
  const borders = new Map();

  function clearBoard() {
    if (!board) return;
    for (const mesh of [board.low, board.high, river]) {
      if (!mesh) continue;
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    river = null;
    board.seaTexture.dispose();
    for (const over of [...marks.values(), ...borders.values(), through]) {
      over.mesh.geometry.dispose();
      over.mesh.geometry = new THREE.BufferGeometry();
      scene.remove(over.mesh);
      over.signature = '';
    }
    board = null;
  }

  // A new board. Room is set aside once for every hex that can show land.
  function build(layout) {
    clearBoard();
    const cells = layout.cells;
    const ground = createGround(cells, { rings });
    const { count, triangles } = ground.grid;
    const slots = new Map();
    for (const s of ground.spots()) if ([s, ...s.near].some(n => n && n.terrain !== 'water')) slots.set(key(s.q, s.r), slots.size);
    const attribute = name => {
      const a = new THREE.BufferAttribute(new Float32Array(slots.size * count * 3), 3);
      a.setUsage(THREE.DynamicDrawUsage);
      a.name = name;
      return a;
    };
    const shared = { position: attribute('position'), normal: attribute('normal'), color: attribute('color') };
    const sides = new THREE.BufferAttribute(new Uint8Array(slots.size * count), 1).setUsage(THREE.DynamicDrawUsage);
    const withIndex = (capacity, extra = {}) => {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries({ ...shared, ...extra })) g.setAttribute(name, a);
      if (capacity) {
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage));
        g.setDrawRange(0, 0);
      }
      return g;
    };
    const high = [...slots.keys()].filter(k => layout.byKey[k].terrain === 'hill').length;
    const part = (n, casts) => {
      const mesh = new THREE.Mesh(withIndex(Math.max(1, n) * triangles.length), casts ? highMaterial : lowMaterial);
      mesh.userData.layer = 'ground';
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = casts;
      mesh.renderOrder = -2;
      scene.add(mesh);
      return mesh;
    };
    const field = createSeaField(cells);
    const seaTexture = new THREE.DataTexture(field.data, field.width, field.height, THREE.RGFormat);
    seaTexture.magFilter = THREE.LinearFilter;
    seaTexture.minFilter = THREE.LinearFilter;
    seaTexture.unpackAlignment = 1;
    sea.uSea.value = seaTexture;
    sea.uSeaBox.value.set(field.minX, field.minZ, field.spanX, field.spanZ);
    seaMesh.position.set(layout.centre.x, WATER_Y, layout.centre.z);
    // What picking needs (pick3d.js): the slopes, and how high the land goes.
    layout.heightAt = ground.heightAt;
    board = { ground, slots, shared, sides, withIndex, low: part(slots.size - high, false), high: part(high, true), field, seaTexture, layout, version: 0, near: new Map() };
  }

  // The triangles of the hexes of one mesh, one after the other.
  function fillIndex(mesh, wants) {
    const index = mesh.geometry.index;
    let o = 0;
    for (const s of board.ground.spots()) {
      if (!s.mesh || !wants(s)) continue;
      const base = board.slots.get(key(s.q, s.r)) * board.ground.grid.count;
      for (const i of s.mesh.triangles) index.array[o++] = base + i;
    }
    mesh.geometry.setDrawRange(0, o);
    index.clearUpdateRanges();
    index.addUpdateRange(0, o);
    index.needsUpdate = true;
    mesh.visible = o > 0;
  }

  // known: what groundOf (ground.js) read from the frame. Only the hexes that
  // changed, and those around them, are shaped and sent to the graphics card
  // again. Returns true when something did.
  function update({ factsOf, isField }) {
    const changed = board.ground.update(factsOf);
    if (!changed.length) return false;
    const { count } = board.ground.grid;
    for (const name of ['position', 'normal', 'color']) {
      const a = board.shared[name];
      a.clearUpdateRanges();
      for (const s of changed) {
        const slot = board.slots.get(key(s.q, s.r));
        if (slot === undefined || !s.mesh) continue;
        a.array.set(s.mesh[name], slot * count * 3);
        a.addUpdateRange(slot * count * 3, count * 3);
      }
      a.needsUpdate = true;
    }
    fillIndex(board.low, s => s.terrain !== 'hill');
    fillIndex(board.high, s => s.terrain === 'hill');
    board.field.update(board.ground.spots(), changed);
    board.seaTexture.needsUpdate = true;
    buildRivers(isField);
    board.version += 1;
    const { layout } = board;
    layout.maxTop = Math.max(...layout.cells.map(c => Math.max(c.top, board.ground.peakOf(c.q, c.r))));
    return true;
  }

  const inField = ({ q, r, x, z }) => {
    const at = cellPosition3d(q, r);
    return EDGE_DIRS.every((_, i) => (x - at.x) * Math.cos((i * Math.PI) / 3) + (z - at.z) * Math.sin((i * Math.PI) / 3) < FIELD_REACH);
  };
  const RIVER_TONE = new THREE.Color('#3f93b4');
  const RIVER_RIM = new THREE.Color('#8fc9c6');
  function buildRivers(isField) {
    if (river) {
      scene.remove(river);
      river.geometry.dispose();
      river = null;
    }
    const courses = board.ground.rivers();
    if (!courses.length) return;
    const position = [];
    const normal = [];
    const color = [];
    const index = [];
    for (const { points } of courses) {
      points.forEach((p, i) => {
        const a = points[Math.max(0, i - 1)];
        const b = points[Math.min(points.length - 1, i + 1)];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = -(b.z - a.z) / len;
        const nz = (b.x - a.x) / len;
        // A field is level to its edge, and the river leaves it there.
        const field = isField(p.q, p.r) && inField(p);
        const lift = field ? RIVER_LIFT_FIELD : RIVER_LIFT;
        const heightAt = (x, z) => (field ? Math.max(board.layout.byKey[key(p.q, p.r)].top, board.ground.heightAt(x, z)) : board.ground.heightAt(x, z));
        const at = position.length / 3;
        // Across: a soft rim, the water, a soft rim.
        for (const [k, tone, alpha] of [[-1, RIVER_RIM, 0], [-0.62, RIVER_RIM, 0.75], [0, RIVER_TONE, 0.95], [0.62, RIVER_RIM, 0.75], [1, RIVER_RIM, 0]]) {
          const x = p.x + nx * p.width * k;
          const z = p.z + nz * p.width * k;
          position.push(x, heightAt(x, z) + lift, z);
          normal.push(0, 1, 0);
          color.push(tone.r, tone.g, tone.b, alpha * p.alpha);
        }
        if (i) for (let k = 0; k < 4; k++) index.push(at + k - 5, at + k - 4, at + k, at + k, at + k - 4, at + k + 1);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
    g.setIndex(index);
    river = new THREE.Mesh(g, riverMaterial);
    river.userData.layer = 'river';
    river.frustumCulled = false;
    river.receiveShadow = true;
    river.renderOrder = 1;
    scene.add(river);
  }

  // A kind of mark that lies on the land, hex by hex: the part of each hex
  // between `from` and `to` hex radii from its centre, measured to its sides
  // (hex) or as a circle.
  function mark(id, { color, opacity, from = 0, to, round = false }) {
    const material = own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vMarkSpot;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMarkSpot = transformed.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `varying vec2 vMarkSpot;\n${HEX_SPOT}\nvoid main() {`)
        .replace('#include <color_fragment>', `
          float markAt = ${round ? 'length( hexSpot( vMarkSpot ) )' : 'hexOut( vMarkSpot ) / 0.8660254'};
          float markSoft = max( fwidth( vMarkSpot.x ), fwidth( vMarkSpot.y ) );
          diffuseColor.a *= smoothstep( ${from.toFixed(3)} - markSoft, ${from.toFixed(3)}, markAt + ${from > 0 ? '0.0' : '1.0'} ) * ( 1.0 - smoothstep( ${to.toFixed(3)} - markSoft, ${to.toFixed(3)}, markAt ) );
          if ( diffuseColor.a < 0.004 ) discard;
        `);
    };
    material.customProgramCacheKey = () => `mark-${from}-${to}-${round}`;
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.userData.layer = 'highlights';
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    marks.set(id, { mesh, signature: '' });
    return material;
  }

  // Shows these triangles in a mesh over the land; without any it leaves.
  function showOver({ mesh }, index, extra) {
    if (!index.length) {
      scene.remove(mesh);
      return;
    }
    scene.add(mesh);
    // One geometry each: throwing it away would take the points it shares with
    // the land along. There is room for a third of the hexes from the start, as
    // a longer list leaves its old one behind.
    const room = Math.max(index.length, Math.ceil(board.slots.size / 3) * board.ground.grid.triangles.length);
    if (!mesh.geometry.index) mesh.geometry = board.withIndex(room, extra);
    else if (mesh.geometry.index.count < index.length) mesh.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index.length * 2), 1).setUsage(THREE.DynamicDrawUsage));
    mesh.geometry.index.array.set(index);
    mesh.geometry.index.clearUpdateRanges();
    mesh.geometry.index.addUpdateRange(0, index.length);
    mesh.geometry.index.needsUpdate = true;
    mesh.geometry.setDrawRange(0, index.length);
  }

  // Puts a kind of mark on these hexes ([{ q, r }]).
  function setMarks(id, list) {
    const m = marks.get(id);
    const signature = list.length ? `${board.version}:${list.map(h => key(h.q, h.r)).join(';')}` : '';
    if (signature === m.signature) return;
    m.signature = signature;
    const { count, triangles } = board.ground.grid;
    const index = [];
    for (const h of list) {
      const slot = board.slots.get(key(h.q, h.r));
      if (slot === undefined) continue;
      for (const i of triangles) index.push(slot * count + i);
    }
    showOver(m, index);
  }

  // ---- Borders ----

  // Each point reads which sides of its hex carry the line and measures its way
  // to the nearest: the line, its dark rim and the tint are drawn from that one
  // distance, so they go round every corner whole. On a beach the line stays as
  // high as the land behind it: it does not dip into the sea or under a field.
  // `sides` holds the sides of a hex as bits, and BOT when the bots own it.
  // glsl: what to make of borderLine, borderBase and borderTint. The line runs
  // at the height of the land, but not down a beach nor over a mountain: it
  // goes straight on through its foot.
  const BOT = 64;
  const vec3 = color => { const c = new THREE.Color(color); return `vec3( ${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)} )`; };
  const both = (human, bot) => `( borderBot ? ${bot} : ${human} )`;
  const borderShader = (material, id, glsl) => extend(material, id, {}, `
      varying float vSides;
      ${HEX_SPOT}
    `, `
      vec2 borderSpot = hexSpot( vFogSpot );
      vec2 borderPixel = fwidth( vFogSpot );
      int borderSides = int( vSides + 0.5 );
      bool borderBot = borderSides >= ${BOT};
      float borderGap = 9.0;
      float borderAlong = 0.0;
      float borderSoft = 0.0;
      for ( int i = 0; i < 6; i ++ ) {
        if ( ( ( borderSides >> i ) & 1 ) == 0 ) continue;
        vec2 way = vec2( cos( float( i ) * 1.0471976 ), sin( float( i ) * 1.0471976 ) );
        float gap = 0.8660254 - dot( borderSpot, way );
        if ( gap >= borderGap ) continue;
        borderGap = gap;
        borderAlong = dot( borderSpot, vec2( - way.y, way.x ) );
        borderSoft = dot( borderPixel, abs( way ) );
      }
      // Never thinner than a line can be seen, however far the view.
      float borderEnd = ${BORDER.gap.toFixed(3)} + max( ${both(BORDER_WIDTH.human.toFixed(3), BORDER_WIDTH.bot.toFixed(3))}, borderSoft * 2.3 );
      float borderRim = max( ${BORDER.rim.toFixed(3)}, borderSoft * 0.9 );
      float borderHalf = borderSoft * 0.6;
      float borderLine = smoothstep( ${BORDER.gap.toFixed(3)} - borderHalf, ${BORDER.gap.toFixed(3)} + borderHalf, borderGap ) * ( 1.0 - smoothstep( borderEnd - borderHalf, borderEnd + borderHalf, borderGap ) );
      float borderBase = smoothstep( ${BORDER.gap.toFixed(3)} - borderRim - borderHalf, ${BORDER.gap.toFixed(3)} - borderRim + borderHalf, borderGap ) * ( 1.0 - smoothstep( borderEnd + borderRim - borderHalf, borderEnd + borderRim + borderHalf, borderGap ) );
      if ( borderBot ) borderLine *= smoothstep( ${(Math.cos(DASH_SHARE * Math.PI) - 0.12).toFixed(4)}, ${(Math.cos(DASH_SHARE * Math.PI) + 0.12).toFixed(4)}, -cos( borderAlong * ${(DASHES * Math.PI * 2).toFixed(5)} ) );
      float borderTint = 1.0 - smoothstep( borderEnd, ${BORDER.reach.toFixed(3)}, borderGap );
      vec3 borderTone = ${both(vec3(BORDER_TONE.human), vec3(BORDER_TONE.bot))};
      vec3 borderDark = ${both(vec3(BORDER_RIM.human), vec3(BORDER_RIM.bot))};
      ${glsl}
      if ( diffuseColor.a < 0.004 ) discard;
    `, ['attribute float sides;\nvarying float vSides;', `vSides = sides;\ntransformed.y = clamp( transformed.y, ${(GROUND_Y + 0.004).toFixed(4)}, ${(terrainStyle('hill').top + 0.06).toFixed(4)} );`]);
  const borderMesh = (material, layer, order) => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.userData.layer = layer;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return { mesh, signature: '' };
  };
  const borderMaterial = own(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  fog.dress(borderMaterial, { dims: true });
  borderShader(borderMaterial, 'border', `
      diffuseColor = vec4( borderTone, 0.42 * borderTint * borderTint );
      diffuseColor = mix( diffuseColor, vec4( borderDark, 0.82 ), borderBase );
      diffuseColor = mix( diffuseColor, vec4( borderTone, 1.0 ), borderLine );
  `);
  for (const owner of ['human', 'bot']) borders.set(owner, borderMesh(borderMaterial, `border-${owner}`, 2));
  // The same lines once more, faint, right after the ground and in front of all
  // of it: they show through the mountains that hide them, and whatever stands
  // on the land is drawn over them. Not `transparent`, or they would come last.
  const throughMaterial = own(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  fog.dress(throughMaterial, { dims: true });
  borderShader(throughMaterial, 'border-through', 'diffuseColor = vec4( mix( borderDark, borderTone, borderLine ), 0.55 * max( borderLine, borderBase ) );');
  const through = borderMesh(throughMaterial, 'fx', -1);

  // The triangles of a hex within reach of some of its sides.
  function trianglesNear(sides) {
    const { near, ground: { grid } } = board;
    if (near.has(sides)) return near.get(sides);
    const ways = EDGE_DIRS.map((_, i) => (i * Math.PI) / 3).filter((_, i) => (sides >> i) & 1);
    const close = Array.from(grid.x, (x, i) => ways.some(a => HEX_INRADIUS - x * Math.cos(a) - grid.z[i] * Math.sin(a) < BORDER.reach));
    const out = [];
    for (let t = 0; t < grid.triangles.length; t += 3) {
      const three = grid.triangles.slice(t, t + 3);
      if (three.some(v => close[v])) out.push(...three);
    }
    near.set(sides, out);
    return out;
  }

  // The lines around the land of each side, as far as the frame shows it.
  function setBorders({ cells, mapByKey, fog }) {
    const list = borderSides(cells, mapByKey, (q, r) => fogStatus(fog, q, r) !== 'unknown');
    const { count } = board.ground.grid;
    const every = [];
    let changed = false;
    for (const [owner, border] of borders) {
      const mine = list.filter(h => h.owner === owner);
      const signature = mine.map(h => `${h.q},${h.r}:${h.sides}`).join(';');
      const same = signature === border.signature;
      border.signature = signature;
      const index = [];
      for (const h of mine) {
        const from = board.slots.get(key(h.q, h.r)) * count;
        if (!same) board.sides.array.fill(h.sides + (owner === 'bot' ? BOT : 0), from, from + count);
        for (const i of trianglesNear(h.sides)) index.push(from + i);
      }
      for (const i of index) every.push(i);
      if (same) continue;
      changed = true;
      board.sides.needsUpdate = true;
      showOver(border, index, { sides: board.sides });
    }
    if (changed) showOver(through, every, { sides: board.sides });
  }

  return {
    build,
    update,
    mark,
    setMarks,
    setBorders,
    riverAt: (x, z) => (board ? board.ground.riverAt(x, z) : Infinity),
    heightAt: (x, z) => (board ? board.ground.heightAt(x, z) : GROUND_Y),
    peakOf: (q, r) => (board ? board.ground.peakOf(q, r) : GROUND_Y),
    // choosing: a unit is selected, so the lines between hexes stand out.
    setChoosing(on) {
      line.uHexLine.value = on ? 0.26 : 0.17;
      line.uHexWide.value = on ? 0.012 : 0.01;
    },
    // Slow life of the sea, in seconds.
    drift(seconds) {
      sea.uSeaTime.value = seconds;
    },
    dispose() {
      clearBoard();
      scene.remove(seaMesh);
      for (const { mesh } of [...marks.values(), ...borders.values(), through]) scene.remove(mesh);
      marks.clear();
      borders.clear();
      for (const thing of track) thing.dispose();
      track.length = 0;
    },
  };
}


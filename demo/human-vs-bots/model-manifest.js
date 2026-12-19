// 3D model manifest: which GLB stands for which unit, city or prop, and how
// to fit it to a hex. Pure: never throws, never touches the network.
//
// demo/assets/models/manifest.json lists every id with "available": false
// until its GLB exists; the loader never requests an unavailable file (a 404
// would show up as a console error).

export const MODEL_IDS = Object.freeze([
  'unit-warrior', 'unit-car', 'unit-pioneer', 'unit-robot', 'unit-seeder',
  'city-human', 'city-bot', 'prop-forest', 'prop-hill', 'prop-desert',
]);

const BUILTIN = Object.freeze({
  'unit-warrior': { kind: 'unit', fit: 0.55, maxHeight: 0.9 },
  'unit-car': { kind: 'unit', fit: 0.70, maxHeight: 0.6 },
  'unit-pioneer': { kind: 'unit', fit: 0.55, maxHeight: 0.9 },
  'unit-robot': { kind: 'unit', fit: 0.55, maxHeight: 0.95 },
  'unit-seeder': { kind: 'unit', fit: 0.55, maxHeight: 0.8 },
  'city-human': { kind: 'city', fit: 0.85, maxHeight: 1.1 },
  'city-bot': { kind: 'city', fit: 0.85, maxHeight: 1.2 },
  'prop-forest': { kind: 'prop', fit: 0.30, maxHeight: 0.55 },
  'prop-hill': { kind: 'prop', fit: 0.45, maxHeight: 0.35 },
  'prop-desert': { kind: 'prop', fit: 0.40, maxHeight: 0.2 },
});

const KINDS = ['unit', 'city', 'prop'];
const DEFAULTS = Object.freeze({ scale: 1, offset: [0, 0, 0], rotationY: 0 });

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function positiveOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function offsetOr(value, fallback) {
  if (!Array.isArray(value) || value.length !== 3) return [...fallback];
  return value.map((v, i) => finiteOr(v, fallback[i]));
}

function safeFile(value, id) {
  const file = typeof value === 'string' ? value.trim() : '';
  // Plain file names only: no folders, no URLs.
  return /^[A-Za-z0-9._-]+\.glb$/.test(file) ? file : `${id}.glb`;
}

export function parseManifest(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      data = null;
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  const rawDefaults = data.defaults && typeof data.defaults === 'object' ? data.defaults : {};
  const defaults = {
    scale: positiveOr(rawDefaults.scale, DEFAULTS.scale),
    offset: offsetOr(rawDefaults.offset, DEFAULTS.offset),
    rotationY: finiteOr(rawDefaults.rotationY, DEFAULTS.rotationY),
  };
  const rawModels = data.models && typeof data.models === 'object' && !Array.isArray(data.models) ? data.models : {};
  const models = {};
  for (const id of MODEL_IDS) {
    const builtin = BUILTIN[id];
    const raw = rawModels[id] && typeof rawModels[id] === 'object' ? rawModels[id] : {};
    models[id] = {
      id,
      kind: KINDS.includes(raw.kind) ? raw.kind : builtin.kind,
      file: safeFile(raw.file, id),
      available: raw.available === true,
      fit: positiveOr(raw.fit, builtin.fit),
      maxHeight: positiveOr(raw.maxHeight, builtin.maxHeight),
      scale: positiveOr(raw.scale, defaults.scale),
      offset: offsetOr(raw.offset, defaults.offset),
      rotationY: finiteOr(raw.rotationY, defaults.rotationY),
      license: typeof raw.license === 'string' ? raw.license : '',
    };
  }
  return { version: finiteOr(data.version, 1), defaults, models };
}

export const EMPTY_MANIFEST = parseManifest({});

// Model id for a unit ({ kind: 'human'|'bot', unitType }), a city
// ({ type: 'city', owner }) or a prop ({ type: 'prop', terrain }).
export function modelIdFor(entity = {}) {
  const type = entity.type || 'unit';
  if (type === 'city') return entity.owner === 'bot' ? 'city-bot' : 'city-human';
  if (type === 'prop') {
    if (entity.terrain === 'forest') return 'prop-forest';
    if (entity.terrain === 'hill') return 'prop-hill';
    if (entity.terrain === 'desert') return 'prop-desert';
    return null;
  }
  const bot = entity.kind === 'bot';
  switch (entity.unitType) {
    case 'warrior': return bot ? 'unit-robot' : 'unit-warrior';
    case 'car': return bot ? 'unit-robot' : 'unit-car';
    case 'tank': return bot ? 'unit-robot' : 'unit-car';
    case 'robot': return bot ? 'unit-robot' : 'unit-warrior';
    case 'settler': return bot ? 'unit-seeder' : 'unit-pioneer';
    // Workers are procedural models (models3d.js PROCEDURAL_IDS), not GLBs.
    case 'worker': return bot ? 'unit-digger' : 'unit-worker';
    // M8: neutral raiders, a procedural model (models3d.js).
    case 'raider': return 'unit-raider';
    default: return bot ? 'unit-robot' : 'unit-warrior';
  }
}

function fallbackId(id) {
  const s = String(id || '');
  if (s.startsWith('city-')) return s.includes('bot') ? 'city-bot' : 'city-human';
  if (s.startsWith('prop-')) return 'prop-hill';
  return s.includes('bot') || s.includes('robot') ? 'unit-robot' : 'unit-warrior';
}

export function resolveModel(manifest, id, baseUrl = '../assets/models/') {
  const m = manifest && manifest.models ? manifest : EMPTY_MANIFEST;
  const known = MODEL_IDS.includes(id);
  const entryId = known ? id : fallbackId(id);
  const entry = m.models[entryId] || EMPTY_MANIFEST.models[entryId];
  return {
    id: entryId,
    url: known && entry.available ? baseUrl + entry.file : null,
    transform: { scale: entry.scale, offset: [...entry.offset], rotationY: entry.rotationY },
    placeholder: entryId,
    kind: entry.kind,
    fit: entry.fit,
    maxHeight: entry.maxHeight,
  };
}

// Fit a model's bounding box ({ min: {x,y,z}, max: {x,y,z} }) to a hex:
// footprint fit * sqrt(3) (the hex width across flats), height at most
// maxHeight, then the entry scale. Centres x and z, puts min.y on the
// ground, adds the entry offset. rotationY comes back in radians.
export function normalizeFit(bbox, entry = {}) {
  const fit = positiveOr(entry.fit, 0.55);
  const maxHeight = positiveOr(entry.maxHeight, 0.9);
  const extra = positiveOr(entry.scale, 1);
  const offset = offsetOr(entry.offset, [0, 0, 0]);
  const min = bbox?.min || { x: 0, y: 0, z: 0 };
  const max = bbox?.max || { x: 0, y: 0, z: 0 };
  const sizeX = Math.max(1e-6, finiteOr(max.x - min.x, 1));
  const sizeY = Math.max(1e-6, finiteOr(max.y - min.y, 1));
  const sizeZ = Math.max(1e-6, finiteOr(max.z - min.z, 1));
  const target = fit * Math.sqrt(3);
  const s = Math.min(target / Math.max(sizeX, sizeZ), maxHeight / sizeY) * extra;
  const cx = (min.x + max.x) / 2;
  const cz = (min.z + max.z) / 2;
  return {
    scale: s,
    offset: [-cx * s + offset[0], -min.y * s + offset[1], -cz * s + offset[2]],
    rotationY: (finiteOr(entry.rotationY, 0) * Math.PI) / 180,
  };
}

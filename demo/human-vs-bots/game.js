import {
  createAIOpponentController,
  createLocalOpenAIProvider,
  createMcpProvider,
  createProxyProvider,
  getAntiFarmMetadata,
} from './ai-opponent.js';
import {
  advanceCity,
  bordersShare,
  canQueueItem,
  captureCity,
  chooseAutoBuild,
  cityEconomy,
  claimCityTerritory,
  createHexCity,
  DOMINION_HOLD_TURNS,
  DOMINION_SHARE,
  dominionWinner,
  foundCityBlocker,
  isSideEliminated,
  nextCityName,
  productionOptionsFor,
  queueItem,
  releaseCityTerritory,
  removeQueueItem,
  transferCityTerritory,
  updateDominionStreaks,
} from './empire.js';

const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d');
const HEX_SIZE = 34;
const SQRT3 = Math.sqrt(3);

const ASSET_BASE = '../civ-lite/assets/unciv/';
const TERRAIN_FILES = {
  plains: 'Grassland.png',
  forest: 'Forest.png',
  hill: 'Hill.png',
  water: 'Coast.png',
  desert: 'Desert.png',
};

const UNIT_DEFS = {
  warrior: { hp: 95, atk: 16, sprite: 'Warrior.png', label: 'W' },
  car: { hp: 130, atk: 23, sprite: 'Tank.png', label: 'C' },
  robot: { hp: 120, atk: 20, sprite: 'Infantry.png', label: 'R' },
  settler: { hp: 40, atk: 0, sprite: 'Settler.png', label: 'S', canAttack: false },
};

// Difficulty scales the bot side's city production.
const DIFFICULTY_PROD = { easy: 0.85, normal: 1, hard: 1.15 };

const QUEUE_REASON_TEXT = {
  'settler-needs-pop-2': 'A settler needs the city at pop 2 or more (it costs 1 pop).',
  'already-built': 'That building already stands in this city.',
  'already-queued': 'That building is already in the queue.',
  'unknown-item': 'Unknown production item.',
};

const FOUND_REASON_TEXT = {
  water: 'Cannot found a city on water.',
  'too-close-to-city': 'Too close: a city needs 3 hexes of distance from every other city.',
  'enemy-territory': 'Cannot found inside enemy territory.',
  'off-map': 'That tile is off the map.',
};

const LLM_MODELS = {
  'claude-3-5-sonnet': { name: 'Claude 3.5 Sonnet', difficulty: 'Hard', atkMul: 1.08, hpMul: 1.05, style: 'balanced' },
  'claude-3-opus': { name: 'Claude 3 Opus', difficulty: 'Very Hard', atkMul: 1.14, hpMul: 1.1, style: 'aggressive' },
  'clawbot-v2': { name: 'Clawbot v2', difficulty: 'Medium', atkMul: 1.0, hpMul: 1.0, style: 'swarm' },
  'gpt-4o': { name: 'OpenAI GPT-4o', difficulty: 'Hard', atkMul: 1.1, hpMul: 1.04, style: 'balanced' },
  'gpt-4.1-mini': { name: 'OpenAI GPT-4.1 mini', difficulty: 'Medium', atkMul: 0.98, hpMul: 1.03, style: 'defensive' },
  'o1-mini': { name: 'OpenAI o1-mini', difficulty: 'Very Hard', atkMul: 1.12, hpMul: 1.08, style: 'aggressive' },
};

const ui = {
  panelDrawer: document.getElementById('panelDrawer'),
  btnTogglePanel: document.getElementById('btnTogglePanel'),
  btnZoomIn: document.getElementById('btnZoomIn'),
  btnZoomOut: document.getElementById('btnZoomOut'),
  btnZoomReset: document.getElementById('btnZoomReset'),
  walletState: document.getElementById('walletState'),
  humansCount: document.getElementById('humansCount'),
  botsCount: document.getElementById('botsCount'),
  turnCount: document.getElementById('turnCount'),
  phaseState: document.getElementById('phaseState'),
  proofCount: document.getElementById('proofCount'),
  matchState: document.getElementById('matchState'),
  selectedAI: document.getElementById('selectedAI'),
  selectedAIProvider: document.getElementById('selectedAIProvider'),
  selectedMode: document.getElementById('selectedMode'),
  selectedHumanModel: document.getElementById('selectedHumanModel'),
  selectedDifficulty: document.getElementById('selectedDifficulty'),
  humanTerritory: document.getElementById('humanTerritory'),
  botTerritory: document.getElementById('botTerritory'),
  humanCities: document.getElementById('humanCities'),
  botCities: document.getElementById('botCities'),
  humanDominion: document.getElementById('humanDominion'),
  botDominion: document.getElementById('botDominion'),
  walletHint: document.getElementById('walletHint'),
  citySelect: document.getElementById('citySelect'),
  cityInfo: document.getElementById('cityInfo'),
  queueList: document.getElementById('queueList'),
  btnFound: document.getElementById('btnFound'),
  aiSelect: document.getElementById('aiSelect'),
  aiProviderSelect: document.getElementById('aiProviderSelect'),
  aiEndpointInput: document.getElementById('aiEndpointInput'),
  aiModelInput: document.getElementById('aiModelInput'),
  aiConnectionState: document.getElementById('aiConnectionState'),
  btnTestAiProvider: document.getElementById('btnTestAiProvider'),
  modeSelect: document.getElementById('modeSelect'),
  llmHumanSelect: document.getElementById('llmHumanSelect'),
  difficultySelect: document.getElementById('difficultySelect'),
  produceSelect: document.getElementById('produceSelect'),
  resultBanner: document.getElementById('resultBanner'),
  log: document.getElementById('log'),
  btnConnect: document.getElementById('btnConnect'),
  btnStart: document.getElementById('btnStart'),
  btnEndTurn: document.getElementById('btnEndTurn'),
  btnProduce: document.getElementById('btnProduce'),
  btnConquer: document.getElementById('btnConquer'),
  btnProof: document.getElementById('btnProof'),
  btnExportProofs: document.getElementById('btnExportProofs'),
  btnEnd: document.getElementById('btnEnd'),
  btnReset: document.getElementById('btnReset'),
};

const state = {
  connected: false,
  walletless: false,
  inMatch: false,
  phase: 'player',
  turn: 0,
  matchMode: 'human-vs-llm',
  selectedAI: 'claude-3-5-sonnet',
  selectedHumanModel: 'claude-3-5-sonnet',
  selectedDifficulty: 'normal',
  aiOpponent: {
    provider: 'heuristic',
    endpoint: '/api/ai-opponent/decide',
    model: 'claude-3-5-sonnet',
    connectionState: 'Heuristic fallback ready',
  },
  mapCells: [],
  mapByKey: {},
  humansByPos: {},
  botsByPos: {},
  humans: [],
  bots: [],
  cities: [],
  cityByPos: {},
  dominion: { human: 0, bot: 0 },
  proofs: [],
  nextId: 1,
  selectedUnitId: null,
  selectedCityId: null,
  captureMode: false,
  camera: {
    zoom: 1,
    minZoom: 0.75,
    maxZoom: 1.8,
  },
  assets: {
    terrains: {},
    units: {
      warrior: null,
      car: null,
      robot: null,
      settler: null,
    },
    city: null,
    uiCrosshair: null,
  },
};

const StellarGameService = {
  async connectWallet() {
    await delay(350);
    return { address: 'GHUMANVSBOTSDEMO12345XYZ' };
  },
  async start_game(payload) {
    await delay(260);
    return { txHash: 'tx_start_' + Date.now(), payload };
  },
  async submit_zk_proof(payload) {
    await delay(420);
    return { proofId: 'proof_' + Math.floor(Math.random() * 99999), payload };
  },
  async end_game(result) {
    await delay(260);
    return { txHash: 'tx_end_' + Date.now(), result };
  },
};

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function key(q, r) { return `${q},${r}`; }

function getModelProfile(modelId) {
  return LLM_MODELS[modelId] || LLM_MODELS['claude-3-5-sonnet'];
}

function getOpponentProfile() {
  return getModelProfile(state.selectedAI);
}

function getHumanSideProfile() {
  if (state.matchMode !== 'llm-vs-llm') return null;
  return getModelProfile(state.selectedHumanModel);
}

function formatModelLabel(modelId) {
  const p = getModelProfile(modelId);
  return `${p.name} (${p.difficulty})`;
}

function aiProviderLabel(providerId = state.aiOpponent.provider) {
  if (providerId === 'proxy') return 'Cloud Proxy';
  if (providerId === 'local-openai') return 'Local OpenAI-compatible';
  if (providerId === 'mcp') return 'MCP Tool';
  return 'Heuristic';
}

const HEX_DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
];

function hexDistance(aq, ar, bq, br) {
  const as = -aq - ar;
  const bs = -bq - br;
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(as - bs)) / 2;
}

function hexToPixel(q, r) {
  return {
    x: HEX_SIZE * SQRT3 * (q + r / 2) + 58,
    y: HEX_SIZE * 1.5 * r + 58,
  };
}

function noise(x, y) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function getNeighbors(q, r) {
  return HEX_DIRS
    .map(([dq, dr]) => ({ q: q + dq, r: r + dr }))
    .filter(p => state.mapByKey[key(p.q, p.r)]);
}

function isPassable(q, r) {
  const cell = state.mapByKey[key(q, r)];
  return !!cell && cell.terrain !== 'water';
}

function isOccupied(q, r) {
  const pos = key(q, r);
  return !!state.humansByPos[pos] || !!state.botsByPos[pos];
}

function getCellUnit(q, r, kind) {
  const id = kind === 'human' ? state.humansByPos[key(q, r)] : state.botsByPos[key(q, r)];
  return id ? getUnitById(id) : null;
}

function applyCameraTransform() {
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const zoom = state.camera.zoom;
  ctx.translate(cx, cy);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);
}

function screenToWorld(screenX, screenY) {
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const zoom = state.camera.zoom;
  return {
    x: (screenX - cx) / zoom + cx,
    y: (screenY - cy) / zoom + cy,
  };
}

function setZoom(nextZoom) {
  const z = Math.max(state.camera.minZoom, Math.min(state.camera.maxZoom, nextZoom));
  state.camera.zoom = z;
  if (ui.btnZoomReset) {
    ui.btnZoomReset.textContent = `${Math.round(z * 100)}%`;
  }
}

function pickCell(px, py) {
  let best = null;
  let bestDist = Infinity;
  for (const c of state.mapCells) {
    const d = Math.hypot(c.x - px, c.y - py);
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return bestDist <= HEX_SIZE ? best : null;
}

function loadImage(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadAssets() {
  const terrainPromises = Object.entries(TERRAIN_FILES).map(async ([type, file]) => {
    state.assets.terrains[type] = await loadImage(ASSET_BASE + file);
  });

  const [warrior, car, robot, settler, city, crosshair] = await Promise.all([
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.warrior.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.car.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.robot.sprite),
    loadImage(ASSET_BASE + 'units/' + UNIT_DEFS.settler.sprite),
    loadImage(ASSET_BASE + 'City_center-Ancient_era.png'),
    loadImage(ASSET_BASE + 'Crosshair.png'),
    ...terrainPromises,
  ]);

  state.assets.units.warrior = warrior;
  state.assets.units.car = car;
  state.assets.units.robot = robot;
  state.assets.units.settler = settler;
  state.assets.city = city;
  state.assets.uiCrosshair = crosshair;
}

function log(text, cls = '') {
  const row = document.createElement('div');
  row.className = cls;
  row.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  ui.log.prepend(row);
  while (ui.log.children.length > 90) ui.log.lastChild.remove();
}

function buildMap() {
  state.mapCells = [];
  state.mapByKey = {};
  const rows = 13;
  const cols = 18;
  const centerQ = (cols - 1) / 2;
  const centerR = (rows - 1) / 2;
  const qRadius = 7.1;
  const rRadius = 5.4;

  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      const { x, y } = hexToPixel(q, r);
      if (x < 30 || y < 30 || x > canvas.width - 30 || y > canvas.height - 30) continue;

      const normQ = (q - centerQ) / qRadius;
      const normR = (r - centerR) / rRadius;
      const radial = Math.sqrt(normQ * normQ + normR * normR);
      const shorelineNoise = (noise(q * 0.83 + 10, r * 0.91 + 15) - 0.5) * 0.18;
      const islandShape = radial + shorelineNoise;
      const forceWaterRing = q <= 1 || q >= cols - 2 || r <= 0 || r >= rows - 1;

      let terrain;
      if (forceWaterRing || islandShape > 0.92) {
        terrain = 'water';
      } else {
        const n = noise(q + 31, r + 17);
        const elevation = 1 - islandShape;
        if (elevation > 0.44 && n > 0.82) terrain = 'hill';
        else if (n < 0.5) terrain = 'plains';
        else if (n < 0.82) terrain = 'forest';
        else terrain = 'desert';
      }

      // Land starts neutral: ownership now comes from city borders.
      const cell = { q, r, x, y, terrain, owner: 'neutral' };
      state.mapCells.push(cell);
      state.mapByKey[key(q, r)] = cell;
    }
  }
}

function nearestPassable(q, r, minQ, maxQ) {
  const candidatesInBand = state.mapCells
    .filter(c => c.q >= minQ && c.q <= maxQ && c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  if (candidatesInBand[0]) return candidatesInBand[0];

  const fallback = state.mapCells
    .filter(c => c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  return fallback[0] || null;
}

// Capital site near the former HQ / tech-core anchor: plains within 2 hexes
// when there is one (so the capital can grow), otherwise the nearest land.
function pickCapitalSite(q, r, minQ, maxQ) {
  const land = state.mapCells
    .filter(c => c.q >= minQ && c.q <= maxQ && c.terrain !== 'water')
    .sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  const plains = land.find(c => c.terrain === 'plains' && hexDistance(q, r, c.q, c.r) <= 2);
  return plains || land[0] || nearestPassable(q, r, minQ, maxQ);
}

function sideLabel(side) {
  if (state.matchMode === 'llm-vs-llm') return side === 'human' ? 'LLM A' : 'Opponent LLM';
  return side === 'human' ? 'Humans' : 'Bots';
}

function getCityById(id) {
  return state.cities.find(city => city.id === id) || null;
}

function getCityAt(q, r) {
  const id = state.cityByPos[key(q, r)];
  return id ? getCityById(id) : null;
}

function citiesOf(side) {
  return state.cities.filter(city => city.owner === side);
}

function addCity(owner, q, r, { capital = false, foundedTurn = state.turn } = {}) {
  const city = createHexCity({
    id: state.nextId++,
    owner,
    name: nextCityName(owner, state.cities),
    q,
    r,
    capital,
    foundedTurn,
  });
  state.cities.push(city);
  state.cityByPos[key(q, r)] = city.id;
  claimCityTerritory(state.mapByKey, city);
  return city;
}

// Each side starts with a capital on the former HQ / tech-core site.
function placeCapitals() {
  state.cities = [];
  state.cityByPos = {};
  const humanSite = pickCapitalSite(2, 6, 0, 5);
  const botSite = pickCapitalSite(14, 6, 11, 17);
  if (!humanSite || !botSite) return false;
  addCity('human', humanSite.q, humanSite.r, { capital: true, foundedTurn: 0 });
  addCity('bot', botSite.q, botSite.r, { capital: true, foundedTurn: 0 });
  return true;
}

function initializeArenaWithRetries(maxAttempts = 8) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    buildMap();
    if (!placeCapitals()) continue;
    addInitialUnits();
    return true;
  }
  return false;
}

function placeUnit(unit, q, r) {
  unit.q = q;
  unit.r = r;
  if (unit.kind === 'human') state.humansByPos[key(q, r)] = unit.id;
  else state.botsByPos[key(q, r)] = unit.id;
}

function clearUnitPos(unit) {
  const pos = key(unit.q, unit.r);
  if (unit.kind === 'human') delete state.humansByPos[pos];
  else delete state.botsByPos[pos];
}

function moveUnit(unit, q, r) {
  clearUnitPos(unit);
  placeUnit(unit, q, r);
  unit.acted = true;
}

function getUnitById(id) {
  return state.humans.find(u => u.id === id) || state.bots.find(u => u.id === id);
}

function removeUnit(unit) {
  unit.alive = false;
  clearUnitPos(unit);
}

function createUnit(kind, unitType) {
  const def = UNIT_DEFS[unitType];
  const difficultyMul = state.selectedDifficulty === 'hard'
    ? (kind === 'bot' ? 1.12 : 0.95)
    : state.selectedDifficulty === 'easy'
      ? (kind === 'bot' ? 0.9 : 1.06)
      : 1;

  let modelAtkMul = 1;
  let modelHpMul = 1;
  if (kind === 'bot') {
    const profile = getOpponentProfile();
    modelAtkMul = profile.atkMul;
    modelHpMul = profile.hpMul;
  } else if (state.matchMode === 'llm-vs-llm') {
    const profile = getHumanSideProfile();
    modelAtkMul = profile?.atkMul ?? 1;
    modelHpMul = profile?.hpMul ?? 1;
  }

  return {
    id: state.nextId++,
    kind,
    unitType,
    q: 0,
    r: 0,
    hp: Math.round(def.hp * difficultyMul * modelHpMul),
    hpMax: Math.round(def.hp * difficultyMul * modelHpMul),
    // Settlers never fight, so they skip the minimum attack floor.
    atk: def.canAttack === false ? 0 : Math.max(6, Math.round(def.atk * difficultyMul * modelAtkMul)),
    acted: false,
    selected: false,
    alive: true,
  };
}

// A free hex next to the city (never inside an enemy city), else the city
// tile itself when it is empty.
function availableSpawnHex(city) {
  const options = getNeighbors(city.q, city.r)
    .filter(c => isPassable(c.q, c.r) && !isOccupied(c.q, c.r))
    .filter(c => {
      const other = getCityAt(c.q, c.r);
      return !other || other.owner === city.owner;
    });
  if (options[0]) return options[0];
  if (!isOccupied(city.q, city.r)) return { q: city.q, r: city.r };
  return null;
}

// The starting settler stands 2 hexes from its capital, on the side with the
// most room to found, so one step puts it on a legal city site.
function settlerStartHex(city) {
  const mapCenterQ = 8.5;
  const mapCenterR = 6;
  const candidates = state.mapCells
    .filter(c => c.terrain !== 'water' && !isOccupied(c.q, c.r))
    .filter(c => hexDistance(city.q, city.r, c.q, c.r) === 2)
    .map(c => {
      const room = getNeighbors(c.q, c.r)
        .filter(n => isPassable(n.q, n.r))
        .filter(n => state.cities.every(other => hexDistance(other.q, other.r, n.q, n.r) >= 3))
        .length;
      return { c, room, centre: hexDistance(c.q, c.r, Math.round(mapCenterQ), mapCenterR) };
    })
    .sort((a, b) => (b.room - a.room) || (a.centre - b.centre));
  return candidates[0]?.c || availableSpawnHex(city);
}

function addInitialUnits() {
  state.humans = [];
  state.bots = [];
  state.humansByPos = {};
  state.botsByPos = {};

  const templates = {
    human: ['warrior', 'warrior', 'car'],
    bot: ['robot', 'robot', 'robot'],
  };

  for (const side of ['human', 'bot']) {
    const capital = citiesOf(side)[0];
    if (!capital) continue;
    const roster = side === 'human' ? state.humans : state.bots;

    const settler = createUnit(side, 'settler');
    const settlerSpot = settlerStartHex(capital);
    if (settlerSpot) {
      placeUnit(settler, settlerSpot.q, settlerSpot.r);
      roster.push(settler);
    }

    for (const unitType of templates[side]) {
      const unit = createUnit(side, unitType);
      const spawn = availableSpawnHex(capital);
      if (spawn) {
        placeUnit(unit, spawn.q, spawn.r);
        roster.push(unit);
      }
    }
  }
}

function getSelectedHuman() {
  if (!state.selectedUnitId) return null;
  const unit = getUnitById(state.selectedUnitId);
  if (!unit || !unit.alive || unit.kind !== 'human') return null;
  return unit;
}

function canUnitAttack(unit) {
  return UNIT_DEFS[unit.unitType]?.canAttack !== false;
}

function attack(attacker, defender) {
  if (!canUnitAttack(attacker)) {
    log('Settlers cannot attack', 'warn');
    return false;
  }
  const cell = state.mapByKey[key(defender.q, defender.r)];
  const terrainDef = cell?.terrain === 'forest' ? 1.14 : cell?.terrain === 'hill' ? 1.22 : 1;
  const dmg = Math.max(6, Math.round(attacker.atk / terrainDef));
  defender.hp -= dmg;
  attacker.acted = true;
  log(`${attacker.kind.toUpperCase()} ${attacker.unitType} hits ${defender.kind.toUpperCase()} ${defender.unitType} for ${dmg}`);
  if (defender.hp <= 0) {
    removeUnit(defender);
    log(`${defender.kind.toUpperCase()} ${defender.unitType} destroyed`, 'ok');
  }
  return true;
}

// Moving a non-settler into an empty enemy city captures it (-1 pop) or
// razes it when that leaves 0 pop.
function captureCityWith(unit, city) {
  const previousOwner = city.owner;
  const result = captureCity(city, unit.kind);
  if (result.razed) {
    releaseCityTerritory(state.mapCells, city.id);
    state.cities = state.cities.filter(candidate => candidate.id !== city.id);
    delete state.cityByPos[key(city.q, city.r)];
    if (state.selectedCityId === city.id) state.selectedCityId = null;
    log(`${sideLabel(unit.kind)} razed ${city.name} (${sideLabel(previousOwner)})`, unit.kind === 'human' ? 'ok' : 'warn');
    return;
  }
  Object.assign(city, result.city);
  transferCityTerritory(state.mapCells, city);
  claimCityTerritory(state.mapByKey, city);
  log(`${sideLabel(unit.kind)} captured ${city.name} from ${sideLabel(previousOwner)} (pop ${city.pop})`, unit.kind === 'human' ? 'ok' : 'warn');
}

// Every unit move goes through here: no tile painting, only city capture.
function enterCell(unit, q, r) {
  const city = getCityAt(q, r);
  if (unit.unitType === 'settler' && city && city.owner !== unit.kind) return false;
  moveUnit(unit, q, r);
  if (city && city.owner !== unit.kind) captureCityWith(unit, city);
  return true;
}

function foundCity(unit) {
  if (!unit?.alive || unit.unitType !== 'settler') return false;
  if (unit.acted) {
    log('This settler already acted this turn', 'warn');
    return false;
  }
  const blocker = foundCityBlocker(state.mapByKey, state.cities, unit.q, unit.r, unit.kind);
  if (blocker) {
    log(FOUND_REASON_TEXT[blocker] || 'Cannot found a city here.', 'warn');
    return false;
  }
  unit.acted = true;
  removeUnit(unit);
  if (state.selectedUnitId === unit.id) state.selectedUnitId = null;
  const city = addCity(unit.kind, unit.q, unit.r, { foundedTurn: state.turn });
  if (unit.kind === 'human') state.selectedCityId = city.id;
  log(`${sideLabel(unit.kind)} founded ${city.name} at ${city.q},${city.r}`, unit.kind === 'human' ? 'ok' : 'warn');
  return true;
}

function captureCell(unit, cell) {
  if (unit.acted) {
    log(`Unit ${unit.id} already used action this turn`, 'warn');
    return false;
  }
  if (unit.unitType === 'settler') {
    log('Settlers cannot conquer tiles', 'warn');
    return false;
  }
  if (!isPassable(cell.q, cell.r)) {
    log('Cannot conquer water tile', 'warn');
    return false;
  }
  if (hexDistance(unit.q, unit.r, cell.q, cell.r) !== 1) {
    log('Conquer target must be adjacent', 'warn');
    return false;
  }
  if (isOccupied(cell.q, cell.r) && !getCellUnit(cell.q, cell.r, 'human')) {
    log('Clear enemy unit first to conquer this tile', 'warn');
    return false;
  }
  if (cell.owner === 'human') {
    log('Tile already belongs to humans', 'warn');
    return false;
  }

  cell.owner = 'human';
  unit.acted = true;
  state.captureMode = false;
  log(`Tile ${cell.q},${cell.r} conquered by humans`, 'ok');
  return true;
}

function nearestEnemy(unit, enemies) {
  let best = null;
  let bestDist = Infinity;
  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const d = hexDistance(unit.q, unit.r, enemy.q, enemy.r);
    if (d < bestDist) {
      best = enemy;
      bestDist = d;
    }
  }
  return { target: best, dist: bestDist };
}

// Settler heuristic: found a city when legal; otherwise step away from
// existing cities toward a legal site, keeping clear of enemy units.
function chooseSettlerAction(unit, teamKind, legalActions) {
  const found = legalActions.find(action => action.type === 'found_city');
  if (found) return found;
  const wait = legalActions.find(action => action.type === 'wait') || null;
  const moves = legalActions.filter(action => action.type === 'move');
  if (!moves.length) return wait;

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? state.humans : state.bots).filter(u => u.alive && u.unitType !== 'settler');
  const ownCities = citiesOf(teamKind);

  const score = (q, r) => {
    const nearestCity = state.cities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const nearestOwn = ownCities.reduce((best, city) => Math.min(best, hexDistance(city.q, city.r, q, r)), Infinity);
    const threat = enemies.filter(enemy => hexDistance(enemy.q, enemy.r, q, r) <= 1).length;
    const legalSite = !foundCityBlocker(state.mapByKey, state.cities, q, r, teamKind);
    let value = Math.min(nearestCity, 3) * 10 - threat * 25;
    if (legalSite) value += 40;
    if (Number.isFinite(nearestOwn)) value += nearestOwn <= 5 ? nearestOwn : 5 - (nearestOwn - 5) * 2;
    return value;
  };

  const ranked = moves
    .map(move => ({ move, value: score(move.q, move.r) }))
    .sort((a, b) => b.value - a.value);
  return ranked[0].move;
}

function chooseHeuristicAction(unit, teamKind, legalActions) {
  if (unit.unitType === 'settler') return chooseSettlerAction(unit, teamKind, legalActions);

  const enemyKind = teamKind === 'human' ? 'bot' : 'human';
  const enemies = (enemyKind === 'human' ? state.humans : state.bots).filter(u => u.alive);
  const enemyCities = citiesOf(enemyKind);
  if (!enemies.length && !enemyCities.length) return legalActions.find(action => action.type === 'wait') || null;

  const profile = teamKind === 'bot' ? getOpponentProfile() : (getHumanSideProfile() || getModelProfile('clawbot-v2'));
  const style = profile.style;

  const attackAction = legalActions.find(action => action.type === 'attack');
  if (attackAction) return attackAction;

  // Walking into an empty enemy city captures it.
  const captureMove = legalActions.find(action => action.type === 'move' && getCityAt(action.q, action.r)?.owner === enemyKind);
  if (captureMove) return captureMove;

  const shouldConquer = style === 'defensive' ? Math.random() < 0.7 : style === 'swarm' ? Math.random() < 0.55 : Math.random() < 0.4;
  const conquerAction = legalActions.find(action => action.type === 'conquer');
  if (conquerAction && shouldConquer) return conquerAction;

  const { target: unitTarget, dist: unitDist } = nearestEnemy(unit, enemies);
  const { target: cityTarget, dist: cityDist } = nearestEnemy(unit, enemyCities.map(city => ({ ...city, alive: true })));
  const target = cityTarget && cityDist <= unitDist ? cityTarget : unitTarget || cityTarget;
  if (!target) return legalActions.find(action => action.type === 'wait') || null;

  const moveActions = legalActions.filter(action => action.type === 'move');
  if (!moveActions.length) return legalActions.find(action => action.type === 'wait') || null;

  moveActions.sort((a, b) => {
    const da = hexDistance(a.q, a.r, target.q, target.r);
    const db = hexDistance(b.q, b.r, target.q, target.r);
    if (style === 'defensive') return db - da;
    return da - db;
  });

  return moveActions[0];
}

function getMcpClient(toolName) {
  const bridge = globalThis.HumanVsBotsMcp;
  if (typeof bridge?.callTool === 'function') return bridge;
  if (typeof bridge?.[toolName] === 'function') {
    return { callTool: (name, payload) => bridge[name](payload) };
  }
  return null;
}

function createConfiguredAiProvider(unit, teamKind) {
  const provider = state.aiOpponent.provider;
  if (provider === 'proxy') {
    return createProxyProvider({
      endpoint: state.aiOpponent.endpoint || '/api/ai-opponent/decide',
      model: state.aiOpponent.model || state.selectedAI,
    });
  }
  if (provider === 'local-openai') {
    return createLocalOpenAIProvider({
      baseUrl: state.aiOpponent.endpoint || 'http://localhost:11434/v1',
      model: state.aiOpponent.model || 'llama3.1',
    });
  }
  if (provider === 'mcp') {
    return createMcpProvider({
      toolName: state.aiOpponent.model || 'decideTurn',
      mcpClient: getMcpClient(state.aiOpponent.model || 'decideTurn'),
    });
  }
  return {
    id: 'heuristic',
    decideTurn: async ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions),
  };
}

function applyAiAction(action, teamKind) {
  if (!action) return false;
  const unit = getUnitById(action.unitId);
  if (!unit?.alive || unit.acted || unit.kind !== teamKind) return false;

  if (action.type === 'attack') {
    const target = getUnitById(action.targetId);
    if (!target?.alive || !canUnitAttack(unit)) return false;
    return attack(unit, target);
  }

  if (action.type === 'found_city') {
    return foundCity(unit);
  }

  if (action.type === 'conquer') {
    const cell = state.mapByKey[key(action.q, action.r)];
    if (unit.unitType === 'settler') return false;
    if (!cell || cell.terrain === 'water' || isOccupied(action.q, action.r)) return false;
    cell.owner = teamKind;
    unit.acted = true;
    log(`${teamKind.toUpperCase()} ${unit.unitType} conquered ${action.q},${action.r}`, teamKind === 'bot' ? 'warn' : 'ok');
    return true;
  }

  if (action.type === 'move') {
    if (!isPassable(action.q, action.r) || isOccupied(action.q, action.r)) return false;
    if (!enterCell(unit, action.q, action.r)) return false;
    log(`${teamKind.toUpperCase()} ${unit.unitType} moved`);
    return true;
  }

  if (action.type === 'wait') {
    unit.acted = true;
    return true;
  }
  return false;
}

async function chooseAiAction(unit, teamKind) {
  const provider = createConfiguredAiProvider(unit, teamKind);
  const controller = createAIOpponentController({
    provider,
    fallbackDecider: ({ legalActions }) => chooseHeuristicAction(unit, teamKind, legalActions),
  });

  const decision = await controller.decideUnitAction({ gameState: state, unit, teamKind });
  if (decision.source === 'fallback' && provider.id !== 'heuristic') {
    if (decision.reason === 'timeout') {
      log(`${aiProviderLabel(provider.id)} timed out; heuristic fallback used`, 'warn');
    } else {
      log(`${aiProviderLabel(provider.id)} returned no legal action; heuristic fallback used`, 'warn');
    }
  }
  if (decision.rationale && provider.id !== 'heuristic') {
    log(`${sideLabel(teamKind)} ${unit.unitType}: ${decision.rationale}`);
  }
  applyAiAction(decision.action, teamKind);
}

function countTerritory(owner) {
  return state.mapCells.filter(c => c.owner === owner).length;
}

function borderShares() {
  return {
    human: bordersShare(state.mapCells, state.cities, 'human'),
    bot: bordersShare(state.mapCells, state.cities, 'bot'),
  };
}

// Dominion streaks advance once per completed turn.
function updateDominion() {
  state.dominion = updateDominionStreaks(state.dominion, borderShares(), DOMINION_SHARE);
}

function checkVictory() {
  if (!state.inMatch) return false;
  const humanWinLabel = state.matchMode === 'llm-vs-llm' ? 'LLM A Wins' : 'Humans Win';
  const botWinLabel = state.matchMode === 'llm-vs-llm' ? 'Opponent LLM Wins' : 'Bots Win';
  const allUnits = [...state.humans, ...state.bots];

  // Conquest: a side with no cities and no living settler is out.
  const humanOut = isSideEliminated('human', state.cities, allUnits);
  const botOut = isSideEliminated('bot', state.cities, allUnits);
  if (humanOut && botOut) {
    finishMatch('Draw');
    return true;
  }
  if (botOut) {
    finishMatch(`${humanWinLabel} by Conquest`);
    return true;
  }
  if (humanOut) {
    finishMatch(`${botWinLabel} by Conquest`);
    return true;
  }

  // Dominion: 60% of land inside own city borders, held for 3 turns.
  const dominion = dominionWinner(state.dominion, DOMINION_HOLD_TURNS);
  if (dominion) {
    finishMatch(`${dominion === 'human' ? humanWinLabel : botWinLabel} by Dominion`);
    return true;
  }

  return false;
}

function updateProduceOptions() {
  const prev = ui.produceSelect.value;
  ui.produceSelect.innerHTML = '';
  for (const option of productionOptionsFor('human')) {
    const node = document.createElement('option');
    node.value = option.id;
    node.textContent = `${option.label} (${option.cost})`;
    ui.produceSelect.appendChild(node);
  }
  if ([...ui.produceSelect.options].some(option => option.value === prev)) ui.produceSelect.value = prev;
}

function getSelectedCity() {
  return state.selectedCityId ? getCityById(state.selectedCityId) : null;
}

function canManageCity(city) {
  return !!city && city.owner === 'human' && state.matchMode === 'human-vs-llm';
}

function addToQueue() {
  if (state.matchMode !== 'human-vs-llm') {
    log('City queues are run by the AI in LLM vs LLM mode', 'warn');
    return;
  }
  const city = getSelectedCity();
  if (!canManageCity(city)) {
    log('Select one of your cities first', 'warn');
    return;
  }
  const result = queueItem(city, ui.produceSelect.value);
  if (!result.ok) {
    log(QUEUE_REASON_TEXT[result.reason] || 'Cannot queue that item.', 'warn');
    return;
  }
  city.queue = result.city.queue;
  const item = city.queue.items.at(-1);
  log(`${city.name}: queued ${item.label}`, 'ok');
  syncUi();
}

function removeFromQueue(index) {
  const city = getSelectedCity();
  if (!canManageCity(city)) return;
  const item = city.queue.items[index];
  city.queue = removeQueueItem(city, index).queue;
  if (item) log(`${city.name}: removed ${item.label} from the queue`);
  syncUi();
}

function autoQueue(city, side) {
  const roster = side === 'human' ? state.humans : state.bots;
  const own = citiesOf(side);
  const queuedSettlers = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.unitType === 'settler').length, 0);
  const queuedMilitary = own.reduce((sum, c) => sum + c.queue.items.filter(item => item.kind === 'unit' && item.unitType !== 'settler').length, 0);
  const settlersPending = roster.filter(u => u.alive && u.unitType === 'settler').length + queuedSettlers;
  const militaryCount = roster.filter(u => u.alive && u.unitType !== 'settler').length + queuedMilitary;
  const itemId = chooseAutoBuild({ side, city, cityCount: own.length, settlersPending, militaryCount });
  const result = queueItem(city, itemId);
  if (result.ok) city.queue = result.city.queue;
}

function spawnFromCity(city, item) {
  const spawn = availableSpawnHex(city);
  if (!spawn) {
    // Nowhere to stand: keep the finished unit at the head of the queue.
    city.queue.items.unshift({ ...item });
    city.queue.progress = item.cost;
    log(`${city.name}: ${item.label} is ready but every adjacent hex is blocked`, 'warn');
    return;
  }
  const unit = createUnit(city.owner, item.unitType);
  placeUnit(unit, spawn.q, spawn.r);
  (city.owner === 'human' ? state.humans : state.bots).push(unit);
  log(`${city.name} trained ${item.label}`, city.owner === 'human' ? 'ok' : 'warn');
}

// City phase for one side: grow, run each production queue, spawn finished
// units, add finished buildings and refresh borders.
function runCityPhase(side) {
  const own = citiesOf(side);
  const autoBuild = side === 'bot' || state.matchMode === 'llm-vs-llm';
  const prodMultiplier = side === 'bot' ? (DIFFICULTY_PROD[state.selectedDifficulty] ?? 1) : 1;

  for (const city of own) {
    if (autoBuild && city.queue.items.length === 0) autoQueue(city, side);
    const result = advanceCity(city, state.mapByKey, { empireCityCount: own.length, prodMultiplier });
    Object.assign(city, result.city);
    if (result.grew) log(`${city.name} grew to pop ${city.pop}`, side === 'human' ? 'ok' : '');
    claimCityTerritory(state.mapByKey, city);

    for (const item of result.completed) {
      if (item.kind === 'unit') spawnFromCity(city, item);
      else log(`${city.name} built ${item.label}`, side === 'human' ? 'ok' : 'warn');
    }
    if (!autoBuild && result.blocked.length) {
      log(`${city.name}: settler ready, waiting for pop 2`, 'warn');
    }
  }
}

function selectCity(city) {
  state.selectedCityId = city ? city.id : null;
  if (city) log(`Selected ${city.name} (${sideLabel(city.owner)})`);
  syncUi();
}

function handlePlayerCellClick(cell) {
  const cityOnCell = getCityAt(cell.q, cell.r);
  if (!state.inMatch || state.phase !== 'player' || state.matchMode !== 'human-vs-llm') {
    // Outside the player's turn a click only inspects cities.
    if (cityOnCell) selectCity(cityOnCell);
    return;
  }

  const humanOnCell = getCellUnit(cell.q, cell.r, 'human');
  const botOnCell = getCellUnit(cell.q, cell.r, 'bot');
  const selectedBefore = getSelectedHuman();
  const movingIntoCity = cityOnCell && !humanOnCell && selectedBefore && !selectedBefore.acted
    && hexDistance(selectedBefore.q, selectedBefore.r, cell.q, cell.r) === 1;

  if (cityOnCell && !movingIntoCity && !state.captureMode && (!humanOnCell || humanOnCell.acted)) {
    selectCity(cityOnCell);
    return;
  }

  if (humanOnCell) {
    if (humanOnCell.acted) {
      log(`Human ${humanOnCell.unitType} already acted`, 'warn');
      return;
    }
    state.humans.forEach(u => { u.selected = false; });
    humanOnCell.selected = true;
    state.selectedUnitId = humanOnCell.id;
    state.captureMode = false;
    if (cityOnCell) state.selectedCityId = cityOnCell.id;
    log(`Selected human ${humanOnCell.unitType}`);
    syncUi();
    return;
  }

  const selected = getSelectedHuman();
  if (!selected || selected.acted) return;

  if (state.captureMode) {
    captureCell(selected, cell);
    checkVictory();
    syncUi();
    return;
  }

  const dist = hexDistance(selected.q, selected.r, cell.q, cell.r);
  if (dist !== 1) {
    log('Move/attack target must be adjacent', 'warn');
    return;
  }

  if (botOnCell) {
    if (!canUnitAttack(selected)) {
      log('Settlers cannot attack', 'warn');
      return;
    }
    attack(selected, botOnCell);
  } else if (!isOccupied(cell.q, cell.r) && isPassable(cell.q, cell.r)) {
    if (selected.unitType === 'settler' && cityOnCell && cityOnCell.owner !== 'human') {
      log('Settlers cannot capture cities', 'warn');
      return;
    }
    // Moving no longer paints tiles: borders come from cities.
    enterCell(selected, cell.q, cell.r);
    log(`Human ${selected.unitType} moved`);
  }

  checkVictory();
  syncUi();
}

function foundCityWithSelected() {
  const selected = getSelectedHuman();
  if (!selected || selected.unitType !== 'settler') {
    log('Select a settler first', 'warn');
    return;
  }
  if (state.matchMode !== 'human-vs-llm' || !state.inMatch || state.phase !== 'player') return;
  foundCity(selected);
  checkVictory();
  syncUi();
}

function currentAntiFarm() {
  return getAntiFarmMetadata({
    matchMode: state.matchMode,
    aiControlsHumanSide: state.matchMode === 'llm-vs-llm',
    opponentProvider: state.aiOpponent.provider,
    walletless: state.walletless,
  });
}

function totalPop(side) {
  return citiesOf(side).reduce((sum, city) => sum + city.pop, 0);
}

function buildProofSnapshot(tag = 'turn') {
  const antiFarm = currentAntiFarm();
  const payload = {
    tag,
    turn: state.turn,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent.provider,
    difficulty: state.selectedDifficulty,
    walletless: state.walletless,
    antiFarm,
    humansAlive: state.humans.filter(u => u.alive).length,
    botsAlive: state.bots.filter(u => u.alive).length,
    humanTerritory: countTerritory('human'),
    botTerritory: countTerritory('bot'),
    humanCities: citiesOf('human').length,
    botCities: citiesOf('bot').length,
    humanPop: totalPop('human'),
    botPop: totalPop('bot'),
    timestamp: new Date().toISOString(),
    proofInputHash: btoa(`${state.turn}|${countTerritory('human')}|${countTerritory('bot')}|${state.selectedAI}`),
  };
  state.proofs.push(payload);
  return payload;
}

function resetTurnActors() {
  for (const unit of state.humans) {
    unit.acted = false;
    unit.selected = false;
  }
  for (const unit of state.bots) unit.acted = false;
  state.selectedUnitId = null;
}

function completeTurnCycle(message) {
  resetTurnActors();
  state.turn += 1;
  updateDominion();
  const proof = buildProofSnapshot('turn');
  log(message(proof), 'ok');
  if (state.matchMode === 'human-vs-llm') {
    const idle = citiesOf('human').filter(city => city.queue.items.length === 0);
    if (idle.length) log(`Idle production: ${idle.map(city => city.name).join(', ')}. Pick a city and Add to Queue.`, 'warn');
  }
  checkVictory();
  syncUi();
}

async function runTeamAiTurns(units, teamKind) {
  for (const unit of units.filter(u => u.alive)) {
    await chooseAiAction(unit, teamKind);
    if (checkVictory()) return true;
  }
  return false;
}

let roundInFlight = false;

async function runSimulationRound() {
  state.phase = 'simulation';
  state.captureMode = false;
  syncUi();

  runCityPhase('human');
  if (await runTeamAiTurns(state.humans, 'human')) return;

  runCityPhase('bot');
  if (await runTeamAiTurns(state.bots, 'bot')) return;

  completeTurnCycle(proof => `Round ${state.turn}: ${formatModelLabel(state.selectedHumanModel)} vs ${formatModelLabel(state.selectedAI)} • ${proof.proofInputHash.slice(0, 14)}...`);
}

async function runBotTurn() {
  if (state.phase !== 'player') return;

  state.phase = 'bot';
  state.captureMode = false;
  syncUi();
  log(`Opponent turn: ${formatModelLabel(state.selectedAI)}`);

  runCityPhase('bot');
  if (await runTeamAiTurns(state.bots, 'bot')) return;

  state.phase = 'player';
  completeTurnCycle(proof => `Turn ${state.turn} closed. Proof: ${proof.proofInputHash.slice(0, 14)}...`);
}

async function endPlayerTurn() {
  if (!state.inMatch || roundInFlight) return;
  roundInFlight = true;
  try {
    if (state.matchMode === 'llm-vs-llm') {
      await runSimulationRound();
      return;
    }
    if (state.phase !== 'player') return;
    runCityPhase('human');
    await runBotTurn();
  } finally {
    roundInFlight = false;
    syncUi();
  }
}

function finishMatch(result) {
  if (!state.inMatch) return;
  state.inMatch = false;
  state.captureMode = false;
  ui.resultBanner.textContent = result;
  ui.resultBanner.classList.add('show');
  syncUi();
  log(`Match finished: ${result}`, 'ok');
}

function drawHexCell(cell) {
  const { x, y, terrain } = cell;
  const sprite = state.assets.terrains[terrain];
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    pts.push({ x: x + HEX_SIZE * Math.cos(a), y: y + HEX_SIZE * Math.sin(a) });
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.clip();

  if (sprite) {
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    const terrainSize = HEX_SIZE * 2.16;
    ctx.drawImage(sprite, x - terrainSize / 2, y - terrainSize / 2, terrainSize, terrainSize);
  } else {
    ctx.fillStyle = terrain === 'water'
      ? '#1e3a8a'
      : terrain === 'forest'
        ? '#14532d'
        : terrain === 'hill'
          ? '#6b7280'
          : terrain === 'desert'
            ? '#a16207'
            : '#166534';
    ctx.fillRect(x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2);
  }

  if (cell.owner === 'human') {
    ctx.fillStyle = 'rgba(96, 165, 250, 0.18)';
    ctx.fillRect(x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2);
  } else if (cell.owner === 'bot') {
    ctx.fillStyle = 'rgba(248, 113, 113, 0.18)';
    ctx.fillRect(x - HEX_SIZE, y - HEX_SIZE, HEX_SIZE * 2, HEX_SIZE * 2);
  }

  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.stroke();
}

function drawCity(city) {
  const pos = hexToPixel(city.q, city.r);
  const size = 50;
  const sideColor = city.owner === 'human' ? '#60a5fa' : '#f87171';

  if (state.selectedCityId === city.id) {
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, HEX_SIZE - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  if (state.assets.city) {
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(state.assets.city, pos.x - size / 2, pos.y - size / 2, size, size);
  } else {
    ctx.fillStyle = sideColor;
    ctx.fillRect(pos.x - 14, pos.y - 14, 28, 28);
  }

  // Name plate above the city.
  ctx.font = 'bold 11px system-ui';
  ctx.textAlign = 'center';
  const label = city.capital ? `${city.name} *` : city.name;
  const plateWidth = Math.max(40, ctx.measureText(label).width + 12);
  const plateY = pos.y - HEX_SIZE - 4;
  ctx.fillStyle = 'rgba(11, 16, 32, 0.88)';
  ctx.fillRect(pos.x - plateWidth / 2, plateY - 9, plateWidth, 16);
  ctx.fillStyle = sideColor;
  ctx.fillRect(pos.x - plateWidth / 2, plateY + 5, plateWidth, 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(label, pos.x, plateY + 3);

  // Pop badge, bottom left of the city.
  const bx = pos.x - 18;
  const by = pos.y + 16;
  ctx.fillStyle = sideColor;
  ctx.beginPath();
  ctx.arc(bx, by, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b1020';
  ctx.font = 'bold 11px system-ui';
  ctx.fillText(String(city.pop), bx, by + 4);
}

function drawUnit(unit) {
  if (!unit.alive) return;
  const pos = hexToPixel(unit.q, unit.r);
  const image = state.assets.units[unit.unitType];

  ctx.fillStyle = unit.kind === 'human' ? '#60a5fa' : '#f87171';
  ctx.beginPath();
  ctx.arc(pos.x, pos.y, 17, 0, Math.PI * 2);
  ctx.fill();

  if (image) {
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, pos.x - 18, pos.y - 18, 36, 36);
    if (unit.unitType === 'robot') {
      ctx.fillStyle = 'rgba(248, 113, 113, 0.35)';
      ctx.fillRect(pos.x - 18, pos.y - 18, 36, 36);
    }
  } else {
    ctx.fillStyle = '#e5e7eb';
    ctx.font = '12px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(UNIT_DEFS[unit.unitType].label, pos.x, pos.y + 4);
  }

  if (unit.selected && state.assets.uiCrosshair) {
    ctx.globalAlpha = 0.5;
    ctx.drawImage(state.assets.uiCrosshair, pos.x - 30, pos.y - 28, 60, 54);
    ctx.globalAlpha = 1;
  }

  const hpPct = Math.max(0, unit.hp) / unit.hpMax;
  ctx.fillStyle = 'rgba(0,0,0,.58)';
  ctx.fillRect(pos.x - 16, pos.y - 22, 32, 5);
  ctx.fillStyle = hpPct > 0.55 ? '#22c55e' : hpPct > 0.3 ? '#f59e0b' : '#ef4444';
  ctx.fillRect(pos.x - 16, pos.y - 22, 32 * hpPct, 5);
}

function drawBackground() {
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#1c6faa');
  gradient.addColorStop(0.45, '#125785');
  gradient.addColorStop(1, '#0b365e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let i = 0; i < 22; i++) {
    const y = (i / 22) * canvas.height;
    const wobble = Math.sin(i * 1.37) * 8;
    ctx.fillRect(0, y + wobble, canvas.width, 1);
  }

  const glare = ctx.createRadialGradient(canvas.width * 0.25, canvas.height * 0.12, 20, canvas.width * 0.25, canvas.height * 0.12, canvas.width * 0.55);
  glare.addColorStop(0, 'rgba(255,255,255,0.11)');
  glare.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glare;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function gameLoop() {
  drawBackground();
  ctx.save();
  applyCameraTransform();
  for (const cell of state.mapCells) drawHexCell(cell);
  state.cities.forEach(drawCity);
  state.humans.forEach(drawUnit);
  state.bots.forEach(drawUnit);
  ctx.restore();
  requestAnimationFrame(gameLoop);
}

function syncUi() {
  const humansAlive = state.humans.filter(u => u.alive).length;
  const botsAlive = state.bots.filter(u => u.alive).length;

  ui.humansCount.textContent = String(humansAlive);
  ui.botsCount.textContent = String(botsAlive);
  ui.turnCount.textContent = String(state.turn);
  ui.phaseState.textContent = state.phase;
  ui.proofCount.textContent = String(state.proofs.length);
  ui.selectedMode.textContent = state.matchMode === 'llm-vs-llm' ? 'LLM vs LLM' : 'Human vs LLM';
  ui.selectedHumanModel.textContent = formatModelLabel(state.selectedHumanModel);
  ui.selectedAI.textContent = formatModelLabel(state.selectedAI);
  ui.selectedAIProvider.textContent = aiProviderLabel();
  ui.selectedDifficulty.textContent = state.selectedDifficulty;
  ui.aiConnectionState.textContent = state.aiOpponent.connectionState;
  ui.matchState.textContent = state.inMatch ? 'Running' : 'Idle';
  ui.walletState.textContent = state.connected ? 'Wallet: Connected' : 'Wallet: Disconnected';
  ui.humanTerritory.textContent = String(countTerritory('human'));
  ui.botTerritory.textContent = String(countTerritory('bot'));
  ui.humanCities.textContent = String(citiesOf('human').length);
  ui.botCities.textContent = String(citiesOf('bot').length);
  const shares = borderShares();
  ui.humanDominion.textContent = `${Math.round(shares.human * 100)}% (${state.dominion.human}/${DOMINION_HOLD_TURNS})`;
  ui.botDominion.textContent = `${Math.round(shares.bot * 100)}% (${state.dominion.bot}/${DOMINION_HOLD_TURNS})`;
  ui.walletHint.textContent = state.connected
    ? 'Wallet connected: matches are recorded on the hub contract.'
    : 'No wallet: Start plays a practice match (walletless, not reward-eligible).';

  const selected = getSelectedHuman();
  const manualHuman = state.matchMode === 'human-vs-llm';
  const canPlayTurn = state.inMatch && state.phase === 'player' && manualHuman;
  const canAdvance = state.inMatch && !roundInFlight && (manualHuman ? state.phase === 'player' : true);
  const selectedCity = getSelectedCity();

  ui.btnEndTurn.disabled = !canAdvance;
  ui.btnProof.disabled = !state.inMatch;
  ui.btnEnd.disabled = !state.inMatch;
  ui.btnStart.disabled = state.inMatch;
  ui.btnStart.textContent = state.connected ? 'Start Game' : 'Start Game (no wallet)';
  ui.btnProduce.disabled = !canPlayTurn || !canManageCity(selectedCity);
  ui.btnConquer.disabled = !canPlayTurn || !selected || selected.acted || selected.unitType === 'settler';
  ui.btnFound.disabled = !canPlayTurn || !selected || selected.acted || selected.unitType !== 'settler'
    || !!foundCityBlocker(state.mapByKey, state.cities, selected.q, selected.r, 'human');
  renderCityPanel(canPlayTurn);
  ui.btnEndTurn.textContent = manualHuman ? 'End Turn' : 'Run LLM Round';
  ui.llmHumanSelect.disabled = state.matchMode !== 'llm-vs-llm' || state.inMatch;
  ui.modeSelect.disabled = state.inMatch;
  ui.aiSelect.disabled = state.inMatch;
  ui.aiProviderSelect.disabled = state.inMatch;
  ui.aiEndpointInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic' || state.aiOpponent.provider === 'mcp';
  ui.aiModelInput.disabled = state.inMatch || state.aiOpponent.provider === 'heuristic';
  ui.btnTestAiProvider.disabled = state.inMatch;

  ui.btnEndTurn.classList.toggle('active-turn', canAdvance);
  ui.btnConquer.classList.toggle('active-turn', state.captureMode);
}

let citySelectSignature = '';

function renderCityPanel(canPlayTurn) {
  // City picker: rebuilt only when the city list changes, so an open
  // dropdown is not reset on every refresh.
  const ordered = [...citiesOf('human'), ...citiesOf('bot')];
  const signature = ordered.map(city => `${city.id}:${city.owner}:${city.name}`).join('|');
  if (signature !== citySelectSignature) {
    citySelectSignature = signature;
    ui.citySelect.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = ordered.length ? 'Choose a city' : 'No cities';
    ui.citySelect.appendChild(placeholder);
    for (const city of ordered) {
      const node = document.createElement('option');
      node.value = String(city.id);
      node.textContent = `${city.name} (${sideLabel(city.owner)})`;
      ui.citySelect.appendChild(node);
    }
  }
  const city = getSelectedCity();
  ui.citySelect.value = city ? String(city.id) : '';

  ui.cityInfo.innerHTML = '';
  ui.queueList.innerHTML = '';
  if (!city) {
    ui.cityInfo.textContent = 'Click a city on the map or pick one above.';
    return;
  }

  const ownCities = citiesOf(city.owner).length;
  const economy = cityEconomy(city, state.mapByKey, ownCities);
  const rows = [
    ['Owner', sideLabel(city.owner) + (city.capital ? ', capital' : '')],
    ['Pop', String(city.pop)],
    ['Food', `${city.food}/${economy.foodRequired} (+${economy.totalYields.food})`],
    ['Prod', `+${economy.totalYields.prod} per turn`],
    ['Sci', `+${economy.totalYields.sci} per turn`],
    ['Buildings', city.buildings.length
      ? city.buildings.map(id => productionOptionsFor(city.owner).find(option => option.id === id)?.label || id).join(', ')
      : 'none'],
  ];
  for (const [label, value] of rows) {
    const row = document.createElement('div');
    const name = document.createElement('span');
    name.textContent = label;
    const val = document.createElement('strong');
    val.textContent = value;
    row.append(name, val);
    ui.cityInfo.appendChild(row);
  }

  const manageable = canManageCity(city) && canPlayTurn;
  if (!city.queue.items.length) {
    const empty = document.createElement('li');
    empty.className = 'queue-empty';
    empty.textContent = city.owner === 'human' && state.matchMode === 'human-vs-llm'
      ? 'Queue empty: production is idle.'
      : 'Queue empty.';
    ui.queueList.appendChild(empty);
  }
  city.queue.items.forEach((item, index) => {
    const li = document.createElement('li');
    const text = document.createElement('span');
    const progress = index === 0 ? `${Math.min(city.queue.progress, item.cost)}/${item.cost}` : `0/${item.cost}`;
    text.textContent = `${item.label} ${progress}`;
    li.appendChild(text);
    if (manageable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'queue-remove';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${item.label} from the queue`);
      remove.addEventListener('click', () => removeFromQueue(index));
      li.appendChild(remove);
    }
    ui.queueList.appendChild(li);
  });

  if (manageable) {
    const check = canQueueItem(city, ui.produceSelect.value);
    ui.btnProduce.title = check.ok ? '' : (QUEUE_REASON_TEXT[check.reason] || '');
  }
}

function syncAiProviderConfigFromUi() {
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  if (state.aiOpponent.provider === 'heuristic') {
    state.aiOpponent.connectionState = 'Heuristic fallback ready';
  } else {
    state.aiOpponent.connectionState = `${aiProviderLabel()} configured`;
  }
  syncUi();
}

async function testAiProviderConnection() {
  syncAiProviderConfigFromUi();
  const sampleUnit = state.bots.find(unit => unit.alive) || state.humans.find(unit => unit.alive);
  if (!sampleUnit) {
    state.aiOpponent.connectionState = 'No unit available for test';
    syncUi();
    return;
  }

  const provider = createConfiguredAiProvider(sampleUnit, sampleUnit.kind);
  try {
    const action = await provider.decideTurn({
      gameState: {
        turn: state.turn,
        mode: state.matchMode,
        activeUnit: { id: sampleUnit.id, kind: sampleUnit.kind, unitType: sampleUnit.unitType },
      },
      legalActions: [{ type: 'wait', unitId: sampleUnit.id }],
    });
    state.aiOpponent.connectionState = action ? `${aiProviderLabel(provider.id)} returned a test action` : `${aiProviderLabel(provider.id)} reachable`;
  } catch (error) {
    state.aiOpponent.connectionState = `Connection failed: ${error instanceof Error ? error.message : String(error)}`;
  }
  syncUi();
}

function resetArena() {
  const ok = initializeArenaWithRetries();

  state.turn = 0;
  state.phase = 'player';
  state.inMatch = false;
  state.walletless = false;
  state.dominion = { human: 0, bot: 0 };
  state.proofs = [];
  state.captureMode = false;
  state.selectedUnitId = null;
  state.selectedCityId = citiesOf('human')[0]?.id ?? null;
  state.matchMode = ui.modeSelect.value;
  state.selectedAI = ui.aiSelect.value;
  state.selectedHumanModel = ui.llmHumanSelect.value;
  state.selectedDifficulty = ui.difficultySelect.value;
  state.aiOpponent.provider = ui.aiProviderSelect.value;
  state.aiOpponent.endpoint = ui.aiEndpointInput.value.trim();
  state.aiOpponent.model = ui.aiModelInput.value.trim();
  state.aiOpponent.connectionState = state.aiOpponent.provider === 'heuristic'
    ? 'Heuristic fallback ready'
    : `${aiProviderLabel()} configured`;

  ui.resultBanner.classList.remove('show');
  ui.resultBanner.textContent = '';

  if (!ok) {
    ui.resultBanner.textContent = 'Map generation failed. Press Reset Arena.';
    ui.resultBanner.classList.add('show');
    log('Map generation failed after retries', 'err');
  }

  updateProduceOptions();
  syncUi();
  if (ok) log('Arena reset: each side has a capital, a settler and a small army.', 'warn');
}

canvas.addEventListener('click', event => {
  const rect = canvas.getBoundingClientRect();
  const sx = (event.clientX - rect.left) * (canvas.width / rect.width);
  const sy = (event.clientY - rect.top) * (canvas.height / rect.height);
  const world = screenToWorld(sx, sy);
  const cell = pickCell(world.x, world.y);
  if (!cell) return;
  handlePlayerCellClick(cell);
});

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const delta = event.deltaY > 0 ? -0.08 : 0.08;
  setZoom(state.camera.zoom + delta);
}, { passive: false });

ui.aiSelect.addEventListener('change', () => {
  state.selectedAI = ui.aiSelect.value;
  if (state.aiOpponent.provider === 'heuristic') {
    ui.aiModelInput.value = state.selectedAI;
    state.aiOpponent.model = state.selectedAI;
  }
  syncUi();
  log(`Opponent selected: ${formatModelLabel(state.selectedAI)}`, 'warn');
});

ui.aiProviderSelect.addEventListener('change', () => {
  if (ui.aiProviderSelect.value === 'proxy') {
    ui.aiEndpointInput.value = '/api/ai-opponent/decide';
    ui.aiModelInput.value = state.selectedAI;
  } else if (ui.aiProviderSelect.value === 'local-openai') {
    ui.aiEndpointInput.value = 'http://localhost:11434/v1';
    ui.aiModelInput.value = 'llama3.1';
  } else if (ui.aiProviderSelect.value === 'mcp') {
    ui.aiModelInput.value = 'decideTurn';
  }
  syncAiProviderConfigFromUi();
  log(`AI decision provider: ${aiProviderLabel()}`, 'warn');
});

ui.aiEndpointInput.addEventListener('change', syncAiProviderConfigFromUi);
ui.aiModelInput.addEventListener('change', syncAiProviderConfigFromUi);
ui.btnTestAiProvider.addEventListener('click', testAiProviderConnection);

ui.llmHumanSelect.addEventListener('change', () => {
  state.selectedHumanModel = ui.llmHumanSelect.value;
  syncUi();
  log(`LLM A selected: ${formatModelLabel(state.selectedHumanModel)}`, 'warn');
});

ui.modeSelect.addEventListener('change', () => {
  state.matchMode = ui.modeSelect.value;
  state.captureMode = false;
  syncUi();
  log(state.matchMode === 'llm-vs-llm' ? 'Mode: LLM vs LLM' : 'Mode: Human vs LLM', 'warn');
});

ui.difficultySelect.addEventListener('change', () => {
  state.selectedDifficulty = ui.difficultySelect.value;
  syncUi();
  log(`Difficulty selected: ${state.selectedDifficulty}`, 'warn');
});

ui.citySelect.addEventListener('change', () => {
  const city = getCityById(Number(ui.citySelect.value));
  selectCity(city);
});

ui.produceSelect.addEventListener('change', () => syncUi());

ui.btnFound.addEventListener('click', foundCityWithSelected);

ui.btnConnect.addEventListener('click', async () => {
  const acc = await StellarGameService.connectWallet();
  state.connected = true;
  syncUi();
  log(`Wallet connected: ${acc.address}`, 'ok');
});

let startInFlight = false;

ui.btnStart.addEventListener('click', async () => {
  if (state.inMatch || startInFlight) return;
  startInFlight = true;
  try {
    // Without a wallet the match is a practice game: proofs are tagged
    // walletless and the anti-farm metadata marks them not reward-eligible.
    state.walletless = !state.connected;
    const matchup = state.matchMode === 'llm-vs-llm'
      ? `${formatModelLabel(state.selectedHumanModel)} vs ${formatModelLabel(state.selectedAI)}`
      : `Human vs ${formatModelLabel(state.selectedAI)}`;

    let startNote;
    if (state.walletless) {
      startNote = `Practice match without wallet (walletless, not reward-eligible) • ${matchup}`;
    } else {
      const tx = await StellarGameService.start_game({
        mode: state.matchMode,
        llmA: state.selectedHumanModel,
        ai: state.selectedAI,
        aiOpponentProvider: state.aiOpponent.provider,
        antiFarm: currentAntiFarm(),
        difficulty: state.selectedDifficulty,
        contract: 'CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG',
      });
      startNote = `start_game sent: ${tx.txHash} • ${matchup}`;
    }

    state.inMatch = true;
    state.phase = state.matchMode === 'llm-vs-llm' ? 'simulation' : 'player';
    state.turn = 1;
    state.captureMode = false;
    state.selectedUnitId = null;
    state.proofs = [];
    state.dominion = { human: 0, bot: 0 };
    state.humans.forEach(u => { u.acted = false; u.selected = false; });
    state.bots.forEach(u => { u.acted = false; u.selected = false; });

    ui.resultBanner.classList.remove('show');
    syncUi();
    log(startNote, state.walletless ? 'warn' : 'ok');
  } finally {
    startInFlight = false;
  }
});

ui.btnEndTurn.addEventListener('click', endPlayerTurn);

ui.btnProduce.addEventListener('click', addToQueue);

ui.btnConquer.addEventListener('click', () => {
  const selected = getSelectedHuman();
  if (!selected || selected.acted) {
    log('Select a human unit with available action first', 'warn');
    return;
  }
  state.captureMode = !state.captureMode;
  log(state.captureMode
    ? 'Conquer mode active: click adjacent tile to conquer'
    : 'Conquer mode cancelled');
  syncUi();
});

ui.btnProof.addEventListener('click', async () => {
  const payload = buildProofSnapshot('manual');
  if (state.walletless) {
    log('Proof snapshot stored locally (walletless match, not submitted)', 'warn');
    syncUi();
    return;
  }
  const res = await StellarGameService.submit_zk_proof(payload);
  log(`ZK proof submitted: ${res.proofId}`, 'ok');
  syncUi();
});

ui.btnExportProofs.addEventListener('click', () => {
  if (!state.proofs.length) {
    log('No proofs yet. Start match or click Generate Proof.', 'warn');
    return;
  }

  const blob = new Blob([JSON.stringify({
    game: 'human-vs-bots',
    mode: 'turn-based-4x',
    walletless: state.walletless,
    ai: state.selectedAI,
    aiOpponentProvider: state.aiOpponent.provider,
    difficulty: state.selectedDifficulty,
    proofs: state.proofs,
  }, null, 2)], { type: 'application/json' });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `human-vs-bots-proofs-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  log(`Exported ${state.proofs.length} proof snapshots`, 'ok');
});

ui.btnEnd.addEventListener('click', async () => {
  const humanCities = citiesOf('human').length;
  const botCities = citiesOf('bot').length;
  const winner = humanCities !== botCities
    ? (humanCities > botCities ? 'human' : 'bot')
    : (state.humans.filter(u => u.alive).length >= state.bots.filter(u => u.alive).length ? 'human' : 'bot');
  buildProofSnapshot('end');
  state.inMatch = false;
  state.phase = 'player';
  state.captureMode = false;
  if (state.walletless) {
    syncUi();
    log(`Practice match ended (walletless): ${winner} ahead`, 'ok');
    return;
  }
  const tx = await StellarGameService.end_game({ winner, turn: state.turn });
  syncUi();
  log(`end_game sent: ${tx.txHash}`, 'ok');
});

ui.btnReset.addEventListener('click', resetArena);

ui.btnTogglePanel.addEventListener('click', () => {
  ui.panelDrawer.classList.toggle('open');
  ui.btnTogglePanel.textContent = ui.panelDrawer.classList.contains('open') ? '✕ Menu' : '☰ Menu';
});

ui.btnZoomIn.addEventListener('click', () => setZoom(state.camera.zoom + 0.1));
ui.btnZoomOut.addEventListener('click', () => setZoom(state.camera.zoom - 0.1));
ui.btnZoomReset.addEventListener('click', () => setZoom(1));

// Read-only hook for browser tests (Playwright) and debugging.
globalThis.HumanVsBotsDebug = {
  getState: () => state,
  hexToPixel,
};

resetArena();
setZoom(1);
requestAnimationFrame(gameLoop);

loadAssets()
  .then(() => log('Terrain, unit and structure sprites loaded.', 'ok'))
  .catch(() => log('Sprite loading failed, using fallback visuals.', 'warn'));

log('Ready: found cities, grow them, queue units and buildings, and take every rival city.', 'ok');

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  animates,
  createPacer,
  deathPose,
  easeInOutCubic,
  hitShake,
  idleBob,
  idPhase,
  lungeImpactAt,
  lungeOffset,
  LUNGE_REACH,
  MOTION_MODES,
  normalizeMotion,
  pathBetween,
  pulseRing,
  resolveMotion,
  sampleWalk,
  selectionPulse,
  timingFor,
  toggleFast,
  walkDuration,
  STALL_MS,
  stallShift,
  buildGrow,
  strideSwing,
  WORK_DOWN,
  WORK_UP,
  workDust,
  workPhase,
  workSwing,
} from './motion.js';
import { reachable } from './rules.js';
import { hexDistance, key } from './hex.js';

function board(rows) {
  // rows: { 'q,r': terrain }
  const mapByKey = {};
  for (const [k, terrain] of Object.entries(rows)) {
    const [q, r] = k.split(',').map(Number);
    mapByKey[k] = { q, r, terrain };
  }
  return mapByKey;
}

function line(n, terrain = 'plains') {
  const rows = {};
  for (let q = 0; q < n; q++) rows[key(q, 0)] = terrain;
  return rows;
}

test('motion setting: URL, then stored, then reduced motion or automation, else full', () => {
  assert.deepEqual([...MOTION_MODES], ['full', 'fast', 'off']);
  assert.equal(resolveMotion(), 'full');
  assert.equal(resolveMotion({ reducedMotion: true }), 'off');
  assert.equal(resolveMotion({ automated: true }), 'off');
  assert.equal(resolveMotion({ automated: true, stored: 'fast' }), 'fast');
  assert.equal(resolveMotion({ automated: true, url: 'full' }), 'full');
  assert.equal(resolveMotion({ url: 'bogus', stored: 'bogus' }), 'full');
  assert.equal(normalizeMotion('fast'), 'fast');
  assert.equal(normalizeMotion('slow'), null);
  assert.equal(toggleFast('full'), 'fast');
  assert.equal(toggleFast('fast'), 'full');
  assert.equal(toggleFast('off'), 'full');
  assert.ok(animates('full') && animates('fast') && !animates('off'));
});

test('pathBetween walks hex by hex to the goal, start and goal included', () => {
  const state = { mapByKey: board(line(4)), humans: [], bots: [] };
  const unit = { id: 1, q: 0, r: 0, alive: true };
  const path = pathBetween(state, unit, { q: 3, r: 0 });
  assert.deepEqual(path, [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }, { q: 3, r: 0 }]);
  for (let i = 1; i < path.length; i++) assert.equal(hexDistance(path[i - 1].q, path[i - 1].r, path[i].q, path[i].r), 1);
});

test('pathBetween avoids water, forest when cheaper and other units', () => {
  // Two rows: row 0 has water at q=1, row -1 is open.
  const rows = { ...line(3) };
  rows[key(1, 0)] = 'water';
  rows[key(0, -1)] = 'plains';
  rows[key(1, -1)] = 'plains';
  rows[key(2, -1)] = 'plains';
  const state = { mapByKey: board(rows), humans: [], bots: [] };
  const unit = { id: 1, q: 0, r: 0, alive: true };
  const path = pathBetween(state, unit, { q: 2, r: 0 });
  assert.ok(!path.some(h => h.q === 1 && h.r === 0), 'never through water');
  assert.deepEqual(path[0], { q: 0, r: 0 });
  assert.deepEqual(path[path.length - 1], { q: 2, r: 0 });
  // A unit standing on the detour forces the straight fallback.
  const blocked = { ...state, bots: [{ id: 9, q: 1, r: -1, alive: true }] };
  const fallback = pathBetween(blocked, unit, { q: 2, r: 0 });
  assert.deepEqual(fallback, [{ q: 0, r: 0 }, { q: 2, r: 0 }]);
});

test('pathBetween costs match rules.reachable for a two-move unit', () => {
  const rows = {};
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) rows[key(q, r)] = (q + r) % 3 === 0 ? 'forest' : 'plains';
  const mapByKey = board(rows);
  const unit = { id: 1, kind: 'human', unitType: 'car', q: 0, r: 0, alive: true, mpMax: 6, movesLeft: 6 };
  const state = { mapByKey, humans: [unit], bots: [], cities: [], humansByPos: { '0,0': 1 }, botsByPos: {} };
  const cost = { plains: 3, forest: 6 };
  for (const hex of reachable(state, unit).values()) {
    const path = pathBetween(state, unit, hex);
    assert.deepEqual(path[path.length - 1], { q: hex.q, r: hex.r });
    const walked = path.slice(1).reduce((sum, h) => sum + cost[mapByKey[key(h.q, h.r)].terrain], 0);
    // Reachable caps the one guaranteed step at the budget; the path never costs less.
    assert.ok(walked >= hex.cost, `${hex.q},${hex.r}: path ${walked} vs reach ${hex.cost}`);
    if (path.length > 2) assert.equal(walked, hex.cost);
  }
});

test('walks: duration per hex, eased, hop in the middle of each step, done at the end', () => {
  const path = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }];
  assert.equal(walkDuration(path, 'full'), 2 * timingFor('full').step);
  assert.equal(walkDuration(path, 'off'), 0);
  assert.ok(walkDuration(path, 'fast') < walkDuration(path, 'full'));
  const d = walkDuration(path, 'full');
  const start = sampleWalk(path, 'full', 0);
  assert.equal(start.i, 0);
  assert.ok(start.f < 0.01);
  const mid = sampleWalk(path, 'full', d / 2);
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-9);
  const quarter = sampleWalk(path, 'full', d / 4);
  assert.equal(quarter.i, 0);
  assert.ok(quarter.hop > 0);
  const end = sampleWalk(path, 'full', d + 5);
  assert.ok(end.done);
  assert.equal(end.f, 1);
  assert.equal(end.i, 1);
  // Progress never goes backwards.
  let last = -1;
  for (let t = 0; t <= d; t += 10) {
    const s = sampleWalk(path, 'full', t);
    const p = s.i + s.f;
    assert.ok(p >= last - 1e-9);
    last = p;
  }
  assert.ok(sampleWalk(path, 'off', 0).done);
  assert.ok(sampleWalk([{ q: 0, r: 0 }], 'full', 0).done);
});

test('easing is clamped and monotonic', () => {
  assert.equal(easeInOutCubic(-1), 0);
  assert.equal(easeInOutCubic(2), 1);
  assert.equal(easeInOutCubic(0.5), 0.5);
  let prev = 0;
  for (let t = 0; t <= 1; t += 0.05) {
    const v = easeInOutCubic(t);
    assert.ok(v >= prev - 1e-12);
    prev = v;
  }
});

test('lunge: out to the reach, back to zero; impact lands on the way out', () => {
  const total = timingFor('full').lunge;
  assert.equal(lungeOffset('full', 0), 0);
  assert.equal(lungeOffset('full', total), 0);
  assert.ok(Math.abs(lungeOffset('full', total * 0.4) - LUNGE_REACH) < 1e-9);
  assert.ok(lungeImpactAt('full') > 0 && lungeImpactAt('full') < total);
  assert.equal(lungeOffset('off', 10), 0);
});

test('hit shake decays to nothing; death sinks and shrinks; pulse fades out', () => {
  const hit = timingFor('full').hit;
  assert.equal(hitShake('full', hit), 0);
  assert.ok(Math.abs(hitShake('full', hit * 0.05)) > 0);
  const die = timingFor('full').die;
  const half = deathPose('full', die / 2);
  assert.ok(!half.done && half.sink > 0 && half.scale < 1);
  assert.ok(deathPose('full', die).done);
  assert.ok(deathPose('off', 0).done);
  const p0 = pulseRing('full', 0);
  const p1 = pulseRing('full', timingFor('full').pulse / 2);
  assert.ok(p1.scale > p0.scale && p1.opacity < p0.opacity);
  assert.ok(pulseRing('full', 1e6).done);
});

test('idle bob is small, desynced per unit, and hovering units bob more', () => {
  assert.notEqual(idPhase(1), idPhase(2));
  assert.equal(idPhase('7'), idPhase(7));
  let maxWalk = 0;
  let maxHover = 0;
  for (let t = 0; t < 4000; t += 37) {
    maxWalk = Math.max(maxWalk, Math.abs(idleBob(3, t)));
    maxHover = Math.max(maxHover, Math.abs(idleBob(3, t, { hover: true })));
  }
  assert.ok(maxWalk > 0 && maxWalk <= 0.0121);
  assert.ok(maxHover > maxWalk);
  assert.notEqual(idleBob(1, 500), idleBob(2, 500));
  const s = selectionPulse(175);
  assert.ok(s > 1 && s < 1.08);
});

test('pacer: only visible actions wait; each pause is capped; the turn stays in budget', () => {
  const pacer = createPacer('full');
  assert.equal(pacer.pauseFor({ visible: false }), 0);
  const one = pacer.pauseFor({ kind: 'move', steps: 1, glide: true });
  assert.ok(one > timingFor('full').step && one <= 1300);
  assert.ok(pacer.pauseFor({ kind: 'move', steps: 20, glide: true }) <= 1300);
  // A long bot turn: 30 visible actions stay near the budget.
  const busy = createPacer('full');
  let total = 0;
  for (let i = 0; i < 30; i++) total += busy.pauseFor({ kind: i % 3 ? 'move' : 'attack', steps: 2, glide: true });
  assert.ok(total < 6000 + 30 * 400, `total ${total}`);
  assert.equal(busy.spent, total);
  // Fast and off never wait.
  for (const mode of ['fast', 'off']) {
    const p = createPacer(mode);
    assert.equal(p.pauseFor({ kind: 'attack', glide: true }), 0);
  }
});

test('a long gap between frames advances a move by at most STALL_MS', () => {
  assert.equal(stallShift(16), 0);
  assert.equal(stallShift(STALL_MS), 0);
  assert.equal(stallShift(5000), 5000 - STALL_MS);
  assert.equal(stallShift(NaN), 0);
});

test('work swing: lifts the tool, brings it down fast, rests; dust only after the blow', () => {
  assert.equal(workSwing(0), WORK_DOWN);
  assert.ok(Math.abs(workSwing(0.5) - WORK_UP) < 1e-9, 'top of the lift');
  assert.ok(workSwing(0.58) > WORK_UP && workSwing(0.58) < WORK_DOWN, 'coming down');
  assert.equal(workSwing(0.8), WORK_DOWN);
  assert.equal(workDust(0.3), null);
  assert.equal(workDust(0.66), 0);
  assert.ok(workDust(0.99) > 0.9);
  const a = workPhase(1, 0);
  const b = workPhase(2, 0);
  assert.notEqual(a, b, 'workers do not swing in step');
  assert.ok(workPhase(1, 12345) >= 0 && workPhase(1, 12345) < 1);
  assert.equal(strideSwing(0, 4), 0);
  assert.ok(Math.abs(strideSwing(1 / 16, 4)) > 0.5);
});

test('buildGrow: grows with a small overshoot and ends at 1; instant with motion off', () => {
  assert.deepEqual(buildGrow('off', 0), { k: 1, done: true });
  assert.ok(buildGrow('full', 0).k < 0.05);
  const mid = buildGrow('full', 450);
  assert.equal(mid.done, false);
  assert.ok(mid.k > 0.5);
  let peak = 0;
  for (let t = 0; t < 900; t += 30) peak = Math.max(peak, buildGrow('full', t).k);
  assert.ok(peak > 1, 'overshoots');
  assert.deepEqual(buildGrow('full', 900), { k: 1, done: true });
  assert.ok(buildGrow('fast', 420).done);
});

test('pathBetween follows a road: three road steps cost one move', () => {
  const rows = {};
  for (let q = 0; q < 6; q++) rows[`${q},0`] = 'plains';
  const mapByKey = board(rows);
  for (let q = 0; q < 4; q++) mapByKey[`${q},0`].road = true;
  const mapCells = Object.values(mapByKey);
  const car = { id: 1, kind: 'human', unitType: 'car', q: 0, r: 0, alive: true, acted: false, movesLeft: 6 };
  const state = { mapCells, mapByKey, humans: [car], bots: [], humansByPos: { '0,0': 1 }, botsByPos: {}, cities: [], cityByPos: {} };
  const reach = reachable(state, car);
  assert.equal(reach.get('3,0').cost, 3);
  assert.equal(reach.get('4,0').cost, 6, 'one move left: one plains step off the road');
  assert.ok(!reach.has('5,0'));
  const path = pathBetween(state, car, { q: 4, r: 0 });
  assert.deepEqual(path.map(h => h.q), [0, 1, 2, 3, 4]);
});

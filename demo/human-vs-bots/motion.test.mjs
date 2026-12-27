import test from 'node:test';
import assert from 'node:assert/strict';

import {
  angleGap,
  animates,
  bodyLean,
  clipMsFor,
  createBrakes,
  createPacer,
  createWalk,
  deathPose,
  easeInOutCubic,
  gaitOf,
  GAITS,
  hexOn,
  hitShake,
  HOP_HEIGHT,
  idleBob,
  idPhase,
  lungeImpactAt,
  lungeOffset,
  LUNGE_REACH,
  machineRock,
  MOTION_MODES,
  normalizeMotion,
  pathBetween,
  pulseRing,
  resolveMotion,
  ROCK_MS,
  STALL_MS,
  stallShift,
  stepHop,
  timingFor,
  toggleFast,
  turnToward,
  walkDuration,
  walkLine,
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
import { cellPosition3d } from './scene-layout.js';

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
  const unit = { id: 1, kind: 'human', q: 0, r: 0, alive: true };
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
  const unit = { id: 1, kind: 'human', q: 0, r: 0, alive: true };
  const path = pathBetween(state, unit, { q: 2, r: 0 });
  assert.ok(!path.some(h => h.q === 1 && h.r === 0), 'never through water');
  assert.deepEqual(path[0], { q: 0, r: 0 });
  assert.deepEqual(path[path.length - 1], { q: 2, r: 0 });
  // A unit standing on the detour forces the straight fallback.
  const blocked = { ...state, bots: [{ id: 9, q: 1, r: -1, alive: true }], botsByPos: { '1,-1': 9 } };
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

const DEG = Math.PI / 180;
const BEND = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }, { q: 0, r: 2 }];
const near = (a, b, eps, note) => assert.ok(Math.abs(a - b) <= eps, `${note || ''} ${a} != ${b}`);

test('who walks how: people and wheels round corners, machines click', () => {
  assert.equal(gaitOf({ kind: 'human', unitType: 'settler' }), 'person');
  assert.equal(gaitOf({ kind: 'barbarian', unitType: 'raider' }), 'person');
  assert.equal(gaitOf({ kind: 'human', unitType: 'tank' }), 'wheels');
  assert.equal(gaitOf({ kind: 'bot', unitType: 'robot' }), 'machine');
  assert.equal(gaitOf({ kind: 'bot', unitType: 'sentinel' }), 'engine');
  for (const [name, gait] of Object.entries(GAITS)) assert.equal(!!gait.click, name === 'machine' || name === 'engine');
});

test('a walk takes its time per hex, builds up its pace and lets it go', () => {
  const straight = [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }, { q: 3, r: 0 }];
  const { step, start, stop } = GAITS.person;
  near(walkDuration(straight, 'full'), 3 * step + (start + stop) / 2, 1);
  assert.equal(walkDuration(straight, 'off'), 0);
  assert.equal(walkDuration([{ q: 0, r: 0 }], 'full'), 0);
  assert.ok(walkDuration(straight, 'fast') < walkDuration(straight, 'full') * 0.6);
  assert.ok(walkDuration(straight, 'full', 'wheels') < walkDuration(straight, 'full') * 0.7);
  for (const gait of Object.keys(GAITS)) {
    const walk = createWalk({ path: BEND, gait });
    let last = -1;
    let fastest = 0;
    for (let t = 0; t <= walk.duration; t += 8) {
      const s = walk.at(t);
      assert.ok(s.d >= last - 1e-9, `${gait} goes back at ${t}`);
      last = s.d;
      fastest = Math.max(fastest, s.speed);
    }
    near(fastest, walk.top, 1e-9);
    assert.equal(walk.at(0).speed, 0);
    const end = walk.at(walk.duration);
    assert.ok(end.done);
    near(end.d, walk.line.length, 1e-9);
    // People come to rest little by little; machines stop dead.
    const late = walk.at(walk.duration - 12).speed;
    if (GAITS[gait].click) near(late, walk.top, 1e-9, gait);
    else assert.ok(late < walk.top * 0.2, gait);
  }
  assert.ok(createWalk({ path: BEND, mode: 'off' }).at(0).done);
});

test('a walk begins and ends at the spots it is given, and is smooth in between', () => {
  const from = { x: 0.1, z: -0.2 };
  const goal = cellPosition3d(0, 2);
  const to = { x: goal.x + 0.2, z: goal.z + 0.15 };
  const line = walkLine(BEND, { from, to });
  const [a, b] = [line.points[0], line.points.at(-1)];
  near(a.x, from.x, 1e-9);
  near(a.z, from.z, 1e-9);
  near(b.x, to.x, 1e-9);
  near(b.z, to.z, 1e-9);
  assert.equal(line.middle.length, BEND.length);
  for (let i = 1; i < line.points.length; i++) assert.ok(Math.abs(angleGap(line.points[i - 1].yaw, line.points[i].yaw)) < 25 * DEG, `corner at ${i}`);
});

test('turning: 540 degrees per second and 12 per frame at most', () => {
  near(turnToward(0, Math.PI, 10) / DEG, 5.4, 1e-9);
  near(turnToward(0, Math.PI, 200) / DEG, 12, 1e-9);
  near(turnToward(170 * DEG, -170 * DEG, 10) / DEG, 175.4, 1e-9, 'the short way');
  assert.equal(turnToward(0.01, 0.02, 16), 0.02);
  // What a person shows on the sharpest corners there are, frame by frame.
  const walk = createWalk({ path: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 1 }, { q: 1, r: 1 }], yaw: -90 * DEG });
  let yaw = -90 * DEG;
  for (let t = 0; t < walk.duration + 400; t += 1000 / 60) {
    const next = turnToward(yaw, walk.at(t).yaw, 1000 / 60);
    assert.ok(Math.abs(angleGap(yaw, next)) <= 12 * DEG + 1e-9);
    yaw = next;
  }
  near(angleGap(yaw, walk.at(1e6).yaw), 0, 1e-9, 'faces where it went');
});

test('a machine turns on the spot, 15 degrees at a time, and only goes straight', () => {
  const walk = createWalk({ path: BEND, gait: 'machine', yaw: 0 });
  let last = walk.at(0);
  const jumps = [];
  for (let t = 2; t <= walk.duration; t += 2) {
    const s = walk.at(t);
    const turned = angleGap(last.yaw, s.yaw);
    if (Math.abs(turned) > 1e-9) {
      jumps.push(Math.abs(turned) / DEG);
      assert.ok(Math.hypot(s.x - last.x, s.z - last.z) < 0.02, 'it does not go while it turns');
    }
    last = s;
  }
  // 90, 60 and 60 degrees; the first click comes with the order.
  assert.equal(jumps.length, 13);
  for (const j of jumps) assert.ok(j <= 15 + 1e-6, `${j}`);
});

test('whoever has its back to the way turns before it goes', () => {
  const ahead = createWalk({ path: BEND, yaw: 90 * DEG });
  const behind = createWalk({ path: BEND, yaw: -90 * DEG });
  assert.ok(ahead.at(60).d > 0);
  assert.equal(behind.at(60).d, 0);
  assert.ok(behind.duration > ahead.duration + 150 && behind.duration < ahead.duration + 400);
});

test('orders given hex by hex make one walk: the pace goes on', () => {
  const first = createWalk({ path: BEND.slice(0, 2) });
  const at = first.at(first.duration * 0.5);
  const i = hexOn(first.path, first.line, at.d);
  const next = createWalk({ path: [...BEND.slice(i, 2), ...BEND.slice(2)], from: { x: at.x, z: at.z }, speed: at.speed });
  const start = next.at(0);
  near(start.x, at.x, 1e-9);
  near(start.z, at.z, 1e-9);
  near(start.speed, at.speed, 1e-9);
  assert.equal(hexOn(BEND, walkLine(BEND), 1e6), BEND.length - 1);
  // There and back: the second visit is not taken for the first.
  const back = [BEND[0], BEND[1], BEND[2], BEND[1], BEND[0]];
  const line = walkLine(back);
  assert.deepEqual(line.middle.map(d => hexOn(back, line, d)), [0, 1, 2, 3, 4]);
});

test('the body leans into its pace, and a machine rocks when it stops', () => {
  assert.ok(bodyLean('person', { push: 1 }).pitch > 0 && bodyLean('person', { push: -1 }).pitch < 0);
  assert.ok(bodyLean('wheels', { push: 1 }).pitch < 0, 'the nose of a car goes up');
  assert.deepEqual(bodyLean('machine', { push: 1, turn: 90, ratio: 1 }), { pitch: 0, roll: 0 });
  assert.ok(machineRock(10) > 0);
  assert.equal(machineRock(ROCK_MS), 0);
  assert.equal(machineRock(-1), 0);
});

test('the legs follow the ground: no way, no step', () => {
  assert.equal(clipMsFor('unit-warrior', 0), 0);
  near(clipMsFor('unit-warrior', 2), 2 * clipMsFor('unit-warrior', 1), 1e-9);
  assert.equal(strideSwing(0), 0);
  assert.ok(Math.abs(strideSwing(0.26)) > 0.6);
  assert.ok(stepHop(0.26) > 0 && stepHop(0.26) <= HOP_HEIGHT);
});

test('brakes: a long slow spell takes one thing away at a time, a hiccup nothing', () => {
  const slow = createBrakes();
  const levels = [];
  for (let i = 0; i < 600; i++) if (slow.feed(33)) levels.push(i);
  assert.deepEqual(levels, [75, 151]);
  assert.equal(slow.level, 2);
  const busy = createBrakes();
  for (let i = 0; i < 600; i++) busy.feed(33, 25);
  assert.equal(busy.level, 1, 'fewer pixels do not help a busy processor');
  const quick = createBrakes();
  for (let i = 0; i < 2000; i++) quick.feed(i % 100 ? 16.7 : 120);
  assert.equal(quick.level, 0);
  assert.equal(quick.feed(5000), false);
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
});

test('pacer: only visible actions wait; each pause is capped; the turn stays in budget', () => {
  const pacer = createPacer('full');
  assert.equal(pacer.pauseFor({ visible: false }), 0);
  const one = pacer.pauseFor({ kind: 'move', steps: 1, glide: true });
  assert.ok(one > GAITS.machine.step && one <= 1300);
  assert.ok(createPacer('full').pauseFor({ steps: 1, gait: 'engine' }) < createPacer('full').pauseFor({ steps: 1 }));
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

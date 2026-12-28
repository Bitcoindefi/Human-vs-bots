// Pure helpers for what sits over the board: who speaks and when, which orders
// a card shows, and where a card goes so that it hides nothing that matters.
// ui.js draws what these decide.

import { t } from './textos.js';

// Phones, upright or held sideways. styles.css uses the same query.
export const PHONE_QUERY = '(max-width: 760px), (max-height: 540px)';

const SHORT_MAX = 44;

// A message for the small screen: its first statement, whole words only, with
// no asides in brackets. The event log keeps the full text.
export function shortToast(text, max = SHORT_MAX) {
  let out = String(text ?? '').replace(/\s+/g, ' ').trim();
  out = out.split(' | ')[0];
  out = out.split(/[.;]\s/)[0];
  out = out.replace(/\s*\([^()]*\)/g, '').trim();
  while (out.length > max) {
    // Drop the last clause; one long clause stays whole (it wraps).
    const cut = Math.max(out.lastIndexOf(', '), out.lastIndexOf(': '));
    if (cut < 8) break;
    out = out.slice(0, cut);
  }
  return out.replace(/[.,:;]+$/, '');
}

// What the empire has, for the turn bar. yields: one { food, prod } per city;
// store: the food its cities keep; study: how far the current research is, or
// null when nobody studies; people: everybody in its cities. Each item is
// { id, value, gain, says }: gain is null when value is already a turn's worth.
export function barResources({ yields = [], science = 0, store = 0, study = null, people = 0 } = {}) {
  const sum = id => yields.reduce((total, y) => total + (Number(y?.[id]) || 0), 0);
  const food = sum('food');
  const prod = sum('prod');
  const sci = Number(science) || 0;
  return [
    { id: 'food', value: store, gain: food, says: t('bar.food', { n: store, gain: food }) },
    { id: 'prod', value: prod, gain: null, says: t('bar.prod', { n: prod }) },
    study == null
      ? { id: 'sci', value: sci, gain: null, says: t('bar.sci.idle', { n: sci }) }
      : { id: 'sci', value: study, gain: sci, says: t('bar.sci', { n: study, gain: sci }) },
    { id: 'people', value: people, gain: null, says: t('bar.people', { n: people }) },
  ];
}

// A tap meant for the button that was there a moment ago (a quick second tap
// on Next unit) must not give the order that has just taken its place.
export const SWAP_GUARD_MS = 350;
export function tapIsStale(id, shownAt, now) {
  return id.startsWith('act:') && now - shownAt < SWAP_GUARD_MS;
}

// Who speaks at the bottom left while there is no news: { id, who, name, text,
// look, title }, where id is what a tap does (input.js: next, show, city:7) and
// who is the face. Nobody while a card is open, which has the orders already,
// unless its unit is out of sight. First the task a match starts with, then
// the next one that waits for orders, then a city with idle hands.
export function standing({ canPlay = false, cardOpen = false, away = null, task = null, unit = null, alarm = '', idle = 0, cities = [], nameOf = u => u.name, faceOf = u => u.unitType } = {}) {
  if (!canPlay || cardOpen) return null;
  if (away) return { id: 'show', who: faceOf(away), name: nameOf(away), text: t('wait.away'), brief: t('wait.away.brief'), look: t('wait.away.do'), title: t('wait.away.why') };
  // With the enemy at the gates, or no city left, nobody smiles.
  const worry = alarm ? { brief: t(`wait.${alarm}.brief`), mood: 'think' } : null;
  if (task) return { id: 'next', who: faceOf(task.unit), name: nameOf(task.unit), text: task.text, brief: t('wait.task.brief'), look: task.look, title: t('wait.task.why'), ...worry };
  if (unit) {
    const more = idle - 1;
    return {
      id: 'next',
      who: faceOf(unit),
      name: nameOf(unit),
      text: more > 0 ? t('wait.units', { n: more }) : t('wait.unit'),
      brief: t('wait.unit.brief'),
      look: t('look'),
      title: t('wait.unit.why'),
      ...worry,
    };
  }
  if (cities.length) {
    const [city] = cities;
    return {
      id: `city:${city.id}`,
      who: 'ines',
      name: city.name,
      text: cities.length > 1 ? t('wait.cities', { n: cities.length - 1 }) : t('wait.city'),
      brief: t('wait.city.brief'),
      look: t('wait.city.do'),
      title: t('wait.city.why'),
    };
  }
  return null;
}

// The orders a unit card shows, at most four. Close and Next unit are not
// orders: tapping the unit again, Escape and Space do that. Of farm and mine
// only one ever fits a hex, so the other is left out. When there are still
// more than four, the fourth is More, which turns to the rest.
const more = () => ({ id: 'more', label: t('order.more'), enabled: true, reason: t('order.more.why'), key: '' });
export function ordersShown(actions = [], page = 0, room = 4) {
  let orders = actions.filter(a => a.id !== 'close' && a.id !== 'next');
  const digs = orders.filter(a => a.id === 'improve:farm' || a.id === 'improve:mine');
  const keep = digs.find(a => a.enabled) || digs[0];
  orders = orders.filter(a => !digs.includes(a) || a === keep);
  if (orders.length <= room) return orders;
  // What the unit is for goes on the first page.
  const main = orders.find(a => a.primary) || orders.find(a => a.active);
  if (main && orders.indexOf(main) >= room - 1) orders = [orders[0], main, ...orders.slice(1).filter(a => a !== main)];
  const pages = Math.ceil(orders.length / (room - 1));
  const from = (page % pages) * (room - 1);
  return [...orders.slice(from, from + room - 1), more()];
}

// A win under way, for the button over the board: the rival's first. sides:
// [{ name, streak, hold, beacon }], beacon being the turns left or null.
export function winAlert(sides = []) {
  const lines = sides.flatMap(s => [
    s.beacon != null ? { text: t('alert.beacon', { who: s.name, n: s.beacon }), side: s.side, full: t('alert.beacon.says', { who: s.name, n: s.beacon }) } : null,
    s.streak > 0 ? { text: t('alert.dominion', { who: s.name, n: s.streak, hold: s.hold }), side: s.side, full: t('alert.dominion.says', { who: s.name, n: s.streak, hold: s.hold }) } : null,
  ]).filter(Boolean);
  if (!lines.length) return null;
  return { text: lines[0].text, side: lines[0].side, more: lines.length - 1, full: lines.map(l => l.full).join('. ') };
}

// Messages, one at a time. rank 3 is danger (a city under siege or lost), 2 is news
// the player must not miss (a Beacon, the last turns), 0 is a receipt for an order whose
// result is on the board anyway. `at` is when it came, in ms.
const STALE_MS = [4000, 9000, 25000, 40000];
const READ_MS = 1000;
const QUEUE_MAX = 3;

// A new message: whether it takes the screen now, and what waits after it.
// shown is the message on screen (null for none), shownFor how long in ms.
export function pushMessage({ item, shown = null, shownFor = 0, queue = [] }) {
  const waits = !!shown && shown.rank > item.rank;
  // The one it replaces comes back only if there was no time to read it.
  const back = shown && !waits && shownFor < READ_MS ? [shown] : [];
  const next = waits ? [...queue, item] : [...back, ...queue];
  while (next.length > QUEUE_MAX) {
    const low = Math.min(...next.map(m => m.rank));
    next.splice(next.findIndex(m => m.rank === low), 1);
  }
  return { show: !waits, queue: next };
}

// The message to show once the screen is free: the most important, then the
// oldest; stale ones are dropped.
export function nextMessage(queue, now) {
  const fresh = queue.filter(m => now - m.at < STALE_MS[m.rank]);
  if (!fresh.length) return { item: null, queue: [] };
  const top = Math.max(...fresh.map(m => m.rank));
  const [item] = fresh.splice(fresh.findIndex(m => m.rank === top), 1);
  return { item, queue: fresh };
}

function overlaps(a, b, pad) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}

// Where the one message goes: the top of the board, else the first spot next
// to what it must not cover (the bars, the open card, the selected unit or
// city). Boxes are { x, y, w, h } in board px. Null when there is no room:
// then the message is not shown, and the event log still has it.
export function placeToast({ boxW, boxH, w, h, avoid = [], margin = 6, gap = 6 }) {
  const boxes = avoid.filter(Boolean);
  const mid = (boxW - w) / 2;
  const right = boxW - w - margin;
  const spots = [[mid, margin], [margin, margin], [right, margin]];
  for (const b of boxes) spots.push([mid, b.y + b.h + gap], [mid, b.y - h - gap], [b.x - w - gap, margin], [b.x + b.w + gap, margin]);
  for (const b of boxes) spots.push([margin, b.y - h - gap], [margin, b.y + b.h + gap]);
  for (const [x, y] of spots) {
    if (x < margin - 0.5 || y < margin - 0.5 || x + w > boxW - margin + 0.5 || y + h > boxH - margin + 0.5) continue;
    if (!boxes.some(b => overlaps({ x, y, w, h }, b, gap - 1))) return { x: Math.round(x), y: Math.round(y) };
  }
  return null;
}

// ---- Where a card goes ------------------------------------------------------

const hits = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));

// The point that ties a card to a foot on the board: which side it leaves
// from, where (0 to 1), how far it reaches and how much its tip leans.
function pointTo(side, x, y, { w, h, foot, body }) {
  const flat = side === 'below' || side === 'above';
  const span = flat ? w : h;
  const want = flat ? foot.x - x : foot.y - y;
  const from = clamp(want, 34, span - 34);
  const long = {
    left: body.x - (x + w),
    right: x - (body.x + body.w),
    below: y - (body.y + body.h),
    above: body.y - (y + h),
  }[side];
  return {
    side: { left: 'right', right: 'left', below: 'top', above: 'bottom' }[side],
    at: from / span,
    long: clamp(long, 0, 96),
    lean: clamp(want - from, -40, 40),
  };
}

// Sliding along its side is free this far, in px; each STRAY more weighs as much
// as somebody hidden, and a point that does not reach, as FAR of them.
const NEAR = 90;
const STRAY = 70;
const FAR = 6;
// A hex to walk to that is hidden weighs this much of somebody hidden.
const STEP = 0.08;

// Whether a box is around the foot, and not at the end of a trip.
const around = (foot, body) => box => Math.hypot(box.x + box.w / 2 - foot.x, box.y + box.h / 2 - foot.y) < Math.max(body.w, body.h) * 2.2;

// The least of the board that stays free over a docked card.
const FREE = 0.3;

// A card at the foot of the board, over the controls that are there: { x, y,
// over }, over being what it covers ('body', 'keep' or null). null when it is
// too tall to lie there. The board slides under it (roomFor).
export function dockSheet({ w, h, rise = 0, body, keep = [], blocked = [], boxW, boxH, margin = 9 }) {
  const x = Math.max(margin, Math.round((boxW - w) / 2));
  const floor = Math.min(boxH - margin + 4, ...blocked.filter(box => box.y > boxH * 0.55 && box.x < x + w && box.x + box.w > x).map(box => box.y));
  const y = Math.round(floor - h - 4);
  if (y - rise < boxH * FREE) return null;
  const parts = [{ x, y, w, h }, ...(rise ? [{ x, y: y - rise, w: w * 0.5, h: rise }] : [])];
  const over = list => parts.some(part => list.some(box => hits(part, box)));
  return { x, y, over: over([body]) ? 'body' : over(keep) ? 'keep' : null };
}

// A place for a card of w x h beside its foot on the board, or the least bad
// one. rise: how far its figure stands out over the top; body: the box of the
// unit or city itself; keep: other boxes to leave in sight (the hexes around,
// the goal of the trip); mind: what it would rather not hide, among sides that
// are as good; ways: the hexes it can walk to, of which it hides as few as it
// can; blocked: the controls, which it never covers; order: the sides
// to try; last: the side it is on, which it keeps while it can; dock: at the foot
// of the board (dockSheet) rather than at a side, which is for when it hides its own.
// { x, y, side, point, fallback }: fallback when it covers something of keep.
export function placeSheet({ w, h, rise = 0, foot, body, keep = [], mind = [], ways = [], blocked = [], boxW, boxH, order = ['left', 'right', 'below', 'above'], last = '', margin = 12, gap = 14, dock = false }) {
  const lies = dock && dockSheet({ w, h, rise, body, keep, blocked, boxW, boxH, margin });
  if (lies && (lies.over !== 'body' || last === 'dock')) return { x: lies.x, y: lies.y, side: 'dock', point: { side: null }, ...(lies.over ? { fallback: true } : {}) };
  if (lies) return { ...placeSheet({ w, h, rise, foot, body, keep, mind, ways, blocked, boxW, boxH, order, last, margin, gap }), fallback: true };
  const minX = margin;
  const maxX = Math.max(minX, boxW - w - margin);
  const minY = margin + rise;
  const maxY = Math.max(minY, boxH - h - margin);
  const near = [body, ...keep.filter(around(foot, body))];
  const edge = {
    left: Math.min(...near.map(box => box.x)),
    right: Math.max(...near.map(box => box.x + box.w)),
    top: Math.min(...near.map(box => box.y)),
    bottom: Math.max(...near.map(box => box.y + box.h)),
  };
  const sides = order.includes(last) ? [last, ...order.filter(side => side !== last)] : order;
  // The figure leans over the top left of the card.
  const boxes = (x, y) => [{ x, y, w, h }, ...(rise ? [{ x, y: y - rise, w: w * 0.5, h: rise }] : [])];
  const covers = (x, y, list, pad) => boxes(x, y).some(box => list.some(b => hits(box, b, pad)));
  const hidden = (x, y, list) => list.filter(b => boxes(x, y).some(box => hits(box, b))).length;
  const hides = (x, y) => hidden(x, y, mind) + hidden(x, y, ways) * STEP;
  const reaches = (flat, along) => {
    const [at, span] = flat ? [foot.x, w] : [foot.y, h];
    return at > along - 20 && at < along + span + 20;
  };
  let spare = null;
  let clean = null;
  for (const side of sides) {
    const flat = side === 'below' || side === 'above';
    // Along the side: first with its head at the foot's height, then sliding.
    const base = flat ? clamp(foot.x - w * 0.5, minX, maxX) : clamp(foot.y - h * 0.3, minY, maxY);
    const [lo, hi] = flat ? [minX, maxX] : [minY, maxY];
    const slides = [base];
    for (let d = 16; d <= Math.max(base - lo, hi - base) + 16; d += 16) slides.push(clamp(base + d, lo, hi), clamp(base - d, lo, hi));
    for (const close of [false, true]) {
      // Close: only the unit itself stays clear, for a board too small.
      const from = close ? { left: body.x, right: body.x + body.w, top: body.y, bottom: body.y + body.h } : edge;
      const across = { left: from.left - gap - w, right: from.right + gap, below: from.bottom + gap + rise * 0.5, above: from.top - gap - h }[side];
      const fits = flat ? across >= minY && across <= maxY : across >= minX && across <= maxX;
      if (!fits) continue;
      for (const along of slides) {
        const x = Math.round(flat ? along : across);
        const y = Math.round(flat ? across : along);
        if (covers(x, y, blocked, 4) || covers(x, y, [body], 0)) continue;
        const spot = { x, y, side, point: pointTo(side, x, y, { w, h, foot, body }) };
        if (close || covers(x, y, keep, 0)) {
          spare ||= { ...spot, fallback: true };
          continue;
        }
        // It would rather hide somebody than drift away from its own: past the
        // reach of its point nobody knows whose card it is.
        const slid = Math.abs(along - base);
        const cost = hides(x, y) + Math.max(0, slid - NEAR) / STRAY + (reaches(flat, along) ? 0 : FAR);
        if (!cost || (side === last && cost <= 1)) return spot;
        if (!clean || cost < clean.cost) clean = { cost, spot };
      }
    }
  }
  if (clean) return clean.spot;
  if (spare) return spare;
  // Nowhere beside it: the edge of the board, or of a control, that covers least.
  const edges = [maxY, minY, ...blocked.flatMap(b => [b.y + b.h + 6 + rise, b.y - h - 6])].filter(y => y >= minY && y <= maxY);
  let best = null;
  for (const x of [minX, maxX]) {
    for (const y of edges) {
      const cost = blocked.filter(box => hits({ x, y, w, h }, box, 4)).length * 4 + (hits({ x, y, w, h }, body) ? 2 : 0);
      if (!best || cost < best.cost) best = { x: Math.round(x), y: Math.round(y), cost };
    }
  }
  return { x: best.x, y: best.y, side: 'corner', point: { side: null }, fallback: true };
}

// The smallest slide of the board ({ dx, dy } px) after which the card has a
// clean place beside its unit or city, or null when it has one already or no
// slide gives it. args are placeSheet's: what stands on the board moves, the
// controls do not.
export function roomFor(args, { step = 24, reach = 480 } = {}) {
  if (!placeSheet(args).fallback) return null;
  const move = (box, dx, dy) => ({ ...box, x: box.x + dx, y: box.y + dy });
  const steps = [];
  for (let dx = -reach; dx <= reach; dx += step) for (let dy = -reach; dy <= reach; dy += step) steps.push({ dx, dy, far: Math.hypot(dx, dy) });
  steps.sort((a, b) => a.far - b.far);
  const docked = args.dock && dockSheet(args);
  // The goal of a trip can be too far to keep in sight: then only what is around.
  const kept = docked ? [args.keep, args.keep.filter(around(args.foot, args.body))] : [args.keep];
  for (const keep of kept) {
    for (const { dx, dy } of steps) {
      const body = move(args.body, dx, dy);
      if (body.x < 0 || body.x + body.w > args.boxW || body.y < 0 || body.y + body.h > args.boxH) continue;
      if (args.blocked.some(box => hits(body, box))) continue;
      const moved = { ...args, foot: move(args.foot, dx, dy), body, keep: keep.map(box => move(box, dx, dy)), mind: [], ways: [], last: '' };
      if (docked ? !dockSheet(moved).over : !placeSheet(moved).fallback) return { dx, dy };
    }
  }
  return null;
}

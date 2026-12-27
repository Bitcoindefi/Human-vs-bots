// Pure helpers for the phone layout: one bar on top, one at the bottom, and
// everything else in the menu panel. ui.js draws what these decide.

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

// What the empire makes each turn, for the top bar. yields: one
// { food, prod } per city; science is the side's income.
export function barResources(yields = [], science = 0) {
  const sum = id => yields.reduce((total, y) => total + (Number(y?.[id]) || 0), 0);
  return [
    { id: 'food', value: sum('food'), label: 'Food' },
    { id: 'prod', value: sum('prod'), label: 'Production' },
    { id: 'sci', value: Number(science) || 0, label: 'Science' },
  ];
}

// A tap meant for the button that was there a moment ago (a quick second tap
// on Next unit) must not give the order that has just taken its place.
export const SWAP_GUARD_MS = 350;
export function tapIsStale(id, shownAt, now) {
  return id.startsWith('act:') && now - shownAt < SWAP_GUARD_MS;
}

// The one button beside End turn. With a unit selected: the order its card
// puts first (actions come from unitCardModel), else the next unit, else Wait
// for the last one. With nothing selected: the next unit that can act, then a
// city with nothing to build. away: the name of the selected unit when it is
// off screen; no order goes to a unit the player cannot see.
export function mainAction({ canPlay = false, actions = null, idleUnits = 0, idleCities = [], away = '' } = {}) {
  if (!canPlay) return null;
  if (actions && away) return { id: 'show', label: `Show ${away}`, title: 'Bring the selected unit back into view' };
  if (actions) {
    // Sending a unit somewhere is a tap on the map: those stay on the card.
    const usable = actions.filter(a => a.enabled && a.id !== 'close' && (a.active || !['goto', 'explore', 'halt'].includes(a.id)));
    const pick = usable.find(a => a.active) || usable.find(a => a.primary) || usable.find(a => a.id === 'next') || usable.find(a => a.id === 'wait') || usable[0];
    if (pick) return { id: `act:${pick.id}`, label: !pick.active ? pick.label : pick.id === 'goto' ? 'Cancel trip' : 'Cancel conquest', title: pick.reason || pick.label, order: pick.primary || !!pick.active };
  }
  if (idleUnits > 0) return { id: 'next', label: `Next unit (${idleUnits})`, title: 'Select the next unit that can act' };
  if (idleCities.length) {
    const [city] = idleCities;
    return {
      id: `city:${city.id}`,
      label: idleCities.length === 1 ? `${city.name}: pick a build` : `${idleCities.length} cities idle`,
      title: 'Open the city and pick what it builds',
      warn: true,
    };
  }
  return null;
}

// The small second button of the bottom bar: a city has nothing to build
// while units still wait (without units the main button says it).
export function cityChip(main, idleCities = []) {
  if (!main || !idleCities.length || main.id.startsWith('city:')) return null;
  const [city] = idleCities;
  return {
    id: `city:${city.id}`,
    label: String(idleCities.length),
    title: idleCities.length === 1 ? `${city.name} builds nothing: pick a build` : `${idleCities.length} cities build nothing: open ${city.name}`,
  };
}

// A win under way, for the button over the board: the rival's first. sides:
// [{ name, streak, hold, beacon }], beacon being the turns left or null.
export function winAlert(sides = []) {
  const lines = sides.flatMap(s => [
    s.beacon != null ? { text: `${s.name}: Beacon ${s.beacon}`, side: s.side, full: `${s.name}: Beacon, ${s.beacon} ${s.beacon === 1 ? 'turn' : 'turns'} to a Science win` } : null,
    s.streak > 0 ? { text: `${s.name}: dominion ${s.streak}/${s.hold}`, side: s.side, full: `${s.name}: dominion held ${s.streak} of ${s.hold} turns` } : null,
  ]).filter(Boolean);
  if (!lines.length) return null;
  return { text: lines[0].text, side: lines[0].side, more: lines.length - 1, full: lines.map(l => l.full).join('. ') };
}

// Messages: one at a time on a phone. rank 2 is news the player must not miss
// (a city lost, a Beacon, the last turns), 0 is a receipt for an order whose
// result is on the board anyway. `at` is when it came, in ms.
const STALE_MS = [4000, 9000, 25000];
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

// Desktop shows a few at once. When they are all taken, which one leaves for
// the new one: the least important, then the oldest; -1 when each of them
// matters more than the new one, which then stays in the event log only.
export function messageToDrop(ranks, rank) {
  const low = Math.min(...ranks);
  return low > rank ? -1 : ranks.indexOf(low);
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

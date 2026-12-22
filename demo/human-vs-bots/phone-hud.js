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
// city with nothing to build.
export function mainAction({ canPlay = false, actions = null, idleUnits = 0, idleCities = [] } = {}) {
  if (!canPlay) return null;
  if (actions) {
    const usable = actions.filter(a => a.enabled && a.id !== 'close');
    const pick = usable.find(a => a.active) || usable.find(a => a.primary) || usable.find(a => a.id === 'next') || usable.find(a => a.id === 'wait') || usable[0];
    if (pick) return { id: `act:${pick.id}`, label: pick.active ? 'Cancel conquest' : pick.label, title: pick.reason || pick.label, order: pick.primary || !!pick.active };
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

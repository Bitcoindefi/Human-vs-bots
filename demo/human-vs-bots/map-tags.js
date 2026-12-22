// Where a city's name tag goes in the 3D view. Pure: node tests cover it.
// Boxes are { x, y, w, h } in CSS px of the view.

function shared(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// How much worse than the first choice each spot is, as a share of the tag.
const DISLIKE = { above: 0, below: 0.05, roof: 0.22 };
// A tag stays where it is unless another spot is clearly better.
const STAY = 0.06;

// spots: { above, below, roof }, each the top left corner { x, y } of the tag
// (above the city, in front of it, or over its roofs). Returns the name of
// the one that hides the least of the units around.
export function pickTagSpot({ w, h, spots, units = [], current = null }) {
  let best = null;
  for (const [name, at] of Object.entries(spots)) {
    if (!at) continue;
    const covered = units.reduce((sum, unit) => sum + shared({ x: at.x, y: at.y, w, h }, unit), 0);
    const score = covered / Math.max(1, w * h) + (DISLIKE[name] ?? 0) - (name === current ? STAY : 0);
    if (!best || score < best.score) best = { name, score };
  }
  return best ? best.name : null;
}

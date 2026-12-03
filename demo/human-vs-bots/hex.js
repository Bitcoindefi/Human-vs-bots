// Axial pointy-top hex helpers. Pure: no DOM, no randomness.
// HEX_DIRS keeps the exact order used by ai-opponent.js so neighbour lists
// (and therefore legal action order) stay identical everywhere.

export const HEX_DIRS = [
  [1, 0], [1, -1], [0, -1],
  [-1, 0], [-1, 1], [0, 1],
];

export function key(q, r) {
  return `${q},${r}`;
}

export function parseKey(value) {
  const [q, r] = String(value).split(',').map(Number);
  return { q, r };
}

export function hexDistance(aq, ar, bq, br) {
  const as = -aq - ar;
  const bs = -bq - br;
  return (Math.abs(aq - bq) + Math.abs(ar - br) + Math.abs(as - bs)) / 2;
}

export function neighbors(q, r) {
  return HEX_DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr }));
}

// Every hex within `radius` of (q, r), centre first, then by axial order.
export function hexesInRadius(q, r, radius) {
  const out = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr++) {
      out.push({ q: q + dq, r: r + dr });
    }
  }
  out.sort((a, b) => hexDistance(q, r, a.q, a.r) - hexDistance(q, r, b.q, b.r));
  return out;
}

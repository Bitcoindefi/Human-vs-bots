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

const SQRT3 = Math.sqrt(3);

// World-space centre of a pointy-top hex of circumradius `size`, with no
// screen offset: the camera owns every screen transform.
export function hexToPixelRaw(q, r, size) {
  return {
    x: size * SQRT3 * (q + r / 2),
    y: size * 1.5 * r,
  };
}

// Cube rounding of fractional axial coordinates to the containing hex.
export function hexRound(fq, fr) {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // Normalise -0 so keys and deepEqual stay clean.
  return { q: q + 0, r: r + 0 };
}

// Inverse of hexToPixelRaw: the hex that contains world point (x, y).
export function pixelToHex(x, y, size) {
  const fq = (SQRT3 / 3 * x - y / 3) / size;
  const fr = (2 / 3 * y) / size;
  return hexRound(fq, fr);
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

/**
 * What a search still has to look at, when costs are small whole numbers and
 * only go up: { cost, ... } come out the cheapest first and, among equals, in
 * the order they came in.
 */
export function costQueue() {
  const lanes = [];
  let lane = 0;
  let next = 0;
  return {
    push(item) {
      (lanes[item.cost] ||= []).push(item);
    },
    pop() {
      for (; lane < lanes.length; lane++, next = 0) {
        if (next < (lanes[lane]?.length || 0)) return lanes[lane][next++];
      }
      return null;
    },
  };
}

// The line around each side's land, for the 3D board and for the flat map.
// Pure: no DOM, no Three.js, no clock.
//
// A line runs inside the land it belongs to, a little way in from the hex
// sides, so two lines lie side by side where two players touch. Around every
// corner the line of one side goes on into the next, in the same hex or in the
// one beside it, so it never breaks.
//
// Only sides between two hexes the viewer knows count: a line against an
// unknown hex, or the lack of one, would tell who owns it. There the line runs
// under the fog sheet and stops.

import { EDGE_DIRS, hexCorner, HEX_INRADIUS, cellPosition3d } from './scene-layout.js';
import { key } from './hex.js';

// In hex radii, from the hex sides: where the line starts, the dark rim around
// it, and how far in the tint of the land fades out. A tint this narrow never
// meets a side that is not its own.
export const BORDER = Object.freeze({ gap: 0.035, rim: 0.024, reach: 0.46 });
// The human line is wide and whole; the bots' is narrower and broken into three
// dashes per hex side, one on every corner, over a dark line that is whole.
export const BORDER_WIDTH = Object.freeze({ human: 0.095, bot: 0.075 });
export const DASHES = 3;
export const DASH_SHARE = 0.62;
export const BORDER_TONE = Object.freeze({ human: '#3f74c4', bot: '#e0482c' });
// Both lines are inked with the same black.
export const BORDER_RIM = Object.freeze({ human: '#14110d', bot: '#14110d' });

// Which sides (bit i: EDGE_DIRS[i]) of each owned hex carry its owner's line:
// [{ q, r, owner, sides }], hexes without any left out. A side at the end of
// the board counts.
export function borderSides(cells, mapByKey, isKnown) {
  const out = [];
  for (const { q, r, owner } of cells) {
    if ((owner !== 'human' && owner !== 'bot') || !isKnown(q, r)) continue;
    let sides = 0;
    EDGE_DIRS.forEach(([dq, dr], i) => {
      const other = mapByKey[key(q + dq, r + dr)];
      if (!other || (other.owner !== owner && isKnown(other.q, other.r))) sides |= 1 << i;
    });
    if (sides) out.push({ q, r, owner, sides });
  }
  return out;
}

const has = (hex, i) => !!hex && (hex.sides >> ((i + 6) % 6)) % 2 === 1;

// The lines `inset` hex radii in from the sides, as runs of steps, one per hex
// side, each starting where the one before it ends:
// [{ owner, closed, steps: [{ q, r, from: { x, z }, to: { x, z } }] }].
// list: what borderSides gave.
export function borderLines(list, inset) {
  const byKey = new Map(list.map(h => [key(h.q, h.r), h]));
  const beside = (h, i) => {
    const [dq, dr] = EDGE_DIRS[(i + 6) % 6];
    const n = byKey.get(key(h.q + dq, h.r + dr));
    return n?.owner === h.owner ? n : null;
  };
  // On to the next side of the same hex, or across it into the hex beside.
  const after = ({ h, i }) => (has(h, i + 1) ? { h, i: (i + 1) % 6 } : has(beside(h, i + 1), i + 5) ? { h: beside(h, i + 1), i: (i + 5) % 6 } : null);
  const before = ({ h, i }) => (has(h, i + 5) ? { h, i: (i + 5) % 6 } : has(beside(h, i + 5), i + 1) ? { h: beside(h, i + 5), i: (i + 1) % 6 } : null);
  const along = inset / HEX_INRADIUS;
  // Where the line of side i passes corner c of its hex; `on` is the hex side
  // that meets it there.
  const bend = (h, c, on) => {
    const { x, z } = cellPosition3d(h.q, h.r);
    if (has(h, on)) return hexCorner(x, z, c, 1 - along);
    const a = hexCorner(x, z, c);
    const b = hexCorner(x, z, on === c ? c + 1 : c - 1);
    return { x: a.x + (b.x - a.x) * along, z: a.z + (b.z - a.z) * along };
  };
  const id = ({ h, i }) => `${h.q},${h.r}:${i}`;
  const starts = list.flatMap(h => [0, 1, 2, 3, 4, 5].filter(i => has(h, i)).map(i => ({ h, i })));
  const done = new Set();
  const out = [];
  // Lines with a beginning first; what is left goes round.
  for (const first of [...starts.filter(s => !before(s)), ...starts]) {
    if (done.has(id(first))) continue;
    const steps = [];
    let at = first;
    while (at && !done.has(id(at))) {
      done.add(id(at));
      const { h, i } = at;
      steps.push({ q: h.q, r: h.r, from: bend(h, i, i + 5), to: bend(h, i + 1, i + 1) });
      at = after(at);
    }
    out.push({ owner: first.h.owner, closed: !!at, steps });
  }
  return out;
}

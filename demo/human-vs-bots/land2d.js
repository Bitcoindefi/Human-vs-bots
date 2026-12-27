// What the 2D map draws on each hex, worked out from the frame: the works, the
// pieces of the land, the mountains and the lines around each side's land. Pure:
// no DOM. It keeps what did not change, and says which hexes look different.

import { BORDER, BORDER_RIM, BORDER_TONE, BORDER_WIDTH, borderLines, borderSides } from './borders.js';
import { dressHex } from './dressing.js';
import { fogStatus } from './fog.js';
import { peaksOf } from './ground.js';
import { key } from './hex.js';
import { cellPosition3d, EDGE_DIRS } from './scene-layout.js';

// The tint of a side's land, in bands that get fainter further in.
const TINT_BANDS = 7;

const near = (q, r) => EDGE_DIRS.map(([dq, dr]) => key(q + dq, r + dr));

// The mountain of a hex as the flat map shows it. A road cuts its way through
// it, and behind a city, a camp or a mine only its foot is left.
function mountainOf({ q, r }, { site, roads }) {
  const out = [];
  for (const p of peaksOf(q, r)) {
    let cut = 1;
    for (const i of roads) {
      const a = (i * Math.PI) / 3;
      if (p.x * Math.cos(a) + p.z * Math.sin(a) > 0) cut = Math.min(cut, (Math.abs(p.x * Math.sin(a) - p.z * Math.cos(a)) - 0.1) / 0.3);
    }
    if (cut < 0.3) continue;
    if (!site) out.push({ ...p, reach: p.reach * (0.4 + cut * 0.6), height: p.height * cut });
    else if (p.z < -0.35) out.push({ ...p, x: p.x * 1.25, z: p.z * 1.4, reach: p.reach * 0.5, height: p.height * 0.42 * cut });
  }
  return out.sort((a, b) => a.z - b.z);
}

export function createLand() {
  let hexes = new Map(); // hex key -> what is drawn there
  let sideKey = '';
  const lines = { tints: [], strokes: [] };

  function traceBorders(sides) {
    lines.tints = [];
    lines.strokes = [];
    for (const [owner, wide] of Object.entries(BORDER_WIDTH)) {
      const mine = sides.filter(h => h.owner === owner);
      const from = BORDER.gap + wide;
      const step = (BORDER.reach - from) / TINT_BANDS;
      for (let i = 0; i < TINT_BANDS; i++) lines.tints.push({ runs: borderLines(mine, from + step * (i + 0.5)), wide: step * 1.04, alpha: 0.34 * (1 - (i + 0.5) / TINT_BANDS) ** 1.6, color: BORDER_TONE[owner] });
      const runs = borderLines(mine, BORDER.gap + wide / 2);
      lines.strokes.push({ runs, wide: wide + BORDER.rim * 2, alpha: 0.9, color: BORDER_RIM[owner] }, { runs, wide, alpha: 1, color: BORDER_TONE[owner], dashed: owner === 'bot' });
    }
  }

  return {
    // known: groundOf(frame) in ground.js. badge: { dx, dz } of a resource on
    // its hex. riverAt(x, z): how far the nearest river is, in hex radii.
    // reshaped: keys of the hexes whose ground changed. fresh: another map.
    // Returns the keys of the known hexes that look different now.
    update(frame, known, { badge, riverAt = () => Infinity, reshaped = [], fresh = false }) {
      const before = fresh ? new Map() : hexes;
      const resources = new Map((frame.resources || []).map(item => [key(item.q, item.r), item.resource]));
      const next = new Map();
      const changed = new Set(reshaped);
      const isKnown = (q, r) => fogStatus(frame.fog, q, r) !== 'unknown';
      for (const cell of frame.cells) {
        const k = key(cell.q, cell.r);
        const status = fogStatus(frame.fog, cell.q, cell.r);
        const facts = status === 'unknown' ? null : known.factsOf(cell.q, cell.r);
        const state = facts && `${facts.owner || ''}|${status}|${frame.works?.get(k) || ''}|${facts.site ? 1 : 0}|${facts.roads.join('')}|${resources.get(k) || ''}`;
        const was = before.get(k);
        if (state !== (was?.state ?? null)) changed.add(k);
        if (facts) next.set(k, { cell, k, state, seen: status === 'seen', facts, work: frame.works?.get(k) || '', resource: resources.get(k) || null, pieces: was?.pieces || [], peaks: was?.peaks || [], fences: was?.fences || [] });
      }
      const dirty = new Set(changed);
      for (const k of changed) for (const n of near(...k.split(',').map(Number))) dirty.add(n);
      for (const k of dirty) {
        const hex = next.get(k);
        if (!hex || hex.cell.terrain === 'water') continue;
        // A fence joins the ones next to it.
        hex.fences = hex.work.includes('e') ? EDGE_DIRS.flatMap(([dq, dr], i) => (next.get(key(hex.cell.q + dq, hex.cell.r + dr))?.work.includes('e') ? [i] : [])) : [];
        const { cell, facts } = hex;
        const at = cellPosition3d(cell.q, cell.r);
        hex.peaks = cell.terrain === 'hill' ? mountainOf(cell, facts) : [];
        hex.pieces = facts.site ? [] : dressHex(cell, {
          marker: hex.resource ? badge : null,
          shore: EDGE_DIRS.map(([dq, dr]) => isKnown(cell.q + dq, cell.r + dr) && frame.mapByKey[key(cell.q + dq, cell.r + dr)]?.terrain === 'water'),
          road: facts.road,
          roads: facts.roads,
          riverAt: (dx, dz) => riverAt(at.x + dx, at.z + dz),
        }).sort((a, b) => a.dz - b.dz);
      }
      hexes = next;
      const sides = borderSides(frame.cells, frame.mapByKey, isKnown);
      const id = sides.map(h => `${h.q},${h.r}${h.owner[0]}${h.sides}`).join(';');
      if (id !== sideKey || fresh) {
        sideKey = id;
        traceBorders(sides);
      }
      return dirty;
    },
    // Every known hex, row by row: { cell, k, seen, facts, work, resource,
    // pieces, peaks, fences }, fences being the sides where a fence goes on.
    hexes: () => hexes.values(),
    lines,
  };
}

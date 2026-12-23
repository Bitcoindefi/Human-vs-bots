// Draws the yields (yields.js) over the hexes, for both renderers: one small
// plate per hex in the label layer, an icon over a number for each thing the
// hex gives. The icons are the ones of the top bar (styles.css).

import { key } from './hex.js';

const KINDS = ['food', 'prod', 'sci'];
// Where a plate sits, in hex radii toward the front of its hex; lower when a
// unit stands there, and to one side of a resource marker. A city tag, a health
// bar or another plate in the way moves it along these steps.
const FRONT = 0.4;
const FRONT_UNIT = 0.62;
const STEPS = [0, -0.2, 0.2, -0.4, 0.35, -0.6, -0.8, -0.95];
const ASIDE = 0.2;
const MARKER_AT = { x: 0.5, z: 0.35 };
// Icon size in px for a hex this wide on screen. On hexes too small for a whole
// plate only the marks that count most stay.
const iconSize = wide => Math.round(Math.max(10, Math.min(16, wide * 0.25)));
const WIDE_ENOUGH = 38;

const covered = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// Puts each plate { x, w, h, rows } on the first of its rows (heights of its
// middle, the best first) that covers nothing in `taken`, or on the one that
// covers least. The plates that something is in the way of choose first.
// Returns their heights, in the order they came.
export function placePlates(plates, taken) {
  const boxes = [...taken];
  const at = [];
  const over = (plate, y) => boxes.reduce((sum, b) => sum + covered({ x: plate.x - plate.w / 2, y: y - plate.h / 2, w: plate.w, h: plate.h }, b), 0);
  const order = plates.map((plate, i) => ({ plate, i, held: over(plate, plate.rows[0]) > 0 })).sort((a, b) => b.held - a.held || a.i - b.i);
  for (const { plate, i } of order) {
    let best = Infinity;
    for (const y of plate.rows) {
      const cover = over(plate, y);
      if (cover >= best) continue;
      best = cover;
      at[i] = y;
      if (!cover) break;
    }
    boxes.push({ x: plate.x - plate.w / 2, y: at[i] - plate.h / 2, w: plate.w, h: plate.h });
  }
  return at;
}

export function createYieldMarks(layer) {
  const nodes = new Map(); // hex key -> { el, text, at }
  let size = 0;

  function nodeFor(k) {
    let node = nodes.get(k);
    if (!node) {
      const el = document.createElement('div');
      el.className = 'yield-mark';
      layer.prepend(el); // under the city tags
      node = { el, text: '', at: '' };
      nodes.set(k, node);
    }
    return node;
  }

  return {
    // frame.yields: the marks. anchor(q, r): the hex centre on screen,
    // { x, y, scale: px per hex radius, visible }. tilt: how tall the ground is
    // drawn (1 from straight above). yaw: the camera's turn. taken: boxes
    // { x, y, w, h } on screen that stay readable.
    update(frame, { anchor, tilt = 1, yaw = 0, taken = [] }) {
      const marks = frame.yields;
      const shown = new Set();
      if (marks.length) {
        const units = new Set(frame.units.map(u => key(u.q, u.r)));
        const resources = new Set(frame.resources.map(item => key(item.q, item.r)));
        const inFront = MARKER_AT.x * Math.sin(yaw) + MARKER_AT.z * Math.cos(yaw) > 0;
        const aside = inFront ? -Math.sign(MARKER_AT.x * Math.cos(yaw) - MARKER_AT.z * Math.sin(yaw)) * ASIDE : 0;
        const plates = [];
        for (const mark of marks) {
          const p = anchor(mark.q, mark.r);
          if (!p?.visible) continue;
          const wide = p.scale * Math.sqrt(3);
          if (wide < WIDE_ENOUGH && !mark.strong) continue;
          const k = key(mark.q, mark.r);
          shown.add(k);
          const node = nodeFor(k);
          const text = `${mark.food},${mark.prod},${mark.sci},${mark.strong}`;
          if (text !== node.text) {
            node.text = text;
            node.el.classList.toggle('strong', mark.strong);
            node.el.replaceChildren(...KINDS.filter(kind => mark[kind] > 0).map(kind => {
              const part = document.createElement('span');
              part.className = `yield-${kind}`;
              part.textContent = String(mark[kind]);
              return part;
            }));
          }
          const next = iconSize(wide);
          if (next !== size && mark === marks[0]) {
            size = next;
            layer.style.setProperty('--yield-icon', `${size}px`);
          }
          const x = p.x + (resources.has(k) ? aside * p.scale : 0);
          const front = units.has(k) ? FRONT_UNIT : FRONT;
          plates.push({
            node,
            x,
            w: KINDS.filter(kind => mark[kind] > 0).length * (next + 1) + 4,
            h: next * 2 + 4,
            rows: STEPS.map(step => p.y + (front + step) * p.scale * tilt),
          });
        }
        placePlates(plates, taken).forEach((y, i) => {
          const { node, x } = plates[i];
          const at = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
          if (at === node.at) return;
          node.at = at;
          node.el.style.transform = at;
        });
      }
      for (const [k, node] of nodes) {
        if (shown.has(k)) continue;
        node.el.remove();
        nodes.delete(k);
      }
    },
  };
}

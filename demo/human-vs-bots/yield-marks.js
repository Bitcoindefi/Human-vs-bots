// Draws the yields (yields.js) over the hexes, for both renderers: one small
// mark per hex in the label layer, an icon over a number for each thing the
// hex gives. The icons are the ones of the top bar (styles.css). A mark never
// hides what stands on the board, and never leaves its own hex.

import { key } from './hex.js';

const KINDS = ['food', 'prod', 'sci'];
// Where a mark may sit, from the hex centre in hex radii: to the right on the
// screen and toward the front. The first one free is taken.
const SPOTS = [[0, 0.2], [0, 0.42], [-0.26, 0.2], [0.26, 0.2], [0, -0.05], [0, 0.6], [0, -0.3], [-0.3, -0.2], [0.3, -0.2], [0, 0.78], [0, -0.52]];
// How far a mark may reach over the edge of something, in px: the boxes are a
// little larger than what is in them.
const SLACK = 3;
// The figure is 1 px taller than its icon, and no letter goes under 14 px.
const iconSize = wide => Math.round(Math.max(13, Math.min(15, wide * 0.2)));
// Hexes narrower than this (px) show only the marks that count most; the ones
// furthest from the unit need more room.
const WIDE_ENOUGH = 38;
const WIDE_FOR_FAR = 70;
const FAR = 3;
// Of the ones further off, only land that gives this much is worth a mark.
const RICH = 5;

const clash = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > SLACK && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > SLACK;
const boxOf = (plate, spot) => ({ x: spot.x - plate.w / 2, y: spot.y - plate.h / 2, w: plate.w, h: plate.h });

// Is the point (dx, dy) px from the centre of a hex inside it? scale: px per
// hex radius, tilt: how tall the ground is drawn, yaw: the camera's turn.
export function insideHex(dx, dy, { scale, tilt = 1, yaw = 0 }) {
  const u = dx / scale;
  const v = dy / (scale * tilt);
  const x = Math.abs(u * Math.cos(yaw) + v * Math.sin(yaw));
  const z = Math.abs(v * Math.cos(yaw) - u * Math.sin(yaw));
  return x <= Math.sqrt(3) / 2 && x / Math.sqrt(3) + z <= 1;
}

// Puts each plate { w, h, spots, strong, keep } on the first of its spots
// ({ x, y }, the middle of the plate) that covers nothing in `taken` and no
// other plate; `keep`, the index of the one it has, comes first. The strong
// ones choose first. Returns the index each one took, or -1 for a plate with
// no free spot: it is not shown.
export function placePlates(plates, taken = []) {
  const boxes = [...taken];
  const at = plates.map(() => -1);
  for (const strong of [true, false]) {
    plates.forEach((plate, i) => {
      if (!!plate.strong !== strong) return;
      const order = [...plate.spots.keys()];
      if (order.includes(plate.keep)) order.unshift(...order.splice(plate.keep, 1));
      const free = order.find(n => plate.spots[n] && !boxes.some(b => clash(boxOf(plate, plate.spots[n]), b)));
      if (free === undefined) return;
      at[i] = free;
      boxes.push(boxOf(plate, plate.spots[free]));
    });
  }
  return at;
}

export function createYieldMarks(layer) {
  const nodes = new Map(); // hex key -> { el, text, at, spot, box, q, r }
  let size = 0;
  let view = '';

  function nodeFor({ q, r }) {
    const k = key(q, r);
    let node = nodes.get(k);
    if (!node) {
      const el = document.createElement('div');
      el.className = 'yield-mark';
      layer.prepend(el); // under the city tags
      node = { el, text: '', at: '', spot: -1, box: null, q, r };
      nodes.set(k, node);
    }
    return node;
  }

  function write(node, mark, kinds) {
    const text = `${mark.food},${mark.prod},${mark.sci},${mark.strong}`;
    if (text === node.text) return;
    node.text = text;
    node.el.classList.toggle('strong', mark.strong);
    node.el.replaceChildren(...kinds.map(kind => {
      const part = document.createElement('span');
      part.className = `yield-${kind}`;
      part.textContent = String(mark[kind]);
      return part;
    }));
  }

  return {
    // marks: yieldMarks(). anchor(q, r): the hex centre on screen,
    // { x, y, scale: px per hex radius, visible }. tilt: how tall the ground is
    // drawn (1 from straight above). yaw: the camera's turn. taken: boxes
    // { x, y, w, h } on screen that stay in sight. hexAt(x, y): the hex drawn
    // at a point, so that no mark sits on a mountain in front of its hex.
    update(marks, { anchor, tilt = 1, yaw = 0, taken = [], hexAt = null }) {
      const plates = [];
      const wide = marks.length ? Math.max(...marks.map(m => anchor(m.q, m.r)?.scale || 0)) * Math.sqrt(3) : 0;
      const icon = iconSize(wide);
      if (marks.length && icon !== size) {
        size = icon;
        layer.style.setProperty('--yield-icon', `${size}px`);
      }
      // A mark keeps its spot while the map slides under the hand.
      const next = `${yaw.toFixed(3)}/${tilt.toFixed(3)}/${Math.round(wide)}`;
      const steady = next === view;
      view = next;
      for (const mark of marks) {
        const p = anchor(mark.q, mark.r);
        if (!p?.visible) continue;
        const across = p.scale * Math.sqrt(3);
        if (!mark.strong && mark.food + mark.prod + mark.sci < RICH) continue;
        if (!mark.strong && (across < WIDE_ENOUGH || (mark.far >= FAR && across < WIDE_FOR_FAR))) continue;
        const kinds = KINDS.filter(kind => mark[kind] > 0);
        if (!kinds.length) continue;
        // The plate: 3 px of paper at the sides, 3 over and under, and its line.
        const w = kinds.length * (icon + 2) + 9;
        const h = icon * 2 + 7;
        const own = (dx, dy) => {
          if (!insideHex(dx, dy, { scale: p.scale, tilt, yaw })) return false;
          const hit = hexAt?.(p.x + dx, p.y + dy);
          return !hit || (hit.q === mark.q && hit.r === mark.r);
        };
        const spots = SPOTS.map(([right, front]) => {
          const [dx, dy] = [right * p.scale, front * p.scale * tilt];
          const inside = own(dx, dy) && insideHex(dx - w / 4, dy, { scale: p.scale, tilt, yaw }) && insideHex(dx + w / 4, dy, { scale: p.scale, tilt, yaw });
          return inside ? { x: p.x + dx, y: p.y + dy } : null;
        });
        const node = nodes.get(key(mark.q, mark.r));
        plates.push({ mark, kinds, w, h, spots, strong: mark.strong, keep: steady && node ? node.spot : -1 });
      }
      // The hex of the unit or the city chooses before the ones around it.
      plates.sort((a, b) => a.mark.far - b.mark.far);
      const shown = new Set();
      placePlates(plates, taken).forEach((n, i) => {
        if (n < 0) return;
        const { mark, kinds, spots } = plates[i];
        const node = nodeFor(mark);
        shown.add(node);
        write(node, mark, kinds);
        node.spot = n;
        node.box = boxOf(plates[i], spots[n]);
        const at = `translate(${Math.round(spots[n].x)}px, ${Math.round(spots[n].y)}px) translate(-50%, -50%)`;
        if (at === node.at) return;
        node.at = at;
        node.el.style.transform = at;
      });
      for (const [k, node] of nodes) {
        if (shown.has(node)) continue;
        node.el.remove();
        nodes.delete(k);
      }
    },
    // The hex whose mark is at this point of the view, or null: a tap on a mark
    // is a tap on its hex.
    hexAt(x, y) {
      for (const { box, q, r } of nodes.values()) if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return { q, r };
      return null;
    },
  };
}

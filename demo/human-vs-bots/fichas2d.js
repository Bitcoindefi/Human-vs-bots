// The pieces of the flat map: whoever stands on a hex, the cities and the raider
// camps, in the inks of the page. People are blocks cut by hand, with their
// portrait leaning out over the top; machines are square plates bolted to the
// ground; raiders, a wedge. So whose a piece is can be told by its shape before
// its colour. The portraits are the printed sheets of retratos-hojas.js, fetched
// only when somebody is on the board; until then the block stands empty.

import { PIGMENT } from './huellas.js';
import { herdSubject, placeSubject, subjectOf } from './retratos.js';
import { CELL, posesOf, sheetOf as sheetName } from './retratos-hojas.js';

const INK = Object.freeze({
  ...PIGMENT,
  indigo: '#2b4c7e',
  calm: '#cbd9dc',
  chosen: '#e8c766',
  hurt: '#d9cdb1',
  work: '#d3dcc2',
  metal: '#15191c',
  rivet: '#99a6ad',
  watching: '#ff5a36',
  thinking: '#ffc23d',
});

const BASE = new URL('../assets/portraits/', import.meta.url);

/** The box of a piece around the point it stands on, in world px: what a mark or a tag must keep off. */
export const PIECE = Object.freeze({ left: -17, top: -24, w: 34, h: 41 });
export const CITY = Object.freeze({ left: -27, top: -27, w: 54, h: 50 });

/** How somebody is doing, as the ground of its block (the same as on its card). */
export function groundOfPiece({ selected = false, hpPct = 1, working = null } = {}) {
  if (selected) return INK.chosen;
  if (hpPct < 0.35) return INK.hurt;
  return working ? INK.work : INK.calm;
}

// A number that is always the same for a piece, so no two blocks are cut alike.
const wobble = (seed, i) => {
  const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
};

// A tank shares its model with a car, and not its face.
const faceOf = unit => unit.person || subjectOf({ kind: unit.kind, unitType: unit.unitType }) || unit.modelId;

/** The outline of a hand-cut block of w x h from its top left corner, as points. */
export function blockOutline(x, y, w, h, seed, shake = 2.2) {
  const d = i => wobble(seed, i) * shake;
  return [
    [x + d(1), y + d(2)], [x + w * 0.52, y + d(3) * 0.6], [x + w + d(4), y + d(5)],
    [x + w + d(6) * 0.6, y + h * 0.55], [x + w + d(7), y + h + d(8)],
    [x + w * 0.44, y + h + d(9) * 0.6], [x + d(10), y + h + d(11)], [x + d(12) * 0.6, y + h * 0.4],
  ];
}

export function createPieces({ ctx, invalidate }) {
  const sheets = new Map(); // subject -> { image, ready }

  function sheetOf(face) {
    if (!face) return null;
    const subject = sheetName(face);
    let sheet = sheets.get(subject);
    if (!sheet) {
      sheet = { image: new Image(), ready: false };
      sheets.set(subject, sheet);
      sheet.image.onload = () => {
        sheet.ready = true;
        invalidate();
      };
      sheet.image.src = new URL(`${subject}.webp`, BASE).href;
    }
    return sheet.ready ? sheet.image : null;
  }

  const trace = points => {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
  };
  const paint = (points, color) => {
    ctx.fillStyle = color;
    trace(points);
    ctx.fill();
  };
  // pose: which drawing of the sheet, by its place in it.
  const face = (image, x, y, side, pose = 0) => {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, pose * CELL, CELL, CELL, x, y, side, side);
  };

  // Paper, ink and a coloured edge below; the head stands out over the top.
  function drawBlock(unit, x, y) {
    const seed = unit.id + 3;
    const [left, top, w, h] = [x - 15, y - 13, 30, 28];
    paint(blockOutline(left - 2, top - 2, w + 4, h + 4, seed), INK.ink);
    const inner = blockOutline(left, top, w, h - 4, seed, 1.2);
    paint(inner, groundOfPiece(unit));
    paint(blockOutline(left, top + h - 4, w, 4, seed + 1, 0.8), INK.indigo);
    const image = sheetOf(faceOf(unit));
    if (!image) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top - 14, w, h + 10);
    ctx.clip();
    // Whoever is done for today steps back into the paper.
    if (unit.acted && !unit.working) ctx.globalAlpha = 0.5;
    face(image, x - 18, top + h - 4 - 36, 36);
    ctx.restore();
  }

  function drawPlate(unit, x, y) {
    const side = 32;
    const [left, top] = [x - side / 2, y - side / 2 - 1];
    ctx.fillStyle = '#05080a';
    ctx.fillRect(left - 3, top - 3, side + 6, side + 6);
    ctx.fillStyle = INK.rivet;
    ctx.fillRect(left - 1.6, top - 1.6, side + 3.2, side + 3.2);
    ctx.fillStyle = INK.metal;
    ctx.fillRect(left, top, side, side);
    const image = sheetOf(faceOf(unit));
    if (image) face(image, left, top, side);
    ctx.fillStyle = INK.watching;
    ctx.fillRect(left, top + side - 3, side, 3);
  }

  // A wedge on its point: nobody else stands like that.
  function drawWedge(unit, x, y) {
    const seed = unit.id + 5;
    const cut = grow => [
      [x - 17 - grow + wobble(seed, 1) * 2, y - 11 - grow], [x + 17 + grow, y - 11 - grow + wobble(seed, 2) * 2],
      [x + 13 + grow, y + 8 + grow * 0.6], [x + wobble(seed, 3) * 2, y + 17 + grow * 1.6], [x - 13 - grow, y + 8 + grow * 0.6],
    ];
    paint(cut(2), INK.ink);
    paint(cut(0), INK.ochre);
    const image = sheetOf(faceOf(unit));
    if (!image) return;
    ctx.save();
    trace([[x - 18, y - 26], [x + 18, y - 26], ...cut(0).slice(1)]);
    ctx.clip();
    face(image, x - 17, y - 22, 34);
    ctx.restore();
  }

  // One small cut for each: how strong its kind is, and what it learned fighting.
  function drawMarks(unit, x, y) {
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 1.4;
    ctx.fillStyle = INK.ochre;
    for (let i = 1; i < (unit.tier || 1); i += 1) {
      const at = x + 13 - (i - 1) * 7;
      trace([[at - 2.6, y - 17], [at + 3, y - 18], [at + 2.4, y - 12], [at - 3, y - 12.6]]);
      ctx.fill();
      ctx.stroke();
    }
    for (let i = 1; i < Math.min(4, unit.level || 1); i += 1) {
      const to = y + 13 - (i - 1) * 5;
      trace([[x + 10, to + 2.4], [x + 14.5, to - 2.2], [x + 19, to + 2.4], [x + 19, to + 5], [x + 14.5, to + 0.8], [x + 10, to + 5]]);
      ctx.fill();
      ctx.stroke();
    }
    if (!unit.fortified) return;
    // Dug in: stakes in front of it.
    ctx.fillStyle = INK.paper;
    for (const [i, at] of [-17, -11, -5].entries()) {
      trace([[x + at - 2.6, y + 19], [x + at - 2.2, y + 9 + (i % 2)], [x + at, y + 5.5 + (i % 2)], [x + at + 2.4, y + 9.4], [x + at + 2.2, y + 19]]);
      ctx.fill();
      ctx.stroke();
    }
  }

  return {
    /** A unit or a raider of the frame, at a point of the world. */
    drawUnit(unit, { x, y }) {
      if (unit.kind === 'barbarian') drawWedge(unit, x, y);
      else if (unit.kind === 'bot') drawPlate(unit, x, y);
      else drawBlock(unit, x, y);
      drawMarks(unit, x, y);
    },

    /** A city of the frame, at the middle of its hex. */
    drawCity(city, { x, y }) {
      const mine = city.owner === 'human';
      const image = sheetOf(subjectOf(city));
      if (mine) {
        // Its ground: a sheet of paper cut to the shape of the place.
        const land = grow => [[-28, 6], [-14, 15], [2, 19], [17, 15], [29, 7], [25, -1], [1, -5], [-24, 0]].map(([dx, dy], i) => [x + dx * grow + wobble(city.id, i) * 1.6, y + 3 + dy * grow]);
        paint(land(1.09), INK.ink);
        paint(land(1), INK.calm);
        if (!image) return;
        ctx.save();
        trace([[x - 27, y - 34], [x + 27, y - 34], ...land(1).slice(0, 5).reverse()]);
        ctx.clip();
        face(image, x - 27, y - 33, 54);
        ctx.restore();
        return;
      }
      const side = 46;
      const [left, top] = [x - side / 2, y - side / 2 - 1];
      ctx.fillStyle = '#05080a';
      ctx.fillRect(left - 4, top - 4, side + 8, side + 8);
      ctx.fillStyle = INK.rivet;
      ctx.fillRect(left - 2, top - 2, side + 4, side + 4);
      ctx.fillStyle = INK.metal;
      ctx.fillRect(left, top, side, side);
      if (image) face(image, left, top, side);
    },

    /** A herd: its portrait on the land, with a cut for every animal and a rag of whose it is. s: the hex radius. */
    drawHerd(herd, { x, y }, s) {
      const image = sheetOf(herdSubject(herd));
      if (image) face(image, x - s * 0.62, y - s * 0.86, s * 1.24, herd.fear > 1 ? posesOf('herd-').indexOf('hit') : 0);
      ctx.fillStyle = INK.ink;
      for (let i = 0; i < herd.size; i += 1) {
        const at = x + (i - (herd.size - 1) / 2) * s * 0.12;
        trace([[at - 1.3, y + s * 0.62], [at + 0.4, y + s * 0.42], [at + 1.5, y + s * 0.61]]);
        ctx.fill();
      }
      if (herd.tame) paint([[x + s * 0.36, y - s * 0.6], [x + s * 0.68, y - s * 0.52], [x + s * 0.6, y - s * 0.4], [x + s * 0.68, y - s * 0.3], [x + s * 0.36, y - s * 0.36]], herd.tame === 'bot' ? INK.watching : INK.indigo);
    },

    /** A place of the island (paisaje.js), as it stands: nobody has seen to it, there is life in it, or it is over. */
    drawPlace(place, { x, y }, s) {
      const subject = placeSubject(place);
      const image = sheetOf(subject);
      const side = s * 1.36;
      paint(blockOutline(x - side / 2 - 2, y - side / 2 - 2, side + 4, side + 4, place.id), INK.ink);
      paint(blockOutline(x - side / 2, y - side / 2, side, side, place.id, 1.2), place.stage === 'lit' ? INK.chosen : place.stage === 'spent' ? INK.hurt : INK.calm);
      if (image) face(image, x - side / 2, y - side / 2, side, place.stage === 'open' ? 0 : posesOf(subject).indexOf(place.stage === 'lit' ? 'lit' : 'done'));
    },

    /** A raider camp: two tents, a pole with a rag, and a fire while somebody is there. s: the hex radius. */
    drawCamp(camp, { x, y }, s) {
      ctx.save();
      if (camp.remembered) ctx.globalAlpha = 0.55;
      const at = points => points.map(([dx, dy]) => [x + dx * s, y + dy * s]);
      paint(at([[-0.66, 0.2], [-0.3, 0.42], [0.2, 0.46], [0.66, 0.26], [0.5, 0], [0, -0.1], [-0.5, -0.02]]), INK.ink);
      ctx.strokeStyle = INK.ink;
      ctx.lineJoin = 'miter';
      ctx.lineWidth = 2;
      const tent = (dx, size, color) => {
        const cloth = at([[dx - 0.32 * size, 0.24], [dx - 0.02, -0.4 * size], [dx + 0.32 * size, 0.24]]);
        paint(cloth, color);
        trace(cloth);
        ctx.stroke();
        paint(at([[dx - 0.09 * size, 0.24], [dx, -0.08], [dx + 0.09 * size, 0.24]]), INK.ink);
      };
      tent(0.26, 0.86, INK.hurt);
      tent(-0.2, 1.15, INK.ochre);
      paint(at([[-0.24, -0.4], [-0.2, -0.72], [-0.17, -0.72], [-0.18, -0.4]]), INK.ink);
      paint(at([[-0.18, -0.72], [0.12, -0.66], [0.02, -0.58], [0.1, -0.5], [-0.18, -0.54]]), INK.minio);
      if (!camp.remembered) {
        paint(at([[0, 0.42], [0.04, 0.22], [0.1, 0.28], [0.14, 0.14], [0.22, 0.3], [0.2, 0.42]]), INK.watching);
        paint(at([[0.06, 0.42], [0.11, 0.28], [0.16, 0.42]]), INK.thinking);
      }
      ctx.restore();
    },
  };
}

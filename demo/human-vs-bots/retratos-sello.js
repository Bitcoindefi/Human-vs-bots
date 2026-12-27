/**
 * The stamp over somebody who has fallen: block letters in a crooked frame, in
 * red ink for people and in lamp red for machines. Drawn with the 2D canvas, so
 * it is the same in every view. The letters are strokes on a 4 by 6 grid.
 */

import { chance, smooth } from './gestos.js';
import { t as say } from './textos.js';

/** When a fall and its stamp have finished, in seconds. */
export const SEAL_SECONDS = 1.9;
const STAMPED_AT = 1.05;

const LETTERS = {
  F: [[3.6, 0, 0, 0, 0, 6], [0, 3, 2.8, 3]],
  A: [[0, 6, 0, 1.2, 1.2, 0, 2.4, 0, 3.6, 1.2, 3.6, 6], [0, 3.6, 3.6, 3.6]],
  L: [[0, 0, 0, 6, 3.4, 6]],
  E: [[3.6, 0, 0, 0, 0, 6, 3.6, 6], [0, 3, 2.8, 3]],
  N: [[0, 6, 0, 0, 3.6, 6, 3.6, 0]],
  S: [[3.6, 0.6, 2.8, 0, 0.6, 0, 0, 0.8, 0, 2.3, 0.7, 3, 2.9, 3, 3.6, 3.7, 3.6, 5.2, 2.9, 6, 0.6, 6, 0, 5.4]],
  C: [[3.6, 0.9, 2.8, 0, 0.8, 0, 0, 0.9, 0, 5.1, 0.8, 6, 2.8, 6, 3.6, 5.1]],
  R: [[0, 6, 0, 0, 2.8, 0, 3.6, 0.9, 3.6, 2.4, 2.8, 3.3, 0, 3.3], [1.9, 3.3, 3.6, 6]],
  P: [[0, 6, 0, 0, 2.8, 0, 3.6, 0.9, 3.6, 2.5, 2.8, 3.4, 0, 3.4]],
  H: [[0, 0, 0, 6], [3.6, 0, 3.6, 6], [0, 3, 3.6, 3]],
  T: [[0, 0, 3.6, 0], [1.8, 0, 1.8, 6]],
  Y: [[0, 0, 0, 1.4, 1.8, 3.3, 3.6, 1.4, 3.6, 0], [1.8, 3.3, 1.8, 6]],
  O: [[0.8, 0, 2.8, 0, 3.6, 0.9, 3.6, 5.1, 2.8, 6, 0.8, 6, 0, 5.1, 0, 0.9, 0.8, 0]],
};
LETTERS['\u00d3'] = [...LETTERS.O, [1.3, -0.9, 2.7, -2.1]];

/** The word of the stamp, in the language of now: 'FALLEN' for people, 'SCRAP' for machines. */
export const sealWord = machine => say(machine ? 'seal.machine' : 'seal.people');

/** Whether the stamp can write a word. */
export const canStamp = word => [...word].every(letter => LETTERS[letter]);

// A longer word is set smaller, so the frame never leaves the picture.
const WIDEST = 40;

/**
 * Stamps a side x side canvas. machine: whose words and ink; low: over the feet,
 * where what fell is still in the picture; age: seconds since the fall began.
 */
export function drawSeal(ctx, side, { machine = false, low = false }, age) {
  const t = (age - STAMPED_AT) / 0.12;
  if (t <= 0) return;
  const word = sealWord(machine);
  const step = 5.1;
  const wide = word.length * step - (step - 3.6);
  const unit = (side / 50) * Math.min(1, WIDEST / (wide + 5.2));
  const press = 1 + (1 - smooth(t)) * 0.7;
  ctx.save();
  ctx.translate(side * 0.5, side * (low ? 0.83 : 0.44));
  ctx.rotate(machine ? 0 : -0.2);
  ctx.scale(unit * press, unit * press);
  ctx.globalAlpha = smooth(t);
  ctx.strokeStyle = machine ? '#FF5A36' : '#A9341F';
  ctx.fillStyle = machine ? '#15191C' : '#EBE2CD';
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';

  // The frame: no corner quite where it should be.
  const off = i => (machine ? 0 : (chance(i, 21) - 0.5) * 0.9);
  const [x, y] = [wide / 2 + 2.6, 5.6];
  ctx.beginPath();
  [[-x, -y], [x, -y], [x, y], [-x, y]].forEach(([px, py], i) => ctx.lineTo(px + off(i), py + off(i + 7)));
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.lineWidth = 1.55;
  ctx.translate(-wide / 2, -3);
  [...word].forEach((letter, n) => {
    for (const line of LETTERS[letter]) {
      ctx.beginPath();
      for (let i = 0; i < line.length; i += 2) ctx.lineTo(n * step + line[i], line[i + 1]);
      ctx.stroke();
    }
    // Bridges of a stencil for the machine; nicks of worn wood for people.
    ctx.save();
    ctx.globalAlpha = 1;
    if (machine) ctx.fillRect(n * step + 1.5, -1, 0.55, 8);
    else ctx.fillRect(n * step + chance(n, 4) * 3, chance(n, 8) * 5, 0.5, 0.9);
    ctx.restore();
  });
  ctx.restore();
}

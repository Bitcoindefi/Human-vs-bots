// The inks the board is printed with (tinta3d.js): the ones of the interface and
// a few more for land and sea. Every colour the light makes on the 3D scene goes
// to the nearest of them, so the board is a print in flat inks and not a photo of
// some models. Pure: no DOM, no Three.js.

export const INKS = Object.freeze([
  '#1D1A15', '#2B2A2C', // the line, and the deepest shade
  '#1F3A2C', '#2A5A40', '#3F7A44', '#6E9E46', '#97B95A', '#5FA07A', '#2F6B62', // woods and grass, plain and inside a blue border
  '#C99B2E', '#D9B45C', '#E8C766', '#F1DDA0', '#EBE2CD', '#F6F0E0', // sand, straw, paper, snow
  '#B9793A', '#D98A4E', '#E3A063', '#8A4B28', '#5A3A24', // rock and earth, and sand inside a red border
  '#1C3558', '#254A80', '#2B5E94', '#4D8DB4', '#86B9C4', '#CBD9DC', '#BFCDD0', // sea, foam and the paper of the unknown
  '#7E2618', '#B53A22', '#F05A36', // machines and raiders
  '#3A7BD0', '#7FB2EA', // people: no sea and no sky is this blue
  '#465158', '#6F7A7C', '#98A2A0', '#C3CBC8', '#7D8468', '#A89E88', '#54457E', // stone, what was seen and is not in sight, and ore
]);

/** The table has this many steps for each of red, green and blue. */
export const STEPS = 32;

const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// OKLab: distances in it are distances for the eye.
function lab([red, green, blue]) {
  const [r, g, b] = [red, green, blue].map(v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const POTS = INKS.map(hex => ({ hex, rgb: channels(hex), lab: lab(channels(hex)) }));
// Hue counts for more than light: a dark leaf is still a leaf.
const HUE = 2.2;

/** The ink a colour is printed with: [r, g, b] in, one of POTS out. */
export function inkFor(rgb) {
  const [l, a, b] = lab(rgb);
  let best = null;
  let least = Infinity;
  for (const pot of POTS) {
    const far = (pot.lab[0] - l) ** 2 + HUE * ((pot.lab[1] - a) ** 2 + (pot.lab[2] - b) ** 2);
    if (far < least) [best, least] = [pot, far];
  }
  return best;
}

/** Every colour to its ink, as a picture of STEPS * STEPS by STEPS: blue picks the square, red and green the point in it. */
export function inkTable() {
  const data = new Uint8Array(STEPS ** 3 * 4);
  const top = 255 / (STEPS - 1);
  for (let g = 0, at = 0; g < STEPS; g++) {
    for (let b = 0; b < STEPS; b++) {
      for (let r = 0; r < STEPS; r++, at += 4) data.set([...inkFor([r * top, g * top, b * top]).rgb, 255], at);
    }
  }
  return data;
}

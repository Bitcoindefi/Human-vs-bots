/**
 * The skin: carved wood and ink for people, stamped metal for machines. Draws
 * the frame of a node once per size and state, and keeps it.
 *
 * People's pieces come from two cuts with a different tremble, one outside
 * and one inside: the black is what is left between them, and the colour sits
 * a little off, like a plate badly laid. The machine's are square, punched and
 * scanned. Each piece draws from its own seed: it always comes out the same,
 * and no two come out alike.
 *
 * What does not need a page is pure and tested in node: drawing(), marks(),
 * poster().
 */
import { gouge } from './iconos.js';

export const INKS = Object.freeze({
  ink: '#1D1A15',
  paper: '#EBE2CD',
  pencil: '#4C5557',
  indigo: '#2B4C7E',
  ochre: '#C99A2E',
  red: '#A9341F',
  bottle: '#2F6B4F',
  // Grounds: how the one inside is doing.
  calm: '#CBD9DC',
  chosen: '#E8C766',
  hurt: '#D9CDB1',
  danger: '#DDA08C',
  work: '#D3DCC2',
  // The machine.
  metal: '#15191C',
  glow: '#C9D3D8',
  rivet: '#99A6AD',
  watching: '#FF5A36',
  thinking: '#FFC23D',
  off: '#93A0A7',
});

export const BUTTON_STATES = Object.freeze(['rest', 'over', 'pressed', 'focus', 'chosen', 'off', 'working', 'holding']);
export const BUTTON_TONES = Object.freeze({
  plain: ['paper', 'ink'],
  main: ['indigo', 'paper'],
  gold: ['ochre', 'ink'],
  harm: ['red', 'paper'],
  // Somebody's face: chosen, it stands on ochre. On ink it looked switched off.
  face: ['paper', 'ink'],
});

const ink = name => INKS[name] || name;
const f1 = n => n.toFixed(1);
const path = points => `M${points.map(([x, y]) => `${f1(x)},${f1(y)}`).join('L')}Z`;

export function seedOf(text) {
  let h = 7;
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 9973;
}

// A tremble that repeats: the same seed, the same hand.
function hand(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A rectangle cut by hand: corners that miss a little, sides that break.
function cutBox(x0, y0, x1, y1, r, { shake = 1.4, step = 46, corner = 3 } = {}) {
  const side = ([ax, ay], [bx, by], nx, ny) => {
    const long = Math.hypot(bx - ax, by - ay);
    const breaks = Math.max(1, Math.round(long / (step * (0.75 + r() * 0.5))));
    const out = [];
    for (let i = 1; i < breaks; i += 1) {
      const t = (i + (r() - 0.5) * 0.6) / breaks;
      const d = (r() - 0.5) * 2 * shake;
      out.push([ax + (bx - ax) * t + nx * d, ay + (by - ay) * t + ny * d]);
    }
    return out;
  };
  const near = () => r() * corner;
  const slip = () => (r() - 0.3) * corner * 0.6;
  const a = [x0 + slip(), y0 + near() * 0.6];
  const b = [x1 - near(), y0 + slip()];
  const c = [x1 - slip(), y1 - near() * 0.7];
  const d = [x0 + near(), y1 - slip()];
  return [a, ...side(a, b, 0, -1), b, ...side(b, c, 1, 0), c, ...side(c, d, 0, 1), d, ...side(d, a, -1, 0)];
}

// Hatching: gouge strokes that climb to the right at 25 degrees, as in the portraits.
const SLOPE = (-25 * Math.PI) / 180;
const COS = Math.cos(SLOPE);
const SIN = Math.sin(SLOPE);

function hatchBelow(x0, x1, y1, r, { every = 6, long = [14, 40], width = 2.2, miss = 0.12 } = {}) {
  let d = '';
  for (let x = x0 - 10; x < x1; x += every * (0.8 + r() * 0.4)) {
    if (r() < miss) continue;
    const l = long[0] + (long[1] - long[0]) * r() ** 1.4 * (0.35 + (0.65 * (x - x0)) / (x1 - x0));
    d += gouge(x, y1 + 2, x + COS * l, y1 + 2 + SIN * l, width * (0.7 + r() * 0.6));
  }
  return d;
}

function hatchRight(y0, x1, y1, r, { every = 8, long = [8, 34], width = 2.4, miss = 0.12 } = {}) {
  let d = '';
  for (let y = y0 + 6; y < y1 + 20; y += every * (0.8 + r() * 0.4)) {
    if (r() < miss) continue;
    const l = long[0] + (long[1] - long[0]) * r() * (0.4 + (0.6 * (y - y0)) / (y1 - y0));
    d += gouge(x1 + 2, y - 4, x1 - COS * l, y - 4 - SIN * l, width * (0.7 + r() * 0.6));
  }
  return d;
}

// '@' stands for an id that changes every time the drawing goes on the page:
// two copies with one id would lose their clip when the first is hidden.
function sheet(w, h, inside, defs = '', out = 14) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w + out * 2}" height="${h + out * 2}" viewBox="${-out} ${-out} ${w + out * 2} ${h + out * 2}" style="left:${-out}px;top:${-out}px">`
    + `${defs ? `<defs>${defs}</defs>` : ''}${inside}</svg>`;
}
const clip = (name, d) => `<clipPath id="@${name}"><path d="${d}"/></clipPath>`;
const scan = (name, step, color, thick = 1, opacity = 1) => `<pattern id="@${name}" width="4" height="${step}" patternUnits="userSpaceOnUse"><rect width="4" height="${thick}" fill="${color}" opacity="${opacity}"/></pattern>`;
const fill = (d, color, more = '') => `<path d="${d}" fill="${color}"${more}/>`;

// A bleeding side runs off the screen, so its cut is never seen.
function box(w, h, bleed = '') {
  const off = side => (bleed.includes(side) ? 30 : 0);
  return [-off('left'), -off('top'), w + off('right'), h + off('bottom')];
}

function drawCard(w, h, { tone = 'calm', seed = 'card', bleed = '', hatch = [16, 74], side = [8, 34], line = 3.2 }) {
  const r = hand(seedOf(seed) + 3);
  const [x0, y0, x1, y1] = box(w, h, bleed);
  const outer = cutBox(x0, y0, x1, y1, r, { shake: 1.7 });
  const inner = path(cutBox(x0 + line, y0 + line, x1 - line, y1 - line, r, { shake: 1.3, step: 38, corner: 5 }));
  // Hatching calls: only on a sheet that wants something. On all of them it was wallpaper.
  const strokes = hatch && tone !== 'calm'
    ? hatchBelow(x0, x1, y1 - line, r, { every: 7, long: hatch, width: 2.6 }) + hatchRight(y0 + h * 0.35, x1 - line, y1, r, { long: side })
    : '';
  const all = `x="${x0 - 9}" y="${y0 - 9}" width="${x1 - x0 + 18}" height="${y1 - y0 + 18}"`;
  return sheet(w, h, fill(path(outer), ink('ink'))
    + `<g clip-path="url(#@a)"><rect ${all} fill="${ink('paper')}"/>${fill(inner, ink(tone), ' transform="translate(1.6 -1.2)"')}${strokes ? fill(strokes, ink('ink')) : ''}</g>`, clip('a', inner), 40);
}

function drawBlock(w, h, { seed = 'block', tone = 'ink' }) {
  return sheet(w, h, fill(path(cutBox(-30, -30, w, h + 1, hand(seedOf(seed)), { shake: 1.6 })), ink(tone)), '', 40);
}

function drawBand(w, h, { tone = 'indigo', seed = 'band' }) {
  const r = hand(seedOf(seed));
  return sheet(w, h, fill(path(cutBox(3, 0, w - 3, h, r, { shake: 2 })), ink(tone)) + fill(hatchBelow(3, w - 3, h, r, { long: [8, 40], width: 2.4 }), ink('ink')), '', 4);
}

// A field to fill in: paper, one plain cut, no edge to sink.
function drawSlot(w, h, { seed = 'slot', state = 'rest', focus = false }) {
  const r = hand(seedOf(seed) + 5);
  if (state === 'off') return sheet(w, h, `<path d="${path(cutBox(1, 1, w - 1, h - 1, r, { shake: 1 }))}" fill="none" stroke="${ink('pencil')}" stroke-width="1.6" stroke-dasharray="9 5 3 5"/>`);
  const inner = path(cutBox(2.4, 2.4, w - 2.4, h - 2.4, r, { shake: 1, corner: 4 }));
  return sheet(w, h, fill(path(cutBox(0, 0, w, h, r, { shake: 1.2 })), ink('ink')) + fill(inner, ink('paper')) + (focus ? ring(w, h, r) : ''), '', 18);
}

// Keyboard focus: a double line, ochre inside ink, and four register marks.
function ring(w, h, r) {
  const cross = (x, y) => `M${x - 6},${y}H${x + 6}M${x},${y - 6}V${y + 6}`;
  const line = path(cutBox(-4, -4, w + 4, h + 4, r, { shake: 0.8 }));
  return `<path d="${line}" fill="none" stroke="${ink('ink')}" stroke-width="6"/><path d="${line}" fill="none" stroke="${ink('ochre')}" stroke-width="2.8"/>`
    + `<path d="${cross(-11, -11) + cross(w + 11, -11) + cross(-11, h + 11) + cross(w + 11, h + 11)}" stroke="${ink('ink')}" stroke-width="1.8"/>`;
}

// A people's button: a carved face over a scored edge, and the edge sinks.
function drawButton(w, h, { tone = 'plain', state = 'rest', seed = 'button', focus = false, progress = 0, smooth = false }) {
  const r = hand(seedOf(seed) + 11);
  const big = h > 60;
  const cut = big || tone !== 'plain' ? 0 : hand(seedOf(seed) + 5)();
  const line = big ? 3.4 : 2.4;
  const edge = big ? 9 : 6;
  let [face, letter] = BUTTON_TONES[tone] || BUTTON_TONES.plain;
  const sink = state === 'pressed' ? edge : state === 'chosen' ? edge - 2 : 0;
  const lit = state === 'over' || state === 'pressed' || state === 'chosen';
  if (state === 'off') {
    const vars = { letter: ink('pencil'), light: ink('pencil'), sink: '0px', edge: `${edge}px` };
    const line2 = path(cutBox(1, 3, w - 1, h - edge + 1, r, { shake: 1 }));
    return { vars, svg: sheet(w, h, `<path d="${line2}" fill="${ink('hurt')}" stroke="${ink('pencil')}" stroke-width="1.6" stroke-dasharray="9 5 3 5"/>${focus ? ring(w, h, r) : ''}`, '', 18) };
  }
  // The second ink comes in under the pointer; ochre, which has it already, gives it back.
  if (state === 'over') [face, letter] = tone === 'gold' ? ['paper', 'ink'] : ['ochre', 'ink'];
  if (state === 'pressed' || state === 'chosen') [face, letter] = tone === 'face' ? ['ochre', 'ink'] : ['ink', 'paper'];
  if (state === 'working') [face, letter] = ['paper', 'ink'];
  const H = h - edge;
  const outer = path(cutBox(0, sink, w, H + sink, r, { shake: 1.2, step: 40 }));
  const inner = path(cutBox(line, line + sink, w - line, H - line + sink, r, { shake: 1, step: 34, corner: 4 }));
  let defs = clip('a', inner);
  let svg = '';
  if (edge > sink) {
    const under = path(cutBox(1, H - 8, w - 1, h, r, { shake: 1, corner: 4 }));
    let scores = '';
    // Scored for what matters or for what is under the pointer: on every button it was wallpaper.
    const scored = state === 'over' || (tone !== 'plain' && tone !== 'face');
    // Nobody cuts every block the same: all along the edge, at one end, or hardly.
    const [from, to] = cut < 0.34 ? [0, 1] : cut < 0.67 ? [0.5 + cut * 0.3, 1] : [0, cut * 0.3];
    for (let x = 6 + r() * 4 + w * from; scored && x < w * to - 6; x += 7 + r() * 5) scores += gouge(x, h - 1, x + 7 + r() * 3, H - 1, 2.3);
    defs += clip('b', under);
    svg += fill(under, ink('ink')) + fill(scores, ink(state === 'over' ? 'ochre' : 'calm'), ' clip-path="url(#@b)"');
  }
  svg += `${fill(outer, ink('ink'))}<g clip-path="url(#@a)"><rect x="-9" y="-9" width="${w + 18}" height="${h + 18}" fill="${ink('paper')}"/>${fill(inner, ink(face), ' transform="translate(1.3 -1)"')}`;
  const strokes = options => hatchBelow(line, w - line, H - line + sink, r, options);
  if (state === 'pressed') svg += fill(strokes({ long: [8, big ? 60 : 30], width: 2.6 }), ink({ main: 'indigo', harm: 'red' }[tone] || 'ochre'));
  else if (state !== 'chosen' && !smooth && tone !== 'plain') svg += fill(strokes({ every: 5.5, long: h > 70 ? [10, 46] : [4, 17], width: 2 }), ink('ink'));
  if (state === 'working' || state === 'holding') {
    // The roller inks from left to right, as far as the work has really gone.
    const x = w * Math.max(0, Math.min(1, progress));
    const sweep = [[-9, -9], [x + 4, -9]];
    for (let y = 0; y <= h; y += 7) sweep.push([x + (r() - 0.5) * 15, y]);
    sweep.push([x, h + 9], [-9, h + 9]);
    svg += fill(path(sweep), ink(state === 'holding' ? 'ink' : 'ochre'));
  }
  svg += `</g>${focus ? ring(w, h, r) : ''}`;
  return { svg: sheet(w, h, svg, defs, 18), vars: { letter: ink(letter), light: lit && state !== 'over' ? ink('ochre') : ink(letter), sink: `${sink}px`, edge: `${edge}px` } };
}

// A machine's piece: square plate with the notches of the die, scanned across.
function drawPlate(w, h, { bleed = '', notch = 0.22, off = false }) {
  const [x0, y0, x1, y1] = box(w, h, bleed);
  const n = 7;
  const a = w * notch;
  const b = w * 0.7;
  const d = path([[x0, y0], [a, y0], [a, y0 + n], [a + 26, y0 + n], [a + 26, y0], [x1, y0], [x1, y1], [b, y1], [b, y1 - n], [b - 34, y1 - n], [b - 34, y1], [x0, y1]]);
  return sheet(w, h, `${fill(d, ink('metal'))}${fill(d, 'url(#@p)')}<g clip-path="url(#@a)"><path d="${d}" fill="none" stroke="#05080a" stroke-width="10"/><path d="${d}" fill="none" stroke="${ink(off ? 'off' : 'rivet')}" stroke-width="4"/></g>`,
    clip('a', d) + scan('p', 3, '#26303a', 1, 0.75), 40);
}

const SWITCH_LIGHT = { rest: 'glow', over: 'thinking', pressed: '#fff2cf', chosen: 'metal', off: 'off', working: 'thinking', holding: 'watching' };
const SWITCH_FACE = { chosen: 'thinking', pressed: '#5a2a14', over: '#3a3a26' };

// A machine's button: the letters are punched through and the light behind them tells the state.
function drawSwitch(w, h, { state = 'rest', focus = false, progress = 0 }) {
  const light = ink(SWITCH_LIGHT[state] || 'glow');
  const n = 9;
  const d = path([[0, 0], [w, 0], [w, h - n], [w - n, h - n], [w - n, h], [n, h], [n, h - n], [0, h - n]]);
  let svg = fill(d, ink(SWITCH_FACE[state] || '#2a3238')) + fill(d, 'url(#@p)');
  if (state === 'working' || state === 'holding') {
    const cells = 12;
    const on = Math.round(cells * progress);
    for (let i = 0; i < cells; i += 1) svg += `<rect x="${f1(12 + (i * (w - 24)) / cells)}" y="${h - 8}" width="${f1((w - 24) / cells - 3)}" height="5" fill="${i < on ? light : '#0b0e10'}"/>`;
  }
  svg += `<g clip-path="url(#@a)"><path d="${d}" fill="none" stroke="${state === 'off' ? '#5b666c' : state === 'over' ? ink('thinking') : ink('rivet')}" stroke-width="4"${state === 'off' ? ' stroke-dasharray="6 5"' : ''}/></g>`;
  if (focus) svg += `<path d="M-6,-6H${w + 6}V${h + 6}H-6Z" fill="none" stroke="#05080a" stroke-width="6"/><path d="M-6,-6H${w + 6}V${h + 6}H-6Z" fill="none" stroke="${ink('thinking')}" stroke-width="3"/>`;
  return { svg: sheet(w, h, svg, clip('a', d) + scan('p', 3, '#10151a', 1, 0.55), 12), vars: { letter: light, light, sink: state === 'pressed' ? '2px' : '0px' } };
}

// The button that ends the turn: a sun that fills up with the day. A long ray for each
// one that is done; pale while somebody waits (ready: false), whole when nobody does.
function drawSun(w, h, { total = 7, done = total, ready = true, radius = 92, state = 'rest', focus = false }) {
  const r = hand(41);
  const cx = w / 2;
  // Under the pointer its line gets thicker: in any paler ink it would fade into the sky.
  const grown = state === 'over' ? 4 : 0;
  const [face, letter] = { over: [ready ? 'thinking' : 'paper', 'ink'], pressed: ['ink', 'paper'], off: ['calm', 'pencil'] }[state] || [ready ? 'ochre' : 'paper', 'ink'];
  const arc = (rad, shake) => {
    const p = [];
    for (let i = 0; i <= 13; i += 1) {
      const t = Math.PI * (1 - i / 13);
      p.push([cx + Math.cos(t) * (rad + (r() - 0.5) * shake), h - Math.sin(t) * (rad + (r() - 0.5) * shake)]);
    }
    return [[p[0][0], h + 30], ...p, [p.at(-1)[0], h + 30]];
  };
  const ray = (t, from, to, w0, w1) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    const q = (rad, o) => [cx + c * rad - s * o, h - s * rad - c * o];
    return path([q(from, -w0 / 2), q(to - r() * 3, -w1 / 2), q(to + r() * 3, w1 / 2), q(from, w0 / 2)]);
  };
  let svg = '';
  for (let i = 0; i < total; i += 1) {
    const t = Math.PI * (1 - (i + 0.5) / total);
    if (i < done) svg += fill(ray(t, radius + 7, radius + 37, 11, 23), ink('ink')) + fill(ray(t, radius + 11, radius + 33, 6, 15), ink('ochre'));
    else svg += fill(ray(t, radius + 8, radius + 17, 7, 9), ink('ink'));
  }
  const inner = path(arc(radius - 4, 3));
  svg += fill(path(arc(radius + grown, 3.4)), ink('ink')) + fill(inner, ink('paper'))
    + `<g clip-path="url(#@a)">${fill(inner, ink(face), ' transform="translate(1.6 -1.4)"')}${fill(hatchBelow(cx - radius, cx + radius, h, r, { long: [12, 44], width: 2.6 }), ink(state === 'pressed' ? 'ochre' : 'ink'))}</g>`;
  if (focus) {
    const line = path(arc(radius + 3, 0).slice(1, -1).concat([[cx - radius - 3, h - 4]]));
    svg += `<path d="${line}" fill="none" stroke="${ink('ink')}" stroke-width="7"/><path d="${line}" fill="none" stroke="${ink('thinking')}" stroke-width="3"/>`;
  }
  return { svg: sheet(w, h, svg, clip('a', inner), 44), vars: { letter: ink(letter), light: ink(letter), sink: state === 'pressed' ? '3px' : '0px' } };
}

// A patch of red with the edges of a stamp, for the VS of the poster.
function drawStamp(w, h, { tone = 'red', seed = 'stamp' }) {
  const s = seedOf(seed);
  const r = hand(s + 3);
  return sheet(w, h, fill(path(cutBox(0, 0, w, h, hand(s), { shake: 3, corner: 9 })), ink('ink'))
    + fill(path(cutBox(4, 4, w - 4, h - 4, hand(s + 1), { shake: 2, corner: 8 })), ink(tone))
    + fill(hatchBelow(4, w - 4, h - 5, r, { long: [8, 30], width: 2.4 }), ink('ink')));
}

const KINDS = {
  card: drawCard,
  strip: (w, h, o) => drawCard(w, h, { bleed: 'left top', hatch: [8, 26], ...o }),
  block: drawBlock,
  band: drawBand,
  slot: drawSlot,
  button: drawButton,
  plate: drawPlate,
  switch: drawSwitch,
  sun: drawSun,
  stamp: drawStamp,
};

/** The drawing of a piece: { svg, vars }. Pure: the same values, the same drawing. */
export function drawing(kind, w, h, options = {}) {
  const out = KINDS[kind](w, h, options);
  return typeof out === 'string' ? { svg: out, vars: null } : out;
}

/**
 * Life, steps, work, endurance: counted cuts, not a bar. `now` of `total` are
 * inked in `tone`; the rest are only outlined.
 */
export function marks(now, total, { tone = 'ink', outline = 'ink', step = 13, height = 20 } = {}) {
  const r = hand(total * 7 + 1);
  let out = '';
  for (let i = 0; i < total; i += 1) {
    const x = i * step + 4;
    const d = gouge(x - 1 + r() * 1.5, height - 1 - r() * 2, x + 4.5 + r() * 1.5, 1 + r() * 2, 5.4);
    out += i < now ? `<path d="${d}" fill="${ink(tone)}" stroke="${ink(outline)}"/>` : `<path d="${d}" fill="none" stroke="${ink(outline)}" opacity=".7"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total * step + 6}" height="${height}" aria-hidden="true" focusable="false">${out}</svg>`;
}

/** The machine's count: square cells that light one by one. */
export function cells(now, total, { size = 15, gap = 5 } = {}) {
  let out = '';
  for (let i = 0; i < total; i += 1) out += `<rect x="${i * (size + gap) + 0.5}" y=".5" width="${size}" height="${size}" fill="${i < now ? ink('thinking') : '#0a0d0f'}" stroke="#4a545a"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total * (size + gap)}" height="${size + 1}" aria-hidden="true" focusable="false">${out}</svg>`;
}

/**
 * The ground of the cover, a poster split by a seam: wood on the left, metal
 * on the right. Returns { svg, metal }: metal is the outline of the plate, in
 * px, which also cuts the rival's face. `u` is the scale of the composition
 * and `tall` the arrangement of an upright phone.
 */
export function poster(w, h, { u = 1, tall = false, floor = 0 } = {}) {
  const r = hand(23);
  const mid = x => (tall ? x * u : w / 2 + (x - 683) * u);
  let svg = '';
  // The sky: long gouge strokes, closer together near the ground.
  const ground = tall ? h - floor : h - 152 * u;
  const step = (tall ? 15 : 17) * u;
  const right = tall ? w : mid(920);
  for (let y = -40 * u; y < ground + (tall ? 90 : 420) * u; y += step) {
    let x = -60 * u + r() * 80 * u;
    while (x < right) {
      const l = ((tall ? 40 : 70) + r() * (tall ? 90 : 210)) * u;
      const yy = y - x * 0.466 + (tall ? 60 : 120) * u;
      const dense = Math.min(1, Math.max(0.12, (yy + 60 * u) / ground));
      if (r() < dense * 0.72) svg += fill(gouge(x, yy, x + l * 0.906, yy - l * 0.4226, (tall ? 3 : 4.4) * u * (0.5 + dense * 0.9)), ink('ochre'));
      x += l + (20 + r() * 90) * u;
    }
  }
  if (!tall) {
    // The hill, with room for whatever has to be kept.
    const top = [[-20, 706], [60, 690], [128, 700], [190, 684], [262, 694], [340, 676], [430, 690], [560, 664], [700, 684], [900, 660]].map(([x, y]) => [mid(x), h - (820 - y) * u]);
    top[0][0] = -20;
    const hill = lift => path([...top.map(([x, y]) => [x, y - lift]), [mid(900), h + 20], [-20, h + 20]]);
    svg += fill(hill(7 * u), ink('ink')) + fill(hill(0), ink('bottle'));
    let grass = '';
    for (let i = 0; i < 150; i += 1) {
      const x = -10 + r() * mid(420);
      const y = h - (84 - r() * 86) * u;
      grass += gouge(x, y, x + (16 + r() * 30) * u, y - (8 + r() * 12) * u, 3 * u);
    }
    svg += fill(grass, ink('ink'));
  }
  // The seam runs down with the slope of the hatching.
  const from = tall ? [96 * u, 172 * u] : [mid(866), -10];
  const to = tall ? [238 * u, h - floor + 20] : [mid(748), h + 10];
  const seam = [];
  const breaks = tall ? 13 : 21;
  for (let i = 0; i <= breaks; i += 1) {
    const t = i / breaks;
    seam.push([from[0] + (to[0] - from[0]) * t + (i % 2 ? 1 : -1) * (tall ? 4 : 7) * u * (0.4 + r()), from[1] + (to[1] - from[1]) * t]);
  }
  const metal = tall
    ? [[88 * u, 122 * u], [200 * u, 126 * u], [290 * u, 119 * u], [w + 30, 124 * u], [w + 30, to[1]], ...seam.slice().reverse()]
    : [...seam, [w + 30, h + 10], [w + 30, -10]];
  const lip = (tall ? 6 : 10) * u;
  svg += fill(path(metal.map(([x, y]) => [x - lip, y])), ink('ink')) + fill(path(metal), ink('metal')) + fill(path(metal), 'url(#@p)');
  // Splinters over the cut.
  let splinters = '';
  for (let i = 0; i < (tall ? 16 : 34); i += 1) {
    const t = r();
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    splinters += gouge(x - 4 * u, y, x - ((tall ? 14 : 30) + r() * (tall ? 18 : 46)) * u, y + (8 + r() * (tall ? 10 : 26)) * u, (tall ? 3 : 5) * u);
  }
  svg += fill(splinters, ink('ink'));
  return { svg: `<defs>${scan('p', Math.max(3, 4 * u), '#26303a', Math.max(1, 1.3 * u), 0.7)}</defs>${svg}`, metal };
}

// ---- On the page ------------------------------------------------------------

const drawn = new Map(); // key -> { svg, vars }
const DRAWN_MAX = 400;
const pieces = new WeakMap(); // node -> what is on it
let ids = 0;

function draw(key, kind, w, h, options) {
  let out = drawn.get(key);
  if (!out) {
    out = drawing(kind, w, h, options);
    if (drawn.size >= DRAWN_MAX) drawn.delete(drawn.keys().next().value);
    drawn.set(key, out);
  }
  return out;
}

const fresh = svg => {
  ids += 1;
  return svg.replaceAll('@', `k${ids}`);
};

const isOff = node => node.disabled === true || node.getAttribute('aria-disabled') === 'true';

function stateOf(node, piece) {
  const { kind, state } = piece.options;
  if (state) return state;
  if (kind === 'slot') return node.querySelector('select,input,textarea')?.disabled ? 'off' : 'rest';
  if (isOff(node)) return 'off';
  if (piece.hold != null) return 'holding';
  if (node.dataset.state) return node.dataset.state;
  if (piece.down) return 'pressed';
  if (node.getAttribute('aria-pressed') === 'true') return 'chosen';
  return piece.over ? 'over' : 'rest';
}

const LIVELY = new Set(['button', 'switch', 'sun', 'slot']);

function paint(node, piece) {
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  if (!w || !h) return;
  piece.w = w;
  piece.h = h;
  const { kind } = piece.options;
  const options = { ...piece.options, tone: node.dataset.tone || piece.options.tone };
  if (LIVELY.has(kind)) {
    options.state = stateOf(node, piece);
    options.focus = !!piece.focus;
    options.progress = piece.hold ?? Number(node.dataset.progress || 0);
  }
  for (const name of Object.keys(options)) if (options[name] === undefined) delete options[name];
  const key = `${w}x${h}${JSON.stringify(options)}`;
  if (key === piece.key && piece.layer.parentNode === node) return;
  const { svg, vars } = draw(key, kind, w, h, options);
  if (key !== piece.key) {
    piece.key = key;
    piece.layer.innerHTML = fresh(svg);
    if (vars) for (const [name, value] of Object.entries(vars)) node.style.setProperty(`--${name}`, value);
    if (LIVELY.has(kind)) node.dataset.look = options.state;
  }
  if (piece.layer.parentNode !== node) node.prepend(piece.layer);
}

// A drawing follows the size of its node, and a button its attributes, so
// nobody has to say that a label or a state changed.
const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(list => {
  for (const { target } of list) {
    const piece = pieces.get(target);
    if (piece) paint(target, piece);
  }
});
const changes = typeof MutationObserver === 'undefined' ? null : new MutationObserver(list => {
  for (const node of new Set(list.map(change => (pieces.has(change.target) ? change.target : change.target.closest?.('[data-skinned]'))))) {
    const piece = node && pieces.get(node);
    if (piece) paint(node, piece);
  }
});
const WATCHED = ['disabled', 'aria-disabled', 'aria-pressed', 'data-state', 'data-progress', 'data-tone'];

/**
 * Puts the skin on a node, or changes it.
 * kind: 'card' | 'button' | 'strip' | 'plate' | 'switch' | 'sun' | 'slot' |
 *       'band' | 'block' | 'stamp'
 * tone: a ground colour, or the tone of a button; state: a button state (left
 * out, the node tells: disabled, aria-pressed, data-state, the pointer and the
 * keyboard); seed: any string.
 * More: bleed (the sides that run off the screen), hatch ([shortest, longest]
 * or null), smooth, and left, total and radius of the sun.
 */
export function dress(node, options = {}) {
  if (!node) return;
  let piece = pieces.get(node);
  if (!piece) {
    const layer = document.createElement('span');
    layer.className = 'talla';
    layer.setAttribute('aria-hidden', 'true');
    piece = { layer, key: '', options: { kind: 'card' }, tail: null, over: false, down: false, focus: false, hold: null };
    pieces.set(node, piece);
    node.dataset.skinned = options.kind || 'card';
    sizes?.observe(node);
    changes?.observe(node, { attributes: true, attributeFilter: WATCHED, childList: true, subtree: options.kind === 'slot' });
  }
  piece.options = { ...piece.options, ...options };
  paint(node, piece);
}

/** Dresses every node that names its skin in the page: data-skin, data-tone, data-seed, data-bleed, data-hatch, data-smooth, data-notch. */
export function dressAll(root = document) {
  for (const node of root.querySelectorAll('[data-skin]')) {
    const { skin, seed, bleed, hatch, smooth, notch } = node.dataset;
    dress(node, {
      kind: skin,
      seed: seed || node.id || node.textContent.trim() || skin,
      ...(bleed ? { bleed } : {}),
      ...(hatch ? { hatch: hatch === 'none' ? null : hatch.split(',').map(Number) } : {}),
      ...(smooth != null ? { smooth: true } : {}),
      ...(notch ? { notch: Number(notch) } : {}),
    });
  }
}

/** The size of a dressed node as last drawn, without asking the page again. */
export function sizeOf(node) {
  const piece = pieces.get(node);
  return piece?.w ? { w: piece.w, h: piece.h } : { w: node.offsetWidth, h: node.offsetHeight };
}

/**
 * Moves the point that ties a card to its unit. side: 'top' | 'right' |
 * 'bottom' | 'left', or null for none; at: 0 to 1 along that side; long: how
 * far it reaches, lean: how far its tip drifts along the side, in px.
 */
export function point(node, { side = null, at = 0.5, long = 40, lean = 0 } = {}) {
  const piece = pieces.get(node);
  if (!piece) return;
  let tail = piece.tail;
  if (!side || long < 10) {
    if (tail) tail.node.style.visibility = 'hidden';
    return;
  }
  if (!tail) {
    tail = { node: document.createElement('span'), key: '', at: '' };
    tail.node.className = 'punta';
    tail.node.setAttribute('aria-hidden', 'true');
    piece.tail = tail;
  }
  if (tail.node.parentNode !== node) node.append(tail.node);
  const machine = piece.options.kind === 'plate';
  const tone = machine ? 'metal' : node.dataset.tone || piece.options.tone || 'calm';
  const reach = Math.round(long / 4) * 4;
  const drift = Math.round(lean / 4) * 4;
  const key = `${side}/${reach}/${drift}/${tone}`;
  if (key !== tail.key) {
    tail.key = key;
    const turn = { right: (u, v) => [u, v], left: (u, v) => [-u, v], bottom: (u, v) => [v, u], top: (u, v) => [v, -u] }[side];
    const half = machine ? 11 : 15;
    const tilt = (reach - 9) / reach;
    const outer = [[-2, -half], [reach, drift], [-2, half]].map(p => turn(...p));
    const inner = [[-9, -half + 3.4], [-1, -half + 3.6], [reach * tilt, drift * tilt], [-1, half - 3.6], [-9, half - 3.4]].map(p => turn(...p));
    const size = reach + Math.abs(drift) + 40;
    tail.node.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 2}" height="${size * 2}" viewBox="${-size} ${-size} ${size * 2} ${size * 2}" style="left:${-size}px;top:${-size}px">`
      + fill(path(outer), ink(machine ? 'rivet' : 'ink')) + fill(path(inner), ink(tone)) + '</svg>';
  }
  const flat = side === 'top' || side === 'bottom';
  const x = flat ? piece.w * at : side === 'right' ? piece.w : 0;
  const y = flat ? (side === 'bottom' ? piece.h : 0) : piece.h * at;
  const move = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  if (move !== tail.at) {
    tail.at = move;
    tail.node.style.transform = move;
  }
  tail.node.style.visibility = '';
}

const HOLD_MS = 600;

/**
 * Pointer and keyboard states for every dressed button, once per page.
 * A button with data-hold only acts at once when it is held down: it fills
 * with ink and then fires 'held'. A plain click still reaches it.
 */
export function watchSkin(root = document) {
  const lively = event => {
    const node = event.target instanceof Element ? event.target.closest('[data-skinned]') : null;
    const piece = node && pieces.get(node);
    return piece && LIVELY.has(piece.options.kind) ? [node, piece] : [null, null];
  };
  const set = (event, values) => {
    const [node, piece] = lively(event);
    if (!piece) return;
    Object.assign(piece, values);
    paint(node, piece);
  };
  let holding = null;
  const letGo = () => {
    if (!holding) return;
    cancelAnimationFrame(holding.frame);
    const { node, piece } = holding;
    holding = null;
    piece.hold = null;
    paint(node, piece);
  };
  let pressed = null;
  const release = () => {
    letGo();
    if (!pressed) return;
    const [node, piece] = pressed;
    pressed = null;
    piece.down = false;
    paint(node, piece);
  };
  // A button that hides under the pointer, or with the keyboard on it, never
  // hears that they left: whoever comes next puts it out.
  const last = { over: null, focus: null };
  const pass = (event, name) => {
    const [node, piece] = lively(event);
    const before = last[name];
    if (before && before[0] !== node) {
      last[name] = null;
      if (before[1][name]) {
        before[1][name] = false;
        paint(...before);
      }
    }
    if (piece) last[name] = [node, piece];
  };
  root.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    pass(event, 'over');
    set(event, { over: true });
  });
  root.addEventListener('pointerout', event => {
    const [node, piece] = lively(event);
    if (!piece || (event.relatedTarget instanceof Node && node.contains(event.relatedTarget))) return;
    piece.over = false;
    if (pressed?.[0] === node) release();
    paint(node, piece);
  });
  root.addEventListener('pointerdown', event => {
    const [node, piece] = lively(event);
    if (!piece || event.button || isOff(node) || piece.options.kind === 'slot') return;
    pressed = [node, piece];
    piece.down = true;
    if (node.dataset.hold != null) {
      const start = performance.now();
      const tick = now => {
        piece.hold = Math.min(1, (now - start) / HOLD_MS);
        paint(node, piece);
        if (piece.hold < 1) {
          holding.frame = requestAnimationFrame(tick);
          return;
        }
        release();
        // The click that comes with letting go is part of the same press.
        const swallow = click => { click.stopPropagation(); click.preventDefault(); };
        node.addEventListener('click', swallow, { capture: true, once: true });
        addEventListener('pointerup', () => setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 50), { once: true });
        node.dispatchEvent(new CustomEvent('held', { bubbles: true }));
      };
      holding = { node, piece, frame: requestAnimationFrame(tick) };
    }
    paint(node, piece);
  });
  for (const name of ['pointerup', 'pointercancel', 'blur']) addEventListener(name, release);
  root.addEventListener('keydown', event => (event.key === ' ' || event.key === 'Enter') && set(event, { down: true }));
  root.addEventListener('keyup', event => set(event, { down: false }));
  root.addEventListener('focusin', event => {
    if (!(event.target instanceof Element)) return;
    pass(event, 'focus');
    set(event, { focus: event.target.matches(':focus-visible') });
  });
  root.addEventListener('focusout', event => set(event, { focus: false, down: false }));
}

/**
 * The small sounds under the finger: wood, paper, gouge, stamp and relay. No
 * files: each one is worked out here, sample by sample, from its recipe, and
 * always comes out the same. Pure: node measures them (toques.test.mjs), and
 * audio.js only plays what comes out.
 */

const TAU = Math.PI * 2;

// Noise that repeats: the same block of wood every time.
function grain(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

// A second order filter (the usual cookbook), as a function of one sample.
function filter(kind, rate, hz, q = 0.707) {
  const w = (TAU * Math.min(hz, rate * 0.45)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const [b0, b1, b2] = {
    low: [(1 - c) / 2, 1 - c, (1 - c) / 2],
    high: [(1 + c) / 2, -(1 + c), (1 + c) / 2],
    band: [alpha, 0, -alpha],
  }[kind];
  const a0 = 1 + alpha;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return x => {
    const y = (b0 * x + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

// In fast, out like something that was struck.
const struck = (s, rise, fall) => (s < 0 ? 0 : s < rise ? s / rise : Math.exp(-(s - rise) / fall));

// A blow: a tone that falls from one pitch to another.
function blow(rate, from, to, seconds) {
  let phase = 0;
  return s => {
    const hz = from * (to / from) ** Math.min(1, Math.max(0, s) / seconds);
    phase += (TAU * hz) / rate;
    return Math.sin(phase);
  };
}

// seconds: how long it lasts; peak: how loud its loudest sample is (1 is as
// loud as there is); make(rate) returns the sound as a function of the second.
const RECIPES = {
  // A block of wood pressed down: 180 to 90 Hz in 70 ms, and 12 ms of its grain.
  taco: {
    seconds: 0.11,
    peak: 0.42,
    make(rate) {
      const tone = blow(rate, 180, 90, 0.07);
      const noise = grain(11);
      const wood = filter('band', rate, 900, 0.9);
      return s => tone(s) * struck(s, 0.002, 0.024) + wood(noise()) * struck(s, 0.0008, 0.004) * 1.5;
    },
  },
  // A sheet laid on the table: noise between 2 and 5 kHz, 120 ms, quiet.
  papel: {
    seconds: 0.14,
    peak: 0.11,
    make(rate) {
      const noise = grain(23);
      const stages = [filter('high', rate, 2000), filter('high', rate, 2000), filter('low', rate, 5000), filter('low', rate, 5000)];
      return s => {
        const swell = Math.sin(Math.PI * Math.min(1, s / 0.12)) ** 1.5;
        return stages.reduce((x, stage) => stage(x), noise()) * swell * (0.75 + 0.25 * Math.sin(TAU * 31 * s));
      };
    },
  },
  // The gouge: 30 ms of sharp noise for each cut, three cuts for a route.
  gubia: {
    seconds: 0.21,
    peak: 0.13,
    make(rate) {
      const noise = grain(37);
      const stages = [filter('high', rate, 3600), filter('high', rate, 3600), filter('low', rate, 9000)];
      const cuts = [[0, 0.8], [0.07, 1], [0.145, 0.7]];
      return s => {
        const press = cuts.reduce((sum, [at, how]) => sum + (s >= at && s < at + 0.03 ? how * Math.sin((Math.PI * (s - at)) / 0.03) : 0), 0);
        return stages.reduce((x, stage) => stage(x), noise()) * press;
      };
    },
  },
  // The stamp on the map: 70 Hz, 180 ms, with the knock of its handle.
  sello: {
    seconds: 0.24,
    peak: 0.6,
    make(rate) {
      const tone = blow(rate, 78, 62, 0.18);
      const noise = grain(41);
      const knock = filter('low', rate, 420);
      return s => tone(s) * struck(s, 0.003, 0.06) + knock(noise()) * struck(s, 0.001, 0.012) * 1.4;
    },
  },
  // A relay: it closes and it lets go, 40 ms apart.
  rele: {
    seconds: 0.09,
    peak: 0.2,
    make(rate) {
      const noise = grain(53);
      const contact = filter('band', rate, 2600, 2.4);
      const spring = filter('band', rate, 1150, 4);
      return s => {
        const x = noise() * (struck(s, 0.0004, 0.0022) + 0.75 * struck(s - 0.04, 0.0004, 0.0018));
        return contact(x) * 1.6 + spring(x);
      };
    },
  },
};

export const TOUCH_IDS = Object.freeze(Object.keys(RECIPES));

/** The samples of a sound at a rate, as loud as its recipe says and silent at both ends. */
export function samplesOf(id, rate = 44100) {
  const { seconds, peak, make } = RECIPES[id];
  const out = new Float32Array(Math.round(seconds * rate));
  const at = make(rate);
  let top = 0;
  for (let i = 0; i < out.length; i += 1) {
    out[i] = at(i / rate);
    top = Math.max(top, Math.abs(out[i]));
  }
  // The last 4 ms go down to nothing, so no sound ends in a click of its own.
  const tail = Math.round(rate * 0.004);
  for (let i = 0; i < out.length; i += 1) out[i] *= (peak / top) * Math.min(1, (out.length - 1 - i) / tail);
  return out;
}

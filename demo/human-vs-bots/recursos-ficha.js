// What the token of each resource looks like: the colour of its face and the
// cut-out on it. The board draws them in 3D (barbarians3d.js) and flat
// (render2d.js). Pure: no DOM, no Three.js.
//
// A cut-out is a list of polygons [x, y], y up, inside a circle of radius 1.

export const TOKEN_INK = '#1d1a15';

export const TOKEN_FACE = Object.freeze({ iron: '#c3d0d4', horses: '#dcb04a', gems: '#6f97dc', spices: '#e0805a' });

const arc = (radius, from, to, steps, lift = 0) => Array.from({ length: steps + 1 }, (_, i) => {
  const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
  return [Math.cos(a) * radius, Math.sin(a) * radius + lift];
});

// The curve from a to b that leans towards c.
const bend = (a, c, b, steps) => Array.from({ length: steps + 1 }, (_, i) => {
  const t = i / steps;
  const u = 1 - t;
  return [0, 1].map(k => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k]);
});

export const TOKEN_CUTS = Object.freeze({
  // An anvil.
  iron: [[[-0.88, 0.46], [0.66, 0.46], [0.66, 0.14], [0.26, -0.02], [0.2, -0.26], [0.52, -0.42], [0.52, -0.64], [-0.52, -0.64], [-0.52, -0.42], [-0.2, -0.26], [-0.24, 0], [-0.52, 0.12]]],
  // A horseshoe.
  horses: [[...arc(0.76, -62, 242, 16, -0.02), ...arc(0.4, 236, -56, 14, -0.02)]],
  // A cut stone, facet by facet.
  gems: [
    [[-0.44, 0.58], [-0.24, 0.22], [-0.8, 0.22]],
    [[-0.32, 0.6], [0.32, 0.6], [0.14, 0.22], [-0.14, 0.22]],
    [[0.44, 0.58], [0.8, 0.22], [0.24, 0.22]],
    [[-0.78, 0.1], [-0.27, 0.1], [-0.08, -0.62]],
    [[-0.16, 0.1], [0.16, 0.1], [0, -0.66]],
    [[0.78, 0.1], [0.08, -0.62], [0.27, 0.1]],
  ],
  // A chili pepper with its stalk.
  spices: [
    [...bend([-0.8, -0.42], [0.6, -0.86], [0.66, 0.3], 9), ...bend([0.14, 0.4], [0.12, -0.28], [-0.8, -0.42], 8).slice(0, -1)],
    [[0.24, 0.48], [0.58, 0.42], [0.66, 0.78], [0.5, 0.84]],
  ],
});

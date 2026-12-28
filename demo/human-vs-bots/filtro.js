// The two prints of the portraits. Carved, for people: flat inks, a colour plate
// slightly off register, gouge marks in the shade and no background. Stamped,
// for machines: grey plate in four tones, sweep lines and lamps that shine. Both
// read a small picture of the figure drawn at twice its size; outlines come from
// its silhouette and from the breaks in its depth. No image files.

import * as THREE from 'three';

const ink = hex => new THREE.Vector3(...new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace).toArray());

// Each skin is two inks: in the light and in the shade.
const SKINS = {
  fair: [ink('#eed3a9'), ink('#dcb482')],
  tan: [ink('#ddb06f'), ink('#c08a4c')],
  dark: [ink('#b57a4d'), ink('#8c5532')],
};
export const EYES = { red: ink('#FF5A36'), amber: ink('#FFC23D'), off: ink('#4a2a24') };

const vertexShader = `
varying vec2 vUv;
void main() {
  // Upside down: what is read back starts at the top row.
  vUv = vec2(uv.x, 1. - uv.y);
  gl_Position = vec4(position.xy, 0., 1.);
}`;

const fragmentShader = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform vec2 uTexel;
uniform float uSize, uMachine, uNear, uFar, uBlack, uHatch, uLight, uLine, uCrease, uShift, uCell, uSweep, uBand;
uniform vec3 uEye, uSkinLight, uSkinShade;

const vec3 PAPER = vec3(.922, .886, .804), SHADE = vec3(.851, .804, .694), INK = vec3(.114, .102, .082);
const vec3 INDIGO = vec3(.169, .298, .494), RED = vec3(.784, .271, .169), OCHRE = vec3(.788, .604, .180);
const vec3 BOTTLE = vec3(.184, .420, .310), PLATE = vec3(.082, .098, .110), RIVET = vec3(.60, .65, .68), AMBER = vec3(1., .761, .239);

vec3 toScreen(vec3 c) {
  c = max(c, 0.);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}
vec4 soft(vec2 u) {
  vec2 d = uTexel * .75;
  return .25 * (texture2D(tColor, u + d) + texture2D(tColor, u - d) + texture2D(tColor, u + vec2(d.x, -d.y)) + texture2D(tColor, u + vec2(-d.x, d.y)));
}
// People have no frame around them, so whatever reaches a side of the picture
// (a shoulder, a street, smoke) is cut there by hand and gets its line of ink.
float block(vec2 u) {
  vec2 pulse = .005 * sin(u.yx * vec2(21., 17.) + vec2(1., 4.)) + .003 * sin(u.yx * vec2(53., 47.));
  float side = min(u.x, 1. - u.x) - .022 + pulse.x;
  float top = 1. - u.y - .022 + pulse.y;
  return uMachine > .5 ? 1. : step(0., min(side, top));
}
float cover(vec2 u) { return texture2D(tColor, u).a * block(u); }
float depth(vec2 u) {
  float z = texture2D(tDepth, u).x;
  return uNear * uFar / (uFar - z * (uFar - uNear));
}

// 1 on the outline: outside the silhouette, and inside where the depth breaks.
float outline(vec2 u, float here) {
  float line = 0.;
  // The soft edge can be covered where the depth is still the background's.
  if (here < .5 || depth(u) > uFar * .98 || block(u) < .5) {
    vec2 w = uTexel * uLine;
    line = max(max(cover(u + vec2(w.x, 0.)), cover(u - vec2(w.x, 0.))), max(cover(u + vec2(0., w.y)), cover(u - vec2(0., w.y))));
    w *= .7;
    line = max(line, max(max(cover(u + w), cover(u - w)), max(cover(u + vec2(w.x, -w.y)), cover(u + vec2(-w.x, w.y)))));
    line = step(.5, line);
  } else {
    vec2 q = uTexel * max(1., uLine * .55);
    float d = 2. * depth(u);
    float dx = depth(u + vec2(q.x, 0.)) + depth(u - vec2(q.x, 0.)) - d;
    float dy = depth(u + vec2(0., q.y)) + depth(u - vec2(0., q.y)) - d;
    line = step(uCrease, max(dx, dy));
  }
  return line;
}

vec4 carved(vec2 u) {
  vec2 at = u * uSize;
  vec4 key = soft(u) * block(u);
  vec4 plate = soft(u - vec2(uShift / uSize, 0.)) * block(u);
  vec3 s = toScreen(plate.rgb / max(plate.a, .02));
  float v = max(s.r, max(s.g, s.b));
  // Black has no plate of its own: moved with the colours, every brow and lash
  // came out with a rim of straw at one end.
  if (v < uBlack && key.a > .5) {
    s = toScreen(key.rgb / key.a);
    v = max(s.r, max(s.g, s.b));
  }
  float warm = (s.r - s.b) / v, red = (s.r - s.g) / v, blue = (s.b - s.r) / v, green = (s.g - max(s.r, s.b)) / v, skin = (min(s.r, s.b) - s.g) / v;
  float lit = step(uLight, v);
  vec3 p = mix(SHADE, PAPER, lit * .62);
  if (warm > .22) p = mix(mix(OCHRE, PAPER, .42), PAPER, lit * .55);
  if (warm > .60) p = mix(OCHRE, PAPER, lit * .45);
  // Where skin meets straw the mix looks red, and it is still skin.
  if (red > .42 && skin < .05) p = mix(RED, PAPER, lit * .30);
  if (green > .10) p = mix(BOTTLE, PAPER, lit * .34);
  if (blue > .13) p = mix(INDIGO, PAPER, lit * .34);
  if (skin > .12) p = mix(uSkinShade, uSkinLight, lit);
  else if (v > .93 && abs(warm) < .2) p = PAPER;

  vec3 k = toScreen(key.rgb / max(key.a, .02));
  float dark = max(k.r, max(k.g, k.b));
  // A face keeps its shade in the second ink: gouges on it read as a beard.
  if (skin > .22) dark = min(1., dark * 1.42);
  float drawn = step(.5, key.a);
  float black = step(dark, uBlack);
  if (uCell > 0. && dark < uHatch && skin <= .22) {
    float cut = abs(fract((at.x * .42 + at.y * .91 + sin(at.x * .29 / uCell) * .34 * uCell) / uCell) - .5) * 2.;
    black = max(black, step(1. - .75 * (uHatch - dark) / (uHatch - uBlack), cut));
  }
  black = max(black * drawn, outline(u, key.a));
  return vec4(mix(p, INK, black), 1.) * max(black, step(.5, plate.a));
}

vec4 stamped(vec2 u) {
  vec4 c = soft(u);
  vec3 s = toScreen(c.rgb / max(c.a, .02));
  float v = max(s.r, max(s.g, s.b));
  float red = (s.r - s.g) / v, green = (s.g - max(s.r, s.b)) / v, blue = (s.b - s.r) / v, warm = (s.r - s.b) / v;
  float drawn = step(.5, c.a);
  vec3 p = red > .42 ? RED * 1.08 : green > .12 ? vec3(.36, .42, .40) : blue > .38 ? vec3(.34, .52, .80) : RIVET;
  float tone = v > .68 ? 1.12 : v > .45 ? .80 : v > .25 ? .52 : .32;
  vec3 o = mix(PLATE, p * tone, drawn);
  if (uSweep > 0.) o *= mix(1., .66, step(.62, fract(u.y * uSize / uSweep)));
  // The beam that redraws the screen, coming down.
  o *= 1. + .3 * step(abs(u.y - uBand), .035) + .12 * step(abs(u.y - uBand - .07), .035);
  o = mix(o, PLATE * .45, outline(u, c.a) * drawn);
  if (drawn > .5 && s.r > .72 && red > .75) o = uEye;
  if (drawn > .5 && s.r > .95 && warm > .4 && red < .3) o = AMBER;
  return vec4(o, 1.);
}

void main() {
  vec4 o = vec4(0.);
  for (int i = 0; i < 4; i++) {
    vec2 d = (vec2(float(i - (i / 2) * 2), float(i / 2)) - .5) * .5 / uSize;
    o += uMachine < .5 ? carved(vUv + d) : stamped(vUv + d);
  }
  gl_FragColor = o.a > 0. ? vec4(o.rgb / o.a, o.a * .25) : vec4(0.);
}`;

/** One pass that turns the picture of a figure into its print. */
export function createFilter() {
  const names = ['uSize', 'uMachine', 'uNear', 'uFar', 'uBlack', 'uHatch', 'uLight', 'uLine', 'uCrease', 'uShift', 'uCell', 'uSweep', 'uBand'];
  const uniforms = Object.fromEntries(names.map(name => [name, { value: 0 }]));
  Object.assign(uniforms, {
    tColor: { value: null },
    tDepth: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uEye: { value: EYES.red },
    uSkinLight: { value: SKINS.tan[0] },
    uSkinShade: { value: SKINS.tan[1] },
  });
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);

  return {
    scene,
    camera,
    // picture: the render target with the figure; size: the side of the print in
    // pixels; css: the same side in CSS pixels. Lines and gouge marks keep their
    // proportion to the face; small faces get none of the fine work.
    set(picture, figure, { size, css, camera: lens, eye, seconds }) {
      const fine = css >= 80;
      const own = figure.ink || {};
      const u = uniforms;
      u.tColor.value = picture.texture;
      u.tDepth.value = picture.depthTexture;
      u.uTexel.value.set(1 / picture.width, 1 / picture.height);
      u.uSize.value = size;
      u.uMachine.value = figure.machine ? 1 : 0;
      u.uNear.value = lens.near;
      u.uFar.value = lens.far;
      u.uBlack.value = own.black ?? 0.36;
      u.uHatch.value = own.hatch ?? 0.5;
      u.uLight.value = own.light ?? 0.8;
      // In texels of the picture, which has picture.width / size of them per pixel.
      u.uLine.value = Math.max(size / css, size * 0.0155) * (picture.width / size);
      u.uCrease.value = (own.crease ?? 1) * 0.075 * figure.frame.half;
      u.uShift.value = fine ? size * 0.0073 : 0;
      u.uCell.value = fine ? size * 0.033 : 0;
      u.uSweep.value = fine ? size * 0.031 : 0;
      u.uBand.value = 1.08 - ((seconds / 2.8) % 1) * 1.3; // out of the picture at 0
      u.uEye.value = EYES[eye] || EYES.red;
      const [light, shade] = SKINS[figure.skin] || SKINS.tan;
      u.uSkinLight.value = light;
      u.uSkinShade.value = shade;
    },
    dispose() {
      material.dispose();
      quad.geometry.dispose();
    },
  };
}

// The last pass over the 3D board: it prints the map. Every colour goes to one of
// a few flat inks (tintas.js), whatever stands in front of something else gets a
// line of ink as uneven as a cut, the shade is opened with strokes of a gouge and
// the sea has its own. The same hand as the portraits (filtro.js) and every sign
// of the interface. Lines come from the breaks in the depth of the scene, so no
// model has to carry its own. Imported only by render3d.js.
//
// What the player does not know has no lines: the fog (fog3d.js) writes in the
// alpha of the picture how much of the board can be seen there: nothing, all, or
// three quarters where it was seen once, and there the print is worn pale, with a few
// scratches laid on a flat plane: they never follow what is under it.
//
// The pieces (whoever moves, the towns, the herds) write a whole one there and the
// ground a little less, so the press knows one from the other: a piece is printed
// flat, with no strokes, and gets a thick line all around, like the portraits.

import * as THREE from 'three';
import { WATER_Y } from './scene-layout.js';
import { inkTable, STEPS } from './tintas.js';

// How deep a break has to be to get a line, in hex radii.
const STEP = 0.1;
// Width of the line in hex radii, and its limits in CSS pixels: from far away
// the board would be nothing but ink.
const WIDTH = 0.034;
const FINEST = 0.6;
const BROADEST = 2.6;
// The line around a piece, in hex radii and in CSS pixels.
const RIM = 0.05;
const RIM_FINEST = 1.5;
const RIM_BROADEST = 3.4;

/**
 * For whatever is laid over the board without being a piece (a shadow, smoke, a
 * border): it takes its colour and leaves the mark of what is under it.
 */
export const LAID = Object.freeze({ blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
/** The same for what only gives light. */
export const LAID_LIGHT = Object.freeze({ ...LAID, blendDst: THREE.OneFactor });

// CSS pixels per hex radius where the strokes begin to show, and where they are whole.
const CUTS_FROM = 15;
const CUTS_WHOLE = 34;

const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const fragmentShader = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tInks;
uniform highp sampler2D tDepth;
uniform mat4 uBack;
uniform vec2 uTexel;
uniform float uNear, uFar, uWide, uRim, uInk, uCuts;

const vec3 INK = vec3( 0.114, 0.102, 0.082 );
const vec3 HAND = vec3( -0.76, 0.56, 0.33 );
const vec3 LIT = vec3( 0.620, 0.612, 0.557 );
const vec3 SHADED = vec3( 0.427, 0.451, 0.455 );
const vec3 DEEP = vec3( 0.169, 0.298, 0.494 );
const vec3 PAPER = vec3( 0.600, 0.690, 0.718 );
const vec3 OLD = vec3( 0.835, 0.831, 0.768 );
const float STEPS = ${STEPS}.0;

// One over the distance to the eye: over a flat surface it changes at an even
// rate however steep the view, so the ground alone never makes a line.
float nearness( vec2 at ) {
  return ( uFar - texture2D( tDepth, at ).x * ( uFar - uNear ) ) / ( uNear * uFar );
}

vec3 placeOf( vec2 at, float depth ) {
  vec4 spot = uBack * vec4( vec3( at, depth ) * 2.0 - 1.0, 1.0 );
  return spot.xyz / spot.w;
}

vec3 placeAt( float depth ) {
  return placeOf( vUv, depth );
}

// Which way the ground looks here, over this many pixels: over many, a mountain
// has only a few big planes.
vec3 sideAt( float far ) {
  vec2 r = uTexel * far;
  vec2 x = vec2( r.x, 0.0 );
  vec2 y = vec2( 0.0, r.y );
  vec3 across = placeOf( vUv + x, texture2D( tDepth, vUv + x ).x ) - placeOf( vUv - x, texture2D( tDepth, vUv - x ).x );
  vec3 up = placeOf( vUv + y, texture2D( tDepth, vUv + y ).x ) - placeOf( vUv - y, texture2D( tDepth, vUv - y ).x );
  return normalize( cross( across, up ) );
}

// Whether the ground goes on without a break this many pixels around: beside a tree
// or a stone, which way it looks from afar says nothing.
float wholeAround( float far ) {
  vec2 r = uTexel * far;
  float z = nearness( vUv );
  float around = nearness( vUv + vec2( r.x, 0.0 ) ) + nearness( vUv - vec2( r.x, 0.0 ) )
    + nearness( vUv + vec2( 0.0, r.y ) ) + nearness( vUv - vec2( 0.0, r.y ) );
  return 1.0 - smoothstep( 0.17, 0.27, abs( around - 4.0 * z ) / ( z * z ) );
}

float chance( vec2 p ) {
  p = fract( p * vec2( 0.1031, 0.1030 ) );
  p += dot( p, p.yx + 33.33 );
  return fract( ( p.x + p.y ) * p.x * 7.13 );
}

float drift( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = p - i;
  f *= f * ( 3.0 - 2.0 * f );
  return mix( mix( chance( i ), chance( i + vec2( 1.0, 0.0 ) ), f.x ), mix( chance( i + vec2( 0.0, 1.0 ) ), chance( i + 1.0 ), f.x ), f.y );
}

// Strokes of a gouge, side by side in rows: each one goes in wide and leaves in a
// point, and no two are alike. share: how many of the places have one.
float cuts( vec2 p, float rows, float reach, float share, float wide ) {
  float high = p.y * rows;
  float row = floor( high );
  float along = p.x / reach + chance( vec2( row, 1.7 ) ) * 7.0;
  float id = floor( along );
  float t = along - id;
  float span = 0.5 + 0.45 * chance( vec2( row + 0.5, id ) );
  float body = clamp( min( t / ( span * 0.22 ), ( span - t ) / ( span * 0.78 ) ), 0.0, 1.0 );
  float off = abs( high - row - 0.5 - ( chance( vec2( id, row + 0.3 ) ) - 0.5 ) * 0.3 );
  float soft = max( rows * length( fwidth( p ) ), 0.0001 ) * 0.7;
  float there = step( 1.0 - share, chance( vec2( id + 0.7, row ) ) ) * step( 0.001, body );
  return there * clamp( ( wide * body * 0.5 - off ) / soft + 0.5, 0.0, 1.0 );
}

vec3 inked( vec3 c ) {
  vec3 at = floor( c * ( STEPS - 1.0 ) + 0.5 );
  return texture2D( tInks, vec2( ( at.b * STEPS + at.r + 0.5 ) / ( STEPS * STEPS ), ( at.g + 0.5 ) / STEPS ) ).rgb;
}

// Whether there is a piece at a place: one, or in between along its worn edge.
float pieceAt( vec2 at ) {
  return smoothstep( 0.955, 0.985, texture2D( tColor, at ).a );
}

// How close the nearest piece is: one within the width of its line.
float rim() {
  vec2 r = uTexel * uRim;
  float m = max( max( pieceAt( vUv + vec2( r.x, 0.0 ) ), pieceAt( vUv - vec2( r.x, 0.0 ) ) ), max( pieceAt( vUv + vec2( 0.0, r.y ) ), pieceAt( vUv - vec2( 0.0, r.y ) ) ) );
  vec2 d = r * 0.7071;
  m = max( m, max( max( pieceAt( vUv + d ), pieceAt( vUv - d ) ), max( pieceAt( vUv + vec2( d.x, -d.y ) ), pieceAt( vUv + vec2( -d.x, d.y ) ) ) ) );
  vec2 e = r * 0.5;
  return max( m, max( max( pieceAt( vUv + vec2( e.x, 0.0 ) ), pieceAt( vUv - vec2( e.x, 0.0 ) ) ), max( pieceAt( vUv + vec2( 0.0, e.y ) ), pieceAt( vUv - vec2( 0.0, e.y ) ) ) ) );
}

void main() {
  vec4 here = texture2D( tColor, vUv );
  float piece = smoothstep( 0.955, 0.985, here.a );
  float edge = piece < 1.0 ? rim() * ( 1.0 - piece ) : 0.0;
  vec3 c = here.rgb;
  float light = dot( c, vec3( 0.299, 0.587, 0.114 ) );
  // Where two inks meet the edge is worn, not a staircase of pixels.
  vec3 print = inked( c ) * 0.4 + 0.15 * (
    inked( texture2D( tColor, vUv + vec2( uTexel.x, 0.0 ) ).rgb ) + inked( texture2D( tColor, vUv - vec2( uTexel.x, 0.0 ) ).rgb )
    + inked( texture2D( tColor, vUv + vec2( 0.0, uTexel.y ) ).rgb ) + inked( texture2D( tColor, vUv - vec2( 0.0, uTexel.y ) ).rgb ) );

  float depth = texture2D( tDepth, vUv ).x;
  vec3 place = placeAt( depth );
  // The paper is flat, whatever it covers.
  vec3 low = placeAt( 0.0 );
  vec3 ray = placeAt( 1.0 ) - low;
  vec3 ground = low - ray * ( low.y / min( ray.y, -0.0001 ) );
  const mat2 LEAN = mat2( 0.906, -0.423, 0.423, 0.906 );

  if ( here.a < 0.5 ) {
    // Blank: nobody has been there. Strokes are for what was seen once.
    gl_FragColor = vec4( mix( print, INK, edge ), 1.0 );
    return;
  }

  // Shade: the darker the place, the more strokes of ink.
  vec2 spot = LEAN * vec2( place.x + place.y * 0.4, place.z - place.y );
  bool sea = place.y < ${(WATER_Y + 0.03).toFixed(3)} && c.b > c.r * 1.2;
  if ( piece > 0.5 ) {
    // Flat: the shape does the talking.
  } else if ( sea ) {
    float swell = cuts( place.xz + vec2( 0.0, 0.06 * sin( place.x * 2.3 ) ), 2.6, 1.5, 0.3, 0.2 );
    print = mix( print, print * 1.32 + 0.03, swell * uCuts * step( light, 0.5 ) );
    // Old maps comb the water along the shore: the pale rings by the land.
    float shoal = smoothstep( 0.42, 0.56, light ) * smoothstep( 0.02, 0.10, c.b - c.r );
    float comb = cuts( place.xz + vec2( 0.05 * sin( place.z * 5.0 ), 0.0 ), 11.0, 0.34, 0.5 * shoal, 0.42 );
    print = mix( print, DEEP, comb * uCuts * 0.75 );
  } else {
    vec3 side = sideAt( 2.0 );
    float far = 4.0 + uWide * 3.0;
    float whole = wholeAround( far );
    vec3 broad = mix( side, sideAt( far ), whole );
    float dark = 1.0 - smoothstep( 0.16, 0.31, light );
    float shade = cuts( spot, 8.0, 0.55, 0.75 * dark, 0.62 );
    // Bare rock turned away from the sun is cut with the gouge, row after row, the
    // same strokes that shade the signs. What is green keeps to its shape.
    float bare = 1.0 - smoothstep( 0.03, 0.10, c.g - max( c.r, c.b ) );
    float steep = ( 1.0 - smoothstep( 0.80, 0.86, broad.y ) ) * bare * smoothstep( 0.52, 0.60, place.y );
    float lit = dot( broad, HAND );
    // The mountain in two planes, one lit from the left, as every print is, and one in the shade.
    vec3 rock = mix( SHADED, LIT, smoothstep( 0.30, 0.36, lit ) );
    // The stone of the desert keeps its own ink.
    float cold = 1.0 - smoothstep( 0.14, 0.24, c.r - c.b );
    print = mix( print, rock, steep * cold * ( 1.0 - smoothstep( 0.62, 0.70, light ) ) );
    float away = ( 1.0 - smoothstep( 0.05, 0.42, lit ) ) * steep;
    shade = max( shade * ( 1.0 - steep ), cuts( spot, 7.5, 0.62, 0.97 * away, 0.3 + 0.62 * away ) );
    // The floor of the woods, in the dark under the trees.
    float floorOf = smoothstep( 0.93, 0.98, side.y ) * smoothstep( 0.05, 0.10, c.g - c.r ) * ( 1.0 - smoothstep( 0.33, 0.40, light ) );
    shade = max( shade, cuts( spot, 9.0, 0.36, 0.34 * floorOf, 0.5 ) );
    print = mix( print, INK, shade * uCuts * 0.9 );
    // Where the rock comes out of the hill it is cut all around, as thick as the line of its ridge.
    float foot = smoothstep( 0.02, 0.25, steep ) * ( 1.0 - smoothstep( 0.45, 0.85, steep ) );
    print = mix( print, INK, foot * cold * whole * uCuts );
  }

  float z = nearness( vUv );
  vec2 w = uTexel * uWide * ( piece > 0.5 ? 0.8 : mix( 0.55, 1.45, drift( spot * 2.6 ) ) );
  float around = nearness( vUv + vec2( w.x, 0.0 ) ) + nearness( vUv - vec2( w.x, 0.0 ) )
    + nearness( vUv + vec2( 0.0, w.y ) ) + nearness( vUv - vec2( 0.0, w.y ) );
  // Above zero only on the far side of the break: the line hugs the figure from outside.
  float gap = ( around - 4.0 * z ) / ( z * z );
  float seen = min( here.a, min( texture2D( tColor, vUv + w ).a, texture2D( tColor, vUv - w ).a ) );
  float line = smoothstep( ${STEP.toFixed(2)}, ${(STEP * 1.6).toFixed(2)}, gap ) * step( 0.62, seen );
  print = mix( print, INK, line * uInk );
  // Seen once: the same print worn pale, with a scratch here and there. Long strokes
  // all leaning one way were taken for rain.
  float old = clamp( ( 0.91 - here.a ) * 5.5, 0.0, 1.0 );
  if ( old > 0.0 ) {
    vec3 faint = mix( vec3( dot( print, vec3( 0.299, 0.587, 0.114 ) ) ), print, 0.7 );
    float score = cuts( ground.xz, 3.4, 0.62, 0.2, 0.3 );
    print = mix( print, mix( mix( faint, OLD, 0.42 ), OLD, score * uCuts * 0.5 + 0.18 * ( 1.0 - uCuts ) ), old );
  }
  gl_FragColor = vec4( mix( print, INK, edge ), 1.0 );
}`;

/** The press: render(scene, camera, { hex }) draws the scene and prints it on the canvas. */
export function createInk(renderer, { samples = 0 } = {}) {
  const size = new THREE.Vector2();
  const inks = new THREE.DataTexture(inkTable(), STEPS * STEPS, STEPS);
  inks.needsUpdate = true;
  const uniforms = {
    tColor: { value: null },
    tDepth: { value: null },
    tInks: { value: inks },
    uBack: { value: new THREE.Matrix4() },
    uCuts: { value: 1 },
    uTexel: { value: new THREE.Vector2() },
    uNear: { value: 1 },
    uFar: { value: 100 },
    uWide: { value: 1 },
    uRim: { value: 1 },
    uInk: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  plate.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(plate);
  const eye = new THREE.Camera();
  let picture = null;

  function pictureOf(width, height) {
    if (picture && picture.width === width && picture.height === height) return picture;
    drop();
    picture = new THREE.WebGLRenderTarget(width, height, { samples, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
    // The board is blended and coloured as if it went straight to the canvas:
    // screen values in plain bytes. Three does that for the targets of a headset.
    picture.texture.colorSpace = THREE.SRGBColorSpace;
    picture.texture.internalFormat = 'RGBA8';
    picture.isXRRenderTarget = true;
    return picture;
  }

  function drop() {
    picture?.depthTexture?.dispose();
    picture?.dispose();
    picture = null;
  }

  return {
    // hex: CSS pixels per hex radius.
    render(board, camera, hex) {
      renderer.getDrawingBufferSize(size);
      const into = pictureOf(size.x, size.y);
      renderer.setRenderTarget(into);
      renderer.render(board, camera);
      const { calls, triangles, points, lines } = renderer.info.render;
      renderer.setRenderTarget(null);
      const css = Math.min(BROADEST, Math.max(FINEST, hex * WIDTH));
      uniforms.tColor.value = into.texture;
      uniforms.tDepth.value = into.depthTexture;
      uniforms.uTexel.value.set(1 / size.x, 1 / size.y);
      uniforms.uNear.value = camera.near;
      uniforms.uFar.value = camera.far;
      uniforms.uWide.value = css * renderer.getPixelRatio();
      uniforms.uRim.value = Math.min(RIM_BROADEST, Math.max(RIM_FINEST, hex * RIM)) * renderer.getPixelRatio();
      uniforms.uInk.value = Math.min(1, 0.45 + hex / 60);
      uniforms.uCuts.value = Math.min(1, Math.max(0, (hex - CUTS_FROM) / (CUTS_WHOLE - CUTS_FROM)));
      uniforms.uBack.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      const shadows = renderer.shadowMap.needsUpdate;
      renderer.render(scene, eye);
      renderer.shadowMap.needsUpdate = shadows;
      // What the board cost, not the sheet it is printed on.
      Object.assign(renderer.info.render, { calls, triangles, points, lines });
    },
    dispose() {
      drop();
      inks.dispose();
      material.dispose();
      plate.geometry.dispose();
    },
  };
}

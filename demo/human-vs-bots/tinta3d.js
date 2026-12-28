// The last pass over the 3D board: it prints the map. Every colour goes to one of
// a few flat inks (tintas.js), whatever stands in front of something else gets a
// line of ink as uneven as a cut, the shade is opened with strokes of a gouge and
// the sea has its own. The same hand as the portraits (filtro.js) and every sign
// of the interface. Lines come from the breaks in the depth of the scene, so no
// model has to carry its own. Imported only by render3d.js.
//
// What the player does not know has no lines: the fog (fog3d.js) writes in the
// alpha of the picture how much of the board can be seen there: nothing, all, or
// three quarters where it was seen once, and there the print is washed out. That paper has
// strokes too, laid on a flat plane: they never follow what is under it.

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
uniform float uNear, uFar, uWide, uInk, uCuts;

const vec3 INK = vec3( 0.114, 0.102, 0.082 );
const vec3 PAPER = vec3( 0.600, 0.690, 0.718 );
const vec3 OLD = vec3( 0.835, 0.831, 0.768 );
const float STEPS = ${STEPS}.0;

// One over the distance to the eye: over a flat surface it changes at an even
// rate however steep the view, so the ground alone never makes a line.
float nearness( vec2 at ) {
  return ( uFar - texture2D( tDepth, at ).x * ( uFar - uNear ) ) / ( uNear * uFar );
}

vec3 placeAt( float depth ) {
  vec4 spot = uBack * vec4( vec3( vUv, depth ) * 2.0 - 1.0, 1.0 );
  return spot.xyz / spot.w;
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

void main() {
  vec4 here = texture2D( tColor, vUv );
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
    float mark = cuts( LEAN * ground.xz, 1.6, 2.4, 0.45, 0.16 ) * smoothstep( 0.25, 0.5, drift( ground.xz * 0.16 ) );
    gl_FragColor = vec4( mix( print, PAPER, mark * uCuts * ( 1.0 - here.a * 2.0 ) ), 1.0 );
    return;
  }

  // Shade: the darker the place, the more strokes of ink.
  vec2 spot = LEAN * vec2( place.x + place.y * 0.4, place.z - place.y );
  bool sea = place.y < ${(WATER_Y + 0.03).toFixed(3)} && c.b > c.r * 1.2;
  if ( sea ) {
    float swell = cuts( place.xz + vec2( 0.0, 0.06 * sin( place.x * 2.3 ) ), 2.6, 1.5, 0.3, 0.2 );
    print = mix( print, print * 1.32 + 0.03, swell * uCuts * step( light, 0.5 ) );
  } else {
    float dark = 1.0 - smoothstep( 0.2, 0.44, light );
    float shade = cuts( spot, 8.0, 0.55, 0.75 * dark, 0.62 );
    float gleam = cuts( spot + 5.0, 4.0, 0.8, 0.13, 0.3 ) * step( 0.45, light );
    print = mix( print, INK, shade * uCuts * 0.85 );
    print = mix( print, min( print * 1.16 + 0.02, 1.0 ), gleam * uCuts );
  }

  float z = nearness( vUv );
  vec2 w = uTexel * uWide * mix( 0.55, 1.45, drift( spot * 2.6 ) );
  float around = nearness( vUv + vec2( w.x, 0.0 ) ) + nearness( vUv - vec2( w.x, 0.0 ) )
    + nearness( vUv + vec2( 0.0, w.y ) ) + nearness( vUv - vec2( 0.0, w.y ) );
  // Above zero only on the far side of the break: the line hugs the figure from outside.
  float gap = ( around - 4.0 * z ) / ( z * z );
  float seen = min( here.a, min( texture2D( tColor, vUv + w ).a, texture2D( tColor, vUv - w ).a ) );
  float line = smoothstep( ${STEP.toFixed(2)}, ${(STEP * 1.6).toFixed(2)}, gap ) * step( 0.7, seen );
  print = mix( print, INK, line * uInk );
  vec3 faint = mix( vec3( dot( print, vec3( 0.299, 0.587, 0.114 ) ) ), print, 0.85 );
  gl_FragColor = vec4( mix( print, mix( faint, OLD, 0.55 ), clamp( ( 0.97 - here.a ) * 5.0, 0.0, 1.0 ) ), 1.0 );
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

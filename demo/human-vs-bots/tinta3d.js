// The last pass over the 3D board: it prints the map. Whatever stands in front of
// something else gets a line of ink, as in the portraits (filtro.js) and on every
// sign of the interface, and the light falls in a few flat tones instead of a
// smooth ramp. Lines come from the breaks in the depth of the scene, so no model
// has to carry its own. Imported only by render3d.js.
//
// What the player does not know has no lines: the fog (fog3d.js) writes in the
// alpha of the picture how much of the board can be seen there.

import * as THREE from 'three';

// How deep a break has to be to get a line, in hex radii.
const STEP = 0.1;
// Tones between black and white, and how far each colour goes to its own.
const TONES = 9;
const FLAT = 0.72;
// Width of the line in hex radii, and its limits in CSS pixels: from far away
// the board would be nothing but ink.
const WIDTH = 0.024;
const FINEST = 0.55;
const BROADEST = 1.9;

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
uniform highp sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear, uFar, uWide, uInk;

const vec3 INK = vec3( 0.114, 0.102, 0.082 );

// One over the distance to the eye: over a flat surface it changes at an even
// rate however steep the view, so the ground alone never makes a line.
float nearness( vec2 at ) {
  return ( uFar - texture2D( tDepth, at ).x * ( uFar - uNear ) ) / ( uNear * uFar );
}

void main() {
  vec4 here = texture2D( tColor, vUv );
  vec3 c = here.rgb;
  float light = dot( c, vec3( 0.299, 0.587, 0.114 ) );
  float tone = floor( light * ${TONES}.0 + 0.5 ) / ${TONES}.0;
  vec3 flatter = c * mix( 1.0, tone / max( light, 0.02 ), ${FLAT} * step( 0.5, here.a ) );
  float z = nearness( vUv );
  vec2 w = uTexel * uWide;
  float around = nearness( vUv + vec2( w.x, 0.0 ) ) + nearness( vUv - vec2( w.x, 0.0 ) )
    + nearness( vUv + vec2( 0.0, w.y ) ) + nearness( vUv - vec2( 0.0, w.y ) );
  // Above zero only on the far side of the break: the line hugs the figure from outside.
  float gap = ( around - 4.0 * z ) / ( z * z );
  float seen = min( here.a, min( texture2D( tColor, vUv + w ).a, texture2D( tColor, vUv - w ).a ) );
  float line = smoothstep( ${STEP.toFixed(2)}, ${(STEP * 1.6).toFixed(2)}, gap ) * step( 0.9, seen );
  gl_FragColor = vec4( mix( flatter, INK, line * uInk ), 1.0 );
}`;

/** The press: render(scene, camera, { hex }) draws the scene and prints it on the canvas. */
export function createInk(renderer, { samples = 0 } = {}) {
  const size = new THREE.Vector2();
  const uniforms = {
    tColor: { value: null },
    tDepth: { value: null },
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
      const shadows = renderer.shadowMap.needsUpdate;
      renderer.render(scene, eye);
      renderer.shadowMap.needsUpdate = shadows;
      // What the board cost, not the sheet it is printed on.
      Object.assign(renderer.info.render, { calls, triangles, points, lines });
    },
    dispose() {
      drop();
      material.dispose();
      plate.geometry.dispose();
    },
  };
}

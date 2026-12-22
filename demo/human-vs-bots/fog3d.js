// The fog of war of the 3D board. There is no mesh for the unknown: the
// surfaces already on screen (sea, tiles, trees, rocks) read a small map of
// what the player knows (fog-field.js) and turn into one dark, even sheet
// where nothing is known yet. Seen hexes lose light and colour the same way.
// Imported only by render3d.js.

import * as THREE from 'three';
import {
  FOG_BEYOND,
  FOG_EDGE,
  FOG_LINE_LEVELS,
  FOG_LINE_LIGHT,
  FOG_LINE_OFFSET,
  FOG_LINE_SCALE,
  FOG_NOISE_SIZE,
  FOG_ROUGH,
  FOG_ROUGH_SCALE,
  FOG_SHEET,
  FOG_SHEET_DEEP,
  FOG_TONE_SCALE,
  FOG_TONE_TURN,
  SEEN_FADE,
  SEEN_GREY,
  SEEN_LIGHT,
  buildFogField,
  fogNoise,
} from './fog-field.js';

const glsl = v => v.toFixed(5);
const TURN_COS = glsl(Math.cos(FOG_TONE_TURN) * FOG_TONE_SCALE);
const TURN_SIN = glsl(Math.sin(FOG_TONE_TURN) * FOG_TONE_SCALE);

const VERTEX = `
  vec4 fogSpot = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fogSpot = instanceMatrix * fogSpot;
  #endif
  vFogSpot = ( modelMatrix * fogSpot ).xz;
`;

const FRAGMENT_HEAD = `
  varying vec2 vFogSpot;
  uniform sampler2D uFogField;
  uniform sampler2D uFogNoise;
  uniform vec4 uFogBox;
  uniform float uFogOn;
  uniform vec2 uFogDrift;
  uniform vec3 uFogSheet;
  uniform vec3 uFogDeep;
  uniform vec3 uFogBeyond;
`;

// The edge is roughened by the noise (never where the cover is full or none),
// so it wanders instead of tracing the hexes.
const FRAGMENT = `
  if ( uFogOn > 0.5 ) {
    vec4 fogKnown = texture2D( uFogField, ( vFogSpot - uFogBox.xy ) / uFogBox.zw );
    float fogRough = texture2D( uFogNoise, vFogSpot * ${glsl(FOG_ROUGH_SCALE)} ).r - 0.5;
    float fogCover = smoothstep( ${glsl(FOG_EDGE[0])}, ${glsl(FOG_EDGE[1])}, fogKnown.r + fogRough * ${glsl(FOG_ROUGH)} * fogKnown.r * ( 1.0 - fogKnown.r ) );
    #ifdef FOG_FADES
      gl_FragColor.a *= 1.0 - fogCover;
    #else
      #ifdef FOG_DIMS
        float fogGrey = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        vec3 fogDim = mix( gl_FragColor.rgb, fogGrey * vec3( ${SEEN_GREY.map(glsl).join(', ')} ), ${glsl(SEEN_FADE)} ) * ${glsl(SEEN_LIGHT)};
        gl_FragColor.rgb = mix( gl_FragColor.rgb, fogDim, fogKnown.g );
      #endif
      vec2 fogTurned = mat2( ${TURN_COS}, ${TURN_SIN}, -${TURN_SIN}, ${TURN_COS} ) * vFogSpot;
      float fogTone = texture2D( uFogNoise, fogTurned + uFogDrift ).r;
      vec3 fogSheet = mix( uFogDeep, uFogSheet, smoothstep( 0.25, 0.75, fogTone ) );
      float fogLevel = texture2D( uFogNoise, vFogSpot * ${glsl(FOG_LINE_SCALE)} + ${glsl(FOG_LINE_OFFSET)} ).r * ${glsl(FOG_LINE_LEVELS)};
      float fogLine = 1.0 - smoothstep( 0.0, 1.6, abs( fract( fogLevel ) - 0.5 ) / max( fwidth( fogLevel ), 0.0001 ) );
      fogSheet *= 1.0 + fogLine * ${glsl(FOG_LINE_LIGHT)};
      fogSheet = mix( fogSheet, uFogBeyond, fogKnown.b );
      gl_FragColor.rgb = mix( gl_FragColor.rgb, fogSheet, fogCover );
    #endif
  }
`;

export function createFogLayer() {
  const noise = new THREE.DataTexture(fogNoise(), FOG_NOISE_SIZE, FOG_NOISE_SIZE, THREE.RedFormat);
  noise.wrapS = THREE.RepeatWrapping;
  noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  let field = null;
  const uniforms = {
    uFogField: { value: null },
    uFogNoise: { value: noise },
    uFogBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uFogOn: { value: 0 },
    uFogDrift: { value: new THREE.Vector2() },
    uFogSheet: { value: new THREE.Color(FOG_SHEET) },
    uFogDeep: { value: new THREE.Color(FOG_SHEET_DEEP) },
    uFogBeyond: { value: new THREE.Color(FOG_BEYOND) },
  };
  const dressed = new WeakSet();

  return {
    // Makes a material follow the fog. dims: also darken seen hexes (off for
    // layers that already draw them darker). fades: a see-through layer that
    // simply vanishes under the sheet.
    dress(material, { dims = false, fades = false } = {}) {
      if (dressed.has(material)) return material;
      dressed.add(material);
      material.defines = { ...material.defines };
      if (dims) material.defines.FOG_DIMS = '';
      if (fades) material.defines.FOG_FADES = '';
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 vFogSpot;')
          .replace('#include <project_vertex>', `#include <project_vertex>\n${VERTEX}`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
          .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FRAGMENT}`);
      };
      material.customProgramCacheKey = () => 'fog-of-war';
      material.needsUpdate = true;
      return material;
    },
    // statusOf null: no fog at all (match over, whole map view).
    update(cells, statusOf) {
      const next = statusOf ? buildFogField(cells, statusOf) : null;
      uniforms.uFogOn.value = next ? 1 : 0;
      if (!next) return;
      if (!field || field.image.width !== next.width || field.image.height !== next.height) {
        field?.dispose();
        field = new THREE.DataTexture(next.data, next.width, next.height, THREE.RGBAFormat);
        field.magFilter = THREE.LinearFilter;
        field.minFilter = THREE.LinearFilter;
        uniforms.uFogField.value = field;
      } else {
        field.image.data.set(next.data);
      }
      field.needsUpdate = true;
      uniforms.uFogBox.value.set(next.minX, next.minZ, next.spanX, next.spanZ);
    },
    // A slow drift of the sheet's tone, about one hex every half minute.
    drift(ms) {
      uniforms.uFogDrift.value.set((ms / 620000) % 1, (ms / 910000) % 1);
    },
    dispose() {
      noise.dispose();
      field?.dispose();
      field = null;
    },
  };
}

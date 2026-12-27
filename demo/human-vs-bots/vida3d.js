// The stuff that what is made by code on the board is painted with: vertex
// colours in flat facets, plus what each piece does by itself (`life`, see
// hecho.js): a window that lights up after dark, a cloth in the wind. One
// material for all of it, so a town or a ruin is one draw call whatever it has.
// Imported only by the 3D side.

import * as THREE from 'three';

/** Shared by every living material of the board: seconds, and how dark it is (0 to 1). */
export const sky = { uTime: { value: 0 }, uNight: { value: 0 } };

const VERTEX_HEAD = `
  attribute vec4 life;
  varying vec3 vLamp;
  uniform float uTime;
`;
// A cloth is stiff at the pole and free at its end; it gives as it blows out.
const VERTEX = `
  vLamp = life.rgb;
  if ( life.w > 0.0 ) {
    float gust = uTime * 4.4 - life.w * 4.0 + modelMatrix[ 3 ].x * 1.7;
    transformed.z += sin( gust ) * 0.034 * life.w;
    transformed.y -= ( 0.5 + 0.5 * sin( gust * 0.37 ) ) * 0.022 * life.w;
    transformed.x -= 0.012 * life.w * life.w * ( 1.0 + sin( gust ) );
  }
`;

/** uniforms: the sky of the board, or another one (a portrait has its own hour). */
export function livingMaterial({ uniforms = sky, ...options } = {}) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...options });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLamp;\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vLamp * uNight;');
  };
  material.customProgramCacheKey = () => 'living';
  return material;
}

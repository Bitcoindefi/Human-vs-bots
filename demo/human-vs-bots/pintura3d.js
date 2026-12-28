// How the figures that come from a file are painted on the board: a handful of flat
// colours each instead of their photo-like skin, so that a soldier is blue and a
// machine is iron and red from any distance. The portraits (nucleo.js) keep the
// skin of the file. Imported only by the 3D side.

import * as THREE from 'three';

// team: what is of the colour of its side in the file. dark, mid, pale: the rest,
// by how light it is there. warm: skin, leather and wood.
const PEOPLE = Object.freeze({ team: '#3f86e0', dark: '#2b2a2c', mid: '#6f7a7c', pale: '#ebe2cd', warm: '#d98a4e' });
const MACHINE = Object.freeze({ team: '#d8412a', dark: '#1d1a15', mid: '#465158', pale: '#8b969b', warm: '#d8412a' });
const PAINTS = Object.freeze({ 'unit-warrior': PEOPLE, 'unit-car': PEOPLE, 'unit-pioneer': PEOPLE, 'unit-robot': MACHINE, 'unit-seeder': MACHINE });

/** Whether a model has colours of its own for the board. */
export const hasPaint = id => Object.hasOwn(PAINTS, id);

const HEAD = `
  uniform vec3 uTeam, uDark, uMid, uPale, uWarm;
`;
// The skin is read blurred (the last number), so a patch is one colour and not a
// hundred specks; light goes through the same three steps on every figure.
const PAINT = `
#ifdef USE_MAP
  vec3 skin = texture2D( map, vMapUv, 2.5 ).rgb;
  float tall = max( skin.r, max( skin.g, skin.b ) );
  float low = min( skin.r, min( skin.g, skin.b ) );
  float vivid = ( tall - low ) / max( tall, 0.02 );
  float bright = pow( dot( skin, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.4545 );
  vec3 flatTone = bright < 0.3 ? uDark : bright < 0.62 ? uMid : uPale;
  if ( vivid > 0.42 && tall > 0.045 ) flatTone = skin.b > skin.r ? uTeam : uWarm;
  diffuseColor.rgb = flatTone;
#endif
`;

/** A flat copy of a material of a file. acted: it has nothing left to do today. */
export function painted(material, id, { acted = false } = {}) {
  const paint = PAINTS[id];
  const copy = new THREE.MeshLambertMaterial({ map: material.map || null, side: material.side });
  if (acted) copy.color.setScalar(0.55);
  const own = Object.fromEntries([['uTeam', 'team'], ['uDark', 'dark'], ['uMid', 'mid'], ['uPale', 'pale'], ['uWarm', 'warm']].map(([name, from]) => [name, { value: new THREE.Color(paint[from]) }]));
  copy.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, own);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <map_fragment>', `${PAINT}\n  diffuseColor.rgb *= diffuse;`)
      // Half of its colour whatever the light: the shade is a tone, not a hole.
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.4;\n  diffuseColor.rgb *= 0.72;');
  };
  copy.customProgramCacheKey = () => 'piece-paint';
  return copy;
}

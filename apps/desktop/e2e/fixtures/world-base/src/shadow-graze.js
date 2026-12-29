import * as THREE from 'three';

// A wall the sun only skims meets the shadow map at so flat an angle that one texel stretches over almost half a
// metre, and the wall's own depth shows on it as a row of grey triangles. three offsets every surface by the same
// normalBias; here surfaces near grazing get up to 2.6 times as much (the PCF disc plus the bilinear footprint,
// about 2.1 texels across the diagonal, with some margin) and everything that faces the sun keeps the old offset.
export function installGrazingBias() {
  const chunk = THREE.ShaderChunk.shadowmap_vertex, from = 'shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias';
  if (chunk.includes('wbGraze')) return;
  if (!chunk.includes(from)) throw new Error('Pinned three shadowmap_vertex changed');
  // The third row of the shadow matrix is the way the sunlight travels, up to scale.
  const cosine = 'dot( shadowWorldNormal, normalize( vec3( directionalShadowMatrix[ i ][ 0 ][ 2 ], directionalShadowMatrix[ i ][ 1 ][ 2 ], directionalShadowMatrix[ i ][ 2 ][ 2 ] ) ) )';
  THREE.ShaderChunk.shadowmap_vertex = chunk.replace(from, `${from} * ( 2.6 - 1.6 * smoothstep( 0.2, 0.6, abs( ${cosine} ) ) ) /* wbGraze */`);
}

// 实验区的去灰调色（只在 ?lab=1 时安装，?color=old 看改之前的）。
// 暗部不再整体抬亮、不再叠蓝紫和降饱和；樱花背光面改成暖粉。
import * as THREE from 'three';

export function installClearColour(look, grade, scene) {
  const u = look.pipeline.finalMat.uniforms;
  u.uClear.value = 1; // look.js：关掉成图里的降饱和和暗部抬亮
  u.uShMul.value.set(1, 1, 1);
  u.uShLift.value.set(0, 0, 0);
  u.uLandHaze.value.w *= 0.3;
  if (grade) look.setGrade({ ...grade, floor: 0.025, vibrance: 0.8 });

  // Upstream sakura fills its shadow side with a lavender sky light: warm it up.
  const done = new Set();
  scene.traverse((mesh) => {
    for (const material of [].concat(mesh.material || [])) {
      if (done.has(material) || !/^sakura:(blob|cards|sprays)/.test(material.name)) continue;
      done.add(material);
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}|warm`;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('vec3( 0.13, 0.12, 0.17 )', 'vec3( 0.24, 0.10, 0.09 )');
      };
      material.color.multiply(new THREE.Color().setRGB(1.24, 0.95, 0.82)); // 紫往粉拉
      material.needsUpdate = true;
    }
  });
  return done.size;
}

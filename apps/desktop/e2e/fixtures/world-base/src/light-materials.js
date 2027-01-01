import * as THREE from 'three';

// 实验区的材质表（只在 ?lab=1 时安装）。卡通画法不变，只补"这是什么材质"带来的反射：
// 太阳高光、掠射角的天空反射，下雨时吸水的材质变暗、变光滑。
// 反射率：非金属约 4%，水 2%（Filament 材质指南）；粗糙度没有公开的实测表，按通用经验值。
//   rough 粗糙度 · f0 正面反射率 · porosity 吸水程度 · tint 干燥时底色倍率 · darken 下雨时这里是否压暗
//   （路面和铺装的压暗主世界的天气已经做了，不重复压）
export const MATERIALS = {
  asphalt:  { rough: 0.90, f0: 0.04, porosity: 0.9, tint: 1.15, darken: 0, match: /street-asphalt|town-st-asphalt/ },
  concrete: { rough: 0.85, f0: 0.04, porosity: 0.8, tint: 1, darken: 0, match: /street-(sidewalk|curbs|lgutter|ditch)|town-st-(pavers|curb|lgutter)|rw-pc-sleepers/ },
  stone:    { rough: 0.78, f0: 0.04, porosity: 0.7, tint: 1, darken: 1, match: /laundry-masonry|garden-(rim|stair|step)|shrine-(stone-kit|wood-stone)/ },
  plaster:  { rough: 0.90, f0: 0.04, porosity: 0.8, tint: 1, darken: 1, match: /apartment-pbr-plaster|massing-blocks|garden-wall|houses-far|shopsB/ },
  tile:     { rough: 0.30, f0: 0.04, porosity: 0.15, tint: 1, darken: 1, match: /apartment-pbr-(tile|roof)|Infill \| baked ceramic/ },
  metal:    { rough: 0.38, f0: 0.45, porosity: 0, tint: 1, darken: 0, match: /rw-(clips|plates|fishplates|bolts|oldrail|net)|apartment-pbr-metal|trains\.(paint|metal)|art-r-fence-steel|tool-shed/ },
  wood:     { rough: 0.72, f0: 0.04, porosity: 0.7, tint: 1, darken: 1, match: /rw-wood-sleepers|sakura:bark|garden-post|shrine-wood-(kit|lacquer)/ },
  enamel:   { rough: 0.22, f0: 0.05, porosity: 0, tint: 1, darken: 0, match: /car-enamel-kit/ },
  paint:    { rough: 0.45, f0: 0.04, porosity: 0, tint: 1, darken: 0, match: /street-props|laundry-washer|vend-|plaza-frame-kit|street-bits-kit|yard-bits-kit/ },
};

export const materialUniforms = { uMatWet: { value: 0 }, uMatSky: { value: new THREE.Color(0.3, 0.45, 0.7) } };

const PARS = /* glsl */`
uniform float uMatWet;
uniform vec3 uMatSky;
uniform vec4 uMatDef; // rough, f0, porosity, darken
`;

const SPECULAR = /* glsl */`
  {
    float matSoak = uMatWet * uMatDef.z;
    float matRough = mix( uMatDef.x, 0.14, matSoak * 0.75 );
    vec3 matN = normalize( normal ), matV = normalize( vViewPosition );
    float matNV = max( dot( matN, matV ), 1e-3 );
    vec3 matF0 = uMatDef.y > 0.2 ? uMatDef.y * normalize( diffuseColor.rgb + 0.2 ) * 1.6 : vec3( uMatDef.y );
    // Sky seen at a glancing angle; rough surfaces scatter it away.
    float matGloss = ( 1.0 - matRough ) * ( 1.0 - matRough );
    vec3 matF = matF0 + ( max( vec3( 1.0 - matRough ), matF0 ) - matF0 ) * pow( 1.0 - matNV, 5.0 );
    outgoingLight += uMatSky * matF * matGloss;
    #if NUM_DIR_LIGHTS > 0
      vec3 matL = directionalLights[ 0 ].direction;
      vec3 matH = normalize( matL + matV );
      float matNL = max( dot( matN, matL ), 0.0 );
      float matA = matRough * matRough, matA2 = matA * matA;
      float matNH = max( dot( matN, matH ), 0.0 );
      float matDen = matNH * matNH * ( matA2 - 1.0 ) + 1.0;
      float matD = matA2 / ( PI * matDen * matDen );
      vec3 matFh = matF0 + ( 1.0 - matF0 ) * pow( 1.0 - max( dot( matV, matH ), 0.0 ), 5.0 );
      // In shadow the direct term is near zero: take the highlight away with it.
      float matLit = clamp( dot( reflectedLight.directDiffuse, vec3( 1.0 ) ) / ( dot( diffuseColor.rgb * directionalLights[ 0 ].color, vec3( 0.06 ) ) + 1e-4 ), 0.0, 1.0 );
      outgoingLight += directionalLights[ 0 ].color * matFh * min( matD, 40.0 ) * matNL * matLit * 0.25 / max( matNV, 0.25 );
    #endif
  }
  #include <opaque_fragment>`;

/** Returns how many materials took each entry of the table. */
export function installMaterialTable(scene) {
  const done = new Set(), count = {};
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const material of [].concat(mesh.material)) {
      if (done.has(material) || !(material.isMeshToonMaterial || material.isMeshStandardMaterial) || material.transparent) continue;
      const name = `${mesh.name} ${material.name}`;
      const key = Object.keys(MATERIALS).find((k) => MATERIALS[k].match.test(name));
      if (!key) continue;
      done.add(material);
      count[key] = (count[key] ?? 0) + 1;
      const entry = MATERIALS[key];
      const compile = material.onBeforeCompile, cacheKey = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${cacheKey}|mat-${key}`;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        if (!shader.fragmentShader.includes('#include <opaque_fragment>')) return;
        Object.assign(shader.uniforms, materialUniforms, {
          uMatDef: { value: new THREE.Vector4(entry.rough, entry.f0, entry.porosity, entry.darken) },
          uMatTint: { value: entry.tint },
        });
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${PARS}uniform float uMatTint;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= uMatTint * ( 1.0 - 0.45 * uMatWet * uMatDef.z * uMatDef.w );`)
          .replace('#include <opaque_fragment>', SPECULAR);
      };
      material.needsUpdate = true;
    }
  });
  return count;
}

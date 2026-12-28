import * as THREE from 'three';

// 实验区的扫描材质（Poly Haven，CC0，来源见 scan/SOURCES.md）。只在 ?lab=1 时载入。
//   园子：墙、木头、石头、草地、池底直接用颜色＋法线贴图；
//   街上：原有的人行道、抹灰墙和石挡墙（湿路面已经用满 16 个贴图位，不叠）只叠细节（亮度起伏和凹凸），颜色仍是原来的画风。
// `?hd=0` 全部关掉，用来对比。

export const scansEnabled = () => new URLSearchParams(location.search).get('hd') !== '0';

const KINDS = ['plaster', 'wood', 'stone', 'grass', 'pebble'];
const scans = new Map();

/** Mean linear luminance of an image, to tint or modulate without changing overall brightness. */
function meanLuminance(image) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  return sum / (d.length / 4);
}

let loading;
export function loadScans() {
  loading ??= Promise.all(KINDS.map(async (kind) => {
    const loader = new THREE.TextureLoader();
    const [map, normalMap] = await Promise.all(['color', 'normal'].map((s) => loader.loadAsync(new URL(`./scan/${kind}-${s}.jpg`, import.meta.url).href)));
    map.colorSpace = THREE.SRGBColorSpace;
    for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
    scans.set(kind, { map, normalMap, mean: meanLuminance(map.image) });
  }));
  return loading;
}

/** Toon material options for a garden surface: scanned maps, tinted so it averages the brightness of `color`. */
export function scanned(kind, color, repeatX = 1, repeatY = 1) {
  const scan = scans.get(kind);
  const [map, normalMap] = [scan.map, scan.normalMap].map((t) => {
    const copy = t.clone();
    copy.repeat.set(repeatX, repeatY);
    return copy;
  });
  const tint = new THREE.Color(color);
  const lum = 0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b;
  // Half of the art-direction hue, at the gain that keeps the average brightness.
  const hue = tint.clone().multiplyScalar(1 / Math.max(lum, 1e-3)).lerp(new THREE.Color(1, 1, 1), 0.5);
  return { map, normalMap, color: hue.multiplyScalar(Math.min(3, lum / Math.max(scan.mean, 0.03))) };
}

// Which street materials get which detail: [kind, metres per tile, colour strength, relief strength].
function street(name) {
  if (/street-(sidewalk|curbs|lgutter)|pavers/.test(name)) return ['stone', 1.6, 0.55, 0.7];
  if (/apartment-pbr-plaster/.test(name)) return ['plaster', 2.4, 0.3, 0.8];
  if (/laundry-masonry/.test(name)) return ['stone', 1.2, 0.6, 1];
  return null;
}

/** Add scanned detail to the painted street materials. Call before their programs are compiled. */
export function installStreetScans(scene) {
  const done = new Set();
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (const material of [].concat(mesh.material)) {
      if (done.has(material) || !(material.isMeshToonMaterial || material.isMeshStandardMaterial) || material.transparent) continue;
      const pick = street(`${mesh.name} ${material.name}`);
      if (!pick) continue;
      done.add(material);
      const [kind, metres, tone, relief] = pick, scan = scans.get(kind);
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}|scan`;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        Object.assign(shader.uniforms, {
          uScanMap: { value: scan.map }, uScanNormal: { value: scan.normalMap },
          uScan: { value: new THREE.Vector4(1 / metres, tone, relief, 1 / Math.max(scan.mean, 0.03)) },
        });
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vScanAt;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            vec4 scanAt = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              scanAt = instanceMatrix * scanAt;
            #endif
            vScanAt = ( modelMatrix * scanAt ).xyz;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vScanAt;\nuniform sampler2D uScanMap, uScanNormal;\nuniform vec4 uScan;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 scanFace = normalize( cross( dFdx( vScanAt ), dFdy( vScanAt ) ) );
            vec3 scanT = abs( scanFace.y ) > 0.7 ? vec3( 1.0, 0.0, 0.0 ) : normalize( vec3( scanFace.z, 0.0, -scanFace.x ) );
            vec3 scanB = abs( scanFace.y ) > 0.7 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 );
            vec2 scanUv = vec2( dot( vScanAt, scanT ), dot( vScanAt, scanB ) ) * uScan.x;
            float scanLum = dot( texture2D( uScanMap, scanUv ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
            diffuseColor.rgb *= mix( 1.0, clamp( scanLum * uScan.w, 0.35, 1.9 ), uScan.y );`)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            vec3 scanN = texture2D( uScanNormal, scanUv ).xyz * 2.0 - 1.0;
            normal = normalize( normal + mat3( viewMatrix ) * ( scanT * scanN.x + scanB * scanN.y ) * uScan.z );`);
      };
      material.needsUpdate = true;
    }
  });
  return done.size;
}

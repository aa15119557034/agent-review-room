import * as THREE from 'three';

// 实验区（?lab=1）主街的沥青路面。原来的贴图和色斑都是一团团模糊的灰，近看像没对上焦。
// 这里重画颗粒（2 毫米一格），把色斑换成边缘清楚的浅色块，再加车轮压亮的四道、摊铺接缝和横向接缝。
// 不加贴图采样（路面已用满 16 个贴图位），凹凸从颗粒贴图的明暗推出来。`?road=old` 保留原来的。

const SIZE = 2048, TILE = 4; // the tile is 4 m, as before

/** Rolled aggregate: broken stones in a dark binder, with nothing blurred in between. */
function paintAsphalt(rng) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');
  g.fillStyle = '#7b7c80'; g.fillRect(0, 0, SIZE, SIZE);
  const stone = (x, y, r, fill) => {
    const turn = rng() * 6.283, sides = 5 + (rng() * 3 | 0), points = [];
    for (let i = 0; i < sides; i++) { const a = turn + i / sides * 6.283, d = r * (0.72 + 0.4 * rng()); points.push([Math.cos(a) * d, Math.sin(a) * d]); }
    for (const dx of x < r * 2 ? [0, SIZE] : x > SIZE - r * 2 ? [0, -SIZE] : [0]) for (const dy of y < r * 2 ? [0, SIZE] : y > SIZE - r * 2 ? [0, -SIZE] : [0]) {
      g.fillStyle = fill; g.beginPath();
      points.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](x + dx + a, y + dy + b));
      g.fill();
    }
  };
  // Gaps first, then stones from large to small. Greys run from cool to slightly warm.
  for (let i = 0; i < 9000; i++) stone(rng() * SIZE, rng() * SIZE, 2 + 2.6 * rng(), `rgba(74,75,82,${0.35 + 0.3 * rng()})`);
  for (const [count, low, high] of [[5200, 4.2, 6.6], [15000, 2.4, 4.2], [16000, 1.3, 2.4]]) {
    for (let i = 0; i < count; i++) {
      const v = 118 + 46 * rng() * rng() + 14 * rng(), warm = (rng() - 0.45) * 9;
      stone(rng() * SIZE, rng() * SIZE, low + (high - low) * rng(), `rgba(${v + warm | 0},${v + warm * 0.4 | 0},${v + 3 - warm * 0.5 | 0},${0.5 + 0.4 * rng()})`);
    }
  }
  for (let i = 0; i < 420; i++) stone(rng() * SIZE, rng() * SIZE, 2.4 + 2.6 * rng(), `rgba(196,194,190,${0.45 + 0.3 * rng()})`);
  return canvas;
}

/** `material` is the one the main street wears once every other step has had its turn. */
export function installLabRoad({ root, ctx }) {
  let mesh = null;
  root.traverse((o) => { if (o.isMesh && o.name === 'street-asphalt') mesh = o; });
  if (!mesh) return null;
  const material = mesh.material, position = mesh.geometry.attributes.position, place = new Float32Array(position.count * 2), p = new THREE.Vector3();
  // Across and along the main street, in metres. 99 across means another road.
  const home = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(home);
    const across = p.x - ctx.L.streetCenterX(p.z);
    place[i * 2] = p.z > 0.9 && Math.abs(across) < 4.7 ? across : 99;
    place[i * 2 + 1] = p.z;
  }
  mesh.geometry.setAttribute('roadAt', new THREE.BufferAttribute(place, 2));
  const map = new THREE.CanvasTexture(paintAsphalt(ctx.rng('lab-road')));
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 16;
  material.map = map;
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|lab-road`;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    if (shader.uniforms.uSurfaceMix) shader.uniforms.uSurfaceMix = { value: [0, 0.06, 0] };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 roadAt;\nvarying vec2 vRoadAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadAt = roadAt;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vRoadAt;
        float rdH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float rdN(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(rdH(i), rdH(i + vec2(1, 0)), f.x), mix(rdH(i + vec2(0, 1)), rdH(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 q = vWetLocal;
          float px = max(fwidth(q.x), fwidth(q.y));
          // Worn patches: two flat tones with a ragged but sharp edge, longer along the street.
          float n = rdN(q * vec2(.42, .16)) * .62 + rdN(q * vec2(1.7, .8) + 7.) * .26 + rdN(q * vec2(9., 6.)) * .12;
          float e = .012 + px * .25;
          float worn = smoothstep(.56 - e, .56 + e, n) - smoothstep(.40 + e, .40 - e, n);
          diffuseColor.rgb *= 1. + .045 * worn;
          float a = abs(vRoadAt.x);
          if (a < 3.3) {
            // Four strips polished by tyres.
            float track = max(1. - smoothstep(.12, .34, abs(a - .66)), 1. - smoothstep(.12, .34, abs(a - 2.02)));
            track *= .55 + .45 * rdN(vec2(a * 3., q.y * .35));
            diffuseColor.rgb *= 1. + .075 * track;
            // The road was laid in two passes: a tarred seam beside the centre line, one side a shade darker.
            float wobble = (rdN(vec2(q.y * 2.3, 3.)) - .5) * .03;
            float side = vRoadAt.x - .17 - wobble;
            diffuseColor.rgb *= side > 0. ? 1.018 : .975;
            float line = 1. - smoothstep(.009, .014 + px, abs(side));
            // Day joints across the street, every 26 m.
            float along = mod(q.y + 9. + (rdN(vec2(q.x * 3., 1.)) - .5) * .05, 26.) - 13.;
            line = max(line, 1. - smoothstep(.011, .017 + px, abs(along)));
            diffuseColor.rgb *= 1. - .34 * line * min(1., .02 / max(px, .001));
          }
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_MAP
        {
          // The stones stand a little proud: slope from the brightness of the aggregate, fading out with distance.
          float h = dot(sampledDiffuseColor.rgb, vec3(.3, .6, .1));
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1), size = max(length(dpx), length(dpy));
          vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * .012 * (1. - smoothstep(.004, .02, size));
          normal = normalize(abs(det) * normal - grad);
        }
        #endif`);
  };
  material.needsUpdate = true;
  return { material, texels: SIZE / TILE };
}

import { labUniforms } from './light-lab.js';
import { LOT, POND } from './garden.js';

// 实验区的天气（只在 ?lab=1 时安装）。风云雨雾尘雪和强度滑条沿用主世界的那套，这里补三样：
//   1 云层：原来阴雨天是一片平灰。改成两层扭曲噪声，朝太阳方向偏移采样得到受光面和背光面，薄处镶亮边
//     （思路来自 Guerrilla 的 Nubis 云，简化成单层二维，不做体积步进）；
//   2 水池：雨点涟漪和风浪（涟漪分层参考 Lagarde 的雨天系列）；
//   3 园子里朝上的面积雪、淋雨后变暗（主世界那套只管原有的街道和屋顶）；
//   4 天气变了就重拍一次玻璃和路面反射。

const FROM = '  if (cover > 0.0) {\n    // A lower, wind-driven layer on a curved sky.';
const TO = '  // Obliterate the hot solar disc';

const DECK = /* glsl */`  if (cover > 0.0) {
    // A flat ceiling seen from below: cells get small toward the horizon.
    vec2 p = d.xz / (max(d.y, 0.0) + 0.16) - uDeckMotion.xy;
    vec2 warp = vec2(fbm4(p * 1.3 + 3.1), fbm4(p * 1.3 + 11.7)) - 0.5;
    vec2 q = p * 2.3 + warp * 2.2;
    vec2 toSun = uSunDir.xz / max(length(uSunDir.xz), 1e-3) * 0.28;
    float n = fbm4(q) * 0.7 + fbm4(q * 3.4 + warp * 2.0) * 0.3;
    float n2 = fbm4(q + toSun) * 0.7 + fbm4((q + toSun) * 3.4 + warp * 2.0) * 0.3;
    float from = mix(0.78, 0.16, cover);
    float opacity = smoothstep(from, from + 0.2, n) * min(1.0, 4.0 * cover);
    float thick = smoothstep(from, from + 0.5, n);
    float lit = clamp(0.5 + (n - n2) * 4.5, 0.0, 1.0);
    float overcast = smoothstep(0.6, 0.95, cover);
    float shade = mix(1.3, 0.55, thick * (0.45 + 0.55 * overcast)) * mix(0.72, 1.28, lit) + 0.2 * horizon;
    vec3 cloud = base * shade;
    float mu = max(0.0, dot(d, uSunDir));
    cloud += uSunHalo * (mu * mu * mu * mu) * (1.0 - thick) * 1.1 * (1.0 - 0.7 * overcast);
    // Under a closed sky the gaps are a brighter higher sheet, not blue.
    float sheet = overcast * (0.75 + 0.25 * fbm2(p * 0.45 + 23.0));
    cl = mix(cl, vec4(base * (1.22 + 0.2 * horizon), 1.0), sheet);
    cl = mix(cl, vec4(cloud, 1.0), opacity);
    // Under a closed sky the horizon meets the haze colour, so far hills do not stand out as flat cut-outs.
    cl = mix(cl, vec4(base, 1.0), overcast * (1.0 - smoothstep(0.03, 0.42, d.y)));
  }
  // Fog and dust close in from the horizon, or far hills would read as flat cut-outs against blue sky.
  cl = mix(cl, vec4(base, 1.0), min(1.0, uDeckMotion.z * 1.5) * (1.0 - smoothstep(0.03, 0.5, d.y)));
`;

export function createLabWeather({ scene, station, worldBase, weather, live }) {
  const at = station.root.position;
  labUniforms.uLbLot.value.set(at.x + LOT.x0, at.z + LOT.z0, at.x + LOT.x1, at.z + LOT.z1);
  labUniforms.uLbPond.value.set(at.x + POND.x, at.z + POND.z, POND.rx, POND.rz);
  labUniforms.uLbGroundY.value = at.y + worldBase.garden.floor;
  const materials = new Set();
  scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isShaderMaterial) materials.add(m); });
  let patched = 0;
  for (const m of materials) {
    const a = m.fragmentShader.indexOf(FROM), b = m.fragmentShader.indexOf(TO);
    if (a < 0 || b < a) continue;
    m.fragmentShader = m.fragmentShader.slice(0, a) + DECK + m.fragmentShader.slice(b);
    m.needsUpdate = true;
    patched++;
  }
  if (!patched) throw new Error('Sky deck shader changed, cannot install experiment clouds');
  const water = worldBase.garden.water.material.uniforms;
  const look = () => ['cloud', 'rain', 'fog', 'dust', 'snow', 'wet'].map((k) => weather.state[k]);
  let shot = look();
  return {
    patched,
    update() {
      water.uRain.value = weather.state.rain;
      water.uWind.value = weather.state.wind;
      labUniforms.uLbWeather.value.set(weather.state.snow, weather.state.wet);
      const now = look();
      if (now.some((v, i) => Math.abs(v - shot[i]) > 0.2)) { shot = now; live?.capture(); worldBase.garden.water.userData.stale = true; }
    },
  };
}

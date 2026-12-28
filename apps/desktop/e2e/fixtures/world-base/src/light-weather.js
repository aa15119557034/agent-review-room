import { labUniforms } from './light-lab.js';
import { LOT, POND } from './garden.js';
import { materialUniforms } from './light-materials.js';
import { fxUniforms } from './fx-lab.js';

// 实验区的天气（只在 ?lab=1 时安装）。风云雨雾尘雪和强度滑条沿用主世界的那套，这里补三样：
//   1 云层：原来阴雨天是一片平灰。改成两层扭曲噪声，朝太阳方向偏移采样得到受光面和背光面，薄处镶亮边
//     （思路来自 Guerrilla 的 Nubis 云，简化成单层二维，不做体积步进）；
//   2 水池：雨点涟漪和风浪（涟漪分层参考 Lagarde 的雨天系列）；
//   3 园子里朝上的面积雪、淋雨后变暗（主世界那套只管原有的街道和屋顶）；
//   4 天气变了就重拍一次玻璃和路面反射。

const FROM = '  if (cover > 0.0) {\n    // A lower, wind-driven layer on a curved sky.';
const TO = '  // Obliterate the hot solar disc';

// 原来的云（烘焙的积云贴图和噪声云层）按江浩的要求先去掉，第二批换手绘风天幕层。
// 现在只让天色随天气变：阴天合成一层平的灰幕，雾和尘从地平线合拢。
const DECK = /* glsl */`  if (cover > 0.0) {
    cl = mix(cl, vec4(base * (1.1 + 0.2 * horizon), 1.0), smoothstep(0.3, 0.95, cover));
  }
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
  let fxWet, applied;
  return {
    patched,
    update() {
      water.uRain.value = weather.state.rain;
      water.uWind.value = weather.state.wind;
      labUniforms.uLbWeather.value.set(weather.state.snow, weather.state.wet);
      // 晴天干路没有倒影，下雨后才反光。
      const wet = Math.min(1, weather.state.wet * 1.3);
      materialUniforms.uMatWet.value = wet;
      materialUniforms.uMatSky.value = worldBase.island.U.uSkyMid.value; // Vector3, shared with the sky
      const road = station.wetRoad?.uniforms?.uWetEnabled;
      if (road) road.value = wet * 0.65; // 湿沥青不是整面镜子
      if (fxWet === undefined) fxWet = fxUniforms.uFxWet.value;
      else if (fxUniforms.uFxWet.value !== applied) fxWet = fxUniforms.uFxWet.value > 0 ? 1 : 0; // V key
      applied = fxUniforms.uFxWet.value = fxWet * wet;
      const now = look();
      if (now.some((v, i) => Math.abs(v - shot[i]) > 0.2)) { shot = now; live?.capture(); worldBase.garden.water.userData.stale = true; }
    },
  };
}

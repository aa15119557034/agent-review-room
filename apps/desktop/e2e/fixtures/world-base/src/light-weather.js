import { labUniforms, tintSunBounce } from './light-lab.js';
import { LOT, POND } from './garden.js';
import { materialUniforms } from './light-materials.js';
import { fxUniforms } from './fx-lab.js';

// 实验区的天气（只在 ?lab=1 时安装）。风云雨雾尘雪和强度滑条沿用主世界的那套，云和天色在 light-sky.js，这里补三样：
//   1 水池：雨点涟漪和风浪（涟漪分层参考 Lagarde 的雨天系列）；
//   2 园子里朝上的面积雪、淋雨后变暗（主世界那套只管原有的街道和屋顶）；
//   3 天气变了就重拍玻璃、路面和水池的反射，每六帧拍一个面；渐变途中只拍离人近的那一组（街面或水池），最多约十秒一轮，停下来后近的先补一轮，约四秒后再补远的那组。

const REST = 240; // steady frames before the far group follows
const ROUND = 600; // frames between two rounds of reflections while the weather is changing

export function createLabWeather({ station, worldBase, weather, shots, sun }) {
  const at = station.root.position;
  labUniforms.uLbLot.value.set(at.x + LOT.x0, at.z + LOT.z0, at.x + LOT.x1, at.z + LOT.z1);
  labUniforms.uLbPond.value.set(at.x + POND.x, at.z + POND.z, POND.rx, POND.rz);
  labUniforms.uLbGroundY.value = at.y + worldBase.garden.floor;
  const water = worldBase.garden.water.material.uniforms;
  const look = () => ['cloud', 'rain', 'fog', 'dust', 'snow', 'wet'].map((k) => weather.state[k]);
  const follow = (group) => { if (worldBase.quality?.follow !== false) shots.start(group); };
  let shot = look(), last = shot, still = 0, since = ROUND, pending = false, far = ''; // pending: the change is not over; far: the group that still shows the old weather
  let fxWet, applied;
  return {
    update() {
      const { looks, period } = worldBase.lab.sky;
      worldBase.lab.colour?.update(period, Math.min(1, looks.rain + looks.storm + 0.6 * looks.overcast + 0.4 * (looks.snow + looks.mist)), worldBase.lab.sky.fill, weather.state.snow);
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
      // The fog already carries the light of the open air; the beams only add what shines through the crowns.
      worldBase.lab.beams?.update(worldBase.lab.sky.air * (worldBase.lab.air ? (1 - 0.6 * weather.state.fog) * (1 - 0.5 * period.night * weather.state.fog) : 1));
      worldBase.lab.rain?.update();
      worldBase.lab.snow?.update();
      worldBase.lab.air?.update();
      fxUniforms.uFxRain.value.set(weather.state.rain, weather.state.time, weather.state.gust);
      tintSunBounce(sun.color, sun.intensity);
      const now = look();
      const off = (from, by) => now.some((v, i) => Math.abs(v - from[i]) > by);
      still = off(last, 1e-4) ? 0 : still + 1;
      last = now;
      since++;
      // Fading: a new round now and then. Settled: one more if the last one missed the end of the change.
      const eye = worldBase.camera.position, near = Math.hypot(eye.x - at.x - POND.x, eye.z - at.z - POND.z) < 10 ? 'pond' : 'street';
      if (far && still > REST) { follow(far); far = ''; }
      else if (still === 3 && pending || still === 10 && off(shot, 0.02)) { pending = false; far = near === 'pond' ? 'street' : 'pond'; shot = now; since = 0; follow(near); }
      else if (off(shot, 0.2) && since > ROUND) { pending = true; shot = now; since = 0; follow(near); }
      if (!worldBase.lab.sky.volume?.rushing) shots.step(); // reflect the new sky, and not in the same frames
    },
  };
}

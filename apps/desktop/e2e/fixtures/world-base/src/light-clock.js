import * as THREE from 'three';
import { U, ENV, applyEnv } from '../upstream/petalwake/src/core/ctx.js';
import { applySkyLook } from './island.js';
import { labUniforms } from './light-lab.js';

// 实验区的时间轴：在下午、傍晚、夜里三套已有的天色和灯光参数之间按钟点插值，
// 太阳按钟点走一条弧线（夜里换成月亮）。烘焙结果与时间无关，这里只改颜色、方向和强度。
// 局限：岛上地形的阴影贴图仍是载入时那一个太阳方向，只有站区的实时阴影跟着走。

const KEYS = [
  // hour, preset, lamp strength, indirect scale
  [0, 'night', 8, 0.62], [4.8, 'night', 8, 0.62], [6.2, 'evening', 2.5, 0.9], [9, 'afternoon', 0.4, 1],
  [15.5, 'afternoon', 0.4, 1], [17.3, 'evening', 2.5, 1], [19.2, 'night', 7, 0.7], [24, 'night', 8, 0.62],
];
const PERIOD = { afternoon: 'day', evening: 'dusk', night: 'night' };
const LIGHTS = {
  afternoon: { sun: [0xfff8f0, 1.8], fill: [0xcfe0ff, 0xa89c94, 1.05] },
  evening: { sun: [0xffb367, 4.45], fill: [0xa6b4e8, 0x80758e, 1.42] },
  night: { sun: [0x9abaff, 0.38], fill: [0x789bdf, 0x3b405c, 0.62] },
};

const mix = (a, b, t) => {
  if (typeof a === 'number') return a + ((b ?? a) - a) * t;
  if (Array.isArray(a)) return a.map((v, i) => mix(v, b?.[i], t));
  if (a && typeof a === 'object') return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, mix(v, b?.[k], t)]));
  return a;
};
const colour = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);

export async function createClock({ renderer, sun, skyFill, island }) {
  const json = async (name) => (await fetch(new URL(name, import.meta.url))).json();
  const [evening, night, sky] = await Promise.all([json('./evening.json'), json('./night.json'), json('./sky.json')]);
  const env = { afternoon: { ...ENV.afternoon }, evening: evening.env, night: night.env };
  const skies = { afternoon: sky.afternoon, evening: sky.evening, night: night.sky };

  return (hour) => {
    const h = ((hour % 24) + 24) % 24;
    const i = Math.max(0, KEYS.findIndex((k, n) => n > 0 && h <= k[0]) - 1);
    const [h0, p0, lamp0, amb0] = KEYS[i], [h1, p1, lamp1, amb1] = KEYS[i + 1];
    const t = THREE.MathUtils.smoothstep(h, h0, h1);

    ENV.lab = mix(env[p0], env[p1], t);
    applyEnv('lab');
    applySkyLook(mix(skies[p0], skies[p1], t));

    const a = LIGHTS[p0], b = LIGHTS[p1];
    sun.color.copy(colour(a.sun[0], b.sun[0], t));
    sun.intensity = mix(a.sun[1], b.sun[1], t);
    skyFill.color.copy(colour(a.fill[0], b.fill[0], t));
    skyFill.groundColor.copy(colour(a.fill[1], b.fill[1], t));
    skyFill.intensity = mix(a.fill[2], b.fill[2], t);
    labUniforms.uLbLamp.value = mix(lamp0, lamp1, t);
    labUniforms.uLbAmb.value = mix(amb0, amb1, t);

    // Sun from 6 to 18 (azimuth from +z toward +x, so east is 90°); otherwise the moon.
    const day = h > 6 && h < 18;
    const elev = THREE.MathUtils.degToRad(day ? Math.max(6, 62 * Math.sin(Math.PI * (h - 6) / 12)) : 35);
    const az = THREE.MathUtils.degToRad(day ? 90 - (h - 6) * 15 : 280);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
    U.uSunDir.value.copy(dir);
    // The street key clears the roofline, as in the evening preset.
    if (dir.y < Math.sin(0.33)) dir.set(dir.x, Math.hypot(dir.x, dir.z) * Math.tan(0.33), dir.z).normalize();
    sun.position.copy(dir).multiplyScalar(160).add(sun.target.position);
    renderer.shadowMap.needsUpdate = true;
    // The painted beam belongs to one sun angle: fade it out two hours either side of the evening preset.
    const beam = 1 - THREE.MathUtils.smoothstep(Math.abs(h - 17.3), 0.3, 1.8);
    island.rebakeClouds();
    const period = { day: 0, dusk: 0, night: 0 };
    period[PERIOD[p0]] += 1 - t;
    period[PERIOD[p1]] += t;
    return { hour: h, from: p0, to: p1, t: +t.toFixed(2), period, beam };
  };
}

/** Turns the layers on and binds the experiment keys: B compares with the old look, [ and ] move the clock by half an hour. */
export function installLabControls(lab) {
  const { uLbSky, uLbLamp, uLbAmb } = lab.uniforms;
  let hour = 17.3, on = true, kept = [1, 2.5, 1];
  const { uLbBounce } = lab.uniforms;
  uLbSky.value = 1;
  uLbLamp.value = 2.5;
  uLbBounce.value = 1;
  const show = () => {
    if (on) return;
    kept = [uLbSky.value, uLbLamp.value, uLbAmb.value];
    uLbSky.value = 0; uLbLamp.value = 0; uLbAmb.value = 1; uLbBounce.value = 0;
  };
  const go = (value) => {
    hour = ((value % 24) + 24) % 24;
    lab.setHour(hour);
    uLbSky.value = 1;
    uLbBounce.value = 1;
    show();
  };
  lab.go = () => go(hour);
  go(hour);
  const requested = new URLSearchParams(location.search).get('hour');
  if (requested !== null && Number.isFinite(Number(requested))) go(Number(requested));
  addEventListener('keydown', (event) => {
    if (event.code === 'BracketLeft') go(hour - 0.5);
    else if (event.code === 'BracketRight') go(hour + 0.5);
    else if (event.code === 'KeyB') {
      if (on) { on = false; show(); } else { on = true; [uLbSky.value, uLbLamp.value, uLbAmb.value] = kept; uLbBounce.value = 1; }
    }
  });
}

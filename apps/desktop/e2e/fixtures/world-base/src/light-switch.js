import { labUniforms } from './light-lab.js';

// 实验区的总开关（`L` 键或 `?lamps=0`）：把灯和发光物全部关掉，只留太阳/月亮和天光。
// 夜里应当几乎全黑，白天基本不受影响。

/** How much of the sky fill and unlit paint survives at night with everything off. */
const NIGHT_FILL = 0.1, NIGHT_PAINT = 0.05, ROOM_DAY = 0.45, ROOM_NIGHT = 0.05;

export function createLampSwitch({ scene, sun, skyFill, island }) {
  const sky = new Set();
  island.root.traverse((o) => sky.add(o));
  const emissive = new Map(), painted = new Map(), pools = [], lights = [];
  scene.traverse((o) => {
    if (o.isLight && o !== sun && o !== skyFill && !o.isHemisphereLight && !o.isAmbientLight) lights.push(o);
    if (sky.has(o)) return;
    for (const m of [].concat(o.material || [])) {
      if (m.emissive) { if (!emissive.has(m)) emissive.set(m, m.emissiveIntensity); }
      else if (m.blending === 2 /* THREE.AdditiveBlending */) pools.push(o);
      else if (m.isMeshBasicMaterial && m.colorWrite && !painted.has(m)) painted.set(m, m.color.clone());
    }
  });
  let on = true, night = 0;
  const hidden = new Map();
  const lit = lights.map((l) => l.intensity);
  const apply = () => {
    for (const [m, k] of emissive) m.emissiveIntensity = on ? k : 0;
    // Unlit paint (signs, posters, window cards) follows the daylight instead of glowing all night.
    for (const [m, c] of painted) m.color.copy(c).multiplyScalar(on ? 1 : 1 - (1 - NIGHT_PAINT) * night);
    lights.forEach((l, i) => { l.intensity = on ? lit[i] : 0; });
    for (const o of pools) {
      if (!on && !hidden.has(o)) { hidden.set(o, o.visible); o.visible = false; }
    }
    if (on) { for (const [o, v] of hidden) o.visible = v; hidden.clear(); }
    labUniforms.uLbRoom.value = on ? 1 : ROOM_DAY + (ROOM_NIGHT - ROOM_DAY) * night;
  };
  return {
    stats: { emissive: emissive.size, painted: painted.size, pools: pools.length, lights: lights.length },
    get on() { return on; },
    set(value) { on = value; apply(); },
    /** Call after the clock has set this hour's lamp and fill strengths. */
    afterClock(hour) {
      night = Math.max(0, Math.min(1, Math.max(6.5 - hour, hour - 17.5) / 1.5));
      apply();
      if (on) return;
      labUniforms.uLbLamp.value = 0;
      labUniforms.uLbAmb.value *= 1 - (1 - NIGHT_FILL) * night;
    },
  };
}

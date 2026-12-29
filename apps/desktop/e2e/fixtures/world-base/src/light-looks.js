// Which sky the lab shows for the weather sliders (light-sky.js paints it). No three.js here, so node can check it.
// Shape of the volume clouds, per look in light-sky.json (explained there).
export const CLOUD_KEYS = ['cover', 'size', 'base', 'top', 'density', 'detail', 'tower', 'cirrus', 'ambient', 'relief', 'heap'];

export const LOOKS = ['clear', 'breeze', 'overcast', 'mist', 'dust', 'snow', 'rain', 'storm'];

const smoothstep = (x, lo, hi) => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Share of each look for the current weather. Later entries cover the earlier ones, so the shares sum to one. */
export function lookWeights(s) {
  const amount = {
    breeze: smoothstep(s.cloud, 0.04, 0.2),
    overcast: smoothstep(s.cloud, 0.35, 0.8),
    mist: smoothstep(s.fog, 0.4, 0.85),
    dust: smoothstep(s.dust, 0.1, 0.7),
    snow: smoothstep(s.snowfall, 0.04, 0.4),
    rain: smoothstep(s.rain, 0.02, 0.28),
    storm: smoothstep(s.rain, 0.86, 0.99) * smoothstep(s.wind, 0.66, 0.9),
  };
  const out = { clear: 1 };
  for (const name of LOOKS.slice(1)) {
    for (const key in out) out[key] *= 1 - amount[name];
    out[name] = amount[name];
  }
  return out;
}

/** Moves the shown shares towards the weather's, over a few seconds. dt = 0 takes them at once (presets set instantly, a new hour). */
export function easeLooks(shown, target, dt) {
  if (!shown || dt === 0) return { ...target };
  const k = 1 - Math.exp(-dt * 0.7);
  return Object.fromEntries(LOOKS.map((name) => [name, shown[name] + (target[name] - shown[name]) * k]));
}

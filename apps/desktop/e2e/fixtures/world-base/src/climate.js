// One simulation clock drives air, accumulated water, footprints and sound.
// Values are artistic 0–1 controls. Surface time is accelerated for a short walk.
export const seasons = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
export const presets = {
  clear:  ['晴朗',   0, 0, 0, 0, 0, 0],
  breeze: ['海风',   0, 0, .08, 0, .71, .2],
  cloudy: ['阴天',   0, 0, .16, 0, .27, .87],
  mist:   ['海雾',   0, 0, .86, 0, .14, .54],
  drizzle:['细雨',   .19, 0, .18, 0, .16, .49],
  rain:   ['阵雨',   .53, 0, .26, 0, .41, .78],
  downpour:['大雨', .85, 0, .38, 0, .63, .95],
  storm:  ['雷暴',   1, 0, .44, 0, .94, 1],
  dust:   ['扬尘',   0, 0, .12, .92, .86, .31],
  sleet:  ['雨夹雪', .39, .38, .24, 0, .37, .76],
  snow:   ['飘雪',   0, .55, .19, 0, .17, .46],
  blizzard:['暴雪', 0, 1, .64, 0, .85, .92],
  frost:  ['冰霜',   0, 0, .12, 0, .08, .12],
  thaw:   ['雪融',   0, 0, .23, 0, .24, .29],
};
const axes = ['rain','snowfall','fog','dust','wind','cloud'];
const fronts = {
  spring: ['breeze','drizzle','rain','mist','clear'],
  summer: ['clear','breeze','cloudy','storm','downpour','clear'],
  autumn: ['mist','clear','dust','breeze','rain'],
  winter: ['frost','snow','blizzard','sleet','thaw','clear'],
};
const clamp = x => Math.max(0, Math.min(1, x));
const approach = (a, b, k) => Math.abs(a - b) < .0002 ? b : a + (b - a) * k;
export function climate() {
  const base = { rain: 0, snowfall: 0, fog: 0, dust: 0, wind: 0, cloud: 0, bearing: 28 };
  const target = { ...base, season: 'spring', preset: 'clear', auto: false };
  const state = { ...target, time: 0, outdoor: 1, snow: 0, wet: 0, ice: 0, sediment: 0, gust: 0,
    flash: 0, thunder: 0, temperature: 16, drift: 0, dx: 0, dz: 0, weights: [1, 0, 0, 0] };
  let nextFront = 0, nextBolt = 0, beat = 0, front = 0;
  function set(change, instant = false) {
    if (change.season !== undefined && !Object.hasOwn(seasons, change.season)) throw Error('Unknown season');
    if (change.preset !== undefined && !Object.hasOwn(presets, change.preset)) throw Error('Unknown weather');
    for (const k of [...axes, 'bearing']) {
      if (change[k] !== undefined && !Number.isFinite(change[k])) throw Error('Invalid weather setting ' + k);
    }
    if (change.season !== undefined) {
      target.season = change.season;
      front = 0;
    }
    if (change.preset !== undefined) {
      target.preset = change.preset;
      // Select thaw directly on a dry day to preview the end of a snowstorm.
      if (change.preset === 'thaw' && !state.snow && !state.ice) {
        state.snow = .84;
        state.ice = .68;
      }
      axes.forEach((k, i) => { target[k] = presets[change.preset][i + 1]; });
      if (target.preset === 'storm') nextBolt = state.time + 2.6;
    }
    for (const k of [...axes, 'bearing']) {
      if (change[k] === undefined) continue;
      target[k] = k === 'bearing' ? (change[k] % 360 + 360) % 360 : clamp(change[k]);
      if (k !== 'bearing') target.preset = 'custom';
    }
    if (change.auto !== undefined) target.auto = change.auto;
    nextFront = state.time + 45;
    if (instant) {
      Object.assign(state, target);
      const frost = target.preset === 'frost', thaw = target.preset === 'thaw';
      state.sediment = target.dust * (1 - target.rain);
      state.snow = thaw ? .84 : frost ? .22 : Math.min(1, 1.28 * target.snowfall);
      state.ice = frost ? 1 : thaw ? .68 : target.snowfall * .6;
      state.wet = Math.max(Math.sqrt(target.rain), state.ice * .3);
      beat = 0;
      state.flash = 0;
      state.weights = Object.keys(seasons).map(k => +(k === target.season));
      update(0);
    }
  }
  function update(dt) {
    const s = state;
    s.time += dt;
    if (target.auto && s.time >= nextFront) {
      const plan = fronts[target.season];
      set({ preset: plan[front++ % plan.length], bearing: target.bearing + 51 });
    }
    s.auto = target.auto;
    s.season = target.season;
    s.preset = target.preset;
    const k = 1 - Math.exp(-dt * (target.auto ? .38 : 1.4));
    for (const key of axes) s[key] = approach(s[key], target[key], k);
    const turn = (target.bearing - s.bearing + 540) % 360 - 180;
    s.bearing = (s.bearing + turn * k + 360) % 360;
    s.dx = Math.sin(s.bearing * Math.PI / 180);
    s.dz = Math.cos(s.bearing * Math.PI / 180);
    s.gust = s.wind * (.8 + .13 * Math.sin(1.79 * s.time) + .07 * Math.sin(4.31 * s.time + .6));
    s.drift += s.gust * dt;
    const w = s.weights;
    Object.keys(seasons).forEach((name, i) => { w[i] = approach(w[i], +(name === target.season), k); });
    const thaw = s.preset === 'thaw', frost = s.preset === 'frost';
    let temp = w[0] * 16 + w[1] * 29 + w[2] * 11 - w[3] * 4 - s.rain * 3 - s.cloud * 2;
    if (s.snowfall > .01) temp = Math.min(temp, 1 - s.snowfall * 9);
    if (frost) temp = -9;
    if (thaw) temp = 8;
    s.temperature = temp;
    // Meltwater enters the puddles first. Ice needs moisture and cold.
    const heat = clamp(temp / 10), cold = clamp(-temp / 6);
    const melted = Math.min(s.snow, dt * (heat * .083 + s.rain * .043));
    const released = Math.min(s.ice, dt * .16 * heat);
    s.snow = clamp(s.snow + dt * s.snowfall * (.044 + cold * .105) - melted);
    const freeze = Math.min(s.wet, dt * cold * .086, 1 - s.ice);
    s.ice = clamp(s.ice + freeze + dt * cold * (frost ? .17 : s.snow * .039) - released);
    const soak = s.rain * (.32 - .12 * s.wet);
    const dry = (.006 + .026 * heat + .016 * s.gust) * (1 - s.fog) * (1 - s.rain);
    s.wet = clamp(s.wet + released * .66 + melted * .85 - freeze + dt * (soak - dry));
    // Fine dust takes time to settle. Moisture binds and removes it.
    const deposit = s.dust * (1 - s.wet) * (1 - s.snow) * .18;
    s.sediment = clamp(s.sediment + dt * (deposit - .03 - .81 * s.rain - .21 * s.wet - .16 * s.snow));
    if (s.preset === 'storm' && s.rain > .55 && s.time >= nextBolt) {
      s.thunder++;
      beat = s.time;
      nextBolt = beat + 8 + 5 * (1 + Math.sin(s.thunder * 7.13));
    }
    const t = s.time - beat;
    s.flash = beat && s.preset === 'storm' ? Math.exp(-t * 5) * (.8 + .2 * Math.cos(25 * t)) : 0;
    return s;
  }
  set({}, true);
  return { state, target, set, update };
}

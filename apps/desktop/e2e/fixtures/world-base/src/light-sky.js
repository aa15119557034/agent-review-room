import { startingQuality } from './quality.js';
import * as THREE from 'three';
import { streetBeamK } from './wet-road.js';
import { createCloudVolume } from './light-clouds.js';
import { CLOUD_KEYS, LOOKS, easeLooks, lookWeights } from './light-looks.js';

// 实验区的天空（只在 ?lab=1 时安装）：天幕云层，加上每种天气一套的天色、阳光和环境光。
// 云形默认来自体积云（light-clouds.js）。`?clouds=painted` 换成五张画好的底稿（src/sky-paint/，
// 由 scripts/bake-sky-paint.py 从 Poly Haven 的 CC0 天空照片画成）。`?cloudres=2048` 降低体积云的分辨率。
// 两者都只存明暗、不透明度和厚薄；颜色全部来自 light-sky.json，按天气和早晚混合。
// 上好色的结果画进一张天空贴图，天空、海面、玻璃和水池倒影都读这一张；只在颜色、阳光或天气变了时重画。

const COLOURS = ['lit', 'anti', 'shade', 'bleed', 'zenith', 'horizon'];

const LOOKUP_FROM = '  // manual gradients avoid the seam';
const LOOKUP_TO = '  // Obliterate the hot solar disc';
// uDeckMotion.x turns the sheet with the wind.
const LOOKUP = /* glsl */`  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
  uv.x += uDeckMotion.x;
  vec4 cl = textureGrad(uCloudTex, uv, dx, dy);
  float horizon = 1.0 - smoothstep(0.0, 0.55, d.y);
  vec3 base = uDeckColor.rgb;
`;

/** The sky, sea and river shaders share one cloud lookup: drop its noise deck, keep haze and lightning. */
function patchLookups(scene) {
  const seen = new Set();
  let patched = 0;
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (!m.isShaderMaterial || seen.has(m)) continue;
      seen.add(m);
      const a = m.fragmentShader.indexOf(LOOKUP_FROM), b = m.fragmentShader.indexOf(LOOKUP_TO);
      if (a < 0 || b < a) continue;
      m.fragmentShader = m.fragmentShader.slice(0, a) + LOOKUP + m.fragmentShader.slice(b);
      m.needsUpdate = true;
      patched++;
    }
  });
  if (!patched) throw new Error('Cloud lookup shader changed, cannot install the painted sky');
  return patched;
}

const PAINT = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tA, tB;
uniform float uMix, uTurn, uLow, uRim;
uniform vec3 uLit, uAnti, uShade, uBleed, uHorizon, uHalo, uSun;
vec3 sheet(vec2 uv){ return mix(texture2D(tA, uv).rgb, texture2D(tB, uv).rgb, uMix); }
void main(){
  float el = vUv.y * vUv.y * 1.5707963, az = (vUv.x - uTurn - 0.5) * 6.2831853;
  vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  vec3 s = sheet(vUv);
  // The sheets are lit from above. Under a low sun, thicker cloud towards the sun shades this spot.
  float sunAz = atan(uSun.z, uSun.x), turn = sin(sunAz - az);
  float ahead = sheet(vUv + vec2(sign(turn) * 0.006 * min(abs(turn) * 2.0, 1.0), -0.012)).b;
  float light = clamp(s.r + (s.b - ahead) * 1.6 * uLow, 0.0, 1.0);
  float mu = max(dot(d, uSun), 0.0);
  float side = smoothstep(-0.7, 0.8, dot(normalize(d.xz + 1e-4), normalize(uSun.xz + 1e-4)));
  vec3 lit = mix(uAnti, uLit, side);
  // Light that has wandered through the cloud comes out coloured where lit turns to shade, most on the sun's side.
  vec3 col = mix(uShade, lit, light) + uBleed * (4.0 * light * (1.0 - light)) * mix(0.45, 1.0, side);
  // Thin edges let the light through, brightest around the sun.
  float edge = s.g * (1.0 - smoothstep(0.35, 0.95, s.b));
  col += uHalo * uRim * (edge * (0.10 + 0.9 * pow(mu, 6.0)) + 0.25 * pow(mu, 24.0));
  // Distant clouds sink into the horizon colour.
  float far = exp(-el * 6.0);
  col = mix(col, uHorizon, 0.85 * far);
  float a = s.g * mix(1.0, smoothstep(0.0, 0.06, el), 0.35);
  gl_FragColor = vec4(col * a, a);
}`;

export async function createLabSky({ renderer, scene, island, worldBase, weather, sun, fill }) {
  const read = (path) => new URL(path, import.meta.url).href;
  const table = await (await fetch(read('./light-sky.json'))).json();
  const query = new URLSearchParams(location.search);
  const volume = query.get('clouds') === 'painted' ? null
    : createCloudVolume(renderer, { 1024: 1024, 2048: 2048 }[query.get('cloudres') ?? startingQuality().values.clouds] ?? 4096);
  const loader = new THREE.TextureLoader();
  const names = volume ? [] : [...new Set(LOOKS.map((name) => table[name].sheet))];
  const sheets = Object.fromEntries(await Promise.all(names.map(async (name) => {
    const texture = await loader.loadAsync(read(`./sky-paint/${name}.jpg`));
    texture.colorSpace = THREE.NoColorSpace; // light, opacity and thickness, not colour
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    return [name, texture];
  })));
  const patched = patchLookups(scene);

  const target = new THREE.WebGLRenderTarget(4096, 1024, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8,
  });
  target.texture.wrapS = THREE.RepeatWrapping;
  const vec = () => new THREE.Vector3();
  const u = {
    tA: { value: null }, tB: { value: null }, uMix: { value: 0 }, uTurn: { value: 0 }, uLow: { value: 0 }, uRim: { value: 1 },
    uLit: { value: vec() }, uAnti: { value: vec() }, uShade: { value: vec() }, uBleed: { value: vec() }, uHorizon: { value: vec() }, uHalo: { value: vec() }, uSun: { value: vec() },
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: u, fragmentShader: PAINT, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  }));
  quad.frustumCulled = false;
  const stage = new THREE.Scene().add(quad), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let painted = null, paints = 0;
  function paint(dt) {
    const key = [u.tA.value.id, u.tB.value.id, volume ? Math.floor(u.uMix.value * 24) / 24 : u.uMix.value, u.uLow.value, u.uRim.value, u.uTurn.value * 0.2,
      ...['uLit', 'uAnti', 'uShade', 'uBleed', 'uHorizon', 'uHalo', 'uSun'].flatMap((name) => u[name].value.toArray())];
    if (painted && key.every((v, i) => Math.abs(v - painted[i]) < 0.0005)) return;
    if (painted && dt > 0 && worldBase.lab.shots?.due) return; // next frame, a reflection is drawn in this one
    painted = key;
    paints++;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(stage, eye);
    renderer.setRenderTarget(before);
  }
  island.sky.cloudTex.value = target.texture;

  const U = island.U;
  const period = { day: 0, dusk: 1, night: 0 };
  const now = Object.fromEntries(COLOURS.map((name) => [name, vec()]));
  const tint = vec(), c = vec(), haze = worldBase.look.pipeline.finalMat.uniforms.uLandHaze.value;
  const shape = Object.fromEntries(CLOUD_KEYS.map((key) => [key, 0])), sheetSun = vec();
  let turn = 0, beam = 1;
  const lab = { table, patched, volume, looks: null, fill: 1, sun: 1, air: 0, period, get paints() { return paints; }, setHour(clock) { Object.assign(period, clock.period); beam = clock.beam; } };

  // Runs in place of the weather's own sky tinting. clear = this hour's values without any weather.
  weather.setSkyPainter((dt, clear, air) => {
    const s = weather.state, looks = lab.looks = easeLooks(lab.looks, lookWeights(s), dt);
    const sum = { sun: 0, fill: 0, rim: 0, air: 0 };
    tint.set(0, 0, 0);
    for (const name of COLOURS) now[name].set(0, 0, 0);
    let painting = 0; // share of the looks that bring their own sky
    for (const name of LOOKS) {
      const look = table[name], w = looks[name];
      if (!w) continue;
      for (const key in sum) sum[key] += look[key] * w;
      tint.add(c.fromArray(look.tint ?? [1, 1, 1]).multiplyScalar(w));
      for (const part in period) {
        const k = w * period[part], set = look[part];
        if (!k) continue;
        for (const colour of ['lit', 'anti', 'shade']) now[colour].addScaledVector(c.fromArray(set[colour] ?? set.lit), k);
        if (set.bleed) now.bleed.addScaledVector(c.fromArray(set.bleed), k);
        if (!set.zenith) continue;
        now.zenith.addScaledVector(c.fromArray(set.zenith), k);
        now.horizon.addScaledVector(c.fromArray(set.horizon), k);
        painting += k;
      }
    }
    lab.air = sum.air;
    lab.fill = sum.fill * (1 - 0.45 * period.night);
    lab.sun = sum.sun;
    streetBeamK.value = beam * sum.sun; // the painted sun patch on the road needs a sun
    const flash = weather.uniforms.uClimateFx.value.x;

    // Sky gradient: the clear sky gives way to the look's own.
    const blend = (key, own) => {
      const v = U[key].value, b = clear.base[key];
      v.copy(b);
      v.x = b.x * (1 - painting) + own.x;
      v.y = b.y * (1 - painting) + own.y;
      v.z = b.z * (1 - painting) + own.z;
    };
    blend('uSkyZenith', now.zenith);
    blend('uSkyMid', c.copy(now.zenith).lerp(now.horizon, 0.45));
    for (const key of ['uSkyHorizon', 'uSkyP0', 'uSkyP1', 'uSkyP4']) blend(key, now.horizon);

    // Direct light, sky light and lightning.
    const night = period.night, bolt = flash * (1 + 1.4 * night);
    const direct = sum.sun;
    U.uSunColor.value.copy(clear.base.uSunColor).multiplyScalar(direct);
    U.uSunHalo.value.copy(clear.base.uSunHalo).multiplyScalar(Math.min(1, direct * 1.4));
    sun.color.copy(clear.sunColor).multiplyScalar(direct);
    const lift = sum.fill * (1 + 0.12 * s.snow);
    tint.multiplyScalar(lift);
    tint.x += 0.7 * bolt; tint.y += 0.85 * bolt; tint.z += bolt;
    U.uAmbSky.value.copy(clear.base.uAmbSky).multiply(tint);
    // The open ground takes this colour directly: under cloud it is grey, not blue.
    { const v = U.uAmbSky.value, y = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z, k = painting * 0.6; v.set(v.x + (y - v.x) * k, v.y + (y - v.y) * k, v.z + (y * 1.08 - v.z) * k); }
    U.uAmbGround.value.copy(clear.base.uAmbGround).multiply(tint).multiplyScalar(1 + 0.38 * s.snow);
    // An overcast sky is grey, so its light is too: take most of the clear sky's blue out of the fill.
    const grey = painting * 0.7, f = clear.fillColor, y = 0.2126 * f.r + 0.7152 * f.g + 0.0722 * f.b;
    fill.color.setRGB((f.r + (y - f.r) * grey) * tint.x, (f.g + (y - f.g) * grey) * tint.y, (f.b + (y - f.b) * grey) * tint.z);
    fill.groundColor.copy(clear.bounce).multiplyScalar(1 + 0.38 * s.snow);
    fill.groundColor.r *= tint.x; fill.groundColor.g *= tint.y; fill.groundColor.b *= tint.z;

    // Haze in the air and over the far hills takes the horizon colour.
    const horizon = c.copy(now.horizon);
    horizon.x += U.uSkyP1.value.x * (1 - painting); horizon.y += U.uSkyP1.value.y * (1 - painting); horizon.z += U.uSkyP1.value.z * (1 - painting);
    const fog = s.fog, dust = s.dust * (1 - s.rain);
    air(horizon.x + 0.12 * flash, horizon.y + 0.145 * flash, horizon.z + 0.2 * flash,
      (worldBase.lab.air ? 0 : 0.02 * fog * fog + 0.013 * dust) + 0.0065 * s.snowfall + 0.0022 * s.rain, 74 - 40 * fog - 22 * dust);
    const top = Math.max(horizon.x, horizon.y, horizon.z, 1e-3);
    haze.x = horizon.x / top; haze.y = horizon.y / top; haze.z = horizon.z / top;

    // Clouds.
    turn = (turn - dt * (0.00004 + 0.0007 * s.gust) * (s.dx < 0 ? -1 : 1)) % 1;
    U.uDeckColor.value.set(horizon.x, horizon.y, horizon.z, 0);
    U.uDeckMotion.value.set(turn, 0, Math.min(1, 0.9 * fog + 0.75 * dust), flash);
    if (volume) {
      for (const key of CLOUD_KEYS) shape[key] = LOOKS.reduce((v, name) => v + looks[name] * table[name].cloud[key], 0);
      volume.update(dt, shape, sheetSun.copy(U.uSunDir.value).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -turn * Math.PI * 2), worldBase.lab.shots?.due);
      u.tA.value = volume.from;
      u.tB.value = volume.to;
      u.uMix.value = volume.mix;
    } else {
      const share = {};
      for (const name of LOOKS) share[table[name].sheet] = (share[table[name].sheet] ?? 0) + looks[name];
      const [first, second] = Object.entries(share).sort((a, b) => b[1] - a[1]);
      // Keep the pair in a fixed order so that a cross-fade never swaps sides half way.
      const pair = [first, second].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const mix = pair[1][1] / (pair[0][1] + pair[1][1]);
      u.tA.value = sheets[pair[0][0]];
      u.tB.value = sheets[pair[1][0]];
      u.uMix.value = mix;
    }
    u.uTurn.value = turn;
    u.uRim.value = sum.rim;
    u.uLit.value.copy(now.lit); u.uAnti.value.copy(now.anti); u.uShade.value.copy(now.shade); u.uBleed.value.copy(now.bleed);
    u.uHorizon.value.copy(horizon);
    u.uHalo.value.copy(clear.base.uSunHalo);
    u.uSun.value.copy(U.uSunDir.value);
    // The volume is already lit from the sun's own side.
    u.uLow.value = volume ? 0 : direct * (1 - THREE.MathUtils.smoothstep(U.uSunDir.value.y, 0.2, 0.7));
    paint(dt);
  });
  return lab;
}

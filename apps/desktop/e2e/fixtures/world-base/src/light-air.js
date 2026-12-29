import * as THREE from 'three';
import { gustAt } from './light-gust.js';
import { labUniforms } from './light-lab.js';

// 实验区的雾和尘（只在 ?lab=1 时安装，`?air=old` 退回原来整屏罩一层加粒子的做法）。
// 都在最后合成那一步按空气里有多少东西来算，不撒粒子：
//   雾：贴地浓、往上按指数变薄，一团团慢慢流，朝太阳的一侧偏亮偏暖，灯周围有光晕；
//   尘：土黄色的大团尘雾顺着风滚过来，团与团之间看得清；地上有顺风的流沙。
// 沿视线走十步取密度，每个像素起点错开一点，避免分层。

const PARS = /* glsl */`
uniform mat4 uAirView;
uniform vec4 uAirMix;     // fog, dust, floor height, outdoors
uniform vec4 uAirWind;    // wind direction, distance it has carried the air, strength
uniform vec3 uAirFog, uAirDust, uAirSun, uAirGlow;
uniform highp sampler3D uLbLampTex;
uniform vec3 uLbMin, uLbInv;
uniform float uLbLamp, uLbHalf;
// The light of street lamps, windows and vending machines that reaches this point, from the baked lamp map.
vec3 wbAirLamp(vec3 world) {
  vec3 uvw = (world - uLbMin) * uLbInv, edge = min(uvw, 1. - uvw) / (uLbInv * 2.);
  float inside = clamp(min(edge.x, min(edge.y, edge.z)), 0., 1.);
  if (inside <= 0.) return vec3(0.);
  vec3 lamp = textureLod(uLbLampTex, vec3(uvw.xy, clamp(uvw.z, uLbHalf, 1. - uLbHalf) * .5), 0.).rgb * uLbLamp * inside;
  return lamp / (1. + .9 * max(lamp.r, max(lamp.g, lamp.b)));
}
uniform mediump sampler3D uAirNoise;
float wbAirNoise(vec3 p) {
  vec3 c = floor(p), f = p - c;
  // The card mixes the eight corners; the smoothed fraction keeps the banks round.
  return textureLod(uAirNoise, (c + f * f * (3. - 2. * f) + .5) / 32., 0.).r;
}
// Density per metre of fog and of dust. at = metres from the station, y above its ground.
vec2 wbAirDensity(vec3 at) {
  float along = dot(at.xz, uAirWind.xy) - uAirWind.z, side = dot(at.xz, vec2(-uAirWind.y, uAirWind.x)), y = max(at.y, 0.);
  vec2 d = vec2(0.);
  if (uAirMix.x > 0.) {
    float banks = wbAirNoise(vec3(along / 19., y / 5. , side / 13.)) * .65 + wbAirNoise(vec3(along / 7., y / 2.4 + 9., side / 6.)) * .35;
    // A low thick layer with a wavy top, under thin mist that reaches the roofs and beyond.
    float top = 1.6 + 4.2 * banks;
    d.x = uAirMix.x * (.12 * (1. - smoothstep(top - 1.6, top + 2.2, y)) * (.35 + 1.1 * banks) + .03 * exp(-y / 18.));
  }
  if (uAirMix.y > 0.) {
    float roll = wbAirNoise(vec3(along / 17., y / 8. - along / 40., side / 12.)) * .62 + wbAirNoise(vec3(along / 8., y / 4.5 + 3., side / 6.5)) * .38;
    float cloud = smoothstep(.47, .62, roll + .10 * (1. - smoothstep(0., 6., y)));
    d.y = uAirMix.y * (.007 * exp(-y / 30.) + .2 * cloud * exp(-y / 14.));
  }
  return d;
}
vec3 wbAir(vec3 col, vec3 viewRay, float range, bool sky, vec3 lamps) {
  vec3 dir = mat3(uAirView) * viewRay, eye = uAirView[3].xyz - vec3(280., uAirMix.z, 920.);
  float span = min(range, 150.), sum = 0.;
  float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec3 light = vec3(0.);
  float mu = max(dot(dir, uAirSun), 0.), towards = .25 + .75 * mu * mu * mu;
  float through = 1.;
  for (float i = 0.; i < 10.; i++) {
    float a = i / 10., b = (i + 1.) / 10., k = (i + .3 + .4 * start) / 10.;
    float t = span * k * k, step_ = span * (b * b - a * a);
    vec3 at = eye + dir * t;
    vec2 d = wbAirDensity(at);
    float total = d.x + d.y, part = 1. - exp(-total * step_ * uAirMix.w);
    // The thick of a bank is a little darker underneath and lit on top.
    vec3 tone = (uAirFog * d.x + uAirDust * d.y * (.50 + .34 * smoothstep(0., 9., at.y) + .3 * (1. - smoothstep(.02, .18, d.y / uAirMix.y)))) / max(total, 1e-5);
    if (uLbLamp > 0.) tone += wbAirLamp(at + vec3(280., uAirMix.z, 920.)) * 1.7;
    light += through * part * (tone + uAirGlow * towards * .2);
    through *= 1. - part;
    if (through < .01) break; // nothing behind this can be seen
  }
  // What lies further than the march: only the thin upper layer is left there.
  float rest = max(min(range, 900.) - span, 0.) * exp(-max(eye.y + dir.y * span, 0.) / 26.);
  float far = exp(-rest * (uAirMix.x * .009 + uAirMix.y * .007) * uAirMix.w * (sky ? max(1. - smoothstep(0., .5, dir.y), .22 * uAirMix.y) : 1.));
  through *= far;
  light += (uAirFog * uAirMix.x + uAirDust * uAirMix.y) / max(uAirMix.x + uAirMix.y, .001) * (1. - far) * max(1. - dot(light, vec3(.33)), 0.) * .9;
  if (uAirMix.y > 0. && !sky && range < 60.) {
    // Sand running over the ground in thin tongues, along the wind.
    vec3 at = eye + dir * range;
    float low = (1. - smoothstep(.25, .8, at.y));
    float along = dot(at.xz, uAirWind.xy) - uAirWind.z * 1.6, side = dot(at.xz, vec2(-uAirWind.y, uAirWind.x));
    side += .5 * sin(along * .35) + .25 * sin(along * .9 + side);
    float tongue = wbAirNoise(vec3(along / 3.4, 0., side * 2.1)) * .6 + wbAirNoise(vec3(along / 1.3, 5., side * 5.3)) * .4;
    col = mix(col, uAirDust * 1.08, low * uAirMix.y * uAirWind.w * smoothstep(.47, .74, tongue) * .62 * uAirMix.w);
  }
  // Droplets spread the light of the lamps into a halo.
  return col * through + light + (max(lamps - .16, 0.) * .55 + lamps * uDusk * 3.) * min(1. - through, .8) * uAirMix.x;
}
`;

/** 32 x 32 x 32 random values, repeating. */
function noiseBox() {
  const data = new Uint8Array(32 ** 3);
  let seed = 90210;
  for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = (seed >> 8) & 255; }
  const t = new THREE.Data3DTexture(data, 32, 32, 32);
  t.format = THREE.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export function createLabAir({ scene, camera, look, station, weather, colour }) {
  if (new URLSearchParams(location.search).get('air') === 'old') return null;
  scene.getObjectByName('weather-dust')?.layers.disableAll();
  const material = look.pipeline.finalMat, uniforms = {
    uAirView: { value: camera.matrixWorld }, uAirMix: { value: new THREE.Vector4() }, uAirWind: { value: new THREE.Vector4(0, 1, 0, 0) },
    uAirFog: { value: new THREE.Vector3() }, uAirDust: { value: new THREE.Vector3() }, uAirSun: { value: new THREE.Vector3() }, uAirGlow: { value: new THREE.Vector3() }, uAirNoise: { value: noiseBox() } };
  let source = material.fragmentShader;
  // Contact shade and puddles belong to the surfaces: they come first, or their dark creases would show through the thickest fog.
  const surfaces = 'col = wbFxScene(col, uv);', first = source.includes(surfaces) ? surfaces : '';
  if (first) source = source.replace(surfaces, '');
  // Before the beams, so that they shine in the fog instead of behind it.
  const beams = source.lastIndexOf('if (uBeamAir > 0.'), at = beams > 0 ? beams : source.lastIndexOf('col *= uExposure;');
  if (at < 0) throw new Error('Final stage changed, cannot install the fog');
  source = `${source.slice(0, at)}${first}
    if (uAirMix.x + uAirMix.y > .004 && uHaze > 0.) col = wbAir(col, normalize(vec3(ray, -1.)), range, wbD >= uFar * .9, bloom);\n    ${source.slice(at)}`;
  material.fragmentShader = source.replace('void main(){', `${PARS}\nvoid main(){`);
  Object.assign(material.uniforms, uniforms);
  for (const key of ['uLbLampTex', 'uLbMin', 'uLbInv', 'uLbLamp', 'uLbHalf']) material.uniforms[key] = labUniforms[key];
  material.needsUpdate = true;
  let time = weather.state.time, carried = 0;
  return {
    uniforms,
    update() {
      const s = weather.state, dt = Math.min(0.1, Math.max(0, s.time - time));
      time = s.time;
      const dust = s.dust * (1 - s.rain), gust = gustAt(s, camera.position.x, camera.position.z);
      carried += dt * (0.35 + 5.5 * s.wind + 3 * gust);
      uniforms.uAirMix.value.set(s.fog ** 1.5 * (1 - 0.55 * s.snowfall) * (1 - 0.45 * Math.min(1, labUniforms.uLbLamp.value)), dust, station.root.position.y, s.outdoor ? 1 : 0.35);
      uniforms.uAirWind.value.set(s.dx, s.dz, carried, s.wind);
      const { horizon, sun, direction } = colour();
      const fog = uniforms.uAirFog.value.copy(horizon), sand = uniforms.uAirDust.value.copy(horizon);
      fog.multiplyScalar(0.98);
      // Dust colours the light itself: keep its brightness from the sky, its hue from the ground it came from.
      const bright = 0.2126 * horizon.x + 0.7152 * horizon.y + 0.0722 * horizon.z;
      sand.set(bright * 1.04, bright * 0.82, bright * 0.54);
      uniforms.uAirGlow.value.set(sun.r, sun.g, sun.b).multiplyScalar(0.55);
      uniforms.uAirSun.value.copy(direction);
    },
  };
}

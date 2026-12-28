import * as THREE from 'three';

// 实验区的光束（丁达尔效应，只在 ?lab=1 时安装，`?beams=0` 关掉）。
// 空气里有雾、尘、水汽时，照得到太阳的那一段空气会亮，被树冠和屋檐挡住的那一段不亮，于是看得见一道道光。
// 做法：成图时沿视线走一小段，每步查一次太阳的阴影贴图（16 次，和原来一样），把照得到的空气加起来，得到整片的亮；
// 再叠三层一道道的光，纹理只随绕太阳的角度变，所以从太阳方向放射出来，走动时位置不动。
// 树冠在阴影贴图里是实心的，光从叶缝漏下来靠这三层，不是逐片叶子算的。
// 空气有多浓在 light-sky.json 各天气的 air 里；颜色跟着太阳走。

const OLD = /vec3 shafts = streetShafts\([^;]*;\s*col \+= \(shafts \* [^;]*\+ (\.24 \* bloom)\) \* uDusk \* land;/;

const PARS = /* glsl */`
uniform vec3 uBeamColour, uBeamSun; // colour times strength; direction to the sun in view space
uniform float uBeamAir;             // density per metre
// Gaps between clouds and leaves too fine for the shadow map, laid out across the light so they stretch along it.
float wbGap(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3. - 2. * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
vec3 wbBeams(vec3 viewRay, float range) {
  const float N = 16.;
  float span = min(range, 46.);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec3 eye = uViewToShadow[3].xyz, dir = mat3(uViewToShadow) * viewRay;
  float sum = 0.;
  for (float i = 0.; i < N; i++) {
    // Shorter steps close by, where a gap is wide on screen.
    float k = (i + jitter) / N, t = span * k * (.35 + .65 * k);
    vec3 p = eye + dir * t, margin = min(p, 1. - p);
    float lit = min(min(margin.x, margin.y), margin.z) > 0. ? texture(tStreetShadow, p) : 1.;
    sum += lit * exp(-uBeamAir * t) * (.35 + 1.3 * k);
  }
  sum /= N;
  // Single shafts. Adding up a fine pattern along the ray would blur it away, so each layer takes it where the ray
  // crosses a cylinder around the axis eye to sun: the same all along a shaft, and it stays put when the eye moves.
  vec2 across = dir.xy * 300., here = eye.xy * 300.;
  float rate = max(length(across), 1e-3), shafts = 0.;
  for (float k = 0.; k < 3.; k++) {
    float away = 3.5 + 5. * k * (1. + .35 * k), t = away / rate;
    vec2 q = here + across / rate * away;
    float gap = smoothstep(.52, .8, wbGap(q * .95 + 19. * k)) * smoothstep(.3, .6, wbGap(q * .21 + 5. * k));
    shafts += gap * smoothstep(t * .8, t * 1.15, range) * exp(-uBeamAir * .6 * t) * (1. - smoothstep(40., 70., t));
  }
  // Clean air shows a shaft only faintly in front of something dark, never across the open sky or the clouds.
  float thick = smoothstep(.008, .04, uBeamAir);
  shafts *= mix(.45 * (1. - smoothstep(60., 90., range)), 1.7, thick);
  // Droplets throw most of the light onwards: beams are brightest when looking towards the sun.
  float mu = dot(viewRay, uBeamSun), g = .62;
  float phase = .3 + .24 * (1. - g * g) / pow(1. + g * g - 2. * g * mu, 1.5);
  return uBeamColour * phase * (1. - exp(-uBeamAir * 46.)) * (sum * .3 * (span / 46.) + shafts * (.3 + .7 * smoothstep(0., .5, sum)));
}
`;

export function createBeams({ look, camera, sun }) {
  if (new URLSearchParams(location.search).get('beams') === '0') return null;
  const material = look.pipeline.finalMat;
  const uniforms = { uBeamColour: { value: new THREE.Vector3() }, uBeamSun: { value: new THREE.Vector3() }, uBeamAir: { value: 0 } };
  let source = material.fragmentShader;
  if (!OLD.test(source) || !source.includes('void main(){')) throw new Error('Outline stage changed, cannot install the beams');
  source = source.replace(OLD, 'col += $1 * uDusk * land;');
  // After the weather's fog, which would otherwise cover them.
  const at = source.lastIndexOf('col *= uExposure;');
  source = `${source.slice(0, at)}if (uBeamAir > 0. && uDusk > 0.) col += wbBeams(normalize(vec3(ray, -1.)), range) * uHaze;\n    ${source.slice(at)}`;
  material.fragmentShader = source.replace('void main(){', `${PARS}\nvoid main(){`);
  Object.assign(material.uniforms, uniforms);
  material.needsUpdate = true;
  const toSun = new THREE.Vector3();
  return {
    uniforms,
    /** air = density per metre, from the weather. */
    update(air) {
      uniforms.uBeamAir.value = air;
      const k = sun.intensity * 0.9;
      uniforms.uBeamColour.value.set(sun.color.r * k, sun.color.g * k, sun.color.b * k);
      toSun.copy(sun.position).sub(sun.target.position).normalize();
      uniforms.uBeamSun.value.copy(toSun).transformDirection(camera.matrixWorldInverse);
    },
  };
}

import * as THREE from 'three';

// 实验区的光束（丁达尔效应，只在 ?lab=1 时安装，`?beams=0` 关掉）。
// 空气里有雾、尘、水汽时，照得到太阳的那一段空气会亮，被树冠和屋檐挡住的那一段不亮，于是看得见一道道光。
// 两部分相加，都从真实的遮挡来，空旷的天空里没有条纹：
//   1. 沿视线查太阳的阴影贴图，屋檐和树冠挡住的空气是暗的，照到的是亮的；
//   2. 树冠在阴影贴图里是实心的，所以在每个樱花树冠的影子里，漏下十八根固定的光柱，粗细不一，位置固定，走动时不跳。
// 空气有多浓在 light-sky.json 各天气的 air 里；颜色跟着太阳走。

const OLD = /vec3 shafts = streetShafts\([^;]*;\s*col \+= \(shafts \* [^;]*\+ (\.24 \* bloom)\) \* uDusk \* land;/;

const PARS = /* glsl */`
#define SHAFTS 18
uniform vec3 uBeamColour, uBeamSun; // colour times strength; direction to the sun in view space
uniform float uBeamAir;             // density per metre
uniform vec4 uBeamCrowns[2];        // centre in view space, radius
uniform vec3 uBeamShafts[SHAFTS];   // across the light: place in the crown (radius 1), half width in metres
uniform vec3 uBeamSpan;             // metres covered by the shadow map: across, across, along
uniform float uBeamShaft;           // strength of the shafts
// Light through the gaps of one crown: a handful of soft cylinders along the light, each summed over the view ray in
// closed form, so there is no sampling noise and they read from the side as well as towards the sun.
float wbCrownShafts(vec4 crown, vec3 eye, vec3 dir, float range) {
  vec3 centre = (uViewToShadow * vec4(crown.xyz, 1.)).xyz;
  vec2 from = (eye.xy - centre.xy) * uBeamSpan.xy, go = dir.xy * uBeamSpan.xy;
  float speed = max(dot(go, go), .004), sum = 0.;
  for (int i = 0; i < SHAFTS; i++) {
    vec3 shaft = uBeamShafts[i];
    vec2 to = shaft.xy * crown.w - from;
    float t = dot(to, go) / speed;
    vec2 miss = to - go * t;
    float behind = (eye.z + dir.z * t - centre.z) * uBeamSpan.z, wide = shaft.z * (1. + max(behind, 0.) * .02);
    float width = wide / sqrt(speed);
    sum += exp(-dot(miss, miss) / (wide * wide)) * (.18 + min(width, .9))
      * smoothstep(-width, width, range - t) * smoothstep(0., 1.5, t)
      * smoothstep(1.5, 6.5, behind) * exp(-max(behind, 0.) / 22. - uBeamAir * .4 * max(t, 0.));
  }
  return sum;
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
  float shafts = wbCrownShafts(uBeamCrowns[0], eye, dir, range) + wbCrownShafts(uBeamCrowns[1], eye, dir, range);
  // Clean air shows a shaft only faintly in front of something dark, never across the open sky or the clouds.
  shafts *= mix(.4 * (1. - smoothstep(60., 90., range)), 1., smoothstep(.008, .04, uBeamAir));
  // Droplets throw most of the light onwards: beams are brightest when looking towards the sun.
  float mu = dot(viewRay, uBeamSun), g = .62;
  float phase = .3 + .24 * (1. - g * g) / pow(1. + g * g - 2. * g * mu, 1.5);
  float thick = 1. - exp(-uBeamAir * 46.);
  return uBeamColour * thick * (phase * sum * .22 * (span / 46.) + (.6 + .4 * min(phase, 1.)) * shafts * uBeamShaft);
}
`;

// The street sakura inside the lab: centre in world space, radius.
const CROWNS = [[274, 15.2, 925.5, 6.2], [277, 15.4, 886, 6.6]];
// Spread evenly over the crown by the golden angle, then nudged; a few wide gaps among narrow ones.
const SHAFTS = Array.from({ length: 18 }, (_, i) => {
  const angle = i * 2.39996 + Math.sin(i * 7.3) * .5, out = Math.sqrt((i + .5) / 18) * .92;
  return new THREE.Vector3(Math.cos(angle) * out, Math.sin(angle) * out, [.26, .1, .17, .08, .21, .09][i % 6]);
});

export function createBeams({ look, camera, sun }) {
  if (new URLSearchParams(location.search).get('beams') === '0') return null;
  const material = look.pipeline.finalMat;
  const uniforms = { uBeamColour: { value: new THREE.Vector3() }, uBeamSun: { value: new THREE.Vector3() }, uBeamAir: { value: 0 }, uBeamShafts: { value: SHAFTS }, uBeamSpan: { value: new THREE.Vector3() }, uBeamShaft: { value: 1 }, uBeamCrowns: { value: CROWNS.map(() => new THREE.Vector4()) } };
  let source = material.fragmentShader;
  if (!OLD.test(source) || !source.includes('void main(){')) throw new Error('Outline stage changed, cannot install the beams');
  source = source.replace(OLD, 'col += $1 * uDusk * land;');
  // After the weather's fog, which would otherwise cover them.
  const at = source.lastIndexOf('col *= uExposure;');
  source = `${source.slice(0, at)}if (uBeamAir > 0. && uDusk > 0.) col += wbBeams(normalize(vec3(ray, -1.)), range) * uHaze;\n    ${source.slice(at)}`;
  material.fragmentShader = source.replace('void main(){', `${PARS}\nvoid main(){`);
  Object.assign(material.uniforms, uniforms);
  material.needsUpdate = true;
  const toSun = new THREE.Vector3(), centre = new THREE.Vector3();
  return {
    uniforms, on: true,
    /** air = density per metre, from the weather. */
    update(air) {
      uniforms.uBeamAir.value = this.on ? air : 0;
      const view = sun.shadow.camera;
      uniforms.uBeamSpan.value.set((view.right - view.left) / view.zoom, (view.top - view.bottom) / view.zoom, view.far - view.near);
      const k = sun.intensity * 0.9;
      uniforms.uBeamColour.value.set(sun.color.r * k, sun.color.g * k, sun.color.b * k);
      toSun.copy(sun.position).sub(sun.target.position).normalize();
      uniforms.uBeamSun.value.copy(toSun).transformDirection(camera.matrixWorldInverse);
      CROWNS.forEach(([x, y, z, radius], i) => {
        centre.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        uniforms.uBeamCrowns.value[i].set(centre.x, centre.y, centre.z, radius);
      });
    },
  };
}

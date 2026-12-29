// 实验区的风（只在 ?lab=1 时安装）。全场共用一个阵风场：一阵阵强风带顺着风向扫过街道，先吹到上风头，再吹到下风头。
// 树、草、花（weather-wind.js）、旗子、电线、三角旗、雨丝、花瓣和风声都从这里取值，所以同一阵风到哪儿，哪儿的东西一起动。
// 显卡和处理器各算一份同样的式子；格点噪声只用整数运算，两边结果一致。 不引用 three.js，检查脚本可以直接跑。

const CENTRE = [280, 920]; // phases are measured from here, so that turning the wind does not make them race

export const GUST_GLSL = /* glsl */`
float lbHash(vec2 c) {
  c = mod(c, 289.);
  float x = mod((34. * c.x + 1.) * c.x, 289.) + c.y;
  return mod((34. * mod(x, 289.) + 1.) * mod(x, 289.), 289.) / 289.;
}
float lbNoise(vec2 p) {
  vec2 c = floor(p), f = p - c;
  f = f * f * (3. - 2. * f);
  return mix(mix(lbHash(c), lbHash(c + vec2(1, 0)), f.x), mix(lbHash(c + vec2(0, 1)), lbHash(c + 1.), f.x), f.y);
}
// wind = direction, strength, travelled gust (uClimateWind). About .3 between gusts, up to 1.5 in one, times the strength.
float lbGust(vec2 p, vec4 wind) {
  if (wind.z <= 0.) return 0.;
  p -= vec2(${CENTRE.map((v) => v.toFixed(1)).join()});
  float along = dot(p, wind.xy) - wind.w * 9., side = dot(p, vec2(-wind.y, wind.x));
  float front = smoothstep(.42, .72, lbNoise(vec2(along / 17., side / 30.) + 40.));
  float eddy = lbNoise(vec2(along / 3.6, side / 4.4) + 90.);
  return wind.z * (.22 + .95 * front + .33 * eddy);
}
`;

const hash = (x, y) => {
  const wrap = (v) => ((v % 289) + 289) % 289;
  const first = (wrap((34 * wrap(x) + 1) * wrap(x)) + wrap(y)) % 289;
  return wrap((34 * first + 1) * first) / 289;
};
const noise = (x, y) => {
  const cx = Math.floor(x), cy = Math.floor(y);
  let fx = x - cx, fy = y - cy;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy);
  const low = hash(cx, cy) * (1 - fx) + hash(cx + 1, cy) * fx, high = hash(cx, cy + 1) * (1 - fx) + hash(cx + 1, cy + 1) * fx;
  return low * (1 - fy) + high * fy;
};
const smoothstep = (x, lo, hi) => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
/** Same as lbGust. s = weather state (dx, dz, wind, drift). */
export function gustAt(s, x, z) {
  if (s.wind <= 0) return 0;
  const px = x - CENTRE[0], pz = z - CENTRE[1];
  const along = px * s.dx + pz * s.dz - s.drift * 9, side = pz * s.dx - px * s.dz;
  const front = smoothstep(noise(along / 17 + 40, side / 30 + 40), 0.42, 0.72);
  return s.wind * (0.22 + 0.95 * front + 0.33 * noise(along / 3.6 + 90, side / 4.4 + 90));
}

/** Replaces wbWindBend in weather-wind.js: lean with the gust, and shiver while it blows. */
export const LAB_BEND = /* glsl */`
${GUST_GLSL}
vec2 wbWindBend(vec2 p) {
  float g = lbGust(p, uClimateWind);
  float t = uClimateFx.y, side = dot(p, vec2(-uClimateWind.y, uClimateWind.x));
  float shiver = sin(t * 5.3 + p.x * 1.7 + p.y * 1.1) * .5 + sin(t * 8.9 + p.y * 2.9 - p.x * .8) * .3;
  return (uClimateWind.xy * (1. + .22 * shiver) + vec2(-uClimateWind.y, uClimateWind.x) * .2 * sin(t * 2.1 + side)) * g * 1.45;
}
`;

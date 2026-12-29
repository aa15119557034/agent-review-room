// 实验区的调色（只在 ?lab=1 时安装，?color=old 换回实验区外的那几层）。
// 原来成图阶段先后叠了六层：饱和和对比、灰调、冷暗部、提暗部、街面中间调、总曲线，互相抵消又发灰。
// 这里整段换成一步：白天、傍晚、夜里、下雨各一版参数（light-grade.json），按时间和天气混合。
import * as THREE from 'three';

const FROM = '  // grade: gentle contrast + saturation lift';
const TO = 'if (uGradeOn > 0.5) col = wbGrade(col, wbSky);';

const PARS = /* glsl */`
uniform vec3 uLgBalance, uLgShadow, uLgHighlight;
uniform vec4 uLgCurve;  // pivot, contrast, contrastHi, floor
uniform vec2 uLgColour; // saturation, vibrance
vec3 wbLabGrade(vec3 c) {
  const vec3 lum = vec3(0.2126, 0.7152, 0.0722);
  c = min(c * uLgBalance, 1.0);
  float y = dot(c, lum), p = uLgCurve.x;
  float t = y < p ? p * pow(y / p, uLgCurve.y) : 1.0 - (1.0 - p) * pow((1.0 - y) / (1.0 - p), uLgCurve.z);
  t = uLgCurve.w + (1.0 - uLgCurve.w) * t;
  // Scale all channels alike so the hue stays; near black add instead, there is no ratio to scale.
  float k = smoothstep(0.0, 0.08, y);
  c = mix(c + (t - y), c * (t / max(y, 1e-4)), k);
  c += uLgShadow * (1.0 - smoothstep(0.05, 0.4, t)) + uLgHighlight * smoothstep(0.55, 1.0, t);
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  float s = (hi - lo) / max(hi, 1e-4);
  c = mix(vec3(dot(c, lum)), c, uLgColour.x + uLgColour.y * smoothstep(0.03, 0.2, s) * (1.0 - s) * (1.0 - s));
  return clamp(c, 0.0, 1.0);
}
`;

/** Replaces the colour steps after the tone curve with one, and takes the violet out of the sakura's shaded side. */
export async function installClearColour(look, scene) {
  const material = look.pipeline.finalMat, u = material.uniforms;
  const source = material.fragmentShader, a = source.indexOf(FROM), b = source.indexOf(TO);
  if (a < 0 || b < a) return null; // ?grade=off left the last step out: nothing to replace
  const table = await (await fetch(new URL('./light-grade.json', import.meta.url))).json();
  material.fragmentShader = (source.slice(0, a) + 'col = wbLabGrade(toSRGB(clamp(col, 0.0, 1.0)));' + source.slice(b + TO.length))
    .replace('void main(){', `${PARS}\nvoid main(){`);
  const own = {
    uLgBalance: { value: new THREE.Vector3() }, uLgShadow: { value: new THREE.Vector3() }, uLgHighlight: { value: new THREE.Vector3() },
    uLgCurve: { value: new THREE.Vector4() }, uLgColour: { value: new THREE.Vector2() },
  };
  Object.assign(u, own);
  material.needsUpdate = true;
  u.uLandHaze.value.w *= 0.3;

  return {
    table,
    sakura: warmSakura(scene),
    /** period = shares of day, dusk and night; rain = how much of the rain version to take; fill = sky light left by the weather. */
    update(period, rain, fill, snow = 0) {
      fillUniform.value = Math.min(1, fill);
      snowUniform.value = snow;
      const shares = { day: period.day * (1 - rain), dusk: period.dusk * (1 - rain), night: period.night * (1 - rain), rain };
      // A wet night stays a night: only half of the rain version, which is made for daylight.
      shares.night += rain * period.night * 0.5;
      shares.rain -= rain * period.night * 0.5;
      const mix = (key) => Object.entries(shares).reduce((sum, [name, k]) => sum + table[name][key] * k, 0);
      const mix3 = (key, i) => Object.entries(shares).reduce((sum, [name, k]) => sum + table[name][key][i] * k, 0);
      own.uLgBalance.value.set(mix3('balance', 0), mix3('balance', 1), mix3('balance', 2));
      own.uLgShadow.value.set(mix3('shadow', 0), mix3('shadow', 1), mix3('shadow', 2));
      own.uLgHighlight.value.set(mix3('highlight', 0), mix3('highlight', 1), mix3('highlight', 2));
      own.uLgCurve.value.set(mix('pivot'), mix('contrast'), mix('contrastHi'), mix('floor'));
      own.uLgColour.value.set(mix('saturation'), mix('vibrance'));
    },
  };
}

// Upstream sakura fills its shadow side with a lavender sky light, and the blue fill turns pink petals violet.
const fillUniform = { value: 1 }, snowUniform = { value: 0 };
function warmSakura(scene) {
  const done = new Set();
  scene.traverse((mesh) => {
    for (const material of [].concat(mesh.material || [])) {
      if (done.has(material) || !/^sakura:(blob|cards|sprays)/.test(material.name)) continue;
      done.add(material);
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}|warm`;
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        shader.uniforms.uSakuraFill = fillUniform;
        shader.uniforms.uSakuraSnow = snowUniform;
        shader.fragmentShader = `uniform float uSakuraFill, uSakuraSnow;\n${shader.fragmentShader}`
          // Snow lies on the clumps that face the sky, with a little pink left at the edges.
          .replace(/#include <lights_(toon|physical|phong|lambert)_fragment>/, (all) => `if (uSakuraSnow > 0.) {
            float up = inverseTransformDirection(normal, viewMatrix).y;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .9, .97), smoothstep(.62 - .85 * uSakuraSnow, 1. - .72 * uSakuraSnow, up) * min(1., uSakuraSnow * 2.));
          }
          ${all}`)
          .replace('vec3( 0.13, 0.12, 0.17 )', 'uSakuraFill * vec3( 0.24, 0.10, 0.09 )')
          // Pink petals pass the red part of the sky light on to each other; without that, shade turns violet.
          .replace('vec3 outgoingLight =', 'reflectedLight.indirectDiffuse *= vec3( 1.09, 0.97, 0.88 );\n\tvec3 outgoingLight =');
      };
      material.color.multiply(new THREE.Color().setRGB(1.06, 0.99, 0.96)); // 紫往粉拉一点；多了会变成橙粉
      material.needsUpdate = true;
    }
  });
  return done.size;
}

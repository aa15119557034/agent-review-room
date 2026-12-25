// Shade the precomputed cumulus field once into the sky and reflection map.
// The original sky option retains its three jittered ray-marched passes.
import * as THREE from 'three';
import { U, shared } from '../core/ctx.js';
import { ATMOSPHERE } from '../shaders/common.js';
import { SKY_UNIFORMS } from './sky.js';

const tri = (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
})();

export class CloudBaker {
  constructor(renderer, W = 4096, H = 1024) {
    this.renderer = renderer;
    this.W = W; this.H = H;
    this.useField = U.uFog.value.z > 0.5;
    this.passes = this.useField ? 1 : 3;
    this.strips = 16;
    const opt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.acc = new THREE.WebGLRenderTarget(W, H, opt);
    this.final = new THREE.WebGLRenderTarget(W, H, { ...opt, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.final.texture.wrapS = THREE.RepeatWrapping;
    this.final.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.final.texture.anisotropy = 8;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared(...SKY_UNIFORMS),
        uJitter: { value: 0 },
        uWeight: { value: 1 },
        uSeed: { value: new THREE.Vector3(13.7, 4.1, 91.3) },
        uCoverage: { value: 0.44 },
        uCloudLight: { value: null },
      },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: CLOUD_FRAG,
      depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.copy = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.acc.texture } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tColor; void main(){ gl_FragColor = texture(tColor, vUv); }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(tri, this.mat);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.cursor = 0;
    this.total = this.passes * this.strips;
    this.done = false;
    if (this.useField) {
      const url = new URL('./cumulus-light.png', import.meta.url);
      new THREE.TextureLoader().load(url.href, field => {
        // Raw lighting channels, not sRGB. Row zero is the horizon.
        field.flipY = false;
        field.generateMipmaps = false;
        field.minFilter = THREE.LinearFilter;
        field.wrapS = THREE.RepeatWrapping;
        this.mat.uniforms.uCloudLight.value = field;
      }, undefined, () => { this.fieldError = new Error('Could not load ' + url.href); });
    }
  }

  get texture() { return this.final.texture; }

  begin() {
    const r = this.renderer;
    r.setRenderTarget(this.acc);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.setClearColor(0x000000, 1);
    r.setRenderTarget(null);
    this.cursor = 0;
    this.done = false;
  }

  /** Render a few strips; returns progress 0..1. */
  step(n = 2) {
    if (this.done) return 1;
    if (this.fieldError) throw this.fieldError;
    if (this.useField && !this.mat.uniforms.uCloudLight.value) return 0;
    const r = this.renderer;
    const prevAuto = r.autoClear;
    r.autoClear = false;
    this.quad.material = this.mat;
    const sh = this.H / this.strips;
    for (let i = 0; i < n && this.cursor < this.total; i++, this.cursor++) {
      const pass = Math.floor(this.cursor / this.strips), strip = this.cursor % this.strips;
      this.mat.uniforms.uJitter.value = (pass + 0.5) / this.passes;
      this.mat.uniforms.uWeight.value = 1 / this.passes;
      this.acc.scissorTest = true;
      this.acc.scissor.set(0, strip * sh, this.W, sh);
      r.setRenderTarget(this.acc);
      r.render(this.scene, this.cam);
    }
    this.acc.scissorTest = false;
    if (this.cursor >= this.total) {
      this.quad.material = this.copy;
      r.autoClear = true;
      r.setRenderTarget(this.final);
      r.render(this.scene, this.cam);
      this.done = true;
      // Release only the GL allocation. Retain the decoded source for repeat
      // bakes on this instance; Three uploads it on the next use.
      this.mat.uniforms.uCloudLight.value?.dispose();
      this.acc.dispose();          // the accumulation buffer has done its job
    }
    r.setRenderTarget(null);
    r.autoClear = prevAuto;
    return this.cursor / this.total;
  }

  /** Bake synchronously when the source has been decoded. The normal island
   *  loader yields between step() calls, so it can start before that point. */
  bakeAll() {
    if (this.fieldError) throw this.fieldError;
    if (this.useField && !this.mat.uniforms.uCloudLight.value) {
      throw new Error('Cumulus light field is still loading. Use begin() and step() across frames.');
    }
    this.begin();
    while (!this.done) this.step(4);
  }
}

const CLOUD_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uJitter;
uniform float uWeight;
uniform vec3 uSeed;
uniform float uCoverage;
uniform sampler2D uCloudLight;
${ATMOSPHERE}

const float RP = 520000.0;                 // a small planet pulls the cloud deck down to the horizon
const float H0 = 1350.0, H1 = 4700.0;
const float SIGMA = 0.045;
#define NEWSKY (uFog.z > 0.5)

float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), u.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), u.x), u.y); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), u.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), u.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), u.x), u.y), u.z); }
float fbm2d(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vn2(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03; a *= 0.5; } return s / 0.9375; }
// inverted cellular noise: round billows
float worley(vec3 p){
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = h33(i + g);
    vec3 r = g + o - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float rm(float v, float a, float b){ return clamp((v - a) / (b - a), 0.0, 1.0); }

float coverageAt(vec2 xz){
  vec2 q = xz / (NEWSKY ? uCloudP3.w : 21000.0) + uSeed.xy;
  q += 0.42 * vec2(vn2(q * 1.9 + 3.1), vn2(q * 1.9 - 7.3)) - 0.21;
  float c = fbm2d(q);
  return smoothstep(0.62 - uCoverage * 0.42, 0.86 - uCoverage * 0.30, c);
}

// lod: 0 = full detail, 1 = light march (cheap)
float density(vec3 p, float alt, int lod){
  float hf = (alt - H0) / (H1 - H0);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float cov = coverageAt(p.xz);
  if (cov < 0.01) return 0.0;
  // every cell towers to its own height
  float topN = vn2(p.xz / 3400.0 + uSeed.yz);
  float top = mix(0.24, 1.0, pow(topN, 1.4) * (0.35 + 0.65 * cov));
  // In a dense patch, let neighbouring lobes share a rising column. Keep
  // detached, low wisps between the columns and a thin, level cloud base.
  if (NEWSKY) top = mix(0.23, 1.0, smoothstep(0.31, 0.84, topN * 0.64 + cov * 0.36));
  float prof = smoothstep(0.0, 0.055, hf) * (1.0 - smoothstep(top * (NEWSKY ? 0.63 : 0.42), top, hf));
  // bases are flat, tops are cauliflower
  vec3 q = p / 2300.0 + vec3(0.0, uSeed.z, 0.0);
  q.y *= NEWSKY ? 0.88 : 1.25;
  float shape = worley(q) * 0.62 + worley(q * 2.1 + 5.0) * 0.26 + vn3(q * 4.3) * 0.12;
  float base = rm(shape, 1.0 - cov * prof * 0.92, 1.0);
  if (base <= 0.0) return 0.0;
  if (lod == 0){
    float det = worley(q * 5.3 + 2.0) * 0.6 + vn3(q * 11.0) * 0.4;
    base = rm(base, det * (NEWSKY ? 0.56 : 0.46), 1.0);
  } else if (NEWSKY) {
    // The light march omits detail noise. Approximate mean edge erosion
    // here too or the invisible outer shell shadows the bright billows.
    base = rm(base, 0.19, 1.0);
  }
  // denser toward the top where the updraft condenses
  return base * mix(0.75, 1.25, hf) * (NEWSKY ? uCloudP3.z : 1.0);
}

float hg(float mu, float g){ float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * mu, 1.5)); }

vec2 shell(vec3 ro, vec3 rd, float r){
  // ro relative to planet centre; returns near/far hit (or -1)
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

void main(){
  // texel -> direction (must match cloudUV in sky.js)
  float az = (vUv.x - 0.5) * 6.2831853;
  float el = vUv.y * vUv.y * 1.5707963;
  vec3 rd = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  vec3 C = vec3(0.0, -RP, 0.0);
  vec3 ro = vec3(0.0, 80.0, 0.0);
  vec3 col = vec3(0.0);
  float T = 1.0;
  float mu = dot(rd, uSunDir);

  // ---- cumulus
  float t0 = shell(ro - C, rd, RP + H0).y;
  float t1 = shell(ro - C, rd, RP + H1).y;
  if (NEWSKY) {
    // R/G encode low and high sun visibility, B is the diffuse sky integral.
    // Restore angular elevation from the map's quadratic horizon projection.
    vec2 fieldUV = vec2(vUv.x, vUv.y * vUv.y * (4.0 / 3.0));
    vec4 f = texture(uCloudLight, fieldUV);
    float day = smoothstep(0.26, 0.51, uSunDir.y);
    float dusk = (1.0 - day) * smoothstep(0.25, 1.2, uSunColor.r);
    float light = mix(f.r, f.g, day);
    float air = 1.0 - smoothstep(0.015, 0.28, rd.y);
    // Shape the sunward shoulders and the shadow between towers separately.
    // Angular brush marks live on the sphere, so they meet across the
    // panorama seam and stay attached to the cloud in motion and reflection.
    float split = 0.0;
    float silver = 0.0;
    if (day + dusk > 0.0 && f.a > 0.0) {
      float lobe = vn3(rd * vec3(58.0, 79.0, 58.0)) - 0.5;
      float bristle = vn3(rd * vec3(216.0, 301.0, 216.0) + 0.73 * lobe) - 0.5;
      // Read across the lit folds in angular units. Azimuth wraps at the
      // seam, elevation is linear in this field, and +Y is toward the apex.
      vec2 texel = 1.0 / vec2(textureSize(uCloudLight, 0));
      vec3 east = vec3(-sin(az), 0., cos(az));
      vec2 sun = vec2(dot(east, uSunDir), dot(cross(east, rd), uSunDir));
      vec2 stepUV = texel * sun * vec2(1. / max(.44, cos(el)), 1.);
      vec4 up = texture(uCloudLight, fieldUV + (4.6 + 3.2 * lobe + 1.9 * bristle) * stepUV);
      vec4 down = texture(uCloudLight, fieldUV - (7. - 2.8 * bristle) * stepUV);
      vec2 lit = mix(vec2(up.r, down.r), vec2(up.g, down.g), day);
      float ridge = light - .5 * (lit.x + lit.y);
      float shoulder = f.a - .5 * (up.a + down.a);
      float stroke = .16 * lobe + .096 * bristle;
      // Backlit edges brighten where the sun can reach a thin wisp.
      // Keep a broad half-tone under the rim.
      float veil = (1. - air) * smoothstep(.26, .84, f.b + .27 * light + stroke);
      silver = veil * smoothstep(.06, .70, down.a - up.a + .29 * bristle)
             * smoothstep(.1, .61, light + .28 * f.b);
      f.a = clamp(f.a + .34 * (1. - air) * shoulder, 0., 1.);
      light = clamp(light + .44 * ridge * (1. - air), 0., 1.);
      float side = light + stroke;
      float middle = smoothstep(0.15, 0.23, side);
      float top = smoothstep(0.47, 0.56, side);
      float facing = 0.74 * light + 0.26 * f.b + stroke;
      split = 1.0 - smoothstep(0.18, 0.42, facing);
      light = mix(light, 0.29 * middle + 0.53 * top + 0.18 * light, 0.54);
      float bounce = smoothstep(0.31, 0.39, f.b + stroke)
                   + smoothstep(0.61, 0.70, f.b + stroke);
      f.b = mix(f.b, 0.44 * bounce, 0.35);
      // Preserve the translucent foot at the horizon and the wispy fringe.
      f.a = mix(f.a, smoothstep(0.20, 0.81, f.a + stroke), 0.52 * (1.0 - air));
    }

    float coverage = clamp(f.a * (0.93 + 0.045 * uCloudP3.z + 0.5 * (uCoverage - 0.50)), 0.0, 1.0);
    vec3 shade = mix(uCloudP1.rgb, uCloudP2.rgb, f.b) * uCloudP1.w;
    shade *= mix(vec3(1.0), vec3(0.49, 0.66, 0.83), split);
    // Keep the cool recesses between lobes. The thinner edges scatter more
    // warm light, especially in the forward direction around the evening sun.
    float rim = pow(light, uCloudP3.y) * uCloudP3.x;
    float lining = 0.14 + 0.32 * pow(max(0.0, mu), 4.0);
    vec3 beam = uSunColor * uCloudP0.rgb * (light * uCloudP0.w + rim * lining);
    // Warm light in the thinner folds, peach-white on the exposed crowns.
    float crest = smoothstep(0.54, 0.94, 0.73 * light + 0.27 * f.b);
    vec3 amber = mix(vec3(0.90, 0.48, 0.23), vec3(0.99, 1.23, 1.07), crest);
    amber *= mix(0.67, 1.04, smoothstep(0.19, 0.89, f.b));
    amber *= mix(vec3(1.02, 0.89, 0.69), vec3(1.0, 1.03, 0.95), crest);
    beam *= mix(vec3(1.0), amber, dusk);
    // Red skylight fills deep recesses at sunset. The clearest shoulders
    // stay cooler under the blue afternoon sky.
    shade += dusk * vec3(.083, .022, .013) * (1. - air) * (.36 + .64 * split);
    beam += silver * uSunColor * mix(vec3(.074,.064,.056), vec3(.142,.103,.062), dusk);
    vec3 S = shade + beam;
    S += dusk * vec3(0.125, 0.041, 0.032) * air * (0.38 + f.b);
    S = mix(S, skyBase(rd), 0.46 * air);
    col = S * coverage;
    T = 1.0 - coverage;
  } else if (t0 > 0.0 && t1 > t0){
    t1 = min(t1, t0 + 46000.0);
    const int STEPS = 84;
    float dt = (t1 - t0) / float(STEPS);
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uJitter);
    float t = t0 + dt * n;
    float phase = 0.74 + 2.3 * hg(mu, 0.80) + 0.5 * hg(mu, -0.3);
    for (int i = 0; i < STEPS; i++){
      vec3 p = ro + rd * t;
      float alt = length(p - C) - RP;
      float d = density(p, alt, 0);
      if (d > 0.002){
        // light march toward the sun
        float od = 0.0;
        float ls = 70.0;
        vec3 lp = p;
        for (int j = 0; j < 6; j++){
          lp += uSunDir * ls;
          float la = length(lp - C) - RP;
          od += density(lp, la, 1) * ls;
          ls *= 1.75;
        }
        float hf = clamp((alt - H0) / (H1 - H0), 0.0, 1.0);
        // multiple scattering keeps the sunlit side luminous instead of going grey
        float beer = max(exp(-od * SIGMA), 0.62 * exp(-od * SIGMA * 0.22));
        float powder = 1.0 - exp(-d * 90.0 * SIGMA * 2.0);
        vec3 S;
        if (NEWSKY){
          // lit edges: warm gold; shade: blue-violet; thin rims facing the sun get an extra silver-gold lining
          float lit = exp(-od * SIGMA);
          vec3 sun = uSunColor * uCloudP0.rgb * uCloudP0.w * beer * mix(1.0, powder, 0.35) * phase;
          float rim = pow(clamp(lit, 0.0, 1.0), uCloudP3.y) * (1.0 - clamp(d * 1.6, 0.0, 1.0));
          sun += uSunColor * uCloudP0.rgb * uCloudP3.x * rim * phase;
          vec3 amb = mix(uCloudP1.rgb, uCloudP2.rgb, smoothstep(0.05, 0.76, hf)) * (0.68 + 0.32 * hf);
          S = sun * 0.92 + amb * uCloudP1.w;
        } else {
        vec3 sun = uSunColor * beer * mix(1.0, powder, 0.35) * phase;
        // sky light: lavender in the shaded bases, bright blue-white on top
        vec3 amb = mix(vec3(0.46, 0.52, 0.78), vec3(0.86, 0.96, 1.16), hf) * (0.70 + 0.30 * hf);
        amb += uAmbGround * 0.3 * (1.0 - hf);
        S = sun * 0.92 + amb * 0.80;
        }
        // aerial perspective: distant towers sink into the haze
        float fogT = exp(-t * 2.6e-5);
        S = mix(skyBase(normalize(vec3(rd.x, max(rd.y, 0.0) * 0.5 + 0.03, rd.z))), S, fogT);
        float a = 1.0 - exp(-d * SIGMA * dt);
        col += T * S * a;
        T *= 1.0 - a;
        if (T < 0.012) break;
      }
      t += dt;
    }
  }

  // ---- cirrus: thin wind-combed ice high above
  float tc = shell(ro - C, rd, RP + 9500.0).y;
  if (tc > 0.0 && T > 0.02){
    vec3 p = ro + rd * tc;
    vec2 q = p.xz / 9000.0 + uSeed.zx;
    q = mat2(0.82, 0.57, -0.57, 0.82) * q;
    q += 0.5 * vec2(vn2(q * 0.7 + 2.0), vn2(q * 0.7 - 5.0));
    float streak = fbm2d(vec2(q.x * 0.55, q.y * 3.2));
    float sheet = fbm2d(q * 0.33 + 9.0);
    float c = smoothstep(0.50, 0.85, streak) * smoothstep(0.42, 0.70, sheet);
    c *= (NEWSKY ? uCloudP2.w : 0.55) * exp(-tc * 1.3e-5);
    vec3 S = uSunColor * (0.22 + hg(mu, 0.7) * 1.6) + vec3(0.5, 0.62, 0.85) * 0.5;
    col += T * S * c;
    T *= 1.0 - c;
  }

  // fade the deck out right at the horizon line so it meets the haze cleanly
  float hz = smoothstep(0.0, 0.035, rd.y);
  gl_FragColor = vec4(col * hz, (1.0 - T) * hz) * uWeight;
}
`;

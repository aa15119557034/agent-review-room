import * as THREE from 'three';
import { CLOUD_KEYS } from './light-looks.js';

// 实验区的体积云（只在 ?lab=1 时安装，`?clouds=painted` 换回手绘底稿）。
// 天空本来就读一张全景贴图，所以体积云不必每帧整屏步进：把全景切成小块，每帧只步进几块，
// 一整圈算完后和上一圈交叉淡入。输出与手绘底稿同一格式（R 明暗、G 不透明度、B 厚薄），
// 上色仍由 light-sky.js 按天气和早晚来做；云形参数在 light-sky.json 各天气的 cloud 里。

const TILE = 128, NOISE = 96;
const CYCLE = 4.5; // seconds for one full pass while the weather is steady

const FULL = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Tiling noise: r = billowy base shape (gradient noise dilated by cells), g = cells for the cauliflower edge, b = finer cells, a = soft noise.
const NOISE_SHADER = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uSlice;
vec3 hash(vec3 p, float n){
  p = mod(p, n);
  uvec3 q = uvec3(p) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint h = q.x ^ q.y ^ q.z;
  return vec3(h * uvec3(1597334673u, 3812015801u, 2798796415u)) / 4294967295.0;
}
float cells(vec3 p, float n){
  p *= n;
  vec3 i = floor(p), f = p - i;
  float d = 1.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 o = vec3(x, y, z), r = o + hash(i + o + n, n) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float gradient(vec3 p, float n){
  p *= n;
  vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float c[8];
  for (int k = 0; k < 8; k++) {
    vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2);
    c[k] = dot(hash(i + o + n, n) * 2.0 - 1.0, f - o);
  }
  return mix(mix(mix(c[0], c[1], u.x), mix(c[2], c[3], u.x), u.y), mix(mix(c[4], c[5], u.x), mix(c[6], c[7], u.x), u.y), u.z);
}
void main(){
  vec3 p = vec3(vUv, uSlice);
  float soft = 0.0, a = 1.0;
  for (int k = 0; k < 4; k++) { soft += a * gradient(p, 4.0 * exp2(float(k))); a *= 0.5; }
  soft = clamp(soft * 0.75 + 0.5, 0.0, 1.0);
  float big = cells(p, 4.0) * 0.625 + cells(p, 8.0) * 0.25 + cells(p, 16.0) * 0.125;
  float mid = cells(p, 6.0) * 0.6 + cells(p, 12.0) * 0.4;
  float fine = cells(p, 12.0) * 0.6 + cells(p, 24.0) * 0.4;
  float billow = clamp((soft - (1.0 - big)) / max(big, 1e-3) * 0.5 + big * 0.5, 0.0, 1.0);
  gl_FragColor = vec4(billow, mid, fine, soft);
}`;

const MARCH = /* glsl */`
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D tNoise;
uniform vec3 uSun;
uniform float uTime, uTurn;
uniform float cover, size, base, top, density, detail, tower, cirrus, ambient, relief;
const float PLANET = 900.0; // km; smaller than the real one so that far clouds sink behind the hills
const int STEPS = 150;

float remap(float v, float lo, float hi){ return clamp((v - lo) / (hi - lo), 0.0, 1.0); }
float altitude(vec3 p){ return length(p + vec3(0.0, PLANET, 0.0)) - PLANET; }
float shell(vec3 d, float h){ float b = d.y * PLANET; return -b + sqrt(b * b + 2.0 * PLANET * h + h * h); }

// How much cloud stands over this spot, and how tall it grows.
float ground(vec2 p){
  vec2 q = p / size;
  float a = textureLod(tNoise, vec3(q * 0.045, 0.13 + uTime * 0.0011), 0.0).a;
  float b = textureLod(tNoise, vec3(q * 0.13 + 0.37, 0.61 + uTime * 0.0023), 0.0).a;
  return a * 0.62 + b * 0.38;
}
float cloud(vec3 p, bool fine){
  float h = (altitude(p) - base) / (top - base);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  float room = remap(ground(p.xz), 0.72 - cover * 0.62, 0.92 - cover * 0.62);
  if (room <= 0.0) return 0.0;
  // Flat bases, domed tops; only the middle of a mass reaches the full height.
  float reach = mix(1.0, 0.18 + 0.82 * room, tower);
  float shape = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(reach * 0.45, reach, h));
  vec3 q = p / size;
  vec4 n = textureLod(tNoise, q * vec3(0.21, 0.26, 0.21) + vec3(0.0, -uTime * 0.0016, 0.0), 0.0);
  float d = remap(n.r * 0.55 + n.g * 0.45, 1.0 - shape * mix(0.35, 1.0, room) * (0.86 + 0.5 * max(cover - 1.0, 0.0)), 1.0);
  if (d <= 0.0) return 0.0;
  if (fine) {
    vec4 e = textureLod(tNoise, q * 0.83 + vec3(uTime * 0.002, -uTime * 0.004, 0.0), 0.0);
    vec4 g = textureLod(tNoise, q * 2.6 - vec3(uTime * 0.003, 0.0, 0.0), 0.0);
    d = remap(d, (1.0 - (e.g * 0.5 + e.b * 0.22 + g.b * 0.28)) * detail, 1.0);
  }
  return d * density * mix(0.6, 1.3, h);
}

void main(){
  float el = vUv.y * vUv.y * 1.5707963, az = (vUv.x - 0.5) * 6.2831853;
  vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  float near = shell(d, base), far = min(shell(d, top), near + 26.0);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  // Long strides through clear air, short ones inside cloud so that edges stay smooth.
  float wide = clamp((far - near) / 60.0, 0.05, 0.36), tight = wide * 0.35, stride = wide, t = near + tight * jitter;
  int empty = 0;
  float through = 1.0, light = 0.0, seen = 0.0, tau = 0.0;
  float rise = max(uSun.y, 0.12);
  vec3 sun = normalize(vec3(uSun.x, rise, uSun.z));
  for (int i = 0; i < STEPS; i++) {
    if (t > far) break;
    vec3 p = d * t;
    if (stride == wide) {
      if (cloud(p, false) > 0.0) { t -= wide; stride = tight; empty = 0; }
      t += stride;
      continue;
    }
    float rho = cloud(p, true);
    empty = rho > 0.0 ? 0 : empty + 1;
    if (empty > 5) { stride = wide; continue; }
    if (rho > 0.0) {
      // Depth of cloud between here and the sun.
      float depth = 0.0, s = 0.09 * size, along = 0.0;
      for (int k = 0; k < 5; k++) { along += s; depth += cloud(p + sun * along, k < 2) * s; s *= 1.7; }
      // Light scattered many times fades slower than light scattered once.
      float direct = 0.7 * exp(-depth * 4.5) + 0.3 * exp(-depth * 0.9);
      float h = clamp((altitude(p) - base) / (top - base), 0.0, 1.0);
      // Creases stay darker than the heads: light has less to bounce off right inside the skin.
      float powder = 1.0 - 0.3 * exp(-rho * 3.0);
      float here = direct * powder * (1.0 - ambient) + ambient * (0.35 + 0.65 * h);
      float a = 1.0 - exp(-rho * stride * 26.0);
      light += through * a * here;
      seen += through * a;
      tau += rho * stride;
      through *= 1.0 - a;
      if (through < 0.01) break;
    }
    t += stride;
  }
  float opacity = 1.0 - through, value = smoothstep(0.06, 0.98, light / max(seen, 1e-3)), thick = 1.0 - exp(-tau * 2.2);
  // Undersides of a closed deck: thin places glow, heavy ones go dark.
  if (relief > 0.0) {
    vec2 q = d.xz * near / size;
    float sag = textureLod(tNoise, vec3(q * 0.11, 0.3 + uTime * 0.002), 0.0).a * 0.6 + textureLod(tNoise, vec3(q * 0.31, 0.7 + uTime * 0.004), 0.0).r * 0.4;
    value = mix(value, smoothstep(0.28, 0.74, sag), relief);
  }
  // High streaks of ice far above, only where the lower cloud leaves gaps.
  if (cirrus > 0.0) {
    vec2 q = d.xz * shell(d, 9.0) / 9.0;
    float bend = textureLod(tNoise, vec3(q * 0.05, 0.2), 0.0).a - 0.5;
    q = mat2(0.83, 0.56, -0.56, 0.83) * q + vec2(0.0, bend * 1.2);
    // Short fibres that break up along their length.
    float strand = textureLod(tNoise, vec3(q * vec2(0.16, 0.6), 0.4 + uTime * 0.0006), 0.0).a * 0.45
      + textureLod(tNoise, vec3(q * vec2(0.5, 1.7), 0.9), 0.0).a * 0.33 + textureLod(tNoise, vec3(q * vec2(1.3, 3.6), 0.1), 0.0).a * 0.22;
    float patch_ = smoothstep(0.44, 0.6, textureLod(tNoise, vec3(q * 0.06, 0.55), 0.0).a);
    float veil = smoothstep(0.47, 0.68, strand) * patch_ * cirrus * smoothstep(0.1, 0.35, el);
    value = mix(value, 0.95, veil * through / max(opacity + veil * through, 1e-3));
    opacity += veil * through;
  }
  gl_FragColor = vec4(value, opacity, thick, 1.0);
}`;

export function createCloudVolume(renderer, WIDTH = 4096) {
  const HEIGHT = WIDTH / 4, TILES = (WIDTH / TILE) * (HEIGHT / TILE);
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), stage = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  stage.add(quad);
  const pass = (material, target, layer = 0) => {
    const before = renderer.getRenderTarget(), clear = renderer.autoClear;
    quad.material = material;
    renderer.autoClear = false;
    renderer.setRenderTarget(target, layer);
    renderer.render(stage, eye);
    renderer.setRenderTarget(before);
    renderer.autoClear = clear;
  };
  const shader = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ uniforms, fragmentShader, vertexShader: FULL, depthTest: false, depthWrite: false });

  const noise = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
  Object.assign(noise.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const make = shader(NOISE_SHADER, { uSlice: { value: 0 } });
  for (let k = 0; k < NOISE; k++) { make.uniforms.uSlice.value = (k + 0.5) / NOISE; pass(make, noise, k); }
  make.dispose();

  const sheet = () => {
    const t = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false });
    t.texture.wrapS = THREE.RepeatWrapping;
    t.scissorTest = true;
    return t;
  };
  // from -> to is on show; next is being marched.
  let from = sheet(), to = sheet(), next = sheet();
  const u = { tNoise: { value: noise.texture }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 } };
  for (const key of CLOUD_KEYS) u[key] = { value: 0 };
  const march = shader(MARCH, u);
  let done = 0, clock = 0, ready = false, still = true, rush = false, passes = 0, credit = 0;

  const begin = (params, sun) => {
    for (const key of CLOUD_KEYS) u[key].value = params[key];
    u.uSun.value.copy(sun);
    u.uTime.value = clock;
    done = 0;
  };
  const drawTile = () => {
    const across = WIDTH / TILE;
    next.scissor.set((done % across) * TILE, Math.floor(done / across) * TILE, TILE, TILE);
    pass(march, next);
    done++;
  };
  const rotate = () => { [from, to, next] = [to, next, from]; passes++; still = false; };
  // How far the wanted sky is from the one being marched.
  const drift = (params, sun) => CLOUD_KEYS.reduce((m, key) => Math.max(m, Math.abs(params[key] - u[key].value) / Math.max(0.3, Math.abs(params[key]))), 0)
    + u.uSun.value.distanceTo(sun);

  const finish = (params, sun) => { rotate(); still = true; rush = false; begin(params, sun); };

  return {
    get from() { return (still ? to : from).texture; }, get to() { return to.texture; }, get mix() { return done / TILES; }, get passes() { return passes; },
    get rushing() { return rush; },
    /** Finish a rushed sky now, for still pictures. */
    finish() { while (rush) this.update(0, this.wanted, u.uSun.value); },
    wanted: null,
    /** The first sky is marched at once; dt = 0 (a new hour) starts a rushed one. */
    update(dt, params, sun) {
      dt = Math.max(dt, 0); // the first animation frame can carry a time from before the page's own clock
      clock += dt;
      this.wanted = params;
      const gap = ready ? drift(params, sun) : 1;
      if (ready && dt === 0 && gap > 0.02) {
        // A new hour: march the new sky in a quarter of a second, then show it.
        begin(params, sun);
        rush = true;
      }
      if (!ready) {
        begin(params, sun);
        next.scissor.set(0, 0, WIDTH, HEIGHT);
        pass(march, next);
        rotate();
        still = true; // nothing to fade from
        begin(params, sun);
        ready = true;
        return;
      }
      if (rush) {
        for (let k = 0; k < Math.ceil(TILES / 16) && done < TILES; k++) drawTile();
        if (done === TILES) finish(params, sun);
        return;
      }
      // Changing weather is followed faster than a steady sky.
      credit = Math.min(credit + dt * TILES / (CYCLE - 2 * Math.min(1, gap * 2)), 6);
      while (credit >= 1) {
        credit--;
        drawTile();
        if (done === TILES) { rotate(); begin(params, sun); }
      }
    },
  };
}

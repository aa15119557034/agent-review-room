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

// Heaped cumulus: towers built from balls, like the real thing (a wide foot, a few turrets, puffs all over them).
// Kept as a distance field in a tiling box, so the march can stride through clear air and the edge stays sharp.
const HEAP = { span: 48, tall: 9, cell: 0.25, reach: 1 }; // km
// [azimuth in degrees, distance, half width, height]; the first two stand above the hills at the end of the station street.
const HEAPS = [
  [-104, 11.5, 3.5, 7.6], [-69, 13, 3.4, 6.2], [-128, 18, 2.6, 4.2], [-40, 17, 2.4, 4.4], [-10, 13.5, 3.0, 5.4], [22, 18.5, 3.4, 6.2],
  [50, 14, 2.0, 3.0], [78, 17.5, 3.4, 5.8], [108, 13.5, 2.2, 3.4], [135, 18, 3.2, 6.0], [163, 14, 2.6, 4.6], [-162, 18.5, 3.0, 4.8],
  [-88, 21, 2.0, 2.6], [-55, 22, 2.2, 2.8], [5, 22, 2.0, 2.4], [92, 22, 2.2, 2.8], [178, 9, 1.2, 1.4], [35, 8.5, 1.1, 1.3], [-60, 9.5, 0.9, 1.0],
];

function heapField() {
  const n = HEAP.span / HEAP.cell, m = HEAP.tall / HEAP.cell, far = 1e3;
  const field = new Float32Array(n * n * m).fill(far);
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const between = (a, b) => a + (b - a) * random();
  const ball = (x, y, z, r) => {
    const reach = r + HEAP.reach + 0.3, lo = (v) => Math.floor((v - reach) / HEAP.cell), hi = (v) => Math.ceil((v + reach) / HEAP.cell);
    for (let j = Math.max(0, lo(y)); j < Math.min(m, hi(y)); j++) for (let k = lo(z); k < hi(z); k++) for (let i = lo(x); i < hi(x); i++) {
      const d = Math.hypot((i + 0.5) * HEAP.cell - x, (j + 0.5) * HEAP.cell - y, (k + 0.5) * HEAP.cell - z) - r;
      const at = ((i % n) + n) % n + n * (j + m * (((k % n) + n) % n)), was = field[at];
      // Balls melt together a little where they meet, but keep the crease.
      const h = Math.max(0.12 - Math.abs(was - d), 0) / 0.12;
      field[at] = Math.min(was, d) - h * h * 0.03;
    }
  };
  const puffs = (x, y, z, r, count) => {
    for (let k = 0; k < count; k++) {
      const up = between(-0.15, 1), a = between(0, 2 * Math.PI), side = Math.sqrt(1 - up * up), s = r * between(0.36, 0.62);
      ball(x + side * Math.cos(a) * r * 0.86, Math.max(y + up * r * 0.86, s * 0.6), z + side * Math.sin(a) * r * 0.86, s);
    }
  };
  for (const [azimuth, distance, wide, tall] of HEAPS) {
    const a = azimuth * Math.PI / 180, cx = distance * Math.cos(a), cz = distance * Math.sin(a);
    const across = [-Math.sin(a), Math.cos(a)], turrets = Math.max(2, Math.round(wide * 1.7));
    for (let t = 0; t < turrets; t++) {
      // The tallest turret stands off centre; the others step down towards the sides.
      const u = turrets > 1 ? (t / (turrets - 1)) * 2 - 1 : 0, lean = u - 0.25;
      const top = tall * Math.max(0.3, 1 - 0.62 * Math.abs(lean) ** 1.5) * between(0.8, 1.05), off = u * wide * 0.85, deep = between(-0.45, 0.45) * wide;
      let x = cx + across[0] * off + Math.cos(a) * deep, z = cz + across[1] * off + Math.sin(a) * deep;
      let r = Math.min(wide * 0.5, top * 0.42), y = r * 0.55;
      while (y + r * 0.6 < top) {
        ball(x, y, z, r);
        puffs(x, y, z, r, 11);
        y += r * between(0.6, 0.85);
        r *= between(0.86, 0.99);
        x += between(-0.25, 0.25) * r; z += between(-0.25, 0.25) * r;
      }
      ball(x, top - r * 0.75, z, r * 0.8);
      puffs(x, top - r * 0.75, z, r * 0.8, 9);
    }
  }
  const data = new Uint8Array(field.length);
  for (let q = 0; q < data.length; q++) data[q] = Math.round(Math.max(0, Math.min(1, field[q] / HEAP.reach * 0.5 + 0.5)) * 255);
  const texture = new THREE.Data3DTexture(data, n, m, n);
  Object.assign(texture, { format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, unpackAlignment: 1, needsUpdate: true });
  return texture;
}

const MARCH = /* glsl */`
precision highp float;
precision highp sampler3D;
#define HEAP_SPAN ${HEAP.span}.0
#define HEAP_TALL ${HEAP.tall}.0
#define HEAP_REACH ${HEAP.reach}.0
varying vec2 vUv;
uniform sampler3D tNoise, tHeap;
uniform vec3 uSun;
uniform float uTime, uTurn;
uniform float cover, size, base, top, density, detail, tower, cirrus, ambient, relief, heap;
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

// Distance in km to the surface of the heaped clouds. octaves: how many sizes of bump to add. bump returns 0 in a crease, 1 on a head.
float heaped(vec3 p, int octaves, out float bump){
  float scale = size / 3.0, y = (altitude(p) - base) / scale;
  vec3 q = vec3(p.x, y, p.z) / vec3(scale, 1.0, scale);
  bump = 0.5;
  float d = (textureLod(tHeap, vec3(q.x / HEAP_SPAN, clamp(y / HEAP_TALL, 0.005, 0.995), q.z / HEAP_SPAN), 0.0).r * 2.0 - 1.0) * HEAP_REACH;
  d = max(d, y - HEAP_TALL + 0.3);
  if (d < 0.6 && octaves > 0) {
    vec3 w = q + vec3(0.0, -uTime * 0.0035, 0.0);
    vec4 a = textureLod(tNoise, w / 5.6, 0.0);
    // Undersides are smooth: the bumps grow with height.
    float rough = detail * smoothstep(-0.1, 1.2, y);
    float b = a.g;
    d -= rough * (a.g - 0.45) * 0.55;
    if (octaves > 1) { float f = textureLod(tNoise, w / 3.3 + 0.31, 0.0).b; d -= rough * (f - 0.5) * 0.3; b = b * 0.55 + f * 0.45; }
    if (octaves > 2) { float g = textureLod(tNoise, w / 1.25 + 0.67, 0.0).b; d -= rough * (g - 0.5) * 0.12; b = b * 0.75 + g * 0.25; }
    bump = smoothstep(0.32, 0.72, b);
  }
  return max(d, 0.12 - y + 0.35 * (0.5 - bump)) * scale;
}
// x light, y opacity, z thickness.
vec3 marchHeaps(vec3 d, float near, float far, vec3 sun, float jitter){
  float t = near, through = 1.0, light = 0.0, seen = 0.0, tau = 0.0, bump, skip;
  float pixel = 0.0016;
  for (int i = 0; i < 110; i++) {
    if (t > far) break;
    vec3 p = d * t;
    float sd = heaped(p, 3, bump), soft = 0.035 + t * pixel;
    if (sd > soft) { t += max(sd * 0.62, soft); continue; }
    float rho = clamp((soft - sd) / (2.0 * soft), 0.0, 1.0) * density * 0.5, stride = soft * 0.8;
    float depth = 0.0, s = 0.09, along = 0.05;
    for (int k = 0; k < 6; k++) {
      along += s;
      depth += clamp(0.5 - heaped(p + sun * along, k < 3 ? 2 : 1, skip) / 0.12, 0.0, 1.0) * s;
      s *= 1.75;
    }
    float h = clamp((altitude(p) - base) / (top - base), 0.0, 1.0);
    float direct = 0.68 * exp(-depth * 5.0) + 0.32 * exp(-depth * 0.55);
    float open = (0.25 + 0.75 * h) * mix(0.35, 1.0, bump);
    float here = direct * mix(0.72, 1.0, bump) * (1.0 - ambient) + open * ambient;
    // Shade between whole heads: how much room there is a little way out, up and towards the viewer.
    float room = clamp(heaped(p + (vec3(0.0, 0.5, 0.0) - d * 0.4) * size / 3.0, 0, skip) / (0.5 * size / 3.0), 0.0, 1.0);
    here *= mix(0.5, 1.0, room) * mix(0.62, 1.0, smoothstep(0.0, 0.55, h));
    float a = 1.0 - exp(-rho * stride * 40.0);
    light += through * a * here; seen += through * a; tau += rho * stride; through *= 1.0 - a;
    if (through < 0.02) { through = 0.0; break; }
    t += stride;
  }
  return vec3(light / max(seen, 1e-3), 1.0 - through, 1.0 - exp(-tau * 9.0));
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
    if (t > far || heap >= 1.0) break;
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
  if (heap > 0.0) {
    vec3 m = marchHeaps(d, near, min(shell(d, base + HEAP_TALL * size / 3.0), near + 30.0), sun, jitter);
    float share = opacity * (1.0 - heap), other = m.y * heap;
    value = (value * share + m.x * other) / max(share + other, 1e-3);
    opacity = share + other;
    thick = mix(thick, m.z, heap);
    through = 1.0 - opacity;
  }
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
  const u = { tNoise: { value: noise.texture }, tHeap: { value: heapField() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 } };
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
    update(dt, params, sun, hold = false) {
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
      // A reflection is being drawn in this frame: catch up in the next ones, a few tiles at a time.
      if (hold) return;
      for (let k = 0; k < 3 && credit >= 1; k++) {
        credit--;
        drawTile();
        if (done === TILES) { rotate(); begin(params, sun); }
      }
    },
  };
}

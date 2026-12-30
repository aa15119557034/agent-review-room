// 体积云：步进一张全景图（横向方位一圈，纵向 el = v² × 90°），只存 R 明暗、G 不透明度、B 厚薄，颜色在 sky.gdshader 里上。
// 照搬 three.js 版 light-clouds.js；scripts/clouds.gd 每帧只画几小块。
shader_type canvas_item;
render_mode unshaded, blend_disabled;

#define HEAP_SPAN 48.0
#define HEAP_TALL 9.0
#define HEAP_REACH 1.0
uniform sampler3D tNoise : filter_linear, repeat_enable;
uniform sampler3D tHeap : filter_linear, repeat_enable;
uniform vec2 sheet = vec2(4096.0, 1024.0);
uniform vec3 uSun = vec3(0.0, 1.0, 0.0);
uniform float uTime = 0.0;
uniform float cover;
uniform float size;
uniform float base;
uniform float top;
uniform float density;
uniform float detail;
uniform float tower;
uniform float cirrus;
uniform float ambient;
uniform float relief;
uniform float heap;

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
  float d = (textureLod(tHeap, vec3(q.x / HEAP_SPAN, clamp(y / HEAP_TALL, 0.0145, 0.9855), q.z / HEAP_SPAN), 0.0).r * 2.0 - 1.0) * HEAP_REACH;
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

void fragment() {
  vec2 vUv = FRAGCOORD.xy / sheet;
  float el = vUv.y * vUv.y * 1.5707963, az = (vUv.x - 0.5) * 6.2831853;
  vec3 d = vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
  float near = shell(d, base), far = min(shell(d, top), near + 26.0);
  float jitter = fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))));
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
    q = mat2(vec2(0.83, 0.56), vec2(-0.56, 0.83)) * q + vec2(0.0, bend * 1.2);
    // Short fibres that break up along their length.
    float strand = textureLod(tNoise, vec3(q * vec2(0.16, 0.6), 0.4 + uTime * 0.0006), 0.0).a * 0.45
      + textureLod(tNoise, vec3(q * vec2(0.5, 1.7), 0.9), 0.0).a * 0.33 + textureLod(tNoise, vec3(q * vec2(1.3, 3.6), 0.1), 0.0).a * 0.22;
    float patch_ = smoothstep(0.44, 0.6, textureLod(tNoise, vec3(q * 0.06, 0.55), 0.0).a);
    float veil = smoothstep(0.47, 0.68, strand) * patch_ * cirrus * smoothstep(0.1, 0.35, el);
    value = mix(value, 0.95, veil * through / max(opacity + veil * through, 1e-3));
    opacity += veil * through;
  }
  COLOR = vec4(value, opacity, thick, 1.0);
}
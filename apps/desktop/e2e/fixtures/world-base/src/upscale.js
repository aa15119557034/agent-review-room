import * as THREE from 'three';

// 时间超分（只在 ?lab=1 时默认开，`?upscale=off` 关掉，`?scale=0.77` 固定内部分辨率）。
// 思路与 FSR 2、DLSS 相同：每帧用较低的分辨率画，画面错开不到一个像素，再按镜头的移动把前面几帧的细节对齐累积到屏幕分辨率。
// 网页里拿不到 DLSS 和 RT 核心，three 自带的 TAAU / FSR 节点只支持 WebGPURenderer，
// 而小岛有一百多处改写的 GLSL 材质，所以在现有 WebGL2 管线里自己写。锐化照 AMD FSR 1 的 RCAS（MIT）思路。
//   1. 内部画面的每个像素按错开后的真实位置加权，拼出当前帧；
//   2. 用深度算出这一点上一帧在屏幕哪里，取回历史；没有逐物体的速度，会动的东西靠下一步；
//   3. 历史颜色超出周围九个像素的范围就收回来，避免拖影；累积了多少帧记在 alpha 里，刚露出来的地方更快跟上。

export const LEVELS = [1, 0.88, 0.77, 0.67];

const VERT = 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

const RESOLVE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tNow, tDepth, tPast;
uniform vec2 uIn, uOut, uJitter; // sizes in pixels; how far the picture was moved, in internal pixels
uniform mat4 uToPast;            // clip space of this frame to that of the last one
uniform sampler2D tMoving;        // 1 where cloth moves by itself: the camera's motion says nothing about it
uniform float uKeep, uReversed;  // uKeep 0 = no history
vec3 toY(vec3 c) { return vec3(dot(c, vec3(.25, .5, .25)), dot(c, vec3(.5, 0., -.5)), dot(c, vec3(-.25, .5, -.25))); }
vec3 toRgb(vec3 c) { float t = c.x - c.z; return vec3(t + c.y, c.x + c.z, t - c.y); }
// Catmull-Rom in five reads: plain bilinear history would blur a little more every frame.
vec4 past(vec2 uv) {
  vec2 p = uv * uOut, c = floor(p - .5) + .5, f = p - c;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
  vec2 w12 = w1 + w2, a = (c - 1.) / uOut, b = (c + w2 / w12) / uOut, d = (c + 2.) / uOut;
  vec4 mid = textureLod(tPast, b, 0.);
  vec3 sum = mid.rgb * w12.x * w12.y + textureLod(tPast, vec2(b.x, a.y), 0.).rgb * w12.x * w0.y + textureLod(tPast, vec2(a.x, b.y), 0.).rgb * w0.x * w12.y
    + textureLod(tPast, vec2(d.x, b.y), 0.).rgb * w3.x * w12.y + textureLod(tPast, vec2(b.x, d.y), 0.).rgb * w12.x * w3.y;
  float all = w12.x * w12.y + w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return vec4(max(sum / all, 0.), mid.a);
}
void main() {
  vec2 p = vUv * uIn;
  ivec2 base = ivec2(floor(p + uJitter)), top = ivec2(uIn) - 1;
  vec3 sum = vec3(0.), m1 = vec3(0.), m2 = vec3(0.), lo = vec3(9.), hi = vec3(-9.);
  float all = 0., best = 0., front = uReversed > .5 ? 0. : 1.;
  vec2 at = vUv;
  float grow = uOut.x / uIn.x;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 t = clamp(base + ivec2(x, y), ivec2(0), top);
    vec3 c = toY(texelFetch(tNow, t, 0).rgb);
    vec2 away = vec2(base + ivec2(x, y)) + .5 - uJitter - p;
    float w = exp(-2.3 * grow * dot(away, away));
    sum += c * w; all += w;
    m1 += c; m2 += c * c; lo = min(lo, c); hi = max(hi, c);
    best = max(best, exp(-1.6 * grow * grow * dot(away, away)));
    // The nearest surface around the pixel carries its edge along with it.
    float z = texelFetch(tDepth, t, 0).r;
    if (uReversed > .5 ? z > front : z < front) { front = z; at = (vec2(t) + .5 - uJitter) / uIn; }
  }
  vec3 now = sum / all;
  vec4 clip = uToPast * vec4(at * 2. - 1., uReversed > .5 ? front : front * 2. - 1., 1.);
  vec2 from = vUv + (clip.xy / clip.w * .5 + .5 - at);
  if (uKeep < .5 || clip.w <= 0. || any(lessThan(from, vec2(0.))) || any(greaterThan(from, vec2(1.)))) { gl_FragColor = vec4(toRgb(now), best); return; }
  vec4 old = past(from);
  vec3 was = toY(old.rgb), mean = m1 / 9., dev = sqrt(max(m2 / 9. - mean * mean, 0.));
  float moved = length((from - vUv) * uOut);
  dev *= mix(1.7, 1.3, clamp(moved * .5, 0., 1.));
  vec3 a = max(mean - dev, lo), b = min(mean + dev, hi), half_ = .5 * (b - a) + .0015, mid = .5 * (a + b);
  vec3 off = (was - mid) / half_;
  float over = max(abs(off.x), max(abs(off.y), abs(off.z)));
  if (over > 1.) was = mid + (was - mid) / over;
  // History that had to be pulled a long way belongs to something else: trust it less.
  float frames = min(old.a, mix(14., 8., clamp(moved * .25, 0., 1.))) * (1. - .65 * clamp((over - 1.) * .35, 0., 1.));
  frames = min(frames, mix(frames, 2.5, texture2D(tMoving, vUv).r));
  float add = max(best, .06);
  gl_FragColor = vec4(max(toRgb((was * frames + now * add) / (frames + add)), 0.), frames + add);
}`;

const SHARPEN = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform float uSharp;
float luma(vec3 c) { return dot(c, vec3(.5, 1., .5)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), top = textureSize(tColor, 0) - 1;
  vec3 e = texelFetch(tColor, p, 0).rgb;
  vec3 b = texelFetch(tColor, clamp(p + ivec2(0, -1), ivec2(0), top), 0).rgb, d = texelFetch(tColor, clamp(p + ivec2(-1, 0), ivec2(0), top), 0).rgb;
  vec3 f = texelFetch(tColor, clamp(p + ivec2(1, 0), ivec2(0), top), 0).rgb, h = texelFetch(tColor, clamp(p + ivec2(0, 1), ivec2(0), top), 0).rgb;
  vec3 lo = min(min(b, d), min(f, h)), hi = max(max(b, d), max(f, h));
  // As much sharpening as the four neighbours allow without leaving 0..1.
  vec3 low = min(lo, e) / (4. * max(hi, 1e-4)), high = (1. - max(hi, e)) / (4. * lo - 4. - 1e-4);
  vec3 lobes = max(-low, high);
  float lobe = clamp(max(lobes.r, max(lobes.g, lobes.b)), -.1875, 0.) * uSharp;
  // Less on single noisy pixels.
  float l = luma(e), mean = .25 * (luma(b) + luma(d) + luma(f) + luma(h));
  float span = max(max(luma(hi), l) - min(luma(lo), l), 1e-4);
  lobe *= 1. - .5 * clamp(abs(mean - l) / span, 0., 1.);
  gl_FragColor = vec4(clamp((lobe * (b + d + f + h) + e) / (4. * lobe + 1.), 0., 1.), 1.);
}`;

const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };

export function upscaleWanted() {
  const query = new URLSearchParams(location.search);
  return query.get('lab') === '1' && query.get('upscale') !== 'off';
}

/** Textures pick their mip level from the internal pixels, which is blurrier than the screen can show. Call before any material compiles. */
export function sharpenMips(bias = -0.7) {
  const chunk = THREE.ShaderChunk, needle = 'texture2D( map, vMapUv )';
  if (!chunk.map_fragment.includes(needle)) throw new Error('three changed map_fragment');
  chunk.map_fragment = chunk.map_fragment.replace(needle, `texture2D( map, vMapUv, ${bias.toFixed(2)} )`);
}

/** Takes over sizes, jitter and the last pass of the pipeline. Call after installAntialias. */
export function installUpscale({ pipeline, camera }) {
  const query = new URLSearchParams(location.search), asked = Number(query.get('scale'));
  const fixed = asked >= 0.5 && asked <= 1 ? asked : 0;
  const out = new THREE.Vector2(1, 1), pool = new Map();
  const FIELDS = ['sceneRT', 'compRT', 'raysRT', 'bloom', 'bloomUp'];
  const makeTarget = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  let past = makeTarget(), next = makeTarget();
  const now = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const quad = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  let moving = null;
  const resolve = quad(RESOLVE, {
    tNow: { value: null }, tPast: { value: null }, tDepth: pipeline.uDepth, uIn: { value: pipeline.size }, uOut: { value: out },
    tMoving: { value: blank }, uJitter: { value: new THREE.Vector2() }, uToPast: { value: new THREE.Matrix4() }, uKeep: { value: 0 }, uReversed: { value: pipeline.reversed ? 1 : 0 },
  });
  const sharpen = quad(SHARPEN, { tColor: { value: null }, uSharp: { value: Number(query.get('sharp') ?? 0.8) } });
  const frame = { value: 0 };

  const setSize = pipeline.setSize.bind(pipeline), blit = pipeline._blit.bind(pipeline), render = pipeline.render.bind(pipeline), dispose = pipeline.dispose.bind(pipeline);
  const free = () => {
    if (pipeline.sceneRT) keepCurrent();
    for (const level of pool.values()) { for (const field of FIELDS) pipeline[field] = level[field]; level.depth.dispose(); dispose(); }
    pool.clear();
    for (const field of FIELDS) pipeline[field] = undefined;
  };
  function keepCurrent() {
    pool.set(pipeline.scale, { size: pipeline.size.clone(), depth: pipeline.uDepth.value, ...Object.fromEntries(FIELDS.map((f) => [f, pipeline[f]])) });
  }
  function useLevel(scale) {
    if (pipeline.sceneRT) keepCurrent();
    pipeline.scale = scale;
    const level = pool.get(scale);
    if (level) {
      pipeline.size.copy(level.size);
      for (const field of FIELDS) pipeline[field] = level[field];
      pipeline.uDepth.value = level.depth;
      pipeline.uScene.value = level.sceneRT.texture;
      return;
    }
    for (const field of FIELDS) pipeline[field] = undefined; // still in the pool: setSize must not free them
    pipeline.size.set(1, 1);
    setSize(out.x, out.y, 1);
    pipeline.compRT.depthBuffer = false;
  }
  pipeline.scale = fixed || 0.77;
  pipeline.setSize = (w, h, ratio) => {
    const W = Math.round(w * ratio), H = Math.round(h * ratio);
    if (out.x === W && out.y === H && pipeline.sceneRT) return;
    free();
    out.set(W, H);
    past.setSize(W, H); next.setSize(W, H);
    api.reset();
    useLevel(pipeline.scale);
  };
  pipeline.dispose = () => { free(); past.dispose(); next.dispose(); now.dispose(); resolve.dispose(); sharpen.dispose(); };

  const view = new THREE.Matrix4(), before = new THREE.Matrix4(), clean = new THREE.Matrix4(), cleanInverse = new THREE.Matrix4(), eye = new THREE.Vector3(NaN, 0, 0);
  let keep = false;
  pipeline.render = (world, cam, dt) => {
    cam.updateMatrixWorld();
    if (!pipeline.hasPrev || !(eye.distanceToSquared(cam.position) < 16)) keep = false; // a cut
    eye.copy(cam.position);
    clean.copy(cam.projectionMatrix); cleanInverse.copy(cam.projectionMatrixInverse);
    view.multiplyMatrices(clean, cam.matrixWorldInverse);
    resolve.uniforms.uToPast.value.copy(view).invert().premultiply(before);
    const i = frame.value % 32 + 1, jitter = resolve.uniforms.uJitter.value.set(halton(i, 2) - 0.5, halton(i, 3) - 0.5);
    cam.projectionMatrix.elements[8] -= 2 * jitter.x / pipeline.size.x;
    cam.projectionMatrix.elements[9] -= 2 * jitter.y / pipeline.size.y;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    try { render(world, cam, dt); } finally {
      cam.projectionMatrix.copy(clean); cam.projectionMatrixInverse.copy(cleanInverse);
    }
    before.copy(view);
    keep = true;
    frame.value = (frame.value + 1) % 1024;
  };
  pipeline._blit = (pass, output) => {
    if (pass !== pipeline.finalMat || output !== null) return blit(pass, output);
    const { x, y } = pipeline.size, u = resolve.uniforms;
    if (now.width !== x || now.height !== y) now.setSize(x, y);
    blit(pass, now);
    u.tNow.value = now.texture; u.tPast.value = past.texture; u.uKeep.value = keep ? 1 : 0;
    if (moving) drawMoving();
    blit(resolve, next);
    sharpen.uniforms.tColor.value = next.texture;
    blit(sharpen, null);
    [past, next] = [next, past];
  };

  /** The outline of the moving cloth at half size, a little wider than the cloth itself. Whatever stands in front only loses some smoothing. */
  function drawMoving() {
    const { renderer } = pipeline, { target, mesh, world, camera: cam } = moving;
    const w = Math.ceil(out.x / 2), h = Math.ceil(out.y / 2);
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    const was = renderer.getRenderTarget(), auto = renderer.autoClear, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target); renderer.setClearColor(0, 1); renderer.autoClear = true;
    mesh.matrixWorld.copy(moving.source.matrixWorld);
    renderer.render(world, cam);
    renderer.setRenderTarget(was); renderer.setClearColor(colour, alpha); renderer.autoClear = auto;
    resolve.uniforms.tMoving.value = target.texture;
  }

  const api = {
    /** Cloth that moves in its vertex shader. Call once its wind is in place. */
    watch(source, cam) {
      if (!source) return;
      const world = new THREE.Scene(), material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: 0xffffff, toneMapped: false, depthTest: false, depthWrite: false });
      material.onBeforeCompile = (shader, renderer) => { source.userData.sway?.(shader, renderer); };
      material.customProgramCacheKey = () => 'moving-cloth';
      const mesh = new THREE.Mesh(source.geometry, material);
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      world.add(mesh); world.matrixWorldAutoUpdate = false;
      moving = { source, mesh, world, camera: cam, target: new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }) };
    },
    out, fixed, target: now, materials: [[resolve, () => next], [sharpen, () => null]],
    get scale() { return pipeline.scale; },
    get sharp() { return sharpen.uniforms.uSharp.value; }, set sharp(value) { sharpen.uniforms.uSharp.value = value; },
    /** The history is kept at screen size, so changing the internal size does not show as a jump. */
    setScale(scale) { if (scale !== pipeline.scale) useLevel(scale); },
    /** Make the buffers of every level now, so that a later change costs nothing. */
    warm(levels, renderer) {
      const was = pipeline.scale, target = renderer.getRenderTarget();
      for (const level of levels) {
        useLevel(level);
        for (const rt of [pipeline.sceneRT, pipeline.compRT, ...pipeline.bloom, ...pipeline.bloomUp]) renderer.initRenderTarget(rt);
      }
      useLevel(was);
      renderer.setRenderTarget(target);
    },
    reset() { keep = false; },
    /** Sampling patterns of the last pass change every frame: the history averages them away. Call after all other patches. */
    animateNoise() {
      const m = pipeline.finalMat;
      m.fragmentShader = m.fragmentShader.replace(/dot\(\s*gl_FragCoord\.xy\s*,/g, 'dot(gl_FragCoord.xy + 5.588238 * uTaaFrame,')
        .replace('uniform vec2 uRes;', 'uniform vec2 uRes;\nuniform float uTaaFrame;');
      if (!m.fragmentShader.includes('uniform float uTaaFrame;')) throw new Error('Final pass changed: uRes is gone');
      m.uniforms.uTaaFrame = noiseFrame;
      m.needsUpdate = true;
    },
  };
  const noiseFrame = { get value() { return frame.value % 64; } };
  return api;
}

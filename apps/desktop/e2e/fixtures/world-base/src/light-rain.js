import * as THREE from 'three';
import { GUST_GLSL, gustAt } from './light-gust.js';

// 实验区的雨（只在 ?lab=1 时安装，`?rain=old` 退回原来的雨丝）。小雨、大雨、雷暴各有样子：
//   1 从天上往下拍一张高度图：雨丝落到哪儿停、水花溅在哪儿、哪里是屋檐，都从它来，屋檐下没有雨；
//   2 雨丝：小雨又细又短、慢慢飘；大雨长而密；雷暴跟着阵风一阵阵斜扫；
//   3 地面水花、屋檐滴水（小雨是一滴滴，大雨连成串）；
//   4 远处雨幕和贴地水汽（在最后合成那一步，按距离算，不用粒子）；
//   5 雷暴的分叉闪电，连同它周围的云一起亮。
// 高度图第四批的积雪还要用。

const MAP = { x: 284, z: 924, size: 128, texels: 1024 }; // metres, world
const SOFT = /sakura|cherry|petal|sway|flora|foliage|vegetation|leaf|sprig|nobori|wire|weather|glint|steam|shadow|grass/i;

/** World height of the highest solid thing over each 12.5 cm cell; leaves, flags and wires do not count. */
export function coverMap({ renderer, scene, boxes, floor }) {
  const { size, texels } = MAP;
  const camera = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 1, 90);
  camera.position.set(MAP.x, floor + 60, MAP.z);
  camera.up.set(0, 0, -1);
  camera.lookAt(MAP.x, floor, MAP.z);
  camera.layers.enableAll();
  const target = new THREE.WebGLRenderTarget(texels, texels, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uFloor: { value: floor } },
    vertexShader: `varying float vY;
      void main() {
        vec4 at = vec4(position, 1.);
        #ifdef USE_INSTANCING
          at = instanceMatrix * at;
        #endif
        at = modelMatrix * at;
        vY = at.y;
        gl_Position = projectionMatrix * viewMatrix * at;
      }`,
    fragmentShader: 'uniform float uFloor; varying float vY; void main() { gl_FragColor = vec4(vY - uFloor, 0., 0., 1.); }',
  });
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
    const names = `${o.name} ${o.parent?.name} ${[].concat(o.material).map((m) => m.name).join()}`;
    if (!o.isMesh || !o.castShadow && [].concat(o.material).some((m) => m.transparent && !m.isShaderMaterial) || SOFT.test(names) || o.renderOrder < 0) { o.visible = false; hidden.push(o); }
  });
  const before = { override: scene.overrideMaterial, background: scene.background, target: renderer.getRenderTarget(), shadows: renderer.shadowMap.autoUpdate, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  scene.overrideMaterial = material;
  scene.background = null;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0, 1);
  renderer.clear();
  renderer.render(scene, camera);
  const raw = new Uint16Array(texels * texels * 4);
  renderer.readRenderTargetPixels(target, 0, 0, texels, texels, raw);
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.colour, before.alpha);
  scene.overrideMaterial = before.override;
  scene.background = before.background;
  renderer.shadowMap.autoUpdate = before.shadows;
  for (const o of hidden) o.visible = true;
  target.dispose();
  material.dispose();
  // Rows run from +z to -z in the picture; store them along +z.
  const height = new Float32Array(texels * texels);
  for (let row = 0; row < texels; row++) for (let col = 0; col < texels; col++) {
    height[row * texels + col] = THREE.DataUtils.fromHalfFloat(raw[((texels - 1 - row) * texels + col) * 4]);
  }
  // Shops are drawn without a ceiling: close them.
  const blocked = new Uint8Array(texels * texels); // under such a ceiling there is nothing for snow to lie on
  const cell = size / texels, x0 = MAP.x - size / 2, z0 = MAP.z - size / 2;
  for (const { aabb: b } of boxes) {
    const from = (v, o) => Math.max(0, Math.floor((v - o) / cell)), to = (v, o) => Math.min(texels, Math.ceil((v - o) / cell));
    for (let row = from(b[2], z0); row < to(b[5], z0); row++) for (let col = from(b[0], x0); col < to(b[3], x0); col++) {
      const i = row * texels + col;
      if (height[i] < b[4] - floor) { height[i] = b[4] - floor; blocked[i] = 1; }
    }
  }
  const texture = new THREE.DataTexture(Uint16Array.from(height, (v) => THREE.DataUtils.toHalfFloat(v)), texels, texels, THREE.RedFormat, THREE.HalfFloatType);
  texture.name = 'lab-cover';
  texture.needsUpdate = true;
  return { texture, height, blocked, cell, x0, z0, floor };
}

/** Points along the eaves: a roof 2 to 8 m up whose edge drops at least 1.4 m, 25 cm apart. */
function eaves({ height, cell, x0, z0, floor }) {
  const N = MAP.texels, found = [];
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let row = 8; row < N - 8; row++) for (let col = 8; col < N - 8; col++) {
    const h = height[row * N + col];
    if (h < 2 || h > 8) continue;
    for (const [dx, dz] of sides) {
      const at = (k) => height[(row + dz * k) * N + col + dx * k];
      const ground = at(2);
      // Half a metre of roof behind, not falling away from the edge: water runs towards it.
      if (h - ground < 1.4 || h - at(1) < 1 || Math.abs(at(-2) - h) > 0.35 || Math.abs(at(-4) - h) > 0.6 || at(-4) < h - 0.02) continue;
      if ((dx ? row : col) % 2) continue;
      found.push([x0 + (col + 0.5 + dx * 0.55) * cell, h + floor - 0.06, z0 + (row + 0.5 + dz * 0.55) * cell, ground + floor]);
      break;
    }
  }
  return found;
}

const COVER_GLSL = /* glsl */`
uniform sampler2D uCover;
uniform vec4 uCoverBox; // corner x, z, 1 / size, floor height
float lbCover(vec2 at) {
  vec2 uv = (at - uCoverBox.xy) * uCoverBox.z;
  if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) > 1.) return -1e3;
  return textureLod(uCover, uv, 0.).r + uCoverBox.w;
}
`;
const HEAD = /* glsl */`
uniform vec4 uClimateWater, uClimateWind, uClimateFx;
uniform vec3 uCentre;
uniform vec3 uPath; // drift east and south, metres fallen
${GUST_GLSL}
${COVER_GLSL}
`;

// Streak colour: rain is lit by the sky behind and around it, so it takes the sky's colour, brighter than the street.
const LIT = 'uniform vec3 uLit;';

function instanced(count, seed) {
  const plane = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.setIndex(plane.index);
  g.setAttribute('position', plane.attributes.position);
  g.setAttribute('uv', plane.attributes.uv);
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, random), 4));
  return g;
}

function layer(scene, name, geometry, uniforms, vertexShader, fragmentShader, extra = {}) {
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ name: `weather-lab-${name}`, uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...extra }));
  mesh.name = `weather-lab-${name}`;
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = 11;
  scene.add(mesh);
  return mesh;
}

const DROPS = 17000, SPLASHES = 3600;

const DROP_VERT = /* glsl */`${HEAD}
attribute vec4 aSeed;
varying vec2 vAt;
varying float vK;
void main() {
  float rain = uClimateWater.x, seed = aSeed.w;
  // Drizzle floats down in short fine threads; heavy rain falls fast, so the eye sees longer strokes.
  float heavy = smoothstep(.12, .85, rain);
  float speed = mix(3.6, 9.5, heavy) * (.8 + .4 * seed);
  vec3 span = vec3(26., 15., 26.);
  vec3 d = aSeed.xyz * span;
  d.y -= uPath.z * (.8 + .4 * seed);
  d.xz += uPath.xy * (.8 + .2 * seed);
  vec3 at = mod(d - uCentre + .5 * span, span) - .5 * span + uCentre;
  float gust = lbGust(at.xz, uClimateWind);
  vec2 push = uClimateWind.xy * (gust + .35 * uClimateWind.z) * mix(3., 6.5, heavy);
  vec3 fall = vec3(push.x, -speed, push.y);
  float far = length(at - uCentre);
  vK = smoothstep(.7, 2.4, far) * (1. - smoothstep(9., 13., far)) * (1. - smoothstep(5.4, 7.4, abs(at.y - uCentre.y)));
  // Heavy rain comes in sheets: where the gust is, more of it.
  float sheet = mix(1., .45 + .75 * lbNoise(at.xz * .23 + uPath.xy * .11), heavy) * (1. + .5 * gust * heavy);
  vK *= step(seed * .999, sheet * .85) * step(lbCover(at.xz), at.y);
  float stroke = speed * mix(.026, .034, heavy) * (.75 + .5 * aSeed.x);
  float wide = mix(.0042, .0062, heavy) * (.7 + .6 * seed);
  vec4 eye = viewMatrix * vec4(at, 1.);
  // Never thinner than about a pixel, but then fainter.
  float pixel = -eye.z * .00125;
  vK *= min(1., wide / pixel) * mix(1.7, 1., heavy);
  wide = max(wide, pixel);
  vec2 along = (viewMatrix * vec4(normalize(fall), 0.)).xy;
  float show = length(along);
  along = show > .01 ? along / show : vec2(0., 1.);
  eye.xy += along * position.y * stroke * max(show, .1) + vec2(along.y, -along.x) * position.x * wide * 2.;
  vAt = uv * 2. - 1.;
  gl_Position = vK > .004 && eye.z < -.3 ? projectionMatrix * eye : vec4(2., 2., 2., 1.);
}`;
const DROP_FRAG = /* glsl */`${LIT}
varying vec2 vAt;
varying float vK;
void main() {
  float a = (1. - vAt.x * vAt.x) * smoothstep(1., .5, abs(vAt.y));
  gl_FragColor = vec4(uLit, a * vK * .62);
}`;

// A small crown: a ring opening on the surface and a few droplets thrown up from it.
const SPLASH_VERT = /* glsl */`${HEAD}
attribute vec4 aSeed;
varying vec2 vAt;
varying float vAge, vK, vSeed;
void main() {
  float rain = uClimateWater.x, life = uClimateFx.y * (2.3 + 1.1 * aSeed.z) + aSeed.w * 7.;
  float turn = floor(life);
  vAge = life - turn;
  vSeed = fract(aSeed.x * 17. + turn * .618);
  vec2 span = vec2(22.), d = fract(aSeed.xy + fract(turn * vec2(.7549, .5698))) * span;
  vec2 xz = mod(d - uCentre.xz + .5 * span, span) - .5 * span + uCentre.xz;
  float h = lbCover(xz), far = length(xz - uCentre.xz);
  // Not on the edge of something: the picture there would hang in the air.
  float edge = max(abs(lbCover(xz + vec2(.13, 0.)) - h), abs(lbCover(xz + vec2(0., .13)) - h));
  vK = smoothstep(.8, 2., far) * (1. - smoothstep(7., 11., far)) * step(edge, .06) * step(-100., h);
  float size = mix(.045, .115, smoothstep(.15, 1., rain)) * (.45 + 1.1 * vSeed * vSeed) * (.55 + .45 * smoothstep(0., .3, vAge));
  vec4 eye = viewMatrix * vec4(xz.x, h + size * .52, xz.y, 1.);
  eye.xy += position.xy * vec2(size * 1.5, size);
  eye.z += .03;
  vAt = vec2(uv.x * 2. - 1., uv.y);
  gl_Position = vK > .01 && eye.z < -.4 ? projectionMatrix * eye : vec4(2., 2., 2., 1.);
}`;
const SPLASH_FRAG = /* glsl */`${LIT}
varying vec2 vAt;
varying float vAge, vK, vSeed;
void main() {
  float a = 0.;
  for (int i = 0; i < 5; i++) {
    float k = float(i) - 2., spread = k * .3 + .2 * sin(vSeed * 40. + k * 9.);
    float up = 2.6 * (.75 + .25 * sin(vSeed * 70. + k * 5.));
    vec2 drop = vec2(spread * (.3 + 1.1 * vAge), .06 + up * vAge * (1. - vAge) );
    vec2 away = (vAt - drop) * vec2(1.5, 1.);
    a += smoothstep(.09, .02, length(away)) * .7 * step(.35, fract(vSeed * 13. + k * .37));
  }
  float ring = length(vec2(vAt.x, (vAt.y - .06) * 4.)) - .15 - .7 * vAge;
  a += smoothstep(.12, 0., abs(ring)) * .5;
  a += .5 * exp(-dot(vec2(vAt.x, vAt.y - .15), vec2(vAt.x, vAt.y - .15)) * 9.) * (1. - vAge);
  gl_FragColor = vec4(uLit, min(a, 1.) * vK * (1. - vAge * vAge) * .7);
}`;

// Water leaving the eaves. Single drops in drizzle; in heavy rain the beads join into strings.
const DRIP_VERT = /* glsl */`${HEAD}
attribute vec4 aEave;
attribute float aBead;
varying vec2 vAt;
varying float vK;
void main() {
  float rain = uClimateWater.x, run = max(rain, .16 * uClimateWater.y), seed = lbHash(floor(aEave.xz * 8.));
  float drop = aEave.y - aEave.w, time = sqrt(drop / 4.9);
  float rate = mix(.35, 1.15, smoothstep(.1, .9, run)) * (.7 + .6 * seed);
  float cycle = fract(uClimateFx.y * rate + seed * 9. + aBead * .27), t = cycle / rate;
  float y = aEave.y - 4.9 * t * t;
  vec3 at = vec3(aEave.x, y, aEave.z);
  float gust = lbGust(at.xz, uClimateWind);
  at.xz += uClimateWind.xy * gust * .45 * t * t;
  float speed = 9.8 * t;
  // In a downpour some spots pour in a string, the rest still drip.
  float pour = smoothstep(.45, .9, rain) * step(seed, .4);
  float length_ = clamp(speed * mix(.02, .055, smoothstep(.3, 1., rain)) * (1. + 1.4 * pour), .025, .6);
  vec4 eye = viewMatrix * vec4(at, 1.);
  float pixel = -eye.z * .00125, wide = mix(.005, .008, rain) * (1. + .6 * pour), far = -eye.z;
  vK = step(t, time) * step(seed * .8 + aBead * .2, run * 1.2 + .05) * smoothstep(1.6, 4., far) * (1. - smoothstep(18., 30., far)) * min(1., wide / pixel + .25);
  wide = max(wide, pixel);
  eye.xy += vec2(position.x * wide * 2., position.y * length_);
  vAt = uv * 2. - 1.;
  gl_Position = vK > .01 && eye.z < -.4 ? projectionMatrix * eye : vec4(2., 2., 2., 1.);
}`;
const DRIP_FRAG = /* glsl */`${LIT}
varying vec2 vAt;
varying float vK;
void main() { gl_FragColor = vec4(uLit * 1.3, (1. - vAt.x * vAt.x) * smoothstep(1., .3, abs(vAt.y)) * vK * .9); }`;

// Lightning: a trunk with branches, each a jagged path turned to face the camera.
const BOLT_SEGMENTS = 420;
function boltPath(seed) {
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const lines = [];
  const grow = (x, y, end, lean, width, depth) => {
    while (y > end && lines.length < BOLT_SEGMENTS) {
      const step = 14 + 34 * random(), nx = x + (random() - 0.5) * 46 + lean * step, ny = y - step;
      lines.push([x, y, nx, ny, width]);
      if (depth < 3 && random() < (depth ? 0.12 : 0.2)) grow(nx, ny, Math.max(end, ny - (100 + 380 * random()) / (depth + 1)), lean + (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.8), width * 0.45, depth + 1);
      x = nx; y = ny;
      width *= depth ? 0.93 : 0.995;
      lean *= depth ? 0.9 : 0.8;
    }
  };
  grow(0, 1250, -40, (random() - 0.5) * 0.7, 1, 0);
  return lines;
}
function createBolt(scene, uniforms) {
  const g = new THREE.BufferGeometry(), a = new Float32Array(BOLT_SEGMENTS * 12), b = new Float32Array(BOLT_SEGMENTS * 12), index = [];
  for (let i = 0; i < BOLT_SEGMENTS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  g.setAttribute('position', new THREE.BufferAttribute(a, 3)); // along, height, side
  g.setAttribute('aEnd', new THREE.BufferAttribute(b, 3)); // the segment's direction, width
  g.setIndex(index);
  const mesh = layer(scene, 'bolt', g, uniforms, /* glsl */`
    attribute vec3 aEnd;
    uniform vec3 uBoltFoot, uBoltSide;
    varying float vSide, vWide;
    void main() {
      vec4 eye = viewMatrix * vec4(uBoltFoot + uBoltSide * position.x + vec3(0., position.y, 0.), 1.);
      vec2 across = normalize(vec2(-aEnd.y, aEnd.x));
      eye.xy += across * position.z * (2. + 8. * aEnd.z);
      vSide = position.z; vWide = aEnd.z;
      gl_Position = projectionMatrix * eye;
    }`, /* glsl */`
    uniform float uBolt;
    varying float vSide, vWide;
    void main() {
      float core = smoothstep(.55, .1, abs(vSide)), glow = 1. - abs(vSide);
      gl_FragColor = vec4((vec3(5., 5.2, 6.) * core + vec3(.5, .55, 1.) * glow * glow) * uBolt * (.35 + .65 * vWide), 1.);
    }`, { blending: THREE.AdditiveBlending });
  mesh.renderOrder = 10;
  return (seed) => {
    const lines = boltPath(seed);
    lines.forEach(([x, y, nx, ny, width], i) => {
      for (let k = 0; k < 4; k++) {
        const end = k > 1, o = (i * 4 + k) * 3;
        a.set([end ? nx : x, end ? ny : y, k % 2 ? 1 : -1], o);
        b.set([nx - x, ny - y, width], o);
      }
    });
    g.setDrawRange(0, lines.length * 6);
    g.attributes.position.needsUpdate = g.attributes.aEnd.needsUpdate = true;
    return mesh;
  };
}

// Final picture: rain too far away to draw as drops, spray hanging over the ground, and the cloud lit up around a bolt.
const PARS = /* glsl */`
uniform mat4 uRainView;
uniform vec4 uRainAir;   // rain, gust, time, outdoors
uniform vec3 uRainColour;
uniform vec3 uRainPush;  // lean of the falling rain (world), distance fallen
uniform vec4 uRainGround; // floor height, bolt direction x, z, bolt brightness
float wbRainHash(vec2 p) { vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
// One sheet of streaks on a cylinder around the eye.
float wbRainSheet(vec3 dir, float reach, float range, float seed) {
  float flat_ = max(length(dir.xz), .15);
  vec2 at = vec2(atan(dir.x, dir.z) * reach, dir.y / flat_ * reach);
  // Lean: the part of the wind across the view.
  at.x += at.y * dot(uRainPush.xy, vec2(dir.z, -dir.x) / flat_);
  float cell = .075 * sqrt(reach), column = floor(at.x / cell), h = wbRainHash(vec2(column, seed));
  float long_ = 1.5 + 1.1 * h, y = (at.y + uRainPush.z * (.85 + .3 * h)) / long_ + h * 19.;
  float k = wbRainHash(vec2(column + seed * 31., floor(y)));
  float wide = max(.07, fwidth(at.x / cell) * .7);
  if (range < reach) return 0.;
  float across = abs(fract(at.x / cell) - .25 - .5 * k);
  float down = fract(y);
  return smoothstep(wide, 0., across) * smoothstep(0., .25, down) * smoothstep(.75, .3, down) * step(.45, k) * min(1., .07 / wide)
    * smoothstep(.9, .5, abs(dir.y));
}
vec3 wbRain(vec3 col, vec3 viewRay, float range, bool sky) {
  vec3 dir = mat3(uRainView) * viewRay, eye = uRainView[3].xyz;
  float rain = uRainAir.x, heavy = smoothstep(.3, .95, rain);
  // Veil: grows with distance, drifting past in curtains.
  float angle = atan(dir.x, dir.z);
  float band = .5 + .3 * sin(angle * 9. + uRainAir.z * .21) + .2 * sin(angle * 23. - uRainAir.z * .33 + dir.y * 6.);
  float reach = min(range, 260.);
  float tau = (heavy + .25 * rain) * reach * (.0022 + .0042 * heavy * band) * (sky ? .5 * smoothstep(.55, -.05, dir.y) : 1.);
  // Spray over the ground, half a metre deep.
  float h0 = max(eye.y - uRainGround.x, 0.), h1 = max(h0 + dir.y * min(range, 90.), 0.), dh = (h1 - h0) / .55;
  float low = abs(dh) < .001 ? exp(-h0 / .55) : (exp(-h0 / .55) - exp(-h1 / .55)) / dh;
  tau += sky ? 0. : heavy * heavy * .05 * min(range, 90.) * low * (.7 + .6 * uRainAir.y);
  col = mix(uRainColour, col, exp(-tau * uRainAir.w));
  float sheets = wbRainSheet(dir, 9., range, 1.) * .55 + wbRainSheet(dir, 17., range, 2.) * .6 + wbRainSheet(dir, 34., range, 3.) * .6;
  return mix(col, uRainColour * 1.35, clamp(sheets * uRainAir.w * smoothstep(.1, 1., rain) * (.4 + .35 * band), 0., .6));
}
vec3 wbBoltGlow(vec3 viewRay) {
  vec3 dir = mat3(uRainView) * viewRay;
  vec2 side = dir.xz / max(length(dir.xz), .01);
  float near = max(dot(side, uRainGround.yz), 0.);
  float cloud = .55 + .45 * sin(dir.x * 21. + sin(dir.y * 17.) * 2.) * sin(dir.y * 26. + dir.z * 13.);
  return vec3(.42, .5, .74) * uRainGround.w * pow(near, 26.) * smoothstep(-.02, .42, dir.y) * (.35 + cloud);
}
`;

export function createLabRain({ renderer, scene, camera, look, station, weather, cover, colour }) {
  const old = new URLSearchParams(location.search).get('rain') === 'old';
  const floor = station.root.position.y;
  if (old) return null;
  const { uClimateWater, uClimateWind, uClimateFx } = weather.uniforms;
  const lit = { value: new THREE.Vector3() }, centre = { value: new THREE.Vector3() }, path = { value: new THREE.Vector3() };
  const shared = { uClimateWater, uClimateWind, uClimateFx, uCentre: centre, uPath: path, uLit: lit,
    uCover: { value: cover.texture }, uCoverBox: { value: new THREE.Vector4(cover.x0, cover.z0, 1 / MAP.size, floor) } };
  scene.getObjectByName('weather-rain')?.layers.disableAll();
  const drops = layer(scene, 'drops', instanced(DROPS, 911), shared, DROP_VERT, DROP_FRAG);
  const splashes = layer(scene, 'splashes', instanced(SPLASHES, 417), shared, SPLASH_VERT, SPLASH_FRAG);
  const edges = eaves(cover), BEADS = 4;
  const strings = instanced(1, 1);
  strings.deleteAttribute('aSeed');
  const eave = new Float32Array(edges.length * BEADS * 4), bead = new Float32Array(edges.length * BEADS);
  edges.forEach((edge, i) => { for (let k = 0; k < BEADS; k++) { eave.set(edge, (i * BEADS + k) * 4); bead[i * BEADS + k] = k; } });
  strings.setAttribute('aEave', new THREE.InstancedBufferAttribute(eave, 4));
  strings.setAttribute('aBead', new THREE.InstancedBufferAttribute(bead, 1));
  strings.instanceCount = edges.length * BEADS;
  const drips = layer(scene, 'drips', strings, shared, DRIP_VERT, DRIP_FRAG);
  const foot = { value: new THREE.Vector3() }, side = { value: new THREE.Vector3(1, 0, 0) }, brightness = { value: 0 };
  const strike = createBolt(scene, { uBoltFoot: foot, uBoltSide: side, uBolt: brightness });
  const bolt = strike(1);

  const final = look.pipeline.finalMat, uniforms = { uRainView: { value: camera.matrixWorld }, uRainAir: { value: new THREE.Vector4() }, uRainColour: { value: new THREE.Vector3() }, uRainPush: { value: new THREE.Vector3() }, uRainGround: { value: new THREE.Vector4(floor, 0, 1, 0) } };
  let source = final.fragmentShader;
  const at = source.lastIndexOf('col *= uExposure;');
  if (at < 0) throw new Error('Final stage changed, cannot install the rain');
  source = `${source.slice(0, at)}if (uRainAir.x > .02 && uHaze > 0.) {
      vec3 wbRay = normalize(vec3(ray, -1.));
      bool wbOpen = wbD >= uFar * .9;
      if (wbOpen && uRainGround.w > .001) col += wbBoltGlow(wbRay);
      col = wbRain(col, wbRay, range, wbOpen);
    }
    ${source.slice(at)}`;
  final.fragmentShader = source.replace('void main(){', `${PARS}\nvoid main(){`);
  Object.assign(final.uniforms, uniforms);
  final.needsUpdate = true;

  const ahead = new THREE.Vector3();
  let time = weather.state.time, struck = weather.state.thunder, fallen = 0;
  return {
    cover, box: shared.uCoverBox.value, uniforms, eaves: edges.length, meshes: [drops, splashes, drips, bolt],
    update() {
      const s = weather.state, dt = Math.min(0.1, Math.max(0, s.time - time));
      time = s.time;
      const rain = s.rain, heavy = THREE.MathUtils.smoothstep(rain, 0.12, 0.85), gust = gustAt(s, camera.position.x, camera.position.z);
      centre.value.copy(camera.position);
      // Drops share one drift, so that a passing gust speeds them up together and nothing jumps.
      const push = (gust + 0.35 * s.wind) * (3 + 3.5 * heavy);
      path.value.x += s.dx * push * dt;
      path.value.y += s.dz * push * dt;
      path.value.z += dt * (3.6 + 5.9 * heavy);
      fallen = path.value.z;
      drops.visible = splashes.visible = rain > 0.01;
      drops.geometry.instanceCount = Math.round(DROPS * Math.min(1, 0.55 + 0.5 * rain));
      splashes.geometry.instanceCount = Math.round(SPLASHES * Math.min(1, rain * 1.05));
      drips.visible = edges.length > 0 && (rain > 0.01 || s.wet > 0.35 && s.ice < 0.5 && s.snowfall < 0.01);
      const { horizon, night } = colour();
      const flash = uClimateFx.value.x, lift = 1 + 0.6 * night;
      uniforms.uRainColour.value.set(horizon.x * 0.92 + 0.11 * flash, horizon.y * 0.95 + 0.13 * flash, horizon.z + 0.18 * flash);
      lit.value.copy(uniforms.uRainColour.value).multiplyScalar(1.7 * lift).addScalar(0.02);
      uniforms.uRainAir.value.set(rain, gust, time, s.outdoor);
      const lean = push / 9;
      uniforms.uRainPush.value.set(s.dx * lean, s.dz * lean, fallen);
      if (s.thunder !== struck) {
        struck = s.thunder;
        // Somewhere in front of the viewer, off centre, far behind the town.
        camera.getWorldDirection(ahead);
        const turn = Math.atan2(ahead.x, ahead.z) + (((struck * 0.618) % 1) - 0.5) * 0.9, x = Math.sin(turn), z = Math.cos(turn);
        foot.value.set(camera.position.x + x * 1500, floor, camera.position.z + z * 1500);
        side.value.set(z, 0, -x);
        uniforms.uRainGround.value.y = x; uniforms.uRainGround.value.z = z;
        strike(struck * 7919 + 13);
      }
      brightness.value = flash;
      bolt.visible = flash > 0.02;
      uniforms.uRainGround.value.w = flash;
    },
  };
}

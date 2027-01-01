import * as THREE from 'three';

// 水景园池子里的锦鲤：一条鱼的身子、尾和鳍用代码做，八条实例，花色画在一张图里，沿池边慢慢绕着游，身子跟着摆。
// 游动全在顶点着色器里算，不占 CPU。

const COUNT = 8, LENGTH = 0.56;

/** x runs from the nose (+) to the tail (-). uv.x: along the body; uv.y: 0.5 = back, 0 and 1 = belly. */
function fish() {
  const position = [], uv = [], index = [];
  const RINGS = 18, SIDES = 12;
  const half = (k) => 0.062 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + k * 0.94) ** 0.62), 0.8) * (1 - 0.25 * k) + 0.008;
  for (let r = 0; r <= RINGS; r++) for (let s = 0; s <= SIDES; s++) {
    const k = r / RINGS, a = (s / SIDES) * Math.PI * 2, w = half(k);
    position.push((0.5 - k * 0.78) * LENGTH, -Math.cos(a) * w * 0.95, Math.sin(a) * w * 0.85);
    uv.push(k * 0.78, s / SIDES);
  }
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < SIDES; s++) { const a = r * (SIDES + 1) + s, b = a + SIDES + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
  // Close the snout.
  { const n = position.length / 3; position.push(0.515 * LENGTH, 0, 0); uv.push(0, 0.5); for (let s = 0; s < SIDES; s++) index.push(n, s + 1, s); }
  // Flat fins, drawn from both sides: tail (forked), back fin, two side fins.
  const fin = (points, v = 0.5) => { const n = position.length / 3; for (const [x, y, z] of points) { position.push(x * LENGTH, y * LENGTH, z * LENGTH); uv.push(0.86, v); } for (let i = 1; i + 1 < points.length; i++) index.push(n, n + i, n + i + 1); };
  // Seen from above, so the tail is laid over a little instead of standing on edge.
  fin([[-0.27, 0, 0], [-0.4, 0.07, 0.055], [-0.52, 0.1, 0.12], [-0.45, 0.02, 0.035], [-0.42, 0, 0]]);
  fin([[-0.27, 0, 0], [-0.4, -0.02, -0.05], [-0.52, -0.02, -0.11], [-0.45, 0, -0.03], [-0.42, 0, 0]]);
  fin([[0.12, 0.1, 0], [0.02, 0.17, 0.01], [-0.1, 0.12, 0.01], [-0.12, 0.08, 0]]);
  for (const side of [1, -1]) fin([[0.24, -0.02, 0.09 * side], [0.18, -0.03, 0.22 * side], [0.1, -0.03, 0.23 * side], [0.14, -0.02, 0.1 * side]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** One strip per fish: 紅白, 山吹, 昭和 and so on. */
function skins() {
  const W = 256, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H * COUNT;
  const g = c.getContext('2d');
  let seed = 77;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const LOOK = [['#fbf6ee', ['#e2431f']], ['#f0a62b', []], ['#fbf6ee', ['#e2431f', '#23242a']], ['#f3692a', []], ['#fbf6ee', ['#e2431f']], ['#2d2f36', ['#e2431f', '#fbf6ee']], ['#f6f1e6', ['#23242a']], ['#fbf6ee', ['#ee6a2c']]];
  LOOK.forEach(([base, spots], i) => {
    g.save(); g.beginPath(); g.rect(0, i * H, W, H); g.clip(); g.translate(0, i * H);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    spots.forEach((colour, k) => {
      g.fillStyle = colour;
      for (let n = 0; n < (k ? 5 : 3); n++) {
        const x = (k ? random() : (n + 0.35 + random() * 0.4) / 3.4) * W * 0.8, y = H / 2 + (random() - 0.5) * 18, r = (k ? 7 : 22) + random() * 9;
        g.beginPath();
        for (let a = 0; a < 7; a += 0.5) g.lineTo(x + Math.cos(a) * r * (0.8 + random() * 0.4), y + Math.sin(a) * r * 0.75 * (0.8 + random() * 0.4));
        g.fill();
      }
    });
    // Eyes, a paler belly at both edges and paler fins.
    g.fillStyle = '#17181b'; for (const y of [0.3, 0.7]) { g.beginPath(); g.ellipse(W * 0.07, H * y, 4, 3, 0, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,250,240,.55)'; g.fillRect(0, 0, W, 8); g.fillRect(0, H - 8, W, 8); g.fillRect(W * 0.8, 0, W * 0.2, H);
    g.restore();
  });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  return map;
}

/** centre: world position of the middle of the pond at swimming depth; rx, rz: its half sizes. */
export function createKoi({ toon, centre, rx, rz }) {
  const time = { value: 0 }, material = toon({ map: skins(), side: THREE.DoubleSide, name: 'garden-koi' });
  material.customProgramCacheKey = () => 'garden-koi';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uKoiTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `uniform float uKoiTime;
        // Where fish i is at time t: a loop round the pond with its own size, pace and wobble.
        vec2 koiPath(float i, float t) {
          float a = i * 2.4 + t * (.055 + .012 * sin(i * 5.)) * (mod(i, 3.) < 1. ? -1. : 1.);
          float r = .36 + .34 * fract(i * .618) + .07 * sin(a * 3. + i) + .04 * sin(t * .23 + i * 2.);
          return vec2(cos(a) * ${rx.toFixed(2)}, sin(a) * ${rz.toFixed(2)}) * r;
        }
        mat2 koiTurn;
        void main() {
          float koi = float(gl_InstanceID);
          vec2 koiAt = koiPath(koi, uKoiTime), koiWay = normalize(koiPath(koi, uKoiTime + .2) - koiAt);`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv = vec2(uv.x, (koi + clamp(uv.y, .02, .98)) / ${COUNT.toFixed(1)});`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = vec3(objectNormal.x * koiWay.x - objectNormal.z * koiWay.y, objectNormal.y, objectNormal.x * koiWay.y + objectNormal.z * koiWay.x);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float back = clamp((.5 - position.x / ${LENGTH.toFixed(2)}) , 0., 1.02);
          transformed.z += sin(uKoiTime * 4.2 + koi * 1.7 - back * 4.4) * .055 * back * back; // the wave grows towards the tail
          transformed *= .8 + .45 * fract(koi * .37);
          transformed = vec3(transformed.x * koiWay.x - transformed.z * koiWay.y, transformed.y + .02 * sin(uKoiTime * .4 + koi), transformed.x * koiWay.y + transformed.z * koiWay.x);
          transformed.xz += koiAt;
        }`);
  };
  const mesh = new THREE.InstancedMesh(fish(), material, COUNT), still = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i++) mesh.setMatrixAt(i, still);
  mesh.name = 'garden-koi';
  mesh.position.copy(centre);
  mesh.receiveShadow = true;
  // The shader moves them, so the bounds are those of the pond.
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-rx, -0.1, -rz), new THREE.Vector3(rx, 0.15, rz));
  mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new THREE.Sphere());
  const start = performance.now();
  mesh.onBeforeRender = () => { time.value = (performance.now() - start) / 1000; };
  return mesh;
}

import * as THREE from 'three';
import { POND } from './garden.js';
import { ROUND, STEP, snowField } from './light-snow-field.js';

// 实验区的积雪（只在 ?lab=1 时安装，`?snow=old` 退回原来只刷白的做法）。
// 用 light-rain.js 的顶视高度图铺一张雪面：天上看得到的朝上的面，按积雪量长出厚度，边上圆下去；
// 屋檐下、店里、太陡的面和细杆不积雪。地面、屋顶、长椅、车顶、墙头是同一张雪面，所以高低错落都跟着原来的东西走。

const AREA = { x0: 252, z0: 892, x1: 312, z1: 952 }; // metres, world
const CHUNK = 96; // cells
export const DEPTH = 0.27; // metres of snow when the weather's snow amount is 1

function build(field, floor) {
  const { w, d, h, reach, cells, cell, x0, z0 } = field, meshes = [];
  const rim = ROUND / cell, round = (k) => { const t = Math.min(1, Math.max(0, k / rim)); return Math.sqrt(t * (2 - t)); };
  for (let R = 0; R < d; R += CHUNK) for (let C = 0; C < w; C += CHUNK) {
    const position = [], slope = [], depth = [], index = [], ids = new Map();
    const corner = (r, c, of) => {
      // Corners are shared between cells of the same surface, not across an edge.
      let sum = 0, n = 0, near = Infinity, xs = 0, zs = 0, dx = 0, dz = 0, level = h[of];
      const get = (y, x) => (y < 0 || x < 0 || y >= d || x >= w ? -1 : y * w + x);
      const four = [[r - 1, c - 1], [r - 1, c], [r, c - 1], [r, c]].map(([y, x]) => get(y, x)).map((i) => (i >= 0 && Math.abs(h[i] - level) < STEP * 1.6 && cells[i] ? i : -1));
      for (const i of four) { if (i < 0) { near = 0; continue; } sum += h[i]; n++; near = Math.min(near, reach[i]); }
      const mean = n ? sum / n : level, key = `${r},${c},${Math.round(mean * 12)}`;
      if (ids.has(key)) return ids.get(key);
      const at = (k) => (four[k] < 0 ? mean : h[four[k]]), deep = (k) => (four[k] < 0 ? 0 : round(reach[four[k]]));
      xs = (at(1) + at(3) - at(0) - at(2)) / 2 / cell; zs = (at(2) + at(3) - at(0) - at(1)) / 2 / cell;
      dx = (deep(1) + deep(3) - deep(0) - deep(2)) / 2 / cell; dz = (deep(2) + deep(3) - deep(0) - deep(1)) / 2 / cell;
      const id = position.length / 3;
      const mid = four.reduce((a, i) => a + (i < 0 ? 0 : round(reach[i])), 0) / 4;
      position.push(x0 + c * cell, mean + floor, z0 + r * cell);
      slope.push(xs, zs, dx, dz);
      depth.push(near <= 0 ? -0.12 : mid);
      ids.set(key, id);
      return id;
    };
    for (let r = R; r < Math.min(d, R + CHUNK); r++) for (let c = C; c < Math.min(w, C + CHUNK); c++) {
      const i = r * w + c;
      if (!cells[i]) continue;
      const a = corner(r, c, i), b = corner(r, c + 1, i), e = corner(r + 1, c, i), f = corner(r + 1, c + 1, i);
      if ((r + c) % 2) index.push(a, e, b, b, e, f); else index.push(a, e, f, a, f, b);
    }
    if (!index.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(position.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aSlope', new THREE.Float32BufferAttribute(slope, 4));
    g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    g.setIndex(index);
    g.computeBoundingSphere();
    g.boundingSphere.radius += DEPTH;
    meshes.push(g);
  }
  return meshes;
}

export function createLabSnow({ scene, station, weather, cover, ramp }) {
  if (!cover || new URLSearchParams(location.search).get('snow') === 'old') return null;
  const at = station.root.position, px = at.x + POND.x, pz = at.z + POND.z;
  const keep = (x, z, height) => {
    if (((x - px) / (POND.rx + 0.15)) ** 2 + ((z - pz) / (POND.rz + 0.15)) ** 2 < 1 && height < pondTop) return false;
    return height > -0.25;
  };
  const pondTop = (scene.getObjectByName('garden-water')?.position.y ?? cover.floor) - cover.floor + 0.2;
  const field = snowField({ ...cover, texels: Math.round(Math.sqrt(cover.height.length)) }, AREA, keep);
  const uniforms = { uSnowDepth: { value: 0 }, uSnowEdge: { value: new THREE.Vector4(AREA.x0, AREA.z0, AREA.x1, AREA.z1) },
    uSnowSteps: weather.groundSteps.uGroundSteps, uSnowStepCount: weather.groundSteps.uGroundCount };
  const material = new THREE.MeshToonMaterial({ color: 0xf1f5fb, gradientMap: ramp ?? null, name: 'lab-snow', transparent: false });
  const own = material.onBeforeCompile; // the toon hook on the prototype
  material.onBeforeCompile = function (shader, renderer) {
    own.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('void main', () => `attribute vec4 aSlope;
      attribute float aDepth;
      uniform float uSnowDepth;
      uniform vec4 uSnowEdge;
      varying vec3 vSnowAt;
      varying float vSnowDeep;
      float snDrift(vec2 p) { return .5 + .27 * sin(p.x * .83 + 1.7 * sin(p.y * .51)) + .23 * sin(p.y * 1.27 - 1.3 * sin(p.x * .67)); }
      void main`)
      .replace('#include <beginnormal_vertex>', () => `
        float snFade = clamp(min(min(position.x - uSnowEdge.x, uSnowEdge.z - position.x), min(position.z - uSnowEdge.y, uSnowEdge.w - position.z)) / 6., 0., 1.);
        float snAmount = uSnowDepth * snFade * (.72 + .56 * snDrift(position.xz));
        vec2 snSlope = aSlope.xy * .8 + aSlope.zw * snAmount
          + uSnowDepth * .56 * vec2(snDrift(position.xz + vec2(.2, 0.)) - snDrift(position.xz - vec2(.2, 0.)), snDrift(position.xz + vec2(0., .2)) - snDrift(position.xz - vec2(0., .2))) / .4;
        vec3 objectNormal = normalize(vec3(-snSlope.x, 1., -snSlope.y));`)
      .replace('#include <begin_vertex>', () => `
        vec3 transformed = position + vec3(0., aDepth * snAmount - .035 * (1. - smoothstep(0., .05, uSnowDepth * snFade)) + (aDepth < 0. ? -.02 : 0.), 0.);
        vSnowAt = transformed; vSnowDeep = aDepth;`);
    const output = '#include <opaque_fragment>';
    if (!shader.fragmentShader.includes(output)) throw new Error('No place to colour the snow');
    shader.fragmentShader = shader.fragmentShader.replace('void main', () => `varying vec3 vSnowAt;
      varying float vSnowDeep;
      uniform vec4 uSnowSteps[12];
      uniform int uSnowStepCount;
      float snHash(vec2 p) { vec3 a = fract(p.xyx * vec3(.1031, .1030, .0973)); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
      void main`)
      .replace(output, () => `{
        // Footprints: pressed, so darker and bluer, with a bright lip.
        for (int i = 0; i < 12; i++) {
          if (i >= uSnowStepCount) break;
          vec2 p = vSnowAt.xz - uSnowSteps[i].xy;
          if (dot(p, p) > .1) continue;
          vec2 f = vec2(cos(uSnowSteps[i].z), sin(uSnowSteps[i].z)), q = vec2(dot(p, vec2(f.y, -f.x)), dot(p, f));
          float d = length(q * vec2(1.9, 1.)) - .15, left = 1. - smoothstep(9., 16., uSnowSteps[i].w);
          outgoingLight *= 1. - .38 * left * smoothstep(.015, -.02, d);
          outgoingLight *= 1. + .12 * left * smoothstep(.03, 0., abs(d - .02));
        }
        // Light scatters inside snow: shade turns blue rather than grey, and the finest grain glitters close by.
        outgoingLight = mix(vec3(dot(outgoingLight, vec3(.2126, .7152, .0722))), outgoingLight, .55);
        float snL = dot(outgoingLight, vec3(.2126, .7152, .0722));
        outgoingLight = mix(outgoingLight * vec3(.93, .985, 1.09), outgoingLight, smoothstep(.12, .6, snL));
        float snNear = 1. - smoothstep(3., 11., length(cameraPosition - vSnowAt));
        outgoingLight *= 1. + snNear * (.09 * (snHash(floor(vSnowAt.xz * 70.)) - .5) + 1.1 * step(.9965, snHash(floor(vSnowAt.xz * 110.) + 7.)) * smoothstep(.3, .8, snL));
      }
      ${output}`);
  };
  material.customProgramCacheKey = () => 'lab-snow';
  const group = new THREE.Group();
  group.name = 'lab-snow';
  for (const geometry of build(field, cover.floor)) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'lab-snow';
    mesh.receiveShadow = true;
    mesh.userData.walkable = false;
    group.add(mesh);
  }
  group.visible = false;
  scene.add(group);
  let triangles = 0;
  for (const mesh of group.children) triangles += mesh.geometry.index.count / 3;
  return {
    group, triangles, chunks: group.children.length,
    update() {
      const snow = weather.state.snow;
      uniforms.uSnowDepth.value = DEPTH * snow ** 1.35;
      group.visible = snow > 0.03;
    },
  };
}

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ATMOSPHERE, TERRAIN_LOOKUP, NOISE_TEX } from '../upstream/petalwake/src/shaders/common.js';
import { SKY_UNIFORMS } from '../upstream/petalwake/src/world/sky.js';

const MODEL_URL = new URL('/station-foliage/cascade-rocks/cascade-rocks.glb', import.meta.url);

// X/Z offsets are relative to the measured lip of the impact pool. In each model +Z faces the water.
// Recessed toes enter the existing gravel terrace. The higher backs stay at the wall side of the shelf.
export const CASCADE_ROCK_SHELVES = [
  { name: 'cascade-terrace', offset: [-8.91, 8.14], outward: [-0.21, -0.98], rad: [5.5, 2.36], seat: -0.11, toeDepth: 0.72 },
  { name: 'cascade-angled-shelf', offset: [9.39, -7.15], outward: [-0.86, -0.51], rad: [4.25, 2.16], seat: -0.10, toeDepth: 0.61 },
  { name: 'cascade-wet-toe', offset: [11.71, -17.78], outward: [-0.98, -0.19], rad: [2.73, 1.57], seat: 0.04, toeDepth: 0.46 },
];
const HIGH_LEDGE = { name: 'cascade-high-ledge', offset: [20.013, 2.524], outward: [-0.879, -0.477], rad: [3.15, 2.75], seat: -0.47 };

function paintMaterial(island, dayLedge = false) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  const { timeOfDay } = island;
  uniforms.uRockExposure = { value: timeOfDay === 'afternoon' ? 0.63 : timeOfDay === 'night' ? 0.32 : 0.49 };
  return new THREE.ShaderMaterial({
    name: 'cascade-ledge-stone', uniforms, vertexColors: true,
    vertexShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
void main(){
  vec4 world = modelMatrix * vec4(position, 1.0);
  vStonePos = world.xyz;
  vStoneNormal = normalize(mat3(modelMatrix) * normal);
  vStonePigment = color.rgb;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
uniform float uRockExposure;
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${NOISE_TEX}
void main(){
  vec3 n = normalize(vStoneNormal);
  float baked = texture(uLightTex, worldUV(vStonePos.xz)).r;
  vec3 weights = pow(abs(n), vec3(5.0));
  weights /= dot(weights, vec3(1.0));
  vec4 grain = ntex(vStonePos.zy * 4.8) * weights.x
             + ntex(vStonePos.xz * 4.8) * weights.y
             + ntex(vStonePos.xy * 4.8) * weights.z;
  vec4 chip = ntex((vStonePos.xz + vStonePos.y * vec2(0.67, 0.32)) * 23.0 + grain.xy * 8.0);
  float relief = grain.b * 0.68 + chip.r * 0.32;
  float face = smoothstep(-0.09, 0.38, dot(n, uSunDir) + 0.19 * (relief - 0.5));
  float sun = mix(0.08, 1.0, baked) * face;
  float sky = smoothstep(-0.42, 0.57, n.y + 0.22 * n.x - 0.26 * n.z);
  vec3 light = mix(vec3(0.28, 0.39, 0.68), vec3(0.75, 0.85, 1.09), sky);
  light += uSunColor * sun * ${timeOfDay === 'afternoon' ? '0.17' : '0.35'};
  light *= mix(vec3(0.78, 0.88, 1.0), vec3(1.16, 1.02, 0.91), smoothstep(8.0, 109.0, vStonePos.y));
  light *= 0.83 + 0.20 * smoothstep(0.38, 0.46, relief) + 0.12 * smoothstep(0.57, 0.64, relief);
  float wet = 1.0 - smoothstep(0.04, 1.2, vStonePos.y);
  float green = smoothstep(0.35, 0.85, n.y + 1.25 * (grain.r - 0.5)) * smoothstep(0.32, 0.49, chip.a + grain.g * 0.17);
  vec3 pigment = mix(vStonePigment, mix(vec3(0.048, 0.092, 0.043), vec3(0.22, 0.31, 0.066), grain.b), green);
  pigment *= mix(vec3(1.0), vec3(0.42, 0.60, 0.64), wet);${dayLedge ? `
  // The embedded ledge shares the cliff's muted daylight limestone rather than the gravel's warmth.
  float stoneValue = dot(pigment, vec3(0.2126, 0.7152, 0.0722));
  pigment = mix(pigment, vec3(stoneValue), 0.52) * vec3(0.89, 0.85, 0.81);` : ''}
  vec3 stone = applyAtmosphere(pigment * light * uRockExposure, vStonePos);
  // The geometry supplies its own contours. Keep the post outline off the strata and wet toes.
  gl_FragColor = vec4(stone, 0.0);
}`,
  });
}

// Vertex colour carries the broad occlusion bake. The texture adds sharper
// pockets of shade, exposed mineral veins and moisture between ledges.
function gorgeMaterial(island, erosion) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  uniforms.uErosion = { value: erosion };
  const day = island.timeOfDay === 'afternoon';
  return new THREE.ShaderMaterial({
    name: 'cascade-weathered-limestone', uniforms, vertexColors: true,
    vertexShader: `
varying vec3 vP, vN, vRock;
varying vec2 vWeather;
void main(){
  vP = position;
  vN = normal;
  vRock = color.rgb;
  vWeather = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: `
varying vec3 vP, vN, vRock;
varying vec2 vWeather;
uniform sampler2D uErosion;
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${NOISE_TEX}
void main(){
  vec3 wear = texture(uErosion, vWeather).rgb;
  vec2 outcrop = vP.xz + vP.y * vec2(0.43, 0.76);
  float patina = ntex(outcrop * 11.5).r;
  float fringe = smoothstep(0.015, 0.155, min(vWeather.x, 1.0 - vWeather.x));
  vec3 face = normalize(cross(dFdx(vP), dFdy(vP)));
  vec3 n = normalize(mix(vN, face, 0.32));
  float damp = smoothstep(0.39, 0.75, wear.b);
  float moss = smoothstep(0.48, 0.91, n.y + (wear.b - 0.51) * 1.26 + 0.43 * (patina - 0.5));
  moss *= smoothstep(0.01, 0.10, min(vWeather.y, 1.0 - vWeather.y)) * fringe;
  vec3 stone = vRock * (0.52 + wear.r * 0.70);
  stone *= mix(vec3(1.03, 1.01, 0.94), vec3(0.61, 0.75, 0.89), damp * 0.67);
  stone *= 0.91 + 0.11 * smoothstep(0.35, 0.55, patina) + 0.07 * smoothstep(0.48, 0.60, wear.r);
  stone = mix(stone, mix(vec3(0.059, 0.083, 0.037), vec3(0.158, 0.212, 0.074), wear.r), moss);
  float baked = texture(uLightTex, worldUV(vP.xz)).r;
  float sun = max(0.0, dot(n, uSunDir));
  sun = mix(sun, floor(sun * 4.0 + 0.5) / 4.0, 0.52);
  vec3 sky = mix(uAmbGround, uAmbSky, 0.53 + 0.44 * n.y);
  vec3 light = sky * ${day ? 'vec3(0.98, 1.03, 1.16)' : 'vec3(1.50, 1.60, 1.78)'};
  light += uSunColor * sun * baked * ${day ? '0.32' : '0.64'} * mix(0.52, 1.0, fringe);
  vec3 col = stone * light * (0.63 + 0.37 * wear.g);
  gl_FragColor = vec4(applyAtmosphere(col, vP), 0.0);
}`,
  });
}

function shingleMesh({ base, dir }, material, stones) {
  const points = [], colors = [];
  // Irregular cross sections with broad planes and a chipped upper bevel.
  const contour = [[-1,-0.4],[-0.7,-1],[0.54,-1],[0.97,-0.34],[0.86,0.56],[0.39,1],[-0.47,0.84],[-1,0.52]];
  let seed = 7199;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [a, d, y, w, h, depth] of stones) {
    const lean = random() * 0.46 - 0.23, tilt = random() * 0.38 - 0.19;
    const value = 0.27 + random() * 0.11;
    const stone = [value * 1.12, value * 0.89, value * 0.76];
    const moss = [0.125, 0.185, 0.055];
    const sections = [[-1, 0.80], [-0.52, 1], [0.59, 0.96], [0.92, 0.76], [1, 0.49]];
    const rings = sections.map(([v, radius]) => contour.map(([u, z]) => {
      const x = a + w * (u * radius + lean * v + (random() - 0.5) * 0.12);
      const apron = Math.min(v + 0.51, 0) * Math.min(3.2, h / depth);
      const s = d + depth * (z * radius + tilt * u + (random() - 0.5) * 0.22 + apron);
      const lift = Math.min(h, w) * (tilt * u + (random() - 0.5) * 0.10);
      return [base.x - dir.y * x + dir.x * s, y + h * v + lift, base.z + dir.x * x + dir.y * s];
    }));
    const triangle = (a, b, c, pigment) => {
      points.push(...a, ...b, ...c);
      colors.push(...pigment, ...pigment, ...pigment);
    };
    for (let i = 0; i < contour.length; ++i) {
      const j = (i + 1) % contour.length;
      for (let k = 1; k < rings.length; ++k) {
        const lo = rings[k - 1], hi = rings[k];
        const face = k === 4 && random() > 0.44 ? moss : stone;
        triangle(lo[i], lo[j], hi[i], face);
        triangle(hi[i], lo[j], hi[j], face);
      }
      if (i > 0 && j > 0) {
        const cap = rings.at(-1);
        triangle(cap[0], cap[i], cap[j], moss);
        triangle(rings[0][0], rings[0][j], rings[0][i], stone);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.walkable = false;
  return mesh;
}

// In shallow reaches the wet margin runs past the nominal centreline
// width. Sample the visible river mesh and set stones into the actual bed.
function riverShingle(island, material) {
  const { rows, mesh, group } = island.river;
  const pos = mesh.geometry.getAttribute('position');
  const stride = pos.count / rows.length;
  const banks = [];
  let seed = 975;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 12; i < rows.length - 2; i += 4 + Math.floor(random() * 13)) {
    const r = rows[i];
    const j = i * stride + (random() > 0.5 ? 0 : stride - 1);
    const width = Math.hypot(pos.getX(j) - r.x, pos.getZ(j) - r.z);
    const across = new THREE.Vector2(pos.getX(j) - r.x, pos.getZ(j) - r.z).normalize();
    let distance = width;
    while (distance > 0.5 && island.heightAt(r.x + across.x * distance, r.z + across.y * distance) > r.y) distance -= 0.16;
    const size = 0.49 + random() * 0.83;
    const count = Math.floor(4 + random() * 6);
    for (let k = 0; k < count; ++k) {
      const scale = size * (k ? 0.23 + random() * 0.47 : 1.0);
      const along = k ? (random() - 0.5) * size * 6 : 0;
      const lane = distance + (random() - 0.4) * 1.25;
      const x = r.x + across.x * lane + r.tx * along;
      const z = r.z + across.y * lane + r.tz * along;
      const bed = island.heightAt(x, z);
      if (Math.abs(bed - r.y) > 0.69) continue;
      banks.push([x, -z, bed - scale * 0.11, scale, scale * (0.39 + random() * 0.43), scale * 0.87]);
    }
  }
  const stone = shingleMesh({ base: { x: 0, z: 0 }, dir: { x: 0, y: -1 } }, material, banks);
  stone.name = 'river-bank-shingle';
  group.add(stone);
}

/** Adds the authored geomorphology as a visual layer over the upstream terrain and collisions. */
export async function addCascadeRocks(island) {
  const loader = new GLTFLoader();
  const [gltf, wall, erosion] = await Promise.all([
    loader.loadAsync(MODEL_URL.href),
    loader.loadAsync(new URL('cascade-gorge.glb', MODEL_URL).href),
    new THREE.TextureLoader().loadAsync(new URL('gorge-erosion.png', MODEL_URL).href),
  ]);
  erosion.flipY = false;
  const gorge = wall.scene.getObjectByName('cascade-gorge');
  if (!gorge?.isMesh || !gorge.geometry.hasAttribute('color') || !gorge.geometry.hasAttribute('uv')) {
    throw new Error('Missing cascade-gorge mesh or bake attributes');
  }
  gorge.material.dispose();
  gorge.material = gorgeMaterial(island, erosion);
  gorge.userData.walkable = false;
  const material = paintMaterial(island);
  const ledgePaint = island.timeOfDay === 'afternoon' ? paintMaterial(island, true) : material;
  const group = new THREE.Group();
  group.name = 'cascade-rock-shelves';
  const { base } = island.river.fall;
  const placed = [];
  for (const shelf of [...CASCADE_ROCK_SHELVES, HIGH_LEDGE]) {
    const object = gltf.scene.getObjectByName(shelf.name);
    if (!object?.isMesh) throw new Error(`cascade shelf GLB is missing ${shelf.name}`);
    const x = base.x + shelf.offset[0], z = base.z + shelf.offset[1];
    const y = island.terrain.heightAt(x, z) + shelf.seat;
    object.position.set(x, y, z);
    object.rotation.y = Math.atan2(...shelf.outward);
    object.material = shelf === HIGH_LEDGE ? ledgePaint : material;
    object.userData.walkable = false;
    group.add(object);
    placed.push({ ...shelf, world: [x, y, z] });
  }
  group.add(gorge);
  const rocks = shingleMesh(island.river.fall, material, [
    [19, 0, 0, 5.6, 2.5, 3.7], [23, 4, -0.4, 3, 2, 2.4],
    [-18, 7, -0.5, 3.3, 2, 3], [-16, 10, -0.7, 1.4, 1.4, 1.7],
  ]);
  rocks.name = 'cascade-bank-stones';
  group.add(rocks);
  riverShingle(island, material);
  island.root.add(group);
  return { group, shelves: placed.slice(0, CASCADE_ROCK_SHELVES.length), ledge: placed.at(-1) };
}

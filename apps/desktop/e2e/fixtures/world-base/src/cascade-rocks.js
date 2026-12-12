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

// Fine joints and moss share a world-space field, so neither stops at a
// triangulation edge. Frequencies below are in texels per metre (ntex).
const STONE_DETAIL = /* glsl */ `
vec3 stoneDetail(vec3 rock, vec3 p, float up, float damp, float cover) {
  vec2 slope = vec2(dot(p.xz, vec2(0.81, -0.59)) + 0.27 * p.y, p.y + dot(p.xz, vec2(0.21, 0.46)));
  vec2 cap = p.xz + p.y * vec2(-0.53, 0.34);
  vec4 bed = ntex(slope * vec2(32.0, 89.0));
  vec4 rag = ntex(cap * 118.0 + bed.ba * 9.0);
  vec4 fleck = ntex(slope * vec2(245.0, 320.0) + rag.rg * 12.0);
  // A broken dark joint with a pale worn edge on the higher plane.
  float seam = bed.r + 0.12 * (rag.b - 0.5) + 0.042 * (fleck.r - 0.5) - 0.51;
  float width = clamp(fwidth(seam), 0.005, 0.12);
  float gate = smoothstep(0.41, 0.59, bed.g) * (1.0 - smoothstep(0.026, 0.072, width));
  float joint = (1.0 - smoothstep(0.004, 0.019 + width, abs(seam))) * gate;
  float lip = (1.0 - smoothstep(0.005, 0.022 + width, abs(seam - 0.035))) * gate;
  float wash = 0.43 * bed.a + 0.42 * rag.r + 0.15 * fleck.b;
  float mineral = smoothstep(0.41, 0.48, wash) * 0.13 + smoothstep(0.56, 0.62, wash) * 0.14;
  rock *= 0.88 + mineral - 0.46 * joint + 0.18 * lip;
  // The moss recedes below the splash line and catches the bevels in
  // small islands. Keep its underside cooler than the exposed yellow tips.
  float tuft = 0.48 * rag.g + 0.32 * fleck.a + 0.20 * bed.b;
  float bias = 0.22 * (up - 0.72) + 0.16 * (damp - 0.5) + 0.24 * (cover - 0.5);
  float moss = smoothstep(0.499, 0.544, tuft + bias) * smoothstep(0.20, 0.90, p.y);
  float tips = smoothstep(0.49, 0.62, rag.a * 0.68 + fleck.g * 0.32);
  vec3 leaf = mix(vec3(0.072, 0.105, 0.036), vec3(0.235, 0.301, 0.067), tips);
  return mix(rock, leaf * (0.84 + 0.38 * bed.a), moss * 0.92);
}
`;

function paintMaterial(island, dayLedge = false) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  const { timeOfDay } = island;
  uniforms.uRockExposure = { value: timeOfDay === 'afternoon' ? 0.68 : timeOfDay === 'night' ? 0.40 : 0.54 };
  const material = new THREE.ShaderMaterial({
    name: 'cascade-ledge-stone', uniforms, vertexColors: true,
    vertexShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
attribute vec3 bankNormal;
varying float vBank;
void main(){
  vec4 world = modelMatrix * vec4(position, 1.0);
  vStonePos = world.xyz;
  vBank = step(0.5, dot(bankNormal, bankNormal));
  vec3 bevel = mix(normal, bankNormal, vBank * 0.84);
  vStoneNormal = normalize(mat3(modelMatrix) * bevel);
  vStonePigment = color.rgb;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
varying float vBank;
uniform float uRockExposure;
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${NOISE_TEX}
${STONE_DETAIL}
void main(){
  vec3 n = normalize(vStoneNormal);
  float baked = texture(uLightTex, worldUV(vStonePos.xz)).r;
  vec3 weights = pow(abs(n), vec3(5.0));
  weights /= dot(weights, vec3(1.0));
  vec4 grain = ntex(vStonePos.zy * 4.8) * weights.x
             + ntex(vStonePos.xz * 4.8) * weights.y
             + ntex(vStonePos.xy * 4.8) * weights.z;
  vec2 bed = vStonePos.xz + vStonePos.y * vec2(0.67, 0.32);
  vec4 chip = ntex(bed * 29.0 + grain.xy * 8.0);
  float vein = ntex(vec2(bed.x * 19.0, 53.0 * (vStonePos.y + bed.y * 0.17)) + chip.zw * 4.0).g;
  float relief = grain.b * 0.36 + chip.r * 0.36 + vein * 0.28;
  float face = smoothstep(-0.09, 0.38, dot(n, uSunDir) + 0.19 * (relief - 0.5));
  float sun = mix(0.08, 1.0, baked) * face;
  float sky = smoothstep(-0.42, 0.57, n.y + 0.22 * n.x - 0.26 * n.z);
  vec3 light = mix(vec3(0.28, 0.39, 0.68), vec3(0.75, 0.85, 1.09), sky);
  light += uSunColor * sun * ${timeOfDay === 'afternoon' ? '0.17' : '0.35'};
  light *= mix(vec3(0.78, 0.88, 1.0), vec3(1.16, 1.02, 0.91), smoothstep(8.0, 109.0, vStonePos.y));
  light *= 0.72 + 0.24 * smoothstep(0.39, 0.44, relief) + 0.20 * smoothstep(0.53, 0.59, relief);
  light *= 1.0 - 0.24 * smoothstep(0.64, 0.73, vein);
  float wet = 1.0 - smoothstep(0.04, 1.2, vStonePos.y);
  float green = smoothstep(0.42, 0.91, n.y + 1.24 * (grain.r - 0.5)) * smoothstep(0.39, 0.55, chip.a + grain.g * 0.13);
  vec3 pigment = mix(vStonePigment, mix(vec3(0.048, 0.092, 0.043), vec3(0.22, 0.31, 0.066), grain.b), green);
  if (vBank > 0.5) {
    // Reserve the largest moss shapes for the crown. Keep a band of exposed
    // mineral on the rounded shoulder even in deep shade.
    float colony = clamp(green * 0.61 + 0.39 * grain.g, 0.0, 1.0);
    vec3 shade = mix(vStonePigment * vec3(0.96, 1.01, 1.08), vec3(0.106, 0.154, 0.064), 0.72 * green);
    pigment = stoneDetail(shade, vStonePos, n.y, wet, colony);
  }
  pigment *= mix(vec3(1.0), vec3(0.42, 0.60, 0.64), wet);${dayLedge ? `
  // The embedded ledge shares the cliff's muted daylight limestone rather than the gravel's warmth.
  float stoneValue = dot(pigment, vec3(0.2126, 0.7152, 0.0722));
  pigment = mix(pigment, vec3(stoneValue), 0.52) * vec3(0.89, 0.85, 0.81);` : ''}
  vec3 stone = applyAtmosphere(pigment * light * uRockExposure, vStonePos);
  // The geometry supplies its own contours. Keep the post outline off the strata and wet toes.
  gl_FragColor = vec4(stone, 0.0);
}`,
  });
  // Only the large plunge-pool rocks carry a second, blended shading normal.
  material.defaultAttributeValues.bankNormal = [0, 0, 0];
  return material;
}

// Vertex colour carries the broad occlusion bake. The texture adds sharper
// pockets of shade, exposed mineral veins and moisture between ledges.
function gorgeMaterial(island, erosion) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  uniforms.uErosion = { value: erosion };
  const day = island.timeOfDay === 'afternoon';
  const night = island.timeOfDay === 'night';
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
${STONE_DETAIL}
void main(){
  float spur = 1.0 - step(0.0, vWeather.x);
  vec3 wear = texture(uErosion, abs(vWeather)).rgb;
  wear.g = mix(wear.g, 1.0, spur);
  vec2 outcrop = vP.xz + vP.y * vec2(0.43, 0.76);
  float patina = ntex(outcrop * 22.0).r;
  float chip = ntex(vec2(dot(vP.xz, vec2(0.75, -0.66)), vP.y + vP.z * 0.13) * vec2(25.0, 58.0) + patina * 3.5).a;
  float fringe = max(spur, smoothstep(0.008, 0.061, min(vWeather.x, 1.0 - vWeather.x)));
  vec3 face = normalize(cross(dFdx(vP), dFdy(vP)));
  float nearby = 1.0 - smoothstep(22.0, 78.0, distance(cameraPosition, vP));
  vec3 n = normalize(mix(vN, face, mix(0.45 + spur * 0.11, 0.20, nearby)));
  // Flattening a curved shoulder into one UV plane stretches its cracks.
  // Resolve short slanted joints in world coordinates on those blocks.
  float cleft = smoothstep(0.65, 0.79, chip) * smoothstep(0.38, 0.52, patina);
  wear.r = mix(wear.r, 0.54 + 0.21 * patina - 0.19 * cleft, spur * 0.62);
  float damp = smoothstep(0.39, 0.75, wear.b);
  float moss = smoothstep(0.39, 0.82, n.y + (wear.b - 0.51) * 1.15 + 0.62 * (patina - 0.5));
  moss *= max(spur, smoothstep(0.01, 0.10, min(vWeather.y, 1.0 - vWeather.y))) * fringe;
  moss *= smoothstep(0.3, 1.8, vP.y);
  moss *= mix(1.0, smoothstep(0.36, 0.55, chip * 0.30 + patina * 0.70), spur);
  // Tilt the bedding across the tall spurs, with a chipped lip above
  // each seam. Leave the low, wet pool ledges on their original material.
  float cliff = spur * smoothstep(42.0, 64.0, vP.y);
  float layer = vP.y + dot(vP.xz, vec2(0.15, -0.22)) + 0.54 * (patina - 0.5);
  vec4 fault = ntex(vec2(dot(vP.xz, vec2(0.57, 0.82)), layer) * vec2(1.75, 8.0));
  float parting = fault.r + 0.065 * (chip - 0.5) - 0.52;
  float cut = cliff * smoothstep(0.37, 0.57, fault.b);
  float fissure = 1.0 - smoothstep(0.012, 0.039, abs(parting));
  float ridge = 1.0 - smoothstep(0.018, 0.054, abs(parting - 0.062));
  float lichen = smoothstep(0.38, 0.59, 0.45 * fault.g + 0.33 * chip + 0.22 * wear.r);
  moss *= mix(1.0, (0.28 + 0.51 * lichen) * (1.0 - 0.66 * fissure), cliff);
  vec3 stone = vRock * (0.36 + wear.r * 0.86);
  stone *= 1.0 + cut * (0.14 * ridge - 0.33 * fissure) + cliff * (0.16 * smoothstep(0.49, 0.56, fault.a) - 0.08);
  stone *= mix(vec3(1.10, 1.00, 0.90), vec3(0.63, 0.76, 0.93), damp * 0.51);
  stone *= mix(vec3(0.48, 0.66, 0.85), vec3(1.0), smoothstep(0.0, 1.3, vP.y));
  stone *= 0.88 + 0.10 * smoothstep(0.35, 0.53, patina) + 0.12 * smoothstep(0.49, 0.63, chip);
  stone = mix(stone, mix(vec3(0.057, 0.078, 0.030), vec3(0.184, 0.254, 0.056), wear.r), moss);
  vec3 broken = stoneDetail(stone, vP, n.y, damp, moss);
  // Let the mineral underneath show through the thin margin of the moss.
  stone = mix(stone, broken, nearby * (0.72 + 0.16 * spur) * (1.0 - cliff * (0.48 - 0.32 * lichen)));
  float baked = texture(uLightTex, worldUV(vP.xz)).r;
  float sun = max(0.0, dot(n, uSunDir));
  sun = mix(sun, floor(sun * 4.0 + 0.5) / 4.0, 0.52);
  vec3 sky = mix(uAmbGround, uAmbSky, 0.53 + 0.44 * n.y);
  vec3 light = sky * ${day ? 'vec3(0.98, 1.03, 1.16)' : night ? 'vec3(2.9, 3.3, 3.4)' : 'vec3(1.56, 1.64, 1.79)'};
  light += uSunColor * sun * baked * ${day ? '0.30' : night ? '1.75' : '0.60'} * mix(0.52, 1.0, fringe);
  vec3 col = stone * light * (0.52 + 0.48 * wear.g);
  gl_FragColor = vec4(applyAtmosphere(col, vP), 0.0);
}`,
  });
}

function shingleMesh({ base, dir }, material, stones, bevel = false) {
  const corners = [];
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
      if (bevel) {
        corners.push(a, b, c);
        pigment = stone;
      }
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
  if (bevel) {
    // The non-indexed triangles still refer to their original ring corners.
    // Angle weights avoid a false ridge where the cap fan meets one corner.
    // Keep the actual face normals intact for raycasts.
    const normal = geometry.attributes.normal, sums = new Map();
    const u = new THREE.Vector3(), v = new THREE.Vector3(), face = new THREE.Vector3();
    for (let i = 0; i < corners.length; i++) {
      const corner = corners[i], first = i - i % 3;
      u.fromArray(corners[first + (i + 1) % 3]).sub(face.fromArray(corner));
      v.fromArray(corners[first + (i + 2) % 3]).sub(face);
      if (!sums.has(corner)) sums.set(corner, new THREE.Vector3());
      sums.get(corner).addScaledVector(face.fromBufferAttribute(normal, i), u.angleTo(v));
    }
    for (const sum of sums.values()) sum.normalize();
    const blended = new THREE.BufferAttribute(new Float32Array(corners.length * 3), 3);
    corners.forEach((corner, i) => sums.get(corner).toArray(blended.array, i * 3));
    geometry.setAttribute('bankNormal', blended);
  }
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
  ], true);
  rocks.name = 'cascade-bank-stones';
  group.add(rocks);
  riverShingle(island, material);
  island.root.add(group);
  return { group, shelves: placed.slice(0, CASCADE_ROCK_SHELVES.length), ledge: placed.at(-1) };
}

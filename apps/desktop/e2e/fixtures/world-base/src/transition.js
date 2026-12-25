import * as THREE from 'three';
import { SWARD_COOL, SWARD_WARM, SWARD_WARMTH, SWARD_DETAIL } from './island-ground.js';
import { ownedByOthers, inCorridor, inRect, roadDist, pathDist, smoothstep,
  VACANT_W, ALLOT_W, NANO_E, LEV } from '../upstream/sakuragaoka/src/world/environment/common.js';

// The source terrain also encodes gravel parking, paths and town paving in
// vertex colours. Reuse its layout semantics rather than treating all soil as
// grass, or guessing a surface from RGB. A core cell is 1m: the guard keeps
// interpolation from introducing grass inside these original surface areas.
const parkingGround = { ...VACANT_W, x1: -76, z0: -13.5 };
export function stationGroundGrassWeight(name, x, z, edgeBounds) {
  if (name === 'env-terrain-levee') {
    if (z >= LEV.shoulderR - 1 && z <= LEV.shoulderT + 1) return 0;
    return 1;
  }
  if (name !== 'env-terrain-ground' || ownedByOthers(x, z, 1) || inCorridor(x, z, 1)) return 0;
  if (inRect(x, z, parkingGround, 1) || inRect(x, z, ALLOT_W, 3)) return 0;
  if (inRect(x, z, NANO_E, 2.5)) {
    // Keep the full planting setback. Only the base colour runs through it
    // to meet the island at the east edge, one metre past the flower rows.
    if (!edgeBounds) return 0;
    const east = smoothstep(NANO_E.x1 - 0.8 + 0.2 * Math.sin(z * 1.3), edgeBounds.x1, x);
    const end = smoothstep(0, 2.5, Math.max(NANO_E.z0 - z, z - NANO_E.z1));
    return Math.max(east, end);
  }
  const path = pathDist(x, z);
  const pathWeight = smoothstep(1.4, 1.4 + 1 / path.w, path.d);
  return pathWeight * smoothstep(1.4, 2.4, roadDist(x, z));
}


function plinthField(data, nx, nz, footings) {
  const bounds = new THREE.Box2();
  const pad = 10;
  // Bake the signed distance to the rotated, trimmed shop bases into B.
  // It has its own UV rectangle, leaving both station lawn channels intact.
  const boxes = footings.map(({ x, z, c, s, w, d }) => {
    const rx = Math.abs(c) * w + Math.abs(s) * d + pad;
    const rz = Math.abs(s) * w + Math.abs(c) * d + pad;
    bounds.expandByPoint(new THREE.Vector2(x - rx, z - rz));
    bounds.expandByPoint(new THREE.Vector2(x + rx, z + rz));
    return { x, z, c, s, w, d, rx, rz };
  });
  if (bounds.isEmpty()) return new THREE.Vector4(0, 0, 0, 0);
  const { min, max } = bounds;
  const dx = (max.x - min.x) / nx, dz = (max.y - min.y) / nz;
  for (const { x, z, c, s, w, d, rx, rz } of boxes) {
    const x0 = Math.floor((x - rx - min.x) / dx), x1 = Math.ceil((x + rx - min.x) / dx);
    const z0 = Math.floor((z - rz - min.y) / dz), z1 = Math.ceil((z + rz - min.y) / dz);
    for (let j = Math.max(0, z0); j < Math.min(z1, nz); j++) {
      const b = min.y + (j + .5) * dz - z;
      for (let i = Math.max(0, x0); i < Math.min(x1, nx); i++) {
        const a = min.x + (i + .5) * dx - x;
        const u = Math.abs(c * a - s * b) - w, v = Math.abs(s * a + c * b) - d;
        const dist = u > 0 && v > 0 ? Math.sqrt(u * u + v * v) : Math.max(u, v);
        const k = (j * nx + i) * 4 + 2;
        data[k] = Math.max(data[k], Math.min(255, Math.round((9 - dist) * 24)));
      }
    }
  }
  return new THREE.Vector4(min.x, min.y, max.x - min.x, max.y - min.y);
}

// A centimetre-scale footprint for every stem in the east plot. Only the
// station soil needs this texture; the island blend has no spare samplers.
function flowerSoil(root) {
  const plants = root.getObjectByName('env-flora-nanoField-flower');
  const n = 1024;
  const { x0, x1, z0, z1 } = NANO_E;
  const box = new THREE.Vector4(x0 - 1, z0 - 1, x1 - x0 + 2, z1 - z0 + 2);
  const pixels = new Uint8Array(n * n);
  const m = new THREE.Matrix4();
  if (plants) {
    const toLocal = root.matrixWorld.clone().invert().multiply(plants.matrixWorld);
    for (let i = 0; i < plants.count; i++) {
      plants.getMatrixAt(i, m);
      m.premultiply(toLocal);
      const a = m.elements, u = (a[12] - box.x) * n / box.z - .5, v = (a[14] - box.y) * n / box.w - .5;
      const w = Math.hypot(a[0], a[2]), rx = (.14 + w * .51) * n / box.z, rz = (.16 + w * .58) * n / box.w;
      for (let y = Math.max(0, Math.ceil(v - rz)); y <= Math.min(n - 1, v + rz); y++) {
        for (let x = Math.max(0, Math.ceil(u - rx)); x <= Math.min(n - 1, u + rx); x++) {
          const r = ((x - u) / rx) ** 2 + ((y - v) / rz) ** 2;
          if (r >= 1) continue;
          const k = y * n + x;
          const shade = .55 * (1 - r) ** 2 + .45 * (1 - smoothstep(0, .14, r));
          pixels[k] += Math.round((255 - pixels[k]) * shade);
        }
      }
    }
  }
  const mask = new THREE.DataTexture(pixels, n, n, THREE.RedFormat);
  mask.generateMipmaps = true;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.magFilter = THREE.LinearFilter;
  mask.anisotropy = 8;
  mask.needsUpdate = true;
  return { mask, box };
}

/** A short sward on the station's open lawn. Its ground and blades share the same map. */
export function addStationLawn({ station, heightAt, canGrow, shadeAt, paintAt, random, time, brush, groundMaterials = [], footings = [], border = [] }) {
  // A single field covers both sides of the railway. The land-use mask,
  // not an east-only rectangle, determines which parts really are grass.
  const { x0, x1, z0, z1 } = station.bounds;
  const root = station.root;
  const base = root.getObjectByName('env-terrain-ground');
  if (!base?.isMesh) throw new Error('Station lawn needs the original station ground mesh');

  // The colour field crosses blade blockers on eligible ground. Fade the tint
  // and blade density together before the outer edge so the lawn reads as part of the terrain.
  const nx = Math.ceil((x1 - x0) / 0.5), nz = Math.ceil((z1 - z0) / 0.5);
  const data = new Uint8Array(nx * nz * 4);
  const lawnWeight = (x, z, tone) => {
    const distance = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    const feather = 5.8 + 1.4 * tone;
    return stationGroundGrassWeight(base.name, x, z) * smoothstep(0, feather, distance);
  };
  for (let row = 0; row < nz; row++) {
    for (let column = 0; column < nx; column++) {
      const x = x0 + (column + 0.5) * (x1 - x0) / nx, z = z0 + (row + 0.5) * (z1 - z0) / nz;
      const index = (row * nx + column) * 4;
      const tone = shadeAt(x, z);
      data[index] = Math.round(255 * lawnWeight(x, z, tone));
      data[index + 1] = Math.round(255 * paintAt(x, z));
    }
  }
  const plinthRect = plinthField(data, nx, nz, footings);
  // Share the A channel with the east verge. Root shade belongs to each
  // surviving plant, so a gap in the hedge stays sunlit right to the soil.
  if (border.length && plinthRect.z > 0) {
    const dx = plinthRect.z / nx, dz = plinthRect.w / nz;
    const toLocal = root.matrixWorld.clone().invert(), p = new THREE.Vector3();
    for (const { x, y, z, matrix, sy } of border) {
      // End sections can shift laterally as they follow the bank.
      if (matrix) p.setFromMatrixPosition(matrix);
      else p.set(x, y, z);
      p.applyMatrix4(toLocal);
      const u = (p.x - plinthRect.x) / dx - .5, v = (p.z - plinthRect.y) / dz - .5;
      const height = matrix ? matrix.elements[5] : sy;
      const reach = .61 + Math.min(1, height) * .56;
      const rx = (reach + (matrix ? Math.abs(matrix.elements[0]) * .54 : 0)) / dx;
      const rz = (reach + (matrix ? Math.abs(matrix.elements[2]) * .54 : 0)) / dz;
      for (let j = Math.max(0, Math.ceil(v - rz)); j <= Math.min(v + rz, nz - 1); j++) {
        for (let i = Math.max(0, Math.ceil(u - rx)); i <= Math.min(u + rx, nx - 1); i++) {
          const d2 = ((i - u) / rx) ** 2 + ((j - v) / rz) ** 2;
          const shade = (1 - smoothstep(.02, 1, d2)) * Math.min(216, 92 + 113 * height);
          const k = (j * nx + i) * 4 + 3;
          data[k] = Math.max(data[k], Math.round(shade));
        }
      }
    }
  }
  const field = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.needsUpdate = true;
  brush.wrapS = brush.wrapT = THREE.RepeatWrapping;
  brush.anisotropy = 8;
  const soil = flowerSoil(root);
  const uniforms = {
    uWbStationSwardField: { value: field },
    uWbStationSwardRect: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) },
    uLawnTime: time,
    uLawnCool: { value: new THREE.Color(SWARD_COOL) },
    uLawnWarm: { value: new THREE.Color(SWARD_WARM) },
  };
  for (const material of groundMaterials) {
    material.uniforms.uWbStationSwardField.value = field;
    material.uniforms.uWbPlinthRect.value.copy(plinthRect);
    material.uniforms.uWbStationSwardRect.value.copy(uniforms.uWbStationSwardRect.value);
    material.uniforms.uWbWorldToStation.value.copy(root.matrixWorld).invert();
  }
  const declarations = 'uniform sampler2D uWbStationSwardField;\nuniform vec4 uWbStationSwardRect;\n';
  const readLawn = [
    'vec2 readLawn(vec2 positionXZ) {',
    '  vec2 uv = (positionXZ-uWbStationSwardRect.xy)/uWbStationSwardRect.zw;',
    '  if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) return vec2(0.0);',
    '  return texture2D(uWbStationSwardField,uv).rg;',
    '}',
  ].join('\n');
  const sample = declarations + readLawn;
  const palette = [
    'uniform vec3 uLawnCool;',
    'uniform vec3 uLawnWarm;',
    SWARD_WARMTH,
    'vec3 lawnColor(vec2 lawn) { return mix(uLawnCool,uLawnWarm,0.08 + 0.68*swardWarmth(lawn.y)); }',
  ].join('\n');
  const lightChunk = THREE.ShaderChunk.lights_fragment_begin;
  const directionalShadow = /directLight\.color \*= ([^;\n]*getShadow\( directionalShadowMap\[ i \][^;\n]*);/;
  if (!directionalShadow.test(lightChunk)) throw new Error('Pinned Three.js directional shadow chunk changed');
  const lawnLights = lightChunk.replace(directionalShadow, `
    lawnDirectionalShadow = $1;
    directLight.color *= lawnDirectionalShadow;
    if (UNROLLED_LOOP_INDEX == 0) lawnSun = lawnDirectionalShadow;
  `);
  const transform = root.matrixWorld.clone().invert().multiply(base.matrixWorld);
  function patchMaterial(material, key, vertexDeclarations, vertex, fragmentDeclarations, color, normal = '') {
    const compile = material.onBeforeCompile, cache = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms, { uLawnObject: { value: transform } });
      if (material === base.material) {
        shader.uniforms.uLawnBrush = { value: brush };
        shader.uniforms.uBedShade = { value: soil.mask };
        shader.uniforms.uBedRect = { value: soil.box };
      }
      shader.vertexShader = 'varying vec2 vLawnXZ;\n' + vertexDeclarations + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertex);
      // Keep the painted light patches and reuse the sun's shadow tap to shade them.
      shader.fragmentShader = 'varying vec2 vLawnXZ;\n' + sample + '\n' + palette + '\n' + fragmentDeclarations + shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + color)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n' + normal)
        .replace('#include <lights_fragment_begin>', 'float lawnSun = 1.0;\nfloat lawnDirectionalShadow;\n' + lawnLights)
        .replace('#include <lights_fragment_end>', `
          #include <lights_fragment_end>
          // The global cel bands also boost warm rim light on horizontal dirt.
          // Balance the soil after quantisation, then hand over to painted grass.
          reflectedLight.directDiffuse *= (1.0 - stationLawn.x) * vec3(0.26, 0.37, 0.52);
          float warm = swardWarmth(stationLawn.y);
          vec3 shade = mix(vec3(0.72, 0.83, 1.12), vec3(1.13, 1.06, 0.92), warm);
          vec3 sun = mix(vec3(1.4, 1.51, 1.52), vec3(1.97, 1.76, 1.31), warm);
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), mix(shade, sun, lawnSun), stationLawn.x);
        `);
    };
    material.customProgramCacheKey = () => cache + ':' + key;
    material.needsUpdate = true;
  }
  patchMaterial(
    base.material, 'x51-lawn-ground', 'uniform mat4 uLawnObject;\n',
    'vLawnXZ=(uLawnObject*vec4(position,1.0)).xz;', 'uniform sampler2D uLawnBrush, uBedShade;\nuniform vec4 uBedRect;\n' + SWARD_DETAIL,
    `vec2 stationLawn = readLawn(vLawnXZ);
    float footprint = max(length(dFdx(vLawnXZ)),length(dFdy(vLawnXZ)));
    // Read before the land-use branch so the mip gradients stay valid at path edges.
    vec2 drift = vec2(dot(vLawnXZ, vec2(.29, .33)), dot(vLawnXZ, vec2(.23, -.36)));
    vec2 brushUV = (vLawnXZ + 0.53 * sin(drift)) * 0.125;
    vec3 paint = texture2D(uLawnBrush, brushUV).rgb;
    vec2 bedUV = (vLawnXZ - uBedRect.xy) / uBedRect.zw;
    vec2 bx = dFdx(bedUV), by = dFdy(bedUV);
    vec2 margin = min(bedUV, 1. - bedUV) * uBedRect.zw;
    float bed = smoothstep(0., 1.55, min(margin.x, margin.y));
    if (bed > 0.) {
      float root = textureGrad(uBedShade, bedUV, bx, by).r;
      float stalks = (paint.r - .49) * smoothstep(.14, .64, root + .28);
      vec3 earth = mix(vec3(1.05,.92,.83), vec3(.95,1.04,.96), smoothstep(.21,.63,stationLawn.y));
      earth *= 1. + vec3(1.41, 1.17, .89) * stalks;
      earth *= 1. - root * vec3(.79, .66, .49);
      diffuseColor.rgb *= mix(vec3(1.), earth, bed);
    }
    if (stationLawn.x > 0.0) {
      vec3 grass = lawnColor(stationLawn) * swardDetail(vLawnXZ, footprint);
      grass *= 1.0 + vec3(1.68, 1.28, 1.10) * (paint.r - 0.49);
      float blossom = 0.42 + 0.58 * smoothstep(0.14, 0.68, stationLawn.y);
      grass = mix(grass, vec3(1.55, 0.75, 0.21), paint.g * blossom);
      grass = mix(grass, vec3(1.08, 1.21, 1.49), paint.b * blossom);
      diffuseColor.rgb = mix(diffuseColor.rgb, grass, 0.9*stationLawn.x);
    }`,
  );
  // Share one edge program. Only the soil fades into the lawn, while the
  // levee keeps its original vertex mask and never looks up lawn weight.
  for (const { name, material } of station.groundBlend.meshes) {
    const shared = material.uniforms.uWbStationSwardField;
    // The painted terrain already uses this sampler. A second declaration
    // would exceed the 16 fragment units on WebGL2.
    if (!shared) Object.assign(material.uniforms, uniforms);
    material.uniforms.uLawnEdge = { value: name === 'env-terrain-ground-island-blend' };
    material.fragmentShader = material.fragmentShader.replace(
      'void main(){', (shared ? readLawn : sample) + '\nuniform bool uLawnEdge;\nvoid main(){',
    ).replace(
      'gl_FragColor = vec4(col, edgeAlpha);',
      'if (uLawnEdge) edgeAlpha *= 1.0 - readLawn(vStationGround.xz).x;\n      gl_FragColor = vec4(col, edgeAlpha);',
    );
    material.needsUpdate = true;
  }

  // Vary leaf width, height and curvature so a close view reads as a soft edge.
  const positions = [], indices = [], lengths = [], ridges = [];
  const blades = [
    { x: -0.06, z: 0.02, height: 0.09, halfWidth: 0.012, bend: 0.051, angle: 0.27 },
    { x: 0.035, z: -0.05, height: 0.125, halfWidth: 0.014, bend: 0.063, angle: 1.98 },
    { x: 0.025, z: 0.065, height: 0.068, halfWidth: 0.009, bend: 0.039, angle: 4.19 },
    { x: 0.062, z: 0.037, height: 0.105, halfWidth: 0.013, bend: 0.074, angle: 2.64 },
    { x: -0.022, z: -0.027, height: 0.115, halfWidth: 0.012, bend: 0.060, angle: 5.35 },
    { x: 0.006, z: 0.014, height: 0.064, halfWidth: 0.016, bend: 0.058, angle: 0.94 },
    { x: -0.048, z: -0.065, height: 0.116, halfWidth: 0.012, bend: 0.079, angle: 1.33 },
    { x: -0.016, z: 0.052, height: 0.093, halfWidth: 0.015, bend: 0.061, angle: 4.81 },
  ];
  for (const { x: rootX, z: rootZ, height, halfWidth: baseWidth, bend, angle } of blades) {
    // A narrow base opens into a broader curved shoulder.
    // Twist the last span a little so the tip survives oblique views.
    const x = rootX * 1.89, z = rootZ * 1.89, width = baseWidth * 1.32;
    const sx = Math.cos(angle), sz = Math.sin(angle);
    for (const [t, spread] of [[0, .39], [.39, .95], [.72, .59], [1, 0]]) {
      const arc = bend * t * t * 1.32;
      const dx = width * spread * Math.cos(angle + .42 * t);
      const dz = width * spread * Math.sin(angle + .42 * t);
      const y = height * (1.45 - .19 * t) * t;
      const u = x - arc * sz, v = z + arc * sx;
      const k = positions.length / 3;
      if (spread > 0) {
        // Fold each blade about its midrib. Turn the ridge with the shoulders
        // and keep every point at the base anchored to the ground.
        const fold = 0.32 * Math.sin(t * Math.PI);
        positions.push(u - dx, y, v - dz, u + fold * dz, y + width * .062 * t, v - fold * dx, u + dx, y, v + dz);
        lengths.push(t, t, t);
        ridges.push(-1, .36, .89);
        if (t > 0) for (const a of [k - 3, k - 2]) indices.push(a, a + 1, a + 3, a + 3, a + 1, a + 4);
      } else {
        positions.push(u, y, v);
        lengths.push(t);
        ridges.push(.31);
        indices.push(k - 3, k - 2, k, k - 2, k - 1, k);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('bladeRidge', new THREE.Float32BufferAttribute(ridges, 1));
  geometry.setAttribute('bladeLength', new THREE.Float32BufferAttribute(lengths, 1));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({length: positions.length / 3}, () => [0,1,0]).flat(), 3));
  geometry.setIndex(indices);
  const material = station.ctx.mat.toon('#ffffff', { name: 'station-lawn-blades', paint: 0, side: 'double' });
  patchMaterial(
    material, 'x51-lawn-blades', 'uniform float uLawnTime; attribute float bladeLength; attribute float bladeRidge; varying float vLawnTip, vLawnFold;\n', [
      'vec4 lawnRoot=instanceMatrix*vec4(0.0,0.0,0.0,1.0);',
      'vLawnXZ=lawnRoot.xz;',
      'vec3 lawnWorld=(modelMatrix*lawnRoot).xyz;',
      'float lawnFade=1.0-smoothstep(10.0,25.0,distance(cameraPosition.xz,lawnWorld.xz));',
      'float wind=sin(dot(vLawnXZ,vec2(.78,.43))-uLawnTime*1.7);',
      'float flutter=sin(dot(vLawnXZ,vec2(2.1,-1.3))+uLawnTime*3.1);',
      'float sway=(.021*wind+.008*flutter)*bladeLength*bladeLength;',
      'transformed.xz+=vec2(dot(instanceMatrix[0].xz,vec2(1.,.44)),dot(instanceMatrix[2].xz,vec2(1.,.44)))*sway;',
      'vLawnTip=bladeLength*lawnFade;',
      'vLawnFold=bladeRidge*lawnFade*instanceMatrix[0].x;',
      'transformed.xyz*=lawnFade;',
    ].join('\n'),
    'varying float vLawnTip, vLawnFold;\n',
    `vec2 stationLawn = readLawn(vLawnXZ);
    if (vLawnXZ.x > uWbStationSwardRect.x + uWbStationSwardRect.z) {
      stationLawn = vec2(1.0, .64 + .074 * sin(dot(vLawnXZ, vec2(1.17, .65))));
    }
    vec3 bladeColor = mix(vec3(.81, .86, .99), vec3(2.2, 1.83, 1.23), smoothstep(.06, .95, vLawnTip));
    bladeColor += vec3(.74, .48, .08) * smoothstep(.66, 1.0, vLawnTip) * stationLawn.y;
    bladeColor *= 1.0 + .32 * vLawnFold;
    diffuseColor.rgb = lawnColor(stationLawn) * bladeColor;`,
    'normal*=faceDirection;',
  );
  material.addEventListener('dispose', () => { field.dispose(); brush.dispose(); soil.mask.dispose(); });
  // A low, uneven carpet follows the lawn field. In the shade and on the
  // path shoulder it opens up, revealing the same painted surface underneath.
  const cells = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const weight = data[(j * nx + i) * 4] / 255;
    if (!weight) continue;
    const x = x0 + (i + 0.1 + random() * 0.8) * (x1 - x0) / nx;
    const z = z0 + (j + 0.1 + random() * 0.8) * (z1 - z0) / nz;
    const density = weight * (0.56 + 0.44 * shadeAt(x, z));
    if (random() > density || !canGrow(x, z)) continue;
    cells.push([x, z, heightAt(x, z), random(), 0.48 + 0.29 * random(), 0.95 + random() * 0.46]);
  }
  const short = cells.length;
  const step = 1.6;
  let groups = 0;
  for (let z = z0; z < z1; z += step) {
    for (let x = x0; x < x1; x += step) {
      const cx = x + random() * Math.min(step, x1 - x), cz = z + random() * Math.min(step, z1 - z);
      const path = pathDist(cx, cz);
      const pathClearance = (path.d - 1) * path.w;
      const borderClearance = Math.min(x1 - cx, cx - x0, z1 - cz, cz - z0);
      const pathShoulder = pathClearance >= 1.4 && pathClearance <= 3.5;
      const plantedBorder = borderClearance >= 3.2 && borderClearance <= 7.6;
      if (!pathShoulder && !plantedBorder && random() > 0.055 + 0.19 * shadeAt(cx, cz)) continue;
      if (stationGroundGrassWeight(base.name, cx, cz) <= 0) continue;

      const start = cells.length, radius = 0.35 + 0.48 * random();
      const patchesInGroup = 5 + Math.floor(6 * random());
      for (let i = 0; i < patchesInGroup; i++) {
        const turn = random(), angle = turn * 2 * Math.PI, spread = radius * Math.sqrt(random());
        const px = cx + Math.cos(angle) * spread, pz = cz + Math.sin(angle) * spread;
        const weight = lawnWeight(px, pz, shadeAt(px, pz));
        if (random() >= weight || !canGrow(px, pz)) continue;
        const height = (0.78 + random() * 0.56) * (0.55 + 0.45 * weight);
        cells.push([px, pz, heightAt(px, pz), turn, height]);
      }
      if (cells.length > start) groups++;
    }
  }
  // Short runs of fine grass in the gaps between the east shops. Test each
  // root against the real lots, roads and props. Leave the shop fronts open.
  if (footings.length) {
    for (const [cx, cz, along, across, angle] of [
      [97.3, 17.95, 3.36, .86, .34], [99.2, 22.4, 4.7, 1.35, -.52],
      [96.6, 20.4, 3.6, .72, 1.16], [102.4, 25.9, 3.8, 1.3, .38],
      [102.9, 29.35, 7.9, 1.35, .04], [95.6, 26.8, 2.2, .8, -.63],
      [111.6, 34.6, 6.7, 1.35, 1.41], [111.8, 49.2, 8.6, 1.62, 1.67],
      [123.4, 44.1, 5.6, 1.37, 1.44], [123.6, 53.7, 6.4, 1.45, 1.55],
      [98.71, 20.36, 2.67, 1.17, .48], [95.78, 21.18, 2.03, .76, -.68],
      [99.86, 23.68, 2.28, 1.04, -.37], [101.66, 17.97, 1.25, .68, .86],
    ]) {
      const c = Math.cos(angle), s = Math.sin(angle);
      const start = cells.length;
      for (let i = 0; i < along * across * 63; i++) {
        // Bend each strip around tufts and feather its height at the edge.
        const u = random() * 2 - 1, v = random() * 2 - 1;
        const lane = u * along;
        const meander = .39 * Math.sin(cx + lane * 1.41) + .22 * Math.sin(cz - lane * 2.53);
        const drift = (v + meander) * across;
        const x = cx + lane * c - drift * s;
        const z = cz + lane * s + drift * c;
        const tuft = shadeAt(x * 5.2, z * 7.8);
        const edge = 1 - u * u - v * v + .52 * (tuft - .35);
        if (x <= x1 + .7 || random() > edge * (1.4 + .75 * tuft) || !canGrow(x, z)) continue;
        const height = (.24 + .43 * edge + .33 * tuft) * (.81 + .44 * random());
        cells.push([x, z, heightAt(x, z), random(), height, .57 + .32 * random()]);
      }
      if (cells.length > start) groups++;
    }
  }
  const mesh = new THREE.InstancedMesh(geometry, material, cells.length);
  mesh.name = 'station-lawn-short-grass';
  mesh.receiveShadow = true;
  const rotation = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  // The shader fades to zero at 25 m. Keep a halo for a few metres of
  // movement and upload only nearby blocks when that halo is exhausted.
  const blocks = new Map(), size = 8, stepMetres = 4;
  cells.forEach(([x, z, y, turn, height, width = 0.8 + turn * 0.6]) => {
    const bx = Math.floor(x / size), bz = Math.floor(z / size), key = bx + ':' + bz;
    if (!blocks.has(key)) blocks.set(key, { x: (bx + 0.5)*size, z: (bz + 0.5)*size, matrices: [] });
    // Combed swathes in the longer patches open onto the short lawn. Shear
    // above the root, leaving each foot where the path and height tests put it.
    const across = z - .55 * x + 1.35 * Math.sin(.32 * x + .24 * z);
    const crest = smoothstep(.33, .66, shadeAt(.56 * x, 2.9 * across));
    const rise = height * (1.24 + 1.09 * crest);
    rotation.makeRotationY(turn * 2 * Math.PI).scale(scale.set(width, rise, width));
    rotation.elements[4] += rise * (.15 + .39 * crest);
    rotation.elements[6] += rise * (.12 + .28 * crest);
    if (x > x1) {
      const bend = .66 * shadeAt(6.2 * x, 4.5 * z) - .33 + .43 * (turn - .5);
      rotation.elements[4] = rise * (.09 + .17 * crest - .63 * bend);
      rotation.elements[6] = rise * (.08 + .18 * crest + .53 * bend);
      // A carries a soft footprint for each tuft on the east verge. Keep
      // the four bilinear weights inside the same UVs as the plinth field.
      const u = (x - plinthRect.x) * nx / plinthRect.z - .5;
      const v = (z - plinthRect.y) * nz / plinthRect.w - .5;
      const left = Math.floor(u), top = Math.floor(v);
      if (left >= 0 && top >= 0 && left + 1 < nx && top + 1 < nz) {
        for (let j = top; j <= top + 1; ++j) for (let i = left; i <= left + 1; ++i) {
          const weight = (1 - Math.abs(u - i)) * (1 - Math.abs(v - j));
          const k = (j * nx + i) * 4 + 3;
          data[k] += Math.round((255 - data[k]) * Math.min(.82, .44 * rise * weight));
        }
      }
    }
    blocks.get(key).matrices.push(...rotation.setPosition(x, y - 0.01, z).elements);
  });
  const instances = mesh.instanceMatrix;
  instances.setUsage(THREE.DynamicDrawUsage);
  let offset = 0;
  for (const block of blocks.values()) {
    block.matrices = new Float32Array(block.matrices);
    instances.array.set(block.matrices, offset);
    offset += block.matrices.length;
  }
  mesh.computeBoundingSphere();
  const eye = new THREE.Vector3(), last = new THREE.Vector3(Infinity, 0, Infinity);
  const radius = 25 + stepMetres + size * Math.SQRT1_2;
  function update(worldEye) {
    root.worldToLocal(eye.copy(worldEye));
    eye.y = 0;
    if (eye.distanceToSquared(last) < stepMetres ** 2) return;
    last.copy(eye);
    let floats = 0;
    for (const block of blocks.values()) {
      if ((eye.x - block.x) ** 2 + (eye.z - block.z) ** 2 > radius ** 2) continue;
      instances.array.set(block.matrices, floats);
      floats += block.matrices.length;
    }
    mesh.count = floats / 16;
    instances.clearUpdateRanges();
    if (floats) {
      instances.addUpdateRange(0, floats);
      instances.needsUpdate = true;
    }
  }
  root.add(mesh);
  return { groups, short, patches: cells.length, blades: cells.length * blades.length, triangles: cells.length * indices.length / 3, update };
}

const STATION_GROUND_SHADOW = `
#ifndef PI2
  #define PI2 6.283185307179586
#endif
#include <shadowmap_pars_fragment>
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif

float stationGroundSun(vec3 point, vec3 normal) {
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow sun = directionalLightShadows[0];
    vec4 coord = directionalShadowMatrix[0] * vec4(point + normal * sun.shadowNormalBias, 1.0);
    vec3 uvz = coord.xyz / coord.w;
    vec2 border = min(uvz.xy, 1.0 - uvz.xy);
    float inside = min(border.x, border.y);
    if (inside <= 0.0 || uvz.z < 0.0 || uvz.z > 1.0) return 1.0;
    float visibility = getShadow(directionalShadowMap[0], sun.shadowMapSize,
      sun.shadowIntensity, sun.shadowBias, sun.shadowRadius, coord);
    return mix(1.0, visibility, smoothstep(0.0, 0.016, inside));
  #else
    return 1.0;
  #endif
}
`;

/** Reuse the station sun depth in the island ground and both sides of its join. */
export function installStationGroundShadows(meshes) {
  const materials = new Set();
  for (const mesh of meshes) {
    mesh.receiveShadow = true;
    materials.add(mesh.material);
  }
  for (const material of materials) {
    const shadow = 'float sh = shadowBaked * cs * riderShadow(P) * townShadow(P, N);';
    if (!material.fragmentShader.includes(shadow) || !material.fragmentShader.includes('void main(){')) {
      throw new Error('Island ground lighting changed; update station shadow receiver');
    }
    // Let Three bind the same directional shadow texture used by station materials,
    // including the map generated at the first street reflection face.
    material.lights = true;
    Object.assign(material.uniforms, THREE.UniformsUtils.clone(THREE.UniformsLib.lights));
    material.fragmentShader = material.fragmentShader
      .replace('void main(){', STATION_GROUND_SHADOW + '\nvoid main(){')
      .replace(shadow, `float sceneryShadow = min(townShadow(P, N), stationGroundSun(P, N));
  float sh = shadowBaked * cs * riderShadow(P) * sceneryShadow;`);
    material.needsUpdate = true;
  }
}

/** A narrow, explicit join between the station's ground and the island heightfield. */
export function createGroundTransition({ rect, stationHeight, islandHeight, terrainMaterial, width = 2, spacing = 1 }) {
  const inner = [[rect.minX, rect.minZ], [rect.maxX, rect.minZ], [rect.maxX, rect.maxZ], [rect.minX, rect.maxZ]];
  const outer = [[rect.minX - width, rect.minZ - width], [rect.maxX + width, rect.minZ - width],
    [rect.maxX + width, rect.maxZ + width], [rect.minX - width, rect.maxZ + width]];
  const positions = [], indices = [];
  for (let edge = 0; edge < 4; edge++) {
    const next = (edge + 1) % 4;
    const count = Math.ceil(Math.hypot(inner[next][0] - inner[edge][0], inner[next][1] - inner[edge][1]) / spacing);
    const start = positions.length / 3;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const ix = THREE.MathUtils.lerp(inner[edge][0], inner[next][0], t);
      const iz = THREE.MathUtils.lerp(inner[edge][1], inner[next][1], t);
      const ox = THREE.MathUtils.lerp(outer[edge][0], outer[next][0], t);
      const oz = THREE.MathUtils.lerp(outer[edge][1], outer[next][1], t);
      positions.push(ix, stationHeight(ix, iz), iz, ox, islandHeight(ox, oz), oz);
      if (i < count) {
        const a = start + i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  // The island's fragment shader samples its existing world-space ground maps.
  // Share uniform objects (including large texture arrays), but give this mesh
  // its own disabled cutout: these triangles are precisely what joins that hole.
  // The vertex shader keeps the explicit seam heights rather than CDLOD's aNode
  // displacement. applyIsland() must apply the same toon patch to both materials.
  const material = new THREE.ShaderMaterial({
    uniforms: { ...terrainMaterial.uniforms, uStationCutout: { value: new THREE.Vector4(0, 0, 0, 0) } },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: terrainMaterial.fragmentShader,
  });
  material.name = 'station-island-ground-transition';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'station-island-ground-transition';
  mesh.receiveShadow = true;
  return mesh;
}

// The one-metre soil grid meets the transition strip exactly on grid lines.
// On a partially covered MSAA pixel the centre may lie across the boundary.
// Interpolate the clip coordinates within the covered part of the triangle.
function clipGroundSamples(material) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    for (const stage of ['vertex', 'fragment']) {
      const chunk = 'clipping_planes_pars_' + stage;
      const code = THREE.ShaderChunk[chunk].replace('varying vec3 vClipPosition;', 'centroid varying vec3 vClipPosition;');
      shader[stage + 'Shader'] = shader[stage + 'Shader'].replace('#include <' + chunk + '>', code);
    }
  };
  material.customProgramCacheKey = () => key + ':clip-ground-samples';
}

/** Blend only the station's original base soil into the island in the inner edge
 * band. Equal depth makes raised asphalt, tracks and paving occlude this pass.
 * Geometry heights, collision and the district cutout stay unchanged.
 */
export function blendStationGround({ root, terrainMaterial, bounds, width = 12 }) {
  const terrain = root.getObjectByName('env-terrain');
  if (!terrain) throw new Error('Station base terrain is required for the ground join');
  const allowed = new Set(['env-terrain-ground', 'env-terrain-levee']);
  const sources = terrain.children.filter(object => object.isMesh && allowed.has(object.name));
  const meshes = [];
  let triangles = 0;
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  for (const source of sources) {
    const sourceGeometry = source.geometry, positions = sourceGeometry.attributes.position;
    const indices = sourceGeometry.index;
    const localMatrix = new THREE.Matrix4().multiplyMatrices(inverse, source.matrixWorld);
    const selected = [], box = new THREE.Box3();
    const grass = new Float32Array(positions.count);
    const visited = new Uint8Array(positions.count);
    const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < indices.count; i += 3) {
      for (let corner = 0; corner < 3; corner++) vertices[corner].fromBufferAttribute(positions, indices.getX(i + corner)).applyMatrix4(localMatrix);
      const minX = Math.min(vertices[0].x, vertices[1].x, vertices[2].x), maxX = Math.max(vertices[0].x, vertices[1].x, vertices[2].x);
      const minZ = Math.min(vertices[0].z, vertices[1].z, vertices[2].z), maxZ = Math.max(vertices[0].z, vertices[1].z, vertices[2].z);
      if (maxX < bounds.x0 || minX > bounds.x1 || maxZ < bounds.z0 || minZ > bounds.z1) continue;
      if (minX >= bounds.x0 + width && maxX <= bounds.x1 - width && minZ >= bounds.z0 + width && maxZ <= bounds.z1 - width) continue;
      for (let corner = 0; corner < 3; corner++) {
        const index = indices.getX(i + corner);
        if (!visited[index]) {
          grass[index] = stationGroundGrassWeight(source.name, vertices[corner].x, vertices[corner].z, bounds);
          visited[index] = 1;
        }
        selected.push(index);
        box.expandByPoint(point.fromBufferAttribute(positions, index));
      }
    }
    if (!selected.length) continue;
    const geometry = new THREE.BufferGeometry();
    // Share existing attributes. Only the small edge-band index buffer is new.
    for (const [name, attribute] of Object.entries(sourceGeometry.attributes)) geometry.setAttribute(name, attribute);
    geometry.setAttribute('stationGrass', new THREE.BufferAttribute(grass, 1));
    geometry.setIndex(selected);
    geometry.boundingBox = box;
    geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const output = 'gl_FragColor = vec4(col, 1.0);';
    if (!terrainMaterial.fragmentShader.includes(output) || !terrainMaterial.fragmentShader.includes('void main(){')) throw new Error('Island ground shader changed; update the edge blend');
    const fragmentShader = '#include <clipping_planes_pars_fragment>\n' + terrainMaterial.fragmentShader.replace('void main(){', `
      varying vec3 vStationGround;
      varying float vStationGrass;
      uniform vec4 uGroundBounds;
      uniform float uGroundBlendWidth;
      void main(){
        float edgeDistance = min(min(vStationGround.x-uGroundBounds.x, vStationGround.z-uGroundBounds.y),
          min(uGroundBounds.z-vStationGround.x, uGroundBounds.w-vStationGround.z));
        float edgeAlpha = (1.0-smoothstep(0.0,uGroundBlendWidth,edgeDistance))*vStationGrass;
    `).replace(output, `
      // Finish terrain derivatives and implicit texture LOD before clipping.
      #include <clipping_planes_fragment>
      gl_FragColor = vec4(col, edgeAlpha);
    `);
    const material = new THREE.ShaderMaterial({
      uniforms: { ...terrainMaterial.uniforms,
        uStationCutout: { value: new THREE.Vector4(0, 0, 0, 0) },
        uStationObject: { value: localMatrix },
        uGroundBounds: { value: new THREE.Vector4(bounds.x0, bounds.z0, bounds.x1, bounds.z1) },
        uGroundBlendWidth: { value: width },
      },
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        varying vec3 vStationGround;
        attribute float stationGrass;
        varying float vStationGrass;
        uniform mat4 uStationObject;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          vStationGround = (uStationObject * vec4(position, 1.0)).xyz;
          vStationGrass = stationGrass;
          // Match MeshToon's project_vertex order exactly for EqualDepth.
          vec4 mvPosition = vec4(position, 1.0);
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader,
      transparent: true, depthWrite: false, depthFunc: THREE.EqualDepth,
    });
    material.name = `${source.name}-island-blend`;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.matrix.copy(source.matrix); mesh.matrixAutoUpdate = false;
    mesh.userData.noBatch = true;
    // Preserve the underlying mesh's transform and depth calculation as well.
    clipGroundSamples(source.material);
    clipGroundSamples(material);
    source.userData.noBatch = true;
    source.parent.add(mesh);
    meshes.push(mesh); triangles += selected.length / 3;
  }
  return { meshes, triangles, width };
}

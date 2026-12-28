import * as THREE from 'three';
import { STREET_REFLECTION_GLSL } from './street-reflections.js';
import { zoneGlsl } from './street-zones.js';

const SIZE = 512;
const BOUNDS = { x0: -4, z0: 4, x1: 4, z1: 34 };
const DECALS = new Set(['street-lines', 'street-paint', 'street-glyphs', 'street-util-decals', 'street-util-top']);
const SUNLIT_PAVING = new Set(['street-sidewalk', 'street-curbs', 'street-lgutter',
  'street-tactile-dots', 'street-tactile-bars', 'street-lines', 'street-paint', 'street-glyphs']);
/** Scales the painted sunset beam; the experiment clock (?lab=1) turns it off away from evening. */
export const streetBeamK = { value: 1 };
const STREET_BEAM = /* glsl */`
  uniform float uStreetBeamK;
  uniform vec2 uStreetBeamPole;
  uniform vec2 uStreetBeamBoard;

  float streetBeam(vec2 position) {
    // Low light enters at the gap between E2 and E3, widening down the street.
    const vec2 direction = vec2(0.9363, 0.3511);
    const vec2 perpendicular = vec2(-0.3511, 0.9363);
    vec2 band = position - vec2(0.05, 22.12);
    float along = dot(band, direction);
    float across = dot(band, perpendicular);
    float width = mix(1.62, 1.02, smoothstep(-4.5, 5.35, along));
    float nearEdge = width + 0.16 * sin(along * 0.83 + 0.6);
    float farEdge = width + 0.23 * sin(along * 0.91 - 0.8);
    float gap = smoothstep(-nearEdge - 0.55, -nearEdge + 0.35, across)
              * (1.0 - smoothstep(farEdge - 0.4, farEdge + 0.57, across));
    float strength = smoothstep(-6.1, -3.0, along)
                   * (1.0 - smoothstep(4.9, 6.3, along))
                   * mix(0.85, 1.0, smoothstep(-5.15, 4.7, along));
    // The higher evening ray clears the opposite kerb. Carry the pole
    // and sign shadows through the lit strip across both lanes.
    float beam = gap * strength;
    if (beam < 0.001) return 0.0;

    // Project the east curb pole and the shop's A-board along the same light ray.
    vec2 pole = position - uStreetBeamPole;
    float travel = -dot(pole, direction);
    float penumbra = 0.14 + 0.025 * clamp(travel, 0.0, 12.0);
    float poleShadow = smoothstep(-0.17, 0.18, travel)
                     * (1.0 - smoothstep(0.095, 0.095 + penumbra, abs(dot(pole, perpendicular))));
    vec2 board = position - uStreetBeamBoard + direction * 2.45;
    float boardShadow = (1.0 - smoothstep(1.46, 1.78, abs(dot(board, direction))))
                      * (1.0 - smoothstep(0.17, 0.44, abs(dot(board, perpendicular))));
    return uStreetBeamK * beam * (1.0 - max(poleShadow * 0.85, boardShadow * 0.74));
  }
`;
const GROUPS = [
  // Longitudinal low spots in both lanes. The two wheel tracks inside each
  // patch fill independently, while the crown of the lane drains to the curb.
  { z: 8.5, offset: 1.6, rx: 1.42, rz: 3.9, water: 0.9 },
  { z: 13.8, offset: -1.6, rx: 1.34, rz: 3.3, water: 0.65 },
  { z: 21.7, offset: 1.5, rx: 1.48, rz: 3.9, water: 0.85 },
  { z: 27.6, offset: -1.45, rx: 1.56, rz: 4.4, water: 1.0 },
  { z: 30.6, offset: 1.45, rx: 1.30, rz: 3.0, water: 0.78 },
];

function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function insert(source, needle, replacement) {
  if (!source.includes(needle)) throw new Error(`Wet road shader entry changed: ${needle}`);
  return source.replace(needle, replacement);
}

function lightPaving(root, uniforms, streetSunlight) {
  const lit = [];
  root.traverse(mesh => {
    if (!mesh.isMesh || !SUNLIT_PAVING.has(mesh.name)) return;
    // Keep the same standalone receivers in all palettes so their decal
    // fingerprint does not depend on whether the sunset material is active.
    mesh.userData.noBatch = true;
    if (!streetSunlight) return;
    const source = mesh.material;
    const material = source.clone();
    const sourceKey = source.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      source.onBeforeCompile.call(this, shader, renderer);
      shader.uniforms.uSunPatchWorldToLocal = uniforms.uStreetWorldToLocal;
      shader.uniforms.uStreetBeamPole = uniforms.uStreetBeamPole;
      shader.uniforms.uStreetBeamBoard = uniforms.uStreetBeamBoard;
      shader.uniforms.uStreetBeamK = streetBeamK;
      shader.vertexShader = insert(shader.vertexShader, '#include <common>', `#include <common>
        uniform mat4 uSunPatchWorldToLocal;
        varying vec2 vSunPatch;`);
      shader.vertexShader = insert(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>
        vSunPatch = (uSunPatchWorldToLocal * modelMatrix * vec4(transformed, 1.0)).xz;`);
      shader.fragmentShader = insert(shader.fragmentShader, '#include <common>', `#include <common>
        varying vec2 vSunPatch;
        ${STREET_BEAM}`);
      shader.fragmentShader = insert(shader.fragmentShader, '#include <opaque_fragment>', `
        outgoingLight += vec3(0.24, 0.086, 0.024) * streetBeam(vSunPatch);
        #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => `${sourceKey}|station-sunset-paving`;
    mesh.material = material;
    lit.push({ mesh, source, material });
  });
  return lit;
}

function makeMask(root, layout) {
  const width = BOUNDS.x1 - BOUNDS.x0, depth = BOUNDS.z1 - BOUNDS.z0;
  const excluded = new Uint8Array(SIZE * SIZE);
  const inverse = root.matrixWorld.clone().invert();
  const transform = new THREE.Matrix4();
  // Keep markings and manhole covers dry using their real painted shape:
  // rasterise each decal triangle, sample the decal's own alpha at the
  // interpolated UV, then dilate ~12 cm so linear mask filtering never bleeds
  // water onto paint. Triangles without a map or UV use their
  // exact triangle (not its bounding box).
  const alphaCache = new Map();
  const readAlpha = (texture, meshName) => {
    if (!texture) return null;
    if (alphaCache.has(texture)) return alphaCache.get(texture);
    let entry;
    try {
      const image = texture.image, w = image.width, h = image.height;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0);
      if (texture.matrixAutoUpdate) texture.updateMatrix();
      entry = { w, h, data: g.getImageData(0, 0, w, h).data, texture };
    } catch (cause) {
      throw new Error(`Wet road cannot read decal alpha: ${meshName} map ${texture.name || texture.uuid} (${texture.image?.width ?? '?'}x${texture.image?.height ?? '?'})`, { cause });
    }
    alphaCache.set(texture, entry);
    return entry;
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ua = new THREE.Vector2(), ub = new THREE.Vector2(), uc = new THREE.Vector2(), sampleUV = new THREE.Vector2();
  const cellX = width / SIZE, cellZ = depth / SIZE;
  let alphaTriangles = 0, solidTriangles = 0;
  root.traverse(mesh => {
    if (!mesh.isMesh || !DECALS.has(mesh.name)) return;
    const geometry = mesh.geometry, position = geometry.attributes.position, uvs = geometry.attributes.uv, index = geometry.index;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const alpha = uvs ? readAlpha(material?.map, mesh.name) : null;
    transform.multiplyMatrices(inverse, mesh.matrixWorld);
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(position, ia).applyMatrix4(transform);
      b.fromBufferAttribute(position, ib).applyMatrix4(transform);
      c.fromBufferAttribute(position, ic).applyMatrix4(transform);
      const x0 = Math.min(a.x, b.x, c.x), x1 = Math.max(a.x, b.x, c.x), z0 = Math.min(a.z, b.z, c.z), z1 = Math.max(a.z, b.z, c.z);
      if (x1 < BOUNDS.x0 || x0 > BOUNDS.x1 || z1 < BOUNDS.z0 || z0 > BOUNDS.z1) continue;
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-9) continue;
      if (alpha) { ua.fromBufferAttribute(uvs, ia); ub.fromBufferAttribute(uvs, ib); uc.fromBufferAttribute(uvs, ic); alphaTriangles++; }
      else solidTriangles++;
      const ax = Math.max(0, Math.floor((x0 - BOUNDS.x0) / cellX)), bx = Math.min(SIZE - 1, Math.ceil((x1 - BOUNDS.x0) / cellX));
      const az = Math.max(0, Math.floor((z0 - BOUNDS.z0) / cellZ)), bz = Math.min(SIZE - 1, Math.ceil((z1 - BOUNDS.z0) / cellZ));
      for (let row = az; row <= bz; row++) for (let col = ax; col <= bx; col++) {
        const x = BOUNDS.x0 + (col + 0.5) * cellX, z = BOUNDS.z0 + (row + 0.5) * cellZ;
        const l1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
        const l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
        if (alpha) {
          const u = ua.x * l1 + ub.x * l2 + uc.x * l3, v = ua.y * l1 + ub.y * l2 + uc.y * l3;
          sampleUV.set(u, v);
          alpha.texture.transformUv(sampleUV);
          const px = Math.min(alpha.w - 1, Math.max(0, Math.floor(sampleUV.x * alpha.w)));
          const py = Math.min(alpha.h - 1, Math.max(0, Math.floor(sampleUV.y * alpha.h)));
          if (alpha.data[(py * alpha.w + px) * 4 + 3] < 20) continue;
        }
        excluded[row * SIZE + col] = 1;
      }
    }
  });
  // Separable 12 cm dilation (the mask is anisotropic: 8 m x 30 m over 512^2).
  const dilate = (src, radius, horizontal) => {
    const out = new Uint8Array(src.length);
    for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) {
      if (!src[row * SIZE + col]) continue;
      for (let k = -radius; k <= radius; k++) {
        const r = horizontal ? row : row + k, q = horizontal ? col + k : col;
        if (r >= 0 && r < SIZE && q >= 0 && q < SIZE) out[r * SIZE + q] = 1;
      }
    }
    return out;
  };
  const dry = dilate(dilate(excluded, Math.ceil(0.12 / cellX), true), Math.ceil(0.12 / cellZ), false);
  excluded.set(dry);
  const groups = GROUPS.map(group => {
    const slope = layout.streetSlopeX(group.z), scale = Math.hypot(1, slope);
    return { ...group, x: layout.streetCenterX(group.z) + group.offset / scale,
      z: group.z - group.offset * slope / scale, nx: 1 / scale, nz: -slope / scale };
  });
  const data = new Uint8Array(SIZE * SIZE * 2);
  const centre = Array.from({ length: SIZE }, (_, i) => layout.streetCenterX(BOUNDS.z0 + (i + 0.5) * cellZ));
  let wetPixels = 0, puddlePixels = 0, wetSum = 0, puddleSum = 0;
  for (let row = 0; row < SIZE; row++) for (let col = 0; col < SIZE; col++) {
    const i = row * SIZE + col;
    if (excluded[i]) continue;
    const x = BOUNDS.x0 + (col + 0.5) / SIZE * width;
    const z = BOUNDS.z0 + (row + 0.5) / SIZE * depth;
    let wet = 0, puddle = 0;
    for (const group of groups) {
      const dx = x - group.x, dz = z - group.z;
      const a = (dx * group.nx + dz * group.nz) / group.rx;
      const b = (-dx * group.nz + dz * group.nx) / group.rz;
      const edge = 1 + 0.11 * Math.sin(z * 5.7 + x * 4.1) + 0.08 * Math.sin(z * 2.9 - x * 11.3);
      const drift = 0.18 * Math.sin(b * 4.5 + group.z) + 0.10 * Math.sin(b * 8.1);
      const q = ((a + drift) * (a + drift) + b * b) / edge;
      if (q >= 1) continue;
      const cross = dx * group.nx + dz * group.nz;
      const rut = Math.abs(Math.abs(cross + 0.075 * drift) - 0.69);
      const wear = Math.sin(8.1 * x + 1.1 * z) * Math.sin(3.5 * z - 2.3 * x)
                 + 0.51 * Math.sin(21.2 * x + 7.1 * z) + 0.23 * Math.sin(34.0 * x - 12.5 * z);
      // Darkened damp shoulders are wider than the low point where a
      // coherent reflection can form. Do not let grain bridge the two ruts.
      const depression = 1 - smooth(0.06, 0.43, rut + 0.085 * wear);
      const channel = 1 - smooth(0.035, 0.215, rut + 0.043 * wear);
      const film = 1 - smooth(0.14, 1, q);
      wet = Math.max(wet, film * (0.13 + 0.87 * depression));
      puddle = Math.max(puddle, channel * smooth(0.23, 0.77, film - 0.17 * wear) * group.water);
    }
    // Thin pools in the gutter have a broken edge. The dry decal mask above
    // also covers white lines, tactile paving and metal drain covers.
    const edge = Math.abs(x - centre[row]);
    const curb = 1 - smooth(0.055, 0.25, Math.abs(edge - 2.91 + 0.049 * Math.sin(6.4 * z + x)));
    const runoff = curb * smooth(0.13, 0.81, Math.sin(z * 1.12 + x) + 0.28 * Math.cos(4.1 * z));
    wet = Math.max(wet, runoff);
    puddle = Math.max(puddle, 0.43 * runoff);
    data[i * 2] = Math.round(wet * 255);
    data[i * 2 + 1] = Math.round(puddle * 255);
    wetPixels += data[i * 2] > 0 ? 1 : 0;
    puddlePixels += data[i * 2 + 1] > 0 ? 1 : 0;
    wetSum += data[i * 2] / 255; puddleSum += data[i * 2 + 1] / 255;
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat, THREE.UnsignedByteType);
  texture.name = 'station-wet-road-mask';
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  const pixelArea = width * depth / (SIZE * SIZE);
  return { texture, stats: {
    maskSize: SIZE, maskChannels: 2, maskBaseBytes: data.byteLength,
    bounds: { ...BOUNDS }, patchGroups: groups.length,
    dryDecalTriangles: { alphaShaped: alphaTriangles, solid: solidTriangles }, dryDilationM: 0.12,
    wetAreaM2: wetPixels * pixelArea, puddleAreaM2: puddlePixels * pixelArea,
    wetEquivalentAreaM2: wetSum * pixelArea, puddleEquivalentAreaM2: puddleSum * pixelArea,
  } };
}

/** Local standing water shares the station's captured street environment.
 * The road owns its material and mask. The station owns the reflection target.
 */
export function applyWetRoad({ root, ctx, reflections, zones = null, streetSunlight = false }) {
  const targets = [];
  root.traverse(mesh => { if (mesh.isMesh && mesh.name === 'street-asphalt') targets.push(mesh); });
  if (targets.length !== 1) throw new Error(`Wet road expected one street-asphalt mesh, found ${targets.length}`);
  const mesh = targets[0], original = mesh.material;
  if (!original.isMeshToonMaterial || mesh.isInstancedMesh) throw new Error('Wet road requires the pinned, non-instanced toon asphalt mesh');
  root.updateWorldMatrix(true, true);
  const { texture, stats } = makeMask(root, ctx.L);
  const material = original.clone();
  material.name = 'street-asphalt-wet';
  const uniforms = {
    ...reflections.uniforms,
    uWetMask: { value: texture }, uWetEnabled: { value: 1 },
    uWetBounds: { value: new THREE.Vector4(BOUNDS.x0, BOUNDS.z0, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0) },
    // Art r22: zoned cubes (street-zones.js). Absent with ?refl=old: the shader below is then character for character the r21 one.
    ...(zones ? zones.uniforms : {}),
  };
  if (streetSunlight) {
    const pole = ctx.L.POLE_RUNS.R1E[0];
    const board = ctx.L.lotToWorld(ctx.L.lotById('E3'), -0.85, -0.55);
    uniforms.uStreetBeamPole = { value: new THREE.Vector2(pole.x, pole.z) };
    uniforms.uStreetBeamBoard = { value: new THREE.Vector2(board.x, board.z) };
  }
  const lit = lightPaving(root, uniforms, streetSunlight);
  const upstreamCompile = original.onBeforeCompile;
  const upstreamKey = original.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    upstreamCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uStreetBeamK = streetBeamK;
    shader.vertexShader = insert(shader.vertexShader, '#include <common>', `#include <common>
      uniform mat4 uStreetWorldToLocal;
      varying vec3 vWetWorld;
      varying vec2 vWetLocal;`);
    shader.vertexShader = insert(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>
      vec4 wetWorld = modelMatrix * vec4(transformed, 1.0);
      vWetWorld = wetWorld.xyz;
      vWetLocal = (uStreetWorldToLocal * wetWorld).xz;`);
    shader.fragmentShader = insert(shader.fragmentShader, '#include <common>', `#include <common>
      uniform sampler2D uWetMask;
      uniform float uWetEnabled;
      uniform vec4 uWetBounds;
      ${STREET_REFLECTION_GLSL}
      ${zones ? zoneGlsl(zones.count) : ''}
      ${streetSunlight ? STREET_BEAM : ''}
      varying vec3 vWetWorld;
      varying vec2 vWetLocal;`);
    shader.fragmentShader = insert(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
      vec2 wetUV = (vWetLocal - uWetBounds.xy) / uWetBounds.zw;
      float wetInside = step(0.0, wetUV.x) * step(wetUV.x, 1.0) * step(0.0, wetUV.y) * step(wetUV.y, 1.0);
      vec2 wetMask = texture2D(uWetMask, wetUV).rg * wetInside * uWetEnabled;
      // Aggregate peaks stay above a shallow film. Use the *same* asphalt
      // sample as the paint so the dry specks track it at all viewing angles.
      #ifdef USE_MAP
        float grain = dot(sampledDiffuseColor.rgb, vec3(0.25, 0.60, 0.15));
        float relief = smoothstep(0.19, 0.30, grain) - 0.5;
        wetMask.g *= smoothstep(0.05, 0.56, wetMask.g - 0.48*relief);
        diffuseColor.rgb *= 1.0 + 0.24*relief*(1.0 - wetMask.g);
      #endif
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.54, 0.57, 0.61), wetMask.r);`);
    // Across the sun azimuth, equal-height road samples share shadow
    // depth. Filter only direct sunlight, keeping narrow contact detail
    // from the original toon pass and the wet reflection above it.
    if (streetSunlight) shader.fragmentShader = insert(shader.fragmentShader, '#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && defined(SHADOWMAP_TYPE_PCF)
        vec3 sc = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
        sc.z += directionalLightShadows[0].shadowBias;
        float sunlit = 0.;
        for (int tap = -4; tap <= 4; ++tap) {
          float dx = 1.55 * float(tap) / directionalLightShadows[0].shadowMapSize.x;
          sunlit += texture(directionalShadowMap[0], sc + vec3(dx, 0., 0.)) * (5. - abs(float(tap)));
        }
        vec3 softSun = directionalLights[0].color * diffuseColor.rgb * (sunlit / 25.) * RECIPROCAL_PI;
        reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, softSun * .52, .95);
      #endif`);
    shader.fragmentShader = insert(shader.fragmentShader, '#include <opaque_fragment>', `
      if (wetMask.r > 0.002) {
        vec3 N = inverseTransformDirection(normal, viewMatrix);
        vec2 p = vWetLocal;
        vec2 ripple = vec2(sin(p.y * 6.1 + p.x * 3.3), sin(p.x * 4.9 - p.y * 2.3));
        N = normalize(N + (vec3(ripple.x, 0.0, ripple.y) * mat3(uStreetWorldToLocal)) * 0.009);
        vec3 V = normalize(cameraPosition - vWetWorld);
        float grazing = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
        ${zones ? `if (uReflOn > 0.5) {
          vec3 streak = vec3(0.0);
          // The shared ripple (0.009) shakes a close, tall mirror image into zigzags; the zoned path keeps uReflW.w of it.
          vec3 zoneN = normalize(N + (vec3(ripple.x, 0.0, ripple.y) * mat3(uStreetWorldToLocal)) * 0.009 * (uReflW.w - 1.0));
          vec3 zoneColor = zoneReflection(vWetWorld, reflect(-V, zoneN), mix(uReflLod.x, uReflLod.y, wetMask.g), streak);
          float zoneWeight = (uReflW.x + uReflW.y * grazing) * wetMask.g + uReflW.z * wetMask.r * grazing;
          outgoingLight = mix(outgoingLight, zoneColor, zoneWeight) + streak * uReflS.z * wetMask.g * (0.35 + 0.65 * grazing);
        } else {` : ''}
        vec3 reflection = streetReflection(vWetWorld, reflect(-V, N), mix(4.0, 0.85, wetMask.g));
        float weight = (0.03 + 0.2 * grazing) * wetMask.g + 0.05 * wetMask.r * grazing; // art r1: puddles were smearing the pink canopy across the road
        outgoingLight = mix(outgoingLight, reflection, weight);
        ${zones ? '}' : ''}
      }
      ${streetSunlight ? `
        outgoingLight += diffuseColor.rgb * vec3(1.42, 0.66, 0.23) * streetBeam(vWetLocal) * (1.0 - 0.42 * wetMask.g);
      ` : ''}
      #include <opaque_fragment>`);
  };
  // The different callback deliberately opts out of batch2's material rewriting.
  // One isolated road material can still use its original single draw.
  material.customProgramCacheKey = () => `${upstreamKey}|station-street-reflection-v2${streetSunlight ? '|street-sunlight' : ''}${zones ? `|zones${zones.count}` : ''}`;
  mesh.material = material;
  let disposed = false;
  return {
    material, maskTexture: texture,
    stats: { ...stats, materials: 1 + lit.length, extraPasses: 0, extraRenderTargets: 0, reflection: 'shared station street cube' },
    uniforms,
    get enabled() { return uniforms.uWetEnabled.value === 1; },
    setEnabled(enabled) { uniforms.uWetEnabled.value = enabled ? 1 : 0; },
    dispose() {
      if (disposed) return;
      disposed = true;
      uniforms.uWetEnabled.value = 0;
      if (mesh.material === material) mesh.material = original;
      for (const paving of lit) {
        if (paving.mesh.material === paving.material) paving.mesh.material = paving.source;
        paving.material.dispose();
      }
      material.dispose();
      texture.dispose();
    },
  };
}

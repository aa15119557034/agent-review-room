import * as THREE from 'three';

// 7e: hand-painted surface variation, read off the style references: every
// stone or slab has its own tone, broad brush patches cross a whole wall, and
// joints are a dark line with a lit edge. Chosen per material, never by screen
// position, so signs, glass and foliage stay flat.

// Broad patches come from one baked, tiling lookup rather than three noise
// evaluations per pixel. R: two octaves (64 and 192 cells), G: 32 cells.
function mottleTexture() {
  const size = 256, data = new Uint8Array(size * size * 4);
  const hash = (x, y, seed) => { const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return h - Math.floor(h); };
  const noise = (u, v, cells, seed) => {
    const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y);
    const f = x - i, g = y - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g);
    const at = (di, dj) => hash((i + di) % cells, (j + dj) % cells, seed);
    return (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
  };
  for (let y = 0, k = 0; y < size; y++) for (let x = 0; x < size; x++, k += 4) {
    const u = (x + .5) / size, v = (y + .5) / size;
    data[k] = 255 * (.62 * noise(u, v, 64, 1) + .38 * noise(u, v, 192, 2));
    data[k + 1] = 255 * noise(u, v, 32, 3);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
export const SURFACE_UNIFORM = { value: mottleTexture() };
// ?paint=off measures the frame without this layer.
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).get('paint') === 'off';
export const SURFACE_ON = !OFF;

export const SURFACE_NOISE = /* glsl */`
uniform sampler2D uSurfaceNoise;
float spH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float spN(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(spH(i), spH(i + vec2(1, 0)), f.x), mix(spH(i + vec2(0, 1)), spH(i + vec2(1, 1)), f.x), f.y);
}
// Broad patches: value plus a small warm/cool drift.
vec3 spMottle(vec2 q) {
  vec2 m = texture(uSurfaceNoise, q * (.9 / 64.)).rg;
  return vec3(1. + (m.r - .5) * .52) * (1. + (m.g - .5) * vec3(.24, .0, -.21));
}
// Running-bond blocks of the given size in metres.
vec3 spBlocks(vec2 q, vec2 size, float tone, float joint) {
  vec2 g = q / size; g.x += .5 * mod(floor(g.y), 2.);
  vec2 cell = floor(g), at = (fract(g) - .5) * size;
  float aa = max(fwidth(q.x), fwidth(q.y));
  float near = 1. - smoothstep(.02, .09, aa);
  float h = spH(cell), w = spH(cell + 41.);
  vec3 m = vec3(1.) + tone * ((h - .5) * .40 + (w - .5) * vec3(.17, 0., -.17)) * near;
  vec2 edge = size * .5 - abs(at);
  float line = 1. - smoothstep(.006, .012 + aa, min(edge.x, edge.y));
  float lip = (1. - smoothstep(.008, .014 + aa, abs(at.y - size.y * .5 + .028))) * (1. - line);
  return m * (1. + joint * near * (.24 * lip - .34 * line));
}
// Long strokes along the grain, for timber.
vec3 spGrain(vec2 q) {
  float s = spN(q * vec2(26., 2.4) + 2. * spN(q * 3.));
  float near = 1. - smoothstep(.006, .03, max(fwidth(q.x), fwidth(q.y)));
  return vec3(1.) + (smoothstep(.55, .72, s) * .16 - smoothstep(.55, .72, 1. - s) * .2) * near;
}
`;

// Which materials take which paint. [tone, mottle, joint] and block size.
function recipe(mesh, material) {
  const name = `${mesh.name} ${material.name}`;
  if (/sign|glass|window|foliage|leaf|hedge|grass|glow|spill|notice|poster|sakura|sprig|water/i.test(name)) return null;
  if (material.name === 'massing-blocks-flat') return null; // painted in finishPanels, which knows its walls
  if (/street-asphalt/.test(name)) return { mix: [0, .55, 0], size: [1, 1] };
  if (/street-(sidewalk|curbs|lgutter)|pavers/.test(name)) return { mix: [.8, .7, 0], size: [.6, .6] };
  if (/apartment-pbr-plaster/.test(name)) return { mix: [.5, .8, .45], size: [.9, .42] };
  // The masonry already has modelled joints, so it only takes broad patches.
  if (/laundry-masonry/.test(name)) return { mix: [0, .7, 0], size: [1, 1] };
  return null;
}

const toon = m => (m.isMeshToonMaterial || m.isMeshStandardMaterial) && !m.transparent;

// Many batches share one material (the laundry masonry, washers and racks do).
// Where only some users of a material are walls or paving, those get a copy.
function claim(scene) {
  const users = new Map(), taken = new Map();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    [mesh.material].flat().forEach((material, slot) => {
      if (!toon(material)) return;
      if (!users.has(material)) users.set(material, []);
      users.get(material).push({ mesh, slot, paint: recipe(mesh, material) });
    });
  });
  for (const [material, list] of users) {
    const wanted = list.filter(use => use.paint);
    const groups = new Map();
    for (const use of wanted) {
      const key = JSON.stringify(use.paint);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(use);
    }
    let shared = wanted.length === list.length && groups.size === 1;
    for (const group of groups.values()) {
      let own = material;
      if (!shared) {
        own = material.clone();
        own.onBeforeCompile = material.onBeforeCompile;
        own.customProgramCacheKey = material.customProgramCacheKey;
        for (const { mesh, slot } of group) {
          if (Array.isArray(mesh.material)) mesh.material[slot] = own;
          else mesh.material = own;
        }
      }
      taken.set(own, group[0].paint);
    }
  }
  return taken;
}

export function paintSurfaces(scene) {
  if (!SURFACE_ON) return 0;
  const taken = claim(scene);
  for (const [material, paint] of taken) {
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + '|surface-paint';
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      shader.uniforms.uSurfaceNoise = SURFACE_UNIFORM;
      shader.uniforms.uSurfaceMix = { value: paint.mix };
      shader.uniforms.uSurfaceSize = { value: paint.size };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSurfaceAt;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 surfaceAt = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            surfaceAt = instanceMatrix * surfaceAt;
          #endif
          vSurfaceAt = (modelMatrix * surfaceAt).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSurfaceAt;\nuniform vec3 uSurfaceMix;\nuniform vec2 uSurfaceSize;\n' + SURFACE_NOISE)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 n = abs(normalize(cross(dFdx(vSurfaceAt), dFdy(vSurfaceAt))));
            vec2 q = n.y > .7 ? vSurfaceAt.xz : vec2(n.x > n.z ? vSurfaceAt.z : vSurfaceAt.x, vSurfaceAt.y);
            diffuseColor.rgb *= spMottle(q) * uSurfaceMix.y + (1. - uSurfaceMix.y);
            if (uSurfaceMix.x + uSurfaceMix.z > 0.) diffuseColor.rgb *= spBlocks(q, uSurfaceSize, uSurfaceMix.x, uSurfaceMix.z);
          }`);
    };
    material.needsUpdate = true;
  }
  return taken.size;
}

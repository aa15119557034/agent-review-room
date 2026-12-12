import * as THREE from 'three';

// A small sun-space depth map, shared by the painted soil, grass and flowers.
// Actual surface height is used at lookup, so shadows follow folds in the ground.
export const SWARD_SHADOW = /* glsl */ `
uniform sampler2D uSwardDepth;
uniform mat4 uSwardProjection;
uniform float uSwardShade;
float swardTreeShade(vec3 p, float dist) {
  if (dist >= 55.0) return 0.0;
  vec3 q = (uSwardProjection * vec4(p, 1.0)).xyz;
  vec2 occluder = textureLod(uSwardDepth, q.xy, 0.0).rg;
  if (occluder.g < 0.01) return 0.0;
  // Linear filtering interpolates coverage and premultiplied depth together.
  float depth = occluder.r / occluder.g;
  float shade = smoothstep(q.z + 0.001, q.z + 0.009, depth) * occluder.g;
  float leaf = vnoise(q.xy * 610.0);
  return shade * (0.36 + 0.64 * smoothstep(0.20, 0.59, leaf))
    * uSwardShade * (1.0 - smoothstep(33.0, 55.0, dist));
}`;

export function createSwardShadows(island, trees, models) {
  const n = 512, span = 128, scale = n / span;
  const pixels = new Uint8Array(n * n * 2);
  const depth = new THREE.DataTexture(pixels, n, n, THREE.RGFormat);
  depth.magFilter = depth.minFilter = THREE.LinearFilter;
  const projection = new THREE.Matrix4();
  const uniforms = island.terrain.material.uniforms;
  for (const { material } of [island.terrain, island.transition]) {
    material.uniforms.uSwardDepth.value = depth;
    material.uniforms.uSwardProjection.value = projection;
    material.uniforms.uSwardShade.value = island.timeOfDay === 'night' ? 0.33 : island.timeOfDay === 'evening' ? 0.80 : 1;
  }
  const sun = island.U.uSunDir.value;
  const right = new THREE.Vector3(-sun.z, 0, sun.x).normalize();
  const up = right.clone().cross(sun);
  const casters = trees.map(t => {
    const p = new THREE.Vector3(t.x, t.y, t.z);
    return { u: p.dot(right), v: p.dot(up), z: p.dot(sun), h: models[t.kind].size[1] * t.sy,
      r: t.r, yaw: t.yaw, cedar: t.kind === 'conifer' };
  });

  // A trunk and overlapping crown lobes keep the silhouette stable through LOD
  // changes. Green stores coverage separately to avoid a hard stair-step edge.
  function stamp(x, y, z, rx, ry) {
    const x0 = Math.max(0, Math.ceil(x - rx)), x1 = Math.min(n - 1, Math.floor(x + rx));
    const y0 = Math.max(0, Math.ceil(y - ry)), y1 = Math.min(n - 1, Math.floor(y + ry));
    const value = Math.min(255, Math.round(128 + z));
    for (let j = y0; j <= y1; j++) {
      const dy = (j - y) / ry;
      for (let i = x0; i <= x1; i++) {
        const dx = (i - x) / rx;
        if (dx * dx + dy * dy > 1) continue;
        const k = 2 * (j * n + i);
        pixels[k] = Math.max(pixels[k], value);
        pixels[k + 1] = 255;
      }
    }
  }

  const snap = v => Math.round(v / 16) * 16;
  let lastU, lastV, lastZ;
  function update(eye) {
    const u = snap(eye.dot(right)), v = snap(eye.dot(up)), z = snap(eye.dot(sun));
    if (u === lastU && v === lastV && z === lastZ) return;
    lastU = u; lastV = v; lastZ = z;
    projection.set(
      right.x / span, 0, right.z / span, 0.5 - u / span,
      up.x / span, up.y / span, up.z / span, 0.5 - v / span,
      sun.x / 255, sun.y / 255, sun.z / 255, (128 - z) / 255,
      0, 0, 0, 1);
    pixels.fill(0);
    for (const t of casters) {
      if (Math.abs(t.u - u) > 64 + t.r || Math.abs(t.v - v) > 64 + t.h || Math.abs(t.z - z) > 118) continue;
      const x = (t.u - u) * scale + n / 2 - 0.5, y = (t.v - v) * scale + n / 2 - 0.5;
      const h = t.h * up.y * scale, r = t.r * scale, d = t.z - z;
      stamp(x, y + 0.32 * h, d + t.h * sun.y * 0.32, Math.max(1, r * 0.086), 0.34 * h);
      for (let i = 0; i < 5; i++) {
        const a = t.yaw + i * 2.4;
        const f = t.cedar ? 0.38 + 0.13 * i : 0.73 + 0.10 * Math.sin(a);
        const w = t.cedar ? 0.92 - 0.15 * i : 0.51;
        stamp(x + Math.cos(a) * r * (t.cedar ? 0.08 : 0.47), y + h * f,
          d + t.h * sun.y * f + t.r * w, r * w, h * (t.cedar ? 0.16 : 0.15));
      }
    }
    depth.needsUpdate = true;
  }
  return { update, uniforms: { uSwardDepth: uniforms.uSwardDepth, uSwardProjection: uniforms.uSwardProjection, uSwardShade: uniforms.uSwardShade } };
}

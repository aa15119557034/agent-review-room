import * as THREE from 'three';

// A small sun-space depth map, shared by the painted soil, grass and flowers.
// Actual surface height is used at lookup, so shadows follow folds in the ground.
export const SWARD_SHADOW = /* glsl */ `
uniform sampler2D uSwardDepth;
uniform mat4 uSwardProjection;
uniform float uSwardShade;
float swardTreeShade(vec3 p, float dist) {
  if (dist >= 55.0) return 0.0;
  // The two overlapping stands beside the clearing block skylight
  // between their trunks. Brush out the edge toward the uphill opening.
  vec2 grove = p.xz - vec2(66.5, 77.0);
  float under = 0.0;
  if (dot(grove, grove) < 576.0) {
    vec2 bank = vec2(dot(grove, vec2(.97, -.24)), dot(grove, vec2(.24, .97))) / vec2(1.12, 1.17);
    vec2 lee = (bank - vec2(-3.6, 7.0)) / vec2(7.8, 9.2);
    vec2 roots = bank / vec2(13.0, 7.1);
    float edge = min(dot(roots, roots), dot(lee, lee));
    float gaps = vnoise(p.xz * .48) * .43 + vnoise(p.xz * 1.8) * .17;
    under = (.76 + .21 * gaps) * (1.0 - smoothstep(.38, 1.17, edge + gaps - .31));
  }
  vec2 stand = (p.xz + vec2(351.0, 510.0)) / vec2(11.5, 8.0);
  if (dot(stand, stand) < 1.44) {
    float edge = dot(stand, stand) + .44 * vnoise(p.xz * vec2(.53, .31));
    under = .9 * (1.0 - smoothstep(.48, 1.29, edge));
  }
  vec3 q = (uSwardProjection * vec4(p, 1.0)).xyz;
  vec4 occluder = textureLod(uSwardDepth, q.xy, 0.0);
  // Direct light can reach the soil between overlapping fans even when
  // the low-resolution silhouette is solid. Keep the sheltered sky fill.
  float highSun = smoothstep(.18, .49, uSunDir.y);
  float gap = smoothstep(.43, .94, occluder.b) * under * highSun;
  // Branches are open to the sun on the meadow side. The uphill stand
  // overlaps another canopy, so hold back its unoccluded sky contribution.
  gap *= .16 + .76 * smoothstep(-353., -344., p.x);
  if (dot(stand, stand) < 1.44) {
    // A narrow opening between sprays can admit direct sun even under
    // deep sky cover. A broad clearing keeps its existing light level.
    float contrast = occluder.b - occluder.a;
    float aperture = smoothstep(.045, .22, contrast) * smoothstep(.45, .78, occluder.b);
    float fringe = smoothstep(.05, .23, -contrast) * (1. - smoothstep(.28, .55, occluder.b));
    gap = max(gap, aperture * under * highSun);
    under += (1. - under) * under * highSun * fringe;
  }
  under *= 1. - .83 * gap;
  float falloff = uSwardShade * (1.0 - smoothstep(36.0, 55.0, dist));
  if (occluder.g < 0.01) return under * falloff;
  // Linear filtering interpolates coverage and premultiplied depth together.
  float depth = occluder.r / occluder.g;
  float shade = smoothstep(q.z + 0.001, q.z + 0.009, depth) * occluder.g;
  // The depth window snaps as we travel. Leaf gaps must stay on the ground.
  float leaf = vnoise(p.xz * vec2(2.7, 3.4));
  return max(under, shade * (1. - .84 * gap) * (0.50 + 0.50 * smoothstep(0.18, 0.52, leaf))) * falloff;
}`;

// Each closed leaf mass in build-canopy.cjs's far mesh is a separate
// connected component. Recover its bounds once, before instancing, so the
// gaps between major limbs track the individual tree plan at either LOD.
export function crownVolumes(geometry) {
  const { position, stationCrown } = geometry.attributes;
  const parent = Uint16Array.from({ length: position.count }, (_, i) => i);
  // Box-projected UVs duplicate corners along texture seams. Reconnect
  // coincident leaf vertices only for the shadow bounds, leaving UVs intact.
  const corners = new Map();
  for (let i = 0; i < position.count; i++) {
    if (!stationCrown.getX(i)) continue;
    const key = [position.getX(i), position.getY(i), position.getZ(i)].join(',');
    if (corners.has(key)) parent[i] = corners.get(key);
    else corners.set(key, i);
  }
  function root(i) {
    while (parent[i] !== i) i = parent[i];
    return i;
  }
  const ids = geometry.index.array;
  for (let i = 0; i < ids.length; i += 3) {
    const first = root(ids[i]);
    parent[root(ids[i + 1])] = first;
    parent[root(ids[i + 2])] = first;
  }
  const boxes = new Map(), p = new THREE.Vector3();
  for (let i = 0; i < position.count; ++i) {
    if (!stationCrown.getX(i)) continue;
    const id = root(i);
    if (!boxes.has(id)) boxes.set(id, new THREE.Box3());
    boxes.get(id).expandByPoint(p.fromBufferAttribute(position, i));
  }
  return Array.from(boxes.values(), box => {
    const size = box.getSize(p);
    return { centre: box.getCenter(new THREE.Vector3()), radius: .31 * (size.x + size.z), height: .54 * size.y };
  });
}

export function createSwardShadows(island, trees, models, shadeVolumes, west) {
  const n = 512, span = 128, scale = n / span;
  const pixels = new Uint8Array(n * n * 4);
  const depth = new THREE.DataTexture(pixels, n, n, THREE.RGBAFormat);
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
  const volumes = new Map();
  const casters = trees.map(t => {
    const p = new THREE.Vector3(t.x, t.y, t.z);
    const model = models[t.kind];
    if (model.spec.toonCrown === 'grove' && !volumes.has(model)) volumes.set(model, crownVolumes(model.geometry));
    return { u: p.dot(right), v: p.dot(up), z: p.dot(sun), h: models[t.kind].size[1] * t.sy,
      r: t.r, yaw: t.yaw, cedar: t.kind === 'conifer', lobes: volumes.get(model), sx: t.sx, sy: t.sy };
  });

  // Project the low boughs and shrubs into the same atlas as the canopy.
  // Their ellipsoids come from the planted clusters, independent of the
  // distance at which the close leaves take over.
  const understorey = shadeVolumes.map(({ x, y, z, r, h }) => {
    const p = new THREE.Vector3(x, y, z);
    return { u: p.dot(right), v: p.dot(up), z: p.dot(sun) + Math.hypot(up.y * r, sun.y * h),
      rx: r, ry: Math.hypot(sun.y * r, up.y * h) };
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
        const k = 4 * (j * n + i);
        pixels[k] = Math.max(pixels[k], value);
        pixels[k + 1] = 255;
      }
    }
  }

  // Store the western leaf projection in the blue channel, aligned to
  // the sun-space texels once. A snapped move then needs only a row copy.
  const width = west.span * scale - 2;
  const left = Math.round(west.u * scale) - width / 2;
  const top = Math.round(west.v * scale) - width / 2;
  const clear = new Uint8Array(width * width);
  for (let j = 0; j < width; ++j) for (let i = 0; i < width; ++i) {
    const x = (left + i + .5 - west.u * scale) * west.size / (scale * west.span) + west.size / 2 - .5;
    const y = (top + j + .5 - west.v * scale) * west.size / (scale * west.span) + west.size / 2 - .5;
    const k = Math.floor(x) + Math.floor(y) * west.size;
    const row = t => west.pixels[t] + (west.pixels[t + 1] - west.pixels[t]) * (x % 1);
    clear[j * width + i] = Math.round(row(k) * (1 - y % 1) + row(k + west.size) * (y % 1));
  }
  // A holds the surrounding spray transmission, measured once about
  // 75 cm from the same sun ray. The two fields travel together when
  // the depth atlas snaps; no additional shader texture fetch is needed.
  const surround = clear.slice();
  const diagonal = 2 * width, axial = 3 * width;
  for (let j = 3; j < width - 3; ++j) for (let i = 3; i < width - 3; ++i) {
    const k = j * width + i;
    surround[k] = Math.round((clear[k - 3] + clear[k + 3] + clear[k - axial] + clear[k + axial]
      + clear[k - diagonal - 2] + clear[k - diagonal + 2] + clear[k + diagonal - 2] + clear[k + diagonal + 2]) / 8);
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
    const x0 = left - u * scale + n / 2, y0 = top - v * scale + n / 2;
    if (Math.abs(eye.x + 351) < 72 && Math.abs(eye.z + 510) < 67) {
      for (let j = Math.max(0, -y0); j < Math.min(width, n - y0); ++j)
        for (let i = Math.max(0, -x0); i < Math.min(width, n - x0); ++i) {
          const dst = 4 * ((y0 + j) * n + x0 + i), src = j * width + i;
          pixels[dst + 2] = clear[src];
          pixels[dst + 3] = surround[src];
        }
    }
    for (const t of casters) {
      if (Math.abs(t.u - u) > 64 + t.r || Math.abs(t.v - v) > 64 + t.h || Math.abs(t.z - z) > 118) continue;
      const x = (t.u - u) * scale + n / 2 - 0.5, y = (t.v - v) * scale + n / 2 - 0.5;
      const h = t.h * up.y * scale, r = t.r * scale, d = t.z - z;
      stamp(x, y + 0.32 * h, d + t.h * sun.y * 0.32, Math.max(1, r * 0.086), 0.34 * h);
      if (t.lobes) {
        const c = Math.cos(t.yaw) * t.sx, s = Math.sin(t.yaw) * t.sx;
        for (const { centre: p, radius, height } of t.lobes) {
          const px = c * p.x + s * p.z, py = t.sy * p.y, pz = c * p.z - s * p.x;
          const u = right.x * px + right.z * pz, v = up.x * px + up.y * py + up.z * pz;
          const depth = sun.x * px + sun.y * py + sun.z * pz;
          const width = radius * t.sx;
          stamp(x + u * scale, y + v * scale, d + depth + width, width * scale,
            Math.hypot(up.y * height * t.sy, sun.y * width) * scale);
        }
        continue;
      }
      for (let i = 0; i < 5; i++) {
        const a = t.yaw + i * 2.4;
        const f = t.cedar ? 0.38 + 0.13 * i : 0.73 + 0.10 * Math.sin(a);
        const w = t.cedar ? 0.92 - 0.15 * i : 0.51;
        stamp(x + Math.cos(a) * r * (t.cedar ? 0.08 : 0.47), y + h * f,
          d + t.h * sun.y * f + t.r * w, r * w, h * (t.cedar ? 0.16 : 0.15));
      }
    }
    for (const b of understorey) {
      const dx = b.u - u, dy = b.v - v;
      if (Math.abs(dx) > span / 2 + b.rx || Math.abs(dy) > span / 2 + b.ry || Math.abs(b.z - z) > 118) continue;
      stamp(dx * scale + n / 2 - .5, dy * scale + n / 2 - .5, b.z - z, b.rx * scale, b.ry * scale);
    }
    depth.needsUpdate = true;
  }
  return { update, uniforms: { uSwardDepth: uniforms.uSwardDepth, uSwardProjection: uniforms.uSwardProjection, uSwardShade: uniforms.uSwardShade } };
}

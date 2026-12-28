import * as THREE from 'three';

// 光影实验区（只在 ?lab=1 时安装；不带参数时画面与原来完全一致）。
// 做法：在站前街南段划一个盒子，启动时在 CPU 上把几何体素化，然后给空间里的探针网格预算两样与时间无关的量：
//   1 天空可见度（按方向存成一阶球谐，着色时按法线还原）——墙角、屋檐下变暗；
//   2 发光面（灯、招牌、橱窗灯带）能照到哪里——带体素阴影的一次直接光，自发光开始照亮周围。
// 运行时材质按世界坐标采样 3D 纹理，强度是 uniform，可随时刻改变。没有反弹光。

/** Zone in station-local metres: a short stretch of the station street (konbini, florist) and the water garden. */
export const ZONE = Object.freeze({ min: [-18, -0.4, 3], max: [20, 10.4, 36] });
const VOXEL = 0.18, PROBE = 0.4, SKY_RAYS = 48, SKY_REACH = 9, LAMP_REACH = 7, CLUSTER = 0.7;
const SOLID = 255, LEAF = 1;

export const labEnabled = () => new URLSearchParams(location.search).get('lab') === '1';

const blank = () => {
  const t = new THREE.Data3DTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
};

export const labUniforms = {
  uLbSkyTex: { value: blank() }, uLbLampTex: { value: blank() }, uLbDirTex: { value: blank() },
  uLbMin: { value: new THREE.Vector3() }, uLbInv: { value: new THREE.Vector3(1, 1, 1) },
  uLbSky: { value: 0 }, uLbLamp: { value: 0 },
  // How dark a fully enclosed surface gets (share of the old indirect light that survives).
  uLbFloor: { value: 0.3 },
  // Scales the whole indirect term over the day (the shadow-tint fill is a compile-time constant).
  uLbAmb: { value: 1 },
};

const PARS = /* glsl */`
uniform highp sampler3D uLbSkyTex, uLbLampTex, uLbDirTex;
uniform vec3 uLbMin, uLbInv;
uniform float uLbSky, uLbLamp, uLbFloor, uLbAmb;
// x: indirect light multiplier, yzw: lamp irradiance (to be multiplied by albedo).
vec4 wbLab( vec3 wp, vec3 n ) {
  vec3 uvw = ( wp + n * 0.3 - uLbMin ) * uLbInv;
  vec3 edge = min( uvw, 1.0 - uvw ) / ( uLbInv * 1.5 );
  float inside = saturate( min( edge.x, edge.z ) ) * step( 0.0, uvw.y ) * step( uvw.y, 1.0 );
  if ( inside <= 0.0 ) return vec4( 1.0, 0.0, 0.0, 0.0 );
  vec4 s = texture( uLbSkyTex, uvw );
  float vis = s.a + 2.0 * dot( s.rgb - 0.5, n );
  float open = saturate( vis / max( 0.5 + 0.5 * n.y, 0.4 ) );
  float ao = mix( 1.0, mix( uLbFloor, 1.0, open ), uLbSky * inside );
  vec3 lamp = texture( uLbLampTex, uvw ).rgb;
  vec4 d = texture( uLbDirTex, uvw );
  vec3 dir = d.rgb * 2.0 - 1.0;
  lamp *= saturate( 0.35 + 0.9 * dot( n, dir ) + 0.35 * ( 1.0 - length( dir ) ) );
  lamp *= uLbLamp * inside;
  // Soft shoulder on the brightest channel: surfaces right beside a vending machine keep their colour.
  lamp /= 1.0 + 0.9 * max( lamp.r, max( lamp.g, lamp.b ) );
  return vec4( ao, lamp );
}
`;

/** Append to the lit chunk after the shadow tint and toon bands, before any lit program is compiled. */
export function installLitLightLab(extraUniforms) {
  if (!THREE.ShaderChunk.lights_fragment_end.includes('wbShadowTint')) throw new Error('?lab=1 needs the shadow tint room boxes');
  Object.assign(extraUniforms, labUniforms); // the toon hook hands these to every lit program
  THREE.ShaderChunk.lights_pars_begin += PARS;
  THREE.ShaderChunk.lights_fragment_end += `
#if defined( RE_IndirectDiffuse )
{
  vec3 lbW = cameraPosition + geometryPosition * mat3( viewMatrix );
  vec4 lb = wbLab( lbW, normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz ) );
  // Shop rooms already have their own lamp fill (shadow tint's room boxes): leave them alone.
  lb = mix( lb, vec4( 1.0, 0.0, 0.0, 0.0 ), stIn );
  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * lb.x * uLbAmb + diffuseColor.rgb * lb.yzw;
}
#endif`;
}

/** Island ground / transition ShaderMaterials shade in their own code. */
function patchGround(scene) {
  const re = /vec3 col = (alb|m\.c) \* \(uSunColor \* dif \* (sh|sunVis|sun)([^;+]*) \+ (amb[^;]*)\);/;
  const seen = new Set();
  let patched = 0;
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (!m.isShaderMaterial || seen.has(m)) continue;
      seen.add(m);
      const hit = m.fragmentShader.match(re);
      if (!hit) continue;
      const src = m.fragmentShader;
      if (!src.includes('varying vec3 vWorld;') || !/\bvec3 N\b/.test(src)) continue;
      const [all, alb, sh, rest, amb] = hit;
      m.fragmentShader = src
        .replace('void main(){', `${PARS}\nvoid main(){`)
        .replace('void main() {', `${PARS}\nvoid main() {`)
        .replace(all, `vec4 lb = wbLab( vWorld, N );\n  vec3 col = ${alb} * (uSunColor * dif * ${sh}${rest} + (${amb}) * lb.x * uLbAmb + lb.yzw);`);
      Object.assign(m.uniforms, labUniforms);
      m.needsUpdate = true;
      patched++;
    }
  });
  return patched;
}

function averageColour(map, cache) {
  if (!map?.image) return [1, 1, 1];
  if (cache.has(map)) return cache.get(map);
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true });
  let out = [1, 1, 1];
  try {
    g.drawImage(map.image, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data, sum = [0, 0, 0];
    const lin = (v) => ((v / 255) <= 0.04045 ? v / 255 / 12.92 : (((v / 255) + 0.055) / 1.055) ** 2.4);
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += lin(d[i + k]) * d[i + 3] / 255;
    out = sum.map((v) => v / 256);
  } catch { /* data textures have no drawable image: treat as white */ }
  cache.set(map, out);
  return out;
}

/** Radiance of a light-emitting material, or null. */
function emission(m, cache) {
  if (m.isMeshBasicMaterial) {
    if (!m.userData.wbEveningGlow || m.blending === THREE.AdditiveBlending) return null;
    const a = averageColour(m.map, cache);
    return [m.color.r * a[0], m.color.g * a[1], m.color.b * a[2]];
  }
  if (!m.emissive) return null;
  const k = m.emissiveIntensity ?? 1;
  const a = averageColour(m.emissiveMap, cache);
  const e = [m.emissive.r * k * a[0], m.emissive.g * k * a[1], m.emissive.b * k * a[2]];
  return Math.max(...e) > 0.08 ? e : null;
}

const visibleInScene = (o) => { for (let v = o; v; v = v.parent) if (!v.visible) return false; return true; };

/** Rasterise the zone's triangles into an occupancy grid and gather emitting patches. */
function voxelise(scene, lo, hi) {
  const dim = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / VOXEL));
  const occ = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const clusters = new Map(), cache = new Map();
  const box = new THREE.Box3(new THREE.Vector3(...lo), new THREE.Vector3(...hi));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), bounds = new THREE.Box3();
  const world = new THREE.Matrix4(), inst = new THREE.Matrix4();
  let triangles = 0;

  const put = (x, y, z, v) => {
    const i = Math.floor((x - lo[0]) / VOXEL), j = Math.floor((y - lo[1]) / VOXEL), k = Math.floor((z - lo[2]) / VOXEL);
    if (i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2]) return;
    const at = i + dim[0] * (j + dim[1] * k);
    if (v > occ[at]) occ[at] = v;
  };

  scene.updateMatrixWorld(true);
  scene.traverse((mesh) => {
    if (!mesh.isMesh || mesh.isSkinnedMesh || !visibleInScene(mesh)) return;
    const geometry = mesh.geometry, position = geometry.attributes.position;
    if (!position || geometry.isInstancedBufferGeometry) return;
    const index = geometry.index, materials = [].concat(mesh.material);
    const groups = Array.isArray(mesh.material) && geometry.groups.length
      ? geometry.groups : [{ start: 0, count: index ? index.count : position.count, materialIndex: 0 }];
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const copies = mesh.isInstancedMesh ? mesh.count : 1;
    for (let q = 0; q < copies; q++) {
      world.copy(mesh.matrixWorld);
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(q, inst); world.multiply(inst); }
      if (!bounds.copy(geometry.boundingBox).applyMatrix4(world).intersectsBox(box)) continue;
      for (const group of groups) {
        const m = materials[group.materialIndex] || materials[0];
        if (!m || m.visible === false || m.isShaderMaterial) continue;
        const glow = emission(m, cache);
        const cut = m.alphaTest > 0 || m.alphaMap || /sakura|leaf|blade|vegetation|foliage|grass/i.test(m.name);
        // Glass, decals and light pools neither block the sky nor count as solid.
        const blocks = !(m.transparent && !cut) && m.blending !== THREE.AdditiveBlending && m.depthWrite !== false;
        if (!blocks && !glow) continue;
        const end = Math.min(group.start + group.count, index ? index.count : position.count);
        for (let t = group.start; t + 2 < end; t += 3) {
          a.fromBufferAttribute(position, index ? index.getX(t) : t).applyMatrix4(world);
          b.fromBufferAttribute(position, index ? index.getX(t + 1) : t + 1).applyMatrix4(world);
          c.fromBufferAttribute(position, index ? index.getX(t + 2) : t + 2).applyMatrix4(world);
          if (Math.max(a.x, b.x, c.x) < lo[0] || Math.min(a.x, b.x, c.x) > hi[0]) continue;
          if (Math.max(a.z, b.z, c.z) < lo[2] || Math.min(a.z, b.z, c.z) > hi[2]) continue;
          if (Math.max(a.y, b.y, c.y) < lo[1] || Math.min(a.y, b.y, c.y) > hi[1]) continue;
          triangles++;
          e1.subVectors(b, a); e2.subVectors(c, a); n.crossVectors(e1, e2);
          const area = n.length() / 2;
          if (area <= 0) continue;
          n.normalize();
          const longest = Math.max(e1.length(), e2.length(), b.distanceTo(c));
          const steps = Math.min(256, Math.max(1, Math.ceil(longest / (VOXEL * 0.6))));
          // Small leaf cards must not add up to a solid crown.
          const value = cut ? LEAF : SOLID;
          if (blocks) {
            for (let u = 0; u <= steps; u++) for (let v = 0; u + v <= steps; v++) {
              put(a.x + (e1.x * u + e2.x * v) / steps, a.y + (e1.y * u + e2.y * v) / steps, a.z + (e1.z * u + e2.z * v) / steps, value);
            }
          }
          if (glow) {
            // Subdivide large glowing faces so a long strip light is not one point in its middle.
            const parts = Math.min(24, Math.max(1, Math.ceil(longest / CLUSTER)));
            const share = area / (parts * parts);
            for (let u = 0; u < parts; u++) for (let v = 0; u + v < parts; v++) {
              for (let flip = 0; flip < (u + v < parts - 1 ? 2 : 1); flip++) {
                const su = (u + (flip ? 2 : 1) / 3) / parts, sv = (v + (flip ? 2 : 1) / 3) / parts;
                const x = a.x + e1.x * su + e2.x * sv, y = a.y + e1.y * su + e2.y * sv, z = a.z + e1.z * su + e2.z * sv;
                if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) continue;
                const key = `${Math.floor(x / CLUSTER)},${Math.floor(y / CLUSTER)},${Math.floor(z / CLUSTER)},${Math.round(n.x)},${Math.round(n.y)},${Math.round(n.z)}`;
                let s = clusters.get(key);
                if (!s) clusters.set(key, s = { p: [0, 0, 0], n: [0, 0, 0], e: [0, 0, 0], w: 0 });
                s.w += share;
                s.p[0] += x * share; s.p[1] += y * share; s.p[2] += z * share;
                s.n[0] += n.x * share; s.n[1] += n.y * share; s.n[2] += n.z * share;
                for (let k = 0; k < 3; k++) s.e[k] += glow[k] * share;
              }
            }
          }
        }
      }
    }
  });
  const emitters = [...clusters.values()].map((s) => {
    const len = Math.hypot(...s.n) || 1;
    return { p: s.p.map((v) => v / s.w), n: s.n.map((v) => v / len), e: s.e };
  }).filter((s) => Math.max(...s.e) > 0.01);
  return { dim, occ, emitters, triangles };
}

export function bakeLightLab(scene, stationRoot) {
  const started = performance.now();
  const lo = ZONE.min.map((v, i) => v + stationRoot.position.getComponent(i));
  const hi = ZONE.max.map((v, i) => v + stationRoot.position.getComponent(i));
  const { dim, occ, emitters, triangles } = voxelise(scene, lo, hi);
  const [nx, ny, nz] = dim;
  const ground = stationRoot.position.y - 0.25;
  const cell = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / VOXEL), j = Math.floor((y - lo[1]) / VOXEL), k = Math.floor((z - lo[2]) / VOXEL);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : occ[i + nx * (j + ny * k)];
  };
  /** Share of light surviving from `from` along the unit ray, over `reach` metres. */
  const march = (px, py, pz, dx, dy, dz, reach) => {
    let through = 1;
    for (let t = VOXEL * 1.4; t < reach; t += VOXEL * 0.9) {
      const y = py + dy * t;
      if (y < ground) return 0;
      const v = cell(px + dx * t, y, pz + dz * t);
      if (v < 0) break;
      if (v === SOLID) return 0;
      if (v === LEAF) { through *= 0.9; if (through < 0.05) return 0; }
    }
    return through;
  };

  const rays = Array.from({ length: SKY_RAYS }, (_, i) => {
    const y = 1 - (2 * i + 1) / SKY_RAYS, r = Math.sqrt(1 - y * y), phi = i * 2.39996323;
    return [r * Math.cos(phi), y, r * Math.sin(phi)];
  });
  const size = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / PROBE));
  const count = size[0] * size[1] * size[2];
  const sky = new Float32Array(count * 4), lamp = new Float32Array(count * 3), dir = new Float32Array(count * 3);
  const valid = new Uint8Array(count);
  const bins = new Map();
  for (const s of emitters) {
    const key = `${Math.floor(s.p[0] / LAMP_REACH)},${Math.floor(s.p[2] / LAMP_REACH)}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(s);
  }

  for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
    const px = lo[0] + (i + 0.5) * PROBE, py = lo[1] + (j + 0.5) * PROBE, pz = lo[2] + (k + 0.5) * PROBE;
    if (cell(px, py, pz) === SOLID || py < ground) continue;
    valid[at] = 1;
    let v0 = 0, vx = 0, vy = 0, vz = 0;
    for (const [dx, dy, dz] of rays) {
      const v = march(px, py, pz, dx, dy, dz, SKY_REACH);
      v0 += v; vx += v * dx; vy += v * dy; vz += v * dz;
    }
    sky.set([vx / SKY_RAYS, vy / SKY_RAYS, vz / SKY_RAYS, v0 / SKY_RAYS], at * 4);
    let r = 0, g = 0, b = 0, ax = 0, ay = 0, az = 0, sum = 0;
    const bx = Math.floor(px / LAMP_REACH), bz = Math.floor(pz / LAMP_REACH);
    for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) {
      for (const s of bins.get(`${bx + u},${bz + w}`) || []) {
        const dx = s.p[0] - px, dy = s.p[1] - py, dz = s.p[2] - pz, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > LAMP_REACH * LAMP_REACH) continue;
        const d = Math.sqrt(d2) || 1e-3;
        // Thin boxes and cards emit from both faces; favour the face turned toward the probe.
        const facing = 0.25 + 0.75 * Math.abs((s.n[0] * dx + s.n[1] * dy + s.n[2] * dz) / d);
        const fall = facing * (1 - (d2 / (LAMP_REACH * LAMP_REACH)) ** 2) / (Math.PI * (d2 + 0.35));
        const power = Math.max(s.e[0], s.e[1], s.e[2]) * fall;
        if (power < 0.002) continue;
        const seen = march(px, py, pz, dx / d, dy / d, dz / d, d - VOXEL * 1.6);
        if (!seen) continue;
        r += s.e[0] * fall * seen; g += s.e[1] * fall * seen; b += s.e[2] * fall * seen;
        const l = power * seen;
        ax += l * dx / d; ay += l * dy / d; az += l * dz / d; sum += l;
      }
    }
    lamp.set([r, g, b], at * 3);
    if (sum > 0) dir.set([ax / sum, ay / sum, az / sum], at * 3);
  }

  // Probes buried in geometry borrow from their neighbours, so filtering does not pull black through walls.
  for (let pass = 0; pass < 2; pass++) {
    const was = valid.slice();
    for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
      if (was[at]) continue;
      const near = [];
      if (i > 0) near.push(at - 1);
      if (i < size[0] - 1) near.push(at + 1);
      if (j > 0) near.push(at - size[0]);
      if (j < size[1] - 1) near.push(at + size[0]);
      if (k > 0) near.push(at - size[0] * size[1]);
      if (k < size[2] - 1) near.push(at + size[0] * size[1]);
      const from = near.filter((q) => was[q]);
      if (!from.length) continue;
      for (const [data, stride] of [[sky, 4], [lamp, 3], [dir, 3]]) for (let s = 0; s < stride; s++) {
        data[at * stride + s] = from.reduce((t, q) => t + data[q * stride + s], 0) / from.length;
      }
      valid[at] = 1;
    }
  }

  // Point emitters against a voxel wall give hard, saw-toothed edges at this probe spacing: soften the lamp light
  // with a tent filter that never mixes probes across a solid voxel.
  const soften = (data, stride) => {
    const from = data.slice(), step = [1, size[0], size[0] * size[1]];
    for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
      const here = [i, j, k], px = lo[0] + (i + 0.5) * PROBE, py = lo[1] + (j + 0.5) * PROBE, pz = lo[2] + (k + 0.5) * PROBE;
      for (let axis = 0; axis < 3; axis++) {
        const near = [];
        for (const side of [-1, 1]) {
          if (here[axis] + side < 0 || here[axis] + side >= size[axis]) continue;
          const mid = [px, py, pz];
          mid[axis] += side * PROBE * 0.5;
          if (cell(...mid) !== SOLID) near.push(at + side * step[axis]);
        }
        for (let s = 0; s < stride; s++) {
          let total = from[at * stride + s] * 2, weight = 2;
          for (const q of near) { total += from[q * stride + s]; weight++; }
          data[at * stride + s] = total / weight;
        }
        from.set(data.subarray(at * stride, at * stride + stride), at * stride);
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    soften(lamp, 3);
    soften(dir, 3);
  }

  const texture = (data, type) => {
    const t = new THREE.Data3DTexture(data, size[0], size[1], size[2]);
    t.format = THREE.RGBAFormat; t.type = type;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const skyData = new Uint8Array(count * 4), dirData = new Uint8Array(count * 4), lampData = new Uint16Array(count * 4);
  for (let q = 0; q < count; q++) {
    for (let s = 0; s < 3; s++) {
      skyData[q * 4 + s] = byte(sky[q * 4 + s] + 0.5);
      dirData[q * 4 + s] = byte(dir[q * 3 + s] * 0.5 + 0.5);
      lampData[q * 4 + s] = THREE.DataUtils.toHalfFloat(Math.min(lamp[q * 3 + s], 8));
    }
    skyData[q * 4 + 3] = valid[q] ? byte(sky[q * 4 + 3]) : 128;
    dirData[q * 4 + 3] = 255;
    lampData[q * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  labUniforms.uLbSkyTex.value = texture(skyData, THREE.UnsignedByteType);
  labUniforms.uLbDirTex.value = texture(dirData, THREE.UnsignedByteType);
  labUniforms.uLbLampTex.value = texture(lampData, THREE.HalfFloatType);
  labUniforms.uLbMin.value.set(...lo);
  labUniforms.uLbInv.value.set(...size.map((n, i) => 1 / (n * PROBE)));
  const ground_ = patchGround(scene);
  return { ms: Math.round(performance.now() - started), triangles, voxels: occ.length, probes: count, emitters: emitters.length, groundMaterials: ground_, bytes: count * 16 };
}

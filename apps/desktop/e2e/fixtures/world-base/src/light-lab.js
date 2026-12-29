import * as THREE from 'three';

// 光影实验区（只在 ?lab=1 时安装；不带参数时画面与原来完全一致）。
// 做法：在站前街南段划一个盒子，启动时在 CPU 上把几何体素化，然后给空间里的探针网格预算两样与时间无关的量：
//   1 天空可见度（按方向存成一阶球谐，着色时按法线还原）——墙角、屋檐下变暗；
//   2 发光面（灯、招牌、橱窗灯带）能照到哪里——带体素阴影的一次直接光，自发光开始照亮周围；
//   3 反弹三次的光（天空、灯、太阳打在墙和地上再弹回来，带上表面颜色）。太阳按三个钟点预算，运行时按时刻混合。
//   4 天空可见度再在显卡上细算一遍：0.1 m 体素、0.2 m 探针，近处 2 m 内逐格查遮挡，更远的接上第 1 步的结果
//     ——墙脚、台阶、货架底、屋檐缝里的接触阴影。灯光和反弹光按同一比例压暗。`?bake=coarse` 不做这一步，用来对比。
// 运行时材质按世界坐标采样 3D 纹理，强度是 uniform，可随时刻改变。`?bounce=0` 不算反弹，用来对比。

// `?streetlight=old` keeps the shorter stretch and leaves the shop windows dark on the street.
const wholeStreet = () => new URLSearchParams(location.search).get('streetlight') !== 'old';
/** Zone in station-local metres: the station street from the konbini to past the shrine, and the water garden. */
export const ZONE = Object.freeze({ min: [-18, -0.4, 3], max: [20, wholeStreet() ? 11.2 : 10.4, wholeStreet() ? 62 : 36] });
const VOXEL = 0.18, PROBE = 0.4, SKY_RAYS = 48, SKY_REACH = 9, LAMP_REACH = 7, SHOP_REACH = 11, CLUSTER = 0.7;
const SOLID = 255, LEAF = 1;
const FINE = 0.1, FINE_RAYS = 56, BOUNCES = 3;
// Bounce light: the ground under the zone is not voxelised, so it gets one assumed colour (linear).
const GROUND_ALBEDO = [0.3, 0.26, 0.22], BOUNCE = 1.6;
const fineEnabled = () => new URLSearchParams(location.search).get('bake') !== 'coarse';
const SUN_HOURS = [8, 12, 17.3];
const bounceEnabled = () => new URLSearchParams(location.search).get('bounce') !== '0';

export const labEnabled = () => new URLSearchParams(location.search).get('lab') === '1';

const blank = () => {
  const t = new THREE.Data3DTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
};

export const labUniforms = {
  uLbSkyTex: { value: blank() }, uLbLampTex: { value: blank() }, uLbDirTex: { value: blank() },
  uLbMin: { value: new THREE.Vector3() }, uLbInv: { value: new THREE.Vector3(1, 1, 1) },
  uLbSky: { value: 0 }, uLbLamp: { value: 0 }, uLbBounce: { value: 0 },
  uLbHalf: { value: 0.5 },
  // Metres a surface looks ahead of itself in the sky map, and how far its fine contact shadow dims lamps and bounced light.
  uLbAhead: { value: 0.3 }, uLbContact: { value: 0 }, uLbCurve: { value: 1.5 },
  // Colour and strength of the sun behind the bounced sunlight.
  uLbSun: { value: new THREE.Vector3() },
  // How dark a fully enclosed surface gets (share of the old indirect light that survives).
  uLbFloor: { value: 0.3 },
  // Scales the whole indirect term over the day (the shadow-tint fill is a compile-time constant).
  uLbAmb: { value: 1 },
  // Snow and wetness on the water garden (world x0,z0,x1,z1 / pond centre and radii / ground height).
  uLbWeather: { value: new THREE.Vector2() }, uLbLot: { value: new THREE.Vector4() },
  uLbPond: { value: new THREE.Vector4(0, 0, 1, 1) }, uLbGroundY: { value: 0 },
  // Scales the fill inside shop rooms (the lamp switch turns it down).
  uLbRoom: { value: 1 },
};

const PARS = /* glsl */`
float lbSat( float x ) { return clamp( x, 0.0, 1.0 ); }
uniform highp sampler3D uLbSkyTex, uLbLampTex, uLbDirTex;
uniform vec3 uLbMin, uLbInv, uLbSun;
uniform float uLbSky, uLbLamp, uLbBounce, uLbFloor, uLbAmb, uLbHalf, uLbRoom, uLbGroundY, uLbAhead, uLbContact, uLbCurve;
uniform vec2 uLbWeather;
uniform vec4 uLbLot, uLbPond;
// x: indirect light multiplier, yzw: lamp irradiance (to be multiplied by albedo).
vec4 wbLab( vec3 wp, vec3 n ) {
  vec3 uvw = ( wp + n * 0.3 - uLbMin ) * uLbInv;
  vec3 edge = min( uvw, 1.0 - uvw ) / ( uLbInv * 1.5 );
  float inside = lbSat( min( edge.x, edge.z ) ) * step( 0.0, uvw.y ) * step( uvw.y, 1.0 );
  if ( inside <= 0.0 ) return vec4( 1.0, 0.0, 0.0, 0.0 );
  vec4 s = texture( uLbSkyTex, ( wp + n * uLbAhead - uLbMin ) * uLbInv );
  float vis = s.a + 2.0 * dot( s.rgb - 0.5, n );
  // 1 = as open as a free-standing surface of this slope, which also sees sunlit ground below the horizon.
  float up = 0.5 + 0.5 * n.y;
  float open = uLbContact > 0.0 ? pow( lbSat( vis / mix( 0.42, 1.0, up ) ), uLbCurve ) : lbSat( vis / max( up, 0.4 ) );
  float ao = mix( 1.0, mix( uLbFloor, 1.0, open ), uLbSky * inside );
  // One texture, two slabs stacked along z: lamp light below, bounced sunlight above (no extra sampler).
  float z = clamp( uvw.z, uLbHalf, 1.0 - uLbHalf ) * 0.5;
  vec4 lampMap = texture( uLbLampTex, vec3( uvw.xy, z ) );
  vec3 lamp = lampMap.rgb;
  vec4 d = texture( uLbDirTex, uvw );
  vec3 dir = d.rgb * 2.0 - 1.0;
  lamp *= lbSat( 0.35 + 0.9 * dot( n, dir ) + 0.35 * ( 1.0 - length( dir ) ) );
  lamp *= uLbLamp * inside;
  // Soft shoulder on the brightest channel: surfaces right beside a vending machine keep their colour.
  lamp /= 1.0 + 0.9 * max( lamp.r, max( lamp.g, lamp.b ) );
  lamp += texture( uLbLampTex, vec3( uvw.xy, z + 0.5 ) ).rgb * uLbSun * uLbBounce * inside;
  // The lamp map's alpha holds the coarse openness: what the fine map lost against it is contact shadow.
  lamp *= mix( 1.0, lbSat( s.a / max( lampMap.a, 0.04 ) ), uLbContact );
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
  lb = mix( lb, vec4( uLbRoom, 0.0, 0.0, 0.0 ), stIn );
  reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * lb.x * uLbAmb + diffuseColor.rgb * lb.yzw;
  if ( ( uLbWeather.x > 0.0 || uLbWeather.y > 0.0 ) && lbW.x > uLbLot.x && lbW.x < uLbLot.z && lbW.z > uLbLot.y && lbW.z < uLbLot.w
      && ( lbW.y > uLbGroundY + 0.16 || length( ( lbW.xz - uLbPond.xy ) / uLbPond.zw ) > 1.05 ) ) {
    float up = ( vec4( normal, 0.0 ) * viewMatrix ).y;
    float drift = 0.5 + 0.5 * sin( lbW.x * 3.1 + sin( lbW.z * 2.3 ) * 2.0 ) * sin( lbW.z * 2.7 );
    float white = smoothstep( 0.35, 0.8, up ) * smoothstep( drift - 0.35, drift + 0.15, uLbWeather.x * 1.25 ) * min( 1.0, uLbWeather.x * 5.0 );
    vec3 tone = mix( vec3( 1.0 - 0.3 * uLbWeather.y ), vec3( 0.82, 0.87, 0.95 ) / max( diffuseColor.rgb, vec3( 0.06 ) ), white );
    reflectedLight.directDiffuse *= tone;
    reflectedLight.indirectDiffuse *= tone;
  }
}
#endif`;
}

/** Island ground / transition ShaderMaterials shade in their own code. They already use all 16 fragment texture
 *  units that WebGL2 guarantees (the Windows default backend has no more), so the lab maps are read per vertex. */
function patchGround(scene) {
  const re = /vec3 col = (alb|m\.c) \* \(uSunColor \* dif \* (sh|sunVis|sun)([^;+]*) \+ (amb[^;]*)\);/;
  const main = /void main\s*\(\s*\)\s*\{/;
  const seen = new Set();
  let patched = 0;
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      if (!m.isShaderMaterial || seen.has(m)) continue;
      seen.add(m);
      const hit = m.fragmentShader.match(re);
      if (!hit) continue;
      const src = m.fragmentShader, vertex = m.vertexShader;
      if (!src.includes('varying vec3 vWorld;') || !main.test(vertex)) continue;
      const [all, alb, sh, rest, amb] = hit;
      m.fragmentShader = src
        .replace(main, (start) => `uniform float uLbAmb;\nvarying vec4 vLb;\n${start}`)
        .replace(all, `vec3 col = ${alb} * (uSunColor * dif * ${sh}${rest} + (${amb}) * vLb.x * uLbAmb + vLb.yzw);`);
      // main is the last function of these vertex shaders, so its closing brace is the last one.
      const end = vertex.lastIndexOf('}');
      m.vertexShader = `${vertex.slice(0, end)}  vLb = wbLab( vWorld, vec3( 0.0, 1.0, 0.0 ) );\n${vertex.slice(end)}`
        .replace(main, (start) => `${PARS}\nvarying vec4 vLb;\n${start}`);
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
function voxelise(scene, lo, hi, detail) {
  const dim = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / VOXEL));
  const occ = new Uint8Array(dim[0] * dim[1] * dim[2]);
  const albedo = new Uint8Array(occ.length * 3);
  // Fine grid for the graphics card: r = solid / leaf, g = brightness of the surface.
  const small = detail ? [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / FINE)) : null;
  const fine = detail ? new Uint8Array(small[0] * small[1] * small[2] * 2) : null;
  const pitch = detail ? FINE * 0.75 : VOXEL * 0.6;
  const clusters = new Map(), cache = new Map();
  const box = new THREE.Box3(new THREE.Vector3(...lo), new THREE.Vector3(...hi));
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), bounds = new THREE.Box3();
  const world = new THREE.Matrix4(), inst = new THREE.Matrix4();
  let triangles = 0;

  const put = (x, y, z, v, tint, shade) => {
    if (fine) {
      const i = Math.floor((x - lo[0]) / FINE), j = Math.floor((y - lo[1]) / FINE), k = Math.floor((z - lo[2]) / FINE);
      if (i >= 0 && j >= 0 && k >= 0 && i < small[0] && j < small[1] && k < small[2]) {
        const at = (i + small[0] * (j + small[1] * k)) * 2;
        if (v >= fine[at]) { fine[at] = v; fine[at + 1] = shade; }
      }
    }
    const i = Math.floor((x - lo[0]) / VOXEL), j = Math.floor((y - lo[1]) / VOXEL), k = Math.floor((z - lo[2]) / VOXEL);
    if (i < 0 || j < 0 || k < 0 || i >= dim[0] || j >= dim[1] || k >= dim[2]) return;
    const at = i + dim[0] * (j + dim[1] * k);
    if (v >= occ[at]) { occ[at] = v; albedo[at * 3] = tint[0]; albedo[at * 3 + 1] = tint[1]; albedo[at * 3 + 2] = tint[2]; }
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
        const mean = averageColour(m.map, cache), base = m.color ?? { r: 1, g: 1, b: 1 };
        const tint = [base.r * mean[0], base.g * mean[1], base.b * mean[2]].map((v) => Math.min(255, Math.round(v * 255)));
        const shade = Math.round(0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]);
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
          const steps = Math.min(256, Math.max(1, Math.ceil(longest / pitch)));
          // Small leaf cards must not add up to a solid crown.
          const value = cut ? LEAF : SOLID;
          if (blocks) {
            for (let u = 0; u <= steps; u++) for (let v = 0; u + v <= steps; v++) {
              put(a.x + (e1.x * u + e2.x * v) / steps, a.y + (e1.y * u + e2.y * v) / steps, a.z + (e1.z * u + e2.z * v) / steps, value, tint, shade);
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
  return { dim, occ, albedo, emitters, triangles, fine, small };
}

const FINE_SHADER = /* glsl */`
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D tSolid, tSky;
uniform vec3 uLo, uSpan, uGrid;
uniform float uSlice, uGround;
vec2 solid(vec3 p){ return p.y < uGround ? vec2(1.0, ${(0.2126 * GROUND_ALBEDO[0] + 0.7152 * GROUND_ALBEDO[1] + 0.0722 * GROUND_ALBEDO[2]).toFixed(3)}) : texelFetch(tSolid, ivec3(clamp((p - uLo) / ${FINE.toFixed(2)}, vec3(0.0), uGrid - 1.0)), 0).rg; }
vec4 sky(vec3 p){ return texture(tSky, (p - uLo) / uSpan); }
void main(){
  vec3 p = uLo + vec3(vUv, uSlice) * uSpan;
  // A probe inside a wall steps out of it.
  if (solid(p).r > 0.5) {
    vec3 q = p; float found = 0.0;
    for (int k = 0; k < 6; k++) {
      vec3 o = vec3(0.0); o[k / 2] = (k % 2 == 0 ? 0.16 : -0.16);
      if (found < 0.5 && solid(p + o).r < 0.5) { q = p + o; found = 1.0; }
    }
    if (found < 0.5) { gl_FragColor = sky(p); return; }
    p = q;
  }
  vec4 sum = vec4(0.0);
  for (int n = 0; n < ${FINE_RAYS}; n++) {
    float y = 1.0 - (2.0 * float(n) + 1.0) / ${FINE_RAYS}.0, r = sqrt(1.0 - y * y), phi = float(n) * 2.39996323;
    vec3 d = vec3(r * cos(phi), y, r * sin(phi)), q = p;
    float through = 1.0, light = 0.0, t = 0.11, step_ = 0.09;
    for (int k = 0; k < 16; k++) {
      q = p + d * t;
      vec2 s = solid(q);
      if (s.r > 0.5) {
        light = through * s.g * ${BOUNCE.toFixed(1)} * sky(q - d * 0.2).a;
        through = 0.0;
        break;
      }
      if (s.r > 0.0) through *= pow(0.9, step_ / ${(VOXEL * 0.9).toFixed(3)});
      step_ = max(0.09, t * 0.13);
      t += step_;
    }
    // Past the near field the coarse probes know the rest of the way.
    if (through > 0.0) { vec4 c = sky(q); light += through * clamp(c.a + 3.0 * dot(c.rgb - 0.5, d), 0.0, 1.0); }
    sum += vec4(d, 1.0) * light;
  }
  sum /= ${FINE_RAYS}.0;
  gl_FragColor = vec4(sum.rgb + 0.5, sum.a);
}`;

/** Sky visibility again at twice the probe density, with near occluders looked up in the fine grid. */
function refineSky(renderer, sky, fine, small, size, lo, ground) {
  const grid = new THREE.Data3DTexture(fine, ...small);
  grid.format = THREE.RGFormat; grid.unpackAlignment = 1; grid.needsUpdate = true;
  const [w, h, d] = size.map((n) => n * 2);
  const target = new THREE.WebGL3DRenderTarget(w, h, d, { depthBuffer: false });
  target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  const uniforms = {
    tSolid: { value: grid }, tSky: { value: sky }, uSlice: { value: 0 }, uGround: { value: ground },
    uLo: { value: new THREE.Vector3(...lo) }, uSpan: { value: new THREE.Vector3(...size).multiplyScalar(PROBE) }, uGrid: { value: new THREE.Vector3(...small) },
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, fragmentShader: FINE_SHADER, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  }));
  quad.frustumCulled = false;
  const stage = new THREE.Scene().add(quad), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const before = renderer.getRenderTarget();
  for (let k = 0; k < d; k++) {
    uniforms.uSlice.value = (k + 0.5) / d;
    renderer.setRenderTarget(target, k);
    renderer.render(stage, eye);
  }
  renderer.setRenderTarget(before);
  grid.dispose(); quad.geometry.dispose(); quad.material.dispose(); sky.dispose();
  return target.texture;
}

/** Where the bounced sunlight falls at this hour (rewrites a texture). Replaced by the bake. */
export let setSunBounce = () => {};

/** Its colour and strength: only a uniform, so weather can change it every frame.
 *  Directional light over pi, times a rough cosine on the lit surface. */
export function tintSunBounce(colour, intensity) {
  const k = intensity * 0.6 / Math.PI;
  labUniforms.uLbSun.value.set(colour.r * k, colour.g * k, colour.b * k);
}

/** The light of a shop's rooms leaves through its front: patches just outside the glass that shine one way, onto the street.
 *  Station-local { center (on the floor), normal, width, color } per front. */
function shopLight(fronts, origin, lo, hi) {
  const out = [];
  for (const { center, normal, width, color } of fronts) {
    const n = Math.max(1, Math.round(width / 0.8)), wide = width / n, tall = 0.95;
    for (let i = 0; i < n; i++) for (const up of [0.85, 1.8]) {
      const along = (i + 0.5) * wide - width / 2;
      const p = [center[0] - normal[2] * along + normal[0] * 0.1 + origin.x, center[1] + up + origin.y, center[2] + normal[0] * along + normal[2] * 0.1 + origin.z];
      if (p.some((v, k) => v < lo[k] || v > hi[k])) continue;
      out.push({ p, n: normal, e: color.map((v) => v * wide * tall), oneWay: true });
    }
  }
  return out;
}

export function bakeLightLab(scene, stationRoot, renderer, fronts = []) {
  const started = performance.now();
  const lo = ZONE.min.map((v, i) => v + stationRoot.position.getComponent(i));
  const hi = ZONE.max.map((v, i) => v + stationRoot.position.getComponent(i));
  const { dim, occ, albedo, emitters, triangles, fine, small } = voxelise(scene, lo, hi, fineEnabled());
  if (wholeStreet()) emitters.push(...shopLight(fronts, stationRoot.position, lo, hi));
  const [nx, ny, nz] = dim;
  const ground = stationRoot.position.y - 0.25;
  const voxel = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / VOXEL), j = Math.floor((y - lo[1]) / VOXEL), k = Math.floor((z - lo[2]) / VOXEL);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  const cell = (x, y, z) => {
    const at = voxel(x, y, z);
    return at < 0 ? -1 : occ[at];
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

  const probeAt = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / PROBE), j = Math.floor((y - lo[1]) / PROBE), k = Math.floor((z - lo[2]) / PROBE);
    return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : i + size[0] * (j + size[1] * k);
  };
  /** As march(), but also notes what a blocked ray ran into: the probe just in front of the surface and its colour. */
  const gather = (px, py, pz, dx, dy, dz, slot) => {
    let through = 1;
    for (let t = VOXEL * 1.4; t < SKY_REACH; t += VOXEL * 0.9) {
      const x = px + dx * t, y = py + dy * t, z = pz + dz * t, back = t - VOXEL * 1.6;
      const low = y < ground;
      const at = low ? -1 : voxel(x, y, z);
      if (!low && at < 0) break;
      const v = low ? SOLID : occ[at];
      if (v === SOLID) {
        hitProbe[slot] = probeAt(px + dx * back, py + dy * back, pz + dz * back);
        for (let c = 0; c < 3; c++) hitColour[slot * 3 + c] = low ? Math.round(GROUND_ALBEDO[c] * 255) : albedo[at * 3 + c];
        return 0;
      }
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
  const bounce = bounceEnabled();
  const hitProbe = new Int32Array(count * SKY_RAYS).fill(-1), hitColour = new Uint8Array(count * SKY_RAYS * 3);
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
    for (let n = 0; n < SKY_RAYS; n++) {
      const [dx, dy, dz] = rays[n];
      const v = gather(px, py, pz, dx, dy, dz, at * SKY_RAYS + n);
      v0 += v; vx += v * dx; vy += v * dy; vz += v * dz;
    }
    sky.set([vx / SKY_RAYS, vy / SKY_RAYS, vz / SKY_RAYS, v0 / SKY_RAYS], at * 4);
    let r = 0, g = 0, b = 0, ax = 0, ay = 0, az = 0, sum = 0;
    const bx = Math.floor(px / LAMP_REACH), bz = Math.floor(pz / LAMP_REACH);
    for (let u = -2; u <= 2; u++) for (let w = -2; w <= 2; w++) {
      for (const s of bins.get(`${bx + u},${bz + w}`) || []) {
        const dx = s.p[0] - px, dy = s.p[1] - py, dz = s.p[2] - pz, d2 = dx * dx + dy * dy + dz * dz;
        const reach = s.oneWay ? SHOP_REACH : LAMP_REACH;
        if (d2 > reach * reach) continue;
        const d = Math.sqrt(d2) || 1e-3;
        // Thin boxes and cards emit from both faces; favour the face turned toward the probe.
        const turned = (s.n[0] * dx + s.n[1] * dy + s.n[2] * dz) / d;
        const facing = s.oneWay ? Math.max(0, -turned) : 0.25 + 0.75 * Math.abs(turned);
        const fall = facing * (1 - (d2 / (reach * reach)) ** 2) / (Math.PI * (d2 + 0.35));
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

  // Bounced light: what each blocked ray hit is lit by what the probe in front of that surface receives.
  const sunBounce = SUN_HOURS.map(() => new Float32Array(count * 3));
  if (bounce) {
    const sunlit = SUN_HOURS.map((hour) => {
      // Same arc as the clock (light-clock.js).
      const elev = Math.max(6, 62 * Math.sin(Math.PI * (hour - 6) / 12)) * Math.PI / 180;
      const az = (90 - (hour - 6) * 15) * Math.PI / 180;
      const dx = Math.sin(az) * Math.cos(elev), dy = Math.sin(elev), dz = Math.cos(az) * Math.cos(elev);
      const out = new Float32Array(count);
      for (let k = 0, at = 0; k < size[2]; k++) for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++, at++) {
        if (valid[at]) out[at] = march(lo[0] + (i + 0.5) * PROBE, lo[1] + (j + 0.5) * PROBE, lo[2] + (k + 0.5) * PROBE, dx, dy, dz, 30);
      }
      return out;
    });
    // What reaches each probe on the current pass: brightness of the sky light, lamp colour, sun per hour.
    let from = { sky: Float32Array.from({ length: count }, (_, q) => sky[q * 4 + 3]), lamp: lamp.slice(), sun: sunlit };
    const share = BOUNCE / SKY_RAYS;
    for (let pass = 0; pass < BOUNCES; pass++) {
      const next = { sky: new Float32Array(count), lamp: new Float32Array(count * 3), sun: SUN_HOURS.map(() => new Float32Array(count * 3)) };
      const wide = pass > 0; // direct sun is one number per probe, bounced sun has a colour
      for (let at = 0; at < count; at++) {
        if (!valid[at]) continue;
        for (let n = 0; n < SKY_RAYS; n++) {
          const slot = at * SKY_RAYS + n, q = hitProbe[slot];
          if (q < 0 || !valid[q]) continue;
          const r = share * hitColour[slot * 3] / 255, g = share * hitColour[slot * 3 + 1] / 255, b = share * hitColour[slot * 3 + 2] / 255;
          next.lamp[at * 3] += r * from.lamp[q * 3];
          next.lamp[at * 3 + 1] += g * from.lamp[q * 3 + 1];
          next.lamp[at * 3 + 2] += b * from.lamp[q * 3 + 2];
          const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) * from.sky[q];
          const [dx, dy, dz] = rays[n];
          sky[at * 4] += light * dx; sky[at * 4 + 1] += light * dy; sky[at * 4 + 2] += light * dz; sky[at * 4 + 3] += light;
          next.sky[at] += light;
          for (let h = 0; h < SUN_HOURS.length; h++) {
            const s = from.sun[h], o = next.sun[h];
            o[at * 3] += r * s[wide ? q * 3 : q]; o[at * 3 + 1] += g * s[wide ? q * 3 + 1 : q]; o[at * 3 + 2] += b * s[wide ? q * 3 + 2 : q];
          }
        }
      }
      for (let i = 0; i < count * 3; i++) {
        lamp[i] += next.lamp[i];
        for (let h = 0; h < SUN_HOURS.length; h++) sunBounce[h][i] += next.sun[h][i];
      }
      from = next;
    }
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
      for (const [data, stride] of [[sky, 4], [lamp, 3], [dir, 3], ...sunBounce.map((d) => [d, 3])]) for (let s = 0; s < stride; s++) {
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
    for (const data of sunBounce) soften(data, 3);
  }

  const texture = (data, type, depth = size[2]) => {
    const t = new THREE.Data3DTexture(data, size[0], size[1], depth);
    t.format = THREE.RGBAFormat; t.type = type;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const skyData = new Uint8Array(count * 4), dirData = new Uint8Array(count * 4), lampData = new Uint16Array(count * 8);
  for (let q = 0; q < count; q++) {
    for (let s = 0; s < 3; s++) {
      skyData[q * 4 + s] = byte(sky[q * 4 + s] + 0.5);
      dirData[q * 4 + s] = byte(dir[q * 3 + s] * 0.5 + 0.5);
      lampData[q * 4 + s] = THREE.DataUtils.toHalfFloat(Math.min(lamp[q * 3 + s], 8));
    }
    skyData[q * 4 + 3] = valid[q] ? byte(sky[q * 4 + 3]) : 128;
    dirData[q * 4 + 3] = 255;
    lampData[q * 4 + 3] = lampData[(count + q) * 4 + 3] = THREE.DataUtils.toHalfFloat(skyData[q * 4 + 3] / 255);
  }
  labUniforms.uLbSkyTex.value = texture(skyData, THREE.UnsignedByteType);
  if (fine) {
    labUniforms.uLbSkyTex.value = refineSky(renderer, labUniforms.uLbSkyTex.value, fine, small, size, lo, ground);
    labUniforms.uLbAhead.value = 0.2;
    labUniforms.uLbContact.value = 0.8;
    labUniforms.uLbFloor.value = 0.12;
  }
  labUniforms.uLbDirTex.value = texture(dirData, THREE.UnsignedByteType);
  const lampTexture = texture(lampData, THREE.HalfFloatType, size[2] * 2);
  labUniforms.uLbLampTex.value = lampTexture;
  labUniforms.uLbHalf.value = 0.5 / size[2];
  labUniforms.uLbMin.value.set(...lo);
  labUniforms.uLbInv.value.set(...size.map((n, i) => 1 / (n * PROBE)));
  const ground_ = patchGround(scene);
  setSunBounce = (hour) => {
    // Blend the two nearest baked sun angles; at night there is no sun to bounce.
    const [a, b, c] = SUN_HOURS;
    const weights = hour < b ? [Math.max(0, Math.min(1, (b - hour) / (b - a))), 0, 0] : [0, 0, Math.max(0, Math.min(1, (hour - b) / (c - b)))];
    weights[1] = 1 - weights[0] - weights[2];
    const day = Math.max(0, Math.min(1, hour - 6, 18.5 - hour));
    for (let q = 0; q < count; q++) for (let s = 0; s < 3; s++) {
      let v = 0;
      for (let h = 0; h < 3; h++) if (weights[h]) v += weights[h] * sunBounce[h][q * 3 + s];
      lampData[(count + q) * 4 + s] = THREE.DataUtils.toHalfFloat(Math.min(v * day, 8));
    }
    lampTexture.needsUpdate = true;
  };
  return { ms: Math.round(performance.now() - started), triangles, voxels: occ.length, probes: count, emitters: emitters.length, groundMaterials: ground_, bytes: count * (fine ? 52 : 24), bounce, fine: Boolean(fine) };
}

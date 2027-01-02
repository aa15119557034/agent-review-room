import * as THREE from 'three';
import { GLTFExporter } from '/__x/vendor/GLTFExporter.js';
import { visibility, setCam, describe } from '/__x/vis.js';

const W = worldBase, R = W.renderer, S = W.scene;
const VIEWS = ['lab-wagashi', 'lab-wagashi-near', 'lab-shops'];
const save = async (name, body) => { const r = await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body }); if (!r.ok) throw new Error('save ' + name); };

const png_save = async (name, c) => save(name, await new Promise((r) => c.toBlob(r, 'image/png')));

export async function run() {
  W.lab.setHour(14); W.lab.settle();
  const O = W.station.toWorld(new THREE.Vector3(5.6, 0, 17.4));
  const visible = visibility(VIEWS);
  S.updateMatrixWorld(true);
  const frusta = VIEWS.map((v) => { setCam(v); return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(W.camera.projectionMatrix, W.camera.matrixWorldInverse)); });
  setCam('lab-shops');
  const shopsVP = new THREE.Matrix4().multiplyMatrices(W.camera.projectionMatrix, W.camera.matrixWorldInverse).clone();
  const camPos = W.camera.position.clone(), camQ = W.camera.quaternion.clone(), camFov = W.camera.fov;

  const excluded = new Map();
  const drop = (why, o) => { const e = excluded.get(why) || { meshes: 0, examples: new Set() }; e.meshes++; if (e.examples.size < 8) e.examples.add(describe(o)); excluded.set(why, e); };
  const skip = new Map([[W.island.sky.mesh, 'sky dome'], [W.island.water.mesh, 'sea water'], [W.island.river.mesh, 'river water'], [W.island.river.fallMesh, 'waterfall']]);

  // ---------------------------------------------------------------- materials
  const mats = new Map(), report = new Map(), uni = (m) => R.properties.get(m).uniforms || m.uniforms || {};
  const summary = (m) => Object.fromEntries(Object.entries(m.uniforms || {}).filter(([k]) => !/^(uLb|uSkyP|uCloudP|uTb|uTf|fog)/.test(k)).map(([k, u]) => {
    const v = u?.value; return [k, v?.isTexture ? 'tex' : v?.isColor ? '#' + v.getHexString() : typeof v === 'number' ? +v.toFixed(4) : v?.isVector2 || v?.isVector3 || v?.isVector4 ? v.toArray().map((n) => +n.toFixed(3)) : undefined]; }).filter(([, v]) => v !== undefined));
  let serial = 0;
  const names = new Set();
  const uniqueName = (n) => { let name = n, i = 2; while (names.has(name)) name = `${n}#${i++}`; names.add(name); return name; };
  const png_ = (t) => { if (t && t.userData?.mimeType !== 'image/png') { t.userData = { ...t.userData, mimeType: 'image/png' }; } return true; };
  const usable = (t) => t && t.isTexture && !t.isCubeTexture && !t.isData3DTexture && !t.isRenderTargetTexture && t.image && (t.image.width > 1) && (!t.isDataTexture || t.format === THREE.RGBAFormat) && png_(t);
  const texCopy = (t, identity) => { if (!usable(t)) return null; if (!identity) return t; const c = t.clone(); c.offset.set(0, 0); c.repeat.set(1, 1); c.rotation = 0; c.center.set(0, 0); return c; };

  function scanKind(mesh, m) {
    const key = m.customProgramCacheKey();
    const name = `${mesh.name} ${m.name}`;
    const out = {};
    if (/\|scan/.test(key)) out.scan = /apartment-pbr-plaster/.test(name) ? { kind: 'plaster', metresPerTile: 2.4, tone: 0.3, relief: 0.8 }
      : /laundry-masonry/.test(name) ? { kind: 'stone', metresPerTile: 1.2, tone: 0.6, relief: 1 } : { kind: 'stone', metresPerTile: 1.6, tone: 0.55, relief: 0.7 };
    if (/surface-paint/.test(key)) out.surfacePaint = /street-asphalt/.test(name) ? { tone: 0, mottle: 0.55, joint: 0 } : /street-(sidewalk|curbs|lgutter)|pavers/.test(name) ? { tone: 0.8, mottle: 0.7, joint: 0, blockM: [0.6, 0.6] }
      : /apartment-pbr-plaster/.test(name) ? { tone: 0.5, mottle: 0.8, joint: 0.45, blockM: [0.9, 0.42] } : { tone: 0, mottle: 0.7, joint: 0 };
    const t = key.match(/\|mat-(\w+)/); if (t) out.tableEntry = t[1];
    return Object.keys(out).length ? out : null;
  }
  const TABLE = { asphalt: [0.9, 0], concrete: [0.85, 0], stone: [0.78, 0], plaster: [0.9, 0], tile: [0.3, 0], metal: [0.38, 0.6], wood: [0.72, 0], paint: [0.45, 0] };

  function convert(mesh, m, variant) {
    const detail = !m.isShaderMaterial ? scanKind(mesh, m) : null;
    const key = `${m.uuid}|${variant.identity ? 'atlas' : ''}|${variant.bake?.key || ''}|${JSON.stringify(detail)}|${variant.roof || ''}`;
    if (mats.has(key)) return mats.get(key);
    const out = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    out.name = uniqueName(m.name || mesh.name || mesh.parent?.name || `material-${++serial}`);
    out.side = m.side; out.transparent = m.transparent; out.opacity = m.opacity; out.alphaTest = m.alphaTest; out.depthWrite = m.depthWrite;
    out.vertexColors = !!m.vertexColors || !!variant.color;
    const ud = { sourceType: m.type };
    if (variant.bake) {
      out.map = variant.bake.texture; out.color.set(0xffffff); out.vertexColors = false; out.side = THREE.DoubleSide;
      if (variant.bake.alpha) out.alphaTest = 0.5;
      if (variant.bake.unlit) ud.unlit = true;
      out.transparent = !!variant.bake.blend; out.opacity = 1;
      ud.baked = variant.bake.how; if (m.uniforms) ud.uniforms = summary(m);
    } else if (m.isShaderMaterial) {
      const u = m.uniforms;
      ud.uniforms = summary(m);
      if (u.uTint && u.uOpacity) {
        out.color.copy(u.uTint.value); out.roughness = 0.05; out.opacity = Math.min(1, u.uOpacity.value + (u.uFrost?.value ? 0.45 : 0)); out.transparent = true; out.vertexColors = false;
        ud.glass = { frost: u.uFrost?.value, streaks: u.uStreaks?.value };
      } else {
        const map = u.map?.value || u.uMap?.value || u.tMap?.value;
        if (usable(map)) out.map = map;
        if (u.uColor?.value?.isColor) out.color.copy(u.uColor.value);
        ud.approximated = 'shader material: colour from vertex colours / uniforms only';
      }
    } else {
      out.color.copy(m.color);
      out.map = texCopy(m.map, variant.identity);
      if (m.map && !out.map) ud.missingMap = m.map.name || 'non-exportable map';
      if (usable(m.normalMap)) { out.normalMap = texCopy(m.normalMap, variant.identity); if (m.normalScale) out.normalScale.copy(m.normalScale); }
      if (m.isMeshStandardMaterial) {
        out.roughness = m.roughness; out.metalness = m.metalness;
        if (usable(m.roughnessMap)) out.roughnessMap = m.roughnessMap;
        if (usable(m.metalnessMap)) out.metalnessMap = m.metalnessMap;
      }
      if (m.emissive) { out.emissive.copy(m.emissive); out.emissiveIntensity = m.emissiveIntensity; if (usable(m.emissiveMap)) out.emissiveMap = texCopy(m.emissiveMap, variant.identity); }
      if (m.isMeshBasicMaterial) ud.unlit = true;
      const self = uni(m).uSelf?.value;
      if (self) { out.emissive.setRGB(self, 0.9 * self, 0.76 * self); out.emissiveIntensity = 1; out.emissiveMap = out.map; }
      if (detail) {
        ud.detail = detail;
        const t = TABLE[detail.tableEntry]; if (t && !m.isMeshStandardMaterial) [out.roughness, out.metalness] = t;
        if (detail.tableEntry === 'asphalt') { out.color.multiplyScalar(1.15); }
        if (detail.scan || detail.surfacePaint) ud.detail.uv2 = 'TEXCOORD_1 = metres, planar by face normal, absolute three.js world coords';
      }
      if (/street-asphalt/.test(mesh.name)) {
        const u = uni(m), mask = u.uWetMask?.value;
        ud.wetRoad = { maskFile: 'textures/wet-road-mask.png', stationLocalBounds_x0_z0_w_d: u.uWetBounds?.value.toArray(), channels: 'R = damp (darken x(0.54,0.57,0.61)), G = puddle' };
        if (mask) out.userData.wet = mask;
      }
    }
    const wet = out.userData.wet; out.userData = ud;
    const entry = { out, src: m, wet, uv1: !!(detail && (detail.scan || detail.surfacePaint)), tris: { near: 0, far: 0 }, meshes: new Set(), flags: { castShadow: mesh.castShadow } };
    mats.set(key, entry);
    return entry;
  }

  // ---------------------------------------------------------------- baking shader-only surfaces
  const rtBake = (w, h) => new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
  function toCanvas(rt, w, h) {
    const buf = new Uint8Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, buf);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return { texture: t, data: img.data };
  }
  /** Draw only these meshes into a transparent target. */
  function isolated(meshes, camera, w, h, albedo) {
    const rt = rtBake(w, h);
    const col = new THREE.Color(); R.getClearColor(col); const alpha = R.getClearAlpha(), prev = R.getRenderTarget();
    const restore = [], seen = new Set();
    for (const o of meshes) for (const m of [].concat(o.material)) {
      if (seen.has(m) || !m.uniforms) continue; seen.add(m);
      const set = (k, v) => { const u = m.uniforms[k]; if (!u) return; const old = u.value; if (old?.isColor || old?.isVector3 || old?.isVector4) { const keep = old.clone(); if (old.isColor) old.setRGB(v, v, v); else if (old.isVector4) old.set(v, v, v, v); else old.set(v, v, v); restore.push(() => old.copy(keep)); } else if (typeof old === 'number') { u.value = v; restore.push(() => (u.value = old)); } };
      if (albedo) { set('uSunColor', 0); set('uAmbSky', 1); set('uAmbGround', 1); set('uLbSky', 0); set('uLbLamp', 0); set('uLbBounce', 0); set('uLbAmb', 1); }
      if (albedo) { set('fogDensity', 0); set('uFog', 0); }
      if (albedo) { const fog = m.fog; m.fog = false; restore.push(() => { m.fog = fog; }); }
    }
    // render inside the real scene (same lights and programs), everything else hidden
    const keep = new Set(meshes), hidden = [];
    S.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !keep.has(o)) hidden.push(o); });
    hidden.forEach((o) => (o.visible = false));
    const before = S.onBeforeRender, bg = S.background, auto = R.shadowMap.autoUpdate, need = R.shadowMap.needsUpdate, culled = meshes.map((o) => o.frustumCulled);
    S.onBeforeRender = () => {}; S.background = null; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; meshes.forEach((o) => (o.frustumCulled = false));
    let result;
    try {
      R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(S, camera);
      result = toCanvas(rt, w, h);
    } finally {
      hidden.forEach((o) => (o.visible = true)); meshes.forEach((o, i) => (o.frustumCulled = culled[i]));
      S.onBeforeRender = before; S.background = bg; R.shadowMap.autoUpdate = auto; R.shadowMap.needsUpdate = need;
    restore.reverse().forEach((f) => f());
    R.setRenderTarget(prev); R.setClearColor(col, alpha); rt.dispose();
    }
    return result;
  }
  const meshesAll = []; S.traverseVisible((o) => { if (o.isMesh) meshesAll.push(o); });
  const groundShader = meshesAll.filter((o) => o.material.isShaderMaterial && !o.geometry.attributes.aNode && /ground-transition|island-blend/.test(o.material.name));
  const distant = meshesAll.filter((o) => o.material.name === 'env-distant' && o.name !== 'env-ring');
  const rings = meshesAll.filter((o) => o.name === 'env-ring');
  const terrain = meshesAll.filter((o) => o.material.isShaderMaterial && o.geometry.attributes.aNode);
  // ground: top-down albedo over 80 m around the shop
  const HALF = 40, top = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 400);
  top.position.set(O.x, O.y + 200, O.z); top.up.set(0, 0, -1); top.lookAt(O.x, O.y, O.z); top.updateMatrixWorld(); top.layers.enableAll();
  const groundBake = isolated(groundShader, top, 2048, 2048, true);
  const groundVP = new THREE.Matrix4().multiplyMatrices(top.projectionMatrix, top.matrixWorldInverse);
  // distant: what lab-shops sees of them, projected back on
  const cam = W.camera.clone(); setCam('lab-shops'); cam.copy(W.camera); cam.updateMatrixWorld();
  const distantBake = isolated(distant, cam, 3200, 1800, false);

  const painted = meshesAll.filter((o) => o.material.isShaderMaterial && o.material.uniforms.uRoad && o.material.uniforms.uB1);
  for (const o of painted) {
    const m = o.material, c = m.clone(); c.uniforms = m.uniforms; c.side = THREE.DoubleSide;
    const end = c.vertexShader.lastIndexOf('}');
    c.vertexShader = c.vertexShader.slice(0, end) + ' gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }';
    o.material = c;
    const baked = isolated([o], W.camera, 1024, 1024, false);
    o.material = m;
    o.userData.__uvBake = { texture: baked.texture, how: 'painted shader backdrop rendered in UV space', key: 'painted' + o.id, unlit: true };
  }

  // ---------------------------------------------------------------- geometry
  const buckets = new Map(), instanced = [];
  const getBucket = (zone, entry, hasColor) => {
    const k = `${zone}|${entry.out.uuid}|${hasColor}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = { zone, entry, hasColor, pos: [], nor: [], uv: [], col: [], uv1: [], idx: [], n: 0 }));
    return b;
  };
  const box = new THREE.Box3(), ibox = new THREE.Box3(), pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), tb = new THREE.Box3();
  const inView = (b) => frusta.some((f) => f.intersectsBox(b));
  const flatDist = (b) => Math.hypot(Math.max(b.min.x - O.x, 0, O.x - b.max.x), Math.max(b.min.z - O.z, 0, O.z - b.max.z));
  const excludedWhy = (o, m) => {
    if (skip.has(o)) return skip.get(o);
    if (!m.visible || m.colorWrite === false) return 'invisible / shadow-only helper';
    if (m.blending === THREE.AdditiveBlending) return 'additive glow card / halo / light cone';
    if (/water/i.test(o.name) || /water/i.test(m.name)) return 'water simulation';
    if (/^weather-|lab-snow/.test(o.name) || /^weather-|lab-snow/.test(o.parent?.name || '')) return 'weather';
    if (/beam|glow|spill|halo/i.test(o.name + ' ' + m.name) && m.transparent) return 'light effect card';
    return null;
  };

  function emit(o, m, matrix, inst, zoneFilter) {
    const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color, idx = g.index;
    const special = o.userData.__bake;
    const aUV = inst != null && g.attributes.aUV?.isInstancedBufferAttribute ? g.attributes.aUV : null;
    const aCell = inst != null && g.attributes.aCell ? g.attributes.aCell : null;
    const uCell = aCell ? uni(m).uCell?.value : null;
    let tint = null;
    if (inst != null && o.instanceColor) { tint = new THREE.Color(); o.getColorAt(inst, tint); const a = g.attributes.aTint ? g.attributes.aTint.getX(inst) : 1; tint.lerp(new THREE.Color(1, 1, 1), 1 - a); }
    const aCol = g.attributes.aCol, aAo = g.attributes.aAo;
    const bake = special === 'ground' ? { texture: groundBake.texture, how: 'albedo rendered top-down from the island ground shader', vp: groundVP, key: 'ground', alpha: false }
      : special === 'distant' ? { texture: distantBake.texture, how: 'projected from the lab-shops camera at hour 14', vp: shopsVP, key: 'distant', unlit: true } : o.userData.__uvBake || null;
    const hasColor = !bake && !m.uniforms?.uTint && (!!(m.vertexColors && C) || !!tint || !!aCol || (m.isShaderMaterial && !!C));
    const entry = convert(o, m, { identity: !!(aUV || aCell), bake, color: hasColor });
    entry.meshes.add(describe(o));
    const map = entry.out.map, uvT = !bake && m.map ? m.map : null;
    if (uvT && uvT.matrixAutoUpdate) uvT.updateMatrix();
    const nm = new THREE.Matrix3().getNormalMatrix(matrix), flip = matrix.determinant() < 0;
    const count = idx ? idx.count : P.count, start = g.drawRange.start, end = Math.min(count, start + g.drawRange.count);
    const remap = { near: new Map(), far: new Map() };
    const seen = visible.has(o);
    const v2 = new THREE.Vector2(), n3 = new THREE.Vector3(), p4 = new THREE.Vector4(), w3 = new THREE.Vector3(), fn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    let emitted = 0;
    for (let t = start; t + 2 < end; t += 3) {
      const ids = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
      pA.fromBufferAttribute(P, ids[0]).applyMatrix4(matrix); pB.fromBufferAttribute(P, ids[1]).applyMatrix4(matrix); pC.fromBufferAttribute(P, ids[2]).applyMatrix4(matrix);
      tb.makeEmpty().expandByPoint(pA).expandByPoint(pB).expandByPoint(pC);
      const d = Math.hypot((pA.x + pB.x + pC.x) / 3 - O.x, (pA.z + pB.z + pC.z) / 3 - O.z);
      const zone = d < 35 || flatDist(tb) < 25 ? 'near' : 'far';
      if (zone === 'near') { if (flatDist(tb) > 25 && !inView(tb)) continue; }
      else if (!seen || !inView(tb)) continue;
      const b = getBucket(zone, entry, hasColor), rm = remap[zone];
      const planeUv1 = entry.uv1;
      if (planeUv1) fn.crossVectors(e1.subVectors(pB, pA), e2.subVectors(pC, pA)).normalize();
      const tri = [];
      for (let k = 0; k < 3; k++) {
        const i = ids[k], w = [pA, pB, pC][k];
        let out = planeUv1 ? undefined : rm.get(i);
        if (out === undefined) {
          out = b.n++;
          b.pos.push(w.x - O.x, w.y - O.y, w.z - O.z);
          if (N) n3.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n3.crossVectors(e1.subVectors(pB, pA), e2.subVectors(pC, pA)).normalize();
          b.nor.push(n3.x, n3.y, n3.z);
          if (bake && bake.vp) { p4.set(w.x, w.y, w.z, 1).applyMatrix4(bake.vp); b.uv.push(THREE.MathUtils.clamp(p4.x / p4.w * 0.5 + 0.5, 0, 1), THREE.MathUtils.clamp(p4.y / p4.w * 0.5 + 0.5, 0, 1)); }
          else {
            if (U) v2.fromBufferAttribute(U, i); else v2.set(0, 0);
            if ((aUV || aCell) && uvT) v2.applyMatrix3(uvT.matrix);
            if (aUV) v2.set(v2.x * aUV.getZ(inst) + aUV.getX(inst), v2.y * aUV.getW(inst) + aUV.getY(inst));
            if (aCell && uCell) v2.set(v2.x * uCell.x + aCell.getX(inst), v2.y * uCell.y + aCell.getY(inst));
            b.uv.push(v2.x, v2.y);
          }
          if (hasColor) {
            const c = [1, 1, 1];
            if (aCol) { const ao = aAo ? aAo.getX(i) : 1; c[0] = aCol.getX(i) * ao; c[1] = aCol.getY(i) * ao; c[2] = aCol.getZ(i) * ao; }
            else if (C && (m.vertexColors || m.isShaderMaterial)) { c[0] = C.getX(i); c[1] = C.getY(i); c[2] = C.getZ(i); }
            if (tint) { c[0] *= tint.r; c[1] *= tint.g; c[2] *= tint.b; }
            b.col.push(c[0], c[1], c[2]);
          }
          if (planeUv1) {
            const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
            if (ay > 0.7) b.uv1.push(w.x, w.z); else b.uv1.push(ax > az ? w.z : w.x, w.y);
          }
          rm.set(i, out);
        }
        tri.push(out);
      }
      if (flip) b.idx.push(tri[0], tri[2], tri[1]); else b.idx.push(tri[0], tri[1], tri[2]);
      entry.tris[zone]++; emitted++;
    }
    return emitted;
  }

  groundShader.forEach((o) => (o.userData.__bake = 'ground'));
  distant.forEach((o) => (o.userData.__bake = 'distant'));
  const others = [];
  S.traverseVisible((o) => { if (o.isPoints || o.isLine || o.isSprite) others.push(o); });
  others.forEach((o) => drop('points / lines / sprites (petals, dust, mist)', o));
  const m4 = new THREE.Matrix4(), mi = new THREE.Matrix4();
  for (const o of meshesAll) {
    const m = [].concat(o.material)[0];
    if (Array.isArray(o.material)) drop('multi-material mesh: first material used', o);
    const why = excludedWhy(o, m);
    if (why) { drop(why, o); continue; }
    if (rings.includes(o)) { drop('far silhouette rings (drawn into the terrain card)', o); continue; }
    if (terrain.includes(o)) { drop('GPU-displaced island terrain (replaced by terrain card)', o); continue; }
    if (o.name === 'wires' && m.isShaderMaterial) continue; // handled below
    const g = o.geometry;
    if (g.isInstancedBufferGeometry || (m.isShaderMaterial && !o.userData.__bake && !o.userData.__uvBake && !(m.uniforms.uTint && m.uniforms.uOpacity) && !g.attributes.aCol && !g.attributes.color && !(m.uniforms.map || m.uniforms.uMap || m.uniforms.tMap))) { drop(visible.has(o) ? 'custom shader with no recoverable geometry/colour (visible)' : 'custom shader, not visible', o); continue; }
    if (!g.boundingBox) g.computeBoundingBox();
    if (o.isInstancedMesh) {
      if (!o.boundingBox) o.computeBoundingBox();
      box.copy(o.boundingBox).applyMatrix4(o.matrixWorld);
      if (flatDist(box) > 25 && !(inView(box) && (flatDist(box) < 35 || visible.has(o)))) continue;
      const list = [];
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, mi);
        if (Math.abs(mi.determinant()) < 1e-12) continue;
        m4.multiplyMatrices(o.matrixWorld, mi);
        ibox.copy(g.boundingBox).applyMatrix4(m4);
        const d = flatDist(ibox);
        if (d < 25 || (inView(ibox) && (d < 35 || visible.has(o)))) list.push(i);
      }
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (list.length * tris > 150000 && !g.attributes.aUV && !g.attributes.aCell) { instanced.push({ o, m, list }); continue; }
      for (const i of list) { o.getMatrixAt(i, mi); emit(o, m, m4.multiplyMatrices(o.matrixWorld, mi), i); }
    } else {
      box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
      if (flatDist(box) > 25 && !inView(box)) continue;
      emit(o, m, o.matrixWorld, null);
    }
  }

  // wires: the shader widens segments on screen; rebuild them as thin 3-sided tubes
  const wires = S.getObjectByName('wires');
  if (wires) {
    const g = wires.geometry, P = g.attributes.position, Q = g.attributes.pb, wd = g.attributes.wwidth, wc = g.attributes.wcolor;
    const fake = new THREE.Mesh(); fake.name = 'wires';
    const bySeg = new Set(); const pos = [], col = [], index = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      a.fromBufferAttribute(P, i).applyMatrix4(wires.matrixWorld); b.fromBufferAttribute(Q, i).applyMatrix4(wires.matrixWorld);
      const key = [a.x, a.y, a.z, b.x, b.y, b.z].map((n) => n.toFixed(3)).join();
      if (bySeg.has(key)) continue; bySeg.add(key);
      tb.makeEmpty().expandByPoint(a).expandByPoint(b);
      if (flatDist(tb) > 25 && !(inView(tb) && flatDist(tb) < 120)) continue;
      d.subVectors(b, a).normalize(); u.set(0, 1, 0).cross(d); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); v.crossVectors(d, u);
      const r = wd.getX(i) / 2, base = pos.length / 3;
      for (const end of [a, b]) for (let k = 0; k < 3; k++) {
        const t = k * Math.PI * 2 / 3; p.copy(end).addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r);
        pos.push(p.x, p.y, p.z); col.push(wc.getX(i), wc.getY(i), wc.getZ(i));
      }
      for (let k = 0; k < 3; k++) { const n = (k + 1) % 3; index.push(base + k, base + n, base + 3 + n, base + k, base + 3 + n, base + 3 + k); }
    }
    fake.geometry = new THREE.BufferGeometry();
    fake.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fake.geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    fake.geometry.setIndex(index); fake.geometry.computeVertexNormals();
    visible.set(fake, 1);
    emit(fake, new THREE.MeshToonMaterial({ name: 'wires', vertexColors: true }), new THREE.Matrix4(), null);
  }

  // the snow mountain: only the GPU-displaced terrain draws it, so keep it as a cut-out card at its distance
  const card = isolated([...terrain, ...rings], cam, 3200, 1800, false);
  await png_save('debug-terrain-card.png', card.texture.image);
  {
    const dist = 600, h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camFov / 2)), w = h * 16 / 9;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h));
    mesh.name = 'terrain-card';
    mesh.position.set(0, 0, -dist).applyQuaternion(camQ).add(camPos); mesh.quaternion.copy(camQ); mesh.updateMatrixWorld();
    const out = new THREE.MeshStandardMaterial({ name: 'terrain-card', map: card.texture, alphaTest: 0.5, roughness: 1 });
    out.userData = { sourceType: 'ShaderMaterial', unlit: true, baked: 'island terrain + far rings rendered alone from lab-shops, hour 14' };
    const entry = { out, tris: { near: 0, far: 2 }, meshes: new Set(['terrain-card']), flags: {} };
    mats.set('card', entry);
    const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).translate(-O.x, -O.y, -O.z);
    buckets.set('card', { zone: 'far', entry, hasColor: false, pos: [...g.attributes.position.array], nor: [...g.attributes.normal.array], uv: [...g.attributes.uv.array], col: [], uv1: [], idx: [...g.index.array], n: 4 });
  }

  // ---------------------------------------------------------------- write
  const makeGeometry = (b) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    if (b.hasColor) g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    if (b.uv1.length) g.setAttribute('uv1', new THREE.Float32BufferAttribute(b.uv1, 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(b.idx), 1));
    return g;
  };
  const exporter = new GLTFExporter();
  const sizes = {};
  async function write(file, scene) {
    const buf = await exporter.parseAsync(scene, { binary: true, onlyVisible: true });
    await save(file, new Blob([buf])); sizes[file] = buf.byteLength;
  }
  for (const zone of ['near', 'far']) {
    const scene = new THREE.Scene(); scene.name = zone;
    let n = 0;
    for (const b of buckets.values()) {
      if (b.zone !== zone || !b.idx.length) continue;
      const mesh = new THREE.Mesh(makeGeometry(b), b.entry.out);
      mesh.name = `${zone}_${n++}_${b.entry.out.name}`.replace(/[^\w#-]+/g, '_');
      scene.add(mesh);
    }
    await write(`${zone}.glb`, scene);
  }
  // large instanced sets: one prototype mesh each, transforms in instances.json
  const instances = [];
  if (instanced.length) {
    const scene = new THREE.Scene();
    for (const [n, { o, m, list }] of instanced.entries()) {
      const g = o.geometry, hasColor = !!(m.vertexColors && g.attributes.color);
      const entry = convert(o, m, { color: hasColor });
      const proto = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv']) if (g.attributes[k]) proto.setAttribute(k, g.attributes[k]);
      if (hasColor) proto.setAttribute('color', g.attributes.color);
      proto.setIndex(g.index);
      const mesh = new THREE.Mesh(proto, entry.out);
      mesh.name = `inst_${n}_${o.name || 'mesh'}`.replace(/[^\w-]+/g, '_');
      scene.add(mesh);
      entry.instancedTris = (entry.instancedTris || 0) + list.length * (g.index ? g.index.count : g.attributes.position.count) / 3;
      entry.meshes.add(describe(o));
      const transforms = [], colours = [], c = new THREE.Color();
      for (const i of list) {
        o.getMatrixAt(i, mi); m4.multiplyMatrices(o.matrixWorld, mi);
        const e = m4.elements;
        transforms.push([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12] - O.x, e[13] - O.y, e[14] - O.z].map((v) => +v.toFixed(5)));
        if (o.instanceColor) { o.getColorAt(i, c); colours.push([+c.r.toFixed(4), +c.g.toFixed(4), +c.b.toFixed(4)]); }
      }
      instances.push({ node: mesh.name, material: entry.out.name, source: describe(o), trianglesEach: (g.index ? g.index.count : g.attributes.position.count) / 3, transforms, colours: colours.length ? colours : null });
    }
    await write('instances_geo.glb', scene);
  }
  await save('instances.json', JSON.stringify({ format: 'transforms: 12 floats = basis x, basis y, basis z, origin (Godot Transform3D column order), recentred; colours linear RGB, multiply albedo', sets: instances }));

  const texInfo = (t) => t ? { name: t.name || null, width: t.image?.width, height: t.image?.height, repeat: t.repeat?.toArray() } : null;
  await save('materials.json', JSON.stringify([...mats.values()].filter((e) => e.tris.near + e.tris.far + (e.instancedTris || 0) > 0).map((e) => {
    const m = e.out;
    return { name: m.name, type: m.userData.sourceType, triangles: { near: e.tris.near, far: e.tris.far, instanced: e.instancedTris || 0 },
      textures: Object.fromEntries(['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].map((k) => [k, texInfo(m[k])]).filter(([, v]) => v)),
      color: '#' + m.color.getHexString(), roughness: m.roughness, metalness: m.metalness, emissive: '#' + m.emissive.getHexString(), emissiveIntensity: m.emissiveIntensity,
      flags: { unlit: !!m.userData.unlit, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, doubleSide: m.side === 2, vertexColors: m.vertexColors, castShadow: e.flags.castShadow },
      extras: m.userData, sourceMeshes: [...e.meshes].slice(0, 6) };
  }), null, 1));

  // detail textures the glTF material model cannot carry
  const png = async (name, image) => { const c = document.createElement('canvas'); c.width = image.width; c.height = image.height; c.getContext('2d').drawImage(image, 0, 0); await save(name, await new Promise((r) => c.toBlob(r, 'image/png'))); };
  for (const kind of ['stone', 'plaster']) for (const s of ['color', 'normal']) {
    const bytes = await (await fetch(`/src/scan/${kind}-${s}.jpg`)).blob(); await save(`scan-${kind}-${s}.jpg`, bytes);
  }
  const wet = [...mats.values()].find((e) => e.wet)?.wet;
  if (wet) {
    const { data, width, height } = wet.image, c = document.createElement('canvas'); c.width = width; c.height = height;
    const g = c.getContext('2d'), img = g.createImageData(width, height);
    for (let i = 0; i < width * height; i++) img.data.set([data[2 * i], data[2 * i + 1], 0, 255], 4 * i);
    g.putImageData(img, 0, 0); await png('wet-road-mask.png', c);
  }
  const { SURFACE_UNIFORM } = await import('/src/surface-paint.js');
  { const d = SURFACE_UNIFORM.value.image, c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d'), img = g.createImageData(d.width, d.height); img.data.set(d.data); for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255; g.putImageData(img, 0, 0); await png('surface-mottle.png', c); }

  return { offset: O.toArray(), sizes, instanced: instances.map((s) => [s.node, s.transforms.length, s.trianglesEach]),
    excluded: Object.fromEntries([...excluded].map(([k, v]) => [k, { meshes: v.meshes, examples: [...v.examples] }])) };
}

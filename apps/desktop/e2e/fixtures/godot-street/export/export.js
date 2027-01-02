// Whole street -> street/garden/far/props GLBs, moving/*.glb, instances/*.glb + JSON. Runs inside the loaded page (see driver.cjs).
import * as THREE from 'three';
import { GLTFExporter } from '/__x/vendor/GLTFExporter.js';
import { farVisibility, worldBox, inRegion, REGION } from '/__x/farvis.js';

const W = worldBase, R = W.renderer, S = W.scene;
const CELL = 24, FAR_CELL = 96, TEX = 2048;
const PLANT = /vegetation|foliage|sakura|sway|weeds|flora|hedge|bush|petal|lily|grass|sprig|leaves|plaza-plants|broadleaf|conifer|env-cabbage/i;
const TREE = /sakura|broadleaf|conifer|cherry|tree|crown/i;
const TABLE = { asphalt: [0.9, 0], concrete: [0.85, 0], stone: [0.78, 0], plaster: [0.9, 0], tile: [0.3, 0], metal: [0.38, 0.6], wood: [0.72, 0], paint: [0.45, 0] };
const save = async (name, body) => { const r = await fetch('/__save?name=' + encodeURIComponent(name), { method: 'POST', body }); if (!r.ok) throw new Error('save ' + name); };
const clean = (s) => String(s).replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '');
const r5 = (v) => +v.toFixed(5);
class Buf { constructor(T, n = 256) { this.a = new T(n); this.n = 0; } push(...v) { if (this.n + v.length > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + v.length)); b.set(this.a); this.a = b; } for (const x of v) this.a[this.n++] = x; } get() { return this.a.slice(0, this.n); } }

export async function run(opts = {}) {
  const only = opts.only || null, want = (f) => !only || only.includes(f);
  const L = W.station.root.position, O = W.station.toWorld(new THREE.Vector3(5.6, 0, 17.4)), log = (...a) => console.log('[export]', ...a);
  const groundY = (x, z) => L.y + W.station.physics.heightAt(x - L.x, z - L.z);
  W.setView('art-a-street'); W.lab.setHour(21); W.lab.settle();
  const strength = (m) => m.emissive && m.emissiveIntensity > 0 ? m.emissive.clone().multiplyScalar(m.emissiveIntensity) : new THREE.Color(0, 0, 0);
  const night = new Map();
  S.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (!night.has(m)) night.set(m, { em: strength(m), self: self(m) }); });
  W.lab.setHour(14); W.lab.settle();
  W.station.update(0, 14, W.camera.position); W.vegetation?.update?.(W.camera); S.updateMatrixWorld(true);
  function uni(m) { return R.properties.get(m).uniforms || m.uniforms || {}; }
  function self(m) { const u = uni(m).uSelf?.value; return typeof u === 'number' ? u : 0; }
  const far = window.__far || (window.__far = farVisibility());
  const excluded = new Map();
  const drop = (why, o) => { const e = excluded.get(why) || { meshes: 0, examples: new Set() }; e.meshes++; if (e.examples.size < 10) e.examples.add(`${o.name || '?'}<${o.parent?.name || ''}|${[].concat(o.material || [])[0]?.name || ''}`); excluded.set(why, e); };

  // ================================================================ textures
  const texCache = new Map();
  const usable = (t) => t && t.isTexture && !t.isCubeTexture && !t.isData3DTexture && !t.isDataArrayTexture && !t.isRenderTargetTexture && t.image && t.image.width > 1 && (!t.isDataTexture || t.format === THREE.RGBAFormat);
  const srcId = (t) => t.source?.uuid || t.uuid;
  /** One exported texture per image + wrap + encoding; `win` = [u0,v0] of a half-size window of a 4096 atlas page. */
  function tex(t, png, win) {
    const key = [srcId(t), t.wrapS, t.wrapT, t.flipY, t.colorSpace, png, win].join('|');
    if (texCache.has(key)) return texCache.get(key);
    let c;
    if (win) {
      const w = t.image.width, h = t.image.height, k = document.createElement('canvas'); k.width = w / 2; k.height = h / 2;
      k.getContext('2d').drawImage(t.image, win[0] * w, (t.flipY ? 0.5 - win[1] : win[1]) * h, w / 2, h / 2, 0, 0, w / 2, h / 2);
      c = new THREE.CanvasTexture(k); c.flipY = t.flipY; c.colorSpace = t.colorSpace; c.wrapS = c.wrapT = THREE.ClampToEdgeWrapping;
    } else { c = t.clone(); c.offset.set(0, 0); c.repeat.set(1, 1); c.rotation = 0; c.center.set(0, 0); }
    c.name = clean(t.name || `tex-${texCache.size}`) + (win ? `-w${win[0] * 4}${win[1] * 4}` : '');
    c.userData = { mimeType: png ? 'image/png' : 'image/jpeg' };
    texCache.set(key, c); return c;
  }

  // ================================================================ materials
  const mats = new Map(), names = new Set(), infoCache = new Map();
  const unique = (n) => { let name = n, i = 2; while (names.has(name)) name = `${n}_${i++}`; names.add(name); return name; };
  function scanKind(o, m) {
    const key = m.customProgramCacheKey(), name = `${o.name} ${m.name}`, out = {};
    if (/\|scan/.test(key)) out.scan = /apartment-pbr-plaster/.test(name) ? { kind: 'plaster', metresPerTile: 2.4, tone: 0.3, relief: 0.8 } : /laundry-masonry/.test(name) ? { kind: 'stone', metresPerTile: 1.2, tone: 0.6, relief: 1 } : { kind: 'stone', metresPerTile: 1.6, tone: 0.55, relief: 0.7 };
    if (/surface-paint/.test(key)) out.surfacePaint = /street-asphalt/.test(name) ? { tone: 0, mottle: 0.55, joint: 0 } : /street-(sidewalk|curbs|lgutter)|pavers/.test(name) ? { tone: 0.8, mottle: 0.7, joint: 0, blockM: [0.6, 0.6] } : /apartment-pbr-plaster/.test(name) ? { tone: 0.5, mottle: 0.8, joint: 0.45, blockM: [0.9, 0.42] } : { tone: 0, mottle: 0.7, joint: 0 };
    const t = key.match(/\|mat-(\w+)/); if (t) out.tableEntry = t[1];
    return Object.keys(out).length ? out : null;
  }
  const TOWN = (() => { let u; S.traverse((o) => { if (!u && o.material?.uniforms?.uMatC && o.geometry.attributes.aMw) u = o.material.uniforms; }); if (!u) return null;
    const t = u.uMatC.value, d = t.image.data, n = t.image.width * t.image.height, out = [];
    for (let l = 0; l < t.image.depth; l++) { const s = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i += 7) { const q = (l * n + i) * 4; for (let c = 0; c < 3; c++) s[c] += t.colorSpace === THREE.SRGBColorSpace ? Math.pow(d[q + c] / 255, 2.2) : d[q + c] / 255; k++; } out.push(s.map((v) => v / k)); }
    return { mean: out, lum: [...u.uLum.value] }; })();
  /** Everything the exported material depends on; the plain colour goes to vertex colours so materials can be shared. */
  function info(o, m) {
    const g = o.geometry.attributes, bake = o.userData.__uvBake, ck = m.uuid + 'r' + o.renderOrder + (bake ? bake.key : '') + (g.aMw ? 'town' : '') + (/street-asphalt|sidewalk|curbs|lgutter|pavers|plaster|laundry/.test(o.name) ? o.name : '');
    if (infoCache.has(ck)) return infoCache.get(ck);
    const d = { side: m.side, transparent: m.transparent, alphaTest: m.alphaTest, rough: 0.85, metal: 0, unlit: false, em: null, detail: null, premul: m.blending === THREE.CustomBlending || undefined };
    const x = { m, tint: new THREE.Color(1, 1, 1), alpha: 1, map: null, normalMap: null, emissiveMap: null, colorAttr: false, label: m.name || o.name || o.parent?.name || '' };
    const u = m.uniforms;
    if (bake) { x.map = bake.texture; d.unlit = true; d.transparent = false; d.side = 2; d.baked = bake.how; }
    else if (m.isShaderMaterial && u.uTint && u.uOpacity) { d.glass = true; d.frost = !!u.uFrost?.value; d.rough = d.frost ? 0.55 : 0.05; d.transparent = true; d.premul = undefined; x.tint.copy(u.uTint.value); x.alpha = Math.min(1, u.uOpacity.value + (d.frost ? 0.45 * Math.min(1, u.uFrost.value) : 0)); }
    else if (m.isShaderMaterial && g.aMw) { d.town = true; }
    else if (m.isShaderMaterial && u.tMap) { x.map = u.tMap.value; d.side = 0; }
    else if (m.isShaderMaterial) { x.colorAttr = !!g.color || !!g.aCol; d.approximated = x.label || true; d.transparent = false; }
    else {
      x.tint.copy(m.color); x.alpha = m.transparent ? m.opacity : 1; x.colorAttr = !!m.vertexColors && !!g.color;
      x.map = usable(m.map) ? m.map : null; if (usable(m.normalMap)) x.normalMap = m.normalMap; if (m.map && !x.map) d.missingMap = true;
      if (m.isMeshStandardMaterial) { d.rough = m.roughness; d.metal = m.metalness; }
      if (m.isMeshBasicMaterial) d.unlit = true;
      const now = strength(m), nt = night.get(m)?.em || now, s14 = self(m), s21 = night.get(m)?.self || 0;
      if (now.r + now.g + now.b + nt.r + nt.g + nt.b > 0) { d.em = [now, nt].map((c) => c.toArray().map((v) => +v.toFixed(3))); if (usable(m.emissiveMap)) x.emissiveMap = m.emissiveMap; }
      if (s14 + s21 > 0) { d.selfLit = [s14, s21].map((v) => +v.toFixed(3)); if (!d.em) d.em = d.selfLit.map((s) => [s, 0.9 * s, 0.76 * s].map((v) => +v.toFixed(3))); x.emissiveMap = x.map; x.emTint = true; }
      d.detail = scanKind(o, m); const t = d.detail && TABLE[d.detail.tableEntry]; if (t && !m.isMeshStandardMaterial) [d.rough, d.metal] = t;
      if (/street-asphalt/.test(o.name)) { d.wetRoad = true; x.wet = uni(m); x.tint.multiplyScalar(1.15); }
      const plant = PLANT.test(`${o.name} ${m.name}`) || /aLbWind/.test(Object.keys(g).join()); if (plant) d.plant = TREE.test(`${o.name} ${m.name} ${o.parent?.name}`) ? 'tree' : 'plant';
      x.blob = m.name === 'sakura:blob';
    }
    // coplanar decals rely on polygonOffset, which glTF cannot carry: lift them a few millimetres along the normal
    if (m.polygonOffset && (m.polygonOffsetFactor < 0 || m.polygonOffsetUnits < 0)) x.lift = Math.min(0.012, 0.003 * Math.max(1, -m.polygonOffsetFactor, -m.polygonOffsetUnits));
    if (o.renderOrder > 0 && m.transparent && !d.glass) { x.lift = (x.lift || 0.003) + 0.003 * Math.min(5, o.renderOrder); d.renderOrder = o.renderOrder; }
    if (x.map?.matrixAutoUpdate) x.map.updateMatrix();
    x.d = d; x.sig = JSON.stringify(d); x.alphaTex = d.transparent || d.alphaTest > 0;
    infoCache.set(ck, x); return x;
  }
  /** Shared output material for this description + texture window. */
  function material(o, x, win) {
    const d = x.d, key = `${x.sig}|${x.map ? srcId(x.map) + x.map.wrapS + x.map.wrapT + x.map.flipY : ''}|${win || ''}|${x.normalMap ? srcId(x.normalMap) : ''}|${x.emissiveMap ? srcId(x.emissiveMap) : ''}|${x.emTint ? x.tint.getHexString() : ''}`;
    let e = mats.get(key); if (e) return e;
    const out = new THREE.MeshStandardMaterial({ roughness: d.rough, metalness: d.metal, side: d.side, transparent: d.transparent, alphaTest: d.alphaTest, vertexColors: true });
    const lit = d.em && (d.em[1][0] + d.em[1][1] + d.em[1][2]) > (d.em[0][0] + d.em[0][1] + d.em[0][2]) * 1.05;
    const pre = d.glass || /glass/i.test(x.label) && d.transparent ? 'glass_' : d.em ? (lit || /lamp|lantern|light/i.test(x.label) ? 'lamp_' : 'emissive_') : d.plant ? 'plant_' : '';
    out.name = unique(pre + (d.glass ? (d.frost ? 'frosted' : 'clear') : clean(x.map ? x.label || x.map.name || 'textured' : (d.detail?.tableEntry ? 'plain_' + d.detail.tableEntry : d.em ? x.label || 'plain' : d.town ? 'town_plain' : 'plain'))) || 'plain');
    if (x.map) out.map = tex(x.map, x.alphaTex, win);
    if (x.normalMap && !win) { out.normalMap = tex(x.normalMap, false); if (x.m.normalScale) out.normalScale.copy(x.m.normalScale); }
    if (d.em) { const c = d.em[0], k = Math.max(...c, 1e-6); if (Math.max(...c) > 0) { out.emissive.setRGB(c[0] / k, c[1] / k, c[2] / k); out.emissiveIntensity = k; if (x.emTint) out.emissive.multiply(x.tint); if (x.emissiveMap) out.emissiveMap = tex(x.emissiveMap, x.emissiveMap === x.map && x.alphaTex, x.emissiveMap === x.map ? win : null); } }
    const ud = { ...d, sourceType: x.m.type, em: undefined, emissiveByHour: d.em ? { 14: d.em[0], 21: d.em[1] } : undefined };
    if (d.unlit) ud.unlit = true;
    if (d.wetRoad) ud.wetRoad = { maskFile: 'textures/wet-road-mask.png', stationLocalBounds_x0_z0_w_d: x.wet.uWetBounds?.value?.toArray?.(), channels: 'R = damp (darken x(0.54,0.57,0.61)), G = puddle' };
    if (d.detail?.scan || d.detail?.surfacePaint) ud.uv2 = 'TEXCOORD_1 = metres, planar by face normal, absolute three.js world coords'; else if (d.plant) ud.uv2 = d.plant === 'wire' ? 'TEXCOORD_1 = (hang, phase)' : 'TEXCOORD_1 = (metres above root/ground, sway weight in metres)';
    out.userData = JSON.parse(JSON.stringify(ud));
    e = { out, x, tris: {}, sources: new Set(), wet: x.wet?.uWetMask?.value, src: new Set() }; mats.set(key, e); return e;
  }

  // ================================================================ baking shader-only surfaces
  function isolated(meshes, camera, w, h, albedo, raw, eye) {
    const rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace, samples: 4 }), col = new THREE.Color(), alpha = R.getClearAlpha(), prev = R.getRenderTarget(); R.getClearColor(col);
    const restore = [], seen = new Set();
    for (const o of meshes) for (const m of [].concat(o.material)) {
      if (seen.has(m) || !m.uniforms) continue; seen.add(m);
      const set = (k, v) => { const u = m.uniforms[k]; if (!u) return; const old = u.value; if (old?.isColor || old?.isVector3 || old?.isVector4) { const keep = old.clone(); if (old.isColor) old.setRGB(v, v, v); else if (old.isVector4) old.set(v, v, v, v); else old.set(v, v, v); restore.push(() => old.copy(keep)); } else { u.value = v; restore.push(() => { u.value = old; }); } };
      if (albedo) { set('uSunColor', 0); set('uAmbSky', 1); set('uAmbGround', 1); set('uLbSky', 0); set('uLbLamp', 0); set('uLbBounce', 0); set('uLbAmb', 1); set('fogDensity', 0); set('uFog', 0); const f = m.fog; m.fog = false; restore.push(() => { m.fog = f; }); }
      if (eye && m.uniforms.uCamPos) { const u = m.uniforms.uCamPos.value, k = u.clone(); u.copy(eye); restore.push(() => u.copy(k)); }
      if (raw) { const t = m.transparent, b = m.blending; m.transparent = false; m.blending = THREE.NoBlending; restore.push(() => { m.transparent = t; m.blending = b; }); }
    }
    const keep = new Set(meshes), hidden = []; S.traverseVisible((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !keep.has(o)) hidden.push(o); }); hidden.forEach((o) => (o.visible = false));
    const before = S.onBeforeRender, bg = S.background, auto = R.shadowMap.autoUpdate, culled = meshes.map((o) => o.frustumCulled), cut = R.clippingPlanes;
    S.onBeforeRender = () => {}; S.background = null; R.shadowMap.autoUpdate = false; R.shadowMap.needsUpdate = false; meshes.forEach((o) => (o.frustumCulled = false));
    const buf = new Uint8Array(w * h * 4);
    try { R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(S, camera); R.readRenderTargetPixels(rt, 0, 0, w, h, buf); }
    finally { hidden.forEach((o) => (o.visible = true)); meshes.forEach((o, i) => (o.frustumCulled = culled[i])); S.onBeforeRender = before; S.background = bg; R.shadowMap.autoUpdate = auto; R.clippingPlanes = cut; restore.reverse().forEach((f) => f()); R.setRenderTarget(prev); R.setClearColor(col, alpha); rt.dispose(); }
    return buf;   // bottom row first
  }
  function bufTexture(buf, w, h, name, fill = true) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), img = g.createImageData(w, h), out = img.data;
    let s = [0, 0, 0], k = 0; for (let i = 0; i < buf.length; i += 4 * 97) if (buf[i + 3] > 128) { s[0] += buf[i]; s[1] += buf[i + 1]; s[2] += buf[i + 2]; k++; } s = s.map((v) => v / Math.max(k, 1));
    for (let y = 0; y < h; y++) { const a = (h - 1 - y) * w * 4, b = y * w * 4; for (let i = 0; i < w * 4; i += 4) { const on = buf[a + i + 3] > 0 || !fill; out[b + i] = on ? buf[a + i] : s[0]; out[b + i + 1] = on ? buf[a + i + 1] : s[1]; out[b + i + 2] = on ? buf[a + i + 2] : s[2]; out[b + i + 3] = 255; } }
    g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.name = name; return t;
  }
  const topCam = (x0, z0, x1, z1) => { const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, c = new THREE.OrthographicCamera((x0 - x1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, (z0 - z1) / 2, 1, 3000); c.position.set(cx, 600, cz); c.up.set(0, 0, -1); c.lookAt(cx, 0, cz); c.updateMatrixWorld(); c.layers.enableAll(); return c; };

  // ================================================================ geometry
  const buckets = new Map(), pA = new THREE.Vector3(), pB = new THREE.Vector3(), pC = new THREE.Vector3(), fn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n3 = new THREE.Vector3(), v2 = new THREE.Vector2();
  function bucket(file, node, entry, uv1) {
    const k = `${file}|${node}|${entry.out.uuid}|${uv1 ? 1 : 0}`; let b = buckets.get(k);
    if (!b) buckets.set(k, (b = { file, node, entry, uv1: uv1 ? new Buf(Float32Array) : null, pos: new Buf(Float32Array), nor: new Buf(Float32Array), uv: entry.out.map || entry.out.normalMap || entry.out.emissiveMap ? new Buf(Float32Array) : null, col: new Buf(Float32Array), idx: new Buf(Uint32Array), n: 0, max: 0 }));
    return b;
  }
  const WIN = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5], [0.25, 0], [0, 0.25], [0.25, 0.25], [0.5, 0.25], [0.25, 0.5]];
  const windowOf = (uv) => { const lo = [Math.min(uv[0], uv[2], uv[4]), Math.min(uv[1], uv[3], uv[5])], hi = [Math.max(uv[0], uv[2], uv[4]), Math.max(uv[1], uv[3], uv[5])]; for (let i = 0; i < 9; i++) { const w = WIN[i]; if (lo[0] >= w[0] - 1e-4 && lo[1] >= w[1] - 1e-4 && hi[0] <= w[0] + 0.5001 && hi[1] <= w[1] + 0.5001) return i; } return -1; };
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const CH = [['#986481', '#cf8fb3', '#f0b9ce'], ['#8c556f', '#c481a5', '#edb1c9'], ['#b881a7', '#e9b5ce', '#ffdae6']].map((r) => r.map((c) => new THREE.Color(c).toArray()));
  /** sakura:blob paints from data in the colour attribute; evaluate its cel tones per vertex. */
  function blob(t, g, ny) {
    const leaf = g >= 3.5, w = leaf ? (g >= 4.5 ? 1 : 0) : (g >= 1.5 ? 1 : 0), [sh, md, su] = [0, 1, 2].map((i) => mix(CH[w][i], CH[2][i], 0.6));
    const val = ny + (t - 0.5) * 0.16 - 0.02, side = sm(-0.3, -0.05, val), top = sm(0.2, 0.5, val);
    if (leaf) return mix(mix(sh.map((v) => v * 0.88), md, 0.28 + 0.4 * side), su, sm(0.4, 0.73, t) * (0.3 + 0.28 * top));
    const rec = 0.7 + 0.13 * sm(0.24, 0.38, t) + 0.16 * sm(0.48, 0.62, t), tone = rec + (0.81 + 0.28 * t - rec) * sm(-0.55, -0.12, val);
    return mix(mix(mix(sh, md, side), su, top).map((v) => v * tone), mix(md, su.map((v, i) => v * [1.04, 1.32, 1.14][i]), 0.31 + 0.69 * side), 0.22);
  }
  /** pick(cx,cy,cz,srcId) -> [file,node] or null, in world coords. off = subtracted origin (null for local space). */
  function emit(o, m, matrix, inst, pick, off, extra = {}) {
    const g = o.geometry, at = g.attributes, P = at.position, N = at.normal, U = at.uv, idx = g.index, x = info(o, m), d = x.d;
    const aUV = inst != null && at.aUV?.isInstancedBufferAttribute ? at.aUV : null, aCell = inst != null && at.aCell ? at.aCell : null, uCell = aCell ? uni(m).uCell?.value : null;
    const C = x.colorAttr ? at.color : null, aCol = at.aCol, aAo = at.aAo, src = at.aSrc, W1 = at.aLbWind, uvM = x.map && !d.baked ? x.map.matrix : null;
    let tint = null; if (inst != null && o.instanceColor && !extra.keepTint) { tint = new THREE.Color(); o.getColorAt(inst, tint); const a = at.aTint ? at.aTint.getX(inst) : 1; tint.lerp(new THREE.Color(1, 1, 1), 1 - a); }
    const planar = !!(d.detail?.scan || d.detail?.surfacePaint) && off, plantUv = !planar && (d.plant || W1);
    const nm = new THREE.Matrix3().getNormalMatrix(matrix), flip = matrix.determinant() < 0;
    const total = idx ? idx.count : P.count, end = Math.min(total, g.drawRange.start + g.drawRange.count), split = x.map && !d.baked && x.map.image.width === 4096 && x.map.image.height === 4096;
    const remap = new Map(), ox = off ? off.x : 0, oy = off ? off.y : 0, oz = off ? off.z : 0; let count = 0;
    const uvOf = (i, out, k) => { if (d.baked || !U) { out[k] = U ? U.getX(i) : 0; out[k + 1] = U ? U.getY(i) : 0; return; } v2.fromBufferAttribute(U, i); if (uvM) v2.applyMatrix3(uvM); if (aUV) v2.set(v2.x * aUV.getZ(inst) + aUV.getX(inst), v2.y * aUV.getW(inst) + aUV.getY(inst)); if (aCell && uCell) v2.set(v2.x * uCell.x + aCell.getX(inst), v2.y * uCell.y + aCell.getY(inst)); out[k] = v2.x; out[k + 1] = v2.y; };
    const uvs = [0, 0, 0, 0, 0, 0], ids = [0, 0, 0], ps = [pA, pB, pC];
    for (let t = g.drawRange.start; t + 2 < end; t += 3) {
      for (let k = 0; k < 3; k++) { ids[k] = idx ? idx.getX(t + k) : t + k; ps[k].fromBufferAttribute(P, ids[k]).applyMatrix4(matrix); }
      const to = pick((pA.x + pB.x + pC.x) / 3, (pA.y + pB.y + pC.y) / 3, (pA.z + pB.z + pC.z) / 3, src ? src.getX(ids[0]) : -1); if (!to) continue;
      fn.crossVectors(e1.subVectors(pB, pA), e2.subVectors(pC, pA)); if (!(fn.lengthSq() > 0)) continue;
      if (x.map || x.emissiveMap || x.normalMap) for (let k = 0; k < 3; k++) uvOf(ids[k], uvs, 2 * k);
      const wi = split ? windowOf(uvs) : -1, win = wi >= 0 ? WIN[wi] : null, rk = to[0] + '|' + to[1] + '|' + wi;
      let slot = remap.get(rk); if (!slot) { const entry = material(o, x, win); remap.set(rk, (slot = { b: bucket(to[0], to[1], entry, planar || plantUv), map: new Map(), entry })); entry.sources.add(`${o.name || '?'}<${o.parent?.name || ''}`); entry.src.add(m); }
      const b = slot.b; if (planar) fn.normalize();
      const tri = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const i = ids[k], w = ps[k]; let v = planar ? undefined : slot.map.get(i);
        if (v === undefined) {
          v = b.n++;
          if (N) n3.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else n3.copy(fn).normalize(); if (!(n3.lengthSq() > 0.5)) n3.set(0, 1, 0);
          b.nor.push(n3.x, n3.y, n3.z); { const l = x.lift || 0; b.pos.push(w.x - ox + n3.x * l, w.y - oy + n3.y * l, w.z - oz + n3.z * l); }
          if (b.uv) win ? b.uv.push((uvs[2 * k] - win[0]) * 2, (uvs[2 * k + 1] - win[1]) * 2) : b.uv.push(uvs[2 * k], uvs[2 * k + 1]);
          let c = [1, 1, 1], a = x.alpha;
          if (d.town) { const mat = at.aMw.getX(i) % 32, lay = Math.round(mat), tc = [aCol.getX(i), aCol.getY(i), aCol.getZ(i)].map((v) => Math.pow(Math.max(v, 0), 2.2)), pa = aCol.getW ? aCol.getW(i) : 0, ao = 0.5 + 0.5 * aAo.getX(i);
            if (lay < TOWN.mean.length && lay < 13) { const mean = TOWN.mean[lay], l = 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2], q = Math.min(l / TOWN.lum[lay] * 0.92, 1.5); c = tc.map((v, j) => (mean[j] * v * (1 - pa) + q * v * pa) * ao); } else c = lay === 14 ? [0.03, 0.045, 0.06] : lay === 18 ? [0.035, 0.16, 0.17] : tc.map((v) => v * ao); }
          else if (aCol) { const ao = aAo ? aAo.getX(i) : 1; c = [aCol.getX(i) * ao, aCol.getY(i) * ao, aCol.getZ(i) * ao]; }
          else if (C) { if (x.blob) c = blob(C.getX(i), C.getY(i), n3.y); else { c = [C.getX(i), C.getY(i), C.getZ(i)]; if (C.itemSize === 4 && d.transparent) a *= C.getW(i); } }
          c[0] *= x.tint.r; c[1] *= x.tint.g; c[2] *= x.tint.b; if (tint) { c[0] *= tint.r; c[1] *= tint.g; c[2] *= tint.b; }
          b.max = Math.max(b.max, c[0], c[1], c[2]); b.col.push(c[0], c[1], c[2], a);
          if (planar) { const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z); ay > 0.7 ? b.uv1.push(w.x, w.z) : b.uv1.push(ax > az ? w.z : w.x, w.y); }
          else if (b.uv1) { if (W1) b.uv1.push(W1.getX(i), W1.itemSize > 1 ? W1.getY(i) : 0); else { const y = Math.max(0, extra.rootY != null ? w.y - extra.rootY : off ? w.y - groundY(w.x, w.z) : w.y); b.uv1.push(y, d.plant === 'tree' ? sm(0.22, 6, y) * 0.245 : /grass|weeds|tuft/i.test(o.name + m.name) ? Math.min(y, 0.25) * 0.56 : sm(0.01, 1.9, y) * 0.103); } }
          if (!planar) slot.map.set(i, v);
        }
        tri[k] = v;
      }
      flip ? b.idx.push(tri[0], tri[2], tri[1]) : b.idx.push(tri[0], tri[1], tri[2]);
      slot.entry.tris[to[0]] = (slot.entry.tris[to[0]] || 0) + 1; count++;
    }
    return count;
  }
  function geometry(b) {
    const g = new THREE.BufferGeometry(), k = b.max > 1 ? b.max : 1, col = b.col.get(), c16 = new Uint16Array(col.length), white = new THREE.Color(k, k, k); let plain = true;
    for (let i = 0; i < col.length; i++) { const v = i % 4 === 3 ? col[i] : col[i] / k; c16[i] = Math.round(Math.min(1, Math.max(0, v)) * 65535); if (c16[i] !== 65535) plain = false; }
    g.setAttribute('position', new THREE.BufferAttribute(b.pos.get(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(b.nor.get(), 3)); if (b.uv) g.setAttribute('uv', new THREE.BufferAttribute(b.uv.get(), 2));
    if (!plain) g.setAttribute('color', new THREE.BufferAttribute(c16, 4, true)); if (b.uv1) g.setAttribute('uv1', new THREE.BufferAttribute(b.uv1.get(), 2));
    const ix = b.idx.get(); g.setIndex(new THREE.BufferAttribute(b.n < 65536 ? new Uint16Array(ix) : ix, 1)); g.userData = {}; return { g, scale: k, white };
  }

  // ================================================================ classification
  const names_ = window.__src, propBoxes = new Map(), srcProp = [];
  const batched = S.getObjectByName('static-batched');
  const rootSeg = (p) => p.split('/')[0];
  const PROP_ROOT = /^#1(1[4-9]|2[0-79]|3\d|4\d)$|^keiVan#|^shopsA:\w+#16\d$/;
  const candidate = (p) => { const s = p.split('/'), r = s[0]; if (/^vehicles/.test(r)) return s.slice(0, 2).join('/'); if (PROP_ROOT.test(r)) return r; if (/^plaza#/.test(r)) return s.slice(0, 2).join('/'); if (/^station-streetscape/.test(r) && /planter|bin|dustpan|tool-rack/.test(s[1] || '')) return s.slice(0, 2).join('/'); return null; };
  const srcKey = names_.map((p) => candidate(p || ''));
  { const v = new THREE.Vector3(); batched.traverse((o) => { const a = o.geometry?.attributes?.aSrc; if (!a) return; const P = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) { const k = srcKey[a.getX(i)]; if (!k) continue; let b = propBoxes.get(k); if (!b) propBoxes.set(k, (b = new THREE.Box3())); b.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld)); } }); }
  const productRoots = new Set(names_.filter((p) => /props\.product/.test(p || '')).map(rootSeg)), propNodes = new Map();
  const propName = (k, b) => { const s = b.getSize(new THREE.Vector3()), last = k.split('/').pop(); const kind = productRoots.has(k) ? 'vending_machine' : /^vehicles|^keiVan/.test(k) ? 'vehicle_' + last : /^plaza/.test(k) ? (s.y < 1.1 && Math.max(s.x, s.z) < 0.5 ? 'plaza_bollard' : 'plaza_furniture') : /^shopsA/.test(k) ? 'shopfront_board_or_pots_' + k : /^station-streetscape/.test(k) ? last : s.y < 0.06 ? 'ground_pad' : s.y > 1.8 ? 'post_sign' : 'roadside_prop'; return clean(kind + '_' + k.replace(/\D+/g, '_')); };
  for (const [k, b] of propBoxes) { const s = b.getSize(new THREE.Vector3()); const ok = !/^plaza/.test(k) || (Math.max(s.x, s.z) < 4 && s.y > 0.25 && s.y < 5); if (ok && inRegion(b, L)) propNodes.set(k, { name: propName(k, b), box: b, source: k }); }
  const cell = (x, z, s) => `c${Math.floor((x - L.x) / s)}_${Math.floor((z - L.z) / s)}`;
  const inside = (x, z) => x - L.x >= REGION.x0 && x - L.x <= REGION.x1 && z - L.z >= REGION.z0 && z - L.z <= REGION.z1;
  const chain = (o) => { const s = []; while (o && o !== S) { s.push(o.name || ''); o = o.parent; } return s.join('<'); };
  const water = new Set([W.island.sky.mesh, W.island.water.mesh, W.island.river.mesh, W.island.river.fallMesh]);
  const why = (o, m) => {
    if (water.has(o)) return 'sky dome / sea / river / waterfall shader (see water.json)';
    if (o.geometry.isInstancedBufferGeometry) return 'petalwake GPU grass / flower instancer or terrain quadtree';
    if (!m.visible || m.colorWrite === false) return 'invisible / shadow-only helper';
    if (m.blending === THREE.AdditiveBlending) return 'additive glow card / halo / light cone';
    if (/water/i.test(o.name) || /water/i.test(m.name)) return 'water surface (see water.json)';
    if (/^weather-|lab-snow/.test(chain(o).split('<').slice(0, 2).join(' '))) return 'weather';
    if (/beam|glow|spill|halo|cone$/i.test(o.name + ' ' + m.name) && m.transparent) return 'light effect card';
    if (m.isShaderMaterial && m.name === 'env-distant') return 'env-distant silhouettes (not seen from any walkable eye point; terrain covers them)';
    if (m.isShaderMaterial && /blade-paint/.test(m.name)) return 'hillside blade paint';
    if (m.isShaderMaterial && Object.keys(o.geometry.attributes).join() === 'position') return 'position-only shader (clouds, mist, sea)';
    return null;
  };
  const ground = [], painted = [], meshes = []; S.traverseVisible((o) => { if (o.isMesh) meshes.push(o); else if (o.isPoints || o.isLine || o.isSprite) drop('points / lines / sprites', o); });
  const dyn = S.getObjectByName('dynamic'), garden = S.getObjectByName('garden'), flags = [], movers = new Set(); dyn.traverse((o) => movers.add(o));
  const terrain = meshes.filter((o) => o.material.isShaderMaterial && o.geometry.attributes.aNode);
  for (const o of meshes) if (o.material.uniforms?.uRoad && o.material.uniforms.uB1) {
    const m = o.material, c = m.clone(); c.uniforms = m.uniforms; c.side = 2; const e = c.vertexShader.lastIndexOf('}'); c.vertexShader = c.vertexShader.slice(0, e) + ' gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }';
    o.material = c; const buf = isolated([o], W.camera, 1024, 1024, false); o.material = m; o.userData.__uvBake = { texture: bufTexture(buf, 1024, 1024, 'painted-backdrop-' + o.id), how: 'painted shader backdrop rendered in UV space', key: 'painted' + o.id };
  }

  // ================================================================ instances
  const sets = new Map();
  const isPlant = (o, m) => PLANT.test(`${o.name} ${m.name} ${o.parent?.name || ''}`);
  const REPEAT = /^(rw-|env-|plaza-)/;
  function addInstance(o, m, i, matrix) {
    const g = o.geometry, a = g.attributes, cellKey = i != null && a.aCell ? `${a.aCell.getX(i).toFixed(3)},${a.aCell.getY(i).toFixed(3)}` : '';
    const base = (o.name || m.name || 'mesh').replace(/-cell-?\d+/, ''), k = `${base}|${a.position.count}|${hash(g)}|${m.name || m.uuid}|${cellKey}`;
    let s = sets.get(k); if (!s) sets.set(k, (s = { base, o, m, i, rows: [], cols: [], far: 0 }));
    const e = matrix.elements, q = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12] - O.x, e[13] - O.y, e[14] - O.z].map(r5); s.rows.push(q);
    if (o.instanceColor && i != null) { const c = new THREE.Color(); o.getColorAt(i, c); s.cols.push([+c.r.toFixed(4), +c.g.toFixed(4), +c.b.toFixed(4)]); }
    if (!inside(e[12], e[14])) s.far++;
  }

  // ================================================================ static meshes
  const singles = new Map(); for (const o of meshes) if (!o.isInstancedMesh && !movers.has(o)) { const k = o.geometry.uuid + [].concat(o.material)[0].uuid; singles.set(k, (singles.get(k) || 0) + 1); }
  const hash = (g) => { const a = g.attributes.position.array; let h = 7; for (let i = 0, st = Math.max(1, Math.floor(a.length / 200)); i < a.length; i += st) h = (h * 31 + Math.round(a[i] * 1000)) | 0; return h; };
  const geoKey = (o) => `${o.name}|${hash(o.geometry)}|${o.geometry.attributes.position.count}|${[].concat(o.material)[0].name}`, byGeo = new Map(); for (const o of meshes) if (!o.isInstancedMesh && !movers.has(o) && !batched.children.includes(o)) byGeo.set(geoKey(o), (byGeo.get(geoKey(o)) || 0) + 1);
  const objProp = new Map(); const listProps = [];
  const addProp = (key, name, box, source) => { propNodes.set(key, { name: clean(name), box, source }); };
  const wires = [], m4 = new THREE.Matrix4(), mi = new THREE.Matrix4(), box = new THREE.Box3(); let done = 0;
  for (const o of meshes) {
    const list = [].concat(o.material), m = list[0];
    if (movers.has(o)) continue;
    const w = why(o, m); if (w) { drop(w, o); continue; }
    if (/ground-transition|island-blend/.test(m.name)) { ground.push(o); continue; }
    if (o.name === 'wires' && m.isShaderMaterial) { wires.push(o); continue; }
    if (/art-r1-nobori-flags|houses-laundry|garden-koi/.test(o.name) || /pennant/i.test(o.name) || (/alley-door-fittings/.test(o.name) && o.geometry.attributes.aLbWind)) { flags.push(o); continue; }
    if (list.length > 1) drop('multi-material mesh: first material used', o);
    const ch = chain(o), inGarden = /(^|<)garden(<|$)/.test(ch) || /^garden/.test(o.name), seen = far.get(o), b = worldBox(o), touch = inRegion(b, L), small = b.getSize(new THREE.Vector3());
    const pickStatic = (objSeen) => (x, y, z, sid) => {
      if (inGarden) return ['garden', 'garden'];
      if (!inside(x, z)) return objSeen ? ['far', cell(x, z, FAR_CELL)] : null;
      const pk = sid >= 0 ? srcKey[sid] : null; if (pk && propNodes.has(pk)) return ['props', pk];
      return ['street', cell(x, z, CELL)];
    };
    if (o.isInstancedMesh) {
      const tris = (o.geometry.index?.count || o.geometry.attributes.position.count) / 3, prop = /^street-props-(?!pole|wires)/.test(o.name) || /^lab-small/.test(o.name) && small.y > 0.3, asInst = !prop && ((isPlant(o, m) && !/lab-shop|lab-wagashi/.test(o.name)) || (REPEAT.test(o.name) && o.count >= 40) || (o.count * tris > 60000 && !o.geometry.attributes.aUV));
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, mi); if (Math.abs(mi.determinant()) < 1e-12) continue; m4.multiplyMatrices(o.matrixWorld, mi); const e = m4.elements, near = inside(e[12], e[14]); if (!near && !seen?.has(i)) continue;
        if (asInst) { addInstance(o, m, i, m4); continue; }
        if (prop && near) { const base = o.name.replace(/-(cards|glass|glow|screen|front|lamp)$/, ''), k = `${base}@${e[12].toFixed(1)},${e[14].toFixed(1)}`; if (!propNodes.has(k)) addProp(k, `${base}_${i}`, new THREE.Box3(new THREE.Vector3(e[12], e[13], e[14]), new THREE.Vector3(e[12], e[13], e[14])), `${o.name}[${i}]`); emit(o, m, m4, i, () => ['props', k], O); continue; }
        emit(o, m, m4, i, pickStatic(true), O);
      }
    } else {
      if (!touch && !seen) { drop('outside the region and not seen from any walkable eye point', o); continue; }
      const c = b.getCenter(new THREE.Vector3());
      if ((isPlant(o, m) || inGarden && /Scene|Rock|Grass|Flower/i.test(ch)) && !batched.children.includes(o) && (byGeo.get(geoKey(o)) || 0) >= 3 && !/lab-shop|lab-wagashi/.test(o.name) && small.length() < 12) { addInstance(o, m, null, o.matrixWorld); continue; }
      const tris = (o.geometry.index?.count || o.geometry.attributes.position.count) / 3, X = c.x - L.x;
      const board = /art-r1-\w+-board/.test(m.name) || (/^lab-shop$/.test(o.name) && small.y > 0.6 && small.y < 1.1 && Math.max(small.x, small.z) < 0.75 && tris <= 130 && Math.abs(X) < 4.7);
      if (inside(c.x, c.z) && (board || (/^lab-small/.test(o.name) && small.y > 0.3 && Math.max(small.x, small.z) < 1.5))) {
        let k = [...propNodes].find(([key, p]) => key.startsWith('obj:') && p.box.distanceToPoint(c) < 0.35)?.[0]; if (!k) { k = 'obj:' + o.id; addProp(k, `${board ? 'standing_sign' : 'lab_small_prop'}_${o.id}`, b.clone(), `${o.name}|${m.name}`); } else propNodes.get(k).box.union(b);
        emit(o, m, o.matrixWorld, null, () => ['props', k], O); continue;
      }
      emit(o, m, o.matrixWorld, null, pickStatic(!!seen), O);
    }
    if (++done % 200 === 0) log('meshes', done);
  }
  log('static done', buckets.size, 'buckets', sets.size, 'instance sets');

  // wires: rebuilt as 3-sided tubes, uv1 = (hang, phase)
  const plain = (name, d, extra = {}) => { const key = 'x|' + name; if (!mats.has(key)) { const out = new THREE.MeshStandardMaterial({ roughness: 0.9, ...extra, vertexColors: true }); out.name = unique(name); out.userData = d; mats.set(key, { out, x: { d }, tris: {}, sources: new Set([name]), src: new Set() }); } return mats.get(key); };
  for (const wm of wires) {
    const g = wm.geometry.attributes, a = pA, b = pB, d = fn, u = e1, v = e2, p = n3, bySeg = new Set(), entry = plain('wires', { sourceType: 'ShaderMaterial', wire: true, uv2: 'TEXCOORD_1 = (hang, phase)' });
    for (let i = 0; i < g.position.count; i++) {
      a.fromBufferAttribute(g.position, i).applyMatrix4(wm.matrixWorld); b.fromBufferAttribute(g.pb, i).applyMatrix4(wm.matrixWorld);
      const ka = [a.x, a.y, a.z].map((n) => n.toFixed(3)).join(), kb = [b.x, b.y, b.z].map((n) => n.toFixed(3)).join(), key = ka < kb ? ka + kb : kb + ka; if (bySeg.has(key)) continue; bySeg.add(key);
      const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, near = inside(cx, cz); if (!near && Math.hypot(Math.max(REGION.x0 - cx + L.x, 0, cx - L.x - REGION.x1), Math.max(REGION.z0 - cz + L.z, 0, cz - L.z - REGION.z1)) > 100) continue;
      if (d.subVectors(b, a).lengthSq() < 1e-8) continue; d.normalize(); u.set(0, 1, 0).cross(d); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); v.crossVectors(d, u);
      const k = bucket(near ? 'street' : 'far', near ? cell(cx, cz, CELL) : cell(cx, cz, FAR_CELL), entry, true), r = g.wwidth.getX(i) / 2, base = k.n;
      for (const e of [a, b]) for (let q = 0; q < 3; q++) { const t = q * Math.PI * 2 / 3, X = Math.cos(t), Y = Math.sin(t); p.set(0, 0, 0).addScaledVector(u, X).addScaledVector(v, Y); k.pos.push(e.x + p.x * r - O.x, e.y + p.y * r - O.y, e.z + p.z * r - O.z); k.nor.push(p.x, p.y, p.z); k.col.push(g.wcolor.getX(i), g.wcolor.getY(i), g.wcolor.getZ(i), 1); k.uv1.push(g.aLbWind.getX(i), g.aLbWind.getY(i)); k.n++; }
      for (let q = 0; q < 3; q++) { const n = (q + 1) % 3; k.idx.push(base + q, base + n, base + 3 + n, base + q, base + 3 + n, base + 3 + q); } const f = near ? 'street' : 'far'; entry.tris[f] = (entry.tris[f] || 0) + 6;
    }
  }

  // ground shader meshes: albedo baked top-down on 2x2 tiles over the station lot, alpha per vertex
  {
    const X = [L.x - 96, L.x, L.x + 96], Z = [L.z - 100, L.z + 16, L.z + 132], clip = (poly, ax, lim, keepLess) => { const out = []; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], a = keepLess ? lim - p[ax] : p[ax] - lim, b = keepLess ? lim - q[ax] : q[ax] - lim; if (a >= 0) out.push(p); if (a * b < 0) { const t = a / (a - b); out.push(p.map((v, j) => v + (q[j] - v) * t)); } } return out; };
    for (const [gi, gm] of ground.entries()) for (let tx = 0; tx < 2; tx++) for (let tz = 0; tz < 2; tz++) {
      const x0 = X[tx], x1 = X[tx + 1], z0 = Z[tz], z1 = Z[tz + 1], blend = gm.material.transparent, polys = [], P = gm.geometry.attributes.position, N = gm.geometry.attributes.normal, I = gm.geometry.index, vtx = (i) => { const v = new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(gm.matrixWorld), n = new THREE.Vector3().fromBufferAttribute(N, i).transformDirection(gm.matrixWorld); return [v.x, v.y, v.z, n.x, n.y, n.z]; };
      for (let t = 0; t < I.count; t += 3) { let q = [vtx(I.getX(t)), vtx(I.getX(t + 1)), vtx(I.getX(t + 2))]; for (const c of [[0, x0, false], [0, x1, true], [2, z0, false], [2, z1, true]]) if (q.length) q = clip(q, ...c); if (q.length > 2) polys.push(q); }
      if (!polys.length) continue;
      const buf = isolated([gm], topCam(x0, z0, x1, z1), TEX, TEX, true, blend), map = bufTexture(buf, TEX, TEX, `ground-bake-${gi}-${tx}${tz}`); map.userData = { mimeType: 'image/jpeg' };
      const entry = plain(`ground_bake_${gi}_${tx}${tz}`, { sourceType: 'ShaderMaterial', baked: `albedo of ${gm.name || gm.material.name}, top-down`, blend }, { map, transparent: blend });
      const at = (x, z) => { const i = Math.min(TEX - 1, Math.max(0, Math.floor((x - x0) / (x1 - x0) * TEX))), j = Math.min(TEX - 1, Math.max(0, Math.floor((1 - (z - z0) / (z1 - z0)) * TEX))); return buf[(j * TEX + i) * 4 + 3] / 255; };
      for (const q of polys) { const cx = q[0][0], cz = q[0][2], near = inside(cx, cz), f = near ? 'street' : 'far', b = bucket(f, near ? cell(cx, cz, CELL * 2) : cell(cx, cz, FAR_CELL), entry, false), base = b.n;
        for (const v of q) { b.pos.push(v[0] - O.x, v[1] - O.y, v[2] - O.z); b.nor.push(v[3], v[4], v[5]); b.uv.push((v[0] - x0) / (x1 - x0), 1 - (v[2] - z0) / (z1 - z0)); b.col.push(1, 1, 1, blend ? at(v[0], v[2]) : 1); b.n++; }
        for (let i = 1; i + 1 < q.length; i++) { b.idx.push(base, base + i, base + i + 1); entry.tris[f] = (entry.tris[f] || 0) + 1; } }
    }
    log('ground baked', ground.length);
  }
  // island terrain: height evaluated on the CPU, albedo baked top-down
  if (terrain.length && want('far')) {
    const T = W.island.terrain, h = (x, z) => T.heightAt(x, z), cut = [L.x - 92, L.z - 97, L.x + 92, L.z + 128];
    const grid = (name, x0, z0, x1, z1, step, hole, view) => {
      const c = topCam(x0, z0, x1, z1); T.select(T.mainView, c); const buf = isolated(terrain, c, TEX, TEX, true, false, new THREE.Vector3((x0 + x1) / 2, 3000, (z0 + z1) / 2)), map = bufTexture(buf, TEX, TEX, name); map.userData = { mimeType: 'image/jpeg' };
      const entry = plain(name, { sourceType: 'ShaderMaterial', baked: 'island terrain albedo, top-down; heights from terrain.heightAt' }, { map });
      const axis = (a, b, h0, h1) => { const s = new Set(); for (let v = a; v < b; v += step) s.add(v); s.add(b); if (hole) for (const v of [h0, h1]) if (v > a && v < b) s.add(v); return [...s].sort((p, q) => p - q); }, xs = axis(x0, x1, hole?.[0], hole?.[2]), zs = axis(z0, z1, hole?.[1], hole?.[3]);
      const B = 8, id = new Map(); for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
        const mx = (xs[i] + xs[i + 1]) / 2, mz = (zs[j] + zs[j + 1]) / 2; if (hole && mx > hole[0] && mx < hole[2] && mz > hole[1] && mz < hole[3]) continue;
        const hs = [h(xs[i], zs[j]), h(xs[i + 1], zs[j]), h(xs[i], zs[j + 1]), h(xs[i + 1], zs[j + 1])]; if (Math.max(...hs) < -14) continue;
        const nk = `${name}_${Math.floor(i / xs.length * B)}_${Math.floor(j / zs.length * B)}`, b = bucket('far', nk, entry, false), v = (a, c2) => { const key = nk + '|' + a + ',' + c2; let q = id.get(key); if (q === undefined) { id.set(key, (q = b.n++)); const x = xs[a], z = zs[c2], n = T.normalAt(x, z, n3, step / 2); b.pos.push(x - O.x, h(x, z) - O.y, z - O.z); b.nor.push(n.x, n.y, n.z); b.uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0)); b.col.push(1, 1, 1, 1); } return q; };
        const p = v(i, j), q = v(i + 1, j), r = v(i, j + 1), s = v(i + 1, j + 1); b.idx.push(p, r, q, q, r, s); entry.tris.far = (entry.tris.far || 0) + 2; }
    };
    const near = [L.x - 384, L.z - 384, L.x + 384, L.z + 400];
    grid('terrain_near', ...near, 6, cut); grid('terrain_far', -3072, -3072, 3072, 3072, 32, near);
    T.select(T.mainView, W.camera); log('terrain done');
  }

  // ================================================================ writing
  const exporter = () => new GLTFExporter(), stats = {}, heavy = [];
  async function write(file, scene) {
    const buf = await exporter().parseAsync(scene, { binary: true, onlyVisible: false, maxTextureSize: TEX }); await save(file, new Blob([buf]));
    let tris = 0, draws = 0; const ms = new Set(); scene.traverse((o) => { if (o.isMesh) { tris += o.geometry.index.count / 3; draws++; ms.add(o.material); if (!/^(instances|moving)/.test(file)) heavy.push([o.geometry.index.count / 3, file, o.name]); } });
    stats[file] = { bytes: buf.byteLength, tris, draws, materials: ms.size }; log(file, JSON.stringify(stats[file]));
  }
  const scaled = new Map(), matFor = (entry, k) => { if (k <= 1) return entry.out; const key = entry.out.uuid + k.toFixed(2); if (!scaled.has(key)) { const c = entry.out.clone(); c.name = entry.out.name; c.color.setRGB(k, k, k); c.userData = entry.out.userData; scaled.set(key, c); } return scaled.get(key); };
  const meshOf = (b, name, origin) => { b.max = b.max > 1 ? Math.ceil(b.max * 2) / 2 : b.max; const { g, scale } = geometry(b); if (origin) g.translate(-origin.x, -origin.y, -origin.z); const me = new THREE.Mesh(g, matFor(b.entry, scale)); me.name = clean(name); return me; };
  for (const file of ['street', 'garden', 'far']) {
    if (!want(file)) continue; const scene = new THREE.Scene(); scene.name = file; let n = 0;
    for (const b of buckets.values()) if (b.file === file && b.idx.n) scene.add(meshOf(b, `${file}_${b.node}_${b.entry.out.name}_${n++}`));
    await write(`${file}.glb`, scene); scene.traverse((o) => o.geometry?.dispose());
  }
  if (want('props')) {
    const scene = new THREE.Scene(), by = new Map(), out = []; scene.name = 'props'; for (const b of buckets.values()) if (b.file === 'props' && b.idx.n) { if (!by.has(b.node)) by.set(b.node, []); by.get(b.node).push(b); }
    for (const [k, bs] of by) { const p = propNodes.get(k), bx = new THREE.Box3(); for (const b of bs) for (let i = 0; i < b.pos.n; i += 3) bx.expandByPoint(pA.set(b.pos.a[i], b.pos.a[i + 1], b.pos.a[i + 2]));
      const o = new THREE.Vector3((bx.min.x + bx.max.x) / 2, bx.min.y, (bx.min.z + bx.max.z) / 2), node = new THREE.Object3D(); node.name = p.name; node.position.copy(o); for (const b of bs) node.add(meshOf(b, `${p.name}_${b.entry.out.name}`, o)); scene.add(node);
      out.push({ node: p.name, threeSource: p.source, position: o.toArray().map(r5), size: bx.getSize(new THREE.Vector3()).toArray().map(r5), triangles: bs.reduce((s, b) => s + b.idx.n / 3, 0) }); }
    await write('props.glb', scene); await save('props.json', JSON.stringify({ note: 'one node per free-standing prop, origin = bottom centre of its bounds, recentred coordinates; threeSource = three.js object path name#childIndex', props: out }, null, 1));
  }
  if (want('instances')) {
    const list = []; let n = 0;
    for (const s of sets.values()) {
      const name = `${String(n++).padStart(3, '0')}_${clean(s.base)}`, g = s.o.geometry, scene = new THREE.Scene(); buckets.forEach((b, k) => { if (b.file === 'proto') buckets.delete(k); });
      if (!g.boundingBox) g.computeBoundingBox(); const root = Math.min(0, 0);
      emit(s.o, s.m, new THREE.Matrix4(), s.i, () => ['proto', name], null, { keepTint: true, rootY: g.boundingBox.min.y > 0 ? 0 : g.boundingBox.min.y });
      let q = 0; for (const b of buckets.values()) if (b.file === 'proto') { scene.add(meshOf(b, `${name}_${q++}`)); }
      if (!scene.children.length) continue; await write(`instances/${name}.glb`, scene);
      const x = info(s.o, s.m); list.push({ file: `instances/${name}.glb`, name: s.base, material: scene.children[0].material.name, trianglesEach: stats[`instances/${name}.glb`].tris, count: s.rows.length, outsideRegion: s.far, height: r5(g.boundingBox.max.y - g.boundingBox.min.y), rootY: r5(Math.min(0, g.boundingBox.min.y)), sway: x.d.plant || null, castShadow: s.o.castShadow, source: chain(s.o), transforms: s.rows, colours: s.cols.length ? s.cols : null });
    }
    await save('instances.json', JSON.stringify({ format: 'transforms: 12 floats = basis x, basis y, basis z, origin (Godot Transform3D columns), recentred; colours linear RGB multiply albedo', plants: 'sway plant|tree: prototype TEXCOORD_1 = (metres above the root in prototype space, sway weight in metres at full wind); root is at local y = rootY', sets: list }));
  }

  // ---------------------------------------------------------------- moving
  if (want('moving')) {
    const rows = [];
    const localEmit = (o, m, matrix, inst, tag) => { emit(o, m, matrix, inst, () => ['mv', tag], null); const out = []; for (const [k, b] of buckets) if (b.file === 'mv' && b.node === tag) { out.push(b); buckets.delete(k); } return out; };
    let serial = 0;
    const clone = (o, path) => {
      const n = new THREE.Object3D(); n.name = clean(path); n.position.copy(o.position); n.quaternion.copy(o.quaternion); n.scale.copy(o.scale); if (!o.matrixAutoUpdate) { o.matrix.decompose(n.position, n.quaternion, n.scale); }
      if (o.isMesh) { const m = [].concat(o.material)[0]; const w = why(o, m); if (w && w !== 'invisible / shadow-only helper' || !m.visible) drop('moving: ' + (w || 'invisible'), o); else if (o.isInstancedMesh) { for (let i = 0; i < o.count; i++) { const mm = new THREE.Matrix4(); o.getMatrixAt(i, mm); const c = new THREE.Object3D(); mm.decompose(c.position, c.quaternion, c.scale); c.name = `${n.name}_${i}`; if (!n.userData.g) n.userData.g = localEmit(o, m, new THREE.Matrix4(), i, 'g' + serial++).map((b) => meshOf(b, `${n.name}_${b.entry.out.name}`)); for (const me of n.userData.g) c.add(new THREE.Mesh(me.geometry, me.material)); n.add(c); } n.userData = {}; }
        else for (const b of localEmit(o, m, new THREE.Matrix4(), null, 'g' + serial++)) n.add(meshOf(b, `${n.name}_${b.entry.out.name}`)); }
      o.children.forEach((c, i) => { const k = clone(c, `${path}_${c.name || i}`); if (k) n.add(k); });
      let has = false; n.traverse((q) => { has ||= q.isMesh; }); return has ? n : null;
    };
    const files = new Map(), scene = (f) => { if (!files.has(f)) { const s = new THREE.Scene(); s.name = f; files.set(f, s); } return files.get(f); };
    const note = (file, node, driver, formula, extra = {}) => { node.updateWorldMatrix(true, false); rows.push({ file: `moving/${file}.glb`, node: node.name, position: node.getWorldPosition(new THREE.Vector3()).toArray().map(r5), driver, formula, ...extra }); };
    const place = (n, o) => { o.updateWorldMatrix(true, false); const w = o.matrixWorld.clone(); w.elements[12] -= O.x; w.elements[13] -= O.y; w.elements[14] -= O.z; w.decompose(n.position, n.quaternion, n.scale); };
    dyn.children.forEach((o, i) => {
      const id = o.name || `dyn${i}`, nm = i <= 1 || i === 2 || i === 3 ? `rail_signal_${i}` : i === 5 ? 'plaza_clock' : i === 7 ? 'flower_shop_hanging' : i === 16 || i === 17 ? `crossing_arm_${i - 16}` : i >= 18 && i <= 22 ? 'crossing_lamp_' + ['lens0', 'lens1', 'arrowE', 'arrowW', 'react'][i - 18] : i >= 28 ? `pinwheel_${i - 28}` : id;
      const n = clone(o, nm); if (!n) return; place(n, o);
      const file = /train/.test(nm) ? 'trains' : /crossing|rail_signal/.test(nm) ? 'crossing' : /laundry/.test(nm) ? 'laundry' : /station-dynamic|plaza_clock|pinwheel/.test(nm) ? 'station_plaza' : 'shops';
      scene(file).add(n);
      const D = /train-wheel/.test(nm) ? ['wheels roll with train travel', 'upstream trains.js update'] : /train/.test(nm) ? ['120 s timetable along x; doorsNeg/doorsPos slide in x', 'upstream trains/schedule.js stateAt'] : /arm/.test(nm) ? ['child node rotates about z (0 = down, 1.53 rad = up)', 'upstream crossing.js'] : /crossing_lamp/.test(nm) ? ['emission toggles (lenses alternate every 0.6 s while a train approaches)', 'upstream crossing.js'] : /signal/.test(nm) ? ['green/red lens visibility', 'upstream railway'] : /clock|station-dynamic/.test(nm) ? ['clock hands rotate / departure lights toggle', 'upstream station.js, plaza.js'] : /auto-door/.test(nm) ? ['door leaves slide apart 0.95 m when someone is within 2.7 m', 'upstream shopsA/konbini.js'] : /pinwheel/.test(nm) ? ['spins with wind', 'upstream props/shrine.js'] : /laundry/.test(nm) ? ['cloth sway in vertex shader', 'upstream houses/laundry.js'] : ['hanging signs swing / noren and nobori cloth waves / doors slide', 'upstream shopsA/flower.js, shopsB/common.js'];
      note(file, n, ...D, { children: n.children.filter((c) => !c.isMesh).map((c) => ({ node: c.name, localPosition: c.position.toArray().map(r5) })) });
    });
    for (const o of flags) {
      const m = [].concat(o.material)[0], at = o.geometry.attributes;
      if (o.name === 'garden-koi' || o.isInstancedMesh) { const n = new THREE.Object3D(); n.name = 'koi'; for (const b of localEmit(o, m, new THREE.Matrix4(), null, 'g' + serial++)) n.add(meshOf(b, `koi_${b.entry.out.name}`)); scene('koi').add(n); const { POND } = await import('/src/garden.js'), rx = POND.rx, rz = POND.rz, path = (q, t) => { const an = q * 2.4 + t * (0.055 + 0.012 * Math.sin(q * 5)) * (q % 3 < 1 ? -1 : 1), rr = 0.36 + 0.34 * ((q * 0.618) % 1) + 0.07 * Math.sin(an * 3 + q) + 0.04 * Math.sin(t * 0.23 + q * 2); return [Math.cos(an) * rx * rr, Math.sin(an) * rz * rr]; }, tr = [], c0 = o.getWorldPosition(new THREE.Vector3()).sub(O);
        for (let i = 0; i < o.count; i++) { const p0 = path(i, 0), p1 = path(i, 0.2), l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), wx = (p1[0] - p0[0]) / l, wz = (p1[1] - p0[1]) / l, k = 0.8 + 0.45 * ((i * 0.37) % 1); tr.push([wx * k, 0, wz * k, 0, k, 0, -wz * k, 0, wx * k, c0.x + p0[0], c0.y + 0.02 * Math.sin(i), c0.z + p0[1]].map(r5)); }
        const per = {}; for (const [k, a] of Object.entries(at)) if (a.isInstancedBufferAttribute) per[k] = Array.from({ length: o.count }, (_, i) => Array.from({ length: a.itemSize }, (_2, c) => r5(a.array[i * a.itemSize + c]))); note('koi', n, 'swims on a closed path, body wave in vertex shader', 'src/koi.js', { instances: tr, pose: 'instances = pose at t=0 from koiPath(); uv of fish i: v = (i + clamp(v,.02,.98)) / count', path: { centre: c0.toArray().map(r5), rx: r5(rx), rz: r5(rz), count: o.count }, perInstance: per, uniforms: Object.fromEntries(Object.entries(uni(m)).filter(([k, v]) => /koi/i.test(k)).map(([k, v]) => [k, v.value?.toArray?.() ?? (typeof v.value === 'number' ? v.value : null)])) }); continue; }
      if (/laundry/.test(o.name)) { const n = clone(o, 'houses-laundry'); if (n) { place(n, o); scene('laundry').add(n); note('laundry', n, 'cloth sway', 'upstream houses/laundry.js'); } continue; }
      // merged flags / pennants: one node per connected piece, pivot = top of its fixed edge
      const g = o.geometry, I = g.index, V = g.attributes.position.count, parent = new Int32Array(V).map((_, i) => i), find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }, keyMap = new Map();
      for (let i = 0; i < V; i++) { const k = [0, 1, 2].map((c) => g.attributes.position.getComponent(i, c).toFixed(3)).join(); if (keyMap.has(k)) parent[find(i)] = find(keyMap.get(k)); else keyMap.set(k, i); }
      const T = I ? I.count : V, ix = (t) => (I ? I.getX(t) : t); for (let t = 0; t < T; t += 3) { parent[find(ix(t))] = find(ix(t + 1)); parent[find(ix(t + 1))] = find(ix(t + 2)); }
      const parts = new Map(); for (let t = 0; t < T; t += 3) { const r = find(ix(t)); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(ix(t), ix(t + 1), ix(t + 2)); }
      const base = /nobori/.test(o.name) ? 'nobori_flag' : 'garden_pennant'; let q = 0;
      for (const ids of parts.values()) {
        const pv = new THREE.Vector3(), a = new THREE.Vector3(); let k = 0, top = -1e9; const W1 = at.aLbWind; for (const i of ids) top = Math.max(top, a.fromBufferAttribute(g.attributes.position, i).applyMatrix4(o.matrixWorld).y);
        for (const i of ids) { const fixed = W1 && W1.itemSize > 1 ? W1.getX(i) < 0.02 : a.fromBufferAttribute(g.attributes.position, i).applyMatrix4(o.matrixWorld).y > top - 0.02; if (fixed) { a.fromBufferAttribute(g.attributes.position, i).applyMatrix4(o.matrixWorld); pv.x += a.x; pv.z += a.z; k++; } } pv.x /= k || 1; pv.z /= k || 1; pv.y = top;
        const sub = new THREE.BufferGeometry(); for (const [kk, v] of Object.entries(g.attributes)) sub.setAttribute(kk, v); sub.setIndex(ids); const fake = new THREE.Mesh(sub, m); fake.name = o.name;
        const n = new THREE.Object3D(); n.name = `${base}_${q++}`; n.position.copy(pv).sub(O); for (const b of localEmit(fake, m, new THREE.Matrix4().makeTranslation(-pv.x, -pv.y, -pv.z).multiply(o.matrixWorld), null, 'g' + serial++)) n.add(meshOf(b, `${n.name}_${b.entry.out.name}`));
        if (n.children.length) { scene('flags').add(n); note('flags', n, 'cloth wave in vertex shader', 'src/light-wind.js', { uv1: W1 ? (W1.itemSize > 1 ? 'TEXCOORD_1 = (aLbWind.x, aLbWind.y): nobori = (u from pole, v from top); garden_pennant.x = drop below the string (m)' : 'TEXCOORD_1.x = drop below the string (m)') : null }); }
      }
    }
    for (const [f, s] of files) await write(`moving/${f}.glb`, s);
    await save('moving.json', JSON.stringify({ note: 'nodes keep their three.js pivot as origin; positions recentred; nested nodes are the parts that move on their own', items: rows }, null, 1));
  }

  // ================================================================ side files
  const texInfo = (t) => t ? { name: t.name || null, width: t.image?.width, height: t.image?.height } : undefined;
  await save('materials.json', JSON.stringify([...mats.values()].filter((e) => Object.keys(e.tris).length).map((e) => { const m = e.out; return { name: m.name, type: m.userData.sourceType, triangles: e.tris, textures: Object.fromEntries(['map', 'normalMap', 'emissiveMap'].map((k) => [k, texInfo(m[k])]).filter(([, v]) => v)), roughness: m.roughness, metalness: m.metalness, emissive: '#' + m.emissive.getHexString(), emissiveIntensity: r5(m.emissiveIntensity), flags: { unlit: !!m.userData.unlit, transparent: m.transparent, alphaTest: m.alphaTest, doubleSide: m.side === 2, vertexColors: m.vertexColors }, extras: m.userData, sourceMeshes: [...e.sources].slice(0, 5) }; }), null, 1));
  window.__matmap = [...mats.values()].filter((e) => e.src.size && e.x.d.em).map((e) => ({ name: e.out.name, m: [...e.src][0] }));
  for (const kind of ['stone', 'plaster']) for (const s of ['color', 'normal']) await save(`textures/scan-${kind}-${s}.jpg`, await (await fetch(`/src/scan/${kind}-${s}.jpg`)).blob());
  const wet = [...mats.values()].find((e) => e.wet)?.wet;
  if (wet) { const { data, width, height } = wet.image, c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'), img = g.createImageData(width, height); for (let i = 0; i < width * height; i++) img.data.set([data[2 * i], data[2 * i + 1], 0, 255], i * 4); g.putImageData(img, 0, 0); await save('textures/wet-road-mask.png', await new Promise((r) => c.toBlob(r, 'image/png'))); }
  heavy.sort((a, b) => b[0] - a[0]);
  const report = { stats, heavy: heavy.slice(0, 15), excluded: [...excluded].map(([k, v]) => [k, v.meshes, [...v.examples].slice(0, 6)]), materials: mats.size, textures: texCache.size, approximated: [...mats.values()].filter((e) => e.x.d.approximated || e.x.d.missingMap).map((e) => [e.out.name, e.tris, [...e.sources].slice(0, 2)]) };
  await save('export-report.json', JSON.stringify(report, null, 1)); return report;
}

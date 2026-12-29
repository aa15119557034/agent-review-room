import * as THREE from 'three';
const W = worldBase, S = W.scene;
const r = (v) => +(+v).toFixed(5);
const val = (v) => v?.isColor ? [r(v.r), r(v.g), r(v.b)] : v?.toArray ? v.toArray().map(r) : typeof v === 'number' ? r(v) : undefined;
export async function run() {
  const frames = (n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : window.__raf(f)); window.__raf(f); });
  const O = W.station.toWorld(new THREE.Vector3(5.6, 0, 17.4));
  const sky = await (await fetch('/src/light-sky.json')).json();
  const out = {
    units: 'metres, three.js Y-up right-handed (same as glTF/Godot); colours linear RGB',
    recentreOffset: O.toArray(), offsetMeaning: 'world position of station-space (5.6,0,17.4); subtracted from GLB, cameras and lamps',
    renderer: { toneMapping: 'none (custom grade in final pass)', outputColorSpace: 'srgb', shadow: 'PCF 4096 px, ortho +-150 m around station', grade: W.grade?.params, toon: W.toon27?.params },
    cameras: {}, hours: {},
  };
  for (const name of ['lab-wagashi', 'lab-wagashi-near', 'lab-shops']) {
    W.setView(name); const c = W.camera;
    out.cameras[name] = { position: c.position.clone().sub(O).toArray().map(r), quaternion: c.quaternion.toArray().map(r), fovVerticalDeg: c.fov, near: c.near, far: c.far, aspect: r(c.aspect), viewport: [1600, 900] };
  }
  let sun, fill; S.traverse((o) => { if (o.isDirectionalLight) sun = o; if (o.isHemisphereLight) fill = o; });
  for (const hour of [14, 17.3, 21]) {
    W.lab.setHour(hour);
    const u = W.island.sky.mesh.material.uniforms;
    const dir = sun.position.clone().sub(sun.target.position).normalize();
    const period = hour >= 19 ? 'night' : hour >= 16.5 ? 'dusk' : 'day';
    const points = [];
    S.traverse((o) => { if (o.isPointLight || o.isSpotLight || o.isRectAreaLight || (o.isLight && o !== sun && o !== fill)) points.push({ type: o.type, position: o.getWorldPosition(new THREE.Vector3()).sub(O).toArray().map(r), color: val(o.color), intensity: o.intensity, distance: o.distance, decay: o.decay }); });
    out.hours[hour] = {
      directional: { isMoon: hour > 18 || hour < 6, directionToLight: dir.toArray().map(r), skySunDirection: val(u.uSunDir.value), color: val(sun.color), intensity: r(sun.intensity) },
      hemisphere: { skyColor: val(fill.color), groundColor: val(fill.groundColor), intensity: r(fill.intensity) },
      sceneFog: S.fog ? { type: S.fog.constructor.name, color: val(S.fog.color), near: S.fog.near, far: S.fog.far, density: S.fog.density } : null,
      islandSkyUniforms: Object.fromEntries(['uSkyZenith', 'uSkyMid', 'uSkyHorizon', 'uSunHalo', 'uSunColor', 'uAmbSky', 'uAmbGround', 'uFog', 'uDeckColor'].filter((k) => u[k]).map((k) => [k, val(u[k].value)])),
      lightSkyClear: { period, sunShare: sky.clear.sun, fill: sky.clear.fill, air: sky.clear.air, cloudColours: sky.clear[period], note: hour === 17.3 ? 'dusk entry' : 'clear keeps the clock sky for zenith/horizon' },
      labUniforms: { lampStrength: r(W.lab.uniforms.uLbLamp.value), indirectScale: r(W.lab.uniforms.uLbAmb.value) },
      pointSpotLights: points,
    };
  }
  // emissive surfaces near the shop, clustered on a 0.7 m grid (the lab's baked lamp light comes from these)
  W.lab.setHour(14);
  const cells = new Map(); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m4 = new THREE.Matrix4(), mi = new THREE.Matrix4();
  S.traverseVisible((o) => {
    if (!o.isMesh) return; const m = [].concat(o.material)[0];
    if (!m.emissive || !(m.emissiveIntensity > 0) || m.emissive.getHex() === 0) return;
    const P = o.geometry.attributes.position, I = o.geometry.index, n = (I ? I.count : P.count) / 3;
    for (let inst = 0; inst < (o.isInstancedMesh ? o.count : 1); inst++) {
      m4.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(inst, mi); m4.multiply(mi); }
      for (let t = 0; t < n; t++) {
        a.fromBufferAttribute(P, I ? I.getX(3 * t) : 3 * t).applyMatrix4(m4);
        if (Math.hypot(a.x - O.x, a.z - O.z) > 35) continue;
        b.fromBufferAttribute(P, I ? I.getX(3 * t + 1) : 3 * t + 1).applyMatrix4(m4); c.fromBufferAttribute(P, I ? I.getX(3 * t + 2) : 3 * t + 2).applyMatrix4(m4);
        const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2; if (!(area > 0)) continue;
        const p = a.clone().add(b).add(c).divideScalar(3).sub(O);
        const key = `${m.uuid}|${Math.floor(p.x / 0.7)},${Math.floor(p.y / 0.7)},${Math.floor(p.z / 0.7)}`;
        let e = cells.get(key); if (!e) cells.set(key, (e = { material: m.name || o.name, color: val(m.emissive), intensity: r(m.emissiveIntensity), textured: !!m.emissiveMap, area: 0, p: new THREE.Vector3() }));
        e.area += area; e.p.addScaledVector(p, area);
      }
    }
  });
  out.emissiveLamps = [...cells.values()].filter((e) => e.area > 0.003).map((e) => ({ material: e.material, position: e.p.divideScalar(e.area).toArray().map(r), color: e.color, intensity: e.intensity, textured: e.textured, areaM2: r(e.area) }));
  await fetch('/__save?name=scene.json', { method: 'POST', body: JSON.stringify(out, null, 1) });
  return { cams: out.cameras, lamps: out.emissiveLamps.length, h: out.hours[17.3], h21: out.hours[21].directional };
}

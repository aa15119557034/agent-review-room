import * as THREE from 'three';

// X-51 Batch 5c: Sakura canopy silhouette & cel-shading upgrade (Ref #3).
// 1) Replaces the high-frequency camo-like blotches from `stationBlossoms` & `cherryUnderpaint`
//    with broad billowy lobe shading and crisp 3-band hard-stepped anime cel shading.
// 2) Adds a single batched mesh of sparse protruding blossom clusters along the outer
//    silhouette rims of `sakura-mass-*` canopies so close crowns (A & G) break out of
//    flat-sheet contours.

function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function patchSakuraBlobMaterial(material) {
  if (material.userData.wbSakura5c) return false;
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev.call(material, shader, renderer);
    // 1) Remove the camo-like street-facing blotch overlay injected by stationBlossoms()
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'float cover = (1. - smoothstep(49., 76., blossomD)) * (1. - smoothstep(.00032, .0017, foot));',
        'float cover = 0.0;',
      )
      // 2) Replace high-frequency spray relief with broad billowy 2-3 m lobe undulations
      .replace(
        'float relief = dot( sprays, vec3( -0.12, 0.32, 0.43 ) );',
        'float billow = sin( vPWorld.x * 0.62 + vPWorld.z * 0.52 ) * cos( vPWorld.y * 0.78 - vPWorld.x * 0.38 ) * 0.16\n' +
        '               + sin( vPWorld.x * 1.25 - vPWorld.z * 1.05 + vPWorld.y * 0.85 ) * 0.07;\n' +
        '          float relief = billow;',
      )
      // 3) Crisp 3-band hard-stepped anime cel boundaries (shaded / mid / sunlit)
      .replace(
        'float edge = clamp( fwidth( value ) * 0.62, 0.075, 0.16 );',
        'float edge = clamp( fwidth( value ) * 0.42, 0.014, 0.032 );',
      )
      .replace(
        'float side = smoothstep( -0.18 - edge, -0.18 + edge, value );',
        'float side = smoothstep( -0.14 - edge, -0.14 + edge, value );',
      )
      .replace(
        'float top = smoothstep( 0.35 - edge, 0.35 + edge, value );',
        'float top = smoothstep( 0.28 - edge, 0.28 + edge, value );',
      )
      // 4) Eliminate noisy underside grid underpaint and camo petal spots
      .replace(
        'float underpaint = 0.62 * nearPink * smoothstep( 0.09, 0.63, -vColor.b );',
        'float underpaint = 0.0;',
      )
      .replace(
        'cherryBody *= mix( vec3( 0.94, 0.91, 0.99 ), vec3( 1.0 ), sprays.x );',
        'cherryBody *= mix( vec3( 0.98, 0.96, 1.00 ), vec3( 1.0 ), sprays.x );',
      )
      .replace(
        'cherryBody = mix( cherryBody, petals, clamp( ( 0.39 + 0.24 * side ) * sprays.y + 0.42 * sprays.z, 0.0, 0.74 ) );',
        'cherryBody = mix( cherryBody, petals, clamp( 0.05 * sprays.y, 0.0, 0.06 ) );',
      );
    if (shader.uniforms.uSpeckK) shader.uniforms.uSpeckK.value = 0.04;
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : 'sakura') + '|5c-cel';
  material.userData.wbSakura5c = true;
  material.needsUpdate = true;
  return true;
}

function buildEdgeBlossomClusters(scene, station) {
  // Detail level 1 gives soft, rounded anime blossom puffs instead of sharp faceted icosahedra
  const unit = new THREE.IcosahedronGeometry(1, 1);
  unit.computeVertexNormals();
  const uPos = unit.attributes.position.array;
  const uNrm = unit.attributes.normal.array;
  const uIdx = unit.index ? unit.index.array : null;
  const vertCount = uPos.length / 3;

  const positions = [];
  const normals = [];
  const colors = [];
  const indices = [];

  const seenCells = new Set();
  const CELL = 1.30;
  const PER_MESH_CAP = 32;
  let anchorCount = 0;

  const palette = [
    new THREE.Color('#ffdce8'), // sunlit pastel cream-pink
    new THREE.Color('#eba6c4'), // mid sakura pink
    new THREE.Color('#b67099'), // cool lavender-pink shadow
  ];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  station.root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(station.root.matrixWorld).invert();

  scene.traverse((obj) => {
    if (!obj.isMesh || !/^sakura-mass-/.test(obj.name)) return;
    const geom = obj.geometry;
    const posAttr = geom.attributes.position;
    const nrmAttr = geom.attributes.normal;
    if (!posAttr || !nrmAttr) return;
    obj.updateMatrixWorld(true);
    const toLocal = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
    const nMat = new THREE.Matrix3().getNormalMatrix(toLocal);

    let meshAnchors = 0;
    const stride = Math.max(1, Math.floor(posAttr.count / 1100));
    for (let i = 0; i < posAttr.count && meshAnchors < PER_MESH_CAP; i += stride) {
      n.fromBufferAttribute(nrmAttr, i).applyMatrix3(nMat).normalize();
      // Target side & lower-outer canopy rims where flat-sheet silhouettes show up
      if (n.y > 0.62 || n.y < -0.68) continue;
      v.fromBufferAttribute(posAttr, i).applyMatrix4(toLocal);
      if (v.y < 2.2) continue;

      const cx = Math.floor(v.x / CELL);
      const cy = Math.floor(v.y / CELL);
      const cz = Math.floor(v.z / CELL);
      const key = `${cx},${cy},${cz}`;
      if (seenCells.has(key)) continue;
      const r0 = hash3(cx, cy, cz);
      if (r0 < 0.28) continue;
      seenCells.add(key);
      meshAnchors++;
      anchorCount++;

      t1.crossVectors(Math.abs(n.y) < 0.9 ? up : new THREE.Vector3(1, 0, 0), n).normalize();
      t2.crossVectors(n, t1).normalize();

      for (let k = 0; k < 3; k++) {
        const rk = hash3(cx + k * 17, cy - k * 31, cz + k * 13);
        const angle = k * 2.09 + rk * 1.3;
        const rad = (0.15 + rk * 0.11) * (k === 0 ? 1.18 : 0.82);
        const outPush = 0.06 + rk * 0.12;
        const spread = k === 0 ? 0.0 : 0.17 + rk * 0.11;
        const ox = v.x + n.x * outPush + (t1.x * Math.cos(angle) + t2.x * Math.sin(angle)) * spread;
        const oy = v.y + n.y * outPush + (t1.y * Math.cos(angle) + t2.y * Math.sin(angle)) * spread;
        const oz = v.z + n.z * outPush + (t1.z * Math.cos(angle) + t2.z * Math.sin(angle)) * spread;

        const col = n.y > 0.18 ? palette[0] : (n.y > -0.22 ? palette[1] : palette[2]);
        const base = positions.length / 3;
        const sx = rad * (1.14 + 0.14 * Math.sin(angle));
        const sy = rad * 0.78;
        const sz = rad * (1.14 + 0.14 * Math.cos(angle));
        for (let vi = 0; vi < vertCount; vi++) {
          const px = uPos[vi * 3], py = uPos[vi * 3 + 1], pz = uPos[vi * 3 + 2];
          positions.push(ox + px * sx, oy + py * sy, oz + pz * sz);
          const nx = uNrm[vi * 3] * 0.35 + n.x * 0.65;
          const ny = uNrm[vi * 3 + 1] * 0.35 + n.y * 0.65;
          const nz = uNrm[vi * 3 + 2] * 0.35 + n.z * 0.65;
          const nl = Math.hypot(nx, ny, nz) || 1;
          normals.push(nx / nl, ny / nl, nz / nl);
          colors.push(col.r, col.g, col.b);
        }
        if (uIdx) {
          for (let ii = 0; ii < uIdx.length; ii++) indices.push(base + uIdx[ii]);
        } else {
          for (let vi = 0; vi < vertCount; vi++) indices.push(base + vi);
        }
      }
    }
  });

  unit.dispose();
  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: station.ctx.mat.gradientMap,
    name: 'sakura:blob', // receives applyEveningSakura consistently
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sakura-edge-clusters-5c';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  station.ctx.noOutline(mesh);
  station.root.add(mesh);
  return { anchors: anchorCount, triangles: indices.length / 3 };
}

export function upgradeSakuraCanopy(scene, station) {
  let patched = 0;
  const seen = new Set();
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    for (const mat of [].concat(obj.material)) {
      if (seen.has(mat) || mat.name !== 'sakura:blob') continue;
      seen.add(mat);
      if (patchSakuraBlobMaterial(mat)) patched++;
    }
  });
  const clusters = buildEdgeBlossomClusters(scene, station);
  return { patched, clusters };
}

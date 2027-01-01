import * as THREE from 'three';

// 实验区（?lab=1）街边的院树、树篱、盆栽：原来是光滑的团块，近看像塑料。
// 在团块表面按面积撒小枝叶卡片，团块本身压暗当作树冠里的阴影。`?leaves=old` 保留原来的。

const AREA = { x0: -16, x1: 28, z0: -24, z1: 131 }; // station-local metres: both sides of the street down to its far end

/** Four sprigs of overlapping leaves in greys: the green comes from the vertex colours of the clump underneath. */
function sprigTexture(random) {
  const SIZE = 1024, CELL = SIZE / 2, canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d');
  const leaf = (x, y, length, turn, value) => {
    const w = length * (0.24 + 0.08 * random());
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    const outline = () => {
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(-w * 1.25, length * 0.25, -w, length * 0.72, 0, length);
      g.bezierCurveTo(w, length * 0.72, w * 1.25, length * 0.25, 0, 0);
    };
    const grey = (v) => { const c = Math.round(Math.min(1, v) * 255); return `rgb(${c},${c},${Math.round(c * 0.94)})`; };
    outline(); g.fillStyle = grey(value); g.fill();
    // One half catches the light, and the midrib is paler.
    g.save(); outline(); g.clip(); g.fillStyle = grey(value * 1.16); g.fillRect(0, 0, w * 2, length); g.restore();
    g.strokeStyle = grey(value * 1.3); g.lineWidth = Math.max(1, length * 0.03);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, length * 0.9); g.stroke();
    outline(); g.strokeStyle = 'rgba(20,40,30,.3)'; g.lineWidth = length * 0.025; g.stroke();
    g.restore();
  };
  for (let cell = 0; cell < 4; cell++) {
    const cx = CELL * (cell % 2 + 0.5), cy = CELL * ((cell >> 1) + 0.5);
    for (const [count, reach, low, high] of [[30, 0.33, 0.5, 0.62], [30, 0.28, 0.66, 0.8], [18, 0.2, 0.8, 0.92]]) {
      for (let i = 0; i < count; i++) {
        const a = random() * Math.PI * 2, d = Math.sqrt(random()) * reach * CELL;
        // Leaves point outwards from the middle, with some disorder.
        leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, CELL * (0.11 + 0.05 * random()), a - Math.PI / 2 + (random() - 0.5) * 1.5, low + (high - low) * random());
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function installLeaves(scene, station) {
  const { ctx, root } = station, rng = ctx.rng('lab-leaves');
  const material = ctx.mat.toon('#ffffff', { map: sprigTexture(rng), alphaTest: 0.42, side: 'double', vertexColors: true, name: 'foliage-sprigs' });
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'foliage-sprigs';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    // Leaves let the sun through: the shaded side stays green instead of going grey.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.2, .26, .1) * dot(irradiance, vec3(.21, .72, .07));`);
  };
  scene.updateMatrixWorld(true);
  const origin = root.position, sources = [];
  scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible && o.material?.name === 'foliage-clumps' && o.geometry.attributes.color) sources.push(o); });
  const v = [0, 1, 2].map(() => new THREE.Vector3()), n = [0, 1, 2].map(() => new THREE.Vector3()), c = [0, 1, 2].map(() => new THREE.Color());
  const face = new THREE.Vector3(), edge = new THREE.Vector3(), p = new THREE.Vector3(), normal = new THREE.Vector3();
  const across = new THREE.Vector3(), up = new THREE.Vector3(), tint = new THREE.Color(), normalMatrix = new THREE.Matrix3();
  let sprigs = 0;
  // Cells of 22 m, so that the ones out of view are skipped.
  const cells = new Map();
  for (const mesh of sources) {
    const { position, normal: normals, color } = mesh.geometry.attributes, index = mesh.geometry.index;
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    const total = index ? index.count : position.count;
    const core = color.clone();
    let owed = rng(), touched = false;
    for (let t = 0; t + 2 < total; t += 3) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
      v[0].fromBufferAttribute(position, ids[0]).applyMatrix4(mesh.matrixWorld);
      const x = v[0].x - origin.x, z = v[0].z - origin.z;
      if (x < AREA.x0 || x > AREA.x1 || z < AREA.z0 || z > AREA.z1) continue;
      for (let k = 1; k < 3; k++) v[k].fromBufferAttribute(position, ids[k]).applyMatrix4(mesh.matrixWorld);
      face.subVectors(v[1], v[0]).cross(edge.subVectors(v[2], v[0]));
      const area = face.length() / 2;
      if (!(area > 0)) continue;
      for (let k = 0; k < 3; k++) {
        n[k].fromBufferAttribute(normals, ids[k]).applyMatrix3(normalMatrix);
        c[k].fromBufferAttribute(color, ids[k]);
      }
      touched = true;
      for (owed += area * 70; owed > 1; owed--) {
        let a = rng(), b = rng();
        if (a + b > 1) { a = 1 - a; b = 1 - b; }
        const w = [1 - a - b, a, b];
        p.set(0, 0, 0); normal.set(0, 0, 0); tint.setRGB(0, 0, 0);
        for (let k = 0; k < 3; k++) { p.addScaledVector(v[k], w[k]); normal.addScaledVector(n[k], w[k]); tint.r += c[k].r * w[k]; tint.g += c[k].g * w[k]; tint.b += c[k].b * w[k]; }
        normal.normalize();
        // Half of the sprigs lie on the surface, half stick out and break the outline.
        const turn = rng() * Math.PI * 2, tilt = rng() < 0.5 ? 0.25 : 0.95;
        across.set(Math.cos(turn), Math.sin(turn) * 0.6, Math.sin(turn)).cross(normal).normalize();
        up.crossVectors(normal, across).addScaledVector(normal, tilt).normalize();
        const size = 0.21 + 0.15 * rng(), lift = 0.02 + 0.05 * rng(), art = Math.floor(rng() * 4), light = 1.18 + 0.4 * rng();
        const key = `${Math.floor(p.x / 22)},${Math.floor(p.z / 22)}`;
        if (!cells.has(key)) cells.set(key, { position: [], normal: [], uv: [], color: [], index: [] });
        const out = cells.get(key), first = out.position.length / 3;
        for (const [u, q] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          out.position.push(...['x', 'y', 'z'].map((k) => p[k] + normal[k] * lift + across[k] * (u - 0.5) * size + up[k] * (q - 0.4) * size - (k === 'x' ? origin.x : k === 'y' ? origin.y : origin.z)));
          out.normal.push(normal.x, normal.y, normal.z);
          out.uv.push((art % 2 + u) / 2, ((art >> 1) + q) / 2);
          out.color.push(tint.r * light, tint.g * light, tint.b * light);
        }
        out.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
        sprigs++;
      }
      for (const id of ids) { core.setXYZ(id, color.getX(id) * 0.62, color.getY(id) * 0.66, color.getZ(id) * 0.7); }
    }
    if (!touched) continue;
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setAttribute('color', core);
  }
  for (const out of cells.values()) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(out[name], size));
    geometry.setIndex(out.index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'lab-leaves';
    mesh.castShadow = false; // the clump underneath already casts it
    mesh.receiveShadow = true;
    mesh.userData.noDecal = true;
    ctx.noOutline(mesh);
    root.add(mesh);
  }
  return { sprigs, cells: cells.size };
}

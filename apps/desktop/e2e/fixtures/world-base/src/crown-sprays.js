import * as THREE from 'three';

// Break up the smooth outer shell of the close LOD with small fans of leaves.
// They share its vertex layout, instancing, lighting mask and depth pass.
export function leafFans(surface, random) {
  const { position, normal, color } = surface.attributes;
  const points = [], normals = [], colors = [], indices = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3(), cross = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i).normalize();
    if (Math.abs(n.y) > 0.92 || random() > 0.52) continue;
    p.fromBufferAttribute(position, i).addScaledVector(n, -0.045);
    cross.crossVectors(up, n).normalize();
    const lift = random() * 0.38 - 0.21;
    const size = 0.12 + random() * 0.19;
    for (let j = -1; j <= 1; j++) {
      const a = points.length / 3, length = size * (j === 0 ? 1 : 0.74);
      const dir = n.clone().addScaledVector(cross, 0.75 * j).addScaledVector(up, lift).normalize();
      const blade = new THREE.Vector3().crossVectors(up, dir).normalize();
      const face = dir.clone().addScaledVector(up, random() * 0.95).normalize();
      for (const [t, width] of [[0, 0], [0.47, -0.24], [1, 0], [0.62, 0.22]]) {
        const v = p.clone().addScaledVector(dir, length * t).addScaledVector(blade, length * width);
        points.push(v.x, v.y - 0.062 * t * t, v.z);
        normals.push(face.x, face.y, face.z);
        colors.push(color.getX(i), color.getY(i), color.getZ(i));
      }
      // Both sides, without switching the whole tree to a double-sided material.
      indices.push(a, a + 1, a + 2, a, a + 2, a + 3, a + 2, a + 1, a, a + 3, a + 2, a);
    }
  }
  const fans = new THREE.BufferGeometry();
  fans.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  fans.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  fans.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  fans.setAttribute('stationCrown', new THREE.Uint8BufferAttribute(new Uint8Array(points.length / 3).fill(1), 1));
  fans.setIndex(indices);
  return fans;
}

// A repeating wash of overlapping leaf-shaped daubs. Mipmapping filters the
// pattern before the distant canopy is reduced to a few pixels.
export function leafWash(random) {
  const size = 128, pixels = new Uint8Array(size * size).fill(96);
  for (let i = 0; i < 670; i++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size);
    const a = random() * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const radius = 2 + 4 * random(), value = Math.round(255 * random());
    for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) {
      const u = c * dx - s * dy, v = s * dx + c * dy;
      if (u * u + 3 * v * v < radius * radius)
        pixels[((y + dy + size) % size) * size + (x + dx + size) % size] = value;
    }
  }
  // Pack a second, seamless wash in the same sampler. The grove UVs follow
  // the limb length, so long ridges taper and turn at the forks.
  const packed = new Uint8Array(2 * pixels.length);
  for (let i = 0; i < pixels.length; ++i) {
    packed[2 * i] = pixels[i];
    packed[2 * i + 1] = 128;
  }
  for (let i = 0; i < 220; ++i) {
    const x = random() * size, y = Math.floor(random() * size);
    const radius = 6 + Math.floor(random() * 29), width = .55 + 2.8 * random() ** 2;
    const value = Math.round(40 + 168 * random()), lean = random() * 5 - 2.5;
    for (let k = -radius; k <= radius; ++k) {
      const t = k / radius, half = width * (1 - t * t);
      const centre = x + lean * t + .72 * Math.sin(4 * t + x);
      for (let j = Math.ceil(centre - half); j <= centre + half; ++j) {
        const index = ((y + k + size) % size) * size + (j + size) % size;
        packed[2 * index + 1] = value;
      }
    }
  }
  const map = new THREE.DataTexture(packed, size, size, THREE.RGFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Run node build-canopy.cjs here with Node 22.13+. Metres, Y up, colours linear.
// Each fork carries two distinct clusters. The same skeleton, cluster centres,
// sky occluders and colour seeds are sampled at both mesh resolutions.
const fs = require('node:fs');
const path = require('node:path');
const { Vector3 } = require('../../../upstream/petalwake/vendor/three/build/three.core.js');
const vec = (...args) => new Vector3(...args);
const up = vec(0, 1, 0);
const circle = a => vec(Math.cos(a), 0, Math.sin(a));
const tau = Math.PI * 2;
function seed(value) {
  return () => ((value = Math.imul(value, 1664525) + 1013904223 >>> 0) / 4294967296);
}

const trees = {
  a: {
    // Open spreading crown, one low reaching limb.
    stem: [[0, 0, 0, .39], [-.04, .47, .03, .25], [.08, 1.42, .01, .202],
      [.17, 2.13, -.04, .179], [-.12, 3.05, .13, .146], [-.14, 4.22, -.03, .104],
      [.24, 5.18, -.15, .078], [.07, 6.19, .12, .04]],
    // Stem joint, outer and inner leaf masses [x, y, z, radius, halfHeight].
    forks: [
      [2, [-1.72, 3.59, .28, .86, .51], [-1.33, 4.10, -.52, .91, .62]],
      [3, [1.22, 4.05, -1.24, .87, .54], [1.68, 4.58, -.31, .89, .55]],
      [3, [.09, 4.45, 1.46, .94, .65], [.84, 4.92, 1.08, .98, .65]],
      [4, [-.48, 5.02, -1.39, .96, .59], [.52, 5.38, -.66, 1.13, .71]],
      [4, [-1.31, 5.31, .61, 1.06, .61], [-.88, 5.97, -.19, .89, .64]],
      [5, [1.39, 5.64, .31, .92, .57], [.51, 5.89, .96, .89, .67]]
    ],
    leader: [.07, 6.19, .12, 1.18, .803]
  },
  b: {
    // More upright, wind-trained leader and staggered side branches.
    stem: [[0, 0, 0, .36], [.04, .46, -.04, .236], [-.15, 1.54, -.05, .2],
      [-.25, 2.61, .13, .181], [.06, 3.37, .16, .135], [.38, 4.56, .04, .115],
      [.25, 5.71, -.18, .082], [.59, 6.61, -.08, .04]],
    forks: [
      [2, [.97, 3.32, 1.24, .87, .51], [1.66, 3.84, .44, .84, .59]],
      [3, [-1.21, 4.17, -1.19, .91, .51], [-1.59, 4.66, -.19, .95, .62]],
      [3, [1.18, 4.78, -1.18, .89, .62], [.27, 5.27, -1.34, 1.04, .65]],
      [4, [-.9, 4.96, 1.12, 1.06, .64], [.04, 5.54, .98, 1.06, .68]],
      [5, [1.55, 5.44, .43, .92, .62], [1.11, 6.11, -.57, .96, .59]],
      [5, [-.89, 5.89, -.48, 1.02, .6], [-.33, 6.46, .26, .93, .68]]
    ],
    leader: [.59, 6.61, -.08, 1.14, .772]
  }
};

// Bake sky visibility against inscribed ellipsoids. In unit-sphere space the
// squared distance from the ray to its closest point is |p|² - (p.d)² / |d|².
const sky = Array.from({ length: 48 }, (_, i) => {
  const y = (i + .5) / 48;
  return circle(i * 2.399963).multiplyScalar(Math.sqrt(1 - y * y)).setY(y);
});
function skyBake(boughs) {
  const proxies = boughs.map(([x, y, z, r, h]) => {
    const scale = vec(.8 * r, .78 * h, .73 * r);
    return { centre: vec(x, y, z), scale, rays: sky.map(d => d.clone().divide(scale).normalize()) };
  });
  return point => {
    const blocked = new Uint8Array(sky.length);
    for (const { centre, scale, rays } of proxies) {
      const p = point.clone().sub(centre).divide(scale);
      if (p.y > 1) continue;
      const limit = p.lengthSq() - 1;
      if (limit <= 0) return 0;
      for (let i = 0; i < rays.length; ++i) {
        const along = p.dot(rays[i]);
        if (along < 0 && along * along > limit) blocked[i] = 1;
      }
    }
    return 1 - blocked.reduce((a, b) => a + b) / sky.length;
  };
}

function part() {
  const positions = [], normals = [], colours = [], indices = [], uv = [];
  return {
    positions, normals, colours, indices, uv,
    add(point, normal, colour, u = 0, v = 0) {
      positions.push(...point);
      uv.push(u, v);
      normals.push(...normal.normalize());
      colours.push(...colour.map(v => Math.round(255 * Math.min(1, v))), 255);
      return positions.length / 3 - 1;
    },
    bridge(a, b, n, seam = false) {
      for (let i = 0; i < n; ++i) {
        const j = seam ? i + 1 : (i + 1) % n;
        indices.push(a + i, b + i, a + j, a + j, b + i, b + j);
      }
    }
  };
}

function wood(tree, far, bake) {
  const mesh = part();
  // Transport a radial frame along each bough, with a slight twist in the grain.
  function limb(points, radii, sides, phase) {
    let u = circle(phase), distance = 0;
    for (let k = 0; k < points.length; ++k) {
      if (k) distance += points[k].distanceTo(points[k - 1]);
      const axis = (points[k + 1] ?? points[k]).clone().sub(points[k - 1] ?? points[k]).normalize();
      if (Math.abs(u.dot(axis)) > .97) u = up.clone();
      const v = u.clone().cross(axis).normalize();
      u = axis.clone().cross(v);
      const start = mesh.positions.length / 3;
      // Collapse the far twig end to one point under the foliage.
      if (radii[k] === 0) {
        const end = mesh.add(points[k], axis, [.115, .067, .052], .5, distance / 2);
        for (let i = 0; i < sides; ++i)
          mesh.indices.push(start - sides - 1 + i, end, start - sides + i);
        break;
      }
      for (let i = 0; i <= sides; ++i) {
        const angle = tau * i / sides + k * .091;
        const radial = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        const flute = Math.sin(3 * angle + phase) * .65 + Math.cos(5 * angle - phase) * .35;
        const p = points[k].clone().addScaledVector(radial, radii[k] * (1 + flute * (k ? .066 : .18)));
        if (points[k].y === 0) p.y = 0;
        const light = (.62 + .55 * bake(p)) * (1 + .23 * flute + .18 * radial.y);
        const base = Math.min(1, .48 + p.y * .86);
        mesh.add(p, radial, [.254 * light * base, .141 * light * base, .098 * light], i / sides, distance / 2);
      }
      if (k) mesh.bridge(start - sides - 1, start, sides, true);
    }
  }
  const stem = tree.stem.map(p => vec(...p));
  const radii = tree.stem.map(p => p[3]);
  if (far) limb([stem[0], ...stem.slice(2)], [.32, ...radii.slice(2)], 4, .7);
  else limb(stem, radii, 10, .7);
  tree.forks.forEach(([joint, a, b], i) => {
    const origin = stem[joint], end = vec(...a), second = vec(...b);
    const fork = end.clone().lerp(second, .4).lerp(origin, .42);
    fork.y -= .22;
    const elbow = origin.clone().lerp(fork, .48).lerp(stem[joint + 1], .25);
    const tip = fork.clone().lerp(end, .56);
    tip.y -= .22;
    const radius = .131 - joint * .011;
    if (far) {
      limb([origin, fork, end], [radius, .091, 0], 3, i);
      limb([fork, second], [.078, 0], 3, i);
    } else {
      limb([origin, elbow, fork, tip, end], [radius, radius * .86, .074, .044, .013], 5, i);
      const bend = fork.clone().lerp(second, .6);
      bend.y -= .16;
      limb([fork, bend, second], [.066, .039, .013], 4, i);
      const sprig = tip.clone().lerp(end, .24);
      limb([sprig, end.clone().lerp(second, .26)], [.027, .007], 3, i);
    }
  });
  return mesh;
}

function foliage(tree, far, bake) {
  const mesh = part();
  function cluster([x, y, z, r, h], index) {
    const rng = seed(index * 31281 + 4217);
    const phase = rng() * tau, centre = vec(x, y, z), warmth = rng();
    const tilt = circle(phase).multiplyScalar(.175);
    function vertex(p, n) {
      const exposure = bake(p);
      const value = (.38 + .62 * exposure) * (.77 + .23 * n.y) * (.9 + .19 * warmth);
      return mesh.add(p, n, [(.136 + .16 * warmth) * value, .54 * value, .116 * value + .021]);
    }
    // Uneven scalloped edge and a shallow skirt, with smaller secondary
    // domes growing out of the shoulders of each main mass.
    function lobe(origin, radius, height, count, small) {
      const bottom = vertex(origin.clone().setY(origin.y - height), vec(0, -1, 0));
      const top = vertex(origin.clone().setY(origin.y + height), up.clone());
      const rings = small ? [[0, 1]] : [[-.46, .76], [.02, 1], [.59, .79]];
      const rim = [];
      let start;
      for (const [elevation, breadth] of rings) {
        start = mesh.positions.length / 3;
        for (let i = 0; i < count; ++i) {
          const angle = phase + tau * i / count;
          const d = circle(angle);
          const spread = breadth * (.94 + .108 * Math.sin(3 * angle + phase) + rng() * .12);
          const dy = elevation + tilt.dot(d) + (rng() - .5) * .36;
          const p = origin.clone().addScaledVector(vec(d.x, 0, .9 * d.z), radius * spread);
          p.y += height * dy;
          const n = d.clone().setY(1.53 * elevation + .13 + (rng() - .5) * .36).normalize();
          vertex(p, n);
          if (Math.abs(elevation) < .1) rim.push({ p, d });
        }
        if (start > bottom + 2) mesh.bridge(start - count, start, count);
      }
      for (let i = 0; i < count; ++i) {
        const j = (i + 1) % count;
        mesh.indices.push(bottom, bottom + 2 + i, bottom + 2 + j, top, start + j, start + i);
      }
      return rim;
    }
    if (far) {
      // Offset the lower and upper shoulders to soften the silhouette at
      // grazing angles. The lower rim has a broad, shaded underside.
      const start = mesh.positions.length / 3;
      for (let j = 0; j < 2; ++j) {
        for (let i = 0; i < 4; ++i) {
          const d = circle(phase + i * tau / 4 + .72 * j);
          const p = centre.clone().addScaledVector(vec(d.x, 0, .9 * d.z), r * (1.04 - .03 * j));
          p.y += h * ((j ? .44 : -.69) + tilt.dot(d) + (rng() - .5) * .48);
          vertex(p, d.setY(j ? .66 : -.88).normalize());
        }
      }
      const top = vertex(centre.clone().setY(y + h), up.clone());
      mesh.bridge(start, start + 4, 4);
      mesh.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      for (let i = 0; i < 4; ++i)
        mesh.indices.push(top, start + 4 + (i + 1) % 4, start + 4 + i);
      return;
    }
    const rim = lobe(centre, r, h, 8, false);
    for (const i of [1, 5]) {
      const shoulder = rim[i].p.clone().lerp(centre, .23);
      shoulder.y += h * (rng() * .7 - .28);
      lobe(shoulder, r * (.39 + .13 * rng()), h * .58, 6, true);
    }
    for (const i of [0, 3, 4, 7]) {
      const { p, d } = rim[i], tangent = d.clone().cross(up);
      const base = p.clone().lerp(centre, .12);
      // Alternate two spreading sprays and two pendulous sprays per cluster.
      const hanging = i === (index % 2 ? 0 : 4) || i === (index % 3 ? 7 : 3);
      const swing = hanging ? -.62 - .83 * rng() : rng() * .9 - .43;
      for (const j of [-1, 0, 1]) {
        const length = r * (.23 + rng() * .18) * (j === 0 ? 1.2 : 1) * (hanging ? 1.32 : 1);
        const dir = d.clone().addScaledVector(tangent, j * .65).setY(swing + rng() * .48 - .18).normalize();
        const n = dir.clone().addScaledVector(up, .34 + rng() * .45).normalize();
        const a = vertex(base, n);
        for (const [t, width] of [[.46, -.24], [1, 0], [.68, .22]]) {
          const q = base.clone().addScaledVector(dir, length * t).addScaledVector(tangent, width * length);
          q.y -= .075 * t * t;
          vertex(q, n);
        }
        mesh.indices.push(a, a + 1, a + 2, a, a + 2, a + 3, a + 2, a + 1, a, a + 3, a + 2, a);
      }
    }
  }
  [...tree.forks.flatMap(([, a, b]) => [a, b]), tree.leader].forEach(cluster);
  return mesh;
}

// GLB with one primitive per part. The scatter loader merges both parts for
// instancing; node extras keep the toon mask independent of the bark colours.
function writeModel(file, bark, leaves) {
  const doc = {
    asset: { version: '2.0', generator: 'X-51 canopy-grove' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, name: 'Wood' }, { mesh: 1, name: 'Foliage', extras: { stationCrown: true } }],
    meshes: [], bufferViews: [], accessors: [], buffers: []
  };
  let length = 0;
  const chunks = [];
  function add(values, width, componentType, range) {
    const bytes = Buffer.from(values.buffer);
    const bufferView = doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length }) - 1;
    const pad = (4 - bytes.length % 4) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    length += bytes.length + pad;
    return doc.accessors.push({
      bufferView, componentType, count: values.length / width, type: width === 1 ? 'SCALAR' : 'VEC' + width, ...range
    }) - 1;
  }
  for (const mesh of [bark, leaves]) {
    const positions = new Float32Array(mesh.positions);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    const attributes = {
      POSITION: add(positions, 3, 5126, { min, max }),
      NORMAL: add(new Float32Array(mesh.normals), 3, 5126),
      TEXCOORD_0: add(new Float32Array(mesh.uv), 2, 5126),
      COLOR_0: add(new Uint8Array(mesh.colours), 4, 5121, { normalized: true })
    };
    const indices = add(new Uint16Array(mesh.indices), 1, 5123);
    doc.meshes.push({ primitives: [{ attributes, indices }] });
  }
  doc.buffers.push({ byteLength: length });
  const json = JSON.stringify(doc);
  const data = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const header = words => Buffer.from(new Uint32Array(words).buffer);
  const bytes = Buffer.concat([
    header([0x46546c67, 2, 28 + data.length + length, data.length, 0x4e4f534a]),
    data, header([length, 0x004e4942]), ...chunks
  ]);
  fs.writeFileSync(path.join(__dirname, file), bytes);
  console.log(file, (bark.indices.length + leaves.indices.length) / 3, 'triangles,', bytes.length, 'bytes');
}

for (const [name, tree] of Object.entries(trees)) {
  const bake = skyBake([...tree.forks.flatMap(([, a, b]) => [a, b]), tree.leader]);
  for (const far of [false, true]) {
    const leaves = foliage(tree, far, bake);
    // Keep the original clearance radius, including outlying leaf tips.
    for (let i = 0; i < leaves.positions.length; i += 3) {
      const p = leaves.positions, radius = Math.hypot(p[i], p[i + 2]);
      if (radius > 2.3) {
        const scale = (2.3 + .3 * Math.tanh((radius - 2.3) / .3)) / radius;
        p[i] *= scale;
        p[i + 2] *= scale;
      }
    }
    writeModel(`canopy-${name}${far ? '-far' : ''}.glb`, wood(tree, far, bake), leaves);
  }
}

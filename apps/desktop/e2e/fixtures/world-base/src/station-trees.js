import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// SEBB-7 has already been folded into the residential foliage bin. Identify just
// its three consecutive lobes by their isolated canopy envelope and topology.
function splitOlive(houses, material, tips) {
  const source = [V(48.051, 4.290, 81.764), V(47.875, 4.340, 81.453), V(48.427, 4.068, 81.818)];
  const sizes = [V(.38, .34, .39), V(.39, .32, .38), V(.38, .31, .39)];
  const q = V(), indices = [];
  for (const mesh of houses.children) {
    if (mesh.material !== material) continue;
    const { position, normal } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      if (x < 47.398 || x > 48.949) continue;
      const y = position.getY(i), z = position.getZ(i);
      if (y >= 3.643 && y <= 4.820 && z >= 80.949 && z <= 82.399) indices.push(i);
    }
    if (!indices.length) continue;
    if (indices.length !== 176 || indices[175] - indices[0] !== 175 ||
        q.fromBufferAttribute(position, indices[0]).distanceTo(V(48.276, 4.582, 81.419)) > .002) {
      throw new Error('Unexpected SEBB-7 olive geometry');
    }
    indices.forEach((i, j) => {
      const k = j < 92 ? 0 : j < 134 ? 1 : 2;
      q.fromBufferAttribute(position, i).sub(source[k]).multiply(sizes[k]).add(tips[k]);
      position.setXYZ(i, q.x, q.y, q.z);
      q.fromBufferAttribute(normal, i).divide(sizes[k]).normalize();
      normal.setXYZ(i, q.x, q.y, q.z);
    });
    // All points stay inside the old bounds. No other bin is touched.
    return;
  }
  throw new Error('Missing SEBB-7 olive');
}

// GB appends each part as an indexed run. Match both rims and the original
// cylinder's complete triangle pattern, without touching nearby wall faces.
function unbatchTrunk(houses, material) {
  const pattern = new THREE.CylinderGeometry(1, 1, 1, 6).index.array;
  for (const m of houses.children) {
    if (m.material !== material || !m.castShadow) continue;
    const g = m.geometry, p = g.attributes.position, index = g.index.array;
    for (let v = 0; v + 39 < p.count; v++) {
      if (Math.abs(p.getX(v) - 47.97865) > .0001 ||
          V().fromBufferAttribute(p, v).distanceTo(V(47.97865, 3.85063, 81.76945)) > .001 ||
          V().fromBufferAttribute(p, v + 7).distanceTo(V(47.93933, 2.01727, 81.69126)) > .001) continue;
      const start = index.indexOf(v);
      if (start < 0 || !pattern.every((n, j) => index[start + j] === v + n)) continue;
      index.copyWithin(start, start + pattern.length);
      g.setIndex(new THREE.BufferAttribute(index.subarray(0, index.length - pattern.length), 1));
      return;
    }
  }
  throw new Error('Missing SEBB-7 trunk');
}

// Branch collars and outward facing leaf sprays share the painted house
// material. A dedicated seed never consumes the park or residential RNG.
function sapling(ctx, material, kind) {
  const olive = kind === 'olive', r = ctx.rng('station-' + kind);
  const P = [], N = [], C = [], I = [];
  const bark = new THREE.Color(olive ? '#907965' : '#82664e');
  const shadow = new THREE.Color(olive ? '#647d5b' : '#4e8752');
  const sun = new THREE.Color(olive ? '#c2ce8d' : '#cce882');
  function vertex(p, n, color, gain) {
    P.push(p.x, p.y, p.z); N.push(n.x, n.y, n.z);
    C.push(color.r * gain, color.g * gain, color.b * gain);
  }

  // Rings follow the joint path; the lobed foot tapers into the rising stem.
  function bough(points, radii, sides = 7) {
    const base = P.length / 3;
    const seam = V(0, 0, 1);
    const bole = sides > 10;
    const woody = bole || radii[0] >= .035;
    const path = woody && new THREE.CatmullRomCurve3(points);
    const segments = (points.length - 1) * (woody ? 4 : 1);
    const around = woody ? 4 * sides : sides;
    // Only sample the authored sectors. Refining the stem must not
    // change the seeded distribution of the attached twigs or leaves.
    const pigments = woody && points.map(() => Array.from({ length: sides }, () => r()));
    for (let step = 0; step <= segments; step++) {
      const at = step * (points.length - 1) / segments;
      const i = Math.floor(at), next = Math.min(i + 1, points.length - 1);
      const p = woody ? path.getPoint(step / segments) : points[i];
      const axis = woody ? path.getTangent(step / segments) :
        points[next].clone().sub(points[Math.max(0, i - 1)]).normalize();
      const radius = THREE.MathUtils.lerp(radii[i], radii[next], at - i);
      if (Math.abs(axis.dot(seam)) > .99) seam.set(1, 0, 0);
      const u = V().crossVectors(axis, seam).normalize();
      seam.crossVectors(u, axis).normalize();
      for (let j = 0; j < around; j++) {
        const t = 2 * Math.PI * j / around;
        const n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(seam, Math.sin(t));
        const relief = Math.cos(5 * t + .42 * at);
        const flare = bole ? 1 - THREE.MathUtils.smoothstep(at, 1, 2) : 0;
        let thick = radius * (1 + relief * (.043 + .097 * flare));
        let tint;
        let grainNormal = n;
        if (woody) {
          const y = p.y - points[0].y, sector = Math.floor(j / 4);
          const pigment = THREE.MathUtils.lerp(pigments[i][sector], pigments[next][sector], at - i);
          const ridge = Math.cos(9 * t + 1.7 * Math.sin(2 * t + 3 * y) + .8 * Math.sin(t - 6 * y));
          const score = Math.cos(17 * t - 1.4 * Math.sin(5 * y + 3 * t) + 1.7 * relief);
          const furrow = Math.max(0, ridge - .49) * (1.24 - .61 * pigment);
          thick *= 1 - .071 * furrow + .015 * score * THREE.MathUtils.smoothstep(y, .16, .29);
          const strip = THREE.MathUtils.smoothstep(pigment + .17 * score - .37 * furrow, .59, .88);
          tint = .66 + .29 * pigment + .18 * relief - .57 * furrow + .12 * score + .43 * strip;
          // The side of a groove turns away from the sun. Vary its normal
          // across the ring while keeping the narrow joints smooth.
          const slope = Math.sin(9 * t + 1.7 * Math.sin(2 * t + 3 * y) + .8 * Math.sin(t - 6 * y));
          const roll = -.22 * slope * THREE.MathUtils.smoothstep(ridge, .24, .71);
          grainNormal = n.clone().addScaledVector(u, -Math.sin(t) * roll)
            .addScaledVector(seam, Math.cos(t) * roll).normalize();
        } else tint = .86 + relief * .12 + .15 * r();
        vertex(p.clone().addScaledVector(n, thick), grainNormal, bark, Math.max(.16, tint));
        if (!step) continue;
        const a = base + (step - 1) * around + j, b = base + (step - 1) * around + (j + 1) % around;
        I.push(a, a+around, b, b, a+around, b+around);
      }
    }
    if (sides > 3) {
      const end = P.length / 3 - around;
      for (let j = 1; j < around - 1; j++) I.push(end, end + j + 1, end + j);
    }
  }

  // A short midrib in relief. Two separately lit flanks with visible backs
  // avoid the edge-on holes of a single-sided card under the canopy.
  function leaf(start, angle, pitch, len, color) {
    const d = V(Math.cos(angle), pitch, Math.sin(angle)).normalize();
    const across = V(-Math.sin(angle), r() * .85 - .42, Math.cos(angle)).normalize();
    const normal = V().crossVectors(across, d).normalize();
    const h = normal.clone().lerp(V(0, 1, 0), .38).normalize();
    // A high shoulder opens towards the tip, then droops below the midrib.
    const width = len * (olive ? .245 : .33);
    const base = P.length / 3;
    vertex(start, h, color, .78);
    for (const t of [.29, .66]) {
      const q = start.clone().addScaledVector(d, t * len);
      q.y += len * (.52 * t - .74 * t * t);
      const w = width * (t < .5 ? .84 : 1.);
      vertex(q.clone().addScaledVector(across, w), h.clone().addScaledVector(across, .26).normalize(), color, 1.02);
      vertex(q.clone().addScaledVector(normal, len * .092), h, color, 1.12);
      vertex(q.clone().addScaledVector(across, -w), h.clone().addScaledVector(across, -.26).normalize(), color, .88);
    }
    const tip = start.clone().addScaledVector(d, len);
    tip.y -= len * .28;
    vertex(tip, h, color, 1.01);
    for (const [i,j,k] of [[0,1,2],[0,2,3],[1,4,2],[2,4,5],[2,5,3],[3,5,6],[4,7,5],[5,7,6]]) {
      I.push(base+i,base+j,base+k,base+k,base+j,base+i);
    }
  }

  function plume(parent, p, radii, count, phase) {
    // All twigs start inside their parent. Keep the leaf band near the tips.
    const socket = p.clone().lerp(parent, .05);
    for (let j = 0; j < count; j++) {
      const t = j * 2.39996 + phase + r() * .25;
      const y = .91 - 1.76 * (j + .18) / count;
      const lateral = Math.sqrt(1 - y*y);
      const axis = V(Math.cos(t) * lateral, y, Math.sin(t) * lateral).multiply(radii);
      const reach = .57 + .22 * r() + .091 * Math.cos(t * 3 + phase);
      const head = p.clone().addScaledVector(axis, reach);
      const leafSpan = 1 - (count > 16 ? .30 : .03) / reach;
      bough([socket, head], [olive ? .005 : .009, .002], 3);
      const color = shadow.clone().lerp(sun, .45 + .32 * y + .21 * (r() - .5));
      const length = (.23 + r() * .14) * radii.x * (count <= 16 ? 1.44 : 1);
      for (let k = -1; k <= 1; k++) {
        const angle = t + k * (.62 + r() * .5);
        const from = head.clone().lerp(socket, .28 * leafSpan * Math.abs(k));
        leaf(from, angle, .42 * y + .91 * r() - .38, length * (k ? .93 : 1.06), color);
        if (k && (count <= 16 || (j + k) % 3 === 0)) {
          const inner = head.clone().lerp(socket, .5032 * leafSpan);
          leaf(inner, angle + k * .75, .46 * y - .34, length * .83, color);
        }
      }
    }
  }
  function finish() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(I);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'station-' + kind + '-branches';
    ctx.addStatic(mesh);
  }

  // Four low shrubs behind the SEBB-7 wall. Buds emerge from the existing
  // upper faces, leaving the kerb, parking apron and ground contacts alone.
  function dressHedge(houses, foliage) {
    const cool = new THREE.Color('#456744');
    const trailing = [];
    for (const mesh of houses.children) {
      if (mesh.material !== foliage) continue;
      const { position, normal, color } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i);
        if (x < 45.30 || x > 45.92 || z < 79.35 || z > 83.16) continue;
        const y = position.getY(i);
        if (y < 2.21 || y > 2.79) continue;
        const n = V().fromBufferAttribute(normal, i);
        const end = z < 79.54, wall = x < 45.45;
        const crest = n.y > .82 && !end && !wall;
        const patch = Math.sin(10 * z - 3 * x) * .5 + .5;
        if (crest && r() < .25 + .52 * patch) continue;
        if (!end && !crest && (n.y < .25 || (n.z > .55 && !wall))) continue;

        // Recess the exposed face behind its trailing tips. The lower ring,
        // flower sockets and original footprint remain fixed.
        const p = V(x, y, z);
        if (end && z < 79.5) {
          p.z += (79.5 - z) * .76;
          position.setZ(i, p.z);
          const folded = V(n.x, n.y, n.z / .24).normalize();
          normal.setXYZ(i, folded.x, folded.y, folded.z);
        }
        const tint = new THREE.Color().fromBufferAttribute(color, i);
        const recess = tint.clone().lerp(cool, (.12 + .37 * patch) * (crest ? .6 : 1));
        color.setXYZ(i, recess.r, recess.g, recess.b);
        const start = p.clone().addScaledVector(n, -.036);
        const length = (end ? .086 : wall ? .12 : .104) + .035 * r() + (crest ? .025 : 0);
        const head = p.clone().addScaledVector(n, crest ? .026 + .04 * r() : .046 + .025 * r());
        if (end) head.z = Math.max(79.412, Math.min(head.z, z + .02));
        if (wall) {
          head.x = Math.max(head.x, 45.326);
          head.y += .018 + .043 * patch;
        }
        if (end && y > 2.25 && z < 79.49) trailing.push({ head, tint });
        bough([start, head], [.007,.003], 4);
        const direction = Math.atan2(n.z, n.x);
        const count = end ? 7 : crest ? 3 : wall ? 7 : 5;
        for (let k = 0; k < count; k++) {
          const tip = head.clone().lerp(start, .07 * k);
          const shade = tint.clone().lerp(k < 2 ? sun : shadow, .22 + .32 * r());
          const pitch = (crest ? .68 : end ? -.23 : wall ? .60 : .30) + .36 * r() - k * .19;
          let angle = direction + 2.4 * k + .55 * r();
          if (end && tip.x < 45.40) angle = .08 + .64 * r();
          else if (end) angle = (k % 2 ? Math.PI : 0) + .23 * (r() - .5);
          else if (wall) angle = (k % 2 ? 1 : -1) * (1.46 + .24 * r());
          leaf(tip, angle, pitch, length * (.73 + .41 * r()), shade);
        }
        if ((z < 80.31 || (z > 81.4 && z < 82.25)) && n.y > .5 && r() < .18) {
          const pink = new THREE.Color(r() < .5 ? '#ee93ab' : '#f6c9c4');
          for (let k = 0; k < 5; k++) leaf(head, direction + k * 1.257, .71, .052, pink);
        }
      }
    }
    // Short, off-centre side shoots trail down the entry face.
    for (const { head, tint } of trailing) {
      const side = head.x < 45.4 ? 1 : -1;
      const tip = head.clone().add(V(side * (.052 + .035 * r()), -.036 - .05 * r(), .003));
      bough([head, tip], [.004,.002], 4);
      for (let j = 0; j < 4; j++) {
        const angle = (j % 2 ? 0 : Math.PI) + .14 * (r() - .5);
        leaf(tip, angle, -.3 * j + .25 * r(), .078 + .043 * r(), tint.clone().lerp(shadow, .3 * r()));
      }
    }
    // Keep the blush sparse on the end nearest the gate.
    for (const { head } of trailing) {
      if (head.y < 2.46 || head.x < 45.46) continue;
      const petal = new THREE.Color(head.x > 45.7 ? '#e980a1' : '#f0b8b8');
      for (let k = 0; k < 5; k++) leaf(head, k * 1.257, .64, .039, petal);
    }
    if (P.length) finish();
  }
  return { bough, plume, finish, dressHedge };
}

export function refineStationTrees(ctx) {
  const root = ctx.staticRoot;
  const { M } = ctx.services.houses.buildContext;
  const houses = root.getObjectByName('houses');
  unbatchTrunk(houses, M.plain);
  const tips = [V(48.080, 4.529, 81.673), V(47.779, 4.210, 81.310), V(48.569, 3.895, 81.980)];
  splitOlive(houses, M.foliage, tips);
  const olive = sapling(ctx, M.plain, 'olive');
  const stem = [V(48.051, 2.017, 81.691), V(48.051, 2.153, 81.697), V(48.036, 2.306, 81.702),
    V(48.023, 2.54, 81.718), V(48.053, 2.89, 81.751), V(48.045, 3.09, 81.737),
    V(48.061, 3.24, 81.743), V(48.041, 3.42, 81.751), V(48.079, 3.73, 81.69),
    V(48.14, 4.07, 81.69), tips[0]];
  olive.bough(stem, [.149,.143,.111,.095,.081,.085,.076,.066,.056,.041,.015], 14);
  const left = V(47.84, 3.74, 81.55), right = V(48.28, 3.61, 81.84);
  olive.bough([stem[6], V(47.95,3.48,81.70), left, tips[1]], [.062,.047,.031,.012]);
  olive.bough([stem[5], V(48.13,3.30,81.82), right, tips[2]], [.058,.041,.032,.012]);
  olive.plume(stem[9], tips[0], V(.38,.29,.39), 54, 2.7);
  olive.plume(left, tips[1], V(.32,.24,.30), 47, .8);
  olive.plume(right, tips[2], V(.33,.225,.35), 46, 1.4);
  function sprig(tree, joint, side, radius, size, phase) {
    tree.bough([joint,side], [radius,.006], 5);
    tree.plume(joint, side, V(size, size*.72, size*.89), 13, phase);
  }
  sprig(olive, stem[9], V(48.41,4.31,81.46), .022,.23,0);
  sprig(olive, left, V(47.71,3.94,81.72), .019,.20,1);
  sprig(olive, right, V(48.34,3.79,82.125), .022,.18,2);
  sprig(olive, tips[0], V(47.733,4.461,81.943), .016,.184,1);
  sprig(olive, tips[0], V(48.164,4.568,81.268), .018,.178,0);
  olive.finish();

  const maple = sapling(ctx, M.plain, 'maple');
  const park = root.getObjectByName('env-park');
  // bakeColors copies the seven-sided cylinder into plain BufferGeometry.
  // Match its centre and four triangles per side, including both caps.
  const mapleStem = V(91, 1.1, -9.2);
  const trunk = park.children.find(o => o.position.distanceToSquared(mapleStem) < .000001 &&
    o.geometry?.index?.count === 7 * 4 * 3);
  if (!trunk) throw new Error('Missing fourth maple stem');
  trunk.removeFromParent();
  maple.bough([V(91,0,-9.2), V(91,.14,-9.2), V(91.016,.31,-9.19), V(91.036,.89,-9.22),
    V(90.99,1.42,-9.23), V(91,1.90,-9.2), V(91,2.13,-9.2)], [.173,.164,.135,.118,.098,.113,.091], 14);
  const center = V(91, 0, -9.2);
  const crown = park.children.filter(o => o.material === M.foliage &&
    o.position.y > 2.8 && Math.hypot(o.position.x - center.x, o.position.z - center.z) < 1.01);
  if (crown.length !== 9) throw new Error('Unexpected park maple canopy');
  // The three original primary forks pass through these points.
  const anchors = [V(91.175, 2.64, -9.13), V(90.842, 2.64, -9.077), V(91.018, 2.64, -9.393)];
  crown.forEach((m, i) => {
    const a = anchors[[2, 0, 0, 1, 1, 2, 2, 0, 1][i]];
    const top = i === 0 || i >= 7;
    const reach = top ? 1.17 : 1.20;
    const tip = m.position;
    tip.x = center.x + (tip.x - center.x) * reach;
    tip.z = center.z + (tip.z - center.z) * reach;
    tip.y += top ? .16 : .095 * Math.cos(i * 3);
    if (i === 3) tip.add(V(.12, -.10, .17));
    if (i === 4) tip.add(V(-.08, .11, -.14));
    const radii = m.scale.clone().multiply(V(.75, top ? .68 : .54, .72));
    m.scale.multiply(V(.41, top ? .43 : .34, .42));
    m.rotation.set(0.23 * Math.cos(i), i * 2.4, .19 * Math.sin(i));
    const d = tip.clone().sub(a);
    const sign = i % 2 ? 1 : -1;
    const joint = a.clone().lerp(tip, .57).add(V(d.z * .13 * sign, -.10, -d.x * .13 * sign));
    const side = joint.clone().add(V(d.z * .39 * sign, .16, -d.x * .39 * sign));
    maple.bough([a, joint, tip], [top ? .047 : .036,.023,.009]);
    maple.plume(joint, tip, radii, i === 3 || i === 4 ? 40 : 24, i);
    sprig(maple, joint, side, .018, top ? .34 : .30, i);
    if (i === 3) {
      const elbow = V(90.02, 2.47, -8.655);
      maple.bough([joint, elbow], [.024,.021]);
      sprig(maple, elbow, V(89.570, 2.586, -8.73), .016,.29,1);
      sprig(maple, elbow, V(90.332, 2.345, -8.370), .015,.29,0);
    }
    if (i === 4) {
      sprig(maple, tip, V(89.558, 3.08, -9.232), .023,.26,1);
      sprig(maple, joint, V(89.938, 2.335, -9.696), .018,.275,2);
    }
  });
  maple.finish();
  sapling(ctx, M.plain, 'azalea').dressHedge(houses, M.foliage);
}

import * as THREE from 'three';
import { rawOf } from '../upstream/sakuragaoka/src/world/houses/gb.js';

// Right half of the alley sheet. Keep the fibre marks faint so the large
// lit and occluded colour blocks survive at the end of the lane.
export function paintCartons(g) {
  g.fillStyle = '#b9946b';
  g.fillRect(512, 0, 512, 512);
  const face = g.createLinearGradient(0, 8, 0, 264);
  for (const [k, c] of [[0, '#715c51'], [.034, '#dbb581'], [.08, '#c4976c'], [.53, '#d3ac7f'],
    [.81, '#b39476'], [.94, '#948579'], [1, '#655f61']]) face.addColorStop(k, c);
  g.fillStyle = face;
  g.fillRect(512, 0, 512, 270);
  // The short ends and the printed +Z face use separate 240 x 256 regions.
  for (const x of [522, 530, 748, 756, 774, 782, 1000, 1008]) {
    g.fillStyle = '#83624f';
    g.fillRect(x, 5, 2, 263);
    g.fillStyle = '#d9b887';
    g.fillRect(x + 2, 5, 2, 263);
  }
  g.fillStyle = '#deb887';
  g.fillRect(514, 278, 506, 123);
  g.fillStyle = '#9b7754';
  g.fillRect(518, 284, 500, 5);
  for (let i = 0; i < 750; i++) {
    g.fillStyle = i % 3 ? 'rgba(77,57,46,.14)' : 'rgba(255,241,214,.22)';
    g.fillRect(529 + i * 103 % 472, 10 + (i * i * 17 + i) % 380, 1 + i % 7, 2);
  }
  for (let x = 514; x < 1024; x += 12) {
    g.fillStyle = '#684b36';
    g.fillRect(x, 409, 8, 32);
    g.fillStyle = '#e6bd88';
    g.fillRect(x + 7, 409, 3, 32);
  }
  g.fillStyle = '#b98453';
  g.fillRect(512, 450, 512, 62);
  for (const y of [456, 478, 501]) {
    g.fillStyle = '#875a41';
    g.fillRect(512, y, 512, 3);
    g.fillStyle = '#e3b57c';
    g.fillRect(512, y + 3, 512, 2);
  }
  // Keep the surveyed tape, white tag and Japanese handling text at their
  // original fractions of the 96 x 64 house-atlas face. Print only on +Z.
  g.fillStyle = 'rgba(224,200,159,.55)';
  g.fillRect(878, 8, 25, 256);
  g.fillStyle = '#f3ecd8';
  g.fillRect(792, 48, 70, 72);
  g.fillStyle = '#254739';
  g.textAlign = 'left';
  g.font = 'bold 40px "Yu Gothic", Meiryo, sans-serif';
  g.fillText('ワレモノ注意', 787, 232, 150);
  for (const x0 of [548, 943]) {
    g.fillStyle = '#674d40';
    for (const x of [x0 + 8, x0 + 27]) {
      g.fillRect(x - 2, 76, 4, 34);
      for (let j = 0; j < 6; j++) g.fillRect(x - j * 1.5, 62 + j * 3, j * 3 + 1, 3);
    }
    g.fillRect(x0, 114, 35, 5);
  }
}

// A ridged, twisted blade. A narrow pair of columns catches light along
// the midrib. Opposite normals keep the underside cool in the oblique view.
function blade(kind, curl) {
  return rawOf('alley-blade-' + kind + '-' + curl, () => {
    const positions = [], colors = [], indices = [];
    for (const side of [1, -1]) {
      const base = positions.length / 3;
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        const w = .012 + Math.sin(t * Math.PI) ** (kind === 'petal' ? .45 : .78);
        for (const k of [-1, -.045, .045, 1]) {
          const x = w * k * .5;
          const y = kind === 'petal' ? t : .31 * Math.sin(t * Math.PI) + t * curl;
          const z = kind === 'petal' ? Math.sin(t * 2.3) * .42 - k * k * .16 * w : t;
          positions.push(x, y + (kind === 'petal' ? 0 : .07 * w * k * k + x * (t - .4) * .27), z);
          const light = (side < 0 ? .52 : 1) * (.60 + t * .44) * (Math.abs(k) < .1 ? 1.42 : k < 0 ? .95 : .65);
          colors.push(light * (Math.abs(k) < .1 ? 1.18 : 1), light, light * .93 + .04);
        }
        if (j === 0) continue;
        for (let k = 0; k < 3; k++) {
          const a = base + (j - 1) * 4 + k, b = a + 1, c = a + 4, d = c + 1;
          if (side === 1) indices.push(a, c, b, b, c, d);
          else indices.push(a, b, c, b, d, c);
        }
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    mesh.setIndex(indices);
    mesh.computeVertexNormals();
    return mesh;
  });
}

// Replace the two centre puffs at emission time. Let the original builder
// choose the pot, tulips and random sequence. Reuse the source tessellation
// budget for seven curved basal leaves instead of drawing a second canopy.
export function doorstepPotFrame(frame, materials, center) {
  const pot = Object.create(frame);
  let soilY;
  pot.cyl = (mat, color, radius, height, x, y, z, options) => {
    if (mat === materials.soil) soilY = y + height / 2;
    frame.cyl(mat, color, radius, height, x, y, z, options);
  };
  pot.raw = (mat, color, raw, x, y, z, options) => {
    if (x !== center) return frame.raw(mat, color, raw, x, y, z, options);
    const narrow = mat === materials.plain;
    const strips = raw.i.length / 6;
    for (let j = 0; j < 7; j++) {
      const n = Math.floor((j + 1) * strips / 7) - Math.floor(j * strips / 7);
      const leaf = rawOf('alley-root-' + n, () => {
        const g = new THREE.PlaneGeometry(1, 1, 1, n);
        const p = g.attributes.position;
        for (let k = 0; k <= n; k++) {
          const t = k / n, w = Math.sin(Math.PI * t) ** .7 * .46 + .014;
          for (let s = 0; s < 2; s++) p.setXYZ(k * 2 + s, (2 * s - 1) * w,
            .53 * Math.sin(t * 2.77) + .08 * w * (s - .5), t);
        }
        g.computeVertexNormals();
        return g;
      });
      frame.raw(mat, j % 2 ? '#62954e' : '#4f7f45', leaf, x, soilY, z, {
        sx: narrow ? .027 : .047, sy: .091 + .019 * (j % 3), sz: narrow ? .082 : .146, ry: j * 2.4,
      });
    }
  };
  return pot;
}

const pots = [[-1.22, .1041, .1205, '#d58e67'], [2.78, .1151, .1297, '#f5e8d3'], [2.48, .0848, .1105, '#d48254']];

export function addPotContact(root, ctx, own, floor) {
  const positions = [], rgba = [], indices = [];
  for (const [x, radius] of pots) {
    const base = positions.length / 3;
    for (const [i, [r, alpha]] of [[.62, .86], [.90, .64], [1.08, .29], [1.48, 0]].entries()) {
      for (let j = 0; j < 24; j++) {
        const a = j * Math.PI / 12;
        positions.push(2 - x + Math.cos(a) * radius * r, floor + .0015, -131.245 + Math.sin(a) * radius * r);
        rgba.push(1, 1, 1, alpha);
        if (!i) continue;
        const a0 = base + (i - 1) * 24 + j, b0 = base + (i - 1) * 24 + (j + 1) % 24;
        indices.push(a0, b0, a0 + 24, b0, b0 + 24, a0 + 24);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const shade = own(ctx.mat.toon('#24374a', { name: 'alley-pot-contact', vertexColors: true, transparent: true,
    depthWrite: false, paint: 0, polygonOffset: -1 }));
  const shadow = new THREE.Mesh(geo, shade);
  shadow.name = 'alley-pot-contact';
  shadow.userData.noDecal = true;
  ctx.noOutline(shadow);
  root.add(shadow);
  return indices.length / 3;
}

// Surveyed on the seeded 4F laundry rear corridor (art-r8-door-4-0).
export function addAlleyPots(rear, material, uvx) {
  const rim = rawOf('alley-rolled-rim', () => new THREE.LatheGeometry([
    [.82, -.052], [1.075, -.042], [1.115, -.034], [1.115, .001],
    [1.08, .010], [1, .013], [.925, .011], [.89, .004], [.89, -.021],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 24));
  const body = rawOf('alley-ceramic', () => {
    const g = new THREE.LatheGeometry([[.80, 0], [.87, .04], [.874, .17], [.989, .67], [1.03, .77]]
      .map(([r, y]) => new THREE.Vector2(r, y)), 24);
    const shades = [.37, .56, .80, .97, .46], colors = [];
    for (let i = 0; i < g.attributes.position.count; i++) {
      const l = shades[i % 5];
      colors.push(l, l, l + .08 * (1 - l));
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return g;
  });
  const grit = rawOf('alley-grit', () => new THREE.IcosahedronGeometry(1, 0));
  for (const [x, r, h, tint] of pots) {
    const f = rear.sub(x, .14, .245);
    f.raw(material, tint, body, 0, 0, 0, { sx: r, sy: h, sz: r, uvx });
    f.raw(material, tint, rim, 0, h, 0, { sx: r, sz: r, uvx });
    f.cyl(material, '#875643', r * .988, .006, 0, h - .044, 0, { seg: 24, open: true, uvx });
    f.cyl(material, '#654337', r * .887, .013, 0, .0065, 0, { seg: 24, uvx });
    f.cyl(material, '#583e36', r * .90, .009, 0, h, 0, { seg: 24, uvx });
    for (let j = 0; j < 46; j++) {
      const a = j * 2.4 + x, d = Math.sqrt((j + .5) / 46) * .79 * r;
      const size = .003 + .004 * (.5 + .5 * Math.sin(j * 44.8));
      f.raw(material, ['#79523b', '#644533', '#866449', '#463731'][j % 4], grit,
        Math.sin(a) * d, h + .004, Math.cos(a) * d, { sx: size, sy: size * .44, sz: size * 1.4, ry: a, uvx });
    }
    if (x === 2.48) {
      for (const [j, [u, y, z, color]] of [
        [.0424, .3232, .0014, '#ffcc53'], [-.0236, .2903, .0352, '#f598ad'],
        [-.0371, .271, -.0205, '#fff1db'], [.0086, .2627, -.0415, '#e76463'],
      ].entries()) {
        for (let k = 0; k < 6; k++) {
          f.raw(material, color, blade('petal', 0), u, y - .023, z,
            { ry: k * Math.PI / 3 + j * .47, sx: .033, sy: .052 - k % 2 * .007, sz: .055, uvx });
        }
        for (const s of [-1, 1]) f.raw(material, s < 0 ? '#5b9457' : '#86ae59', blade('leaf', .74),
          u, h + .026, z, { ry: j * 1.59 + s * .64, sx: .042, sy: .14, sz: .105, uvx });
      }
      continue;
    }
    const colors = x > 0 ? ['#6c9c54', '#7cae59', '#55844c', '#9bbb63'] : ['#4b8055', '#559457', '#6b9f53', '#89b65b'];
    const stem = (from, to, radius) => {
      const delta = to.clone().sub(from), center = from.clone().lerp(to, .5);
      f.cyl(material, '#627440', radius, delta.length(), center.x, center.y, center.z, {
        rz: -Math.acos(delta.y / delta.length()), ry: Math.atan2(-delta.z, delta.x), seg: 6, uvx,
      });
    };
    const root = new THREE.Vector3(0, h - .012, 0);
    for (let i = 0; i < 20; i++) {
      const a = i * 2.39996 + x, t = (i + .5) / 20;
      const reach = (.122 + .012 * Math.cos(i * 17.3)) * Math.sqrt(1 - t * t);
      const shoulder = new THREE.Vector3(Math.sin(a) * reach, h + .04 + .157 * t + .018 * Math.sin(i * 17), Math.cos(a) * reach);
      stem(root, shoulder, .0038);
      for (const s of [-1, 0, 1]) {
        const angle = a + s * .91;
        const tip = shoulder.clone().add(new THREE.Vector3(Math.sin(angle) * .018, .011, Math.cos(angle) * .018));
        stem(shoulder, tip, .0028);
        const length = .074 + .011 * Math.sin(i + s * 2);
        f.raw(material, colors[(i + s + 1) % 4], blade('leaf', s === 0 ? -.88 : -.32),
          tip.x, tip.y, tip.z, { ry: angle, sx: length * .57, sy: length, sz: length, uvx });
      }
    }
  }
}

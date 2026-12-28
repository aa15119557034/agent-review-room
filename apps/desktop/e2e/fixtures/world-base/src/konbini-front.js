import * as THREE from 'three';

// Lot space in shopsA/konbini.js. The three existing lamps stay exposed below
// the new soffit. The lower part of the atlas is a reusable millwork section.
const lamps = [0, 1, 2];
const soffit = (x, z) => [512 + (x - 1) * 260, 32 + (z + 2.6) * 260];
function paintTrim(g) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1024, 512);
  const panel = g.createLinearGradient(0, 18, 0, 346);
  for (const [at, color] of [[0, '#635c63'], [.15, '#c8ae91'], [.54, '#f1dab4'], [.86, '#d2b794'], [1, '#847065']]) {
    panel.addColorStop(at, color);
  }
  g.fillStyle = panel;
  g.fillRect(0, 0, 1024, 370);
  for (let i = -6; i <= 6; i++) {
    const x = 512 + (i + .5) * 260 / 3;
    g.fillStyle = '#836f63';
    g.fillRect(x - 2, 0, 3, 370);
    g.fillStyle = '#ffe6be';
    g.fillRect(x + 1, 0, 2, 370);
  }
  // Rear ventilation slots and folded seams in the canopy panels.
  for (let i = -5; i <= 5; i++) {
    const x = 512 + i * 260 / 3;
    for (let j = 0; j < 6; j++) {
      g.fillStyle = '#ffe5bd'; g.fillRect(x - 27, 62 + j * 6, 53, 3);
      g.fillStyle = '#786153'; g.fillRect(x - 27, 61 + j * 6, 53, 2);
    }
    g.fillStyle = '#a78671'; g.fillRect(x - 41, 293, 82, 3);
    g.fillStyle = '#ffe9c9'; g.fillRect(x - 41, 296, 82, 2);
  }
  for (const x of lamps) {
    const [u, v] = soffit(x, -1.98);
    const light = g.createRadialGradient(u, v, 19, u, v, 113);
    light.addColorStop(0, '#fffefa');
    light.addColorStop(.24, '#fff7d5');
    light.addColorStop(1, 'rgba(255,228,172,0)');
    g.fillStyle = light;
    g.fillRect(u - 114, v - 114, 228, 228);
  }
  // Folded return, gasket and highlight on the face of an aluminium extrusion.
  const rib = g.createLinearGradient(0, 400, 0, 496);
  for (const [t, color] of [[0, '#495165'], [.11, '#72798a'], [.14, '#eaeaf1'], [.2, '#ffffff'],
    [.27, '#c7ccd5'], [.76, '#e5e7ee'], [.8, '#fdfcfb'], [.86, '#a2aabd'], [.9, '#51596b'], [1, '#798092']]) {
    rib.addColorStop(t, color);
  }
  g.fillStyle = rib;
  g.fillRect(0, 384, 768, 128);
  // The long axis runs down each jamb and along the horizontal track.
  const sheen = g.createLinearGradient(224, 0, 544, 0);
  sheen.addColorStop(0, 'rgba(37,40,55,.23)');
  sheen.addColorStop(.16, 'rgba(255,248,231,.42)');
  sheen.addColorStop(.51, 'rgba(78,110,134,.18)');
  sheen.addColorStop(.8, 'rgba(255,246,220,.22)');
  sheen.addColorStop(1, 'rgba(48,41,45,.28)');
  g.fillStyle = sheen; g.fillRect(218, 420, 332, 53);
  for (const y of [425, 428, 460, 466, 469]) {
    g.fillStyle = y % 2 ? '#b0b8c4' : '#f6f5f0';
    g.fillRect(217, y, 334, 1.5);
  }
  for (const x of [237, 531]) {
    g.fillStyle = '#788594'; g.fillRect(x - 1, 441, 2, 15);
    g.fillStyle = '#f4f2e8'; g.fillRect(x - 1, 442, 1, 11);
  }
}

// Sweep folded profiles into one indexed mesh, retaining a crisp normal at
// each change of plane. UV coordinates here are pixels from the atlas top.
export function createKonbiniFront(ctx) {
  const time = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('time') ?? 'evening' : null;
  const isEvening = time !== null && time !== 'afternoon';
  const positions = [], colors = [], uvs = [], indices = [];
  const color = new THREE.Color();
  function vertex([x, y, z], tint, [u, v] = [912, 448]) {
    color.set(tint);
    if (v < 370) color.multiplyScalar(isEvening ? 1.18 : 1.48); // reflected light on the soffit
    if (time === 'evening') {
      // Warm return on the soffit and inward jambs, falling off to cool outer trim.
      const light = Math.exp(-.34 * (x - 1) ** 2) * (.32 + .68 * y / 2.7);
      color.r *= .88 + 3.4 * light;
      color.g *= .96 + 1.05 * light;
      color.b *= 1.03 - .22 * light;
    }
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    uvs.push(u / 1024, 1 - v / 512);
  }
  function quad(a, b, c, d, tint, milled = false) {
    const i = positions.length / 3;
    vertex(a, tint, milled ? [224, 496] : undefined);
    vertex(b, tint, milled ? [544, 496] : undefined);
    vertex(c, tint, milled ? [544, 400] : undefined);
    vertex(d, tint, milled ? [224, 400] : undefined);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const ink = isEvening ? '#2c384e' : '#38455b';
  const silver = isEvening ? '#98a6b8' : '#d1dce0';
  const ice = isEvening ? '#cad6e0' : '#f4fffa';
  const jade = '#198d87';
  const brass = isEvening ? '#f5b84c' : '#ffcc65';
  // The new eave rolls continuously from one return to the other around
  // two 22 cm bends. Retain the original 3.4 m structural slab inside.
  const path = [[-.8, -2.7, -1, 0]];
  for (const s of [-1, 1]) for (let j = 0; j <= 8; j++) {
    const angle = (j + (s === -1 ? -8 : 0)) * Math.PI / 16;
    const nx = Math.sin(angle), nz = Math.cos(angle);
    path.push([1 + s * 1.58 + .22 * nx, -1.594 + .22 * nz, nx, nz]);
  }
  path.push([2.8, -2.7, 1, 0]);
  const profile = [
    [-.12, 2.695, ink], [-.12, 2.651, brass], [-.053, 2.651, ink],
    [-.032, 2.66, ink], [-.012, 2.682, brass], [-.005, 2.702, silver], [0, 2.711, jade],
    [0, 2.767, ice], [-.007, 2.785, silver], [-.013, 2.793, ink],
    [-.013, 2.806, ice], [-.003, 2.814, silver], [-.009, 2.831],
  ];
  const point = ([x, z, nx, nz], [r, y]) => [x + r * nx, y, z + r * nz];
  for (let j = 1; j < path.length; j++) {
    const a = path[j - 1], b = path[j];
    for (let k = 1; k < profile.length; k++) {
      const p = profile[k - 1], q = profile[k];
      quad(point(a, p), point(b, p), point(b, q), point(a, q), p[2]);
    }
    for (const top of [false, true]) {
      const p = top ? profile.at(-1) : profile[0], i = positions.length / 3;
      for (const [x, y, z] of [[1, p[1], -2.7], point(a, p), point(b, p)]) {
        vertex([x, y, z], top ? silver : '#ffffff', top ? undefined : soffit(x, z));
      }
      if (top) indices.push(i, i + 1, i + 2);
      else indices.push(i, i + 2, i + 1);
    }
  }
  // Reveal against the glazing and a short mounting channel for the sensor.
  quad([2.79, 2.695, -2.7], [-.79, 2.695, -2.7], [-.79, 2.831, -2.7], [2.79, 2.831, -2.7], ink);
  quad([.78, 2.645, -2.56], [1.22, 2.645, -2.56], [1.22, 2.695, -2.56], [.78, 2.695, -2.56], silver, true);
  quad([.78, 2.645, -2.7], [.78, 2.645, -2.56], [.78, 2.695, -2.56], [.78, 2.695, -2.7], ink);
  quad([1.22, 2.645, -2.56], [1.22, 2.645, -2.7], [1.22, 2.695, -2.7], [1.22, 2.695, -2.56], ink);
  quad([.78, 2.645, -2.7], [1.22, 2.645, -2.7], [1.22, 2.645, -2.56], [.78, 2.645, -2.56], ink);
  // Nested reflector cups with a dark reveal around the existing emissive cores.
  for (const x of lamps) {
    const cup = (angle, r, y) => [x + r * Math.cos(angle), y, -1.98 + r * Math.sin(angle)];
    for (let j = 0; j < 24; j++) {
      const a = j * Math.PI / 12, b = (j + 1) * Math.PI / 12;
      const rings = [[.069, 2.694, ice], [.088, 2.683, brass], [.098, 2.683, silver],
        [.105, 2.691, ink], [.116, 2.696]];
      for (let k = 1; k < rings.length; k++) {
        const p = rings[k - 1], q = rings[k];
        quad(cup(a, ...p), cup(a, ...q), cup(b, ...q), cup(b, ...p), p[2]);
      }
    }
  }

  // Front window caps and the deeper jambs of the sliding-door pocket.
  // Vertical profiles run left to right in the x,z section.
  for (const x of [-5.7, -3.83, -1.97, -.1, 2.1, 3.9, 5.7]) {
    const door = x === -.1 || x === 2.1;
    const w = door ? .068 : .048, front = door ? -2.553 : -2.614;
    const section = [[-w, -2.703, ink], [-w, front - .018, silver], [-w + .015, front, ice],
      [w - .015, front, silver], [w, front - .018, ink], [w, -2.703]];
    for (let k = 1; k < section.length; k++) {
      const [l, zl, tint] = section[k - 1], [r, zr] = section[k];
      const top = door ? 2.695 : 3.04;
      const a = [x + l, .30, zl], b = [x + r, .30, zr], c = [x + r, top, zr], d = [x + l, top, zl];
      quad(d, a, b, c, tint, k === 3);
    }
  }
  // Transom rail behind the sensor. Ends are buried in the jambs.
  const track = [[2.505, -2.674, ink], [2.505, -2.575, silver], [2.525, -2.566, ice],
    [2.585, -2.566, ink], [2.585, -2.648, ink], [2.58, -2.663]];
  for (let i = 1; i < track.length; i++) {
    const [y, z, tint] = track[i - 1], [h, d] = track[i];
    quad([-.05, y, z], [2.05, y, z], [2.05, h, d], [-.05, h, d], tint, i === 3);
  }

  // Return of the folded cladding into the side street. The vertical joints
  // are set into the original 30 cm wide corner piers, clear of the windows.
  for (const s of [-1, 1]) {
    const corner = [[5.76, -2.626], [5.76, -2.567], [5.795, -2.55], [5.81, -2.55],
      [5.81, -2.559], [5.83, -2.559], [5.83, -2.55]];
    for (let j = 0; j <= 8; j++) {
      const a = j * Math.PI / 16;
      corner.push([5.93 + .12 * Math.sin(a), -2.67 + .12 * Math.cos(a)]);
    }
    corner.push([6.05, -2.84], [5.99, -2.84]);
    if (s < 0) corner.reverse();
    for (let k = 1; k < corner.length; k++) {
      const [a, z] = corner[k - 1], [b, d] = corner[k];
      const band = (bottom, top, tint) => quad([s * a, bottom, z], [s * b, bottom, d], [s * b, top, d], [s * a, top, z], tint);
      band(.3, .51, ink);
      band(.51, .55, silver);
      band(.55, 3.125, Math.max(z, d) < -2.555 && a < 5.84 ? ink : (isEvening ? '#8f9bb0' : '#e8e5d7'));
      band(3.125, 3.2, ink);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const map = ctx.tex.draw(1024, 512, paintTrim, { key: 'w1-canopy', anisotropy: 8 });
  const material = new THREE.MeshToonMaterial({ map, gradientMap: ctx.mat.gradientMap, vertexColors: true });
  const front = new THREE.Mesh(geometry, material);
  front.name = 'w1-canopy-and-frames';
  front.receiveShadow = true;
  ctx.noOutline(front);
  front.add(createKonbiniPosters(ctx, isEvening));
  front.add(createKonbiniOutdoorProps(ctx, time === 'evening'));
  return front;
}

// 5b: Grouped window posters & stickers in 3 distinct size tiers (large / medium / small),
// clustered purposefully around mullions and entrance (Ref #2), batched into 1 draw call.
function paintPosterAtlas(g) {
  g.clearRect(0, 0, 1024, 1024);
  const rr = (x, y, w, h, r) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  const strokeBox = (x, y, w, h, bg, border = '#243044', lw = 6, r = 10) => {
    rr(x, y, w, h, r); g.fillStyle = bg; g.fill();
    g.lineWidth = lw; g.strokeStyle = border; g.stroke();
  };
  const txt = (str, x, y, size, color, bold = true) => {
    g.fillStyle = color;
    g.font = `${bold ? '900' : '700'} ${size}px "Yu Gothic","Meiryo","Noto Sans CJK JP",sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(str, x, y);
  };

  // [0] Large: Warm yellow/orange promo poster (0, 0, 320, 440)
  strokeBox(8, 8, 304, 424, '#ffd24c', '#263248', 8, 12);
  g.fillStyle = '#e45238'; g.fillRect(14, 14, 292, 96);
  txt('新商品フェア', 160, 64, 42, '#fff8e2');
  g.fillStyle = '#fff5d4'; rr(36, 130, 248, 170, 14); g.fill();
  g.fillStyle = '#f28b3c'; g.beginPath(); g.arc(118, 215, 50, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#538d5e'; g.beginPath(); g.arc(204, 215, 44, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffd24c'; g.beginPath(); g.arc(160, 224, 34, 0, Math.PI * 2); g.fill();
  txt('今だけ特価!', 160, 336, 36, '#c93828');
  g.fillStyle = '#263248'; rr(52, 366, 216, 48, 8); g.fill();
  txt('¥198 (税込)', 160, 391, 30, '#ffd24c');

  // [1] Large: Coral-pink sweets poster (340, 0, 320, 440)
  strokeBox(348, 8, 304, 424, '#f7e4d4', '#263248', 8, 12);
  g.fillStyle = '#d9546e'; g.fillRect(354, 14, 292, 92);
  txt('スイーツ祭り', 500, 62, 42, '#fff7ee');
  g.fillStyle = '#fffaf2'; rr(376, 126, 248, 180, 14); g.fill();
  g.fillStyle = '#f2a65a'; g.fillRect(422, 188, 156, 84);
  g.fillStyle = '#fffdf8'; g.fillRect(422, 166, 156, 24);
  g.fillStyle = '#d9444c'; g.beginPath(); g.arc(500, 158, 20, 0, Math.PI * 2); g.fill();
  txt('期間限定', 500, 342, 34, '#b83755');
  g.fillStyle = '#d9546e'; rr(404, 370, 192, 44, 8); g.fill();
  txt('¥240〜', 500, 393, 28, '#fff7ee');

  // [2] Large circle: bright white/yellow 24H OPEN badge (680, 0, 320, 320)
  g.fillStyle = '#fffdf2'; g.beginPath(); g.arc(840, 160, 150, 0, Math.PI * 2); g.fill();
  g.lineWidth = 14; g.strokeStyle = '#1f4e8c'; g.stroke();
  g.lineWidth = 7; g.strokeStyle = '#ffbf2e';
  g.beginPath(); g.arc(840, 160, 128, 0, Math.PI * 2); g.stroke();
  txt('OPEN', 840, 84, 42, '#1f4e8c');
  txt('24H', 840, 166, 98, '#d93829');
  txt('年中無休', 840, 238, 30, '#1f4e8c');

  // [3] Medium: Blue-teal coffee card (0, 460, 260, 320)
  strokeBox(8, 468, 244, 304, '#2f5e6e', '#202b3d', 7, 10);
  g.fillStyle = '#f7ebd2'; rr(28, 530, 204, 154, 12); g.fill();
  txt('朝カフェ', 130, 502, 34, '#ffe182');
  g.fillStyle = '#734432'; rr(82, 560, 96, 98, 10); g.fill();
  g.fillStyle = '#f7ebd2'; g.fillRect(74, 550, 112, 16);
  txt('COFFEE', 130, 712, 30, '#ffffff');
  txt('¥120', 130, 746, 30, '#ffd24c');

  // [4] Medium: Bento / Drink card (280, 460, 260, 320)
  strokeBox(288, 468, 244, 304, '#e8683a', '#202b3d', 7, 10);
  g.fillStyle = '#fff5db'; rr(308, 526, 204, 164, 12); g.fill();
  txt('できたて', 410, 500, 34, '#fff8e2');
  g.fillStyle = '#3b4a5e'; rr(336, 554, 148, 108, 8); g.fill();
  g.fillStyle = '#f2be4b'; g.fillRect(350, 568, 54, 42);
  g.fillStyle = '#d4523b'; g.fillRect(412, 568, 58, 42);
  g.fillStyle = '#6da352'; g.fillRect(350, 618, 120, 32);
  txt('お弁当予約', 410, 728, 32, '#fff8e2');

  // [5] Medium wide banner: Points 2x / Promo (560, 460, 450, 160)
  strokeBox(568, 468, 434, 144, '#ffbf3f', '#243044', 7, 10);
  g.fillStyle = '#d44232'; rr(584, 484, 134, 112, 8); g.fill();
  txt('本日', 651, 518, 34, '#fff8e2');
  txt('2倍!', 651, 564, 40, '#ffe46b');
  txt('ポイント還元中', 860, 526, 36, '#243044');
  txt('お会計時にご提示ください', 860, 574, 22, '#5a3d28');

  // [6] Medium wide banner: Welcome / 24H transom strip (560, 640, 450, 140)
  strokeBox(568, 648, 434, 124, '#245c63', '#1c2838', 7, 10);
  g.fillStyle = '#ffd24c'; g.fillRect(576, 744, 418, 14);
  txt('HIDAMARI MART · 24H', 785, 698, 34, '#fff7e0');

  // [7] Small stickers row (y = 800..1016): 4 crisp badges
  // 7a: SALE red circle (0..220)
  g.fillStyle = '#dc3f35'; g.beginPath(); g.arc(110, 910, 96, 0, Math.PI * 2); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#fff5d6'; g.stroke();
  txt('SALE', 110, 892, 48, '#fff7e0');
  txt('特価', 110, 948, 34, '#ffe169');

  // 7b: NEW! yellow tag (240..460)
  strokeBox(250, 824, 200, 172, '#ffd84a', '#243044', 7, 14);
  txt('NEW!', 350, 886, 52, '#d1362a');
  txt('おすすめ', 350, 948, 34, '#243044');

  // 7c: Wi-Fi / Pay blue badge (480..720)
  strokeBox(490, 824, 220, 172, '#3a6fa3', '#1e2c42', 7, 14);
  txt('FREE Wi-Fi', 600, 884, 34, '#ffffff');
  g.fillStyle = '#f5ecd4'; rr(514, 922, 172, 52, 8); g.fill();
  txt('IC · QR OK', 600, 948, 28, '#263854');

  // 7d: Cold drink / Ice banner (740..1014)
  strokeBox(748, 824, 258, 172, '#4ea3b8', '#1e2c42', 7, 14);
  txt('冷たい飲料', 877, 882, 36, '#ffffff');
  g.fillStyle = '#ffe169'; rr(774, 920, 206, 52, 8); g.fill();
  txt('好評発売中', 877, 946, 30, '#223044');
}

function createKonbiniPosters(ctx, isEvening) {
  const pos = [], uvs = [], idx = [];
  const z = -2.632; // flush outside front glazing, clear of mullions & dynamic door leaves
  // Compute width strictly from height * UV aspect ratio to prevent any texture stretching.
  const addCard = (cx, cy, h, [u0, v0, u1, v1]) => {
    const w = h * ((u1 - u0) / (v1 - v0));
    const base = pos.length / 3;
    const hw = w * 0.5, hh = h * 0.5;
    pos.push(
      cx - hw, cy - hh, z,
      cx + hw, cy - hh, z,
      cx + hw, cy + hh, z,
      cx - hw, cy + hh, z,
    );
    uvs.push(
      u0 / 1024, 1 - v1 / 1024,
      u1 / 1024, 1 - v1 / 1024,
      u1 / 1024, 1 - v0 / 1024,
      u0 / 1024, 1 - v0 / 1024,
    );
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const UV = {
    promoL: [0, 0, 320, 440],
    sweetsL: [340, 0, 660, 440],
    open24L: [680, 0, 1000, 320],
    coffeeM: [0, 460, 260, 780],
    bentoM: [280, 460, 540, 780],
    pointsM: [560, 460, 1010, 620],
    welcomeM: [560, 640, 1010, 780],
    saleS: [0, 800, 220, 1020],
    newS: [240, 800, 460, 1020],
    wifiS: [480, 800, 720, 1020],
    coldS: [740, 800, 1014, 1020],
  };

  // Existing upstream posters (FY=0.30) to keep >= 0.09 m clear of:
  //   pDrink [-5.175..-4.625, 1.46..2.24], pBento [-3.225..-2.675, 1.46..2.24],
  //   pFair  [ 2.74 .. 3.36 , 1.46..2.34], pIce   [ 4.575.. 5.125, 1.46..2.24]

  // Cluster A (left of entrance, x in [-1.92, -0.36], no upstream poster here)
  addCard(-1.42, 2.18, 0.96, UV.promoL);
  addCard(-0.68, 2.34, 0.64, UV.coffeeM);
  addCard(-0.68, 1.78, 0.22, UV.pointsM);
  addCard(-1.78, 2.76, 0.24, UV.saleS);

  // Cluster B (second left pane, clear of pBento right edge -2.675 & top 2.24)
  addCard(-2.26, 2.18, 0.84, UV.sweetsL);
  addCard(-3.05, 2.66, 0.26, UV.pointsM);

  // Cluster C (leftmost pane, clear of pDrink right edge -4.625 & top 2.24)
  addCard(-4.20, 2.46, 0.66, UV.open24L);
  addCard(-4.90, 2.62, 0.34, UV.coldS);

  // Cluster D (right panes, clear of mullion @ 3.85, pFair [2.74..3.36, 1.46..2.34] & pIce [4.575..5.125, 1.46..2.24])
  addCard(4.22, 2.22, 0.66, UV.bentoM);
  addCard(3.12, 2.68, 0.26, UV.pointsM);
  addCard(4.85, 2.64, 0.34, UV.coldS);

  // Cluster E (fixed transom above automatic sliding doors, y in [2.62, 2.98])
  addCard(1.00, 2.80, 0.30, UV.welcomeM);
  addCard(0.32, 2.80, 0.24, UV.saleS);
  addCard(1.68, 2.80, 0.24, UV.newS);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const map = ctx.tex.draw(1024, 1024, paintPosterAtlas, { key: 'w1-posters-5b', anisotropy: 8 });
  // Mild self-illumination keeps large yellow/white posters legible from mid-range at evening without blooming
  const mat = new THREE.MeshToonMaterial({
    map, gradientMap: ctx.mat.gradientMap, transparent: true, alphaTest: 0.35,
    color: new THREE.Color('#fffdf8'),
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: map,
    emissiveIntensity: isEvening ? 0.28 : 0.08,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'w1-window-posters-5b';
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  ctx.noOutline(mesh);
  return mesh;
}

// 5b: Stocked outdoor promotional rack + stacked crates along the right front wall (Ref #2),
// grounded on actual pavement height (matching art-r1 gh(S, x, z) + 0.02), clear of the existing
// art-r1 display rack (x in [2.70, 3.70]) and leaving the left accessible ramp completely unobstructed.
function createKonbiniOutdoorProps(ctx, isEvening) {
  const positions = [], normals = [], colors = [], indices = [];
  const cube = new THREE.BoxGeometry();
  const cPos = cube.attributes.position.array;
  const cNrm = cube.attributes.normal.array;
  const cIdx = cube.index.array;
  const col = new THREE.Color();

  const lot = ctx.L?.lotById?.('W1');
  const f = lot ? ctx.L.lotFrame(lot) : null;
  const cosR = f ? Math.cos(f.rotY) : 1;
  const sinR = f ? Math.sin(f.rotY) : 0;
  const toW = (lx, lz) => (f ? { x: f.x + lx * cosR + lz * sinR, z: f.z - lx * sinR + lz * cosR } : { x: lx, z: lz });
  const groundY = (lx, lz) => {
    if (!f || !ctx.L?.heightAt) return 0.30;
    const p = toW(lx, lz);
    const gh = ctx.physics?.groundHeight
      ? ctx.physics.groundHeight(p.x, p.z, ctx.L.heightAt(p.x, p.z) + 0.5)
      : ctx.L.heightAt(p.x, p.z);
    return gh - f.y + 0.02;
  };
  const addBoxCol = (lx, lz, w, d, y0, y1) => {
    if (!f || !ctx.physics?.addBox) return;
    const p = toW(lx, lz);
    ctx.physics.addBox(p.x, p.z, w, d, f.rotY, f.y + y0, f.y + y1);
  };

  function box(hex, cx, cy, cz, w, h, d) {
    col.set(hex);
    const base = positions.length / 3;
    for (let i = 0; i < cPos.length; i += 3) {
      positions.push(cx + cPos[i] * w, cy + cPos[i + 1] * h, cz + cPos[i + 2] * d);
      normals.push(cNrm[i], cNrm[i + 1], cNrm[i + 2]);
      const light = isEvening ? Math.max(0, cNrm[i + 1] - .65 * cNrm[i]) * cy : 0;
      colors.push(col.r * (1 + 1.8 * light), col.g * (1 + .56 * light), col.b);
    }
    for (let k = 0; k < cIdx.length; k++) indices.push(base + cIdx[k]);
  }

  const frame = '#364459', steel = '#58697f', priceYel = '#f0be46', priceRed = '#d64938';
  const crateBlue = '#3e6c96', crateGreen = '#457c59', crateOrange = '#d1783c', labelW = '#efe8d5';
  const goods = ['#e05a47', '#f0b843', '#4986ad', '#5ca163', '#e88b4c', '#d46a88', '#efe4c6', '#6b5e99'];

  // 1) Right-side 3-tier promotional display rack (x in [3.82, 4.78], z in [-2.60, -2.24])
  //    placed outside the existing art-r1 rack (x in [2.70, 3.70]) with 0.12 m clearance.
  const rx = 4.30, rz = -2.42, rw = 0.96, rd = 0.36;
  const ry = groundY(rx, rz);
  addBoxCol(rx, rz, rw + 0.04, rd + 0.04, ry, ry + 1.42);
  // Back panel + side uprights grounded at ry
  box(frame, rx, ry + 0.62, rz - rd * 0.46, rw, 1.24, 0.04);
  for (const sx of [-1, 1]) {
    box(frame, rx + sx * (rw * 0.48), ry + 0.60, rz, 0.045, 1.20, rd);
  }
  // Top promo header board
  box(priceRed, rx, ry + 1.32, rz - rd * 0.42, rw + 0.04, 0.20, 0.05);
  box(priceYel, rx, ry + 1.32, rz - rd * 0.39, rw - 0.14, 0.10, 0.02);
  // 3 stocked shelves with bright price strips + dense flat-shaded boxes & bottles
  const tiers = [
    { y: ry + 0.24, depth: 0.36, zOff: 0.01 },
    { y: ry + 0.60, depth: 0.33, zOff: -0.01 },
    { y: ry + 0.94, depth: 0.30, zOff: -0.02 },
  ];
  tiers.forEach((tier, ti) => {
    box(steel, rx, tier.y, rz + tier.zOff, rw - 0.04, 0.04, tier.depth);
    box(ti === 1 ? priceRed : priceYel, rx, tier.y, rz + tier.zOff + tier.depth * 0.5 + 0.01, rw - 0.04, 0.055, 0.02);
    for (let k = 0; k < 5; k++) {
      const ix = rx - 0.34 + k * 0.17;
      const ih = 0.18 + ((ti * 5 + k * 3) % 4) * 0.032;
      const iw = 0.13, id = 0.13;
      const c = goods[(ti * 7 + k * 3) % goods.length];
      box(c, ix, tier.y + 0.02 + ih * 0.5, rz + tier.zOff + 0.06, iw, ih, id);
      box(labelW, ix, tier.y + 0.02 + ih * 0.62, rz + tier.zOff + 0.06 + id * 0.51, iw * 0.72, ih * 0.28, 0.012);
      const c2 = goods[(ti * 3 + k * 5 + 2) % goods.length];
      box(c2, ix + 0.01, tier.y + 0.02 + (ih + 0.03) * 0.5, rz + tier.zOff - 0.08, iw, ih + 0.03, id * 0.85);
    }
  });

  // 2) Stacked delivery crates tucked against the right wall beside the promo rack
  //    (x in [4.94, 5.42], z in [-2.60, -2.24], 0.16 m clear of the promo rack)
  const addCrate = (cx, cy, cz, cHex) => {
    box(cHex, cx, cy + 0.16, cz, 0.48, 0.32, 0.36);
    box(frame, cx, cy + 0.31, cz, 0.50, 0.03, 0.38);
    box(labelW, cx, cy + 0.17, cz + 0.185, 0.22, 0.12, 0.015);
  };
  const cx = 5.18, cz = -2.42;
  const cy = groundY(cx, cz);
  addBoxCol(cx, cz, 0.52, 0.40, cy, cy + 1.16);
  addCrate(cx, cy, cz, crateBlue);
  addCrate(cx, cy + 0.32, cz, crateGreen);
  addCrate(cx + 0.02, cy + 0.64, cz - 0.01, crateOrange);
  for (let b = 0; b < 4; b++) {
    box(goods[(b + 1) % goods.length], cx - 0.12 + b * 0.09, cy + 1.02, cz - 0.01, 0.065, 0.18, 0.065);
    box(labelW, cx - 0.12 + b * 0.09, cy + 1.12, cz - 0.01, 0.035, 0.04, 0.035);
  }

  cube.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ctx.mat.gradientMap, name: 'w1-outdoor-props-5b' });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'w1-outdoor-props-5b';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// 水景园的池岸石、池沿、石灯笼（春日、雪见两种）、睡莲和枫树：全部用代码做，按材质合并成几个网格。`?pond=old` 保留原来的。

const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const ripple = (x, y, z) => (Math.sin(x * 1.7 + z * 2.3 + 1.1) * Math.sin(y * 2.9 - x * 1.3) + 0.5 * Math.sin(x * 5.1 - y * 3.7 + z * 4.3) + 0.3 * Math.sin(z * 9.1 + x * 7.7 + y * 8.3)) / 1.8;

/** Same attributes everywhere, no index: ready to merge. */
const plain = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
  return n;
};

/** Texture coordinates in metres from the side each face looks to, and colours from height and direction: damp and dark low down, moss on top. */
function weather(geometry, { metres = 0.9, wet = -1, moss = 0.5, base = [1, 1, 1] } = {}) {
  const g = plain(geometry), p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2), colour = new Float32Array(p.count * 3);
  for (let t = 0; t < p.count; t += 3) {
    let nx = 0, ny = 0, nz = 0;
    for (let k = t; k < t + 3; k++) { nx += Math.abs(n.getX(k)); ny += Math.abs(n.getY(k)); nz += Math.abs(n.getZ(k)); }
    for (let k = t; k < t + 3; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      const [u, v] = ny > nx && ny > nz ? [x, z] : nx > nz ? [z, y] : [x, y];
      uv[k * 2] = u / metres; uv[k * 2 + 1] = v / metres;
      const green = moss * smooth(0.05, 0.75, ripple(x * 1.6, y * 1.6, z * 1.6) + 0.55 * n.getY(k) - 0.1);
      const damp = 1 - 0.5 * (1 - smooth(wet, wet + 0.07, y)), tone = damp * (1 + 0.12 * ripple(x * 0.9 + 5, y, z * 0.9));
      colour[k * 3] = base[0] * tone * lerp(1, 0.5, green); colour[k * 3 + 1] = base[1] * tone * lerp(1, 0.72, green); colour[k * 3 + 2] = base[2] * tone * lerp(1, 0.3, green);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return g;
}

/** A boulder: a ball with flats cut off it, then roughened. */
function boulder(random, detail) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position, v = new THREE.Vector3();
  const cuts = Array.from({ length: 11 }, () => [new THREE.Vector3().randomDirection().set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize(), 0.62 + random() * 0.26]);
  const shift = random() * 20;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of cuts) { const over = v.dot(n) - d; if (over > 0) v.addScaledVector(n, -over * 0.9); }
    v.multiplyScalar(1.12 + 0.05 * ripple(v.x * 1.5 + shift, v.y * 1.5, v.z * 1.5) + 0.016 * ripple(v.x * 5 + shift, v.y * 5, v.z * 5));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Six-sided solid from [radius, height] rings; `lift` raises the corners of ring i. */
function hexagon(rings, { lift = () => 0, round = 0, sides = 6, per = 6 } = {}) {
  const position = [], index = [], n = sides * per;
  rings.forEach(([radius, y], r) => {
    for (let s = 0; s < n; s++) {
      const a = (s / n) * Math.PI * 2, local = ((s % per) / per - 0.5) * (Math.PI * 2 / sides); // corners at multiples of 60°
      const flat = Math.cos(Math.PI / sides) / Math.cos(local), k = lerp(flat, 1, round), corner = Math.abs(local) / (Math.PI / sides);
      position.push(Math.cos(a) * radius * k, y + lift(r, corner), Math.sin(a) * radius * k);
    }
  });
  for (let r = 0; r + 1 < rings.length; r++) for (let s = 0; s < n; s++) {
    const a = r * n + s, b = r * n + (s + 1) % n;
    index.push(a, a + n, b, b, a + n, b + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return toCreasedNormals(g, 0.6);
}

const box = (w, h, d, x, y, z, turn = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).rotateY(turn);
const ring = (count, make) => Array.from({ length: count }, (_, i) => make((i / count) * Math.PI * 2, i));

/** Roof with a hollow slope and raised corners, and the onion-shaped jewel on top. */
function roof(radius, y, height, curl) {
  const steps = 9, rings = [[0, y + 0.01], [radius * 0.55, y], [radius * 0.93, y + 0.005], [radius, y + 0.012], [radius, y + 0.045]];
  for (let i = 1; i <= steps; i++) { const k = i / steps; rings.push([radius * lerp(1, 0.17, k), y + 0.045 + height * (0.55 * k + 0.45 * k * k)]); }
  rings.push([0, y + 0.045 + height]);
  const g = hexagon(rings, { lift: (r, corner) => curl * corner ** 4 * Math.max(0, (rings[r][0] / radius - 0.45) / 0.55) ** 2, per: 10 });
  const top = y + 0.04 + height, k = radius / 0.36;
  const jewel = new THREE.LatheGeometry([[0.062, 0], [0.066, 0.018], [0.045, 0.03], [0.036, 0.04], [0.052, 0.058], [0.06, 0.082], [0.052, 0.108], [0.03, 0.13], [0.008, 0.152], [0, 0.155]].map(([a, b]) => new THREE.Vector2(a * k, b * k)), 20).translate(0, top, 0);
  return [g, jewel];
}

/** Fire box: six posts, sills, and the glowing paper behind them. Returns [stone, paper]. */
function fireBox(radius, y, height) {
  const side = radius, inner = radius * Math.cos(Math.PI / 6), bar = radius * 0.17;
  const stone = [
    hexagon([[0, y], [radius * 1.02, y], [radius * 1.02, y + bar], [radius * 0.7, y + bar]]), hexagon([[radius * 0.7, y + height - bar], [radius * 1.02, y + height - bar], [radius * 1.02, y + height], [0, y + height]]),
    ...ring(6, (a) => box(bar * 1.3, height, bar * 1.1, 0, y + height / 2, radius * 0.93, a + Math.PI / 2)),
  ];
  // A thin lattice on every window.
  for (const a of ring(6, (v) => v)) stone.push(box(0.012, height - bar * 2, 0.014, 0, y + height / 2, inner * 0.93, a), box(side * 0.86, 0.012, 0.014, 0, y + height * 0.5, inner * 0.93, a));
  const paper = hexagon([[radius * 0.86, y + bar * 0.6], [radius * 0.86, y + height - bar * 0.6]]);
  return [stone, paper];
}

// Kasuga type: tall, on a post. About 1.45 m.
function kasuga() {
  const [stone, paper] = fireBox(0.17, 0.86, 0.25);
  return [[
    hexagon([[0.3, -0.06], [0.3, 0.07], [0.285, 0.09], [0.2, 0.13], [0.15, 0.17], [0, 0.17]]),
    new THREE.LatheGeometry([[0.098, 0.15], [0.09, 0.2], [0.086, 0.42], [0.1, 0.43], [0.106, 0.45], [0.1, 0.47], [0.086, 0.48], [0.088, 0.68], [0.1, 0.73]].map(([a, b]) => new THREE.Vector2(a, b)), 24),
    hexagon([[0, 0.7], [0.12, 0.7], [0.17, 0.745], [0.25, 0.775], [0.262, 0.785], [0.262, 0.835], [0.25, 0.85], [0.19, 0.86], [0, 0.86]]),
    ...stone, ...roof(0.36, 1.1, 0.17, 0.065),
  ], paper];
}

// Yukimi type: low, wide roof that holds the snow, on splayed legs. About 0.85 m.
function yukimi() {
  const [stone, paper] = fireBox(0.2, 0.33, 0.2), legs = [];
  for (const a of ring(3, (v) => v)) {
    // A leg bows outwards and turns up at the foot.
    const line = new THREE.CatmullRomCurve3([[0.1, 0.3], [0.25, 0.26], [0.31, 0.14], [0.32, 0.02], [0.37, -0.05]].map(([r, y]) => new THREE.Vector3(r, y, 0)));
    legs.push(new THREE.TubeGeometry(line, 14, 0.052, 10).scale(1, 1, 1.35).rotateY(a + 0.5));
  }
  return [[...legs, hexagon([[0, 0.25], [0.2, 0.25], [0.29, 0.275], [0.3, 0.285], [0.3, 0.32], [0.285, 0.335], [0, 0.335]]), ...stone, ...roof(0.5, 0.53, 0.13, 0.05)], paper];
}

/** Pads and flowers in one drawing: left half a pad seen from above, right half a petal. */
function padTexture() {
  const c = document.createElement('canvas'), S = 512;
  c.width = S * 2; c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  const fill = g.createRadialGradient(m, m, 0, m, m, m);
  fill.addColorStop(0, '#c9da83'); fill.addColorStop(0.12, '#8fb457'); fill.addColorStop(0.7, '#6a9a48'); fill.addColorStop(0.93, '#7c9a45'); fill.addColorStop(1, '#a98452');
  g.fillStyle = fill; g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
    for (const [colour, width, off] of [['rgba(40,70,35,.35)', 5, 3], ['rgba(205,222,140,.75)', 3.4, 0]]) {
      g.strokeStyle = colour; g.lineWidth = width;
      g.beginPath(); g.moveTo(m + off, m + off); g.lineTo(m + x * m * 0.62 + off, m + y * m * 0.62 + off);
      for (const s of [-1, 1]) { g.moveTo(m + x * m * 0.6 + off, m + y * m * 0.6 + off); g.lineTo(m + Math.cos(a + s * 0.1) * m * 0.93 + off, m + Math.sin(a + s * 0.1) * m * 0.93 + off); }
      g.stroke();
    }
  }
  const petal = g.createLinearGradient(0, S, 0, 0);
  petal.addColorStop(0, '#fff6d8'); petal.addColorStop(0.3, '#fff3f3'); petal.addColorStop(0.75, '#f9c3d6'); petal.addColorStop(1, '#ec8fb2');
  g.fillStyle = petal; g.fillRect(S, 0, S, S);
  g.strokeStyle = 'rgba(214,110,150,.3)'; g.lineWidth = 3;
  for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(S * 1.5, S); g.quadraticCurveTo(S + S * i / 8, S * 0.5, S + S * lerp(0.35, 0.65, i / 8), 0); g.stroke(); }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return map;
}

function lilyPad(radius, random) {
  const position = [], uv = [], index = [], RINGS = 6, SIDES = 40, gap = 0.16 + random() * 0.14, curl = 0.02 + random() * 0.05, wave = random() * 6;
  for (let r = 0; r <= RINGS; r++) for (let s = 0; s <= SIDES; s++) {
    const k = r / RINGS, a = gap * (1 - 0.35 * k) + (s / SIDES) * (Math.PI * 2 - 2 * gap * (1 - 0.35 * k));
    const edge = Math.min(s, SIDES - s) / 3, d = k * (edge < 1 && k > 0.8 ? 1 - 0.09 * (1 - edge) ** 2 : 1) * (1 + 0.018 * Math.sin(a * 5 + wave));
    position.push(Math.cos(a) * d * radius, radius * (curl * k ** 7 * (1.2 + Math.sin(a * 3 + wave)) + 0.012 * k * Math.cos(a * 11)), Math.sin(a) * d * radius);
    uv.push(0.25 + Math.cos(a) * d * 0.245, 0.5 + Math.sin(a) * d * 0.49);
  }
  for (let r = 0; r < RINGS; r++) for (let s = 0; s < SIDES; s++) { const a = r * (SIDES + 1) + s, b = a + SIDES + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  return g;
}

function lilyFlower(size) {
  const parts = [], colours = [];
  const add = (g, tint) => { parts.push(plain(g)); colours.push(tint); };
  for (const [count, tilt, length, width, off] of [[9, 0.32, 1, 0.34, 0], [8, 0.72, 0.9, 0.31, 0.35], [6, 1.1, 0.72, 0.27, 0.1]]) for (let i = 0; i < count; i++) {
    const position = [], uv = [], index = [];
    for (let r = 0; r <= 6; r++) for (let s = 0; s <= 4; s++) { // cupped and pointed
      const k = r / 6, q = s / 4 - 0.5, w = width * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * k)) ** 0.7 * 2;
      position.push(q * w, 0.16 * k * k + 0.55 * q * q * w, k * length); uv.push(0.75 + q * 0.48, 0.01 + k * 0.98);
    }
    for (let r = 0; r < 6; r++) for (let s = 0; s < 4; s++) { const a = r * 5 + s, b = a + 5; index.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
    g.rotateX(-tilt).rotateY((i / count) * Math.PI * 2 + off).scale(size, size, size); g.computeVertexNormals();
    // Petals are thin: light them from above, whichever side is seen.
    const nn = g.attributes.normal; for (let k = 0; k < nn.count; k++) nn.setXYZ(k, nn.getX(k) * 0.25, 1, nn.getZ(k) * 0.25);
    add(g, [1, 1, 1]);
  }
  for (let i = 0; i < 26; i++) { // stamens
    const a = i * 2.4, r = 0.05 + 0.2 * Math.sqrt(i / 26);
    const g = new THREE.ConeGeometry(0.03, 0.34, 4).translate(0, 0.2, 0).rotateX(0.15 + r * 1.6).rotateY(a).translate(Math.sin(a) * r * 0.5, 0.02, Math.cos(a) * r * 0.5).scale(size, size, size);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.75, 0.05);
    add(g, [1, 0.72, 0.16]);
  }
  return parts.map((g, i) => tinted(g, colours[i]));
}

function tinted(g, [r, gr, b]) {
  const n = plain(g), count = n.attributes.position.count, c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.set([r, gr, b], i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return n;
}

/** Four sprays of maple leaves on thin twigs, in greys. */
function mapleTexture(random) {
  const SIZE = 1024, CELL = SIZE / 2, c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  const grey = (v) => { const k = Math.round(Math.min(1, v) * 255); return `rgb(${k},${k},${k})`; };
  const LOBES = [[-2.25, 0.42], [-1.5, 0.7], [-0.76, 0.92], [0, 1], [0.76, 0.92], [1.5, 0.7], [2.25, 0.42]];
  const leaf = (x, y, size, turn, value) => {
    g.save(); g.translate(x, y); g.rotate(turn);
    const trace = () => {
      g.beginPath(); g.moveTo(0, size * 0.1);
      LOBES.forEach(([a, l], i) => {
        const at = (angle, d) => [Math.sin(angle) * d * size, -Math.cos(angle) * d * size];
        const before = i ? (a + LOBES[i - 1][0]) / 2 : a - 0.45, [bx, by] = at(before, i ? 0.3 : 0.12), [mx, my] = at(a - 0.2, l * 0.62), [tx, ty] = at(a, l), [nx, ny] = at(a + 0.2, l * 0.62);
        g.lineTo(bx, by); g.lineTo(mx, my); g.lineTo(tx, ty); g.lineTo(nx, ny);
      });
      g.closePath();
    };
    trace(); g.fillStyle = grey(value); g.fill();
    g.strokeStyle = grey(value * 1.22); g.lineWidth = Math.max(1, size * 0.035);
    for (const [a, l] of LOBES) { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(a) * l * size * 0.85, -Math.cos(a) * l * size * 0.85); g.stroke(); }
    trace(); g.strokeStyle = 'rgba(30,30,30,.25)'; g.lineWidth = size * 0.03; g.stroke();
    g.restore();
  };
  for (let cell = 0; cell < 4; cell++) {
    const ox = CELL * (cell % 2), oy = CELL * (cell >> 1);
    g.strokeStyle = '#4a4038'; g.lineCap = 'round';
    const tips = [];
    for (let i = 0; i < 9; i++) { // twigs fan out from the foot of the card
      const a = (i / 8 - 0.5) * 2.1, l = CELL * (0.56 + 0.26 * random()) * Math.cos(a * 0.55);
      g.lineWidth = 4; g.beginPath(); g.moveTo(ox + CELL / 2, oy + CELL * 0.96);
      g.quadraticCurveTo(ox + CELL / 2 + Math.sin(a) * l * 0.35, oy + CELL * 0.96 - Math.cos(a) * l * 0.62, ox + CELL / 2 + Math.sin(a) * l, oy + CELL * 0.96 - Math.cos(a) * l); g.stroke();
      for (let k = 0.3; k <= 1.01; k += 0.17) tips.push([ox + CELL / 2 + Math.sin(a) * l * k, oy + CELL * 0.96 - Math.cos(a) * l * k, a, k]);
    }
    tips.sort(() => random() - 0.5);
    tips.forEach(([x, y, a], i) => {
      const s = CELL * (0.075 + 0.03 * random()), px = x + (random() - 0.5) * 34, py = y + (random() - 0.5) * 34;
      leaf(Math.min(ox + CELL - s, Math.max(ox + s, px)), Math.min(oy + CELL - s, Math.max(oy + s, py)), s, a + (random() - 0.5) * 1.5, 0.5 + 0.42 * (i / tips.length) + 0.08 * random());
    });
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return map;
}

/** A Japanese maple: forked stem, spreading limbs, flat layers of leaves. Foot at the origin. */
function maple(random, height, spread, tint) {
  const wood = [], leaf = { position: [], normal: [], uv: [], color: [], index: [] }, UP = new THREE.Vector3(0, 1, 0);
  const sprays = (at, way, scale) => {
    const count = 7;
    for (let i = 0; i < count; i++) {
      const turn = Math.atan2(way.x, way.z) + (i - (count - 1) / 2) * 0.85 + (random() - 0.5) * 0.5, tilt = 0.12 - 0.42 * random(), size = scale * (0.8 + 0.45 * random());
      const forward = new THREE.Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt));
      const across = new THREE.Vector3().crossVectors(UP, forward).normalize().applyAxisAngle(forward, (random() - 0.5) * 0.7), art = Math.floor(random() * 4);
      const y = (random() - 0.5) * 0.16, first = leaf.position.length / 3, light = 0.82 + 0.36 * random();
      const out = new THREE.Vector3(at.x, (at.y - height * 0.62) * 1.3, at.z).normalize().lerp(UP, 0.45).normalize();
      // Three rows, so a spray droops at its tip.
      for (let r = 0; r < 3; r++) for (const u of [-0.5, 0.5]) {
        const k = r / 2;
        for (const a of ['x', 'y', 'z']) leaf.position.push(at[a] + forward[a] * k * size + across[a] * u * size + (a === 'y' ? y - 0.2 * k * k * size : 0));
        leaf.normal.push(out.x, out.y, out.z);
        leaf.uv.push((art % 2 + u + 0.5) / 2, 1 - ((art >> 1) + 1 - k) / 2);
        leaf.color.push(tint[0] * light, tint[1] * light, tint[2] * light);
      }
      for (const r of [0, 2]) leaf.index.push(first + r, first + r + 1, first + r + 2, first + r + 1, first + r + 3, first + r + 2);
    }
  };
  const limb = (from, way, length, thick, level) => {
    const points = [from.clone()], step = way.clone(), at = from.clone(), parts = 4;
    for (let i = 0; i < parts; i++) {
      step.x += (random() - 0.5) * 0.45; step.z += (random() - 0.5) * 0.45; step.y += level ? -0.06 : (random() - 0.4) * 0.2;
      step.normalize(); at.addScaledVector(step, length / parts); points.push(at.clone());
    }
    const curve = new THREE.CatmullRomCurve3(points), sides = level > 1 ? 5 : 9, segments = level > 1 ? 5 : 10, tube = new THREE.TubeGeometry(curve, segments, 1, sides), p = tube.attributes.position, centre = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { // taper, with a flare at the root
      const k = Math.floor(i / (sides + 1)) / segments;
      curve.getPointAt(k, centre);
      const r = thick * lerp(1, 0.55, k) * (level ? 1 : 1 + 0.7 * Math.max(0, 0.25 - k) * 4 * (0.8 + 0.3 * Math.cos(i % (sides + 1) * 2.1)));
      p.setXYZ(i, centre.x + (p.getX(i) - centre.x) * r, centre.y + (p.getY(i) - centre.y) * r, centre.z + (p.getZ(i) - centre.z) * r);
    }
    const uv = tube.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * (level ? 1 : 2), uv.getX(i) * length * 1.2);
    wood.push(plain(tube));
    if (level >= 1) for (const k of level > 1 ? [0.5, 1] : [1]) sprays(curve.getPointAt(k), step, 0.46 + 0.1 * random());
    if (level > 1) return;
    const count = level ? 6 : 6, turn = random() * 6.3;
    for (let i = 0; i < count; i++) {
      const k = level ? 0.35 + 0.6 * (i / (count - 1)) : 0.55 + 0.45 * (i / (count - 1)), a = turn + i * 2.4, base = curve.getPointAt(k);
      const next = new THREE.Vector3(Math.cos(a), level ? 0.18 + 0.2 * random() : 0.55 + 0.5 * (i / count), Math.sin(a)).addScaledVector(step, level ? 0.8 : 0.1).normalize();
      limb(base, next, (level ? 0.3 : 0.5) * spread * (0.8 + 0.4 * random()), thick * lerp(0.62, 0.4, k), level + 1);
    }
  };
  limb(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3((random() - 0.5) * 0.5, 1, (random() - 0.5) * 0.5).normalize(), height * 0.52, 0.02 * height + 0.02, 0);
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(leaf[name], size));
  g.setIndex(leaf.index);
  return [mergeGeometries(wood), g];
}

export const pondStyle = () => new URLSearchParams(location.search).get('pond') !== 'old';

/** at: world position of the pond's middle at lawn height; shore(angle, grow) gives its outline; hidden spots are in local metres. */
export function buildPond({ root, toon, stoneMaterial, barkMap, shore, at, trees, lanterns }) {
  let seed = 4711;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (geometry, material, name, place = at) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(place); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const WATER = 0.2;

  // The bank: one closed ring, so the water ends against wet stone and never against the air.
  const profile = [[0.66, -0.02], [0.5, 0.07], [0.36, 0.19], [0.24, 0.245], [0.15, 0.235], [0.06, 0.17], [-0.04, 0.08], [-0.16, 0.0]], AROUND = 220;
  const bank = new THREE.BufferGeometry(), position = [], index = [];
  for (let i = 0; i <= AROUND; i++) for (const [grow, y] of profile) {
    const a = (i % AROUND) / AROUND * Math.PI * 2, wobble = 0.05 * Math.sin(a * 17 + 1) + 0.03 * Math.sin(a * 41), [x, z] = shore(a, grow + wobble);
    position.push(x, y + (y > 0.1 ? 0.012 * Math.sin(a * 53 + grow * 9) : 0), z);
  }
  const P = profile.length;
  for (let i = 0; i < AROUND; i++) for (let k = 0; k + 1 < P; k++) { const a = i * P + k, b = a + P; index.push(a, a + 1, b, b, a + 1, b + 1); }
  bank.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); bank.setIndex(index); bank.computeVertexNormals();
  const stone = [weather(bank, { wet: WATER - 0.01, moss: 1, base: [0.66, 0.62, 0.52] })];

  const kinds = Array.from({ length: 7 }, () => boulder(random, 6)), pebbles = Array.from({ length: 4 }, () => boulder(random, 3));
  const place = (source, x, y, z, sx, sy, sz, turn) => {
    const g = source.clone().scale(sx, sy, sz).rotateX((random() - 0.5) * 0.35).rotateY(turn).translate(x, y, z), tone = 0.86 + 0.24 * random(), warm = 0.05 * random();
    g.computeVertexNormals();
    stone.push(weather(g, { wet: WATER + 0.005, moss: 0.75 * random(), base: [tone * (1 + warm), tone, tone * (1 - warm)] }));
  };
  let a = 0, n = 0;
  while (a < Math.PI * 2 - 0.04) { // big and small stones, shoulder to shoulder
    const big = n % 5 === 0 ? 0.4 + 0.1 * random() : 0.2 + 0.13 * random(), step = (big * 1.62) / 3.6, [x, z] = shore(a + step / 2, 0.24 + 0.1 * random()), half = Math.min(big, 0.44);
    place(kinds[n++ % 7], x, 0.1 + half * 0.22, z, big, half * (0.62 + 0.3 * random()), half * (0.72 + 0.2 * random()), -(a + step / 2) + Math.PI / 2 + (random() - 0.5) * 0.35);
    a += step;
  }
  for (let i = 0; i < 74; i++) { // small ones in the joints, some of them under water
    const b = random() * Math.PI * 2, low = i % 3 === 0, [x, z] = shore(b, low ? -0.1 - 0.25 * random() : 0.02 + 0.55 * random()), s = 0.05 + 0.08 * random();
    place(pebbles[i % 4], x, low ? 0.04 : 0.13, z, s * 1.3, s * 0.8, s, random() * 6);
  }

  // Lanterns: all the stone in one mesh; the paper stays separate, it lights the garden.
  const paperMaterial = toon({ color: 0xffe3b4, emissive: 0xffa94d, emissiveIntensity: 2.5 });
  for (const [kind, x, z, turn, lift = 0] of lanterns) {
    const [parts, paper] = kind === 'kasuga' ? kasuga() : yukimi();
    for (const part of parts) stone.push(weather(part.rotateY(turn).translate(x, lift, z), { metres: 0.5, moss: 0.6, base: [0.8, 0.86, 0.92] }));
    add(paper.rotateY(turn), paperMaterial, 'garden-lantern', new THREE.Vector3(at.x + x, at.y + lift, at.z + z)).castShadow = false;
  }
  add(mergeGeometries(stone), stoneMaterial, 'garden-rim');

  // Water lilies in three groups, none on top of another.
  const leaves = [], taken = [];
  for (const [cx, cz, wide, count] of [[-0.6, -1.7, 1.0, 11], [2.0, 1.4, 0.95, 10], [-1.9, 1.3, 0.6, 5]]) {
    let blooms = count > 5 ? 2 : 1;
    for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
      const b = random() * 6.283, d = Math.sqrt(random()) * wide, x = cx + Math.cos(b) * d, z = cz + Math.sin(b) * d * 0.7, flower = blooms > 0 && i > 1, r = flower ? 0.13 : 0.12 + 0.13 * random();
      if (taken.some(([tx, tz, tr]) => Math.hypot(tx - x, tz - z) < (tr + r) * 0.96)) continue;
      taken.push([x, z, r]); i++;
      if (flower) { blooms--; for (const g of lilyFlower(0.13)) leaves.push(g.translate(x, WATER + 0.015, z)); continue; }
      const old = random(), tint = old < 0.16 ? [1.25, 0.8, 0.5] : [0.8 + 0.4 * random(), 0.92 + 0.2 * random(), 0.75];
      leaves.push(tinted(lilyPad(r, random).rotateY(random() * 6.3).translate(x, WATER + 0.006 + 0.004 * random(), z), tint));
    }
  }
  const lily = toon({ map: padTexture(), vertexColors: true, side: THREE.DoubleSide, name: 'garden-lily' });
  lily.customProgramCacheKey = () => 'garden-lily';
  lily.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;'); };
  add(mergeGeometries(leaves), lily, 'garden-pad');

  const foliage = toon({ map: mapleTexture(random), alphaTest: 0.4, vertexColors: true, side: THREE.DoubleSide, name: 'vegetation-garden' });
  foliage.customProgramCacheKey = () => 'garden-maple';
  foliage.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;') // both sides take the crown's own direction
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.34, .36, .2) * dot(irradiance, vec3(.21, .72, .07));`);
  };
  const bark = toon({ map: barkMap, color: 0x9aa39c, name: 'vegetation-garden' });
  for (const [x, z, height, spread, tint] of trees) {
    const [wood, crown] = maple(random, height, spread, tint), foot = new THREE.Vector3(at.x + x, at.y, at.z + z);
    add(wood, bark, 'garden-maple', foot); add(crown, foliage, 'garden-maple', foot);
  }
  return { stones: n };
}

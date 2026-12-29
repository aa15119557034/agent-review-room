import * as THREE from 'three';
import { TAU, canvas, lathe, openShop, random } from './shop-kit.js';
import { bicycleBoard, bookBoard, covers, latteBoard, ramenBoard, sodaBoard, tulipBoard } from './lab-shop-art.js';

// 实验区街上其余的店面，按「桜月堂」的标准换（只在 ?lab=1 时安装，`?shopfront=old` 全部保留原来的）：
// 花店 W2、喫茶はるいろ E1、こもれび書店 W4、春風 E5、サイクル丸山 W6、ひだまりマート W1。
// 盆、箱、桶、凳、长椅、工具箱是 Poly Haven，灌木和小树是 Quaternius，都是 CC0；花、书、面碗、立牌用代码做。

const PH = './props-ph/', VEG = './veg-q/';
const pick = (q, list) => list[Math.floor(q() * list.length) % list.length];

/** A clay or glazed pot with something growing in it. */
function planted(shop, x, z, { pot = 'ceramic_pot', tall = 0.3, colour, plant = 'Bush_Common_Flowers', high = 0.5, turn = 0, tint, y = shop.ground(x, z) }) {
  shop.place(`${PH}${pot}.gltf`, x, y, z, tall, turn, colour);
  shop.place(`${VEG}${plant}.gltf`, x, y + tall * 0.74, z, high, turn * 2 + 1, tint);
}

function florist(shop) {
  const { ground, box, wood, group, bloom, leafy, toon, add, card, part, put } = shop, q = random(211);
  shop.clear([[-3.14, -1.3, 0.03, 1.7, -2.36, -0.1], [1.0, 3.25, 0.03, 1.95, -2.36, -0.1],
    [-3.1, -1.6, 0.05, 1.3, 0.2, 1.15], [1.9, 3.05, 0.05, 1.2, 0.15, 1.1]], [[-2.3, 0.6], [2.3, 0.6]]);
  shop.foot(-2.3, 0.6); shop.foot(2.3, 0.6);
  part('bucket', lathe([[0.088, 0], [0.118, 0.24], [0.125, 0.243], [0.125, 0.252], [0.115, 0.252], [0.107, 0.2], [0, 0.2]], 20), toon({ color: 0xffffff, side: THREE.DoubleSide }));
  const TIN = ['#c3cbd1', '#c3cbd1', '#a9c4bd', '#e7dfd0'];
  const greens = ['#6f9a4c', '#86ad58', '#5c8a48'];
  /** A bucket of one kind: stems fan out, the middle ones stand tallest. */
  const bucket = (x, y, z, kind, colours, n = 11, long = 0.3, scale = 1) => {
    put('bucket', x, y, z, { turn: q() * 6, colour: pick(q, TIN) });
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + q() * 0.5, r = Math.sqrt((i + 0.4) / n);
      bloom(kind, x + Math.sin(a) * r * 0.05, y + 0.16, z + Math.cos(a) * r * 0.05, long * (1.14 - r * 0.3) + q() * 0.03, r * 0.42, a, pick(q, colours), scale * (0.92 + q() * 0.16));
    }
    for (let i = 0; i < 9; i++) leafy(kind === 'tulip' ? 'blade' : 'leaf', x, y + 0.18, z, long * (0.55 + q() * 0.35), i * 0.7 + q(), 0.35 + q() * 0.4, pick(q, greens));
  };
  const KINDS = [
    [['tulip', ['#f0708f', '#f7a9bb'], 12, 0.3, 1.1], ['sunflower', ['#ffc62e', '#ffd65a'], 6, 0.34], ['tulip', ['#ffd34a', '#ffe27d'], 12, 0.3, 1.1], ['gerbera', ['#ff7b4a', '#ffd04f', '#ff5f7e'], 9, 0.26]],
    [['rose', ['#d6334a', '#e8506a'], 11, 0.28, 1.1], ['mist', ['#ffffff'], 10, 0.3], ['rose', ['#ffc3cf', '#fff1ea'], 11, 0.28, 1.1], ['lavender', ['#9a7fd6', '#b59be6'], 18, 0.32, 1.3]],
    [['gerbera', ['#ffffff', '#ffd9e4'], 9, 0.32], ['tulip', ['#a77ad1', '#c9a4e4'], 11, 0.34, 1.1], ['rose', ['#ffb45e', '#ffd28a'], 10, 0.34, 1.1], ['tulip', ['#ffffff', '#fdf0e2'], 11, 0.34, 1.1]]];
  const base = ground(-2.2, 0.0), stand = group(-2.25, base, -1.05, 0.16);
  const W = 1.62, STEP = [[0.24, 0.42], [0.52, 0.06], [0.8, -0.3]];
  for (const [y, z] of STEP) {
    for (let i = 0; i < 3; i++) box(W, 0.024, 0.108, wood.light, 0, y, z + (i - 1) * 0.116, stand);
    box(W, 0.06, 0.02, wood.dark, 0, y - 0.03, z + 0.176, stand);
    for (const x of [-W / 2 + 0.03, W / 2 - 0.03]) { box(0.05, y, 0.05, wood.dark, x, y / 2, z + 0.13, stand); box(0.05, y, 0.05, wood.dark, x, y / 2, z - 0.14, stand); }
  }
  const NAMES = [['チューリップ', '200円'], ['ひまわり', '300円'], ['バラ', '300円'], ['ガーベラ', '250円'], ['ラベンダー', '180円'], ['かすみ草', '350円']];
  const c = Math.cos(0.16), s = Math.sin(0.16), onStand = (x, z) => [-2.25 + x * c + z * s, -1.05 - x * s + z * c];
  STEP.forEach(([y, z], row) => KINDS[row].forEach((kind, i) => { const [X, Z] = onStand(-0.585 + i * 0.39, z); bucket(X, base + y + 0.012, Z, ...kind); }));
  for (const [i, [name, price]] of NAMES.slice(0, 3).entries()) card(name, price, -0.5 + i * 0.42, STEP[0][0] + 0.012, 0.585, { parent: stand, ink: '#3c5a2c', paper: '#fffdf2' });
  for (const [x, z, kind] of [[-1.2, -1.75, ['gerbera', ['#ff5f7e', '#ffd04f', '#ffffff'], 9, 0.36]]]) bucket(x, ground(x, z), z, ...kind);

  // Right side: crates of potted flowers, hydrangeas, wrapped bouquets and cut cherry branches.
  const y0 = ground(2.1, -0.15);
  shop.place(`${PH}wooden_crate_02.gltf`, 1.75, y0, -1.72, 0.32, 0.05, 'lift2');
  shop.place(`${PH}wooden_crate_02.gltf`, 2.5, y0, -1.76, 0.32, -0.06, 'lift2');
  shop.place(`${PH}wooden_crate_02.gltf`, 2.16, y0 + 0.32, -1.88, 0.32, 0.03, 'lift2');
  const cone = new THREE.ConeGeometry(0.12, 0.34, 20, 1, true).rotateX(Math.PI);
  part('wrap', cone, toon({ side: THREE.DoubleSide }));
  [['#f6d7df', 'rose', ['#ffc3cf', '#ffffff', '#e8506a']], ['#fff3d6', 'gerbera', ['#ffb03a', '#ffd86a', '#ffffff']], ['#dfe9f7', 'tulip', ['#c9a4e4', '#ffffff', '#f7a9bb']]].forEach(([paper, kind, colours], i) => {
    const x = 1.9 + i * 0.27, y = y0 + 0.66, z = -1.84;
    put('wrap', x, y + 0.15, z, { tilt: 0.22, colour: paper });
    for (let k = 0; k < 9; k++) { const a = k * 2.4, r = Math.sqrt(k / 9) * 0.085; bloom(kind, x + Math.sin(a) * r, y + 0.2, z + 0.03 + Math.cos(a) * r, 0.13 - r * 0.35, 0.22 + r * 2, a, pick(q, colours), 1); }
    for (let k = 0; k < 6; k++) leafy('leaf', x, y + 0.24, z + 0.03, 0.17, k * 1.05, 0.7, pick(q, greens));
  });
  ['Flower_3_Group', 'Flower_4_Group', 'Flower_3_Group', 'Flower_4_Group'].forEach((plant, i) => {
    const x = [1.52, 2.9, 1.95, 2.42][i], z = [-1.62, -1.6, -1.42, -1.4][i], y = i < 2 ? y0 + 0.32 : y0;
    planted(shop, x, z, { pot: 'planter_pot_clay', tall: 0.15, plant, high: 0.24, turn: i, y });
  });
  const hydrangea = (x, z, colours, k = 1) => {
    const y = ground(x, z);
    shop.place(`${PH}ceramic_pot.gltf`, x, y, z, 0.25 * k, x, 'glaze#dfe6e4');
    for (let i = 0; i < 6; i++) { const a = i * TAU / 5 + x, r = i < 5 ? 0.15 * k : 0; bloom('hydrangea', x, y + 0.2 * k, z, (0.24 - r * 0.45) * k, i < 5 ? 0.75 : 0.05, a, pick(q, colours), 1.12 * k); }
    for (let i = 0; i < 12; i++) leafy('leaf', x, y + 0.21 * k, z, 0.3 * k, i * 0.52, 0.95, pick(q, greens));
  };
  hydrangea(1.62, -0.72, ['#7f9fe0', '#a7b8f0', '#8f86dc']); hydrangea(2.36, -0.62, ['#f49ab9', '#f8bdd0', '#e87fa6']); hydrangea(-1.28, -0.5, ['#a7b8f0', '#d3c0ee'], 0.85);
  card('アジサイ', '鉢 2,800円', 2.0, ground(2, -0.5), -0.42, { ink: '#3c4f8a', paper: '#f8faff' });
  // Cherry branches in a tall bucket.
  {
    const x = 1.12, z = -1.86, y = ground(0.8, -1.5), bark = toon({ color: 0x6a4a40 });
    put('bucket', x, y, z, { scale: [1.35, 1.75, 1.35], colour: '#a9c4bd' });
    shop.kind('blossom');
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + 0.3, lean = 0.12 + (i % 3) * 0.1, long = 0.95 + (i % 3) * 0.16, twig = group(x, y + 0.36, z, a);
      const curve = new THREE.CatmullRomCurve3([0, 0.35, 0.7, 1].map((t) => new THREE.Vector3(Math.sin(t * 5 + i) * 0.035, t * long, t * t * long * Math.tan(lean))));
      add(new THREE.TubeGeometry(curve, 10, 0.0075, 5), bark, 0, 0, 0, twig);
      for (let k = 0; k < 26; k++) {
        const t = 0.25 + k / 26 * 0.75, p = curve.getPoint(t);
        put('blossom', p.x + (q() - 0.5) * 0.07, p.y + (q() - 0.5) * 0.05, p.z + (q() - 0.5) * 0.07, { turn: q() * 6, tilt: 0.3 + q() * 1.2, scale: 1.25 + q() * 0.4, colour: pick(q, ['#ffdbe5', '#f9b9cb', '#fff0f4']), parent: twig });
      }
    }
  }
  shop.board(0.86, ground(0.4, 0.75), 0.6, -0.12, tulipBoard(shop.text), wood.light);
  planted(shop, -2.78, 0.62, { tall: 0.32, colour: 'glaze#e6ddcb', plant: 'Bush_Common_Flowers', high: 0.55, turn: 0.6 });
  shop.place(`${PH}plastic_crate_02.gltf`, 2.82, ground(2.0, 0.7), 0.62, 0.27, 0.12, '#86b8a4');
  shop.place(`${VEG}Bush_Common.gltf`, 2.82, ground(2.0, 0.7) + 0.14, 0.62, 0.34, 0.4);
}
function cafe(shop) {
  const { ground, box, wood, bloom, leafy, toon, add, part, put } = shop, q = random(77), deck = 0.24;
  shop.clear([[-5.35, -4.3, 0.03, 2.3, -3.76, -2.72], [-2.45, -1.96, 0.03, 0.8, -3.7, -3.2],
    [-3.7, -2.65, 0.05, 1.25, 0.15, 1.3], [3.5, 4.72, 0.05, 1.1, 0.05, 1.0]], [[-4.8, 0.6], [4.8, 0.6]]);
  // An olive by the door, blue-glazed pot.
  shop.place(`${PH}ceramic_pot.gltf`, -4.78, deck, -3.3, 0.46, 0.4, 'glaze#6d93b8');
  shop.place(`${VEG}Bush_Common.gltf`, -4.78, deck + 1.02, -3.3, 0.78, 0.8, '#cfdcc0');
  add(new THREE.CylinderGeometry(0.02, 0.032, 0.95, 8), toon({ color: 0x7a6250 }), -4.78, deck + 0.78, -3.3);
  planted(shop, -2.2, -3.42, { pot: 'planter_pot_clay', tall: 0.3, plant: 'Bush_Common_Flowers', high: 0.44, y: deck });
  const soil = toon({ color: 0x5b4434 });
  // Lavender and daisies in wooden boxes along the open edge of the deck.
  for (const [n, x] of [-0.35, 1.2, 2.75, 4.3].entries()) {
    const z = -1.26, y = deck + 0.29, wide = 1.02;
    shop.place(`${PH}planter_box_01.gltf`, x, deck, z, 0.34, 0, '#f0d9bd').then((model) => { model.scale.x *= 1.3; model.scale.z *= 0.72; });
    box(1.1, 0.02, 0.22, soil, x, deck + 0.27, z);
    for (let i = 0; i < 46; i++) {
      const X = x + (q() - 0.5) * wide, Z = z + (q() - 0.5) * 0.16, a = q() * 6;
      if (n % 2 === 0) bloom('lavender', X, y, Z, 0.2 + q() * 0.13, q() * 0.3, a, pick(q, ['#8f76d8', '#a58be4', '#b9a2ee']), 1.35);
      else bloom('gerbera', X, y, Z, 0.13 + q() * 0.12, 0.15 + q() * 0.35, a, pick(q, ['#ffffff', '#fff3d0', '#ffd0dc']), 0.9);
      if (i % 2) leafy('blade', X, y - 0.02, Z, 0.17 + q() * 0.1, q() * 6, 0.3 + q() * 0.4, pick(q, ['#7f9f66', '#93b071', '#6d8f57']));
    }
  }
  // Coffee and cake on both tables.
  const white = toon({ color: 0xffffff });
  part('cup', lathe([[0.018, 0], [0.03, 0.012], [0.041, 0.05], [0.043, 0.056], [0.038, 0.054], [0.034, 0.044], [0, 0.044]]), white);
  part('cupEar', new THREE.TorusGeometry(0.016, 0.0045, 6, 14).translate(0.05, 0.03, 0), white);
  part('plate', lathe([[0, 0.003], [0.045, 0.003], [0.07, 0.012], [0.072, 0.014], [0.045, 0.007], [0, 0.007]], 28), white);
  part('disc', new THREE.CylinderGeometry(1, 1, 1, 24), white);
  part('wedge', new THREE.CylinderGeometry(0.075, 0.075, 1, 10, 1, false, -0.42, 0.84).translate(0, 0.5, -0.045), white);
  part('ball', new THREE.SphereGeometry(1, 14, 10), white);
  const top = deck + 0.725;
  const coffee = (x, z, a) => {
    put('plate', x, top, z); put('cup', x, top + 0.006, z, { turn: a }); put('cupEar', x, top + 0.006, z, { turn: a });
    put('disc', x, top + 0.052, z, { scale: [0.035, 0.002, 0.035], colour: '#9a6237' }); put('disc', x, top + 0.0535, z, { scale: [0.018, 0.0015, 0.024], colour: '#fbe6cb' });
  };
  const cake = (x, z, a, sponge, cream, berry) => {
    put('plate', x, top, z, { scale: 1.2 });
    [[sponge, 0.022], [cream, 0.007], [sponge, 0.02], [cream, 0.012]].reduce((y, [colour, h]) => { put('wedge', x, y, z, { turn: a, scale: [1, h, 1], colour }); return y + h; }, top + 0.009);
    put('ball', x, top + 0.082, z, { scale: [0.013, 0.016, 0.013], colour: berry });
  };
  coffee(0.52, -2.24, 2); coffee(0.9, -2.45, -0.8); cake(0.72, -2.12, 2.6, '#ffe7b0', '#fffaf2', '#e23b4e');
  coffee(3.34, -2.22, 2.2); coffee(3.68, -2.46, -0.6); cake(3.55, -2.1, 3.6, '#7a4a2e', '#f7c9d6', '#e23b4e'); cake(3.36, -2.5, 0.7, '#e9efb9', '#fffaf2', '#8dbb4e');
  // A string of warm bulbs under the edge of the awning.
  const wire = toon({ color: 0x2f2a2c }), points = [], POSTS = 7, x0 = -4.7, x1 = 5.0;
  for (let i = 0; i <= POSTS * 6; i++) { const t = i / (POSTS * 6), u = (t * POSTS) % 1; points.push(new THREE.Vector3(x0 + (x1 - x0) * t, 2.37 - 0.4 * u * (1 - u), -2.02)); }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 120, 0.006, 5), wire, 0, 0, 0);
  const glow = toon({ color: 0xfff0cf, emissive: 0xffb45e, emissiveIntensity: 1.5, name: 'lab-paper-lantern' }), bulb = lathe([[0, -0.05], [0.022, -0.043], [0.034, -0.022], [0.032, 0], [0.016, 0.026], [0.012, 0.034]], 12), socket = new THREE.CylinderGeometry(0.014, 0.014, 0.036, 8);
  for (let i = 0; i < 21; i++) { const p = points[1 + i * 2]; add(bulb, glow, p.x, p.y - 0.06, p.z).castShadow = false; add(socket, wire, p.x, p.y - 0.016, p.z); }
  shop.board(-3.15, ground(-3.95, 0.7), 0.72, -0.1, latteBoard(shop.text), wood.dark);
  planted(shop, 4.0, 0.42, { tall: 0.34, colour: 'glaze#6d93b8', plant: 'Bush_Common_Flowers', high: 0.6 });
  planted(shop, 4.52, 0.66, { pot: 'planter_pot_clay', tall: 0.2, plant: 'Flower_4_Group', high: 0.3 });
  shop.foot(4.8, 0.6);
}

function bookshop(shop) {
  const { ground, box, wood, group, toon, add, part, put, text } = shop, q = random(5);
  shop.clear([[1.36, 3.7, 0.04, 1.62, -2.27, -1.45], [0.2, 0.9, 0.04, 1.1, -1.25, -0.62], [-1.62, -1.2, 0.04, 0.7, -2.15, -1.7], [-3.3, -2.2, 0.05, 1.25, 0.2, 1.25]], [[-3.05, 0.6], [3.05, 0.6]]);
  shop.foot(-3.05, 0.6);
  // Magazine rack: oak ends, three leaning rows, a green header.
  const sheet = canvas(1024, 1056, covers(text)), paper = toon({ map: sheet, side: THREE.DoubleSide }), page = (i) => {
    const g = new THREE.BoxGeometry(0.205, 0.282, 0.008), uv = g.attributes.uv, u = i % 4, v = 2 - Math.floor(i / 4);
    for (let k = 0; k < uv.count; k++) { const front = k >= 16 && k < 20; uv.setXY(k, (u + (front ? 0.01 + uv.getX(k) * 0.98 : 0.5)) / 4, (v + (front ? 0.01 + uv.getY(k) * 0.98 : 0.04)) / 3); }
    return g;
  };
  const W = 2.12, rack = group(2.52, ground(1.1, -1.3), -1.96);
  for (const e of [-1, 1]) {
    const side = new THREE.Shape([[0.24, 0], [-0.24, 0], [-0.24, 1.42], [-0.1, 1.42], [0.24, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
    add(new THREE.ExtrudeGeometry(side, { depth: 0.035, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(e * W / 2 + 0.0175, 0, 0), wood.light, 0, 0, 0, rack);
  }
  box(W, 1.3, 0.02, wood.light, 0, 0.72, -0.23, rack); box(W, 0.09, 0.46, wood.dark, 0, 0.06, 0, rack);
  for (let row = 0; row < 3; row++) {
    const y = 0.2 + row * 0.34, z = 0.2 - row * 0.125;
    box(W - 0.04, 0.018, 0.13, wood.light, 0, y, z - 0.04, rack); box(W - 0.04, 0.05, 0.014, wood.dark, 0, y + 0.025, z + 0.03, rack);
    for (let i = 0; i < 9; i++) for (let back = 0; back < 2; back++) {
      const mag = add(page((i + row * 4) % 12), paper, -0.916 + i * 0.229 + (q() - 0.5) * 0.008, y + 0.15 + back * 0.012, z - 0.03 - back * 0.018, rack);
      mag.rotation.x = -0.24; mag.rotation.z = (q() - 0.5) * 0.03;
    }
  }
  box(W + 0.04, 0.2, 0.05, wood.dark, 0, 1.5, -0.2, rack);
  add(new THREE.PlaneGeometry(W - 0.04, 0.16), toon({ map: canvas(1024, 80, (g, w, h) => { g.fillStyle = '#2f5d46'; g.fillRect(0, 0, w, h); text(g, '週刊誌 ・ 月刊誌   本日発売', w / 2, h / 2 + 2, w - 60, 52, '#fdf3d6', 'serif', 800); }) }), 0, 1.5, -0.172, rack).castShadow = false;

  // Bargain cart under the window: two decks of paperbacks, spines to the street.
  const spine = canvas(64, 256, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(40,30,30,.75)';
    for (let i = 0; i < 6; i++) g.fillRect(w * 0.32, 34 + i * 20, w * 0.36, 13);
    g.fillRect(0, 12, w, 5); g.fillStyle = 'rgba(255,255,255,.95)'; g.fillRect(0, 196, w, 40); g.fillStyle = 'rgba(40,30,30,.6)'; g.fillRect(w * 0.3, 208, w * 0.4, 14);
  });
  part('book', new THREE.BoxGeometry(1, 1, 1), toon({ map: spine }));
  const COLOURS = ['#c94f3f', '#e9b44c', '#3e7a9c', '#5a9367', '#f2e6cf', '#8a5a83', '#e58a9a', '#2f4a70', '#d9793d', '#9cc2b0', '#fff6e2', '#6f4a39'];
  const cartX = -1.12, cartZ = -1.72, cart = group(cartX, ground(-0.6, -1.3), cartZ), CW = 1.02;
  for (const x of [-CW / 2, CW / 2]) for (const z of [-0.2, 0.2]) { box(0.045, 0.92, 0.045, wood.dark, x, 0.52, z, cart); const wheel = add(new THREE.TorusGeometry(0.032, 0.014, 8, 14), toon({ color: 0x33363c }), x, 0.045, z, cart); wheel.rotation.y = Math.PI / 2; }
  for (const y of [0.24, 0.66]) {
    box(CW, 0.022, 0.42, wood.light, 0, y, 0, cart); box(CW, 0.05, 0.016, wood.light, 0, y + 0.03, 0.212, cart);
    for (let depth = 0; depth < 2; depth++) for (let x = -CW / 2 + 0.05; x < CW / 2 - 0.05;) {
      const thick = 0.012 + q() * 0.022, tall = 0.15 + Math.floor(q() * 4) * 0.018, lean = q() < 0.08 ? 0.16 : 0;
      put('book', x + thick / 2, y + 0.011 + tall / 2, 0.12 - depth * 0.17, { roll: lean, scale: [thick, tall, 0.115], colour: pick(q, COLOURS), parent: cart });
      x += thick + 0.0015 + lean * 0.12;
    }
  }
  add(new THREE.PlaneGeometry(0.66, 0.2), toon({ map: canvas(660, 200, (g, w, h) => { g.fillStyle = '#ffd84a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c8392f'; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20); text(g, '古本 100円', w / 2, h / 2 + 4, w - 70, 118, '#c8392f', 'serif'); }), side: THREE.DoubleSide }), 0, 1.09, 0.17, cart).rotation.x = -0.12;
  shop.solid(cartX, cartZ, CW + 0.06, 0.48, ground(-0.6, -1.3), 1);
  // A stool with a pile somebody left, and a pot of flowers by the door.
  const sx = 0.98, sz = -1.72, sy = ground(1.1, -1.3);
  shop.place(`${PH}wooden_stool_02.gltf`, sx, sy, sz, 0.42, 0.5);
  planted(shop, sx, sz, { pot: 'planter_pot_clay', tall: 0.15, plant: 'Flower_3_Group', high: 0.26, y: sy + 0.42 });
  shop.board(-1.86, ground(-1.4, 0.75), 0.6, 0.1, bookBoard(text), wood.dark);
}

/** A bowl of ramen, tipped towards the street like a wax sample. */
function ramen(shop) {
  const { ground, box, wood, group, toon, add, part, put, text } = shop, q = random(31);
  shop.clear([[-1.75, -1.2, 0.05, 0.75, -1.25, -0.6], [-3.5, -2.55, 0.05, 1.25, -1.0, -0.15], [-3.3, -2.15, 0.05, 1.25, 0.2, 1.25],
    [-1.98, -1.32, 1.7, 2.85, -1.4, -0.72], [0.74, 1.4, 1.7, 2.85, -1.4, -0.72]], [[-3.05, 0.6], [3.05, 0.6]]);
  shop.foot(-3.05, 0.6);
  // Food case under the menu.
  const y0 = ground(1.5, -0.6), glass = shop.group(2.25, y0, -1.24), W = 1.5, white = toon({ color: 0xffffff, emissive: 0x4a3a28 });
  box(W, 0.42, 0.42, wood.dark, 0, 0.21, 0, glass); box(W + 0.05, 0.03, 0.46, wood.light, 0, 0.435, 0, glass); box(W + 0.05, 0.05, 0.46, wood.dark, 0, 1.13, 0, glass);
  for (const x of [-W / 2, W / 2]) for (const z of [-0.2, 0.2]) box(0.03, 0.7, 0.03, wood.dark, x, 0.78, z, glass);
  add(new THREE.PlaneGeometry(W - 0.03, 0.66), toon({ color: 0xffefd0, emissive: 0xffc98a, emissiveIntensity: 0.55, name: 'lab-paper-lantern' }), 0, 0.78, -0.195, glass);
  box(W - 0.04, 0.012, 0.17, wood.pale, 0, 0.78, -0.1, glass);
  const pane = add(new THREE.PlaneGeometry(W - 0.03, 0.66), toon({ color: 0xdff2fa, transparent: true, opacity: 0.1, depthWrite: false }), 0, 0.78, 0.205, glass);
  pane.castShadow = pane.receiveShadow = false;
  part('bowl', lathe([[0.034, 0], [0.036, 0.012], [0.072, 0.034], [0.098, 0.074], [0.102, 0.08], [0.096, 0.08], [0.09, 0.066], [0, 0.066]], 30), toon({ side: THREE.DoubleSide, emissive: 0x3a2c20 }));
  part('disc', new THREE.CylinderGeometry(1, 1, 1, 26), white); part('ball', new THREE.SphereGeometry(1, 14, 10), white); part('slab', new THREE.BoxGeometry(1, 1, 1), white);
  part('noodle', new THREE.TorusGeometry(0.03, 0.0032, 5, 18), white);
  part('dumpling', lathe([[0, -0.012], [0.02, -0.011], [0.022, 0], [0.011, 0.017], [0, 0.019]], 14).scale(1.6, 1, 0.8), white);
  const bowl = (x, y, z, outside, soup, extra, k = 1.4) => {
    const b = new THREE.Group(); b.position.set(2.25 + x, y0 + y, -1.24 + z); b.rotation.set(0.62, 0, 0); b.scale.setScalar(k);
    const on = (key, X, Y, Z, options) => put(key, X, Y, Z, { ...options, parent: b });
    on('bowl', 0, 0, 0, { colour: outside }); on('disc', 0, 0.069, 0, { scale: [0.09, 0.004, 0.09], colour: soup });
    for (let i = 0; i < 9; i++) { const a = q() * 6; on('noodle', Math.cos(a) * 0.035, 0.073, Math.sin(a) * 0.035 + 0.01, { tilt: Math.PI / 2 + (q() - 0.5) * 0.35, turn: q() * 6, scale: 0.7 + q() * 0.6, colour: '#ffe39a' }); }
    for (const [X, Z] of [[-0.04, -0.02], [-0.012, -0.038]]) { on('disc', X, 0.081, Z, { tilt: 0.12, scale: [0.031, 0.007, 0.027], colour: '#a5603c' }); on('disc', X, 0.0852, Z, { tilt: 0.12, scale: [0.025, 0.003, 0.021], colour: '#ebb08e' }); }
    on('ball', 0.038, 0.08, 0.022, { scale: [0.023, 0.012, 0.019], colour: '#fffaf0' }); on('ball', 0.038, 0.0875, 0.022, { scale: [0.0125, 0.007, 0.011], colour: '#ff9c2e' });
    on('slab', 0.05, 0.105, -0.05, { tilt: -0.25, turn: -0.4, scale: [0.045, 0.062, 0.003], colour: '#22352a' });
    on('disc', -0.025, 0.08, 0.035, { scale: [0.015, 0.006, 0.015], colour: '#ffffff' }); on('disc', -0.025, 0.0835, 0.035, { scale: [0.007, 0.002, 0.007], colour: '#f2739b' });
    for (let i = 0; i < 9; i++) on('disc', 0.008 + (q() - 0.5) * 0.05, 0.08, 0.05 + (q() - 0.5) * 0.03, { tilt: q(), scale: [0.005, 0.003, 0.005], colour: i % 2 ? '#6fb04a' : '#b5db7a' });
    extra?.(on);
  };
  const LIST = [['醤油', '750円', '#b3261e', '#a9642a'], ['味噌', '850円', '#2f3a5c', '#d08a3a'], ['塩', '780円', '#f6f1e4', '#ecd592']];
  LIST.forEach(([name, price, out, soup], i) => { bowl(-0.48 + i * 0.48, 0.5, -0.05, out, soup, i === 1 ? (on) => { for (let k = 0; k < 12; k++) on('ball', -0.02 + (q() - 0.5) * 0.06, 0.084, 0.03 + (q() - 0.5) * 0.03, { scale: 0.0055, colour: '#ffd23c' }); } : null); shop.card(name, price, -0.48 + i * 0.48 + 0.17, 0.45, 0.17, { parent: glass, ink: '#8a1f18' }); });
  bowl(-0.48, 0.815, -0.1, '#8a1f18', '#c2442a', null, 1.05);
  for (const [n, x] of [0, 0.46].entries()) { // gyoza, fried rice
    const y = y0 + 0.79, X = 2.25 + x;
    put('disc', X, y + 0.03, -1.33, { tilt: 0.42, scale: [0.11, 0.008, 0.075], colour: '#ffffff' });
    if (!n) for (let k = 0; k < 6; k++) put('dumpling', X - 0.075 + k * 0.03, y + 0.05, -1.325, { turn: Math.PI / 2, tilt: 0.1, colour: '#efcf98', scale: 1.25 });
    else { put('ball', X, y + 0.045, -1.325, { scale: [0.072, 0.046, 0.055], colour: '#f2cf7c' }); for (let k = 0; k < 26; k++) { const a = q() * 6, r = Math.sqrt(q()); put('ball', X + Math.cos(a) * r * 0.07, y + 0.047 + Math.sqrt(1 - r * r) * 0.045, -1.325 + Math.sin(a) * r * 0.053, { scale: 0.0065, colour: pick(q, ['#6fb04a', '#ee8f9c', '#fff3c2', '#e3a94f']) }); } }
  }
  shop.solid(2.25, -1.24, W, 0.44, y0, 1.15);

  // Big ribbed red lanterns.
  const face = canvas(1024, 512, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#8f1712'); s.addColorStop(0.3, '#e23a26'); s.addColorStop(0.62, '#ee4a2c'); s.addColorStop(1, '#8f1712');
    g.fillStyle = s; g.fillRect(0, 0, w, h);
    for (const x of [w * 0.25, w * 0.75]) ['ら', 'ー', 'め', 'ん'].forEach((ch, i) => { if (ch === 'ー') { g.fillStyle = '#2a1010'; g.beginPath(); g.roundRect(x - 9, 160, 18, 70, 9); g.fill(); } else text(g, ch, x, 104 + i * 98, 120, 100, '#2a1010'); });
    g.fillStyle = 'rgba(70,0,0,.22)'; for (let i = 1; i < 16; i++) g.fillRect(0, i * h / 16, w, 3);
  });
  const profile = []; for (let i = 0; i <= 48; i++) { const t = i / 48; profile.push([0.21 * (0.56 + 0.44 * Math.sin(Math.PI * t) ** 0.6) - 0.005 * Math.abs(Math.cos(t * 16 * Math.PI)), t * 0.56 - 0.28]); }
  const lamp = toon({ map: face, emissive: 0xff7a4a, emissiveMap: face, emissiveIntensity: 1.2, name: 'lab-paper-lantern' }), shell = lathe(profile, 30), black = toon({ color: 0x261c1c });
  for (const [x, turn] of [[-1.67, -0.1], [1.07, 0.1]]) {
    const l = group(x, 2.32, -1.05, -Math.PI / 2 + turn);
    add(shell, lamp, 0, 0, 0, l);
    for (const e of [-1, 1]) add(new THREE.CylinderGeometry(0.125, 0.125, 0.04, 22), black, 0, e * 0.29, 0, l);
    add(new THREE.CylinderGeometry(0.005, 0.005, 0.3, 5), black, 0, 0.44, 0, l);
  }
  // A bench for the queue, beer crates, a pot; the painted board by the flag.
  const by = ground(-2.0, -0.6);
  shop.place(`${PH}painted_wooden_bench.gltf`, -2.72, by, -1.06, 0.72, 0, 'lift1.5');
  shop.solid(-2.72, -1.06, 1.0, 0.42, by, 0.72);
  planted(shop, -1.62, -1.08, { tall: 0.3, colour: 'glaze#54708f', plant: 'Bush_Common', high: 0.52 });
  for (let i = 0; i < 2; i++) shop.place(`${PH}plastic_crate_02.gltf`, 3.36, ground(3.2, -0.6) + i * 0.25, -1.18, 0.26, 0.06 - i * 0.1, i ? '#f0c23c' : '#d8492f');
  part('bottle', lathe([[0, 0], [0.032, 0], [0.034, 0.01], [0.034, 0.15], [0.014, 0.2], [0.013, 0.25], [0.015, 0.252], [0.015, 0.262], [0, 0.262]], 12), white);
  for (let i = 0; i < 12; i++) put('bottle', 3.2 + (i % 4) * 0.105, ground(3.2, -0.6) + 0.28, -1.3 + Math.floor(i / 4) * 0.115, { colour: i % 5 ? '#7a4a22' : '#3f7a4a' });
  shop.board(-2.5, ground(-1.9, 0.75), 0.72, 0.12, ramenBoard(text), wood.dark);
}

function bicycles(shop) {
  const { ground, box, wood, group, toon, add, text } = shop;
  shop.clear([[-3.5, -2.3, 0.05, 1.25, 0.25, 1.3], [-4.45, -3.7, 0.05, 0.75, -2.5, -2.0]], [[-3.3, 0.6]]);
  shop.foot(-3.3, 0.6);
  // Tyres stacked by the pier, tread and all.
  const tread = canvas(1024, 64, (g, w, h) => { g.fillStyle = '#8d8d95'; g.fillRect(0, 0, w, h); g.fillStyle = '#4a4a52'; for (let i = 0; i < 128; i++) { g.save(); g.translate(i * 8, h * 0.5); g.rotate(0.5); g.fillRect(0, -14, 3, 12); g.rotate(-1); g.fillRect(0, 2, 3, 12); g.restore(); } });
  const rubber = toon({ color: 0x5a5a64, map: tread }), wall = toon({ color: 0x4a4650 }), tan = toon({ color: 0xc89a62 });
  const tyre = (x, y, z, r, flat, turn = 0, band = wall) => {
    const g = group(x, y, z, turn); if (flat) g.rotation.set(Math.PI / 2, 0, turn); else g.rotation.set(-0.12, turn, 0);
    add(new THREE.TorusGeometry(r, 0.024, 10, 48), rubber, 0, 0, 0, g); add(new THREE.TorusGeometry(r - 0.009, 0.0205, 8, 48), band, 0, 0, 0, g);
  };
  const ty = ground(-3.6, -1.6);
  for (let i = 0; i < 7; i++) tyre(-4.0 + (i % 2) * 0.02, ty + 0.03 + i * 0.049, -1.95 + ((i * 3) % 4) * 0.008, 0.31, true, i, i % 3 === 1 ? tan : wall);
  shop.place(`${PH}metal_toolbox.gltf`, -4.0, ty + 0.36, -1.95, 0.27, 0.3);
  // Repair corner beside the opening: crate, pump, spare wheels.
  const x = 1.95, z = -2.0, y = ground(1.95, -2.0);
  shop.place(`${PH}wooden_crate_02.gltf`, x, y, z, 0.32, 0.08, 'lift2');
  shop.place(`${PH}tire_pump.gltf`, x + 0.36, y, z + 0.22, 0.6, 0.5);
  planted(shop, x, z, { pot: 'planter_pot_clay', tall: 0.16, plant: 'Flower_4_Group', high: 0.3, y: y + 0.32 });
  const lean = ground(1.45, -2.2) + 0.33;
  tyre(1.36, lean, -2.24, 0.31, false, 0.1, tan); tyre(1.44, lean, -2.14, 0.31, false, -0.05);
  shop.place(`${PH}planter_box_01.gltf`, 3.15, ground(3.0, -0.9), -1.55, 0.34, 0, '#c9dbe4');
  shop.place(`${VEG}Bush_Common_Flowers.gltf`, 2.95, ground(3.0, -0.9) + 0.24, -1.55, 0.42, 0.3);
  shop.place(`${VEG}Bush_Common.gltf`, 3.36, ground(3.0, -0.9) + 0.24, -1.55, 0.36, 1.4);
  shop.board(-2.7, ground(-2.1, 0.75), 0.74, 0.12, bicycleBoard(text), wood.light);
}

function mart(shop) {
  const { wood } = shop, FY = 0.3;
  shop.clear([[2.1, 2.75, 0.0, 1.0, -2.05, -1.45]]);
  shop.board(2.42, FY, -1.76, 0.24, sodaBoard(shop.text), wood.light);
}

export async function createLabShops(options) {
  if (new URLSearchParams(location.search).get('shopfront') === 'old') return null;
  const result = {};
  for (const [lot, build] of Object.entries({ W2: florist, E1: cafe, W4: bookshop, E5: ramen, W6: bicycles, W1: mart })) {
    const shop = openShop({ ...options, lot, name: 'lab-shop' });
    build(shop);
    result[lot] = await shop.finish();
  }
  return result;
}

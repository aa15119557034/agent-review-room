import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createKonbiniFront } from './konbini-front.js';
import { GB, Frame } from '../upstream/sakuragaoka/src/world/houses/gb.js';

// The GLB batches whole shelves. Join the UV/normal seams at shared vertices to
// recover the individual packs without allocating a mesh or draw per product.
// Bottom to top, in the printed atlas: savoury/sweet, meals, household/pantry.
const assortments = [
  [[16,18,17], [17,16,18], [19,23,22,20], [20,22,23], [23,19,22,20]],
  [[12,14,13,15], [15,13,14], [14,12,15,13], [33,34], [34,33,12]],
  [[26,25,24], [24,25,26], [21,24,25], [9,7,6], [6,7,9]],
];

function varyStock(geometry, chilled, stand) {
  const { position, uv, normal, color } = geometry.attributes;
  const parent = new Int32Array(position.count), seams = new Map();
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  }
  for (let i = 0; i < position.count; i++) {
    // Quantise to 0.1 mm within the 13 m × 3 m × 13 m fixture envelope.
    const key = Math.round(position.getX(i) * 1e4) * 2 ** 32 +
      Math.round(position.getY(i) * 1e4) * 2 ** 17 + Math.round(position.getZ(i) * 1e4);
    if (!seams.has(key)) seams.set(key, i);
    parent[i] = seams.get(key);
  }
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    const k = root(indices[i]);
    parent[root(indices[i + 1])] = k;
    parent[root(indices[i + 2])] = k;
  }
  const packs = new Map(), point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const id = root(i);
    if (!packs.has(id)) packs.set(id, { bounds: new THREE.Box3(), vertices: [] });
    const pack = packs.get(id);
    pack.bounds.expandByPoint(point.fromBufferAttribute(position, i));
    pack.vertices.push(i);
  }
  // 8 × 8 printed atlas. Only substitute flavours within a product line.
  const flavours = [1, 0, 11, 3, 4, 6, 5, 7, 9, 8, 0, 2, 13, 14, 15, 12, 17, 18, 16, 23, 22, 21, 20, 19];
  const size = new THREE.Vector3(), center = new THREE.Vector3();
  const shelfX = geometry.boundingBox.getCenter(point).x;
  let run = 0;
  let previous = -1, rowKey = -1, group = 0, price;
  for (const { bounds, vertices } of packs.values()) {
    const first = vertices[0];
    const col = Math.floor(uv.getX(first) * 8), row = Math.floor(uv.getY(first) * 8);
    const product = row * 8 + col;
    // Each exported price follows the first pack of its run. Keep the signs and cooler intact.
    if (product > 34) {
      if (!chilled && product >= 54 && product <= 59) {
        for (const i of vertices) uv.setXY(i, uv.getX(i) + (price % 8 - col) / 8,
          uv.getY(i) + (Math.floor(price / 8) - row) / 8);
      }
      continue;
    }
    bounds.getSize(size); bounds.getCenter(center);
    const along = chilled ? center.x : center.z;
    const facing = Math.floor(along * 3.2 + center.y * 5);
    const profile = facing % 3 === 0 ? (flavours[product] ?? product) : product;
    // Keep authored packing and the existing height profile independent of the new labels.
    let tile = profile;
    if (!chilled) {
      const back = center.x < shelfX;
      const level = Math.round((bounds.min.y - .472) / .285);
      const key = level + (back ? 5 : 0);
      if (key !== rowKey) group = 0;
      else if (product !== previous) group++;
      run = product === previous && key === rowKey ? run + 1 : 0;
      rowKey = key;
      previous = product;
      const aisle = (stand + Number(back)) % 3;
      const line = assortments[aisle][back ? 4 - level : level];
      const slot = (group + stand + level) % line.length;
      tile = line[back ? line.length - 1 - slot : slot];
      if (aisle === 1 && vertices.length === 20 && level === 2) tile = 29; // boxed sandwich
      price = tile >= 24 && tile <= 26 ? 58 + tile % 2 : 54 + tile % 4;
    }
    const u = tile % 8, v = Math.floor(tile / 8);
    const height = Math.min(chilled ? 0.236 : 0.218, size.y * (1.13 + 0.21 * Math.sin(facing * 9 + profile)));
    // Leave the top shelf's deep metal cap clear of the stock.
    const depth = !chilled && bounds.min.y > 1.5 ? 0.032 : 0.07;
    const recess = depth * (0.5 + 0.5 * Math.sin(along * 28 + center.y * 11));
    const side = Math.sign(center.x - shelfX);
    // Group neighbouring packs into short runs of sleeve colours. Keep the
    // price, SKU, shape and positions of all products in the facing.
    const accent = !chilled && Math.floor(run / 3) % 2 === 1;
    const warm = tile % 2 === 0;
    const red = accent ? (warm ? 1 : .65) : 1;
    const green = accent ? (warm ? .72 : .89) : 1;
    const blue = accent ? (warm ? .54 : 1) : 1;
    for (const i of vertices) {
      const h = (position.getY(i) - bounds.min.y) / size.y;
      const x = position.getX(i), z = position.getZ(i);
      position.setXYZ(i, chilled ? x : x - side * recess, bounds.min.y + h * height, chilled ? z - recess : z);
      const fx = (x - bounds.min.x) / size.x, fz = (z - bounds.min.z) / size.z;
      if (normal.getY(i) > 0.98) {
        if (chilled) uv.setXY(i, (u + .05 + fx * .9) / 8, (v + .05 + fz * .9) / 8);
        else uv.setXY(i, (u + .25 + fx * .5) / 8, (v + .22 + fz * .48) / 8);
      } else if (!chilled && vertices.length !== 34 && Math.abs(normal.getZ(i)) > .96) {
        // Only the central pictogram fits on a narrow box or bag spine. Leave cup sleeves uncut.
        const across = normal.getZ(i) > 0 ? fx : 1 - fx;
        uv.setXY(i, (u + .25 + across * .5) / 8, (v + .22 + (1 - h) * .48) / 8);
      } else if (!chilled && vertices.length === 34 && product === Math.floor(uv.getY(i) * 8) * 8 + Math.floor(uv.getX(i) * 8)
          && uv.getX(i) * 1024 - col * 128 === 3.5) {
        // The five unprinted faces of the hexagonal cup share a solid ink
        // swatch. Wrap the illustration around them, avoiding the title,
        // the original aisle-facing label and the lid's separate UVs.
        const angle = Math.atan2(z - center.z, side * (x - center.x));
        const turn = ((angle < 0 ? angle + 2 * Math.PI : angle) / Math.PI - 1 / 6) * .6;
        uv.setXY(i, (u + .06 + .88 * turn) / 8, (v + .685 - h * .535) / 8);
      } else if (Math.floor(uv.getY(i) * 8) === row) {
        uv.setXY(i, uv.getX(i) + (u - col) / 8, uv.getY(i) + (v - row) / 8);
      }
      const shade = (0.71 + 0.29 * h) * (1 - 2.1 * recess);
      const wrap = chilled ? 1 : 1 - .27 * Math.abs(normal.getZ(i)) - .13 * Math.max(0, normal.getY(i));
      color.setXYZ(i, red * shade * wrap, green * shade * wrap, blue * shade * wrap);
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// Dress the existing 128 px package cells once. Keep the swatch at (3.5,3.5),
// names, prices, magazine covers and signs in their authored coordinates.
function finishPackages(map) {
  const sheet = document.createElement('canvas');
  sheet.width = sheet.height = map.image.width;
  const ctx = sheet.getContext('2d');
  ctx.drawImage(map.image, 0, 0);
  const ink = 'rgba(25,31,47,.44)', foil = 'rgba(255,242,196,.69)';
  const bar = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const oval = (color, x, y, rx, ry, tilt = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2); ctx.fill();
  };
  const cream = '#fff2cb', kelp = '#28504e', rust = '#b1442d', yolk = '#f8ad35';
  for (let i = 0; i <= 34; i++) {
    ctx.save();
    ctx.translate(i % 8 * 128, Math.floor(i / 8) * 128);
    const fold = ctx.createLinearGradient(6, 0, 122, 0);
    fold.addColorStop(0, 'rgba(22,21,37,.33)');
    fold.addColorStop(.13, 'rgba(255,237,207,.09)');
    fold.addColorStop(.44, 'rgba(255,240,205,0)');
    fold.addColorStop(.87, 'rgba(22,21,37,.05)');
    fold.addColorStop(1, 'rgba(22,21,37,.38)');
    bar(fold, 6, 5, 116, 118);
    bar(ink, 5, 118, 118, 4);
    bar(foil, 5, 6, 118, 2);
    if (i >= 16 && i <= 23) {
      for (let x = 9; x < 120; x += 5) bar(foil, x, 117, 2, 4);
      // A crimped edge and two fine foil bands beside the central stamp.
      for (const x of [14, 108]) {
        bar(foil, x, 34, 2, 38);
        bar(ink, x + 3, 34, 1, 38);
      }
    }
    if (i === 17 || i === 18 || i === 19 || i === 33) {
      // Three crackers: a browned lower edge and salt on the exposed faces.
      for (const [x, y] of [[43, 50], [60, 44], [68, 61]]) {
        bar(ink, x, y + 12, 13, 3);
        bar(foil, x + 2, y, 8, 2);
        bar(foil, x + 7, y + 6, 3, 3);
      }
    }
    if (i === 16 || i === 23) {
      for (let j = 0; j < 3; j++) bar(ink, 54 + 9 * j, 51 - 3 * j, 2, 18);
    }
    // Keep the brand and price areas clear. The bowls on the back wall
    // and the stock facing the aisle both use this part of the print.
    if (i >= 12 && i <= 15) {
      const glaze = [rust, '#23657b', '#873e32', '#393e69'][i - 12];
      oval(glaze, 64, 62, 24, 15);
      oval(cream, 64, 56, 26, 10);
      oval(i === 14 ? '#914322' : '#e08934', 64, 56, 22, 7);
      for (let x = 54; x < 79; x += 6) oval(kelp, x, 57 + (x % 5), 3, 1.7, -.55);
      oval(cream, 56, 52, 9, 7, -.35);
      oval(yolk, 57, 52, 5, 4);
      for (const x of [69, 74, 79]) oval('#f5cd77', x, 47, 1.6, 11, .13);
      for (const y of [33, 37]) oval('#683929', 83, y, 19, 1.3, -.22);
      for (const x of [54, 64, 74]) oval(cream, x, 70, 2.5, 2);
    } else if (i === 33 || i === 34) {
      const pudding = i === 33;
      oval('#fff4da', 64, 59, 30, 29);
      oval(pudding ? '#ca7340' : '#417398', 64, 68, 24, 11);
      oval(pudding ? '#ffcf63' : '#adced7', 64, 60, 20, 13);
      oval(pudding ? '#963924' : '#fffdf0', 64, 53, 19, 8);
      oval('#f28d68', 58, 52, 8, 2, -.22);
      oval('#bf3842', 65, 43, 6, 6);
      oval('#fffad2', 63, 41, 2, 2);
      oval('#477458', 72, 36, 8, 3, -.52);
    } else if (i === 22 || i === 2) {
      for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * .4;
        oval('#fff1dc', 64 + 12 * Math.sin(a), 59 - 12 * Math.cos(a), 7, 12, a);
      }
      oval(rust, 64, 59, 6, 6);
      oval(yolk, 64, 59, 3, 3);
    }
    if (i < 12) {
      // Fine foil collar with a broken specular edge on the printed bottles.
      for (const x of [15, 100]) {
        bar(ink, x, 39, 12, 2);
        bar(foil, x, 41, 12, 2);
        for (let j = 0; j < 3; j++) oval(cream, x + 5, 51 + j * 8, 4 - j, 3 - j);
      }
    }
    if ((i >= 12 && i <= 15) || i === 33 || i === 34) {
      // Two sprigs flanking each medallion read across the cup's folded seam.
      for (const side of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
          const x = 64 + side * (38 + j * 3);
          oval(foil, x, 67 - j * 8, 3, 6, side * .58);
          oval(ink, x, 70 - j * 8, 1, 3, side * .58);
        }
      }
      bar(foil, 8, 83, 112, 2);
    }
    ctx.restore();
  }
  map.image = sheet;
  map.needsUpdate = true;
}

// The printed packs and prices are separate primitives. Bake only into
// the paint, interpolating from the centre spine out to each folded lip.
function shadeGondola(geometry) {
  const { position, normal, color } = geometry.attributes;
  const cx = geometry.boundingBox.getCenter(new THREE.Vector3()).x;
  for (let i = 0; i < position.count; i++) {
    const d = Math.abs(position.getX(i) - cx), y = position.getY(i);
    const up = normal.getY(i);
    const open = THREE.MathUtils.smoothstep(d, .03, .43);
    const bounce = y > 1.6 ? .07 : 0;
    const enamel = color.getX(i) > .55;
    const exposure = up > .9 ? .25 + .44 * open + bounce :
      up < -.9 ? .24 + .18 * open :
      enamel ? .30 + .36 * open + bounce : .48 + .34 * open + bounce;
    // Cool shadow on enamel, neutral at the aisle edge. Keep authored alpha.
    color.setXYZ(i, color.getX(i) * exposure,
      color.getY(i) * (.08 + .92 * exposure), color.getZ(i) * (.27 + .73 * exposure));
  }
  return cx;
}

// Fold a single profile up both sides and around the two top corners of
// the existing end board. Its printed face ends at 337 mm from centre.
function endBoardTrim() {
  const section = [
    // Radial offset, depth along the shelf, enamel on the next fold.
    [.002, 2.738, '#627685'], [.002, 2.761, '#93a4a9'],
    [.006, 2.766, '#b2bdbd'], [.013, 2.766, '#687d89'],
    [.015, 2.763, '#80959f'], [.018, 2.763, '#cbd1ca'],
    [.021, 2.768, '#c2cbc7'], [.029, 2.768, '#dfe2d2'],
    [.035, 2.765, '#9baeb6'], [.041, 2.758, '#8498a4'],
    [.043, 2.749, '#728797'], [.043, 2.713, '#566b7e'],
    [.038, 2.701, '#778894'], [.014, 2.701, '#61737d'], [.002, 2.738],
  ];
  const path = [[-.391, .403, -1, 0]];
  for (const side of [-1, 1]) {
    for (let j = 0; j <= 6; j++) {
      const a = (j + (side < 0 ? -6 : 0)) * Math.PI / 12;
      path.push([side * .391, 1.602, Math.sin(a), Math.cos(a)]);
    }
  }
  path.push([.391, .403, 1, 0]);
  const shape = { p: [], n: [], u: [], i: [], c: [] };
  for (let k = 1; k < section.length; k++) {
    const [r0, z0, paint] = section[k - 1], [r1, z1] = section[k];
    const tint = new THREE.Color(paint);
    for (const [j, [x, y, nx, ny]] of path.entries()) {
      const start = shape.p.length / 3;
      for (const [r, z] of [section[k - 1], section[k]]) {
        shape.p.push(x + nx * r, y + ny * r, z);
        // GB normalises the swept normals on insertion.
        shape.n.push(nx * (z0 - z1), ny * (z0 - z1), r1 - r0);
        shape.u.push(0, 0);
        const light = .76 + ny * .24 - nx * .055;
        shape.c.push(tint.r * light, tint.g * light, tint.b * light);
      }
      if (j) shape.i.push(start - 2, start, start + 1, start - 2, start + 1, start - 1);
    }
  }
  return shape;
}

// One added paint batch. All coordinates follow the fixture GLB and the
// original intKonbini ceiling, in W1 lot space. No new lights or texture.
function finishInterior(scene, ctx) {
  const paint = scene.getObjectByName('gondola-a-paint').material;
  const gb = new GB(ctx), frame = Frame.at(gb, 0, 0, 0);
  const steel = '#84949e', edge = '#b7c3c6', lip = '#d5d9cf', shade = '#65788b';
  const ends = endBoardTrim();
  for (const id of ['a', 'b', 'c']) {
    const cx = shadeGondola(scene.getObjectByName(`gondola-${id}-paint`).geometry);
    const f = frame.sub(cx, 0, -7.2);
    f.raw(paint, null, ends, 0, 0, 0);
    // Short returns under the cap and above the kick plate. Leave the
    // height interval of the printed panel (1.190 .. 1.541 m) untouched.
    f.box(paint, '#b5b5a6', .758, .034, .006, 0, 1.563, 2.742, { contact: [1, 1, .47] });
    f.box(paint, shade, .786, .008, .014, 0, 1.580, 2.758);
    f.box(paint, '#9faaa7', .788, .009, .013, 0, .552, 2.755);
    f.box(paint, steel, .815, .021, .059, 0, .403, 2.721, { contact: [1, .64, 1] });
    for (const s of [-1, 1]) {
      for (let shelf = 0; shelf < 5; shelf++) {
        const bottom = .43 + shelf * .285;
        // The .457 m price cards project beyond the .45 m rail. Return
        // the hem underneath, leaving the printed face and its top clear.
        f.box(paint, shade, .030, .012, 5.39, s * .432, bottom - .004, 0);
        f.box(paint, edge, .018, .007, 5.39, s * .440, bottom + .003, 0);
        f.box(paint, '#bcc8c6', .012, .006, 5.39, s * .437, bottom + .072, 0);
        // Crimp the open end of the price channel into the upright.
        f.box(paint, '#97a7a9', .020, .062, .019, s * .439, bottom + .036, 2.702,
          { contact: [1, .56, 1] });
        // The closest stocked level leaves 18 mm below the next shelf.
        // The pressed supports use 15 mm of it.
        for (const z of [-2.66, -1.35, 0, 1.35, 2.66]) {
          f.box(paint, steel, .392, .016, .026, s * .222, bottom - .007, z,
            { skip: 't', contact: [0, s > 0 ? .58 : 1, s > 0 ? 1 : .58] });
        }
      }
      f.box(paint, '#acae9e', .020, 1.017, .006, s * .384, 1.065, 2.742,
        { contact: [0, s > 0 ? 1 : .50, s > 0 ? .50 : 1] });
      f.box(paint, shade, .047, .022, .075, s * .411, .405, 2.732);
    }
  }

  const cy = 3.15, ceilingRail = '#a8b6bc';
  // Narrow flush battens between the four banks of fittings, with a
  // stepped perimeter trim. Lamps and recessed accessories stay exposed.
  for (let j = 0; j < 5; j++) {
    const x = -5.5 + j * 2.6;
    frame.box(paint, '#b4bfc2', .013, .006, 9, x, cy - .003, -7.3, { skip: 't' });
    frame.box(paint, '#c2cdcc', .013, .009, 9, x + .013, cy - .0045, -7.3, { skip: 't' });
  }
  for (let j = 0; j < 9; j++) {
    frame.box(paint, '#bec7c8', 11.6, .004, .010, 0, cy - .002, -11.6 + j, { skip: 't' });
  }
  for (const s of [-1, 1]) {
    frame.box(paint, ceilingRail, .052, .087, 9, 5.77 * s, cy - .0435, -7.3, { contact: [1, 1, .64] });
    frame.box(paint, edge, .084, .033, 9, 5.753 * s, cy - .064, -7.3);
    // The right wall ends at the north glazing. Return the moulding
    // into the back wall, stopping short of that opening at z = -9.1.
    const length = s > 0 ? 2.66 : 8.93;
    frame.box(paint, '#d9dfe0', .018, .063, length, s * 5.788, 3.033, -11.779 + length / 2,
      { contact: [1, 1, .49] });
    frame.box(paint, '#a5b0b3', .032, .10, .029, s * 5.783, 3.018, -11.783,
      { contact: [1, 1, .65] });
  }
  frame.box(paint, ceilingRail, 11.48, .087, .052, 0, cy - .0435, -11.77, { contact: [1, 1, .64] });
  frame.box(paint, edge, 11.48, .033, .084, 0, cy - .064, -11.753);
  frame.box(paint, '#d9dfe0', 11.555, .063, .018, 0, 3.033, -11.788, { contact: [1, 1, .49] });

  for (const z of [-4.1, -6.1, -8.1, -10.1]) {
    for (const x of [-4.2, -1.6, 1, 3.6]) {
      const lamp = frame.sub(x, cy, z);
      // Mounting plate, folded side channels and two diffuser halves
      // around the original luminous 1.5 x .22 m face at -72 mm.
      lamp.box(paint, ceilingRail, 1.67, .016, .346, 0, -.0075, 0, { skip: 't' });
      for (const s of [-1, 1]) {
        // Seat the plate on the ceiling, with the contact falloff facing
        // the tube. The narrow skirt stays clear of the lit face below.
        lamp.box(paint, '#c3cccc', 1.72, .004, .036, 0, -.002, s * .190,
          { skip: 't', contact: [2, s > 0 ? .51 : 1, s > 0 ? 1 : .51] });
        lamp.box(paint, '#acb9c0', 1.622, .046, .016, 0, -.036, s * .154, { contact: [1, 1, .74] });
        lamp.box(paint, lip, 1.532, .014, .037, 0, -.061, s * .132);
        lamp.box(paint, ceilingRail, .026, .027, .302, s * .763, -.07, 0);
        lamp.box(paint, edge, .012, .014, .308, s * .790, -.086, 0);
      }
      lamp.box(paint, '#b4c4ca', 1.5, .008, .013, 0, -.073, 0);
    }
  }
  for (const x of [-.3, 3.6]) {
    const ac = frame.sub(x, cy, -7.1);
    ac.box(paint, ceilingRail, .97, .012, .97, 0, -.0065, 0, { skip: 't' });
    // The existing slats end 46 mm below the ceiling, clear of the
    // recessed intake at 39 mm. Frame the four outlets behind the vanes.
    ac.box(paint, '#6a7c89', .516, .006, .506, 0, -.036, 0);
    for (let j = 0; j < 4; j++) {
      const side = ac.sub(0, 0, 0, j * Math.PI / 2);
      side.box(paint, '#93a3ad', .65, .004, .10, 0, -.036, .37);
      side.box(paint, edge, .872, .014, .017, 0, -.038, .436);
    }
  }
  // The chilled meal case ends at 1.71 m. Hang three food cards above it
  // on the back wall, clear of the clock at x=-1.50 and the rear cabinets.
  const printed = scene.getObjectByName('back-bento-case-labels').material;
  frame.box(paint, shade, 3.34, .055, .04, -3.61, 2.88, -11.775);
  for (const [i, tile] of [27, 29, 33].entries()) {
    const x = -4.68 + i * 1.07, u = tile % 8, v = Math.floor(tile / 8);
    frame.box(paint, '#476269', .89, .96, .032, x, 2.34, -11.779, { skip: 'b' });
    frame.box(paint, '#e4ddc2', .85, .92, .012, x, 2.34, -11.757, { skip: 'b' });
    frame.box(printed, '#fff6e4', .78, .82, .006, x, 2.34, -11.748, {
      skip: 'rltdb', uv: { rect: [(u + .04) / 8, (v + .96) / 8, (u + .96) / 8, (v + .04) / 8] },
    });
    for (const dx of [-.32, .32]) frame.box(paint, steel, .038, .126, .029, x + dx, 2.82, -11.741);
  }
  for (const trim of gb.flush(scene, 'w1-interior-trim')) {
    if (trim.material === printed) trim.name = 'w1-meal-cards';
    trim.castShadow = false;
    ctx.noOutline(trim);
  }
}

/** Authored fixture meshes in the W1 lot's coordinate system. */
export async function loadKonbiniFixtures(ctx) {
  const { scene } = await new GLTFLoader().loadAsync('/konbini-interior/konbini-interior.glb');
  const warmInterior = new URLSearchParams(location.search).get('time') !== 'afternoon';
  // 5b: Distinct warm amber interior fill in evening (without blowing out) vs cool exterior twilight.
  const areaFill = warmInterior ? '0.39, 0.27, 0.14' : '0.32, 0.36, 0.44';
  const materials = new Map();
  const toToon = (source) => {
    if (materials.has(source)) return materials.get(source);
    const material = new THREE.MeshToonMaterial({
      name: source.name,
      color: source.color,
      map: source.map,
      gradientMap: ctx.mat.gradientMap,
      vertexColors: source.vertexColors,
      emissive: source.emissive ?? new THREE.Color(),
      emissiveMap: source.emissiveMap ?? null,
      emissiveIntensity: source.emissiveIntensity ?? 1,
      alphaTest: source.alphaTest,
      opacity: source.opacity,
      transparent: source.transparent,
      depthWrite: source.depthWrite,
      side: source.side,
    });
    if (!source.transparent) {
      // Area fill from the fluorescent strips. Keep printed and painted colours
      // readable while their direct light still uses the station's cel bands.
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vec3(${areaFill});
        `);
      };
      material.customProgramCacheKey = () => `w1-fluorescent-fill:${areaFill}`;
    } else {
      // A cool rim and a narrow strip-light reflection on cabinet glazing.
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
          vec3 eye = normalize(vViewPosition);
          float rim = pow(max(0.0, 1.0 - abs(dot(normal, eye))), 3.0);
          vec3 reflection = reflect(-eye, normal) * mat3(viewMatrix);
          float strip = 1.0 - smoothstep(0.012, 0.024, abs(reflection.x + 0.21 * reflection.y - 0.16));
          float gloss = rim * 0.15 + strip * 0.052;
          outgoingLight += vec3(0.17, 0.30, 0.39) + gloss;
          diffuseColor.a += gloss;
          #include <opaque_fragment>`);
      };
      material.customProgramCacheKey = () => 'w1-cabinet-glass';
    }
    materials.set(source, material);
    return material;
  };
  scene.name = 'w1-authored-interior';
  scene.userData.warmInterior = warmInterior;
  // The source is already grouped by fixture and material.
  scene.userData.noBatch = true;
  // The exterior decal rays do not need to consider these enclosed shelves.
  scene.userData.noDecal = true;
  scene.traverse(object => {
    if (!object.isMesh) return;
    if (/^gondola-[abc]-labels$/.test(object.name)) varyStock(object.geometry, false, 'abc'.indexOf(object.name[8]));
    if (object.name === 'back-drink-coolers-labels') varyStock(object.geometry, true);
    object.material = toToon(object.material);
    if (object.material.map) object.material.map.anisotropy = 8;
    object.castShadow = false;
    object.receiveShadow = !object.material.transparent;
    if (object.material.transparent) ctx.noOutline(object);
  });
  for (const source of materials.keys()) source.dispose();
  finishPackages(scene.getObjectByName('gondola-a-labels').material.map);
  finishInterior(scene, ctx);
  scene.add(createKonbiniFront(ctx));
  const bakes = (ctx.services.weatheringBakes ??= []);
  bakes.push(new URL('./weathering-decals-konbini.json', import.meta.url));
  const vendingBake = new URL('./weathering-decals-vending.json', import.meta.url).href;
  if (bakes.some(url => url.href === vendingBake)) bakes.push(new URL('./weathering-decals-combined.json', import.meta.url));
  return scene;
}

/** Reuse the floor's existing instanced draw and anchor its contact shade to the exported shelf feet. */
export function shadeKonbiniFloor(floor, fixtures) {
  if (!floor?.isInstancedMesh) throw new Error('W1 instanced floor is missing');
  fixtures.updateWorldMatrix(true, true);
  floor.updateWorldMatrix(true, false);
  const lotInverse = fixtures.matrixWorld.clone().invert();
  const floorToLot = lotInverse.clone().multiply(floor.matrixWorld);
  const point = new THREE.Vector3();
  const cabinets = ['gondola-a', 'gondola-b', 'gondola-c', 'magazine-rack',
    'back-bento-case', 'back-drink-coolers', 'checkout-counter'];
  const footprints = cabinets.map(name => {
    const shelf = fixtures.getObjectByName(`${name}-paint`);
    if (!shelf?.isMesh) throw new Error(`W1 contact shelf is missing: ${name}`);
    const position = shelf.geometry.attributes.position;
    const shelfToLot = lotInverse.clone().multiply(shelf.matrixWorld);
    const bounds = new THREE.Box3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(shelfToLot);
      if (Math.abs(point.y - 0.30) <= 0.012) bounds.expandByPoint(point);
    }
    if (bounds.isEmpty()) throw new Error(`W1 shelf has no floor support: ${name}`);
    return new THREE.Vector4(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z);
  });

  const original = floor.material, material = original.clone();
  const tileGrade = fixtures.userData.warmInterior ? 'vec3(0.98, 0.86, 0.68)' : 'vec3(1.0)';
  material.onBeforeCompile = (shader, renderer) => {
    original.onBeforeCompile.call(material, shader, renderer);
    shader.uniforms.uW1FloorToLot = { value: floorToLot };
    shader.uniforms.uW1ShelfFeet = { value: footprints };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform mat4 uW1FloorToLot;
        varying vec2 vW1Floor;
        varying vec3 vW1Tile;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vW1Floor = (uW1FloorToLot * instanceMatrix * vec4(transformed, 1.0)).xz;
        vec2 centerW1 = (uW1FloorToLot * instanceMatrix[3]).xz;
        vW1Tile = vec3(position.xz, fract(dot(centerW1, vec2(1.07, 1.78))));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 uW1ShelfFeet[${footprints.length}];
        varying vec2 vW1Floor;
        varying vec3 vW1Tile;`)
      .replace('#include <opaque_fragment>', `
        float nearest2 = 1e4;
        for (int i = 0; i < ${footprints.length}; i++) {
          vec4 foot = uW1ShelfFeet[i];
          vec2 gap = max(max(foot.xy - vW1Floor, vW1Floor - foot.zw), vec2(0.0));
          nearest2 = min(nearest2, dot(gap, gap));
        }
        float shelfDistance = sqrt(nearest2);
        float contact = 1.0 - smoothstep(.025, .165, shelfDistance);
        float penumbra = 1.0 - smoothstep(.085, .49, shelfDistance);
        vec3 shadeW1 = vec3(1.0) - vec3(.41, .40, .37) * contact - vec3(.31, .28, .23) * penumbra;

        // Broad diffuse pools beneath the actual four-by-four lamp grid.
        // Use the tile's local axes for a quiet directional porcelain wash.
        vec2 spacingW1 = vec2(2.6, 2.0);
        vec2 lampW1 = vW1Floor - vec2(-4.2, -10.1);
        vec2 bayW1 = clamp(floor(lampW1 / spacingW1 + .5), 0.0, 3.0);
        vec2 dW1 = abs(lampW1 - bayW1 * spacingW1);
        float poolW1 = (1.0 - smoothstep(.42, 1.30, dW1.x)) * (1.0 - smoothstep(.12, .96, dW1.y));
        float washW1 = vW1Tile.y + .23 * vW1Tile.x;
        float slipW1 = smoothstep(-.17, .21, washW1 + .29 * (vW1Tile.z - .5));
        vec3 enamelW1 = mix(vec3(.90, .93, .98), vec3(1.03, 1.02, .99), vW1Tile.z);
        enamelW1 *= .956 + .080 * slipW1;
        outgoingLight *= ${tileGrade} * shadeW1 * enamelW1 * (.95 + .15 * poolW1);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `${original.customProgramCacheKey()}|w1-porcelain:${tileGrade}`;
  floor.material = material;
}

/** The W1 panes keep their shared batch. Only these surveyed glass surfaces lose the painted streaks. */
export function softenKonbiniGlazing({ material, fixtures, front, corner, bottom, top }) {
  const uniforms = material.uniforms;
  uniforms.uW1GlassToLot = { value: fixtures.matrixWorld.clone().invert() };
  uniforms.uW1GlassFront = { value: new THREE.Vector4(...front) };
  uniforms.uW1GlassCorner = { value: new THREE.Vector4(...corner) };
  uniforms.uW1GlassHeight = { value: new THREE.Vector2(bottom, top) };
  material.fragmentShader = material.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform mat4 uW1GlassToLot;
      uniform vec4 uW1GlassFront, uW1GlassCorner;
      uniform vec2 uW1GlassHeight;
      bool wbW1Pane(vec2 point, vec4 bounds) {
        return all(greaterThanEqual(point, bounds.xy)) && all(lessThanEqual(point, bounds.zw));
      }`)
    .replace('col += vec3(1.0) * streak * 0.55;', `
      vec3 w1Glass = (uW1GlassToLot * vec4(vW, 1.0)).xyz;
      bool w1Pane = w1Glass.y >= uW1GlassHeight.x && w1Glass.y <= uW1GlassHeight.y &&
        (wbW1Pane(w1Glass.xz, uW1GlassFront) || wbW1Pane(w1Glass.xz, uW1GlassCorner));
      if (w1Pane) streak *= ${fixtures.userData.warmInterior ? '0.10' : '0.16'};
      col += vec3(1.0) * streak * 0.55;`)
    .replace('float a = uOpacity + fres * 0.35 + streak * 0.35;',
      `float a = (w1Pane ? ${fixtures.userData.warmInterior ? '0.09' : '0.13'} : uOpacity) + fres * 0.35 + streak * 0.35;`);
  material.needsUpdate = true;
}

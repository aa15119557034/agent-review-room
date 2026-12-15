import * as THREE from 'three';

/** Batched small goods (boxes and bottles) for the art-round shop displays.
 *  Everything added through one stock helper lands in at most two InstancedMesh
 *  objects (boxes, bottles), so a whole outdoor display costs two draw calls.
 *  Positions are in the parent's local frame; colours are per instance. */
let boxGeometry = null, bottleGeometry = null;

function paintVertices(geometry, colour) {
  const count = geometry.attributes.position.count, data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) data.set(colour(geometry.attributes.position.getY(i), i), i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
}

function boxGeo() {
  if (boxGeometry) return boxGeometry;
  boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  boxGeometry.translate(0, 0.5, 0);
  paintVertices(boxGeometry, () => [1, 1, 1]);
  return boxGeometry;
}

function bottleGeo() {
  if (bottleGeometry) return bottleGeometry;
  // Same footprint and .92 h cap as the old display. A single turned skin
  // replaces three intersecting solids and gives the ink a continuous wrap.
  const profile = [
    [0, .014], [.33, 0], [.421, 0], [.476, .016], [.5, .051], [.5, .083],
    [.485, .101], [.485, .131], [.5, .149], [.5, .544], [.482, .568],
    [.48, .59], [.49, .606], [.475, .648], [.414, .689], [.257, .749],
    [.202, .783], [.2, .807], [.236, .813], [.238, .83], [.218, .835],
    [.232, .846], [.23, .903], [.209, .918], [.17, .92], [0, .92],
  ];
  bottleGeometry = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 18);
  // LatheGeometry emits a quad even at each pole. Keep only the fan triangle.
  const span = (profile.length - 1) * 6;
  bottleGeometry.setIndex(Array.from(bottleGeometry.index.array).filter((_, i) => {
    const local = i % span;
    return local >= 3 && local < span - 3;
  }));
  const { position, uv } = bottleGeometry.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, position.getY(i) / .92);
  return bottleGeometry;
}

function bottleInk(ctx) {
  const map = ctx.tex.draw(512, 512, g => {
    const band = (y, h, color) => { g.fillStyle = color; g.fillRect(0, y, 512, h); };
    band(0, 512, '#e6f4f7');
    band(0, 59, '#276083');
    for (let x = 1; x < 512; x += 16) {
      g.fillStyle = '#789cae';
      g.fillRect(x, 10, 5, 30);
    }
    band(44, 6, '#153455');
    band(61, 6, '#7a9a9f');
    band(161, 21, '#c3d3d5');
    band(205, 222, '#fff9dd');
    band(209, 8, '#cf812c');
    band(225, 176, '#246181');
    band(409, 7, '#eea94b');
    band(457, 9, '#91a8b2');
    band(492, 20, '#668394');
    // Two faces share the wrap. Quarter turns reveal the edge of the paper.
    for (const cx of [0, 256, 512]) {
      if (cx === 256) {
        g.fillStyle = '#fff3d5';
        g.fillRect(cx - 108, 225, 216, 176);
        g.fillStyle = '#35856a';
        for (const [x, y, a] of [[-29, 289, .66], [28, 327, -.71], [-25, 351, .65]]) {
          g.beginPath(); g.ellipse(cx + x, y, 41, 19, a, 0, 2 * Math.PI); g.fill();
        }
        g.strokeStyle = '#216258'; g.lineWidth = 8;
        g.beginPath(); g.moveTo(cx, 279); g.lineTo(cx, 380); g.stroke();
        continue;
      }
      g.fillStyle = '#fffced';
      g.beginPath(); g.arc(cx, 316, 67, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e89b36';
      for (let i = 0; i < 7; i++) {
        const a = i * 2 * Math.PI / 7;
        g.beginPath(); g.moveTo(cx, 324); g.arc(cx, 324, 43, a + .05, a + .84); g.fill();
      }
      g.fillStyle = '#367c5d';
      g.beginPath(); g.ellipse(cx + 13, 276, 19, 8, -.36, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f3f9f4';
      for (const [x, y, r] of [[-93, 270, 9], [77, 366, 7], [111, 333, 13], [84, 286, 5]]) {
        g.beginPath(); g.arc(cx + x, y, r, 0, Math.PI * 2); g.fill();
      }
      // Short broken highlights on the shoulder only, outside the printed paper.
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse(cx + 31, 137, 8, 28, -.53, 0, Math.PI * 2); g.fill();
    }
  }, { key: 'art-citrus-wrap', anisotropy: 4 });
  return ctx.mat.toon('#ffffff', { map, paint: 0, name: 'art-citrus-wrap' });
}

// The W1 end displays share a stand-up pouch. Its two illustrated faces
// turn toward the aisle in different sections. The sealed edge is folded
// above a tapered shoulder, with a recessed gusset at either side.
function pouchGeometry() {
  const half = [[-.89, 0], [-1, .51], [-.96, .79], [-.78, .957], [-.44, .99],
    [0, 1], [.44, .99], [.78, .957], [.96, .79], [1, .51]];
  const ring = [...half, ...half.map(([x, z]) => [-x, -z]), half[0]];
  const profile = [ // height, half width, half depth, fold offset, shade
    [0, .418, .395, 0, .62], [.036, .466, .446, 0, .81],
    [.115, .483, .485, 0, .98], [.36, .495, .5, 0, 1],
    [.65, .49, .47, 0, 1], [.746, .481, .397, -.004, 1],
    [.848, .473, .192, -.027, .97], [.901, .485, .042, -.046, .86],
    [.923, .495, .036, -.042, 1], [.968, .496, .035, -.017, 1],
    [1, .495, .031, .007, .94],
  ];
  const points = [], uv = [], colours = [], indices = [], stride = ring.length;
  for (const [y, w, d, offset, shade] of profile) {
    for (let i = 0; i < stride; i++) {
      const [x, z] = ring[i], k = points.length / 3;
      // The side tuck unfolds as the two sheets meet at the upper seal.
      const edge = z === 0 ? Math.sign(x) * (1 - .22 * d) : x;
      points.push(edge * w, y, z * d + offset);
      uv.push(i / (stride - 1), y);
      const light = shade * (z === 0 ? .68 : .91 + .09 * Math.abs(z));
      colours.push(light, light, light);
      if (y && i) indices.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1);
    }
  }
  // Keep the side seam smooth, but use flat normals on the foot and seal.
  const geo = new THREE.BufferGeometry(), sides = points.length / 3;
  for (const y of [0, 1]) {
    const start = points.length / 3, from = y ? sides - stride : 0;
    points.push(0, y, profile[y ? profile.length - 1 : 0][3]);
    for (let i = 0; i < stride; i++) {
      const p = (from + i) * 3;
      points.push(points[p], y, points[p + 2]);
      if (i) indices.push(start, start + i + 1 - y, start + i + y);
    }
    for (let i = 0; i <= stride; i++) {
      uv.push(.25, y ? .99 : .01);
      colours.push(.85, .85, .85);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const n = geo.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < sides; i += stride) {
    const j = i + stride - 1;
    a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, j)).normalize();
    n.setXYZ(i, a.x, a.y, a.z); n.setXYZ(j, a.x, a.y, a.z);
  }
  return geo;
}

export function createPackDisplay(ctx) {
  const map = ctx.tex.draw(768, 256, g => {
    const band = (y, h, colour) => { g.fillStyle = colour; g.fillRect(0, y, 768, h); };
    const oval = (x, y, w, h, colour, tilt = 0) => {
      g.fillStyle = colour; g.beginPath(); g.ellipse(x, y, w, h, tilt, 0, 2 * Math.PI); g.fill();
    };
    const ink = '#4b2b37', cream = '#fffbed', crust = '#d77938';
    band(0, 256, '#fffef9');
    band(0, 22, '#c35c3a'); band(3, 5, '#ffefc0'); band(19, 4, ink);
    band(32, 4, '#e88747'); band(62, 5, '#efae55');
    band(76, 122, '#8e403a'); band(206, 5, '#f3b656'); band(227, 29, '#b55239');
    g.fillStyle = '#ffdab0';
    for (let x = 0; x < 768; x += 9) g.fillRect(x, 10, 4, 7);
    for (const cx of [192, 576]) {
      for (const side of [-1, 1]) {
        oval(cx + side * 113, 117, 12, 7, cream, side * .6);
        oval(cx + side * 123, 138, 10, 6, cream, -side * .32);
        oval(cx + side * 110, 157, 8, 5, cream, -side * .9);
      }
      oval(cx, 137, 97, 77, ink);
      oval(cx, 135, 93, 73, cream);
    }
    // A two-lobed milk loaf with a warm crust and a pat of butter.
    g.save(); g.translate(192, 137); g.rotate(-.12);
    for (const [scale, colour] of [[1, ink], [.90, crust], [.76, '#fff1ae']]) {
      g.save(); g.scale(scale, scale); g.fillStyle = colour; g.beginPath();
      g.moveTo(-57, 54); g.lineTo(-57, -5);
      g.bezierCurveTo(-99, -45, -36, -78, 0, -48);
      g.bezierCurveTo(36, -78, 99, -45, 57, -5);
      g.lineTo(57, 54); g.closePath(); g.fill(); g.restore();
    }
    g.rotate(.35); g.fillStyle = '#cb7129'; g.fillRect(-19, -8, 41, 32);
    g.fillStyle = '#ffbd35'; g.fillRect(-20, -13, 41, 30); g.restore();
    // The reverse carries a chocolate-chip biscuit.
    oval(576, 136, 73, 60, ink);
    oval(576, 133, 66, 54, crust);
    oval(576, 129, 61, 49, '#ffce73');
    for (const [x, y, r] of [[-29, -19, 12], [12, -32, 9], [35, -2, 13],
      [-6, 2, 11], [-39, 13, 8], [7, 29, 10]]) oval(576 + x, 131 + y, r, .87 * r, ink);
  }, { key: 'w1-pouch-wrap', anisotropy: 4 });
  const paper = ctx.mat.toon('#ffffff', { map, paint: 0, vertexColors: true, name: 'w1-pouch-wrap' });
  return createStock(ctx, 'w1-zones', paper, pouchGeometry());
}

// Small paper tubs on the W1 freezer tray. The broad flower on the lid
// repeats the five petals on the chest's own 桜ミルク sign.
export function createFrozenDisplay(ctx) {
  const map = ctx.tex.draw(256, 320, g => {
    const ink = '#982c4c', cream = '#fff5da';
    g.fillStyle = '#fffcf5'; g.fillRect(0, 0, 256, 320);
    const disk = (x, y, r, c) => {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
    };
    disk(128, 128, 117, ink); disk(128, 128, 111, '#fffcf5');
    disk(128, 103, 69, ink);
    g.fillStyle = cream;
    for (let i = 0; i < 5; i++) {
      g.save(); g.translate(128, 103); g.rotate(i * Math.PI * .4);
      g.beginPath(); g.ellipse(0, -37, 17, 23, 0, 0, 2 * Math.PI); g.fill(); g.restore();
    }
    disk(128, 103, 9, '#ffc15d');
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    ctx.tex.fitText(g, '桜ミルク', 128, 196, 136, 32, ctx.tex.FONTS.sans, 900);
    // The lower strip wraps once round the tub below the crimped lip.
    for (const [y, h] of [[259, 5], [273, 5], [307, 6]]) g.fillRect(0, y, 256, h);
  }, { key: 'w1-sakura-milk', anisotropy: 4 });
  const paper = ctx.mat.toon('#ffffff', { map, paint: 0, vertexColors: true, name: 'w1-sakura-milk' });
  // Cylinder caps have separate vertices, so the circular print has a
  // sharp boundary even where the lip rolls back into the wall.
  const profile = [[1, .5, .92], [.93, .5, 1], [.89, .464, .71],
    [.83, .451, .9], [.08, .396, .81], [0, .378, .64]];
  const cup = new THREE.CylinderGeometry(.5, .378, 1, 18, profile.length - 1);
  const { position, uv, normal } = cup.attributes, tint = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    if (Math.abs(normal.getY(i)) === 1) {
      const lid = normal.getY(i) > 0;
      position.setY(i, lid ? 1 : 0);
      uv.setXY(i, lid ? .5 + .96 * x : .5, lid ? .6 - .768 * z : .025);
      tint.push(1, 1, 1);
    } else {
      const row = Math.round((1 - uv.getY(i)) * (profile.length - 1));
      const [y, radius, shade] = profile[row], scale = radius / Math.hypot(x, z);
      position.setXYZ(i, scale * x, y, scale * z);
      uv.setY(i, (6 + 56 * y) / 320);
      tint.push(shade, shade, shade);
    }
  }
  cup.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  cup.computeVertexNormals();
  return createStock(ctx, 'w1-display', paper, cup);
}

export function createStock(ctx, name, mat = ctx.mat.toon('#ffffff', { vertexColors: true, paint: 0.02, name: 'art-stock' }), carton = boxGeo()) {
  const boxes = [], bottles = [], q = new THREE.Quaternion(), e = new THREE.Euler();
  const matrix = (x, y, z, sx, sy, sz, ry) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(0, ry || 0, 0)), new THREE.Vector3(sx, sy, sz));
  return {
    /** Box with its bottom at y. */
    box(x, y, z, w, h, d, colour, ry = 0) { boxes.push([matrix(x, y, z, w, h, d, ry), new THREE.Color(colour)]); },
    /** Bottle with its base at y; d = diameter, h = height. */
    bottle(x, y, z, d, h, colour, ry = 0) { bottles.push([matrix(x, y, z, d, h, d, ry), new THREE.Color(colour)]); },
    get count() { return boxes.length + bottles.length; },
    get triangles() { return boxes.length * (carton.index.count / 3) + bottles.length * (bottleGeo().index.count / 3); },
    finish(parent) {
      const out = [];
      for (const [list, geometry, label] of [[boxes, carton, 'boxes'], [bottles, bottleGeo(), 'bottles']]) {
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geometry, list === bottles ? bottleInk(ctx) : mat, list.length);
        mesh.name = `${name}-${label}`;
        list.forEach(([m, c], i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
        mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        parent.add(mesh); out.push(mesh);
      }
      return out;
    },
  };
}

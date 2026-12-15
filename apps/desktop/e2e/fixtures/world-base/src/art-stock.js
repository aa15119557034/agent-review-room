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

export function createStock(ctx, name, mat = ctx.mat.toon('#ffffff', { vertexColors: true, paint: 0.02, name: 'art-stock' })) {
  const boxes = [], bottles = [], q = new THREE.Quaternion(), e = new THREE.Euler();
  const matrix = (x, y, z, sx, sy, sz, ry) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(0, ry || 0, 0)), new THREE.Vector3(sx, sy, sz));
  return {
    /** Box with its bottom at y. */
    box(x, y, z, w, h, d, colour, ry = 0) { boxes.push([matrix(x, y, z, w, h, d, ry), new THREE.Color(colour)]); },
    /** Bottle with its base at y; d = diameter, h = height. */
    bottle(x, y, z, d, h, colour, ry = 0) { bottles.push([matrix(x, y, z, d, h, d, ry), new THREE.Color(colour)]); },
    get count() { return boxes.length + bottles.length; },
    get triangles() { return boxes.length * 12 + bottles.length * (bottleGeo().index.count / 3); },
    finish(parent) {
      const out = [];
      for (const [list, geometry, label] of [[boxes, boxGeo(), 'boxes'], [bottles, bottleGeo(), 'bottles']]) {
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

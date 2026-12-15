import * as THREE from 'three';
import { RoundedBoxGeometry } from '../upstream/petalwake/vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GB, Frame, rawOf } from '../upstream/sakuragaoka/src/world/houses/gb.js';

// Slate toes in the pinned town mesh. [frontage, height, depth] relative
// to each building's front-centre pivot. Keep the sag and sideways bow.
const LAST_LANTERN = [
  [-5.595, 4.627, 6.386], [-2.792, 4.639, 6.373], [.031, 4.611, 6.438],
  [2.795, 4.645, 6.379], [5.644, 4.617, 6.38],
];
const HALLAN = [
  [-.082, 2.204, -.212], [1.543, 2.203, -.186], [3.1, 2.177, -.219],
  [4.653, 2.169, -.266], [6.279, 2.194, -.267],
];
const BYRE = [
  [-6.252, 1.728, .077], [-4.838, 1.71, .05], [-3.355, 1.69, .002],
  [-1.878, 1.698, -.011], [-.465, 1.722, .024],
];
const TRIM = { uuid: 'cairnwick-trim', vertexColors: true };

// Align to the existing painted masonry/ashlar grid, including its half
// bond. Use the noise already bound for cloth to break up the limewash.
const FINISH = /* glsl */`
  // Packed town UVs are signed 16-bit fixed-point ([-128,128)). The
  // separate float trim stream puts dressed returns in the next tile.
  if (mat == 16 && vUv.x >= 128.0) {
    vec2 stoneUV = vUv - vec2(128.0, 0.0);
    vec3 cut = texture(uMatN, vec3(stoneUV, 0.0)).rgb;
    vec3 wash = ntex(vec2(vWorld.x - vWorld.z, vWorld.y) * vec2(19.0, 35.0)).rgb;
    float shade = smoothstep(0.38, 0.58, wash.g + 0.22 * (wash.r - 0.5));
    float tone = 1.21 * cut.b + 0.13 * (shade - 0.5) + 0.21 * (cut.g - 0.5);
    float nearStone = 1.0 - smoothstep(19.0, 42.0, length(uCamPos - vWorld));
    alb *= mix(vec3(1.0), vec3(tone) + vec3(-0.024, 0.005, 0.049) * (1.0 - shade), nearStone);
    rough = 0.95;
  } else if (vWorld.z < -1000.0 && mat <= 5) {
    vec2 wall = vec2(vWorld.x - vWorld.z, vWorld.y);
    vec3 wash = ntex(wall * vec2(11.0, 18.0)).rgb;
    if (mat <= 2) {
      float patina = smoothstep(0.45, 0.57, wash.r * 0.74 + wash.b * 0.26);
      alb *= mix(vec3(1.02, 1.01, 0.99), vec3(0.86, 0.90, 0.95), patina);
      if (mat < 2) {
        vec2 uv = vUv / uTile[mat];
        vec3 chip = texture(uMatN, vec3(uv, float(mat))).rgb;
        // The atlas stores the signed slopes of the two painted bonds and
        // the colour wash. Lift the dressed edge without restoring gloss.
        vec2 slope = chip.rg * 2.0 - 1.0;
        vec2 du = dFdx(uv), dv = dFdy(uv);
        vec3 U = cross(dFdy(vWorld), N), Vb = cross(N, dFdx(vWorld));
        vec3 tx = U * du.x + Vb * dv.x, ty = U * du.y + Vb * dv.y;
        float norm = inversesqrt(max(1.e-12, max(dot(tx, tx), dot(ty, ty))));
        float nearWall = 1.0 - smoothstep(22., 47., length(uCamPos - vWorld));
        N = normalize(N + (slope.x * tx + slope.y * ty) * (norm * nearWall * 0.49));
        float field = smoothstep(0.38, 0.55, wash.g + 0.15 * (wash.b - 0.5));
        float tone = 1.195 * chip.b + 0.078 * field + 0.12 * slope.y;
        alb *= mix(vec3(1.0), vec3(tone) + vec3(-0.03, 0.014, 0.079) * (1.0 - field), nearWall);
      } else {
        float lime = smoothstep(0.56, 0.60, wash.g);
        alb *= mix(vec3(0.94, 0.93, 0.90), vec3(1.03, 1.04, 1.05), lime);
      }
      ao *= 0.87 + 0.13 * ao;
    } else if (mat == 5) {
      // Reduce the photographic grain of the slate but retain its grain direction.
      alb = mix(alb, vec3(0.10, 0.14, 0.21) * vCol.rgb, 0.29);
      rough = max(rough, 0.91);
    }
  }
`;

function finishVillage(material) {
  const ao = 'float ao = vInfo.y;';
  const sky = 'vec3 amb = mix(uAmbGround, uAmbSky, N.y * 0.5 + 0.5) * 1.12;';
  if (!material.fragmentShader.includes(ao) || !material.fragmentShader.includes(sky)) {
    throw new Error('Cairnwick wall lighting changed');
  }
  // Attenuate the direct term after toon bands, before the bright channel
  // saturates. Keep the sky and bounced light in the shaded gables.
  material.fragmentShader = material.fragmentShader.replace(ao, ao + FINISH)
    .replace(sky, `if (vWorld.z < -1000.0 && (mat <= 5 || mat == 16))
    dif *= mat <= 2 ? 0.58 : 0.75;
  ${sky}`);
}

function block(frame, colour, x, y, z, w, h, d, bevel) {
  // Each return samples one block of the same five-by-six course as the
  // wall. Vary the cut between courses, not between triangles at a seam.
  const course = Math.floor(y / .43), seed = course + Math.round(z) * 7;
  const row = seed % 6, col = (course * 3 + Math.round(z)) % 5;
  const stone = rawOf(`cairn|${seed}|${w}|${h}|${d}|${bevel}`, () => {
    const g = new RoundedBoxGeometry(w, h, d, 2, bevel);
    const { position: p, uv } = g.attributes, c = [];
    for (let i = 0; i < p.count; ++i) {
      const a = p.getX(i) / w, b = p.getY(i) / h, f = p.getZ(i) / d;
      const chip = Math.sin(a * 4 + b * 7 + seed) * Math.sin(f * 6 - b * 5 + seed * .7);
      p.setXYZ(i, p.getX(i) + .009 * chip, p.getY(i) + .005 * chip,
        p.getZ(i) + .008 * Math.sin(a * 5 + b * 3 + seed));
      const u = (col + .5 * (row % 2) + .016 + .968 * uv.getX(i)) / 5;
      uv.setXY(i, (128 + u) * 256, (row + .016 + .968 * uv.getY(i)) * (256 / 6));
      const shadedFoot = 0.855 + .29 * b + .065 * chip;
      c.push(shadedFoot, shadedFoot, shadedFoot + 0.06 * (1 - shadedFoot));
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    return g;
  });
  frame.raw(TRIM, colour, stone, -x, y, z);
}

function innMasonry(frame) {
  // The existing front already has bonded corners. Return the bare east
  // gable into the yard, clear of the high window at depth 5.2 m.
  for (let i = 0; i < 9; ++i) {
    const y = .785 + i * .431;
    const w = i % 2 ? .34 : .57, d = i % 2 ? .54 : .32;
    block(frame, ['#b79f81', '#b3a28c', '#bea985'][i % 3],
      6.078 - y * .031 - w / 2, y, 6.273 - y * .033 - d / 2, w, .417, d, .035);
  }
  // The breast tapers independently from the wall. Long and short
  // returns leave the original field stone visible down its centre.
  for (let i = 0; i < 14; ++i) {
    const y = .235 + i * .437;
    for (const side of [-1, 1]) {
      const d = (i + side + 1) % 3 === 0 ? .58 : i % 2 ? .31 : .435;
      const edge = side > 0 ? 4.25 - .037 * y : 1.95 + .051 * y;
      block(frame, ['#868678', '#929284', '#8b8f80', '#939184'][(i + side + 1) % 4],
        6.396 - .031 * y - .15, y, edge + side * (.055 - d / 2), .3, .424, d, .032);
    }
  }
}

function eaves(frame, points, side, degrees) {
  const pitch = THREE.MathUtils.degToRad(degrees);
  const slates = ['#53647c', '#495d75', '#526078', '#465974', '#556982'];
  for (let i = 1; i < points.length; ++i) {
    const [x, y, z] = points[i - 1], [end, high, back] = points[i];
    const n = Math.round((end - x) / .34), w = (end - x) / n;
    for (let j = 0; j < n; ++j) {
      const f = (j + .5) / n, u = -(x + w * (j + .5));
      const v = y + (high - y) * f, a = z + (back - z) * f;
      // Expose each slate lip over the existing planked fascia.
      const over = .016 + .006 * Math.sin(j * 5 + i);
      frame.box(TRIM, slates[(i * 3 + j) % slates.length], w - .008, .047, .128,
        u, v + .006 - over * Math.tan(pitch), a + side * over, { rx: side * pitch });
      frame.box(TRIM, '#5d463b', w + .002, .037, .075, u, v - .166, a - side * .012);
      if (j % 2 === 0) frame.box(TRIM, '#82614a', .089, .1, .22,
        u, v - .168, a - side * .131, { rx: side * .24 });
    }
  }
}

export function addCairnwickFacades(town, mount) {
  const village = town.towns.find(entry => entry.id === 'cairnwick');
  if (!village) return;
  finishVillage(town.material);
  const gb = new GB();
  for (const { id, town: district, yaw, pos } of town.buildings) {
    if (district !== village.id || (id !== 'v_inn' && id !== 'v_longhouse_b')) continue;
    const frame = Frame.at(gb, ...pos, -THREE.MathUtils.degToRad(yaw));
    if (id === 'v_inn') {
      innMasonry(frame);
      eaves(frame, LAST_LANTERN, 1, 51.5);
    } else {
      eaves(frame, HALLAN, -1, 44);
      eaves(frame, BYRE, -1, 42);
    }
  }
  if (gb.tris) mount(town, village, gb, 'cairnwick-trim', 16);
}

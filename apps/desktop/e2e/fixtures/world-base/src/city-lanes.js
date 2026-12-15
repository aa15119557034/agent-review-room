import * as THREE from 'three';
import { RoundedBoxGeometry } from '../upstream/petalwake/vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GB, Frame, rawOf } from '../upstream/sakuragaoka/src/world/houses/gb.js';
import { dotRaw } from '../upstream/sakuragaoka/src/world/houses/props.js';
import { addHomeFittings } from './home-fittings.js';

function counterPrints(ctx) {
  const sheets = [
    ['桜ミルク', 'ICE CREAM', '#a63a52', '#fff0cf'],
    ['冷たい飲み物', 'COLD', '#247579', '#e1f1d8'],
    ['山田商店', '配達受付', '#bd4b3c', '#fff3c9'],
    ['桜月堂', '和菓子', '#6a4142', '#f6cfab'],
  ];
  const map = ctx.tex.draw(512, 512, g => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    sheets.forEach(([title, sub, ink, paper], i) => {
      const y = 128 * i;
      g.fillStyle = ink; g.fillRect(0, y, 512, 128);
      g.fillStyle = paper; g.fillRect(10, y + 10, 492, 108);
      g.fillStyle = ink; g.fillRect(16, y + 16, 480, 96);
      g.fillStyle = paper;
      for (let j = 0; j < 5; ++j) {
        g.save(); g.translate(73, y + 64); g.rotate(j * Math.PI * 0.4);
        g.beginPath(); g.ellipse(0, -22, 10, 15, 0, 0, Math.PI * 2); g.fill(); g.restore();
      }
      ctx.tex.fitText(g, title, 225, y + 62, 208, 53, ctx.tex.FONTS.sans, 900);
      g.fillRect(345, y + 33, 137, 62); g.fillStyle = ink;
      ctx.tex.fitText(g, sub, 413, y + 63, 115, 26, ctx.tex.FONTS.sans, 800);
    });
  }, { key: 'lane-counter-labels', anisotropy: 8 });
  const print = ctx.mat.toon('#ffffff', { map, paint: 0, emissive: '#ffffff', emissiveIntensity: 0.18, name: 'lane-counter-labels' });
  print.emissiveMap = map;
  return (F, i, w, h, x, y, z) => F.box(print, null, w, h, 0.005, x, y, z,
    { uv: { rect: [0.005, 1 - (i + 0.98) / 4, 0.995, 1 - (i + 0.02) / 4], white: [0, 0] }, skip: 'rltdb', shadow: false });
}

// W1's street freezer. The two existing glass lids run from y=.748 to
// .768, above the stock. Keep all trim within the original collision box.
function freezerTrim(F, enamel) {
  function rolled(colour, w, h, d, r, x, y, z) {
    const form = rawOf(`w1-chest|${w}|${h}|${d}|${r}`, () => {
      const g = new RoundedBoxGeometry(w, h, d, 2, r);
      const { position, normal } = g.attributes, tint = [];
      for (let i = 0; i < position.count; i++) {
        const shade = .91 + .15 * position.getY(i) / h + .12 * normal.getY(i);
        tint.push(shade, shade, .06 + .94 * shade);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      return g;
    });
    F.raw(enamel, colour, form, x, y, z);
  }

  // Rolled fascia, central mullion and dark seals bearing on the glass.
  const edge = '#658889', lip = '#b7d3ce', rubber = '#3b525f';
  rolled(edge, 1.14, .108, .079, .019, 0, .72, .282);
  rolled(lip, 1.088, .013, .022, .006, 0, .772, .302);
  rolled(rubber, 1.092, .018, .017, .007, 0, .663, .31);
  rolled(edge, .042, .105, .536, .009, 0, .72, -.001);
  for (const side of [-1, 1]) {
    rolled(edge, .05, .106, .565, .013, side * .542, .72, .006);
    for (const z of [-.247, .247]) F.box(enamel, rubber, .5, .022, .016, side * .27, .759, z);
    for (const dx of [-.247, .247]) F.box(enamel, rubber, .015, .022, .482, side * .27 + dx, .759, 0);
    // Rubber grip with a raised pull edge along the slider.
    rolled('#376366', .048, .012, .189, .005, side * .458, .771, .042);
    rolled(lip, .017, .011, .193, .005, side * .474, .774, .042);
    // Corner guards run behind the teal band and clear the original print.
    rolled('#b3c1c9', .052, .597, .078, .018, side * .537, .377, .282);
    rolled('#dde6e4', .024, .57, .027, .011, side * .514, .373, .309);
  }
  // Compressor intake: open slats below the label, above a recessed toe.
  rolled('#42525f', 1.112, .084, .647, .015, 0, .051, 0);
  rolled('#a4b0b9', .47, .107, .018, .008, -.224, .164, .311);
  F.box(enamel, '#445162', .429, .071, .009, -.224, .164, .317);
  for (const dy of [-.023, 0, .023]) {
    F.box(enamel, '#c1cdd0', .433, .012, .016, -.224, .166 + dy, .319, { rx: .35 });
  }
  rolled('#7d939c', .133, .049, .018, .008, .388, .165, .311);
  F.box(enamel, '#355361', .106, .025, .009, .388, .165, .318);
  F.box(enamel, '#86dcc0', .026, .012, .006, .414, .165, .323);
}

// The existing concrete tread, approach ramp, tactile tiles and walk boxes
// belong to shopsA. Add only the folded nosings and surface joints here.
function entranceSteps(W, material, ground) {
  const face = '#b9bbc0', joint = '#8a8c93';
  const landing = .30, tread = .14;

  function edge(x0, x1, y, z) {
    // The last 30 mm of the tread are clear of the warning dots. Roll the
    // metal lip over the corner and inset the non-slip strip behind it.
    const length = x1 - x0, x = (x0 + x1) / 2;
    const trim = rawOf(`w1-nosing|${length}`, () => {
      const geo = new RoundedBoxGeometry(length, .041, .028, 3, .010);
      const { position, normal } = geo.attributes, shade = [];
      for (let i = 0; i < position.count; i++) {
        const light = .88 + .33 * position.getY(i) / .041 + .085 * normal.getY(i);
        shade.push(light, light, light + .05 * (1 - light));
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
      return geo;
    });
    W.raw(material, '#c0cbd0', trim, x, y - .0165, z - .001);
    W.box(material, '#566575', length - .026, .006, .014, x, y + .001, z - .019,
      { skip: 'df' });
    W.box(material, '#747983', length - .012, .011, .008, x, y - .038, z + .002,
      { skip: 'b', contact: [1, 1.04, .69] });
  }

  // Continue the native two-metre joints around the front face in 50 cm
  // panels. The dark foot follows the pitched pavement outside the stairs.
  function course(x0, x1, y, z, depth, floor, divisions) {
    const ends = [x0, ...divisions, x1];
    for (let i = 1; i < ends.length; i++) {
      const a = ends[i - 1], b = ends[i], x = (a + b) / 2;
      const low = floor(a), high = floor(b), toe = (low + high) / 2;
      const slope = Math.atan2(high - low, b - a);
      W.box(material, face, Math.hypot(b - a, high - low), .028, .005,
        x, toe + .012, z + .001, { rz: slope, skip: 'blrd', contact: [1, .44, 1] });
      if (i === ends.length - 1) continue;
      const h = y - .044 - high;
      W.box(material, joint, .006, h, .008, b, high + h / 2, z,
        { skip: 'blrdt', contact: [1, .7, 1] });
      W.box(material, joint, .006, .005, depth - .034, b, y, z - depth / 2 - .013,
        { skip: 'dbflr' });
    }
  }
  edge(-.30, 2.30, tread, -1.04);
  edge(-2.2, 2.60, landing, -1.4);
  // The two short returns beside the lower tread meet the pavement;
  // between them the landing meets the level concrete below.
  course(-.30, 2.30, tread, -1.04, .36, x => ground(W, x, -1.04) + .02,
    [.2, .7, 1.2, 1.7, 2.2]);
  course(-2.2, -.3, landing, -1.4, 1.2, x => ground(W, x, -1.4) + .02,
    [-1.7, -1.2, -.7]);
  course(-.3, 2.3, landing, -1.4, 1.2, () => tread, [-.2, .3, .8, 1.3, 1.8]);
  course(2.3, 2.6, landing, -1.4, 1.2, x => ground(W, x, -1.4) + .02, []);
  // Anchor the two landing posts where the handrail ends.
  for (const x of [-1.3, -.4]) {
    W.cyl(material, '#6b7482', .068, .009, x, .302, -1.47, { seg: 16 });
    W.cyl(material, '#b5c2c9', .062, .026, x, .315, -1.47, { seg: 16, rTop: .036 });
  }
}

// All frames look out from their wall. This batch is separate from the buildings:
// price cards, foliage and small fittings should never receive wall posters.
export function addLaneDetails(ctx, root) {
  const gb = new GB(ctx), H = ctx.services.houses.buildContext;
  const { M, A, P } = H;
  const bud = dotRaw();
  const print = counterPrints(ctx);
  const group = new THREE.Group();
  group.name = 'station-lanes';
  group.userData.noDecal = true;
  root.add(group);
  const shadow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true,
    color: '#0e1024', depthWrite: false, toneMapped: false, fog: false });
  const shadowColours = [];
  const trim = '#45515c', wood = '#ac724b', brass = '#f0b85e';
  const label = (F, key, w, h, x, y, z) => F.box(M.atlas, '#ffffff', w, h, 0.01, x, y, z,
    { uv: { rect: A.rects[key], white: A.white }, skip: 'rltdb' });

  // Taper both ends of the occlusion strip and follow the grade under each shelf.
  function contact(F, x, z, width, depth, lift) {
    const p = [], n = [], uv = [], indices = [];
    for (const [i, u] of [-0.61, -0.43, 0.43, 0.61].entries()) {
      for (const [j, v] of [-0.68, -0.31, 0.31, 0.68].entries()) {
        const a = x + width * u, b = z + depth * v;
        p.push(a, H.gy(F, a, b) + lift + 0.007, b);
        n.push(0, 1, 0); uv.push(0, 0);
        if (i && j) {
          const k = i * 4 + j;
          indices.push(k - 5, k - 4, k, k - 5, k, k - 1);
        }
        shadowColours.push(1, 1, 1, i && j && i < 3 && j < 3 ? 0.39 : 0);
      }
    }
    gb.raw(shadow, null, p, n, uv, indices, F.m, null, { shadow: false, receive: false, noOutline: true });
  }

  function garden(F, r, width, raised) {
    const slats = raised ? 5 : 3;
    F.box(M.plain, '#4e4743', width, 0.24, 0.31, 0, 0.13, 0.21);
    for (let i = 0; i < 3; ++i) F.box(M.plain, [wood, '#bd8454', '#d89b5b'][i],
      width + 0.018, 0.07, 0.028, 0, 0.059 + i * 0.08, 0.373);
    for (const s of [-1, 1]) {
      F.boxB(M.plain, trim, 0.044, 0.26, 0.36, s * (width / 2 - 0.066), 0, 0.22);
      F.boxB(M.plain, '#704d39', 0.04, slats * 0.2 + 0.12, 0.045,
        s * (width / 2 - 0.09), 0.18, 0.077);
    }
    for (let i = 0; i < slats; ++i) F.box(M.plain, '#bc8b65', width, 0.056, 0.03, 0, 0.42 + i * 0.2, 0.101);
    const palette = ['#456d51', '#629e56', '#97ba60', '#c8d975'];
    const bloom = r.pick(['#f39b9d', '#ffda68', '#fff4de']);
    for (let i = 0; i < 5; i++) {
      const x = width * (i - 2) * 0.188;
      const h = 0.25 + r() * (raised ? 0.7 : 0.4);
      F.beam(M.plain, '#426b45', [x, 0.24, 0.22], [x + 0.045, 0.24 + h, 0.16], 0.016, 0.016);
      for (let j = 0; j < 6; j++) {
        const s = j % 2 ? 1 : -1, y = 0.28 + j * h / 6;
        F.raw(M.plain, palette[Math.floor(j * 0.6)], bud,
          x + s * 0.061 + 0.023, y, 0.238 - j * 0.011, { sx: 0.184, sy: 0.064, sz: 0.134, rz: s * (0.2 + r() * 0.6), ry: r() - 0.5 });
      }
      if (i % 3 !== 1) for (let j = 0; j < 3; j++) {
        F.raw(M.plain, j === 1 ? '#fff3df' : bloom, bud,
          x - 0.01 + j * 0.058, 0.26 + h - Math.abs(1 - j) * 0.04, 0.19, { sx: 0.085, sy: 0.085, sz: 0.075 });
      }
    }
    H.col(F, 0, 0.22, width, 0.36, 0, -0.06, 0.58);
  }

  {
    const { frame: f, fx, fz, base, rx, ry, rz } = ctx.services.outsideDisplay;
    const W = Frame.at(gb, f.x, f.y, f.z, f.rotY);
    const F = W.sub(fx, base, fz);
    freezerTrim(F, M.plain);
    entranceSteps(W, M.plain, H.gy);
    print(F, 0, 0.89, 0.228, 0, 0.36, 0.315);
    print(W, 1, 0.99, 0.131, rx, ry + 1.38, rz + 0.22);
    contact(W, fx, fz, 1.32, 0.95, 0.02);
    contact(W, -0.89, -1.08, 1.21, 0.78, 0.02);
    contact(W, rx, rz, 1.19, 0.71, 0.02);
  }

  // Thin overlays follow the grade of the parking pad and leave its walk surface intact.
  function paving(F, x, z, width, depth, lift, colour, grate = false) {
    const positions = [], normals = [], uv = [];
    const [u0, v0, u1, v1] = A.rects.vent;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const a = x + sx * width / 2, b = z + sz * depth / 2;
      positions.push(a, H.gy(F, a, b) + lift, b);
      normals.push(0, 1, 0);
      uv.push(sz > 0 ? u1 : u0, sx > 0 ? v1 : v0);
    }
    gb.mesh(grate ? M.atlas : M.plain, colour, positions, normals, uv, [0, 1, 2, 2, 1, 3], F.m);
  }

  const drives = ctx.services.driveGardens ?? [];
  for (const { F: lot, seed, side, edge, pz0, sideH, hasWall, face, hz1, floor } of drives) {
    const r = ctx.rng('drive-garden-' + seed);
    const F = new Frame(gb, lot.m, lot.ry).sub(side * (edge - 0.145), 0, -1.8, -side * Math.PI / 2);
    const width = 1.08 + 0.31 * r();
    garden(F.sub(0, H.gy(F, 0, 0.25) + 0.045, 0), r, width, sideH > 1.04);
    contact(F, 0, 0.22, width + 0.12, 0.61, 0.05);
    const run = -pz0 - 0.32;
    contact(F, side * (1.8 - run / 2 - 0.18), 0.1, run, 0.43, 0.05);
    const x = -side * (width / 2 + 0.29);
    P.pot(F, x, H.gy(F, x, 0.25) + 0.047, 0.25, r, 0.88);
    contact(F, x, 0.25, 0.42, 0.45, 0.05);

    // Three removable grates across the low end, plus a sealed expansion joint.
    const drain = side * (1.8 + pz0 + 0.51);
    paving(F, drain, 1.43, 0.216, 2.53, 0.056, trim);
    for (const j of [-1, 0, 1]) paving(F, drain, 1.43 + j * 0.83, 0.179, 0.814, 0.061, '#d1d6d6', true);
    paving(F, side * (1.8 + pz0 / 2), 1.43, 0.017, 2.72, 0.056, '#777879');
    if (hasWall) {
      const u = side * (1.8 + pz0 + 1.63);
      const tap = F.sub(u, H.gy(F, u, 0.1), 0);
      tap.box(M.plain, trim, 0.44, 0.443, 0.095, 0, 0.513, 0.045);
      label(tap, 'hose', 0.39, 0.39, 0, 0.515, 0.096);
      tap.box(M.plain, '#809196', 0.46, 0.036, 0.143, 0, 0.746, 0.069);
      tap.boxB(M.plain, '#708088', 0.044, 0.64, 0.05, 0.36, 0.02, 0.058);
      tap.box(M.plain, brass, 0.044, 0.044, 0.124, 0.36, 0.662, 0.104);
      tap.box(M.plain, brass, 0.103, 0.026, 0.03, 0.36, 0.706, 0.105);
    }

    // A meter needs a free run of wall clear of existing windows, pipes and AC units.
    const wall = new Frame(gb, face.F.m, face.F.ry);
    const length = hz1 - pz0;
    contact(wall, side * (length - face.len) / 2, 0.066, length, 0.4, 0.008);
    for (let depth = 1.7; depth < length - 0.25; depth += 0.15) {
      const u = side * (depth - face.len / 2);
      if (face.res.some(([level, a, b]) => level === 0 && u + 0.255 > a && u - 0.255 < b)) continue;
      const ground = H.gy(wall, u, 0.1);
      wall.box(M.plain, trim, 0.333, 0.371, 0.046, u, floor + 0.55, 0.021);
      P.gasMeter(wall, u, floor + 0.55, ground);
      wall.box(M.plain, '#8c9290', 0.09, 0.04, 0.158, u - 0.08, floor + 0.12, 0.065);
      wall.box(M.plain, '#c7bb94', 0.04, 0.046, 0.117, u + 0.08, floor + 0.942, 0.05);
      break;
    }
  }

  for (const { lot, x, z, floor } of ctx.services.deliveryDoors) {
    const f = ctx.L.lotFrame(lot);
    const B = Frame.at(gb, f.x, f.y, f.z, f.rotY).sub(0, floor, z, Math.PI);
    const D = B.sub(-x, 0, 0);
    const general = lot.kind === 'general';
    const r = ctx.rng('delivery-' + lot.id);
    const accent = general ? '#287f7c' : '#9d4841';
    const y = (x, z) => H.gy(B, x, z) + 0.02;

    // Upper sash on the delivery side of shopsB/general and shopsB/wagashi.
    // The return legs meet the existing 50 mm frame at its outside edge.
    const upper = B.sub(general ? -1.25 : 0.5, 3.7, 0);
    const span = general ? 1.5 : 1.4;
    const casing = general ? '#808e95' : '#795545';
    for (const s of [-1, 1]) {
      const u = s * (span / 2 + 0.036);
      upper.box(M.plain, casing, 0.065, 1.12, 0.108, u, 0.49, 0.091, { skip: 'btd' });
      upper.beam(M.plain, casing, [u, 0.81, 0.128], [u, 1.055, 0.41], 0.04, 0.047, { skip: 'fb' });
    }
    upper.box(M.plain, casing, span + 0.24, 0.063, 0.19, 0, -0.072, 0.11, { skip: 'b' });
    upper.box(M.plain, general ? '#6b8c89' : '#796859', span + 0.39, 0.054, 0.55, 0, 1.119, 0.263, { rx: 0.159 });
    upper.box(M.plain, casing, span + 0.4, 0.076, 0.042, 0, 1.06, 0.523, { skip: 'b' });
    if (general) {
      // Shallow fall to the vent cap and a boxed service run to the rear wall.
      const vent = B.sub(1.29, 4.13, 0);
      vent.box(M.plain, casing, 0.86, 0.79, 0.169, 0, 0, 0.08, { skip: 'b' });
      vent.box(M.plain, '#303c48', 0.721, 0.63, 0.025, 0, 0, 0.164, { skip: 'b' });
      for (let i = -2; i <= 2; i++) {
        vent.box(M.plain, '#afbab9', 0.7, 0.027, 0.112, 0, i * 0.116, 0.206, { rx: 0.54, skip: 'b' });
      }
      vent.box(M.plain, casing, 1.02, 0.056, 0.42, 0, 0.37, 0.201, { rx: 0.19 });
      vent.box(M.plain, '#a9b0af', 0.072, 0.98, 0.084, 0.28, -0.87, 0.042, { skip: 'b' });
      vent.box(M.plain, casing, 0.168, 0.157, 0.11, 0.28, -1.34, 0.055, { skip: 'b' });
      // A deep guard below the sash, bolted to the jamb returns.
      for (const s of [-1, 1]) upper.box(M.plain, trim, 0.052, 0.38, 0.228, s * (span / 2 + 0.035), 0.113, 0.196, { skip: 'b' });
      for (const v of [0.05, 0.284]) upper.box(M.plain, trim, span + 0.15, 0.041, 0.053, 0, v, 0.306, { skip: 'b' });
    } else {
      B.box(M.plain, casing, 6.93, 0.12, 0.1, 0, 2.94, 0.047, { skip: 'b' });
      label(upper, 'finish2', span - 0.017, 0.39, 0, 0.79, 0.096);
      upper.box(M.plain, casing, span, 0.041, 0.058, 0, 0.595, 0.102, { skip: 'b' });
    }
    // Steel/timber transom, splayed brackets, rolled edge and a shaded porch lamp.
    for (const s of [-1, 1]) {
      D.box(M.plain, trim, 0.082, 2.03, 0.115, s * 0.48, 0.96, 0.052);
      D.beam(M.plain, trim, [s * 0.58, 1.83, 0.02], [s * 0.58, 2.22, 0.65], 0.045, 0.054);
    }
    D.box(M.plain, trim, 1.06, 0.103, 0.12, 0, 1.94, 0.052);
    D.box(M.plain, '#cbb9a6', 1.12, 0.3, 0.36, 0, -0.152, 0.175);
    D.box(M.plain, accent, 1.74, 0.085, 1.02, 0, 2.245, 0.48, { rx: 0.135 });
    D.box(M.plain, trim, 1.77, 0.095, 0.065, 0, 2.17, 0.98);
    D.box(M.plain, brass, 1.78, 0.023, 0.07, 0, 2.21, 0.98);
    D.box(M.plain, trim, 0.58, 0.12, 0.22, 0, 2.19, 0.18);
    D.box(M.lamp, '#ffe2aa', 0.5, 0.07, 0.17, 0, 2.108, 0.18);
    ctx.services.doorLamps.push({ lamp: D.w(0, 2.108, 0.047).toArray(), floor: D.origin.y,
      normal: [Math.sin(D.ry), 0, Math.cos(D.ry)], tangent: [Math.cos(D.ry), 0, -Math.sin(D.ry)],
      slabDepth: 0.30, slabSide: [-0.55, 0.55] });
    D.box(M.plain, '#374651', 0.73, 0.55, 0.05, 0, 1.44, 0.069);
    label(D, 'int_frost', 0.67, 0.49, 0, 1.44, 0.094);
    for (let i = -2; i <= 2; i++) D.box(M.plain, trim, 0.019, 0.51, 0.03, i * 0.117, 1.44, 0.109);
    D.box(M.plain, brass, 0.12, 0.035, 0.1, 0.315, 0.95, 0.093);
    label(D, general ? 'addr2' : 'addr1', 0.32, 0.14, -0.77, 1.59, 0.014);
    contact(B, -x, 0.19, 1.3, 0.55, 0.02);

    const sign = general ? -1 : 1;
    const unit = sign * 2.91;
    P.acUnit(B, unit, y(unit, 0.25), 0.25, 3.22);
    P.elecMeter(B, general ? -2.42 : 0.94, 1.53);
    H.col(B, unit, 0.25, 0.83, 0.33, 0, -0.3, 0.65);
    contact(B, unit, 0.24, 1.08, 0.65, 0.02);
    const gx = general ? -1.88 : 1.53;
    garden(B.sub(gx, y(gx, 0.24), 0), r, 1.03, general);
    contact(B, gx, 0.2, 1.33, 0.61, 0.02);

    const center = general ? 0.22 : -0.18;
    const R = B.sub(center, y(center, 0.34), 0);
    const width = general ? 2.38 : 1.46;
    for (const s of [-1, 1]) {
      for (const depth of [0.095, 0.581]) R.boxB(M.plain, trim, 0.054, 1.72, 0.056, s * (width / 2 - 0.055), -0.025, depth);
      R.beam(M.plain, '#647578', [s * (width / 2 - 0.055), 1.62, 0.1], [s * (width / 2 - 0.055), 2.28, 0.04], 0.052, 0.052);
    }
    R.box(M.plain, accent, width + 0.4, 0.084, 0.99, 0, 2.28, 0.47, { rx: 0.18 });
    R.box(M.plain, '#f3e1b9', width + 0.41, 0.069, 0.054, 0, 2.19, 0.955);
    R.box(M.plain, trim, width, 0.36, 0.06, 0, 1.906, 0.586);
    print(R, general ? 2 : 3, width - 0.06, 0.325, 0, 1.906, 0.622);
    for (const s of [-1, 1]) R.beam(M.plain, trim, [s * (width / 2 - 0.055), 1.59, 0.58],
      [s * (width / 2 - 0.055), 2.17, 0.58], 0.054, 0.054);
    for (let i = 0; i < 3; i++) {
      const h = 0.12 + i * 0.49;
      R.box(M.plain, wood, width, 0.06, 0.62, 0, h, 0.339);
      const count = general ? 4 : 2;
      for (let j = 0; j < count; j++) {
        const cx = (j - count / 2 + 0.5) * (width - 0.21) / count;
        if (i === 2 && j === 0) { P.pot(R, cx, h + 0.03, 0.31, r); continue; }
        const colour = [brass, '#568898', '#c25e45', '#789c87'][i + (j % 2)];
        const b = R.sub(cx, h + 0.03, 0.33 + r() * 0.07, r() * 0.115 - 0.055);
        if ((i + j) % 3 === 0) {
          b.boxB(M.atlas, '#ffffff', 0.48, 0.34, 0.42, 0, 0, 0, { uv: { rect: A.rects.cardboard, white: A.white } });
        } else {
          b.boxB(M.plain, colour, 0.47, 0.24, 0.41, 0, 0, 0);
          b.box(M.plain, colour, 0.5, 0.035, 0.43, 0, 0.222, 0);
          b.box(M.plain, trim, 0.14, 0.034, 0.012, 0, 0.171, 0.205);
          label(b, 'milk', 0.15, 0.1, 0, 0.081, 0.206);
          for (const dx of [-0.16, -0.053, 0.053, 0.16]) b.cyl(M.plain, '#f4e9ce', 0.037, 0.083, dx, 0.28, 0.04, { seg: 6, rTop: 0.024 });
        }
      }
    }
    H.col(R, 0, 0.34, width, 0.64, 0, -0.05, 1.86);
    contact(B, center, 0.32, width + 0.18, 0.94, 0.02);
  }
  const homes = addHomeFittings(ctx, gb, shadow, shadowColours);
  const meshes = gb.flush(group, 'lane-fittings');
  meshes.find(m => m.material === shadow).geometry.setAttribute('color', new THREE.Float32BufferAttribute(shadowColours, 4));
  return { gardens: drives.length, doors: ctx.services.deliveryDoors.length, homes, triangles: gb.tris, meshes: meshes.length };
}

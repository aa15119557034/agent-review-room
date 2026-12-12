import { Frame } from '../upstream/sakuragaoka/src/world/houses/gb.js';

// A folded leaf and a shallow, five-lobed flower, in metres. Facing the
// street, they share the same opaque vertex-colour batch as the trough.
const leaf = {
  p: [0, 0, 0, 0.047, 0.081, 0, 0, 0.162, -0.007, -0.056, 0.073, 0, 0, 0.071, 0.029],
  n: [0, -0.33, 1, 0.59, 0.15, 1, 0, 0.51, 1, -0.59, 0.15, 1, 0, 0.26, 1],
  c: [0.29, 0.32, 0.43, 0.65, 0.77, 0.67, 1.18, 1.1, 0.92, 0.82, 0.96, 0.84, 0.94, 1, 0.83],
  u: new Array(10).fill(0), i: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4],
};
const bloom = { p: [0, 0, 0.015], n: [0, 0.4, 1], c: [1, 0.51, 0.24], u: new Array(22).fill(0), i: [] };
for (let i = 0; i < 10; ++i) {
  const a = i * Math.PI / 5, radius = i % 2 ? 0.032 : 0.053;
  bloom.p.push(radius * Math.cos(a), radius * Math.sin(a), i % 2 ? 0 : 0.009);
  bloom.n.push(0.42 * Math.cos(a), 0.36 + 0.52 * Math.sin(a), 1);
  bloom.c.push(1, 1, 1);
  bloom.i.push(0, i + 1, (i + 1) % 10 + 1);
}

// Local +Z points away from the wall. The dimensions come from the placed
// windows and parapets, including the generated apartment's individual bays.
export function addHomeFittings(ctx, gb, shadow, shadowColours) {
  const { windows, balconies, walls, eaves } = ctx.services.homeFittings;
  const { M, A, P, gy } = ctx.services.houses.buildContext;
  const stats = { windows: windows.length, balconies: balconies.length, eaves: eaves.length, awnings: 0, planters: 0, blinds: 0, condensers: 0 };
  const panel = (F, i, col, w, h, x, y, z, rx = 0) => F.box(M.atlas, col, w, h, 0.006, x, y, z,
    { rx, skip: 'rltbd', uv: { rect: A.rects['finish' + i], white: A.white } });
  const anchor = (frame, x, y, z = 0) => new Frame(gb, frame.m, frame.ry).sub(x, y, z);
  const metal = '#485261', copper = '#b88d68';

  // Bake visibility at the wall below each projecting lip. A horizontal
  // half-plane covers 0.5 * (1 - h / hypot(h, depth)) of the cosine hemisphere.
  // Fade the two ends and discard the negligible tail of the penumbra.
  function underside(F, y, w, depth, z = 0.008) {
    const p = [], n = [], uv = [], idx = [];
    for (const [i, d] of [depth * 1.5, depth * 0.41, 0].entries()) {
      const blocked = d >= depth ? 0 : (1 - d / Math.hypot(d, depth)) * 0.65;
      for (const [j, x] of [-w / 2 - 0.035, -w / 2 + 0.09, w / 2 - 0.09, w / 2 + 0.035].entries()) {
        p.push(x, y - d, z); n.push(0, 0, 1); uv.push(0, 0);
        shadowColours.push(1, 1, 1, j === 1 || j === 2 ? blocked : 0);
        if (i && j) {
          const k = i * 4 + j;
          idx.push(k - 5, k - 4, k, k - 5, k, k - 1);
        }
      }
    }
    gb.raw(shadow, null, p, n, uv, idx, F.m, null, { shadow: false, receive: false, noOutline: true });
  }

  // Soffit trim, a rolled gutter edge, and exposed rafter tails on the older
  // houses. Stop the wall shading short of the corners at the hip returns.
  for (const { FF, w, d, inset, timber, gutter, trim } of eaves) {
    const F = anchor(FF, 0, 0);
    const span = w - inset * 2 - 0.13;
    if (span < 0.5) continue;
    underside(F, -0.13, span, d, -d + 0.008);
    if (timber) F.box(M.plain, trim, span + 0.08, 0.08, 0.08, 0, -0.165, -d + 0.04, { skip: 'brlt' });
    if (gutter) F.box(M.plain, timber ? '#977860' : '#acb4b9', w, 0.032, 0.043, 0, -0.021, 0.116, { skip: 'b' });
    const count = Math.ceil(span / (timber ? 0.92 : 2.35));
    for (let i = 0; i <= count; i++) {
      const x = span * (i / count - 0.5);
      if (timber) {
        F.box(M.plain, trim, 0.083, 0.081, d - 0.089, x, -0.169, -(d + 0.07) / 2, { skip: 'bt', contact: [2, 0.43, 1] });
      } else if (gutter) {
        F.box(M.plain, metal, 0.048, 0.065, 0.128, x, -0.083, 0.06, { skip: 'bt' });
      }
    }
  }

  function canopy(F, w, h, col) {
    const span = w + 0.2, y = h + 0.18;
    F.box(M.plain, col, span, 0.048, 0.57, 0, y - 0.087, 0.253, { rx: 0.32, skip: 'b' });
    panel(F, 0, col, span - 0.017, 0.56, 0, y - 0.061, 0.265, 0.32 - Math.PI / 2);
    F.box(M.plain, col, span, 0.123, 0.046, 0, y - 0.22, 0.516, { skip: 't' });
    F.box(M.plain, '#d9c7ab', span, 0.02, 0.052, 0, y - 0.264, 0.516, { skip: 'tb' });
    for (const s of [-1, 1]) {
      const x = s * (w / 2 + 0.052);
      F.beam(M.plain, metal, [x, y - 0.423, 0.012], [x, y - 0.159, 0.429], 0.035, 0.038, { skip: 'fb', contact: [2, 0.4, 0.95] });
    }
    underside(F, y - 0.032, span, 0.475);
    stats.awnings++;
  }

  function reedShade(F, w, h, length) {
    const start = h - 0.027;
    panel(F, 2, '#eac994', w - 0.046, length, 0, start - length / 2, 0.156);
    for (const y of [start, start - length]) F.box(M.plain, '#84563d', w, 0.043, 0.048, 0, y, 0.151);
    for (const s of [-1, 1]) F.box(M.plain, metal, 0.04, 0.044, 0.153, s * (w / 2 - 0.055), start, 0.079);
    stats.blinds++;
  }

  function windowBox(F, w, col, r) {
    const span = Math.min(1.29, w - 0.07);
    F.box(M.plain, col, span, 0.186, 0.19, 0, -0.114, 0.12, { skip: 'bt', contact: [1, 0.63, 1] });
    F.box(M.plain, '#ca9464', span + 0.025, 0.046, 0.214, 0, -0.031, 0.12);
    F.box(M.plain, '#514339', span - 0.036, 0.009, 0.17, 0, -0.006, 0.12, { skip: 'brlfd' });
    for (const s of [-1, 1]) {
      const u = s * span * 0.405;
      F.box(M.plain, metal, 0.04, 0.205, 0.024, u, -0.132, 0.223, { skip: 'bt' });
      F.box(M.plain, metal, 0.04, 0.031, 0.219, u, -0.218, 0.105, { skip: 'bf', contact: [2, 0.46, 1] });
    }
    const flower = r.pick(['#ffa080', '#fac6b7', '#ffdc75']);
    for (let k = 0; k < 5; ++k) {
      const x = (k - 2) * span / 5, height = 0.83 + r() * 0.54, lean = (r() - 0.5) * 0.48;
      F.raw(M.plain, k % 2 ? '#689452' : '#468072', leaf, x, -0.011, 0.114, { sy: height, rz: lean });
      for (const s of [-1, 1]) {
        F.raw(M.plain, s < 0 ? '#609747' : '#447857', leaf, x + 0.012 * s, -0.01, 0.139,
          { sy: s < 0 ? 0.87 : 1, rz: -s * 0.9 + lean, rx: 0.22 });
      }
      if (k % 3 !== 0) F.raw(M.plain, flower, bloom, x - Math.sin(lean) * 0.15, height * 0.142, 0.158,
        { rz: k + lean, rx: -0.22 });
    }
    underside(F, -0.204, span, 0.177);
    stats.planters++;
  }

  function slidingTrack(F, w, h, z, frame, lip) {
    // Jamb bead, front sash guide and a latch on the meeting stile.
    F.box(M.plain, lip, w - 0.074, 0.031, 0.045, 0, 0.054, z + 0.031, { skip: 'bdrl' });
    F.box(M.plain, frame, w - 0.074, 0.043, 0.045, 0, h - 0.058, z + 0.031, { skip: 'btrl' });
    F.box(M.plain, lip, 0.018, h - 0.134, 0.024, 0.027, h / 2, z + 0.038, { skip: 'btdl' });
    if (h > 1.3) F.box(M.plain, metal, 0.069, 0.139, 0.061, -0.002, h * 0.49, z + 0.048, { skip: 'b' });
  }

  function drape(F, w, h, tint, side) {
    // Folds sit between the glass and the painted room. Vary the width
    // along the hem so the fabric changes silhouette as the viewer passes.
    for (let k = 0; k < 5; k++) {
      const x = side * (w / 2 - 0.068 - k * 0.061);
      const height = h - 0.148 - 0.023 * (k % 3);
      F.box(M.plain, tint, 0.081, height, 0.006, x, h - 0.044 - height / 2, -0.156,
        { ry: (k % 2 ? 1 : -1) * 0.69, skip: 'rltbd', contact: [1, 0.94, 0.5] });
    }
  }

  for (const { FF, cu, yb, w, h, fl, role, kind, frost, shutter, hood, style, traditional, apartment, bay, glassZ, frame } of windows) {
    const F = anchor(FF, cu, yb);
    const p = F.origin;
    const r = ctx.rng('sash-' + [p.x, p.y, p.z].map(n => n.toFixed(2)).join('/'));
    const timber = traditional || style === 'wood';
    const tint = timber ? '#896554' : r.pick(['#688582', '#a47868', '#667b8b', '#76877f', '#a89073']);
    if (kind === 'std' || kind === 'big') {
      const lip = timber ? '#b29375' : '#abb7bc';
      F.box(M.plain, lip, w + 0.088, 0.018, 0.03, 0, -0.011, 0.135, { skip: 'bdrl' });
      if (shutter === 'none') F.box(M.plain, lip, w + 0.028, 0.029, 0.062, 0, h - 0.004, 0.081, { skip: 'b' });
      if (glassZ < 0) slidingTrack(F, w, h, glassZ, frame, lip);
      if (kind === 'big' && !frost && glassZ < 0) {
        const curtain = timber ? '#c3ac8d' : '#c6c7bc';
        drape(F, w, h, curtain, cu < 0 ? 1 : -1);
        if (apartment && bay % 2 === 0) drape(F, w, h, '#abbec7', cu < 0 ? -1 : 1);
      }
    }
    if (apartment && role === 'balc' && fl === 0) {
      if (bay % 2 === 0) canopy(F, w, h, '#758e90');
      else if (bay % 4 === 1) reedShade(F, w, h, h * 0.54);
      continue;
    }
    if (role === 'balc') continue;
    // Keep projecting equipment above head height or inside the upper-storey bay.
    if (w >= 1.1 && (!frost || kind === 'std') && !hood && shutter === 'none' && r() < 0.62) {
      canopy(F, w, h, tint);
    } else if (w >= 1.1 && !frost && (timber || r() < 0.21)) {
      reedShade(F, w, h, Math.min(h * 0.69, 0.31 + r() * 0.55));
    }
    if (fl > 0 && w >= 1.1 && r() < (role === 'side' ? 0.21 : 0.52)) {
      windowBox(F, w, timber ? copper : '#a7583f', r);
    } else if (kind === 'std' || kind === 'mid') {
      underside(F, -0.034, w + 0.105, 0.125);
    }
  }

  function balustradePanel(F, slats, accent, w, h, x) {
    if (!slats) {
      panel(F, 3, accent, w, h, x, h / 2 + 0.12, 0.012);
      return;
    }
    // Proud battens on a dark backing instead of flat painted stripes.
    F.box(M.plain, '#514844', w, h, 0.012, x, h / 2 + 0.12, 0.005, { skip: 'rltbd' });
    const count = Math.max(4, Math.round(w / 0.104));
    const pitch = w / count;
    for (let k = 0; k < count; k++) {
      const colour = k % 5 === 1 ? '#ad886a' : k % 3 === 0 ? '#b29071' : accent;
      F.box(M.plain, colour, pitch - 0.017, h + 0.004, 0.046, x + (k + 0.5) * pitch - w / 2, h / 2 + 0.12, 0.032, { skip: 'btd' });
    }
  }

  for (const { FF, u, y, w, d, h, futon, dish, wood, apartment, bay } of balconies) {
    const F = anchor(FF, u, y, d);
    const left = -w / 2 + (apartment && dish ? 0.55 : 0.084);
    const right = w / 2 - (!apartment && dish ? 0.56 : 0.084);
    const r = ctx.rng('veranda-' + F.origin.toArray().map(v => v.toFixed(2)).join('/'));
    const slats = wood || (apartment ? bay % 3 === 0 : r() < 0.46);
    const accent = slats ? '#bea488' : r.pick(['#9ab4b2', '#91a9ba', '#c6b69e', '#afbdaf']);
    const bays = apartment ? 3 : 2;
    const pitch = (right - left) / bays;
    if (!futon) {
      for (let j = 0; j < bays; ++j) {
        const x = left + pitch * (j + 0.5);
        balustradePanel(F, slats, accent, pitch - 0.024, h - 0.176, x);
        F.box(M.plain, metal, 0.029, h - 0.124, 0.046, x - pitch / 2, h / 2 + 0.031, 0.021, { skip: 'btd' });
      }
      F.box(M.plain, metal, right - left, 0.06, 0.074, (right + left) / 2, h - 0.042, 0.032, { skip: 'b' });
      F.box(M.plain, metal, right - left, 0.062, 0.071, (right + left) / 2, 0.09, 0.032, { skip: 'b' });
      if (!apartment) {
        for (const s of [-1, 1]) {
          const side = F.sub(s * w / 2, 0, -d / 2, s * Math.PI / 2);
          balustradePanel(side, slats, accent, d - 0.12, h - 0.176, 0);
          for (const y of [h - 0.042, 0.09]) side.box(M.plain, metal, d, 0.06, 0.06, 0, y, 0.025, { skip: 'b' });
          side.box(M.plain, metal, 0.062, h - 0.18, 0.065, -s * (d / 2 - 0.03), h / 2 + 0.026, 0.023, { skip: 'btd' });
        }
      }
    }
    underside(F, -0.17, w - 0.1, 0.45, -d + 0.008);
    if (apartment) {
      // Small service runs terminate at the actual partition, clear of the
      // window below. Each bracket carries the front edge of the floor slab.
      F.box(M.plain, '#848993', w - 0.035, 0.047, 0.092, 0, -0.098, -0.009, { skip: 'b' });
      const joint = w / 2 - 0.176;
      F.box(M.plain, metal, 0.08, 0.074, d - 0.046, joint, -0.173, -d / 2, { skip: 'bt', contact: [2, 0.42, 0.92] });
      F.beam(M.plain, '#707b80', [joint, -0.61, -d + 0.003], [joint, -0.198, -0.24], 0.059, 0.076, { skip: 'fb', contact: [2, 0.36, 0.84] });
      if (bay % 2 === 1) {
        const service = F.sub(joint - 0.26, -1.244, -d);
        P.elecMeter(service, 0, 0);
        service.box(M.plain, '#9caaa9', 0.051, 0.91, 0.048, 0, 0.619, 0.021, { skip: 'btd' });
        service.box(M.plain, metal, 0.076, 0.053, 0.059, 0, 0.831, 0.026, { skip: 'b' });
      }
      if (!futon && bay % 2 === 1) P.futon(F, 0.25, h + 0.078, 0.026, r);
      if (!futon && bay % 2 === 0) windowBox(F.sub(0.29, h + 0.08, 0.05), 1.24, '#a76042', r);
      // The apartment has a continuous fascia. Split it into individual bays,
      // with downspouts at the partitions outside the glass doors.
      const x = w / 2 - 0.081;
      const ground = gy(F, x, -d + 0.09);
      F.boxB(M.plain, '#849aa2', 0.078, -ground - 0.125, 0.086, x, ground - 0.01, -d + 0.081, { skip: 'bdt' });
      F.box(M.plain, metal, 0.114, 0.122, 0.131, x, -0.175, -d + 0.084);
      for (const offset of [-0.55, -2.25]) F.box(M.plain, metal, 0.118, 0.05, 0.138, x, offset, -d + 0.068);
    }
  }
  // A high wall-mounted condenser needs a clear column for the service run.
  // Keep the bottom and braces above the walk volume, even on a sloped lot.
  for (const { face, floor } of walls) {
    const F = anchor(face.F, 0, floor);
    for (let x = face.len / 2 - 0.86; x > -face.len / 2 + 0.86; x -= 0.25) {
      if (face.res.some(([level, a, b]) => level < 2 && b >= x - 0.48 && a <= x + 0.48)) continue;
      const base = F.sub(x, 0.16, 0);
      P.acUnit(base, 0, 0, 0.21, 1.87);
      for (const s of [-1, 1]) {
        const u = s * 0.28;
        base.box(M.plain, metal, 0.069, 0.061, 0.39, u, -0.028, 0.19);
        base.beam(M.plain, metal, [u, -0.304, 0.01], [u, -0.046, 0.296], 0.042, 0.046, { skip: 'fb' });
      }
      underside(base, 0, 0.82, 0.34);
      stats.condensers++;
      break;
    }
  }
  delete ctx.services.homeFittings;
  delete ctx.services.homeAtlas;
  return stats;
}

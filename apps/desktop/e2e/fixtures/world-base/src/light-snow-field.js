// 雪落在哪里、积多深：从顶视高度图算出来。不引用 three，检查脚本可以直接在 node 里跑。

export const STEP = 0.2; // metres between neighbouring cells: more than that is an edge
export const ROUND = 0.42; // metres from an edge to full depth

/** Heights at the corners of the cells, how deep the snow gets there (0 to 1), and which cells carry any. */
export function snowField({ height, blocked, texels, cell, x0, z0 }, area, keep) {
  const from = (v, o) => Math.round((v - o) / cell);
  const c0 = from(area.x0, x0), r0 = from(area.z0, z0), w = from(area.x1, x0) - c0, d = from(area.z1, z0) - r0;
  const h = new Float32Array(w * d), open = new Uint8Array(w * d);
  for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
    const i = (r + r0) * texels + c + c0;
    h[r * w + c] = height[i];
    open[r * w + c] = blocked[i] || !keep(x0 + (c + c0 + 0.5) * cell, z0 + (r + r0 + 0.5) * cell, height[i]) ? 0 : 1;
  }
  // Twigs, wires, poles and sign posts: thin things high up let the snow fall past them, so take the ground under them.
  const thin = 3, pass = (from, pick) => {
    const across = new Float32Array(w * d), out = new Float32Array(w * d);
    for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
      let v = from[r * w + c];
      for (let k = Math.max(0, c - thin); k <= Math.min(w - 1, c + thin); k++) v = pick(v, from[r * w + k]);
      across[r * w + c] = v;
    }
    for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
      let v = across[r * w + c];
      for (let k = Math.max(0, r - thin); k <= Math.min(d - 1, r + thin); k++) v = pick(v, across[k * w + c]);
      out[r * w + c] = v;
    }
    return out;
  };
  const under = pass(pass(h, Math.min), Math.max);
  for (let i = 0; i < h.length; i++) if (h[i] - under[i] > 1.1) h[i] = under[i];
  // Distance to the nearest edge, in cells: two sweeps are close enough for a rounded rim.
  const far = Math.ceil(ROUND / cell) + 2, reach = new Float32Array(w * d).fill(far);
  const joined = (a, b) => open[a] && open[b] && Math.abs(h[a] - h[b]) < STEP;
  for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    if (!open[i]) reach[i] = 0;
    // Only an edge that drops away, or that rises into a wall: both end the snow.
    else if (c && !joined(i, i - 1) || c < w - 1 && !joined(i, i + 1) || r && !joined(i, i - w) || r < d - 1 && !joined(i, i + w)) reach[i] = 0.5;
  }
  const relax = (i, j, step) => { if (reach[j] + step < reach[i]) reach[i] = reach[j] + step; };
  for (let r = 0; r < d; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    if (c) relax(i, i - 1, 1);
    if (r) { relax(i, i - w, 1); if (c) relax(i, i - w - 1, 1.41); if (c < w - 1) relax(i, i - w + 1, 1.41); }
  }
  for (let r = d - 1; r >= 0; r--) for (let c = w - 1; c >= 0; c--) {
    const i = r * w + c;
    if (c < w - 1) relax(i, i + 1, 1);
    if (r < d - 1) { relax(i, i + w, 1); if (c < w - 1) relax(i, i + w + 1, 1.41); if (c) relax(i, i + w - 1, 1.41); }
  }
  // A pole or a wire is all edge: leave it bare, together with anything narrower than three cells.
  const bulk = new Uint8Array(w * d);
  for (let r = 1; r < d - 1; r++) for (let c = 1; c < w - 1; c++) {
    if (reach[r * w + c] < 1.4) continue;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (Math.abs(h[(r + y) * w + c + x] - h[r * w + c]) < STEP * 1.5) bulk[(r + y) * w + c + x] = 1;
  }
  return { w, d, h, reach, cells: bulk, x0: x0 + c0 * cell, z0: z0 + r0 * cell, cell };
}

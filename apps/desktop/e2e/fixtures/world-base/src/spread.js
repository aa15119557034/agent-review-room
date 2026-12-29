import * as THREE from 'three';

// 把一次很重的重画拆到几帧里做（只在 ?lab=1 时用，`?spread=off` 关掉）。
// 太阳阴影图一次要画九百多次、三百多万三角形，画到的那一帧必然变慢。
// 这里把投影的东西按三角形数分成几份，每帧画一份到备用的一张上，画齐了再换上去，中途画面一直用旧的那张。

export const spreadWanted = () => new URLSearchParams(location.search).get('spread') !== 'off';

const triangles = (o) => {
  const g = o.geometry, count = g.index ? g.index.count : g.attributes.position?.count ?? 0;
  return Math.min(count, g.drawRange.count) / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? Math.min(g.instanceCount, 1e5) : 1);
};

/** Share objects out so that the parts cost about the same. A draw call counts like 2500 triangles. */
export function shareOut(objects, parts) {
  const bins = Array.from({ length: parts }, () => ({ cost: 0, list: [] }));
  const priced = objects.map((o) => [o, triangles(o) + 2500]).sort((a, b) => b[1] - a[1]);
  for (const [o, cost] of priced) {
    const bin = bins.reduce((a, b) => (b.cost < a.cost ? b : a));
    bin.cost += cost; bin.list.push(o);
  }
  return bins.map((b) => b.list);
}

export function spreadShadow({ renderer, scene, light, parts = 5 }) {
  const { shadowMap } = renderer, draw = shadowMap.render.bind(shadowMap);
  let spare = null, job = null, ask = false;
  shadowMap.render = (lights, world, camera) => {
    if (!lights.includes(light)) return draw(lights, world, camera); // clouds and other full-screen passes
    if (shadowMap.enabled && (shadowMap.autoUpdate || shadowMap.needsUpdate) && !ask) job = null; // a full redraw (new hour) makes the parts stale
    if (!ask || !light.shadow.map) { ask = false; return draw(lights, world, camera); }
    ask = false;
    const front = light.shadow.map, clear = renderer.clear, off = [];
    job.forEach((list, i) => { if (i !== job.at) for (const o of list) if (o.castShadow) { o.castShadow = false; off.push(o); } });
    light.shadow.map = spare; // null the first time: three makes one
    if (job.at > 0) renderer.clear = () => {};
    try { draw(lights, world, camera); } finally {
      renderer.clear = clear;
      for (const o of off) o.castShadow = true;
      spare = light.shadow.map;
      light.shadow.map = front;
    }
    if (++job.at === job.length) { light.shadow.map = spare; spare = front; job = null; }
  };
  return {
    get busy() { return !!job; },
    cancel() { job = null; ask = false; },
    /** The map gets another size: the spare one is of no use any more. */
    drop() { job = null; ask = false; spare?.dispose(); spare = null; },
    start() {
      if (job) return;
      const casters = [];
      scene.traverseVisible((o) => { if (o.castShadow && o.geometry) casters.push(o); });
      job = Object.assign(shareOut(casters, parts), { at: 0 });
    },
    /** Draw the next part with the coming frame. */
    step() { if (job) { ask = true; shadowMap.needsUpdate = true; } },
  };
}

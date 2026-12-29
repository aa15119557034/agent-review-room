// 桜 — every cherry tree in the town: the big plaza tree, the W3 garden tree arching over the main
// street, the shrine's weeping cherry, station/platform trees, the rows along the railway corridor,
// the levee (桜堤) rows, roadside pit trees and garden trees.  Seeded + procedural (see sakura/tree.js).
//
// Publishes ctx.services.sakura = { trees: [{ x, z, y, r, h, id, kind, trunk:{x,z,r}, ground, bottom }] }
//   x,z = canopy centre, y = canopy centre height, r = canopy radius, h = tree height above ground.
import * as THREE from 'three';
import { createSakuraTextures } from './sakura/textures.js';
import { createSakuraMaterials } from './sakura/materials.js';
import { makeTree } from './sakura/tree.js';
import { makePlacements } from './sakura/placements.js';
import { createBaseBuilder } from './sakura/bases.js';
import { createNoise } from './sakura/util.js';

// The houses module chooses the surrounding soil/stone ring at runtime. It does not change the tree.
export function matureTreeShape({ base, ...shape }) { return JSON.stringify(shape); }

export async function build(ctx, matureTrees, kit = null) {
  const L = ctx.L;
  const smoothCrown = matureTrees !== undefined;
  const T = createSakuraTextures(ctx);
  const M = createSakuraMaterials(ctx, T, smoothCrown);
  const noise = createNoise(ctx.rng('sakura-noise'));
  const env = { rng: ctx.rng, noise, heightAt: L.heightAt, smoothCrown };
  const { trees: specs } = makePlacements(ctx);

  const root = new THREE.Group(); root.name = 'sakura';
  const bases = createBaseBuilder(ctx, M);
  const published = [];
  const stats = { trees: 0, bark: 0, blob: 0, cards: 0 };
  const blobCells = new Map();
  const batchCrown = (geo) => {
    if (!geo) return;
    const c = geo.boundingSphere.center;
    const key = Math.floor(c.x / 48) + ',' + Math.floor(c.z / 48);
    (blobCells.get(key) || blobCells.set(key, []).get(key)).push(geo);
  };

  for (const spec of specs) {
    const painted = spec.kind === 'old' && matureTrees?.get(spec.seed);
    let t;
    let counts;
    if (kit) {
      // Island lab: modelled trees on the same spots, with the colliders and the ground rings of the procedural ones.
      try { t = makeTree(spec, env); } catch (e) { console.warn('[sakura] tree failed', spec.id, e); continue; }
      const g = new THREE.Group(); g.name = 'sakura-' + spec.id;
      g.add(kit.tree(spec));
      root.add(g);
      counts = { bark: t.bark.tris, blob: 0, cards: 0 };
    } else if (painted && painted.shape === matureTreeShape(spec) && painted.groundY === L.heightAt(spec.x, spec.z)) {
      t = painted;
      painted.group.name = 'sakura-' + spec.id;
      // The archived bark, colliders and layout stay in use. The mature crowns
      // use the same rounded recipe as the railway, street and garden trees.
      const { blob } = makeTree(spec, env);
      counts = { bark: painted.counts.bark, blob: blob.tris, cards: 0 };
      for (const mesh of [...painted.group.children]) {
        if (mesh.userData.role !== 'bark') painted.group.remove(mesh);
      }
      batchCrown(blob.build(true));
      root.add(painted.group);
    } else {
      try { t = makeTree(spec, env); } catch (e) { console.warn('[sakura] tree failed', spec.id, e); continue; }
      counts = { bark: t.bark.tris, blob: t.blob.tris, cards: t.cards.tris };
      const g = new THREE.Group(); g.name = 'sakura-' + spec.id;
      const barkGeo = t.bark.build(false);
      if (barkGeo) { const m = new THREE.Mesh(barkGeo, spec.bark === 'young' ? M.barkYoung : M.barkOld); m.castShadow = true; m.receiveShadow = true; g.add(m); }
      // blossom masses stay on the outline layer (they hide background edges and give the crown its
      // contour); their `normal` is the smooth canopy envelope so only real silhouettes / gaps / deep folds
      // get lines, while the full shading normal rides in uv + colour.b (see canopy.js / materials.js).
      // They are merged per 48 m cell here (not by the core batcher) to keep the dappled shadow material.
      // Cards: no-outline layer (alpha cut-outs).
      batchCrown(t.blob.build(true));
      const cardGeo = t.cards.build(true);
      if (cardGeo) { const m = new THREE.Mesh(cardGeo, M.cards); m.castShadow = true; m.receiveShadow = false; ctx.noOutline(m); g.add(m); }
      root.add(g);
    }
    const level = (stats.lod ??= {})['L' + (spec.lod ?? 0)] ??= { n: 0, bark: 0, blob: 0, cards: 0 };
    level.n++; stats.trees++;
    for (const role of ['bark', 'blob', 'cards']) { level[role] += counts[role]; stats[role] += counts[role]; }
    if (spec.id === 'plaza' || spec.id === 'w3') stats[spec.id] = counts;
    for (const c of t.colliders) ctx.physics.addCylinder(c.x, c.z, c.r, c.y0, c.y1);
    bases.build({ spec, ...t });
    const I = t.info;
    published.push({
      id: spec.id, kind: spec.kind, x: +I.x.toFixed(2), z: +I.z.toFixed(2), y: +I.y.toFixed(2), r: +I.r.toFixed(2), h: +I.h.toFixed(2),
      bottom: +I.bottom.toFixed(2), ground: +t.groundY.toFixed(3), trunk: { x: spec.x, z: spec.z, r: spec.trunkR },
    });
  }
  for (const [key, list] of blobCells) {
    const geo = list.length > 1 ? ctx.geo.mergeGeometries(list, false) : list[0];
    if (!geo) continue;
    if (list.length > 1) for (const gg of list) gg.dispose();
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    const m = new THREE.Mesh(geo, M.blob);
    m.name = 'sakura-mass-' + key; m.castShadow = true; m.receiveShadow = false;
    m.customDepthMaterial = M.blobDepth;
    ctx.noBatch(m);
    root.add(m);
  }
  kit?.finish(root);
  const B = bases.finish();
  for (const m of B.meshes) root.add(m);
  root.add(B.group);
  ctx.addStatic(root);

  ctx.services.sakura = { trees: published };
  ctx.sakuraStats = { ...stats, bases: B.tris };
  if (globalThis.process?.env?.SAKURA_DEBUG) {
    console.log('[sakura stats]', JSON.stringify(ctx.sakuraStats), 'trees', specs.length);
    if (globalThis.process.env.SAKURA_DEBUG === 'trees') for (const t of published) console.log('[sakura tree]', t.id, t.kind, 'trunk', t.trunk.x.toFixed(1), t.trunk.z.toFixed(1), 'r', t.r, 'h', t.h);
  }
}

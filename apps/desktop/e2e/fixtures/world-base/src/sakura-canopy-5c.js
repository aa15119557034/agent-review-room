import * as THREE from 'three';
import { GeoBuilder } from '../upstream/sakuragaoka/src/world/sakura/util.js';

// Preserve the painted blossom atlas, petal sprays and twigs across all three
// bands. The low sky light reaches the sides of the hanging lobes too.
function shadeCrown(material) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|sakura-relief';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    const start = shader.fragmentShader.indexOf('float relief = dot( sprays');
    const end = shader.fragmentShader.indexOf('float leaf = step( 3.5', start);
    if (start < 0 || end < 0) throw new Error('Cherry shading inputs changed');
    shader.fragmentShader = shader.fragmentShader.slice(0, start) + `
          float relief = dot(sprays, vec3(-.10, .19, .26));
          float value = dot(normal, towardLight) + relief + (tone - .5) * .46;
          float edge = clamp(fwidth(value) * .55, .018, .065);
          float side = smoothstep(-.52 - edge, -.52 + edge, value);
          float top = smoothstep(.12 - edge, .12 + edge, value);
          ` + shader.fragmentShader.slice(end);
  };
}

// Grow overlapping lobes in the original mesh's coordinates. Their shared
// material reads the lighting normal from uv and color.b, the outline from normal.
function addLobes(mesh, ctx, unit) {
  const g = mesh.geometry;
  const { position, normal, color } = g.attributes;
  const rng = ctx.rng('sakura-lobes-' + mesh.name);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const batch = new GeoBuilder(), anchors = [];
  const stride = Math.max(1, Math.floor(position.count / 1800));
  for (let i = 0; i < position.count && anchors.length < 52; i += stride) {
    if (color.getY(i) >= 3.5) continue;
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i).normalize();
    if (Math.abs(n.y) > .98 || n.y > .42 || p.y < 3.35 || anchors.some(a => a.distanceToSquared(p) < 1.55)) continue;
    anchors.push(p.clone());
    tangent.crossVectors(up, n).normalize();
    const radius = .59 + .44 * rng();
    // The primary contains the surface anchor. Both smaller lobes overlap
    // its interior, including on steeply hanging sections.
    for (const side of [0, -1, 1]) {
      const r = radius * (side ? .41 + .28 * rng() : 1);
      const center = p.clone().addScaledVector(n, radius * (side ? .45 : .08))
        .addScaledVector(tangent, side * radius * .66);
      center.y -= side ? radius * rng() * .28 : 0;
      const base = batch.count;
      for (let j = 0; j < unit.count; j++) {
        const x = unit.getX(j), y = unit.getY(j), z = unit.getZ(j);
        const ripple = r * (1 + .16 * Math.sin(5 * x + 2 * y + side) * Math.cos(6 * z - y));
        batch.v(center.x + x * ripple, center.y + y * ripple * .69, center.z + z * ripple,
          x, y, z, x, z, .55 + .23 * y + .13 * side, color.getY(i), y);
        if (j % 3 === 2) batch.t(base + j - 2, base + j - 1, base + j);
      }
    }
  }
  if (batch.count) {
    const lobes = batch.build();
    mesh.geometry = ctx.geo.mergeGeometries([g, lobes], false);
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
    g.dispose();
    lobes.dispose();
  }
  return anchors.length;
}

export function upgradeSakuraCanopy(station) {
  const unit = new THREE.IcosahedronGeometry(1, 1);
  const materials = new Set();
  let anchors = 0;
  station.root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.name.startsWith('sakura-mass-')) return;
    materials.add(mesh.material);
    anchors += addLobes(mesh, station.ctx, unit.attributes.position);
  });
  unit.dispose();
  for (const material of materials) shadeCrown(material);
  return { anchors, materials: materials.size };
}

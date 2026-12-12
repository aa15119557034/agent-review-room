import * as THREE from 'three';
import { fbm, hash32, rngFrom, makeBatch, makeMaterial, TAU } from './scatter-common.js';

const vec = (...args) => new THREE.Vector3(...args);
const ring = a => vec(Math.cos(a), 0, Math.sin(a));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Build in linear colour. Separate facets keep fracture planes crisp, with
// blocked light baked at the base, between pinnules and below the moss lip.
function surface() {
  const positions = [], colours = [];
  return {
    triangle(a, b, c) {
      for (const [p, colour] of [a, b, c]) {
        positions.push(...p);
        colours.push(...colour);
      }
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      g.computeVertexNormals();
      return g;
    },
  };
}

function outcrop(rubble) {
  const stone = surface(), rng = rngFrom(rubble ? 298 : 451);
  const slate = [.143, .181, .218], moss = [.34, .47, .112];
  const sides = rubble ? 5 : 8;
  const outline = Array.from({ length: sides }, (_, i) => {
    const a = (i + rng() * .4) * TAU / sides;
    const p = ring(a).multiplyScalar(.81 + .19 * rng());
    return { p, lip: rng() ** 2 * .28, cut: rng() };
  });
  let lower;
  // A downcut on one side and a tilted plane on top suggest a fractured
  // slab. Moss follows its raised shelves instead of a level green band.
  for (const tier of (rubble ? [0, 1, 4] : [0, 1, 2, 3, 4])) {
    const row = outline.map(({ p, lip, cut }) => {
      const radius = [.81, 1, .92, .89, .68][tier];
      const h = [-.42, .23 + .16 * cut, .72 - lip, .78 - lip, .93][tier] + .13 * p.x;
      const q = p.clone().multiplyScalar(radius).setY(h);
      q.z += h * .16;
      const colour = mix(slate, moss, !rubble && tier >= 3 ? .56 + .38 * cut : .06 * cut);
      const exposure = [.19, .52, .83, .92, 1.07][tier] * (.88 + .22 * cut);
      return [q, colour.map(c => c * exposure)];
    });
    if (lower) for (let i = 0; i < sides; ++i) {
      const j = (i + 1) % sides;
      stone.triangle(lower[i], row[i], lower[j]);
      stone.triangle(lower[j], row[i], row[j]);
    }
    lower = row;
  }
  for (let i = 0; i < sides; ++i)
    stone.triangle([vec(-.11, 1, .16), rubble ? slate : moss], lower[(i + 1) % sides], lower[i]);
  return stone.geometry();
}

function bracken() {
  const fern = surface(), rng = rngFrom(961);
  const deep = [.025, .094, .053], sun = [.39, .74, .112];
  for (let i = 0; i < 7; ++i) {
    const angle = i * 2.4, radial = ring(angle), side = ring(angle + Math.PI / 2);
    const reach = .98 - i * .072, height = .51 + i * .084, arch = .68 + rng() * .45;
    const point = (t, offset) => {
      const p = radial.clone().multiplyScalar(reach * t).addScaledVector(side, offset);
      p.y = -.07 + height * (t + arch * t * (1 - t)) - .36 * reach * t ** 3 - Math.abs(offset) * .36;
      return [p, mix(deep, sun, t * t * (.65 + .35 * i / 6))];
    };
    // Paired lanceolate leaflets rise off a continuous, arched blade.
    for (let j = 0; j < 5; j++) {
      const t = j * .2, w = [.03, .141, .14, .105, .061][j];
      const a = point(t, 0), b = point(t + .2, 0);
      fern.triangle(a, point(t + .19, w), b);
      fern.triangle(a, b, point(t + .17, -w));
    }
  }
  return fern.geometry();
}

// Contact shade is translucent only at the foot of the cluster. The outer
// ring fades out before any edge can cut across the grass on a slope.
function contactPatch() {
  const positions = [0, 0, 0], colours = [.018, .037, .046, .74], indices = [];
  for (let i = 0; i < 10; i++) {
    positions.push(...ring(i * TAU / 10));
    colours.push(.018, .037, .046, 0);
    indices.push(0, 1 + (i + 1) % 10, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 4));
  g.setIndex(indices);
  return g;
}

const blockers = ['walk', 'bld', 'corr', 'prop', 'town', 'solid'];
const cell = (x, z) => Math.floor(x / 24) * 1024 + Math.floor(z / 24);

function settle(ctx, x, z, yaw, width, height, depth) {
  const dx = (ctx.groundY(x + width, z) - ctx.groundY(x - width, z)) / (2 * width);
  const dz = (ctx.groundY(x, z + width) - ctx.groundY(x, z - width)) / (2 * width);
  const axis = ring(yaw);
  axis.y = axis.x * dx + axis.z * dz;
  const normal = vec(-dx, 1, -dz).normalize();
  const across = axis.clone().cross(normal);
  return new THREE.Matrix4().makeBasis(axis.normalize(), normal, across.normalize())
    .scale(vec(width, height, depth)).setPosition(x, ctx.groundY(x, z), z);
}

function pockets(ctx, trees, bushes, params, seed) {
  const grid = new Map(), patches = [];
  const put = item => {
    const key = cell(item.x, item.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(item);
  };
  for (const tree of trees) put({ x: tree.x, z: tree.z, r: .37 * tree.sx, wooded: !tree.street });
  for (const shrub of bushes) put(shrub);
  for (const t of trees) {
    if (t.street || t.kind === 'cherry' || t.y > params.treeline[0] || ctx.inStation(t.x, t.z)) continue;
    const forest = fbm(t.x, t.z, params.forestScale, seed);
    if (forest < params.forestLo) continue;
    const rng = rngFrom(hash32(seed, t.x * 61, t.z * 61));
    if (rng() > .23 + .28 * fbm(t.x, t.z, 39, seed + 8)) continue;
    const near = [];
    let neighbours = 0;
    for (let dx = -24; dx <= 24; dx += 24) for (let dz = -24; dz <= 24; dz += 24) {
      const local = grid.get(cell(t.x + dx, t.z + dz));
      if (!local) continue;
      for (const v of local) {
        if (v.wooded && (t.x - v.x) ** 2 + (t.z - v.z) ** 2 < 22 ** 2) ++neighbours;
        near.push(v);
      }
    }
    if (neighbours < 3) continue; // Includes the host tree itself.
    const yaw = rng() * TAU, scale = .64 + .57 * rng();
    const d = .37 * t.sx + 1.48 * scale;
    const x = t.x + Math.cos(yaw) * d, z = t.z + Math.sin(yaw) * d;
    const room = 3.5 * scale;
    if (ctx.isWater(x, z, room + 1) || ctx.groundY(x, z) < room * .5 + 1 ||
        ctx.cover(x, z) < .52 || ctx.slope(x, z) > .38 || ctx.island.town.nameAt(x, z) ||
        ctx.obstacle(x, z, room, blockers, { walk: 2, corr: 1, bld: 1 }) ||
        ctx.roadDist(x, z, 30)?.over < room + 1.5) continue;
    if (near.some(v => (v.x - x) ** 2 + (v.z - z) ** 2 < (v.r + 1.17 * scale) ** 2)) continue;
    const patch = { x, z, r: room, rock: [], chip: [], fern: [], contact: [] };
    const heading = yaw + Math.PI / 2 + (rng() - .5) * .7;
    const mossy = rng() < .76;
    function scatter(kind, u, v, width, height, depth) {
      const px = x + scale * (u * Math.cos(heading) - v * Math.sin(heading));
      const pz = z + scale * (u * Math.sin(heading) + v * Math.cos(heading));
      if (width < 1 && near.some(q => (q.x - px) ** 2 + (q.z - pz) ** 2 < (q.r + .6 * width * scale) ** 2)) return;
      const yaw = heading + (rng() - .5) * (kind === 'rock' ? 1.1 : TAU);
      const matrix = settle(ctx, px, pz, yaw, width * scale, height * scale, depth * scale);
      patch[kind].push({ matrix, tint: .82 + rng() * .36, tr: .87 + rng() * .24 });
      if (kind === 'chip') return;
      const foot = kind === 'fern' ? .86 : 1.46;
      const shadow = matrix.clone().scale(vec(foot, 1, foot));
      shadow.elements[13] += .028;
      patch.contact.push({ matrix: shadow });
    }
    if (mossy) {
      scatter('rock', 0, 0, 1, .48 + .46 * rng(), .62 + .25 * rng());
      scatter('rock', .88, -.16, .59, .27 + .28 * rng(), .46);
      for (let i = 0; i < 6; ++i) {
        const u = (rng() - .53) * 3.6, size = .13 + .22 * rng();
        scatter('chip', u, (i % 2 ? -1 : 1) * (.53 + .57 * rng()), size, size * .7, size * .81);
      }
    }
    const count = mossy ? 4 : 6;
    for (let i = 0; i < count; ++i) {
      const u = (i / (count - 1) - .55) * 3.6 + .42 * (rng() - .5);
      const v = mossy ? .73 + .43 * rng() : -.37 + .82 * rng();
      const size = .48 + .47 * rng();
      scatter('fern', u, v, size, .5 + .49 * rng(), size);
    }
    if (patch.fern.length < 2) continue;
    patches.push(patch);
    put(patch);
  }
  return patches;
}

// Four instanced draws for the island. Keep coherent patches together when
// compacting the nearby records, with no per-frame mesh creation or sorting.
export function createGroveFloor({ ctx, trees, bushes, params, seed, root, gradientMap, aerial }) {
  const patches = pockets(ctx, trees, bushes, params, seed);
  const material = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-floor' });
  const fronds = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-fern' });
  fronds.side = THREE.DoubleSide;
  const shade = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const batches = [];
  let triangles = 0;
  for (const [key, geometry, mat] of [
    ['rock', outcrop(false), material], ['chip', outcrop(true), material],
    ['fern', bracken(), fronds], ['contact', contactPatch(), shade],
  ]) {
    const items = patches.flatMap(p => p[key]);
    if (!items.length) continue;
    const mesh = makeBatch({ name: 'vegetation-grove-' + key, model: { geometry }, material: mat, items });
    triangles += items.length * (geometry.index ?? geometry.attributes.position).count / 3;
    const colours = mesh.instanceColor.array.slice(), matrices = mesh.instanceMatrix.array.slice();
    mesh.count = 0;
    for (const p of patches) p[key] = p[key].length;
    batches.push({ mesh, key, colours, matrices });
    root.add(mesh);
  }
  const previous = vec(Infinity, 0, Infinity);
  function update(eye) {
    if (previous.distanceToSquared(eye) < 9) return;
    let changed = false;
    previous.copy(eye);
    for (const p of patches) {
      const reach = p.near ? 90 : 81;
      const visible = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 < reach * reach;
      changed ||= p.near !== visible;
      p.near = visible;
    }
    if (!changed) return;
    for (const { mesh, key, colours, matrices } of batches) {
      let read = 0, write = 0;
      for (const p of patches) {
        const n = p[key];
        if (n && p.near) {
          mesh.instanceMatrix.array.set(matrices.subarray(read * 16, (read + n) * 16), write * 16);
          mesh.instanceColor.array.set(colours.subarray(read * 3, (read + n) * 3), write * 3);
          write += n;
        }
        read += n;
      }
      mesh.count = write;
      if (write) for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, write * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }
  return { update, patches: patches.length, triangles, drawCalls: batches.length };
}

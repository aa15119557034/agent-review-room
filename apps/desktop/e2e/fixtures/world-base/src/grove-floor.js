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
  const slate = [.151, .181, .188], moss = [.098, .165, .074];
  const sides = rubble ? 5 : 8;
  const outline = Array.from({ length: sides }, (_, i) => {
    const a = (i + rng() * .4) * TAU / sides;
    const p = ring(a).multiplyScalar(.81 + .19 * rng());
    return { p, lip: rng() ** 2 * .37, cut: rng() };
  });
  let lower;
  // A downcut on one side and a tilted plane on top suggest a fractured
  // slab. Moss follows its raised shelves instead of a level green band.
  for (const tier of (rubble ? [0, 1, 4] : [0, 1, 2, 3, 4])) {
    const row = outline.map(({ p, lip, cut }) => {
      const radius = [.81, 1, .94, .84, .55][tier];
      const h = [-.53, .16 + .13 * cut, .72 - lip, .82 - lip, .93][tier] + .13 * p.x;
      const q = p.clone().multiplyScalar(radius).setY(h);
      q.z += h * .16;
      const colour = mix(slate, moss, rubble ? .08 * cut : [0, .03, .10, .33, .77][tier] * (.54 + .52 * cut));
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

// Split the same facets for the close mesh. Evaluate relief at the shared
// position, so chips and seams meet even across differently oriented faces.
function weatheredStone(rubble) {
  const source = outcrop(rubble), stone = surface();
  const { position, color } = source.attributes;
  const n = rubble ? 3 : 9, rng = rngFrom(651);
  const mossLight = [.177, .291, .065];
  // Break the moss line with little tufts attached to the displaced ledge.
  function tuft(origin, size) {
    const dark = [.078, .148, .063], tip = [.346, .475, .095];
    for (let i = 0; i < 5; i++) {
      const yaw = rng() * TAU, offset = ring(yaw).multiplyScalar(size * (.1 + .44 * rng()));
      const centre = origin.clone().addScaledVector(offset, .32).setY(origin.y - .2 * size);
      const edge = ring(yaw + Math.PI / 2).multiplyScalar(size * (.09 + .10 * rng()));
      const a = [centre.clone().sub(edge), dark], b = [centre.clone().add(edge), dark];
      const leaf = [centre.clone().addScaledVector(offset, 1.14).setY(origin.y + size * (.37 + .49 * rng())),
        mix(mossLight, tip, rng())];
      stone.triangle(a, b, leaf);
      stone.triangle(b, a, leaf);
    }
  }
  for (let i = 0; i < position.count; i += 3) {
    const points = [0, 1, 2].map(k => vec().fromBufferAttribute(position, i + k));
    const colours = [0, 1, 2].map(k => vec().fromBufferAttribute(color, i + k));
    const sample = (arr, a, b) => arr[0].clone().multiplyScalar(1 - a - b)
      .addScaledVector(arr[1], a).addScaledVector(arr[2], b);
    const rows = [];
    for (let j = 0; j <= n; ++j) {
      const row = [];
      for (let k = 0; k <= n - j; ++k) {
        const p = sample(points, j / n, k / n);
        const grit = Math.sin(32 * p.x + 19 * p.y) * Math.cos(29 * p.z - 37 * p.y);
        const stain = Math.cos(9 * p.x + 5 * p.z) * Math.sin(7 * p.z - 4 * p.y);
        const layer = p.y + .18 * p.x - .12 * p.z + .035 * Math.sin(13 * p.x + p.z);
        const split = Math.max(0, 1 - Math.abs(layer - .47) * 19);
        const moss = rubble ? 0 : THREE.MathUtils.smoothstep(p.y + grit * .104 + stain * .33, .64, .84);
        const tint = sample(colours, j / n, k / n).multiplyScalar(1 + grit * .18 + stain * .13 - split * .62);
        p.multiplyScalar(1 + .002 * grit + .013 * stain - .009 * split + .009 * moss);
        row.push([p, mix(tint.toArray(), [.08 + grit * .036, .149 + .069 * grit, .049], moss * .96)]);
        if (moss > .63 && j && k && j + k < n && rng() < .19) tuft(p, .048 + .087 * rng());
      }
      rows.push(row);
      if (!j) continue;
      const prev = rows[j - 1];
      for (let k = 0; k < row.length; k++) {
        stone.triangle(prev[k], row[k], prev[k + 1]);
        if (k + 1 < row.length) stone.triangle(prev[k + 1], row[k], row[k + 1]);
      }
    }
  }
  source.dispose();
  return stone.geometry();
}

function bracken(detail = false) {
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
      if (!detail) {
        fern.triangle(a, point(t + .19, w), b);
        fern.triangle(a, b, point(t + .17, -w));
        continue;
      }
      const edge = point(t + .1, .016);
      fern.triangle(a, edge, b);
      fern.triangle(a, b, point(t + .1, -.016));
      for (const sign of [-1, 1]) {
        for (let k = 0; k < 2; ++k) {
          const u = t + k * .089;
          const [stem, colour] = point(u, 0);
          const [tip] = point(u + .11, sign * w * (k ? .78 : 1));
          foldedLeaf(fern, stem, tip.sub(stem), .024 + .057 * w, colour);
        }
      }
    }
  }
  return fern.geometry();
}

// A shallow fold along each midrib catches light separately on both sides.
function leaf(mesh, start, offset, width, colour) {
  const across = vec(-offset.z, .07 * offset.x, offset.x).setLength(width);
  const mid = start.clone().addScaledVector(offset, .47);
  mid.y += width * .51;
  const a = [start, colour.map(x => x * .44)];
  const b = [mid.clone().add(across), colour.map(x => x * .82)];
  const c = [start.clone().add(offset), colour];
  const d = [mid.clone().sub(across), colour.map(x => x * .69)];
  mesh.triangle(a, b, c);
  mesh.triangle(c, d, a);
}

function twig(mesh, start, end, width, taper) {
  const axis = end.clone().sub(start).normalize();
  const side = axis.clone().cross(vec(0, 0, 1)).normalize();
  const across = axis.clone().cross(side);
  let a, b;
  for (let i = 0; i <= 3; ++i) {
    const angle = i * TAU / 3;
    const v = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
    const tint = mix([.062, .035, .03], [.21, .143, .072], .5 + v.y * .5);
    const p = [start.clone().addScaledVector(v, width), tint];
    const q = [end.clone().addScaledVector(v, taper), tint];
    if (a) {
      mesh.triangle(a, p, b);
      mesh.triangle(b, p, q);
    }
    a = p;
    b = q;
  }
}

function foldedLeaf(mesh, start, offset, width, colour) {
  const axis = vec(-offset.z, .1 * offset.x, offset.x).setLength(width);
  const shade = colour.map(c => c * .39);
  const light = mix(colour, [.24, .43, .117], .14);
  const row = (t, w) => {
    const centre = start.clone().addScaledVector(offset, t);
    centre.y += width * Math.sin(t * Math.PI) * .62;
    const base = mix(shade, light, Math.sqrt(t));
    const rib = [centre, base.map(c => c * 1.18)];
    const edge = sign => {
      const p = centre.clone().addScaledVector(axis, w * sign);
      p.y -= width * w * (.27 + .16 * sign * Math.cos(4 * t));
      return [p, base.map(c => c * (.84 + .11 * sign))];
    };
    return [edge(-1), rib, edge(1)];
  };
  const rows = [row(.21, .57), row(.46, .86), row(.73, .59), row(.87, .29)];
  for (const [a, b] of [[0, 1], [1, 2]]) {
    mesh.triangle([start, shade], rows[0][b], rows[0][a]);
    for (let i = 1; i < rows.length; ++i) {
      const p = rows[i - 1], q = rows[i];
      mesh.triangle(p[a], p[b], q[a]);
      mesh.triangle(q[a], p[b], q[b]);
    }
    mesh.triangle(rows.at(-1)[a], rows.at(-1)[b], [start.clone().add(offset), light]);
  }
}

function undergrowth(detail = false) {
  const shrub = surface(), rng = rngFrom(315);
  const foliage = detail ? foldedLeaf : leaf;
  const hidden = [.019, .074, .066], outer = [.135, .33, .113];
  // Dense inner leaves form a low cool core below the individual shoots.
  for (let j = 0; j < 3; ++j) {
    const centre = ring(2.4 * j).multiplyScalar(.33).setY(.34 + .135 * j);
    const base = [centre.clone().setY(-.04), hidden];
    const tip = [centre.clone().add(vec(.07, .21, -.08)), mix(hidden, outer, .61)];
    const rim = Array.from({ length: 7 }, (_, i) => {
      const angle = i * TAU / 7 + j;
      const point = ring(angle).multiplyScalar(.47 + .13 * Math.sin(i * 4.1 + j));
      if (detail) {
        point.multiplyScalar(.47);
        for (let k = 0; k < 3; k++) {
          const start = centre.clone().addScaledVector(point, .22).setY(centre.y + .086 - k * .104);
          const shoot = ring(angle + (k - 1) * .43).multiplyScalar(.31 + .024 * k);
          shoot.y = .091 - .118 * k + .054 * Math.cos(i * 2.71 + j);
          const tone = mix(hidden, outer, (.42 - .15 * k) * (.72 + .13 * j));
          foldedLeaf(shrub, start, shoot, .068, tone);
          const bud = start.clone().addScaledVector(shoot, .35);
          const spur = ring(angle + (k % 2 ? -.82 : .82)).multiplyScalar(.19).setY(.046 - .064 * k);
          foldedLeaf(shrub, bud, spur, .041, tone);
        }
      }
      return [point.setY(.085 * Math.sin(i * 3.6 + j)).add(centre), mix(hidden, outer, .09 + .09 * j)];
    });
    rim.forEach((p, i) => {
      const q = rim[(i + 1) % rim.length];
      shrub.triangle(base, p, q);
      shrub.triangle(tip, q, p);
    });
  }
  for (let i = 0; i < 7; ++i) {
    const heading = i * 2.4, out = ring(heading), side = ring(heading + Math.PI / 2);
    const reach = .65 + .23 * rng() - .049 * i;
    const foot = out.clone().multiplyScalar(.19).setY(-.11);
    const knee = out.clone().multiplyScalar(.62 * reach).setY(.32 + .12 * rng());
    const top = out.clone().multiplyScalar(reach).setY(.39 + i * .084 + .13 * rng());
    twig(shrub, foot, knee, .035, .022);
    twig(shrub, knee, top, .022, .009);
    for (let j = 0; j < 4; j++) {
      const t = j / 3;
      const bud = knee.clone().lerp(top, t);
      for (const sign of [-1, 1]) {
        const tip = out.clone().multiplyScalar(.16 + .12 * rng())
          .addScaledVector(side, sign * (.10 + .09 * rng())).setY(.14 * t - .1 * rng());
        foliage(shrub, bud, tip, .056 + .037 * rng(), mix(hidden, outer, (.21 + .095 * i) * (.22 + .78 * t)));
      }
    }
  }
  return shrub.geometry();
}

// A rising lateral limb divides into bowed sprays of hanging leaves.
// Each branch is attached inside one of the authored trunk joints.
function hangingBough() {
  const mesh = surface(), rng = rngFrom(703);
  const low = [.036, .14, .089], high = [.37, .64, .083];
  const path = [vec(0, 0, 0), vec(.58, .39, -.06), vec(.87, .47, .05), vec(1.37, .69, .13),
    vec(1.73, .61, .04), vec(2.23, .48, .17)];
  for (let j = 1; j < path.length; ++j) {
    twig(mesh, path[j-1], path[j], .119 - .019 * (j - 1), .119 - .019 * j);
  }
  for (let i = 0; i < 8; ++i) {
    const at = path[2 + (i >> 1)], sign = i % 2 ? -1 : 1;
    const out = vec(.22 + .56 * rng(), .09 + .24 * rng(), sign * (.37 + .41 * rng()));
    const knee = at.clone().add(out);
    twig(mesh, at, knee, .035, .014);
    const fall = .72 + .88 * rng();
    let tail = knee;
    for (let j = 0; j < 4; ++j) {
      const t = (j + 1) / 4;
      const end = knee.clone().addScaledVector(out, .47 * Math.sin(t * 2.25));
      end.y -= fall * t ** 1.44;
      twig(mesh, tail, end, .015 - j * .003, .012 - j * .003);
      for (let k = 0; k < 4; ++k) {
        const sprig = ring(k * 2.4 + i * 1.82 + t).multiplyScalar(.16 + .16 * rng());
        sprig.y = .08 - .32 * t - .16 * rng();
        leaf(mesh, tail.clone().lerp(end, k / 4), sprig, .062 + .051 * rng(),
          mix(low, high, (.55 + .44 * rng()) * (1.13 - .86 * t)));
      }
      tail = end;
    }
  }
  return mesh.geometry();
}

const joints = {
  broadleafA: [.38, 2.97, -.16],
  broadleafB: [-.56, 2.78, .21],
  broadleafC: [.17, 2.22, -.15],
  broadleafD: [-.25, 3.1, -.23],
};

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
    const damp = fbm(t.x, t.z, 39, seed + 8);
    if (rng() > .36 + .68 * damp) continue;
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
    const shade = Math.min(1, (neighbours - 2) / 6);
    const yaw = rng() * TAU, scale = .79 + .58 * rng() + .26 * shade;
    const d = .37 * t.sx + 1.76 * scale;
    const x = t.x + Math.cos(yaw) * d, z = t.z + Math.sin(yaw) * d;
    const room = 4.0 * scale;
    if (ctx.isWater(x, z, room + 1) || ctx.groundY(x, z) < room * .5 + 1 ||
        ctx.cover(x, z) < .52 || ctx.slope(x, z) > .38 || ctx.island.town.nameAt(x, z) ||
        ctx.obstacle(x, z, room, blockers, { walk: 2, corr: 1, bld: 1 }) ||
        ctx.roadDist(x, z, 30)?.over < room + 1.5) continue;
    if (near.some(v => (v.x - x) ** 2 + (v.z - z) ** 2 < (v.r + 1.17 * scale) ** 2)) continue;
    const patch = { x, z, r: room, rock: [], chip: [], fern: [], contact: [], shrub: [], limb: [] };
    const heading = yaw + Math.PI / 2 + (rng() - .5) * .7;
    const mossy = rng() < .35 + .48 * damp + .52 * ctx.slope(x, z);
    function scatter(kind, u, v, width, height, depth) {
      const px = x + scale * (u * Math.cos(heading) - v * Math.sin(heading));
      const pz = z + scale * (u * Math.sin(heading) + v * Math.cos(heading));
      if (near.some(q => (q.x - px) ** 2 + (q.z - pz) ** 2 < (q.r + .74 * width * scale) ** 2)) return;
      const yaw = heading + (rng() - .5) * (kind === 'rock' ? 1.1 : TAU);
      const matrix = settle(ctx, px, pz, yaw, width * scale, height * scale, depth * scale);
      patch[kind].push({ matrix, tint: .82 + rng() * .36, tr: .87 + rng() * .24 });
      if (kind === 'chip') return;
      const foot = kind === 'rock' ? 1.43 : .93;
      const shadow = matrix.clone().scale(vec(foot, 1, foot));
      shadow.elements[13] += .028;
      patch.contact.push({ matrix: shadow });
    }
    if (mossy) {
      const bank = .32 + .32 * rng() + .10 * shade;
      scatter('rock', 0, 0, 1.28, bank, .72 + .28 * rng());
      scatter('rock', 1.08, -.24, .72, bank * (.38 + .4 * rng()), .64);
      for (let i = 0; i < 6; ++i) {
        const u = (rng() - .53) * 3.6, size = .13 + .22 * rng();
        scatter('chip', u, (i % 2 ? -1 : 1) * (.53 + .57 * rng()), size, size * .7, size * .81);
      }
    }
    // Layer the broad leaves to the rear of the stone with smaller fronds
    // crossing the front edge. The streak follows the tangent of this tree.
    const clumps = 1 + Math.floor(2.7 * shade + 1.6 * rng());
    for (let j = 0; j < clumps; ++j) {
      const u = (j - .5 * (clumps - 1)) * .96 + .38 * (rng() - .5);
      const width = .78 + .66 * rng();
      scatter('shrub', u, mossy ? -.83 - .36 * rng() : -.28 + .87 * rng(),
        width, (.58 + .47 * shade + .53 * rng()) * (mossy ? .65 : .87), width * .73);
    }
    const count = mossy ? 6 : 8;
    for (let i = 0; i < count; ++i) {
      const u = (i / (count - 1) - .55) * 3.6 + .42 * (rng() - .5);
      const v = mossy ? .81 + .46 * rng() : .38 + .82 * rng();
      const size = .68 + .66 * rng();
      scatter('fern', u, v, size, .61 + .54 * rng(), size);
    }
    if (patch.fern.length < 2) continue;
    const joint = joints[t.kind];
    if (joint && t.sy * joint[1] > 3.48 && rng() < .28 + .58 * shade &&
        !ctx.obstacle(t.x, t.z, 5, blockers) && !(ctx.roadDist(t.x, t.z, 30)?.over < 6)) {
      const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      const anchor = vec(t.x + t.sx * (c * joint[0] + s * joint[2]),
        t.y + t.sy * joint[1], t.z + t.sx * (c * joint[2] - s * joint[0]));
      const matrix = new THREE.Matrix4().makeRotationY(-yaw + (rng() - .5) * .92)
        .scale(vec(.91 + .29 * t.sx, .89 + .37 * rng(), .92 + .49 * rng())).setPosition(anchor);
      patch.limb.push({ matrix, tint: .87 + .3 * rng() });
    }
    patches.push(patch);
    put(patch);
  }
  // The larger outcrops need several metres of clearance. Smaller stands of
  // shade leaves also fit close to existing trees in the gaps between them.
  for (const t of trees) {
    if (!joints[t.kind] || t.street || ctx.inStation(t.x, t.z) || t.y > params.treeline[0]) continue;
    const cover = fbm(t.x, t.z, params.forestScale, seed);
    if (cover < params.forestLo) continue;
    const rng = rngFrom(hash32(seed + 13, t.x * 61, t.z * 61));
    if (rng() > .29 + .61 * fbm(t.x, t.z, 28, seed + 15)) continue;
    const patch = { x: t.x, z: t.z, rock: [], chip: [], fern: [], contact: [], shrub: [], limb: [] };
    const start = rng() * TAU;
    for (let j = 0; j < 3; ++j) {
      const a = start + j * (.57 + .28 * rng()), d = 1.64 + .61 * rng();
      const x = t.x + d * Math.cos(a), z = t.z + d * Math.sin(a);
      if (ctx.isWater(x, z, 2) || ctx.cover(x, z) < .58 || ctx.slope(x, z) > .36 ||
          ctx.obstacle(x, z, 1.6, blockers, { walk: 2, corr: 1, bld: 1 }) ||
          ctx.roadDist(x, z, 30)?.over < 3 || ctx.island.town.nameAt(x, z)) continue;
      const width = .94 + .51 * rng();
      const matrix = settle(ctx, x, z, a, width, .68 + .46 * rng(), width * .68);
      patch.shrub.push({ matrix, tint: .73 + .32 * rng() });
    }
    if (patch.shrub.length >= 2) patches.push(patch);
  }
  return patches;
}

// Six island draws and four near refinements. Keep coherent patches together when
// compacting the nearby records, with no per-frame mesh creation or sorting.
export function createGroveFloor({ ctx, trees, bushes, params, seed, root, gradientMap, aerial }) {
  const patches = pockets(ctx, trees, bushes, params, seed);
  const material = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-floor' });
  const fronds = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-fern' });
  fronds.side = THREE.DoubleSide;
  const shade = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const batches = [];
  let triangles = 0;
  for (const [key, geometry, mat, refined] of [
    ['rock', outcrop(false), material, weatheredStone(false)], ['chip', outcrop(true), material, weatheredStone(true)],
    ['fern', bracken(), fronds, bracken(true)], ['contact', contactPatch(), shade],
    ['shrub', undergrowth(), fronds, undergrowth(true)], ['limb', hangingBough(), fronds],
  ]) {
    const items = patches.flatMap(p => p[key]);
    if (!items.length) continue;
    const mesh = makeBatch({ name: 'vegetation-grove-' + key, model: { geometry }, material: mat, items });
    triangles += items.length * (geometry.index ?? geometry.attributes.position).count / 3;
    const colours = mesh.instanceColor.array.slice(), matrices = mesh.instanceMatrix.array.slice();
    mesh.count = 0;
    for (const p of patches) p[key] = p[key].length;
    batches.push({ mesh, key, colours, matrices, detail: false, split: !!refined });
    root.add(mesh);
    if (refined) {
      const close = makeBatch({ name: mesh.name + '-near', model: { geometry: refined }, material: mat, items });
      close.count = 0;
      batches.push({ mesh: close, key, colours, matrices, detail: true, split: true });
      root.add(close);
    }
  }
  const previous = vec(Infinity, 0, Infinity);
  function update(eye) {
    if (previous.distanceToSquared(eye) < 9) return;
    let changed = false;
    previous.copy(eye);
    for (const p of patches) {
      const reach = p.near ? 78 : 70;
      const d2 = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
      const visible = d2 < reach * reach;
      const detail = d2 < (p.detail ? 18 : 14) ** 2;
      changed ||= p.near !== visible || p.detail !== detail;
      p.detail = detail;
      p.near = visible;
    }
    if (!changed) return;
    for (const { mesh, key, colours, matrices, detail, split } of batches) {
      let read = 0, write = 0;
      for (const p of patches) {
        const n = p[key];
        if (n && p.near && (!split || detail === p.detail)) {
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

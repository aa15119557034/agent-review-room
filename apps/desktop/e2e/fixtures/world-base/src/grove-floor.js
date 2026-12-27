import { groundFor } from './island-ground.js';
import { groveTree } from './grove-tree.js';
import * as THREE from 'three';
import { NOISE_TEX } from '../upstream/petalwake/src/shaders/common.js';
import { fbm, hash32, rngFrom, makeBatch, makeMaterial, TAU } from './scatter-common.js';

const vec = (...args) => new THREE.Vector3(...args);
const ring = a => vec(Math.cos(a), 0, Math.sin(a));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Build in linear colour. Separate facets keep fracture planes crisp, with
// blocked light baked at the base, between pinnules and below the moss lip.
function surface(joinLeaves = false, grainAngles) {
  // Share normals only inside blades or along the continuous fork.
  const ids = joinLeaves ? new Map() : null, indices = [];
  const positions = [], colours = [];
  return {
    triangle(a, b, c) {
      for (const vertex of [a, b, c]) {
        const [p, colour, shared] = vertex;
        if (ids) {
          const index = ids.get(vertex);
          if (index !== undefined) {
            indices.push(index);
            continue;
          }
          indices.push(positions.length / 3);
          if (shared) ids.set(vertex, positions.length / 3);
        }
        positions.push(...p);
        colours.push(...colour);
        if (grainAngles) grainAngles.push(vertex[3]);
      }
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      if (ids) g.setIndex(indices);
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

// Keep the meters of strata and fine moss growth independent. The fault
// coordinates follow each displaced plate; staining spans the instance in
// world space, so neighbouring copies do not repeat the same patches.
function bankMaterial(gradientMap, aerial, transmission) {
  const material = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-stone' });
  const aerialHook = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'grove-stone-bedding';
  material.onBeforeCompile = (shader, renderer) => {
    aerialHook.call(material, shader, renderer);
    shader.uniforms.uNoiseTex = aerial.island.U.uNoiseTex;
    Object.assign(shader.uniforms, transmission.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 bedding;
        varying vec4 vBedding;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBedding = bedding;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vBedding;
        uniform sampler2D uWestLight;
        uniform mat4 uWestProjection;
        ${NOISE_TEX}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 bank = vBkPos.xz + vBkPos.y * vec2(0.54, -0.82);
        vec4 wash = ntex(bank * 21.0);
        vec4 chip = ntex(bank * 89.0 + 7.0 * wash.ba);
        vec4 grain = ntex(bank * 263.0 + 6.0 * chip.ba);
        vec2 cut = vBedding.xy + (wash.rg - 0.5) * 0.074 + (grain.ba - 0.5) * 0.015;
        vec2 aa = min(fwidth(cut), vec2(0.08));
        vec2 cracks = 1.0 - smoothstep(vec2(0.002), vec2(0.015, 0.010) + aa, abs(cut));
        float crossCut = smoothstep(0.19, 0.36, vBedding.z + 0.28 * (chip.g - 0.5));
        float breakage = max(cracks.x, cracks.y * crossCut) * (1.0 - smoothstep(0.025, 0.075, aa.x));
        float bevel = 1.0 - smoothstep(0.002, 0.013 + aa.x, abs(cut.x - 0.025));
        float facets = 0.49 * wash.a + 0.31 * chip.r + 0.20 * grain.g;
        float side = smoothstep(0.43, 0.48, facets) + smoothstep(0.56, 0.6, facets);
        vec3 mineral = diffuseColor.rgb * mix(vec3(0.69, 0.83, 1.03), vec3(1.57, 1.48, 1.26), 0.5 * side);
        mineral *= (1.0 - 0.72 * breakage);
        mineral += diffuseColor.rgb * vec3(0.64, 0.50, 0.26) * bevel;
        float shelter = vBedding.z + 0.86 * (wash.b - 0.5) + 0.44 * (chip.a - 0.5)
                      + 0.24 * (grain.r - 0.5) + 0.12 * crossCut * cracks.y;
        float green = smoothstep(0.70, 0.80, shelter);
        float tips = smoothstep(0.48, 0.58, 0.51 * chip.b + 0.29 * wash.g + 0.20 * grain.a);
        vec3 moss = mix(vec3(0.038, 0.086, 0.039), vec3(0.145, 0.242, 0.068), tips);
        moss *= 0.52 + 0.46 * smoothstep(0.43, 0.93, vBedding.z);
        vec3 face = mix(mineral, moss, green * 0.93);
        diffuseColor.rgb = mix(diffuseColor.rgb, face, vBedding.w);
        float grove = 1. - smoothstep(9., 15., length(vBkPos.xz + vec2(348., 510.)));
        if (grove > 0.) {
          vec2 uv = (uWestProjection * vec4(vBkPos, 1.)).xy;
          float gap = smoothstep(.36, .91, textureLod(uWestLight, uv, 0.).r);
          vec3 light = mix(vec3(.67,.78,.94), vec3(1.13,1.08,.98), gap);
          // Warm the broken lip in the same openings that illuminate the
          // trail. Crevices and the underside retain the blue sky fill.
          float crown = smoothstep(.47, .9, shelter) * vBedding.w;
          float sun = smoothstep(.08, .49, uSunDir.y);
          float rim = smoothstep(.29, .54, .64 * gap + .36 * chip.g);
          light *= mix(vec3(1.), vec3(1.82, 1.62, .98), crown * rim * sun);
          diffuseColor.rgb *= mix(vec3(1.), light, grove);
        }
      `);
  };
  return material;
}


// Split the same facets for the close mesh. Evaluate relief at the shared
// position, so chips and seams meet even across differently oriented faces.
function weatheredStone(kind, detail = true) {
  const ledge = kind === 'ledge', rubble = kind === 'chip';
  const bank = kind === 'bank', rock = kind === 'rock' || bank;
  const bedding = [], runners = [];
  const blade = [0, 0, 0, 0], panels = [];
  function triangle(a, b, c) {
    stone.triangle(a, b, c);
    if (rock) for (const vertex of [a, b, c]) {
      bedding.push(...(vertex[2] ?? blade));
      panels.push(vertex[3]);
    }
  }
  const source = outcrop(rubble), stone = surface();
  const { position, color } = source.attributes;
  // Rocks share relief and tuft anchors between detail levels. The
  // seven larger ledges keep one mesh, including the hanging vines.
  const n = rubble ? 3 : ledge ? 7 : 9, stride = detail ? 1 : 3, rng = rngFrom(651);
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
      // Keep the first two blades without changing the next tuft's seed.
      if (!detail && i >= 2) continue;
      triangle(a, b, leaf);
      triangle(b, a, leaf);
    }
  }
  for (let i = 0; i < position.count; i += 3) {
    const points = [0, 1, 2].map(k => vec().fromBufferAttribute(position, i + k));
    const colours = [0, 1, 2].map(k => vec().fromBufferAttribute(color, i + k));
    const sample = (arr, a, b) => arr[0].clone().multiplyScalar(1 - a - b)
      .addScaledVector(arr[1], a).addScaledVector(arr[2], b);
    // Rebuild the wall between two tiers as a continuous patch. Round
    // exposed vertical edges, but retain the sharp planes of the crown.
    // Each side uses the same edge handles as its neighbour.
    const panel = rock && i < 8 * 4 * 6;
    const second = i % 6 === 3;
    let across, up, twist, lower, upper;
    if (panel) {
      const corner = k => vec().fromBufferAttribute(position, i - i % 6 + k);
      across = corner(2).sub(corner(0));
      up = corner(1).sub(corner(0));
      twist = corner(5).sub(corner(2)).sub(up);
      const column = Math.floor(i / 6) % 8;
      const offset = (side, top) => {
        if (top && i >= 3 * 8 * 6) return vec();
        const at = delta => corner((((column + side + delta + 8) % 8) - column) * 6 + top);
        return at(0).multiplyScalar(2).sub(at(-1)).sub(at(1)).multiplyScalar(.39);
      };
      lower = [offset(0, 0), offset(1, 0)];
      upper = [offset(0, 1), offset(1, 1)];
    }
    const rows = [];
    for (let j = 0; j <= n; ++j) {
      const row = [];
      for (let k = 0; k <= n - j; ++k) {
        const p = sample(points, j / n, k / n);
        let facing;
        if (panel) {
          const u = second ? 1 - j / n : k / n;
          const v = second ? (j + k) / n : j / n;
          p.addScaledVector(twist, second ? (1 - u) * (1 - v) : u * v);
          const a = lower[0].clone().lerp(upper[0], v), b = lower[1].clone().lerp(upper[1], v);
          const s = u * (1 - u), l = s * (1 - u), r = s * u;
          p.addScaledVector(a, l).addScaledVector(b, r);
          const du = across.clone().addScaledVector(twist, v)
            .addScaledVector(a, (1 - u) * (1 - 3 * u)).addScaledVector(b, u * (2 - 3 * u));
          const dv = up.clone().addScaledVector(twist, u)
            .addScaledVector(upper[0], l).addScaledVector(lower[0], -l)
            .addScaledVector(upper[1], r).addScaledVector(lower[1], -r);
          facing = dv.cross(du).normalize();
        }
        const grit = Math.sin(32 * p.x + 19 * p.y) * Math.cos(29 * p.z - 37 * p.y);
        const stain = Math.cos(9 * p.x + 5 * p.z) * Math.sin(7 * p.z - 4 * p.y);
        const layer = p.y + .18 * p.x - .12 * p.z + .035 * Math.sin(13 * p.x + p.z);
        const split = Math.max(0, 1 - Math.abs(layer - .47) * 19);
        const moss = rubble ? 0 : THREE.MathUtils.smoothstep(p.y + grit * .104 + stain * .33, .64, .84);
        const tint = sample(colours, j / n, k / n).multiplyScalar(1 + grit * .18 + stain * .13 - split * .62);
        p.multiplyScalar(1 + .002 * grit + .013 * stain - .009 * split + .009 * moss);
        let strata;
        if (rock) {
          // The two cuts share coordinates across adjacent triangles
          // and LODs. The lower foot stays embedded in the same bank.
          const bed = layer - .62;
          const joint = p.x + .38 * p.z + .23 * p.y - .51 - .15 * Math.abs(p.y - .41);
          const seam = 1 - THREE.MathUtils.smoothstep(Math.abs(bed), .01, .12);
          const cleft = 1 - THREE.MathUtils.smoothstep(Math.abs(joint), .012, .09);
          const shelf = THREE.MathUtils.smoothstep(bed, -.02, .12);
          strata = [bed, joint, p.y + .14 * stain, 1];
          const relief = (.024 * shelf - .038 * seam - .025 * cleft) * THREE.MathUtils.smoothstep(p.y, 0, .34);
          p.multiplyScalar(1 + relief);
          tint.multiplyScalar((1.04 + .34 * shelf) * (1 - .26 * seam - .37 * cleft));
        }
        if (ledge) {
          const fault = Math.abs(p.x - .34 * p.z + .31 * p.y + .023 * grit - .23);
          const seam = 1 - THREE.MathUtils.smoothstep(fault, .014, .09);
          const crown = THREE.MathUtils.smoothstep(p.y + .16 * stain, .21, .8);
          const lichen = THREE.MathUtils.smoothstep(stain + .4 * grit, .32, .71);
          tint.multiplyScalar((1.12 + 1.45 * crown + .28 * grit + .43 * stain) * (1 - .68 * seam));
          tint.x += .18 * lichen * crown;
          tint.y += .15 * lichen * crown;
          const schist = 1 - THREE.MathUtils.smoothstep(Math.abs(layer - .32), .022, .083);
          tint.multiplyScalar(1 - .62 * schist);
          p.multiplyScalar(1 - .059 * seam - .046 * schist + .032 * stain);
        }
        // Each side has two triangles per tier. Save a joint along
        // the upper edge of the second tier after displacing it.
        if ((ledge || bank) && i >= 8 * 6 && i < 16 * 6 && i % 6 === 3 && j + k === n && k < n)
          runners.push(p);
        if (moss > .63 && j && k && j + k < n && rng() < .19) tuft(p, .048 + .087 * rng());
        if (j % stride === 0 && k % stride === 0) {
          const green = ledge ? [.16 + grit * .063, .29 + grit * .09, .052]
            : [.08 + grit * .036, .149 + .069 * grit, .049];
          row.push([p, mix(tint.toArray(), green, moss * (rock ? .41 : .96)), strata, facing]);
        }
      }
      if (!row.length) continue;
      rows.push(row);
      if (!j) continue;
      const prev = rows.at(-2);
      for (let k = 0; k < row.length; k++) {
        triangle(prev[k], row[k], prev[k + 1]);
        if (k + 1 < row.length) triangle(prev[k + 1], row[k], row[k + 1]);
      }
    }
  }
  // Anchor the vines at actual rim vertices. The leaves and short
  // stems share a joint. Gaps between the trails leave the strata visible.
  for (const top of runners) {
    if (Math.sin(13 * top.x + 7 * top.z) + .32 * rng() < -.21) continue;
    const normal = vec(top.x, 0, top.z).normalize();
    const tangent = vec(-normal.z, 0, normal.x);
    let last = top;
    const count = (bank ? 5 : 3) + Math.floor(7 * rng());
    for (let j = 1; j <= count; ++j) {
      const anchor = top.clone().addScaledVector(normal, (bank ? .065 : .041) + .008 * j)
        .addScaledVector(tangent, .034 * Math.sin(8 * top.x + j * 1.15));
      anchor.y -= .053 * j;
      anchor.z -= .006 * j;
      twig(stone, last, anchor, .006, .0045);
      last = anchor;
      const dir = normal.clone().multiplyScalar(.021 + rng() * .029)
        .addScaledVector(tangent, (j % 2 ? -1 : 1) * (.024 + rng() * .073));
      dir.y = -.035 - .079 * rng();
      const tint = mix([.078, .181, .03], [.56, .67, .089], rng() * (1 - .051 * j));
      saplingLeaf(stone, anchor, dir, .023 + .031 * rng(), tint);
      if (bank && j % 3 !== 0) {
        const pair = dir.clone().addScaledVector(tangent, -1.74 * dir.dot(tangent));
        pair.y *= .61;
        saplingLeaf(stone, anchor, pair, .018 + .019 * rng(), mix(tint, [.074, .213, .063], .47));
      }
    }
  }
  source.dispose();
  const geometry = stone.geometry();
  if (rock) {
    // Vines follow the last stone vertex. Leave their mineral mask at zero.
    const layers = new Float32Array(geometry.attributes.position.count * 4);
    layers.set(bedding);
    geometry.setAttribute('bedding', new THREE.BufferAttribute(layers, 4));
    // Retain the small chisel cuts, particularly along a bedding seam.
    const normal = geometry.attributes.normal, local = vec();
    panels.forEach((facing, i) => {
      if (!facing) return;
      const distance = Math.min(Math.abs(bedding[i * 4]), Math.abs(bedding[i * 4 + 1]));
      const weight = .33 + .43 * THREE.MathUtils.smoothstep(distance, .01, .09);
      local.fromBufferAttribute(normal, i).lerp(facing, weight).normalize();
      normal.setXYZ(i, local.x, local.y, local.z);
    });
  }
  return geometry;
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
      const edge = point(t + .1, .016);
      fern.triangle(a, edge, b);
      fern.triangle(a, b, point(t + .1, -.016));
      for (const sign of [-1, 1]) {
        for (let k = 0; k < 2; ++k) {
          const u = t + k * .089;
          const [stem, colour] = point(u, 0);
          const [tip] = point(u + .11, sign * w * (k ? .78 : 1));
          foldedLeaf(fern, stem, tip.sub(stem), .024 + .057 * w, colour, detail);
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

function foldedLeaf(mesh, start, offset, width, colour, detail = true) {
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
  if (!detail) {
    // Preserve both tips and the wide point of the same blade.
    const [left, , right] = row(.46, .86);
    const a = [start, shade], b = [start.clone().add(offset), light];
    mesh.triangle(a, right, b);
    mesh.triangle(a, b, left);
    return;
  }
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
  const foliage = (start, direction, width, colour) => foldedLeaf(shrub, start, direction, width, colour, detail);
  const hidden = [.019, .074, .066], outer = [.135, .33, .113];
  // Dense inner leaves form a low cool core below the individual shoots.
  for (let j = 0; j < 3; ++j) {
    const centre = ring(2.4 * j).multiplyScalar(.33).setY(.34 + .135 * j);
    const base = [centre.clone().setY(-.04), hidden];
    const tip = [centre.clone().add(vec(.07, .21, -.08)), mix(hidden, outer, .61)];
    const rim = Array.from({ length: 7 }, (_, i) => {
      const angle = i * TAU / 7 + j;
      const point = ring(angle).multiplyScalar(.47 + .13 * Math.sin(i * 4.1 + j));
      point.multiplyScalar(.47);
      for (let k = 0; k < 3; k++) {
        const start = centre.clone().addScaledVector(point, .22).setY(centre.y + .086 - k * .104);
        const shoot = ring(angle + (k - 1) * .43).multiplyScalar(.31 + .024 * k);
        shoot.y = .091 - .118 * k + .054 * Math.cos(i * 2.71 + j);
        const tone = mix(hidden, outer, (.42 - .15 * k) * (.72 + .13 * j));
        foliage(start, shoot, .068, tone);
        const bud = start.clone().addScaledVector(shoot, .35);
        const spur = ring(angle + (k % 2 ? -.82 : .82)).multiplyScalar(.19).setY(.046 - .064 * k);
        foliage(bud, spur, .041, tone);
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
        foliage(bud, tip, .056 + .037 * rng(), mix(hidden, outer, (.21 + .095 * i) * (.22 + .78 * t)));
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

// A lateral branch has its own light-seeking upper sprays and a pair of
// lower, hanging ones. The same centres drive the ground-shadow volumes.
const lateral = [
  [1.12, .33, -.8, .98, .53], [1.81, .84, .55, 1.18, .75],
  [2.94, .31, -.31, 1.04, .66], [2.53, -.13, .91, .78, .47],
];
const underwood = [
  [-.54, .93, .19, .78, .53], [.24, 1.64, -.23, .88, .58], [.63, .88, .36, .61, .46],
];

// Pairs of pendulous twigs hang from the actual tips of a spray. Both
// detail levels follow the same bends; only leaf folding changes at 14 m.
function pendentShoot(mesh, start, direction, length, detail, tint) {
  let last = start;
  const across = vec(-direction.z, 0, direction.x);
  for (let j = 1; j <= 3; ++j) {
    const t = j / 3;
    const end = start.clone().addScaledVector(direction, .24 * Math.sin(2.2 * t))
      .addScaledVector(across, .08 * Math.sin(5.3 * t)).setY(start.y - length * t ** 1.3);
    twig(mesh, last, end, .021 - .004 * j, .017 - .004 * j);
    for (const sign of [-1, 1]) {
      const bud = last.clone().lerp(end, sign < 0 ? .34 : .81);
      const shoot = direction.clone().multiplyScalar(.14 - .08 * t)
        .addScaledVector(across, sign * (.185 - .082 * t));
      shoot.y = -.09 - .17 * t + .051 * sign;
      const colour = mix(tint, [.162, .32, .092], .17 + .28 * t + .09 * sign);
      const blade = detail ? foldedLeaf : leaf;
      blade(mesh, bud, shoot, .084 - .022 * t, colour);
    }
    last = end;
  }
}

// Carry a single ring through each elbow, instead of crossing two open
// tubes. The side axis follows the previous ring to avoid spinning at a fork.
function saplingShoot(mesh, path, widths, sides = 5, carve) {
  let side, previous;
  const bark = [.062, .035, .03], sun = [.21, .143, .072];
  for (let i = 0; i < path.length; ++i) {
    const here = path[i];
    if (widths[i] === 0) {
      const tip = [here, mix(bark, sun, .46)];
      previous.forEach((p, j) => mesh.triangle(p, previous[(j + 1) % sides], tip));
      break;
    }
    const axis = path[i + 1].clone().sub(here).normalize();
    if (i) axis.add(here.clone().sub(path[i - 1]).normalize()).normalize();
    if (!side) side = Math.abs(axis.y) < .85 ? vec(0, 1, 0) : vec(1, 0, 0);
    side.addScaledVector(axis, -axis.dot(side)).normalize();
    const cross = axis.clone().cross(side);
    const row = [];
    for (let j = 0; j < sides; ++j) {
      const a = TAU * j / sides;
      const outward = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(cross, Math.sin(a));
      if (carve) row.push(carve(here, outward, widths[i], a));
      else row.push([here.clone().addScaledVector(outward, widths[i]), mix(bark, sun, .49 + .42 * outward.y)]);
    }
    if (previous) for (let j = 0; j < sides; ++j) {
      const k = (j + 1) % sides;
      mesh.triangle(previous[j], previous[k], row[j]);
      mesh.triangle(row[j], previous[k], row[k]);
    }
    previous = row;
  }
}

// The shaded petiole, rolled margins and raised midrib share vertices.
// Only the larger blades have a distinct narrow strip down the centre.
function saplingLeaf(mesh, start, offset, width, colour) {
  const axis = offset.clone().normalize();
  const span = vec(-axis.z, 0, axis.x).normalize();
  const face = span.clone().cross(axis);
  const bend = Math.sin(17 * start.x + 11 * start.y - 13 * offset.z);
  const shade = colour.map(c => .39 * c), tip = mix(colour, [.24, .43, .117], .14);
  const ribbed = width > .065;
  const profile = ribbed ? [-1, -.055, .055, 1] : [-1, 0, 1];
  let previous;
  const rows = ribbed ? [[.16, .41], [.39, .91], [.66, .76], [.86, .35]] : [[.22, .63], [.49, .91], [.79, .51]];
  for (const [t, w] of rows) {
    const bow = width * Math.sin(t * Math.PI);
    const centre = start.clone().addScaledVector(offset, t)
      .addScaledVector(face, bow * (.55 + .16 * bend - .28 * t))
      .addScaledVector(span, .19 * bend * bow);
    const tilt = bend * (t - .37) * .89 + .14 * axis.x;
    const edge = span.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(face, Math.sin(tilt));
    const up = edge.clone().cross(axis);
    const tint = mix(shade, tip, Math.sqrt(t));
    const row = profile.map(u => {
      const outer = Math.abs(u) === 1;
      const radius = width * w * (1 + u * .15 * bend * Math.cos(t * 5));
      const p = centre.clone().addScaledVector(edge, radius * u)
        .addScaledVector(up, outer ? -radius * (.29 + .11 * u) : .041 * radius);
      const value = outer ? .84 + .11 * u : ribbed ? 1.11 - .04 * Math.sign(u) : 1.13;
      return [p, tint.map(c => c * value), true];
    });
    for (let j = 1; j < row.length; ++j) {
      if (!previous) mesh.triangle([start, shade], row[j], row[j - 1]);
      else {
        mesh.triangle(previous[j - 1], previous[j], row[j - 1]);
        mesh.triangle(row[j - 1], previous[j], row[j]);
      }
    }
    previous = row;
  }
  const end = [start.clone().add(offset), tip];
  for (let j = 1; j < previous.length; ++j) mesh.triangle(previous[j - 1], previous[j], end);
}

// Layered sun leaves on a low, uneven cap. Interior foliage folds down
// and out around the shaded edge, leaving holes between successive sprays.
function spray(mesh, [x, y, z, r, h], rng, detail, hanging, saplingJoint) {
  const centre = vec(x, y, z);
  // Use the same leaf tips and gaps on both sides of the detail switch.
  const blade = detail ? (saplingJoint ? saplingLeaf : foldedLeaf) : leaf;
  const shadow = [.022, .075, .069], mid = [.085, .223, .112];
  const light = mix([.169, .394, .121], [.381, .563, .119], rng());
  const top = [centre.clone().add(vec(.08, h * .76, -.08)), mix(mid, light, .81)];
  const edge = [];
  for (let i = 0; i < 9; ++i) {
    const a = (i + .67 * rng()) * TAU / 9 + x * 1.41;
    const p = ring(a).multiplyScalar(r * (.47 + .37 * rng()));
    p.y = h * ((rng() - .45) * .72 - .21 * Math.cos(a + x));
    edge.push([p.add(centre), mix(shadow, mid, .35 + .65 * rng())]);
  }
  edge.forEach((p, i) => {
    const q = edge[(i + 1) % edge.length];
    if (hanging) {
      // Separate blades sweep into the space between two shoots. Give
      // both levels the same tips without sealing the crown underneath.
      const axis = p[0].clone().lerp(q[0], .47).sub(centre).setY(0).normalize();
      const cross = vec(-axis.z, 0, axis.x);
      const depth = .31 + .17 * Math.sin(i * 4.4 + x);
      const bud = centre.clone().lerp(p[0], .48);
      const spread = axis.clone().multiplyScalar(r * (.58 + .09 * Math.cos(i * 3.2 + z)));
      spread.y = -h * depth;
      const tint = mix(mid, light, .17 + .12 * Math.cos(i * 2.7 + x));
      blade(mesh, bud, spread, .127 * r, tint);
      if (i % 3 !== 1) {
        const start = p[0].clone().lerp(centre, .13);
        const tip = spread.clone().multiplyScalar(.63).addScaledVector(cross, .21 * r);
        tip.y -= .18 * h;
        blade(mesh, start, tip, .097 * r, mix(shadow, tint, .87));
      }
    }
    // Stagger attachments along the parent shoot. The high and low
    // leaves share the same fork but retain their original distal nodes.
    const foot = saplingJoint && saplingJoint.clone().lerp(centre, .48 + .063 * ((i * 5) % 9));
    const fork = foot && foot.clone().lerp(p[0], .39);
    for (const upper of [false, true]) {
      const node = p[0].clone().lerp(upper ? top[0] : centre, upper ? .48 : .13);
      const axis = p[0].clone().sub(centre).setY(0).normalize();
      const across = vec(-axis.z, 0, axis.x);
      const offset = axis.clone().multiplyScalar((.34 + .26 * rng()) * r)
        .addScaledVector(across, (rng() - .5) * r * .41);
      offset.y = h * (upper ? .18 - .46 * rng() : -.18 - .68 * rng());
      const colour = upper ? mix(mid, light, .41 + .53 * rng()) : mix(shadow, mid, .36 + .62 * rng());
      const end = node.clone().add(offset);
      const arch = node.clone().addScaledVector(offset, .49);
      arch.y += h * .22;
      // Follow a continuous curve from the fork to the leaf tip. Use its
      // sampled nodes for the wood and leaf attachments at both distances.
      const curve = fork && new THREE.CubicBezierCurve3(fork, node, arch, end);
      const bud = curve ? curve.getPoint(.47) : node;
      const bend = curve ? curve.getPoint(.72) : arch;
      const outer = curve ? curve.getPoint(.87) : bend.clone().lerp(end, .52);
      const terminal = curve ? outer.clone().lerp(end, .42) : bend;
      if (!upper && hanging && (i === hanging || i === hanging - 1)) {
        pendentShoot(mesh, end, axis, (i === hanging ? .91 : .49) * r, detail, colour);
        // A neighbouring tendril shares the twig but not the last bend.
        if (i === hanging) {
          const offshoot = axis.clone().addScaledVector(across, .74).normalize();
          pendentShoot(mesh, bend.clone().lerp(end, .45), offshoot, .56 * r, false, mix(colour, light, .19));
        }
      }
      if (detail) {
        if (saplingJoint) {
          const path = [fork, bud, curve.getPoint(.60), bend, outer, end];
          if (upper) saplingShoot(mesh, path, [.014, .011, .009, .007, .004, 0]);
          else saplingShoot(mesh, [foot, ...path], [.025, .018, .013, .010, .008, .004, 0]);
        } else {
          twig(mesh, centre, bud, .039, .018);
          twig(mesh, bud, bend, .018, .011);
          twig(mesh, bend, end, .011, .004);
        }
      } else {
        // The far branches are double-sided strips. Follow the same bends
        // instead of closing the underside with a solid fan.
        const taper = (from, to, width) => mesh.triangle(
          [from.clone().addScaledVector(across, width), [.117, .071, .042]],
          [from.clone().addScaledVector(across, -width), [.064, .037, .031]],
          [to, [.088, .057, .036]]);
        if (fork && !upper) taper(foot, fork, .025);
        taper(fork || centre, bud, fork ? .019 : .039);
        taper(bud, bend, .018);
        taper(bend, end, .011);
      }
      // The inner leaves overlap but still admit sky between the shoots.
      const origin = saplingJoint ? (upper ? fork : foot.clone().lerp(fork, .54)) : centre;
      const heart = bud.clone().sub(origin).multiplyScalar(.72);
      heart.y += h * (upper ? .17 : -.54);
      blade(mesh, origin, heart, .117 * r, mix(colour, mid, .58));
      const inner = (fork || centre).clone().lerp(bud, .54);
      blade(mesh, inner, heart.clone().multiplyScalar(.61).addScaledVector(across, .17 * r),
        .091 * r, mix(colour, light, upper ? .51 : .19));
      const shoot = saplingJoint ? end.clone().sub(terminal).addScaledVector(offset, .15) : offset.clone().multiplyScalar(.53);
      blade(mesh, terminal, shoot, .072 * r, mix(colour, light, .22));
      for (const sign of [-1, 1]) {
        const corner = bend.clone().addScaledVector(across, sign * r * (.11 + .069 * rng()));
        corner.y -= h * (.12 + .15 * rng());
        const side = mix(shadow, colour, .61 + .23 * rng());
        for (let j = 0; j < (upper ? 3 : 2); ++j) {
          const foot = j === 0 ? bud : j === 1 ? bend : outer;
          const shoot = corner.clone().sub(bend).multiplyScalar(1.27 - .24 * j)
            .addScaledVector(offset, .34 - .079 * j);
          shoot.y += h * (.15 - .043 * j);
          const tint = mix(side, light, upper ? .28 + .17 * j : .06 + .08 * j);
          blade(mesh, foot, shoot, (.087 - .012 * j) * r, tint);
        }
      }
    }
  });
}

// A single swept bole joins the buttress to three staggered forks. Share
// the bends across both detail levels so a cut never displaces a branch.
function saplingStem(mesh, path, detail) {
  const radii = [.163, .116, .073, .058, .044, .031];
  const shade = [.033, .038, .031], wood = [.164, .091, .050];
  let last;
  for (let i = 0; i < path.length; ++i) {
    const ringPoints = [];
    for (let j = 0; j < 8; ++j) {
      const angle = TAU * j / 8 + i * .052;
      const groove = .79 + .21 * Math.cos(angle * 3 + .3 * i);
      const p = path[i].clone().addScaledVector(ring(angle), radii[i] * (.91 + .17 * groove));
      ringPoints.push([p, mix(shade, wood, groove * Math.min(i * .34, .96))]);
    }
    if (last) for (let j = 0; j < 8; ++j) {
      const k = (j + 1) % 8;
      mesh.triangle(last[j], ringPoints[j], last[k]);
      mesh.triangle(last[k], ringPoints[j], ringPoints[k]);
    }
    last = ringPoints;
  }
  if (!detail) return;
  // Embed the roots on the slope and soften the collar with a few blades
  // growing from the same local ground plane. No change to the flower map.
  for (let j = 0; j < 5; ++j) {
    const angle = 2.4 * j, axis = ring(angle);
    const elbow = axis.clone().multiplyScalar(.14 + .035 * Math.sin(angle)).setY(.054);
    twig(mesh, path[2], elbow, .044, .048);
    twig(mesh, elbow, axis.clone().multiplyScalar(.32 + .081 * Math.sin(angle * 3)).setY(-.052), .048, .006);
    const foot = axis.clone().multiplyScalar(.185).setY(-.035);
    for (let k = -2; k <= 2; k++) {
      const shoot = ring(angle + .55 * k).multiplyScalar(.12 + .039 * k);
      shoot.y = .17 + .14 * Math.cos(k + .47 * j) ** 2;
      foldedLeaf(mesh, foot, shoot, .021, mix([.048, .103, .059], [.171, .264, .075], .55 + .2 * k));
    }
  }
}

function secondaryCrown(sapling, detail = false) {
  const mesh = surface(detail), rng = rngFrom(sapling ? 2359 : 685);
  const path = sapling
    ? [vec(0, -.12, 0), vec(-.012, .046, .009), vec(-.045, .193, .026),
      vec(-.077, .37, .042), vec(.026, .633, -.013), vec(.13, .95, -.11)]
    : [vec(), vec(.38, .27, .05), vec(.87, .43, -.14), vec(1.66, .48, .05)];
  if (sapling) saplingStem(mesh, path, detail);
  else if (detail) {
    // One swept shoulder from the buried first ring to the last leaf fork.
    // The arm used to be three separate, open triangular tubes here.
    const centre = new THREE.CatmullRomCurve3(path).getPoints(12);
    const tip = path[3].clone().lerp(path[2], -.09);
    saplingShoot(mesh, [...centre, tip],
      [.069, .114, .128, .11, .091, .083, .075, .068, .059, .052, .045, .039, .033, 0],
      14, (p, outward, radius, a) => {
        const rib = Math.sin(5 * a + 3 * p.x + .61 * Math.cos(8 * p.y - a));
        const lip = Math.cos(14 * p.x - 3 * a);
        const depth = radius * (1 + .057 * rib + .035 * lip);
        const tint = mix([.164, .099, .101], [.438, .233, .124], .52 + .39 * outward.y);
        const light = .96 + .19 * rib + .16 * lip;
        return [p.clone().addScaledVector(outward, depth), tint.map(v => v * light), true];
      });
  } else for (let i = 1; i < path.length; ++i)
    twig(mesh, path[i - 1], path[i], .139 - .027 * i, .112 - .027 * i);
  const sprays = sapling ? underwood : lateral;
  sprays.forEach((lobe, i) => {
    const from = path[(sapling ? [3, 5, 4] : [2, 2, 3, 3])[i]];
    const tip = vec(lobe[0], lobe[1], lobe[2]);
    const joint = from.clone().lerp(tip, .52);
    joint.y += sapling ? (i === 1 ? -.08 : .17) : [.06, .31, -.12, .18][i];
    const width = sapling ? [.039, .031, .034][i] : .054;
    if (sapling && detail) {
      const apex = tip.clone().add(vec(.018, .041, -.005));
      saplingShoot(mesh, [from, joint, tip, apex],
        [width, .79 * width, .54 * width, 0], 7);
      for (let k = 0; k < 3; ++k) {
        const blade = ring(2.4 * k + i).multiplyScalar(.12 + .043 * k).setY(.16 - .061 * k);
        saplingLeaf(mesh, apex, blade, .053, [.091, .226, .111]);
      }
    } else {
      twig(mesh, from, joint, width, .58 * width);
      twig(mesh, joint, tip, .58 * width, .16 * width);
    }
    spray(mesh, lobe, rng, detail, sapling ? 0 : [6, 2, 5, 0][i], sapling ? joint : null);
  });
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

// Select low crotches on tall trees. The joint centres are shared with
// build-canopy.cjs; the collar overlaps the trunk through its shader bend.
const lowerJoints = {
  broadleafA: [.36, 1.97, .04], broadleafB: [-.41, 1.73, -.03],
  broadleafC: [-.18, 1.42, -.09], broadleafD: [-.2, 1.65, .11],
};

function sideCover(ctx, trees, grid, params, seed, patches, shadeVolumes, banks) {
  const candidates = new Map(), arches = new Map();
  const clear = (x, z, r) => !ctx.inStation(x, z) && !ctx.isWater(x, z, r + 1)
    && !ctx.island.town.nameAt(x, z) && ctx.cover(x, z) > .55 && ctx.slope(x, z) < .36
    && !ctx.obstacle(x, z, r, blockers, { walk: 3, corr: 2, bld: 2 })
    && !(ctx.roadDist(x, z, 30)?.over < r + 2);
  for (const t of trees) {
    if (t.street || !joints[t.kind] || t.y > params.treeline[0] || ctx.inStation(t.x, t.z)) continue;
    const k = cell(t.x, t.z), neighbours = [];
    let dx = 0, dz = 0, density = 0, partner, distance = 9;
    // Extend toward nearby tree cover, away from the empty side of a grove.
    for (let a = -1; a <= 1; ++a) for (let b = -1; b <= 1; ++b) {
      const items = grid.get(k + 1024 * a + b);
      if (!items) continue;
      for (const n of items) {
        const x = n.x - t.x, z = n.z - t.z, d = Math.hypot(x, z);
        if (d < 10) neighbours.push(n);
        if (n.wooded && d > 3 && d < distance) { partner = n; distance = d; }
        if (!n.wooded || d < 1 || d >= 21) continue;
        const weight = 1 - d / 21;
        dx += x * weight / d;
        dz += z * weight / d;
        density += weight;
      }
    }
    if (density < .67 || fbm(t.x, t.z, params.forestScale, seed) < params.forestLo) continue;
    const rng = rngFrom(hash32(seed + 193, 61 * t.x, 61 * t.z));
    const angle = Math.atan2(dz + .38 * Math.sin(t.yaw), dx - .38 * Math.cos(t.yaw)) + .82 * (rng() - .5);
    // Pick one close pair per cell. Let the high fork reach around its
    // partner on the wooded side, never straight out into the clearing.
    if (partner) {
      const hx = partner.x - t.x, hz = partner.z - t.z;
      const turn = hx * dz - hz * dx;
      const bank = banks.get(t);
      // Prefer a sheltered edge with a rocky foot to a centre already
      // closed by the four densest short limbs in this cell.
      const score = (10 - distance) * .43 - .82 * Math.min(3, density) + .28 * t.sy + (bank ? 2.1 : 0);
      if (!arches.has(k) || arches.get(k).score < score) {
        const azimuth = Math.atan2(hz, hx) + (turn < 0 ? -1 : 1) * (.47 + .18 * Math.sin(t.yaw));
        arches.set(k, { t, partner, score, azimuth, distance, bank, neighbours });
      }
    }
    const joint = t.sy * lowerJoints[t.kind][1] > 2.74 ? lowerJoints[t.kind] : joints[t.kind];
    const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
    const anchor = vec(t.x + .91 * t.sx * (c * joint[0] + s * joint[2]), t.y + t.sy * joint[1],
      t.z + .91 * t.sx * (c * joint[2] - s * joint[0]));
    const axis = ring(angle), scale = 1.09 + .39 * rng();
    const centre = anchor.clone().addScaledVector(axis, 2.17 * scale);
    const clearance = anchor.y - ctx.groundY(centre.x, centre.z);
    if (clearance < 2.07 || !clear(centre.x, centre.z, 3.8)) continue;
    const shelter = THREE.MathUtils.smoothstep(density, .87, 3.4);
    if (!candidates.has(k)) candidates.set(k, []);
    candidates.get(k).push({ t, anchor, angle, axis, scale, clearance, shelter, rng, neighbours, rank: density + 1.55 * rng() });
  }

  function add(batch, matrix, lobes, sx, tint) {
    batch.push({ matrix, tint });
    const basis = matrix.elements;
    for (const [a, b, c, radius, height] of lobes) {
      const { x, y, z } = vec(a, b, c).applyMatrix4(matrix);
      // Project the tilted ellipsoid onto world up, including the wider
      // horizontal axes when a bough leans or a thicket sits on a slope.
      const h = Math.hypot(radius * basis[1], height * basis[5], radius * basis[9]);
      shadeVolumes.push({ x, y, z, r: radius * sx, h });
    }
  }
  // At the west saddle a lone broadleaf stands between the two hand-built
  // stands. Its lowest live fork is above five metres. Grow one short arm
  // from the lower socket into the trees on the south bank, clear of the trail.
  const verge = trees.find(t => t.kind === 'broadleafD' && !t.street
    && Math.abs(t.x + 342.54) < .3 && Math.abs(t.z + 507.75) < .3);
  if (verge) {
    const [u, v, w] = lowerJoints[verge.kind];
    const socket = vec(.91 * u, v, .91 * w).multiply(vec(verge.sx, verge.sy, verge.sx))
      .applyAxisAngle(vec(0, 1, 0), verge.yaw).add(verge);
    const arm = new THREE.Matrix4().makeRotationY(-2.19)
      .multiply(new THREE.Matrix4().makeRotationZ(.29))
      .scale(vec(1.06, .89, 1.06)).setPosition(socket);
    const side = [];
    add(side, arm, lateral, 1.06, 1.08);
    patches.push({ x: verge.x, z: verge.z, side, y: verge.y, ...vergeButtress(ctx, verge, socket, arm) });
  }
  // Four protected groups per 24 m cell, each culled as one unit. This also
  // leaves an open side even where several close trees share the same cell.
  const planted = new Map();
  const arms = new Map();
  function spaced(x, z, width) {
    const k = cell(x, z);
    for (let a = -1; a <= 1; ++a) for (let b = -1; b <= 1; ++b) {
      const row = planted.get(k + 1024 * a + b);
      if (row?.some(q => (q.x - x) ** 2 + (q.z - z) ** 2 < (.88 * (q.width + width)) ** 2)) return false;
    }
    return true;
  }
  function mark(x, z, width) {
    const k = cell(x, z);
    if (!planted.has(k)) planted.set(k, []);
    planted.get(k).push({ x, z, width });
  }
  function reserve(x, z, width) {
    if (!spaced(x, z, width)) return false;
    mark(x, z, width);
    return true;
  }
  // On a rocky bank between close trunks, let just the downhill shrub
  // grow above the stone. Keep its foot and reserve the site before the
  // other saplings are planted. The uphill side stays low and sunlit.
  for (const { t, bank, neighbours } of arches.values()) {
    if (!bank) continue;
    const low = bank.shrub[0].matrix.elements[13] < bank.shrub[2].matrix.elements[13] ? 0 : 2;
    const base = bank.shrub[low].matrix, x = base.elements[12], z = base.elements[14];
    const width = 1.12 + .18 * Math.cos(t.yaw);
    if (!clear(x, z, 2.25) || neighbours.some(v => v.wooded &&
        (v.x - x) ** 2 + (v.z - z) ** 2 < (v.r + .68) ** 2) || !reserve(x, z, width)) continue;
    const yaw = Math.atan2(z - t.z, x - t.x);
    const matrix = settle(ctx, x, z, yaw, width, 1.46 + .22 * Math.sin(t.yaw), width);
    bank.shrub.splice(low, 1);
    bank.sapling = [];
    add(bank.sapling, matrix, underwood, width, .86);
  }
  for (const list of candidates.values()) {
    list.sort((a, b) => b.rank - a.rank);
    const pitchMatrix = new THREE.Matrix4();
    for (const { t, anchor, angle, axis, scale, clearance, shelter, rng, neighbours } of list.slice(0, 4)) {
      const p = { x: t.x, z: t.z, side: [], sapling: [], contact: [] };
      const side = ring(angle + Math.PI / 2);
      // Rise over uphill foliage, bow down over the sheltered flank. Keep
      // both the trunk attachment and the root-space lighting independent
      // of camera movement. Pitch is applied before the shared azimuth.
      const pitch = THREE.MathUtils.clamp((3.20 - clearance) * .25 + .12 - .16 * shelter, -.23, .34);
      // Probe the ground under the two low extremities of the sprays.
      // Both tips sit 1.20 units below the joint at unit scale.
      const headroom = (along, across) => {
        const tip = anchor.clone().addScaledVector(axis, along * scale).addScaledVector(side, across * scale);
        return anchor.y + along * scale * Math.sin(pitch) - ctx.groundY(tip.x, tip.z);
      };
      const room = Math.min(headroom(2.38, -.75), headroom(2.99, 1.08)) - 1.65;
      const height = THREE.MathUtils.clamp(room / 1.20, .67, 1.1 + .62 * rng());
      const arm = new THREE.Matrix4().makeRotationY(-angle)
        .multiply(pitchMatrix.makeRotationZ(pitch))
        .scale(vec(scale, height, scale)).setPosition(anchor);
      add(p.side, arm, lateral, scale, (.83 + .29 * rng()) * (1 - .19 * shelter));
      arms.set(t, angle);
      for (const sign of [-1, 1]) {
        const foot = anchor.clone().addScaledVector(axis, 2.27 + 1.8 * rng())
          .addScaledVector(side, sign * (1.1 + .83 * rng()));
        // A rocky bank with its own leader already fills the lower storey.
        // Group companion stems under the same crown, leaving the clearing open.
        const bank = banks.get(t)?.sapling?.length;
        if (bank) {
          const reach = Math.hypot(foot.x - t.x, foot.z - t.z);
          const scale = Math.min(1, (2.14 + .16 * t.sx) / reach);
          foot.x = t.x + (foot.x - t.x) * scale;
          foot.z = t.z + (foot.z - t.z) * scale;
        }
        const { x, z } = foot, width = (.97 + .42 * rng()) * (bank ? .85 : 1);
        // Offset leaders in a pair; leave one lower towards the daylight.
        const interior = sign * Math.sin(t.yaw + angle) > 0;
        const rise = (.92 + .57 * rng()) * (1 + (interior ? .32 : .08) * shelter);
        if (!clear(x, z, 2.25) || neighbours.some(n => (n.x - x) ** 2 + (n.z - z) ** 2 <
            ((n.rock ? n.r * .56 : n.r) + width) ** 2)) continue;
        if (!reserve(x, z, width)) continue;
        const stems = settle(ctx, x, z, angle + sign * (1.1 + rng()), width, rise, width);
        add(p.sapling, stems, underwood, width, (.71 + .36 * rng()) * (1 - .18 * shelter));
        const shadow = stems.clone().scale(vec(.74, 1, .63));
        shadow.elements[13] += .024;
        p.contact.push({ matrix: shadow });
      }
      patches.push(p);
    }
  }

  // The sweep from a second crotch crosses the shorter bough at an angle.
  // Sharing an azimuth on the same stem would just double the first limb.
  const paired = new Set();
  for (const { t, partner, azimuth, distance } of arches.values()) {
    if (paired.has(t) || paired.has(partner.tree)) continue;
    const lower = arms.get(t);
    let angle = azimuth;
    if (lower !== undefined && Math.cos(angle - lower) > .48) {
      angle = 2 * Math.atan2(partner.z - t.z, partner.x - t.x) - angle;
      if (Math.cos(angle - lower) > .77) continue;
    }
    const c = Math.cos(t.yaw), s = Math.sin(t.yaw), joint = joints[t.kind];
    const anchor = vec(t.x + t.sx * (c * joint[0] + s * joint[2]), t.y + t.sy * joint[1],
      t.z + t.sx * (c * joint[2] - s * joint[0]));
    const span = 1.44 + .074 * distance, axis = ring(angle), side = ring(angle + Math.PI / 2);
    const centre = anchor.clone().addScaledVector(axis, 2.13 * span);
    if (!clear(centre.x, centre.z, 2.6 * span)) continue;
    const clearance = anchor.y - ctx.groundY(centre.x, centre.z);
    if (clearance < 2.65) continue;
    const pitch = THREE.MathUtils.clamp((3.58 - clearance) * .18, -.25, .21);
    const depth = span * 1.07;
    let height = 1.72;
    for (const [u, v] of [[2.38, -.75], [2.99, 1.08], [1.15, -1.56], [3.8, -.12]]) {
      const tip = anchor.clone().addScaledVector(axis, u * span).addScaledVector(side, v * depth);
      const room = anchor.y + u * span * Math.sin(pitch) - ctx.groundY(tip.x, tip.z);
      height = Math.min(height, (room - 1.85) / 1.2);
    }
    if (height < .84) continue;
    const matrix = new THREE.Matrix4().makeRotationY(-angle).multiply(new THREE.Matrix4().makeRotationZ(pitch))
      .scale(vec(span, height, depth)).setPosition(anchor);
    const patch = { x: t.x, z: t.z, side: [] };
    add(patch.side, matrix, lateral, (span + depth) / 2, .87 + .12 * Math.sin(t.yaw));
    patches.push(patch);
    paired.add(t);
    paired.add(partner.tree);
  }

  // Continue only a lone mossy shoulder with trees on both sides of it.
  // Stop well before the next trunk. A clearing without a receiving stand
  // keeps its grassy edge, even when the forest mask is high there.
  for (const bank of banks.values()) {
    const m = bank.rock[0].matrix.elements;
    mark(m[12], m[14], Math.hypot(m[0], m[1], m[2]));
  }
  for (const [t, bank] of banks) {
    const heel = bank.rock[0].matrix.elements;
    const out = vec(t.x - heel[12], 0, t.z - heel[14]).normalize();
    const k = cell(t.x, t.z), near = [];
    let behind = false, support = 0, score = 0, leader;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const items = grid.get(k + 1024 * a + b);
      if (!items) continue;
      for (const n of items) {
        if (n.tree === t) continue;
        const dx = n.x - t.x, dz = n.z - t.z, d = Math.hypot(dx, dz);
        if (d < 12) near.push(n);
        if (!n.wooded || d < 1 || d > 21) continue;
        const alignment = (dx * out.x + dz * out.z) / d;
        if (d < 8 && alignment < -.48) behind = true;
        if (alignment < .34 || d < 7) continue;
        support++;
        const rank = alignment * (1 - d / 26);
        if (rank > score) { score = rank; leader = n; }
      }
    }
    if (!behind || support < 2) continue;
    // Bend towards the contour instead of running up an exposed slope.
    const up = vec(ctx.groundY(t.x + 2, t.z) - ctx.groundY(t.x - 2, t.z), 0,
      ctx.groundY(t.x, t.z + 2) - ctx.groundY(t.x, t.z - 2));
    const direction = vec(leader.x - t.x, 0, leader.z - t.z).normalize().lerp(out, .65);
    direction.addScaledVector(up, -.61 * direction.dot(up) / (.16 + up.lengthSq())).normalize();
    const yaw = Math.atan2(direction.z, direction.x);
    const cross = ring(yaw + Math.PI / 2);
    const flip = cross.dot(up) > 0 ? 1 : -1;
    const point = (along, across) => vec(t.x, 0, t.z)
      .addScaledVector(direction, along).addScaledVector(cross, across * flip);
    const start = point(1.34, .16), end = point(2.86 + .18 * Math.sin(t.yaw), -.12);
    const free = ({ x, z }, r) => spaced(x, z, r) && ctx.slope(x, z) < .27 && clear(x, z, r + .37)
      && !near.some(n => (n.x - x) ** 2 + (n.z - z) ** 2 < (n.r + r) ** 2);
    if (!free(start, .78) || !free(end, .81)) continue;
    const middle = point(2.14, 0);
    const run = { x: middle.x, z: middle.z, rock: [], chip: [], shrub: [], contact: [] };
    // Existing stone/leaf LODs and ground projection share these transforms.
    // Keep the shallow fractured rim buried, including on the downhill end.
    const seat = ({ x, z }, angle, w, h, d) => {
      const m = settle(ctx, x, z, angle, w, h, d);
      m.elements[13] -= .034;
      const shadow = m.clone().scale(vec(1.35, 1, 1.35));
      shadow.elements[13] += .059;
      run.contact.push({ matrix: shadow });
      return m;
    };
    const rise = .87 + .093 * Math.cos(t.yaw);
    run.rock.push({ matrix: seat(start, yaw + .38 * flip, .78, .51 * rise, .61), tint: .93 });
    const ledge = point(2.18, .41);
    if (free(ledge, .48)) run.chip.push({ matrix: seat(ledge, yaw - .29 * flip, .48, .23, .42), tint: .87 });
    const foot = point(1.76, -.68);
    if (free(foot, .71)) {
      const bush = seat(foot, yaw + flip, .87, .84 * rise, .71);
      run.shrub.push({ matrix: bush, tint: .92 });
      shadeVolumes.push({ x: foot.x, y: bush.elements[13] + .38, z: foot.z, r: .73, h: .33 });
    }
    // Finish below the sightline with a fan of low shoots instead of a new trunk.
    const tuft = seat(end, yaw - flip, .84, .84 * rise, .72);
    run.shrub.push({ matrix: tuft, tint: .95 });
    shadeVolumes.push({ x: end.x, y: tuft.elements[13] + .36, z: end.z, r: .74, h: .32 });
    mark(start.x, start.z, .83);
    mark(middle.x, middle.z, 1.04);
    mark(end.x, end.z, .87);
    patches.push(run);
  }
}

function pockets(ctx, trees, bushes, params, seed, shadeVolumes = []) {
  const grid = new Map(), patches = [], banks = new Map();
  const put = item => {
    const key = cell(item.x, item.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(item);
  };
  for (const tree of trees) put({ x: tree.x, z: tree.z, r: .37 * tree.sx, wooded: !tree.street, tree });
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
    if (patch.shrub.length < 2) continue;
    // Anchor full stands with one weathered face, flanked by the two
    // outside shrubs. The stone stays within their existing clearances.
    if (patch.shrub.length === 3) {
      const middle = patch.shrub[1].matrix, m = middle.elements;
      const x = m[12], z = m[14], width = .82 + .27 * rng();
      const stone = settle(ctx, x, z, start + .94 * rng(), width, 1.08 + .47 * rng(), .77 * width);
      patch.rock.push({ matrix: stone, tint: 1.02 + .21 * rng() });
      middle.scale(vec(1, .61, 1));
      banks.set(t, patch);
      const shadow = stone.clone().scale(vec(1.49, 1, 1.49));
      shadow.elements[13] += .028;
      patch.contact.push({ matrix: shadow });
    }
    patches.push(patch);
  }
  sideCover(ctx, trees, grid, params, seed, patches, shadeVolumes, banks);
  // Split the two shelves along the wooded saddle. Their broken ends
  // face the clearing. Keep the downhill faces out of the footpath.
  for (const ledge of [
    [
      [48.03, 134.12, .45, 3.48, 4.94, 2.24, .98],
      [51.17, 132.73, -.49, 2.77, 3.32, 2.04, 1.18],
      [52.53, 130.63, 2.78, 1.79, 2.37, 1.56, 1.1],
      [51.69, 134.18, 1.78, 1.4, 1.46, 1.22, .86],
    ],
    [
      [63.66, 96.54, -.31, 2.66, 2.81, 1.82, .97],
      [65.71, 94.99, .38, 1.92, 1.9, 1.52, 1.21],
      [65.77, 96.32, -2.52, 1.41, 1.11, 1.16, 1],
    ],
  ]) {
    const [x, z] = ledge[0];
    const patch = { x, z, ledge: [], contact: [] };
    for (const [px, pz, yaw, w, h, d, tint] of ledge) {
      if (ctx.slope(px, pz) > .28 || ctx.isWater(px, pz, w + 1) ||
          ctx.obstacle(px, pz, w, blockers, { walk: 5, corr: 2, bld: 2 }) ||
          ctx.roadDist(px, pz, 30)?.over < w + 2 ||
          trees.some(t => Math.hypot(t.x - px, t.z - pz) < w + .37 * t.sx)) continue;
      const matrix = settle(ctx, px, pz, yaw, w, h, d);
      patch.ledge.push({ matrix, tint });
      const shadow = matrix.clone().scale(vec(1.32, 1, 1.32));
      shadow.elements[13] += .028;
      patch.contact.push({ matrix: shadow });
      shadeVolumes.push({ x: px, z: pz, y: matrix.elements[13] + .39 * h, r: .43 * (w + d), h: .47 * h });
    }
    if (patch.ledge.length) patches.push(patch);
  }
  return patches;
}

// The terrain atlas supplies the sunward depth of each bough, but its
// ellipsoids cannot resolve the spaces between twigs. Bin the sprays along
// the same light axis once per stand. Only the uncovered portion transmits
// through the next overlapping spray. No camera transforms enter the bake.
function westTransmission(trees, sun) {
  const size = 256, span = 48, scale = size / span;
  const pixels = new Uint8Array(size * size).fill(255);
  const centre = vec();
  for (const t of trees) centre.add(t);
  centre.divideScalar(trees.length);
  const right = vec(-sun.z, 0, sun.x).normalize();
  const up = right.clone().cross(sun);
  const projection = new THREE.Matrix4().set(
    right.x / span, 0, right.z / span, .5 - centre.dot(right) / span,
    up.x / span, up.y / span, up.z / span, .5 - centre.dot(up) / span,
    0, 0, 0, 0, 0, 0, 0, 1);
  const p = vec(), transform = new THREE.Matrix4();
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  function stamp(sprays, matrix) {
    transform.multiplyMatrices(projection, matrix);
    const e = matrix.elements, area = Math.hypot(e[0], e[2]) * e[5];
    for (const { centre, area: surface } of sprays) {
      p.copy(centre).applyMatrix4(transform);
      const x = p.x * size - .5, y = p.y * size - .5;
      // Effective projected area after overlap within a single spray.
      const weight = .125 * surface * area * scale * scale;
      const left = Math.floor(x), top = Math.floor(y);
      if (left < 0 || top < 0 || left + 1 >= size || top + 1 >= size) continue;
      for (let j = top; j <= top + 1; j++) for (let i = left; i <= left + 1; i++) {
        const fraction = (1 - Math.abs(i - x)) * (1 - Math.abs(j - y));
        const k = i + size * j;
        pixels[k] = Math.round(pixels[k] * Math.exp(-weight * fraction));
      }
    }
  }
  return { stamp, pixels, size, span, u: centre.dot(right), v: centre.dot(up), uniforms: { uWestLight: { value: texture }, uWestProjection: { value: projection } } };
}

// The plateau is outside the station shadow camera. Read just the depth
// of the leaf clusters in the existing sun projection, without the ground
// shader's ambient wash. Keep the sky fill on shaded bark and leaf backs.
function westMaterial(gradientMap, aerial, transmission, name) {
  const material = makeMaterial({ gradientMap, aerial, name });
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'west-stand-sun';
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    const { uSwardProjection, uSwardDepth, uSwardShade } = aerial.island.terrain.material.uniforms;
    if (!uSwardDepth?.value) return;
    Object.assign(shader.uniforms, transmission.uniforms, { uSwardProjection, uSwardDepth, uSwardShade });
    if (material.side === THREE.FrontSide) {
      shader.uniforms.uNoiseTex = aerial.island.U.uNoiseTex;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRind;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRind = vec3(uv, position.y);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vRind;
          ${NOISE_TEX}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // The trunk, large limbs and root folds share one continuous grain scale.
          vec4 plate = ntex(vec2(97. * vRind.x, 82. * vRind.z) + 33. * vRind.y);
          vec4 split = ntex(vec2(245. * vRind.y, 132. * vRind.z) + 19. * plate.rg);
          vec4 chips = ntex(vec2(609. * vRind.x, 345. * vRind.z) + 29. * split.gb);
          float scab = .52 * plate.b + .32 * split.r + .16 * chips.a;
          float lip = smoothstep(.57, .605, scab);
          // A single circular projection stalls on two sides of the trunk.
          // Break the fissures there with the finer, perpendicular grain.
          float fissure = mix(split.g, chips.b, .31);
          float seam = abs(fissure - .47) + .081 * chips.r;
          float cut = 1. - smoothstep(.028, .059, seam);
          float edge = 1. - smoothstep(.007, .029, abs(seam - .069));
          float fibre = 1. + .58 * (split.b - .5) + .53 * (chips.g - .5);
          vec3 flecks = vec3(fibre - .47 * cut) + vec3(.34, .34, .24) * (lip + edge * chips.a);
          float cling = smoothstep(.598, .638, .64 * plate.a + .22 * split.a + .14 * chips.b);
          flecks *= mix(vec3(1.), vec3(.86, 1.26, .84), cling);
          float extent = dot(vRind.xy, vRind.xy) * (1. - smoothstep(6., 14., distance(vBkPos, cameraPosition)));
          diffuseColor.rgb *= mix(vec3(1.), flecks, extent);`);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform mat4 uWestProjection;
        uniform sampler2D uWestLight;
        uniform mat4 uSwardProjection;
        uniform sampler2D uSwardDepth;
        uniform float uSwardShade;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 groveCoord = (uSwardProjection * vec4(vBkPos, 1.0)).xyz;
        vec4 groveLayer = texture2D(uSwardDepth, groveCoord.xy);
        float gap = groveLayer.r / max(.001, groveLayer.g) - groveCoord.z;
        float cover = smoothstep(.002, .009, gap) * groveLayer.g;
        vec2 westUV = (uWestProjection * vec4(vBkPos, 1.0)).xy;
        float windowLight = smoothstep(.095, .66, texture2D(uWestLight, westUV).r);
        // A stores the openness of neighbouring rays in a 75 cm ring.
        // Hold the sky fill behind deep clusters, but spare exposed leaves
        // and narrow shafts of direct light in the same stand.
        float vault = cover * smoothstep(.006, .023, gap) * (1. - groveLayer.a);
        cover *= 1.0 - windowLight;
        float strength = uSwardShade * (1.0 - smoothstep(36., 55., distance(cameraPosition, vBkPos)));
        reflectedLight.directDiffuse *= mix(1.0, 0.35, cover * strength);
        reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(.86, .94, 1.03), cover * strength);
        float shelter = strength * smoothstep(.34, 1., uSwardShade)
                      * mix(cover, vault * (1. - .69 * windowLight), .52);
        reflectedLight.indirectDiffuse *= mix(vec3(1.), vec3(.58, .81, 1.12), shelter);
        reflectedLight.directDiffuse *= 1. - .28 * shelter;
        #if defined(DOUBLE_SIDED) && NUM_DIR_LIGHTS > 0
          // Sun through exposed leaf backs at the edge of a gap.
          float through = max(0., -dot(normal, directionalLights[0].direction));
          reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color
            * vec3(.50, .50, .22) * smoothstep(.08, .73, through) * (1.0 - .84 * cover) * strength * (1. - .64 * shelter);
        #elif NUM_DIR_LIGHTS > 0
          float facing = smoothstep(.18, .72, dot(normal, directionalLights[0].direction));
          // Low sun already supplies the strong amber side light.
          float highSun = smoothstep(.18, .52, uSunDir.y);
          reflectedLight.directDiffuse *= mix(vec3(1.), vec3(1.45, 1.26, 1.08), facing * windowLight * highSun * strength);
        #endif`);
  };
  return material;
}

// Ease a side branch out of its parent, leaving the outer segment and
// all its bud positions fixed. The first ring is buried inside the stem.
function branchCollar(mesh, base, elbow, tail, root, radius, widths, tone) {
  const axis = elbow.clone().sub(base);
  const bow = vec(-axis.z, 0, axis.x).multiplyScalar(.18);
  const upper = elbow.clone().sub(tail[0]).setLength(.32 * axis.length());
  const curve = new THREE.CubicBezierCurve3(base,
    base.clone().lerp(elbow, .26).add(bow).add(vec(0, .07, 0)),
    elbow.clone().add(upper), elbow);
  const path = curve.getPoints(6);
  const flare = [root, radius * 1.24, radius * 1.33, radius * 1.12,
    radius, .5 * (radius + widths[0]), ...widths];
  saplingShoot(mesh, [...path, ...tail], flare, 12, (p, outward, width, angle) => {
    const along = p.distanceTo(base);
    const grain = angle + .18 * Math.sin(9 * along + angle);
    const ridge = Math.sin(4 * grain + 5 * along);
    const light = 1 + .19 * ridge + .13 * Math.sin(21 * along - 3 * angle) + .18 * outward.y;
    const bark = mix(tone, [.142, .083, .052], THREE.MathUtils.smoothstep(along, .15, .67));
    return [p.clone().addScaledVector(outward, width * (1 + .071 * ridge)),
      bark.map(c => c * light), true, grain];
  });
}

// The two banks reach the saddle at different heights. First point of
// each curve is inside a westStand trunk, measured at its planted joint.
// All additions share the verge wood and leaf draws.
function saddleBoughs(ctx, wood, leaves, foot, sprays) {
  const rng = rngFrom(9357);
  const bark = (p, n, r, a) => {
    const angle = a + .086 * Math.sin(4 * p.y + 3 * a);
    const rib = Math.cos(5 * angle + 3 * p.y);
    const light = .97 + .21 * rib + .15 * Math.cos(7 * p.z + 5 * angle);
    const tone = mix([.069, .049, .044], [.24, .14, .073], .48 + .44 * n.y);
    return [p.clone().addScaledVector(n, r * (1 + .057 * rib)), tone.map(c => c * light), true, angle];
  };
  // X, Z, fork height above ground, followed by X / lift / Z offsets
  // from the foot. Keep the last bearing on each side above the path.
  for (const [x, z, y, points] of [
    [-341.2, -512.95, 2.425, [
      [-.008, 0, -.025], [.04, .37, .37], [-.06, .65, .97], [.07, .76, 1.51],
      [.47, 1.05, 1.94], [.86, 1.15, 2.18], [1.19, 1.28, 2.58],
    ]],
    [-336.6, -517.1, 2.954, [
      [-.253, 0, -.145], [-.33, .46, .51], [-.67, .73, 1.27], [-.82, .99, 2.49],
      [-.46, 1.28, 3.22], [-.48, 1.23, 4.15], [-.79, 1.53, 4.94],
    ]],
    [-338, -502.6, 2.954, [
      [.143, 0, -.208], [.06, .45, -.93], [.29, .96, -1.87], [.18, 1.25, -2.93],
      [-.14, 1.29, -3.74], [-.47, 1.74, -4.62], [-.74, 1.85, -5.36],
    ]],
    [-344.6, -515.4, 3.075, [
      [.421, 0, -.335], [.82, .41, .21], [.88, .46, 1.02], [1.06, .66, 1.64],
      [1.34, .65, 2.13], [1.83, .98, 2.52], [1.99, 1.11, 3.13],
    ]],
    // Lower forks on the meadow side. Start at the trunk sockets,
    // splay along the banks and leave a skylight above the bend.
    [-336.6, -517.1, 2.098, [
      [-.014, 0, -.369], [.19, .52, .49], [.99, .93, 1.57], [1.42, 1.49, 2.55],
      [2.15, 1.33, 3.67], [2.39, 1.72, 4.55], [2.83, 1.45, 5.36],
    ]],
    [-326.4, -520.8, 2.346, [
      [.023, 0, .066], [-.24, .57, 1.01], [-.92, .96, 2.11], [-1.21, 1.16, 3.39],
      [-1.38, 1.62, 4.11], [-1.39, 1.74, 5.34], [-1.11, 1.96, 6.06],
    ]],
    [-338, -502.6, 2.098, [
      [-.007, 0, .048], [.49, .44, -.64], [1.38, .98, -1.52], [2.42, 1.04, -1.87],
      [3.07, 1.49, -2.93], [3.91, 1.71, -3.21], [4.35, 1.92, -4.13],
    ]],
  ]) {
    const base = vec(x, ctx.groundY(x, z) + y, z);
    const path = points.map(p => vec(...p).add(base));
    const curve = new THREE.CatmullRomCurve3(path);
    const widths = [.085, .121, .093, .074, .052, .033, .009];
    const main = curve.getPoints(24);
    const taper = main.map((_, i) => {
      const j = Math.min(5, i >> 2);
      return THREE.MathUtils.lerp(widths[j], widths[j + 1], i / 4 - j);
    });
    saplingShoot(wood, [...main, path[6].clone().lerp(path[5], -.08)], [...taper, 0], 13, bark);
    for (let j = 0; j < 7; ++j) {
      const k = [8, 11, 14, 16, 19, 22, 24][j], start = main[k];
      const axis = curve.getTangent(k / 24);
      const heading = Math.atan2(axis.z, axis.x) + (j % 2 ? 1 : -1) * (.64 + .77 * rng());
      const reach = .56 + .57 * rng();
      const elbow = start.clone().addScaledVector(ring(heading + .23), reach * .43);
      elbow.y += .15 + .19 * rng();
      const tip = start.clone().addScaledVector(ring(heading), reach);
      const rise = j % 3 === 1 ? -.08 : .24 + rng() * .36;
      const overTrail = Math.abs(tip.z + 510) < 2.1;
      tip.y += overTrail ? Math.max(.38, rise) : rise;
      const fork = elbow.clone().lerp(tip, .49).add(vec(.061, .06, -.031));
      saplingShoot(wood, [start, elbow, fork, tip, tip.clone().lerp(fork, -.19)],
        [Math.min(.036, taper[k] * .8), .026, .019, .01, 0], 7, bark);
      // Each leaf fan rides a twig. Stagger the long drooping ones so
      // sunlight passes between the layers, including under the leader.
      for (let n = 0; n < 12; ++n) {
        const a = heading + n * 2.4 + rng() * .43;
        const node = n < 3 ? elbow : n < 7 ? fork : tip;
        const along = ring(a), side = ring(a + Math.PI / 2);
        const len = .26 + .38 * rng();
        const hang = n % 5 === 1 ? .38 + .32 * rng() : .46 * rng() - .21;
        const drop = overTrail ? Math.min(hang, node.y - ctx.groundY(node.x, node.z) - 3.35) : hang;
        const end = node.clone().addScaledVector(along, len);
        end.y -= drop;
        const knee = node.clone().lerp(end, .51).addScaledVector(side, .07);
        knee.y += .12;
        saplingShoot(wood, [node, knee, end], [.009, .006, 0], 4);
        let area = 0;
        const centre = vec();
        for (let l = 0; l < 10; ++l) {
          const bud = l < 4 ? node.clone().lerp(knee, .22 + .2 * l) : knee.clone().lerp(end, (l - 3) / 6);
          const length = .122 + .115 * rng();
          const blade = ring(a + (l % 2 ? 1 : -1) * (.43 + 1.19 * rng())).multiplyScalar(length);
          blade.y = .088 * rng() - .058 - .19 * drop - .044 * (l / 9);
          const width = .034 + .03 * rng();
          const lit = THREE.MathUtils.clamp(.25 + (bud.y - node.y) * .92 + .19 * Math.cos(a) + rng() * .39, .04, .96);
          saplingLeaf(leaves, bud, blade, width, mix([.017, .072, .055], [.356, .539, .056], lit));
          centre.add(bud).addScaledVector(blade, .5);
          area += 1.21 * width * blade.length();
        }
        centre.multiplyScalar(.1).sub(foot);
        sprays.push({ centre, area, r: len * .44 + .13, h: .155 + .42 * Math.abs(drop) });
      }
    }
  }
}

// Extend the existing flares up to the live fork. The crests lean and
// taper independently, leaving the original grooved stem between them.
// Heights below the fork follow the first three rings of canopy D.
function vergeButtress(ctx, t, socket, arm) {
  const angles = [], mesh = surface(true, angles), foot = vec(t.x, t.y, t.z);
  const transform = (x, y, z) => vec(t.sx * x, t.sy * y, t.sx * z)
    .applyAxisAngle(vec(0, 1, 0), t.yaw).add(foot);
  const knee = transform(-.03, .5, .05), shoulder = transform(-.2, 1.65, .11);
  const high = transform(-.22, 3.1, -.2);
  const roots = [[1.73, 1.35, .88], [2.48, 2.02, 1.04], [3.17, 1.58, .87],
    [3.79, 2.49, .99], [4.68, 1.27, .81], [5.92, 1.86, .94]];
  const bark = [.284, .156, .111], moss = [.077, .123, .048];
  for (const [angle, height, reach] of roots) {
    const toe = foot.clone().addScaledVector(ring(angle - .19), reach);
    const buried = ctx.groundY(toe.x, toe.z) - t.y - .22;
    let previous;
    for (let j = 0; j <= 26; ++j) {
      const a = j / 26, y = buried + (t.sy * height - buried) * a;
      const h = y / t.sy;
      const base = h < .5 ? foot.clone().lerp(knee, h * 2) : h < 1.65
        ? knee.clone().lerp(shoulder, (h - .5) / 1.15) : shoulder.clone().lerp(high, (h - 1.65) / 1.45);
      const r = t.sx * (h < .5 ? .342 - h * .214 : .235 - .037 * Math.min(h - .5, 1.15) - .018 * Math.max(0, h - 1.65));
      const flare = Math.max(0, 1 - y / .98) ** 2;
      const axis = angle + .19 * Math.sin(4 * h + angle) - .19 * flare
        + .066 * Math.cos(9 * h + 3 * angle) + .031 * Math.sin(16 * h + angle);
      const rise = (.14 + .06 * Math.cos(h * 6 + angle)) * (1 - a) + .34 * reach * flare;
      const seam = .10 * Math.sin(11 * h + 3 * angle), open = .5 + .5 * Math.cos(7 * angle - 15 * h);
      const row = [];
      for (const [u, rib, tone] of [[-1, -.9, .74], [-.63, .43, .92], [-.29 + seam, .73, 1.11],
        [-.12 + seam, .67 - .33 * open, .86 - .42 * open], [.02 + seam, .84, 1.08 + .21 * open],
        [.29, 1, 1.08], [.46, .77, .79], [.72, .44, .95], [1, -.9, .7]]) {
        const width = .36 - .18 * a + .067 * Math.cos(4.3 * h + angle);
        const dir = ring(axis + u * width);
        const depth = r + rib * rise - .083 * (a ** 7 + Math.abs(u) ** 4);
        const p = base.clone().addScaledVector(dir, depth);
        const green = y < .8 + .32 * Math.sin(4 * angle) && Math.sin(7 * angle + 11 * h + u * 2) > -.18;
        const plate = Math.sin(27 * h + 9 * u + 4 * angle);
        const light = tone * (.94 + .18 * Math.cos(angle + 5.8 * h + u) + .18 * plate) * (1 - .4 * flare);
        row.push([p, (green ? moss : bark).map(c => c * light), false, axis + u * width]);
      }
      if (previous) for (let i = 1; i < row.length; ++i) {
        mesh.triangle(previous[i - 1], row[i - 1], previous[i]);
        mesh.triangle(row[i - 1], row[i], previous[i]);
      }
      previous = row;
    }
  }
  // The limb is narrower than the old trunk. Carry a curved heel from
  // below the socket up its underside to the first elbow of the fork.
  const throat = vec(.38, .27, .05).applyMatrix4(arm);
  const bend = vec(.87, .43, -.14).applyMatrix4(arm);
  const start = knee.clone().lerp(socket, .58);
  saplingShoot(mesh, [start, start.clone().lerp(socket, .55).add(vec(-.12, 0, .14)),
    socket.clone().lerp(throat, .44).add(vec(-.086, -.12, 0)), throat, bend],
  [.152, .183, .152, .09, 0], 12);
  // The opposite leader emerges from inside the bole below the live fork.
  // Only the outer shoots turn over the path, well above the walking line.
  const point = (x, y, z) => foot.clone().add(vec(x, y, z));
  // Run the collar along the bole before lifting the fork away. The low
  // ridges emerge individually and continue up the sloping limb.
  const spine = [point(.022, .47, -.29), point(.038, 1.14, -.297), point(.11, 1.76, -.34),
    point(.19, 2.34, -.45), point(.34, 2.86, -.64), point(.38, 3.17, -.99),
    point(.52, 3.46, -1.28), point(.74, 3.94, -1.48), point(.99, 4.18, -1.63)];
  const curve = new THREE.CatmullRomCurve3(spine);
  const widths = [.076, .148, .175, .182, .155, .115, .081, .046, .019];
  const leader = curve.getPoints(48);
  saplingShoot(mesh, [...leader, point(1.08, 4.26, -1.7)], [...leader.map((_, i) => {
    const a = Math.min(7, Math.floor(i / 6));
    return THREE.MathUtils.lerp(widths[a], widths[a + 1], i / 6 - a);
  }), 0], 36, (centre, outward, radius, angle) => {
    const y = centre.y - foot.y;
    const grain = angle + .12 * Math.sin(y * 3.7 + angle) + .042 * Math.cos(y * 9 - 3 * angle);
    const ridge = Math.sin(7 * grain + .62 * Math.cos(y * 5 + angle));
    const split = Math.max(0, Math.cos(12 * grain - y * 2.3)) ** 3;
    const plate = Math.sin(13 * y + 5 * angle) * Math.cos(4 * grain - y);
    const depth = radius * (1 + .051 * ridge - .054 * split + .026 * plate);
    const seam = THREE.MathUtils.smoothstep(y, .9, 1.63);
    const light = 1.11 - .11 * seam + (.44 + .56 * seam) * (.19 * ridge + .14 * plate - .35 * split) + .21 * outward.y;
    const tone = mix([.339, .182, .128], [.14, .087, .052], THREE.MathUtils.smoothstep(y, 2.24, 3.93));
    return [centre.clone().addScaledVector(outward, depth), tone.map(c => c * light), true, grain];
  });
  // Each crownlet has a bare basal length and a few pairs of terminal
  // shoots. Their open gaps and projected areas also enter the sun bake.
  const leaves = surface(true), sprays = [], rng = rngFrom(889);
  for (const [i, x, y, z, size] of [
    [4, -.64, 3.72, -.97, .60], [5, .11, 3.56, -2.14, .47],
    [6, 1.55, 3.89, -1.19, .54], [7, .53, 4.62, -1.32, .49],
    [8, 1.41, 4.34, -2.03, .55],
  ]) {
    const base = spine[i], tip = point(x, y, z);
    const elbow = base.clone().lerp(tip, .46).add(vec(-.06, .16, .035));
    const bud = elbow.clone().lerp(tip, .68);
    branchCollar(mesh, base, elbow, [bud, tip, tip.clone().add(vec(.05, .05, -.03))],
      .57 * Math.min(.063, widths[i]), .074 - .005 * i, [.035, .021, .013, 0], [.311, .159, .103]);
    let area = 0;
    for (let k = 0; k < 7; ++k) {
      const a = 2.4 * k + i, axis = ring(a), across = ring(a + Math.PI / 2);
      const foot = k < 3 ? bud : tip;
      const end = tip.clone().addScaledVector(axis, size * (.57 + .39 * rng()));
      end.y += size * (.46 * Math.sin(a * 2.6) + .18 * rng());
      const arch = foot.clone().lerp(end, .46).add(vec(0, .08, 0));
      saplingShoot(mesh, [foot, arch, end], [.012, .008, 0]);
      for (let j = 0; j < 7; ++j) {
        const from = j < 2 ? foot.clone().lerp(arch, .32 + .41 * j) : arch.clone().lerp(end, (j - 2) / 4);
        const shoot = axis.clone().multiplyScalar(.11 + .16 * rng())
          .addScaledVector(across, (j % 2 ? 1 : -1) * (.12 + .097 * rng()));
        shoot.y = .11 * Math.cos(3 * a) + .14 * rng() - .029 * j;
        const width = .041 + .035 * rng();
        const value = THREE.MathUtils.clamp(.42 + .69 * (end.y - tip.y) + .24 * rng(), .1, .93);
        saplingLeaf(leaves, from, shoot, width, mix([.027, .104, .058], [.324, .519, .078], value));
        area += width * shoot.length() * 1.21;
      }
    }
    sprays.push({ centre: tip.clone().sub(foot), area, r: size, h: size * .63 });
  }
  saddleBoughs(ctx, mesh, leaves, foot, sprays);
  const g = mesh.geometry().translate(-t.x, -t.y, -t.z);
  const pos = g.attributes.position;
  const grain = new THREE.BufferAttribute(new Int16Array(pos.count * 2), 2, true);
  for (let i = 0; i < pos.count; ++i) {
    const angle = angles[i] ?? Math.atan2(pos.getZ(i), pos.getX(i));
    grain.setXY(i, .98 * Math.cos(angle), .98 * Math.sin(angle));
  }
  return { buttress: g.setAttribute('uv', grain), tips: leaves.geometry().translate(-t.x, -t.y, -t.z), sprays };
}


// Catches of light sit along the outer shoots. Each shoot grows from
// one of the actual branch joints, and also supplies one shadow sample.
function bankSapling() {
  const mesh = surface(true), rng = rngFrom(9017), sprays = [];
  const stem = [vec(0, -.16, 0), vec(-.024, .043, .006), vec(-.052, .18, .02),
    vec(-.095, .34, .033), vec(.008, .61, -.024), vec(.146, .98, -.107)];
  saplingStem(mesh, stem, true);
  const shade = [.023, .078, .064], green = [.099, .228, .079], sun = [.436, .533, .102];
  underwood.forEach(([x, y, z, r, h], tier) => {
    const start = stem[[3, 5, 4][tier]], centre = vec(x, y, z);
    const knee = start.clone().lerp(centre, .55);
    knee.y += tier === 1 ? -.092 : .14;
    // Take the top shoot through the open last ring of the stem.
    const socket = tier === 1 ? start.clone().lerp(stem[4], .18) : start;
    branchCollar(mesh, socket, knee, [centre, centre.clone().add(vec(.03, .08, .02))],
      .021, .045, [.036, .024, 0], [.157, .088, .063]);
    let joint;
    for (let j = 0; j < 15; ++j) {
      const group = Math.floor(j / 3), forkIndex = j % 3;
      const a = group * 2.4 + tier + (forkIndex - 1) * .55 + .28 * rng(), out = ring(a);
      const len = r * (.33 + .55 * rng()), droop = j % 4 === 1;
      if (!forkIndex) {
        const root = knee.clone().lerp(centre, .46 + .46 * rng());
        joint = root.clone().lerp(centre, .6).addScaledVector(ring(a + .47), r * (.2 + .08 * rng()));
        joint.y += h * (.14 + .21 * rng());
        saplingShoot(mesh, [root, root.clone().lerp(joint, .42).add(vec(.024, .033, .036)), joint,
          joint.clone().addScaledVector(out, .04)], [.022, .019, .011, 0], 6);
      }
      const base = joint;
      const end = centre.clone().addScaledVector(out, len);
      end.y += h * (1.13 - len / r + .54 * rng() - (droop ? .59 : 0));
      const bend = base.clone().lerp(end, .48);
      bend.addScaledVector(ring(a + 1.57), .095 * (rng() - .5));
      bend.y += .032 + .067 * rng();
      saplingShoot(mesh, [base, bend, end, end.clone().addScaledVector(out, .041)],
        [.011, .008, .004, 0]);
      for (let k = -1; k <= 1; ++k) {
        const fork = bend.clone().lerp(end, k ? .19 + .51 * rng() : .96);
        const yaw = a + k * (.67 + .47 * rng());
        const tip = fork.clone().addScaledVector(ring(yaw), .17 + .115 * rng());
        tip.y += .058 + .164 * rng() - (droop ? .267 : 0);
        twig(mesh, fork, tip, .007, .002);
        const light = (tip.y - y) / h + (tier === 1 ? .11 : -.13) + .31 * (rng() - .5);
        const colour = light < .1 ? mix(shade, green, rng() * .53) : mix(green, sun, Math.min(.88, .68 * light));
        let area = 0;
        for (let i = 0; i < 11; ++i) {
          const t = (i + 1) / 11, bud = fork.clone().lerp(tip, t);
          const angle = yaw + (i % 2 ? 1 : -1) * (.41 + rng() * 1.18);
          const blade = ring(angle).multiplyScalar(.094 + .083 * rng());
          blade.y = .095 * t - .102 * rng() - (droop ? .101 : 0);
          const width = .036 + .022 * rng();
          const tone = .49 + .43 * t + .27 * rng();
          const tint = colour.map(c => c * tone);
          saplingLeaf(mesh, bud, blade, width, tint);
          area += 1.22 * width * blade.length();
        }
        sprays.push({ centre: fork.clone().lerp(tip, .71), area });
      }
    }
  });
  return { geometry: mesh.geometry(), sprays };
}

// West plateau. The gap between the two stands follows the existing
// walkable saddle. Keep the branch geometry continuous through the clearing.
function westStand(ctx, root, gradientMap, aerial, patches, shadeVolumes) {
  const trees = [
    [-349, -512.55, 1.57, 1.21, .91, .93],
    [-351.7, -517.2, -.4, .92, 1.22, .8],
    [-354.5, -506.4, .84, 1.35, 1.2, .84],
    [-346.1, -504.7, -1.33, 1.11, .79, 1.07],
    [-344.6, -515.4, 3.04, 1.27, .98, 1.04],
    [-341.2, -512.95, .88, .7, .78, .87],
    [-350.7, -503.8, 2.74, .84, 1.19, .89],
    [-345.1, -520.7, -.9, .97, 1.17, .94],
    [-340.2, -519.8, .37, 1.32, 1.31, .96],
    [-338, -502.6, .27, .79, .8, 1.1],
    [-336.6, -517.1, -1.89, .85, .8, 1.16],
    [-326.4, -520.8, .74, 1.14, .89, .94],
    [-328.3, -501, 2.64, 1.03, 1.03, 1.08],
  ].map(([x, z, yaw, sx, sy, tr]) => ({ x, z, yaw, sx, sy, tr, y: ctx.groundY(x, z) - .11 }));
  const transmission = westTransmission(trees, aerial.island.U.uSunDir.value);
  const wood = westMaterial(gradientMap, aerial, transmission, 'vegetation-west-wood');
  const leaf = westMaterial(gradientMap, aerial, transmission, 'vegetation-west-leaf');
  wood.addEventListener('dispose', () => transmission.uniforms.uWestLight.value.dispose());
  leaf.side = THREE.DoubleSide;
  const obstacles = [], matrix = new THREE.Matrix4();
  let triangles = 0, drawCalls = 0;
  const verge = patches.find(p => p.buttress);
  if (verge) {
    const geometry = verge.buttress;
    const items = [{ x: verge.x, y: verge.y, z: verge.z }];
    root.add(makeBatch({ name: 'vegetation-west-buttress', model: { geometry }, material: wood, items }));
    const tips = makeBatch({ name: 'vegetation-west-leader', model: { geometry: verge.tips }, material: leaf, items });
    root.add(tips);
    tips.getMatrixAt(0, matrix);
    transmission.stamp(verge.sprays, matrix);
    for (const { centre, r, h } of verge.sprays) {
      const { x, y, z } = centre.clone().applyMatrix4(matrix);
      shadeVolumes.push({ x, y, z, r, h });
    }
    triangles += (geometry.index.count + verge.tips.index.count) / 3;
    drawCalls += 2;
  }
  for (const seed of [63, 1]) {
    const model = groveTree(seed);
    const variant = trees.filter((_, i) => i % 2 === (seed === 63 ? 0 : 1));
    triangles += variant.length * (model.wood.index.count + model.leaves.index.count) / 3;
    for (const items of [variant.filter(t => t.x < -339), variant.filter(t => t.x >= -339)]) {
      const trunk = makeBatch({ name: 'vegetation-west-tree', model: { geometry: model.wood }, material: wood, items });
      const crown = makeBatch({ name: 'vegetation-west-crown', model: { geometry: model.leaves }, material: leaf, items });
      root.add(trunk, crown);
      drawCalls += 2;
      items.forEach((tree, i) => {
        trunk.getMatrixAt(i, matrix);
        transmission.stamp(model.sprays, matrix);
        const fans = [];
        obstacles.push({ x: tree.x, z: tree.z, r: .59 * tree.sx, h: 4 * tree.sy, fans });
        for (const { centre, r, h } of model.fans) {
          const { x, y, z } = centre.clone().applyMatrix4(matrix);
          const fan = { x, y, z, r: r * tree.sx, h: h * tree.sy };
          fans.push(fan);
          shadeVolumes.push(fan);
        }
      });
    }
  }

  function shelter(matrix, width, height) {
    const fans = underwood.map(([a, b, c, r, h]) => {
      const centre = vec(a, b, c).applyMatrix4(matrix);
      return { x: centre.x, y: centre.y, z: centre.z, r: r * width, h: h * height };
    });
    shadeVolumes.push(...fans);
    const { x, z } = vec(0, 0, 0).applyMatrix4(matrix);
    obstacles.push({ x, z, r: .135 * width, h: height, fans });
  }

  // Fracture runs across the bank, alternating exposed faces with bracken.
  const rng = rngFrom(5174);
  for (const [x, z, span, rise, yaw, leader] of [
    [-352.2, -512.65, 1.46, .63, .42], [-348, -513.1, 1.72, 1.24, -.34],
    [-346.5, -513.4, .88, .82, 1], [-351.4, -505.9, 2.18, 1.38, -.67],
    [-347.2, -506.8, 1.14, .88, .48], [-343.8, -507.6, .8, .51, .87],
    [-342, -514, 1.73, 1.17, 1.5], [-339.1, -505.4, 1.45, .96, -.62],
    [-334.5, -515, 1.2, .42, .6, [1.14, 1.46]], [-329.6, -505, .95, .46, .23, [1.23, 1.31]],
    [-325.7, -514, 1.5, .91, .94, [.94, 1.07]], [-321.3, -506.4, 1.04, .65, -1.21],
  ]) {
    const patch = { x, z, rock: [], shrub: [], chip: [], fern: [], contact: [] };
    function anchor(key, px, pz, angle, w, h, d) {
      const matrix = settle(ctx, px, pz, angle, w, h, d);
      const tint = .8 + rng() * .35;
      if (leader && key === 'shrub' && !patch.sapling) {
        // One taller shoot above each exposed bank, at the original root.
        const [width, height] = leader;
        const stem = settle(ctx, px, pz, angle, width, height, width);
        patch.sapling = [{ matrix: stem, tint }];
        shelter(stem, width, height);
      } else {
        patch[key].push({ matrix, tint });
      }
      if (key === 'chip') return;
      const shadow = matrix.clone().scale(vec(1.32, 1, 1.32));
      shadow.elements[13] += .028;
      patch.contact.push({ matrix: shadow });
      if (key === 'rock') {
        shadeVolumes.push({ x: px, z: pz, y: matrix.elements[13] + .34 * h, r: .46 * (w + d), h: .48 * h });
        obstacles.push({ x: px, z: pz, r: .48 * w, h });
      }
    }
    anchor('rock', x, z, yaw, span, rise, .74 * span);
    const side = Math.sign(z + 510);
    for (let i = 0; i < 18; ++i) {
      const angle = TAU * rng();
      const px = x + Math.cos(angle) * (span * .59 + rng());
      const pz = z + Math.sin(angle) * (.41 * span + rng());
      if (Math.abs(pz + 510) < 1.42) continue;
      const big = i < 4 && (pz - z) * side > -.23;
      const key = big ? 'shrub' : i % 3 ? 'fern' : 'chip';
      const w = (big ? 1.05 : i % 3 ? .58 : .24) * (.68 + .8 * rng());
      anchor(key, px, pz, angle, w, w * (.64 + .31 * rng()), .81 * w);
    }
    patches.push(patch);
  }
  // Stagger the banks. The higher ledge stops short of the open meadow
  // and the lower return leaves a gap towards the water on the right.
  for (const [x, z, yaw, width, height, depth, tint] of [
    [-346.2, -515.1, -.18, 1.98, 2.66, 1.27, .83],
    [-345.3, -513.78, .65, 1.32, 1.87, 1.15, .91],
    [-343.84, -514.55, 2.3, 1.05, 1.26, .95, .99],
    [-344.74, -506.03, -1.27, 1.63, 2.05, 1.31, .9],
    [-345.82, -506.83, 2.1, .95, 1.4, .92, .82],
  ]) {
    const matrix = settle(ctx, x, z, yaw, width, height, depth);
    const shadow = matrix.clone().scale(vec(1.32, 1, 1.32));
    shadow.elements[13] += .028;
    patches.push({ x, z, bank: [{ matrix, tint }], contact: [{ matrix: shadow }] });
    shadeVolumes.push({ x, z, y: matrix.elements[13] + .39 * height, r: .43 * (width + depth), h: .47 * height });
    obstacles.push({ x, z, r: .86 * depth, h: height, fans: [] });
  }
  const sapling = bankSapling(), clumps = [];
  // Sheltered saplings use the same crown centres for the camera and
  // the sun. Keep the root collars outside the winding trail.
  for (const [x, z, yaw, width, height, tint] of [
    [-352.6, -514.7, .78, 1.39, 1.64, .86],
    [-350.8, -513.82, -2.7, 1.11, 1.04, .8],
    [-347.85, -514.04, -2.25, 1.42, 1.51, .94],
    [-344.03, -512.94, .56, .93, .91, .95],
    [-342.35, -514.88, 2.2, 1.31, 1.47, .78],
    [-339.2, -513.66, -1.67, 1.16, 1.05, 1.08],
    [-352.84, -505.05, 1.47, 1.3, 1.37, .83],
    [-349.04, -506.67, 2.61, 1.22, 1.32, .84],
    [-346.4, -505.72, -.65, 1.07, 1.75, .92],
    [-343.51, -506.53, 1.29, 1.1, 1.27, 1.04],
    [-341.09, -506.75, -2.71, 1.04, .99, .87],
  ]) {
    const matrix = settle(ctx, x, z, yaw, width, height, width);
    clumps.push({ matrix, tint });
    transmission.stamp(sapling.sprays, matrix);
    shelter(matrix, width, height);
  }
  root.add(makeBatch({ name: 'vegetation-west-sapling', model: sapling, material: leaf, items: clumps }));
  triangles += clumps.length * sapling.geometry.index.count / 3;
  drawCalls++;
  // Partially buried chips collect at the edge of the tread.
  const ground = groundFor(ctx.groundY, ctx.terrain.cell);
  const gravel = { x: -335, z: -510, chip: [] };
  for (let i = 0; i < 74; ++i) {
    const cx = -355 + 38 * rng(), side = rng() < .5 ? -1 : 1;
    const cz = -510 + .38 * Math.sin(.46 * (cx + 335)) - .26 * Math.cos(.74 * (cx + 335));
    const edge = side * (.14 + .43 * rng());
    for (let j = 0; j < 5; ++j) {
      const x = cx + (rng() - .5) * .84, z = cz + edge + (rng() - .5) * .36;
      const w = .034 + .106 * rng() ** 2;
      const matrix = settle(ctx, x, z, TAU * rng(), w, w * .25, .68 * w);
      matrix.elements[13] = ground(x, z) - .035 * w;
      gravel.chip.push({ matrix, tint: .94 + rng() * .67, tr: 1.22 });
    }
  }
  patches.push(gravel);
  // The same broken stone reaches just under the shallow wash. Small
  // scatter only, so a step cannot be stopped by the verge of the beach.
  const shore = { x: -214, z: -488, pebble: [] };
  for (let i = 0; i < 36; ++i) {
    const cx = -218 + 9 * rng(), cz = -487.7 + 2.9 * (rng() - .5);
    for (let j = 0; j < 9; ++j) {
      const x = cx + (rng() - .5) * 1.28, z = cz + (rng() - .5) * .68;
      const w = .027 + .13 * rng() ** 3;
      const matrix = settle(ctx, x, z, TAU * rng(), w, w * .36, w * .66);
      matrix.elements[13] = ground(x, z) - .055 * w;
      shore.pebble.push({ matrix, tint: 1.07 + rng() * .75, tr: 1.1 });
    }
  }
  // Eroded banks leave short shelves with open breaks between them.
  for (const [cx, z, width] of [
    [-217.3, -490.1, .52], [-216.62, -489.84, .32], [-216.08, -489.18, .26],
    [-215.43, -488.48, .39], [-214.94, -488.34, .19], [-214.1, -487.6, .37],
  ]) {
    for (let i = 0; i < 15; i++) {
      const x = cx + (rng() - .5) * width * 1.8;
      const pz = z + (x - cx) * .81 + (rng() - .5) * .33;
      const w = width * (i ? .12 + rng() * .31 : .63);
      const matrix = settle(ctx, x, pz, -.89 + 1.14 * rng(), w, .39 * w, .74 * w);
      matrix.elements[13] = ground(x, pz) - .054 * w;
      shore.pebble.push({ matrix, tint: .78 + rng() * .85, tr: .93 });
    }
  }
  patches.push(shore);
  return { obstacles, triangles, drawCalls, transmission };
}

// Water-worn shingle. Bake the darker contact edge and the faint warm
// grazing light into the shared rounded stone before instancing.
function riverPebble() {
  const geometry = new THREE.IcosahedronGeometry(.5, 1);
  const p = geometry.attributes.position;
  const color = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const shoulder = Math.sin(x * 7 + z * 4 + y * 3);
    const gain = (.34 + .66 * Math.min(1, Math.max(0, y * 2.4 + .24))) * (1 + .13 * shoulder);
    color.push(.174 * gain, .16 * gain, .145 * gain);
    p.setXYZ(i, x * (1 + .11 * shoulder), y * (.82 + .09 * shoulder), z * (1 + .16 * x));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  return geometry;
}

// Compact nearby patches in place, without per-frame mesh creation or sorting.
export function createGroveFloor({ ctx, trees, bushes, params, seed, root, gradientMap, aerial }) {
  const shadeVolumes = [];
  const patches = pockets(ctx, trees, bushes, params, seed, shadeVolumes);
  const west = westStand(ctx, root, gradientMap, aerial, patches, shadeVolumes);
  for (const t of trees) {
    if (Math.abs(t.x + 337) < 25 && Math.abs(t.z + 510) < 10) {
      west.obstacles.push({ x: t.x, z: t.z, r: .6, h: 5 });
    }
  }
  // Stagger the understorey across the feet of the taller groups.
  for (const [x, z, yaw, width, height] of [
    [1026, 555, 1, 2.3, 1.53], [1028.6, 554, 4, 1.78, 1.16], [1033, 555, 2, 1.72, .83],
    [1067, 548, 3, 2.1, 1.47], [1069, 547, 5, 1.54, 1.05], [1076, 547, 1, 2.38, 1.63],
    [1079, 546, 3, 1.69, .94], [1047, 533, 4, 2.57, 1.73],
    [167, -1233, 4, 1.43, .95], [168.5, -1234, 1, 1.08, .63],
    [193, -1237, 2, 1.26, .84], [197, -1236, 5, 1.61, .91],
  ]) {
    const matrix = settle(ctx, x, z, yaw, width, height, .8 * width);
    patches.push({ x, z, shrub: [{ matrix, tint: .89 }] });
  }
  // Low shoulders at the breaks in the drifts. Keep the collision footprint
  // circular like the stone base and pitch each slab with the local slope.
  for (const [x, z, yaw, radius, height, tint] of [
    [1036, 569, .4, 1.33, 1.64, .94], [1037.5, 569.3, 2, .76, .71, 1.08],
    [1034.5, 568, 4, 1.02, 1.21, .83],
    [1053.4, 562.1, 2.4, 1.08, 1.13, 1], [1052.2, 562.5, .3, .62, .58, .89],
    [1065, 547.5, 3, 1.82, 2.27, .93], [1063, 548, .6, 1.14, 1.09, .84],
    [1066.8, 549, 5, .97, .78, 1.04],
    [1046, 535, 1, 2.4, 2.8, .87], [1049, 534, 4, 1.68, 1.57, .98],
    [171.5, -1231, 1, .94, 1.03, .88], [172.6, -1230.7, 4, .54, .52, .99],
    [190.6, -1234, 3, 1.21, 1.16, .92], [189.2, -1234.4, .5, .68, .59, .84],
  ]) {
    const matrix = settle(ctx, x, z, yaw, radius, height, radius);
    const shadow = matrix.clone().scale(vec(1.32, 1, 1.32));
    shadow.elements[13] += .028;
    patches.push({ x, z, rock: [{ matrix, tint }], contact: [{ matrix: shadow }] });
    shadeVolumes.push({ x, z, y: matrix.elements[13] + .39 * height, r: .86 * radius, h: .47 * height });
    west.obstacles.push({ x, z, r: .86 * radius, h: height, fans: [] });
  }
  const material = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-floor' });
  const fronds = makeMaterial({ gradientMap, aerial, name: 'vegetation-grove-fern' });
  fronds.side = THREE.DoubleSide;
  const shade = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const bank = bankMaterial(gradientMap, aerial, west.transmission);
  bank.side = THREE.DoubleSide;
  const batches = [];
  let triangles = 0;
  for (const [key, geometry, mat, refined] of [
    ['pebble', riverPebble(), material],
    ['ledge', weatheredStone('ledge'), fronds],
    ['bank', weatheredStone('bank'), bank],
    ['rock', weatheredStone('rock', false), bankMaterial(gradientMap, aerial, west.transmission), weatheredStone('rock')],
    ['chip', outcrop(true), material, weatheredStone('chip')],
    ['fern', bracken(), fronds, bracken(true)], ['contact', contactPatch(), shade],
    ['shrub', undergrowth(), fronds, undergrowth(true)], ['limb', hangingBough(), fronds],
    ['side', secondaryCrown(false), fronds, secondaryCrown(false, true)],
    ['sapling', secondaryCrown(true), fronds, secondaryCrown(true, true)],
  ]) {
    const items = patches.flatMap(p => p[key] ?? []);
    if (!items.length) continue;
    const mesh = makeBatch({ name: 'vegetation-grove-' + key, model: { geometry }, material: mat, items });
    triangles += items.length * (geometry.index ?? geometry.attributes.position).count / 3;
    const colours = mesh.instanceColor.array.slice(), matrices = mesh.instanceMatrix.array.slice();
    mesh.count = 0;
    for (const p of patches) p[key] = p[key]?.length ?? 0;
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
      // Broad rock faces still show their relief beyond the fine plants.
      // Keep them in a separate band so both layers don't change at once.
      const stone = p.rock > 0 && d2 < (p.stone ? 32 : 26) ** 2;
      changed ||= p.near !== visible || p.detail !== detail || p.stone !== stone;
      p.stone = stone;
      p.detail = detail;
      p.near = visible;
    }
    if (!changed) return;
    for (const { mesh, key, colours, matrices, detail, split } of batches) {
      let read = 0, write = 0;
      for (const p of patches) {
        const n = p[key];
        if (n && p.near && (!split || detail === (key === 'rock' ? p.stone : p.detail))) {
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
  return { update, patches: patches.length, triangles: triangles + west.triangles, drawCalls: batches.length + west.drawCalls, shadeVolumes, transmission: west.transmission, obstacles: west.obstacles };
}

import * as THREE from 'three';
import { rngFrom, TAU } from './scatter-common.js';

const vec = (x, y, z) => new THREE.Vector3(x, y, z);
const up = vec(0, 1, 0);
const offset = (p, angle, r, rise) => vec(p.x + r * Math.cos(angle), p.y + rise, p.z + r * Math.sin(angle));

function surface() {
  const position = [], color = [], index = [];
  return {
    point(p, rgb, k) {
      position.push(p.x, p.y, p.z);
      color.push(rgb[0] * k, rgb[1] * k, rgb[2] * k);
      return position.length / 3 - 1;
    },
    copy(i) {
      const j = i * 3;
      position.push(position[j], position[j + 1], position[j + 2]);
      color.push(color[j], color[j + 1], color[j + 2]);
      return position.length / 3 - 1;
    },
    cap(row, centre) {
      // The cross-cut end grain has its own normal. Use a centre fan so
      // even the irregular fluted rim stays convex within each triangle.
      const middle = this.point(centre, [.116, .072, .052], 1);
      for (const id of row) this.copy(id);
      for (let i = 0; i < row.length; i++)
        index.push(middle, middle + 1 + i, middle + 1 + (i + 1) % row.length);
    },
    index,
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      g.setIndex(index);
      g.computeVertexNormals();
      return g;
    },
  };
}

// A single close tree. No camera-dependent switches. All positions are in
// metres from the root collar. Use an opaque two-sided material for the blades.
export function groveTree(seed = 63) {
  const wood = surface(), leaves = surface(), rng = rngFrom(seed);
  const between = (a, b) => a + (b - a) * rng();

  const grain = rngFrom(seed + 1987);
  // Tiny pointed mats emerge across the root flare. Embed their bottom
  // edge in the bark so each patch has a crisp changing outline.
  function mossLip(q, n, tangent, size) {
    const across = tangent.clone().cross(n);
    const base = q.clone().addScaledVector(n, -.006);
    const tip = q.clone().addScaledVector(n, .009).addScaledVector(tangent, size);
    const ridge = q.clone().addScaledVector(n, .016).addScaledVector(tangent, size * .39);
    const green = [.152, .216, .052];
    const a = wood.point(base.clone().addScaledVector(across, -size * .48), green, .59);
    const b = wood.point(base.clone().addScaledVector(across, size * .33), green, .65);
    const c = wood.point(ridge, green, 1.18);
    const d = wood.point(tip.addScaledVector(across, -size * .19), green, 1.29);
    const edge = ridge.clone().addScaledVector(tangent, size * .33);
    const e = wood.point(edge.clone().addScaledVector(across, -size * .51), green, .89);
    const f = wood.point(edge.clone().addScaledVector(across, size * .24), green, 1.05);
    wood.index.push(a, b, c, a, c, e, e, c, d, c, b, f, c, f, d);
  }
  // Long fissures travel with the growth of the stem. Pinch the dark groove
  // to a thin seam where the two raised lips meet. The offset and taper
  // change independently, so cracks fork and disappear around old wounds.
  function stem(path, radii) {
    const strips = 29, sides = strips * 4;
    const channels = Array.from({ length: strips }, () => ({
      bend: grain() * TAU, pace: 3 + grain() * 4, value: .81 + grain() * .41,
    }));
    let previous, u = vec(1, 0, 0);
    const axis = path.map((_, i) => path[Math.min(i + 1, path.length - 1)].clone()
      .sub(path[Math.max(i - 1, 0)]).normalize());
    for (let j = 1; j < path.length; j++) {
      const count = j === 4 || j === 5 ? 10 : j < 9 ? 7 : 3;
      for (let step = j === 1 ? 0 : 1; step <= count; step++) {
        const t = step / count;
        const p = path[j - 1].clone().lerp(path[j], t);
        const r = radii[j - 1] * (1 - t) + radii[j] * t;
        const tangent = axis[j - 1].clone().lerp(axis[j], t).normalize();
        u.projectOnPlane(tangent).normalize();
        const v = tangent.clone().cross(u), row = [];
        for (let i = 0; i < strips; ++i) {
          const { bend, pace, value } = channels[i];
          const wave = p.y * pace + bend;
          const drift = .16 * Math.sin(wave * .71) + .065 * Math.sin(3 * wave);
          const open = Math.max(0, Math.min(1, .37 + .64 * Math.sin(wave) + .33 * Math.cos(2.3 * wave)));
          const width = .075 + open * .093;
          for (const [edge, x] of [0, .5 + drift - width, .5 + drift, .5 + drift + width].entries()) {
            const a = TAU * (i + x) / strips + .085 * Math.sin(2.4 * p.y);
            const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
            const light = n.y + .55 * n.x - .26 * n.z;
            const bark = light > .24 ? [.212, .125, .071] : light > -.28 ? [.126, .076, .057] : [.079, .06, .063];
            const lip = edge === 2 ? -.032 : edge === 1 ? .019 : .008;
            let radius = r * (.92 + .085 * value + open * lip);
            let k = value * (.95 + .11 * Math.sin(wave * .47));
            if (edge === 2) k *= .86 - .61 * open;
            if (edge === 1) k *= 1 + .53 * open;
            // A short diagonal gash between two healing ridges. Stagger the
            // rims around the stem, including where the lowest bough forks.
            const scar = p.y - 1.56 - .34 * Math.sin(a * 2 + .45) - .065 * Math.cos(a * 7);
            if (Math.abs(scar) < .17 && Math.cos(3 * a + .5) > -.1) {
              radius += .009 - .019 * Math.max(0, 1 - Math.abs(scar) / .09);
              k *= Math.abs(scar) < .043 ? .14 : scar > 0 ? 1.65 : .68;
            }
            const flare = Math.max(0, 1 - Math.max(0, p.y)) * (.5 + .5 * Math.sin(8 * a + p.y));
            const q = p.clone().addScaledVector(n, radius + .125 * flare);
            const moss = p.y < .42 + .27 * Math.sin(5 * a) + .21 * Math.sin(9 * a + wave * .44)
              && Math.cos(7 * a + 11 * p.y) + open > .17;
            if (moss && edge === 1 && open > .14) mossLip(q, n, tangent, .018 + .036 * open);
            row.push(wood.point(q, moss ? [.097, .13, .044] : bark, k * (p.y < .13 ? .52 : 1)));
          }
        }
        if (previous) connect(previous, row, sides);
        previous = row;
      }
    }
    wood.cap(previous, path[path.length - 1]);
  }

  function connect(previous, row, sides) {
    for (let i = 0; i < sides; ++i) {
      const h = (i + 1) % sides;
      wood.index.push(previous[i], previous[h], row[i], previous[h], row[h], row[i]);
    }
  }

  // Parallel transport keeps bark ridges on the same side through a bend.
  function limb(path, radii, sides, collar = false) {
    const grain = Array.from({ length: sides }, () => between(.79, 1.13));
    // Carry the fluting around the elbow of the lowest boughs. Sample
    // grain once per original ring, keeping every shoot anchor unchanged.
    let relief;
    if (collar) {
      relief = path.map(() => grain.map(g => g * between(.91, 1.06)));
      const origin = path[0], throat = path[1], outer = path[2];
      const lower = origin.clone().lerp(throat, .39);
      lower.y -= .14;
      const shoulder = throat.clone().lerp(outer, .43);
      shoulder.y -= .026;
      path = [origin.clone().setY(origin.y - .25), lower, throat, shoulder, ...path.slice(2)];
      radii = [.186, .224, .19, .155, .135, ...radii.slice(3)];
      relief.splice(1, 0, relief[0].map((g, i) => .5 * (g + relief[1][i])));
      relief.splice(3, 0, relief[2].map((g, i) => .5 * (g + relief[3][i])));
      sides *= 4;
    }
    let u, previous;
    for (let j = 0; j < path.length; ++j) {
      const p = path[j];
      const tangent = path[Math.min(path.length - 1, j + 1)].clone().sub(path[Math.max(0, j - 1)]).normalize();
      if (!u) u = Math.abs(tangent.y) > .9 ? vec(1, 0, 0) : up.clone();
      u.projectOnPlane(tangent).normalize();
      const v = tangent.clone().cross(u), row = [];
      for (let i = 0; i < sides; ++i) {
        const angle = TAU * i / sides + (collar ? .025 : .058) * Math.sin(j * 1.32);
        const normal = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        if (collar) {
          const strip = Math.floor(i / 4), edge = i % 4;
          const k = relief[j][strip];
          const split = .56 + .39 * Math.sin(strip * 2.46 + .91 * j);
          const lip = edge === 1 ? .027 : edge === 2 ? -.043 : 0;
          const tone = edge === 1 ? 1 + .39 * split : edge === 2 ? .78 - .55 * split : 1;
          const radius = radii[j] * (.76 + .24 * k + split * lip);
          const ring = p.clone().addScaledVector(normal, radius);
          const light = normal.y + .55 * normal.x - .26 * normal.z;
          const bark = light > .24 ? [.212, .125, .071] : light > -.28 ? [.126, .076, .057] : [.079, .06, .063];
          row.push(wood.point(ring, bark, k * tone * (j < 2 ? .86 : 1)));
          continue;
        }
        const k = grain[i] * between(.91, 1.06);
        const q = p.clone().addScaledVector(normal, radii[j] * (.53 + .47 * k));
        const warm = normal.y + .55 * normal.x - .26 * normal.z;
        const bark = warm > .28 ? [.202, .118, .063] : warm > -.28 ? [.116, .072, .052] : [.063, .051, .056];
        const moss = q.y < 1.2 && normal.y + .37 * Math.sin(q.x * 16 - 7 * q.z + q.y * 26) > .73;
        const ao = j === 0 || q.y < .12 ? .53 : j === 1 ? .83 : 1;
        if (moss && normal.y > .71) mossLip(q, normal, tangent, .032 + .014 * Math.cos(13 * q.x));
        row.push(wood.point(q, moss ? [.104, .143, .042] : bark, k * k * ao));
      }
      // On a triangular twig the two adjacent faces turn 120 degrees.
      // Give each side its own corners along the full length of the twig.
      if (sides === 3) {
        const split = row.map(id => wood.copy(id));
        if (previous) for (let i = 0; i < 3; ++i) {
          const h = (i + 1) % 3;
          wood.index.push(previous.row[i], previous.split[h], row[i], previous.split[h], split[h], row[i]);
        }
        previous = { row, split };
      } else {
        if (previous) connect(previous, row, sides);
        previous = row;
      }
    }
    if (sides === 3) previous = previous.row;
    wood.cap(previous, path[path.length - 1]);
  }

  const trunk = [
    vec(0, -.3, 0), vec(0, .06, 0), vec(.06, .41, -.03), vec(.07, .88, -.08),
    vec(-.02, 1.59, -.05), vec(-.19, 2.2, .07), vec(-.23, 2.76, .16),
    vec(-.08, 3.25, .22), vec(.21, 3.83, .19), vec(.42, 4.33, .02),
    vec(.46, 4.91, -.14), vec(.37, 5.62, -.18), vec(.16, 6.28, -.08), vec(.18, 6.94, .21),
  ];
  const lean = Math.sin(seed * 1.67);
  for (const p of trunk) {
    p.x += lean * Math.max(0, p.y - .9) * .095;
    p.z += lean * Math.sin(Math.max(0, p.y) * 1.12) * .16;
  }
  stem(trunk, [.58, .51, .401, .347, .312, .294, .301, .261, .234, .2, .162, .126, .101, .064]);
  for (let i = 0; i < 8; ++i) {
    const a = i * TAU / 8 + between(-.2, .2), r = between(1.08, 1.48);
    const heel = offset(trunk[1], a, r * .49, .055);
    const fork = offset(trunk[1], a, .26, .33 + .075 * Math.sin(3 * a));
    limb([trunk[3], fork, fork.clone().lerp(heel, .46), heel,
      offset(trunk[1], a + .14, r * .76, -.03), offset(trunk[1], a + .27, r, -.22)],
    [.154, .205, .178, .144, .095, .03], 17);
    limb([heel, offset(heel, a - .71, .32, -.08), offset(heel, a - .58, .63, -.32)], [.099, .062, .018], 6);
  }

  // Fork heights, bearings and reach deliberately leave windows between the
  // long lower boughs. Side shoots start on actual joints of the parent.
  const fans = [];
  for (const [joint, angle, length, rise] of [
    [6, 3.04, 2.81, 1.24], [7, .66, 2.73, 1.6], [8, -1.25, 2.96, 1.25],
    [9, 2.11, 2.31, 1.52], [9, -.21, 2.74, 1.85], [10, -2.56, 2.76, 1.49],
    [11, 1.04, 1.92, 1.4], [11, 3.04, 2.32, 1.35], [12, -1.04, 1.61, 1.07],
    [12, 2.24, 1.52, 1.47], [13, .19, .92, 1.03], [13, -2.32, .76, 1.25],
  ]) {
    const start = trunk[joint], a = angle + between(-.27, .27) + .38 * lean * Math.sin(joint), bend = between(-.42, .42);
    const reach = length * (.94 + lean * .18 * Math.cos(angle + .5));
    const collar = offset(start, a + bend, .18 * reach, rise * .36);
    const path = [start, start.clone().lerp(collar, .49), collar,
      offset(start, a + bend, .42 * reach, rise * .6), offset(start, a + .4 * bend, .69 * reach, rise * .71),
      offset(start, a, .86 * reach, rise * .9), offset(start, a, reach, rise)];
    const scale = joint > 11 ? .42 : joint > 9 ? .66 : 1;
    limb(path, [.211, .188, .137, .102, .065, .042, .013].map(r => r * scale), 15, seed === 63 && joint <= 9);
    fans.push(path[6]);
    for (let i = 0; i < 4; ++i) {
      const origin = path[2 + i], b = a + (i % 2 ? 1 : -1) * between(.68, 1.42);
      const length = between(.69, 1.3) * (.6 + scale * .45);
      const height = between(.25, .98);
      const elbow = offset(origin, b, length * .52, height * .37);
      const tip = offset(origin, b + between(-.36, .36), length, height);
      limb([origin, elbow, tip], [.052, .031, .009].map(r => r * scale), 6);
      fans.push(tip);
      if (i < 2) {
        const fork = offset(elbow, b + 1.36, .48, between(.18, .57));
        limb([elbow, fork], [.024, .007], 5);
        fans.push(fork);
      }
    }
  }

  // Fold each broad blade along its midrib. The two shoulders are offset
  // along the vein to break up the silhouette of overlapping leaves.
  function blade(p, a, size, dip, rgb, value, aspect, tilt) {
    const mid = offset(p, a, .47 * size, dip * size * .35 + size * .1);
    const tip = offset(p, a, size, size * dip);
    const width = size * aspect;
    const base = leaves.point(p, rgb, value * .65);
    const ridge = leaves.point(mid, rgb, value * 1.04);
    const left = leaves.point(offset(mid, a - 1.42, width, width * (tilt - .29)), rgb, value * .89);
    const right = leaves.point(offset(mid, a + 1.74, width, width * (-tilt - .26)), rgb, value * .78);
    const end = leaves.point(tip, rgb, value * 1.17);
    leaves.index.push(base, ridge, left, base, right, ridge);
    if (size > .259) {
      // Retain the broad shoulders of sun leaves but curl a thin point
      // beyond the folded midrib. Smaller blades keep their straight edge.
      const neck = mid.clone().lerp(tip, .51);
      const l = leaves.point(offset(neck, a - 1.66, width * .65, width * (tilt * .59 - .21)), rgb, value);
      const r = leaves.point(offset(neck, a + 1.66, width * .58, width * (-tilt * .51 - .17)), rgb, value * .91);
      leaves.index.push(ridge, l, left, ridge, right, r, ridge, end, l, ridge, r, end);
    } else leaves.index.push(ridge, end, left, ridge, right, end);
  }

  for (const origin of fans) {
    // Bake shade from neighbouring crowns and the interior of each spray.
    let cover = 0;
    for (const other of fans) {
      if (other.y <= origin.y) continue;
      const dx = other.x - origin.x, dz = other.z - origin.z;
      cover += Math.max(0, 1 - (dx * dx + dz * dz) / 1.93) / (1 + (other.y - origin.y) * .56);
    }
    const ao = 1 / (1 + .32 * cover);
    const radius = between(.53, .92), phase = rng() * TAU;
    for (let j = 0; j < 12; ++j) {
      const a = phase + j * 2.4;
      const r = radius * Math.sqrt((j + 1) / 12);
      const lift = .49 - .75 * r * r + between(-.17, .16);
      const low = j > 8 && rng() < .53;
      const elbow = offset(origin, a + .25 * Math.sin(j * 3.74), r * .55, lift * (.48 + .31 * Math.sin(a)));
      const end = offset(origin, a, r, low ? lift - between(.25, .59) : lift);
      limb([origin, elbow, end], [.011, .008, .003], 3);
      const light = ao + .54 * lift + between(-.16, .13) - (low ? .19 : 0);
      const rgb = light > 1.11 ? [.39, .525, .091] : light > .85 ? [.184, .344, .069]
        : light > .61 ? [.083, .214, .071] : [.036, .127, .082];
      for (let i = 0; i < 10; ++i) {
        const t = (i + 1) / 10;
        const p = elbow.clone().lerp(end, t);
        const yaw = a + (i % 2 ? 1 : -1) * between(.36, 1.88);
        const length = between(.164, .344) * (low ? .68 : 1);
        const dip = between(-.52, .46) - (low ? .45 : 0);
        const value = (.63 + .41 * ao) * (.68 + .36 * t) * between(.85, 1.22);
        const aspect = between(.237, .377), tilt = between(-.78, .78);
        if (seed === 63 && p.y < 5.55 && length > .227) {
          // Opposing leaflets below the first tier leave light between tips.
          blade(p, yaw - .23, length * .72, dip + .12, rgb, value * 1.16, aspect * .87, tilt);
          blade(p.clone().lerp(elbow, .07), yaw + .41, length * .47, dip - .28, rgb, value, aspect, -tilt);
        } else blade(p, yaw, length, dip, rgb, value, aspect, tilt);
      }
    }
  }
  return { wood: wood.geometry(), leaves: leaves.geometry(), fans };
}

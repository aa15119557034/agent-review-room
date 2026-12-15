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
  const spreading = seed === 63;
  const collars = [], sections = [], boughs = [];
  const barkSun = [.198, .124, .073], barkMid = [.119, .079, .059], barkShade = [.079, .067, .067];
  const lichen = [.149, .152, .072];
  function barkAt(n, patch) {
    const light = n.y + .55 * n.x - .26 * n.z + .19 * patch;
    return light > .24 ? barkSun : light > -.28 ? barkMid : barkShade;
  }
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
      const count = j === 4 || j === 5 ? 13 : j < 9 ? 7 : 3;
      const span = path[j].distanceTo(path[j - 1]);
      for (let step = j === 1 ? 0 : 1; step <= count; step++) {
        const t = step / count;
        // Hermite tangents pass through the actual bough sockets. Linear
        // centres with rotating cross sections left elbows at every joint.
        const p = path[j - 1].clone().lerp(path[j], t * t * (3 - 2 * t))
          .addScaledVector(axis[j - 1], span * t * (1 - t) ** 2)
          .addScaledVector(axis[j], -span * t * t * (1 - t));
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
            const a = TAU * (i + x) / strips + .129 * Math.sin(2.4 * p.y)
              + .047 * Math.sin(4 * TAU * (i + x) / strips - 2.8 * p.y);
            const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
            const patch = .7 * Math.sin(5 * a + p.y * 3.8 + seed) + .34 * Math.cos(11 * a - 6 * p.y);
            let bark = barkAt(n, patch);
            const lip = edge === 2 ? -.032 : edge === 1 ? .019 : .008;
            let radius = r * (.92 + .085 * value + open * lip);
            let k = value * (.95 + .13 * Math.sin(wave * .47) + .16 * patch);
            if (edge === 2) k *= .89 - .54 * open;
            if (edge === 1) k *= 1 + .19 * open;
            // Bleached scales sit on the high side of a split. In the
            // hollows, broken patches of lichen climb above the root moss.
            const scale = Math.cos(8 * a + 4.9 * p.y + seed) + .55 * Math.sin(2.7 * wave);
            const flake = Math.sin(p.y * 21 + bend + 1.8 * Math.sin(2 * wave)) + .53 * scale;
            if (edge !== 2) k *= flake > 1.02 ? 1.27 : flake < -.84 ? .75 : 1;
            const colony = scale < -.95 && patch < -.02 && p.y < 2.8 && edge !== 2;
            if (colony) {
              bark = lichen;
              k *= edge === 1 ? .92 : .59;
            }
            // A short diagonal gash between two healing ridges. Stagger the
            // rims around the stem, including where the lowest bough forks.
            const scar = p.y - (spreading ? 1.54 : 2.05) - .31 * Math.sin(a * 2 + seed) - .065 * Math.cos(a * 7);
            if (Math.abs(scar) < .17 && Math.cos(3 * a + .5) > -.1) {
              radius += .009 - .019 * Math.max(0, 1 - Math.abs(scar) / .09);
              k *= Math.abs(scar) < .043 ? .29 : scar > 0 ? 1.5 : .68;
            }
            // A healed side shoot leaves a cupped knot, with a wider roll
            // of live wood below it. Break the grooves locally at its rim.
            if (p.y > .77 && p.y < 2.72) {
              const high = p.y > 1.73;
              const dy = p.y - (high ? 2.31 : 1.18);
              const da = a - (high ? 1.72 : 2.36) - .52 * dy + (spreading ? 0 : 1.38);
              const d = Math.hypot(2 * Math.sin(.5 * da) / .31, dy / .197);
              const roll = 1 - THREE.MathUtils.smoothstep(Math.abs(d - .92), .11, .63);
              const bud = 1 - THREE.MathUtils.smoothstep(d, .13, .82);
              radius += roll * (.021 - .041 * dy) - .013 * bud;
              k *= 1 + .18 * roll - .43 * bud;
            }
            const flare = Math.max(0, 1 - Math.max(0, p.y)) * (.5 + .5 * Math.sin(8 * a + p.y));
            const q = p.clone().addScaledVector(n, radius + .125 * flare);
            const moss = p.y < .42 + .27 * Math.sin(5 * a) + .21 * Math.sin(9 * a + wave * .44)
              && Math.cos(7 * a + 11 * p.y) + open > .17;
            if (edge === 1 && open > .14) {
              if (moss) mossLip(q, n, tangent, .018 + .036 * open);
              else if (colony) mossLip(q, n, tangent, .013 + .026 * open);
            }
            row.push(wood.point(q, moss ? [.097, .13, .044] : bark, k * (p.y < .13 ? .52 : 1)));
          }
        }
        if (previous) connect(previous, row, sides);
        sections.push({ p, row, radius: r });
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
  function limb(path, radii, sides, collar) {
    const grain = Array.from({ length: sides }, () => between(.79, 1.13));
    // Carry the fluting around the elbow of the lowest boughs. Sample
    // grain once per original ring, keeping every shoot anchor unchanged.
    let relief;
    if (collar) {
      relief = path.map(() => grain.map(g => g * between(.91, 1.06)));
      const origin = path[0], throat = path[1], outer = path[2];
      // Follow the trunk below the fork. A vertical offset on a leaning
      // bole leaves the open end of the collar poking out through the bark.
      const socket = trunk[collar - 1].clone().lerp(origin, .36);
      const lower = socket.clone().lerp(throat, .53);
      const shoulder = throat.clone().lerp(outer, .43);
      shoulder.y += .025;
      path = [socket, socket.clone().lerp(lower, .56), lower, lower.clone().lerp(throat, .5),
        throat, shoulder, ...path.slice(2)];
      radii = [.139, .168, .204, .198, .186, .157, .135, ...radii.slice(3)];
      relief.splice(1, 0, relief[0].map((g, i) => .5 * (g + relief[1][i])));
      relief.splice(3, 0, relief[2].map((g, i) => .5 * (g + relief[3][i])));
      relief.splice(2, 0, relief[1].map((g, i) => .5 * (g + relief[2][i])));
      relief.splice(1, 0, relief[0].map((g, i) => .5 * (g + relief[1][i])));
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
          const tone = edge === 1 ? 1 + .21 * split : edge === 2 ? .86 - .50 * split : 1;
          const heel = Math.max(0, -normal.y) * Math.max(0, 1 - Math.abs(j - 4) * .37);
          const rib = .56 * Math.sin(3 * angle + collar) + .44 * Math.cos(2 * angle);
          const radius = radii[j] * (.76 + .24 * k + split * lip + (.15 + .19 * rib) * heel);
          const ring = p.clone().addScaledVector(normal, radius);
          const bark = barkAt(normal, .66 * Math.sin(4 * angle - .94 * j));
          const id = wood.point(ring, bark, k * tone);
          if (j <= 5) collars.push({ id, ring });
          row.push(id);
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
      if (radii[0] >= .1) boughs.push({ row, radius: radii[j] });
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
    if (!spreading) {
      p.x += .26 * Math.sin(Math.max(0, p.y - .3) * 1.23);
      p.z -= .13 * Math.max(0, p.y - 1.9);
    }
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
  for (const [joint, angle, length, height] of [
    [6, 3.04, 2.81, 1.24], [7, .66, 2.73, 1.6], [8, spreading ? -.73 : -1.25, 2.96, 1.25],
    [9, 2.11, 2.31, 1.52], [9, -.21, 2.74, 1.85], [10, -2.56, 2.76, 1.49],
    [11, 1.04, 1.92, 1.4], [11, 3.04, 2.32, 1.35], [12, -1.04, 1.61, 1.07],
    [12, 2.24, 1.52, 1.47], [13, .19, .92, 1.03], [13, -2.32, .76, 1.25],
  ]) {
    // On the upright trees the two low leaders turn away from one
    // another before climbing. Carry their shoots and shadows with them.
    const bearing = spreading ? angle : angle + .39 * Math.sin(2.2 * joint + angle);
    const start = trunk[joint], a = bearing + between(-.27, .27) + .38 * lean * Math.sin(joint), bend = between(-.42, .42);
    const reach = length * (.94 + lean * .18 * Math.cos(angle + .5))
      * (spreading ? 1 + .14 * Math.sin(2 * a) : .91 + .19 * Math.cos(a * 3));
    const rise = height * (spreading ? 1 + .24 * Math.sin(2 * a + 1) : 1.34 + .39 * Math.cos(3 * a));
    const collar = offset(start, a + bend, .18 * reach, rise * .36);
    const path = [start, start.clone().lerp(collar, .49), collar,
      offset(start, a + bend, .42 * reach, rise * .6), offset(start, a + .4 * bend, .69 * reach, rise * .71),
      offset(start, a, .86 * reach, rise * .9), offset(start, a, reach, rise)];
    const scale = joint > 11 ? .42 : joint > 9 ? .66 : 1;
    limb(path, [.211, .188, .137, .102, .065, .042, .013].map(r => r * scale), 15,
      joint <= 9 ? joint : null);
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
  const sprays = [];
  let leafArea;
  function blade(p, a, size, dip, rgb, value, aspect, tilt) {
    const mid = offset(p, a, .43 * size, size * (dip * .43 + .09));
    const tip = offset(p, a + tilt * .11, size, size * dip);
    const width = size * aspect;
    leafArea += width * size;
    const base = leaves.point(p, rgb, value * .65);
    const ridge = leaves.point(mid, rgb, value * 1.21);
    const left = leaves.point(offset(mid, a - 1.59, width, width * (tilt - .24)), rgb, value * .93);
    const right = leaves.point(offset(mid, a + 1.72, width, width * (-tilt - .22)), rgb, value * .8);
    const end = leaves.point(tip, rgb, value * 1.17);
    leaves.index.push(base, ridge, left, base, right, ridge);
    if (size > .224 || (size < .15 && dip < -.71)) {
      // Curl a thin point beyond the rounded shoulders on the broad
      // sun leaves and on the small leaves hanging against the sky.
      const neck = mid.clone().lerp(tip, .54);
      const l = leaves.point(offset(neck, a - 1.66, width * .72, width * (tilt * .68 - .13)), rgb, value);
      const r = leaves.point(offset(neck, a + 1.53, width * .69, width * (-tilt * .63 - .11)), rgb, value * .91);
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
    const ao = 1 / (1 + .41 * cover);
    const radius = between(.53, .92), phase = rng() * TAU;
    // Some lateral sprays trail in the light like the loose fringes of
    // the woodland canopy. Keep bare sky between adjacent drooping tips.
    const trailing = Math.sin(phase * 3 + origin.y) > .25 && origin.y > 3.62;
    for (let j = 0; j < 12; ++j) {
      const a = phase + j * 2.4;
      const r = radius * Math.sqrt((j + 1) / 12) * (1 + .16 * Math.cos(2 * a - phase));
      const lift = .49 - .66 * r * r + between(-.17, .16);
      const low = j > 8 && rng() < .53;
      const elbow = offset(origin, a + .25 * Math.sin(j * 3.74), r * .55, lift * (.48 + .31 * Math.sin(a)));
      const hang = low && trailing;
      const end = offset(origin, a, r, low ? lift - between(.25, .59) : lift);
      if (hang) {
        elbow.lerp(end, .54).setY(origin.y + .07);
        end.y -= .34 + .21 * Math.sin(phase + j);
      }
      limb([origin, elbow, end], [.011, .008, .003], 3);
      const light = ao + .54 * lift + between(-.11, .09) - (low ? .1 : 0);
      const rgb = light > 1.07 ? [.469, .595, .083] : light > .83 ? [.24, .407, .066]
        : light > .59 ? [.096, .247, .069] : [.035, .135, .083];
      leafArea = 0;
      for (let i = 0; i < 10; ++i) {
        const t = (i + 1) / 10;
        const p = elbow.clone().lerp(end, t);
        const yaw = a + (i % 2 ? 1 : -1) * between(.36, 1.88);
        const length = between(.15, .298) * (hang ? .48 : low ? .69 : 1);
        const dip = between(-.48, .41) - (hang ? .93 : low ? .44 : 0);
        const value = (.7 + .36 * ao) * (.67 + .46 * t) * between(.85, 1.22);
        const aspect = between(.249, .361), tilt = between(-.64, .64);
        if (hang && origin.y < 5.9 && i % 2 === 0) {
          blade(p, yaw, length, dip, rgb, value, aspect * 1.37, tilt);
          blade(p, yaw + 2.28, length * .68, dip + .3, rgb, value * .85, aspect * 1.24, -tilt);
        } else if (p.y < 5.55 && length > .219) {
          // Offset leaflets along the twig, with independent droop and turn.
          blade(p, yaw - .27, length * .74, dip + .12, rgb, value * 1.16, aspect * .87, tilt);
          blade(p.clone().lerp(elbow, .09), yaw + .53, length * .51, dip - .28, rgb, value, aspect, -tilt);
        } else blade(p, yaw, length, dip, rgb, value, aspect, tilt);
      }
      sprays.push({ centre: elbow.clone().lerp(end, .54), area: leafArea });
    }
  }
  const clusters = fans.map(centre => ({ centre, r: .85, h: .54 }));
  // Broad low forks grow away from the trunk into the gaps below the upper
  // tiers. Keep the sky between offshoots, with longer, pendant growth on
  // the outer tips. The inner third remains bare so the union stays visible.
  const extensions = spreading ? [
    [9, -1.86, 4.58, .91, -.37], [7, 2.26, 3.53, .89, .17],
  ] : [
    [7, -2.78, 4.42, 1.79, .34], [8, 2.53, 3.94, 1.55, -.31],
  ];
  for (const [joint, a, reach, rise, bend] of extensions) {
    const root = trunk[joint];
    const path = [root, offset(root, a + bend, reach * .13, rise * .36),
      offset(root, a + bend * .84, reach * .32, rise * .61),
      offset(root, a + bend * .43, reach * .56, rise * .76),
      offset(root, a + bend * .16, reach * .72, rise * .79),
      offset(root, a - bend * .09, reach * .91, rise * .93),
      offset(root, a, reach, rise)];
    limb(path, [.15, .123, .102, .072, .05, .033, .014], 10, joint);
    for (let j = 0; j < 6; j++) {
      const base = path[2 + Math.floor(j * .8)];
      const yaw = a + (j % 2 ? 1 : -1) * between(.75, 1.45);
      const length = between(.63, 1.26);
      const fork = offset(base, yaw, length * .54, between(.12, .29));
      const tip = offset(base, yaw + .21, length, between(.22, .61));
      limb([base, fork, tip], [.035, .022, .008], 6);
      const droop = j % 3 === 1 ? 1.1 : j === 5 ? .91 : .35;
      const radius = between(.52, .89);
      clusters.push({ centre: tip.clone().setY(tip.y - droop * .32), r: radius, h: .28 + droop * .51 });
      for (let k = 0; k < 12; ++k) {
        const angle = yaw + k * 2.4;
        const r = radius * Math.sqrt((k + 1) / 12);
        const dip = droop * (k > 7 ? between(.62, 1.18) : between(.06, .42));
        const elbow = offset(tip, angle, r * .60, .12 - dip * .41);
        const end = offset(tip, angle + .17, r, .26 - dip - .29 * r);
        limb([tip, elbow, end], [.009, .006, .002], 4);
        const exposed = k < 5 || Math.cos(yaw - angle) > .36;
        const colour = exposed ? [.42, .59, .078] : [.145, .32, .072];
        leafArea = 0;
        for (let i = 0; i < 9; i++) {
          const t = (i + 1) / 9;
          const p = i < 2 ? tip.clone().lerp(elbow, .51 + i * .33) : elbow.clone().lerp(end, (i - 1) / 7);
          const dir = angle + (i % 2 ? 1 : -1) * between(.51, 1.91);
          const size = between(.112, .202) * (1.14 - .27 * t);
          blade(p, dir, size, between(-.34, .41) - dip * .92, colour,
            (.59 + .54 * t) * between(.72, 1.29), between(.29, .41), between(-.52, .52));
        }
        sprays.push({ centre: elbow.clone().lerp(end, .43), area: leafArea });
      }
    }
  }


  // Transfer bark from the closest trunk cross-section. A collar turns
  // away from the parent, so its own grain takes over beyond the fork.
  const bark = wood.geometry(), { normal, position, color } = bark.attributes;
  // Carry the cross-section around every bend. Two projections of the
  // circle give the bark grain a continuous tangent with no back seam.
  const arc = new THREE.BufferAttribute(new Int16Array(position.count * 2), 2, true);
  for (const { row, radius } of [...sections, ...boughs]) {
    const width = Math.min(1, radius / .19);
    for (let i = 0; i < row.length; i++) {
      const a = i * TAU / row.length;
      arc.setXY(row[i], width * Math.cos(a), width * Math.sin(a));
    }
  }
  bark.setAttribute('uv', arc);
  const v = vec(), other = vec();
  for (const { id, ring } of collars) {
    let nearest = sections[0];
    for (const s of sections) if (s.p.distanceToSquared(ring) < nearest.p.distanceToSquared(ring)) nearest = s;
    let best = Infinity, match;
    for (const k of nearest.row) {
      const d = v.fromBufferAttribute(position, k).distanceToSquared(ring);
      if (d < best) { best = d; match = k; }
    }
    const weight = 1 - THREE.MathUtils.smoothstep(Math.sqrt(best), .05, .22);
    v.fromBufferAttribute(color, id).lerp(other.fromBufferAttribute(color, match), weight);
    color.setXYZ(id, v.x, v.y, v.z);
    v.fromBufferAttribute(normal, id);
    other.fromBufferAttribute(normal, match);
    v.lerp(other, weight * THREE.MathUtils.smoothstep(v.dot(other), .12, .58)).normalize();
    normal.setXYZ(id, v.x, v.y, v.z);
  }
  return { wood: bark, leaves: leaves.geometry(), fans: clusters, sprays };
}

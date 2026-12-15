// Run node build-canopy.cjs here with Node 22.13+. Metres, Y up, colours linear.
// Each fork carries two distinct clusters. The same skeleton, cluster centres,
// sky occluders and colour seeds are sampled at both mesh resolutions.
const fs = require('node:fs');
const path = require('node:path');
const { Vector3 } = require('../../../upstream/petalwake/vendor/three/build/three.core.js');
const vec = (...args) => new Vector3(...args);
const up = vec(0, 1, 0);
const circle = a => vec(Math.cos(a), 0, Math.sin(a));
const tau = Math.PI * 2;
function seed(value) {
  return () => ((value = Math.imul(value, 1664525) + 1013904223 >>> 0) / 4294967296);
}

const trees = {
  a: {
    // An old split trunk. The second leader leans away from the first,
    // leaving a window through the middle of the spreading crown.
    stem: [[0, 0, 0, .41], [-.12, .49, .05, .266], [.04, 1.13, .14, .229],
      [.36, 1.97, .04, .185], [.38, 2.97, -.16, .142], [.69, 3.96, .09, .115],
      [.61, 5.17, .4, .073], [.33, 6.38, .32, .029]],
    // Stem joint, outer and inner leaf masses [x, y, z, radius, halfHeight].
    forks: [
      [2, [-1.87, 4.07, .41, .68, .46], [-1.26, 5.19, .53, 1.16, .74]],
      [3, [-.76, 3.21, -1.59, .83, .38], [-.13, 3.93, -1.19, 1.13, .69]],
      [3, [.97, 3.94, 1.38, .88, .51], [1.81, 4.24, .42, .83, .38]],
      [4, [1.53, 4.68, -.71, 1.04, .65], [.98, 5.52, -1.07, .92, .45]],
      [4, [-1.36, 5.62, -.78, .89, .46], [-.43, 6.06, -.44, 1.14, .71]],
      [5, [.03, 5.57, 1.53, .81, .39], [1.23, 5.92, .68, 1.06, .67]]
    ],
    leader: [.33, 6.38, .32, 1.18, .613]
  },
  b: {
    // A narrower, wind-swept crown with a rising spine. Smaller lateral
    // tufts and denser upper foliage disturb the skyline at different levels.
    stem: [[0, 0, 0, .346], [-.05, .46, -.07, .23], [-.41, 1.73, -.03, .174],
      [-.56, 2.78, .21, .157], [-.36, 3.56, .19, .139], [-.38, 4.74, -.04, .098],
      [.11, 5.78, -.27, .077], [.89, 6.66, -.36, .037]],
    forks: [
      [2, [1.94, 3.72, -.23, .64, .47], [1.12, 4.26, -.36, .96, .79]],
      [3, [-1.34, 4.37, -1.01, .78, .71], [-.67, 5.06, -.76, .95, .87]],
      [3, [-1.85, 3.55, .7, .58, .34], [-1.17, 4.08, .64, .74, .62]],
      [4, [-.25, 4.99, 1.28, .97, .76], [.67, 5.59, 1.09, .78, .55]],
      [5, [.52, 5.37, -1.29, .9, .63], [.83, 6.19, -.73, 1.18, .75]],
      [5, [-.74, 5.99, .41, .66, .35], [.28, 6.34, .34, .85, .82]]
    ],
    leader: [.89, 6.66, -.36, .942, .722],
    seed: 9763
  },
  c: {
    // Low, broad, forked below the first bend. Leave a slot between the
    // leaders. Fourth entry on a fork sets the bend shared by both LODs.
    stem: [[0, 0, 0, .432], [.09, .51, -.04, .284], [-.18, 1.42, -.09, .239],
      [.17, 2.22, -.15, .19], [.77, 2.82, .13, .159], [.96, 3.7, .49, .124],
      [1.39, 4.59, .37, .076], [1.24, 5.46, .18, .028]],
    forks: [
      [2, [-1.89, 3.52, .57, .72, .36], [-1.58, 4.44, -.09, 1.04, .63], [-1.39, 2.91, .08]],
      [3, [-.76, 3.32, -1.63, .86, .41], [.19, 3.57, -1.21, .71, .48], [-.65, 2.88, -.97]],
      [4, [.27, 3.89, 1.65, .85, .43], [1.31, 4.31, 1.13, 1.04, .61]],
      [4, [1.91, 3.77, -.43, .75, .33], [1.4, 4.94, -.94, .96, .55]],
      [3, [-1.21, 4.63, -1.06, .83, .52], [-.98, 5.08, .59, .89, .59], [-.65, 3.75, .14]]
    ],
    leader: [1.24, 5.46, .18, 1.03, .587],
    seed: 11746
  },
  d: {
    // Forest edge tree. A high exposed stem, one broken tier of side
    // branches and a narrow, off-centre tip over the open side (+X).
    stem: [[0, 0, 0, .342], [-.03, .5, .05, .235], [-.2, 1.65, .11, .198],
      [-.25, 3.1, -.23, .173], [.22, 4.19, -.38, .145], [.29, 5.21, -.05, .12],
      [.99, 6.49, .28, .079], [1.26, 7.53, .46, .033]],
    forks: [
      [3, [-1.7, 4.34, .32, .72, .41], [-.75, 5.03, .92, 1.09, .68], [-.96, 3.83, .53]],
      [4, [1.78, 4.65, -.65, .78, .51], [1.22, 5.32, -1.21, .91, .69], [1.14, 4.36, -.82]],
      [4, [-1.11, 5.85, -.89, .89, .71], [-.43, 6.21, -1.18, .79, .51]],
      [5, [.76, 5.92, 1.41, 1.0, .63], [1.74, 6.39, .87, .72, .41]],
      [5, [1.21, 6.83, -.64, .91, .65], [.36, 7.04, .19, .79, .77], [.49, 6.39, -.32]]
    ],
    leader: [1.26, 7.53, .46, .92, .781],
    seed: 26022
  }
};

// Bake sky visibility against inscribed ellipsoids. In unit-sphere space the
// squared distance from the ray to its closest point is |p|² - (p.d)² / |d|².
const sky = Array.from({ length: 48 }, (_, i) => {
  const y = (i + .5) / 48;
  return circle(i * 2.399963).multiplyScalar(Math.sqrt(1 - y * y)).setY(y);
});
function skyBake(boughs) {
  const proxies = boughs.map(([x, y, z, r, h]) => {
    const scale = vec(.8 * r, .78 * h, .73 * r);
    return { centre: vec(x, y, z), scale, rays: sky.map(d => d.clone().divide(scale).normalize()) };
  });
  return point => {
    const blocked = new Uint8Array(sky.length);
    for (const { centre, scale, rays } of proxies) {
      const p = point.clone().sub(centre).divide(scale);
      if (p.y > 1) continue;
      const limit = p.lengthSq() - 1;
      if (limit <= 0) return 0;
      for (let i = 0; i < rays.length; ++i) {
        const along = p.dot(rays[i]);
        if (along < 0 && along * along > limit) blocked[i] = 1;
      }
    }
    return 1 - blocked.reduce((a, b) => a + b) / sky.length;
  };
}

function part() {
  const positions = [], normals = [], colours = [], indices = [], uv = [];
  return {
    positions, normals, colours, indices, uv,
    add(point, normal, colour, u = 0, v = 0) {
      positions.push(...point);
      uv.push(u, v);
      normals.push(...normal.normalize());
      colours.push(...colour.map(v => Math.round(255 * Math.min(1, v))), 255);
      return positions.length / 3 - 1;
    },
    bridge(a, b, n, seam = false) {
      for (let i = 0; i < n; ++i) {
        const j = seam ? i + 1 : (i + 1) % n;
        indices.push(a + i, b + i, a + j, a + j, b + i, b + j);
      }
    }
  };
}

function wood(tree, far, bake, middle) {
  const mesh = part();
  // Round the turn into a joint without moving its socket or the leaf tips.
  // Restrict the length of the tangent on the short side of an elbow.
  function round(points, radii, sides, phase, trunk = false) {
    const path = [], widths = [], steps = [];
    const last = points.length - 1;
    const tangent = points.map((p, i) => {
      const a = p.clone().sub(points[i - 1] ?? p);
      const b = (points[i + 1] ?? p).clone().sub(p);
      return a.normalize().add(b.normalize()).normalize();
    });
    for (let i = 0; i < last; ++i) {
      const a = points[i], b = points[i + 1], length = a.distanceTo(b);
      // The low rings on D also receive the hand-built western root folds.
      const fixed = trunk && i < (tree === trees.d ? 2 : 1);
      const count = fixed ? 1 : trunk ? (i < 5 ? 4 : 2) : (i === 0 ? 4 : i < 3 ? 2 : 1);
      for (let j = 0; j < count; ++j) {
        const t = j / count, s = 1 - t;
        const p = a.clone().lerp(b, t * t * (3 - 2 * t))
          .addScaledVector(tangent[i], length * s * s * t)
          .addScaledVector(tangent[i + 1], -length * s * t * t);
        let r = radii[i] * s + radii[i + 1] * t;
        if (!trunk && i === 0) {
          // A buried socket, then a flared branch collar that runs out
          // along the grain before the limb returns to its natural taper.
          r *= [ .61, 1.18, 1.09, 1.02 ][j];
        }
        path.push(p);
        widths.push(r);
        steps.push(i + t);
      }
    }
    limb([...path, points[last]], [...widths, radii[last]], sides, phase, [...steps, last], trunk);
  }
  // Transport a radial frame along each bough, with a slight twist in the grain.
  function limb(points, radii, sides, phase, steps, trunk) {
    let u = circle(phase), distance = 0;
    for (let k = 0; k < points.length; ++k) {
      if (k) distance += points[k].distanceTo(points[k - 1]);
      const step = steps ? steps[k] : k;
      const fixed = trunk && step <= (tree === trees.d ? 2 : 1);
      const next = fixed ? vec(...tree.stem[k + 1]) : points[k + 1] ?? points[k];
      const axis = next.clone().sub(points[k - 1] ?? points[k]).normalize();
      if (Math.abs(u.dot(axis)) > .97) u = up.clone();
      const v = u.clone().cross(axis).normalize();
      u = axis.clone().cross(v);
      const start = mesh.positions.length / 3;
      // Collapse the far twig end to one point under the foliage.
      if (radii[k] === 0) {
        const end = mesh.add(points[k], axis, [.115, .067, .052], .5, distance / 2);
        for (let i = 0; i < sides; ++i)
          mesh.indices.push(start - sides - 1 + i, end, start - sides + i);
        break;
      }
      for (let i = 0; i <= sides; ++i) {
        const angle = tau * i / sides + step * .091;
        const radial = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
        const flute = Math.sin(3 * angle + phase) * .65 + Math.cos(5 * angle - phase) * .35;
        const detailed = steps && !fixed;
        const grain = angle + .15 * Math.sin(4 * distance + phase + angle);
        const rib = detailed ? Math.cos(5 * grain + phase - .81 * distance) : 0;
        // The pale roll runs out from the collar. Sunken furrows pick up
        // the cooler sky colour. Vary the growth lines along the bough,
        // keeping both copies of the seam on the same turn of the grain.
        const collar = detailed && !trunk ? Math.exp(-((step - .36) ** 2) * 24) : 0;
        const split = detailed ? Math.cos(grain * 3 + distance * 4.9 + Math.sin(2 * angle)) : 0;
        const scale = 1 + flute * (k || detailed ? .066 : .18) + .057 * rib + .035 * split + .075 * collar;
        const p = points[k].clone().addScaledVector(radial, radii[k] * scale);
        if (points[k].y === 0) p.y = 0;
        if (detailed) {
          const patch = Math.sin(13 * distance + 3 * angle) * Math.cos(3 * grain - distance);
          const peeled = Math.max(0, .62 * split + .42 * patch + .34 * rib);
          const edge = Math.min(1, Math.max(0, .38 + .31 * flute + .20 * rib + .21 * radial.y + .32 * peeled + .32 * collar));
          const value = (.68 + .49 * bake(p)) * (1 + .27 * peeled + .19 * collar + .13 * patch);
          const color = [.134 + .306 * edge, .092 + .137 * edge, .104 + .028 * edge].map(x => x * value);
          const axisBend = Math.sin(5 * grain + phase - .81 * distance);
          const normal = radial.addScaledVector(axis.clone().cross(radial), -.17 * axisBend);
          const uBark = i / sides + .032 * Math.sin(5 * distance + angle) + .026 * split;
          const from = trunk ? tree.stem[1][1] : 0;
          const vBark = distance / 2 + Math.max(0, distance - from) * 1.08 + .055 * rib;
          mesh.add(p, normal, color, uBark, vBark);
        } else {
          const light = (.62 + .55 * bake(p)) * (1 + .23 * flute + .18 * radial.y);
          const base = Math.min(1, .48 + p.y * .86);
          mesh.add(p, radial, [.254 * light * base, .141 * light * base, .098 * light], i / sides, distance / 2);
        }
      }
      if (k) mesh.bridge(start - sides - 1, start, sides, true);
    }
  }
  const stem = tree.stem.map(p => vec(...p));
  const radii = tree.stem.map(p => p[3]);
  if (far) limb([stem[0], ...stem.slice(2)], [.31, ...radii.slice(2)], 4, .7);
  else if (middle) limb(stem, radii, 5, .7);
  else {
    round(stem, radii, 12, .7, true);
    // Tapered buttresses emerge naturally out of the lower trunk and end
    // below the 20 cm planting line, even on the allowed shallow slopes.
    for (let i = 0; i < 5; ++i) {
      const a = i * 2.4 + (tree === trees.b ? 1.2 : 0);
      const knee = stem[1].clone().addScaledVector(circle(a), .215).setY(.34);
      const base = circle(a + .18).multiplyScalar(.41);
      const toe = circle(a + .21).multiplyScalar(.56 + .14 * Math.sin(i * 3.6));
      limb([stem[1].clone().lerp(stem[2], .39), knee, base.setY(.135), toe], [.12, .142, .115, 0], 4, a);
    }
  }
  tree.forks.forEach(([joint, a, b, bendPoint], i) => {
    const origin = stem[joint], end = vec(...a), second = vec(...b);
    const fork = end.clone().lerp(second, .43).lerp(origin, i ? .42 : .29);
    const cross = end.clone().sub(origin).cross(up).normalize();
    fork.addScaledVector(cross, .22 * Math.cos(i * 2.4));
    fork.y -= i === 0 ? .17 : .28;
    if (bendPoint) fork.set(...bendPoint);
    const radius = i === 0 ? .174 : .154 - joint * .012;
    const elbow = origin.clone().lerp(fork, .51).addScaledVector(cross, .13 * Math.sin(i + 1));
    elbow.y += i < 2 ? .215 : -.081;
    if (far) {
      limb([origin, fork, end], [radius, .091, 0], 3, i);
      limb([fork, second], [.078, 0], 3, i);
    } else if (middle) {
      limb([origin, elbow, fork, end], [radius, radius * .8, .091, 0], 3, i);
      limb([fork, second], [.078, 0], 3, i);
    } else {
      // Low leaders climb first, higher limbs reach sideways then lift.
      const tip = fork.clone().lerp(end, .59).addScaledVector(cross, .14 * Math.cos(i));
      tip.y -= Math.min(.21, (end.y - fork.y) * .33);
      const bend = fork.clone().lerp(second, .55).addScaledVector(cross, -.16);
      bend.y -= .14;
      round([origin, elbow, fork, tip, end], [radius, radius * .8, .083, .049, .015], i === 0 ? 9 : 6, i);
      limb([fork, bend, second], [.075, .039, .012], 4, i);
      for (const [start, target, direction] of [[tip, end, 1], [bend, second, -1]]) {
        const shoot = start.clone().lerp(target, .28).addScaledVector(cross, direction * .23);
        limb([start, shoot, target.clone().addScaledVector(cross, direction * .3)], [.034, .017, 0], 3, i);
      }
    }
  });
  return mesh;
}

// Fit two staggered rings to the actual main mass and its three shoulders.
// Weight exposed samples along each ring direction. A radial component keeps
// neighbouring support points separate when a large shoulder spans a sector.
function distantLobe(out, shell, centre, r, h, phase) {
  const scale = vec(r, h, .9 * r);
  const samples = Array.from({ length: shell.positions.length / 3 }, (_, k) => ({
    p: vec().fromArray(shell.positions, 3 * k).sub(centre).divide(scale),
    n: vec().fromArray(shell.normals, 3 * k),
    c: vec().fromArray(shell.colours, 4 * k).multiplyScalar(1 / 255),
  }));
  function sample(dir) {
    const point = vec(), normal = vec(), colour = vec();
    let total = 0;
    for (const { p, n, c } of samples) {
      const along = dir.dot(p);
      const weight = Math.exp(8 * (along - .64 * (p.lengthSq() - along * along)));
      point.addScaledVector(p, weight);
      normal.addScaledVector(n, weight);
      colour.addScaledVector(c, weight);
      total += weight;
    }
    point.divideScalar(total).multiplyScalar(1.3).lerp(dir, 0.25).multiply(scale).add(centre);
    normal.normalize().lerp(dir, 0.3).normalize();
    return out.add(point, normal, colour.divideScalar(total).toArray());
  }
  // Stagger a triangular base against a five-point shoulder and a single peak.
  const start = out.positions.length / 3;
  for (let i = 0; i < 3; ++i) sample(circle(phase + tau * i / 3).setY(-.86).normalize());
  for (let i = 0; i < 5; ++i) sample(circle(phase + tau * (i + .5) / 5).setY(.42).normalize());
  const top = sample(up);
  out.positions[3 * top + 1] = centre.y + h;
  const faces = [0,1,2, 0,3,1, 0,2,7, 0,7,3, 1,5,2, 1,3,4, 1,4,5,
    2,5,6, 2,6,7, 3,8,4, 3,7,8, 4,8,5, 5,8,6, 6,8,7];
  for (const i of faces) out.indices.push(start + i);
  // Match outer support from each near surface direction. The active vertices
  // share the correction at a corner instead of lifting a whole ring.
  const dirs = samples.map(({ p }) => p.clone().normalize());
  const support = dirs.map(d => Math.max(...samples.map(v => d.dot(v.p))));
  const hull = Array.from({ length: 9 }, (_, i) =>
    vec().fromArray(out.positions, (start + i) * 3).sub(centre).divide(scale));
  for (let iter = 0; iter < 4; iter++) {
    const shifts = hull.map(() => vec()), hits = hull.map(() => 0);
    dirs.forEach((d, j) => {
      const k = hull.reduce((k, p, i) => d.dot(p) > d.dot(hull[k]) ? i : k, 0);
      shifts[k].addScaledVector(d, support[j] - d.dot(hull[k]));
      hits[k]++;
    });
    hull.forEach((p, i) => { if (hits[i]) p.addScaledVector(shifts[i], 1 / hits[i]); });
  }
  // A convex hull fills the gaps between the projecting lateral tufts.
  // Pull its sides back slightly to keep the apparent area across the cut.
  hull.forEach((p, i) => p.multiply(vec(.965, 1.10, .965)).multiply(scale).add(centre).toArray(out.positions, (start + i) * 3));
  out.positions[3 * top + 1] = centre.y + h;
}

function middleLobe(out, shell, rim, tips, centre) {
  // Keep the same uneven rim, crease normals and painted colour breaks.
  // Every second shoulder and skirt vertex survives. Each side tuft pulls
  // only the vertex at its own attachment, preserving the intervening gaps.
  const start = out.positions.length / 3;
  const point = i => vec().fromArray(shell.positions, 3 * i);
  function keep(i, p = point(i)) {
    const n = vec().fromArray(shell.normals, 3 * i);
    const c = vec().fromArray(shell.colours, 4 * i).multiplyScalar(1 / 255);
    out.add(p, n, c.toArray());
  }
  keep(0);
  keep(1);
  for (let i = 0; i < 10; ++i) {
    const tuft = tips.find(t => t.index === i);
    const p = rim[i].p.clone();
    if (tuft) p.lerp(tuft.p, .83);
    keep(12 + i, p.lerp(centre, -.064));
  }
  for (let i = 0; i < 10; i += 2) {
    keep(2 + i, point(2 + i).lerp(centre, -.21));
    keep(22 + i, point(22 + i).lerp(centre, -.13));
  }
  const face = (a, b, c) => out.indices.push(start + a, start + b, start + c);
  for (let j = 0; j < 10; j += 2) {
    const a = 2 + j, b = 3 + j, c = 2 + (j + 2) % 10;
    const lo = 12 + j, next = 12 + (j + 2) % 10;
    face(0, lo, next);
    face(lo, a, b);
    face(lo, b, next);
    face(next, b, c);
    face(1, next + 1, lo + 1);
    face(a, lo + 1, b);
    face(b, lo + 1, next + 1);
    face(b, next + 1, c);
  }
}

function sprayVisibility(boughs) {
  // Bake visibility over the whole horizon, not just the sky. A dangling
  // spray in the shade can still define the outside of a silhouette.
  const directions = Array.from({ length: 24 }, (_, i) =>
    circle(i * tau / 24).setY([-.26, .06, .36][i % 3]).normalize());
  const volumes = boughs.map(([x, y, z, r, h]) => {
    const scale = vec(.87 * r, .83 * h, .81 * r);
    return { centre: vec(x, y, z), scale, rays: directions.map(d => d.clone().divide(scale).normalize()) };
  });
  return (point, normal) => {
    const covered = new Uint8Array(directions.length);
    for (const { centre, scale, rays } of volumes) {
      const p = point.clone().sub(centre).divide(scale);
      const limit = p.lengthSq() - 1;
      if (limit <= 0) return 0;
      for (let i = 0; i < rays.length; ++i) {
        const along = p.dot(rays[i]);
        if (along < 0 && along * along > limit) covered[i] = 1;
      }
    }
    return directions.reduce((v, d, i) => v + (covered[i] ? 0 : Math.abs(normal.dot(d))), 0);
  };
}

function keepSprays(leaves, sprays, budget) {
  // Preserve the highest projected coverage across all visible faces.
  sprays.sort((a, b) => b.score / (b.short ? 1 : 1.55) - a.score / (a.short ? 1 : 1.55));
  for (const { mesh, first, short } of sprays) {
    const count = short ? 4 : 6;
    if (budget < count - 2) continue;
    budget -= count - 2;
    const start = leaves.positions.length / 3;
    for (let k = first; k < first + count; ++k) {
      leaves.positions.push(...mesh.positions.slice(k * 3, k * 3 + 3));
      leaves.normals.push(...mesh.normals.slice(k * 3, k * 3 + 3));
      leaves.colours.push(...mesh.colours.slice(k * 4, k * 4 + 4));
      leaves.uv.push(...mesh.uv.slice(k * 2, k * 2 + 2));
    }
    for (let a = start; a < start + count - 2; a += 2)
      leaves.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

function foliage(tree, far, bake, middle) {
  const leaves = part(), sprays = [];
  const boughs = [...tree.forks.flatMap(([, a, b]) => [a, b]), tree.leader];
  const rank = middle && sprayVisibility(boughs);
  function cluster([x, y, z, r, h], index) {
    const mesh = far || middle ? part() : leaves;
    const rng = seed(index * 31281 + (tree.seed ?? 4217));
    const phase = rng() * tau, centre = vec(x, y, z), warmth = rng();
    const tilt = circle(phase).multiplyScalar(.21 + .22 * rng());
    const spreadAxis = phase + 1.65 * rng();
    function vertex(p, n, u = 0, v = 0) {
      const exposure = bake(p);
      const value = (.38 + .62 * exposure) * (.77 + .23 * n.y) * (.9 + .19 * warmth);
      return mesh.add(p, n, [(.136 + .16 * warmth) * value, .54 * value, .116 * value + .021], u, v);
    }
    // The underside recedes towards the branch. Stagger the sunlit upper
    // rim and shadowed lower rim so even small masses avoid a pointed base.
    function lobe(origin, radius, height, count, bearing, small) {
      const axis = circle(bearing);
      const bottom = vertex(origin.clone().addScaledVector(axis, -.18 * radius)
        .setY(origin.y - height * .78), vec(0, -1, 0));
      const top = vertex(origin.clone().addScaledVector(axis, .16 * radius)
        .setY(origin.y + height), up.clone());
      const rings = small ? [[-.45, .71], [.36, .89]] : [[-.46, .71], [.08, 1], [.6, .68]];
      const rim = [], skirt = [];
      let start;
      const length = .08 + .17 * rng();
      const lobes = small ? 2 : 3 + (index % 2);
      for (const [elevation, breadth] of rings) {
        start = mesh.positions.length / 3;
        for (let i = 0; i < count; ++i) {
          const angle = bearing + tau * (i + .46 * elevation) / count;
          const d = circle(angle);
          const notch = Math.sin(lobes * angle + phase);
          const spread = breadth * (.85 + .23 * notch + rng() * .21);
          const dy = elevation + tilt.dot(d) * .78 + (rng() - .5) * .39;
          const p = origin.clone().addScaledVector(d, radius * spread)
            .addScaledVector(axis, radius * spread * length * d.dot(axis));
          p.y += height * dy;
          const n = d.clone().setY(1.44 * elevation + .12 + .17 * notch + (rng() - .5) * .45).normalize();
          vertex(p, n);
          if (elevation < -.1) skirt.push(p);
          if (elevation > 0 && elevation < .5) rim.push({ p, d, lower: skirt[i] });
        }
        if (start > bottom + 2) mesh.bridge(start - count, start, count);
      }
      for (let i = 0; i < count; ++i) {
        const j = (i + 1) % count;
        mesh.indices.push(bottom, bottom + 2 + i, bottom + 2 + j, top, start + j, start + i);
      }
      return rim;
    }
    const rim = lobe(centre, r * .82, h, 10, spreadAxis, false);
    const tips = [];
    // Seat each lateral tuft on a projecting sector, leaving the adjacent
    // notch empty. Only the outside of that tuft trails a spray of leaves.
    const sideCount = index % 3 === 0 ? 3 : 4;
    for (let j = 0; j < sideCount; ++j) {
      const i = (Math.floor(j * rim.length / sideCount) + index) % rim.length;
      const { p, d } = rim[i];
      const shoulder = p.clone().lerp(centre, .09);
      shoulder.y += h * (rng() * .98 - .5);
      const tuft = lobe(shoulder, r * (.23 + .21 * rng()), h * (.31 + .26 * rng()), 5,
        Math.atan2(d.z, d.x), true);
      tips.push({ ...tuft[0], index: i });
    }
    if (far) return distantLobe(leaves, mesh, centre, r, h, phase);
    if (middle) middleLobe(leaves, mesh, rim, tips, centre);
    // A pair of curved, back-to-back strips carries a pinnate branch. UV.x
    // above 1 identifies the strips; the solid masses have zero UVs.
    const primary = rim.length;
    rim.push(...tips);
    for (let i = 0; i < rim.length; ++i) {
      const { p, d, lower } = rim[i], tangent = d.clone().cross(up);
      const hanging = (i + index) % 3 === 0;
      // Keep the stem embedded even after mips thin out the alpha edge.
      const base = (hanging ? lower : p).clone().lerp(centre, .13);
      const elevation = hanging ? -.52 - rng() * 1.12 : rng() * 1.57 - .45;
      const reach = r * (.51 + rng() * .31) * (i >= primary ? .78 : hanging ? .88 : 1);
      const face = d.clone().setY(elevation).normalize();
      const side = tangent.applyAxisAngle(face, rng() * 1.65 - .81);
      const normal = face.clone().setY(elevation * .52 + .15).normalize();
      const first = mesh.positions.length / 3;
      const slot = (index * 5 + i) % 2, flip = (i + index) % 3 ? 1 : -1;
      const width = reach * (.49 + .14 * Math.sin(i * 5 + index));
      if (middle) {
        const point = base.clone().addScaledVector(face, reach * .65);
        const score = width * reach * rank(point, face.clone().cross(side).normalize());
        sprays.push({ first, mesh, score, short: false });
      }
      for (const t of [0, .48, 1]) {
        const mid = base.clone().addScaledVector(face, reach * t);
        mid.y += reach * (.23 * t - .4 * t * t);
        const twist = side.clone().applyAxisAngle(face, flip * .53 * t);
        for (const sign of [-1, 1]) {
          const q = mid.clone().addScaledVector(twist, width * sign);
          vertex(q, normal.clone().addScaledVector(twist, sign * .12), 1.25 + .5 * slot + sign * flip * .25, t);
        }
      }
      for (const a of [first, first + 2]) {
        mesh.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      // Short, downward-facing sprays interrupt the outer lip. The other
      // side of the crown remains open where the low stems fork.
      if (i >= primary || hanging) continue;
      const toe = lower.clone().addScaledVector(d, reach * .43);
      toe.y -= reach * (.37 + rng() * .39);
      const sideAxis = side.clone().addScaledVector(up, .8 * flip).normalize();
      const start = mesh.positions.length / 3;
      const stem = lower.clone().lerp(centre, .12);
      if (middle) {
        const point = stem.clone().lerp(toe, .67);
        const axis = toe.clone().sub(stem);
        const score = width * axis.length() * rank(point, axis.cross(sideAxis).normalize());
        sprays.push({ first: start, mesh, score, short: true });
      }
      for (const [t, point] of [[0, stem], [1, toe]]) for (const sign of [-1, 1]) {
        const corner = point.clone().addScaledVector(sideAxis, width * sign);
        vertex(corner, d.clone().setY(-.44), 1.75 - .5 * slot + sign * .25, t);
      }
      mesh.indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3,
        start, start + 2, start + 1, start + 2, start + 3, start + 1);
    }
  }
  boughs.forEach(cluster);
  if (middle) keepSprays(leaves, sprays, 16 * boughs.length);
  return leaves;
}

// Oblique projections stretch the paint into long streaks under the canopy.
// Bake box-projected UVs per solid triangle at both distances, sharing a
// vertex wherever the projection axis agrees. Negative U tags these islands.
function unwrapCrown(mesh) {
  const out = part(), mapped = new Map();
  const p = i => vec().fromArray(mesh.positions, 3 * i);
  // The radius limit can turn a steep rim away from its painted normals.
  // Keep those normals on the outside of the solid faces before splitting UVs.
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const face = mesh.indices.slice(i, i + 3);
    if (mesh.uv[2 * face[0]] > 0) continue;
    const [a, b, c] = face.map(p);
    const n = b.sub(a).cross(c.sub(a)).normalize();
    for (const id of face) {
      const v = vec().fromArray(mesh.normals, id * 3);
      const dot = n.dot(v);
      if (dot < .06) v.addScaledVector(n, .06 - dot).normalize().toArray(mesh.normals, id * 3);
    }
  }
  for (let j = 0; j < mesh.indices.length; j += 3) {
    const face = mesh.indices.slice(j, j + 3);
    let axis = 3;
    if (mesh.uv[2 * face[0]] === 0) {
      const [a, b, c] = face.map(p);
      const n = b.sub(a).cross(c.sub(a)).toArray().map(Math.abs);
      axis = n.indexOf(Math.max(...n));
    }
    for (const i of face) {
      const key = i * 4 + axis;
      if (!mapped.has(key)) {
        const v = p(i);
        const uv = axis === 3 ? mesh.uv.slice(2 * i, 2 * i + 2)
          : [-4 - (axis === 0 ? v.z : v.x), axis === 1 ? v.z : v.y];
        mapped.set(key, out.positions.length / 3);
        out.positions.push(...v);
        out.normals.push(...mesh.normals.slice(3 * i, 3 * i + 3));
        out.colours.push(...mesh.colours.slice(4 * i, 4 * i + 4));
        out.uv.push(...uv);
      }
      out.indices.push(mapped.get(key));
    }
  }
  return out;
}

// GLB with one primitive per part. The scatter loader merges both parts for
// instancing; node extras keep the toon mask independent of the bark colours.
function writeModel(file, bark, leaves) {
  const doc = {
    asset: { version: '2.0', generator: 'X-51 canopy-grove' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [{ mesh: 0, name: 'Wood' }, { mesh: 1, name: 'Foliage', extras: { stationCrown: true } }],
    meshes: [], bufferViews: [], accessors: [], buffers: []
  };
  let length = 0;
  const chunks = [];
  function add(values, width, componentType, range) {
    const bytes = Buffer.from(values.buffer);
    const bufferView = doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length }) - 1;
    const pad = (4 - bytes.length % 4) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    length += bytes.length + pad;
    return doc.accessors.push({
      bufferView, componentType, count: values.length / width, type: width === 1 ? 'SCALAR' : 'VEC' + width, ...range
    }) - 1;
  }
  for (const mesh of [bark, leaves]) {
    const positions = new Float32Array(mesh.positions);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    const attributes = {
      POSITION: add(positions, 3, 5126, { min, max }),
      NORMAL: add(new Float32Array(mesh.normals), 3, 5126),
      TEXCOORD_0: add(new Float32Array(mesh.uv), 2, 5126),
      COLOR_0: add(new Uint8Array(mesh.colours), 4, 5121, { normalized: true })
    };
    const indices = add(new Uint16Array(mesh.indices), 1, 5123);
    doc.meshes.push({ primitives: [{ attributes, indices }] });
  }
  doc.buffers.push({ byteLength: length });
  const json = JSON.stringify(doc);
  const data = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const header = words => Buffer.from(new Uint32Array(words).buffer);
  const bytes = Buffer.concat([
    header([0x46546c67, 2, 28 + data.length + length, data.length, 0x4e4f534a]),
    data, header([length, 0x004e4942]), ...chunks
  ]);
  fs.writeFileSync(path.join(__dirname, file), bytes);
  console.log(file, (bark.indices.length + leaves.indices.length) / 3, 'triangles,', bytes.length, 'bytes');
}

for (const [name, tree] of Object.entries(trees)) {
  const bake = skyBake([...tree.forks.flatMap(([, a, b]) => [a, b]), tree.leader]);
  for (const suffix of ['', '-mid', '-far']) {
    const far = suffix === '-far', middle = suffix === '-mid';
    const leaves = foliage(tree, far, bake, middle);
    // Keep the original clearance radius, including outlying leaf tips.
    for (let i = 0; i < leaves.positions.length; i += 3) {
      const p = leaves.positions, radius = Math.hypot(p[i], p[i + 2]);
      p[i + 1] = Math.min(p[i + 1], tree.leader[1] + tree.leader[4]);
      if (radius > 2.3) {
        const scale = (2.3 + .3 * Math.tanh((radius - 2.3) / .3)) / radius;
        p[i] *= scale;
        p[i + 2] *= scale;
      }
    }
    writeModel(`canopy-${name}${suffix}.glb`, wood(tree, far, bake, middle), unwrapCrown(leaves));
  }
}

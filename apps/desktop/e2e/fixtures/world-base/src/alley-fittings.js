import * as THREE from 'three';
import { RoundedBoxGeometry } from '../upstream/petalwake/vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Frame, GB, rawOf } from '../upstream/sakuragaoka/src/world/houses/gb.js';
import { addAlleyPots, paintCartons } from './alley-props.js';

const cleanupNotes = [
  { x: .56, y: 1.53, u: 248, title: '日曜 朝８時', ink: '#904635', paper: '#eee5c8' },
  { x: .32, y: 1.35, u: 330, title: '公園集合', ink: '#285752', paper: '#b4ccca' },
];

// Left tile of a 1024 by 512 trim sheet. The upper half is a concrete kick
// course, followed by enamel unit plates, pressed metal and parcel labels.
export function paintAlleyTrim(g) {
  paintCartons(g);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 512);
  const concrete = g.createLinearGradient(0, 8, 0, 246);
  for (const [v, c] of [[0, '#6a726d'], [.04, '#e1d8bf'], [.11, '#c4c0ac'], [.65, '#a9a89a'], [1, '#696b60']]) {
    concrete.addColorStop(v, c);
  }
  g.fillStyle = concrete;
  g.fillRect(0, 0, 512, 254);
  // A few broad trowel passes follow the four existing courses. Keep the
  // joints and the contact wash visible through the thin mineral colour.
  for (const [i, tint] of ['#c8ae83', '#738887', '#e7daba', '#98836e'].entries()) {
    const x = 8 + i * 124;
    const skim = g.createLinearGradient(x, 46, x + 112, 216);
    skim.addColorStop(0, tint + '12');
    skim.addColorStop(.58, tint + '34');
    skim.addColorStop(.61, tint + '18');
    skim.addColorStop(1, tint + '08');
    g.fillStyle = skim;
    g.fillRect(x + 2, 8, 120, 238);
  }
  for (let x = 8; x <= 504; x += 124) {
    g.fillStyle = '#6f776f';
    g.fillRect(x - 2, 8, 4, 238);
    g.fillStyle = '#dad6be';
    g.fillRect(x + 2, 8, 2, 238);
    for (let i = 0; i < 14; i++) {
      const t = Math.sin(x * 31 + i * 17);
      g.fillStyle = 'rgba(97,88,59,.11)';
      g.fillRect(x + t * 12, 12, 4, 58 + t * 33 + i);
    }
  }
  for (let i = 0; i < 380; i++) {
    g.fillStyle = i % 3 ? 'rgba(51,54,49,.18)' : 'rgba(255,251,221,.27)';
    g.fillRect((83 * i) % 512, (i * i * 37) % 243, 2 + i % 6, 1 + i % 3);
  }
  for (let i = 0; i < 3; i++) {
    const x = 8 + i * 168;
    g.fillStyle = '#284f57';
    g.fillRect(x, 270, 152, 80);
    g.strokeStyle = '#e3cc91';
    g.lineWidth = 3;
    g.strokeRect(x + 5, 275, 142, 70);
    g.font = 'bold 56px sans-serif';
    g.textAlign = 'center';
    g.fillStyle = '#fff9df';
    g.fillText(String(101 + i), x + 76, 330);
  }
  const channel = g.createLinearGradient(0, 372, 0, 488);
  for (const [t, c] of [[0, '#383e43'], [.11, '#e7eadb'], [.19, '#fbfff7'], [.26, '#bbc7c2'],
    [.66, '#93a9aa'], [.77, '#b8c6bc'], [.82, '#526874'], [.9, '#6a8489'], [1, '#39454b']]) {
    channel.addColorStop(t, c);
  }
  g.fillStyle = channel;
  g.fillRect(0, 360, 224, 152);
  g.fillStyle = '#f7f2de';
  g.fillRect(246, 374, 164, 113);
  g.fillStyle = '#783724';
  g.fillRect(246, 374, 164, 19);
  g.fillStyle = '#383937';
  for (let i = 0; i < 32; i++) g.fillRect(255 + i * 3, 446, 1 + i % 2, 32);
  for (let i = 0; i < 4; i++) g.fillRect(255, 400 + i * 10, 68 + (i * 25) % 75, 4);
  for (const [i, readout] of ['1286.4', '0934.6'].entries()) {
    const y = 364 + 57 * i;
    g.fillStyle = '#eff1dc';
    g.fillRect(419, y, 90, 51);
    g.fillStyle = '#243c38';
    g.fillRect(423, y + 3, 82, 26);
    g.font = 'bold 20px monospace';
    g.fillStyle = '#b9ebc2';
    g.fillText(readout, 464, y + 23);
    g.fillStyle = '#2b3c41';
    g.font = 'bold 16px sans-serif';
    g.fillText('kWh', 464, y + 46);
  }
  // Leave the shipping label and the plain-colour swatch untouched. The
  // unused lower margin holds two strips for the cleanup time and meeting spot.
  for (const { u, title, ink } of cleanupNotes) {
    g.fillStyle = ink;
    g.fillRect(u - 2, 492, 82, 20);
    g.fillStyle = '#fff6d9';
    g.font = 'bold 15px sans-serif';
    g.fillText(title, u + 39, 507, 72);
  }
}

const white = [.455, .04];
const region = (x, y, w, h) => ({ rect: [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512], white });
const plain = { rect: [...white, ...white], white };
const rib = region(16, 372, 190, 116);
const enamel = '#e6ede2', deep = '#375158', aqua = '#7da19a', bronze = '#c79858', seal = '#34343d';

// Fold the perimeter back into the original steel leaf. Each contour carries
// its own enamel colour, from the contact groove to the rolled lip and dish.
function pressedPanel(height) {
  return rawOf('alley-press-' + height, () => {
    const positions = [], colours = [], indices = [];
    const cornerSteps = 6, count = 4 * (cornerSteps + 1);
    for (const [inset, depth, tint] of [
      [0, -.001, '#b5b4a8'], [.006, .003, '#768385'], [.012, .004, '#9fa99f'],
      [.021, .012, '#e1dfc9'], [.027, .013, '#eae8d7'], [.034, .012, '#b6b9a9'],
      [.046, .005, '#969f99'], [.051, .005, '#adb6ae'], [.062, .005, '#dad7c8'],
    ]) {
      const first = positions.length / 3, r = .078 - inset;
      for (let corner = 0; corner < 4; corner++) {
        const cx = (corner === 0 || corner === 3 ? 1 : -1) * (.374 - .078);
        const cy = (corner < 2 ? 1 : -1) * (height / 2 - .078);
        for (let k = 0; k <= cornerSteps; k++) {
          const a = (corner + k / cornerSteps) * Math.PI / 2;
          const y = cy + r * Math.sin(a);
          positions.push(cx + r * Math.cos(a), y, depth);
          const c = new THREE.Color(tint).multiplyScalar(.91 + .16 * y / height);
          colours.push(c.r, c.g, c.b);
        }
      }
      if (first) for (let j = 0; j < count; j++) {
        const a = first + j, b = first + (j + 1) % count;
        indices.push(a - count, b - count, b, a - count, b, a);
      }
    }
    const face = positions.length / 3 - count;
    // Stop the corner fans at their centres. Carrying a narrow triangle
    // across the dish catches a diagonal glint in the otherwise flat enamel.
    const centre = face + count, span = cornerSteps + 1;
    for (let corner = 0; corner < 4; ++corner) {
      const a = centre + corner, b = centre + (corner + 1) % 4;
      const j = face + corner * span, next = face + (corner + 1) % 4 * span;
      const y = (corner < 2 ? 1 : -1) * (height / 2 - .078);
      positions.push((corner === 0 || corner === 3 ? 1 : -1) * (.374 - .078), y, .005);
      const c = new THREE.Color('#dad7c8').multiplyScalar(.91 + .16 * y / height);
      colours.push(c.r, c.g, c.b);
      for (let k = j; k < j + cornerSteps; ++k) indices.push(a, k, k + 1);
      indices.push(a, j + cornerSteps, next, a, next, b);
    }
    indices.push(centre, centre + 1, centre + 2, centre, centre + 2, centre + 3);
    const panel = new THREE.BufferGeometry();
    panel.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    panel.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    panel.setIndex(indices);
    panel.computeVertexNormals();
    return panel;
  });
}

export function buildAlleyFittings(root, ctx, material, baseY, parcels, riser) {
  // Mirror the 4F apartment rear frame. Door faces lie at -175 mm, with the
  // existing handles, spyholes and letter slots printed on the steel atlas.
  const gb = new GB(ctx), rear = Frame.at(gb, 2, baseY, -131, Math.PI);
  function box(f, color, w, h, d, x, y, z, uv = plain, contact) {
    f.box(material, color, w, h, d, x, y, z, { uv, contact });
  }
  const uvx = [0, 0, ...white];
  function tube(f, color, r, len, x, y, z, rotation = {}) {
    f.cyl(material, color, r, len, x, y, z, { ...rotation, seg: 12, uvx });
  }
  const alongX = { rz: Math.PI / 2 }, alongZ = { rx: Math.PI / 2 };
  // Sweep a folded edge along X, or vertically on a mirrored jamb. Pairs
  // of consecutive section points give a real bevel with its own normal.
  function trim(f, x, y, span, section, side = 0) {
    const p = [], n = [], c = [], i = [];
    for (let j = 1; j < section.length; j++) {
      const a = section[j - 1], b = section[j], first = p.length / 3;
      const du = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(du, dz);
      for (const [u, z, tint] of [a, b]) {
        const color = new THREE.Color(tint);
        for (const t of [-span / 2, span / 2]) {
          if (side) p.push(side * u, -side * t, z);
          else p.push(t, u, z);
          n.push(-side * dz / length, side ? 0 : -dz / length, du / length);
          c.push(color.r, color.g, color.b);
        }
      }
      i.push(first, first + 1, first + 3, first, first + 3, first + 2);
    }
    f.raw(material, null, { p, n, c, i, u: new Float32Array(p.length / 3 * 2) }, x, y, 0, { uvx });
  }
  const escutcheon = rawOf('alley-lock', () => new RoundedBoxGeometry(.181, .28, .029, 2, .013));
  const handle = rawOf('alley-lever', () => {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(.314, 0, -.123), new THREE.Vector3(.314, 0, -.095),
      new THREE.Vector3(.295, 0, -.073), new THREE.Vector3(.245, -.002, -.066),
      new THREE.Vector3(.171, -.008, -.071), new THREE.Vector3(.153, -.008, -.089),
    ]);
    const tube = new THREE.TubeGeometry(path, 18, .016, 12);
    const n = tube.attributes.normal, colours = [];
    for (let j = 0; j < n.count; j++) {
      const c = new THREE.Color('#926338').lerp(new THREE.Color('#ffda8d'), .5 + .5 * n.getY(j));
      colours.push(c.r, c.g, c.b);
    }
    tube.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    return tube;
  });
  const handleEnd = rawOf('alley-grip-end', () => new THREE.SphereGeometry(.016, 12, 8));
  const flap = rawOf('alley-mail-flap', () => new RoundedBoxGeometry(.355, .046, .012, 2, .005));
  for (const [i, x] of [-4, 0, 4].entries()) {
    const f = rear.sub(x, .16, 0);
    for (const side of [-1, 1]) {
      box(f, deep, .094, 2.158, .07, side * .52, 1.079, .021, plain, [1, .6, 1]);
      box(f, aqua, .038, 2.11, .055, side * .538, 1.055, .055, plain, [1, .54, 1]);
      tube(f, '#a4b9aa', .012, 2.09, side * .518, 1.045, .077);
      box(f, seal, .022, 2.06, .025, side * .462, 1.03, -.147);
      // Inside return and recessed paint line. The metal jamb remains
      // visible between this fold and the door seal.
      trim(f, 0, 1.064, 2.026, [
        [.473, -.073, '#445b5b'], [.465, -.064, '#667e7a'], [.465, -.047, '#78948b'],
        [.468, -.041, '#3e5556'], [.468, .046, '#496466'], [.474, .058, '#8fa9a2'],
        [.480, .061, '#a8bdb0'], [.488, .061, '#7b9c97'], [.495, .055, '#476260'],
      ], side);
      // Narrow plaster return, fading to the painted wall at the outer edge.
      trim(f, 0, 1.20, 1.762, [
        [.563, .029, '#637670'], [.573, .022, '#829088'], [.578, .022, '#8e9c92'],
        [.583, .015, '#566461'], [.588, .015, '#788681'], [.598, .020, '#c1c4b3'],
        [.620, .020, '#cbd0c0'], [.632, .009, '#b9c1b6'], [.648, -.001, '#8d9e9d'],
      ], side);
      box(f, '#b1beb5', .084, .014, .028, side * .604, 2.083, .009);
      box(f, '#54716f', .117, .342, .097, side * .518, .151, .028, plain, [1, .48, .89]);
      box(f, '#859e94', .119, .023, .103, side * .518, .319, .028);
    }
    // The original sill top is 27.5 mm above this frame. Return the nosing
    // down to the corridor floor and form two shallow anti-slip grooves.
    trim(f, 0, 0, .926, [
      [-.020, .064, '#384c50'], [.016, .064, '#647a79'], [.028, .062, '#9bb0a8'],
      [.031, .054, '#c4cbb8'], [.034, .030, '#acb7ab'], [.030, .025, '#4d6463'],
      [.034, .020, '#adbdb1'], [.034, -.008, '#a7b8af'], [.030, -.013, '#4d6463'],
      [.034, -.018, '#afbeb2'], [.034, -.061, '#92a7a5'], [.027, -.069, '#526c6d'],
    ]);
    box(f, deep, 1.175, .104, .162, 0, 2.121, .05, rib);
    box(f, aqua, 1.23, .028, .192, 0, 2.182, .056, plain, [2, .54, 1]);
    tube(f, enamel, .012, 1.21, 0, 2.178, .151, alongX);
    box(f, '#ffffff', .26, .133, .025, 0, 2.119, .14, region(8 + i * 168, 270, 152, 80));
    // Existing lamp diffuser sits at x=.75, y=2.42 relative to the storey.
    box(f, deep, .31, .129, .029, .75, 2.26, .011);
    box(f, aqua, .34, .028, .15, .75, 2.314, .072, plain, [2, .44, 1]);
    for (const dx of [-.131, .131]) box(f, deep, .019, .086, .10, .75 + dx, 2.26, .055);
    tube(f, bronze, .011, .32, .75, 2.31, .147, alongX);

    // Worn brass lock plate and lever, set into the original recessed leaf.
    // The steel sheet has two pressed seams and a recessed rubber seal.
    for (const [y, h] of [[.452, .468], [1.142, .704], [1.776, .34]]) {
      f.raw(material, '#ffffff', pressedPanel(h), 0, y, -.175, { uvx });
    }
    for (const y of [.734, 1.544]) {
      box(f, '#8b908a', .734, .017, .009, 0, y, -.172);
      box(f, '#f3efe2', .734, .007, .011, 0, y + .012, -.171);
    }
    for (const side of [-1, 1]) {
      box(f, '#bebba8', .026, 1.92, .013, .425 * side, 1.04, -.17, plain, [1, .65, 1]);
      tube(f, '#dfdfd4', .006, 1.92, .41 * side, 1.04, -.165);
    }
    f.raw(material, '#586764', escutcheon, .32, 1.027, -.162, { uvx });
    for (const y of [.921, 1.135]) for (const x of [.257, .383]) {
      tube(f, '#a3afa9', .007, .01, x, y, -.146, alongZ);
      box(f, seal, .009, .002, .003, x, y, -.141);
    }
    tube(f, bronze, .031, .022, .314, 1.1, -.142, alongZ);
    tube(f, seal, .022, .018, .314, 1.1, -.137, alongZ);
    tube(f, '#ecce8c', .017, .012, .314, 1.1, -.13, alongZ);
    box(f, seal, .005, .021, .004, .314, 1.1, -.124);
    tube(f, '#956538', .035, .018, .314, 1.015, -.144, alongZ);
    tube(f, bronze, .026, .048, .314, 1.015, -.124, alongZ);
    f.raw(material, '#ffffff', handle, 0, 1.015, 0, { uvx });
    f.raw(material, bronze, handleEnd, .153, 1.007, -.089, { uvx });
    tube(f, bronze, .034, .024, 0, 1.444, -.164, alongZ);
    tube(f, '#ffe2aa', .025, .008, 0, 1.444, -.152, alongZ);
    tube(f, seal, .017, .01, 0, 1.444, -.15, alongZ);
    tube(f, '#9abebd', .005, .005, -.006, 1.45, -.144, alongZ);
    box(f, deep, .426, .098, .03, 0, .564, -.161, rib);
    box(f, seal, .369, .059, .008, 0, .557, -.144);
    f.raw(material, '#c0cabe', flap, 0, .569, -.134, { rx: -.23, uvx });
    tube(f, bronze, .012, .40, 0, .601, -.14, alongX);
    for (const side of [-1, 1]) {
      tube(f, '#94623d', .014, .043, side * .158, .601, -.14, alongX);
      tube(f, enamel, .006, .012, side * .196, .554, -.145, alongZ);
    }
    box(f, deep, .93, .115, .025, 0, .11, -.164, rib);
    for (const y of [.24, 1.04, 1.86]) tube(f, '#8f9484', .016, .112, -.44, y, -.14);
  }

  // Two service drops below the supply pipe, carried on porcelain stand-offs.
  // Keep the low fabric and blades inside the existing 26 cm wall strip.
  for (const [left, right] of [[-2.72, -.68], [.99, 3.35]]) {
    for (const x of [left, right]) {
      box(rear, deep, .074, .19, .06, x, 2.42, .03);
      tube(rear, bronze, .016, .184, x, 2.45, .129, alongZ);
      for (const z of [.135, .19]) tube(rear, enamel, .031, .027, x, 2.45, z, alongZ);
    }
    for (const [z, sag] of [[.135, .106], [.19, .164]]) {
      const point = t => [left + (right - left) * t, 2.45 - 4 * sag * t * (1 - t), z];
      for (let i = 0; i < 16; i++) {
        rear.beam(material, seal, point(i / 16), point((i + 1) / 16), .014, .016, { uv: plain, extend: .002 });
      }
      if (z === .135) continue;
      // Fold each pennant down a raised central seam. Tilt alternate tips.
      for (const [j, ink] of ['#d58c38', '#348587', '#fff1c2', '#ca5841', '#418c99'].entries()) {
        const t = .29 + j * .145, [x, y] = point(t);
        const tip = [x + .026 * Math.sin(j * 4), y - .193 - .024 * (j % 2), .216];
        const fold = [x, y, .197];
        for (const side of [-1, 1]) {
          const end = point(t + side * .054);
          const g = new THREE.BufferGeometry().setFromPoints([fold, end, tip].map(v => new THREE.Vector3(...v)));
          g.setIndex(side < 0 ? [0, 1, 2] : [0, 2, 1]);
          g.computeVertexNormals();
          for (let face = 0; face < 2; face++) {
            rear.raw(material, ink, { p: g.attributes.position.array, n: g.attributes.normal.array,
              u: new Float32Array(6), i: g.index.array }, 0, 0, 0, { uvx });
            g.index.array.reverse();
            g.computeVertexNormals();
          }
          g.dispose();
        }
      }
    }
    // Enamel washer symbol on a returned brass bracket, readable along the lane.
    const blade = rear.sub(left + .16, 2.05, .135, -Math.PI / 2);
    for (const y of [-.139, .139]) box(blade, bronze, .26, .025, .042, -.01, y, 0);
    box(blade, deep, .225, .299, .046, 0, 0, 0);
    for (const side of [-1, 1]) {
      const face = blade.sub(0, 0, 0, side < 0 ? Math.PI : 0);
      box(face, '#f2bf72', .206, .278, .009, 0, 0, .025);
      box(face, '#286568', .184, .255, .008, 0, 0, .033);
      tube(face, '#fff0c2', .073, .008, 0, .019, .04, alongZ);
      tube(face, '#32858b', .052, .008, 0, .019, .045, alongZ);
      for (const dx of [-.021, .021]) {
        tube(face, enamel, .009, .008, dx, .004, .05, alongZ);
      }
      tube(face, enamel, .013, .008, 0, .031, .05, alongZ);
      box(face, enamel, .116, .012, .009, 0, -.088, .04);
    }
  }

  // A shallow concrete base between entrances, with a small drip edge.
  for (const [a, b] of [[-5.99, -4.58], [-3.42, -.58], [.58, 3.42], [4.58, 5.99]]) {
    const n = Math.round((b - a) / 1.42), span = (b - a) / n;
    for (let j = 0; j < n; j++) {
      const center = a + span * (j + .5);
      box(rear, '#fffaf3', span - .007, .33, .027, center, .305, .012, region(8, 8, 496, 238),
        [0, j === 0 ? .80 : 1, j === n - 1 ? .80 : 1]);
      box(rear, '#9faaa3', span - .005, .023, .044, center, .48, .019);
      trim(rear, center, 0, span - .005, [
        [.438, .025, '#999785'], [.459, .027, '#6b7068'], [.464, .027, '#555f5b'],
        [.468, .042, '#6a7770'], [.475, .047, '#94a09a'], [.488, .047, '#b3bdac'],
        [.496, .042, '#d7d8c7'], [.506, .011, '#acb6aa'], [.511, .009, '#84938b'],
        [.517, .009, '#8d9d98'], [.524, .005, '#b4bdb2'], [.550, -.001, '#bbc5bc'],
      ]);
      trim(rear, center, 0, span - .007, [
        [.140, .030, '#555d58'], [.158, .030, '#6a7569'], [.166, .025, '#8b9081'],
      ]);
    }
  }

  // The original meter bodies overlap by 2 cm. Space the weatherproof display
  // windows apart on the common rail, keeping the existing cable entry points.
  box(rear, deep, .55, .54, .038, -3.075, 1.396, .022, plain, [1, .72, 1]);
  box(rear, '#52615f', .471, .393, .112, -3.075, 1.398, .079, plain, [1, .64, 1]);
  const meter = rawOf('alley-meter', () => new RoundedBoxGeometry(.214, .319, .079, 2, .021));
  for (const [i, x] of [-3.189, -2.961].entries()) {
    rear.raw(material, i ? '#b5beb9' : '#cbd2c9', meter, x, 1.397, .169, { uvx });
    box(rear, deep, .183, .124, .019, x, 1.449, .215);
    box(rear, '#ffffff', .163, .099, .012, x, 1.45, .222, region(419, 364 + i * 57, 90, 51));
    box(rear, '#677574', .20, .009, .01, x, 1.313, .206);
    tube(rear, '#a63330', .014, .016, x + .056, 1.352, .21, alongZ);
    for (const dx of [-.073, .073]) tube(rear, '#667676', .008, .013, x + dx, 1.272, .209, alongZ);
  }
  box(rear, aqua, .60, .036, .25, -3.075, 1.68, .12, plain, [2, .50, 1]);
  tube(rear, enamel, .013, .60, -3.075, 1.677, .246, alongX);
  for (const x of [-3.05, -2.9]) {
    tube(rear, '#aeb7ae', .03, .995, x, 2.186, .046);
    for (const y of [1.75, 2.19, 2.6]) tube(rear, deep, .038, .042, x, y, .046);
    tube(rear, '#869b94', .032, .082, x, 2.681, .026, alongZ);
  }
  for (const x of [-3.311, -2.835]) for (const y of [1.205, 1.59]) {
    tube(rear, bronze, .013, .021, x, y, .047, alongZ);
  }
  // Clamps and elbows pick up the surveyed steel riser and the upper run.
  const bend = rawOf('alley-elbow', () => new THREE.TorusGeometry(riser.radius, .036, 10, 12, Math.PI / 2));
  const wall = Frame.at(gb, 0, riser.topY - 2.58, riser.z);
  wall.raw(material, '#9aacac', bend, riser.x - riser.radius, 2.58 - riser.radius, 0, { uvx });
  for (const y of [.44, 1.11, 2.325]) {
    tube(wall, deep, .046, .061, riser.x, y, 0);
    tube(wall, '#b5b6aa', .047, .028, riser.x, y + .004, 0);
  }
  for (const x of [-3.53, -2.12, .7, 2.25, 3.68]) {
    tube(wall, '#6d8c8a', .043, .096, x, 2.58, 0, alongX);
    tube(wall, deep, .045, .019, x, 2.58, 0, alongX);
  }

  // Match city.js's delivery frame and the two tilted paper backs in
  // addDeliveryCorner. Keep the main neighbourhood placard in its own atlas.
  const board = rear.sub(-1.80, .14, .02);
  const oak = '#a18059', edge = '#594537';
  for (const x of [-.185, .743]) {
    box(board, edge, .024, .643, .061, x, 1.57, .066);
    box(board, oak, .014, .643, .019, x, 1.57, .094);
  }
  // Stop the rails at the pipe. A short return on the left stile closes
  // the exposed end without running through the existing riser.
  for (const y of [1.256, 1.882]) {
    box(board, edge, .833, .022, .021, .314, y, .091);
    box(board, oak, .839, .011, .016, .317, y + .003, .098);
    tube(board, bronze, .005, .012, .714, y, .104, alongZ);
  }
  box(board, deep, .868, .027, .072, .332, 1.902, .079, plain, [2, .46, 1]);
  tube(board, aqua, .006, .866, .332, 1.912, .114, alongX);
  const disc = rawOf('alley-note-print', () => new THREE.CircleGeometry(1, 20));
  for (const [i, { x, y, u, ink, paper }] of cleanupNotes.entries()) {
    const note = board.sub(x, y, 0);
    note.m.multiply(new THREE.Matrix4().makeRotationZ(.03));
    // The original backing face is at 94 mm. Curl its bottom edge forward
    // over the thin contact shadow, turning opposite corners on the two slips.
    box(note, '#543e34', .207, .166, .002, .003, -.004, .087);
    const side = i ? 1 : -1;
    const curl = new THREE.PlaneGeometry(.20, .026, 4, 3);
    const p = curl.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const t = .5 - p.getY(j) / .026;
      p.setZ(j, t * t * (.006 + side * .05 * p.getX(j)));
    }
    curl.computeVertexNormals();
    note.raw(material, paper, { p: p.array, n: curl.attributes.normal.array,
      u: curl.attributes.uv.array, i: curl.index.array }, 0, -.067, .0947, { uvx });
    curl.dispose();
    box(note, '#ffffff', .174, .038, .002, 0, .033, .095, region(u, 493, 78, 18));
    const dot = (c, r, x, y, z) => note.raw(material, c, disc, x, y, z, { sx: r, sy: r, uvx });
    if (i === 0) {
      dot(ink, .031, 0, -.023, .095);
      dot('#fffae0', .026, 0, -.023, .0956);
      box(note, ink, .004, .023, .001, 0, -.013, .0963);
      note.box(material, ink, .018, .005, .001, -.007, -.027, .0965, { rz: Math.PI / 6, uv: plain });
      dot(ink, .004, 0, -.023, .0971);
    } else {
      dot('#d79850', .012, .033, -.005, .095);
      dot(ink, .022, -.014, -.014, .095);
      dot('#518475', .015, .009, -.022, .0956);
      box(note, ink, .006, .022, .001, -.014, -.041, .095);
      box(note, ink, .106, .004, .001, 0, -.051, .0957);
    }
    tube(board, '#68483a', .013, .007, x, y + .07, .101, alongZ);
    tube(board, i ? aqua : bronze, .010, .008, x, y + .07, .106, alongZ);
    tube(board, enamel, .0025, .003, x - .003, y + .074, .11, alongZ);
  }

  addAlleyPots(rear, material, uvx);
  for (const [i, { x, y, z, w, h, d, ry }] of parcels.entries()) {
    const parcel = Frame.at(gb, x, y, z, ry);
    const kraft = ['#f5e2ce', '#fffbec', '#eed6be'][i % 3];
    // Folded lids meet under the sealing strip. Keep its ends wrapped down
    // both sides of the original parcel even where the next box overhangs.
    for (const s of [-1, 1]) {
      parcel.box(material, kraft, w - .004, d / 2 - .006, .003, 0, h + .001, s * d / 4,
        { rx: -Math.PI / 2, uv: region(520, 280, 492, 116) });
      const face = parcel.sub(s * w / 2, 0, 0, s * Math.PI / 2);
      box(face, kraft, d - .002, h - .003, .004, 0, h / 2, .001, region(520, 8, 240, 256));
      box(face, '#a37650', d, .008, .006, 0, h - .009, .003, region(520, 412, 492, 26));
      box(face, '#fbefdb', .051, .10, .004, 0, h - .049, .007, region(520, 456, 492, 46));
      const side = parcel.sub(0, 0, s * (d / 2 + .001), s < 0 ? Math.PI : 0);
      box(side, kraft, w - .003, h - .004, .004, 0, h / 2, 0, region(s > 0 ? 772 : 520, 8, 240, 256));
    }
    parcel.box(material, '#ffffff', w + .005, .054, .003, 0, h + .004, 0,
      { rx: -Math.PI / 2, uv: region(520, 456, 492, 46) });
    const label = parcel.sub(w / 2 + .011, h * .42, d * .09, Math.PI / 2);
    box(label, '#ffffff', .144, .10, .003, 0, 0, 0, region(246, 374, 164, 113));
  }

  // Open risers: rolled noses, folded webs and fasteners below the treads.
  for (let i = 0; i < 16; i++) {
    const x = -2 + (i + .5) * .25, y = .14 + (i + 1) * 2.85 / 16;
    tube(rear, '#a9bcaa', .014, 1.04, -x + .13, y - .02, 1.65, alongZ);
    box(rear, '#8d9e94', .032, .055, .94, -x, y - .071, 1.65, plain, [1, .58, .95]);
    for (const z of [1.23, 2.07]) tube(rear, bronze, .013, .014, -x - .017, y - .074, z, alongX);
  }
  for (const mesh of gb.flush(root, 'alley-door-fittings')) {
    // These small fittings must not receive the building-scale poster decals.
    mesh.userData.noDecal = true;
    mesh.castShadow = false;
    ctx.noOutline(mesh);
  }
  return gb.tris;
}

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../upstream/petalwake/vendor/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Frame, GB, rawOf } from '../upstream/sakuragaoka/src/world/houses/gb.js';
import { addAlleyPots, paintCartons } from './alley-props.js';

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
}

const white = [.455, .04];
const region = (x, y, w, h) => ({ rect: [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512], white });
const plain = { rect: [...white, ...white], white };
const rib = region(16, 372, 190, 116);
const enamel = '#e6ede2', deep = '#375158', aqua = '#7da19a', bronze = '#c79858', seal = '#34343d';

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
  const escutcheon = rawOf('alley-lock', () => new RoundedBoxGeometry(.181, .28, .029, 2, .013));
  for (const [i, x] of [-4, 0, 4].entries()) {
    const f = rear.sub(x, .16, 0);
    for (const side of [-1, 1]) {
      box(f, deep, .094, 2.158, .07, side * .52, 1.079, .021, plain, [1, .6, 1]);
      box(f, aqua, .038, 2.11, .055, side * .538, 1.055, .055, plain, [1, .54, 1]);
      tube(f, '#a4b9aa', .012, 2.09, side * .518, 1.045, .077);
      box(f, seal, .022, 2.06, .025, side * .462, 1.03, -.147);
    }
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
    for (const y of [.734, 1.544]) {
      box(f, '#8b908a', .734, .017, .009, 0, y, -.172);
      box(f, '#f3efe2', .734, .007, .011, 0, y + .012, -.171);
    }
    for (const side of [-1, 1]) {
      box(f, '#bebba8', .026, 1.92, .013, .425 * side, 1.04, -.17, plain, [1, .65, 1]);
      tube(f, '#dfdfd4', .006, 1.92, .41 * side, 1.04, -.165);
    }
    f.raw(material, '#586764', escutcheon, .32, 1.027, -.162, { uvx });
    for (const y of [.921, 1.135]) tube(f, enamel, .007, .01, .383, y, -.146, alongZ);
    tube(f, bronze, .031, .022, .314, 1.1, -.142, alongZ);
    tube(f, seal, .016, .023, .314, 1.1, -.137, alongZ);
    tube(f, bronze, .026, .068, .314, 1.015, -.119, alongZ);
    tube(f, bronze, .018, .18, .239, 1.015, -.085, alongX);
    tube(f, bronze, .034, .024, 0, 1.444, -.164, alongZ);
    tube(f, seal, .017, .01, 0, 1.444, -.15, alongZ);
    box(f, deep, .426, .098, .03, 0, .564, -.161, rib);
    box(f, seal, .36, .02, .008, 0, .557, -.144);
    tube(f, bronze, .012, .40, 0, .601, -.14, alongX);
    box(f, deep, .93, .115, .025, 0, .11, -.164, rib);
    for (const y of [.24, 1.04, 1.86]) tube(f, '#8f9484', .016, .112, -.44, y, -.14);
  }

  // A shallow concrete base between entrances, with a small drip edge.
  for (const [a, b] of [[-5.99, -4.58], [-3.42, -.58], [.58, 3.42], [4.58, 5.99]]) {
    const n = Math.round((b - a) / 1.42), span = (b - a) / n;
    for (let j = 0; j < n; j++) {
      const center = a + span * (j + .5);
      box(rear, '#fffaf3', span - .007, .33, .027, center, .305, .012, region(8, 8, 496, 238));
      box(rear, '#9faaa3', span - .005, .023, .044, center, .48, .019);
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

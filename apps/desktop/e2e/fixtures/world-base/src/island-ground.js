import { Color, Matrix4, Vector4 } from 'three';
import { SWARD_SHADOW } from './sward-shadows.js';

// The same paint colors and blend curve are used by the station lawn and island.
export const SWARD_COOL = '#3c8569';
export const SWARD_WARM = '#b2c449';
export const SWARD_WARMTH = 'float swardWarmth(float tone) { return smoothstep(0.16, 0.84, tone); }';
// Fixed in the station's metre grid, across the lawn, the blend and the island.
// A broad patch of bent stalks sits underneath the individual grass meshes.
// Fade both scales by their footprint so the gaps don't sparkle when walking.
export const SWARD_DETAIL = /* glsl */`
vec3 swardSeed(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy+p.yzz)*p.zyx);
}
float swardTuft(vec2 q, float pixel) {
  vec3 r = swardSeed(floor(q));
  vec2 p = fract(q) - 0.5 - (r.xy - 0.5)*0.63;
  p *= 1.08 + 0.45*r.x;
  p.x -= p.y*(r.z-0.35)*0.55;
  float tip = p.y+0.30;
  float blade = min(abs(p.x-0.25*tip), min(abs(p.x+0.37*tip), abs(p.x+0.03*tip)));
  float radius = max(0.0, 0.063 - 0.11*tip);
  float cover = (1.0-smoothstep(radius*0.4, radius+pixel, blade))
              * smoothstep(-0.02, 0.10, tip) * (1.0-smoothstep(0.39, 0.57, tip));
  return cover * (r.z*0.85-0.42+0.30*tip);
}
vec3 swardDetail(vec2 xz, float pixel) {
  if (pixel > 0.32) return vec3(1.0);
  vec2 p = vec2(dot(xz, vec2(0.86, 0.51)),dot(xz, vec2(-0.51, 0.86)));
  vec2 q = p * vec2(0.78, 1.73);
  vec2 i = floor(q), f = smoothstep(0.0, 1.0, fract(q));
  float clump = mix(mix(swardSeed(i).x, swardSeed(i+vec2(1,0)).x, f.x),
                    mix(swardSeed(i+vec2(0,1)).x, swardSeed(i+1.0).x, f.x), f.y);
  float light = smoothstep(0.26,0.78,clump)-0.5;
  float tips = 0.0;
  if (pixel < 0.085) {
    vec2 drift = p + vec2(0.39*light,0.51*clump);
    tips = swardTuft(drift*vec2(5.8,7.2),pixel*3.0) * (1.0-smoothstep(0.015,0.067,pixel));
    tips += swardTuft(vec2(xz.y+light,-xz.x)*vec2(9.0,11.7),pixel*5.0) * (1.0-smoothstep(0.01,0.042,pixel));
  }
  return vec3(1.0) + vec3(0.44,0.22,0.12)*light*(1.0-smoothstep(0.13,0.32,pixel))
                   + vec3(1.25,0.92,0.50)*tips;
}
`;
export const SWARD_DAPPLE = /* glsl */`
// The bend crosses the open shoulder, then fades out before the exposed
// rim. Soil and individual blade roots use the same world-space footprint.
float westOffset(vec2 d) {
  return d.y - .38 * sin(.46 * d.x) + .26 * cos(.74 * d.x);
}
float westTread(vec2 xz) {
  vec2 d = xz + vec2(335.0, 510.0);
  if (abs(d.x) > 23.0 || abs(d.y) > 2.4) return 0.0;
  float track = westOffset(d);
  float width = .29 + .47 * vnoise(xz * vec2(.4, 1.6));
  float scuff = vnoise(xz * vec2(1.9, 4.0));
  float edge = abs(track) + .31 * (scuff - .52);
  return (1.0 - smoothstep(15.5, 22.0, abs(d.x))) *
    (1.0 - smoothstep(.28 * width, 1.53 * width, edge)) * (.7 + .3 * scuff);
}
float westGlade(vec2 xz) {
  vec2 d = (xz + vec2(330.0, 510.0)) / vec2(14.0, 7.4);
  return 1.0 - smoothstep(.25, 1.3, dot(d, d));
}
float swardBank(vec2 xz) {
  return 1.0 - smoothstep(18.0, 51.0, length(xz + vec2(168., 457.)));
}
float swardMeadow(vec2 xz) {
  float hillside = 1.0 - smoothstep(85.0, 155.0, distance(xz, vec2(1060.0, 557.0)));
  float headland = 1.0 - smoothstep(31.0, 58.0, distance(xz, vec2(174.0, -1231.0)));
  float bend = swardBank(xz);
  return max(max(westGlade(xz), 0.31 * bend), max(hillside, headland));
}
float swardCrest(vec2 xz) {
  vec2 d = xz - vec2(1060.0, 565.0);
  if (abs(d.x) > 47.0 || abs(d.y) > 34.0) return 0.0;
  // The light follows the ridge above the flower beds and feathers into its gullies.
  vec2 crest = vec2(dot(d, vec2(0.87, -0.50)) / 42.0,
                   dot(d, vec2(0.50, 0.87)) / 12.0);
  return 1.0 - smoothstep(0.16, 1.20, dot(crest, crest));
}
float swardDapple(vec2 xz, float time) {
  float coverage = max(swardMeadow(xz), swardBank(xz));
  if (coverage <= 0.0) return 0.0;
  vec2 q = vec2(0.83*xz.x + 0.56*xz.y, -0.56*xz.x + 0.83*xz.y);
  q += vec2(0.13, -0.04) * time;
  float cloud = 0.72 * vnoise(q / vec2(14.0, 9.0) + vec2(17.0, 9.0))
              + 0.28 * vnoise(q / vec2(7.0, 5.2) + vec2(3.0, 21.0));
  // Feather the cloud's edge across the steep shoulder and keep its dark core.
  if (xz.x > 995.0 && xz.x < 1111.0 && xz.y > 540.0 && xz.y < 602.0) {
    vec2 shoulder = (xz - vec2(1053.0, 571.0)) / vec2(58.0, 31.0);
    float shoulderWeight = 1.0 - smoothstep(0.42, 1.0, dot(shoulder, shoulder));
    float feather = 0.11 * shoulderWeight;
    float cloudShade = smoothstep(0.51 - feather, 0.56 + feather, cloud);
    return coverage * mix(cloudShade, 0.5, 0.56 * shoulderWeight);
  }
  // Keep small breaks in the bank of moving cloud connected to its edge.
  float opening = max(westGlade(xz), swardBank(xz));
  if (opening > 0.0) {
    float fringe = vnoise(q * vec2(.90, 1.70)) * .69 + vnoise(q * 3.4) * .31;
    float cloudEdge = smoothstep(.405, .49, cloud) * (1.0 - smoothstep(.56, .73, cloud));
    cloud += opening * cloudEdge * (fringe - .50) * .25;
  }
  return coverage * smoothstep(.51 - .023 * opening, .56 + .019 * opening, cloud);
}
`;
export const SWARD_PAINT_FIELD = /* glsl */ `    vec2 paintXZ = vec2(localXZ.x + 0.43 * localXZ.y, localXZ.y * 0.72);
    float field = 0.52 * vnoise(paintXZ / 14.0)
      + 0.36 * vnoise(paintXZ / 47.0 + 37.0)
      + 0.12 * vnoise(vec2(paintXZ.x, paintXZ.y * 1.65) / 4.5 + 61.0);
    float tone = 0.48 * smoothstep(0.31, 0.45, field) + 0.52 * smoothstep(0.49, 0.64, field);`;
export const SWARD_EXPOSURE = /* glsl */ `    tone *= mix(0.53, 1.0, sunlit);
    tone *= mix(1.0, 0.70, smoothstep(240.0, 650.0, dist));
    float warmth = 0.08 + 0.08 * sunlit + 0.48 * swardWarmth(tone);
    float light = mix(0.45, 0.58, sunlit) * (0.89 + 0.22 * field);
    float meadowExposure = swardMeadow(P.xz) * sunlit;
    float dappleShade = swardDapple(P.xz, uTime);
    warmth = mix(warmth, max(warmth, 0.22 + 0.45 * swardWarmth(tone)), meadowExposure);
    warmth *= 1.0 - 0.83 * dappleShade;
    float crestLight = swardCrest(P.xz);
    if (crestLight > 0.0) {
      warmth += (1.0 - warmth) * (0.38 * crestLight);
      light *= 1.0 + 0.42 * crestLight;
      dappleShade *= 1.0 - 0.57 * crestLight;
    }
    // Use the same tilted sun plane for the blade roots and the exposed
    // earth. A bright opening should still have a cool lee side.
    float glade = westGlade(P.xz);
    float reach = max(glade, swardBank(P.xz));
    float tilt = smoothstep(-.20, .14, direct - uSunDir.y);
    float openingLight = sunlit * reach;
    float clearing = smoothstep(.31, .68, field + .18 * (tilt - .5));
    dappleShade *= 1.0 - glade * (.12 + .33 * clearing);
    float canopy = swardTreeShade(P, dist);
    float scatter = openingLight * (1.0 - max(canopy, dappleShade));
    warmth = mix(warmth, .46 + .23 * clearing + .066 * tilt, scatter * .84);
    float recess = reach * max(.81 * dappleShade, .83 * (1.0 - tilt));
    warmth *= 1.0 - .39 * recess;
    light *= 1.0 + scatter * (.04 + .19 * clearing) - .21 * recess * (1.0 - canopy);
    dappleShade = max(dappleShade, .69 * recess);
    // A sparse pattern of lighter seed heads, with cooler earth between
    // clumps. Use the same fixed coordinates for the ground and roots.
    float clump = .5;
    if (reach > 0.0 && dist < 64.0) {
      vec2 tuft = vec2(P.x - .63 * P.z, .55 * P.x + P.z);
      float tufts = vnoise(tuft * vec2(1.48, 2.51)) * .70 + vnoise(tuft * 5.72) * .30;
      clump += (smoothstep(.28, .77, tufts) - .5) * reach * (1.0 - smoothstep(22., 64., dist));
      warmth += (clump - .5) * .21;
      light *= .79 + .42 * clump;
    }
    light *= 1.0 - canopy * mix(0.19, 0.36, sunlit);
    warmth *= 1.0 - 0.61 * canopy;
    dappleShade = max(dappleShade, 0.65 * canopy);
    // West trail only. Keep the same ground and grass value on both sides
    // of the tread. A sunward slope can still catch light in a canopy gap.
    vec2 westFoot = (P.xz + vec2(341., 510.)) / vec2(22., 11.);
    float westReach = (1. - smoothstep(.48, 1., dot(westFoot, westFoot)))
                    * smoothstep(.34, 1., uSwardShade);
    if (westReach > 0.) {
      float shelter = smoothstep(.19, .88, canopy) * westReach;
      float lee = shelter * (1. - .24 * tilt * sunlit);
      warmth *= 1. - .52 * lee;
      light *= 1. - .24 * lee;
      dappleShade += (1. - dappleShade) * .57 * lee;
    }`;

// X-51 art round 2 (#254): island-wide ground.
//  1 flower drifts: the meadow's flower density is gathered into broad drifts (60–250 m) with calm
//    green between them, instead of one even confetti over the whole island. Edits the terrain splat
//    (R = flower density), so the terrain flower wash, the flower instances and splatAt() agree.
//  2 petals: hot magenta and red are pulled toward pastel; the far flower wash gets the same.
//  3 sward: the far grass mottling is gathered into three soft value steps (painted patches).
//  4 stone and mountains: broad painted values with a few world-space joints and strokes.
// ?ground=off installs nothing.
export const groundEnabled = () => new URLSearchParams(location.search).get('ground') !== 'off';

export async function loadGround(tint) {
  // The flower map has no alpha. Pack the scalar ridge bake beside its unmodified
  // RGB so ground, transition and waterfall still fit in 16 fragment samplers.
  const response = await fetch(new URL('./ridge-exposure.png', import.meta.url));
  if (!response.ok) throw Error('Missing ridge exposure bake, run scripts/bake-ridges.py');
  const exposure = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const { width, height } = tint.image;
  if (width !== exposure.width || height !== exposure.height) throw Error('Ridge and flower map sizes differ');
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(exposure, 0, 0);
  exposure.close();
  const ridge = ctx.getImageData(0, 0, width, height).data;
  ctx.drawImage(tint.image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < ridge.length; i += 4) pixels.data[i + 3] = ridge[i];
  tint.image = pixels;
  tint.needsUpdate = true;
  return (await fetch(new URL('./island-ground.json', import.meta.url))).json();
}

function hash(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Gathers flower density into drifts. Returns stats for the evidence. */
export function applyFlowerDrifts(terrain, worldSize, p) {
  const S = terrain.splatN, cell = worldSize / S, half = worldSize / 2;
  let before = 0, after = 0;
  for (let j = 0; j < S; j++) {
    const z = j * cell - half;
    for (let i = 0; i < S; i++) {
      const k = (j * S + i) * 4, f = terrain.splat[k];
      if (!f) continue;
      const x = i * cell - half;
      const n = 0.6 * valueNoise(x / p.scale, z / p.scale, 7) + 0.3 * valueNoise(x / (p.scale * 0.37), z / (p.scale * 0.37), 11)
        + 0.1 * valueNoise(x / (p.scale * 0.12), z / (p.scale * 0.12), 13);
      // Fine oblique ribbons link isolated groups across the quiet shoulders of
      // the larger drifts. Bake them once so the distant flower wash follows.
      const strand = valueNoise((x + 0.5 * z) / 11, (z - 0.5 * x) / 5, 23);
      const floor = p.floor + 0.18 * smooth(0.54, 0.84, strand);
      const keep = floor + (1 - floor) * smooth(p.lo, p.hi, n);
      const next = Math.round(f * keep * p.gain);
      before += f; after += next;
      terrain.splat[k] = Math.min(255, next);
    }
  }
  terrain.splatTex.image.data.set(terrain.splat);
  terrain.splatTex.needsUpdate = true;
  return { before, after, ratio: after / before };
}

function insert(source, needle, replacement, label) {
  if (!source.includes(needle)) throw new Error(`island-ground: ${label} needle missing`);
  return source.replace(needle, replacement);
}
const f = (x) => Number(x).toFixed(4);
const v3 = (a) => `vec3(${a.map(f).join(', ')})`;

// Soft three-step: flat inside a step, a narrow ramp between steps (no hard aliasing at distance).
const STEP3 = `
float wbGStep3(float x, float w){
  float y = clamp(x, 0.0, 1.0) * 2.0;
  float i = floor(y), t = y - i;
  return (i + smoothstep(0.5 - w, 0.5 + w, t)) / 2.0;
}`;

const PAINTED_STONE = `
float wbPaintHash(vec2 tile) {
  vec3 n = fract(tile.xyx * vec3(0.1031, 0.11369, 0.13787));
  n += dot(n, n.yzx + 19.19);
  return fract((n.x + n.y) * n.z);
}

vec3 wbPaver(vec2 xz, float footprint, float flag, float grain, out vec2 bevel) {
  vec2 tileSize = mix(vec2(0.55, 0.38), vec2(1.17, 0.84), flag);
  vec2 grid = vec2(xz.x + 0.16*xz.y, xz.y - 0.16*xz.x) / tileSize;
  float row = floor(grid.y);
  grid.x += 0.50*mod(row, 2.0) + 0.19*(wbPaintHash(vec2(97.0, row)) - 0.5);
  vec2 tile = floor(grid);
  vec2 uv = fract(grid);
  float tone = wbPaintHash(tile);
  // Once narrow gaps are subpixel, keep the wider paver faces and the
  // broad areas of wear. A single mean colour made the street end abruptly.
  float extent = footprint / tileSize.y;
  float detail = 1.0 - smoothstep(0.10, 0.45, extent);
  float course = 1.0 - smoothstep(.26, .92, extent);
  vec3 low = mix(vec3(0.155, 0.161, 0.171), vec3(0.239, 0.226, 0.205), flag);
  vec3 mid = mix(vec3(0.185, 0.188, 0.191), vec3(0.276, 0.258, 0.229), flag);
  vec3 high = mix(vec3(0.212, 0.210, 0.203), vec3(0.307, 0.280, 0.247), flag);
  vec3 face = tone < 0.24 ? low : (tone < 0.71 ? mid : high);

  // An angled cut at the corners interrupts the mortar. Derive the bevel
  // from that same cut, so its lit side tracks the sun at either hour.
  vec2 tip = abs(uv - 0.5);
  float cut = (mix(.89, .94, flag) + .066 * (tone - .5) - tip.x - tip.y) * .707;
  float side = .5 - max(tip.x, tip.y);
  float edge = min(cut, side) + .057 * (grain - .5);
  float aa = max(footprint / tileSize.y, 0.007);
  float joint = 1.0 - smoothstep(.002 - aa*.35, .014 + aa*.47, edge);
  vec2 axis = tip.x > tip.y ? vec2(1,0) : vec2(0,1);
  axis = sign(uv - .5) * mix(axis, vec2(.707), 1. - smoothstep(-.01, .01, cut - side));
  float rim = (1. - smoothstep(.018, .057 + aa*.3, edge)) * (1. - joint);
  bevel = mat2(.987, .158, -.158, .987) * axis * (.265 * rim * detail);
  float mineral = smoothstep(.20, .63, grain + .20 * tone);
  face *= mix(vec3(.78, .82, .88), vec3(1.12, 1.075, 1.01), mineral);
  float lineY = 0.20 + 0.59*wbPaintHash(tile + vec2(7.0, 17.0));
  float stroke = (1.0 - smoothstep(0.010, 0.012 + aa, abs(uv.y - lineY - 0.15*(uv.x - 0.5)))) *
                 smoothstep(0.16, 0.30, uv.x) * (1.0 - smoothstep(0.41, 0.71, uv.x));
  float wear = .12 * stroke * step(.86, tone) + .30 * joint - .091 * rim;
  return mix(mid * .985, face, course) * (1. - detail * wear);
}

// At low view angles one pixel crosses several joints along the street
// but still resolves their lateral spacing. Integrate along the long axis.
vec3 wbPaving(vec2 xz, vec2 dx, vec2 dy, float footprint, float flag, float grain, out vec2 bevel) {
  float span = footprint / mix(.38, .84, flag);
  if (span >= .92) {
    bevel = vec2(0.);
    return .985 * mix(vec3(.185,.188,.191), vec3(.276,.258,.229), flag);
  }
  vec3 lit = wbPaver(xz, footprint, flag, grain, bevel);
  float weight = smoothstep(.025, .145, span);
  if (weight > 0.) {
    vec2 offset = (dot(dx, dx) > dot(dy, dy) ? dx : dy) * .36;
    vec2 left, right;
    vec3 l = wbPaver(xz - offset, footprint, flag, grain, left);
    vec3 r = wbPaver(xz + offset, footprint, flag, grain, right);
    lit = mix(lit, (l + r) * .5, weight * .66);
    bevel = mix(bevel, (left + right) * .5, weight * .66);
  }
  return lit;
}

vec3 wbPackedEarth(vec2 xz, float footprint, float stoneHeight) {
  // The original cobble height channel locates each stone and seam. Paint the faces without normal-map relief.
  float field = 0.79*vnoise(xz / 1.35 + 37.0) + 0.21*stoneHeight;
  float tone = wbGStep3((field - 0.24) / 0.56, 0.10);
  vec3 mid = vec3(0.310, 0.256, 0.193);
  vec3 earth = tone < 0.5 ? mix(vec3(0.263, 0.212, 0.157), mid, tone*2.0)
                          : mix(mid, vec3(0.350, 0.290, 0.221), tone*2.0 - 1.0);
  float aa = clamp(0.32*footprint, 0.014, 0.075);
  float face = smoothstep(0.32 - aa, 0.32 + aa, stoneHeight);
  float lip = smoothstep(0.34 - aa, 0.39, stoneHeight) * (1.0 - smoothstep(0.44, 0.46 + aa, stoneHeight));
  float detail = 1.0 - smoothstep(0.09, 0.30, footprint);
  vec3 grout = vec3(0.195, 0.159, 0.122);
  vec2 grid = xz / vec2(0.63, 0.45);
  vec2 cell = floor(grid);
  vec2 uv = fract(grid);
  float n = wbPaintHash(cell + 53.0);
  float y = uv.y - mix(0.23, 0.67, n) - 0.27*(uv.x - 0.5);
  float mark = (1.0 - smoothstep(0.011, 0.024 + footprint, abs(y))) *
               smoothstep(0.19, 0.36, uv.x) * (1.0 - smoothstep(0.48, 0.72, uv.x));
  earth *= 1.0 + detail*(0.12*lip - 0.20*mark*step(0.74, n));
  return mix(grout, earth, mix(0.72, face, detail));
}

float wbMountainStroke(vec3 p, float footprint) {
  // Broken diagonal marks stay attached to the rock face, with no bands drawn across the whole slope.
  vec2 grid = vec2(dot(p.xz, vec2(0.72, -0.69)),
                  p.y + dot(p.xz, vec2(0.19, -0.12))) / vec2(47.0, 29.0);
  vec2 tile = floor(grid);
  vec2 uv = fract(grid);
  float n = wbPaintHash(tile + vec2(5.0, 67.0));
  float y = uv.y - mix(0.24, 0.63, n) - mix(-0.38, 0.18, n)*(uv.x - 0.5);
  float line = 1.0 - smoothstep(0.013, 0.035 + footprint / 29.0, abs(y));
  return line * smoothstep(0.13, 0.34, uv.x) * (1.0 - smoothstep(0.52, 0.84, uv.x)) *
         step(0.56, n) * (1.0 - smoothstep(0.75, 2.8, footprint));
}`;

const HARBOUR_LIGHT = /* glsl */`
float wbHarbourLight(vec3 p) {
  // Larkhaven's quay runs from x -176 to 14, at z 1121.5.
  if (p.x <= -192.0 || p.x >= 30.0 || p.z <= 1091.0 || p.z >= 1170.0 || p.y >= 24.0) return 0.0;
  return smoothstep(-192.0, -169.0, p.x) * (1.0 - smoothstep(10.0, 30.0, p.x))
       * smoothstep(1091.0, 1111.0, p.z) * (1.0 - smoothstep(1140.0, 1170.0, p.z))
       * (1.0 - smoothstep(17.0, 24.0, p.y));
}
`;

const HARBOUR_MIST = /* glsl */`
uniform mat4 uWbHarbourCamera;
vec3 wbHarbourMist(vec3 col, vec2 uv) {
  vec3 eye = uWbHarbourCamera[3].xyz;
  // The fog bank sits beyond the quay wall (z 1128.9), below the deck (y 4.52).
  const vec3 center = vec3(-6.0, 0.75, 1192.0);
  const vec3 radius = vec3(205.0, 2.95, 63.0);
  vec3 offset = eye - center;
  vec3 approach = abs(offset) / vec3(190.0, 17.0, 105.0);
  float nearBank = 1.0 - smoothstep(1.0, 1.5, max(max(approach.x, approach.y), approach.z));
  if (nearBank <= 0.0) return col;
  vec3 q = offset / radius;
  vec3 view = wbPos(uv);
  float depth = length(view);
  vec3 ray = mat3(uWbHarbourCamera) * (view / max(depth, 0.001)) / radius;
  float a = dot(ray, ray), b = dot(q, ray), c = dot(q, q) - 1.0;
  float discriminant = b*b - a*c;
  if (discriminant <= 0.0) return col;
  float root = sqrt(discriminant);
  float from = max(0.0, (-b - root) / a), to = min(depth, (-b + root) / a);
  float span = to - from;
  if (span <= 0.0) return col;
  vec3 mid = q + ray * ((from + to) * 0.5);
  // Integrate a quadratic density that vanishes at the volume boundary.
  float density = max(0.0, 1.0 - dot(mid, mid) - a * span*span / 12.0);
  float fog = nearBank * 0.34 * (1.0 - exp(-0.021 * span * density));
  return mix(col, vec3(0.085, 0.245, 0.335), fog);
}
`;

/** Larkhaven evening lighting and a low sea mist, using the scene's existing depth. */
export function applyHarbourEvening(island, finalMaterial, camera) {
  if (island.timeOfDay !== 'evening') return;

  const terrain = island.terrain.material;
  let ground = insert(terrain.fragmentShader, 'void main(){', `${HARBOUR_LIGHT}\nvoid main(){`, 'harbour terrain entry');
  const air = 'col = applyAtmosphere(col, P);';
  ground = insert(ground, air, `float wbQuay = paved * wbHarbourLight(P);
  if (wbQuay > 0.0) {
    float flags = saturate(town.g / max(town.r + town.g, 0.001))
                * (1.0 - smoothstep(0.04, 0.15, town.b))
                * (1.0 - smoothstep(1123.9, 1125.2, P.z));
    vec3 sun = vec3(0.32, 0.16, 0.035) * (dif * sh);
    vec3 bounce = vec3(0.12, 0.093, 0.055) * (1.0 - sh);
    col += m.c * (sun + bounce) * (flags * wbQuay);
  }
  ${air}`, 'harbour terrain light');
  terrain.fragmentShader = ground;
  terrain.needsUpdate = true;

  const town = island.town.material;
  let built = insert(town.fragmentShader, 'void main(){', `${HARBOUR_LIGHT}\nvoid main(){`, 'harbour town entry');
  const townLight = 'float ao = vInfo.y;';
  built = insert(built, townLight, `// Asset material 11 carries the quay flagstones, including the strip beside the rail.
  float wbRailDeck = 0.0;
  if (mat == 11 && vWorld.z > 1124.55 && vWorld.z < 1129.5 && vWorld.y < 5.0) {
    wbRailDeck = wbHarbourLight(vWorld) * smoothstep(1124.55, 1125.05, vWorld.z)
               * (1.0 - smoothstep(1128.9, 1129.5, vWorld.z))
               * (1.0 - smoothstep(4.65, 5.0, vWorld.y)) * smoothstep(0.65, 0.90, N.y);
    float value = dot(alb, vec3(0.2126, 0.7152, 0.0722));
    alb = mix(alb, value * vec3(0.62, 0.61, 0.60), wbRailDeck);
  }
  ${townLight}`, 'harbour rail-side stone');
  const ambient = 'amb *= mix(0.42, 1.0, ao);';
  built = insert(built, ambient,
    `${ambient}
  amb += vec3(0.18, 0.145, 0.105) * (wbRailDeck * (1.0 - sunVis) * ao);`, 'harbour rail-side shade');
  town.fragmentShader = built;
  town.needsUpdate = true;

  finalMaterial.uniforms.uWbHarbourCamera = { value: camera.matrixWorld };
  let final = insert(finalMaterial.fragmentShader, 'void main(){', `${HARBOUR_MIST}\nvoid main(){`, 'harbour mist entry');
  final = insert(final, 'col *= uExposure;', 'col = wbHarbourMist(col, uv);\n    col *= uExposure;', 'harbour mist');
  finalMaterial.fragmentShader = final;
  finalMaterial.needsUpdate = true;
}

/** Terrain and the transition ring (which copied the terrain shader). */
export function patchGroundShader(material, p, label, painted = null, paintExposure = 1) {
  let s = material.fragmentShader;
  material.uniforms.uWbGround = material.uniforms.uWbGround || { value: 1 };
  s = insert(s, 'void main(){', `uniform float uWbGround;\n${STEP3}\n${PAINTED_STONE}\nvoid main(){`, label + ' entry');
  // sward: painted patches instead of continuous mottling
  s = insert(s, 'float mott = ntexA(P.xz * 0.55).r * 0.5 + nzA.b * 0.3 + nzB.a * 0.2;',
    `float mott = ntexA(P.xz * 0.55).r * 0.5 + nzA.b * 0.3 + nzB.a * 0.2;
  mott = mix(mott, wbGStep3((mott - 0.2) / 0.6, ${f(p.swardEdge)}) * 0.6 + 0.2, uWbGround * ${f(p.swardSteps)});`, label + ' sward steps');
  // near ground between the blades: less photographic thatch
  s = insert(s, 'vec3 gDetail = mix(mg.c / uMean[3], mg2.c / uMean[3], 0.45);',
    `vec3 gDetail = mix(mg.c / uMean[3], mg2.c / uMean[3], 0.45);
  gDetail = mix(gDetail, vec3(1.0), uWbGround * ${f(p.thatchFlatten)});`, label + ' thatch');
  if (painted) {
    Object.assign(material.uniforms, {
      uWbStationSwardField: { value: null },
      uWbStationSwardRect: { value: new Vector4() },
      uWbPlinthRect: { value: new Vector4(0, 0, 0, 0) },
      uWbWorldToStation: { value: new Matrix4() },
      uSwardDepth: { value: null },
      uSwardProjection: { value: new Matrix4() },
      uSwardShade: { value: 0 },
    });
    s = insert(s, 'void main(){', `
uniform sampler2D uWbStationSwardField;
uniform vec4 uWbStationSwardRect;
uniform vec4 uWbPlinthRect;
uniform mat4 uWbWorldToStation;
${SWARD_SHADOW}
${SWARD_WARMTH}
${SWARD_DETAIL}
${SWARD_DAPPLE}
void main(){`, label + ' station paint');
    s = insert(s, 'vec3 N = terrainN(P.xz, lodN);\n\n  vec4 splat = texture(uSplatTex, uv);', `
  vec4 splat = texture(uSplatTex, uv);
  // A continuous distance LOD keeps broad grassy folds from taking their
  // lighting scale from the adjacent rendered triangles.
  float nearbySwardLod = mix(0.72, 1.28, swardMeadow(P.xz));
  float swardLod = mix(nearbySwardLod, 2.35, smoothstep(32.0, 430.0, dist));
  float swardNormal = smoothstep(0.35, 0.85, splat.a) * uWbGround;
  vec3 N = terrainN(P.xz, mix(lodN, swardLod, swardNormal));`, label + ' continuous grass normals');
    // The meadow at the apartment's outer fence suppresses blades in the splat
    // map. Treat the grass surface independently of that foliage exclusion.
    const floor = 'vec3 meadow = mix(swardFar * mix(vec3(1.0), gDetail, 0.35), swardNear, nearK);';
    s = insert(s, floor, `${floor}
  vec2 localXZ = (uWbWorldToStation * vec4(P, 1.0)).xz;
  float lawnPixel = max(length(dFdx(localXZ)),length(dFdy(localXZ)));
  vec2 alleyX = vec2(-17.0, 14.0);
  vec2 alleyZ = vec2(-143.0, -131.0);
  float alleyEdge = min(min(localXZ.x - alleyX.x, alleyX.y - localXZ.x),
                       min(localXZ.y - alleyZ.x, alleyZ.y - localXZ.y));
  float alleyLawn = smoothstep(-1.0, 2.5, alleyEdge);
  // Preserve grass colour in the blade exclusion around the shops.
  float plinth = 9.0, roots = 0.;
  if (uWbPlinthRect.z > 0.0) {
    vec2 q = (localXZ - uWbPlinthRect.xy) / uWbPlinthRect.zw;
    if (all(greaterThan(q, vec2(0.0))) && all(lessThan(q, vec2(1.0)))) {
      vec2 footing = textureLod(uWbStationSwardField, q, 0.0).ba;
      plinth -= footing.x * (255.0 / 24.0);
      roots = footing.y;
    }
  }
  float paintCover = max(smoothstep(0.14, 0.64, splat.a), alleyLawn) * uWbGround;`, label + ' painted meadow');
    s = insert(s, 'm.n = mg.n * 0.6 * nearK;', 'm.n = mg.n * 0.6 * nearK * (1.0 - (0.9 - .28 * (1. - smoothstep(8., 32., dist))) * paintCover);', label + ' smooth sward normal');
    const lighting = 'vec3 col = m.c * (uSunColor * dif * sh + amb);';
    s = insert(s, lighting, `${lighting}
  if (paintCover > 0.0 && soft > 0.0) {
${SWARD_PAINT_FIELD}
    // Clouds soften the value, while ground, buildings and slopes determine the hue.
    float direct = dot(N, uSunDir);
    float sunlit = smoothstep(0.18, 0.70, sh / max(cs, 0.05)) * smoothstep(-0.13, 0.12, ndlRaw);
${SWARD_EXPOSURE}
    if (uWbStationSwardRect.z > 0.0) {
      vec2 lawnXY = localXZ - uWbStationSwardRect.xy;
      vec2 beyondLawn = max(max(-lawnXY, lawnXY - uWbStationSwardRect.zw), vec2(0.0));
      float lawnDistance = length(beyondLawn);
      float overlap = 1.0 - smoothstep(0.0, 18.0, lawnDistance);
      if (overlap > 0.0) {
        float stationTone = texture(uWbStationSwardField, clamp(lawnXY / uWbStationSwardRect.zw, 0.0, 1.0)).g;
        warmth = mix(warmth, swardWarmth(stationTone), overlap);
      }
      // Keep the cool face of the slope near the station within the lawn's shade range.
      float shoulder = 1.0 - smoothstep(20.0, 43.0, lawnDistance);
      light = mix(light, max(light, 0.63 + 0.02 * sunlit), shoulder);
      warmth = max(warmth, 0.12 * shoulder * sunlit);
    }
    vec3 paint = mix(${v3(new Color(SWARD_COOL).toArray())}, ${v3(new Color(SWARD_WARM).toArray())}, warmth);
    vec3 paintLit = paint * light * mix(0.92, 1.0, cs) * ${f(paintExposure)};
    // Resolve a few wind-combed marks before the last blade shell recedes.
    float strokes = smoothstep(0.30, 0.72, nzA.g * 0.45 + nzB.a * 0.55);
    paintLit *= 1.0 + (strokes - 0.5) * 0.24 * (1.0 - smoothstep(65.0, 200.0, dist));
    paintLit = mix(paintLit, fcol * (uSunColor * dif * sh + amb), saturate(tintAmt));
    float tread = westTread(P.xz);
    if (tread > 0.0) {
      // The long axis runs along the tread. Warp gently around compacted
      // patches, keeping the small broken rims legible at walking height.
      vec2 track = P.xz + vec2(335.0, 510.0);
      mat2 turn = mat2(.31, .08, -.08, .31);
      vec2 soilUV = turn * track + (nzA.gb - .5) * .19;
      float relief = textureGrad(uMatN, vec3(soilUV, L_GROUND), turn * dPx.xz, turn * dPy.xz).a;
      float verge = 1. - smoothstep(.32, .81, tread);
      relief = mix(.49, relief, .29 + .44 * verge + .15 * smoothstep(.38, .66, nzC.r));
      float ochre = smoothstep(.29, .64, .67 * relief + .33 * nzB.r);
      vec3 soil = mix(vec3(.245, .156, .108), vec3(.619, .453, .252), ochre);
      soil *= .71 + .60 * relief;
      float wear = tread + (relief - .47) * .62 + (nzA.a - .5) * .23;
      paintLit = mix(paintLit, soil * light * mix(.58, 1.0, sunlit) * ${f(paintExposure)}, smoothstep(.125, .79, wear) * smoothstep(0., .24, tread));
    }
    // The colour wash used to replace all the fine ground pigment.
    // Recover the value of the filtered thatch between blades at foot level.
    float fleck = clamp(dot(gDetail, vec3(.22, .68, .10)) - 1., -.42, .4);
    float resolved = 1. - smoothstep(.012, .089, lawnPixel);
    paintLit *= 1. + fleck * .72 * resolved * (1. - tread);
    paintLit *= swardDetail(localXZ, lawnPixel);
    paintLit *= mix(vec3(1.0), vec3(0.54, 0.73, 0.88), dappleShade * mix(0.65, 1.0, sunlit));
    col = mix(col, paintLit, paintCover * soft);
  }
  if (plinth < 9.0) {
    // Modulate the lit ground so the original cast shadow crosses the verge.
    float edge = 1.0 - smoothstep(2.4, 8.9, plinth);
    float contact = 1.0 - smoothstep(-.32, .80, plinth);
    float shade = 1.0 - smoothstep(.0, 2.1, plinth + (nzA.b - .5) * .45);
    vec3 marks = swardDetail(localXZ, lawnPixel);
    vec3 grass = mix(vec3(.76, .85, .89), vec3(1.10, 1.08, .94), smoothstep(.27, .71, nzB.g));
    col *= mix(vec3(1.0), marks * grass, edge * (1.0 - paintCover) * soft * uWbGround);
    col *= 1.0 - (.46 * contact + vec3(.20, .15, .075) * shade) * uWbGround;
  }
  // The planted shade stays in the same place when the blades bend.
  col *= 1. - roots * vec3(.46, .37, .29) * uWbGround;
  // Damp gravel is visible between sedges at the head of the falls.
  // Follow wetness from the valley bake instead of drawing a uniform line.
  float inlet = uWbGround * soft * smoothstep(.78, .997, splat.b + (nzC.r - .5) * .13)
    * (1. - smoothstep(39., 62., distance(P.xz, vec2(-168., -457.))));
  if (inlet > 0.) {
    mat2 slant = mat2(.47, .18, -.18, .47);
    vec2 lane = slant * P.xz + .12 * nzA.gb;
    float pebble = textureGrad(uMatN, vec3(lane, 5.), slant * dPx.xz, slant * dPy.xz).a;
    float grain = .76 * pebble + .24 * nzB.g;
    vec3 clay = mix(vec3(.16, .184, .147), vec3(.45, .367, .235), smoothstep(.31, .72, grain));
    clay *= (.85 + .34 * pebble) * (uSunColor * dif * sh + amb) * .61;
    col = mix(col, clay, inlet * (.30 + .54 * smoothstep(.28, .92, inlet + .75 * (nzA.a - .5))));
  }`, label + ' continuous sward lighting');
    if (label === 'terrain') {
      // Glancing depth samples on smooth ground can look like repeated contours
      // to the post outline. Keep the ink mask for cliffs, not the sward or sand.
      s = insert(s, 'gl_FragColor = vec4(col, 1.0);',
        'gl_FragColor = vec4(col, mix(1.0, smoothstep(0.32, 0.75, rockAmt), uWbGround));',
        label + ' natural ground outline mask');
    }
  }
  // far flower wash: same pastel pull as the petals
  s = insert(s, 'vec3 fcol = texture(uTintTex, uv).rgb;',
    `vec4 wbTint = texture(uTintTex, uv);
  vec3 fcol = wbTint.rgb;
  fcol = mix(fcol, mix(vec3(dot(fcol, vec3(0.299, 0.587, 0.114))), fcol, ${f(p.petalSat)}) * ${f(p.petalGain)} + ${f(p.petalLift)}, uWbGround);`, label + ' flower wash');
  // rock: three flat values on a painted palette, little photographic texture
  s = insert(s, 'vec3 rc = mix(topC, wallC, side);',
    `vec3 rc = mix(topC, wallC, side);
  {
    float wbL = dot(rc, vec3(0.299, 0.587, 0.114));
    float q = wbGStep3((wbL - ${f(p.rockLo)}) / ${f(p.rockHi - p.rockLo)}, ${f(p.rockEdge)});
    vec3 painted = q < 0.5 ? mix(${v3(p.rockDark)}, ${v3(p.rockMid)}, q * 2.0) : mix(${v3(p.rockMid)}, ${v3(p.rockLight)}, q * 2.0 - 1.0);
    // Let mineral streaks come through only while their texels resolve.
    float mineral = 1. - smoothstep(.012, .082, max(length(dPx), length(dPy)));
    rc = mix(rc, painted, uWbGround * ${f(p.rockPaint)} * (1. - .24 * mineral));
  }`, label + ' rock paint');
  s = insert(s, 'vec3 rn = normalize(N + nx * b.x + nz * b.z + ny * b.y);',
    `vec3 rn = normalize(N + (nx * b.x + nz * b.z + ny * b.y) * (1.0 - uWbGround * ${f(p.rockFlatten)} * (.64 + .36 * smoothstep(9., 38., dist))));`, label + ' rock normal');
  // The town mask and the original height blend still define each paved surface's edge.
  s = insert(s, 'm.c = mix(m.c, mp.c, paved);', `float flag = saturate(town.g / max(town.r + town.g, 1e-3));
    float footprint = max(length(dPx.xz), length(dPy.xz));
    float grain = textureGrad(uMatN, vec3(P.xz / 2.4, L_GROUND), dPx.xz / 2.4, dPy.xz / 2.4).a;
    vec2 bevel = vec2(0.);
    vec3 stonePaint = vec3(0.);
    if (earth < 1.0) stonePaint = wbPaving(P.xz, dPx.xz, dPy.xz, footprint, flag, grain, bevel);
    // The long wash uses the same filtered masks as the ground, in metres.
    float wash = .41 * nzA.b + .35 * nzB.r + .24 * nzC.a;
    float slabWear = smoothstep(.36, .43, wash) + smoothstep(.54, .60, wash);
    stonePaint *= mix(vec3(.77, .81, .89), vec3(1.05, 1.03, 1.01), .5 * slabWear);
    vec3 dirtPaint = earth > 0.0 ? wbPackedEarth(P.xz, footprint, mc.h) : vec3(0.0);
    dirtPaint *= .78 + .40 * grain;
    // On the headland, wind and foot traffic expose the slate faces in
    // patches. Shade the worn lip from the very same cobble height field
    // as the joints, keeping soil and stone registered as the sun moves.
    float cairn = (1. - smoothstep(82., 128., length(P.xz - vec2(176., -1211.))))
                * (1. - smoothstep(.062, .31, footprint));
    if (cairn > 0.) {
      vec2 bed = P.xz + vec2(.052, .024) * (nzB.gb - .5);
      float stain = vnoise(bed * vec2(1.36, .91) + 19.);
      float grit = vnoise(bed * vec2(6.3, 7.8) + 46.);
      float breeze = .37 * stain + .32 * wash + .31 * grit;
      float foot = smoothstep(.32, .59, breeze + .13 * (grain - .5));
      float halfWidth = clamp(footprint * .51, .009, .091);
      float exposed = mc.h + .093 * (grit - .5) + .15 * (breeze - .47);
      float face = smoothstep(.32 - halfWidth, .353 + halfWidth, exposed);
      float recess = 1. - smoothstep(.25 - halfWidth, .382 + halfWidth, exposed);
      float highSide = dot(mc.n, uSunDir.xz);
      float litChip = smoothstep(.055, .24, highSide) * face * (1. - smoothstep(.43,.55, exposed));
      float inside = smoothstep(.024, .18, -highSide) * smoothstep(.18,.38, exposed);
      float patina = (1. - smoothstep(.19, .34, grain + .19 * grit)) * (.61 + .39 * stain);
      float lichen = smoothstep(.64,.76, .37 * stain + .26 * nzC.r + .37 * grain);
      lichen *= max(.19, 1. - smoothstep(.42,.98,pave));
      vec3 dust = mix(vec3(.164,.131,.096), vec3(.251,.193,.129), foot);
      vec3 slate = mix(vec3(.172,.168,.159), vec3(.305,.256,.199), smoothstep(.35,.62,breeze));
      slate *= .76 + .29 * grain + .12 * grit;
      slate += vec3(.054,.042,.029) * litChip;
      slate *= 1. - inside * .21 - recess * .18;
      vec3 chips = mix(dust * (1. - .24 * recess), slate, face);
      // Chipped edges, chalk flecks and earth tracked over the joints.
      float chalk = smoothstep(.65,.78, .47 * grain + .53 * grit) * (1. - face);
      float dry = smoothstep(.54,.69, .56 * stain + .32 * grit + .12 * nzC.g);
      chips = mix(chips, dust, .60 * dry);
      chips += chalk * vec3(.042,.037,.028);
      chips = mix(chips, vec3(.09,.108,.079), .56 * lichen + .32 * patina);
      float indirect = 1. - smoothstep(.19, .57, uSunDir.y);
      chips *= mix(vec3(.92,.93,.96), vec3(1.28,1.24,1.14), indirect);
      dirtPaint = mix(dirtPaint, chips, .85 * cairn);
      float margin = (1. - smoothstep(.43, .97, pave)) * cairn;
      float scuff = smoothstep(.56, .68, breeze + .18 * (grain - .45));
      stonePaint *= mix(vec3(1.), mix(vec3(.78,.825,.87), vec3(1.11,1.045,.97), foot), .73 * cairn);
      stonePaint *= 1. - cairn * (.26 * patina + .11 * scuff);
      stonePaint = mix(stonePaint, vec3(.112,.132,.071), margin * (.21 + .46 * lichen));
    }
    mp.c = mix(mp.c, mix(stonePaint, dirtPaint, earth), uWbGround);
    mp.n = mix(mp.n, mix(bevel, .21 * mc.n, earth), uWbGround);
    m.c = mix(m.c, mp.c, paved);`, label + ' painted stone road');
  const lightStart = 'float cs = cloudShadow(P.xz, uTime);';
  s = insert(s, lightStart, `
  // Far mountain values follow terrain relief at a broad scale, replacing triplanar photo relief.
  float mountain = smoothstep(130.0, 300.0, dist) * smoothstep(75.0, 155.0, P.y)
                 * max(smoothstep(0.17, 0.64, rockAmt), smoothstep(238.0, 344.0, P.y)) * uWbGround;
  if (mountain > 0.0) {
    vec3 macroN = terrainN(P.xz, max(lodN, mix(2.7, 3.5, smoothstep(170.0, 620.0, dist))));
    vec3 ridgeN = normalize(mix(macroN, N, 0.27));
    float relief = dot(ridgeN, normalize(vec3(-0.55, 0.71, 0.39)));
    float tone = wbGStep3((relief - 0.06) / 0.62, 0.075);
    vec3 granite = tone < 0.5 ? mix(vec3(0.112, 0.129, 0.156), vec3(0.185, 0.199, 0.218), tone*2.0)
                              : mix(vec3(0.185, 0.199, 0.218), vec3(0.278, 0.287, 0.298), tone*2.0 - 1.0);
    float exposure = wbTint.a;
    float shelf = smoothstep(0.38, 0.47, exposure);
    float crest = smoothstep(0.74, 0.84, exposure);
    granite *= mix(vec3(0.38, 0.47, 0.63), vec3(0.89, 0.95, 1.02), shelf);
    granite += vec3(0.22, 0.19, 0.15) * crest * smoothstep(0.34, 0.91, ridgeN.y);
    granite *= 1.0 - 0.13*wbMountainStroke(P, max(length(dPx), length(dPy)));
    m.c = mix(m.c, granite, mountain);
    Nw = normalize(mix(Nw, ridgeN, mountain));
    m.r = mix(m.r, 0.94, mountain);
  }
  ${lightStart}`, label + ' distant mountain paint');
  s = insert(s, 'float cav = mix(1.0, 0.55 + 0.45 * m.h, 0.7 * max(max(rockAmt, lowW), paved));',
    `float paintedStone = max(mountain, paved * uWbGround);
  float cav = mix(1.0, 0.55 + 0.45 * m.h, 0.7 * max(max(rockAmt, lowW), paved) * (1.0 - paintedStone));`,
    label + ' flat stone shading');
  s = insert(s, 'float specMask = max(rockAmt, lowW);',
    'float specMask = max(rockAmt, lowW) * (1.0 - 0.96 * paintedStone);', label + ' remove stone relief gloss');
  // Round 4: aerial perspective. Distant land settles toward the sky colour along the view ray and
  // loses saturation, so far hills read as a soft layer behind the town instead of a grey-green wall.
  if (p.hazeAmt > 0) s = insert(s, 'col = applyAtmosphere(col, P);',
    `{
    float wbFar = smoothstep(${f(p.hazeNear)}, ${f(p.hazeFar)}, dist) * uWbGround
                * (1.0 - 0.69 * mountain * (1.0 - smoothstep(900.0, 1700.0, dist)));
    vec3 wbD = -V;
    vec3 wbSky = skyBase(normalize(vec3(wbD.x, max(wbD.y, 0.0) * 0.5 + 0.06, wbD.z)));
    float wbL = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(wbL), wbFar * ${f(p.hazeDesat)});
    col = mix(col, wbSky * ${f(p.hazeGain)}, wbFar * ${f(p.hazeAmt)});
  }
  vec3 ridgeLight = col;
  col = applyAtmosphere(col, P);
  col = mix(col, ridgeLight, 0.28 * mountain * (1.0 - smoothstep(740.0, 1620.0, dist)));`, label + ' aerial haze');
  material.fragmentShader = s;
  material.needsUpdate = true;
}

/** Flower petals (meadow flower shells, vertex shader). */
// The paired banks follow the winding trail. A fixed mip keeps the same
// broad shoulders in every blade shell and in the flower field between them.
const WEST_BANKS = /* glsl */`
vec2 westBanks(vec2 xz) {
  vec2 p = xz + vec2(335., 510.);
  if (abs(p.x) >= 18. || abs(p.y) >= 6.7) return vec2(0.);
  float edge = abs(westOffset(p));
  float band = smoothstep(.92, 1.55, edge) * (1. - smoothstep(4.1, 6., edge))
             * (1. - smoothstep(12., 18., abs(p.x)));
  if (band <= 0.) return vec2(0.);
  vec2 q = vec2(p.x + .41 * p.y, p.y - .32 * p.x);
  vec2 mass = textureLod(uNoiseTex, q / vec2(32., 10.) + vec2(.37, .61), 2.).rg;
  float ridge = smoothstep(.36, .68, mass.x + .14 * (mass.y - .5));
  float pocket = smoothstep(.43, .70, mass.y) * (1. - .78 * ridge);
  return vec2(ridge, pocket) * band;
}
`;

export function patchGladeBlades(shader) {
  shader = insert(shader, 'void main(){', `${WEST_BANKS}
void main(){`, 'west grass shoulders');
  const fan = 'tilt = mix(tilt, min(tilt, .57 + .24 * rnd.w), fanSpine);';
  shader = insert(shader, fan, `${fan}
  // Raise the crest and let the shorter basal shoots spill out along it.
  // A passing wake still flattens the tuft. No root or LOD weights move.
  vec2 banks = westBanks(xz);
  float bankLift = banks.x * (1. - passing);
  hgt *= 1. + bankLift * (.30 + .23 * rnd.z);
  tilt += bankLift * (.12 + .23 * sprout) * (1. - .65 * tilt);`, 'west grass height');
  const tint = 'tint *= 1. - sprout * (.17 - .17 * t);';
  return insert(shader, tint, `${tint}
  // Keep the foot cool under the taller shoots. Only tips already receiving
  // light pick up the warm straw colour.
  tint *= mix(vec3(1.), mix(vec3(.65,.76,.83), vec3(1.14,1.08,.94), smoothstep(.28, .94, t)), banks.x);`, 'west grass folds');
}

export function patchPetals(vertexShader, p, shortOpenStems = false) {
  let shader = insert(vertexShader, 'vec3 petal = flowerPetal(species, rnd.z);',
    `vec3 petal = flowerPetal(species, rnd.z);
  petal = mix(vec3(dot(petal, vec3(0.299, 0.587, 0.114))), petal, ${f(p.petalSat)}) * ${f(p.petalGain)} + ${f(p.petalLift)};`, 'petal palette');
  if (shortOpenStems) {
    shader = insert(shader, 'void main(){', `
${SWARD_SHADOW}
${SWARD_DAPPLE}
${WEST_BANKS}
void main(){`, 'flower bed dapple');
    const seed = 'vec2 xz = placeInstance(rnd);';
    shader = insert(shader, seed, `${seed}
  // Place wildflowers on the verge before sampling the terrain and ranking
  // candidates. Planted beds use their own root positions above this branch.
  float worn = westTread(xz);
  if (worn > 0.) {
    float side = sign(westOffset(xz + vec2(335., 510.)));
    xz.y += side * (.54 + .48 * rnd.y) * smoothstep(.08, .63, worn);
  }`, 'wildflower verge');
    const shadow = 'light.r *= townShadowV(root + vec3(0.0, 0.35, 0.0));';
    shader = insert(shader, shadow, `${shadow}
  light.r = max(light.r, 0.38 * swardCrest(xz));
  vec2 banks = westBanks(xz);
  float canopyShade = swardTreeShade(root, distance(root, uCamPos));
  light.r *= 1.0 - 0.81 * canopyShade;
  #ifndef FLOWER_BED
  // The ambient term is independent of the sun. Cool the understorey
  // without losing the shaded flowers or dimming an opening in the canopy.
  light.g *= 1.0 - .84 * canopyShade;
  #endif`, 'meadow crest flower light');
    const silhouette = 'vec4 shp = flowerShape(species);';
    shader = insert(shader, silhouette, `#ifdef FLOWER_BED
  petal *= mix(vec3(1.0), vec3(0.88, 0.94, 1.0), swardDapple(xz, uTime));
  #else
  petal *= mix(vec3(1.0), vec3(.41, .54, .73), canopyShade);
  uSize *= 1.0 - canopyShade * (.21 + .28 * rnd.x);
  #endif
  ${silhouette}`, 'flower bed shade');
    const stem = 'float stemH = mix(0.58, 1.04, rnd.x) * shp.w * (0.7 + 0.3 * splat.a);';
    shader = insert(shader, stem, `${stem}
  #ifndef FLOWER_BED
  stemH *= mix(0.47, 0.64, smoothstep(0.13, 0.38, splat.r));
  stemH *= 1.0 - .32 * canopyShade;
  #endif`, 'short open-meadow stems');
    const place = 'float wood = westWood(xz) * smoothstep(1.25, 1.85, abs(xz.y + 510.));';
    shader = insert(shader, place, `${place}
  stemH += .112 * banks.x + .056 * banks.y;`, 'west flower stem reach');
    const habitats = p.flowerBeds.map(({ bounds: [x0, z0, x1, z1], feather }) =>
      `smoothstep(0.0, ${f(feather)}, min(min(xz.x - ${f(x0)}, ${f(x1)} - xz.x), min(xz.y - (${f(z0)}), (${f(z1)}) - xz.y)))`);
    const cover = habitats.reduce((a, b) => `max(${a}, ${b})`, '0.0');
    const keep = 'float keep = step(r2.x, dens * 1.08) * step(0.03, dens);';
    shader = insert(shader, keep, `// Bloom in the gaps between sweeps. Native and planted stems remain.
  dens += .24 * banks.y * smoothstep(.64, .89, splat.a) * (1. - smoothstep(.16, .62, dens));
  ${keep}
  // Leave a few smaller wildflowers in the gaps between authored clusters.
  float bedMix = ${cover};
  keep *= step(bedMix * 0.78, r2.w);`, 'flower bed spacing');
    const scale = 'float uSize = 1.15 * pow(dn, 0.75);';
    shader = insert(shader, scale, `${scale}
  uSize *= mix(1.0, 0.69, bedMix);`, 'wildflower spacing');
  }
  return shader;
}

// At walking distance Terrain._buildMesh subdivides each 1.5 m cell
// along alternating diagonals. The texture's bilinear surface can differ
// appreciably from the rendered triangles at the edge of the plunge pool.
export function groundFor(heightAt, cell) {
  return (x, z) => {
    // Terrain.update places the first vertex on the texel centre.
    const i = Math.floor(x / cell - .5), j = Math.floor(z / cell - .5);
    const u = x / cell - .5 - i, v = z / cell - .5 - j;
    const x0 = (i + .5) * cell, z0 = (j + .5) * cell;
    const a = heightAt(x0, z0), b = heightAt(x0 + cell, z0);
    const c = heightAt(x0, z0 + cell), d = heightAt(x0 + cell, z0 + cell);
    if ((i + j) & 1) return u + v <= 1
      ? a + (b - a) * u + (c - a) * v
      : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    return u < v ? a + (c - a) * v + (d - c) * u : a + (b - a) * u + (d - b) * v;
  };
}

import * as THREE from 'three';
import { ATMOSPHERE, NOISE, NOISE_TEX, TERRAIN_LOOKUP } from '../upstream/petalwake/src/shaders/common.js';
import { SKY_UNIFORMS } from '../upstream/petalwake/src/world/sky.js';

export const BEACH_GROUND = /* glsl */`// Match the actual two triangles underfoot. The filtered heightfield
// alone displaces the contact line on the diagonal of the sloping beach.
float beachGround(vec2 xz, out vec2 slope) {
  float cell = uWorld.x * uWorld.z;
  vec2 grid = xz / cell - .5, ij = floor(grid), uv = fract(grid);
  vec2 base = (ij + .5) * cell;
  float a = terrainH(base), b = terrainH(base + vec2(cell, 0.0));
  float c = terrainH(base + vec2(0.0, cell)), d = terrainH(base + cell);
  if (mod(ij.x + ij.y, 2.0) > .5) {
    slope = (uv.x + uv.y <= 1.0 ? vec2(b-a, c-a) : vec2(d-c, d-b)) / cell;
    return uv.x + uv.y <= 1.0
      ? a + (b - a) * uv.x + (c - a) * uv.y : d + (c - d) * (1.0 - uv.x) + (b - d) * (1.0 - uv.y);
  }
  slope = (uv.x < uv.y ? vec2(d-c, c-a) : vec2(b-a, d-b)) / cell;
  return uv.x < uv.y ? a + (c - a) * uv.y + (d - c) * uv.x : a + (b - a) * uv.x + (d - b) * uv.y;
}
`;

export const CURTAIN_LANDING = /* glsl */`// Continuous channels use this same lateral scale and downstream bow
// at the foot of the curtain in River. The outer strands land separately.
float curtainLanding(float x) {
  float b = (x + .04) / 2.17;
  return 1.24 - .057 * b*b + .48 * sin(2.87 * b + .8)
    + .22 * sin(5.35 * b + 2.1) - 1.06 * smoothstep(2.35, 3.33, b);
}`;

// Across the fall, downstream, height, half-width, half-height, and phase.
const PLUMES = [
  [-4.8, 2.7, 1.6, 4.5, 2.3, 1.1],
  [3.7, 3.1, 1.0, 4.8, 2.5, 2.5],
  [-1.4, 3.6, 2.5, 5.1, 3.2, 3.9],
  [0.8, 5.8, 1.2, 4.8, 2.4, 5.7],
  [-3.1, 1.5, 4.0, 3.2, 3.5, 7.1],
  [2.4, 1.4, 4.5, 3.0, 3.8, 8.4],
  // Phase > 10 identifies the lower spray carried back towards the shallows.
  [-6.1, -1.95, .79, 1.98, .88, 10.1],
  [-3.8, -1.76, .81, 2.04, 1.15, 12.6],
  [-.8, -1.72, .72, 2.41, .92, 14.2],
  [2.6, -1.88, .95, 2.58, 1.22, 15.9],
  [5.8, -1.91, .75, 2.7, 1.21, 17.4],
  [8.2, -.69, .56, 1.89, .98, 18.6],
];

// Fans rise from each impact, curl over and re-enter the plunge pool.
// Airborne drops share the shader, but use one quad each, not the bent fan grid.
function impactFoam(island) {
  const { impact, dir } = island.river.fall;
  const fans = [], drops = [];
  let seed = 6741;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 539; ++i) {
    const x = (random() - 0.5) * 20;
    const edge = 1 - 0.45 * Math.abs(x / 10);
    if (i < 107) {
      // Each curling fan has a cluster of shorter folds where it hits the pool.
      // Wider tongues at the two main jets, shallow curls between them.
      const pressure = Math.exp(-(((x + 4.7) / 2.1) ** 2)) + Math.exp(-(((x - 2.5) / 3.0) ** 2));
      const radius = i < 50 ? 0.55 + random() * 1.20 * edge + 0.44 * pressure : 0.41 + random() * 0.62;
      const ahead = i < 50 ? (random() - 0.42) * 3.3 : random() * 3.1 + 0.61;
      // Spray loses volume as it spreads downstream. A thinner fan edge
      // leaves open patches of blue between adjacent folds.
      const spread = Math.max(0, ahead - 0.6) / 3.2;
      fans.push(x, ahead, radius * (0.61 + 0.29 * pressure - 0.21 * spread), random() + (i < 50 ? 0 : 1));
    } else {
      drops.push(x, (random() - 0.30) * 3.4, 0.017 + random() ** 2.2 * 0.063, random());
    }
  }
  // The impact throws a wide outflow and a lower return against the bank.
  // Adjacent grids use exactly the same transverse coordinate at each seam.
  for (const side of [-1, 1]) {
    const kind = side < 0 ? 2.25 : 2.75;
    for (let x = -9; x < 10; x += 2) fans.push(x, side, 1, kind);
    // The higher, inner breaker and its ragged rim share a transverse
    // coordinate with the lower outgoing fold. Keep the two returns low.
    // Halve the spacing across this tight inner curl without subdividing
    // the much flatter spray and the outgoing sheets.
    for (let x = -7.5; x < 8; x++) fans.push(x, side, .5, side < 0 ? 4.25 : 4.5);
    // Return the breaker around each end of the impact. Adjacent grids
    // follow a common semicircle, including the roll of its crest.
    for (const arc of [-2, 0, 2]) fans.push(arc, side, 1, 3.5);
    for (let i = 0; i < 22; ++i) {
      drops.push(side * (7.4 + 1.88 * random()), 3.37 * random() - 1.98, .023 + .042 * random(), random());
    }
  }
  // Compact bursts split off beside the two strongest folds. Add them
  // after the existing spray so its seeded trajectories remain unchanged.
  for (const side of [-1, 1]) {
    for (const centre of [-5.1, -3.8, -0.45, 1.8, 3.3, 5.4]) {
      const phase = random();
      for (let i = 0; i < 6; ++i) {
        drops.push(centre + .84 * (random() - .5), side, .024 + .039 * random(),
          5 + (phase + .13 * random()) % 1);
      }
    }
  }
  // Narrow, closed rolls ride on the returning sheet. Reuse the fan
  // grid, with its short dimension wrapped around the lip.
  for (let x = -7; x < 8; x += 2) fans.push(x, -1, 1, 7.5);
  // Short-lived groups break away from the return on the shallow side.
  // Their starts follow that crest, in front of the falling water.
  for (let i = 0; i < 19; ++i) {
    const phase = random(), x = (i - 9) * .78;
    for (let j = 0; j < 9; ++j) {
      drops.push(x + .51 * (random() - .5), -1, .014 + .029 * random(), 6 + (phase + .108 * random()) % 1);
    }
  }
  // The rock shelters the outside of the left jet. Only its submerged
  // flank throws spray back across the little pocket below the bank.
  for (const q of [-.61, -.17, .27, .71]) fans.push(q, 0, .22, 8.5);
  for (let i = 0; i < 110; ++i) {
    drops.push(-.72 + 1.55 * random(), 0, .008 + .017 * random() ** 2, 9 + random());
  }
  // Small beads separate from short sections of the breaking lip. Keep
  // the earlier seeded spray intact and reuse its ballistic trajectories.
  for (let i = 0; i < 42; i++) {
    const x = -4.9 + .25 * i + .08 * random(), phase = random();
    for (let j = 0; j < 8; j++) {
      drops.push(x + .32 * (random() - .5), -1, .009 + .018 * random(),
        7 + (phase + .15 * random()) % 1);
    }
  }
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uTime', 'uNoiseTex', 'uWorld', 'uHeightTex'].map(name => [name, island.U[name]]));
  uniforms.uFlow = { value: dir };
  const { uWaveA, uWaveB, uSea } = island.water.material.uniforms;
  Object.assign(uniforms, { uWaveA, uWaveB, uSea });
  const material = new THREE.ShaderMaterial({
    // Resolve thin spindrift with the scene's four samples. Alpha drives
    // sample coverage only. Keep the stored outline mask at zero even
    // where the spray fills every sample of the pixel.
    uniforms, side: THREE.DoubleSide, alphaToCoverage: true,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
    vertexShader: `
attribute vec4 aJet;
uniform float uSea;
const int waveCount = ${uWaveA.value.length};
uniform vec4 uWaveA[waveCount], uWaveB[waveCount];
uniform vec2 uFlow;
uniform float uTime;
varying vec3 vWorld;
varying vec2 vSheet;
varying float vSeed;
varying float vRoll;
varying float vImpact;
varying float vNotch;
varying float vClearance;
${CURTAIN_LANDING}
${TERRAIN_LOOKUP}
${BEACH_GROUND}
float jetDepth(vec2 lane, float level) {
  vec2 at = modelMatrix[3].xz + vec2(-uFlow.y, uFlow.x) * lane.x + uFlow * lane.y;
  vec2 slope;
  return smoothstep(.012, .091, level - beachGround(at, slope));
}
float poolLevel(vec2 lane, float time) {
  vec2 at = modelMatrix[3].xz + vec2(-uFlow.y, uFlow.x) * lane.x + uFlow * lane.y;
  float level = 0.;
  for (int i = 0; i < waveCount; ++i) {
    vec4 a = uWaveA[i], b = uWaveB[i];
    level += a.w * sin(a.z * dot(a.xy, at) - b.x * time + b.z);
  }
  return level * .30 * uSea;
}
// Follow the back of the outer jet at the waterline (River, first
// lobe, columns 4–11). Its fastest ripples dissipate in the outflow.
vec2 jetFoot(float q, float time, float spread) {
  float flight = 4.806 - time;
  float phase = 5.6 * flight, u = .07143 + .5 * q;
  float p = 17.6 * flight + 5.48;
  float bend = .21 * sin(p) + .104 * sin(2.27 * p + .7 * 5.48);
  float neck = .28 * sin(1.43 * p + 1.4) + .16 * cos(2.6 * p);
  bend *= 1. - .84 * spread;
  neck *= 1. - .88 * spread;
  vec2 toe = vec2(-8.86 + q * (.58 - .085 * q), -.455 + q * (.20 - .24 * q));
  toe += .34 * vec2(cos(1.36 * phase + u), sin(phase + 2.4 * u));
  toe += vec2(.506 * q * neck + .10 * (1. - spread) * sin(1.7 * p), bend + .467 * q * (.75 + 1.6 * neck));
  return toe;
}
// The crest and each airborne drop use the same surface. For a drop,
// evaluate the release point once in flight time, before gravity acts.
float returnWave(float x, float v, float time, float impact, out vec2 lane, out float crest, out float notch) {
  vec2 jets = (vec2(x) - vec2(-4.7, 2.5)) / vec2(2.1, 3.0);
  float force = dot(exp(-jets * jets), vec2(1.0));
  float edge = 1.0 - smoothstep(7.65, 10.0, abs(x));
  float eddy = sin(.87 * x + 2.51 * time + .53 * sin(1.93 * x - 3.25 * time));
  float surge = sin(x * 2.18 - 3.9 * time + .72 * eddy);
  float tongue = sin(4.37 * x + 3.4 * time + .94 * surge + 2.6 * v);
  float spume = .5 + .5 * sin(7.37 * x - 6.47 * time + 1.24 * tongue);
  crest = .39 + .074 * eddy + .031 * surge;
  float toe = smoothstep(.51, 1., v);
  float rise, h;
  // The bank return runs sideways. Broad crests stretch across
  // neighbouring grids, then tip into the outflow at different times.
  float sweep = sin(1.24 * x + 2.17 * time + .59 * eddy);
  float rush = sin(2.73 * x + 3.15 * time + .74 * sweep);
  float spilling = smoothstep(-.78, .58, sweep + .26 * rush);
  float wash = impact * (.19 + .11 * sweep) * smoothstep(-2., 1., x);
  notch = impact * smoothstep(.18, .85, .59 * rush + .27 * tongue - .24 * sweep);
  // Let the return peel sideways as it rises. Spread the throw
  // over the whole front so the tip cannot double back into a fin.
  float drift = crest - .39;
  crest = .39 + .26 * drift;
  rise = 1. - smoothstep(0., 1., abs(v - crest) / (v < crest ? crest : 1. - crest));
  float head = rise * (1. - smoothstep(.36, .82, v));
  // Carry momentum past the crest. Releasing it all on the falling
  // shoulder makes adjacent rows turn back through the splash.
  float release = smoothstep(.29, .78, v);
  float carry = rise + .70 * release * (1. - rise);
  float run = v - .46 + .059 * toe;
  float drive = .26 + .11 * spilling + .047 * rush + .75 * drift;
  // Faster pulses overtake the broad return. Keep the trough on all
  // rows of the crest and use it to shed the thin foam between peaks.
  float chop = sin(5.16 * x + 3.74 * time + .63 * rush + .45 * eddy);
  float breakUp = impact * smoothstep(.16, .96, .68 * chop - .35 * surge + .31 * rush);
  notch = max(notch, breakUp);
  float crown = .47 + .16 * force + .21 * spilling + .064 * rush + .038 * tongue;
  // Sharp gaps belong to the foam. A wider trough carries the mass
  // underneath and gives the roll a continuous line to sit on.
  float trough = .5 + .5 * (.68 * chop - .20 * surge + .12 * rush);
  // Pulses run along the backwash. As the crest breaks, carry part of
  // its head out into a low sheet. Adjacent grids share the same x and time.
  float bore = sin(1.83 * x + 1.96 * time + .41 * eddy + .25 * chop);
  float spent = impact * smoothstep(-.67, .94, .71 * bore + .27 * rush + .41 * trough);
  crown += impact * (.053 * spume - .031 - .174 * trough * trough);
  crown -= spent * (.117 + .106 * spilling + .18 * wash);
  // A narrow tongue steepens under the jet, then runs out sideways.
  // Share one phase across the rows so a whole section breaks together.
  float shear = sin(3.88 * x + 2.82 * time + .49 * rush - .66 * sweep);
  float shred = sin(8.93 * x + 5.17 * time + .67 * shear);
  float peel = impact * smoothstep(-.43,.78,.74 * shear + .31 * shred - .26 * bore);
  crown -= peel * (.061 + .22 * crown + .091 * wash);
  notch += (1. - notch) * peel * .71;
  lane.x = x + carry * (.416 + .07 * sweep + .022 * rush) + .046 * head;
  lane.y = -.88 - .14 * eddy - (1.24 + .12 * sweep) * run;
  lane.y -= carry * (drive + .47 * wash) + .15 * wash * toe;
  lane.y -= spent * (.098 * carry + .14 * release);
  lane.y -= carry * impact * (.094 + .061 * spilling - .016 * notch + .015 * tongue);
  lane.y -= peel * (.16 * v + .085 * release);
  float shoulder = rise * (1. + (.24 + .28 * peel) * (1. - rise));
  h = -.21 + edge * (shoulder * (crown + wash - .066 * notch)
                   + .129 * sin(3.14159 * v) + .038 * head * (1. - spilling));
  // At low water the outside end of the return runs across exposed
  // shingle. Let the wave and the droplets born on it follow the swell.
  if (x < -5.1) {
    float level = poolLevel(lane, time);
    // Ease the full cross section into the water over the last 2.5 m.
    // Sampling the steep bed for every row would fold the lip vertically.
    h = mix(h, level - .10, smoothstep(5.1, 7.6, -x));
  }
  return h;
}
void main(){
  vec2 lane = aJet.xy;
  float r = aJet.z, seed = fract(aJet.w);
  float phase = 6.283 * seed;
  float h;
  vec2 across = vec2(-uFlow.y, uFlow.x);
  vec2 billboard = vec2(0.);
  float u = position.x, v = uv.y;
  // Both ends of a joint use the same distance from the fall.
  float impactRange = distance(cameraPosition, modelMatrix[3].xyz);
  vRoll = 1.0 - smoothstep(6.5, 14.0, impactRange);
  // One gain per impact, including both ends of every neighbouring fan.
  vImpact = 1. - smoothstep(43., 75., impactRange);
  vSeed = aJet.w;
  vNotch = 0.;
  vClearance = 0.;
  vSheet = vec2(u, v);
  if (aJet.w > 8. && r > .2) {
    float q = lane.x + r * u;
    lane = jetFoot(q, uTime - .058 * v, v);
    float eddy = sin(7.6 * q + 5.8 * uTime);
    float rush = sin(13. * q - 7.2 * uTime + .8 * eddy);
    float skirt = smoothstep(-.83, -.36, q) * (1. - smoothstep(.56, .93, q));
    float front = .38 + .08 * eddy;
    float t = (v - front) / (v < front ? front : 1. - front);
    float lobe = 1. - t * t;
    float kick = .5 + .5 * sin(21. * q + 5.8 * v - 7.24 * uTime + .86 * eddy);
    float crest = .188 + .029 * eddy + .026 * rush + .043 * kick;
    // A thin, ragged apron peels from the sheet in front of the rebound.
    lane += vec2(.72, -.69) * (v * (.58 + .115 * rush) - .082 + .04 * lobe) * (.69 + .31 * skirt);
    float level = poolLevel(lane, uTime);
    h = level - .058 + jetDepth(lane, level) * skirt * lobe * crest;
    vSheet = vec2(q, v);
    vNotch = front;
  } else if (aJet.w > 7. && r > .2) {
    // Sample the return at its crest. Keep the centre below the lip so
    // the foam stays attached as it tumbles into the trough.
    float x = aJet.x + u;
    float crest;
    h = returnWave(x, .39, uTime, vImpact, lane, crest, vNotch);
    float spin = 4.6 * uTime + .55 * x;
    float lobe = sin(5.35 * x + 2.93 * uTime + .68 * sin(2.08 * x + spin));
    // Follow the smaller crests as the long roll sheds its outer edge.
    float boil = .5 + .31 * lobe + .19 * sin(11.18 * x + spin);
    float air = smoothstep(.11, .81, h) * (1. - .61 * vNotch) * boil * (.44 + .56 * boil);
    float taper = 1. - smoothstep(7.31,8.,abs(x));
    float size = (.142 + .036 * boil + .008 * sin(12.8 * x + spin)) * taper * air * vImpact;
    float a = 6.2831853 * v + spin;
    vec2 ring = vec2(cos(a), sin(a));
    float bulge = 1. + .072 * sin(3. * a + 7. * x) + .034 * sin(5. * a - 4.65 * x);
    lane.y += size * (ring.x * bulge * 1.24 - .29);
    h += size * (ring.y * bulge * .91 - .32);
    vSheet = vec2(x,ring.y);
  } else if (r > 0.2) {
    float pulse = sin(phase + uTime * (3.4 + seed));
    float fan = (1.0 - u*u) * (0.79 + 0.23 * sin(u * 6.3 + phase - 3.5 * uTime));
    float yaw = 1.19 * sin(phase * 3.0);
    vec2 flight = vec2(sin(yaw), cos(yaw));
    if (aJet.w > 2.0) {
      float x = aJet.x + u * r;
      float side = aJet.y;
      vec2 jets = (vec2(x) - vec2(-4.7, 2.5)) / vec2(2.1, 3.0);
      float force = dot(exp(-jets * jets), vec2(1.0));
      float edge = 1.0 - smoothstep(7.65, 10.0, abs(x));
      float eddy = sin(.87 * x + 2.51 * uTime + .53 * sin(1.93 * x - 3.25 * uTime));
      float surge = sin(x * 2.18 - 3.9 * uTime + .72 * eddy);
      float tongue = sin(4.37 * x + 3.4 * uTime + .94 * surge + 2.6 * v);
      float spume = .5 + .5 * sin(7.37 * x - 6.47 * uTime + 1.24 * tongue);
      float crest = .39 + .074 * eddy + .031 * surge;
      float rise = 1.0 - smoothstep(0., 1., abs(v - crest) / (v < crest ? crest : 1. - crest));
      float peak = .62 + .93 * force + .24 * eddy + .27 * surge + .16 * tongue;
      // The lip curls forward over the face. A lower skirt runs out near
      // the pool, keeping the impact ribbon attached as its peaks split.
      float toe = smoothstep(.51, 1., v);
      float throwZ = 1.36 + .47 * force + .16 * surge;
      float front = 1.66 - .016 * x*x - .064 * x + .44 * force + .32 * eddy;
      lane.x = x + (.18 * eddy + .075 * tongue) * rise;
      float travel = v - .53 + .31 * rise + .39 * toe;
      lane.y = front + throwZ * travel + .16 * tongue;
      h = -.26 + edge * (rise * (peak + .32 * spume * rise) + .33 * sin(3.14159 * v));
      if (aJet.w > 4.) {
        // The centre of the boil rides up the actual impact line. Broader
        // shoulders roll across several grids, with short-lived notches
        // between them. Curl forward over the lower, outgoing sheet.
        float pulseX = x - .47 * sin(.92 * uTime + .52 * x + side);
        float swell = sin(1.26 * pulseX - 2.42 * uTime + .41 * side + .31 * eddy);
        float roll = .51 + .49 * sin(.79 * pulseX + 1.81 * uTime - .6 * side);
        float gap = smoothstep(.18, 1.06, -swell - .36 * roll + .08 * surge);
        float width = 1. - smoothstep(6.52, 8., abs(x));
        float shoulder = 1. - .48 * gap;
        float pressure = .26 + .53 * force + .46 * roll + .22 * swell;
        float height = side > 0. ? .96 + .95 * pressure : .48 + .41 * pressure;
        float split = smoothstep(-.12, 1.23, .63 * sin(x * 2.87 - 1.95 * uTime + .55 * swell) + .37 * tongue);
        // Use the same moving trough for the silhouette and the foam mask.
        vNotch = vImpact * smoothstep(.10, 1., .68 * split + .57 * gap + .19 * (1. - roll));
        // Keep neighbouring rows in phase across the roll. The crest still
        // travels in world space, carried by the pressure of the jet.
        float drift = crest - .39;
        crest = .39 + (.32 - .13 * vImpact * (1. - step(0., side))) * drift;
        rise = 1. - smoothstep(0., 1., abs(v - crest) / (v < crest ? crest : 1. - crest));
        float ripple = sin(7.28 * x - 2.85 * uTime + 1.24 * eddy);
        float lift = height * shoulder + .087 * surge + .047 * tongue - .135 * split;
        lift -= vImpact * (.041 + .126 * vNotch);
        lift += .029 * ripple * rise;
        // A rounded shoulder drops into a thinner, faster skirt. Let the
        // highest crests move forward rather than stretching into spikes.
        float crestRun = v * (1.83 + .34 * force + .23 * eddy) - .18;
        float tip = rise * (1. - smoothstep(.39, .91, v));
        float curl = .24 + .16 * roll + .083 * swell + .76 * drift;
        curl += vImpact * (.053 + .055 * roll - .068 * vNotch);
        lift += vImpact * (.024 * tongue - .052 * vNotch) * tip;
        // The backwash surges sideways in short packets. Let a trough
        // collapse across the full section before the next shoulder rises.
        float washBack = vImpact * (1. - step(0., side));
        float runBack = .5 + .5 * sin(2.43 * x + 3.80 * uTime - 1.87 + .51 * eddy + .34 * swell);
        float trough = runBack * (.29 + .5 * runBack - .11 * split);
        float spread = washBack * (.36 + .092 * eddy + .084 * roll);
        // Spread the downstream throw across the whole face. The narrow tip
        // alone doubles back at the trough when both curls coincide.
        float forward = side > 0. ? .62 * rise + .92 * v : tip;
        float throwD = crestRun + (curl - .092 * washBack) * forward + .042 * tongue * rise;
        throwD += spread * (v - .14);
        lift *= 1. - washBack * (.045 + .108 * gap);
        // Carry water out of the trough along the pool instead of
        // stretching a tall perforated sheet straight down from the rim.
        float skirt = smoothstep(.31, .82, v);
        float spillOut = washBack * (.31 + .08 * trough + .14 * roll);
        throwD += spillOut * skirt;
        lift += washBack * (.033 * (1. - trough) - (.115 + .32 * lift) * trough);
        lane.x = x + rise * (.112 * swell + .062 * eddy + .014 * tongue);
        lane.x += washBack * (.135 + .035 * swell) * skirt;
        // Small pulses overtake the crest. Their ridges travel with
        // the bubbles that emerge from the cross-current below.
        float rip = sin(13.4 * x + 3.74 * uTime + .29 * ripple - 1.82 * (v - .39));
        lift += washBack * (.012 * rip + .014 * spume) * tip;
        // The inner sheet shears sideways as each pressure pulse runs
        // out. Spend the lift on a longer skirt, not a second upright arch.
        if (washBack > 0.) {
          float crossFlow = sin(4.16 * x + 3.34 * uTime + .57 * eddy + .46 * swell);
          float draw = smoothstep(-.20, .94, .65 * crossFlow + .53 * runBack
                                + .17 * ripple - .14 * surge);
          float peel = washBack * draw * (1. - smoothstep(5.1, 6.55, abs(x)));
          lift -= peel * (.078 + .215 * lift + .031 * tip);
          lift += washBack * (.027 * ripple - .024 * crossFlow) * (1. - draw) * tip;
          throwD += peel * (.065 * v + .069 * skirt);
          vNotch += (1. - vNotch) * peel * .84;
          // The faster ripple cuts obliquely across the upper shoulder.
          // Let the same gap trail through the foam, clear of the wet skirt.
          float cleft = smoothstep(-.11, .88, .82 * rip + .20 * ripple - .15 * swell);
          float lip = washBack * tip * smoothstep(.24, .64, lift);
          // Turn a spent peak sideways. Keep a low shoulder underneath
          // as its crest breaks into streams of different lengths.
          float surgeOut = .48 + .32 * ripple - .17 * crossFlow;
          float turn = washBack * rise * (1. - smoothstep(.47,.77,v));
          throwD += turn * (.012 + .034 * surgeOut + .016 * cleft);
          lane.x += turn * (.058 + .039 * swell);
          lift += lip * (.046 - (.11 + .29 * lift) * cleft);
          lift -= turn * .072 * smoothstep(.58, 1.03, lift);
          vNotch += (1. - vNotch) * lip * cleft * .72;
        }
        float contact = curtainLanding(lane.x);
        lane.y = contact + side * throwD;
        // Carry the high shoulder past the start of each turn. The lower
        // tongue on the bank side slips back under it, leaving a blue slot.
        float join = smoothstep(4.8, 6.85, abs(x)) * vImpact;
        width = mix(width, 1. - smoothstep(6.74, 8., abs(x)), join);
        // Follow the turn toward the pool. Spill the tall end of the
        // main breaker outward into a foreshortened, overhanging lip.
        float spill = join * max(0., side);
        float surplus = lift - 1.14;
        float excess = .5 * (surplus + sqrt(surplus * surplus + .016));
        lift += join * (.11 + .18 * roll - .19 * gap) - spill * (.13 + .65 * excess);
        float sheet = smoothstep(.02, .47, v) * (1. - smoothstep(.63, 1., v));
        lane.y += spill * (.12 * rise + (.35 + .17 * roll) * mix(sheet, forward, .66));
        lane.x += spill * sign(x) * (.16 + .060 * swell) * sheet;
        h = -.18 + width * (rise * lift + .22 * sin(3.14159 * v));
        // Tuck the last rows below the exposed shingle at low water.
        float shoal = washBack * smoothstep(5.3, 6.6, abs(x)) * smoothstep(.44, 1., v);
        lane.y += .56 * shoal;
        h -= .32 * shoal;
      } else if (aJet.w > 3.) {
        float a = x * 0.5235988;
        float bank = 1. - smoothstep(2.13, 3., abs(x));
        float billow = .29 * sin(4.78 * x + .91 * eddy + 1.16 * side) + .18 * surge + .20 * tongue;
        float fold = rise * (1.04 + .15 * eddy + .52 * billow + .14 * spume);
        float radius = 1.39 - .91 * cos(3.14159 * v) + .35 * rise + .19 * billow + .13 * eddy;
        lane = vec2(side * (7.57 + cos(a) * radius), -.12 + sin(a) * (radius + .32));
        h = -.24 + bank * (fold + .19 * sin(3.14159 * v));
        // River's outer strands land at (+8.4,-.9), (+7.6,0), (+6.7,1.8)
        // and (-10,-.9), (-8.9,.16), (-8,.47) in the local impact frame.
        // Wrap around those shoulders before turning into the outgoing wave.
        float right = step(0., side);
        float turn = sin(a);
        float push = sin(1.37 * x - 2.83 * uTime + .51 * side + .43 * eddy);
        float heave = sin(.84 * x + 2.04 * uTime - .82 * side + .35 * push);
        // Two unequal scallops pass along the breaker. Separate the
        // forward throw from the height, so troughs push out low tongues.
        float run = sin(.91 * x - 2.09 * uTime + side + .39 * heave);
        float bill = smoothstep(-.75, .45, run + .26 * surge);
        float valley = 1. - smoothstep(.04, .54, abs(x - .86 * push + .44));
        float slit = sin(2.96 * x - 3.76 * uTime + .74 * heave + 3.8 * v);
        vNotch = vImpact * smoothstep(.34, .81, .79 * slit + .21 * surge);
        // Keep the turning sheet in radial order. Carry the crest forward
        // over several rows, then let the skirt spread out below it.
        float arcCrest = mix(crest, .39, .69 * vImpact);
        rise = 1. - smoothstep(0., 1., abs(v - arcCrest) / (v < arcCrest ? arcCrest : 1. - arcCrest));
        float over = rise * (1. - smoothstep(.38, .91, v));
        float roll = .24 + .13 * bill + .038 * valley - .052 * vNotch;
        float reach = (v - .4) * 1.78 + .065 * (rise - 1.) + .43 * toe + roll * over;
        // A shallow fan clears the gravel bar. Compress the whole runout
        // together so its upper and lower edges cannot cross on the bend.
        float bar = (1. - right) * smoothstep(-.22, .62, -turn);
        reach -= .52 * bar * .5 * (reach + sqrt(reach * reach + .025));
        float span = 1.53 + .096 * heave + .08 * push - .11 * bar;
        float radiusZ = mix(1.53, 2.16, right) + reach;
        float along = turn * radiusZ;
        float arm = mix(8.54, 7.18, right) - mix(.43, .20, right) * along;
        vec2 rim = vec2(side * (arm + cos(a) * (span + reach)),
                        mix(-.09, .19, right) + along);
        rim.y += (.076 * push + .12 * right * run) * (.68 + .32 * rise)
               + right * (.096 + .04 * heave) * smoothstep(.04, .55, v);
        // The outer shoulder runs wide and low. A long taper at both
        // tips returns the foam to the pool before the semicircle ends.
        float swell = smoothstep(-.91, .84, turn + .44 * heave);
        float height = .78 + .21 * swell + .112 * push + .081 * run - .14 * valley - .16 * vNotch;
        // Water spilling around the edge has less head than the inner
        // breaker. Carry staggered pulses along the bend into the shallows.
        float slump = sin(5.14 * x + 3.24 * uTime + .72 * push + .31 * tongue);
        float spilling = smoothstep(-.53, .82, .73 * slump + .41 * run - .29 * surge);
        float fanOut = (1. - smoothstep(1.12, 3., abs(x)))
                     * (.61 + .19 * spilling - .093 * vNotch + .09 * turn);
        float foldBack = rise + .29 * rise * (1. - rise);
        float shoulder = -.24 + fanOut * (.21 * sin(3.14159 * v)
                        + foldBack * (height + .041 * surge + .032 * tongue)
                        + over * (.054 * spume + .051 * heave));
        shoulder -= fanOut * .086 * smoothstep(.06, .34, v - arcCrest) * rise;
        lane = mix(lane, rim, vImpact);
        h = mix(h, shoulder, vImpact);
        crest = arcCrest;
      } else if (side > 0.) {
        // Throw the crest out over the pool. At the two high folds the
        // downstream wave used to pierce the curtain and read as a separate
        // vertical spike from the shallow bank. Use the same lateral scale
        // and landing profile as the joined channels in River.
        h += edge * rise * (.26 + .17 * force + .09 * eddy);
        float highFoam = max(0., h - .74);
        h -= highFoam * (.38 + .08 * rise);
        float landing = curtainLanding(lane.x);
        float rolling = smoothstep(.02, .71, h) * (1. - smoothstep(7.28, 8.8, abs(x)));
        float gap = landing + .32 + .73 * smoothstep(.28, 1.58, h) - lane.y;
        lane.y += rolling * .5 * (gap + sqrt(gap*gap + .056));
      } else {
        h = returnWave(x, v, uTime, vImpact, lane, crest, vNotch);
      }
      if ((aJet.w > 2. && aJet.w < 2.5) || (aJet.w > 4. && aJet.w < 4.375)) {
        // Only the outer skirt can run clear of a receding pool.
        // Ease its last rows below the same swell used for foam contact.
        float level = poolLevel(lane, uTime);
        if (aJet.w < 2.5) {
          h -= smoothstep(.72, 1., v) * max(0., -.16 - level);
        }
        vClearance = h - level;
      }
      vSheet = vec2(x / 10., v + .43 - crest);
    } else if (aJet.w > 1.0) {
      float angle = (v - 0.50) * 3.14;
      float fold = sin(4.7 * u + phase + sin(uTime * 4.6 + phase) + v * 3.1);
      lane += flight * (sin(angle) * 0.62 + 0.13 * pulse + 0.07 * fold) * r;
      lane += vec2(flight.y, -flight.x) * u * r;
      h = -0.13 + r * cos(angle) * (0.65 + 0.14 * pulse + 0.12 * fold) * (1.0 - u * u);
    } else {
      float twist = sin(8.3 * u + phase + 3.6 * v - 4.5 * uTime);
      float spit = sin(3.14159 * v) * (1.0 - u*u);
      lane += (v * (1.58 + .39 * pulse) - .48 + spit * .21 * twist) * r * flight;
      lane += vec2(flight.y, -flight.x) * (u * (.54 + .31 * v) + spit * .18 * pulse) * r;
      h = -.32 + spit * r * (.51 + .27 * pulse + .43 * fan + .19 * twist);
    }
    // Keep the higher thrown tongues behind the wave while flattening
    // the little detached fans on the downstream side.
    if (aJet.w < 2.0) {
      float forward = smoothstep(.28, 2.25, abs(lane.y));
      h = mix(h, (h + .16) * (.88 - .68 * forward) - .16, .82 + .18 * vRoll);
      // Short sheets behind the return should feed the crest, rather
      // than standing up as a second row of independent arches.
      float wash = 1. - smoothstep(.05, 1.21, aJet.y);
      lane.x += wash * r * (.41 * u + .36 * sin(3.14159 * v));
      h /= 1. + wash * 1.69 * max(h, 0.);
    }
  } else {
    vec2 motion;
    float vy;
    if (aJet.w > 9.) {
      float flight = .32 + .25 * fract(seed * 37.);
      float age = fract(uTime / flight + seed);
      float t = age * flight;
      lane = jetFoot(aJet.x, uTime - t, 0.) + vec2(.092,-.095);
      float start = poolLevel(lane, uTime - t);
      r *= jetDepth(lane, start);
      motion = vec2(.70 + .82 * sin(phase), -.35 + .34 * cos(2. * phase));
      lane += motion * t;
      h = start + 4.9 * t * (flight - t);
      vy = 4.9 * (flight - 2. * t);
      r *= smoothstep(.16, .42, age) * (1. - smoothstep(.58, .96, age));
    } else if (aJet.w > 5.) {
      bool bank = aJet.w >= 6.;
      float flight = (bank ? .48 : .71) + .14 * sin(4.7 * aJet.x);
      float burst = fract(.88 * uTime + seed);
      // Small beads keep falling past mean water on the same arc.
      // Even the longest tail ends before the next burst.
      bool bead = aJet.w >= 7.;
      float age = min(bead ? 1.44 : 1., burst / (.88 * flight));
      float t = age * flight;
      float side = aJet.y;
      motion = vec2(1.08 * sin(phase + aJet.x * 6.1) - .17 * side, side * (1.39 + .37 * cos(phase)));
      float start;
      if (bank) {
        float crest, notch;
        start = returnWave(aJet.x, .39, uTime - t, vImpact, lane, crest, notch);
        motion.x += .54;
        r *= .75 + .54 * notch;
        if (bead) {
          // Release spray where a coherent tongue begins to break.
          r *= vImpact * smoothstep(.23, .56, start) * (.68 + .55 * notch);
          motion.x += .84 * sin(aJet.x * 9.1 - phase);
          motion.y -= .24;
        }
      } else {
        lane.y = curtainLanding(aJet.x) + side * .43;
        start = side > 0. ? 1.17 : .62;
      }
      lane += motion * t;
      h = start * (1. - age) + 4.9 * t * (flight - t);
      vy = 4.9 * (flight - 2. * t) - start / flight;
      float fade = bead ? smoothstep(-.37, -.02, h) * (1. - smoothstep(1.26, 1.44, age))
                        : 1. - smoothstep(.64, 1., age);
      r *= smoothstep(0., .16, age) * fade;
    } else {
      float speed = 4.7 + seed * 6.0;
      float age = fract(uTime * (4.9 / speed) + seed * 19.0);
      float t = age * speed / 4.9;
      h = 0.32 + t * (speed - 4.9 * t);
      motion = vec2(sin(phase * 3.0) * 2.6, 1.35 + cos(phase) * 2.25);
      lane += motion * t;
      vy = speed - 9.8 * t;
      r *= smoothstep(0., .053, age) * (1.0 - smoothstep(0.81, 1.0, age));
    }
    // Project the tangent of the ballistic arc. A drop rounds near the apex
    // and draws a short streak along its path as it falls back to the pool.
    vec2 drift = across * motion.x + uFlow * motion.y;
    vec2 velocity = (mat3(viewMatrix) * vec3(drift.x, vy, drift.y)).xy;
    float speed2 = dot(velocity, velocity);
    vec2 tail = velocity * inversesqrt(max(speed2, .0001));
    vec2 side = vec2(tail.y, -tail.x);
    vec2 local = position.x * side + position.y * tail;
    vec2 stroke = mix(position.xy, local, smoothstep(0., .04, speed2));
    billboard = stroke * (.75 * r) + position.y * velocity * min(.0058, .18 * r);
    vSeed = -1. - seed;
  }
  vec2 offset = across * lane.x + uFlow * lane.y;
  vWorld = (modelMatrix * vec4(offset.x, h, offset.y, 1.0)).xyz;
  vec4 view = viewMatrix * vec4(vWorld, 1.0);
  view.xy += billboard;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `
varying vec3 vWorld;
varying vec2 vSheet;
varying float vSeed;
varying float vRoll;
varying float vImpact;
varying float vNotch;
varying float vClearance;
uniform float uTime;
uniform vec2 uFlow;
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  float cover, white, foamCap = 0.;
  bool returning = vSeed > 2. && vSeed < 2.5;
  bool inward = vSeed > 4. && vSeed < 4.375;
  if (vSeed > 8.) {
    vec2 uv = vec2(99. * vSheet.x + 11. * uTime, 85. * vSheet.y - 77. * uTime);
    vec3 cell = ntex(uv).gbr;
    vec2 spray = ntex(uv * 3.9 + 14. * cell.rg).ga;
    float face = dot(cell, vec3(.54,.26,.20)) + .34 * (spray.g - .5);
    float rim = 1. - smoothstep(.07,.35,abs(vSheet.y - vNotch + .29 * (cell.g - .5)));
    float thread = 1. - smoothstep(.03,.19,abs(spray.x - cell.g));
    float edge = smoothstep(.44,.94,abs(vSheet.x)) + smoothstep(.55,.91,vSheet.y);
    float foam = face + .053 * rim + .106 * thread - .10 * edge;
    cover = smoothstep(.406,.59,foam);
    white = .16 + .58 * smoothstep(.37,.71,foam) + .20 * rim;
  } else if (vSeed > 7.) {
    // Tinted depths on the underside and flecks of air crossing the top.
    vec2 jet = vec2(127. * vSheet.x + 63. * uTime, dot(vWorld.xz,uFlow) * 96. + vWorld.y * 93.);
    vec2 swirl = ntex(jet).rg;
    float froth = ntex(jet * 3.45 + 22. * swirl).b;
    float cloud = .51 * swirl.r + .28 * swirl.g + .21 * froth;
    float top = smoothstep(-.59, .74, vSheet.y + .67 * (swirl.r - .5));
    cover = smoothstep(.36,.57,cloud + .069 * top - .21 * vNotch + .33 * (froth - .5));
    white = mix(.128, .47, top) + .5 * smoothstep(.4, .68, cloud + .51 * (froth - .5));
    // On the tumbling lip, keep the edges of the cells bright as
    // the denser blue-green core turns through them.
    float web = 1. - smoothstep(.044, .24, abs(swirl.r - swirl.g));
    white = mix(white, .19 + .37 * web + .32 * froth, .61 * vRoll * top);
  } else if (returning || inward) {
    // The inward surge entrains air at impact. Carry the bubbles over
    // the rim with the flow, stretching them down the faster face.
    float t = vSheet.y - .43;
    float x = vSheet.x * 10.;
    // Advection slows along the bank as the jet turns back into the pool.
    float drift = uTime * (returning ? .73 : .86);
    vec2 roll = returning
      ? vec2(87. * x + 51. * drift + 19. * t, 199. * t - 111. * drift)
      : vec2(119. * x + 42. * drift, 232. * t - 100. * drift);
    // The face stretches as it falls. Increase texture density below the
    // crest to keep the last patches of air compact as they hit the pool.
    float drop = returning ? max(t - .095, 0.) : 0.;
    roll += vec2(28., 244.) * drop * drop;
    // Stretch bubbles downstream only in the spent part of the curl.
    if (inward) {
      float trail = max(0., t) * vNotch;
      // Pull the bubbles obliquely down the face into longer threads.
      roll += vec2(-51., -64.) * trail - vec2(25. * t, 0.);
    }
    vec3 foam = ntex(roll).rgb;
    // Keep the small cells on the larger drifting film. Strong nested
    // displacement otherwise skips whole bubbles as a crest turns.
    float bend = inward ? .51 : 1.;
    vec2 curl = ntex(roll * vec2(2.16,1.74) + (31. * bend) * foam.gb).ga;
    vec2 spray = ntex(roll * vec2(5.1,3.4) + (26. * bend) * curl).rb;
    float lip = t + .23 * (foam.g - .5) + .14 * (curl.r - .5);
    float top = 1. - smoothstep(.035,.229,abs(lip));
    float gap = vNotch * smoothstep(-.22,.07,lip);
    float air = dot(foam,vec3(.39,.17,.12)) + .21 * curl.g + .11 * spray.r;
    float fizz = .5 * curl.r + .32 * spray.g + .18 * foam.b;
    float lace = 1. - smoothstep(.012,.106,abs(curl.g - foam.b));
    // Stretch air pockets down the falling film and pick out their rims.
    float sweep = lip + .20 * (curl.g - .5) + .083 * (spray.r - .5);
    float edge = 1. - smoothstep(.009, .087, abs(sweep));
    float face = air + .33 * (fizz - .5) + .046 * lace;
    float bubbles = smoothstep(.35, .68, spray.r + .16 * (curl.r - .5));
    float seal = smoothstep(.37, .61, face + .052 * top - .077 * gap);
    float rib = lace * (.32 + .68 * bubbles);
    float window = smoothstep(.13, .44, abs(lip));
    float holes = face + .045 * top - .083 * gap - .036 * window;
    float film = smoothstep(.29, .65, holes + .074 * (spray.g - .5));
    float rim = max(edge * (.43 + .57 * seal), rib * (.29 + .46 * seal));
    float crest = top * smoothstep(.29,.54, face + .046 * bubbles) * (1. - gap);
    // At contact it is the air content that falls off first. Retain a
    // translucent foot until the returning sheet meets the moving pool.
    float toeDepth = vClearance + .12 * (fizz - .5);
    float plunge = returning ? smoothstep(.09,.20,t) * (1. - smoothstep(.025,.205,toeDepth)) : 0.;
    float wet = smoothstep(-.046, .184, vClearance + .176 * (fizz - .5));
    wet *= 1. - smoothstep(.29,.58, lip) * (.63 - .43 * bubbles);
    wet = mix(wet, smoothstep(-.028, .113, vClearance + .18 * (foam.g - .5) + .09 * (spray.r - .5)), plunge);
    // The aerated tongue thickens as it falls back towards the water.
    // Small bubbles close the shoulder below the lip, before the toe
    // washes out into the darker, open patches at the base.
    float toe = smoothstep(.04,.19, t) * (1. - smoothstep(.31,.51,t));
    float body = toe * (.49 + .22 * seal + .25 * bubbles) * (1. - .35 * gap);
    float liquid = max(body, plunge * (.31 + .18 * seal + .21 * bubbles) * (1. - .46 * gap));
    cover = wet * max(max(film, liquid), max(rim, .83 * crest));
    white = mix(.093 + .48 * seal + .23 * bubbles, .78 + .17 * bubbles, rim);
    white = mix(white, .63 + .29 * bubbles, .57 * crest);
    white = mix(white, .36 + .36 * bubbles + .19 * lace, body);
    white *= 1. - .16 * toe * (1. - rib);
    // Resolve the last pockets of air at contact without outlining the pool.
    white = mix(white, .095 + .16 * seal + .25 * bubbles + .21 * rib, plunge);
    // A porous white rim rolls above a darker, draining face. Vary the
    // openings with the flow of the sheet, never with screen position.
    float throat = smoothstep(-.075, .105, sweep) * (1. - smoothstep(.23, .46, sweep));
    float pocket = smoothstep(.30, .68, .63 * foam.b + .37 * curl.r + .20 * gap);
    float drain = vImpact * (returning ? 1. : .58) * (.76 + .24 * fizz);
    float froth = max(rib, max(.83 * edge, .6 * bubbles * crest));
    float thin = drain * (1. - froth) * (1. - plunge);
    // Thin the air before the water. Keep a transparent foot on the pool
    // even where the crest has spent all its momentum.
    cover *= 1. - thin * wet * (.32 * pocket + .14 * gap);
    white *= 1. - thin * (.31 * throat + .43 * pocket);
    white = mix(white, .39 + .51 * seal, drain * .21 * top);
    if (returning) {
      // Let the open side of each fold show the turquoise water underneath.
      // Foam continues past the shoulder as short, torn trails.
      float ridge = smoothstep(-.23, -.035, sweep) * (1. - smoothstep(.03, .255, sweep));
      float cut = vNotch * smoothstep(.21,.75,foam.g + .19 * (curl.g - .5));
      float veins = max(lace * bubbles, edge * seal);
      float frothLine = ridge * smoothstep(.26,.76,face + .21 * (fizz - .5));
      cover *= 1. - vRoll * (.56 * cut + .22 * ridge) * (1. - veins);
      white = mix(white, .27 + .56 * veins + .16 * bubbles, cut * vRoll);
      // Streaks of air pull across the ridge and spill down one side.
      // Reuse the moving film for both the rim and its draining wake.
      float seam = t + .34 * (foam.g - .5) - .16 * (foam.b - .5);
      float thread = 1. - smoothstep(.009, .084, abs(seam));
      float strand = max(thread * (.41 + .59 * seal), lace * (.36 + .64 * bubbles));
      float front = vRoll * smoothstep(.055, .34, vClearance) * (1. - plunge);
      float wake = toe * smoothstep(.27, .71, .68 * foam.r + .32 * curl.g);
      float braid = max(strand, wake * rib);
      white = mix(white, .105 + .19 * seal + .62 * braid, front * (.78 * ridge + .21 * wake));
      cover = mix(cover, wet * (.38 + .27 * seal + .34 * strand), front * .63 * ridge);
      foamCap = vRoll * (1. - cut) * mix(frothLine, max(thread * seal, wake * rib), .67 * front);
    }
    // Wind tears the very top of a breaking roll into islands of foam.
    // Use the same moving cells as the film so gaps stay attached.
    // Advect each break with the film; fine spray only frays its edge.
    float raft = .48 * foam.b + .35 * curl.r + .17 * spray.g;
    float burst = vRoll * vImpact * top * smoothstep(.29, .72, raft + .17 * vNotch);
    cover *= 1. - .66 * burst * (1. - rib);
    white = mix(white, .63 + .25 * bubbles, burst * seal * (1. - .58 * gap));
    if (inward) {
      // A wet shoulder connects broken tongues. Hold the air on the
      // edges of the moving cells, leaving their centres translucent.
      float shoulder = vRoll * top * smoothstep(.07, .35, vClearance);
      float thread = lace * (.38 + .62 * seal);
      cover = mix(cover, wet * (.32 + .41 * film + .22 * thread), .48 * shoulder * (1. - gap));
      float runnel = smoothstep(.31, .73, .74 * foam.g + .26 * curl.r);
      white = mix(white, .17 + .22 * seal + .43 * thread + .074 * runnel, .61 * shoulder);
      // The rims of adjoining bubbles persist in streaks while the
      // water between them clears. Keep the pool contact continuous.
      float tail = vNotch * smoothstep(-.11,.13,t) * (1. - smoothstep(.32,.54,t));
      float net = max(lace * smoothstep(.23,.68,foam.r + .22 * (spray.g - .5)), .51 * runnel * seal);
      cover = mix(cover, wet * (.68 * max(film,body) + .32 * net), .66 * tail);
      white = mix(white, .17 + .22 * bubbles + .47 * net, .68 * tail);
    }
  } else if (vSeed < 0.0) {
    // The leading bulb follows the projected velocity. A smaller bead
    // trails the neck as it tears apart. Vary the break along each arc.
    vec2 drop = vec2(vSheet.x, vSheet.y * 2. - 1.);
    float seed = -1. - vSeed;
    float skew = fract(31. * seed) - .5;
    float part = smoothstep(.24,.82, fract(13. * seed));
    float size = .48 + .14 * fract(23. * seed);
    vec2 lead = drop - vec2(-.15 * skew, .16 * part);
    lead.x *= 1. + .17 * part;
    float radius = length(lead);
    float trailing = length(drop - vec2(.61 * skew, -.34 - .39 * part));
    float rim = min(radius - size, trailing - .155 - .08 * part);
    float feather = clamp(.47 * fwidth(rim), .09, .33);
    cover = 1. - smoothstep(-feather, feather, rim);
    // A clear, darker centre and a glancing reflection on the rounded rim.
    float point = 1. - smoothstep(.035,.225,length(lead - vec2(-.16,.18)));
    white = .26 + .41 * smoothstep(.17, size, radius) + .58 * point;
    white = mix(white, .82, smoothstep(4.,13.,distance(cameraPosition,vWorld)));
  } else {
    vec2 uv = vSheet * vec2(114.0, 132.0) + vec2(vSeed * 118.0, -uTime * 61.0);
    if (vSeed > 2.0) uv = vec2(753.0 * vSheet.x - 14.0 * uTime, 175.0 * vSheet.y - 87.0 * uTime);
    vec2 billow = ntex(uv).rg;
    float cell = billow.x * 0.69 + ntex(uv * 2.24).a * 0.31;
    float lip = vSheet.y + (billow.y - 0.5) * 0.29;
    float rim = 1.0 - smoothstep(0.071, 0.22, abs(lip - 0.46));
    float web = 1.0 - smoothstep(0.0, 0.054, abs(billow.x - billow.y));
    float fringe = smoothstep(0.32, 0.82, abs(vSheet.x)) + smoothstep(0.51, 0.92, vSheet.y);
    if (vSeed > 2.0) {
      float fleck = ntex(uv * vec2(3.9, 2.1) + 24.0 * billow).b;
      // Light catches the upper lobe, with cool, broken cut-outs below.
      float cap = 1. - smoothstep(.048, .134, abs(lip - .409 + .23 * (fleck - .5)));
      float run = smoothstep(.46, .84, lip);
      float froth = cell + .31 * (fleck - .5) + .11 * web;
      float holes = smoothstep(.31, .529, froth - .042 * run);
      float lipFoam = cap * smoothstep(.33, .52, fleck);
      cover = max(lipFoam, holes);
      white = max(lipFoam, smoothstep(.365, .541, froth + .044 * rim - .087 * run));
      white = max(white, web * run * smoothstep(.38, .61, cell));
      white *= .74 + .26 * smoothstep(.26, .58, fleck + .07 * cap);
      if (vSeed > 4.) {
        // The tumbling top holds together. Break the lower face into
        // broad blue windows, with finer drops and lace at their edges.
        vec2 drift = vec2(225. * vSheet.x - 19. * uTime + 27. * lip,
                          116. * vSheet.y - 54. * uTime);
        vec3 bloom = ntex(drift + 9. * billow).rgb;
        float bank = .51 * bloom.r + .33 * bloom.g + .16 * cell;
        float turn = vSheet.y + .33 * (bloom.b - .5) + .10 * (fleck - .5);
        float fold = 1. - smoothstep(.081, .26, abs(turn - .445));
        float body = smoothstep(.31, .51, bank + .068 * fold + .14 * (fleck - .5));
        float lace = .51 * cell + .28 * fleck + .21 * billow.r;
        float fringeFoam = smoothstep(.435, .61, .74 * bank + .26 * lace + .19 * web + .14 * (fleck - .5));
        cover = max(fold * body, fringeFoam);
        cover = max(cover, smoothstep(.466, .64, lace + .12 * web) * smoothstep(.2, .51, turn));
        cover *= .53 + .47 * smoothstep(.29, .59, cell + .24 * web);
        float blue = smoothstep(.48, .75, turn + .34 * (.5 - bank));
        white = mix(.58 + .42 * body, .23 + .70 * fringeFoam, blue);
        white *= .91 + .09 * smoothstep(.34, .61, fleck);
      } else if (vSeed > 2.6) {
        // A broken, opaque crest rolls above a cooler perforated skirt.
        float head = 1. - smoothstep(.09, .245, abs(lip - .43 + .11 * (fleck - .5)));
        float body = head * smoothstep(.26, .416, cell + .072 * web);
        white = max(white, body * (.86 + .14 * cap));
        cover = max(cover, body);
        if (vSeed > 3.) {
          // The side return thins into a broken wash. Leave small windows
          // of pool water beneath the curled lip, not a solid vertical skirt.
          float fringe = smoothstep(.48, .78, lip + .26 * (billow.x - .5));
          float lace = .52 * cell + .34 * fleck + .14 * web;
          cover *= 1. - fringe * (1. - smoothstep(.46, .66, lace));
          white = mix(white, smoothstep(.405, .635, lace), .81 * fringe);
        }
      }
      if (vImpact > 0. && vSeed > 3.) {
        // Follow the crest in sheet space. The thin fan below it separates
        // into lace and gaps before it rejoins the pool.
        float arc = vSheet.x * 10.;
        float swell = sin(3.15 * arc - 2.45 * uTime + 2.6 * billow.g);
        float turn = lip - .422 + .042 * swell + .07 * (fleck - .5);
        float width = .062 + .04 * swell + .023 * web;
        float head = 1. - smoothstep(width, width + .086, abs(turn));
        float skirt = smoothstep(.085, .286, turn);
        float film = .52 * cell + .27 * fleck + .21 * billow.y + .119 * web;
        float lace = smoothstep(.415, .59, film + .077 * swell - .095 * skirt);
        float body = max(head * smoothstep(.185, .392, film), lace);
        float gain = vImpact * (vSeed > 4. ? .51 : .71);
        foamCap = gain * head;
        cover = mix(cover, body, gain);
        white = mix(white, mix(.16 + .68 * lace, .86 + .14 * fleck, head), gain);
        if (vSeed > 4.) {
          // A broad shoulder carries a narrow rim. Holes pass through
          // both layers of foam, leaving threads on the underside.
          float rib = turn + .028 + .039 * (billow.y - .5);
          float reach = .058 + .064 * (1. - vNotch) + .031 * swell;
          float lipBand = 1. - smoothstep(reach, reach + .093, abs(rib));
          float fold = smoothstep(.28, .61, film + .072 * swell - .16 * vNotch);
          float curl = lipBand * fold;
          foamCap = vImpact * curl;
          cover = max(cover, foamCap);
          white = mix(white, .87 + .13 * fold, foamCap);
        } else {
          // The thin sheet folds back on itself. Follow the same scallops
          // as the displaced edge, with small openings only on its front.
          float curl = vSheet.y - .424 + .052 * swell + .067 * (billow.y - .5);
          float air = smoothstep(.22, .58, film + .12 * swell);
          float lipWidth = .101 + .034 * swell - .057 * vNotch;
          float ribbon = 1. - smoothstep(lipWidth, lipWidth + .052, abs(curl));
          float roll = vImpact * .92;
          float top = roll * ribbon;
          float throat = smoothstep(.075, .194, curl) * (1. - smoothstep(.22, .33, curl));
          float nick = smoothstep(.61, .98, vNotch + .39 * (fleck - .5));
          // Let the moving trough cut across the crest before it reaches the skirt.
          float split = max(nick, smoothstep(.52, .84, vNotch + .22 * (1. - air)))
                      * smoothstep(-.15, -.018, curl + .047 * swell);
          cover = max(cover, top * (.39 + .61 * air));
          cover *= 1. - .86 * split;
          foamCap = max(foamCap, top * (1. - split));
          white = mix(white, .56 + .44 * air, top * (1. - split));
          white *= 1. - .52 * roll * throat * (1. - ribbon) * (1. - .54 * web);
        }
        if (vSeed < 4.) {
          // Seen end on, an entire arc can compress into a few pixels
          // of sheet UV. Resolve its bubbles on the vertical water face.
          vec2 wall = vec2(dot(vWorld.xz, vec2(-uFlow.y, uFlow.x)), vWorld.y);
          vec2 foam = ntex(wall * vec2(119., 98.) + vec2(28., -46.) * uTime).ra;
          float bead = ntex(197. * wall + 24. * foam - vec2(23., 81.) * uTime).b;
          float air = .42 * foam.r + .28 * foam.g + .30 * bead - .061 * vNotch;
          float cracks = smoothstep(.31, .5, air + .068 * head);
          float damp = smoothstep(.38, .63, air + .126 * head);
          white = mix(white, .13 + .84 * damp, .87 * vImpact);
          cover *= mix(1., cracks, vImpact);
        }
        if (vSeed > 4.) {
          // The white cap rolls over a blue pocket. Let the web bridge
          // it in places, without sealing it with the opaque base sheet.
          float front = smoothstep(-.21, -.044, turn);
          float trough = smoothstep(.28, .82, vNotch + .41 * (.5 - billow.g));
          float seam = 1. - smoothstep(.014, .061, abs(billow.r - billow.g + .16 * turn));
          float pocket = smoothstep(.37, .58, .62 * billow.g + .38 * cell + .09 * swell);
          float opening = vImpact * front * max(trough, .55 * (1. - pocket));
          float strands = seam * smoothstep(.34, .58, film);
          cover *= 1. - .70 * opening * (1. - .76 * strands);
          // A cool underside follows the moving lip; leave the fine
          // threads in direct light as they stretch over the cavity.
          float under = smoothstep(.018, .115, turn + .055 * vNotch)
                      * (1. - smoothstep(.145, .29, turn));
          float shade = vImpact * under * (.19 + .22 * (1. - pocket));
          white *= 1. - max(.67 * opening, shade) * (1. - strands);
          foamCap *= 1. - opening;
          // Ragged film between two breaking peaks thins from the rim in.
          float bubbles = ntex(uv * vec2(4.8, 1.42) + 13. * billow).a;
          float froth = smoothstep(.395, .632, film + .43 * (fleck - .5) + .31 * (bubbles - .5) + .12 * seam);
          float thin = vImpact * smoothstep(.12, .84, vNotch + .28 * (1. - froth));
          float fizz = smoothstep(.26, .458, bubbles + .14 * (fleck - .5) + .04 * foamCap);
          cover *= 1. - max(thin * (.83 - .66 * froth), .78 * vImpact * (1. - fizz));
          white *= 1. - vImpact * (.41 + .19 * under) * (1. - froth);
          // Under the falling water, the rear of the rising surge is in
          // shade. Sample in metres so the steep face has no stretched UVs.
          float shadow = vRoll * (1. - smoothstep(-.21, -.035, vSheet.y - .43));
          if (shadow > 0.) {
            vec2 wall = vec2(arc, vWorld.y);
            vec2 ripple = ntex(wall * vec2(132.,78.) + uTime * vec2(31.,-65.)).rg;
            float bead = ntex(287. * wall + 21. * ripple - uTime * vec2(30.,168.)).b;
            float light = .49 * ripple.x + .27 * ripple.y + .24 * bead;
            float churn = smoothstep(.39, .73, light);
            white = mix(white, .032 + .38 * churn, shadow);
            cover = mix(cover, smoothstep(.13, .67, light), shadow);
          }
        }
      }
    } else if (vSeed > 1.0) {
      cover = smoothstep(0.42, 0.61, cell + 0.14 * web + 0.04 * rim - 0.13 * fringe);
      white = smoothstep(0.51, 0.65, cell + 0.10 * rim + 0.075 * web - 0.046 * fringe);
    } else {
      cover = smoothstep(0.35, 0.53, cell + 0.18 * web + rim * 0.08 - fringe * 0.17);
      white = smoothstep(0.48, 0.58, cell + 0.07 * web + rim * 0.13 - 0.07 * fringe);
      white *= 0.68 + 0.32 * smoothstep(0.11, 0.53, vSheet.y + 0.27 * cell);
    }
    // Keep a broken shadow under each crest even where several white
    // splashes overlap. Anchor its foot to the pool, independent of fan UVs.
    vec2 current = ntex(vWorld.xz * 64.0 - uFlow * (uTime * 44.0)).ra;
    float foot = 1.0 - smoothstep(0.27, 0.82, vWorld.y + (current.x - 0.5) * 0.58);
    foot *= 1. - .86 * foamCap;
    float nearFoam = 1.0 - smoothstep(2.5, 7.0, distance(cameraPosition, vWorld));
    white *= 1.0 - (0.77 - .27 * nearFoam) * foot * smoothstep(0.35, 0.58, current.y);
    white = mix(white, .69 + .31 * white, nearFoam * .56 * (1.0 - vRoll));
    cover *= 1.0 - 0.81 * foot * smoothstep(0.61, 0.73, current.x);
  }
  float edge = clamp(.64 * fwidth(cover), .058, .36);
  float coverage = smoothstep(.42 - edge, .42 + edge, cover);
  // Partial MSAA coverage lets the pool and rear sheet show through
  // the thin front of the curl without adding a blended draw.
  if (returning || inward) {
    coverage = mix(coverage, smoothstep(.075,.945,cover), vRoll);
  }
  if (coverage <= 0.) discard;
  vec3 silk = mix(vec3(0.073, 0.323, 0.427), vec3(0.81, 0.90, 0.94), white);
  if (returning || inward) {
    float body = smoothstep(.02, .45, vClearance);
    float porous = smoothstep(.23, .84, white + .20 * foamCap);
    vec3 well = mix(vec3(.068,.339,.356), vec3(.168,.485,.541), body);
    silk = mix(silk, mix(well, vec3(.83,.94,.96), porous), .64 * vRoll);
  }
  vec3 light = (uSunColor * 0.15 + uAmbSky * 0.66) * ${island.timeOfDay === 'afternoon' ? '0.68' : island.timeOfDay === 'night' ? '4.4' : '0.93'};
  gl_FragColor = vec4(applyAtmosphere(silk * light, vWorld), coverage);
}`,
  });
  function jets(name, geometry, seeds) {
    geometry.setAttribute('aJet', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
    const mesh = new THREE.InstancedMesh(geometry, material, seeds.length / 4);
    mesh.name = name;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 21);
    return mesh;
  }
  const foam = jets('cascade-impact-foam', new THREE.PlaneGeometry(2, 2, 20, 18), fans);
  foam.position.copy(impact);
  foam.add(jets('cascade-impact-droplets', new THREE.PlaneGeometry(2, 2), drops));
  return foam;
}

export function addCascadeMist(island) {
  const { impact: base, dir } = island.river.fall;
  const afternoon = island.timeOfDay === 'afternoon';
  const centers = [], offsets = [], indices = [];
  for (const [across, ahead, y, width, height, phase] of PLUMES) {
    const i = centers.length / 3;
    const x = base.x + dir.x * ahead - dir.y * across;
    const z = base.z + dir.y * ahead + dir.x * across;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      centers.push(x, base.y + y, z);
      offsets.push(u * width, v * height, u, v, phase);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(centers, 3));
  // These are per-vertex attributes on one mesh. All cards share one draw.
  const cardData = new THREE.InterleavedBuffer(new Float32Array(offsets), 5);
  geometry.setAttribute('aCorner', new THREE.InterleavedBufferAttribute(cardData, 4, 0));
  geometry.setAttribute('aPhase', new THREE.InterleavedBufferAttribute(cardData, 1, 4));
  geometry.setIndex(indices);
  // The CPU only sees the card centers. Include the projected corners and drift.
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius += 7;

  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uTime', 'uNoiseTex'].map(name => [name, island.U[name]]));
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
attribute vec4 aCorner;
attribute float aPhase;
uniform float uTime;
varying vec2 vCorner;
varying float vPhase;
varying vec3 vWorld;
void main(){
  vCorner = aCorner.zw;
  vPhase = aPhase;
  vWorld = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vec2 sway = vec2(sin(uTime * 0.93 + aPhase) * 0.39, sin(uTime * 1.48 + aPhase) * 0.5);
  p.xy += aCorner.xy * (aPhase > 10. ? vec2(.78, 1.) : vec2(1.)) + sway * (aPhase > 10. ? .44 : 1.);
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: `
varying vec2 vCorner;
varying float vPhase;
varying vec3 vWorld;
uniform float uTime;
${NOISE}
${NOISE_TEX}
${ATMOSPHERE}
void main(){
  vec2 p = vCorner;
  float volume = ntex(p * vec2(26.0, 34.0) + vec2(vPhase * 17.0, -uTime * 9.0)).r;
  float billows = ntex(p * 69.0 + vec2(uTime * 6.0, vPhase * 31.0 - uTime * 12.0)).g;
  float edge = 1.0 - smoothstep(0.33, 1.0, length(p) + (volume - 0.5) * 0.40);
  float alpha = edge * smoothstep(0.34, 0.74, volume * 0.74 + billows * 0.26) * ${afternoon ? '0.18' : '0.19'};
  if (vPhase > 10.) {
    // The bank is visible along the axis of the overlapping plumes.
    // Let open air interrupt the low mist between bursts.
    float gust = .66 + .34 * sin(vPhase * 3.14 + uTime * 2.16 + 4. * billows);
    alpha *= gust * smoothstep(.85, 2.4, distance(cameraPosition, vWorld));
  }
  alpha *= (1.0 - smoothstep(0.83, 1.0, abs(p.x))) * (1.0 - smoothstep(0.8, 1.0, abs(p.y)));
  vec3 light = vec3(0.90, 0.95, 1.0) * (uSunColor * ${afternoon ? '0.22' : '0.18'} + uAmbSky * ${island.timeOfDay === 'night' ? '2.55' : '0.78'});
  gl_FragColor = vec4(applyAtmosphere(light, vWorld), alpha);
}`,
  });
  const mist = new THREE.Mesh(geometry, material);
  mist.name = 'cascade-plunge-mist';
  mist.renderOrder = 15;
  mist.add(impactFoam(island));
  island.river.group.add(mist);
  return mist;
}

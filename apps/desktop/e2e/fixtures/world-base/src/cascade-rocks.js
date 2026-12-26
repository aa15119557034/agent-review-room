import * as THREE from 'three';
import { groundFor } from './island-ground.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ATMOSPHERE, TERRAIN_LOOKUP, NOISE_TEX } from '../upstream/petalwake/src/shaders/common.js';
import { SKY_UNIFORMS } from '../upstream/petalwake/src/world/sky.js';

const MODEL_URL = new URL('/station-foliage/cascade-rocks/cascade-rocks.glb', import.meta.url);

// X/Z offsets are relative to the measured lip of the impact pool. In each model +Z faces the water.
// Recessed toes enter the existing gravel terrace. The higher backs stay at the wall side of the shelf.
export const CASCADE_ROCK_SHELVES = [
  { name: 'cascade-terrace', offset: [-8.91, 8.14], outward: [-0.21, -0.98], rad: [5.5, 2.36], seat: -0.11, toeDepth: 0.72 },
  { name: 'cascade-angled-shelf', offset: [9.39, -7.15], outward: [-0.86, -0.51], rad: [4.25, 2.16], seat: -0.10, toeDepth: 0.61 },
  { name: 'cascade-wet-toe', offset: [11.71, -17.78], outward: [-0.98, -0.19], rad: [2.73, 1.57], seat: 0.04, toeDepth: 0.46 },
];
const HIGH_LEDGE = { name: 'cascade-high-ledge', offset: [20.013, 2.524], outward: [-0.879, -0.477], rad: [3.15, 2.75], seat: -0.47 };

// Fine joints and moss share a world-space field, so neither stops at a
// triangulation edge. Frequencies below are in texels per metre (ntex).
const STONE_DETAIL = /* glsl */ `
uniform sampler2D uKarst;
vec3 stoneDetail(vec3 rock, vec3 p, float up, float damp, float cover) {
  vec2 slope = vec2(dot(p.xz, vec2(0.81, -0.59)) + 0.27 * p.y, p.y + dot(p.xz, vec2(0.21, 0.46)));
  vec2 cap = p.xz + p.y * vec2(-0.53, 0.34);
  vec4 bed = ntex(slope * vec2(32.0, 89.0));
  vec4 rag = ntex(cap * 118.0 + bed.ba * 9.0);
  // Linear masks: chipped calcite and branching joints in R, tufts in G.
  // Interrupt repeated joints with the existing, independently scaled beds.
  // Keep the vein bends below the width of a chip. A large displacement
  // here selects a coarse mip even on the nearest shoulder.
  vec2 uv = slope / vec2(6.8, 4.9) + .008 * (bed.ba - .5);
  vec2 paint = texture(uKarst, uv).rg;
  float gate = smoothstep(.27, .61, bed.g);
  float mineral = (paint.r - .50) * (.65 + .76 * gate);
  // The tile stores both sides of the fracture. Stain the incised side
  // with cool silt and leave a pale, matte edge on exposed limestone.
  float joint = 1. - smoothstep(.25, .47, paint.r);
  float chalk = smoothstep(.565, .74, paint.r) * (.45 + .55 * gate);
  rock *= vec3(1.) - joint * vec3(.25, .18, .09) + chalk * vec3(.16, .13, .085);
  float wash = .51 * bed.a + .49 * rag.r;
  rock *= .90 + .115 * smoothstep(.39, .50, wash)
               + .10 * smoothstep(.53, .64, wash) + mineral;
  // Preserve the canopy-sized patches while breaking their margins into tufts.
  float tuft = .45 * rag.g + .33 * paint.g + .22 * bed.b;
  float bias = 0.22 * (up - 0.72) + 0.16 * (damp - 0.5) + 0.24 * (cover - 0.5);
  float moss = smoothstep(0.481, 0.562, tuft + bias) * smoothstep(0.20, 0.90, p.y);
  float tips = smoothstep(0.49, 0.62, rag.a * 0.45 + paint.g * 0.55);
  vec3 leaf = mix(vec3(0.072, 0.105, 0.036), vec3(0.235, 0.301, 0.067), tips);
  return mix(rock, leaf * (0.84 + 0.38 * bed.a), moss * 0.92);
}
`;

function paintMaterial(island, karst, dayLedge = false) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  const { timeOfDay } = island;
  uniforms.uKarst = { value: karst };
  uniforms.uRockExposure = { value: timeOfDay === 'afternoon' ? 0.68 : timeOfDay === 'night' ? 0.40 : 0.54 };
  const material = new THREE.ShaderMaterial({
    name: 'cascade-ledge-stone', uniforms, vertexColors: true,
    vertexShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
attribute vec3 bankNormal;
varying float vBank;
void main(){
  vec4 world = modelMatrix * vec4(position, 1.0);
  vStonePos = world.xyz;
  vBank = step(0.5, dot(bankNormal, bankNormal));
  vec3 bevel = mix(normal, bankNormal, vBank * 0.84);
  vStoneNormal = normalize(mat3(modelMatrix) * bevel);
  vStonePigment = color.rgb;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vStonePos, vStoneNormal, vStonePigment;
varying float vBank;
uniform float uRockExposure;
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${NOISE_TEX}
${STONE_DETAIL}
void main(){
  vec3 n = normalize(vStoneNormal);
  float baked = texture(uLightTex, worldUV(vStonePos.xz)).r;
  vec3 weights = pow(abs(n), vec3(5.0));
  weights /= dot(weights, vec3(1.0));
  vec4 grain = ntex(vStonePos.zy * 4.8) * weights.x
             + ntex(vStonePos.xz * 4.8) * weights.y
             + ntex(vStonePos.xy * 4.8) * weights.z;
  vec2 bed = vStonePos.xz + vStonePos.y * vec2(0.67, 0.32);
  vec4 chip = ntex(bed * 29.0 + grain.xy * 8.0);
  float vein = ntex(vec2(bed.x * 19.0, 53.0 * (vStonePos.y + bed.y * 0.17)) + chip.zw * 4.0).g;
  float relief = grain.b * 0.36 + chip.r * 0.36 + vein * 0.28;
  float face = smoothstep(-0.09, 0.38, dot(n, uSunDir) + 0.19 * (relief - 0.5));
  float sun = mix(0.08, 1.0, baked) * face;
  float sky = smoothstep(-0.42, 0.57, n.y + 0.22 * n.x - 0.26 * n.z);
  vec3 light = mix(vec3(0.28, 0.39, 0.68), vec3(0.75, 0.85, 1.09), sky);
  light += uSunColor * sun * ${timeOfDay === 'afternoon' ? '0.17' : '0.35'};
  light *= mix(vec3(0.78, 0.88, 1.0), vec3(1.16, 1.02, 0.91), smoothstep(8.0, 109.0, vStonePos.y));
  light *= 0.72 + 0.24 * smoothstep(0.39, 0.44, relief) + 0.20 * smoothstep(0.53, 0.59, relief);
  light *= 1.0 - 0.24 * smoothstep(0.64, 0.73, vein);
  float wet = 1.0 - smoothstep(0.04, 1.2, vStonePos.y);
  float green = smoothstep(0.42, 0.91, n.y + 1.24 * (grain.r - 0.5)) * smoothstep(0.39, 0.55, chip.a + grain.g * 0.13);
  vec3 pigment = mix(vStonePigment, mix(vec3(0.048, 0.092, 0.043), vec3(0.22, 0.31, 0.066), grain.b), green);
  if (vBank > 0.5) {
    // Reserve the largest moss shapes for the crown. Keep a band of exposed
    // mineral on the rounded shoulder even in deep shade.
    float colony = clamp(green * 0.61 + 0.39 * grain.g, 0.0, 1.0);
    vec3 shade = mix(vStonePigment * vec3(0.96, 1.01, 1.08), vec3(0.106, 0.154, 0.064), 0.72 * green);
    pigment = stoneDetail(shade, vStonePos, n.y, wet, colony);
  }
  pigment *= mix(vec3(1.0), vec3(0.42, 0.60, 0.64), wet);${dayLedge ? `
  // The embedded ledge shares the cliff's muted daylight limestone rather than the gravel's warmth.
  float stoneValue = dot(pigment, vec3(0.2126, 0.7152, 0.0722));
  pigment = mix(pigment, vec3(stoneValue), 0.52) * vec3(0.89, 0.85, 0.81);` : ''}
  vec3 stone = applyAtmosphere(pigment * light * uRockExposure, vStonePos);
  // The geometry supplies its own contours. Keep the post outline off the strata and wet toes.
  gl_FragColor = vec4(stone, 0.0);
}`,
  });
  // Only the large plunge-pool rocks carry a second, blended shading normal.
  material.defaultAttributeValues.bankNormal = [0, 0, 0];
  return material;
}

// Vertex colour carries the broad occlusion bake. The texture adds sharper
// pockets of shade, exposed mineral veins and moisture between ledges.
function gorgeMaterial(island, erosion, karst) {
  const uniforms = Object.fromEntries([...SKY_UNIFORMS, 'uWorld', 'uHeightTex', 'uSplatTex', 'uLightTex', 'uNoiseTex']
    .map(name => [name, island.U[name]]));
  uniforms.uKarst = { value: karst };
  uniforms.uErosion = { value: erosion };
  const { top, impact, dir } = island.river.fall;
  uniforms.uGorgeAxis = { value: new THREE.Vector4(impact.x, impact.z, dir.x, dir.y) };
  uniforms.uGorgeDrop = { value: new THREE.Vector2(top.y, Math.hypot(impact.x - top.x, impact.z - top.z)) };
  const day = island.timeOfDay === 'afternoon';
  const night = island.timeOfDay === 'night';
  return new THREE.ShaderMaterial({
    name: 'cascade-weathered-limestone', uniforms, vertexColors: true,
    vertexShader: `
varying vec3 vP, vN, vRock;
varying vec3 vWeather;
void main(){
  vP = position;
  vN = normal;
  vRock = color.rgb;
  vWeather = vec3(uv, color.a);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
    fragmentShader: `
varying vec3 vP, vN, vRock;
varying vec3 vWeather;
uniform sampler2D uErosion;
uniform vec4 uGorgeAxis;
uniform vec2 uGorgeDrop;
${ATMOSPHERE}
${TERRAIN_LOOKUP}
${NOISE_TEX}
${STONE_DETAIL}
void main(){
  vec3 n = normalize(vN);
  float rangeToEye = distance(cameraPosition, vP);
  float nearby = 1.0 - smoothstep(21.0, 72.0, rangeToEye);
  float exposure = vWeather.x, cut = vWeather.y;
  vec3 w = pow(abs(n), vec3(4.0));
  w /= dot(w, vec3(1.0));
  // Use the same dip as the carved strata. Shared coordinates keep
  // wash and cleavage continuous over bevels, joins and the top cap.
  float level = vP.y + dot(vP.xz, vec2(0.11, -0.17));
  vec2 slope = vP.xz + vec2(0.42, 0.67) * vP.y;
  vec4 bed = ntex(slope * 2.6);
  vec3 plane = vec3(vP.x, level, vP.z) + 0.79 * (bed.rgb - 0.5);
  vec3 wear = w.x * texture(uErosion, plane.zy / 36.0).rgb
            + w.y * texture(uErosion, plane.xz / 34.0).rgb
            + w.z * texture(uErosion, plane.xy / 36.0 + vec2(0.35, 0.2)).rgb;
  vec4 chip = ntex(slope * 29.0 + 3.0 * bed.rg);
  float wet = 1.0 - smoothstep(0.06, 1.52, vP.y);
  float stain = smoothstep(0.42, 0.73, wear.b + 0.16 * cut);
  float damp = max(wet, stain);
  // Pool moisture gathers beneath the cap. Keep the mineral face
  // exposed below the lip; only the wet seams carry moss down the wall.
  float colony = n.y + 0.56 * (bed.r - 0.5) + 0.74 * (wear.b - 0.48)
               + 0.26 * (chip.a - 0.5) + 0.14 * cut;
  // Bare crests shed soil. Alpha records the pockets on the walking
  // rim; the original cliff keeps its full moisture response.
  colony -= 0.81 * (1.0 - vWeather.z);
  float moss = smoothstep(0.48, 0.63, colony) * smoothstep(0.24, 1.19, vP.y);
  moss *= smoothstep(0.18, 0.54, exposure) * smoothstep(0.48, 0.91, wear.g);
  float tufts = smoothstep(0.37, 0.61, 0.39 * bed.b + 0.39 * wear.b + 0.22 * chip.g);
  vec3 leaf = mix(vec3(0.066, 0.117, 0.045), vec3(0.26, 0.352, 0.067), tufts);
  leaf *= 0.58 + 0.42 * exposure;
  // Sloping sediment bands and chipped facets. Project both through the
  // actual rock so the brush follows adjacent planes across the cap.
  float face = .36 * wear.r + .27 * bed.a + .19 * chip.g + .18 * bed.b;
  float dip = level + 2.8 * bed.g + .41 * chip.a
            + 2.05 * sin(dot(vP, vec3(.048, .066, .069)))
            + 1.67 * (wear.b - .43);
  float seam = abs(fract(dip * .205 + .32 * bed.a) - .5);
  float edge = 1.0 - smoothstep(.012, .039 + .27 * fwidth(dip), seam);
  float lens = .53 * bed.r + .47 * bed.b + .075 * cut;
  float layerMask = smoothstep(.42, .535, lens) * smoothstep(.16, .58, wear.g);
  float fault = layerMask * edge * (1.0 - smoothstep(.25, .63, fwidth(dip)));
  float facets = smoothstep(.419, .466, face) + smoothstep(.535, .578, face);
  vec3 stone = vRock * (.39 + .65 * wear.r + .118 * facets);
  stone *= mix(vec3(1.0), vec3(.652, .706, .78), fault);
  // Split part of each large bed into flakes along the same fault.
  // Derive the width in continuous coordinates, before wrapping.
  float bedding = .69 * dip + .48 * bed.a + .18 * (wear.r - .5);
  float footprint = fwidth(bedding);
  float strata = fract(bedding) - .5;
  float fissile = smoothstep(.36, .58, .62 * bed.r + .38 * wear.b + .09 * cut)
                * (1. - smoothstep(.09, .29, footprint))
                * (1. - .83 * abs(n.y)) * (1. - .63 * wet);
  float groove = 1. - smoothstep(.009, .052 + .35 * footprint, abs(strata));
  float bevel = 1. - smoothstep(.022, .10 + .33 * footprint, abs(strata - .075));
  stone *= vec3(1.) + fissile * (vec3(.19,.15,.11) * bevel - vec3(.39,.32,.23) * groove);
  stone *= mix(vec3(1.09, 1.01, 0.97), vec3(0.79, 0.87, 1.01), stain * 0.67);
  stone *= mix(vec3(1.0), vec3(0.43, 0.61, 0.72), wet);
  stone = mix(stone, leaf, moss * 0.93);
  stone = mix(stone, stoneDetail(stone, vP, n.y, damp, moss), nearby * .76);
  // From the path the broad rock still fills a few hundred pixels.
  // Group the limestone into warm planes and chipped blue recesses,
  // with a thinner exposed lip where the bedding catches the light.
  float upperBank = smoothstep(64., 101., vP.y) * (1. - smoothstep(89., 176., rangeToEye));
  vec2 lap = vec2(dot(vP.xz, vec2(.56, -.81)) + .28 * vP.y, level);
  vec2 ledge = lap * vec2(.074, .138) + .037 * (bed.rg - .5);
  vec3 wash = texture(uErosion, ledge).rgb;
  float tuff = .46 * wash.r + .33 * wear.r + .21 * chip.g;
  float plateMask = smoothstep(.395, .451, tuff) + smoothstep(.52, .575, tuff);
  float recess = (1. - smoothstep(.26, .43, wash.g)) * smoothstep(.37, .54, chip.b);
  float mineral = smoothstep(.46, .56, wash.b + .14 * (chip.r - .5));
  vec3 planeColor = mix(vec3(.70, .81, .98), vec3(1.08, 1.02, .94), .5 * plateMask);
  planeColor *= 1.02 + .105 * mineral - .36 * recess;
  float bud = smoothstep(.40, .67, chip.r + .29 * (wash.g - .5));
  vec3 leafColor = mix(vec3(.53, .64, .81), vec3(1.05, 1., .92), bud);
  stone *= mix(vec3(1.), mix(planeColor, leafColor, moss), upperBank);
  // The low bedding by the river is cropped within arm's reach. The
  // cliff texture spans 34 metres, so sample it again at hand-stone scale.
  // Carry the same chipped line through the damp band and the pale faces.
  if (vP.x > -178.0 && vP.x < -140.0 && vP.z > -470.0 && vP.z < -421.0) {
    vec2 bedXZ = vec2(dot(vP.xz, vec2(.73, .68)), dot(vP.xz, vec2(-.68, .73)));
    vec2 local = bedXZ + vec2(.027, .014) * (chip.rb - .5);
    vec3 plate = texture(uErosion, local * vec2(.44, .82)).rgb;
    vec3 grit = ntex(bedXZ * vec2(174., 264.)).rgb;
    float band = local.y - .21 * local.x + .22 * (bed.r - .5) + .013 * (grit.g - .5)
               + .085 * sin(local.y * 3.8 + 1.3 * local.x);
    float crack = abs(fract(1.8 * band) - .5);
    float wearLine = smoothstep(.41, .61, plate.r + .13 * (chip.a - .5))
                   * smoothstep(.39, .54, chip.b) * (1. - .85 * moss);
    float width = min(.12, fwidth(band) * 1.9);
    float split = (1. - smoothstep(.003, .012 + width, crack)) * wearLine;
    float glint = (1. - smoothstep(.008, .026 + width, abs(crack - .035))) * wearLine;
    float flake = smoothstep(.40, .48, .65 * plate.b + .35 * grit.b);
    float planeTone = .68 + .20 * flake + .34 * smoothstep(.32, .61, plate.g);
    vec3 handStone = stone * (planeTone - .46 * split + .17 * glint);
    handStone *= mix(vec3(.79,.87,1.04), vec3(1.13,1.04,.92), smoothstep(.21,.71,plate.r));
    stone = mix(stone, handStone, nearby * (1. - .53 * moss));
  }
  float baked = texture(uLightTex, worldUV(vP.xz)).r;
  float facing = dot(n, uSunDir);
  float across = facing + .24 * (face - .5);
  float sunlight = .58 * smoothstep(.11, .20, across) + .42 * smoothstep(.56, .68, across);
  float sun = mix(max(0.0, facing), sunlight, .63);
  // Keep turned faces lavender and soften the warmer wash underwater.
  float lit = smoothstep(.105, .23, across) * smoothstep(.18, .65, exposure) * baked;
  vec3 temper = mix(vec3(.81, .89, 1.045), vec3(1.13, 1.035, .948), lit);
  stone *= mix(vec3(1.0), temper, (1.0 - .74 * wet) * (1.0 - .58 * moss));
${night ? '' : `
  // Spray reaches farther down the cut as the sheet fans out. Measure
  // the lee wall from the ballistic centreline, not from the viewer.
  vec2 offset = vP.xz - uGorgeAxis.xy;
  vec2 axis = vec2(dot(offset, vec2(-uGorgeAxis.w, uGorgeAxis.z)), dot(offset, uGorgeAxis.zw));
  float flight = sqrt(clamp(1. - vP.y / uGorgeDrop.x, 0., 1.));
  vec2 toFall = axis + vec2(0., (1. - flight) * uGorgeDrop.y);
  float envelope = length(toFall / mix(vec2(16., 12.), vec2(27., 22.), flight));
  float wall = (1. - smoothstep(1.08, 1.65, envelope)) * smoothstep(.06, .29, flight)
             * smoothstep(1.2, 5.4, vP.y);
  // Deep blue-grey pools beneath the shoulders. Let the fissures gather
  // run-off in broken, upright strokes across the pale horizontal beds.
  vec2 grainUV = vec2(axis.x - .28 * axis.y + .045 * vP.y, vP.y) * vec2(8.6, 1.52);
  vec2 runnel = ntex(grainUV + 3.8 * bed.ra).gb;
  float fold = .43 * runnel.x + .26 * bed.g + .22 * wear.b + .09 * chip.a;
  float spray = 1. - smoothstep(.46, 1.31, envelope - .61 * (fold - .50));
  float recessWet = smoothstep(.43, .53, fold + .21 * cut + .13 * (1. - exposure));
  float ledgeDry = smoothstep(.19, .78, n.y + .31 * (wear.r - .5));
  float soak = wall * (1. - .78 * ledgeDry) * (.36 + .64 * spray)
             * (.31 + .47 * recessWet + .22 * spray);
  stone *= mix(vec3(1.), vec3(.36, .56, .76), soak * (1. - .63 * moss));
  float fissure = smoothstep(.55, .66, .71 * runnel.y + .29 * wear.b);
  stone *= 1. - .24 * soak * fissure * (1. - .64 * lit);
  // Let a thin forest-green margin hang below each moist shelf, with a
  // warmer broken rim where the sun catches its upper bevel.
  float peat = colony + .31 * (runnel.y - .5) + .16 * (wear.b - .5);
  float fringe = smoothstep(.28, .38, peat) * smoothstep(.35, .57, fold);
  float carpet = wall * fringe * (1. - moss) * smoothstep(.26, .64, exposure) * (.38 + .48 * spray);
  vec3 underleaf = mix(vec3(.042, .093, .044), leaf, .21 + .63 * tufts);
  stone = mix(stone, underleaf * (.72 + .43 * wear.g), carpet);
  float lip = smoothstep(.24, .54, n.y + .34 * (bed.b - .5));
  float rim = wall * lip * lit * smoothstep(.40, .54, .63 * runnel.g + .37 * bed.b);
  stone *= mix(vec3(1.), vec3(1.24, 1.12, .91), rim);
`}  vec3 sky = mix(uAmbGround, uAmbSky, 0.53 + 0.44 * n.y);
  vec3 light = sky * ${day ? 'vec3(0.98, 1.03, 1.16)' : night ? 'vec3(2.9, 3.3, 3.4)' : 'vec3(1.56, 1.64, 1.79)'};
  light += uSunColor * sun * baked * ${day ? '0.32' : night ? '1.75' : '0.63'} * smoothstep(0.10, 0.80, exposure);
  // Leave a cool reflected fill low in the gorge.
  light *= mix(vec3(0.78, 0.86, 0.98), vec3(1.0), smoothstep(3.0, 52.0, vP.y));
  vec3 col = stone * light * (0.32 + 0.68 * wear.g);

  gl_FragColor = vec4(applyAtmosphere(col, vP), 0.0);
}`,
  });
}

function shingleMesh({ base, dir }, material, stones, bevel = false) {
  const corners = [];
  const points = [], colors = [];
  // Irregular cross sections with broad planes and a chipped upper bevel.
  const contour = [[-1,-0.4],[-0.7,-1],[0.54,-1],[0.97,-0.34],[0.86,0.56],[0.39,1],[-0.47,0.84],[-1,0.52]];
  let seed = 7199;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [a, d, y, w, h, depth, worn] of stones) {
    const lean = random() * 0.46 - 0.23, tilt = random() * 0.38 - 0.19;
    const value = 0.27 + random() * 0.11;
    const stone = [value * 1.12, value * 0.89, value * 0.76];
    const moss = [0.125, 0.185, 0.055];
    const sections = [[-1, 0.80], [-0.52, 1], [0.59, 0.96], [0.92, 0.76], [1, 0.49]];
    // The loose pebbles at the waterline have lost their square corners.
    // Taper the upper rings, leaving the embedded foot and its apron solid.
    const rings = sections.map(([v, radius]) => contour.map(([u, z]) => {
      if (worn) {
        const round = (1 - .35 * Math.max(v, 0) ** 2) / Math.hypot(u, z);
        u *= round;
        z *= round;
      }
      const x = a + w * (u * radius + lean * v + (random() - 0.5) * 0.12);
      const apron = Math.min(v + 0.51, 0) * Math.min(3.2, h / depth);
      const s = d + depth * (z * radius + tilt * u + (random() - 0.5) * 0.22 + apron);
      const lift = Math.min(h, w) * (tilt * u + (random() - 0.5) * 0.10);
      return [base.x - dir.y * x + dir.x * s, y + h * v + lift, base.z + dir.x * x + dir.y * s];
    }));
    const triangle = (a, b, c, pigment) => {
      points.push(...a, ...b, ...c);
      if (bevel) {
        corners.push(a, b, c);
        pigment = stone;
      }
      colors.push(...pigment, ...pigment, ...pigment);
    };
    for (let i = 0; i < contour.length; ++i) {
      const j = (i + 1) % contour.length;
      for (let k = 1; k < rings.length; ++k) {
        const lo = rings[k - 1], hi = rings[k];
        const face = k === 4 && random() > 0.44 ? moss : stone;
        triangle(lo[i], lo[j], hi[i], face);
        triangle(hi[i], lo[j], hi[j], face);
      }
      if (i > 0 && j > 0) {
        const cap = rings.at(-1);
        triangle(cap[0], cap[i], cap[j], moss);
        triangle(rings[0][0], rings[0][j], rings[0][i], stone);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  if (bevel) {
    // The non-indexed triangles still refer to their original ring corners.
    // Angle weights avoid a false ridge where the cap fan meets one corner.
    // Keep the actual face normals intact for raycasts.
    const normal = geometry.attributes.normal, sums = new Map();
    const u = new THREE.Vector3(), v = new THREE.Vector3(), face = new THREE.Vector3();
    for (let i = 0; i < corners.length; i++) {
      const corner = corners[i], first = i - i % 3;
      u.fromArray(corners[first + (i + 1) % 3]).sub(face.fromArray(corner));
      v.fromArray(corners[first + (i + 2) % 3]).sub(face);
      if (!sums.has(corner)) sums.set(corner, new THREE.Vector3());
      sums.get(corner).addScaledVector(face.fromBufferAttribute(normal, i), u.angleTo(v));
    }
    for (const sum of sums.values()) sum.normalize();
    const blended = new THREE.BufferAttribute(new Float32Array(corners.length * 3), 3);
    corners.forEach((corner, i) => sums.get(corner).toArray(blended.array, i * 3));
    geometry.setAttribute('bankNormal', blended);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.walkable = false;
  return mesh;
}

// In shallow reaches the wet margin runs past the nominal centreline
// width. Sample the visible river mesh and set stones into the actual bed.
function riverShingle(island, material) {
  const { rows, mesh, group } = island.river;
  const pos = mesh.geometry.getAttribute('position');
  const stride = pos.count / rows.length;
  const banks = [];
  let seed = 975;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 12; i < rows.length - 2; i += 4 + Math.floor(random() * 13)) {
    const r = rows[i];
    const j = i * stride + (random() > 0.5 ? 0 : stride - 1);
    const width = Math.hypot(pos.getX(j) - r.x, pos.getZ(j) - r.z);
    const across = new THREE.Vector2(pos.getX(j) - r.x, pos.getZ(j) - r.z).normalize();
    let distance = width;
    while (distance > 0.5 && island.heightAt(r.x + across.x * distance, r.z + across.y * distance) > r.y) distance -= 0.16;
    const size = 0.49 + random() * 0.83;
    const count = Math.floor(4 + random() * 6);
    for (let k = 0; k < count; ++k) {
      const scale = size * (k ? 0.23 + random() * 0.47 : 1.0);
      const along = k ? (random() - 0.5) * size * 6 : 0;
      const lane = distance + (random() - 0.4) * 1.25;
      const x = r.x + across.x * lane + r.tx * along;
      const z = r.z + across.y * lane + r.tz * along;
      const bed = island.heightAt(x, z);
      if (Math.abs(bed - r.y) > 0.69) continue;
      banks.push([x, -z, bed - scale * 0.11, scale, scale * (0.39 + random() * 0.43), scale * 0.87]);
    }
  }
  const stone = shingleMesh({ base: { x: 0, z: 0 }, dir: { x: 0, y: -1 } }, material, banks);
  stone.name = 'river-bank-shingle';
  group.add(stone);
}

/** Adds the authored geomorphology as a visual layer over the upstream terrain and collisions. */
// The shoreline bake and the renderer must use the same placed surfaces.
export function placeCascadeRocks(island, gltf, gorge, material, ledgePaint) {
  const group = new THREE.Group();
  group.name = 'cascade-rock-shelves';
  const { base } = island.river.fall;
  const placed = [];
  for (const shelf of [...CASCADE_ROCK_SHELVES, HIGH_LEDGE]) {
    const object = gltf.scene.getObjectByName(shelf.name);
    if (!object?.isMesh) throw new Error(`cascade shelf GLB is missing ${shelf.name}`);
    const x = base.x + shelf.offset[0], z = base.z + shelf.offset[1];
    const y = island.terrain.heightAt(x, z) + shelf.seat;
    // The authored shelves already have bevel normals. Reuse them for
    // the same mineral joints and wet moss as the adjacent bank stones.
    if (shelf !== HIGH_LEDGE) object.geometry.setAttribute('bankNormal', object.geometry.getAttribute('normal'));
    object.position.set(x, y, z);
    object.rotation.y = Math.atan2(...shelf.outward);
    object.material = shelf === HIGH_LEDGE ? ledgePaint : material;
    object.userData.walkable = false;
    group.add(object);
    placed.push({ ...shelf, world: [x, y, z] });
  }
  group.add(gorge);
  // Low fragments on the gravel flats, outside the walkable strip. The
  // long axes follow the oblique strike of the neighbouring shelves. Leave
  // open patches between the exposed ribs where the wash can reach the bank.
  const { dir } = island.river.fall;
  const bed = groundFor((x, z) => island.terrain.heightAt(x, z), island.terrain.cell);
  const ribs = [
    // world XZ, half length, height and half width
    [-211.79, -491.58, .14, .067, .11], [-211.57, -491.83, .074, .04, .05],
    [-212.12, -491.62, .055, .027, .04], [-211.51, -491.59, .038, .023, .052],
    [-211.32, -492.21, .053, .025, .045], [-211.60, -492.12, .079, .038, .063],
    [-210.18, -493.30, .21, .076, .11], [-210.34, -493.15, .081, .052, .086],
    [-210.71, -493.09, .13, .072, .09], [-210.87, -493.46, .061, .039, .052],
    [-210.51, -493.35, .048, .028, .036], [-210.33, -493.64, .093, .048, .063],
    [-208.18, -493.83, .36, .11, .19], [-208.27, -493.50, .15, .07, .18],
    [-207.80, -494.13, .18, .11, .16], [-208.17, -494.26, .098, .058, .11],
    [-208.04, -494.72, .073, .048, .06], [-207.54, -494.96, .16, .078, .12],
    [-206.89, -495.62, .27, .12, .17], [-207.23, -495.90, .09, .052, .085],
    [-207.38, -495.64, .061, .043, .092], [-208.59, -495.75, .145, .067, .12],
    [-208.64, -495.58, .10, .051, .075], [-208.81, -495.61, .05, .037, .04],
    // Low strays where the first runnel crosses the bar, followed by two
    // part-submerged outcrops. The tread ends at z = -491.
    [-214.32, -491.54, .13, .069, .097], [-214.14, -491.52, .054, .038, .067],
    [-214.04, -491.73, .064, .033, .051], [-213.85, -491.57, .028, .022, .026],
    [-213.64, -492.04, .11, .048, .074], [-213.53, -492.16, .068, .029, .051],
    [-213.43, -492.10, .039, .03, .023], [-213.33, -492.04, .043, .021, .036],
    [-212.46, -493.29, .30, .148, .19], [-212.08, -493.32, .135, .079, .094],
    [-212.36, -493.04, .104, .059, .123], [-212.73, -493.12, .09, .055, .081],
    [-212.20, -492.92, .039, .034, .054], [-212.16, -493.54, .068, .046, .07],
    [-211.79, -493.50, .124, .059, .093], [-211.77, -493.82, .054, .034, .054],
    [-211.98, -493.88, .128, .06, .13], [-211.44, -493.30, .06, .029, .034],
    [-210.56, -495.54, .097, .06, .10], [-210.34, -495.78, .23, .105, .21],
    [-209.87, -496.29, .52, .29, .31], [-209.42, -496.12, .22, .13, .19],
    [-209.60, -496.66, .12, .084, .11], [-209.52, -495.82, .107, .074, .095],
    [-209.22, -496.54, .29, .12, .135], [-209.27, -496.33, .1, .069, .09],
    [-208.91, -496.84, .115, .069, .1], [-208.81, -497.04, .049, .04, .055],
    [-208.37, -497.48, .083, .045, .078], [-208.52, -497.22, .044, .025, .035],
  ];
  const pebbles = [
    // The lip just beyond the wading limit. Short parallel seams of broken
    // bedrock continue below the trough, with clear gaps for the backwash.
    [-216.47, -491.275, .19, .13, .18], [-216.17, -491.23, .17, .094, .15],
    [-215.98, -491.27, .089, .052, .081], [-215.89, -491.22, .044, .037, .07],
    [-215.60, -491.26, .10, .11, .09], [-215.36, -491.295, .21, .125, .16],
    [-215.13, -491.26, .13, .122, .12], [-215.05, -491.42, .10, .077, .104],
    [-214.85, -491.55, .105, .082, .13], [-214.74, -491.64, .06, .051, .11],
    [-214.42, -492.01, .15, .095, .106], [-214.28, -492.18, .084, .061, .078],
  ];
  function place([x, z, w, h, depth], worn) {
    const dx = x - base.x, dz = z - base.z;
    const y = bed(x, z) - .27 * h;
    return [dz * dir.x - dx * dir.y, dx * dir.x + dz * dir.y, y, w, h, depth, worn];
  }
  const rocks = shingleMesh(island.river.fall, material, [
    [19, 0, 0, 5.6, 2.5, 3.7], [23, 4, -0.4, 3, 2, 2.4],
    [-18, 7, -0.5, 3.3, 2, 3], [-16, 10, -0.7, 1.4, 1.4, 1.7],
    ...ribs.map(s => place(s, false)), ...pebbles.map(s => place(s, true)),
  ], true);
  rocks.name = 'cascade-bank-stones';
  group.add(rocks);
  return { group, placed };
}

// The western escarpment is one surface. The worn spurs overlap
// on the face, and the toe, ends and back slope all return into the bank.
function westLedges(terrain, material) {
  const positions = [], colors = [], weather = [], indices = [];
  function vertex(x, y, z, r, g, b, moisture, light, cut) {
    positions.push(x, y, z);
    colors.push(r, g, b, moisture);
    weather.push(light, cut);
    return positions.length / 3 - 1;
  }
  const { smoothstep } = THREE.MathUtils;
  // Centre (z, y), half widths, projection, and the dip of each broken bed.
  const spurs = [
    [-644, 108, 10, 10, 3.1, -0.42], [-630, 104, 13, 7, 3.8, 0.28],
    [-639, 93, 15, 8, 4.2, -0.21], [-624, 84, 11, 12, 3.8, 0.52],
    [-619, 110, 8, 9, 4.6, 0.56], [-610, 97, 13, 12, 3.2, -0.34],
    [-602, 106, 8, 8, 7.1, -0.47], [-596, 94, 10, 10, 4.3, 0.65],
    [-586, 107, 13, 8, 4.2, 0.18], [-590, 80, 14, 10, 3.8, -0.26],
  ];
  // Trace the first rising flank at each station. Sampling the crest from
  // below avoids jumping over the narrow saddle to a higher plateau.
  const rows = 36;
  for (let i = 0; i <= 52; ++i) {
    const z = -654 + 1.5 * i;
    const end = smoothstep(Math.min(z + 654, -576 - z), 0, 7);
    const crown = 112.4 + 1.38 * Math.sin(0.24 * z) + 0.65 * Math.sin(0.72 * z);
    let bank = -212, front;
    for (let j = 0; j <= rows; ++j) {
      const t = j / (rows - 2);
      const y = j <= rows - 2 ? 61 + (crown - 62.2) * t : j === rows - 1 ? crown : 103.5;
      const h = Math.min(y, 109);
      while (bank < -160 && terrain.heightAt(bank, z) < h) bank += 0.25;
      const across = z + 0.26 * y + 1.4 * Math.sin(0.22 * y + 0.16 * z);
      const dip = y - 0.17 * z + 1.3 * Math.sin(0.31 * z + 0.08 * y);
      let relief = 0;
      for (const [cz, cy, width, height, reach, slope] of spurs) {
        const u = (z - cz) / width, v = (y - cy - (z - cz) * slope) / height;
        // A broad exposed plane with a shorter rolled shoulder above it.
        const d = 1 - u * u - v * v * (v > 0 ? 1.5 : 0.82);
        relief = Math.max(relief, reach * smoothstep(d, 0, 0.77));
      }
      const joint = smoothstep(Math.sin(across * 0.72) + 0.39 * Math.cos(dip * 0.48), 0.72, 1.28);
      const chip = Math.sin(across * 1.17) * Math.cos(dip * 1.42);
      const blend = end * smoothstep(y, 61, 76);
      const depth = (6.4 + relief - 0.96 * joint + 0.36 * chip) * blend - 4;
      const x = j === rows ? bank + 5 : j === rows - 1 ? front + 1.52 : bank - depth;
      front = x;
      const green = smoothstep(y, 106, 114) * smoothstep(Math.sin(0.33 * z) + chip * 0.43, 0.12, 0.83);
      const value = (0.31 + 0.024 * Math.sin(dip * 0.42) + 0.018 * chip) * (1 - 0.21 * joint);
      const k = vertex(x, y, z, value * (1 - 0.54 * green), value * 0.82,
        value * (0.61 - 0.38 * green), 0.7 + 0.3 * green, 0.95 - 0.24 * joint, joint * 0.45);
      if (i && j) {
        const a = k - rows - 1;
        indices.push(a - 1, k - 1, a, a, k - 1, k);
      }
    }
  }

  // Scrub grows in drifts on the shoulder. Root each spray in the actual
  // crown vertex. Leave the long bare faces between the drifts open.
  let seed = 3124;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [station, size] of [[9, 1.2], [11, 2.5], [12, 2.0], [13, 1.3], [23, 1.3], [24, 2.9], [25, 2.1], [27, 1.1], [38, 1.5], [39, 1.1]]) {
    const index = 3 * (station * (rows + 1) + rows - 1);
    const [x, y, z] = positions.slice(index, index + 3);
    for (let lobe = 0; lobe < 6; ++lobe) {
      const r = size * Math.sqrt(lobe / 6), angle = 2.4 * lobe;
      const dx = Math.sin(angle) * r * 0.76, dz = Math.cos(angle) * r;
      const h = size * (0.85 - 0.08 * lobe + 0.32 * random());
      const low = vertex(x, y - 0.47, z, 0.033, 0.085, 0.023, 0, 0.48, 0);
      const high = vertex(x + dx, y + h, z + dz, 0.25, 0.40, 0.053, 0, 1, 0);
      for (let j = 0; j < 8; ++j) {
        const a = angle + j * Math.PI / 4, radius = size * (j % 2 ? 0.34 : 0.6);
        const p = vertex(x + dx + Math.sin(a) * radius, y + h * (0.33 + 0.58 * random()),
          z + dz + Math.cos(a) * radius, 0.091, 0.20, 0.03, 0, 0.87, 0);
        const q = j === 7 ? high + 1 : p + 1;
        indices.push(p, q, high, q, p, low);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(weather, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'west-cliff-ledges';
  mesh.userData.walkable = false;
  return mesh;
}

// Individual fractures on either side of the last bend. Coordinates are
// metres along/across the bank from (-157,-429), then half axes and skew.
const BEND_STONE = [
  [4.48, 0.17, 1.44, 0.72, 0.32], [3.29, -0.54, 0.64, 0.36, -0.14],
  [0.04, -0.08, 1.34, 0.77, 0.08], [-1.23, 0.75, 0.91, 0.63, -0.28],
  [0.57, 1.15, 0.69, 0.47, 0.48], [-1.47, -0.23, 0.49, 0.41, 0.29],
  [-4.62, 0.18, 0.82, 0.53, -0.11], [-5.97, -0.05, 1.08, 0.64, 0.24],
  [-6.88, 0.97, 1.01, 0.61, -0.41], [-5.24, 1.23, 0.66, 0.39, 0.18],
  [-15.33, 0.57, 0.87, 0.48, -0.07], [-17.87, 1.21, 1.32, 0.66, 0.17],
  [-19.45, 0.71, 1.03, 0.6, -0.26], [-20.57, 0.99, 0.67, 0.4, 0.23],
  [-3.74, -21.76, 1.34, 0.67, 0.28], [-4.85, -22.43, 0.68, 0.49, -0.28],
  [-6.72, -21.64, 0.72, 0.52, -0.16], [-7.81, -21.78, 1.04, 0.73, 0.35],
  [-32.19, -17.56, 1.27, 0.65, 0.35], [-34.28, -17.16, 1.17, 0.59, -0.12],
  [-35.36, -17.66, 0.81, 0.47, 0.13],
];

// Above 0.5 the broken faces emerge. Sink the margins into the bank.
function bendStoneCover(x, z) {
  if (x < -176 || x > -141 || z < -470 || z > -422) return 0;
  const s = 0.73 * (x + 157) + 0.68 * (z + 429);
  const t = -0.68 * (x + 157) + 0.73 * (z + 429);
  let cover = 0;
  for (const stone of BEND_STONE) {
    const u = (s - stone[0]) / stone[2];
    if (Math.abs(u) > 1.4) continue;
    const v = (t - stone[1] - stone[4] * u) / stone[3];
    if (Math.abs(v) > 1.4) continue;
    // Clip a corner across the grain, then scallop the worn shoulder.
    const edge = Math.max(1.44 * Math.abs(u + 0.17 * v) - 0.45,
      1.48 * Math.abs(v - 0.14 * u) - 0.46, 1.39 * Math.abs(u - 0.54 * v) - 0.41,
      1.12 * Math.abs(u + 0.79 * v) - 0.39);
    const chip = 0.17 * Math.sin(6.2 * s + 2.4 * t) + 0.11 * Math.cos(11.3 * t - 3.7 * s);
    cover = Math.max(cover, 0.5 + 0.83 * (1 - edge + chip));
  }
  return Math.min(1, cover);
}

// Surveyed crossings of the terrain triangles and river ribbon at the
// two exposed corners of this terrace. The second coordinate is the
// distance across the bend in the same local frame as BEND_STONE.
const BEND_EDGE = [
  [-9, -1.55], [-7.5, -1.17], [-6.25, -1.12], [-4.5, -1.11],
  [-3, -0.91], [-2.5, -0.78], [-1.5, -1.08], [-1, -1.31],
  [-0.29, -1.68], [0.33, -1.34], [1, -1.36], [1.83, -1.74],
  [2.57, -1.33], [3.25, -1.30], [4, -1.48], [4.5, -1.16],
];

function bendEdge(s) {
  let k = 1;
  while (s > BEND_EDGE[k][0]) ++k;
  const a = BEND_EDGE[k - 1], b = BEND_EDGE[k];
  return THREE.MathUtils.lerp(a[1], b[1], (s - a[0]) / (b[0] - a[0]));
}

function bendWash(x, z) {
  const s = 0.73 * (x + 157) + 0.68 * (z + 429);
  const t = -0.68 * (x + 157) + 0.73 * (z + 429);
  if (s < -9 || s > 4.5 || t < -2 || t > 0.2) return 0;
  const d = t - bendEdge(s);
  // Sediment settles on the inside of a kink. Leave gaps between pockets.
  const pocket = Math.max(1 - Math.abs(s + 7.18) / 1.63, 1 - Math.abs(s + 5.03) / 1.31,
    1 - Math.abs(s + 2.15) / 0.96, 1 - Math.abs(s + 0.28) / 1.56,
    1 - Math.abs(s - 1.86) / 1.11, 1 - Math.abs(s - 3.7) / 0.71);
  const width = 0.12 + 0.51 * pocket + 0.085 * Math.sin(7.12 * s + 2.3 * t)
    + 0.08 * Math.cos(14.36 * t - 4.8 * s);
  const { smoothstep } = THREE.MathUtils;
  return smoothstep(d, -0.05, 0.13) * (1 - smoothstep(d, width - 0.14, width + 0.12))
    * smoothstep(pocket, 0.02, 0.34);
}

function bendStone(terrain, material) {
  const floor = groundFor((x, z) => terrain.heightAt(x, z), terrain.cell);
  const { smoothstep } = THREE.MathUtils;
  const position = [], color = [], weather = [], indices = [];
  const step = terrain.cell / 12;
  // Subdivide the same alternating triangles as groundFor. Cutting across
  // the other diagonal can lift a sliver of rock above a sharp terrain fold.
  for (const [x0, z0, x1, z1] of [
    [-166, -437, -151, -422], [-176, -446, -166, -437],
    [-152, -453, -141, -444], [-176, -470, -166, -460],
  ]) {
    const cols = Math.ceil((x1 - x0) / step) + 1;
    const rows = Math.ceil((z1 - z0) / step) + 1;
    const cover = new Float32Array(cols * rows);
    const ids = new Int32Array(cover.length).fill(-1);
    function vertex(k) {
      if (ids[k] >= 0) return ids[k];
      const x = x0 + step * (k % cols), z = z0 + step * Math.floor(k / cols);
      const q = bendStoneCover(x, z);
      const wash = smoothstep(bendWash(x, z) - q, -0.18, 0.34);
      const plane = Math.sin(3.2 * x + 1.1 * z) * Math.cos(1.3 * x - 3.1 * z);
      const cut = smoothstep(Math.cos(5.2 * x + 1.8 * z) + 0.31 * plane, 0.90, 1.23);
      const rise = (cover[k] - 0.5) * (0.039 + 0.009 * plane - 0.014 * cut) * (1 - 0.68 * wash);
      const rim = 1 - smoothstep(q, 0.45, 0.91);
      const moss = (1 - 0.82 * wash) * smoothstep(0.63 * Math.sin(2.13 * x - z) + 0.41 * plane + 0.59 * rim, 0.24, 0.92);
      const weathered = (0.194 + 0.044 * plane) * (1 - 0.56 * rim) * (1 - 0.46 * cut);
      const value = THREE.MathUtils.lerp(weathered, 0.104 + 0.041 * plane - 0.029 * cut, wash);
      ids[k] = position.length / 3;
      position.push(x, floor(x, z) + rise, z);
      color.push(value * (0.91 - 0.48 * moss), value * 0.87,
        value * (0.64 - 0.37 * moss), 0.06 + 0.68 * moss);
      weather.push(0.89 - 0.18 * cut - 0.42 * rim, 0.74 * cut);
      return ids[k];
    }
    for (let j = 0; j < rows; ++j) for (let i = 0; i < cols; ++i) {
      const k = j * cols + i, x = x0 + i * step, z = z0 + j * step;
      cover[k] = Math.max(bendStoneCover(x, z), bendWash(x, z));
      if (!i || !j || Math.max(cover[k], cover[k - 1], cover[k - cols], cover[k - cols - 1]) < 0.36) continue;
      const a = vertex(k - cols - 1), b = vertex(k - cols), c = vertex(k - 1), d = vertex(k);
      const ix = Math.floor((x - step / 2) / terrain.cell - 0.5);
      const iz = Math.floor((z - step / 2) / terrain.cell - 0.5);
      if ((ix + iz) & 1) indices.push(a, c, b, b, c, d);
      else indices.push(a, c, d, a, d, b);
    }
  }
  // Fragments of the exposed beds rest against the wet soil, with a few
  // splinters carried out to the shallows. Each tuple gives station, dry
  // offset, length and breadth radii, and rotation in the bedding plane.
  const fragments = [
    [-7.62, 0.31, 0.17, 0.09, 0.36], [-7.29, 0.18, 0.23, 0.11, -0.49],
    [-7.04, 0.47, 0.14, 0.17, -0.18], [-6.88, 0.25, 0.07, 0.05, 0.81],
    [-6.61, 0.87, 0.21, 0.10, 0.22], [-6.19, 1.57, 0.22, 0.15, -0.11],
    [-5.53, 0.09, 0.13, 0.08, 0.37], [-5.28, 0.27, 0.16, 0.11, -0.62],
    [-5.07, 0.14, 0.085, 0.06, 0.05], [-4.92, 0.48, 0.22, 0.17, 0.12],
    [-4.51, 0.54, 0.12, 0.08, 0.61], [-4.15, 1.06, 0.24, 0.15, -0.23],
    [-2.35, 0.23, 0.17, 0.14, 0.31], [-2.12, 0.49, 0.26, 0.14, -0.32],
    [-1.78, 0.33, 0.12, 0.09, 0.90], [-1.72, 0.73, 0.22, 0.11, -0.29],
    [-0.87, 0.39, 0.12, 0.09, -0.36], [-0.49, 0.28, 0.23, 0.13, 0.89],
    [-0.24, 0.42, 0.24, 0.14, -0.18], [-0.12, 0.14, 0.093, 0.073, 0.62],
    [0.12, 0.28, 0.15, 0.09, -0.31], [0.57, 0.65, 0.16, 0.12, 0.71],
    [1.03, 1.82, 0.21, 0.16, 0.33], [1.49, 0.39, 0.12, 0.08, -0.37],
    [1.71, 0.24, 0.19, 0.10, -0.79], [1.95, 0.13, 0.14, 0.09, 0.41],
    [2.08, 0.36, 0.16, 0.15, 0.51], [2.28, 0.24, 0.063, 0.07, -0.72],
  ];
  const contour = [[1, 0.3], [0.63, 0.92], [-0.36, 1], [-0.89, 0.54],
    [-1, -0.41], [-0.34, -0.96], [0.46, -0.86], [0.92, -0.38]];
  for (const [s, depth, rx, rz, yaw] of fragments) {
    const t = bendEdge(s) + depth, ca = Math.cos(yaw), sa = Math.sin(yaw);
    const base = position.length / 3;
    const tone = 0.19 + 0.072 * Math.sin(9.7 * s);
    for (const [u, v] of contour) {
      const chip = 0.95 + 0.14 * Math.sin(15 * s + 4.5 * u - 3.2 * v);
      for (const [scale, lift, shade] of [[1, -0.016, 0.32], [0.89, 0.013, 0.54], [0.63, 0.023, 1]]) {
        const a = s + scale * chip * (ca * u * rx - sa * v * rz);
        const b = t + scale * chip * (sa * u * rx + ca * v * rz);
        const x = -157 + (0.73 * a - 0.68 * b) / 0.9953, z = -429 + (0.68 * a + 0.73 * b) / 0.9953;
        const pigment = tone * shade * chip;
        position.push(x, floor(x, z) + lift + 0.003 * v, z);
        color.push(pigment, pigment * 0.91, pigment * 0.74, 0.05);
        weather.push(0.34 + 0.58 * shade, 1 - shade);
      }
    }
    for (let j = 0; j < contour.length; ++j) {
      const p = base + 3 * j, q = base + 3 * ((j + 1) % contour.length);
      for (let k = 0; k < 2; ++k) {
        const a = p + k, b = q + k;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
      if (j && j < contour.length - 1) indices.push(base + 2, q + 2, p + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(weather, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'river-bend-stone';
  mesh.userData.walkable = false;
  return mesh;
}

export async function addCascadeRocks(island) {
  const loader = new GLTFLoader();
  const [gltf, wall, erosion, karst] = await Promise.all([
    loader.loadAsync(MODEL_URL.href),
    loader.loadAsync(new URL('cascade-gorge.glb', MODEL_URL).href),
    new THREE.TextureLoader().loadAsync(new URL('gorge-erosion.png', MODEL_URL).href),
    new THREE.TextureLoader().loadAsync(new URL('./karst.png', import.meta.url).href),
  ]);
  karst.wrapS = karst.wrapT = THREE.RepeatWrapping;
  karst.anisotropy = 4;
  erosion.anisotropy = 4;
  erosion.flipY = false;
  erosion.wrapS = erosion.wrapT = THREE.RepeatWrapping;
  const gorge = wall.scene.getObjectByName('cascade-gorge');
  if (!gorge?.isMesh || !gorge.geometry.hasAttribute('color') || !gorge.geometry.hasAttribute('uv')) {
    throw new Error('Missing cascade-gorge mesh or bake attributes');
  }
  gorge.material.dispose();
  gorge.material = gorgeMaterial(island, erosion, karst);
  gorge.userData.walkable = false;
  const material = paintMaterial(island, karst);
  const ledgePaint = island.timeOfDay === 'afternoon' ? paintMaterial(island, karst, true) : material;
  const { group, placed } = placeCascadeRocks(island, gltf, gorge, material, ledgePaint);
  riverShingle(island, material);
  const bend = bendStone(island.terrain, gorge.material);
  island.root.add(bend);
  // The western tip lies outside the spray bounds. Cull against its own sphere.
  island.root.add(group, westLedges(island.terrain, gorge.material));
  return { group, bend, shelves: placed.slice(0, CASCADE_ROCK_SHELVES.length), ledge: placed.at(-1) };
}

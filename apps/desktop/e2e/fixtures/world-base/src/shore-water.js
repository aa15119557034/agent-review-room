// One row of gravel accumulated where the shallow shelf meets the trench.
// The shelf turns around the end of the walking strip. Its incident triangles
// stop at z = -491.25 or x = -216.75. The bake uses the same elevations.
export function gravelShelf({ n, cell }) {
  return [
    [-219.75, -489.75, -.87], [-218.25, -491.25, -.82],
    [-216.75, -492.75, -.97], [-215.25, -494.25, -.93],
    [-213.75, -495.75, -.72], [-212.25, -497.25, -.61],
  ].map(([x, z, y]) => {
    const i = x / cell + n / 2 - .5, j = z / cell + n / 2 - .5;
    return [i + n * j, Math.fround(y)];
  });
}

// Local ripples on the sloping shingle. The radial mesh adds them after
// horizontal displacement, in world coordinates, as does foot contact.
const wavelets = [
  [6.6, 4.3, -2.2, 1.00],
  [11.2, -6.8, -3.3, .47],
  [16.7, 11.1, 2.4, .26],
];
const origin = [213.5, 489.0];
const amplitude = .026;

export const shingleDisplacement = /* glsl */`
  vec2 beach = vWorld.xz + vec2(${origin.join(', ')});
  float shallows = 1.0 - smoothstep(4.0, 7.0, length(beach));
  if (shallows > 0.0) {
    float roll = ${wavelets.map(([a, b, w, gain]) =>
      `${gain.toFixed(2)} * sin(dot(beach, vec2(${a}, ${b})) + uTime * ${w})`).join('\n      + ')};
    vWorld.y += ${amplitude} * shallows * roll;
  }`;

export const shingleSlope = /* glsl */`
    vec2 beach = P.xz + vec2(${origin.join(', ')});
    float swash = 1. - smoothstep(4., 7., length(beach));
    vec2 slope = ${wavelets.map(([a,b,w,gain]) =>
      `${gain.toFixed(2)} * vec2(${a}, ${b}) * cos(dot(beach, vec2(${a}, ${b})) + uTime * ${w})`).join('\n      + ')};
    float detail = swash * bankRange * (1. - smoothstep(.025, .10, wbPoolFootprint));
    N = normalize(N - vec3(slope.x, 0., slope.y) * ${amplitude} * detail);`;

// Invert the swell at the feet instead of sampling the undisplaced grid.
// At this sheltered beach the sum of the eight scaled steepnesses is
// below 0.10. Three fixed-point steps put the grid origin within 1 mm.
export function shingleHeight({ uWaveA, uWaveB, uSea }, x, z, time) {
  const scale = .30 * uSea.value;
  let px = x, pz = z, height = 0;
  for (let step = 0; step <= 3; step++) {
    let dx = 0, dz = 0;
    for (let i = 0; i < uWaveA.value.length; i++) {
      const a = uWaveA.value[i], b = uWaveB.value[i];
      const phase = a.z * (a.x * px + a.y * pz) - b.x * time + b.z;
      if (step === 3) height += a.w * scale * Math.sin(phase);
      else {
        const offset = b.y / a.z * scale * Math.cos(phase);
        dx += a.x * offset;
        dz += a.y * offset;
      }
    }
    px = x - dx;
    pz = z - dz;
  }
  const bx = x + origin[0], bz = z + origin[1];
  const t = Math.max(0, Math.min(1, (Math.hypot(bx, bz) - 4) / 3));
  const fade = 1 - t * t * (3 - 2 * t);
  let roll = 0;
  for (const [a, b, w, gain] of wavelets) roll += gain * Math.sin(a * bx + b * bz + w * time);
  return height + amplitude * fade * roll;
}

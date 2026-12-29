import * as THREE from 'three';
import { patchGladeBlades } from './island-ground.js';
import { BEACH_GROUND, CURTAIN_LANDING } from './cascade-mist.js';
import { shingleDisplacement, shingleSlope } from './shore-water.js';
import { Pipeline } from '../upstream/petalwake/src/core/pipeline.js';
import { installAntialias } from './antialias.js';
import { installUpscale, sharpenMips, upscaleWanted } from './upscale.js';
import { distanceToRoom } from './shadow-tint.js';
import { toonEnabled, gradeEnabled, setToonLit } from './toon.js';

// The depth source is the actual displaced terrain colour pass. Sakuragaoka's
// normal override would outline Petalwake's undisplaced tile grid instead.
const OUTLINES = /* glsl */`
uniform sampler2D tWorldDepth;
uniform float uNear, uFar, uReversed, uToon, uHaze;
uniform vec4 uLandHaze;
float wbDepth(vec2 uv) {
  float z = texture(tWorldDepth, uv).r;
  return uNear*uFar / mix(uFar+(uNear-uFar)*z, uNear+(uFar-uNear)*z, uReversed);
}
uniform float uProjScale, uAO;
// Round 24 shadow tint (composite): AO crease tint, split-tone of the dark end.
uniform float uShOn;
uniform vec3 uShAO, uShMul, uShLift, uShRange;
// View-space position from linear depth (uProjScale = focal length in pixels).
vec3 wbPos(vec2 uv) {
  float d = wbDepth(uv);
  return vec3((uv - 0.5)*uRes*d/uProjScale, -d);
}
// Normal from the flatter of each pair of one-pixel differences, so a pixel on a
// silhouette takes its own surface's slope, never the step to the background.
vec3 wbNormal(vec2 uv, vec3 P) {
  vec2 px = 1.0/uRes;
  vec3 r = wbPos(uv + vec2(px.x, 0.0)), l = wbPos(uv - vec2(px.x, 0.0));
  vec3 u = wbPos(uv + vec2(0.0, px.y)), b = wbPos(uv - vec2(0.0, px.y));
  vec3 dx = abs(r.z - P.z) < abs(P.z - l.z) ? r - P : P - l;
  vec3 dy = abs(u.z - P.z) < abs(P.z - b.z) ? u - P : P - b;
  vec3 n = normalize(cross(dx, dy));
  return dot(n, P) > 0.0 ? -n : n;
}
uniform highp sampler2DShadow tStreetShadow;
uniform mat4 uViewToShadow;
uniform float uDusk;
uniform mat4 uViewToStreet;

// The authored gap in wet-road.js is absent from the shadow map.
// Intersect the view ray with its sloping shaft in station space.
float shopShaft(vec3 viewRay, float range) {
  vec3 origin = uViewToStreet[3].xyz - vec3(.05, 0., 22.12);
  vec3 dir = mat3(uViewToStreet) * viewRay;
  vec2 side = vec2(-.3511, .9363);
  float crossRate = dot(dir.xz, side);
  if (abs(crossRate) < .05) return 0.;
  float t = -dot(origin.xz, side) / crossRate;
  vec3 hit = origin + t * dir;
  float along = dot(hit.xz, vec2(.9363, .3511));
  float height = hit.y + .344 * along;
  float width = 1.4 / abs(crossRate);
  float visible = smoothstep(-width, width, t) * smoothstep(-width, width, range - t);
  return visible * smoothstep(.05, .3, abs(crossRate)) * (1. - smoothstep(4., 6., abs(along)))
       * smoothstep(-.8, .35, height) * (1. - smoothstep(1.3, 2.7, height));
}

// Integrate only sunlit air between the eye and the first surface.
// The orthographic light projection makes the step constant in shadow space.
vec3 streetShafts(vec3 viewRay, float range) {
  float span = min(range, 32.);
  vec3 stepDir = mat3(uViewToShadow) * viewRay * (span / 16.);
  float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  vec3 p = uViewToShadow[3].xyz + jitter * stepDir;
  float lit = 0.;
  for (int i = 0; i < 16; ++i) {
    vec3 margin = min(p, 1. - p);
    float coverage = smoothstep(0., .025, min(min(margin.x, margin.y), margin.z));
    lit += coverage * texture(tStreetShadow, p);
    p += stepDir;
  }
  float forward = max(0., -normalize(stepDir).z);
  float air = (lit / 16.) * (span / 32.) * (.085 + .105 * pow(forward, 4.));
  return vec3(1., .56, .235) * (air + .13 * shopShaft(viewRay, range));
}

// Crease AO by distance to the occluding plane. A sample on another surface
// occludes when it rises above the centre's plane (up) and the centre lies in
// front of the sample's own plane; the amount depends only on h, the centre's
// distance to that plane. h does not change with where on the plane a sample
// happens to land, so a wall below a ceiling darkens monotonically with its
// distance to the ceiling, whatever the projected sample radius. (Round 10
// weighted by up and by the sample's distance L; under a grazing ceiling an
// outer tap moves towards the crease as the pixel moves away from it, L shrinks,
// and the weight rose again: the second band on the shop's back wall.)
// A mailbox or hedge standing in front of a wall shows the camera its front
// face; the wall behind it is behind that plane (h < 0) and gets nothing.
float wbAO(vec2 uv, float d0, out vec3 bounce) {
  bounce = vec3(0.);
  if (d0 > 90.0 || d0 >= uFar*0.9) return 1.0;
  const float R = 0.8;
  vec3 P = wbPos(uv), n = wbNormal(uv, P);
  float rpx = clamp(R*uProjScale/d0, 3.0, 48.0), occ = 0.0;
  vec2 edge = 1.5/uRes;
  for (int i = 0; i < 8; i++) {
    float a = float(i)*0.7854 + 0.2;
    vec2 dir = vec2(cos(a), sin(a))/uRes;
    for (int k = 0; k < 2; k++) {
      vec2 s = uv + dir*rpx*(k == 0 ? 0.4 : 0.9);
      if (any(lessThan(s, edge)) || any(greaterThan(s, 1.0 - edge))) continue;
      vec3 S = wbPos(s), v = S - P;
      float L = length(v);
      // The occluder must rise clearly above the centre's plane, by angle and by
      // height: millimetre grout, product faces and panel seams are not creases.
      float rise = dot(n, v);
      float up = smoothstep(0.06, 0.25, rise/max(L, 1e-4))*smoothstep(0.03, 0.12, rise);
      if (up <= 0.0 || L > 2.5*R) continue;
      float h = dot(wbNormal(s, S), P - S);   // centre's height above the sample's plane
      // Diffuse return from visible neighbours facing this surface.
      // Reuse the crease taps and reject backfaces and distant silhouettes.
      if (uDusk > 0. && k == 1 && h > 0.) {
        float facing = clamp(rise * h / max(L * L, .001), 0., 1.);
        bounce += min(texture(tColor, s).rgb, vec3(1.5)) * facing * up * (1. - smoothstep(.5, 1.6, L));
      }
      float near = smoothstep(-0.04, 0.0, h)*(1.0 - smoothstep(0.0, 0.6*R, h));
      // Loose range cut only for occluders far beyond the radius (no effect near a crease).
      occ += up*near*(1.0 - smoothstep(1.5*R, 2.5*R, L));
    }
  }
  // At a crease about half the samples land on the other face with near ~1;
  // 1.4 keeps the deepest corner near 70% before uAO (contact shade, not soot).
  return 1.0 - min(1.0, occ/16.0*1.4)*(1.0 - smoothstep(50.0, 90.0, d0));
}
float wbEdge(vec2 uv) {
  vec2 px = max(1.0, uRes.y/1100.0)/uRes;
  float d0 = wbDepth(uv), dl = wbDepth(uv-vec2(px.x,0.0)), dr = wbDepth(uv+vec2(px.x,0.0));
  float du = wbDepth(uv+vec2(0.0,px.y)), dd = wbDepth(uv-vec2(0.0,px.y));
  float i0 = 1.0/max(d0,0.05);
  float lap = max(abs(1.0/max(dl,0.05)+1.0/max(dr,0.05)-2.0*i0),abs(1.0/max(du,0.05)+1.0/max(dd,0.05)-2.0*i0))/i0;
  float dm = min(min(dl,dr),min(du,dd));
  float edge = max(smoothstep(0.06,0.18,lap),smoothstep(0.10,0.25,(d0-dm)/max(dm,0.05)));
  return edge*(1.0-smoothstep(35.0,190.0,min(d0,dm)));
}
`;
// Round 27 outline (only with ?toon not off): a line on the NEAR side of a depth step, plus faint creases.
// Skips sky, and pixels whose coverage mask (scene alpha, see toon.js) is 0: foliage cut-outs, untextured emissive, unlit.
// Round 19: printed signs / light boxes write mask 1.5 (above 1, so a half-covered edge pixel of foliage can never look like
// one): the line test is unchanged, and the ink of a pixel above 1 is made from the dimmed colour (uLnE).
const LINES = /* glsl */`
uniform float uLnOn, uLnC;
uniform vec4 uLn, uLnS;   // width px / strength / fade near / fade far ; sil lo hi / crease lo hi
uniform vec3 uLnCol, uLnFl;
uniform vec4 uLnF;       // round 17: form on / ink darken / ink saturation / thin-out of the width
uniform vec4 uLnE;       // round 19: sign outline on / emissive ink level / sign step lo hi (metres)
// Coverage above the emissive sign mask (1.5) is a painted tree crown (2.5).
float wbCrownMask(float mask) {
  return step(1.55, mask);
}
float wbLine(vec2 uv, float d0, float mask) {
  if (d0 >= uFar*0.9 || d0 > uLn.w) return 0.0;
  if (mask < 0.95) return 0.0; // resolved MSAA alpha: any masked coverage at the edge pixel (blade tips, canopy cards, glass) skips the line
  float thin = smoothstep(uLn.z, uLn.w, d0);
  vec2 px = max(uLn.x*(uRes.y/1080.0)*(1.0 - uLnF.w*thin), 1.0)/uRes;
  float dl = wbDepth(uv-vec2(px.x,0.0)), dr = wbDepth(uv+vec2(px.x,0.0));
  float du = wbDepth(uv+vec2(0.0,px.y)), dd = wbDepth(uv-vec2(0.0,px.y));
  // Depth step on the near side. The slope of the pixel's own surface (the flatter side) is removed first,
  // so a grazing floor or wall is not a step however far it runs, and a small step can be a line.
  float gx = min(abs(dr-d0), abs(d0-dl)), gy = min(abs(du-d0), abs(d0-dd));
  float sx = max(max(dr, dl) - d0 - gx, 0.0), sy = max(max(du, dd) - d0 - gy, 0.0);
  float sil = smoothstep(uLnS.x, uLnS.y, max(sx, sy)/d0);
  // Crease: curvature of inverse depth, the same four taps (frames, sign edges, step sides)
  float i0 = 1.0/max(d0,0.05);
  float lap = max(abs(1.0/max(dl,0.05)+1.0/max(dr,0.05)-2.0*i0),abs(1.0/max(du,0.05)+1.0/max(dd,0.05)-2.0*i0))/i0;
  // A crease is a bend in continuous depth. Both sides of a real depth step have a huge curvature, but the far side
  // belongs to the line of the near side (and to its mask), so the crease is dropped wherever a neighbour is a step away.
  float jump = max(max(abs(dl-d0), abs(dr-d0)), max(abs(du-d0), abs(dd-d0)))/d0;
  float crown = wbCrownMask(mask);
  float cr = smoothstep(uLnS.z, uLnS.w, lap)*uLnC*(1.0 - smoothstep(0.05, 0.12, jump))*(1.0-crown);
  if (uLnE.x > 0.5 && crown < 0.5) {
    // round 19: on a sign (mask above 1) only a real step in depth is a line: metres, not relative, so a bottle sample,
    // a shelf lip or a poster on the wall inside the sign stays untouched; no creases there either
    float wbS = clamp((mask - 1.0)*2.0, 0.0, 1.0);
    sil *= mix(1.0, smoothstep(uLnE.z, uLnE.w, max(sx, sy)), wbS);
    cr *= 1.0 - wbS;
  }
  // A painted canopy has its own dark rim. Let the resolved coverage
  // taper the ink over its thin sprays, preserving solid architecture.
  float ink = mix(1., .28 + .34 * smoothstep(1.55, 2.5, mask), crown);
  return max(sil, cr)*(1.0 - thin)*ink;
}
`;
const BANDS = /* glsl */`
uniform float uWorldToon;
float wbBand(float n) {
  return n < 0.0 ? 0.0 : (n < 0.12 ? 0.42 : (n < 0.42 ? 0.8 : 1.0));
}
`;

// Round 12 grade: one fixed global curve as the very last colour step (sRGB, after tone mapping, before the dither).
// Parameters live in toon.json ("grade"). Alpha is not touched (the output pass writes alpha 1; the outline mask is read upstream).
const GRADE = /* glsl */`
uniform float uGradeOn;
uniform vec4 uGA, uGB, uGC, uGD, uGE; // pivot contrast floor toe / gain gainLo gainHi knee / cap peakKnee peakCap vibrance / vibPow skinKeep skyKeep skyGain / contrastHi greenCut greenLumaLo greenLumaHi
vec3 wbGrade(vec3 c, float sky) {
  float gain = uGB.x*mix(1.0, uGD.w, sky);
  float Y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float p = uGA.x;
  float Y1 = Y < p ? p*pow(Y/p, uGA.y) : 1.0 - (1.0 - p)*pow((1.0 - Y)/(1.0 - p), uGE.x);
  float Y2 = Y1 + uGA.z*pow(1.0 - Y1, uGA.w);
  float t = clamp((Y2 - uGB.y)/(uGB.z - uGB.y), 0.0, 1.0);
  float Y3 = Y2*(1.0 + gain*t*t*(3.0 - 2.0*t));
  float Y4 = Y3 > uGB.w ? uGB.w + (uGC.x - uGB.w)*(1.0 - exp(-(Y3 - uGB.w)/(uGC.x - uGB.w))) : Y3;
  // Ratio keeps hue and HSV saturation; the deepest darks (no ratio from black) take the lift additively.
  float u = smoothstep(0.0, 0.08, Y);
  c = max(c*(Y4/max(Y, 1e-4))*u + (c + (Y4 - Y))*(1.0 - u), 0.0);
  float pk = max(max(c.r, c.g), c.b);
  float pn = pk > uGC.y ? uGC.y + (uGC.z - uGC.y)*(1.0 - exp(-(pk - uGC.y)/(uGC.z - uGC.y))) : pk;
  c *= pn/max(pk, 1e-4);
  // Vibrance: strongest on weakly coloured pixels, none on near-neutrals (whites must not turn lilac); orange skin-like pixels and the sky keep a share.
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b);
  float S = (mx - mn)/max(mx, 1e-4);
  float hue = c.r >= c.g && c.g >= c.b ? (c.g - c.b)/max(c.r - c.b, 1e-4) : -1.0; // 0..1 = red .. yellow
  float skin = smoothstep(0.12, 0.22, hue)*(1.0 - smoothstep(0.55, 0.70, hue))*smoothstep(0.18, 0.28, S)*(1.0 - smoothstep(0.55, 0.70, S))*smoothstep(0.30, 0.45, mx);
  float amt = uGC.w*smoothstep(0.03, 0.25, S)*pow(1.0 - clamp(S, 0.0, 1.0), uGD.x)*mix(1.0, uGD.y, skin)*mix(1.0, uGD.z, sky);
  // Round 18b: grass and foliage get less vibrance (greenCut = share of the vibrance removed, above 1 it desaturates). Per pixel only, from the pixel's own hue
  // (HSV degrees of the pre-vibrance colour): yellow-green to green, soft edges 68-85 and 140-165, weighted by its own S (near-greys are left alone) and by its luma, so shadowed blades keep their colour and only lit grass is cut (greenLuma lo/hi).
  float Yc = dot(c, vec3(0.2126, 0.7152, 0.0722)); // vibrance keeps this luma
  float gH = 0.0;
  if (mx - mn > 1e-4) {
    if (mx == c.r) gH = (c.g - c.b)/(mx - mn);
    else if (mx == c.g) gH = (c.b - c.r)/(mx - mn) + 2.0;
    else gH = (c.r - c.g)/(mx - mn) + 4.0;
    gH = (gH - 6.0*floor(gH/6.0))*60.0;
  }
  float greenMask = smoothstep(68.0, 85.0, gH)*(1.0 - smoothstep(140.0, 165.0, gH))*smoothstep(0.18, 0.36, S)*smoothstep(uGE.z, uGE.w, Yc);
  amt *= 1.0 - uGE.y*greenMask;
  return clamp(vec3(Yc) + (c - Yc)*(1.0 + amt), 0.0, 1.0);
}
`;

// Town greenery (#254 C15 review): inside the town and a feathered band around it
// the meadow follows the ZZZ rule "muted base, bright accents" - olive, less
// saturated grass and a thinner flower field. The open island keeps its colours.
const TOWN = /* glsl */`
uniform vec4 uTownRect;   // world min.xz, max.xz
uniform vec3 uTownGreen;  // strength, feather start, feather end (metres outside the rect)
float wbTownMask(vec2 xz) {
  vec2 d = max(uTownRect.xy - xz, xz - uTownRect.zw);
  return (1.0 - smoothstep(uTownGreen.y, uTownGreen.z, length(max(d, 0.0)))) * uTownGreen.x;
}
vec3 wbTownGreen(vec3 c, float k) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(c, mix(vec3(l), c, 0.62) * vec3(0.98, 0.95, 0.84) * 0.9, k);
}
`;

function insert(source, needle, replacement, label) {
  if (!source.includes(needle)) throw new Error(`Pinned upstream shader changed: ${label}`);
  return source.replace(needle, replacement);
}

export function createLook(renderer, camera) {
  const pipeline = new Pipeline(renderer);
  const toon = { value: 1 };
  // Empty rect until the town is placed: the mask is zero everywhere.
  const townUniforms = {
    uTownRect: { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) },
    uTownGreen: { value: new THREE.Vector3(1, 12, 55) },
  };
  Object.assign(pipeline.params, {
    blur: 0, rays: 0, distortion: 0, fringe: 0,
    bloom: 0.072, exposure: 1.02, saturation: 1.0, contrast: 1.05, vignette: 0.12,
  });
  // Round 28: the motion-blur pass wrote alpha = 1, which turned the outline coverage mask (scene alpha) off for
  // every blurred pixel. Keep the centre pixel's alpha. Rewritten only with the toon on (round 26 stays as it was).
  if (toonEnabled()) pipeline.blurMat.fragmentShader = insert(pipeline.blurMat.fragmentShader, 'gl_FragColor = vec4(acc / wsum, 1.0);', 'gl_FragColor = vec4(acc / wsum, c0.a);', 'blur keeps coverage mask');
  const mat = pipeline.finalMat;
  const antialias = installAntialias(pipeline);
  if (upscaleWanted()) sharpenMips();
  const upscale = upscaleWanted() ? installUpscale({ pipeline, camera }) : null;
  // Round 24: composite shadow tint fades out while the camera is inside any shop box (see shadow-tint.js).
  let shBase = 0, shBox = null, shFade = 1.5;
  const camIndoor = () => {
    if (!shBox) return 1;
    const p = camera.position;
    let d = Infinity; // distance to the nearest room (0 inside any); weight 1 once the camera is shFade metres outside
    for (const b of shBox) d = Math.min(d, distanceToRoom(b, p));
    return THREE.MathUtils.smoothstep(d, 0, shFade);
  };
  Object.assign(mat.uniforms, {
    uViewToStreet: { value: new THREE.Matrix4() }, uViewToShadow: { value: new THREE.Matrix4() },
    tStreetShadow: { value: null }, uDusk: { value: 0 },
    tWorldDepth: pipeline.uDepth, uNear: { value: camera.near }, uFar: { value: camera.far },
    uProjScale: { value: 1 }, uAO: { value: 0.55 },
    uLandHaze: { value: new THREE.Vector4(.8, .83, .88, .55) },
    uReversed: { value: pipeline.reversed ? 1 : 0 }, uToon: toon, uHaze: { value: 1 },
    uLnOn: { value: 0 }, uLn: { value: new THREE.Vector4() }, uLnS: { value: new THREE.Vector4() }, uLnC: { value: 0 }, uLnCol: { value: new THREE.Vector3() }, uLnF: { value: new THREE.Vector4(0,0,0,0.35) }, uLnFl: { value: new THREE.Vector3() }, uLnE: { value: new THREE.Vector4() },
    uShOn: { value: 0 }, uShAO: { value: new THREE.Vector3(1, 1, 1) }, uShMul: { value: new THREE.Vector3(1, 1, 1) },
    uShLift: { value: new THREE.Vector3() }, uShRange: { value: new THREE.Vector3(0.06, 0.42, 1) },
    uGradeOn: { value: 0 }, uGA: { value: new THREE.Vector4() }, uGB: { value: new THREE.Vector4() }, uGC: { value: new THREE.Vector4() }, uGD: { value: new THREE.Vector4() }, uGE: { value: new THREE.Vector4() },
  });
  mat.fragmentShader = insert(mat.fragmentShader, 'void main(){', `${OUTLINES}\n${LINES}\n${GRADE}\nvoid main(){`, 'composite entry');
  // Restore low-contrast brush marks in the resolved scene. Keep the
  // original colour at silhouettes, deep shadows and emissive cores.
  mat.fragmentShader = insert(mat.fragmentShader, 'vec3 bloom = texture(tBloom, uv).rgb;', `
    if (uToon > 0. && uFringe == 0.) {
      vec2 px = 1. / uRes;
      const vec3 lum = vec3(.2126,.7152,.0722);
      float y = dot(col, lum);
      vec4 sides = vec4(dot(texture(tColor, uv + vec2(px.x,0.)).rgb,lum),
                        dot(texture(tColor, uv - vec2(px.x,0.)).rgb,lum),
                        dot(texture(tColor, uv + vec2(0.,px.y)).rgb,lum),
                        dot(texture(tColor, uv - vec2(0.,px.y)).rgb,lum));
      float lo = min(min(sides.x,sides.y), min(sides.z,sides.w));
      float hi = max(max(sides.x,sides.y), max(sides.z,sides.w));
      float span = max(hi,y) - min(lo,y);
      float weight = smoothstep(.012,.08,y) * (1. - smoothstep(.45,1.05,hi));
      weight *= 1. - smoothstep(.32,.86,span / (.045 + max(y,hi)));
      float detail = (y - dot(sides,vec4(.25))) / (.05 + y);
      // Keep enhancement on broad ink transitions. A one-pixel peak,
      // unlike a slope, turns back on itself along one or both axes.
      vec4 delta = sides - y;
      vec2 bends = max(min(delta.xz, delta.yw), min(-delta.xz, -delta.yw));
      float localPeak = max(bends.x,bends.y) / (.045 + max(hi,y));
      float isolated = smoothstep(.024,.118,localPeak);
      float gain = mix(.44,-.62,isolated);
      col *= 1. + uToon * weight * clamp(gain * detail, -.089, .089);
    }
    vec3 bloom = texture(tBloom, uv).rgb;`, 'surface detail');
  mat.fragmentShader = insert(mat.fragmentShader, 'col *= uExposure;', `
    float wbSurfaceMask = texture(tColor, uv).a;
    float wbCrown = wbCrownMask(wbSurfaceMask);
    // Contact shadows (ZZZ refs: crates, benches, eaves all sit in soft dark creases).
    if (uAO*uToon > 0.0) {
      vec3 bounce;
      float wbA = wbAO(uv, wbDepth(uv), bounce), wbAk = uAO*uToon*mix(1.0, 0.12, wbCrown);
      col += min(col, vec3(.5)) * bounce * (.58 * uDusk * wbAk) * (1. - smoothstep(45., 90., wbDepth(uv)));
      col *= mix(1.0, wbA, wbAk);
      col *= mix(vec3(1.0), uShAO, (1.0 - wbA)*wbAk*uShOn); // creases fall into blue-violet, not grey
    }
    if (uLnOn > 0.5) {
      float wbL27 = wbLine(uv, wbDepth(uv), wbSurfaceMask)*uToon;
      vec3 wbInk = col*uLnCol; // round 27: dark, cool, hand-drawn line in the local colour
      if (uLnF.x > 0.5) {
        // round 17: ink = the local colour, darkened and made more saturated (never black), plus a violet floor
        vec3 wbBase = col;
        if (uLnE.x > 0.5 && wbCrown < 0.5) {
          // round 19: a sign is brighter than 1 (emissive / light box); its ink comes from the colour scaled back to
          // display range and dimmed again, so the line reads as a line and not as a darker glow
          float wbSg = clamp((wbSurfaceMask - 1.0)*2.0, 0.0, 1.0);
          wbBase = mix(col, col/max(max(col.r, max(col.g, col.b)), 1.0)*uLnE.y, wbSg);
        }
        wbInk = wbBase*uLnF.y;
        float wbIl = dot(wbInk, vec3(0.2126, 0.7152, 0.0722));
        wbInk = max(mix(vec3(wbIl), wbInk, uLnF.z), 0.0) + uLnFl;
      }
      col = mix(col, wbInk, wbL27*uLn.y);
    } else {
    float edge = wbEdge(uv)*uToon;
    vec3 line = mix(col*vec3(0.42,0.38,0.50),vec3(0.027,0.020,0.051),0.35);
    col = mix(col,line,edge*0.45); // ZZZ scenes keep only faint silhouettes; strong lines are for characters
    }
    // Anime aerial perspective: distant land fades to a cool sky haze so the
    // island behind the station reads as backdrop. Sky (far plane) and high
    // aerial cameras are left alone.
    float wbD = wbDepth(uv);
    // Atmospheric extinction follows the length of the view ray. A stationary
    // building should keep its tone as a walking camera pans across it.
    vec2 ray = (uv - .5) * uRes / uProjScale;
    float range = wbD * sqrt(1. + dot(ray, ray));
    float land = (1. - step(uFar * .9, wbD)) * uHaze * uToon;
    float wbHaze = (1. - exp(-max(range - 60., 0.) / 750.)) * land;
    // A short, denser layer near the ground separates the first street
    // crossing and tree line from the distance. Preserve luminous signs.
    float hazeY = dot(col, vec3(.2126, .7152, .0722));
    float low = smoothstep(9., 77., range) * (1. - smoothstep(101., 290., range));
    float scatter = .094 * low * land * (1. - smoothstep(.28, .88, hazeY));
    vec3 air = uLandHaze.rgb * max(hazeY * 1.15, uLandHaze.a);
    col = mix(col, air, .68 * wbHaze);
    col = mix(col, air * vec3(.68, .78, .95), scatter);
    if (uDusk > 0. && land > 0.) {
      vec3 shafts = streetShafts(normalize(vec3(ray, -1.)), range);
      col += (shafts * (1. - smoothstep(.18, .9, hazeY)) + .24 * bloom) * uDusk * land;
    }
    col *= uExposure;`, 'outline stage');
  // Station soft clip below the knee keeps anime mid-tones bright and saturated;
  // ACES stays for the high aerial view (whole-island HDR) and the toon-off comparison.
  mat.fragmentShader = insert(mat.fragmentShader, 'col = acesFilm(col * 0.92);', `
    // Shoulder on the brightest channel so sunlit flower fields keep their hue.
    float wbPeak = max(max(col.r, col.g), max(col.b, 1e-4));
    float wbClip = min(wbPeak, 0.72) + 0.28 * (1.0 - exp(-max(wbPeak - 0.72, 0.0) / 0.28));
    col = mix(acesFilm(col * 0.92), col * (wbClip / wbPeak), uToon * uHaze);`, 'tone curve');
  // Upstream contrast pivots at 0.5 in linear light, so with 1.05 everything
  // below ~0.024 goes negative and clamps to black (#254: shutters, dark PBR).
  // Keep the curve above x0 and replace the bottom with a power toe that meets it
  // in value and slope: true black stays black, dark detail keeps its ratios.
  mat.fragmentShader = insert(mat.fragmentShader, 'col = (col - 0.5) * uContrast + 0.5;', `
    const float wbX0 = 0.12;
    float wbY0 = max((wbX0 - 0.5)*uContrast + 0.5, 1e-3);
    float wbP = uContrast*wbX0/wbY0;
    vec3 wbToe = wbY0*pow(max(col, 0.0)/wbX0, vec3(wbP));
    col = mix(wbToe, (col - 0.5)*uContrast + 0.5, step(wbX0, col));`, 'contrast toe');
  mat.fragmentShader = insert(mat.fragmentShader, 'col = clamp(col, 0.0, 1.0);', `
    // ZZZ grade (#252 breakdown): muted base, punchy accents; cool shadows that
    // keep their detail, warm highlights.
    float wbL = dot(col, vec3(0.2126,0.7152,0.0722));
    float wbChroma = max(max(col.r,col.g),col.b) - min(min(col.r,col.g),col.b);
    float wbSky = step(uFar*0.9, wbDepth(uv)) * uHaze;
    // Saturated paint already carries its own colour. Avoid clipping individual
    // channels before the display grade, especially red tile and yellow brass.
    col = mix(col, mix(vec3(wbL), col, 0.91 + 0.12*smoothstep(0.08, 0.45, wbChroma)), uToon*(1.0-wbSky));
    // ZZZ skies are hazy and pale behind the city (refs 1, 5, 7).
    col = mix(col, mix(vec3(wbL), col, 0.86) + 0.022, wbSky*uToon);
    col = mix(col, col*vec3(0.92,0.98,1.07), (1.0-smoothstep(0.10,0.50,wbL))*0.6*uToon);
    col += vec3(0.035,0.016,-0.022)*smoothstep(0.50,1.0,wbL)*uToon;
    col = mix(col, col*1.04+0.012, (1.0-smoothstep(0.0,0.25,wbL))*uToon);
    {
      // Round 24: dark end goes cool blue-violet and is lifted by the sky, sky pixels and bright lights untouched.
      float wbSh = (1.0 - smoothstep(uShRange.x, uShRange.y, wbL))*uShRange.z*uShOn*uToon*(1.0 - wbSky);
      col = mix(col, col*uShMul + uShLift, wbSh);
    }
    // Separate street lettering and paving tones while retaining ink, sky and lamp cores.
    if (uLnOn * uToon > 0.0) {
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float peak = max(col.r, max(col.g, col.b));
      float midtones = smoothstep(0.035, 0.32, luma) * (1.0 - smoothstep(0.58, 1.0, peak));
      float ink = 1.0 - smoothstep(0.025, 0.105, luma);
      vec3 streetColor = col * (1.0 + 0.31 * midtones - 0.075 * ink);
      streetColor *= mix(vec3(1.0), vec3(1.055, 1.036, 0.974), 1.0 - smoothstep(0.12, 0.57, luma));
      col = mix(col, streetColor, (1.0 - wbSky) * uHaze);
    }
    col = clamp(col, 0.0, 1.0);`, 'purple shadows');

  // Round 12: last step before the dither, after toSRGB. Left out of the shader with ?grade=off.
  if (gradeEnabled()) {
    mat.fragmentShader = insert(mat.fragmentShader, 'col = toSRGB(col);', `col = toSRGB(col);
    if (uGradeOn > 0.5) col = wbGrade(col, wbSky);`, 'grade stage');
  }

  function applyCascade(island, ground, water, { shelves, ledge }) {
    // Reuse the terrain's actual shadow fill, including ?shadowtint=off.
    const bankLight = ground.fragmentShader.match(/vec3 col = m\.c \* (\(uSunColor \* dif \* sh \+ amb[^;]*\));/);
    if (!bankLight) throw new Error('Pinned terrain lighting changed at the shingle');
    // Keep the buried shingle in register as the water moves across it.
    const beach = `float shingle(vec2 p, vec2 dx, vec2 dy) {
  mat2 tilt = mat2(.47, .18, -.18, .47);
  vec2 uv = tilt * (p + vec2(213.5, 489.0));
  return textureGrad(uMatN, vec3(uv, 5.), tilt * dx, tilt * dy).a;
}
// The filtered shingle mask follows each pebble under the advancing
// film. Keep the mean pigment neutral as the gaps merge in lower mips.
vec3 shingleGrain(float h) {
  float gap = 1. - smoothstep(.18, .395, h);
  float chip = smoothstep(.46, .69, h);
  return vec3(1.) - vec3(.21,.175,.125) * gap + vec3(.15,.139,.121) * chip;
}
vec3 bankPigment(vec3 P, float stone, vec4 nzA, vec4 nzC, out float reach) {
  float chip = mix(.48, stone, .53 + .23 * smoothstep(.31, .64, nzC.g));
  // Water drains along the strike of the gravel bar. Wet streaks extend
  // inland from the tide line, separated by exposed warm sand.
  vec2 bar = P.xz + vec2(211.22, 494.87);
  float along = dot(bar, vec2(.613, -.790));
  float inland = dot(bar, vec2(.790, .613));
  reach = 1. - smoothstep(5.6, 8.5, abs(along));
  reach *= 1. - smoothstep(.85, 2.6, abs(inland));
  float trace = .56 * nzC.r + .28 * nzA.g + .16 * chip - .5;
  float soak = 1. - smoothstep(.04, .19, P.y + .105 * inland + .51 * trace);
  float dry = smoothstep(.05, .53, P.y + .18 * (nzC.r - .5));
  vec3 pigment = mix(vec3(.073,.079,.089), vec3(.267,.218,.167), smoothstep(.29, .72, chip));
  pigment *= mix(vec3(.73,.88,.95), vec3(1.26,1.19,1.09), dry) * (.62 + .81 * chip);
  vec3 gravel = mix(vec3(.055, .063, .082), vec3(.275, .243, .201), smoothstep(.30, .66, chip));
  gravel *= mix(vec3(1.19, 1.08, .96), vec3(.54, .83, 1.06), soak);
  pigment = mix(pigment, gravel * (.78 + .49 * chip), reach * .89) * shingleGrain(stone);
  return pigment;
}
float bankShade(vec2 p, vec2 dx, vec2 dy, float shorePaint) {
  vec2 bankUV = (p + vec2(219., 503.)) / 16.;
  float bound = max(abs(bankUV.x - .5), abs(bankUV.y - .5));
  if (bound < .47) {
    float occlusion = textureGrad(uMatN, vec3(bankUV, 6.), dx / 16., dy / 16.).a;
    return 1. - .87 * shorePaint * min(1., 1.54 * occlusion) * (1. - smoothstep(.42, .47, bound));
  }
  return 1.;
}`;
    water.vertexShader = insert(water.vertexShader, 'vXZ0 = xz;', shingleDisplacement + '\n  vXZ0 = xz;', 'shingle wavelets');
    const afternoon = island.timeOfDay === 'afternoon';
    const night = island.timeOfDay === 'night';
    const stoneBands = (afternoon
      ? [[0.132, 0.114, 0.094], [0.161, 0.137, 0.109], [0.192, 0.161, 0.124], [0.225, 0.190, 0.144]]
      : [[0.186, 0.165, 0.153], [0.254, 0.232, 0.202], [0.341, 0.311, 0.262], [0.404, 0.365, 0.305]])
      .map(rgb => `vec3(${rgb.join(', ')})`);
    ground.uniforms.uCascadeFoot = { value: new THREE.Vector2(island.river.fall.base.x, island.river.fall.base.z) };
    ground.uniforms.uCascadeLedge = { value: new THREE.Vector3(...ledge.world) };
    ground.uniforms.uCascadeLedgeTangent = { value: new THREE.Vector2(ledge.outward[1], -ledge.outward[0]) };
    ground.fragmentShader = insert(ground.fragmentShader, 'void main(){',
      beach + '\nuniform vec2 uCascadeFoot;\nuniform vec3 uCascadeLedge;\nuniform vec2 uCascadeLedgeTangent;\nuniform float uCascadeLod;\nvoid main(){', 'cascade rock entry');
    ground.fragmentShader = insert(ground.fragmentShader, 'float pebW = lowW * smoothstep(0.25, 0.6, cliffy);',
      `float pebW = lowW * smoothstep(0.25, 0.6, cliffy);
  float gorge = (1.0 - smoothstep(55.0, 145.0, distance(P.xz, uCascadeFoot))) * uCascadeLod;`, 'cascade terrain region');
    ground.fragmentShader = insert(ground.fragmentShader, 'ms.r = mix(0.55, 0.12, wetLine);',
      `ms.r = mix(0.55, 0.12, wetLine);
    if (gorge > 0.0){
      float gravelMix = 0.66 * nzA.g + 0.34 * nzB.r;
      vec3 chips = mix(vec3(0.139, 0.119, 0.100), vec3(0.225, 0.195, 0.157), smoothstep(0.34, 0.47, gravelMix));
      chips = mix(chips, vec3(0.32, 0.28, 0.23), smoothstep(0.56, 0.65, gravelMix));
      chips *= mix(0.92, 1.07, ms.h);
      float wash = 1.0 - smoothstep(.03, .34, P.y + .24 * (gravelMix - .5));
      float damp = max(wetLine, wash * (1.0 - smoothstep(3.0, 8.0, dist)));
      ms.c = mix(ms.c, chips * mix(1.0, .64, damp) * mix(vec3(1.0), vec3(.59,.86,.99), wash * (1.0 - smoothstep(3.0, 8.0, dist))), gorge * 0.94);
      ms.n *= 1.0 - gorge * 0.87;
      ms.r = mix(ms.r, 0.76, gorge);
    }`, 'cascade bank gravel');
    ground.fragmentShader = insert(ground.fragmentShader, 'vec3 Nw;', `
  float shorePaint = gorge * lowW * (1.0 - smoothstep(4.0, 14.0, dist));
  if (shorePaint > 0.) {
    float reach;
    vec3 pigment = bankPigment(P, shingle(P.xz, dPx.xz, dPy.xz), nzA, nzC, reach);
    // The height-field normal includes the submerged cliff one cell beyond
    // the shingle. The flat lip itself must not switch to the cliff material.
    vec3 facet = normalize(cross(dPx, dPy));
    float shelf = min(length(P.xz + vec2(214., 490.)), length(P.xz + vec2(220., 488.)) + 1.6);
    float beachLip = (1. - smoothstep(3.8, 6.6, shelf))
                   * (1. - smoothstep(.34, .89, abs(P.y))) * smoothstep(.64, .92, abs(facet.y));
    beachLip *= shorePaint * smoothstep(.045, .24, slope);
    rockW *= 1. - beachLip;
    N = normalize(mix(N, facet * sign(facet.y), beachLip * .88));
    m.c = mix(m.c, pigment, shorePaint * (.70 + .13 * reach));
    m.c *= bankShade(P.xz, dPx.xz, dPy.xz, shorePaint);
    m.r = mix(m.r, .84, shorePaint);
    m.n *= 1.0 - shorePaint * .79;
  }
  vec3 Nw;`, 'cascade exposed gravel');
    ground.fragmentShader = insert(ground.fragmentShader, 'rockAmt = hblend(rockW, m.h, rh, 0.9);', `
    // The near path looks past the cascade's radial fade onto this west
    // face. Confine the rock treatment to that wall, below the grass rim.
    float westWall = smoothstep(30., 53., P.y) * smoothstep(.27, .52, slope)
      * (1. - smoothstep(18., 36., abs(P.x + 189.)))
      * smoothstep(-684., -651., P.z) * (1. - smoothstep(-587., -548., P.z));
    gorge = max(gorge, westWall * uCascadeLod);
    if (gorge > 0.0){
      // A skewed fracture field in cliff space. Vary both dip and slab
      // length, so joints expire locally instead of tracing elevation.
      vec2 radial = P.xz - uCascadeFoot;
      vec2 faceUv = vec2(radial.x - radial.y * 0.54 + P.y * 0.19, P.y + radial.y * 0.43);
      faceUv += (ntex(faceUv * 1.5).rg - 0.5) * 4.0;
      vec2 fault = faceUv / vec2(11.5, 18.0);
      float nearest = 20.0, second = 20.0;
      vec2 key = vec2(0.0);
      for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) {
        vec2 cell = floor(fault) + vec2(float(i), float(j));
        vec2 delta = cell + 0.14 + 0.72 * hash22(cell) - fault;
        float d = dot(delta, delta);
        if (d < nearest) {
          second = nearest;
          nearest = d;
          key = cell;
        } else second = min(second, d);
      }
      float joint = second - nearest;
      float slab = hash12(key + 7.1);
      vec3 stone = mix(${stoneBands[0]}, ${stoneBands[1]}, smoothstep(0.14, 0.34, slab));
      stone = mix(stone, ${stoneBands[2]}, smoothstep(0.46, 0.64, slab));
      stone = mix(stone, ${stoneBands[3]}, smoothstep(0.75, 0.93, slab));
      vec2 rockVein = ntex(faceUv * 4.5).ba;
      float fracture = rockVein.x * 0.65 + ntex(faceUv * 16.0).g * 0.35;
      float seam = (1.0 - smoothstep(0.008, 0.066, joint)) * smoothstep(0.41, 0.68, fracture);
      stone *= (0.83 + 0.15 * smoothstep(0.35, 0.51, fracture) + 0.15 * smoothstep(0.53, 0.62, rockVein.y)) * (1.0 - 0.27 * seam);
      stone *= mix(vec3(0.65, 0.78, 0.88), vec3(1.11, 1.01, 0.90), smoothstep(3.0, 75.0, P.y));
      vec2 facet = hash22(key + 15.4) - 0.5;
      vec3 wallNormal = normalize(N + vec3(facet.x, facet.y, -facet.x * 0.54) * 0.39);
      stone = mix(stone, stone * vec3(0.48, 0.54, 0.56), tide * 0.63);
      stone = mix(stone, vec3(0.16, 0.20, 0.086), moss * 0.58);
      if (westWall > 0.) {
        // Broad dipping beds die out along the wall. The chipped upper
        // face receives the sun and the undercut retains cool sky light.
        mat2 dip = mat2(1., .17, -.18, 1.);
        vec2 bedUv = dip * vec2(P.z + 610., P.y) + vec2(.31, -.23) * (P.x + 189.);
        vec2 scale = vec2(1.06, 2.73) / 256.;
        vec2 dx = (dip * dPx.zy + vec2(.31, -.23) * dPx.x) * scale;
        vec2 dy = (dip * dPy.zy + vec2(.31, -.23) * dPy.x) * scale;
        vec4 beds = textureGrad(uNoiseTex, bedUv * scale, dx, dy);
        vec4 chips = textureGrad(uNoiseTex, bedUv * scale * 4.2 + .017 * beds.rb, dx * 4.2, dy * 4.2);
        float split = beds.r - .5 + .22 * (beds.g - .5) + .12 * (chips.a - .5);
        float broken = smoothstep(.30, .56, .71 * beds.b + .29 * chips.r);
        float cut = (1. - smoothstep(.006, .042, abs(split))) * broken;
        float lip = smoothstep(.004, .043, split) * (1. - smoothstep(.048, .125, split)) * broken;
        float plane = smoothstep(.39, .55, beds.a + .19 * (chips.g - .5));
        vec3 face = stone * mix(vec3(.80,.82,.88), vec3(1.12,1.05,.94), plane);
        face *= 1. + .17 * lip - .39 * cut;
        float soil = smoothstep(.49, .62, .61 * beds.g + .39 * chips.b)
                   * smoothstep(.18, .52, N.y + .38 * lip) * smoothstep(73., 109., P.y);
        face = mix(face, vec3(.107,.146,.054), soil * .86);
        stone = mix(stone, face, westWall);
        vec3 relief = vec3(.0, .33 * lip - .23 * cut + .18 * (plane - .5), .35 * (beds.b - .5));
        wallNormal = normalize(wallNormal + westWall * relief);
        seam = max(seam, westWall * cut);
      }
      // On a falling tide the narrow cut face behind the pebbles is exposed.
      // Project wet grit onto that face rather than stretching the top UVs.
      float cutBank = shorePaint * (1. - smoothstep(.35, 1.15, abs(P.y)))
                    * (1. - smoothstep(3.3, 6.6, length(P.xz + vec2(214., 490.))));
      if (cutBank > .0) {
        vec2 grain = vec2(P.x - .47 * P.z, P.y + .28 * P.z);
        float chip = shingle(grain, vec2(dPx.x - .47 * dPx.z, dPx.y + .28 * dPx.z),
                                    vec2(dPy.x - .47 * dPy.z, dPy.y + .28 * dPy.z));
        vec3 damp = mix(vec3(.037,.049,.059), vec3(.176,.158,.128), smoothstep(.21,.81,chip));
        stone = mix(stone, damp * (.59 + .8 * chip), cutBank);
      }
      rc = mix(rc, stone, gorge);
      rh = mix(rh, 0.70 - 0.28 * seam, gorge);
      rr = mix(rr, mix(0.84, 0.52, tide), gorge);
      rn = normalize(mix(rn, wallNormal, gorge * 0.96));
    }
    rockAmt = hblend(rockW, m.h, rh, 0.9);`, 'cascade warm stone faces');
    ground.fragmentShader = insert(ground.fragmentShader, 'dif = mix(dif, floor(dif * 3.0 + 0.5) / 3.0, uWorldToon);',
      'dif = mix(dif, floor(dif * 3.0 + 0.5) / 3.0, uWorldToon * (1.0 - 0.68 * gorge * rockAmt));', 'cascade cliff lighting');
    // The station's live shadow camera does not reach this gorge. Keep the
    // contact shadow just under the ledge, aligned with the bed.
    ground.fragmentShader = insert(ground.fragmentShader,
      'float sh = shadowBaked * cs * riderShadow(P) * sceneryShadow;', `float sh = shadowBaked * cs * riderShadow(P) * sceneryShadow;
  if (gorge > 0.0){
    vec3 above = uCascadeLedge - P;
    float along = dot(above.xz, uCascadeLedgeTangent);
    float depth = dot(above.xz, vec2(-uCascadeLedgeTangent.y, uCascadeLedgeTangent.x));
    float shade = (1.0 - smoothstep(2.5, 5.8, abs(along))) * (1.0 - smoothstep(1.4, 3.7, abs(depth)));
    shade *= smoothstep(-0.1, 0.32, above.y) * (1.0 - smoothstep(0.52, 1.22, above.y));
    sh *= 1.0 - shade * rockAmt * 0.36;
  }`, 'cascade ledge contact light');
    ground.fragmentShader = insert(ground.fragmentShader, 'vec3 col = m.c * (uSunColor * dif * sh + amb',
      `${afternoon || night ? '' : 'amb += shorePaint * vec3(.065, .077, .10);'}
  amb *= mix(vec3(1.0), vec3(0.80, 0.87, 1.12), gorge * rockAmt * (1.0 - smoothstep(0.12, 0.56, dif * sh)));
  vec3 col = m.c * (uSunColor * dif * sh + amb`, 'cascade cool shadow');
    ground.needsUpdate = true;

    const { impact, dir } = island.river.fall;
    island.river.material.uniforms.uRiverExposure.value = afternoon ? 0.67 : 1;
    island.river.fallMat.uniforms.uFallExposure.value = afternoon ? 0.50 : night ? 3.5 : 1;
    {
      const fall = island.river.fallMat;
      // Bend the front and rear folds in opposite directions. The continuous
      // bank coordinate keeps the joined vertices coincident across channels.
      const bank = 'varying float vBank;';
      const section = bank + '\nvarying float vBend;\nvarying float vLipY;';
      fall.vertexShader = insert(fall.vertexShader, bank, section, 'fall bend out');
      fall.fragmentShader = insert(fall.fragmentShader, bank, section + '\nuniform vec2 uFlowDir;', 'fall bend in');
      fall.vertexShader = insert(fall.vertexShader, 'float d = distance(position, cameraPosition);', `
  float fallTime = aFall.y - uTime;
  float spread = smoothstep(.9, 6.6, position.y) * (1. - smoothstep(7., 24., position.y));
  float bendPhase = 2.85 * aBank + .095 * (position.y - 6.) + .24 * sin(16. * fallTime + 1.75 * aBank);
  vBend = mix(cos(bendPhase), .16, smoothstep(4.56, 5.14, abs(aBank)));
  vWorld.xz += uFlowDir * spread * (.23 + .84 * vBend + .12 * sin(31. * fallTime + 1.5 * aBank));
  // Fold the narrow outer tongue back into the spray. Keep the two
  // halves connected all the way down, including at the thinnest point.
  float returnFlow = (1. - smoothstep(.19, .26, aFilament.w)) * max(aFilament.y, 0.);
  float plume = smoothstep(1., 3.4, position.y) * (1. - smoothstep(6.8, 13., position.y));
  vWorld.xz += uFlowDir * returnFlow * plume * (.68 + .09 * sin(17. * fallTime));
  // A low, rolling shoulder under the falling sheet. Use the same bank
  // coordinate for both sides of each seam and leave the contact fixed.
  float curl = 2.04 + .54 * sin(3.77 * aBank + .55 * sin(uTime * 2.4 + aBank))
              + .24 * cos(7.82 * aBank - 2.36 * uTime) + .18 * sin(uTime * 4.2 + 2.1 * aBank);
  float lipY = position.y - curl;
  // A fixed onset across the entire width makes a horizontal hinge in the
  // sheet. Scale the rounded profile by the local height of each shoulder.
  float shoulder = lipY / curl;
  float roller = max(0., 1. - shoulder * shoulder);
  vWorld.xz += uFlowDir * roller * roller * (.205 + .095 * vBend) * (1. - max(aFilament.y, 0.));
  vLipY = lipY;
  float d = distance(position, cameraPosition);`, 'fall shoulder');
      // Shorter packets pass across several channels at the speed of the
      // accelerating sheet. Sample before edge discard for stable mip levels.
      const flow = 'float travel = t - uTime;';
      fall.fragmentShader = insert(fall.fragmentShader, flow, flow + `
  vec2 front = ntex(vec2(14. * vBank + 3.1 * vBend, 463. * travel + 5.5 * vBend)).rg;
  // Small pieces of broken sky. Anchor broad gaps to the curled face;
  // within them individual streaks move with the accelerating water.
  vec2 facetUV = vec2(31. * vBank, 17. * vWorld.y);
  vec2 pieces = ntex(facetUV + 4.8 * front + vec2(6., 1.5) * vBend).gr;
  vec2 pen = ntex(vec2(74. * vBank + 3.4 * vBend + 1.8 * front.r, 116. * travel + 3.7 * front.g)).br;
  // The streamline coordinate crosses the joints between channel meshes.
  // Travel is the parcel's time of flight, so thin striations lengthen as
  // the sheet accelerates. Sample before the frayed edge discards pixels.
  vec2 track = vec2(386. * vBank + 9. * vBend + 13. * front.g, 593. * travel);
  vec3 filament = ntex(track + vec2(8. * pen.g, 12. * front.x)).rgb;
  float streakWidth = fwidth(track.x);
  // Fine rivulets stretch along a parcel's path. Keep the transverse
  // oscillation slow enough for a narrow thread to stay in view.
  vec2 spin = vec2(1140. * vBank + 39. * pen.g + 26. * front.r, 628. * travel + 19. * pen.r);
  vec3 stream = ntex(spin).gbr;
  vec2 beads = ntex(spin * vec2(.58, 4.35) + 19. * stream.rg).ga;
  float blur = smoothstep(6., 21., fwidth(spin.x));
  vec3 faceN = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float glance = 1. - abs(dot(faceN, normalize(cameraPosition - vWorld)));`, 'fall packets');
      // Thin only the exposed edge of a detached stream. Both faces of
      // the rounded jet share q, so the neck does not unzip its seam.
      const frill = 'edge += roll * (0.14 + 0.81 * (fray - 0.49));';
      fall.fragmentShader = insert(fall.fragmentShader, frill, frill + `
  float jet = opening * smoothstep(3.55, 4.82, abs(vBank)) * smoothstep(1., 3.5, vWorld.y)
              * (1. - smoothstep(6.5, 11., vWorld.y));
  float narrow = smoothstep(.37, .65, front.x * .77 + folds.y * .23);
  edge += jet * smoothstep(.14, .89, abs(q)) * (.34 * narrow + .23 * (bubbles.x - .42));`, 'fall exposed frill');
      const toe = 'veil = mix(veil, vec3(0.135, 0.51, 0.65), roll);';
      fall.fragmentShader = insert(fall.fragmentShader, toe, `
  // Compose a light-facing shelf, a broken cyan lip and a darker hanging
  // face. All three use flight time, including the thin exposed jets.
  float apronY = vWorld.y + 1.09 * vBend + 4.3 * (front.x - .5) + 1.43 * (folds.g - .5) + 1.76 * (pen.g - .5);
  float crossFlow = smoothstep(.65, 2.9, vWorld.y) * (1. - smoothstep(12., 23., vWorld.y));
  // A fold catches the sky before its neighbour. Break the lower boundary
  // with short packets in flight time, avoiding a level dark stripe.
  float swell = .54 * front.x + .29 * folds.y + .17 * pen.g;
  float shoulder = apronY + 1.42 * sin(1.95 * vBank + 3.8 * (swell - .5))
                   + 3.4 * (front.y - .5) + .9 * vBend;
  float faceLit = smoothstep(3.74, 4.55, shoulder);
  float hook = 1. - smoothstep(.07, .42, abs(shoulder - 4.55));
  float foamCell = .47 * front.y + .16 * folds.x + .09 * bubbles.x + .10 * wash.g + .18 * pen.r + .053 * vBend;
  float ridge = smoothstep(.464, .497, foamCell);
  float shelfPatch = smoothstep(.545, .577, foamCell);
  float poolSide = smoothstep(.424, .49, .45 * front.y + .23 * folds.y + .22 * pen.r + .10 * wash.g);
  vec3 recess = mix(vec3(.013,.131,.263), vec3(.042,.288,.421), poolSide);
  float bubbleLight = smoothstep(.49, .54, .44 * pen.r + .33 * pockets + .23 * front.x);
  recess = mix(recess, vec3(.116,.423,.597), bubbleLight * (.32 + .51 * poolSide));
  vec3 crestFace = mix(vec3(.048,.345,.503), vec3(.177,.532,.661), ridge);
  vec3 faceBlue = mix(recess, crestFace, faceLit);
  faceBlue = mix(faceBlue, vec3(.30,.645,.726), (.58 * shelfPatch + .40 * hook) * faceLit);
  veil = mix(veil, faceBlue, crossFlow * (.76 + .105 * faceLit));
  // Tapered strokes split the reflected sky into flowing strands. Keep
  // their width in bank coordinates across the front and rear folds.
  float fork = .57 * pen.r + .26 * pen.g + .09 * ribbons.y + .08 * front.x;
  float dash = smoothstep(.545, .57, fork + .035 * (front.g - .5));
  float chalk = smoothstep(.591, .645, fork) * smoothstep(.3, .53, .58 * pen.g + .42 * folds.y);
  float streakMask = smoothstep(.1, .47, k) * smoothstep(1., 4.7, vWorld.y);
  float cobalt = smoothstep(.407, .49, .44 * wash.r + .18 * front.g + .22 * pen.g + .16 * mass + .077 * vBend);
  vec3 sky = mix(vec3(.024,.206,.337), vec3(.132,.467,.621), cobalt);
  float upper = streakMask * (1. - crossFlow);
  veil = mix(veil, sky, .52 * upper);
  float rimLight = smoothstep(.562, .599, foamCell) * smoothstep(.38, .57, pockets);
  float flake = smoothstep(.592, .653, .63 * front.x + .25 * pockets + .12 * bubbles.y);
  float reflected = max(.77 * rimLight * faceLit, .61 * flake);
  float glazing = crossFlow * (.89 - .34 * opening) + .52 * upper;
  white = mix(white, reflected * (.58 + .42 * faceLit), glazing);
  veil = mix(veil, vec3(.203,.531,.694), .42 * dash * streakMask);
  white = max(white, streakMask * max(.86 * chalk, dash * (.22 + .34 * shelfPatch)));
  white = max(white, crossFlow * hook * smoothstep(.46, .555, foamCell) * .54);
  // Suspended air joins neighbouring folds only where the sheet is thick.
  float laceBand = smoothstep(.517, .577, .50 * front.g + .26 * pen.g + .24 * bubbles.x);
  float splashFace = crossFlow * smoothstep(1.35, 2.82, vWorld.y) * (1. - .7 * opening);
  white = max(white, splashFace * laceBand * (.19 + .48 * bubbleLight));
  float planeMask = smoothstep(.48,.532, .54 * pieces.r + .22 * pieces.g + .24 * front.x);
  float skyShard = smoothstep(.503,.548, .49 * pieces.g + .30 * folds.g + .21 * front.r);
  float mistEdge = smoothstep(.48,.532, .60 * pen.g + .27 * ribbons.g + .13 * pockets);
  vec3 shardBlue = mix(vec3(.028,.216,.37),vec3(.146,.496,.63),skyShard);
  float fractured = smoothstep(1.45, 3.75, vWorld.y) * (1. - smoothstep(13., 21., vWorld.y))
                  * (.18 + .58 * planeMask) * detail * (1. - .31 * opening);
  veil = mix(veil, shardBlue, fractured);
  white = max(white, fractured * (.17 + .71 * skyShard) * mistEdge);
  // Shorter flecks on exposed edges preserve the return behind the sheet.
  white = max(white, .65 * jet * smoothstep(.56,.63,pockets) * (.42 + .58 * margin));
  // The solid waves on the pool cast cool light onto the folded face.
  float waveY = vLipY + .48 * (front.g - .5) + .35 * (pockets - .5);
  float cover = smoothstep(-1.95, -.38, waveY) * (1. - smoothstep(.06, 1.16, waveY));
  cover *= (1. - .88 * opening) * (.45 + .12 * detail);
  float crestRim = 1. - smoothstep(.06, .46, abs(waveY + .12));
  float air = smoothstep(.37, .54, .41 * front.x + .38 * pockets + .21 * wash.g);
  vec3 foamFace = mix(vec3(.027,.18,.32), vec3(.16,.46,.55), air);
  veil = mix(veil, foamFace, .72 * cover);
  white = mix(white, .12 + .40 * air + crestRim * (.22 + .22 * air), cover);
  // Aerated strands accelerate down the last few metres with the sheet.
  float footAir = 1. - smoothstep(.35, 4.3, vWorld.y);
  float tendril = .46 * pen.g + .30 * folds.y + .24 * pockets;
  float bubblesAtToe = smoothstep(.36, .69, tendril + .08 * vBend);
  veil = mix(veil, vec3(.095,.37,.49), footAir * (.21 + .41 * bubblesAtToe));
  white = max(white, footAir * (.1 + .61 * bubblesAtToe) * (.24 + .76 * smoothstep(.25,.71,front.x)));
  // Surface light glances off the flanks. Thin clear furrows darken
  // under the threads of entrained air. Leave the high, distant flow alone.
  float nearJet = detail * (1. - smoothstep(1.7, 6., streakWidth))
                * smoothstep(.08, .96, vWorld.y) * (1. - smoothstep(21., 38., vWorld.y));
  float cord = dot(filament, vec3(.55,.32,.13)) + .13 * (front.x - .5);
  float channel = (1. - smoothstep(.305,.481,cord)) * (.76 + .24 * vBend);
  float threadSun = smoothstep(.53, .694, cord);
  float grazing = smoothstep(.23,.94,glance) * (.4 + .6 * filament.g);
  float glimmer = threadSun * (.56 + .44 * smoothstep(.33,.67,pen.r));
  vec3 downwash = mix(veil, vec3(.022,.141,.244), channel * .63);
  downwash = mix(downwash, vec3(.156,.488,.615), .58 * grazing + .32 * glimmer);
  veil = mix(veil, downwash, nearJet);
  white = mix(white, max(white * (1. - .58 * channel),
       .65 * glimmer + .17 * grazing * smoothstep(.4,.6,cord)), nearJet);
  // Clear channels transmit the cool shadow below a bright strand.
  // Diffuse the contrast at the foot, where the sheet breaks into air.
  float stroke = (1. - blur) * (1. - smoothstep(7., 17., distance(cameraPosition, vWorld)));
  float stria = dot(stream, vec3(.56,.27,.17)) + .14 * (pen.g - .5) + .23 * (beads.g - .5);
  float trough = smoothstep(.48,.68,1. - stria);
  float gleam = smoothstep(.57,.724,stria) * (.41 + .59 * air);
  float ribs = smoothstep(.49,.685, .6 * beads.x + .4 * beads.y) * smoothstep(.43,.68,stria);
  float spray = smoothstep(.43,.64, .41 * beads.y + .38 * front.g + .21 * filament.g);
  float churn = (1. - smoothstep(.33, 1.62, vWorld.y + .74 * (front.x - .5))) * spray;
  veil = mix(veil, vec3(.016,.14,.24), .46 * trough * stroke);
  float whiteThreads = max(white * (1. - .35 * trough), .57 * gleam + .23 * ribs);
  white = mix(white, mix(whiteThreads, .36 + .33 * beads.x, .68 * churn), stroke);
  // The upper arch gives way to the bank folds near the bottom. A
  // fold facing the pool recedes when seen from the shore behind it.
  float hanging = smoothstep(4.5, 10., vWorld.y) * smoothstep(.08, .36, k);
  float bankFold = .68 * sin(2.87 * vBank + .8) + .32 * sin(5.35 * vBank + 2.1);
  vec3 sight = normalize(cameraPosition - vWorld);
  float facing = dot(sight.xz, uFlowDir);
  float relief = mix(caul, bankFold, curtain) * facing;
  float litFold = smoothstep(-.57, .65, relief + .46 * (front.y - .5));
  // Separate a clear furrow and its sunlit flank. The narrow edge runs
  // in flight time, while the broader shadow follows the folded sheet.
  float filamentAir = .49 * pen.g + .28 * pen.r + .23 * front.x;
  float stripe = smoothstep(.46, .65, filamentAir + .052 * relief);
  float clearFlow = 1. - smoothstep(.32, .54, filamentAir);
  float parted = max(opening * smoothstep(.52, .95, abs(q)), margin);
  // The backlit rim is most visible when looking up through a fold.
  // Use the same advected threads as the lower, aerated curtain.
  float skylight = smoothstep(.14, .72, -sight.y);
  float rimAir = smoothstep(.33,.69, .44 * pen.r + .31 * filament.b + .25 * front.g);
  float silver = stripe * (.41 + .32 * litFold + .25 * parted);
  silver = max(silver, skylight * rimAir * (.37 + .39 * grazing + .19 * glimmer));
  float drainage = max(clearFlow, parted * (1. - stripe) * .76) * (1. - .52 * skylight);
  float furrow = hanging * (.34 + .53 * (1. - litFold)) * drainage;
  veil = mix(veil, vec3(.016,.131,.263), .74 * furrow);
  veil = mix(veil, vec3(.179,.543,.68), .57 * hanging * silver);
  white = mix(white, max(white * (1. - .68 * drainage), silver),
              hanging * (.63 + .26 * parted));
  ` + toe, 'fall cross light');
      fall.needsUpdate = true;
    }
    water.uniforms.uFallBase.value.set(impact.x, impact.z, 8.5);
    water.uniforms.uCascadeFlowDir = { value: dir };
    water.uniforms.uMatN = ground.uniforms.uMatN;
    water.uniforms.uWorldToon = toon;
    // The upstream sea shades its own analytic seabed. Supply the water-facing
    // toes of the authored shelves so their shallow continuation reads through it.
    const toes = shelves.filter(shelf => shelf.toeDepth > 0);
    water.uniforms.uCascadeToe = { value: toes.map(({ world, rad }) => new THREE.Vector4(world[0], world[2], rad[0], rad[1])) };
    water.uniforms.uCascadeToeDir = { value: toes.map(({ outward, toeDepth }) => new THREE.Vector3(...outward, toeDepth)) };
    water.fragmentShader = insert(water.fragmentShader, 'void main(){', `
uniform highp sampler2DArray uMatN;
uniform float uWorldToon;
${beach}
// Terrain ntexA, with explicit gradients for the narrow waterline branch.
vec4 bankNoise(vec2 p, vec2 dx, vec2 dy, float freq) {
  mat2 rot = mat2(.7986, -.6018, .6018, .7986) * .7317;
  vec2 u = p * freq;
  dx *= freq / 256.;
  dy *= freq / 256.;
  vec4 a = textureGrad(uNoiseTex, u / 256., dx, dy);
  vec4 b = textureGrad(uNoiseTex, (rot * u + 31.7) / 256., rot * dx, rot * dy);
  return clamp(.5 + (a * .62 + b * .38 - .5) * 1.37, 0., 1.);
}
${CURTAIN_LANDING}
uniform vec2 uCascadeFlowDir;
uniform vec4 uCascadeToe[${toes.length}];
uniform vec3 uCascadeToeDir[${toes.length}];
uniform float uCascadeLod;
${BEACH_GROUND}
float cascadeBed(vec2 p, float bed){
  for (int i = 0; i < ${toes.length}; ++i){
    vec4 shelf = uCascadeToe[i];
    vec3 toe = uCascadeToeDir[i];
    vec2 offset = p - shelf.xy;
    vec2 uv = vec2(dot(offset, vec2(toe.y, -toe.x)), dot(offset, toe.xy)) / shelf.zw;
    uv.y = (uv.y - 0.35) / 1.22;
    float apron = dot(uv, uv);
    bed = mix(bed, max(bed, -toe.z - 2.2 * apron), 1.0 - smoothstep(0.60, 1.0, apron));
  }
  return bed;
}
void main(){`, 'cascade rock toes');
    // In the shore wake GB stores a signed normal offset. Remove
    // the neutral bias with the same border attenuation as the wake.
    water.fragmentShader = insert(water.fragmentShader, 'float gale = min(length(wk.xy), 1.6);', `vec2 impulse = vec2(0.);
  if (uWake.w > 0.) {
    impulse = (255. * wk.gb - 128. * wIn) / 128.;
    wk.gb = vec2(0.);
  }
  float gale = min(length(wk.xy), 1.6);`, 'shore impact');
    water.fragmentShader = insert(water.fragmentShader, 'float bedH = terrainH(refr);', `float cascade = (1.0 - smoothstep(55.0, 145.0, distance(P.xz, uFallBase.xy))) * uCascadeLod;
  float surfaceDepth = 0.0;
  vec2 bankSlope = vec2(0.);
  float tintDepth = 0.0;
  ${night ? '' : 'float poolBand = 0., shelfRay = 0.; vec2 shelfXZ = refr;'}
  // The low camera can see a long way along the gravel line. Resolve the
  // water/ground intersection independently of the close-up foam texture.
  float bankRange = cascade * (1.0 - smoothstep(9.0, 16.0, dist));
  float nearPool = cascade * (1.0 - smoothstep(3.0, 8.0, dist)) * (1.0 - smoothstep(.008, .024, wbPoolFootprint));
  if (cascade > 0.0) {
    float ground = terrainH(P.xz);
    if (bankRange > 0.0) ground = mix(ground, beachGround(P.xz, bankSlope), bankRange);
    surfaceDepth = max(P.y - cascadeBed(P.xz, ground), 0.0);
    // The short waves displace the mesh after the ocean normal is built.
    // Restore their analytic slope for refraction and the reflected skyline.
${shingleSlope}
    if (uWake.w > 0.) N = normalize(N + vec3(impulse.x, 0., impulse.y) * detail);
    // Snell's law for air into fresh water. Clamp at the shelf so a distant
    // trench doesn't drag the gravel right across the point of contact.
    vec3 ray = refract(-V, N, .7502);
    vec2 bottom = P.xz + ray.xz * (min(surfaceDepth, 1.35) / max(.32, -ray.y));
    refr = mix(refr, bottom, bankRange * (1. - smoothstep(.85, 2., surfaceDepth)));${night ? '' : `
    // Bend the mineral detail and transmitted light together. Leave the
    // bathymetry fixed: a single offset sample can cross the entire drop.
    float poolRange = distance(P.xz, uFallBase.xy);
    poolBand = smoothstep(4.5, 10., poolRange) * (1. - smoothstep(32., 51., poolRange));
    shelfRay = poolBand * cascade * smoothstep(1.1, 3.5, surfaceDepth)
             * (1. - smoothstep(14., 29., surfaceDepth));
    float travel = 4. * surfaceDepth / (4. + surfaceDepth);
    shelfXZ = mix(refr, P.xz + ray.xz * (travel / max(.32, -ray.y)), shelfRay);`}
  }
  float bedH = terrainH(refr);
  if (cascade > 0.) bedH = mix(bedH, cascadeBed(refr, bedH), uCascadeLod);`, 'cascade region');
    if (!night) water.fragmentShader = insert(water.fragmentShader, 'vec2 cuv = refr * 0.19 + N.xz * 0.6;',
      'vec2 cuv = shelfXZ * 0.19 + N.xz * (.6 - .32 * shelfRay);', 'cascade transmitted light');
    water.fragmentShader = insert(water.fragmentShader, 'vec3 body = bedLit * absorb + scat * (1.0 - absorb * 0.9);', `vec3 body = bedLit * absorb + scat * (1.0 - absorb * 0.9);
  if (cascade > 0.0){
    vec3 cascadeLight = (uSunColor * (0.10 + 0.34 * sunVis) + uAmbSky * 0.60) * ${afternoon ? '0.70' : night ? '3.2' : '1.0'};
    float shelf = smoothstep(0.06, 2.9, depth);
    float basinCloud = ntex(P.xz * 1.54 + N.xz * 5.5).b;
    float channel = smoothstep(4.0, 37.0, depth + (basinCloud - 0.5) * 18.0);
    channel *= 1. - nearPool * (1. - smoothstep(.20, 1.1, surfaceDepth));
    float stone = smoothstep(0.38, 0.63, nz.g * 0.65 + nz.r * 0.35);
    vec3 shelfRock = mix(vec3(0.08, 0.15, 0.155), vec3(0.28, 0.29, 0.19), stone);
    vec3 shallows = mix(vec3(0.092, 0.432, 0.31), vec3(0.031, 0.306, 0.317), smoothstep(1.6, 12.0, depth));
    tintDepth = surfaceDepth;
    if (nearPool > 0.0) {
      // At the break into the channel a steep triangle meets a flat one.
      // Diffuse the submerged tint and drifting foam over that crease.
      // The dry boundary still uses the exact triangles underfoot.
      if (surfaceDepth < 1.4) {
        vec2 offset = vec2(.46, .38);
        vec2 at = mix(P.xz, refr, .14);
        float floorY = .25 * (terrainH(at + offset) + terrainH(at - offset)
          + terrainH(at + vec2(offset.y, -offset.x)) + terrainH(at - vec2(offset.y, -offset.x)));
        float band = smoothstep(.006, .046, surfaceDepth) * (1. - smoothstep(.64, 1.4, surfaceDepth));
        // A steep drop beyond the bank should not colour an exposed gravel
        // triangle with the depth of the adjacent trench.
        float smoothed = clamp(P.y - floorY, .62 * surfaceDepth, 1.38 * surfaceDepth);
        tintDepth = mix(tintDepth, smoothed, .91 * nearPool * band);
      }
      vec2 stones = mix(P.xz, refr, .72 * smoothstep(.0, .18, surfaceDepth));
      float gravel = mix(.48, shingle(stones, wbWaterDx, wbWaterDy), .96 - .39 * smoothstep(.12, .86, tintDepth));
      vec3 wet = mix(vec3(.050,.070,.081), vec3(.206,.188,.143), smoothstep(.29, .72, gravel));
      wet *= mix(shingleGrain(gravel), vec3(1.), smoothstep(.16, .83, tintDepth));
      // Keep gravel visible through the first half metre. Warm wavelengths
      // attenuate fastest and caustics lose contrast below the ledge.
      float travel = min(tintDepth, 3.) / sqrt(.4375 + .5625 * V.y * V.y);
      vec3 transmission = exp(-travel * vec3(1.54, .62, .48));
      vec3 through = wet * (1. + .48 * caust * sunVis) * transmission + shallows * (1. - transmission);
      shelfRock = mix(shelfRock, through, nearPool);
      shelf = mix(shelf, smoothstep(.66, 1.9, tintDepth), nearPool);
    }
    vec3 shelfCol = mix(shelfRock, shallows, shelf);
    shelfCol *= 0.74 + 0.32 * stone + caust * 0.24;
    vec3 channelCol = mix(vec3(0.012, 0.082, 0.201), vec3(0.037, 0.204, 0.30), smoothstep(0.426, 0.56, basinCloud));
    body = mix(body, mix(shelfCol, channelCol, channel) * cascadeLight, cascade);${night ? '' : `
    // The basin falls to 40 m just beyond the shelves. Read
    // the slope in world space and let the water bend its visible edge.
    float poolWeight = poolBand * smoothstep(.12, .94, tintDepth) * ${afternoon ? '.94' : '.52'};
    if (poolWeight > 0.) {
      vec2 floorXZ = mix(P.xz, shelfXZ, .58);
      vec3 slope = terrainN(floorXZ, 0.);
      float face = smoothstep(.49, .96, dot(slope, uSunDir)) * sunVis;
      float skyAccess = smoothstep(.26, .39, light.g);
      vec2 jointScale = vec2(8., 13.) / 256.;
      vec2 joint = textureGrad(uNoiseTex, floorXZ * jointScale, wbWaterDx * jointScale, wbWaterDy * jointScale).rg;
      float bedDepth = mix(tintDepth, depth, .58);
      float shoal = bedDepth + (basinCloud - .5) * 21. + (joint.y - .5) * 3.;
      float trench = smoothstep(22., 32., shoal);
      float reef = smoothstep(.52, .63, .55 * joint.x + .45 * nz.g + .11 * (.58 - slope.y));
      vec3 mint = mix(vec3(.042,.365,.46), vec3(.133,.65,.55), .29 + .71 * face);
      // The moving light field resolves on sunward rock and diffuses
      // below the ledge. Preserve its measured mean as contrast falls off.
      float sunward = sunVis * saturate(dot(slope, uSunDir));
      float beam = sunward * exp2(-.118 * bedDepth);
      float focus = (caust - .398) * (.096 + .64 * beam);
      mint *= .928 + .14 * stone;
      // A little ochre from the lit wall remains visible on the shallow
      // ledges. Recessed outcrops stay cool even in the sun.
      float rockLight = face * (1. - smoothstep(1., 11., bedDepth));
      mint = mix(mint, vec3(.32,.53,.34), .67 * rockLight);
      mint = mix(mint, vec3(.021,.154,.221), reef * (.76 - .28 * skyAccess));
      mint *= 1. + focus * vec3(.78, 1., .95);
      vec3 blue = mix(vec3(.022,.087,.239), vec3(.062,.262,.455), smoothstep(.36, .61, basinCloud));
      vec3 pool = mix(mint, blue, trench) * (.88 + .14 * skyAccess);
      body = mix(body, pool * cascadeLight, poolWeight * cascade);
    }`}
  }`, 'cascade shelves and channel');
    water.fragmentShader = insert(water.fragmentShader,
      'float foam = max(cap, wbShoreFoam);', `float foam = max(cap, wbShoreFoam);
  if (cascade > 0.0){
    // Restrict the sea's broad reflection and specular lobe in the sheltered pool.
    vec3 glint = spec / (vec3(1.) + spec * 1.8);
    // A low sight line reflects the enclosed gorge before it reaches sky.
    // Sample its actual height field at three scales and include the falling
    // sheet where the reflected ray crosses the plane of the two jets.
    vec3 poolSky = refl;
    float closeWater = 1. - smoothstep(13., 34., dist);
    if (closeWater > 0. && R.y < .82) {
      vec3 h = vec3(terrainH(P.xz + R.xz * 7.), terrainH(P.xz + R.xz * 17.),
                    terrainH(P.xz + R.xz * 36.)) - P.y - R.y * vec3(7.,17.,36.);
      float gorge = smoothstep(-1.2, 2., max(h.x, max(h.y,h.z)));
      vec3 wall = uAmbSky * mix(vec3(.095,.122,.16), vec3(.28,.32,.29), fz1.r);
      vec2 lateral = vec2(-uCascadeFlowDir.y, uCascadeFlowDir.x);
      float approach = -dot(R.xz, uCascadeFlowDir);
      float hit = dot(P.xz - uFallBase.xy, uCascadeFlowDir) / max(.025, approach);
      float along = dot(P.xz + R.xz * hit - uFallBase.xy, lateral);
      float fan = max(1. - smoothstep(1.2, 3., abs(along + 4.7)), 1. - smoothstep(1.7, 4., abs(along - 2.55)));
      fan *= smoothstep(.04, .28, approach) * smoothstep(0., .8, hit) * (1. - smoothstep(14., 25., hit * R.y));
      vec3 reflected = mix(refl, wall, gorge);
      reflected = mix(reflected, (uAmbSky + .24 * uSunColor * sunVis) * vec3(.24,.50,.71), fan * (.54 + .36 * fz2.g));
      poolSky = mix(refl, reflected, closeWater * (1. - smoothstep(.54, .82, R.y)));
    }
    col = mix(col, mix(body, poolSky, F * (.61 + .35 * closeWater)) + glint * .38, cascade);
    float rockEdge = 1.0 - smoothstep(0.04, 0.66, surfaceDepth + (stretch - 0.5) * 1.25);
    float brokenEdge = smoothstep(0.44, 0.64, bubbles * 0.7 + fz2.b * 0.3);
    // A thin broken line at the actual rock contact, inside the drifting lace.
    float waterline = 1.0 - smoothstep(0.07, 0.21, surfaceDepth);
    float ledgeFoam = max(rockEdge * (0.07 + 0.70 * brokenEdge), waterline * (0.19 + 0.72 * brokenEdge));
    if (nearPool > 0.0) {
      vec2 ripple = ntex(P.xz * 193.0 + N.xz * 4.9 + uTime * vec2(-8.0, 3.0)).bg;
      float edge = 1.0 - smoothstep(.017, .048, abs(tintDepth - .027) + (ripple.x - .5) * .047);
      ledgeFoam = mix(ledgeFoam, max(.23 * ledgeFoam, edge * smoothstep(.28, .55, ripple.y)), nearPool);
    }
    vec2 local = P.xz - uFallBase.xy;
    float extent = max(abs(local.x), abs(local.y));
    if (extent < 31.) {
      // Blend the finished wave contribution back into the terrain edge.
      // Fading the distance field itself would draw an extra ring.
      float influence = 1. - smoothstep(28., 31., extent);
      vec2 uv = .5 + local / 64.;
      float level = clamp(P.y / .32, -1., 1.);
      float lod = clamp(log2(max(.001, wbWaterFootprint * 16.)), 0., 5.);
      float base = textureLod(uMatN, vec3(uv, 1.), lod).a;
      float edge = textureLod(uMatN, vec3(uv, level < 0. ? 0. : 2.), lod).a;
      float contact = mix(base, edge, abs(level));
      vec2 band = ntex(P.xz * 43. + N.xz * 2.1 - uTime * uCascadeFlowDir * 5.).ag;
      float advance = .055 * sin(uTime * 2.6 + 6.28 * fz2.r) + .13 * (band.x - .5);
      float rim = smoothstep(.765, .944, contact + advance) * (.35 + .65 * smoothstep(.31, .67, band.y));
      float recede = 1. - smoothstep(.025, .093, abs(contact - .63 + 1.4 * advance));
      float strand = recede * smoothstep(.41, .67, band.y + (fz2.b - .5) * .53);
      ledgeFoam = max(ledgeFoam, max(.85 * rim, .59 * strand) * influence);
      col *= 1. - .24 * smoothstep(.19, .9, contact) * influence * cascade;
    }
    ledgeFoam *= 1.0 - smoothstep(0.85, 3.0, wbWaterFootprint);
    foam = max(cap, mix(wbShoreFoam, ledgeFoam, cascade));
    float flecks = smoothstep(0.72, 0.86, fz2.b) * smoothstep(0.52, 0.73, fz1.a);
    // Keep isolated glints on the shoals and inside the turbulent outflow.
    float quiet = smoothstep(8., 23., surfaceDepth) * smoothstep(8., 20., length(local));
    flecks *= 1. - .85 * quiet;
    col += (uSunColor * sunVis * 0.14 + uAmbSky * 0.53) * flecks * cascade * (1.0 - smoothstep(0.25, 0.95, wbWaterFootprint));
  }`, 'cascade rock-foot foam');
    water.fragmentShader = insert(water.fragmentShader,
      'foam = max(foam, smoothstep(0.75 - boil * 0.75, 0.95 - boil * 0.55, bubbles + ring * 0.12 * (1.0 - boil)));',
      `vec2 delta = P.xz - uFallBase.xy;
    vec2 wash = vec2(dot(delta, vec2(-uCascadeFlowDir.y, uCascadeFlowDir.x)), dot(delta, uCascadeFlowDir));
    float radius = length(wash * vec2(0.50, 1.0));
    vec2 downstream = normalize(wash + vec2(0.01, 2.0)) * 1.8;
    vec2 uv = wash * vec2(0.63, 0.82) + N.xz * 0.59;
    float surge = sin(radius * 2.2 - uTime * 4.9 + bubbles * 4.1 + N.z * 1.6);
    float plume = ntex(uv * 18.0 + vec2(0.0, -uTime * 14.0)).g;
    float surgeDist = radius + (plume - 0.5) * 2.8;
    float core = 1.0 - smoothstep(2.45, 5.1, surgeDist);
    float washMask = 1.0 - smoothstep(4.3, 10.5, surgeDist);
    // Stretch the baked pockets across the current, then open them as
    // the film thins. Drift the whole field so the holes travel with it.
    vec2 cellNoise = ntex(uv * 23.0 + vec2(0.0, -uTime * 18.0) + downstream * 3.0).ra;
    vec2 drift = (wash - vec2(.09, 1.24) * uTime + .82 * (cellNoise - .5) + .45 * N.xz) * vec2(.097, .146);
    float lod = log2(max(1., wbWaterFootprint * 150.));
    float gap = textureLod(uMatN, vec3(drift, 4.), lod).a;
    float wisps = 1. - smoothstep(.019, .085, abs(cellNoise.x - cellNoise.y));
    float thin = .021 + .21 * core + .071 * smoothstep(.38, .65, plume);
    float lace = 1. - smoothstep(thin, thin + .083, gap);
    lace *= smoothstep(.28, .53, cellNoise.x + .19 * core);
    // Shorter pockets open across the thick foam. Keep a thread along
    // the outer lip even where the bank return runs against the main flow.
    // The pocket mip already filters the narrow axis. Retain its broad openings
    // at grazing angles until the whole patch falls out of range.
    float fadeFilm = smoothstep(.033, .084, wbWaterFootprint);
    float openFilm = washMask * (1. - nearPool) * (1. - fadeFilm * fadeFilm);
    if (openFilm > 0.) {
      // Small pockets ride the bank return across the larger incoming web.
      // The same coordinates meet at the impact and continue downstream.
      vec2 runout = wash + vec2(.12, -2.) * min(wash.y, 0.);
      vec2 trail = (runout - vec2(.09, 1.24) * uTime + .12 * (cellNoise - .5)) * vec2(.097, .146);
      vec2 drawn = vec2(3.17 * trail.x + .76 * trail.y, 2.04 * trail.y - .43 * trail.x);
      float pocket = textureLod(uMatN, vec3(drawn, 4.), lod + 2.18).a;
      float lip = smoothstep(.0, thin + .038, gap);
      float hole = smoothstep(.08 + .29 * lip, .87 + .29 * lip, pocket);
      float rib = (1. - smoothstep(.016, .149, pocket)) * (1. - smoothstep(thin, thin + .24, gap));
      lace = mix(lace, max(lace * (1. - .89 * hole), .85 * rib), openFilm);
    }
    lace = max(lace, wisps * smoothstep(.42, .62, plume));
    float crest = smoothstep(0.90, 0.99, surge) * smoothstep(0.39, 0.64, bubbles);
    // Once the mesh curls cover only a few pixels, carry their white
    // footprint along the actual landing instead of the outer ellipse.
    float distant = smoothstep(11., 26., dist) * smoothstep(.014, .062, wbPoolFootprint);
    crest *= mix(1., washMask * washMask, distant);
    float rim = max(crest, lace * washMask) * (1.0 - smoothstep(8.5, 14.0, surgeDist));
    float splash = max(core * (0.16 + 0.78 * lace + plume * 0.11), rim);
    if (distant > 0. && abs(wash.x) < 8.5) {
      float leftFan = 1. - smoothstep(.65, 3.85, abs(wash.x + 4.7));
      float rightFan = 1. - smoothstep(1., 4.65, abs(wash.x - 2.55));
      float pressure = max(leftFan, rightFan);
      float toe = wash.y - curtainLanding(wash.x);
      // A broad wave front breaks around gaps in the two fans.
      float thrown = 1.52 + .82 * pressure + 1.47 * (plume - .5) + .18 * surge;
      float fold = abs(toe - thrown + .71 * (fz1.g - fz1.b));
      float roll = 1. - smoothstep(.19 + .27 * pressure, .94 + .87 * pressure, fold);
      float breakup = .51 * fz1.a + .29 * fz2.r + .20 * cellNoise.x;
      float breaks = smoothstep(.36, .59, breakup + .087 * pressure - .069 * fold);
      float side = 1. - smoothstep(6.05, 8.3, abs(wash.x));
      splash = max(splash, distant * roll * side * (.1 + .90 * breaks) * (.72 + .28 * pressure));
    }
    // Short fronts spread downstream from the two impact fans. Keep open
    // patches of clear water between the crests and their trailing lace.
    float bow = wash.y + 0.035 * wash.x * wash.x + 0.65 * (plume - 0.5) + 0.26 * N.z;
    float front = sin(2.1 * bow - 4.2 * uTime + 0.95 * cellNoise.y);
    float breaker = smoothstep(0.54, 0.87, front + 0.42 * (cellNoise.x - 0.5));
    breaker *= smoothstep(0.24, 0.55, plume) * smoothstep(0.6, 2.9, wash.y)
             * (1.0 - smoothstep(4.1, 8.6, bow)) * (1.0 - smoothstep(6.2, 10.9, abs(wash.x)));
    // At foot level the spray breaks into threads and isolated bubbles.
    // Follow the outflow, keeping enough gaps to see the submerged shelf.
    if (nearPool > 0.0) {
      vec2 flow = wash - vec2(.028, .41) * uTime + N.xz * .074;
      vec2 fringe = ntex(flow * 121.0 + downstream * 3.7).ra;
      vec2 grit = ntex(flow * 293.0 - uTime * vec2(3.0, 5.0)).gb;
      float contour = gap + .34 * (fringe.x - fringe.y) + .122 * (grit.x - .5);
      float aa = clamp(5.0 * wbWaterFootprint, .009, .06);
      float width = .009 + .084 * core + .116 * (fringe.y - .5);
      float film = 1.0 - smoothstep(width - aa, width + aa, contour);
      float beads = smoothstep(.73, .84, grit.y) * smoothstep(.5, .72, fringe.x);
      float holes = 1.0 - .71 * smoothstep(.66, .82, grit.x);
      float torn = mix(film, wisps, .7 * smoothstep(.37, .63, fringe.y)) * holes;
      torn *= smoothstep(.22, .52, fringe.x + .065 * core);
      splash = mix(splash, max(max(crest, beads), torn) * washMask, nearPool);
      breaker *= 1.0 - nearPool * (.26 + .52 * smoothstep(.41, .62, fringe.x));
    }
    // Foam density thins with travel and shear. Keep the individual
    // ripples and the walker's wake independent of that decay.
    float filmAge = smoothstep(1.3, 8., surgeDist);
    float density = mix(1., .42 + .52 * smoothstep(.32,.71,cellNoise.x), filmAge);
    float aeration = .53 + .47 * smoothstep(.21, .73, fz2.g + .27 * (fz1.b - .5));
    foam = max(foam, max(splash, breaker) * mix(1., density * aeration, 1. - distant) * uCascadeLod);
    col = mix(col, vec3(0.028, 0.232, 0.30) * (uSunColor * 0.18 + uAmbSky * 0.61) * ${night ? '3.2' : '1.0'}, washMask * (.76 - .43 * bankRange) * uCascadeLod * (1.0 - nearPool * (1.0 - .47 * smoothstep(.12, .9, surfaceDepth))));`, 'cascade impact lace');
    water.fragmentShader = insert(water.fragmentShader, 'col = mix(col, foamCol, foam);',
      `foamCol *= mix(1.0, ${afternoon ? '0.72' : night ? '3.8' : '1.0'}, cascade);
  if (bankRange > 0.0 && min(surfaceDepth, tintDepth) < .23) {
    vec2 drift = ntex(P.xz * vec2(104., 139.) + uTime * vec2(-3., 4.)).gb;
    // The line of bubbles advances unevenly. Exposed stones split the
    // moving film while a few beads hang back in the channels between them.
    float stone = shingle(P.xz, wbWaterDx, wbWaterDy);
    vec2 runnel = bankNoise(P.xz, wbWaterDx, wbWaterDy, 13.).rb;
    float ridge = .037 * (stone - .48) + .085 * (runnel.x - .5);
    float filmDepth = max(0., surfaceDepth - ridge);
    float shore = smoothstep(.003, .088, filmDepth);
    float spread = filmDepth + .047 * (drift.y - .5) + .016 * (runnel.y - .5);
    float seam = 1. - smoothstep(.007, .064, abs(spread - .048));
    float roll = seam * smoothstep(.33,.68, drift.x + .38 * (runnel.y - .5));
    float sheet = smoothstep(.025, .20, surfaceDepth);
    foam = mix(foam, max(.74 * roll, foam * (.41 + .59 * sheet)), bankRange);
    float dry = (1.0 - shore) * bankRange;
    foam *= 1.0 - dry * (.4 + .49 * smoothstep(.26, .72, stone));
    float pebble = mix(.48, stone, .69);
    vec3 bank = mix(vec3(.082,.093,.107), vec3(.252,.202,.141), smoothstep(.29, .72, pebble));
    vec3 edgeCol = mix(col, foamCol * bank * shingleGrain(stone) * (.63 + .82 * pebble), dry * .92);
    // The last centimetres of clear water expose the same pebbles as the
    // dry bank. Keep the reflection at grazing angles and fade into refraction.
    float joinBank = (1. - smoothstep(6., 9., length(P.xz + vec2(213.5, 489.)))) * bankRange;
    joinBank *= 1. - smoothstep(.011, .151, filmDepth);
    if (joinBank > 0.) {
      vec4 a = bankNoise(P.xz, wbWaterDx, wbWaterDy, 1.7);
      vec4 c = bankNoise(P.xz, wbWaterDx, wbWaterDy, 34.);
      float reach;
      vec3 floorPos = vec3(P.x, P.y - surfaceDepth, P.z);
      vec3 gravel = bankPigment(floorPos, stone, a, c, reach);
      float paint = 1. - smoothstep(4., 14., dist);
      gravel *= bankShade(P.xz, wbWaterDx, wbWaterDy, paint);
      vec3 bedNormal = normalize(vec3(-bankSlope.x, 1., -bankSlope.y));
      float dif = saturate(dot(bedNormal, uSunDir));
      dif = mix(dif, floor(dif * 3. + .5) / 3., uWorldToon);
      float sh = sunVis;
      vec3 amb = mix(uAmbGround, uAmbSky, bedNormal.y * .5 + .5) * light.g * .84;
      ${afternoon || night ? '' : 'amb += paint * vec3(.065, .077, .10);'}
      vec3 litBed = gravel * ${bankLight[1]};
      float glancing = F * mix(.13, .87, shore);
      edgeCol = mix(edgeCol, mix(litBed, col, glancing), joinBank);
      foam *= 1. - joinBank * (1. - smoothstep(.002,.028, filmDepth));
    }
    col = edgeCol;
  }
  // Thin rivulets separate from the swash and break into beads.
  // Resolve their edges only while they are wider than a screen pixel.
  float fizzRange = bankRange * (1. - smoothstep(.007, .022, wbWaterFootprint));
  if (fizzRange > 0.) {
    vec2 path = P.xz - uCascadeFlowDir * (uTime * .21) + N.xz * .033;
    vec2 clump = ntex(path * 137. + vec2(0., 2.8) * uTime).rg;
    vec2 grain = ntex(path * 428. + 3.5 * clump - 3.7 * uTime).ba;
    float film = .51 * clump.x + .29 * grain.x + .20 * grain.y;
    float volume = film + .43 * (foam - .51) - .07 * (clump.g - .5);
    float body = smoothstep(.40, .62, volume);
    float edge = 1. - smoothstep(.018, .081, abs(volume - .443));
    float fleck = smoothstep(.62, .78, grain.y + .24 * (clump.x - .5));
    float layers = max(.88 * body + .10 * fleck, .64 * edge + .26 * fleck);
    float density = mix(.37, 1., layers);
    float beads = fleck * smoothstep(.04, .37, foam);
    foam = mix(foam, max(foam * density, .66 * beads), fizzRange);
  }
  col = mix(col, foamCol, foam);
  // The moving rim brightens dark water and cuts a blue edge into whitewash.
  if (nearPool > 0.0 && wk.r > .01) {
    vec3 crest = mix(foamCol, foamCol * vec3(.11, .51, .72), smoothstep(.43, .92, foam));
    col = mix(col, crest, nearPool * smoothstep(.025, .75, wk.r) * .58);
  }`, 'cascade foam exposure');
  }

  function applyIsland(island) {
    // A daylight luminance floor turns distant silhouettes white against
    // the night sky. Use a low blue floor for the terrain behind the town.
    if (island.timeOfDay === 'night') mat.uniforms.uLandHaze.value.set(.54, .72, 1., .055);
    else if (island.timeOfDay === 'evening') mat.uniforms.uLandHaze.value.set(.91, .79, .86, .34);
    // Quantize terrain's calibrated diffuse, including its grass wrap-lighting.
    // The town's raw-normal bands otherwise lift sunlit terrain straight to 1.
    for (const [material, needle, band] of [
      [island.terrain.material, 'float dif = saturate((ndlRaw + 0.32 * soft) / (1.0 + 0.32 * soft));', 'floor(dif * 3.0 + 0.5) / 3.0'],
      [island.transition.material, 'float dif = saturate((ndlRaw + 0.32 * soft) / (1.0 + 0.32 * soft));', 'floor(dif * 3.0 + 0.5) / 3.0'],
      [island.town.material, 'float dif = saturate(ndl);', 'wbBand(ndl)'],
    ]) {
      material.uniforms.uWorldToon = toon;
      material.fragmentShader = insert(material.fragmentShader, 'void main(){', `${BANDS}\nvoid main(){`, 'island bands entry');
      material.fragmentShader = insert(material.fragmentShader, needle,
        `${needle}\n  dif = mix(dif, ${band}, uWorldToon);`, 'island diffuse band');
      material.needsUpdate = true;
    }
    // Town greenery: terrain sward under the blades, the blades and the flowers.
    // The transition ring copied the terrain shader before this patch; the station
    // edge blends are created later from the transition, so patching both here
    // (sharing this look's uniform objects) carries the town tint to all of them.
    for (const [ground, label] of [[island.terrain.material, 'terrain'], [island.transition.material, 'transition']]) {
      Object.assign(ground.uniforms, townUniforms);
      ground.fragmentShader = insert(ground.fragmentShader, 'void main(){', `${TOWN}\nvoid main(){`, label + ' town entry');
      ground.fragmentShader = insert(ground.fragmentShader, 'vec3 tint = meadowTint(P.xz, wet);',
        `vec3 tint = meadowTint(P.xz, wet);
  float wbTown = wbTownMask(P.xz);
  tint = wbTownGreen(tint, wbTown);`, label + ' town sward');
      ground.fragmentShader = insert(ground.fragmentShader, 'tintAmt *= 1.0 - strippedFiltered(uv);',
        `tintAmt *= 1.0 - strippedFiltered(uv);
  tintAmt *= 1.0 - 0.75 * wbTown;`, label + ' town flower wash');
      ground.needsUpdate = true;
    }
    // Meadow builds its shell materials lazily. The prototype wrapper is installed
    // once and holds no look state: each Meadow carries the uniforms of the look
    // that adopted it, and a Meadow no look adopted gets the upstream material.
    const meadow = island.meadow, shell = Object.getPrototypeOf(meadow.shells[0]);
    if (!shell.wbTownMaterial) {
      const material = shell.material;
      shell.wbTownMaterial = function wbTownMaterial() {
        const m = material.call(this);
        const uniforms = this.meadow.wbTownUniforms;
        if (!uniforms) return m;
        Object.assign(m.uniforms, uniforms);
        m.vertexShader = insert(m.vertexShader, 'void main(){', `${TOWN}\nvoid main(){`, 'meadow town entry');
        if (this.kind === 'grass') {
          if (this.meadow.sward) m.vertexShader = patchGladeBlades(m.vertexShader);
          // Round 27: coverage mask 0 (alpha is unused by the pipeline, colour is unchanged) so blades take no outline.
          m.fragmentShader = insert(m.fragmentShader, 'gl_FragColor = vec4(col, 1.0);', 'gl_FragColor = vec4(col, 0.0);', 'grass outline mask');
          m.vertexShader = insert(m.vertexShader, '* mix(0.88, 1.14, cl.w);',
            `* mix(0.88, 1.14, cl.w);
  vTint = wbTownGreen(vTint, wbTownMask(xz));`, 'grass town tint');
        } else {
          // Art round 2 (island-ground.js): pastel petals island-wide.
          if (this.meadow.wbPetals) m.vertexShader = this.meadow.wbPetals(m.vertexShader);
          // Keep about a quarter of the flowers in the town core; they stay accents.
          if (toonEnabled()) {
            // Round 28: petals are alpha-to-coverage, which keeps the output alpha as the coverage mask for the outline.
            // Cut them out at 0.5 instead and write mask 0, so flowers take no outline.
            m.fragmentShader = insert(m.fragmentShader, 'gl_FragColor = vec4(col, alpha);', 'if (alpha < 0.5) discard;\n  gl_FragColor = vec4(col, 0.0);', 'flower outline mask');
            m.alphaToCoverage = false;
          }
          m.vertexShader = insert(m.vertexShader, 'float keep = step(r2.x, dens * 1.08) * step(0.03, dens);',
            `float keep = step(r2.x, dens * 1.08) * step(0.03, dens);
  keep *= step(wbTownMask(xz) * 0.75, hash12(xz * 5.31 + 3.3));`, 'flower town density');
        }
        return m;
      };
      shell.material = shell.wbTownMaterial;
    }
    meadow.wbTownUniforms = townUniforms;
    for (const s of meadow.shells) for (const mesh of s.pool) { const old = mesh.material; mesh.material = s.material(); old.dispose(); }
    const water = island.water.material;
    // The illuminated sand bed still shows through at the waterline.
    // Let lagoons tend to jade and exposed water to a deeper marine blue.
    water.fragmentShader = insert(water.fragmentShader, 'vec3 shallow = vec3(0.030, 0.420, 0.380);',
      `vec3 shallow = vec3(0.030, 0.420, 0.380);
  shallow *= vec3(0.66, 0.53, 0.52);
  deep = vec3(0.009, 0.083, 0.161);`, 'shallow water scatter');
    // Compute derivatives before the upstream shore discard. Both water LOD
    // corrections for caustics and surf use the displaced surface.
    water.fragmentShader = insert(water.fragmentShader, 'vec3 P = vWorld;',
      `vec3 P = vWorld;
  vec2 wbWaterDx = dFdx(P.xz), wbWaterDy = dFdy(P.xz);
  float wbWaterFootprint = max(length(wbWaterDx), length(wbWaterDy));
  // Project adjacent sight lines to a common horizontal plane. Using the
  // slope of each wave triangle here cuts diagonal seams into the pool tint.
  float wbRise = max(abs(uCamPos.y - P.y), .01);
  vec2 wbSlope = (uCamPos.xz - P.xz) / wbRise;
  float wbPoolFootprint = wbRise * max(length(dFdx(wbSlope)), length(dFdy(wbSlope)));`, 'water pixel footprint');
    // Filtering the two height channels before their nonlinear caustic formula
    // converges to 1.6, instead of its measured full-resolution mean of 0.398.
    water.fragmentShader = insert(water.fragmentShader, 'float pathLen = depth *',
      `float wbCausticLod = log2(max(1.0, wbWaterFootprint * 0.19 * 1.37 * float(textureSize(uRipple, 0).x)));
  caust = mix(caust, 0.398, smoothstep(3.0, 5.0, wbCausticLod));
  float pathLen = depth *`, 'caustic minification');
    // Unresolved shore bubbles average into a solid collar. Resolved surf,
    // whitecaps and the later wake/waterfall contributions retain their values.
    water.fragmentShader = insert(water.fragmentShader, 'float foam = max(max(cap, surfBand * 0.9), max(lace, churn));',
      `float wbShoreFoam = max(surfBand * 0.8, max(lace, churn));
  float wbEdges = (1.0 - smoothstep(0.15, 1.35, depth)) * smoothstep(0.39, 0.58, bubbles);
  wbShoreFoam *= 0.43 + 0.43 * smoothstep(0.43, 0.62, bubbles + 0.10 * roll);
  wbShoreFoam = max(wbShoreFoam, wbEdges);
  wbShoreFoam *= mix(1.0, 0.35, smoothstep(0.75, 3.0, wbWaterFootprint));
  float foam = max(cap, wbShoreFoam);`, 'shore foam coverage');
    water.needsUpdate = true;
  }

  // The main terrain covers the whole island. Keep one program for it,
  // and turn off the gorge contribution outside the two view bounds.
  // Only water needs a separate material for the nearby reflection path.
  function prepareCascadeMaterials(island, rocks) {
    const terrain = island.terrain.material;
    const water = island.water.mesh.material;
    const cascadeWater = water.clone();
    const lod = { value: 0 };
    terrain.uniforms.uCascadeLod = lod;
    cascadeWater.uniforms = { ...water.uniforms, uCascadeLod: lod };
    applyCascade(island, terrain, cascadeWater, rocks);
    return { cascadeWater, lod };
  }

  function installCascadeLook(scene, island, rocks, mist, foliage, { cascadeWater, lod }) {
    const waterMesh = island.water.mesh, water = waterMesh.material;
    const { base, top } = island.river.fall;
    const bounds = new THREE.Box3(
      new THREE.Vector3(base.x - 145, base.y - 50, base.z - 145),
      new THREE.Vector3(base.x + 145, top.y + 30, base.z + 145),
    );
    // The far end of the west face lies outside the spray bounds.
    const westFace = new THREE.Box3(new THREE.Vector3(-225, 30, -684), new THREE.Vector3(-153, top.y + 30, -548));
    const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4(), eye = new THREE.Vector3();
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function onBeforeRender(activeRenderer, activeScene, view, target) {
      before.call(this, activeRenderer, activeScene, view, target);
      view.getWorldPosition(eye);
      const distance = Math.hypot(eye.x - base.x, eye.z - base.z);
      const visible = distance < 550 && frustum
        .setFromProjectionMatrix(viewProjection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
        .intersectsBox(bounds);
      const showTerrain = visible || (distance < 550 && frustum.intersectsBox(westFace));
      lod.value = showTerrain ? 1 - THREE.MathUtils.smoothstep(distance, 400, 550) : 0;
      waterMesh.material = visible ? cascadeWater : water;
      rocks.group.visible = visible;
      mist.visible = visible;
      if (foliage) foliage.visible = visible;
    };
    // Queue the cascade programs before grass prewarming. The active frame
    // chooses its own visibility and material again on the next render.
    return (renderer, camera, remember) => {
      const previous = renderer.getRenderTarget();
      const sea = waterMesh.material;
      try {
        renderer.setRenderTarget(pipeline.sceneRT);
        waterMesh.material = cascadeWater;
        for (const source of [waterMesh, rocks.group, mist, foliage]) {
          if (source) remember(renderer.compile(source, camera, scene));
        }
      } finally {
        waterMesh.material = sea;
        renderer.setRenderTarget(previous);
      }
    };
  }
  return {
    pipeline, applyIsland, prepareCascadeMaterials, installCascadeLook,
    setToon(value) { toon.value = value ? 1 : 0; setToonLit(value); },
    /** World-space town rect [minX, minZ, maxX, maxZ]; strength 0 restores the open-island meadow. */
    setTownGreenery(rect, strength = 1) {
      townUniforms.uTownRect.value.set(...rect);
      townUniforms.uTownGreen.value.x = strength;
    },
    /** Round 27: uniforms from toonLineUniforms(); null keeps the round 26 outline. */
    setToonLines(u) {
      if (!u) { mat.uniforms.uLnOn.value = 0; return; }
      for (const [k, v] of Object.entries(u)) mat.uniforms[k].value.copy ? mat.uniforms[k].value.copy(v.value) : (mat.uniforms[k].value = v.value);
    },
    /** Round 12: params from toon.json (evening / afternoon).grade; null switches the grade off. */
    setGrade(g) {
      const u = mat.uniforms;
      if (!g || !gradeEnabled()) { u.uGradeOn.value = 0; return; }
      u.uGA.value.set(g.pivot, g.contrast, g.floor, g.toe);
      u.uGB.value.set(g.gain, g.gainRange[0], g.gainRange[1], g.knee);
      u.uGC.value.set(g.cap, g.peakKnee, g.peakCap, g.vibrance);
      u.uGD.value.set(g.vibrancePower, g.skinKeep, g.skyKeep, g.skyGain);
      u.uGE.value.set(g.contrastHi, g.greenCut ?? 0, g.greenLumaLo ?? 0.3, g.greenLumaHi ?? 0.5);
      u.uGradeOn.value = 1;
    },
    setAO(value) { mat.uniforms.uAO.value = value; },
    /** Round 24: uniforms from shadowTintUniforms(); null switches the composite tint off. */
    setShadowTint(u, indoorBox = null, fade = 1.5) {
      shBox = indoorBox; shFade = fade;
      if (!u) { shBase = 0; mat.uniforms.uShOn.value = 0; return; }
      shBase = 1;
      for (const [k, v] of Object.entries(u)) mat.uniforms[k].value.copy ? mat.uniforms[k].value.copy(v.value) : (mat.uniforms[k].value = v.value);
    },
    antialias, upscale,
    setFlightEffects(value) { pipeline.params.blur = value ? 1 : 0; pipeline.params.rays = value ? 0.55 : 0; pipeline.hasPrev = false; },
    setSize(width, height, ratio) {
      pipeline.setSize(width, height, ratio);
      // X-51 draws its particles in the world. The composite pass contains
      // only a full-screen quad, so only sceneRT needs a depth attachment.
      pipeline.compRT.depthBuffer = false;
    },
    render(scene, dt, key) {
      const outside = camIndoor();
      if (key?.shadow.map) {
        const u = mat.uniforms;
        camera.updateMatrixWorld();
        u.tStreetShadow.value = key.shadow.map.depthTexture;
        u.uViewToShadow.value.multiplyMatrices(key.shadow.matrix, camera.matrixWorld);
        u.uViewToStreet.value.copy(camera.matrixWorld).setPosition(camera.position.x - key.target.position.x,
          camera.position.y - key.target.position.y, camera.position.z - key.target.position.z);
        const distance = camera.position.distanceTo(key.target.position);
        u.uDusk.value = outside * key.color.r * (1 - THREE.MathUtils.smoothstep(distance, 160, 185));
      }
      mat.uniforms.uShOn.value = shBase * outside;
      mat.uniforms.uNear.value = camera.near;
      mat.uniforms.uFar.value = camera.far;
      mat.uniforms.uProjScale.value = 0.5 * mat.uniforms.uRes.value.y / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      mat.uniforms.uHaze.value = 1 - THREE.MathUtils.smoothstep(camera.position.y, 120, 600);
      pipeline.render(scene, camera, dt);
    },
  };
}

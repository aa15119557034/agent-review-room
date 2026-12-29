import { Vector3, Vector4 } from 'three';

// Shared by the heightfield, the station join, paved roads and outdoor paths.
// No extra sampler: the terrain already binds all 16 units in the lit pass.
const TRACKS = 12;
const coating = /* glsl */`
uniform vec3 uGroundSun, uGroundSky, uGroundKey;
uniform vec4 uGroundSteps[${TRACKS}]; // world xz, yaw in radians, age
uniform vec4 uGroundBoundsXZ;
uniform int uGroundCount;
uniform float uGroundActive, uSediment;

float wgHash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031, .11369, .13787));
  a += dot(a, a.yzx + 19.19);
  return fract((a.x + a.y) * a.z);
}
float wgField(vec2 p) {
  vec2 c = floor(p), t = fract(p);
  t = t*t*(3.0 - 2.0*t);
  return mix(mix(wgHash(c), wgHash(c+vec2(1,0)), t.x),
             mix(wgHash(c+vec2(0,1)), wgHash(c+1.0), t.x), t.y);
}

// One fading wavefront and a softer inner return. Each centre stays inside
// its cell for a whole cycle, then moves when both rings have died away.
float wgDrop(vec2 p, float rain, float aa) {
  vec2 tile = floor(p);
  float seed = wgHash(tile);
  float t = uClimateFx.y * (1.37 + seed) + 13.0 * seed;
  vec2 hit = .5 + (vec2(wgHash(tile + floor(t)), wgHash(tile.yx - floor(t) - 41.)) - .5) * .39;
  float age = fract(t), d = length(fract(p) - hit);
  float front = .018 + .265 * age;
  float width = .015 + aa;
  float rim = 1. - smoothstep(.005, width, abs(d - front));
  float back = 1. - smoothstep(.005, width, abs(d - front * .61));
  return (rim - .50 * back) * smoothstep(.0, .09, age) * (1. - smoothstep(.46, 1., age))
       * smoothstep(seed - .08, seed + .13, rain) * (.014 / width);
}

// A rounded toe, separate heel and the raised lip around compressed snow.
// Test only the small moving rectangle occupied by the recent strides.
vec3 wgMarks(vec2 pos, float pixel) {
  vec3 marks = vec3(0.);
  if (uGroundCount == 0 || any(lessThan(pos, uGroundBoundsXZ.xy)) ||
      any(greaterThan(pos, uGroundBoundsXZ.zw))) return marks;
  for (int i = 0; i < ${TRACKS}; ++i) {
    if (i >= uGroundCount) break;
    vec4 stamp = uGroundSteps[i];
    vec2 p = pos - stamp.xy;
    float d2 = dot(p,p);
    if (d2 > .31) continue;
    if (stamp.w < .86) {
      float d = sqrt(d2), t = stamp.w / .86;
      float ring = 1. - smoothstep(.003, .018 + pixel, abs(d - (.045 + t * .47)));
      float wake = 1. - smoothstep(.003, .016 + pixel, abs(d - (.015 + t * .29)));
      marks.z += (ring + .54 * wake) * (1. - t*t);
    }
    if (d2 > .029 || max(uClimateWater.z,uSediment) < .001) continue;
    vec2 f = vec2(cos(stamp.z), sin(stamp.z));
    vec2 uv = vec2(dot(p, vec2(f.y, -f.x)), dot(p, f));
    float toe = length((uv-vec2(0.,.049))*vec2(1.,.66)) - .061;
    float heel = length((uv+vec2(0.,.085))*vec2(1.,.87)) - .047;
    float sole = min(toe, heel);
    float remaining = 1. - smoothstep(6., 16., stamp.w);
    float press = (1.-smoothstep(-.006, .005+pixel, sole)) * remaining;
    float tread = smoothstep(.5,.95,cos(uv.y*202.+abs(uv.x)*82.)) * (1.-smoothstep(.006,.016,pixel));
    marks.x = max(marks.x, press * (1. - .18*tread));
    marks.y = max(marks.y, remaining * (1.-smoothstep(.001, .011+pixel, abs(sole-.010))));
  }
  return marks;
}

// Broad lows fill first. Meltwater collects around the thinning snow edge.
// Components: damp film, pools, powder coverage, translucent frozen film.
vec4 wgCover(float height, float up, float paving) {
  float rain = uClimateWater.x, snow = uClimateWater.z, ice = uClimateWater.w;
  float wet = max(uClimateWater.y, .46 * rain);
  float level = smoothstep(.956, .997, up);
  float slope = smoothstep(.32, .86, up);
  float slush = wet * (1. - ice) * smoothstep(0.,.24,snow);
  float line = 1.20 * snow - .12 - .26 * slush;
  float cover = slope * smoothstep(-.16,.10,line-height) * smoothstep(0.,.10,snow);
  float melt = slush * (1.-smoothstep(.02,.25,abs(height-line)));
  float pool = level * smoothstep(.18,.71,wet) *
      (1.-smoothstep(-.055,.055,height - (.67*wet-.045+.16*paving)));
  pool = max(pool, melt * level * .77);
  float frozen = ice * slope * (.22 + .78 * max(pool, 1.-smoothstep(.25,.74,height)));
  return vec4(wet * (.34 + .66*slope), pool, cover, frozen);
}

vec3 wgFinish(vec3 c, vec3 p, vec3 n, vec4 layer, float grain, float pixel, float street) {
  float wet = layer.x, pool = layer.y, snow = layer.z, ice = layer.w;
  vec3 look = cameraPosition - p;
  float dist = max(.01,length(look));
  vec3 viewDir = look / dist;
  float fade = 1. - smoothstep(18., 46., dist);
  vec3 marks = fade > 0. ? wgMarks(p.xz,pixel) : vec3(0.);
  float powder = snow * (1. - .60 * marks.x);
  float dust = uSediment * (1.-.83*marks.x) * (1.-wet) * (1.-ice) * smoothstep(.34,.82,n.y);
  float luma = max(0.,dot(c,vec3(.213,.715,.072)));
  vec3 light = uGroundSky * .69 + uGroundKey * (.12 + .24 * max(dot(n,uGroundSun),0.));
  vec3 sky = uGroundSky * vec3(.83,.97,1.18);
  c = mix(c, vec3(1.17,1.,.77) * (.72*luma + .19 * light), dust * (.44 + .42*grain));
  c *= 1. - wet * mix(vec3(.36,.30,.22), vec3(.09,.08,.05), street);
  if (wet + ice > .001) {
    float water = (1.-uClimateWater.w) * (1.-snow);
    float drops = 0.;
    if (fade > 0. && water > .01 && uClimateWater.x > .001 && pixel < .040) {
      vec2 q = p.xz * 2.35;
      drops = wgDrop(q, uClimateWater.x, 2.35*pixel);
      drops += .72 * wgDrop(mat2(.77,.64,-.64,.77)*q*1.32+17., uClimateWater.x*.86, 3.*pixel);
      drops *= fade * smoothstep(.0,.19,uClimateWater.x) * (1.-smoothstep(.012,.040,pixel));
    }
    float facing = clamp(dot(viewDir,n),0.,1.);
    float fresnel = (1.-facing)*(1.-facing);
    vec3 reflected = reflect(-viewDir, n);
    float spec = pow(max(0.,dot(reflected,uGroundSun)),72.);
    vec3 mirror = sky * (.62 + .31 * fresnel) + uGroundKey * spec * .58;
    c = mix(c, mirror, (.08*wet + pool*(.16+.34*fresnel)) * (1.-.73*street));
    vec3 glaze = mix(sky, light, .48) * vec3(.85,.91,.97);
    c = mix(c, glaze * .62 + mirror * (.085+.31*fresnel)
               + light * (.18 * smoothstep(.60,.8,grain)), ice * (.43+.18*fresnel));
    float ripples = (.19+.81*pool) * (drops * .73 + marks.z * .54) * water * wet;
    c += (sky + .38*light) * ripples;
  }
  if (powder > .001) {
    // The base lighting keeps the tree shadows. Ridges stay in world
    // space and fine crystals disappear below the pixel footprint.
    vec2 q = mat2(.79, .61, -.61, .79) * p.xz;
    float ridge = wgField(q * vec2(1.83, .79));
    float grit = .5;
    if (pixel < .055) {
      float coarse = wgField(q * 9.1);
      float fine = wgField(q * 38.4);
      grit = mix(.5, coarse, 1. - smoothstep(.017,.055,pixel))
           + (fine-.5) * (1. - smoothstep(.006,.021,pixel));
    }
    float relief = .79 + .16 * ridge + .14 * grain + .12 * grit;
    float shade = .56 + .43 * smoothstep(.012,.30,luma);
    vec3 soft = mix(light, vec3(dot(light,vec3(.25,.62,.13))), .41);
    vec3 frost = (.84 * soft + .19 * sky) * relief * shade + .21 * min(c, vec3(.9));
    frost *= 1. + .18*marks.y - .34*marks.x;
    c = mix(c, frost, .93 * powder);
  }
  return max(vec3(0.), c);
}
`;

// Wet-road's cube lookup uses wetMask.g both for roughness and coverage.
// Extend the existing film before its own aggregate relief and reflection.
const roadMask = /* glsl */`
  vec4 wgLayer = vec4(0.);
  if (uGroundActive > .5) {
    wgLayer = wgCover(wgPaving(vWetWorld.xz), 1., 1.);
    float dry = uClimateAir.y * (1. - wgLayer.x);
    wetMask *= 1. - dry;
    wetMask = max(wetMask, vec2(.75 * wgLayer.x, wgLayer.y) * uWetEnabled);
    wetMask *= 1. - .85 * wgLayer.z;
  }
`;

const paving = /* glsl */`
float wgPaving(vec2 p) {
  vec2 q = mat2(.93, .37, -.37, .93) * p;
  return .58 * wgField(q * vec2(.72,.48)) + .30 * wgField(q * 2.1) + .12 * wgField(p * 8.2);
}
`;

function insert(text, anchor, content) {
  if (!text.includes(anchor)) throw new Error('Weather ground needs ' + anchor);
  return text.replace(anchor, content + '\n' + anchor);
}

function patch(shader, kind, groundUniforms) {
  Object.assign(shader.uniforms, groundUniforms);
  const terrain = kind === 'terrain', road = kind === 'road';
  let fs = shader.fragmentShader;
  const declarations = ['uClimateWater', 'uClimateAir', 'uClimateFx', 'uClimateSeason']
    .filter(key => !new RegExp('uniform\\s+vec4[^;]*\\b' + key + '\\b').test(fs))
    .map(key => 'uniform vec4 ' + key + ';').join('\n');
  const code = declarations + '\n' + coating;
  if (terrain) {
    fs = insert(fs, 'void main(){', code);
    fs = insert(fs, 'float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(Nw, V)), 5.0);', `
      // Vegetation beyond the grass draw distance follows the near blades.
      if (uClimateSeason.x < .9999 && P.y > 0.) {
        float wgGreen = smoothstep(.002,.095,col.g - min(col.r,col.b))
          * smoothstep(-.015,.055,col.g-col.r) * (1.-paved);
        float wgL = dot(col,vec3(.24,.65,.11));
        vec3 wgFall = mix(col, wgL * vec3(1.63,.86,.27), .76);
        vec3 wgWinter = mix(col, wgL * vec3(1.11,1.,.93), .76);
        col += wgGreen * ((wgFall-col)*uClimateSeason.z + (wgWinter-col)*uClimateSeason.w
          + col*vec3(-.10,.07,-.04)*uClimateSeason.y);
      }
      if (uGroundActive > .5 && P.y > 0.) {
        float wgHeight = clamp(.46*nzB.r + .31*nzC.g + .23*m.h, 0., 1.);
        vec4 wgLayer = wgCover(wgHeight, N.y, paved);
        vec3 wgSurface = wgFinish(col, P, N, wgLayer, .64*nzC.a+.36*m.h,
          max(length(dPx.xz),length(dPy.xz)), 0.);
        col = mix(col, wgSurface, smoothstep(.015,.36,P.y));
      }`);
  } else {
    const eye = road ? 'vWetWorld' : 'vWgFloor';
    if (!road) {
      shader.vertexShader = insert(shader.vertexShader, '#include <common>', 'varying vec3 vWgFloor;');
      shader.vertexShader = insert(shader.vertexShader, '#include <project_vertex>', `
        vec4 wgPos = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wgPos = instanceMatrix * wgPos;
        #endif
        vWgFloor = (modelMatrix * wgPos).xyz;`);
      fs = insert(fs, '#include <common>', 'varying vec3 vWgFloor;');
    }
    fs = insert(fs, '#include <common>', code + paving);
    if (road) {
      const base = 'vec2 wetMask = texture2D(uWetMask, wetUV).rg * wetInside * uWetEnabled;';
      if (!fs.includes(base)) throw new Error('Weather ground needs wet-road surface mask');
      fs = fs.replace(base, base + roadMask);
      fs = insert(fs, 'if (wetMask.r > 0.002)', 'wgLayer.y = max(wgLayer.y, wetMask.g);');
    }
    fs = insert(fs, '#include <opaque_fragment>', `
      if (uGroundActive > .5) {
        vec3 wgN = inverseTransformDirection(normal, viewMatrix);
        vec3 wgP = ${eye};
        float wgPixel = max(length(dFdx(wgP.xz)),length(dFdy(wgP.xz)));
        ${road ? '' : 'vec4 wgLayer = wgCover(wgPaving(wgP.xz),wgN.y,1.);'}
        float wgGrain = clamp(dot(diffuseColor.rgb,vec3(.65,.8,.55)),0.,1.);
        outgoingLight = wgFinish(outgoingLight,wgP,wgN,wgLayer,wgGrain,wgPixel,${road ? '1.' : '0.'});
      }`);
  }
  shader.fragmentShader = fs;
}

function steps(shared) {
  const stamps = shared.uGroundSteps.value;
  const previous = new Vector3();
  let count = 0, stride = 0, left = 1, tracking = false, airborne = false;
  let lastWalker;
  return (dt, state, walker) => {
    const water = shared.uClimateWater.value;
    const snow = water.z, wet = Math.max(water.x,water.y);
    const tracks = snow > .001 || state.sediment > .01;
    const possible = tracks || (wet > .001 && water.w < .98);
    // Compress older tracks as snow falls on top of them. Never draw an
    // airborne path or a long stroke between two different walking areas.
    let keep = 0;
    if (possible) for (let i = 0; i < count; ++i) {
      const stamp = stamps[i];
      stamp.w += dt * (1 + state.snowfall * .8 + state.dust * state.gust * 2.7);
      if (stamp.w < (tracks ? 16 : .86)) stamps[keep++].copy(stamp);
    }
    count = keep;
    state.footfall = false;
    state.trackingSteps = possible && !!walker?.enabled && state.outdoor > .25 && !walker.inWater;
    if (!state.trackingSteps) {
      tracking = false;
    } else {
      const p = walker.worldPosition;
      const dx = p.x - previous.x, dz = p.z - previous.z;
      const travel = Math.hypot(dx, dz);
      if (!tracking || walker !== lastWalker || travel > 1.25) {
        stride = 0;
      } else if (!walker.grounded) {
        stride = 0;
      } else {
        stride += travel;
        if (airborne || stride >= .56) {
          state.footfall = true;
          const angle = travel > .001 ? Math.atan2(dz, dx) : -walker.yaw - Math.PI/2;
          const offset = left * .096;
          if (count === TRACKS) {
            for (let i = 1; i < count; ++i) stamps[i-1].copy(stamps[i]);
            --count;
          }
          stamps[count++].set(p.x + offset*Math.sin(angle), p.z - offset*Math.cos(angle), angle, 0);
          stride = airborne ? 0 : stride % .56;
          left *= -1;
        }
      }
      previous.copy(p);
      tracking = true;
      airborne = !walker.grounded;
      lastWalker = walker;
    }
    shared.uGroundCount.value = count;
    if (!count) return;
    const b = shared.uGroundBoundsXZ.value.set(Infinity, Infinity, -Infinity, -Infinity);
    for (let i = 0; i < count; ++i) {
      const p = stamps[i];
      b.x = Math.min(b.x,p.x-.56); b.y = Math.min(b.y,p.y-.56);
      b.z = Math.max(b.z,p.x+.56); b.w = Math.max(b.w,p.y+.56);
    }
  };
}

// Only materials known to be ground. Atlas pages can mix road and wall
// decals, so never select a generic batched page or an untextured facade.
const pavingKeys = [
  'st-asphalt','st-pavers','st-curb','st-lgutter','st-lid','st-grate',
  'st-dots','st-bars','st-line','st-paint','st-glyphs','st-util','st-paving','st-gravel',
  'plaza-tiles','plaza-granite','plaza-curb','plaza-circle','plaza-inlay',
  'plaza-tactile-dots','plaza-tactile-barsV','plaza-tactile-barsU',
];

export function createWeatherGround({ island, station, scene, uniforms }) {
  const shared = {
    uClimateSeason: uniforms.uClimateSeason, uClimateWater: uniforms.uClimateWater, uClimateAir: uniforms.uClimateAir, uClimateFx: uniforms.uClimateFx,
    uGroundSun: island.U.uSunDir, uGroundSky: island.U.uAmbSky, uGroundKey: island.U.uSunColor,
    uGroundCount: { value: 0 }, uGroundBoundsXZ: { value: new Vector4() },
    uGroundSteps: { value: Array.from({ length: TRACKS }, () => new Vector4()) },
    uGroundActive: { value: 0 }, uSediment: { value: 0 },
  };
  const track = steps(shared);
  const restore = [];
  function attach(targets) {
    for (const [m, kind] of targets) {
      const compile = m.onBeforeCompile, key = m.customProgramCacheKey;
      const cache = key.call(m) + '|weather-ground-' + kind;
      m.customProgramCacheKey = () => cache;
      m.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        patch(shader, kind, shared);
      };
      m.needsUpdate = true;
      restore.push(() => {
        m.onBeforeCompile = compile;
        m.customProgramCacheKey = key;
        m.needsUpdate = true;
      });
    }
  }
  const terrain = new Map([[island.terrain.material,'terrain'], [island.transition.material,'terrain']]);
  for (const mesh of station.groundBlend.meshes) terrain.set(mesh.material, 'terrain');
  attach(terrain);
  // Street materials receive their final lighting and weathering hooks later.
  function installStreets() {
    const targets = new Map();
    const maps = new Set(pavingKeys.map(key => station.ctx.tex.cache.get(key)).filter(Boolean));
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m === station.wetRoad?.material) targets.set(m, 'road');
        else if ((m.isMeshToonMaterial || m.isMeshStandardMaterial) &&
          (maps.has(m.map) || /^(env-terrain-(ground|levee)|street-(glyphs|util-top|util-decals))$/.test(mesh.name))) {
          targets.set(m, 'paving');
        }
      }
    });
    attach(targets);
  }
  return {
    installStreets, shared,
    update(dt, state, walker) {
      const w = shared.uClimateWater.value;
      shared.uSediment.value = state.sediment;
      shared.uGroundActive.value = Math.max(w.x,w.y,w.z,w.w,state.sediment) > .0001 ? 1 : 0;
      track(dt,state,walker);
    },
    dispose() {
      shared.uGroundActive.value = 0;
      for (const undo of restore) undo();
      restore.length = 0;
    },
  };
}

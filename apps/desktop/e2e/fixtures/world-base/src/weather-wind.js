// Installed after the look, so the authored crown, sward and shoreline
// replacements have already run. All weather controls remain live uniforms.
let windGLSL = /* glsl */ `
vec2 wbWindBend(vec2 p) {
  vec2 dir = uClimateWind.xy;
  float t = uClimateWind.w;
  float front = dot(p, dir) * .49 - t * 2.7;
  float side = dot(p, vec2(-dir.y, dir.x));
  float pulse = .63 + .26 * sin(front + .35 * sin(side * .7 + t))
                     + .11 * sin(front * 2.43 + side * .94);
  return dir * (pulse + .29 * uClimateFx.z) * uClimateWind.z;
}
`;

// The input is already lit. Preserve its local light/shadow contrast,
// including the moonlit ramp. Snow sits on exposed tops first.
const seasonGLSL = /* glsl */ `
vec3 wbLeafSeason(vec3 c, float patchK, float exposure, float leaf, float evergreen, float bloom) {
  if (uClimateSeason.x >= 1. && uClimateWater.z + uClimateWater.w <= 0.) return c;
  float l = max(0., dot(c, vec3(.24,.66,.10)));
  vec3 summer = mix(c * vec3(.73,1.09,.89), vec3(.29,.64,.18) * l, bloom);
  vec3 russet = mix(vec3(1.54,.83,.24), vec3(2.27,.43,.12), patchK) * l;
  vec3 fall = mix(c, russet, .91 - .65 * evergreen);
  vec3 winter = mix(vec3(.94,.94,1.02) * l, c, .30 + .38 * evergreen);
  c += leaf * ((summer-c)*uClimateSeason.y + (fall-c)*uClimateSeason.z + (winter-c)*uClimateSeason.w);
  float snow = uClimateWater.z;
  float ice = uClimateWater.w;
  float cap = smoothstep(.97,1.29,exposure + .77 * snow + .21 * patchK);
  float amount = cap * smoothstep(0.,.21,snow) + .32 * ice * exposure * (1.-cap*.72);
  vec3 powder = vec3(.78,.90,1.) * (l + 2.8 * l / (1. + 6. * l));
  return mix(c, powder, clamp(amount,0.,.96));
}
`;

function replace(source, token, replacement) {
  if (!source.includes(token)) throw new Error('Weather shader missing ' + token);
  return source.replace(token, () => replacement);
}

function declare(source, body, names) {
  let header = '';
  for (const name of names) {
    if (!new RegExp('uniform\\s+vec4\\s+uClimate' + name + '\\b').test(source)) {
      header += 'uniform vec4 uClimate' + name + ';\n';
    }
  }
  return replace(source, 'void main', header + body + '\nvoid main');
}

function blades(shader, kind) {
  const paint = kind === 'paint';
  const flower = kind === 'flower';
  const props = kind === 'props';
  let vs = declare(shader.vertexShader, windGLSL, ['Wind','Fx']);
  let fs = declare(shader.fragmentShader, seasonGLSL, ['Water','Season']);
  if (paint) {
    vs = replace(vs, 'vBladeWorld = world.xyz;', `
    if (uClimateWind.z > 0.) world.xz += wbWindBend(world.xz) * min(.23,max(0.,position.y)) * .62;
    vBladeWorld = world.xyz;`);
    fs = replace(fs, 'swardPaint(P, dist, shadow, 0.5, tip)', `wbLeafSeason(
      swardPaint(P, dist, shadow, 0.5, tip), .5+.5*sin(dot(P.xz,vec2(.82,.31))), tip, 1., .30, 0.)`);
  } else {
    if (props) {
      vs = replace(vs, 'wp.xz += wk.xy * 0.35 * _wind.g;', `
      wp.xz += wk.xy * 0.35 * _wind.g;
      if (uClimateWind.z > 0.) wp.xz += wbWindBend(wp.xz) * .27 * _wind.g;`);
    } else {
      const marker = 'vec4 wk = wakeAt(xz);';
      vs = replace(vs, marker, `if (uClimateWind.z > 0.) lean += wbWindBend(xz) * ${flower ? '.47' : '.72'};
      ${marker}`);
    }
    const air = 'col = applyAtmosphere(col, vWorld);';
    const coat = props ? '.5+.5*sin(dot(vWorld.xz, vec2(.57,.93))), clamp(vN.y,0.,1.), leaf, .33, 0.'
      : flower ? 'vInfo.y, mix(.15,.88,step(.5,vInfo.x)), 1., .24, .28*step(.5,vInfo.x)'
      : 'vInfo.y, t, 1., .35, 0.';
    fs = replace(fs, air, `col = wbLeafSeason(col, ${coat});
    ${air}`);
  }
  shader.vertexShader = vs;
  shader.fragmentShader = fs;
}

function canopy(shader, kind) {
  const crown = shader.vertexShader.includes('varying float vStationCrown;');
  const tree = crown || kind === 'cherry-sprays';
  const cherry = kind.startsWith('cherry');
  const grass = kind === 'tuft';
  const wood = kind === 'wood';
  const varying = 'varying vec2 vWbFoliage;\n';
  let vs = declare(shader.vertexShader, varying + windGLSL, ['Wind','Fx']);
  let fs = declare(shader.fragmentShader, varying + seasonGLSL, ['Water','Season']);
  const project = vs.includes('vec4 swp = vec4(transformed, 1.0);')
    ? 'vec4 swp = vec4(transformed, 1.0);' : '#include <project_vertex>';
  const aerial = 'outgoingLight = mix( outgoingLight, bkCol,';
  const opaque = fs.includes(aerial) ? aerial : '#include <opaque_fragment>';
  // Local height pins roots. Use a common world phase and transform
  // the displacement back through each rotated and scaled instance.
  const flex = grass ? 'min(max(position.y,0.),.25) * .56'
    : tree || kind === 'west' || wood ? 'smoothstep(.22,6.,position.y) * .245'
    : 'smoothstep(.01,1.9,position.y) * .103';
  vs = replace(vs, project, `{
    mat4 wbM = modelMatrix;
    #ifdef USE_INSTANCING
      wbM *= instanceMatrix;
    #endif
    vec3 wbPos = (wbM * vec4(transformed,1.)).xyz;
    float wbHue = .5 + .29*sin(dot(wbPos.xz,vec2(.41,.29))) + .21*sin(dot(wbPos.xz,vec2(-.67,.25))+wbPos.y*.67);
    float wbTop = ${grass ? 'smoothstep(.015,.23,position.y)' : 'clamp(normal.y * .78 + .23,0.,1.)'};
    vWbFoliage = vec2(wbHue,wbTop);
    if (uClimateWind.z > 0.) {
      vec2 wbDelta = wbWindBend(wbPos.xz) * (${flex});
      mat3 wbBasis = mat3(wbM);
      vec3 wbScale2 = vec3(dot(wbBasis[0],wbBasis[0]),dot(wbBasis[1],wbBasis[1]),dot(wbBasis[2],wbBasis[2]));
      transformed += (vec3(wbDelta.x,0.,wbDelta.y) * wbBasis) / max(wbScale2,vec3(.0001));
    }
  }
  ${project}`);
  const leaf = crown ? 'vStationCrown' : wood ? '0.' : '1.';
  const evergreen = kind === 'conifer' ? '.97' : grass ? '.36' : '.0';
  fs = replace(fs, opaque, `outgoingLight = wbLeafSeason(outgoingLight, vWbFoliage.x, vWbFoliage.y,
    ${leaf}, ${evergreen}, ${cherry ? '.94' : '0.'});
  ${opaque}`);
  shader.vertexShader = vs;
  shader.fragmentShader = fs;
}

// One expanding impact per jittered cell. The largest radius, centre
// displacement and filter width fit inside a half-cell. Fade unresolved
// rings before they turn into bright single-pixel flicker.
const rainGLSL = /* glsl */ `
vec3 wbRing(vec2 p, float footprint) {
  float rain = uClimateWater.x;
  if (rain <= 0. || footprint > .075) return vec3(0.);
  vec2 cell = p * 1.28;
  vec3 h = fract(floor(cell).xyx * vec3(.1031,.11369,.13787));
  h += dot(h,h.yzx + 19.19);
  h = fract((h.xxy+h.yzz)*h.zyx);
  vec2 d = fract(cell)-.5 + (h.xy-.5)*.22;
  float age = fract(uClimateFx.y * (1.06+.74*h.y) + h.z);
  float r = length(d);
  float dr = r - (.022+.283*age);
  float width = .019 + min(.043,footprint*.94);
  float crest = 1.-smoothstep(.0,width,abs(dr));
  float pulse = smoothstep(0.,.1,age)*(1.-smoothstep(.37,1.,age));
  float visible = rain*(1.-smoothstep(.012,.075,footprint));
  return vec3(d/max(.01,r)*(.26*dr/width),.18)*crest*pulse*visible;
}
`;

function seaSurface(shader) {
  let fs = declare(shader.fragmentShader, rainGLSL, ['Wind','Water','Fx']);
  fs = replace(fs, 'vec2 w1 = vec2(0.36, 0.93);', `
    float wbBlow = uClimateWind.z*(.82+.18*uClimateFx.z);
    vec2 w1 = vec2(.36,.93);
    vec3 wbDrop = wbRing(P.xz,wbWaterFootprint);`);
  // Keep the original phases. Rotate a contribution of the sampled chop
  // instead of multiplying the whole elapsed time by changing wind.
  const normal = 'vec3 N = normalize(n +';
  fs = replace(fs, normal, `
    if (wbBlow > 0.) {
      chop *= 1. + .56*wbBlow;
      ruffle += uClimateWind.xy * (r4.z-.5) * .36 * wbBlow * (1.-smoothstep(8.,65.,dist));
    }
    ruffle += wbDrop.xy;
    ${normal}`);
  fs = replace(fs, 'foam = saturate(foam);', `
    if (wbBlow > 0.) {
      float wbSurf = (1.-smoothstep(7.,52.,shoreD))*beachy*smoothstep(-3.,2.,off);
      float wbLift = max(smoothstep(.09,.35,fold),wbSurf * roll);
      float wbFleck = smoothstep(.45,.71,bubbles+.10*wbLift);
      float wbBreak = wbLift * wbFleck * (.28+.65*wbSurf) * wbBlow;
      foam = max(foam,wbBreak*smoothstep(23.,49.,fd)*(1.-smoothstep(.34,1.1,wbWaterFootprint)));
    }
    foam = saturate(foam);`);
  fs = replace(fs, 'col = mix(col, foamCol, foam);',
    'col = mix(col, foamCol, foam + (1.-foam)*wbDrop.z);');
  shader.fragmentShader = fs;
}

function riverSurface(shader) {
  let fs = declare(shader.fragmentShader, rainGLSL, ['Wind','Water','Fx']);
  fs = replace(fs, 'vec3 P = vWorld;', `vec3 P = vWorld;
    float wbFoot = max(length(dFdx(P.xz)),length(dFdy(P.xz)));`);
  const normal = 'vec3 N = normalize(vec3(nxz.x, 1.0, nxz.y));';
  fs = replace(fs, normal, `
    float wbSheet = 0.;
    vec3 wbGrain = vec3(0.);
    // Grow inwards from the shallow banks, leaving fast water and
    // the lip of the falls clear. Grain is fixed to the river bed.
    if (uClimateWater.w > 0.) {
      wbGrain = ntex(P.xz*2.9).rgb;
      float wbStill = (1.-smoothstep(.045,.28,slope))*(1.-smoothstep(uBrink-14.,uBrink-3.,s));
      float wbBank = max(abs(u),1.-smoothstep(.03,.84,depth));
      float wbEdge = .81-.54*wbBank+.32*(wbGrain.r-.5);
      wbSheet = wbStill*smoothstep(wbEdge-.105,wbEdge+.085,uClimateWater.w);
    }
    vec3 wbDrop = wbRing(P.xz,wbFoot);
    nxz += wbDrop.xy + uClimateWind.xy * uClimateWind.z * (r2.y-.5)*.16;
    nxz = mix(nxz,(wbGrain.gb-.5)*.036,wbSheet);
    ${normal}`);
  const luma = 'float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));';
  fs = replace(fs, luma, `
    col = mix(col,foamCol,wbDrop.z);
    if (wbSheet > 0.) {
      vec3 wbCrack = ntex(P.xz * 36. + wbGrain.gb * 11.).rgb;
      float wbFault = abs(wbGrain.g-.48+.18*(wbGrain.b-.5) + .048*(wbCrack.b-.5));
      float wbVein = 1.-smoothstep(.0,.013+min(.061,wbFoot*.53),wbFault);
      wbVein += .34*(1.-smoothstep(.0,.035+wbFoot,abs(wbCrack.g-.58)))
        * (1.-smoothstep(.035,.15,wbFault));
      wbVein *= 1.-smoothstep(.025,.21,wbFoot);
      float wbPowder = smoothstep(.13,.87,uClimateWater.z + .51*(wbGrain.b-.5));
      vec3 wbBlue = mix(vec3(.11,.31,.38),vec3(.39,.63,.68),wbGrain.r);
      wbBlue += .26*wbVein + .12*(1.-wbSheet) + .11*(wbCrack.r-.5);
      vec3 wbFrozen = mix(wbBlue,vec3(.78,.89,.96),wbPowder);
      col = mix(col, wbFrozen * lightIn, wbSheet*(.94+.06*wbPowder));
    }
    ${luma}`);
  shader.fragmentShader = fs;
}

function plantKind(mesh, material) {
  const n = material.name;
  if (mesh.name.startsWith('meadow-flower-bed-') && material.isShaderMaterial) return 'flower';
  if (material.uniforms?.uFoliage?.value && material.vertexShader?.includes('wp.xz += wk.xy')) return 'props';
  if (n === 'vegetation-hillside-blade-paint') return 'paint';
  if (!material.isMeshToonMaterial && !material.isMeshStandardMaterial && !material.isMeshBasicMaterial) return;
  if (/^vegetation-grove-(stone|floor)$/.test(n)) return;
  if (mesh.name === 'station-lawn-short-grass' || n === 'station-lawn-blades') return 'tuft';
  if (n === 'vegetation-west-wood') return 'wood';
  if (n === 'vegetation-west-leaf') return 'west';
  if (/^vegetation-conifer/.test(n)) return 'conifer';
  if (n === 'sakura:sprays-swaying') return 'cherry-sprays';
  if (/^sakura:(blob|cards)$|^vegetation-cherry/.test(n)) return 'cherry';
  if (/^(env-sway-|sakura:flora|vegetation-(grass|flower|short-sward))/.test(n)) return 'tuft';
  if (/^(vegetation($|-)|foliage-|env-tree)/.test(n)) return 'leaf';
}

export function createWeatherWind({ island, scene, uniforms, cascadeMaterials, bend }) {
  if (bend) windGLSL = bend; // the lab's travelling gusts (light-gust.js)
  const shared = {};
  for (const name of ['uClimateWater','uClimateSeason','uClimateWind','uClimateFx']) shared[name] = uniforms[name];
  const sea = island.water.material.uniforms.uSea;
  const calm = sea.value;
  const installed = new Set();
  const undo = [];
  function hook(material, kind) {
    if (!kind || installed.has(material)) return;
    installed.add(material);
    const compile = material.onBeforeCompile;
    const originalKey = material.customProgramCacheKey;
    const key = originalKey.call(material) + '|season-wind-' + kind;
    material.customProgramCacheKey = () => key;
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms = { ...shader.uniforms, ...shared };
      if (kind === 'sea') seaSurface(shader);
      else if (kind === 'river') riverSurface(shader);
      else if (kind === 'flower' || kind === 'grass' || kind === 'paint' || kind === 'props') blades(shader, kind);
      else canopy(shader, kind);
    };
    material.needsUpdate = true;
    undo.push(() => {
      material.onBeforeCompile = compile;
      material.customProgramCacheKey = originalKey;
      material.needsUpdate = true;
    });
  }

  hook(island.water.material, 'sea');
  hook(cascadeMaterials.cascadeWater, 'sea');
  hook(island.river.material, 'river');
  // Grove fern and one rocky ledge share a material. Split off just
  // the ledge so snow and wind never turn the stone into moving leaves.
  const ledges = new Map();
  function installPlants() {
    // setSward rebuilds every shell during vegetation setup. Bind the new
    // pools and their material factories only after that replacement.
    for (const shell of island.meadow.shells) {
      const make = shell.material;
      const local = Object.hasOwn(shell, 'material');
      shell.material = function () {
        const m = make.call(this);
        hook(m, this.kind);
        return m;
      };
      undo.push(() => { if (local) shell.material = make; else delete shell.material; });
      for (const mesh of shell.pool) hook(mesh.material, shell.kind);
    }
    const plants = new Map();
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      const m = mesh.material;
      if (mesh.name.startsWith('vegetation-grove-ledge') && m.name === 'vegetation-grove-fern') {
        if (!ledges.has(m)) {
          const copy = m.clone();
          copy.onBeforeCompile = m.onBeforeCompile;
          copy.customProgramCacheKey = m.customProgramCacheKey;
          ledges.set(m, copy);
        }
        mesh.material = ledges.get(m);
        undo.push(() => { mesh.material = m; });
        return;
      }
      if (Array.isArray(m)) {
        for (const part of m) plants.set(part, plantKind(mesh, part));
      } else plants.set(m, plantKind(mesh, m));
    });
    for (const [material, kind] of plants) hook(material, kind);
  }
  return {
    installPlants,
    update(dt, state) {
      // Shared by the GPU surface, the analytic CPU wave sampler,
      // the waterfall toe and the player's water-contact queries.
      const target = calm * (1 + state.wind * (.46 + .10 * state.gust));
      sea.value += (target - sea.value) * (1 - Math.exp(-dt * 1.4));
      if (Math.abs(sea.value - target) < .00001) sea.value = target;
    },
    dispose() {
      sea.value = calm;
      for (let i = undo.length - 1; i >= 0; i--) undo[i]();
      for (const copy of ledges.values()) copy.dispose();
      installed.clear();
      ledges.clear();
      undo.length = 0;
    },
  };
}

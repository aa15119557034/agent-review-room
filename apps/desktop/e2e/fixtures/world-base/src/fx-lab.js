import * as THREE from 'three';

// 实验区里并排试几种公开做法（只在 ?lab=1 时安装）。默认开 gtao 和 wet（G / V 键切换）；
// ?fx=agx,gtao 只开列出的几项，?fx=none 全关。
// 都是按公开资料写的简化版，不是原实现：
//   agx      Troy Sobotka 的 AgX 色调曲线（Blender 默认视图变换），用常见的多项式近似
//   neutral  Khronos PBR Neutral 色调曲线（公开规范）
//   gtao     Activision 的 GTAO：屏幕空间按地平线角估算遮挡（Jimenez 等 2016）
//   fog      Inigo Quilez 的高度雾加朝阳散射（iquilezles.org/articles/fog）
//   wet      雨后地面：压暗底色（Lagarde 的湿表面笔记）加屏幕空间反射
//   ramp     卡通分层里常见的明暗交界暖边（我们自己的近似，不是某家的公式）
export const FX_NAMES = Object.freeze(['agx', 'neutral', 'gtao', 'fog', 'wet', 'ramp']);

const DEFAULT_FX = 'gtao,wet';

export const fxUniforms = {
  uFxAgx: { value: 0 }, uFxNeutral: { value: 0 }, uFxGtao: { value: 0 }, uFxFog: { value: 0 }, uFxWet: { value: 0 }, uFxRamp: { value: 0 },
  uFxView: { value: new THREE.Matrix4() }, uFxSun: { value: new THREE.Vector3(0, 1, 0) }, uFxSunColor: { value: new THREE.Color(1, 0.7, 0.4) },
  uFxSkyColor: { value: new THREE.Color(0.35, 0.45, 0.7) }, uFxFloor: { value: 0 },
  uFxCover: { value: null }, uFxCoverBox: { value: new THREE.Vector4() }, // height map from light-rain.js: roofs keep the ground dry
  uFxRain: { value: new THREE.Vector3() }, // rain, time, gust
};

const PARS = /* glsl */`
uniform float uFxAgx, uFxNeutral, uFxGtao, uFxFog, uFxWet, uFxFloor;
uniform mat4 uFxView; // camera matrixWorld
uniform vec3 uFxRain; // rain, time, gust
uniform sampler2D uFxCover;
uniform vec4 uFxCoverBox;
// Share of this spot that is open to the sky, blended over the map's 12.5 cm cells.
float wbFxOpen( vec3 at ) {
  if ( uFxCoverBox.z <= 0.0 ) return 1.0;
  vec2 q = ( at.xz - uFxCoverBox.xy ) * uFxCoverBox.z * 1024.0 - 0.5;
  if ( min( q.x, q.y ) < 1.0 || max( q.x, q.y ) > 1022.0 ) return 1.0;
  ivec2 c = ivec2( q );
  vec2 f = fract( q );
  float top = at.y - uFxCoverBox.w + 0.35;
  vec4 h = step( vec4( texelFetch( uFxCover, c, 0 ).r, texelFetch( uFxCover, c + ivec2( 1, 0 ), 0 ).r, texelFetch( uFxCover, c + ivec2( 0, 1 ), 0 ).r, texelFetch( uFxCover, c + 1, 0 ).r ), vec4( top ) );
  return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y );
}
uniform vec3 uFxSun, uFxSunColor, uFxSkyColor;

float wbGtao( vec2 uv, vec3 P, vec3 N ) {
  const float radius = 1.6;
  vec3 V = normalize( -P );
  float px = min( uProjScale * radius / max( -P.z, 0.5 ), 220.0 );
  float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float visibility = 0.0;
  for ( int s = 0; s < 6; s++ ) {
    float a = ( float( s ) + jitter ) * 0.5235988;
    vec2 dir = vec2( cos( a ), sin( a ) );
    vec3 slice = normalize( vec3( dir, 0.0 ) - V * dot( vec3( dir, 0.0 ), V ) );
    vec3 axis = cross( slice, V );
    vec3 proj = N - axis * dot( N, axis );
    float len = length( proj );
    float gamma = sign( dot( proj, slice ) ) * acos( clamp( dot( proj, V ) / max( len, 1e-4 ), -1.0, 1.0 ) );
    vec2 h = vec2( -1.0 );
    for ( int side = 0; side < 2; side++ ) {
      for ( int i = 0; i < 6; i++ ) {
        float t = ( float( i ) + jitter ) / 6.0;
        vec2 q = uv + dir * ( side == 0 ? -1.0 : 1.0 ) * ( t * t * px + 1.5 ) / uRes;
        vec3 d = wbPos( q ) - P;
        float dist = length( d );
        float c = mix( dot( d / dist, V ), -1.0, smoothstep( radius * 0.6, radius, dist ) );
        h[side] = max( h[side], c );
      }
    }
    float h0 = gamma + max( -acos( h.x ) - gamma, -1.5707963 );
    float h1 = gamma + min( acos( h.y ) - gamma, 1.5707963 );
    float arc = 0.25 * ( -cos( 2.0 * h0 - gamma ) + cos( gamma ) + 2.0 * h0 * sin( gamma ) )
              + 0.25 * ( -cos( 2.0 * h1 - gamma ) + cos( gamma ) + 2.0 * h1 * sin( gamma ) );
    visibility += len * arc;
  }
  return clamp( visibility / 6.0, 0.0, 1.0 );
}

vec3 wbAgx( vec3 c ) {
  // Linear sRGB to AgX inset, log encode, 6th-order contrast fit, outset.
  c = mat3( 0.842479, 0.0423282, 0.0423756, 0.0784336, 0.878469, 0.0784336, 0.0792237, 0.0791661, 0.879143 ) * c;
  vec3 x = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 );
  vec3 x2 = x * x, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  c = mat3( 1.19688, -0.0528969, -0.0529716, -0.0980209, 1.1519, -0.0980434, -0.0990297, -0.0989612, 1.15107 ) * c;
  return pow( max( c, 0.0 ), vec3( 2.2 ) );
}

vec3 wbNeutral( vec3 c ) {
  const float start = 0.8 - 0.04, desat = 0.15;
  float x = min( c.r, min( c.g, c.b ) );
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max( c.r, max( c.g, c.b ) );
  if ( peak < start ) return c;
  float d = 1.0 - start, newPeak = 1.0 - d * d / ( peak + d - start );
  c *= newPeak / peak;
  float g = 1.0 - 1.0 / ( desat * ( peak - newPeak ) + 1.0 );
  return mix( c, vec3( newPeak ), g );
}

// Rain breaks the mirror: opening rings close by, a general tremble further off. Slope of the water film.
vec2 wbFxRipple( vec2 p, float dist ) {
  vec2 s = vec2( 0.0 );
  float t = uFxRain.y;
  for ( int layer = 0; layer < 3; layer++ ) {
    float L = float( layer );
    if ( uFxRain.x <= L * 0.25 ) break;
    vec2 q = p * ( 2.9 + L * 0.8 ) + L * 17.31, cell = floor( q );
    float h = fract( sin( dot( mod( cell, 289.0 ), vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
    float life = t * ( 1.2 + 0.5 * h ) + h * 7.0, age = fract( life );
    float k = fract( h * 57.3 + floor( life ) * 0.618 );
    vec2 from = fract( q ) - 0.5 - ( vec2( k, fract( k * 31.7 ) ) - 0.5 ) * 0.45;
    float r = length( from ), band = r - age * 0.42;
    s += from / max( r, 0.02 ) * sin( band * 48.0 ) * exp( -band * band * 300.0 ) * ( 1.0 - age ) * smoothstep( 0.5, 0.35, r );
  }
  s *= 1.0 - smoothstep( 9.0, 22.0, dist );
  vec2 w = p * 5.0;
  s += 0.32 * vec2( sin( w.x * 1.7 + w.y * 0.6 + t * 6.1 ) + sin( w.y * 3.1 - w.x + t * 7.7 ), sin( w.y * 1.9 - w.x * 0.8 - t * 5.3 ) + sin( w.x * 2.7 + w.y * 1.3 - t * 8.9 ) );
  return s * uFxRain.x;
}

vec3 wbFxScene( vec3 col, vec2 uv ) {
  float depth = wbDepth( uv );
  if ( depth > uFar * 0.9 ) return col;
  vec3 P = wbPos( uv );
  vec3 world = ( uFxView * vec4( P, 1.0 ) ).xyz;
  vec3 eye = uFxView[3].xyz;
  if ( uFxGtao > 0.0 && depth < 90.0 ) {
    float v = wbGtao( uv, P, wbNormal( uv, P ) );
    col *= mix( 1.0, mix( 0.25, 1.0, v ), uFxGtao );
  }
  if ( uFxWet > 0.0 && depth < 80.0 ) {
    vec3 N = wbNormal( uv, P );
    vec3 n = normalize( mat3( uFxView ) * N );
    float flat_ = smoothstep( 0.85, 0.96, n.y ) * ( 1.0 - smoothstep( uFxFloor + 0.5, uFxFloor + 0.9, world.y ) );
    if ( flat_ > 0.0 ) flat_ *= wbFxOpen( world );
    if ( flat_ > 0.0 ) {
      // Puddle noise so the whole ground is not one mirror.
      vec2 p = world.xz;
      float puddle = smoothstep( 0.1 + 0.5 * ( 1.0 - uFxWet ), 0.9 + 0.2 * ( 1.0 - uFxWet ), 0.5 + 0.35 * sin( p.x * 0.9 + sin( p.y * 0.7 ) * 2.0 ) + 0.3 * sin( p.y * 1.3 - p.x * 0.4 ) );
      vec3 up = normalize( transpose( mat3( uFxView ) ) * vec3( 0.0, 1.0, 0.0 ) );
      vec2 ripple = uFxRain.x > 0.0 ? wbFxRipple( p, depth ) : vec2( 0.0 );
      vec3 R = reflect( normalize( P ), normalize( up + transpose( mat3( uFxView ) ) * vec3( ripple.x, 0.0, ripple.y ) * 0.045 ) );
      vec3 hit = vec3( 0.0 );
      float found = 0.0, stepLen = 0.12, t = 0.1;
      for ( int i = 0; i < 48; i++ ) {
        t += stepLen;
        stepLen *= 1.075;
        vec3 q = P + R * t;
        if ( q.z > -0.3 ) break;
        vec2 s = q.xy * uProjScale / ( -q.z ) / uRes + 0.5;
        if ( s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 ) break;
        float gap = -q.z - wbDepth( s );
        if ( gap > 0.02 && gap < stepLen * 2.0 + 0.3 ) {
          hit = texture( tColor, s ).rgb;
          vec2 edge = min( s, 1.0 - s );
          found = smoothstep( 0.0, 0.1, min( edge.x, edge.y ) );
          break;
        }
      }
      vec3 mirror = mix( uFxSkyColor, hit, found );
      float fresnel = 0.02 + 0.98 * pow( 1.0 - clamp( dot( -normalize( P ), up ), 0.0, 1.0 ), 5.0 );
      float wet = flat_ * uFxWet;
      col *= 1.0 - 0.3 * wet;
      col = mix( col, mirror, wet * clamp( fresnel + 0.45 * puddle, 0.0, 0.85 ) * ( 1.0 - 0.4 * uFxRain.x ) );
      col += uFxSkyColor * wet * max( 0.0, ripple.x + ripple.y ) * 0.10 * ( 0.3 + puddle );
    }
  }
  if ( uFxFog > 0.0 ) {
    vec3 ray = world - eye;
    float t = length( ray );
    vec3 rd = ray / t;
    float a = 0.012, b = 0.12;
    float ry = abs( rd.y ) < 1e-3 ? 1e-3 : rd.y;
    float amount = ( a / b ) * exp( -max( eye.y - uFxFloor, 0.0 ) * b ) * ( 1.0 - exp( -t * ry * b ) ) / ry;
    float sun = pow( max( dot( rd, uFxSun ), 0.0 ), 8.0 );
    vec3 fogColor = mix( uFxSkyColor, uFxSunColor, sun );
    col = mix( col, fogColor, clamp( 1.0 - exp( -amount * 1.6 ), 0.0, 0.85 ) * uFxFog );
  }
  return col;
}
`;

/** Patch the composite shader and the lit chunk. Call before the first frame. */
export function installFx({ look, camera, island, sun, floorY }) {
  const material = look.pipeline.finalMat;
  const insert = (needle, replacement) => {
    if (!material.fragmentShader.includes(needle)) throw new Error('Composite shader changed, cannot install experiment effects: ' + needle);
    material.fragmentShader = material.fragmentShader.replace(needle, replacement);
  };
  insert('void main(){', `${PARS}\nvoid main(){`);
  insert('// Shoulder on the brightest channel', 'col = wbFxScene(col, uv);\n    // Shoulder on the brightest channel');
  const curve = 'col = mix(acesFilm(col * 0.92), col * (wbClip / wbPeak), uToon * uHaze);';
  insert(curve, `vec3 wbLinear = col;\n    ${curve}
    if (uFxAgx > 0.5) col = wbAgx(wbLinear);
    if (uFxNeutral > 0.5) col = wbNeutral(wbLinear);`);
  Object.assign(material.uniforms, fxUniforms);
  material.needsUpdate = true;
  fxUniforms.uFxFloor.value = floorY;

  const render = look.render.bind(look);
  look.render = (scene, dt, key) => {
    camera.updateMatrixWorld();
    fxUniforms.uFxView.value.copy(camera.matrixWorld);
    fxUniforms.uFxSun.value.copy(sun.position).sub(sun.target.position).normalize();
    fxUniforms.uFxSunColor.value.copy(sun.color).multiplyScalar(Math.min(sun.intensity, 2) * 0.45);
    fxUniforms.uFxSkyColor.value.fromArray(island.U.uSkyMid.value.toArray()).multiplyScalar(0.55);
    render(scene, dt, key);
  };

  const uniform = (name) => fxUniforms[`uFx${name[0].toUpperCase()}${name.slice(1)}`];
  const wanted = new Set((new URLSearchParams(location.search).get('fx') ?? DEFAULT_FX).split(',').filter(Boolean));
  for (const name of FX_NAMES) uniform(name).value = wanted.has(name) ? 1 : 0;
  addEventListener('keydown', (event) => {
    const name = { KeyG: 'gtao', KeyV: 'wet' }[event.code];
    if (name && !event.repeat) uniform(name).value = 1 - uniform(name).value;
  });
}

/** The warm terminator lives in the lit materials; append before any lit program is compiled. */
export function installLitFx(extraUniforms) {
  extraUniforms.uFxRamp = fxUniforms.uFxRamp;
  THREE.ShaderChunk.lights_pars_begin += '\nuniform float uFxRamp;';
  THREE.ShaderChunk.lights_fragment_end += `
#if defined( RE_IndirectDiffuse ) && NUM_DIR_LIGHTS > 0
{
  float fxNdl = dot( normal, directionalLights[ 0 ].direction );
  float fxBand = exp( -pow( ( fxNdl - 0.12 ) / 0.16, 2.0 ) );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[ 0 ].color * vec3( 0.11, 0.022, 0.008 ) * ( fxBand * uFxRamp );
}
#endif`;
}

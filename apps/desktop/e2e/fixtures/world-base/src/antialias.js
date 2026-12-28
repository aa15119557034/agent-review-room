// 7f: edge smoothing on the finished frame. MSAA resolves the geometry before
// the outline and grade are applied, so their hard one-pixel steps survive it.
// This is an FXAA-style pass: find the luminance edge through a pixel, walk
// along it to both ends, and shift the sample across it by the covered share.
import * as THREE from 'three';

const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 uTexel;
float luma(vec2 uv) { return dot(textureLod(tColor, uv, 0.).rgb, vec3(.299, .587, .114)); }
void main() {
  vec3 rgb = textureLod(tColor, vUv, 0.).rgb;
  float m = dot(rgb, vec3(.299, .587, .114));
  float n = luma(vUv + vec2(0., uTexel.y)), s = luma(vUv - vec2(0., uTexel.y));
  float e = luma(vUv + vec2(uTexel.x, 0.)), w = luma(vUv - vec2(uTexel.x, 0.));
  float hi = max(m, max(max(n, s), max(e, w))), range = hi - min(m, min(min(n, s), min(e, w)));
  if (range < max(.0312, hi * .125)) { gl_FragColor = vec4(rgb, 1.); return; }
  float ne = luma(vUv + uTexel), sw = luma(vUv - uTexel);
  float nw = luma(vUv + vec2(-uTexel.x, uTexel.y)), se = luma(vUv + vec2(uTexel.x, -uTexel.y));
  bool horizontal = abs(nw + sw - 2. * w) + 2. * abs(n + s - 2. * m) + abs(ne + se - 2. * e)
    >= abs(nw + ne - 2. * n) + 2. * abs(w + e - 2. * m) + abs(sw + se - 2. * s);
  float a = horizontal ? s : w, b = horizontal ? n : e;
  bool low = abs(a - m) >= abs(b - m);
  float across = (horizontal ? uTexel.y : uTexel.x) * (low ? -1. : 1.);
  float mean = .5 * ((low ? a : b) + m), limit = .25 * max(abs(a - m), abs(b - m));
  vec2 edge = vUv + (horizontal ? vec2(0., .5 * across) : vec2(.5 * across, 0.));
  vec2 along = horizontal ? vec2(uTexel.x, 0.) : vec2(0., uTexel.y);
  vec2 p = edge - along, q = edge + along;
  float dp = luma(p) - mean, dq = luma(q) - mean;
  for (int i = 1; i < 5; i++) {
    float stride = i < 2 ? 1. : i < 4 ? 2. : 4.;
    if (abs(dp) < limit) { p -= along * stride; dp = luma(p) - mean; }
    if (abs(dq) < limit) { q += along * stride; dq = luma(q) - mean; }
  }
  float toP = horizontal ? vUv.x - p.x : vUv.y - p.y, toQ = horizontal ? q.x - vUv.x : q.y - vUv.y;
  bool ends = ((toP < toQ ? dp : dq) < 0.) != (m - mean < 0.);
  float shift = ends ? .5 - min(toP, toQ) / (toP + toQ) : 0.;
  // Single bright or dark pixels (wires, glints) get a small low-pass.
  float around = (2. * (n + s + e + w) + nw + ne + sw + se) / 12.;
  float dot_ = smoothstep(0., 1., clamp(abs(around - m) / range, 0., 1.));
  shift = max(shift, dot_ * dot_ * .5);
  vec2 uv = vUv + (horizontal ? vec2(0., shift * across) : vec2(shift * across, 0.));
  gl_FragColor = vec4(textureLod(tColor, uv, 0.).rgb, 1.);
}`;

// Sends the pipeline's last pass through an 8-bit buffer and smooths it onto
// the screen. Returns that buffer so start-up can compile against it.
export function installAntialias(pipeline) {
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const material = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: target.texture }, uTexel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });
  // ?aa=off draws the final pass straight to the screen, to measure the cost.
  const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('aa') === 'off';
  const blit = pipeline._blit.bind(pipeline);
  pipeline._blit = (pass, output) => {
    if (off || pass !== pipeline.finalMat || output !== null) return blit(pass, output);
    const { x, y } = pipeline.size;
    if (target.width !== x || target.height !== y) target.setSize(x, y);
    material.uniforms.uTexel.value.set(1 / x, 1 / y);
    blit(pass, target);
    blit(material, null);
  };
  return { target, material };
}

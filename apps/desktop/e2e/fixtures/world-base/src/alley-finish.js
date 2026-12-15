import * as THREE from 'three';

// Unfold the 12 m laundry access at its wall/floor joint. The yard frame
// looks toward -Z. Canvas coordinates below are metres, measured from the
// middle door, with positive Y up the wall and negative Y out on the walk.
const SCALE = 160, WIDTH = 1960, HEIGHT = 640, TOP = 2.825;

function paintAccess() {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const g = canvas.getContext('2d');
  g.setTransform(SCALE, 0, 0, -SCALE, WIDTH / 2, TOP * SCALE);
  function rect(x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }
  function wash(x, y, w, h, from, to, across = false) {
    const grad = g.createLinearGradient(x, y, x + (across ? w : 0), y + (across ? 0 : h));
    grad.addColorStop(0, from);
    grad.addColorStop(1, to);
    rect(x, y, w, h, grad);
  }
  // Restrained mineral colours, a thin sunk joint and a picked-up lower edge.
  // The underpainting on the existing plaster still supplies the brush strokes.
  rect(-6.15, -1.2, 12.3, 4.1, '#828d90');
  function stone(x, y, w, h, colour, bevel) {
    const j = bevel * .5;
    rect(x + j, y + j, w - bevel, h - bevel, colour);
    rect(x + j, y + h - bevel * 1.5, w - bevel, bevel, '#fff5dc88');
    rect(x + j, y + j, bevel, h - bevel, '#f2efda66');
    wash(x + j, y + j, w - bevel, h * .16, '#616e7640', '#78899400');
  }
  const panels = ['#c1c8c7', '#cdd0c8', '#d2d1c8', '#c6ccc8', '#c8c9c2'];
  const courses = [.33, .86, 1.39, 1.92, 2.45, 2.85];
  for (let r = 0; r < courses.length - 1; r++) {
    const y = courses[r], h = courses[r + 1] - y;
    for (let k = 0; k < 10; k++) {
      const x = -6 + (k - (r % 2) * .5) * 4 / 3;
      stone(x, y, 4 / 3, h, panels[(k * 3 + r * 2 + k * r) % 5], .012);
    }
  }
  // Shallow scoring beneath the slab and a mineral wash at the kick course.
  rect(-6, 2.415, 12, .011, '#889596');
  rect(-6, 2.403, 12, .009, '#e8e3cf');
  wash(-6, 2.18, 12, .55, '#42555c00', '#415765ad');
  wash(-6, .338, 12, .25, '#4b666f9e', '#82958500');
  // Pavers follow the actual 1.05 m slab. A narrower row along the outer
  // edge separates the landing from the lower brick path without a new step.
  const slabs = ['#bfc3c1', '#b2bcbf', '#c7c7bf', '#b1baba', '#c5c6c1', '#acb7bb'];
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k <= 20; k++) {
      const x = -6 + (k - .5 * (r % 2)) * .60;
      stone(x, -(r + 1) * .31, .60, .31, slabs[(k * 5 + r * 3 + (k >> 2)) % 6], .014);
    }
  }
  for (let k = 0; k < 12; k++) stone(k - 6, -1.05, 1, .12, '#919e9f', .012);
  rect(-6, -.949, 12, .012, '#616f75');
  wash(-6, 0, 12, -.32, '#364753bb', '#50697a00');
  // Paint contact into the wall at the actual jambs, meter cabinet, notice
  // board and service pipes. These shadows never cover the original signs.
  for (const x of [-4, 0, 4]) {
    for (const side of [-1, 1]) {
      wash(x + side * .59, .35, side * .25, 1.88, '#344754a8', '#34475400', true);
    }
    wash(x - .59, 2.17, 1.18, .22, '#41535b99', '#41535b00');
    wash(x - .56, -.21, 1.12, .21, '#77695700', '#a59677a3');
  }
  for (const [x, w, bottom, top] of [[-3.075, .55, .98, 1.57], [-1.52, .94, 1.25, 1.91]]) {
    wash(x - w / 2, bottom - .12, w, .13, '#37465700', '#374657b0');
    wash(x + w / 2, bottom, .10, top - bottom, '#44505a82', '#44505a00', true);
  }
  for (const x of [-3.05, -2.9, -1.94, 5.6]) {
    wash(x, .36, .13, 2.21, '#30485277', '#30485200', true);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'laundry-rear-finish';
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function finishLaundryAlley(meshes, plaster, rear) {
  const origin = rear.origin;
  for (const mesh of meshes) {
    if (mesh.material !== plaster) continue;
    const { index, attributes: { position, normal } } = mesh.geometry;
    const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    // The builder gives each face its own vertices. Test entire triangles so
    // the first row of the next storey cannot inherit the lower wall finish.
    function surface(i) {
      const x = origin.x - position.getX(i), y = position.getY(i) - origin.y;
      const z = origin.z - position.getZ(i);
      if (Math.abs(x) > 6.001) return 0;
      if (normal.getZ(i) < -.999 && Math.abs(z) < .001 && y >= .019 && y <= 2.711) return 1;
      if (normal.getY(i) > .999 && Math.abs(y) < .001 && z >= -.001 && z <= 1.051) return 2;
      return 0;
    }
    for (let t = 0; t < index.count; t += 3) {
      const side = surface(index.getX(t));
      if (!side || side !== surface(index.getX(t + 1)) || side !== surface(index.getX(t + 2))) continue;
      for (let j = t; j < t + 3; j++) {
        const i = index.getX(j);
        const x = origin.x - position.getX(i);
        const y = side === 1 ? position.getY(i) - origin.y : position.getZ(i) - origin.z;
        uv.setXY(i, .5 + x * SCALE / WIDTH, 1 - (TOP - y) * SCALE / HEIGHT);
      }
    }
    mesh.geometry.setAttribute('alleyUv', uv);
  }
  const finish = paintAccess();
  const previous = plaster.onBeforeCompile, key = plaster.customProgramCacheKey();
  plaster.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.uAlleyFinish = { value: finish };
    shader.vertexShader = 'attribute vec2 alleyUv; varying vec2 vAlleyUv;\n' + shader.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAlleyUv = alleyUv;');
    shader.fragmentShader = 'uniform sampler2D uAlleyFinish; varying vec2 vAlleyUv;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (vAlleyUv.x > 0.0) diffuseColor.rgb *= texture2D(uAlleyFinish, vAlleyUv).rgb * 1.25;`);
  };
  plaster.customProgramCacheKey = () => key + ':laundry-access';
  return finish;
}

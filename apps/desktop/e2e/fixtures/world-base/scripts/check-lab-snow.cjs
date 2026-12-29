// 实验区积雪：开阔的平面积满，边上圆下去，屋檐下和水池不积，细杆不顶雪。
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const { snowField } = await import(pathToFileURL(path.join(__dirname, '../src/light-snow-field.js')));
  const texels = 80, cell = 0.125, height = new Float32Array(texels * texels), blocked = new Uint8Array(texels * texels);
  const fill = (x0, z0, x1, z1, value, into = height) => { for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) into[z * texels + x] = value; };
  fill(10, 10, 30, 22, 3); // a roof
  fill(50, 10, 62, 14, 0.45); // a bench
  fill(40, 40, 41, 41, 6); // a pole
  fill(10, 50, 26, 66, 4, height); fill(10, 50, 26, 66, 1, blocked); // a closed room
  const field = snowField({ height, blocked, texels, cell, x0: 0, z0: 0 }, { x0: 0, z0: 0, x1: 10, z1: 10 }, (x, z) => !(x > 6 && z > 7 && x < 8 && z < 9));
  const at = (x, z) => z * field.w + x, full = 0.42 / cell;
  assert.equal(field.w, texels);
  assert.ok(field.cells[at(70, 40)] && field.reach[at(70, 40)] >= full, 'open ground carries its full depth');
  assert.ok(field.cells[at(20, 16)] && field.h[at(20, 16)] === 3 && field.reach[at(20, 16)] >= full, 'so does the middle of a roof');
  assert.ok(field.reach[at(10, 16)] < 1 && field.reach[at(12, 16)] < full, 'the snow thins out towards the eaves');
  assert.ok(field.cells[at(56, 12)] && Math.abs(field.h[at(56, 12)] - 0.45) < 1e-6, 'a bench gets a cap');
  assert.ok(field.reach[at(56, 12)] > 1 && field.reach[at(50, 12)] < 1, 'which is round');
  assert.equal(field.h[at(40, 40)], 0, 'snow falls past a pole');
  assert.ok(field.reach[at(40, 40)] >= full, 'and lies whole around it');
  assert.equal(field.cells[at(18, 58)], 0, 'nothing inside a closed room');
  assert.equal(field.cells[at(56, 64)], 0, 'nothing on open water');
  console.log(`Lab snow: ${field.cells.reduce((a, b) => a + b, 0)} of ${texels * texels} cells carry snow; roof, bench, pole, room and water as expected.`);
})().catch((error) => { console.error(error); process.exitCode = 1; });

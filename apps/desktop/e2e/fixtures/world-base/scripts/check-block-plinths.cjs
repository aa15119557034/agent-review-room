// CPU check for the shared tower and street facade foundations.
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const url = relative => pathToFileURL(path.resolve(__dirname, '..', relative)).href;
  const three = url('upstream/petalwake/vendor/three/build/three.module.js');
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  try {
    const T = await import(three);

    const { Bucket, frameOf, addPlinth } = await import(url('src/block-common.js'));
    for (const mir of [1, -1]) for (const height of [8.41, -0.12, 37]) {
      const frame = frameOf(-2, height, 17, 0.57, mir);
      const bottom = height - 2.7, top = height + 0.02;
      const b = new Bucket();
      addPlinth(b, frame, 0.19, 0.2, 20.38, 10.36, bottom, top, new T.Color(1, 1, 1));
      const v = i => new T.Vector3().fromArray(b.pos, 3 * i);
      const box = new T.Box3().setFromArray(b.pos);
      assert.equal(box.min.y, bottom, 'footing must reach the sampled terrain minus the sink');
      assert.equal(box.max.y, top, 'footing must stop at the base of the building');
      for (let i = 0; i < b.idx.length; i += 3) {
        const [a, c, d] = b.idx.slice(i, i + 3).map(v);
        const n = new T.Vector3().fromArray(b.nrm, 3 * b.idx[i]);
        assert.ok(c.sub(a).cross(d.sub(a)).normalize().dot(n) > 0.99999, 'outward winding');
      }
    }
    console.log('PASS world elevations and face winding for rotated and mirrored plinths');
  } finally { hook.deregister(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

// Run in a fresh Node process. Use the fixture's Three.js without a renderer.
const assert = require('node:assert/strict');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

async function main() {
  const three = pathToFileURL(path.resolve(__dirname, '../upstream/petalwake/vendor/three/build/three.module.js')).href;
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === 'three' ? { url: three, shortCircuit: true } : next(specifier, context);
  } });
  const { createStationWalker } = await import('../src/station-view.js');
  const { Vector3 } = await import(three);
  hook.deregister();

  global.window = new EventTarget();
  global.document = { pointerLockElement: null };
  const canvas = new EventTarget();
  const walker = createStationWalker({
    spawn: new Vector3(), toLocal: p => p.clone(), cameraToWorld() {},
  }, canvas);
  walker.setView('first');
  walker.setEnabled(true);
  const send = (target, type, data) => target.dispatchEvent(Object.assign(new Event(type), data));
  const down = (pointerId, x) => send(canvas, 'pointerdown', { pointerId, button: 0, clientX: x, clientY: 20 });
  const move = (pointerId, x) => send(window, 'pointermove', { pointerId, clientX: x, clientY: 20 });
  const pose = () => [walker.yaw, walker.pitch];
  function unchanged(action, reason) {
    const before = pose();
    action();
    assert.deepEqual(pose(), before, reason);
  }

  down(3, 10);
  send(window, 'pointercancel', { pointerId: 3 });
  unchanged(() => move(3, 310), 'cancel must end a drag');

  down(0, 10);
  unchanged(() => {
    down(7, 400);
    move(7, 500);
    send(window, 'pointerup', { pointerId: 7 });
    send(window, 'pointercancel', { pointerId: 7 });
  }, 'another pointer must not turn the camera');
  const start = walker.yaw;
  move(0, 30);
  assert.equal(walker.yaw, start - 20 * .0022, 'original drag and origin must survive');
  send(window, 'pointerup', { pointerId: 0 });
  unchanged(() => move(0, 50), 'release must end a drag');

  down(2, 40);
  send(window, 'blur');
  unchanged(() => move(2, 120), 'blur must clear the active pointer');
  down(4, 30);
  walker.setEnabled(false);
  walker.setEnabled(true);
  unchanged(() => move(4, 90), 'route changes must clear the active pointer');

  // Existing scripted captures can omit both pointerId and buttons.
  send(canvas, 'pointerdown', { button: 0, clientX: 310, clientY: 200 });
  const [yaw, pitch] = pose();
  send(window, 'pointermove', { clientX: 413, clientY: 355 });
  assert.deepEqual(pose(), [yaw - 103 * .0022, pitch - 155 * .0022]);
  send(window, 'pointerup');
  unchanged(() => send(window, 'pointermove', { clientX: 310, clientY: 200 }), 'synthetic release');

  document.pointerLockElement = canvas;
  const locked = walker.yaw;
  send(window, 'pointermove', { movementX: 6, movementY: 0 });
  assert.equal(walker.yaw, locked - 6 * .0022, 'pointer lock still uses relative movement');
  document.pointerLockElement = null;
  walker.dispose();
  console.log('PASS walker input: cancel, pointer ownership, release, blur, route reset, scripted drag and lock');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

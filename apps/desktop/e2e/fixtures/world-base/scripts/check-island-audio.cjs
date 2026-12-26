// Run in a fresh Node process. Exercise the same controller used in main.js
// without requiring an audio device or loading an island.
const assert = require('node:assert/strict');
const { stat } = require('node:fs/promises');
const { basename } = require('node:path');

async function main() {
  const { createIslandAudio } = await import('../src/island-audio.js');
  const elements = new Map();
  function element(name) {
    if (!elements.has(name)) elements.set(name, Object.assign(new EventTarget(), {
      setAttribute(key, value) { this[key] = value; },
    }));
    return elements.get(name);
  }
  global.document = Object.assign(new EventTarget(), { querySelector: element, hidden: false });
  element('#music-volume').valueAsNumber = 38;
  element('#effects-volume').valueAsNumber = 65;

  const loads = [], events = [], mixes = [];
  let state = 'idle';
  global.fetch = async url => {
    loads.push(url);
    const file = await stat(url);
    assert.ok(file.isFile() && file.size > 500, url.href);
    return { ok: true, arrayBuffer: async () => basename(url.pathname) };
  };
  global.AudioContext = class {
    createGain() {
      const gain = { setTargetAtTime(value) { this.value = value; } };
      mixes.push(gain);
      return { gain, connect() {} };
    }
    createBufferSource() {
      return { start() { events.push({ file: this.buffer, loop: this.loop }); }, connect() {}, playbackRate: {} };
    }
    async decodeAudioData(bytes) { return bytes; }
    async resume() { state = 'running'; }
    async suspend() { state = 'suspended'; }
    async close() { state = 'closed'; }
  };

  const camera = { position: { x: 0, y: 0, z: 0 } };
  const audio = createIslandAudio(camera, { x: 0, z: 0 });
  const actor = { enabled: true, grounded: true, worldPosition: { x: 0, z: 0 } };
  function move(x, area = 'station') {
    actor.worldPosition.x = x;
    audio.update(actor, area);
  }
  const button = element('#sound-toggle');
  async function click() {
    button.dispatchEvent(new Event('click'));
    const deadline = performance.now() + 3000;
    while (button.disabled) {
      assert.ok(performance.now() < deadline, 'Sound toggle stayed disabled');
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  move(0);
  assert.equal(loads.length, 0);
  assert.equal(state, 'idle');
  const { fetch, setTimeout } = global;
  const report = console.error;
  const errors = [];
  try {
    console.error = (_, error) => errors.push(error.message);
    let expire, pending;
    global.setTimeout = (fn, ms) => {
      assert.ok(ms > 0 && ms <= 15000);
      expire = fn;
    };
    global.fetch = async () => ({ ok: false, status: 503 });
    await click();
    assert.match(errors[0], /HTTP 503/);
    global.fetch = (_, { signal }) => {
      if (!pending) queueMicrotask(expire);
      pending = signal;
      return new Promise(() => {});
    };
    await click();
    assert.equal(errors[1], 'Audio timeout');
    assert.ok(pending.aborted);
    assert.equal(state, 'closed');
    assert.equal(button['aria-pressed'], 'false');
    assert.match(element('#sound-status').textContent, /重试/);
    assert.equal(events.length, 0);
  } finally {
    Object.assign(global, { fetch, setTimeout });
    console.error = report;
  }
  await click();
  assert.equal(button['aria-pressed'], 'true');
  assert.deepEqual(events.filter(e => e.loop).map(e => e.file), ['harbor.mp3', 'wind.mp3', 'falls.mp3']);
  move(0);
  const near = mixes[3].value;
  camera.position.z = 300;
  move(.8);
  assert.ok(mixes[3].value < near * .02);
  assert.equal(events.at(-1).file, 'paving-a.mp3');
  actor.grounded = false;
  move(1.7);
  actor.grounded = true;
  move(20);
  assert.equal(events.length, 5);
  move(20.8, 'trail');
  assert.equal(events.at(-1).file, 'leaves.mp3');
  actor.inWater = true;
  for (const step of [true, false, false, true]) {
    actor.waterStep = step;
    move(actor.worldPosition.x + .4, 'shore');
  }
  assert.deepEqual(events.slice(6).map(e => e.file), ['water-a.mp3', 'water-b.mp3']);
  element('#music-volume').valueAsNumber = 0;
  element('#music-volume').dispatchEvent(new Event('input'));
  assert.equal(mixes[0].value, 0);
  assert.equal(mixes[1].value, .65);
  await click();
  assert.equal(state, 'suspended');
  await click();
  assert.equal(state, 'running');
  assert.equal(loads.length, 9);
  assert.equal(events.filter(e => e.loop).length, 3);
  audio.dispose();
  await click();
  assert.equal(state, 'closed');
  console.log('PASS lazy audio, timeout, retry, mix, ground contact, wake cues, resume and disposal');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

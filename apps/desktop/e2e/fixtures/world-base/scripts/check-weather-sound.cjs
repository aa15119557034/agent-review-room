// Run in a fresh Node process. Inspect scheduled controls, not waveform loudness.
const assert = require('node:assert/strict');

class Param {
  constructor(value = 0) { this.value = value; }
  setTargetAtTime(value, when, tau) {
    assert.ok(Number.isFinite(value) && when >= 0 && tau > 0);
    this.value = value;
  }
  setValueAtTime(value, when) { this.setTargetAtTime(value, when, 1); }
  linearRampToValueAtTime(value, when) { this.setValueAtTime(value, when); }
  exponentialRampToValueAtTime(value, when) {
    assert.ok(value > 0);
    this.setValueAtTime(value, when);
  }
  cancelScheduledValues() {}
}

class AudioNode {
  connect(output) { this.output = output; return output; }
  disconnect() { this.output = null; }
}

const starts = [];
let context, buffers = 0;
class Context {
  constructor() {
    assert.equal(context, undefined);
    context = this;
    this.destination = new AudioNode();
    this.sampleRate = 24000;
    this.currentTime = 0;
  }
  createBuffer(channels, length) {
    buffers++;
    assert.equal(channels, 1);
    const samples = new Float32Array(length);
    return { getChannelData() { return samples; }, duration: length / this.sampleRate };
  }
  createGain() { return Object.assign(new AudioNode(), { gain: new Param() }); }
  createBiquadFilter() { return Object.assign(new AudioNode(), { frequency: new Param(), Q: new Param() }); }
  createBufferSource() {
    return Object.assign(new AudioNode(), {
      playbackRate: new Param(1),
      start(t = 0, offset = 0, length) {
        assert.equal(context.state, 'running');
        assert.ok(this.output && this.buffer);
        if (typeof this.buffer !== 'string') {
          assert.ok(offset >= 0 && offset + (length || 0) <= this.buffer.duration);
          assert.ok(t >= 0 && (this.loop || length > 0));
        }
        this.when = t;
        starts.push(this);
      },
      stop() { this.stopped = true; },
    });
  }
  async decodeAudioData(file) { return file; }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
}

async function main() {
  const { createIslandAudio } = await import('../src/island-audio.js');
  const elements = new Map();
  function element(name) {
    if (!elements.has(name)) elements.set(name, Object.assign(new EventTarget(), {
      valueAsNumber: 65, setAttribute(key, value) { this[key] = value; },
    }));
    return elements.get(name);
  }
  global.document = Object.assign(new EventTarget(), { querySelector: element, hidden: false });
  global.AudioContext = Context;
  global.fetch = async url => ({ ok: true, arrayBuffer: async () => url.pathname.split('/').pop() });
  const button = element('#sound-toggle');
  async function click() {
    button.dispatchEvent(new Event('click'));
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(!button.disabled);
  }

  const audio = createIslandAudio({ position: { x: 0, y: 0, z: 0 } }, { x: 0, z: 0 });
  const actor = { enabled: true, grounded: true, worldPosition: { x: 0, z: 0 } };
  const clear = { outdoor: 1, wind: 0, gust: 0, dust: 0, rain: 0, snowfall: 0, wet: 0,
    ice: 0, snow: 0, flash: 0, thunder: 0 };
  function frame(changes, dx = 0, area = 'station') {
    const n = starts.length;
    if (context?.state === 'running') context.currentTime += .25;
    actor.worldPosition.x += dx;
    audio.update(actor, area, { ...clear, ...changes });
    return starts.slice(n);
  }

  const storm = { rain: 1, wind: .85, gust: .8 };
  frame(storm);
  assert.equal(context, undefined);
  await click();
  frame(clear);
  assert.equal(buffers, 0);
  const loops = frame(storm).filter(v => v.loop);
  assert.equal(loops.length, 3);
  const [wind, rain, spray] = loops.map(v => v.output);
  const levels = () => loops.map(v => v.output.output.gain.value);
  const outside = levels();
  const cutoff = rain.frequency.value;
  assert.ok(outside.every(v => v > 0));
  frame({ ...storm, outdoor: 0 });
  assert.ok(levels().every((v, i) => v > 0 && v < outside[i]));
  assert.ok(rain.frequency.value < cutoff);
  frame({ dust: 1, gust: .3 });
  assert.ok(levels()[0] > 0 && levels()[1] === 0 && levels()[2] > 0);
  const dusty = wind.frequency.value;
  frame({ snowfall: 1 });
  assert.ok(wind.frequency.value < dusty && levels()[0] > 0 && spray.output.gain.value === 0);
  frame(clear);
  assert.deepEqual(levels(), [0, 0, 0]);

  const step = changes => frame(changes, .81).map(v => typeof v.buffer === 'string' ? v.buffer : 'noise');
  assert.deepEqual(step({ snow: 1, ice: 1, wet: 1 }), ['noise', 'noise', 'noise']);
  assert.deepEqual(step({ ice: .8, wet: 1 }), ['noise', 'noise']);
  const wet = step({ wet: 1 });
  assert.deepEqual(wet.slice(0, 2), ['noise', 'noise']);
  assert.match(wet[2], /^paving-[ab]\.mp3$/);
  const indoor = step({ snow: 1, outdoor: 0 });
  assert.equal(indoor.length, 1);
  assert.match(indoor[0], /^paving-[ab]\.mp3$/);
  actor.inWater = actor.waterStep = true;
  const water = frame({ ice: 1 }, .2, 'shore');
  assert.equal(water.length, 1);
  assert.match(water[0].buffer, /^water-[ab]\.mp3$/);
  actor.inWater = false;
  actor.grounded = false;
  assert.deepEqual(step({ snow: 1 }), []);
  actor.grounded = true;

  const effects = element('#effects-volume');
  effects.valueAsNumber = 0;
  effects.dispatchEvent(new Event('input'));
  assert.ok(loops.every(v => v.output.output.output.gain.value === 0));
  effects.valueAsNumber = 65;
  effects.dispatchEvent(new Event('input'));
  const flash = { thunder: 1, flash: 1, gust: .8 };
  const rolls = frame(flash);
  assert.equal(rolls.length, 3);
  assert.deepEqual(frame(flash), []);
  assert.ok(rolls.every(v => v.when > context.currentTime && v.output.output.output === rain.output.output));
  await click();
  assert.equal(context.state, 'suspended');
  assert.deepEqual(frame(storm, .81), []);
  assert.ok(rolls.every(v => v.stopped), 'Pending thunder remains scheduled across mute');
  assert.deepEqual(levels(), [0, 0, 0]);
  await click();
  assert.equal(context.state, 'running');
  assert.deepEqual(frame(clear, .81), []);
  const drops = frame(storm);
  assert.ok(drops.length && levels()[1] > 0);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(context.state, 'suspended');
  assert.ok(drops.every(v => v.stopped));
  assert.deepEqual(levels(), [0, 0, 0]);
  assert.deepEqual(frame(storm, .81), []);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  frame(storm);
  assert.equal(buffers, 1);
  assert.equal(starts.filter(v => v.loop && typeof v.buffer !== 'string').length, 3);
  const chirps = frame({ season: 'summer', temperature: 29, fog: 0 });
  assert.equal(chirps.length, 6);
  context.currentTime += 7;
  assert.equal(frame({ season: 'autumn', gust: .8 }).length, 4);
  audio.dispose();
  await click();
  assert.equal(context.state, 'closed');
  assert.deepEqual(frame(storm, .81), []);
  console.log('PASS weather audio routing, shelter, steps, thunder, mute, visibility and disposal');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

import { weatherSound } from './weather-sound.js';

// Decoding is user-initiated. A silent camera run allocates no audio buffers.
export function createIslandAudio(camera, fall) {
  const button = document.querySelector('#sound-toggle');
  const label = document.querySelector('#sound-label');
  const status = document.querySelector('#sound-status');
  const music = document.querySelector('#music-volume');
  const effects = document.querySelector('#effects-volume');
  const listeners = new AbortController();
  const { signal } = listeners;
  let context, score, foley, air, river, weather, enabled = false;
  let previous, stride = 0, side = false, lastLevel = -1, lastAir = -1;
  const buffers = new Map();

  function gain(output, volume) {
    const node = context.createGain();
    node.gain.value = volume;
    node.connect(output);
    return node;
  }

  function play(name, output = foley, loop = false, rate = 1) {
    const voice = context.createBufferSource();
    voice.buffer = buffers.get(name);
    voice.loop = loop;
    voice.playbackRate.value = rate;
    voice.connect(output);
    voice.start();
  }

  function levels() {
    if (!score) return;
    score.gain.setTargetAtTime(music.valueAsNumber / 100, context.currentTime, .03);
    foley.gain.setTargetAtTime(effects.valueAsNumber / 100, context.currentTime, .03);
  }

  function sync() {
    previous = undefined;
    stride = 0;
    if (enabled && !document.hidden) return context.resume();
    weather?.pause();
    return context.suspend();
  }

  function display() {
    label.textContent = enabled ? '关闭声音' : '开启声音';
    button.setAttribute('aria-pressed', String(enabled));
    status.textContent = enabled ? '潮汐来信' : '';
  }

  async function toggle() {
    button.disabled = true;
    const attempt = new AbortController();
    const loading = AbortSignal.any([signal, attempt.signal]);
    // Fetch accepts a signal, but resume and decodeAudioData can also stall.
    const timeout = setTimeout(() => attempt.abort(new Error('Audio timeout')), 15000);
    const bounded = work => Promise.race([work, new Promise((_, reject) => {
      loading.addEventListener('abort', () => reject(loading.reason), { once: true });
    })]);
    try {
      if (!context) {
        const decoder = new AudioContext();
        context = decoder;
        status.textContent = '正在准备声音…';
        await bounded(decoder.resume());
        const names = ['harbor', 'falls', 'wind', 'paving-a', 'paving-b', 'leaves', 'water-a', 'water-b', 'tick'];
        const requests = names.map(async name => {
          const res = await fetch(new URL('./sound/' + name + '.mp3', import.meta.url), { signal: loading });
          if (!res.ok) throw Error(name + ' HTTP ' + res.status);
          return decoder.decodeAudioData(await res.arrayBuffer());
        });
        const clips = await bounded(Promise.all(requests));
        if (signal.aborted) return;
        names.forEach((name, i) => buffers.set(name, clips[i]));
        score = gain(context.destination, 0);
        foley = gain(context.destination, 0);
        air = gain(foley, 0);
        river = gain(foley, 0);
        levels();
        play('harbor', score, true);
        play('wind', air, true);
        play('falls', river, true);
      }
      enabled = !enabled;
      await bounded(sync());
      if (signal.aborted) return;
      display();
      if (enabled) play('tick');
    } catch (error) {
      if (signal.aborted) return;
      enabled = false;
      display();
      status.textContent = '声音加载失败，点击重试';
      console.error('Island audio', error);
      if (context && context.state !== 'closed') context.close().catch(err => console.error('Island audio close', err));
      context = score = foley = air = river = weather = undefined;
      buffers.clear();
      lastLevel = lastAir = -1;
    } finally {
      clearTimeout(timeout);
      attempt.abort();
      button.disabled = false;
    }
  }

  button.addEventListener('click', toggle, { signal });
  for (const input of [music, effects]) input.addEventListener('input', levels, { signal });
  document.addEventListener('visibilitychange', () => { if (enabled) sync(); }, { signal });
  document.querySelector('#panel').addEventListener('click', event => {
    const target = event.target.closest('button');
    if (enabled && target && target !== button && !target.hasAttribute('data-pin')) play('tick');
  }, { signal });

  return {
    update(walker, area, climate) {
      if (!enabled || document.hidden) return;
      const p = camera.position;
      const distance = Math.hypot(p.x - fall.x, p.z - fall.z, p.y);
      const open = climate?.outdoor === 0 ? .24 : 1;
      const level = open / (1 + (distance / 29) ** 2);
      const coast = area === 'shore' && climate ? .19 * climate.gust : 0;
      const bed = open * (.74 - (climate ? .27 * climate.snow + .14 * (climate.fog ?? 0) : 0) + coast) - level * .50;
      if (Math.abs(lastLevel - level) > .002) {
        river.gain.setTargetAtTime(level * .95, context.currentTime, .32);
        lastLevel = level;
      }
      if (Math.abs(lastAir - bed) > .002) {
        air.gain.setTargetAtTime(Math.max(0, bed), context.currentTime, .45);
        lastAir = bed;
      }
      if (climate && (weather || climate.season === 'summer' || climate.wind || climate.rain || climate.snowfall || climate.dust || climate.ice || climate.snow || climate.wet)) {
        weather ??= weatherSound(context, foley);
        weather.update(climate);
      }
      if (!walker.enabled) { previous = undefined; stride = 0; return; }
      const { x, z } = walker.worldPosition;
      if (previous !== walker) {
        previous = walker;
        this.x = x;
        this.z = z;
        stride = 0;
      }
      const travel = Math.hypot(x - this.x, z - this.z);
      this.x = x;
      this.z = z;
      if (walker.inWater) {
        stride = 0;
        if (!walker.waterStep) return;
      } else if (climate?.trackingSteps) {
        stride = 0;
        if (!climate.footfall) return;
      } else {
        if (!walker.grounded || travel > 1.5) { stride = 0; return; }
        stride += travel;
        if (stride < .74) return;
        stride -= .74;
      }
      side = !side;
      if (!walker.inWater && weather && climate && weather.step(climate)) return;
      const surface = walker.inWater ? 'water' : 'paving';
      const name = area === 'trail' ? 'leaves' : surface + (side ? '-a' : '-b');
      play(name, foley, false, side ? .96 : 1.04);
    },
    dispose() {
      enabled = false;
      listeners.abort();
      buffers.clear();
      if (context) context.close();
    },
  };
}

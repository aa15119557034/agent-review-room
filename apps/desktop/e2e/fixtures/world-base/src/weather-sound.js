// Procedural foley only. A shared noise buffer feeds the moving air,
// rain bed, intermittent taps, rolling thunder and compressed snow.
export function weatherSound(context, output) {
  let seed = 7163;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const noise = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
  const values = noise.getChannelData(0);
  for (let i = 0; i < values.length; i++) values[i] = rand() * 2 - 1;

  function voice(type, hz, q, loop) {
    const node = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    node.buffer = noise;
    node.loop = loop;
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    gain.gain.value = 0;
    node.connect(filter).connect(gain).connect(output);
    return { node, filter, volume: gain.gain };
  }
  const bursts = new Set();
  function burst(hz, level, length, delay, type = 'bandpass', q = .92) {
    const { node, volume } = voice(type, hz, q, false);
    const t = context.currentTime + delay;
    volume.setValueAtTime(0, t);
    volume.linearRampToValueAtTime(level, t + Math.min(.053, length * .08));
    volume.exponentialRampToValueAtTime(.0001, t + length);
    bursts.add(node);
    node.onended = () => bursts.delete(node);
    node.start(t, rand() * .54, length);
  }
  const wind = voice('bandpass', 180, .74, true);
  const rain = voice('lowpass', 6270, -.6, true);
  const spray = voice('bandpass', 2600, .84, true);
  for (const v of [wind, rain, spray]) v.node.start(0, rand() * 3);
  let nextDrop = 0, nextMix = 0, nextRustle = 0, thunder = 0;
  return {
    // Suspension freezes the audio clock, including delayed thunder.
    // Keep the three noise loops but remix them from the next live frame.
    pause() {
      for (const node of bursts) node.stop();
      bursts.clear();
      for (const { volume } of [wind, rain, spray]) {
        volume.cancelScheduledValues(0);
        volume.setValueAtTime(0, context.currentTime);
      }
      nextDrop = nextMix = 0;
    },
    update(s) {
      const t = context.currentTime;
      const shelter = .19 + .81 * s.outdoor;
      if (s.thunder !== thunder) {
        thunder = s.thunder;
        if (s.flash > .01) {
          const delay = .74 + rand() * 1.8;
          burst(127, .65 * shelter, 1.27, delay, 'lowpass');
          burst(79, .85 * shelter, 3.22, delay + .25, 'lowpass');
          burst(58, .62 * shelter, 2.25, delay + .92, 'lowpass');
        }
      }
      if (t >= nextMix) {
        wind.volume.setTargetAtTime(shelter * (.36 * s.gust + .081 * s.snowfall), t, .16);
        wind.filter.frequency.setTargetAtTime(116 + 339 * s.gust + s.dust * 218, t, .25);
        rain.volume.setTargetAtTime(.18 * shelter * s.rain, t, .14);
        rain.filter.frequency.setTargetAtTime(980 + s.outdoor * (960 + 4800 * s.rain), t, .14);
        spray.volume.setTargetAtTime(.084 * shelter * (s.dust + s.rain * s.rain), t, .18);
        nextMix = t + .09;
      }
      // Intermittent insect trills in warm, dry air and brittle leaf
      // rustle on autumn gusts. Dense rain and snow mask both.
      if (t >= nextRustle && s.outdoor && s.rain < .06 && s.snowfall < .03) {
        if (s.season === 'summer' && s.temperature > 19 && s.gust < .54) {
          const hz = 4020 + rand() * 610;
          const dry = (1 - s.fog) * (1 - s.dust) * (1 - s.wet);
          for (let i = 0; i < 6; i++) burst(hz + rand() * 85, .036 * dry, .098, i * .079, 'bandpass', 23);
          nextRustle = t + 1.6 + rand() * 4.8;
        } else if (s.season === 'autumn' && s.gust > .2) {
          for (let i = 0; i < 4; i++) {
            burst(1200 + rand() * 1850, (.035 + .032 * rand()) * s.gust, .15 + rand() * .31, .29 * rand());
          }
          nextRustle = t + .63 + rand() * 1.25;
        }
      }
      if (t > nextDrop && s.rain > .035) {
        burst(790 + rand() * 2800, (.031 + rand() * .083) * shelter * Math.sqrt(s.rain), .033 + rand() * .096, 0);
        nextDrop = t + (.022 + .076 * rand()) / (.15 + s.rain);
      }
    },
    step(s) {
      if (!s.outdoor) return false;
      if (s.snow > .14) {
        burst(400 + rand() * 127, .32, .24, 0);
        burst(2250, .138, .17, .026);
        burst(1340, .098, .125, .091);
        return true;
      }
      if (s.ice > .26) {
        burst(730, .29, .13, 0);
        burst(3900, .13, .087, .043);
        return true;
      }
      if (s.sediment > .2 && s.wet < .02) burst(1640, .13 * s.sediment, .18, 0);
      if (s.wet > .09) {
        burst(670, .25 * s.wet, .18, 0);
        burst(3500, .113 * s.wet, .13, .031);
      }
      return false;
    },
  };
}

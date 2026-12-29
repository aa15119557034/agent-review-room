'use strict';
// The lab's weather looks: shares always sum to one, every preset lands on the sky it names, and the tables are complete.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const src = path.join(__dirname, '..', 'src');
const json = (name) => JSON.parse(fs.readFileSync(path.join(src, name), 'utf8'));
const load = (name) => import(pathToFileURL(path.join(src, name)));

(async () => {
  const { CLOUD_KEYS, LOOKS, easeLooks, lookWeights } = await load('light-looks.js');
  const { climate, presets } = await load('climate.js');
  const expected = { clear: 'clear', breeze: 'breeze', cloudy: 'overcast', mist: 'mist', drizzle: 'rain', rain: 'rain', downpour: 'rain',
    storm: 'storm', dust: 'dust', snow: 'snow', blizzard: 'snow' };
  for (const preset of Object.keys(presets)) {
    const weather = climate();
    weather.set({ preset }, true);
    const shares = lookWeights(weather.state);
    assert.ok(Math.abs(Object.values(shares).reduce((a, b) => a + b, 0) - 1) < 1e-9, `${preset}: shares must sum to one`);
    if (!expected[preset]) continue;
    const top = Object.entries(shares).sort((a, b) => b[1] - a[1])[0][0];
    assert.equal(top, expected[preset], `${preset} shows ${top}`);
  }

  // A change of weather fades: no step in any share between frames.
  const weather = climate();
  weather.set({ preset: 'clear' }, true);
  weather.set({ preset: 'storm' });
  let last = lookWeights(weather.state);
  for (let frame = 0; frame < 600; frame++) {
    weather.update(1 / 60);
    const next = easeLooks(last, lookWeights(weather.state), 1 / 60);
    for (const name of LOOKS) assert.ok(Math.abs(next[name] - last[name]) < 0.02, `${name} jumps at frame ${frame}`);
    assert.ok(Math.abs(Object.values(next).reduce((a, b) => a + b, 0) - 1) < 1e-9, 'shares sum to one while fading');
    last = next;
  }
  assert.ok(last.storm > 0.95, 'storm arrives');

  const table = json('light-sky.json');
  for (const name of LOOKS) {
    const look = table[name];
    assert.ok(fs.existsSync(path.join(src, 'sky-paint', `${look.sheet}.jpg`)), `${name}: sheet`);
    assert.deepEqual(Object.keys(look.cloud).sort(), [...CLOUD_KEYS].sort(), `${name}: cloud`);
    assert.ok(Object.values(look.cloud).every(Number.isFinite) && look.cloud.top > look.cloud.base, `${name}: cloud numbers`);
    for (const part of ['day', 'dusk', 'night']) {
      const own = name === 'clear' || name === 'breeze' ? ['lit', 'shade'] : ['lit', 'shade', 'zenith', 'horizon'];
      for (const colour of own) assert.ok(look[part][colour]?.length === 3 && look[part][colour].every((v) => v >= 0), `${name}.${part}.${colour}`);
    }
  }
  const grade = json('light-grade.json');
  const keys = Object.keys(grade.day).sort();
  for (const part of ['dusk', 'night', 'rain']) assert.deepEqual(Object.keys(grade[part]).sort(), keys, `grade.${part}`);
  console.log(`lab sky: ${Object.keys(presets).length} presets, ${LOOKS.length} looks, 4 grades`);
})().catch((error) => { console.error(error); process.exitCode = 1; });

// Run with node scripts/check-climate.cjs. Simulated time only, no DOM or renderer.
const assert = require('node:assert/strict');

function bounded(state) {
  for (const key of ['rain', 'wet', 'sediment', 'snow', 'ice', 'fog', 'dust', 'snowfall', 'cloud', 'wind', 'gust', 'flash']) {
    const value = state[key];
    assert(Number.isFinite(value) && value >= 0 && value <= 1, `${key} out of range: ${value}`);
  }
}

function run(model, seconds) {
  for (let i = 0; i < seconds * 20; ++i) bounded(model.update(.05));
  return model.state;
}

// setSward replaces both shell pools between starting the water programs
// and installing the plants. Exercise existing meshes and future batches.
async function checkPlantBinding() {
  const { createWeatherWind } = await import('../src/weather-wind.js');
  const original = () => {};
  const material = () => ({ onBeforeCompile: original, customProgramCacheKey: () => 'base' });
  const shells = () => ['grass', 'flower'].map(kind => ({ kind, material, pool: [{ material: material() }] }));
  const initial = shells();
  const island = {
    meadow: { shells: initial }, river: { material: material() },
    water: { material: { ...material(), uniforms: { uSea: { value: 1 } } } },
  };
  const wind = createWeatherWind({
    island, scene: { traverse() {} }, uniforms: {}, cascadeMaterials: { cascadeWater: material() },
  });
  assert.notEqual(island.water.material.onBeforeCompile, original);
  island.meadow.shells = shells();
  wind.installPlants();
  const active = island.meadow.shells.flatMap(s => [s.pool[0].material, s.material()]);
  for (const m of active) assert.notEqual(m.onBeforeCompile, original);
  for (const s of initial) assert.equal(s.material, material);
  wind.dispose();
  for (const m of active) assert.equal(m.onBeforeCompile, original);
  for (const s of island.meadow.shells) assert.equal(s.material, material);
  console.log('PASS weather binding after meadow rebuild, lazy batches and disposal');
}

async function main() {
  await checkPlantBinding();
  const { climate, seasons, presets } = await import('../src/climate.js');
  const names = ['spring', 'summer', 'autumn', 'winter'];
  const types = ['clear', 'breeze', 'cloudy', 'mist', 'drizzle', 'rain', 'downpour', 'storm',
    'dust', 'sleet', 'snow', 'blizzard', 'frost', 'thaw'];
  assert.deepEqual(Object.keys(seasons), names);
  assert.deepEqual(Object.keys(presets).sort(), types.slice().sort());
  const axes = ['rain', 'snowfall', 'fog', 'dust', 'wind', 'cloud'];

  const model = climate();
  const s = model.state;
  function clearSpring() {
    assert.equal(s.season, 'spring');
    assert.equal(s.preset, 'clear');
    assert.equal(s.auto, false);
    assert.deepEqual(s.weights, [1, 0, 0, 0]);
    for (const key of [...axes, 'wet', 'ice', 'snow', 'flash', 'gust']) assert.equal(s[key], 0, key);
  }
  clearSpring();
  model.set({ season: 'summer' });
  run(model, .5);
  assert(s.weights[0] > 0 && s.weights[1] > 0 && s.temperature > 16);
  for (const [i, season] of names.entries()) {
    for (const preset of types) {
      model.set({ season, preset }, true);
      bounded(s);
      assert.equal(s.preset, preset);
      assert.equal(s.season, season);
      assert.deepEqual(s.weights, names.map((_, j) => +(i === j)));
      assert.deepEqual(axes.map(k => s[k]), presets[preset].slice(1));
      if (preset === 'clear') assert.equal(s.temperature, [16, 29, 11, -4][i]);
      run(model, .5);
    }
  }

  model.set({ preset: 'dust', season: 'autumn' }, true);
  run(model, 4);
  assert(s.sediment > .9);
  model.set({ preset: 'clear' });
  run(model, 2);
  assert(s.sediment > s.dust);
  model.set({ preset: 'downpour' });
  run(model, 4);
  assert.equal(s.sediment, 0);

  // Compare early accumulation, before even the strongest shower saturates.
  const wet = ['drizzle', 'rain', 'downpour', 'storm'].map(preset => {
    const m = climate();
    m.set({ season: 'summer', preset });
    return run(m, 2).wet;
  });
  assert(wet.every((x, i) => x > (wet[i - 1] ?? 0)), 'Rain intensity must affect puddles');
  model.set({ season: 'winter', preset: 'clear' }, true);
  model.set({ preset: 'sleet' });
  run(model, 3);
  assert(s.rain > 0 && s.snowfall > 0 && s.ice > 0 && s.wet > 0 && s.snow > 0);
  model.set({ preset: 'blizzard' });
  run(model, 9);
  assert(s.snow > .8 && s.temperature < 0);
  model.set({ preset: 'frost' });
  run(model, 6);
  assert(s.ice > .9);
  const { snow, ice, wet: before } = s;
  model.set({ preset: 'thaw' });
  run(model, 3);
  assert(s.snow < snow && s.ice < ice && s.wet > before && s.temperature > 0, 'Meltwater');
  model.set({ season: 'summer', preset: 'clear' });
  run(model, 55);
  assert.deepEqual([s.snow, s.ice, s.wet], [0, 0, 0]);

  model.set({ preset: 'storm' }, true);
  const start = s.thunder;
  run(model, 2);
  assert.equal(s.thunder, start);
  let peak = 0;
  for (let i = 0; i < 480; ++i) peak = Math.max(peak, model.update(.05).flash);
  assert(s.thunder >= start + 2 && peak > .6, 'Lightning and repeat thunder');
  model.set({ rain: .43, dust: -1, wind: 3, bearing: -20, auto: false });
  run(model, 46);
  assert.deepEqual([s.preset, s.rain, s.dust, s.wind, s.flash], ['custom', .43, 0, 1, 0]);
  assert.equal(model.target.bearing, 340);
  model.set({ season: 'spring', preset: 'clear', auto: false, bearing: 28 }, true);
  clearSpring();
  assert.throws(() => model.set({ season: 'unknown' }));
  assert.throws(() => model.set({ preset: 'unknown' }));
  const priorSettings = { ...model.target };
  assert.throws(() => model.set({ season: 'winter', preset: 'storm', wind: NaN }));
  assert.deepEqual(model.target, priorSettings);

  // Cross north twice. Inspect the actual vector, allowing either a wrapped
  // bearing or an unwrapped one while requiring the short arc in both cases.
  model.set({ auto: true });
  const seen = new Set();
  for (let i = 0; i < 6600; ++i) {
    const x = s.dx, z = s.dz;
    model.update(.1);
    const turn = Math.atan2(z * s.dx - x * s.dz, x * s.dx + z * s.dz);
    assert(turn >= -1e-7 && turn < .09, `Wind reversed at ${i / 10}s: ${turn} rad`);
    seen.add(s.preset);
  }
  assert(seen.size >= 5 && s.auto);
  model.set({ season: 'winter', auto: true });
  run(model, 46);
  assert.equal(s.preset, 'frost');
  model.set({ preset: 'breeze', auto: false });
  run(model, 50);
  assert(!s.auto && s.preset === 'breeze');
  console.log('PASS 4 seasons x 14 presets, rain wetness', wet.map(x => +x.toFixed(3)),
    'freeze/thaw/dry, thunder, manual/reset, auto wind and override');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

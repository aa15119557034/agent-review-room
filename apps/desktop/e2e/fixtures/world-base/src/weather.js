import * as THREE from 'three';
import { climate, seasons, presets } from './climate.js';
import { precipitation } from './precipitation.js';
import { createWeatherSky } from './weather-sky.js';
import { createWeatherRoofs } from './weather-roofs.js';
import { createWeatherGround } from './weather-ground.js';
import { fill } from './glass.js';
import { createWeatherWind } from './weather-wind.js';

function weatherPanel(model, apply, reset, signal) {
  const el = id => document.getElementById(id);
  const { state, target } = model;
  const buttons = [];
  const sliders = [];
  const auto = el('weather-auto');
  for (const [id, entries, field] of [['seasons', seasons, 'season'], ['fronts', presets, 'preset']]) {
    for (const [key, item] of Object.entries(entries)) {
      const button = document.createElement('button');
      button.textContent = field === 'preset' ? item[0] : item;
      button.addEventListener('click', () => apply({ [field]: key, auto: false }), { signal });
      el(id).append(button);
      buttons.push({ button, field, key });
    }
  }
  for (const [key, title] of Object.entries({
    rain: '雨量', snowfall: '降雪', wind: '风力', bearing: '风向', fog: '雾气', dust: '浮尘', cloud: '云量',
  })) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const output = document.createElement('output');
    label.textContent = title;
    input.type = 'range';
    input.id = 'weather-' + key;
    input.setAttribute('aria-label', title);
    input.max = key === 'bearing' ? '359' : '100';
    const scale = key === 'bearing' ? 1 : 100;
    input.addEventListener('input', () => apply({ [key]: input.valueAsNumber / scale, auto: false }), { signal });
    label.append(input, output);
    el('weather-sliders').append(label);
    sliders.push({ input, output, key, scale });
  }
  el('weather-reset').addEventListener('click', reset, { signal });
  auto.addEventListener('change', () => apply({ auto: auto.checked }), { signal });
  const controls = () => {
    auto.checked = target.auto;
    for (const { button, field, key } of buttons) button.setAttribute('aria-pressed', String(target[field] === key));
    for (const { input, output, key, scale } of sliders) {
      input.value = String(Math.round(target[key] * scale)); fill(input);
      output.value = input.value + (scale === 1 ? '°' : '%');
    }
    const sky = target.preset === 'custom' ? '自定' : presets[target.preset][0];
    el('weather-name').textContent = seasons[target.season] + ' · ' + sky;
  };
  const report = () => {
    el('temperature').value = Math.round(state.temperature) + '°C';
    el('surface-report').value = ['积水 ' + Math.round(100 * state.wet), '积雪 ' + Math.round(100 * state.snow),
      '结冰 ' + Math.round(100 * state.ice)].join('%　') + '%';
  };
  controls();
  report();
  return { controls, report };
}

// Bind the final island variants before the town starts loading. The same
// uniform objects are shared by the deferred station and foliage materials.
export function prepareWeatherMaterials({ island, station, scene, cascadeMaterials, bend }) {
  const uniforms = {};
  for (const name of ['Water', 'Air', 'Wind', 'Season', 'Fx']) {
    uniforms['uClimate' + name] = { value: new THREE.Vector4(0, 0, 0, 0) };
  }
  const args = { island, station, scene, uniforms, cascadeMaterials, bend };
  return { uniforms, wind: createWeatherWind(args), ground: createWeatherGround(args) };
}

export function createWeather({ island, station, scene, worldBase, materials, rooms, gustAt }) {
  const model = climate();
  const { state: s, target } = model;
  const { uniforms, wind, ground } = materials;
  const args = { island, station, scene, worldBase, uniforms, rooms };
  wind.installPlants();
  ground.installStreets();
  const sky = createWeatherSky(args);
  const components = [ground, sky];
  const roofs = createWeatherRoofs(args);
  const particles = precipitation(scene, uniforms, island.timeOfDay === 'night', rooms);
  const listeners = new AbortController();
  const local = new THREE.Vector3();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let refresh = 0;
  function set(change, instant = false) {
    model.set(change, instant);
    panel.controls();
    panel.report();
  }
  function reset() {
    set({ season: 'spring', preset: 'clear', auto: false, bearing: 28 }, true);
  }
  const panel = weatherPanel(model, set, reset, listeners.signal);
  function update(dt, walker) {
    const prev = target.preset, dir = target.bearing;
    model.update(dt);
    const { camera } = worldBase;
    if (gustAt) s.gust = gustAt(s, camera.position.x, camera.position.z); // the lab's travelling gusts, where you stand
    station.toLocal(walker.enabled ? walker.worldPosition : camera.position, local);
    const inside = station.indoorCamera?.contains(local) || particles.inside(walker.enabled ? walker.worldPosition : camera.position);
    s.outdoor = inside ? 0 : 1;
    walker.surface = s;
    uniforms.uClimateWater.value.set(s.rain, s.wet, s.snow, s.ice);
    uniforms.uClimateAir.value.set(s.fog, s.dust * (1 - s.rain), s.snowfall, s.cloud);
    uniforms.uClimateWind.value.set(s.dx, s.dz, s.wind, s.drift);
    uniforms.uClimateSeason.value.fromArray(s.weights);
    uniforms.uClimateFx.value.set(reduceMotion.matches ? s.flash * .12 : s.flash, s.time, s.gust, s.outdoor);
    for (const component of components) component.update(dt, s, walker);
    particles.update(dt, s, camera);
    if (prev !== target.preset || dir !== target.bearing) panel.controls();
    if (s.time >= refresh) { panel.report(); refresh = s.time + .25; }
  }
  update(0, worldBase.walker);
  return {
    state: s, groundSteps: ground.shared, set, reset, update, rebaseSky: sky.rebase, setSkyPainter: sky.setPainter, uniforms, roofs: roofs.stats,
    prepareParticles: particles.prepare,
    wind(dt) { wind.update(dt, s); },
    dispose() {
      listeners.abort();
      particles.dispose();
      roofs.dispose();
      wind.dispose();
      for (const component of components.reverse()) component.dispose();
    },
  };
}

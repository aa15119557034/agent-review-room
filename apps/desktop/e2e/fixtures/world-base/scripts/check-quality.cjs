// 画质设置的自检：node scripts/check-quality.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const load = (name) => import(pathToFileURL(path.resolve(__dirname, '../src', name)).href);
  const { OPTIONS, PRESETS, SHADOWS, clean, presetOf, readQuality, storeQuality, createFrameCap } = await load('quality-options.js');
  const { createLevelControl } = await load('frame-pace.js');
  const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  const normal = PRESETS.normal.values;
  for (const [name, { values }] of Object.entries(PRESETS)) {
    assert.deepEqual(clean(values), values, `${name} only uses offered choices`);
    assert.equal(presetOf(values), name);
  }
  for (const { choices, id } of OPTIONS) if (id === 'shadow') for (const [v] of choices) assert.ok(SHADOWS[v]);
  const s = box();
  assert.deepEqual(readQuality('?lab=1', s), { values: normal, keep: true }, 'nothing stored');
  const mine = { ...normal, shadow: 'low', cap: 30 };
  assert.ok(storeQuality(mine, s));
  assert.equal(presetOf(mine), null);
  assert.deepEqual(readQuality('?lab=1', s).values, mine, 'the choice comes back');
  assert.deepEqual(readQuality('?lab=1&scale=0.67', s), { values: normal, keep: false }, 'measuring links do not depend on it');
  assert.deepEqual(readQuality('?quality=smooth', s), { values: PRESETS.smooth.values, keep: false });
  assert.deepEqual(readQuality('?quality=constructor', s).values, mine);
  s.setItem('island-quality-v1', '{"shadow":"nonsense","cap":30}');
  assert.deepEqual(readQuality('', s).values, { ...normal, cap: 30 }, 'an unknown value falls back');
  s.setItem('island-quality-v1', '{broken');
  assert.deepEqual(readQuality('', s).values, normal);
  assert.equal(storeQuality(mine, { setItem() { throw new Error('full'); } }), false);

  // [screen Hz, cap, drawn frames per second]
  for (const [hz, cap, want] of [[65, 0, 65], [65, 60, 65], [65, 30, 32.5], [60, 30, 30], [144, 60, 72], [144, 30, 28.8]]) {
    const c = createFrameCap(), drawn = []; c.cap = cap;
    for (let i = 1; i < 600; i++) { const t = i * 1000 / hz + 0.6 * Math.sin(i * 7); if (c.pass(t) && i > 200) drawn.push(t); }
    const gaps = drawn.slice(1).map((t, i) => t - drawn[i]), mean = gaps.reduce((a, b) => a + b) / gaps.length;
    assert.ok(Math.abs(1000 / mean - want) < 0.5, `${hz} Hz, cap ${cap}: ${(1000 / mean).toFixed(1)}`);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 3, 'evenly spaced');
  }

  const levels = [1, 0.88, 0.77, 0.67], run = (c, ms, n = 3000) => { for (let i = 0; i < n; i++) c.add(ms); return c.level; };
  let c = createLevelControl({ levels, start: 2 });
  c.limit(1, true); assert.equal(run(c, 6), 1, 'never sharper than asked for');
  c.limit(3, true); assert.equal(c.level, 3); assert.equal(run(c, 6), 3);
  c.limit(0, false); assert.equal(c.level, 0); assert.equal(run(c, 25), 0, 'automatic change off: stays');
  c.limit(0, true); assert.equal(run(c, 25), 3, 'on again: gives way');
  console.log('quality ok');
})().catch((error) => { console.error(error); process.exit(1); });

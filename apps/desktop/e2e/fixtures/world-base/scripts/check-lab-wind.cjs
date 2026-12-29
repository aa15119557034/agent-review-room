'use strict';
// The lab's gust field: nothing moves on a calm day, gusts stay in range, and a gust reaches downwind places later.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const { gustAt } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'light-gust.js')));
  const wind = (strength, drift, turn = 0) => ({ wind: strength, drift, dx: Math.sin(turn), dz: Math.cos(turn) });
  assert.equal(gustAt(wind(0, 3), 280, 930), 0);

  let low = Infinity, high = 0;
  for (let i = 0; i < 20000; i++) {
    const g = gustAt(wind(1, i * 0.013, i * 0.7), 200 + (i * 7.3) % 160, 850 + (i * 3.1) % 150);
    low = Math.min(low, g); high = Math.max(high, g);
  }
  assert.ok(low >= 0.22 && high <= 1.5 + 1e-9, `gusts out of range: ${low} to ${high}`);
  assert.ok(low < 0.4 && high > 1.2, 'there must be lulls as well as gusts');

  // Nine metres downwind the same air arrives one unit of travelled wind later.
  for (const turn of [0, 0.49, 2.5]) for (let k = 0; k < 50; k++) {
    const here = gustAt(wind(0.8, k * 0.37, turn), 281, 911);
    const there = gustAt(wind(0.8, k * 0.37 + 1, turn), 281 + 9 * Math.sin(turn), 911 + 9 * Math.cos(turn));
    assert.ok(Math.abs(here - there) < 1e-6, 'a gust must travel with the wind');
  }
  // No jumps from one frame to the next at one place.
  for (let k = 0; k < 4000; k++) {
    const step = Math.abs(gustAt(wind(1, k / 60 * 1.5), 285, 915) - gustAt(wind(1, (k + 1) / 60 * 1.5), 285, 915));
    assert.ok(step < 0.12, `gust jumps by ${step}`);
  }
  console.log(`lab wind: ${low.toFixed(2)} to ${high.toFixed(2)} of the wind's strength`);
})().catch((error) => { console.error(error); process.exit(1); });

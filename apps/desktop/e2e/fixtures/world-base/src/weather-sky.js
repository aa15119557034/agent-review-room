import * as THREE from 'three';

// Use the existing linear HDR resolve. wbD is axial depth, range is the
// metric ray length. The sky has its own cloud/haze calculation.
function installAir(mat, fx) {
  const original = mat.fragmentShader;
  const anchor = 'col *= uExposure;';
  if (!original.includes(anchor)) throw new Error('Weather requires the world-base exposure stage');
  const air = new THREE.Vector4(0, 0, 0, 0);
  const height = new THREE.Vector4();
  Object.assign(mat.uniforms, {
    uClimateFx: fx,
    uAirScatter: { value: air },
    uAirHeight: { value: height },
  });
  mat.fragmentShader = `
    uniform highp vec4 uClimateFx, uAirScatter, uAirHeight;
  ` + original.replace(anchor, `
    if (uAirScatter.w > 0.0 && wbD < uFar * .9) {
      // Mean exponential density along a ray through the low cloud layer.
      // Heights are measured in scale heights relative to the station.
      float h0 = max(0., uAirHeight.w);
      float h1 = max(0., uAirHeight.w + wbD * dot(uAirHeight.xyz, vec3(ray, 1.)));
      float dh = h1 - h0;
      float layer = abs(dh) < .001 ? exp(-h0) : (exp(-h0) - exp(-h1)) / dh;
      float metres = max(0., range - mix(11., 1.5, uClimateFx.w));
      float tau = uAirScatter.w * metres * mix(.16, 1., layer);
      col = mix(uAirScatter.rgb, col, exp(-tau));
    }
    col *= uExposure;`);
  mat.needsUpdate = true;
  return {
    air, height,
    dispose() {
      mat.fragmentShader = original;
      delete mat.uniforms.uClimateFx;
      delete mat.uniforms.uAirScatter;
      delete mat.uniforms.uAirHeight;
      mat.needsUpdate = true;
    },
  };
}

export function createWeatherSky({ island, scene, uniforms, worldBase }) {
  const { U, timeOfDay, stationPlacement } = island;
  const sun = scene.children.find(o => o.isDirectionalLight && o.castShadow);
  const fill = scene.children.find(o => o.isHemisphereLight);
  const sunColor = sun.color.clone(), fillColor = fill.color.clone();
  const lastFill = fill.color.clone(), bounce = fill.groundColor.clone();
  let direct = sun.intensity, ambient = fill.intensity;
  const sky = ['uSkyZenith', 'uSkyMid', 'uSkyHorizon', 'uSkyP0', 'uSkyP1', 'uSkyP4'];
  const base = {};
  for (const key of [...sky, 'uSunColor', 'uSunHalo', 'uAmbSky', 'uAmbGround']) {
    base[key] = U[key].value.clone();
  }
  let night = timeOfDay === 'night', dusk = timeOfDay === 'evening';
  const resolve = installAir(worldBase.look.pipeline.finalMat, uniforms.uClimateFx);
  const deck = U.uDeckColor.value, motion = U.uDeckMotion.value, gain = U.uDeckGain.value;
  const tint = new THREE.Vector3();
  const beam = new THREE.Vector3();
  const diffuse = new THREE.Vector3();
  let dx = 0, dz = 0;
  function restore() {
    for (const key in base) U[key].value.copy(base[key]);
    sun.color.copy(sunColor);
    sun.intensity = direct;
    fill.color.copy(fillColor);
    lastFill.copy(fillColor);
    fill.groundColor.copy(bounce);
    fill.intensity = ambient;
    gain.set(1, 1, 1, 0);
    deck.set(0, 0, 0, 0);
    motion.set(0, 0, 0, 0);
    resolve.air.set(0, 0, 0, 0);
  }

  let painter = null;
  const clear = { base, sunColor, fillColor, bounce };
  function setAir(r, g, b, density, scaleHeight) {
    const m = worldBase.camera.matrixWorld.elements;
    const inv = 1 / scaleHeight;
    resolve.height.set(m[1] * inv, m[5] * inv, -m[9] * inv, (m[13] - stationPlacement.y - 3) * inv);
    resolve.air.set(r, g, b, density);
  }

  function update(dt) {
    // setToon can replace the station hemisphere colour between updates.
    if (!fill.color.equals(lastFill)) fillColor.copy(fill.color);
    if (painter) {
      painter(dt, clear, setAir);
      lastFill.copy(fill.color);
      return;
    }
    const { x: rain, z: snow } = uniforms.uClimateWater.value;
    const { x: fog, y: dust, z: flurry, w: cloud } = uniforms.uClimateAir.value;
    const { y: summer, z: autumn, w: winter } = uniforms.uClimateSeason.value;
    const { x: flash, z: gust } = uniforms.uClimateFx.value;
    const wind = uniforms.uClimateWind.value;
    const cover = Math.max(cloud, .94 * rain, .84 * flurry);
    const mist = Math.min(1, .97 * fog + .84 * dust + .34 * flurry + .22 * rain);
    if (!(cover || mist || summer || autumn || winter || flash || snow)) {
      if (gain.w) restore();
      else lastFill.copy(fill.color);
      return;
    }
    const drift = dt * (.009 + .064 * wind.z + .018 * gust);
    dx += drift * wind.x;
    dz += drift * wind.y;
    motion.set(dx, dz, mist, flash);

    // Both the analytic sky and the street lamps' surroundings are linear.
    // Preserve the night palette instead of filling night fog with daylight.
    const grey = Math.min(1, .73 * cover + .60 * mist);
    const light = night ? .055 : dusk ? .49 : 1;
    const dark = light * (1 - .51 * rain - .16 * cover + .12 * flurry);
    deck.set(
      dark * (.66 + .22 * dust + .09 * autumn - .055 * winter),
      dark * (.76 - .11 * dust),
      dark * (.88 - .45 * dust + .09 * winter - .07 * autumn),
      cover,
    );
    if (night) { deck.x *= .55; deck.y *= .74; }
    if (dusk) { deck.x *= 1.25; deck.z *= .89; }
    setAir(deck.x + .32 * flash, deck.y + .38 * flash, deck.z + .52 * flash,
      .018 * fog + .013 * dust + .0065 * flurry + .0034 * rain + .00028 * cover, 74 - 40 * fog - 22 * dust);

    tint.set(1 + .065 * summer + .14 * autumn - .12 * winter + .18 * dust,
      1 + .026 * summer - .035 * autumn - .09 * dust,
      1 - .065 * summer - .19 * autumn + .16 * winter - .43 * dust);
    for (const key of sky) {
      const v = U[key].value.copy(base[key]);
      const mix = key === 'uSkyZenith' ? grey * .51 : grey;
      v.x = v.x * tint.x * (1 - mix) + deck.x * mix;
      v.y = v.y * tint.y * (1 - mix) + deck.y * mix;
      v.z = v.z * tint.z * (1 - mix) + deck.z * mix;
    }
    const baked = 1 - .48 * grey;
    gain.set(tint.x * baked, tint.y * baked, tint.z * baked, 1);

    // Pass broad moving shadows over the direct light, leaving the original
    // fine-scale terrain shadow field and the baked sun direction intact.
    const bank = .5 + .32 * Math.sin(dx * 2.5 + dz * 1.4) + .18 * Math.sin(dz * 3.1 - dx * 1.2);
    const shade = (1 - cover * (.68 + .22 * bank)) * (1 - mist * .61);
    beam.copy(tint).multiplyScalar(shade);
    beam.x += .47 * flash;
    beam.y += .58 * flash;
    beam.z += .80 * flash;
    U.uSunColor.value.copy(base.uSunColor).multiply(beam);
    U.uSunHalo.value.copy(base.uSunHalo).multiply(tint).multiplyScalar(shade);
    sun.color.copy(sunColor);
    sun.color.r *= beam.x;
    sun.color.g *= beam.y;
    sun.color.b *= beam.z;

    diffuse.set(1 - grey * .10 + .16 * snow, 1 + .13 * snow, 1 + grey * .09 + .11 * snow)
      .multiply(tint).multiplyScalar(1 - .30 * rain + .12 * fog);
    const lightning = flash * (night ? 3.6 : dusk ? 1.8 : 1.05);
    diffuse.x += .74 * lightning;
    diffuse.y += .86 * lightning;
    diffuse.z += lightning;
    U.uAmbSky.value.copy(base.uAmbSky).multiply(diffuse);
    U.uAmbGround.value.copy(base.uAmbGround).multiply(diffuse).multiplyScalar(1 + .38 * snow);
    fill.color.copy(fillColor);
    fill.color.r *= diffuse.x;
    fill.color.g *= diffuse.y;
    fill.color.b *= diffuse.z;
    lastFill.copy(fill.color);
    fill.groundColor.copy(bounce).multiplyScalar(1 + .38 * snow);
    fill.groundColor.r *= diffuse.x;
    fill.groundColor.g *= diffuse.y;
    fill.groundColor.b *= diffuse.z;
  }
  /** The experiment clock (?lab=1) changes the clear-weather values: hand them back, let it write, take the new ones. */
  function rebase(write, period) {
    restore();
    write();
    night = period === 'night';
    dusk = period === 'evening';
    for (const key in base) base[key].copy(U[key].value);
    sunColor.copy(sun.color);
    direct = sun.intensity;
    fillColor.copy(fill.color);
    lastFill.copy(fill.color);
    bounce.copy(fill.groundColor);
    ambient = fill.intensity;
  }
  /** The experiment sky (?lab=1) sets sky, light and air itself, from the clear-weather values of the hour. */
  function setPainter(fn) { painter = fn; }
  return { update, rebase, setPainter, dispose() { restore(); resolve.dispose(); } };
}

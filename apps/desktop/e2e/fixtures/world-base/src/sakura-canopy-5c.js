import * as THREE from 'three';
import { GeoBuilder } from '../upstream/sakuragaoka/src/world/sakura/util.js';

// Preserve the painted blossom atlas, petal sprays and twigs across all three
// bands. The low sky light reaches the sides of the hanging lobes too.
function shadeCrown(material, full) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|sakura-relief' + (full ? '|full' : '');
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    const start = shader.fragmentShader.indexOf('float relief = dot( sprays');
    const end = shader.fragmentShader.indexOf('float leaf = step( 3.5', start);
    if (start < 0 || end < 0) throw new Error('Cherry shading inputs changed');
    shader.fragmentShader = shader.fragmentShader.slice(0, start) + `
          float relief = dot(sprays, vec3(-.10, .19, .26));
          float value = dot(normal, towardLight) + relief + (tone - .5) * .46;
          float edge = clamp(fwidth(value) * .55, .018, .065);
          float side = smoothstep(-.52 - edge, -.52 + edge, value);
          float top = smoothstep(.12 - edge, .12 + edge, value);
          ` + shader.fragmentShader.slice(end);
    // Under a full cover the core only shows between flowers: read as the shade inside the crown, not as a pale lump.
    if (full) {
      const body = 'mix( cherryBody, cherryLeafFace, leaf )';
      if (!shader.fragmentShader.includes(body)) throw new Error('Cherry shading output changed');
      shader.fragmentShader = shader.fragmentShader.replace(body, 'mix(cherryBody * vec3(.86, .7, .78), cherryLeafFace, leaf)');
    }
  };
}

// Four cutouts, each rooted at the top of its cell. Paint the stems first
// so that even the sparse tips have a continuous connection to the crown.
function makeSprays(ctx) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext('2d'), rng = ctx.rng('cherry-sprays');
  for (let cell = 0; cell < 4; cell++) {
    g.setTransform(1, 0, 0, 1, 256 + 512 * (cell % 2), 512 * (cell >> 1));
    const tips = [];
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) * 41, y = 404 - Math.abs(x) * .94 - rng() * 110;
      g.strokeStyle = '#69394e';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(0, 8);
      g.quadraticCurveTo(x * .12, y * .62, x, y);
      g.stroke();
      tips.push([x, y]);
    }
    for (const [x, y] of tips) {
      for (let i = 0; i < 5; i++) {
        g.save();
        g.translate(x + (rng() - .5) * 30, y - rng() * 66);
        g.rotate((rng() - .5) * 2.9 - x * .004);
        const h = 60 + rng() * 46;
        const green = rng() < .49;
        for (const sign of [-1, 1]) {
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(sign * 46, h * .4, 5, h);
          g.fillStyle = green ? (sign < 0 ? '#416259' : '#829977') : (sign < 0 ? '#be5478' : '#ed89a2');
          g.fill();
        }
        g.restore();
      }
      for (let i = 0; i < 8; i++) {
        g.save();
        g.translate(x + (rng() - .5) * 110, y + (rng() - .65) * 128);
        g.rotate(rng() * Math.PI);
        const r = 8 + rng() * 11;
        g.fillStyle = ['#da6287', '#ff99b0', '#ffd6df', '#fff1e5'][Math.floor(rng() * 4)];
        for (let j = 0; j < 5; j++) {
          g.rotate(Math.PI * .4);
          g.beginPath();
          g.ellipse(0, r, r * .69, r, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = '#c24568';
        g.fillRect(-4, -4, 8, 8);
        g.restore();
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = ctx.mat.toon('#ffffff', { map, alphaTest: .43, side: 'double', vertexColors: true, name: 'sakura:sprays' });
  // Both sides share the crown's outward normal, including when seen from below.
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'sakura-sprays';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        // Diffuse transmission in thin petals softens the orange sun on the rim.
        reflectedLight.directDiffuse *= vec3(.32, .47, .69);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.24, .19, .23)
          * dot(irradiance, vec3(.21, .72, .07));
      `);
  };
  return material;
}

// Lab version: round sprays of notched five-petal blossoms from white to pale pink, a deeper pink only underneath, and hardly any leaves.
// The first version had long pointed leaves in dark pink and green, which read as maple from a few metres away.
function makeBlossoms(ctx) {
  const SIZE = 2048, CELL = SIZE / 2, canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d'), rng = ctx.rng('cherry-blossoms');
  const petal = (r) => {
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(-r * .62, r * .28, -r * .58, r * .95, -r * .16, r * 1.02);
    g.lineTo(0, r * .88); // the notch at the tip
    g.lineTo(r * .16, r * 1.02);
    g.bezierCurveTo(r * .58, r * .95, r * .62, r * .28, 0, 0);
    g.fill();
  };
  const blossom = (x, y, r, [edge, heart], open) => {
    g.save();
    g.translate(x, y);
    g.rotate(rng() * 7);
    g.scale(1, .55 + .45 * open); // some are seen from the side
    const fill = g.createRadialGradient(0, 0, r * .08, 0, 0, r);
    fill.addColorStop(0, heart); fill.addColorStop(.42, edge); fill.addColorStop(1, edge);
    for (let j = 0; j < 5; j++) {
      g.rotate(Math.PI * .4);
      g.fillStyle = fill;
      petal(r);
      g.strokeStyle = 'rgba(196,92,140,.2)';
      g.lineWidth = r * .035;
      g.stroke();
    }
    g.strokeStyle = '#c96a86'; g.fillStyle = '#e9b04e'; g.lineWidth = Math.max(1.2, r * .035);
    for (let j = 0; j < 9; j++) {
      const a = j * .7 + rng(), l = r * (.22 + .16 * rng());
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * l, Math.sin(a) * l); g.stroke();
      g.beginPath(); g.arc(Math.cos(a) * l, Math.sin(a) * l, r * .045, 0, 7); g.fill();
    }
    g.restore();
  };
  const shade = [['#e9b0c6', '#cf7f9e'], ['#f0bccf', '#d88aa8']];
  const mid = [['#f7d3e0', '#e698b3'], ['#fbdee8', '#eba5bd']], light = [['#ffeef4', '#f2b0c5'], ['#fff6f9', '#f4bccd'], ['#ffffff', '#f3b8ca']];
  for (let cell = 0; cell < 4; cell++) {
    const ox = CELL * (cell % 2), oy = CELL * (cell >> 1);
    g.save();
    g.beginPath(); g.rect(ox + 6, oy + 6, CELL - 12, CELL - 12); g.clip();
    g.translate(ox + CELL / 2, oy);
    // A few bunches (corymbs) on short twigs, each a round cluster of its own.
    const bunches = Array.from({ length: 7 }, (_, i) => [(i % 3 - 1) * 270 + (rng() - .5) * 120, 250 + Math.floor(i / 3) * 235 + (rng() - .5) * 90 + Math.abs(i % 3 - 1) * -40, 135 + rng() * 50]);
    g.strokeStyle = '#5b3a45';
    for (const [x, y] of bunches) {
      g.lineWidth = 9;
      g.beginPath(); g.moveTo(0, 12); g.quadraticCurveTo(x * .2, y * .6, x, y); g.stroke();
    }
    for (const [colours, count, reach, size, lift] of [[shade, 15, 1, 58, 22], [mid, 17, .95, 60, 0], [light, 17, .8, 56, -26]]) {
      for (const [x, y, wide] of bunches) for (let i = 0; i < count; i++) {
        const a = rng() * 7, d = Math.sqrt(rng()) * wide * reach;
        blossom(x + Math.cos(a) * d, y + Math.sin(a) * d * .85 + lift, size * (.72 + .5 * rng()), colours[Math.floor(rng() * colours.length)], rng());
      }
    }
    // The first young leaves: small, bronze green, only a few.
    for (let i = 0; i < 5; i++) {
      const [x, y, wide] = bunches[Math.floor(rng() * bunches.length)];
      g.save();
      g.translate(x + (rng() - .5) * wide * 1.6, y + wide * .7);
      g.rotate((rng() - .5) * 2);
      g.fillStyle = rng() < .5 ? '#8d8a58' : '#a07a5e';
      g.beginPath(); g.ellipse(0, 26, 13, 34, 0, 0, 7); g.fill();
      g.restore();
    }
    g.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = ctx.mat.toon('#ffffff', { map, alphaTest: .4, side: 'double', vertexColors: true, name: 'sakura:sprays' });
  const compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'sakura-blossoms';
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        // Petals are thin: they pass the light on, so the shaded side stays bright and turns a little warmer pink.
        reflectedLight.directDiffuse *= vec3(.5, .62, .88);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.34, .28, .33)
          * dot(irradiance, vec3(.21, .72, .07));
      `);
  };
  return material;
}

function dressCrown(mesh, ctx, material, full) {
  // The stored normals follow the broad outline. Grow from the actual
  // surface instead, including the undersides of individual hanging pads.
  const { position, color } = mesh.geometry.attributes;
  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', position);
  surface.setIndex(mesh.geometry.index);
  surface.computeVertexNormals();
  const normal = surface.attributes.normal;
  const rng = ctx.rng('sakura-lobes-' + mesh.name);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const batch = new GeoBuilder(), anchors = new Set();
  for (let i = 0; i < position.count; i++) {
    if (color.getY(i) >= 3.5) continue;
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i).normalize();
    if (!full && n.y > .72) continue;
    // Sample each surface cell once so a finer mesh cannot fill the gaps.
    const density = Math.sin(p.x * 2 + p.z);
    // The two street trees stand close to the eye: small enough cells that the sprays overlap everywhere.
    const cell = !full ? .42 : Math.abs(p.x) < 13 && p.z > -22 ? .25 : .36;
    const key = [p.x, p.y, p.z].map(x => Math.floor(x / cell)).join(',');
    if (anchors.has(key)) continue;
    anchors.add(key);
    if (rng() < (full ? .04 : .18 + .16 * density)) continue;
    const size = .38 + .26 * rng() - .08 * density;
    for (let layer = 0; layer < 2; layer++) {
      const angle = rng() * Math.PI;
      const across = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const axis = n.clone().addScaledVector(up, -.65 - rng()).normalize();
      if (full && !layer && n.y > .5) {
        // On top there is nothing to hang from: the spray stands up and leans outwards.
        axis.set(-across.z, .5 + .5 * rng(), across.x).normalize();
      }
      if (layer) {
        // Fold the second spray back over the surface to break up the solid core.
        // In the full cover it lies flat on the surface everywhere, which is what hides the core.
        if (full) across.crossVectors(Math.abs(n.dot(across)) > .8 ? up : across, n).normalize();
        else across.crossVectors(axis, across).normalize();
        axis.crossVectors(across, n).normalize().multiplyScalar(rng() < .5 ? -1 : 1);
      }
      const root = p.clone().addScaledVector(n, layer ? .085 : -.05);
      const length = size * (layer ? 1.39 : .92);
      const art = Math.floor(4 * rng()), base = batch.count;
      // The core used to bring the pale pink; now the flowers have to.
      const tint = (full ? .95 : .72) + .28 * rng();
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const q = root.clone().addScaledVector(axis, length * (layer ? v - .51 : v)).addScaledVector(across, length * (u - .5));
        batch.v(q.x, q.y, q.z, n.x, n.y * .58 - (full ? .05 : .26), n.z, (art % 2 + u) / 2, (2 - (art >> 1) - v) / 2, tint, tint * (full ? 1 : .94), tint * (full ? 1.03 : 1.19));
      }
      batch.t(base, base + 1, base + 2);
      batch.t(base, base + 2, base + 3);
    }
  }
  if (batch.count) {
    const sprays = new THREE.Mesh(batch.build(), material);
    // Decal rays intersect the entire quad, including its transparent margin.
    sprays.userData.noDecal = true;
    ctx.noOutline(sprays);
    mesh.add(sprays);
  }
  return batch.count / 8;
}

/** full: flowers on the tops of the crowns as well, so that the core never shows (lab only for now). */
export function upgradeSakuraCanopy(station, full = false) {
  const sprays = full ? makeBlossoms(station.ctx) : makeSprays(station.ctx);
  // This name makes the wind move the flowers with the core (weather-wind.js). Without it the core sways out through them.
  if (full) sprays.name = 'sakura:sprays-swaying';
  const materials = new Set();
  let anchors = 0;
  station.root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.name.startsWith('sakura-mass-')) return;
    materials.add(mesh.material);
    anchors += dressCrown(mesh, station.ctx, sprays, full);
  });
  for (const material of materials) shadeCrown(material, full);
  return { anchors, materials: materials.size };
}

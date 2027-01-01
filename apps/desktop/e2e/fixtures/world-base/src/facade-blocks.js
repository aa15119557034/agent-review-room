import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { WHITE, hash32, rngFrom, pick, Bucket, frameOf, addPart, addPlinth, addSignQuad, patchAerial } from './block-common.js';
import { SURFACE_NOISE, SURFACE_ON, SURFACE_UNIFORM } from './surface-paint.js';

// Art round 24 / 25 (#254 X-51): the real facade modules (assets/blocks-2026-11-20/street-facade-01..04.glb) replace the r23 placeholder
// `facade` slots. Each slot becomes a row of modules (16 / 20 / 24 m, 10 m deep, +Z towards the street) that tile end to end.
// Everything is merged per cluster into three meshes: flat colours (walls, podium, pilasters, trim, stair cores, plinths), the shared
// 2048 atlas (windows, shops, canopies, air conditioners; evening lit cells go through an emissive map) and the shop signs
// (a small canvas atlas with Japanese shop words). Parameters: massing.json "blocks". ?blocks=off keeps the r23c placeholders.

export const blocksEnabled = () => new URLSearchParams(location.search).get('blocks') !== 'off';
const BASE = '/blocks/';
const MODULES = [1, 2, 3, 4];
const FLOOR = 3.2, GROUND = 4.0, CELL = 1 / 8;


/** massing.json "blocks" -> the params createMassing sees when blocks are on: wide, 10 m deep lots that fit a row of modules, and the
 *  facing of every cluster. ?blocks=off never calls this, so the r23c layout is untouched. */
export function applyBlocksParams(params) {
  const b = params.blocks;
  if (!b) return params;
  const next = JSON.parse(JSON.stringify(params));
  Object.assign(next.facade, b.facade);
  for (const spec of next.clusters) if (spec.kind === 'facade' && b.clusters?.[spec.name]) Object.assign(spec, b.clusters[spec.name]);
  return next;
}

// ---- templates -------------------------------------------------------------------------------------------------------------
const ROLE = { wall: 'wall', podium: 'podium', pilaster: 'pilaster', trim: 'trim', terracotta: 'core' };
const ATLAS_PARTS = new Set(['windows', 'storefront', 'canopy', 'roof-ac', 'wall-ac']);
const ROW_TRIM = new Set(['podium', 'pilasters', 'cornice', 'parapet']);

// Use the exported normals before faceStreet reverses the modules.
// All four GLBs swap the axes on the same face of each window box.
function alignWindowUV(uv, nrm) {
  for (let i = 0, j = 0; i < nrm.length; i += 3, j += 2) {
    if (nrm[i + 2] < -.5) {
      const u = uv[j];
      uv[j] = CELL - uv[j + 1];
      uv[j + 1] = CELL - u;
    } else if (nrm[i + 2] < .5) {
      // The four narrow returns sample the unlit outer frame in every cell.
      uv[j] = CELL * (5 / 128);
      uv[j + 1] = CELL * .5;
    }
  }
}

// All four exports wind every solid box inward. Correct the private
// template arrays before mirroring any lots. Both awning cheeks face +X.
function faceStreet(part) {
  const { pos, nrm, idx } = part;
  const cheek = part.name === 'canopy-side';
  for (let i = 0; i < idx.length; i += 3) {
    if (!cheek || pos[idx[i] * 3] < 0) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  }
  for (let i = 0; i < nrm.length; i += 3) {
    if (cheek && pos[i] > 0) continue;
    for (let j = i; j < i + 3; j++) nrm[j] = -nrm[j];
  }
  // The podium projects 40 cm beyond the wall on the first window row.
  if (part.name === 'windows' || part.name === 'wall-ac') {
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i + 1] < GROUND + FLOOR && pos[i + 2] > 0) pos[i + 2] += .4;
    }
  }
}

// 02 has a projecting first bay, but the shop and windows were authored
// on the straight wall behind it. Return the awning around this step.
function projectCornerBay(t) {
  const end = -t.width / 2 + 4;
  const step = 7.6 - 5.4, upper = 7.6 - 5;
  const awning = [];
  for (const { name, pos, ...attrs } of t.parts) {
    if (name === 'canopy' || name === 'canopy-side') {
      const corner = pos.slice();
      for (let i = 0; i < pos.length; i += 3) {
        if (pos[i] < end) pos[i] = end;
        else corner[i] = end - .08;
        corner[i + 2] += step;
      }
      awning.push({ name, ...attrs, pos: corner });
      continue;
    }
    for (let i = 0; i < pos.length; i += 3) {
      if (name === 'notch-fill') {
        // No overlapping skin along the side of the main body.
        pos[i + 2] = Math.max(pos[i + 2], 5);
      } else if (pos[i] < end && pos[i + 2] > 0) {
        if (name === 'storefront' || name === 'sign-frame-0') pos[i + 2] += step;
        if (name === 'windows' || name === 'wall-ac') pos[i + 2] += pos[i + 1] < GROUND + FLOOR ? step : upper;
      }
    }
  }
  t.parts.push(...awning);
  t.slots.find(s => s.name === 'sign-slot-0').box.translate(new THREE.Vector3(0, 0, step));
  for (const slot of t.vslots) slot.box.translate(new THREE.Vector3(0, 0, upper - .1));
}

// Spare cells in the last row of the local canvas. Keep the returns
// and rear louvred, with one intake on the wall units and two on the roof.
const WALL_AC = 2, ROOF_AC = 3, AC_SIDE = 4, AC_RIBBED = 5, AC_INSET = 6;
function paintCondensers(ctx, cell) {
  for (const tile of [WALL_AC, ROOF_AC, AC_SIDE, AC_RIBBED, AC_INSET]) {
    ctx.save();
    ctx.translate(tile * cell, 7 * cell);
    ctx.scale(cell / 128, cell / 128);
    const strip = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    strip(tile === AC_RIBBED ? '#acb7bc' : tile === AC_INSET ? '#d2c9b5' : '#bdbeb7', 0, 0, 128, 128);
    strip('#e3dfcf', 0, 11, 128, 5);
    strip('#929799', 0, 16, 128, 2);
    strip('#858d91', 0, 110, 128, 7);
    if (tile === AC_SIDE) {
      for (let y = 32; y < 100; y += 9) {
        strip('#737e87', 24, y, 80, 5);
        strip('#d6d4c7', 24, y + 5, 80, 2);
      }
    } else {
      if (tile === AC_RIBBED) {
        // Deep service panel on the left, with a narrow condensate outlet.
        strip('#818b96', 37, 18, 2, 92);
        strip('#d9d9cd', 39, 18, 2, 92);
        strip('#5d7481', 15, 29, 17, 7);
        strip('#878e92', 14, 71, 19, 39);
        strip('#495864', 18, 79, 11, 31);
        strip('#b7b2a4', 22, 85, 5, 32);
      } else if (tile === AC_INSET) {
        strip('#908b82', 87, 20, 28, 85);
        strip('#b9b4a5', 89, 23, 25, 82);
        strip('#686970', 91, 94, 20, 5);
        for (let y = 31; y < 72; y += 8) strip('#74797a', 92, y, 18, 4);
      } else if (tile === WALL_AC) {
        strip('#878d91', 88, 18, 2, 92);
        strip('#607687', 95, 33, 16, 6);
        for (let i = 0; i < 4; i++) strip('#858e93', 95, 78 + i * 6, 16, 3);
      }
      for (const x of tile === ROOF_AC ? [37, 91] : [tile === AC_RIBBED ? 78 : 50]) {
        ctx.save();
        ctx.translate(x, 64);
        ctx.scale(tile === ROOF_AC ? .52 : .78, 1);
        const disk = (color, r) => {
          ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        };
        disk('#e6e1cd', 43);
        disk('#747f88', 40);
        disk('#48576a', 35);
        ctx.fillStyle = '#798692';
        for (let i = 0; i < 3; i++) {
          ctx.rotate(Math.PI * 2 / 3);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-29, -27, 2, -33);
          ctx.quadraticCurveTo(22, -31, 0, 0); ctx.fill();
        }
        if (tile === AC_RIBBED) ctx.rotate(Math.PI / 2);
        if (tile === AC_INSET) {
          strip('#99a1a6', -3, -35, 6, 70);
          strip('#99a1a6', -35, -3, 70, 6);
        }
        for (let y = -28; y <= 28; y += 8) {
          const half = Math.sqrt(35 * 35 - y * y);
          strip('#acb3b3', -half, y - 1, half * 2, 2);
        }
        disk('#455467', 10); disk('#a9aca8', 7);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

// Roll the front edge inwards inside each source box. The original shelf,
// pipe, roof level and mirroring frame remain the placement references.
function shapeCondensers(part) {
  const pos = [], nrm = [], uv = [], idx = [];
  const wallFaces = [WALL_AC, AC_RIBBED, AC_INSET];
  const box = new THREE.Box3();
  for (let offset = 0; offset < part.pos.length; offset += 24 * 3) {
    const { min, max } = box.setFromArray(part.pos.subarray(offset, offset + 24 * 3));
    const front = part.name === 'wall-ac'
      ? wallFaces[((offset + part.pos.length) / 72) % wallFaces.length] : ROOF_AC;
    const w = max.x - min.x, h = max.y - min.y, r = h * .096, lip = h * .036;
    const base = pos.length / 3;
    const vertex = (x, y, z, nx, ny, nz, tile, u, v) => {
      pos.push(x, y, z); nrm.push(nx, ny, nz);
      uv.push((tile + (8 + u * 112) / 128) * CELL, (7 + (8 + v * 112) / 128) * CELL);
    };
    // Twelve points per loop, counter-clockwise from the upper right.
    // Duplicate the wrap's leading loop for the UV seam at the bevel.
    for (let loop = 0; loop < 5; loop++) for (let i = 0; i < 12; i++) {
      const corner = Math.floor(i / 3), angle = (corner * 2 + i % 3) * Math.PI / 4;
      const nx = Math.cos(angle), ny = Math.sin(angle), radius = loop === 4 ? r - lip : r;
      const x = (corner === 0 || corner === 3 ? max.x - r : min.x + r) + nx * radius;
      const y = (corner < 2 ? max.y - r : min.y + r) + ny * radius;
      const u = (x - min.x) / w, v = (max.y - y) / h;
      if (loop === 0) vertex(x, y, min.z, 0, 0, -1, AC_SIDE, u, v);
      else if (loop === 4) vertex(x, y, max.z, 0, 0, 1, front, u, v);
      else if (loop === 3) vertex(x, y, max.z - lip, nx, ny, 0, front, u, v);
      else vertex(x, y, loop === 1 ? min.z : max.z - lip, nx, ny, 0, AC_SIDE, loop - 1, v);
    }
    for (let i = 0; i < 12; i++) {
      for (const loop of [12, 36]) {
        const a = base + loop + i, b = base + loop + (i + 1) % 12;
        idx.push(a, b, b + 12, a, b + 12, a + 12);
      }
      if (i > 0 && i < 11) {
        idx.push(base, base + i + 1, base + i, base + 48, base + 48 + i, base + 49 + i);
      }
    }
  }
  Object.assign(part, { pos, nrm, uv, idx });
}

function shopMetal(ctx, cell) {
  const strip = (color, x, y, w, h) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  // Keep the glass and original evening light mask clear of the narrow frame returns.
  for (let i = 0; i < 32; i++) {
    ctx.save();
    ctx.translate((i % 8) * cell, Math.floor(i / 8) * cell);
    ctx.scale(cell / 128, cell / 128);
    strip('#a09d94', 10, 14, 108, 2);
    strip('#797981', 10, 16, 2, 95);
    strip('#464451', 115, 16, 3, 97);
    strip('#262834', 16, 20, 96, 3);
    strip('#747884', 61, 23, 2, 82);
    strip('#353340', 64, 23, 2, 82);
    strip('#9b9890', 16, 106, 96, 2);
    strip('#c7bcaa', 8, 113, 112, 2);
    strip('#4d4850', 8, 119, 112, 3);
    ctx.restore();
  }

  shutterPaint(ctx, cell, strip);
}

function shutterPaint(ctx, cell, strip) {
  const finishes = ['#838d91', '#978e83', '#7c8984', '#85828b', '#929397', '#798793', '#968b85', '#838784'];
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(i * cell, 4 * cell);
    ctx.scale(cell / 128, cell / 128);
    const pitch = [6, 9, 7, 5, 8, 10, 6, 7][i];
    const split = i === 2 || i === 6;
    const foot = [110, 105, 109, 110, 104, 108, 106, 110][i];
    const dark = '#353a47', edge = '#bbb6a9';
    strip(finishes[i], 8, 12, 112, foot - 12);
    // Baked folds, with a softer return on wider insulated sections.
    for (let y = foot - pitch; y >= 12; y -= pitch) {
      strip('rgba(239,237,217,.24)', 8, y, 112, 1);
      strip('rgba(47,49,65,.14)', 8, y + pitch - 3, 112, 2);
      strip('rgba(29,34,53,.48)', 8, y + pitch - 1, 112, 1);
    }
    if (i === 0 || i === 4 || i === 7) {
      const enamel = ['#526e71', '#6d6573', '#70625a'][i === 0 ? 0 : i === 4 ? 1 : 2];
      strip(enamel, 8, foot - pitch * 3, 112, pitch - 1);
      strip(enamel, 8, foot - pitch * 2, 112, 2);
    }
    // Recessed inspection slots, kept dark even when upstairs lights come on.
    if (i === 1 || i === 5) {
      const y = foot - pitch * 6;
      for (const x of i === 1 ? [24, 72] : [14, 48, 82]) {
        strip(edge, x, y, 32, pitch + 1);
        strip(dark, x, y, 32, pitch);
        strip('#566675', x + 2, y + 2, 28, pitch - 3);
        strip('#8695a0', x + 2, y + 2, 28, 2);
      }
    }
    const falloff = ctx.createLinearGradient(0, 14, 0, foot);
    falloff.addColorStop(0, 'rgba(27,28,40,.34)');
    falloff.addColorStop(.24, 'rgba(27,28,40,0)');
    falloff.addColorStop(.68, 'rgba(210,223,230,.06)');
    falloff.addColorStop(1, 'rgba(33,38,56,.14)');
    strip(falloff, 8, 12, 112, foot - 12);
    // A dark seal below the angle and a narrow threshold in front of it.
    strip('#484c56', 8, foot, 112, 121 - foot);
    strip(i % 2 ? '#737884' : '#77716a', 8, foot + 2, 112, 115 - foot);
    strip(edge, 8, foot, 112, 2);
    strip('#272a34', 8, 118, 112, 3);
    strip('#928b82', 5, 121, 118, 2);
    for (const x of split ? [8, 64, 120] : [8, 120]) {
      strip('rgba(31,36,50,.30)', x - 6, 12, 12, 106);
      strip(dark, x - 3, 12, 6, 109);
      strip('#85848a', x - 2, 12, 4, 108);
      strip(edge, x - 2, 12, 1, 108);
    }
    for (const x of split ? [36, 92] : i % 2 ? [28, 100] : [64]) {
      strip(dark, x - 7, foot + 2, 14, 6);
      strip('#d1cab7', x - 5, foot + 3, 10, 2);
      strip('#606372', x - 5, foot + 5, 10, 1);
    }
    if (i % 2) {
      strip('#4e5059', 60, foot + 3, 8, 9);
      strip(edge, 61, foot + 4, 6, 6);
      strip(dark, 63, foot + 6, 2, 3);
    }
    ctx.restore();
  }
}

// The canopy uses only the first cell of row six. Use the space beside it
// and below the shutters for display windows without another texture bind.
const DISPLAYS = [
  { words: ['八百屋'], col: 0, width: 1, frame: '#775239' },
  { words: ['本', '文具'], col: 1, width: 2, frame: '#79493a' },
  { words: ['喫茶', '珈琲', '洋食', '菓子'], col: 3, width: 2, frame: '#345859' },
  { words: ['花'], col: 5, width: 2, frame: '#536e5b' },
  { words: ['薬'], col: 7, width: 1, frame: '#597485' },
];

function paintDisplays(ctx, ectx, cell, evening) {
  const rect = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const oval = (c, x, y, w, h, a = 0) => {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.ellipse(x, y, w, h, a, 0, Math.PI * 2); ctx.fill();
  };
  const ink = '#253240', oak = '#bd8251', paper = '#f9dc9f';
  for (const { col, width, frame } of DISPLAYS) {
    const rng = rngFrom(hash32(419, col)), rows = col === 0 ? 1 : 2;
    ctx.save();
    ctx.translate(col * cell, 5 * cell);
    ctx.scale(width * cell / 256, rows * cell / 256);
    ctx.beginPath(); ctx.rect(0, 0, 256, 256); ctx.clip();
    rect(ink, 0, 0, 256, 256);
    const glow = ctx.createLinearGradient(0, 40, 0, 212);
    glow.addColorStop(0, '#453844'); glow.addColorStop(.25, col === 7 ? '#a8c3bf' : '#b98256');
    glow.addColorStop(1, '#323342');
    rect(glow, 10, 32, 236, 206);
    if (col === 0) {
      rect('#394138', 10, 55, 236, 160);
      for (const [x, y, fruit, leaf] of [
        [48, 119, '#e8cd7b', '#909f43'], [204, 119, '#d94733', '#e66b3b'],
        [48, 184, '#bb5142', '#e3833f'], [204, 184, '#73a43c', '#cccc50'],
      ]) {
        rect('#513834', x - 36, y - 22, 72, 35);
        for (let j = 0; j < 3; j++) for (let k = 0; k < 5; k++) {
          const a = x - 26 + k * 13 + rng() * 6, b = y - 37 + j * 13 - rng() * 8;
          const r = 7 + rng() * 2.6;
          oval('#23172ad6', a + 1, b + 2, r + 1, r);
          oval(rng() < .5 ? fruit : leaf, a, b, r, r);
          oval('#76302046', a + 2, b + 3, r - 2, r - 3);
          if (rng() > .39) {
            rect('#503328', a, b - r - 1, 1.6, 4);
            oval('#456333', a + 4, b - r, 5, 2.5, -.5);
            oval('#a5bc54', a + 3, b - r - 1, 3.4, 1, -.5);
          }
          oval('#fff6c2c9', a - 3, b - 3, 2.5, 1.6, -.68);
        }
        rect('#9e5d3e', x - 36, y - 8, 72, 25);
        rect('#d48b50', x - 36, y - 8, 72, 7);
        for (const dx of [-33, 27]) {
          rect('#cd8151', x + dx, y - 8, 6, 23);
          for (const dy of [-4, 10]) oval('#693e32', x + dx + 3, y + dy, 1.5, 1.5);
        }
        rect('#632f28', x - 27, y + 5, 54, 2);
        rect('#f8ca88', x - 27, y - 8, 54, 1.5);
        rect('#4c3333', x - 17, y - 5, 34, 19);
        rect(paper, x - 16, y - 7, 32, 18);
        rect('#b74c35', x - 13, y - 5, 7, 13);
        rect(ink, x - 3, y - 3, 15, 2.8);
        rect(ink, x - 3, y + 3, 8 + Math.floor(6 * rng()), 2);
        oval('#ffe4b8', x - 9.5, y + 1, 2, 2.4);
      }
    } else if (col === 1 || col === 7) {
      const colors = col === 1 ? ['#b75642', '#e0ac67', '#518385', '#486485', '#8b4033', '#edd79c']
                               : ['#e1ddd9', '#6ba6b6', '#849eb5', '#ccdbdb', '#a1bcab'];
      for (const y of [102, 148, 194]) {
        rect('#3a3337', 13, y - 35, 230, 43);
        for (let x = 16; x < 231;) {
          const w = col === 1 ? 4 + rng() * 9 : 15;
          const h = col === 1 ? 20 + rng() * 15 : 21 + 6 * (Math.floor(x / 50) % 2);
          rect(pick(rng, colors), x, y - h, w, h);
          rect(paper, x, y - h + 4, w, 2);
          rect(col === 1 ? '#733e36' : '#317984', x, y - 8, w, 4);
          x += w + 1;
        }
        rect(oak, 10, y, 236, 5); rect('#ebc27c', 11, y, 234, 1);
      }
      // A few front-facing editions interrupt the rows of spines.
      if (col === 1) for (const [x, y, c] of [[28, 148, '#e28554'], [132, 194, '#d0b676'], [186, 102, '#5d948f']]) {
        rect(ink, x - 2, y - 36, 29, 36); rect(c, x, y - 35, 26, 35);
        oval(paper, x + 13, y - 21, 8, 8); rect(ink, x + 3, y - 8, 20, 3);
      }
    } else if (col === 3) {
      rect('#513839', 12, 129, 232, 68);
      for (let x = 18; x < 242; x += 14) {
        rect('#b57746', x, 132, 9, 40); rect('#493134', x + 1, 139, 6, 21);
      }
      for (const [x, y] of [[54, 94], [118, 83], [201, 100]]) {
        rect(ink, x, 28, 2, y - 28);
        const halo = ctx.createRadialGradient(x, y, 2, x, y, 50);
        halo.addColorStop(0, '#ffdf8e'); halo.addColorStop(1, '#ffbd4900');
        rect(halo, x - 50, y - 50, 100, 100);
        oval('#ffefad', x, y, 11, 9); oval('#783f31', x, y - 8, 19, 7);
        rect('#ffe7ac', x - 18, y - 5, 36, 3);
      }
      rect(oak, 11, 168, 234, 8); rect(paper, 11, 168, 234, 2);
      for (const x of [44, 96, 156, 214]) {
        rect(ink, x - 13, 181, 26, 9); rect(ink, x - 10, 190, 4, 30); rect(ink, x + 6, 190, 4, 30);
      }
      rect(ink, 164, 105, 55, 57); rect('#2f514e', 167, 108, 49, 51);
      for (let j = 0; j < 5; j++) rect(paper, 175, 115 + j * 8, j ? 19 + j * 4 : 26, j ? 2 : 4);
    } else {
      rect(evening ? '#ffbb69' : '#708783', 10, 61, 236, 154);
      for (const x of [47, 208]) {
        rect(ink, x - 1, 58, 2, 17);
        oval(paper, x, 79, 14, 6);
        oval('#fff9da', x, 81, 10, 4);
      }
      for (const [x, y] of [[42, 151], [215, 151], [58, 212], [199, 212]]) {
        for (let i = 0; i < 22; i++) {
          const a = (rng() - .5) * 2.2;
          oval(pick(rng, ['#39726a', '#75945a', '#a7ae64']), x + 17 * Math.sin(a), y - 33 - rng() * 18, 6, 21, a);
        }
        const hue = pick(rng, ['#d8655e','#ec9ca0','#edac4a','#dfccab']);
        for (let i = 0; i < 13; i++) {
          const bx = x + (rng() - .5) * 52, by = y - 55 + rng() * 24;
          oval(hue, bx, by, 7, 6); oval(paper, bx - 2, by - 2, 3, 2);
        }
        rect('#a36345', x - 16, y - 30, 32, 30); rect('#eca673', x - 19, y - 31, 38, 7);
        rect('#71483d', x + 11, y - 24, 5, 24);
      }
    }
    // A glazed door breaks up the merchandise, recessed behind the stiles.
    if (col === 3) {
      rect('#2b364581', 87, 60, 82, 144);
    } else {
      const door = ctx.createLinearGradient(90, 66, 165, 204);
      door.addColorStop(0, evening ? '#ca6537' : '#162432e8');
      door.addColorStop(1, evening ? '#ffda8c' : '#2e424df0');
      rect(door, 87, 60, 82, 144);
      if (evening) {
        for (let x = 94; x < 165; x += 6) rect('#ffeb9766', x, 67, 2, 133);
        for (const y of [87, 147, 175]) rect(ink, 87, y, 82, 4);
        for (const x of [104, 148]) rect(ink, x, 66, 3, 137);
      }
      rect('#0f1725', 92, 65, 69, 4);
      rect('#edba712e', 117, 69, 31, 125);
      if (!evening) rect('#17223587', 98, 161, 58, 31);
      ctx.strokeStyle = '#d3ae77'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(107, 113); ctx.lineTo(128, 86); ctx.lineTo(149, 113); ctx.stroke();
      rect(paper, 105, 110, 46, 25); rect(frame, 107, 112, 42, 21);
      if (col === 7) {
        rect(paper, 114, 119, 28, 6); rect(paper, 125, 114, 6, 17);
      } else {
        if (col === 1) {
          for (const x of [115, 129]) {
            rect(paper, x, 116, 12, 12);
            rect(frame, x + 2, 118, 8, 1); rect(frame, x + 2, 121, 6, 1);
          }
        } else if (col === 5) {
          for (let j = 0; j < 5; j++) {
            const a = j * Math.PI * .4;
            oval('#ffbaa0', 128 + 5 * Math.sin(a), 122 + 5 * Math.cos(a), 3.6, 3.6);
          }
          oval(paper, 128, 122, 3, 3);
        } else {
          oval('#ee8353', 128, 124, 8, 6);
          oval('#bed77a', 132, 117, 5, 2, -.46);
          oval(paper, 125, 122, 2, 1);
        }
      }
    }
    // The jambs shade the edges of the back panel and the lights behind it.
    for (const x of [13, 89, 169]) {
      const rim = ctx.createLinearGradient(x, 0, x + 75, 0);
      rim.addColorStop(0, '#101529ba'); rim.addColorStop(.2, '#1e203000');
      rim.addColorStop(.82, '#1e203000'); rim.addColorStop(1, '#101529a6');
      rect(rim, x, 61, 75, 143);
    }
    // Reflected sky on the top of the glass. Leave the lights under it.
    const sky = ctx.createLinearGradient(0, 52, 0, 180);
    sky.addColorStop(0, evening ? '#3e4b8066' : '#87b1ce96'); sky.addColorStop(1, '#6e9abe00');
    rect(sky, 12, 51, 232, 142);
    ctx.fillStyle = '#e1f7ff24';
    ctx.beginPath(); ctx.moveTo(12, 93); ctx.lineTo(244, 54); ctx.lineTo(244, 69); ctx.lineTo(12, 126); ctx.fill();
    rect(frame, 9, 202, 238, 41); rect(ink, 10, 238, 236, 5);
    for (const x of [18, 97, 176]) {
      rect(ink, x, 209, 62, 20); rect(frame, x + 2, 211, 58, 16);
      rect('#cfb78d', x, 229, 62, 2);
    }
    for (const x of [10, 85, 167, 241]) {
      rect(ink, x - 2, 17, 9, 222); rect(frame, x, 18, 5, 222);
    }
    rect(ink, 8, 56, 240, 10); rect(frame, 8, 56, 240, 7);
    ctx.restore();
    if (evening) {
      // Only the recess glows. The sill, frame and adjacent awning stay dark.
      const x = (col + width * .05) * cell, y = (5 + .26 * rows) * cell;
      const w = .9 * width * cell, h = .52 * rows * cell;
      ectx.save();
      ectx.fillStyle = '#000'; ectx.fillRect(x, y, w, h);
      // Retain the silhouettes of the merchandise against the lit glass.
      ectx.globalAlpha = .76;
      ectx.drawImage(ctx.canvas, x, y, w, h, x, y, w, h); ectx.restore();
    }
  }
}


// Place the rails on the actual GLB face, including the projecting corner.
// They share the existing flat bucket and follow the shell when mirrored.
// 7b: the parts of a shopfront that stand proud of the wall (reference 09):
// stone-footed pilasters, a moulded cornice over the sign, and either an arched
// door head or a striped awning, so the row does not read as flat boards.
const ARCHED = new Set([1, 3, 5]);
function shopStructure(bucket, F, cube, pos, display, heightAt, base) {
  const { min, max } = new THREE.Box3().setFromArray(pos);
  const mid = (min.x + max.x) / 2, w = max.x - min.x, h = max.y - min.y, front = max.z;
  const paint = new THREE.Color(display.frame), stone = new THREE.Color('#b9a99a');
  const shade = paint.clone().multiplyScalar(.6), brass = new THREE.Color('#d9aa66');
  // Centre x/y/z and size, in module coordinates.
  const block = (c, x, y, z, sx, sy, sz) => addPart(bucket, F, cube, () => c, null,
    (a, b, d) => [x + a * sx, y + b * sy, z + d * sz]);

  for (const side of [-1, 1]) {
    const x = mid + side * 1.86;
    const [gx, sill, gz] = F.p(x, min.y, front + .5);
    const foot = Math.max(base, min.y - Math.max(0, sill - heightAt(gx, gz)));
    const top = 3.56;
    block(stone, x, (foot + min.y + .42) / 2, front + .24, .3, min.y + .42 - foot, .48);
    block(brass, x, min.y + .45, front + .24, .33, .06, .5);
    block(paint, x, (min.y + .45 + top) / 2, front + .2, .22, top - min.y - .45, .4);
    block(shade, x, (min.y + .7 + top - .3) / 2, front + .41, .09, top - min.y - 1, .03);
    block(brass, x, top - .12, front + .24, .3, .07, .48);
    block(stone, x, top + .02, front + .27, .36, .2, .54);
  }
  // Cornice: bed mould, dentils, then the projecting crown.
  block(shade, mid, 3.62, front + .22, 3.5, .09, .44);
  for (let i = -8; i <= 8; i++) block(stone, mid + i * .2, 3.7, front + .28, .1, .08, .52);
  block(stone, mid, 3.79, front + .32, 3.96, .11, .64);
  block(brass, mid, 3.855, front + .33, 4.0, .03, .66);

  if (ARCHED.has(display.col)) {
    // Door opening is the middle third of the bay.
    const radius = .165 * w, spring = min.y + h * .756 - radius;
    // One extrusion per band: separate blocks would each get their own outline.
    const solid = (c, shape, depth, x = mid) => {
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
      const part = { pos: g.attributes.position.array, nrm: g.attributes.normal.array,
        idx: Array.from({ length: g.attributes.position.count }, (_, i) => i) };
      addPart(bucket, F, part, () => c, null, (a, b, d) => [x + a, spring + b, front + d]);
      g.dispose();
    };
    const band = (outer, inner) => {
      const shape = new THREE.Shape();
      shape.absarc(0, 0, outer, 0, Math.PI, false);
      shape.lineTo(-inner, 0);
      shape.absarc(0, 0, inner, Math.PI, 0, true);
      return shape;
    };
    solid(stone, band(radius + .15, radius + .02), .36);
    solid(brass, band(radius + .03, radius - .035), .39);
    // Spandrels square the rectangular opening off outside the arch.
    const head = radius + .06;
    for (const side of [-1, 1]) {
      const shape = new THREE.Shape(), from = side > 0 ? 0 : Math.PI;
      shape.moveTo(side * radius, 0);
      shape.lineTo(side * radius, head);
      shape.lineTo(0, head);
      shape.lineTo(0, radius);
      shape.absarc(0, 0, radius, Math.PI / 2, from, side < 0 ? false : true);
      solid(shade, shape, .3);
    }
    block(brass, mid, spring + radius + .1, front + .22, .17, .2, .44);
    for (const side of [-1, 1]) block(brass, mid + side * (radius + .075), spring, front + .2, .2, .09, .4);
  } else {
    // Sloped canvas with alternating stripes and a hanging scalloped hem.
    const cream = new THREE.Color('#ead9b8'), span = w * .98, stripes = 10;
    const top = min.y + h * .803, reach = .82, fall = .34;
    for (let i = 0; i < stripes; i++) {
      const x = mid - span / 2 + span * (i + .5) / stripes, c = i % 2 ? cream : paint;
      addPart(bucket, F, cube, () => c, null, (a, b, d) =>
        [x + a * span / stripes, top + b * .045 - (d + .5) * fall, front + .06 + (d + .5) * reach]);
      block(c, x, top - fall - .07, front + .06 + reach, span / stripes, .11, .025);
      block(c, x, top - fall - .15, front + .06 + reach, span / stripes * .6, .06, .025);
    }
    for (const side of [-1, 1]) block(shade, mid + side * span * .47, top - fall - .03, front + .06 + reach / 2, .035, .035, reach);
  }
}

function shopFrame(bucket, F, cube, pos, display, heightAt, base) {
  const { min, max } = new THREE.Box3().setFromArray(pos);
  const w = max.x - min.x, h = max.y - min.y;
  const paint = new THREE.Color(display.frame), brass = new THREE.Color('#c29a62');
  const rail = (c, u, v, width, height, d, lift = 0) => addPart(bucket, F, cube, () => c, null,
    (x, y, z) => [min.x + u * w + x * width, max.y - v * h + y * height, max.z + lift + (z + .45) * d]);
  const reveal = paint.clone().multiplyScalar(.56);
  const oak = new THREE.Color('#aa7049'), edge = new THREE.Color('#e4b678');
  for (const u of [.034, .336, .666, .962]) {
    rail(reveal, u, .561, .08, h * .77, .172);
    rail(paint, u, .561, .096, h * .77, .047, .15);
  }
  rail(paint, .5, .222, w * .96, .094, .205);
  rail(reveal, .5, .244, w * .94, .033, .15);
  rail(paint, .5, .799, w * .96, .063, .193);
  rail(paint, .5, .954, w, .11, .198);
  for (const u of [.336, .666]) {
    rail(reveal, u, .56, .126, .78 * h, .085, .18);
    rail(brass, u, .56, .027, .75 * h, .02, .26);
    for (const v of [.263, .798]) rail(edge, u, v, .175, .049, .115, .17);
  }
  if (display.col === 5) {
    for (const u of [.185, .814]) rail(oak, u, .591, .292 * w, .049, .16);
  }
  // Depth between the merchandise and the front rail is visible down the street.
  const rows = display.col === 0 ? 1 : 2;
  const levels = display.col === 0 ? [136, 200] : display.col === 3 ? [173]
    : display.col === 5 ? [] : [104, 150, 196];
  for (const u of [.185, .814]) {
    rail(paint, u, .784, .302 * w, .052, .245);
    for (const y of levels) {
      const v = (y / 256 - .025 / rows) / (1 - .05 / rows);
      rail(oak, u, v, .29 * w, .054, .144);
      rail(edge, u, v - .007, .29 * w, .015, .023, .127);
    }
  }
  // Tie the threshold into the same foundation as the podium. One
  // module may stand high on the downhill side of a bank.
  const [x, sill, z] = F.p((min.x + max.x) * .5, min.y, max.z + .4);
  const drop = Math.max(0, sill - heightAt(x, z));
  const steps = THREE.MathUtils.clamp(Math.round(drop / .18), 1, 5);
  const stone = new THREE.Color('#908581'), trim = new THREE.Color('#bfada0');
  for (let i = 0; i < steps; i++) {
    const top = min.y - drop * i / steps;
    const depth = .26 + i * .21;
    const bottom = i === steps - 1 ? base : min.y - drop * (i + 1) / steps;
    rail(stone, .5, 1 + (min.y - (top + bottom) / 2) / h, .43 * w, top - bottom, depth);
    rail(trim, .5, 1 + (min.y - top) / h, .445 * w, .043, depth + .021);
  }
  rail(brass, .63, .65, .043, .36, .042, .31);
  for (const v of [.593, .707]) rail(brass, .63, v, .043, .036, .32, .01);
}

// 5a: Continuous paved sidewalk apron + raised stone curb + gutter in front of
// each shopfront module so shops stand on a street instead of bare lawn.
function sidewalkTopAt(F, x, frontZ, walkW, curbW, heightAt, y0) {
  const [wx0, , wz0] = F.p(x, 0, frontZ + walkW * .30);
  const [wx1, , wz1] = F.p(x, 0, frontZ + walkW + curbW);
  const gIn = heightAt(wx0, wz0), gOut = heightAt(wx1, wz1);
  // Follow the actual ground (incl. uphill slopes) so slabs/curbs never sink under grass
  // or stick out as a thin vertical sliver at the end of a row.
  return { top: Math.max(gIn, gOut) + 0.10 - y0, gMin: Math.min(gIn, gOut) };
}

function addShopSidewalk(bucket, F, cube, t, left, right, heightAt, baseY, y0, footings, c, s, mir, seed, litBays) {
  // Keep outer curb aligned across mixed modules (02 only projects on its first 4 m bay).
  const frontZ = 5.38;
  const walkW = 3.60, curbW = 0.24, gutterW = 0.30;
  // Cool blue-grey stone palette so evening warm sunlight lands on neutral cool stone (ref #9/#10).
  const pavers = [
    new THREE.Color('#6e7786'), new THREE.Color('#778191'),
    new THREE.Color('#646d7c'), new THREE.Color('#7e8796'),
    new THREE.Color('#697280'),
  ];
  const curbC = new THREE.Color('#9ea5b0'), curbShade = new THREE.Color('#4f5563');
  const gutterC = new THREE.Color('#4c5260');
  const box = (col, cx, cy, cz, w, h, d) => addPart(bucket, F, cube, () => col, null,
    (x, y, z) => [cx + x * w, cy + y * h, cz + z * d]);

  // 3 longitudinal paver courses with staggered stone sizes and subtle tone variation
  const courses = [
    { z0: frontZ, z1: frontZ + 1.28 },
    { z0: frontZ + 1.28, z1: frontZ + 2.48 },
    { z0: frontZ + 2.48, z1: frontZ + walkW },
  ];
  const segs = Math.max(3, Math.round((right - left) / 1.8));
  const segW = (right - left) / segs;

  // Base structural slab + curb + gutter following terrain along the row
  for (let i = 0; i < segs; i++) {
    const sx = left + (i + .5) * segW;
    const { top, gMin } = sidewalkTopAt(F, sx, frontZ, walkW, curbW, heightAt, y0);
    const bot = Math.min(baseY, gMin - 0.40 - y0);
    const slabH = Math.max(0.24, top - bot);
    const cz = frontZ + walkW * .5;
    box(curbShade, sx, top - slabH * .5 - 0.015, cz, segW + 0.02, slabH, walkW);

    // Raised curb stone at outer edge (segmented stones)
    const curbZ = frontZ + walkW + curbW * .5;
    const curbTop = top + 0.055;
    const curbH = Math.max(0.24, curbTop - bot);
    box(curbC, sx, curbTop - curbH * .5, curbZ, segW - 0.03, curbH, curbW);

    // Gutter strip just outside the curb
    const gutZ = frontZ + walkW + curbW + gutterW * .5;
    const gutTop = top - 0.04;
    const gutH = Math.max(0.16, gutTop - bot);
    box(gutterC, sx, gutTop - gutH * .5, gutZ, segW + 0.02, gutH, gutterW);
  }

  // Top paver tiles with varied widths and staggered joints per course
  courses.forEach((course, rowIdx) => {
    const cz = (course.z0 + course.z1) * .5;
    const cd = (course.z1 - course.z0) - 0.04;
    let x = left;
    let tileIdx = 0;
    const phase = ((rowIdx * 3 + (seed & 3)) % 3) * 0.45;
    while (x < right - 0.05) {
      const h = hash32(seed, rowIdx, tileIdx, 19);
      const rawW = tileIdx === 0 && phase > 0 ? 1.15 + phase : (1.15 + (h % 5) * 0.24);
      const xNext = Math.min(right, x + rawW);
      const tw = xNext - x;
      const cx = (x + xNext) * .5;
      const { top } = sidewalkTopAt(F, cx, frontZ, walkW, curbW, heightAt, y0);
      const col = pavers[h % pavers.length];
      // Bake window light onto the existing stone, in module coordinates
      // so mirrored shops and sloping pavements need no separate decals.
      const width = Math.max(.2, tw - .04);
      addPart(bucket, F, cube, i => {
        const dx = cx + cube.pos[i * 3] * width;
        const depth = cz + cube.pos[i * 3 + 2] * cd - frontZ;
        let light = 0;
        for (const bay of litBays) {
          light = Math.max(light, Math.exp(-.64 * (dx - bay) ** 2 - .24 * depth * depth));
        }
        return new THREE.Color(col.r * (1 + 5.6 * light), col.g * (1 + 2.1 * light), col.b * (1 + .28 * light));
      }, null, (a, b, d) => [cx + a * width, top - .012 + b * .032, cz + d * cd]);
      x = xNext;
      tileIdx++;
    }
  });

  // Push sidewalk + curb into footings so transition.js clears grass cleanly outside the curb.
  const totalD = walkW + curbW + gutterW + 0.45;
  const [fx, , fz] = F.p((left + right) * .5, 0, frontZ + totalD * .5);
  footings.push({ x: fx, z: fz, c, s, w: (right - left) * .5 + 0.30, d: totalD * .5 });
}

// 5a: Connect reachable shopfront sidewalks to the nearest existing station/town road
// (R3 west/east, FRONT_ROAD, R1 south) with a cool-stone paved spur road that follows terrain.
// Slots whose frontage can connect cleanly to an existing road without crossing
// the river, steep outer banks, or front-row buildings.
// Targets land 0.5 m inside the visible road edge (play x=±92 for R3, z=128 for R1, z=-117.2 for FRONT_ROAD).
const ROAD_LINK_TARGETS = {
  'facade-facade-flank-w-02': { road: 'R3', tx: -91.5, tz: -1.5, end: 1 },
  'facade-facade-flank-w-01': { road: 'R3', tx: -91.5, tz: -1.5, end: 0 },
  'facade-facade-flank-e-03': { road: 'R3', tx: 91.5, tz: -1.5, end: -1 },
  'facade-facade-flank-e-01': { road: 'R3', tx: 91.5, tz: -1.5, end: 0 },
  'facade-facade-farbank-w-03': { road: 'FRONT_ROAD', tx: -54, tz: -117.2, end: 0 },
  'facade-facade-farbank-e-01': { road: 'FRONT_ROAD', tx: 36, tz: -117.2, end: 0 },
  'facade-facade-farbank-back-01': { road: 'FRONT_ROAD', tx: -28.5, tz: -117.2, end: 0 },
  'facade-facade-south-01': { road: 'R1', tx: 1.5, tz: 127.5, end: 0 },
  'facade-facade-south-02': { road: 'R1', tx: -1.5, tz: 127.5, end: 0 },
};

function addRoadConnector(bucket, cube, fromX, fromZ, toX, toZ, heightAt, footings, seed) {
  const dx = toX - fromX, dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.0) return 0;
  const dirX = dx / dist, dirZ = dz / dist;
  const yaw = Math.atan2(dirX, dirZ);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const width = 3.20, curbW = 0.22;
  const segs = Math.max(2, Math.ceil(dist / 2.2));
  const segLen = dist / segs;
  const pavers = [
    new THREE.Color('#687180'), new THREE.Color('#717b8a'),
    new THREE.Color('#5f6877'), new THREE.Color('#76808f'),
  ];
  const curbC = new THREE.Color('#979ea9');
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const mx = fromX + dx * t, mz = fromZ + dz * t;
    const g0 = heightAt(mx, mz);
    const gL = heightAt(mx - dirZ * (width * .5), mz + dirX * (width * .5));
    const gR = heightAt(mx + dirZ * (width * .5), mz - dirX * (width * .5));
    const top = Math.max(g0, gL, gR) + 0.08;
    const bot = Math.min(g0, gL, gR) - 0.35;
    const h = Math.max(0.22, top - bot);
    const F = frameOf(mx, top, mz, yaw, 1);
    const col = pavers[hash32(seed, i, 97) % pavers.length];
    addPart(bucket, F, cube, () => col, null,
      (x, y, z) => [x * width, -h * .5 + y * h, z * (segLen + 0.08)]);
    for (const side of [-1, 1]) {
      addPart(bucket, F, cube, () => curbC, null,
        (x, y, z) => [side * (width * .5 + curbW * .5) + x * curbW, 0.04 - (h + 0.04) * .5 + y * (h + 0.04), z * (segLen - 0.02)]);
    }
    if (i % 2 === 0 || i === segs - 1) {
      footings.push({ x: mx, z: mz, c, s, w: width * .5 + curbW + 0.35, d: segLen * 1.15 });
    }
  }
  return +dist.toFixed(1);
}

// 5a: Shop-type outdoor props (produce crates, café sign/table, flower barrels,
// book rack, drugstore sign) + hanging flag + warm wall sconce, all in cl.flat.
function dressShopOutdoor(bucket, F, cube, pos, display, heightAt, y0, seed, evening) {
  const { min, max } = new THREE.Box3().setFromArray(pos);
  const w = max.x - min.x, cx = (min.x + max.x) * .5;
  const frontZ = max.z;
  const { top: floorY } = sidewalkTopAt(F, cx, 5.38, 3.60, 0.24, heightAt, y0);
  const box = (col, x, y, z, bw, bh, bd) => addPart(bucket, F, cube, () => col, null,
    (a, b, d) => [x + a * bw, y + b * bh, z + d * bd]);
  const wood = new THREE.Color('#9c6642'), woodLt = new THREE.Color('#c78d5c');
  const iron = new THREE.Color('#3b404d'), cream = new THREE.Color('#efe2c6');
  const accent = new THREE.Color(display.frame);
  const lampGlow = new THREE.Color(evening ? '#ffd98a' : '#f2e8cf');
  const side = (seed & 1) ? 1 : -1;

  // Pier wall sconce (left pier) & hanging shop flag (right pier)
  const pierL = min.x + 0.14, pierR = max.x - 0.14;
  box(iron, pierL, 2.38, frontZ + 0.16, 0.12, 0.08, 0.24);
  box(iron, pierL, 2.46, frontZ + 0.24, 0.24, 0.06, 0.24);
  box(lampGlow, pierL, 2.28, frontZ + 0.24, 0.14, 0.18, 0.14);
  // Hanging banner/flag on opposite pier
  box(iron, pierR, 2.74, frontZ + 0.34, 0.05, 0.05, 0.62);
  box(accent, pierR, 2.34, frontZ + 0.44, 0.04, 0.72, 0.38);
  box(cream, pierR, 2.36, frontZ + 0.44, 0.046, 0.34, 0.22);

  // Shop-type matched street props on sidewalk (clear of center doorway & outer curb)
  const px = cx + side * (w * 0.31), pz = Math.min(frontZ + 0.82, 8.20);
  if (display.col === 0) {
    // 八百屋: wooden produce stand + stacked vegetable/citrus crates + price card
    box(wood, px, floorY + 0.26, pz, 1.08, 0.52, 0.62);
    box(woodLt, px, floorY + 0.54, pz, 1.12, 0.06, 0.66);
    const produce = [new THREE.Color('#e68239'), new THREE.Color('#7da842'), new THREE.Color('#d64e3a'), new THREE.Color('#e8c758')];
    for (let k = 0; k < 2; k++) {
      const bx = px + (k === 0 ? -0.26 : 0.26);
      box(wood, bx, floorY + 0.66, pz, 0.46, 0.18, 0.48);
      box(produce[(seed + k) % produce.length], bx, floorY + 0.79, pz, 0.38, 0.14, 0.40);
    }
    box(cream, px, floorY + 0.96, pz - 0.14, 0.28, 0.20, 0.03);
    box(wood, px, floorY + 0.84, pz - 0.14, 0.04, 0.14, 0.04);
  } else if (display.col === 3) {
    // 喫茶/珈琲/洋食/菓子: A-frame menu board + small café bistro table & 2 chairs
    const sx = cx - side * (w * 0.32), sz = frontZ + 1.08;
    box(wood, sx, floorY + 0.46, sz, 0.52, 0.88, 0.10);
    box(iron, sx, floorY + 0.52, sz + 0.055, 0.42, 0.62, 0.02);
    box(cream, sx, floorY + 0.66, sz + 0.07, 0.28, 0.06, 0.015);
    box(cream, sx, floorY + 0.52, sz + 0.07, 0.22, 0.04, 0.015);
    // Small café table + 2 chairs on opposite side
    const tx = px, tz = Math.min(frontZ + 1.35, 8.35);
    box(iron, tx, floorY + 0.36, tz, 0.08, 0.72, 0.08);
    box(iron, tx, floorY + 0.04, tz, 0.44, 0.06, 0.44);
    box(woodLt, tx, floorY + 0.74, tz, 0.72, 0.06, 0.72);
    for (const cs of [-1, 1]) {
      const chx = tx + cs * 0.56;
      box(wood, chx, floorY + 0.44, tz, 0.34, 0.05, 0.34);
      box(iron, chx, floorY + 0.22, tz, 0.30, 0.44, 0.30);
      box(wood, chx + cs * 0.15, floorY + 0.64, tz, 0.05, 0.38, 0.34);
    }
  } else if (display.col === 5) {
    // Tapered tubs and faceted sprays share the existing flat batch.
    const tub = new THREE.CylinderGeometry(1, .81, 1, 12);
    const bud = new THREE.IcosahedronGeometry(1);
    const part = g => ({ pos: g.attributes.position.array, nrm: g.attributes.normal.array,
      idx: g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i) });
    const barrel = part(tub), petal = part(bud);
    tub.dispose(); bud.dispose();
    const leaf = new THREE.Color('#79af58'), jade = new THREE.Color('#389477');
    const pink = new THREE.Color('#ff7391'), gold = new THREE.Color('#ffba39');
    for (const dx of [-.29, .29]) {
      const fx = px + dx, fz = pz + (dx > 0 ? .14 : -.06);
      const { top } = sidewalkTopAt(F, fx, 5.38, 3.60, .24, heightAt, y0);
      const h = dx > 0 ? .52 : .66;
      const ring = (tint, y, r, height) => addPart(bucket, F, barrel, () => tint, null,
        (a, b, c) => [fx + r * a, top + y + height * b, fz + r * c]);
      ring(wood, h / 2 - .03, .245, h + .06);
      ring(iron, h * .22, .239, .05);
      ring(iron, h * .83, .269, .05);
      ring(woodLt, h, .275, .066);
      const spray = (tint, x, y, z, w, length, tilt) => addPart(bucket, F, petal, () => tint, null,
        (a, b, c) => [fx + x + a * w + b * tilt, top + h + y + b * length, fz + z + c * w * .72]);
      for (let j = 0; j < 9; j++) {
        const x = .16 * Math.sin(j * 2.4), z = .15 * Math.cos(j * 2.4);
        spray(j % 2 ? jade : leaf, x, .125, z, .104, .21, x * .95);
      }
      for (const [x, y, z] of [[0, .51, 0], [-.18, .36, .03], [.185, .4, .02], [.06, .28, .18], [-.12, .21, .2]]) {
        spray(jade, x, y / 2, z, .021, y / 2, 0);
        for (let j = 0; j < 5; j++) {
          const a = j * Math.PI * .4;
          spray(z > .19 ? cream : dx > 0 ? pink : gold, x + .063 * Math.sin(a), y + .063 * Math.cos(a), z, .063, .064, 0);
        }
        spray(dx > 0 ? gold : cream, x, y, z + .042, .049, .049, 0);
      }
    }
  } else if (display.col === 1) {
    // 本/文具: outdoor bargain book rack + small sign
    box(wood, px, floorY + 0.42, pz, 1.02, 0.84, 0.44);
    box(woodLt, px, floorY + 0.46, pz + 0.21, 0.96, 0.05, 0.10);
    box(woodLt, px, floorY + 0.74, pz + 0.21, 0.96, 0.05, 0.10);
    const spines = [new THREE.Color('#b85242'), new THREE.Color('#4d7d82'), new THREE.Color('#dfb163'), new THREE.Color('#5a6b8c')];
    for (let b = 0; b < 4; b++) {
      box(spines[(seed + b) % spines.length], px - 0.33 + b * 0.22, floorY + 0.60, pz + 0.18, 0.17, 0.22, 0.12);
    }
  } else {
    // 薬: tall promotional A-frame sign + supply crate
    box(cream, px, floorY + 0.50, pz + 0.18, 0.50, 0.96, 0.12);
    box(accent, px, floorY + 0.58, pz + 0.245, 0.40, 0.62, 0.02);
    box(cream, px, floorY + 0.62, pz + 0.26, 0.24, 0.07, 0.015);
    box(cream, px, floorY + 0.62, pz + 0.26, 0.07, 0.24, 0.015);
    box(woodLt, cx - side * (w * 0.30), floorY + 0.22, pz - 0.04, 0.54, 0.44, 0.46);
  }
}

// 5a: Generic seeded outdoor street props for shuttered shops (眼鏡, 寿司, 蕎麦, クリーニング, etc.)
// so no stretch of shopfronts looks bare: barrels, planter boxes, crates, A-frame signs, parked bicycles.
function dressShutterOutdoor(bucket, F, cube, pos, heightAt, y0, seed, evening) {
  const { min, max } = new THREE.Box3().setFromArray(pos);
  const w = max.x - min.x, cx = (min.x + max.x) * .5;
  const frontZ = max.z;
  const { top: floorY } = sidewalkTopAt(F, cx, 5.38, 3.60, 0.24, heightAt, y0);
  const box = (col, x, y, z, bw, bh, bd) => addPart(bucket, F, cube, () => col, null,
    (a, b, d) => [x + a * bw, y + b * bh, z + d * bd]);
  const wood = new THREE.Color('#8e5c3c'), woodLt = new THREE.Color('#bd8657');
  const iron = new THREE.Color('#3b404d'), cream = new THREE.Color('#ebe0c4');
  const leaf = new THREE.Color('#4d7a4f'), leafLt = new THREE.Color('#7ca356');
  const crateBlue = new THREE.Color('#4a6d85'), bikePaint = new THREE.Color(['#9e483d', '#446b73', '#b88a44'][seed % 3]);
  const lampGlow = new THREE.Color(evening ? '#ffd98a' : '#f2e8cf');
  const side = (seed & 1) ? 1 : -1;

  // Alternating wall sconce on pier for street rhythm
  if (seed & 2) {
    const pier = side > 0 ? min.x + 0.14 : max.x - 0.14;
    box(iron, pier, 2.38, frontZ + 0.16, 0.12, 0.08, 0.24);
    box(iron, pier, 2.46, frontZ + 0.24, 0.24, 0.06, 0.24);
    box(lampGlow, pier, 2.28, frontZ + 0.24, 0.14, 0.18, 0.14);
  }

  const px = cx + side * (w * 0.30), pz = frontZ + 0.78;
  const kind = seed % 5;
  if (kind === 0) {
    // Wooden barrels with iron hoops (ref #9/#10 vibe)
    for (const [dx, dz, h] of [[-0.26, 0, 0.68], [0.26, 0.14, 0.56]]) {
      box(wood, px + dx, floorY + h * .5, pz + dz, 0.44, h, 0.44);
      box(iron, px + dx, floorY + h * .28, pz + dz, 0.46, 0.05, 0.46);
      box(iron, px + dx, floorY + h * .76, pz + dz, 0.46, 0.05, 0.46);
    }
  } else if (kind === 1) {
    // Rectangular timber planter box + trimmed shrub
    box(wood, px, floorY + 0.24, pz, 1.06, 0.48, 0.46);
    box(woodLt, px, floorY + 0.50, pz, 1.12, 0.06, 0.52);
    box(leaf, px, floorY + 0.70, pz, 0.96, 0.36, 0.40);
    box(leafLt, px - 0.16, floorY + 0.86, pz + 0.04, 0.42, 0.16, 0.28);
  } else if (kind === 2) {
    // Stacked delivery crates (wood + plastic crate)
    box(wood, px, floorY + 0.22, pz, 0.64, 0.44, 0.48);
    box(woodLt, px - 0.10, floorY + 0.56, pz - 0.04, 0.46, 0.26, 0.38);
    box(crateBlue, cx - side * (w * 0.28), floorY + 0.18, pz + 0.08, 0.52, 0.36, 0.42);
  } else if (kind === 3) {
    // Standing A-frame signboard + small potted plant
    const signAccent = new THREE.Color(['#406469', '#8c4b3c', '#536d59'][seed % 3]);
    box(wood, px, floorY + 0.46, pz + 0.22, 0.52, 0.88, 0.10);
    box(signAccent, px, floorY + 0.52, pz + 0.28, 0.42, 0.58, 0.02);
    box(cream, px, floorY + 0.64, pz + 0.295, 0.28, 0.07, 0.015);
    box(cream, px, floorY + 0.50, pz + 0.295, 0.22, 0.05, 0.015);
    const potX = cx - side * (w * 0.30);
    box(woodLt, potX, floorY + 0.20, pz, 0.38, 0.40, 0.38);
    box(leaf, potX, floorY + 0.52, pz, 0.44, 0.28, 0.44);
  } else {
    // Parked street bicycle parallel to storefront
    const bx = px, bz = pz + 0.20;
    box(iron, bx - 0.52, floorY + 0.32, bz, 0.56, 0.56, 0.08);
    box(iron, bx + 0.52, floorY + 0.32, bz, 0.56, 0.56, 0.08);
    box(bikePaint, bx, floorY + 0.54, bz, 0.96, 0.08, 0.08);
    box(bikePaint, bx - 0.18, floorY + 0.66, bz, 0.08, 0.32, 0.08);
    box(iron, bx - 0.18, floorY + 0.84, bz, 0.24, 0.07, 0.14);
    box(bikePaint, bx + 0.36, floorY + 0.72, bz, 0.08, 0.44, 0.08);
    box(iron, bx + 0.36, floorY + 0.94, bz, 0.08, 0.06, 0.46);
    box(woodLt, bx + 0.54, floorY + 0.78, bz, 0.28, 0.22, 0.30);
  }
}

// The terracotta stair tower on the end of modules 01, 03 and 04 was one bare block: give it landing windows on its three
// open faces, a joint at every floor, a coping, a downpipe and vents. Lab only; `?cores=old` keeps the block.
const CORES = typeof location !== 'undefined' && new URLSearchParams(location.search).get('lab') === '1' && new URLSearchParams(location.search).get('cores') !== 'old';
function dressStairCore(bucket, F, cube, t, colors) {
  const part = CORES && t.parts.find((p) => p.role === 'core' && p.name.startsWith('core'));
  if (!part) return;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  part.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
  const out = lo[0] + hi[0] > 0 ? 1 : -1, cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, wx = hi[0] - lo[0], wz = hi[2] - lo[2], top = hi[1];
  const frame = new THREE.Color('#e4dcca'), glass = new THREE.Color('#7f98ae'), sheen = new THREE.Color('#b4c9d6'), dark = new THREE.Color('#4a4550'), steel = new THREE.Color('#8d939c');
  const joint = colors.core.clone().multiplyScalar(0.72), pale = colors.core.clone().lerp(new THREE.Color('#f0c9a8'), 0.3);
  // u runs along the face, d away from it.
  const faces = [
    { width: wz, at: (u, d, y, w, h, t_) => [[out > 0 ? hi[0] + d : lo[0] - d, y, cz + u], [t_, h, w]] },
    { width: wx, at: (u, d, y, w, h, t_) => [[cx + u, y, hi[2] + d], [w, h, t_]] },
    { width: wx, at: (u, d, y, w, h, t_) => [[cx + u, y, lo[2] - d], [w, h, t_]] },
  ];
  const put = (face, color, u, y, w, h, depth, d = depth / 2) => {
    const [at, size] = face.at(u, d, y, w, h, depth);
    addPart(bucket, F, cube, () => color, null, (a, b, c) => [at[0] + a * size[0], at[1] + b * size[1], at[2] + c * size[2]]);
  };
  const floors = Math.max(2, Math.round((top - 1.2) / 3.2)), rise = (top - 0.9) / floors;
  faces.forEach((face, side) => {
    for (let f = 0; f < floors; f++) {
      const base = 0.9 + f * rise;
      if (f) put(face, joint, 0, base, face.width + 0.02, 0.09, 0.035);
      const w = side ? 0.62 : 1.5, h = side ? 1.25 : 1.35, y = base + rise * 0.56;
      if (!f && !side) { // a service door instead of the lowest window
        put(face, frame, 0, 1.25, 1.24, 2.3, 0.07); put(face, steel, 0, 1.22, 1.06, 2.16, 0.1); put(face, dark, 0.38, 1.2, 0.06, 0.2, 0.16);
        put(face, frame, 0, 2.62, 1.7, 0.1, 0.75);
        continue;
      }
      put(face, frame, 0, y, w + 0.2, h + 0.2, 0.09);
      put(face, glass, 0, y, w, h, 0.115);
      put(face, sheen, side ? 0 : -w / 4, y + h * 0.2, side ? w - 0.1 : w / 2 - 0.1, h * 0.46, 0.12);
      put(face, frame, 0, y - h * 0.08, w, 0.055, 0.15);
      if (!side) put(face, frame, 0, y, 0.06, h, 0.15);
      put(face, pale, 0, y - h / 2 - 0.13, w + 0.34, 0.08, 0.2);
      put(face, dark, 0, y + h / 2 + 0.17, w + 0.3, 0.05, 0.24);
    }
    put(face, pale, 0, top - 0.14, face.width + 0.24, 0.3, 0.12);
    put(face, joint, 0, top - 0.36, face.width + 0.1, 0.1, 0.06);
  });
  const outer = faces[0];
  put(outer, frame, wz / 2 - 0.3, top / 2, 0.13, top - 0.5, 0.13, 0.12);
  for (let y = 1.4; y < top - 0.6; y += 2.7) put(outer, steel, wz / 2 - 0.3, y, 0.22, 0.08, 0.2);
  for (let f = 1; f < floors; f += 2) { put(outer, steel, -wz / 2 + 0.42, 0.9 + (f + 0.72) * rise, 0.3, 0.3, 0.1); put(outer, dark, -wz / 2 + 0.42, 0.9 + (f + 0.7) * rise, 0.2, 0.16, 0.13); }
}

// 5a: Dress exposed blank side walls (all non-shared ends except t.n===4 -X which
// already has dressServiceEnd) with seeded pipes, signboards, wall lamps & vents.
function dressSideWall(bucket, F, cube, t, colors, side, seed, evening) {
  const x = side * (t.width / 2);
  const out = side;
  // All four GLB templates project their podium 0.40 m beyond body width (y < 7.2).
  const pod = 0.40;
  // Modules 01 (+X), 03 (-X), 04 (+X) have a terracotta stair core spanning z in [-2.8, 0.8].
  const hasCore = (t.n === 1 && side === 1) || (t.n === 3 && side === -1) || (t.n === 4 && side === 1);
  const box = (col, z, y, offset, w, h, d) => {
    const face = y < 7.2 ? pod : 0.0;
    return addPart(bucket, F, cube, () => col, null,
      (a, b, c) => [x + out * (face + offset + d * .5) + a * d, y + b * h, z + c * w]);
  };
  const steel = new THREE.Color('#5c6373'), shade = new THREE.Color('#424858');
  const enamel = new THREE.Color('#c8baa4'), cream = new THREE.Color('#e8dcc4');
  const accent = new THREE.Color(['#9e4b3c', '#3d6368', '#b88246', '#4a6b55'][seed % 4]);
  const lampGlow = new THREE.Color(evening ? '#ffd884' : '#f0e6cc');
  const topY = Math.max(8, t.top - 0.4);

  // Base plinth band & horizontal stringcourse (split around stair core when present)
  if (hasCore) {
    box(steel, 3.12, 0.26, 0.01, 4.56, 0.52, 0.08);
    box(enamel, 3.12, 3.92, 0.01, 4.56, 0.14, 0.11);
    box(steel, -3.92, 0.26, 0.01, 2.16, 0.52, 0.08);
    box(enamel, -3.92, 3.92, 0.01, 2.16, 0.14, 0.11);
  } else {
    box(steel, 0.2, 0.26, 0.01, 10.4, 0.52, 0.08);
    box(enamel, 0.2, 3.92, 0.01, 10.4, 0.14, 0.11);
  }

  // Vertical downspout pipe folding over the 0.40 m podium setback at y = 7.2
  const pipeZ = hasCore ? 4.75 : ((seed & 1) ? -3.6 : 4.65);
  box(enamel, pipeZ, 3.60, 0.05, 0.14, 7.20, 0.14);
  box(enamel, pipeZ, 7.24, 0.0, 0.14, 0.14, pod + 0.16);
  const upH = Math.max(1.2, topY - 7.25);
  box(enamel, pipeZ, 7.25 + upH * 0.5, 0.05, 0.14, upH, 0.14);
  for (let y = 1.2; y < topY - 0.5; y += 2.6) box(steel, pipeZ, y, 0.01, 0.22, 0.09, 0.20);

  // Pedestrian-height meter box + conduit on the street-facing half of the side wall (clear of core)
  const boxZ = hasCore ? 1.85 : ((seed & 2) ? 2.1 : -0.8);
  box(steel, boxZ, 1.55, 0.01, 0.78, 0.96, 0.24);
  box(enamel, boxZ, 1.55, 0.23, 0.66, 0.82, 0.05);
  box(steel, boxZ - 0.24, 3.85, 0.01, 0.07, 4.5, 0.07);

  // Side signboard on the prominent street-facing blank wall (clear of stair core)
  const signZ = hasCore ? 3.05 : ((seed & 1) ? 2.6 : 1.8);
  const signY = 5.35 + (seed % 2) * 0.65;
  box(shade, signZ, signY, 0.01, 2.40, 1.30, 0.16);
  box(accent, signZ, signY, 0.15, 2.24, 1.14, 0.05);
  box(cream, signZ, signY + 0.16, 0.19, 1.58, 0.22, 0.03);
  box(cream, signZ, signY - 0.18, 0.19, 1.14, 0.15, 0.03);

  // Warm wall sconce near street corner of side wall
  box(steel, 4.15, 2.68, 0.01, 0.20, 0.10, 0.30);
  box(lampGlow, 4.15, 2.50, 0.15, 0.20, 0.24, 0.20);

  // Upper-floor AC condenser & service vent (above podium setback, z clear of core)
  const acZ = hasCore ? 2.85 : ((seed & 2) ? -1.4 : 0.4);
  box(steel, acZ, 8.05, 0.01, 1.08, 0.10, 0.62);
  box(enamel, acZ, 8.45, 0.05, 0.88, 0.68, 0.44);
  box(shade, acZ, 8.45, 0.47, 0.58, 0.48, 0.05);
}

function shutterUV(uv, nrm) {
  for (let i = 0; i < nrm.length / 3; i++) {
    if (nrm[i * 3 + 2] < -.5) continue;
    uv[2 * i] = 3 / 128 * CELL;
    uv[2 * i + 1] = 4.5 * CELL;
  }
}

// The two panes stop at the original mullion. Lit rooms shade the same
// pixels in the colour and emissive maps, leaving the lamp colours intact.
function dressWindows(ctx, cell, evening, lit, ectx) {
  const sky = ['#96b6c9', '#809cab', '#819ab8', '#98aaaf'];
  const cloth = ['#dac9b4', '#bbc8c1', '#c0bdd0', '#e2d9ca'];
  const lights = [...lit.warm, ...lit.cool];
  for (let i = 0; i < 16; i++) {
    const col = i % 8, row = Math.floor(i / 8) + (evening ? 2 : 0);
    const on = evening && lights.some(([x, y]) => x === col && y === row);
    const blind = i === 2 || i === 9 || i === 13;
    const bare = i === 0 || i === 7;
    // At lamp gain 2.2 the display shoulder flattens pale drapery.
    // Leave a pool of warm light between the darker cloth edges.
    for (const c of on ? [ctx, ectx] : [ctx]) {
      c.save();
      c.translate(col * cell, row * cell);
      c.scale(cell / 128, cell / 128);
      const box = (color, x, y, w, h) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
      const glass = !on ? c.createLinearGradient(0, 23, 0, 105) : null;
      glass?.addColorStop(0, evening ? '#647284' : sky[i % 4]);
      glass?.addColorStop(.63, evening ? '#414b60' : '#617486');
      glass?.addColorStop(1, evening ? '#363d51' : '#475567');
      const light = !evening ? c.createLinearGradient(20, 25, 34, 104) : null;
      const horizon = .37 + (i % 4) * .08;
      light?.addColorStop(0, 'rgba(47,60,86,.28)');
      light?.addColorStop(horizon, 'rgba(189,225,243,.21)');
      light?.addColorStop(horizon + .025, 'rgba(148,189,216,.06)');
      light?.addColorStop(1, 'rgba(33,37,55,.28)');
      for (const x of [19, 66]) {
        const left = x === 19, w = left ? 42 : 43;
        if (on) {
          const shade = c.createLinearGradient(0, 25, 0, 103);
          shade.addColorStop(0, 'rgba(19,16,33,.48)');
          shade.addColorStop(.45, 'rgba(19,16,33,.11)');
          shade.addColorStop(1, 'rgba(19,16,33,.39)');
          box(shade, x, 23, w, 82);
        } else {
          box(glass, x, 23, w, 82);
          // A recessed back wall, with returns on one side of the room.
          if ((i & 2) === 0) box('rgba(40,43,66,.21)', x, 30, w, 9);
          if (left === (i % 2 === 0)) box('rgba(34,38,59,.29)', x, 31, 8 + i % 6, 69);
        }
        if (blind) {
          const drop = i === 2 ? 53 : i === 9 ? 43 : 70;
          box(on ? 'rgba(8,12,28,.60)' : evening ? '#626677' : '#bdb7af', x, 25, w, drop - 25);
          for (let y = 29; y < drop - 1; y += 5) box('rgba(24,27,46,.25)', x, y, w, 1);
          box('rgba(19,24,42,.52)', x, drop, w, 2);
        } else if (!bare && (i !== 12 || left)) {
          const span = 7 + (i * (left ? 11 : 7)) % 24;
          const start = left ? x : x + w - span;
          box(on ? 'rgba(8,12,28,.60)' : evening ? '#646878' : cloth[i % 4], start, 27, span, 74);
          for (let j = 0; j < span - 3; j += 7) {
            const fold = left ? start + j : start + span - 4 - j;
            box(on ? 'rgba(6,12,28,.33)' : 'rgba(31,28,50,.22)', fold, 27, 3, 74);
            if (!evening) box('rgba(255,252,225,.36)', fold + 3, 27, 1, 74);
          }
          box(on ? 'rgba(9,14,25,.42)' : 'rgba(32,30,49,.22)', left ? start + span - 2 : start, 27, 2, 74);
        }
        // A few books on the sill, inside the glass and clear of the drapes.
        if ((left && (i === 7 || i === 11)) || (!left && i === 2)) {
          const a = left ? 43 : 70;
          for (const [j, height] of [13, 16, 11].entries()) {
            box(on ? '#342b32' : ['#535568', '#825f55', '#495f62'][j], a + 5 * j, 100 - height, 5, height);
            if (!evening) box('#aa9d88', a + 5 * j, 103 - height, 4, 2);
          }
        }
        if (!evening) box(light, x, 23, w, 82);
        box(on ? 'rgba(9,14,25,.42)' : 'rgba(17,20,36,.39)', x, 23, w, 5);
        box(on ? 'rgba(6,12,28,.33)' : 'rgba(17,20,36,.35)', left ? x : x + w - 3, 28, 3, 75);
        box(on ? 'rgba(8,13,25,.54)' : 'rgba(19,20,36,.48)', x, 100, w, 5);
        box(on ? 'rgba(0,0,0,.16)' : evening ? '#666978' : '#b8b0a8', x, 100, w, 2);
      }
      c.restore();
    }
  }
}

async function loadTemplates(loader) {
  const templates = [];
  let image = null;
  for (const n of MODULES) {
    const gltf = await loader.loadAsync(`${BASE}street-facade-0${n}.glb`);
    gltf.scene.updateMatrixWorld(true);
    const t = { n, parts: [], slots: [], vslots: [], width: 0, depth: 10, top: 0 };
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, mat = [].concat(o.material)[0];
      if (mat.map?.image && !image) image = mat.map.image;
      const pos = g.attributes.position.array.slice(), nrm = g.attributes.normal.array.slice();
      const idx = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
      const uv = g.attributes.uv ? g.attributes.uv.array.slice() : null;
      g.computeBoundingBox();
      const name = o.name, box = g.boundingBox.clone();
      if (name === 'sign-v-frame') return;
      if (name === 'windows') alignWindowUV(uv, nrm);
      if (name === 'storefront') shutterUV(uv, nrm);
      if (/^sign-slot-v-/.test(name)) { t.vslots.push({ name, box }); return; }
      if (/^sign-slot-\d+$/.test(name)) { t.slots.push({ name, box }); return; }
      if (name === 'body') { t.width = box.max.x - box.min.x; t.depth = box.max.z - box.min.z; }
      if (name === 'parapet') t.top = box.min.y;
      t.parts.push({ name, kind: ATLAS_PARTS.has(name) ? 'atlas' : 'flat', role: ROLE[mat.name] ?? 'wall', pos, nrm, idx, uv, mat: mat.name });
    });
    templates.push(t);
    t.parts.forEach(faceStreet);
    if (n === 2) projectCornerBay(t);
    for (const part of t.parts) if (part.name === 'wall-ac' || part.name === 'roof-ac') shapeCondensers(part);
    gltf.scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); } } });
  }
  return { templates, image };
}

/** Atlas cells: classify the evening window rows (2-3) once by looking at the glass pixels. */
function classifyAtlas(image, evening) {
  const size = image.width, cell = size / 8;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, size, size).data, lit = { warm: [], cool: [], dark: [] }, day = [];
  const px = (x, y) => { const k = (y * size + x) * 4; return [data[k], data[k + 1], data[k + 2]]; };
  for (let row = 0; row < 4; row++) for (let col = 0; col < 8; col++) {
    const [r, g, b] = px(Math.round((col + 0.3) * cell), Math.round((row + 0.5) * cell)), luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (row < 2) day.push([col, row]);
    else if (luma > 150) (b > r ? lit.cool : lit.warm).push([col, row]);
    else lit.dark.push([col, row]);
  }
  // Emissive map: the bright glass of the lit cells only (frame and mullion stay dark).
  const em = document.createElement('canvas'); em.width = em.height = size;
  const ectx = em.getContext('2d'), out = ectx.createImageData(size, size);
  for (const [col, row] of [...lit.warm, ...lit.cool]) {
    for (let y = Math.round(row * cell); y < Math.round((row + 1) * cell); y++) for (let x = Math.round(col * cell); x < Math.round((col + 1) * cell); x++) {
      const k = (y * size + x) * 4, luma = 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
      if (luma > 150) { out.data[k] = data[k]; out.data[k + 1] = data[k + 1]; out.data[k + 2] = data[k + 2]; out.data[k + 3] = 255; } else out.data[k + 3] = 255;
    }
  }
  ectx.putImageData(out, 0, 0);
  // Classify the source at its native resolution. Rasterise the new details
  // at twice the density, keeping the two glass masks in the same UV space.
  const paint = source => {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = 2 * size;
    const c = sheet.getContext('2d');
    c.drawImage(source, 0, 0, sheet.width, sheet.height);
    return c;
  };
  const face = paint(canvas), light = paint(em);
  dressWindows(face, 2 * cell, evening, lit, light);
  shopMetal(face, 2 * cell);
  paintDisplays(face, light, 2 * cell, evening);
  paintCondensers(face, 2 * cell);
  const color = new THREE.CanvasTexture(face.canvas), emissive = new THREE.CanvasTexture(light.canvas);
  for (const t of [color, emissive]) { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; }
  return { lit, day, color, emissive };
}

/** Seeded decomposition of a row width into module widths (16 / 20 / 16 / 24 m), never the same module twice in a row when it can be avoided. */
function composeRow(rng, width, widths) {
  const ok = new Map();
  const can = rem => { if (rem === 0) return true; if (rem < 16) return false; if (ok.has(rem)) return ok.get(rem); const r = widths.some(w => w <= rem && can(rem - w)); ok.set(rem, r); return r; };
  if (!can(width)) return null;
  const row = []; let rem = width;
  while (rem > 0) {
    const options = widths.map((w, i) => i).filter(i => widths[i] <= rem && can(rem - widths[i]));
    const fresh = options.filter(i => i !== row[row.length - 1]);
    const choose = fresh.length ? fresh : options;
    const i = choose[Math.floor(rng() * choose.length) % choose.length];
    row.push(i); rem -= widths[i];
  }
  return row;
}

// Shallow balconies on the four-bay walk-ups. Use the same flat-colour
// bucket and placement frame as the source shell, including mirrored rows.
function dressWalkup(bucket, F, part, t, colors, seed, trimX) {
  const pale = colors.wall.clone().lerp(colors.trim, .42);
  const steel = new THREE.Color('#546477'), recess = new THREE.Color('#495268');
  const cool = pale.clone().lerp(steel, .56);
  const box = (c, x, y, z, w, h, d) => addPart(bucket, F, part, () => c, null,
    (a, b, f) => [x + a * w, y + b * h, z + f * d]);
  const floors = Math.round((t.top - .35 - GROUND) / FLOOR);
  for (let level = 1; level <= floors; level++) {
    const y = GROUND + (level - 1) * FLOOR, z = level === 1 ? 5.4 : 5;
    for (let bay = 0; bay < 4; bay++) {
      const x = 4 * bay - 6, roll = hash32(seed, bay, level, 83);
      // The blade sign is set into the first bay. Keep its full depth clear.
      if (bay !== 0) {
        box(cool, x, y + 2.69, z + .13, 2.84, .14, .32);
        box(pale, x, y + 2.76, z + .18, 2.93, .07, .37);
      }
      // Alternate bays have the original wall-mounted condensers.
      if ((bay + level) % 2 === 0) {
        box(steel, x + 1.35, y + .16, z + .34, 1.06, .095, .71);
        box(cool, x + 1.59, y + 1.84, z + .32, .10, 2.16, .13);
        box(pale, x + 1.59, y + 1.12, z + .32, .17, .09, .17);
        continue;
      }
      if (bay === 0 || level === 1) continue;
      // Cast shadow under the leading edge, then a light return and the
      // recessed front. The top rail stays below the glazed part of the sash.
      box(recess, x, y - .11, z + .52, 3.34, .14, 1.13);
      box(pale, x, y + .005, z + .57, 3.47, .18, 1.21);
      box(cool, x, y + .23, z + 1.04, 3.31, .31, .15);
      for (const s of [-1, 1]) {
        box(pale, x + s * 1.6, y + .34, z + .55, .155, .61, 1.09);
        box(steel, x + s * .65, y + .49, z + 1.05, .082, .24, .082);
      }
      box(steel, x, y + .615, z + 1.05, 3.34, .086, .11);
      if (roll % 3 === 0) {
        const u = x + (roll & 1 ? .89 : -.68);
        box(new THREE.Color('#a16e58'), u, y + .42, z + .9, 1.04, .21, .29);
        box(new THREE.Color('#637962'), u, y + .56, z + .9, .90, .15, .30);
      } else if (roll % 3 === 1) {
        const u = x + (roll & 1 ? .6 : -.52);
        box(roll & 2 ? pale : colors.core, u, y + .405, z + 1.135, .81, .52, .054);
        box(steel, u, y + .222, z + 1.167, .81, .061, .026);
      }
    }
  }
  // Parapet coping and the service room's louvres on the stepped roof.
  const left = trimX(-8.14), right = trimX(8.14);
  box(cool, (left + right) / 2, t.top + .83, 0, right - left, .12, 10.35);
  if (t.n === 3) {
    box(cool, 2.88, t.top + 2.46, 0, 8.36, .17, 7.28);
    box(recess, 4.9, t.top + 1.65, 3.53, 2.35, .91, .1);
    for (let i = -1; i <= 1; i++) box(cool, 4.9, t.top + 1.67 + i * .22, 3.6, 2.16, .11, .14);
  }
}

// These modules have one 4 m shop bay between pilasters. The source
// blade box spans several window rows even for a two-character sign.
function mountBlade(bucket, F, part, t, colors, x, y, z, h, depth) {
  const box = (color, cy, cz, w, height, d) => addPart(bucket, F, part, () => color, null,
    (a, b, c) => [x + a * w, cy + b * height, cz + c * d]);
  const face = t.n === 2 ? 7.6 : 5.3;
  box(colors.core, y, z, .1, h + .16, depth + .16);
  const steel = new THREE.Color('#5f5960');
  for (const s of [-1, 1]) {
    const cy = y + s * (h / 2 - .18);
    box(steel, cy, face, .15, .28, .06);
    box(steel, cy, (face + z) / 2, .078, .09, z - face);
  }
}

// Fold the rainwater leader over the 40 cm setback at the first slab.
// The sweep lies in XY; local -X faces the open end, +Z is the street.
function rainLeader(bucket, F, x, z, steel, enamel, box) {
  const pipe = { pos: [], nrm: [], idx: [] };
  const ring = (offset, y, angle, r = .073, connect = true) => {
    const base = pipe.pos.length / 3;
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      const nx = Math.cos(a) * Math.cos(angle), ny = -Math.cos(a) * Math.sin(angle), nz = Math.sin(a);
      pipe.pos.push(x - offset + r * nx, y + r * ny, z + r * nz);
      pipe.nrm.push(nx, ny, nz);
      if (base && connect) {
        const v = base + i, w = base + (i + 1) % 10;
        pipe.idx.push(v - 10, v, w, v - 10, w, w - 10);
      }
    }
  };
  const q = Math.PI / 4;
  ring(.38, .28, -2 * q); ring(.46, .28, -2 * q);
  ring(.53, .31, -q); ring(.56, .38, 0);
  ring(.56, 7.36, 0); ring(.55, 7.42, q / 2); ring(.52, 7.46, q);
  ring(.20, 7.78, q); ring(.17, 7.82, q / 2); ring(.16, 7.88, 0);
  ring(.16, 19.47, 0); ring(.13, 19.54, q); ring(.06, 19.57, 2 * q); ring(-.02, 19.57, 2 * q);
  const body = pipe.pos.length / 3;
  for (const y of [.65, 2.7, 4.84, 7, 8.12, 10.55, 13.75, 16.95, 19.18]) {
    const u = y < 7.2 ? .56 : .16;
    box(steel, z, y, u - .10, .092, .068, .15);
    ring(u, y - .052, 0, .074, false);
    ring(u, y - .038, 0, .093);
    ring(u, y + .038, 0, .093);
    ring(u, y + .052, 0, .074);
  }
  addPart(bucket, F, pipe, i => i < body ? enamel : steel);
}

function dressServiceEnd(bucket, F, part, t, colors) {
  const x = -t.width / 2;
  const box = (color, z, y, offset, w, h, d) => addPart(bucket, F, part, () => color, null,
    (a, b, c) => [x - offset + a * d, y + b * h, z + c * w]);
  const steel = new THREE.Color('#666471'), shade = new THREE.Color('#4d5262');
  const enamel = new THREE.Color('#c5b49d'), cream = new THREE.Color('#e6d9c1');
  const warm = colors.podium.clone().lerp(new THREE.Color('#bc8d74'), .48);
  const cool = colors.wall.clone().lerp(steel, .47);
  // Corner returns, plinth flashing, drip edge and upper slab coping.
  for (const z of [-4.78, 5.18]) box(warm, z, 3.6, .423, .40, 7.2, .068);
  box(cool, .2, .19, .436, 10.39, .38, .06);
  box(enamel, .2, .395, .454, 10.39, .058, .094);
  box(warm, .2, 3.91, .426, 10.4, .21, .074);
  box(cream, .2, 4.04, .45, 10.4, .09, .12);
  box(cool, .2, 7.16, .24, 10.4, .105, .51);
  for (const z of [-4.75, 4.75]) box(warm, z, 13.6, .038, .4, 12.8, .09);
  rainLeader(bucket, F, x, -3.95, steel, enamel, box);
  // Paired service vents have folded hoods and dark throats behind the fins.
  const vent = (z, y, offset, width) => {
    box(enamel, z, y, offset + .036, width, .73, .094);
    box(shade, z, y, offset + .09, width - .105, .62, .035);
    for (let i = -2; i <= 2; i++) {
      box(cool, z, y + i * .112, offset + .125, width - .12, .05, .068);
    }
    box(cream, z, y + .37, offset + .11, width + .11, .065, .24);
    box(steel, z, y + .31, offset + .212, width + .11, .064, .032);
  };
  vent(-2.38, 2.81, .4, 1.46);
  vent(-.74, 2.81, .4, 1.46);
  for (let floor = 0; floor < 5; floor++) {
    const y = 5.61 + floor * FLOOR, face = floor ? 0 : .4;
    vent(3.46, y, face, 1.13);
    box(warm, -1.5, y, face + .017, .15, 3.14, .046);
  }
  // A shallow service enclosure stays close to the wall at pedestrian height.
  box(steel, 2.37, 1.57, .48, 1.64, 1.51, .18);
  for (const side of [-1, 1]) {
    const z = 2.37 + side * .401;
    box(enamel, z, 1.57, .575, .782, 1.462, .047);
    box(steel, z - side * .29, 1.54, .609, .049, .186, .045);
    for (let i = 0; i < 3; i++) box(steel, z, 1.01 + i * .062, .60, .51, .024, .024);
    box(cool, z, .60, .482, .088, .50, .088);
  }
  box(cream, 2.37, 2.35, .516, 1.75, .063, .25);
}

// Only the wall boxes need a local coordinate. Their fronts use the same
// 4 m bays as the exported windows, even on the mirrored corner module.
// End walls use negative U. Leave the fittings, trim and plinth at zero.
// The tubs, benches and crates of every shopfront share these wood tones.
const TIMBER = ['#9c6642', '#c78d5c', '#8e5c3c', '#bd8657'].map(hex => new THREE.Color(hex));
function panelCoordinates(geometry, walls, paving) {
  const uv = new Float32Array(geometry.attributes.position.count * 2);
  for (const { first, part, origin, mapPos } of walls) {
    const { pos, nrm } = part;
    for (let i = 0, j = first * 2; i < pos.length; i += 3, j += 2) {
      if (Math.abs(nrm[i + 1]) > .5) continue;
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      const u = mapPos ? mapPos(x, y, z)[0] : x;
      uv[j] = Math.abs(nrm[i + 2]) > .5 ? u + origin : -8 - z;
      // The front and back share upper sill coordinates, but only the
      // front has shop piers. Module UVs run from 3.6 to 88.4 m.
      if (nrm[i + 2] > .5) uv[j] += 128;
      uv[j + 1] = y;
    }
  }
  // Paving and timber borrow the same attribute, lifted past any wall height.
  const at = geometry.attributes.position.array, col = geometry.attributes.color.array;
  for (const [first, end] of paving) {
    for (let v = first; v < end; v++) { uv[v * 2] = at[v * 3]; uv[v * 2 + 1] = 1000 + at[v * 3 + 2]; }
  }
  for (let v = 0; v < uv.length / 2; v++) {
    if (!TIMBER.some(c => Math.abs(c.r - col[v * 3]) + Math.abs(c.g - col[v * 3 + 1]) + Math.abs(c.b - col[v * 3 + 2]) < 1e-4)) continue;
    uv[v * 2] = at[v * 3] + at[v * 3 + 2]; uv[v * 2 + 1] = 2000 + at[v * 3 + 1];
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function finishPanels(flat, stucco) {
  const compile = flat.onBeforeCompile, key = flat.customProgramCacheKey();
  flat.customProgramCacheKey = () => key + '|facade-panels';
  flat.onBeforeCompile = (shader, renderer) => {
    compile.call(flat, shader, renderer);
    shader.uniforms.uStucco = { value: stucco };
    shader.uniforms.uSurfaceNoise = SURFACE_UNIFORM;
    const common = '#include <common>\nvarying vec2 vFacade;';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', common)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', common + '\nuniform sampler2D uStucco;\n' + SURFACE_NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 facadePixel = fwidth(vFacade);
        float aa = max(.009, max(facadePixel.x, facadePixel.y) * .55);
        float nearby = 1. - smoothstep(.035, .14, aa);
        // Wall coordinates are in metres and stay zero on all the metalwork.
        vec2 tile = vFacade / vec2(6.4, -6.4);
        vec2 dx = dFdx(tile), dy = dFdy(tile);
        if (vFacade.x != 0. && vFacade.y < 500. && nearby > 0.) {
          vec3 stucco = textureGrad(uStucco, tile, dx, dy).rgb;
          float grain = .29 * (stucco.r - .50) + .52 * (stucco.g - .50);
          float rain = stucco.b * (.057 + .24 * (1. - smoothstep(.09, 1.27, vFacade.y)));
          diffuseColor.rgb *= 1. + nearby * (grain - rain * vec3(1., .83, .54));
        }
        if (!${SURFACE_ON}) {
        } else if (vFacade.y > 1500.) {
          vec2 q = vec2(vFacade.x, vFacade.y - 2000.);
          diffuseColor.rgb *= spGrain(q) * spMottle(q * 2.);
        } else if (vFacade.y > 500.) {
          vec2 q = vec2(vFacade.x, vFacade.y - 1000.);
          diffuseColor.rgb *= spMottle(q) * spBlocks(q, vec2(.62, .48), .9, .8);
        } else if (vFacade.x != 0.) {
          vec2 q = vec2(mod(vFacade.x, 128.), vFacade.y);
          diffuseColor.rgb *= spMottle(q) * spBlocks(q, vec2(.62, .26), 1., .85);
        }
        // No wall mouldings on paving or timber.
        if (vFacade.y > 500.) {
        } else if (vFacade.x > 0. && vFacade.y > 4.) {
          // A narrow limestone cap over a cool return. The frame starts
          // 60 cm above the slab. Keep both edges inside the 4 m bay.
          vec2 bay = vec2(mod(vFacade.x, 128.), vFacade.y) / vec2(4., 3.2) - vec2(0., 1.25);
          float x = abs(fract(bay.x) - .5) * 4.;
          float down = .60 - fract(bay.y) * 3.2;
          float paint = fract(dot(floor(bay), vec2(.38197, .72361)) + .18);
          float lip = 1. - smoothstep(1.34 - aa, 1.34 + .10 * paint + aa, x);
          float stone = 1. - smoothstep(.046 - aa, .046 + aa, abs(down - .05));
          float shade = smoothstep(.085 - aa, .085 + aa, down)
            * (1. - smoothstep(.12, .20 + .11 * paint, down));
          diffuseColor.rgb *= 1. + nearby * lip * (vec3(.105, .077, .041) * stone
            - vec3(.27, .25, .19) * shade);
        } else if (vFacade.x > 128.) {
          // A recessed pair of joints in the 80–100 cm piers, with a
          // projecting stone base. Fade both before the edges turn subpixel.
          float pier = abs(fract(.25 * vFacade.x + .5) - .5) * 4.;
          float y = vFacade.y;
          float joint = 1. - smoothstep(.008, .023 + aa, abs(pier - .26));
          float lip = 1. - smoothstep(.012, .026 + aa, abs(pier - .22));
          float base = 1. - smoothstep(.31 - aa, .31 + aa, y);
          float seam = 1. - smoothstep(.014, .028 + aa, abs(y - .31));
          float cap = smoothstep(2.69, 3.38, y) * (1. - smoothstep(3.54, 3.94, y));
          diffuseColor.rgb *= 1. + nearby * (vec3(.11,.09,.06) * lip
            - vec3(.28,.25,.22) * joint - vec3(.19,.17,.13) * base
            - .24 * seam - .18 * cap);
        } else if (vFacade.x < 0.) {
          // Recessed joints between the long fibre cement panels.
          vec2 joint = abs(fract(vFacade / vec2(1.6, .8) + .5) - .5) * vec2(1.6, .8);
          float groove = 1. - smoothstep(.003, .016 + aa, min(joint.x, joint.y));
          diffuseColor.rgb *= 1. - .15 * groove * (1. - smoothstep(.009, .045, aa));
        }`);
  };
}

/**
 * Replace every facade slot of `massing` (rows of modules) with the real facade GLBs. Returns { root meshes, stats, dispose }.
 * Slots narrower than the smallest module keep their placeholder.
 */
export async function createFacadeBlocks({ station, island, massing, params, shared, timeOfDay = 'evening' }) {
  const { B, L, palette, evening, signs, signMat } = shared;
  const o = station.root.position, ox = o.x, oz = o.z;
  const heightAt = (x, z) => island.heightAt(x + ox, z + oz);
  const [{ templates, image }, stucco] = await Promise.all([
    loadTemplates(new GLTFLoader()),
    new THREE.TextureLoader().loadAsync(new URL('./facade-stucco.png', import.meta.url).href),
  ]);
  stucco.wrapS = stucco.wrapT = THREE.RepeatWrapping;
  stucco.anisotropy = 8;
  const widths = templates.map(t => t.width);
  const atlas = classifyAtlas(image, evening);
  const cube = new THREE.BoxGeometry();
  const solid = { pos: cube.attributes.position.array, nrm: cube.attributes.normal.array, idx: cube.index.array };
  cube.dispose();
  const gradientMap = station.ctx.mat.gradientMap;

  const color = hex => new THREE.Color(hex);
  const flat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap, name: 'massing-blocks-flat' });
  const atlasMat = new THREE.MeshToonMaterial({ vertexColors: true, map: atlas.color, gradientMap, name: 'massing-blocks-atlas' });
  if (evening) { atlasMat.emissive = new THREE.Color(1, 1, 1); atlasMat.emissiveMap = atlas.emissive; atlasMat.emissiveIntensity = L.emissive; }
  // The atlas holds windows, not paint: no flat-colour mip pull and no printed-sign outline (the lit windows are emissive, the walls are lit toon).
  atlasMat.userData.wbNoFlat = true; atlasMat.userData.wbNoSignLine = true; atlasMat.userData.wbEveningGlow = true;
  patchAerial(flat, shared.aerial, 'lit'); patchAerial(atlasMat, shared.aerial, 'lit');
  finishPanels(flat, stucco);
  const materials = [flat, atlasMat];

  const stats = { slots: 0, replaced: 0, kept: [], modules: 0, perCluster: {}, windows: 0, litWindows: 0, signsH: 0, signsV: 0, triangles: 0, plinth: { max: 0, count: 0 }, combos: {}, terrain: [], words: {}, roadLinks: [] };
  const clusters = new Map(), modulesOut = [], footings = [];
  const slots = massing.slots.filter(s => s.kind === 'facade');
  slots.forEach((slot, si) => {
    const rng = rngFrom(hash32(params.seed, 24, si));
    const row = slot.footprint[0] >= Math.min(...widths) ? composeRow(rng, slot.footprint[0], widths) : null;
    stats.slots++;
    if (!row) { stats.kept.push({ id: slot.id, footprint: slot.footprint }); return; }
    let cl = clusters.get(slot.cluster);
    if (!cl) { cl = { name: slot.cluster, flat: new Bucket(), walls: [], paving: [], atlas: new Bucket(), sign: new Bucket(), slots: [] }; clusters.set(slot.cluster, cl); stats.perCluster[slot.cluster] = { slots: 0, modules: 0, width: 0 }; }
    cl.slots.push(slot);
    const cx = slot.center[0] - ox, cz = slot.center[2] - oz, c = Math.cos(slot.yaw), s = Math.sin(slot.yaw);
    let lx = -slot.footprint[0] / 2;
    const names = [], recent = [];
    let lastScheme;
    row.forEach((ti, k) => {
      const t = templates[ti], mrng = rngFrom(hash32(params.seed, 24, si, k, 5)), mir = mrng() < 0.5 ? -1 : 1;
      const mx = lx + t.width / 2; lx += t.width;
      const px = cx + mx * c, pz = cz - mx * s;
      // Ground under the module (rotated rectangle incl. podium): the module stands on the highest point, a plinth reaches the lowest.
      let gmin = Infinity, gmax = -Infinity;
      for (let a = 0; a <= 8; a++) for (let b = 0; b <= 4; b++) {
        const ax = (a / 8 - 0.5) * (t.width + 0.8), az = (b / 4 - 0.5) * (t.depth + 0.4) + 0.2;
        const h = heightAt(px + ax * c + az * s, pz - ax * s + az * c); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h);
      }
      const y0 = gmax + B.lift;
      const F = frameOf(px, y0, pz, slot.yaw, mir);
      names.push(`0${t.n}${mir < 0 ? 'm' : ''}`);
      const wallC = color(pick(mrng, palette.walls)), trimC = color(pick(mrng, palette.trims));
      const roleColors = {
        wall: wallC, podium: wallC.clone().multiplyScalar(L.podium), pilaster: wallC.clone().lerp(trimC, 0.35).multiplyScalar(L.pilaster),
        trim: trimC.clone().multiplyScalar(L.trim), core: color(L.core),
      };
      const plinthColor = color(L.plinth);
      // Stop projecting trim at the party wall. Keep both free ends intact
      // and account for modules mirrored in their own placement frame.
      const half = t.width / 2;
      const minX = (mir > 0 ? k === 0 : k === row.length - 1) ? -Infinity : -half;
      const maxX = (mir > 0 ? k === row.length - 1 : k === 0) ? Infinity : half;
      const trimX = x => Math.min(maxX, Math.max(minX, x));
      const trimEnd = (x, y, z) => [trimX(x), y, z];
      const left = trimX(-half - .38), right = trimX(half + .38);
      const centre = (left + right) / 2, span = right - left, depth = t.depth + .36;
      addPlinth(cl.flat, F, centre, .2, span, depth, gmin - B.sink, y0 + .02, plinthColor);
      const [x, , z] = F.p(centre, 0, .2);
      footings.push({ x, z, c, s, w: span / 2, d: depth / 2 });
      stats.plinth.max = Math.max(stats.plinth.max, y0 - (gmin - B.sink)); stats.plinth.count++;
      const canopyTint = new THREE.Color(1, 1, 1).lerp(color(pick(mrng, palette.signs)), L.canopyTint);
      const litBase = L.litChance * (0.55 + mrng() * 0.9);
      // Assign boards in physical street order, including across mirrored seams.
      // Keep the two original random draws per bay so the blade stays unchanged.
      const schemes = B.signs.schemes.length, hWords = B.signs.h.words.length, vWords = B.signs.v.words.length;
      const shops = t.slots.map(() => {
        let wi = Math.floor(mrng() * hWords);
        let sc = Math.floor(mrng() * schemes);
        for (let i = 0; i < hWords - 1 && recent.includes(wi); i++) wi = (wi + 1) % hWords;
        recent.push(wi);
        if (recent.length > 5) recent.shift();
        if (schemes > 1 && sc === lastScheme) sc = (sc + 1 + wi % (schemes - 1)) % schemes;
        lastScheme = sc;
        const cell = signs.cells.h[wi * schemes + sc];
        return { cell, display: DISPLAYS.find(d => d.words.includes(cell.word)) };
      });
      if (mir < 0) shops.reverse();
      const litBays = timeOfDay === 'evening' ? t.slots.filter((_, i) => shops[i].display)
        .map(({ box }) => (box.min.x + box.max.x) * .5) : [];
      const paved = cl.flat.vertices;
      addShopSidewalk(cl.flat, F, solid, t, left, right, heightAt, gmin - B.sink - y0, y0, footings, c, s, mir, hash32(params.seed, si, k, 61), litBays);
      cl.paving.push([paved, cl.flat.vertices]);
      let wBox = 0;
      for (const part of t.parts) {
        if (part.kind === 'flat') {
          const mapPos = ROW_TRIM.has(part.name) ? trimEnd : null;
          if (part.name === 'body' || part.name === 'podium' || part.name === 'notch-fill') {
            const origin = half + 4 * (1 + hash32(si, k, 83) % 16);
            cl.walls.push({ first: cl.flat.vertices, part, origin, mapPos });
          }
          const col = roleColors[part.role];
          addPart(cl.flat, F, part, () => col, null, mapPos);
          continue;
        }
        if (part.name === 'windows') {
          const n = part.pos.length / 3 / 24, shifts = [];
          for (let b = 0; b < n; b++) {
            let mn = Infinity, mx = -Infinity;
            for (let v = 0; v < 24; v++) { const yy = part.pos[(b * 24 + v) * 3 + 1]; mn = Math.min(mn, yy); mx = Math.max(mx, yy); }
            const y = (mn + mx) / 2;
            const side = part.pos[(b * 24) * 3 + 2] > 0 ? 1 : 0, f = Math.round((y - GROUND - FLOOR / 2) / FLOOR);
            const floorOn = hash32(si, k, f, side, 7) % 100 < L.floorOn * 100, lit = evening && floorOn && (hash32(si, k, b, 3) % 1000) / 1000 < litBase;
            let cell;
            if (!evening) cell = atlas.day[hash32(si, k, b) % atlas.day.length];
            else if (lit) { const cool = (hash32(b, f, k, si) % 100) / 100 < L.coolShare, list = cool && atlas.lit.cool.length ? atlas.lit.cool : atlas.lit.warm; cell = list[hash32(si, b, k, 9) % list.length]; }
            else cell = atlas.lit.dark.length ? atlas.lit.dark[hash32(si, k, b) % atlas.lit.dark.length] : atlas.day[0];
            shifts.push([cell[0] * CELL, cell[1] * CELL]);
            if (side === 1) { stats.windows++; if (lit) stats.litWindows++; }
          }
          addPart(cl.atlas, F, part, () => WHITE, i => shifts[Math.floor(i / 24)]);
          wBox += n; continue;
        }
        if (part.name === 'storefront') {
          // One odd step permutes all eight finishes without consuming the shop sign RNG.
          const seed = hash32(params.seed, si, k, t.n, 37);
          const stride = 1 + 2 * ((seed >>> 8) & 3);
          const shifts = Array.from({ length: part.pos.length / 72 }, (_, bay) =>
            [((seed + stride * bay) & 7) * CELL, 0]);
          shops.forEach(({ display }, bay) => {
            const bayPos = part.pos.subarray(bay * 72, (bay + 1) * 72);
            const baySeed = hash32(params.seed, si, k, bay, 51);
            if (display) {
              shopFrame(cl.flat, F, solid, bayPos, display, heightAt, gmin - B.sink - y0);
              shopStructure(cl.flat, F, solid, bayPos, display, heightAt, gmin - B.sink - y0);
              dressShopOutdoor(cl.flat, F, solid, bayPos, display, heightAt, y0, baySeed, evening);
            } else {
              dressShutterOutdoor(cl.flat, F, solid, bayPos, heightAt, y0, baySeed, evening);
            }
          });
          addPart(cl.atlas, F, part, () => WHITE, i => {
            const bay = Math.floor(i / 24), { display } = shops[bay];
            if (!display || part.nrm[3 * i + 2] < .5) return shifts[bay];
            // Map the front from a shutter cell to the inset display. Keep the returns on metal.
            const u = part.uv[2 * i], v = part.uv[2 * i + 1];
            const rows = display.col === 0 ? 1 : 2;
            return [(display.col + .025) * CELL + u * (display.width - .05) - u,
                    5.025 * CELL + (rows - .05) * (v - 4 * CELL) - v];
          });
          continue;
        }
        const tint = part.name === 'canopy' ? canopyTint : WHITE;
        addPart(cl.atlas, F, part, () => tint);
      }
      if (t.n === 1 || t.n === 3) dressWalkup(cl.flat, F, solid, t, roleColors, hash32(params.seed, si, k), trimX);
      if ([1, 3, 4].includes(t.n)) dressStairCore(cl.flat, F, solid, t, roleColors);
      // 04 has a stair core at +X. At -X only an unshared end can take fittings.
      if (t.n === 4 && minX === -Infinity) dressServiceEnd(cl.flat, F, solid, t, roleColors);
      if (minX === -Infinity && t.n !== 4) dressSideWall(cl.flat, F, solid, t, roleColors, -1, hash32(params.seed, si, k, 71), evening);
      if (maxX === Infinity) dressSideWall(cl.flat, F, solid, t, roleColors, 1, hash32(params.seed, si, k, 73), evening);
      // Sign boards: horizontal slots (front) and the vertical blade (both faces), seeded word + colour scheme.
      // Sign boards are built in the module frame AFTER the mirror (x' = mir * x), so the lettering always reads left to right.
      const F0 = frameOf(px, y0, pz, slot.yaw, 1);
      const quad = (bucket, cell, centre, n, w, h) => addSignQuad(bucket, F0, signs, cell, centre, n, w, h);
      t.slots.forEach((sl, i) => {
        const { cell } = shops[i];
        const w = sl.box.max.x - sl.box.min.x, h = sl.box.max.y - sl.box.min.y, z = sl.box.max.z + B.signLift;
        const x = mir * (sl.box.min.x + sl.box.max.x) / 2, y = (sl.box.min.y + sl.box.max.y) / 2 - .065;
        const rim = (dy, width, height, depth, tint) => addPart(cl.flat, F0, solid, () => tint, null,
          (a, b, c) => [x + a * width, y + dy + b * height, z + depth * (.5 + c)]);
        rim(0, w + .14, h + .1, .21, roleColors.core);
        for (const side of [-1, 1]) {
          rim(side * (h / 2 + .035), w + .18, .075, .31, color('#d9aa66'));
          rim(side * (h / 2 + .09), w + .24, .05, .34, roleColors.trim);
        }
        quad(cl.sign, cell, [x, y, z + .22], [0, 1], w, h);
        if (shops[i].display) {
          // Carved end pieces and a crest, so the sign reads as joinery.
          const brass = color('#d9aa66'), dark = roleColors.core;
          const at = (tint, dx, dy, sx, sy, depth) => addPart(cl.flat, F0, solid, () => tint, null,
            (a, b, c) => [x + dx + a * sx, y + dy + b * sy, z + .22 + depth * (.5 + c)]);
          for (const side of [-1, 1]) {
            at(dark, side * (w / 2 - .1), 0, .2, h, .025);
            at(brass, side * (w / 2 - .21), 0, .035, h, .05);
            at(brass, side * (w / 2 - .09), 0, .08, .34, .045);
            for (const v of [-1, 1]) at(brass, side * (w / 2 - .09), v * (h / 2 - .1), .09, .09, .06);
          }
          const crest = (tint, r, depth) => {
            for (let k = 0; k < 8; k++) {
              const a0 = Math.PI * k / 8, cos = Math.cos(a0), sin = Math.sin(a0);
              addPart(cl.flat, F0, solid, () => tint, null, (a, b, c) => {
                const u = a * 2 * r * Math.cos(Math.PI / 16), v = b * 2 * r * Math.sin(Math.PI / 16);
                return [x + u * cos - v * sin, y + h / 2 - .045 + u * sin + v * cos, z + .22 + depth * (.5 + c)];
              });
            }
          };
          crest(brass, .15, .15);
          crest(dark, .11, .17);
          crest(brass, .05, .19);
        }
        stats.signsH++; stats.words[cell.word] = (stats.words[cell.word] || 0) + 1;
      });
      t.vslots.forEach(sl => {
        const wi = Math.floor(mrng() * vWords) % vWords, sc = Math.floor(mrng() * schemes) % schemes, cell = signs.cells.v[wi * schemes + sc];
        const depth = sl.box.max.z - sl.box.min.z;
        const localX = -half + (t.n === 2 ? .35 : .21), x = mir * localX;
        const zc = (sl.box.min.z + sl.box.max.z) / 2 + (t.n === 2 ? .14 : .32);
        // Board length follows the word (the cell is 100 px per metre); it hangs from the top of the slot.
        const hBoard = Math.min(sl.box.max.y - sl.box.min.y, cell.h / B.signs.v.pxPerMetre), yc = sl.box.max.y - hBoard / 2 - 0.3;
        mountBlade(cl.flat, F, solid, t, roleColors, localX, yc, zc, hBoard, depth);
        quad(cl.sign, cell, [x + B.bladeLift, yc, zc], [1, 0], depth, hBoard);
        quad(cl.sign, cell, [x - B.bladeLift, yc, zc], [-1, 0], depth, hBoard);
        stats.signsV++; stats.words[cell.word] = (stats.words[cell.word] || 0) + 1;
      });
      const crownY = y0 + palette.fog.skyAt * t.top; cl.flat.seal(crownY); cl.atlas.seal(crownY); cl.sign.seal(crownY);
      stats.modules++; stats.perCluster[slot.cluster].modules++; stats.perCluster[slot.cluster].width += t.width;
      modulesOut.push({ slot: slot.id, cluster: slot.cluster, module: t.n, mirrored: mir < 0, centre: [px + ox, y0, pz + oz], yaw: slot.yaw, width: t.width, depth: t.depth, ground: [gmin, gmax], windows: wBox, shops: shops.map(x => x.cell.word) });
      stats.terrain.push({ id: `${slot.id}#${k}`, relief: +(gmax - gmin).toFixed(2), plinth: +(y0 - (gmin - B.sink)).toFixed(2) });
    });
    const linkTarget = ROAD_LINK_TARGETS[slot.id];
    if (linkTarget) {
      // Connect from the sidewalk outer edge (or street corner end) to the target road
      const along = (linkTarget.end || 0) * Math.max(0, slot.footprint[0] * 0.5 - 2.0);
      const frontX = cx + along * c + 9.4 * s, frontZ = cz - along * s + 9.4 * c;
      const len = addRoadConnector(cl.flat, solid, frontX, frontZ, linkTarget.tx, linkTarget.tz, heightAt, footings, hash32(params.seed, si, 99));
      cl.flat.seal(heightAt(frontX, frontZ) + 12);
      stats.roadLinks.push({ slot: slot.id, road: linkTarget.road, length: len });
    }
    stats.perCluster[slot.cluster].slots++; stats.replaced++;
    stats.combos[slot.id] = names.join('+');
  });

  // ---- meshes (one set per cluster, parented under the massing root so they share its offset) ----------------------------------------------
  const meshes = [];
  for (const cl of clusters.values()) {
    for (const [key, bucket, material] of [['flat', cl.flat, flat], ['atlas', cl.atlas, atlasMat], ['sign', cl.sign, signMat]]) {
      if (!bucket.vertices) continue;
      const mesh = new THREE.Mesh(bucket.geometry(key !== 'sign'), material);
      if (key === 'flat') panelCoordinates(mesh.geometry, cl.walls, cl.paving);
      mesh.name = `massing-blocks-${key}-${cl.name}`; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.walkable = false;
      massing.root.add(mesh); meshes.push(mesh); stats.triangles += bucket.triangles;
    }
  }
  const replaced = slots.filter(s => clusters.get(s.cluster)?.slots.includes(s)).map(s => s.id);
  if (massing.removeSlots) massing.removeSlots(replaced); else replaced.forEach(id => massing.removeSlot(id));
  for (const id of replaced) massing.replacements.set(id, { blocks: stats.combos[id] });
  stats.drawCalls = meshes.length; stats.meshes = meshes.map(m => m.name);
  stats.litShare = stats.windows ? stats.litWindows / stats.windows : 0;
  stats.atlas = { litWarm: atlas.lit.warm.length, litCool: atlas.lit.cool.length, dark: atlas.lit.dark.length, day: atlas.day.length };
  stats.timeOfDay = timeOfDay;
  let disposed = false;
  return {
    meshes, materials, stats, modules: modulesOut, footings, signs, atlas,
    dispose() {
      if (disposed) return; disposed = true;
      for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
      for (const m of materials) m.dispose();
      atlas.color.dispose(); atlas.emissive.dispose(); stucco.dispose();
    },
  };
}

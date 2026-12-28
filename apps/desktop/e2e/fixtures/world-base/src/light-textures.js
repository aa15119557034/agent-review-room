import * as THREE from 'three';

// 水景园用的高分辨率贴图（颜色＋法线），启动时用噪声生成，不下载任何素材。
// 高度场决定凹凸：缝和坑在颜色里压暗（等于把遮挡烘进贴图），法线让太阳和灯能打出起伏。
// 不是扫描素材；换成 CC0 扫描贴图时只要替换这里返回的两张图。

const SIZE = 512;

/** Tileable value noise: `cells` lattice points across the tile. */
function noise(cells, seed) {
  let s = seed;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const lattice = Float32Array.from({ length: cells * cells }, random);
  const at = (i, j) => lattice[((j % cells) + cells) % cells * cells + ((i % cells) + cells) % cells];
  const ease = (t) => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
}

const coarse = noise(6, 11), mid = noise(24, 23), fine = noise(96, 37), grain = noise(256, 53);
const fbm = (u, v) => coarse(u, v) * 0.45 + mid(u, v) * 0.3 + fine(u, v) * 0.17 + grain(u, v) * 0.08;

/** Each recipe returns [height 0..1, shade multiplier] for a point of the tile. */
const RECIPES = {
  plaster: { bump: 2.2, at: (u, v) => { const h = fbm(u, v) * 0.6 + grain(u * 1, v) * 0.4; return [h, 0.86 + 0.28 * fbm(v, u)]; } },
  stone: { bump: 5, at: (u, v) => { const h = fbm(u, v); const pit = fine(v, u) < 0.3 ? 0.18 : 0; return [h - pit, 0.72 + 0.56 * fbm(v + 0.37, u) - pit]; } },
  wood: { bump: 3, at: (u, v) => {
    const line = Math.abs(((u * 9 + coarse(u, v * 0.25) * 2.2 + fine(u * 2, v * 0.1) * 0.35) % 1) - 0.5) * 2;
    return [line * 0.6 + grain(u * 1.5, v * 0.15) * 0.4, 0.7 + 0.4 * line + 0.2 * (mid(u * 3, v * 0.3) - 0.5)];
  } },
  soil: { bump: 6, at: (u, v) => { const blade = fine(u * 2, v * 0.7) * 0.6 + grain(u, v) * 0.4; return [blade, 0.55 + 0.9 * blade * (0.6 + 0.8 * coarse(u, v))]; } },
};

function canvasTexture(data, colour) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  c.getContext('2d').putImageData(new ImageData(data, SIZE, SIZE), 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const made = new Map();

/** A grey-white colour map (tint it with the material colour) and its normal map. */
export function surfaceMaps(kind, repeatX = 1, repeatY = 1) {
  if (!made.has(kind)) {
    const { bump, at } = RECIPES[kind];
    const height = new Float32Array(SIZE * SIZE), colour = new Uint8ClampedArray(SIZE * SIZE * 4), normal = new Uint8ClampedArray(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const [h, shade] = at(x / SIZE, y / SIZE), i = y * SIZE + x;
      height[i] = h;
      const tone = 225 * shade;
      colour.set([tone, tone, tone, 255], i * 4);
    }
    const h = (x, y) => height[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * bump, dy = (h(x, y + 1) - h(x, y - 1)) * bump;
      const len = Math.hypot(dx, dy, 1);
      // Canvas rows run downwards, texture v upwards (flipY): green keeps the sign of dy.
      normal.set([127.5 - 127.5 * dx / len, 127.5 + 127.5 * dy / len, 127.5 + 127.5 / len, 255], (y * SIZE + x) * 4);
    }
    made.set(kind, [canvasTexture(colour, true), canvasTexture(normal, false)]);
  }
  const [map, normalMap] = made.get(kind).map((t) => {
    const copy = t.clone();
    copy.repeat.set(repeatX, repeatY);
    return copy;
  });
  return { map, normalMap };
}

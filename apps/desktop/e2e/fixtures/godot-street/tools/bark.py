"""重画樱花树皮（pack.py 之后跑一次）：原来那张太平太浅，近看像塑料管。
深红褐底、一道道横的皮孔、老干下半截的竖裂，连法线一起画；图和层号不变；最上面那条粉色（花柄用的）在 dress.py 里换成单独的材质，这里盖掉。"""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

B = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/build/'
man = json.load(open(B + 'manifest.json')); P = np.fromfile(B + 'params.bin', 'f4').reshape(6, -1, 4); SIZES = ['2048', '1024', '512', '256']


def layer(name):
    i = man['params']['names'].index(name); code = int(P[2, i, 0]); return f"{B}tex/{SIZES[code // 1000]}_{code % 1000:03d}.png", int(P[2, i, 1])


def noise(rng, n, sy, sx):
    a = gaussian_filter(rng.standard_normal((n, n)), (sy, sx), mode='wrap'); return a / a.std()


rng = np.random.default_rng(3); n = 1024; path, normal = layer('warm-lenticel-bark')
old = np.array(Image.open(path).convert('RGB')); y, x = np.mgrid[0:n, 0:n]
height = 0.25 * noise(rng, n, 3, 14) + 0.5 * noise(rng, n, 18, 30) + 0.12 * noise(rng, n, 1, 2) + 0.35 * noise(rng, n, 30, 4); pore, rim = np.zeros((n, n)), np.zeros((n, n))
for _ in range(760):        # 皮孔：横着的梭形，中间是浅褐的软木，上下有暗边
    cx, cy, w, h = rng.uniform(0, n), rng.uniform(14, n), rng.lognormal(3.1, 0.55), rng.uniform(1.1, 3.4)
    dx = (x[0] - cx + n / 2) % n - n / 2; c = np.nonzero(np.abs(dx) < w * 1.5)[0]; r = np.arange(max(8, int(cy - h * 3)), min(n, int(cy + h * 3) + 1))
    u, v = dx[c][None, :] / w, (r[:, None] - cy - 2.5 * np.sin(dx[c] / 23 + cx)[None, :]) / h; e = np.sqrt(np.clip(1 - u * u, 0, None)); g = np.ix_(r, c)
    pore[g] = np.maximum(pore[g], np.clip((e - np.abs(v)) * 2.5, 0, 1)); rim[g] = np.maximum(rim[g], np.exp(-((np.abs(v) - e - 0.35) / 0.45) ** 2) * (np.abs(u) < 1.05))
ragged = np.clip(0.62 + 0.42 * noise(rng, n, 1.5, 5) + 0.3 * noise(rng, n, 40, 60), 0, 1); pore *= ragged; rim *= 0.55 * ragged
crack = np.zeros((n, n)); low = np.clip((y - 560) / 380, 0, 1)
for _ in range(55):         # 竖裂，越靠下越多
    cx, cy, k = rng.uniform(0, n), rng.uniform(520, n), rng.uniform(0.6, 1.6)
    for s in range(int(rng.uniform(40, 200))):
        cx += rng.normal(0, 1.1); q = int(cy + s)
        if 12 < q < n:
            crack[q, int(cx) % n] = k; crack[q, int(cx + 1) % n] = k
crack = np.clip(gaussian_filter(crack, 1.8, mode='wrap') * 3.0, 0, 1)
patch = noise(rng, n, 60, 90); base = np.array([88, 64, 59.0]) + patch[..., None] * [9, 7, 6] + height[..., None] * [10, 8.5, 8]
grey = np.clip(noise(rng, n, 30, 70) - 0.9, 0, 1)[..., None]; base = base * (1 - 0.45 * grey) + np.array([128, 120, 110]) * 0.45 * grey      # 一片片发灰的老皮
c = base * (1 - 0.5 * rim[..., None]); c = c * (1 - 0.7 * pore[..., None]) + np.array([132, 102, 84]) * 0.7 * pore[..., None]; c *= 1 - 0.5 * crack[..., None]
Image.fromarray(np.clip(c, 0, 255).astype('u1')).convert('RGBA').save(path, compress_level=1)
bump = gaussian_filter(height * 0.8 + pore * 2.6 - rim * 1.2 - crack * 3.2, 0.8, mode='wrap'); gy, gx = np.gradient(bump); N = np.stack([-gx * 0.9, gy * 0.9, np.ones_like(gx)], -1)
N /= np.linalg.norm(N, axis=2, keepdims=True); Image.fromarray(((N * 0.5 + 0.5) * 255).round().astype('u1')).convert('RGBA').save(f'{B}tex/normal_{normal:03d}.png', compress_level=1)
path, _ = layer('camphor-bark'); src = B + 'base/camphor.png'      # 常绿树的皮只加反差
if not os.path.exists(src):
    os.makedirs(B + 'base', exist_ok=True); Image.open(path).save(src)
a = np.array(Image.open(src).convert('RGB')).astype('f4'); a = a.mean((0, 1)) * 0.86 + (a - a.mean((0, 1))) * 2.1; Image.fromarray(np.clip(a, 0, 255).astype('u1')).convert('RGBA').save(path, compress_level=1)
print('bark painted', layer('warm-lenticel-bark'))

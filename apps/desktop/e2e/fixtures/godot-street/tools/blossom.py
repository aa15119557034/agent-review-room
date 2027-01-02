"""重画樱花贴图：花更小更碎，一团团小绒球，边缘有散花，底下深粉、顶上近白。原图花太大，远看像粉色纸片。
在 pack.py 之后跑：python3 -I tools/blossom.py，改写 build/tex 里的两张。"""
import json, os
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

B = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build') + '/'
rng = np.random.default_rng(12)
man = json.load(open(B + 'manifest.json')); n = man['params']['count']
layer = int(np.fromfile(B + 'params.bin', 'f4').reshape(6, n, 4)[2, man['params']['names'].index('plant_vegetation-garden_2'), 0]) - 2000     # 水院小樱花用的那层
DEEP, MID, PALE = np.array([206, 118, 146]), np.array([246, 186, 202]), np.array([255, 234, 238])


def bleed(im):
    a = np.array(im); clear = a[..., 3] < 128
    at = distance_transform_edt(clear, return_distances=False, return_indices=True)
    a[..., :3] = a[at[0], at[1], :3]
    return Image.fromarray(a)


def flower(r, tone):
    """五瓣小花，四倍大画好再缩小。tone 0 深 1 浅。"""
    k = 4; n = int(r * 2.6 * k); im = Image.new('RGBA', (n, n)); d = ImageDraw.Draw(im)
    base = DEEP + (MID - DEEP) * min(tone * 2, 1) + (PALE - MID) * max(tone * 2 - 1, 0)
    a0 = rng.random() * 6.28; sq = 0.7 + 0.3 * rng.random()
    for i in range(5):
        a = a0 + i * 1.2566
        shade = 0.94 + 0.08 * rng.random()
        c = tuple(int(min(255, v * shade)) for v in base) + (255,)
        cx, cy = n / 2 + np.cos(a) * r * k * 0.55, n / 2 + np.sin(a) * r * k * 0.55 * sq
        w = r * k * 0.46
        edge = tuple(int(v * 0.80) for v in c[:3]) + (255,)   # 花瓣边一道深线，远看才一朵一朵分得开
        d.ellipse([cx - w, cy - w * sq, cx + w, cy + w * sq], fill=c, outline=edge, width=max(2, int(k * r / 14)))
    core = tuple(int(v) for v in base * 0.62 + np.array([214, 96, 128]) * 0.38) + (255,)
    w = r * k * 0.17
    d.ellipse([n / 2 - w, n / 2 - w, n / 2 + w, n / 2 + w], fill=core)
    return im.resize((n // k, n // k), Image.LANCZOS)


def cluster(size, balls, r, per, stem=None):
    """balls: [(x, y, 半径)]，从后往前叠；每团里靠下的花深。"""
    im = Image.new('RGBA', (size, size))
    d = ImageDraw.Draw(im)
    if stem:
        for x, y, _ in balls[::3]:
            d.line([stem, ((stem[0] + x) / 2 + 20, (stem[1] + y) / 2 + 30), (x, y)], fill=(96, 66, 72, 255), width=max(2, size // 200))
    lib = {t: [flower(r * s, t / 7) for s in (0.8, 1.0, 1.2) for _ in range(3)] for t in range(8)}
    for x, y, R in balls:
        lift = 0.55 + 0.45 * (1 - y / size)
        spots = rng.normal(0, 0.5, (per, 2))
        for u, v in sorted(spots.tolist(), key=lambda p: -p[1]):
            tone = np.clip((0.5 - v * 0.55) * lift + 0.12 + rng.normal(0, 0.1), 0, 1)
            f = lib[int(tone * 7.99)][rng.integers(9)]
            px, py = int(x + u * R - f.width / 2), int(y + v * R * 0.85 - f.height / 2)
            if 0 <= px < size - f.width and 0 <= py < size - f.height:
                im.alpha_composite(f, (px, py))
    return im


out = Image.new('RGBA', (2048, 2048))
for t in range(4):
    # 一枝：绒球沿扇形散开，留出缝隙
    balls = []
    for _ in range(4000):
        a = rng.uniform(-1.25, 1.25); q = rng.uniform(0.25, 1.0) ** 0.7
        x, y = 512 + np.sin(a) * q * 430, 960 - np.cos(a * 0.8) * q * 800
        if all((x - p[0]) ** 2 + (y - p[1]) ** 2 > 100 ** 2 for p in balls) and len(balls) < 30:
            balls.append((x, y, rng.uniform(80, 125)))
    balls.sort(key=lambda p: p[1])
    out.paste(cluster(1024, balls, 30, 34, (512, 1010)), ((t % 2) * 1024, t // 2 * 1024))
bleed(out).save(B + 'tex/2048_000.png', compress_level=1)
balls = [(256 + np.cos(a) * q * 150, 256 + np.sin(a) * q * 150, rng.uniform(42, 62)) for a, q in zip(rng.random(20) * 6.28, np.sqrt(rng.random(20)))]
bleed(cluster(512, sorted(balls, key=lambda p: p[1]), 15, 26)).save(B + 'tex/512_%03d.png' % layer, compress_level=1)

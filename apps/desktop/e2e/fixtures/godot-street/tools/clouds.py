"""体积云用的两张三维图：可平铺的噪声（96³ RGBA）和堆出来的积云距离场（192×36×192，单通道）。
算法照搬 three.js 版 light-clouds.js（同一个随机数，云的位置和形状一样）。用法：python3 -I tools/clouds.py，写 assets/clouds.bin。"""
import os
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets', 'clouds.bin')
N = 96
C = np.array([1597334673, 3812015801, 2798796415], 'u4')


def hash3(p, n):
    q = np.mod(p, n).astype('u4') * C
    h = q[..., 0] ^ q[..., 1] ^ q[..., 2]
    return ((h[..., None] * C) / 4294967295.0).astype('f4')


def cells(p, n):
    p = p * n; i = np.floor(p); f = p - i
    d = np.ones(p.shape[:-1], 'f4')
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            for z in (-1, 0, 1):
                o = np.array([x, y, z], 'f4')
                r = o + hash3(i + o + n, n) - f
                d = np.minimum(d, (r * r).sum(-1))
    return 1 - np.sqrt(d)


def gradient(p, n):
    p = p * n; i = np.floor(p); f = p - i
    u = f ** 3 * (f * (f * 6 - 15) + 10)
    c = []
    for k in range(8):
        o = np.array([k & 1, k >> 1 & 1, k >> 2], 'f4')
        c.append(((hash3(i + o + n, n) * 2 - 1) * (f - o)).sum(-1))
    m = lambda a, b, t: a + (b - a) * t
    x = [m(c[2 * k], c[2 * k + 1], u[..., 0]) for k in range(4)]
    return m(m(x[0], x[1], u[..., 1]), m(x[2], x[3], u[..., 1]), u[..., 2])


a = (np.arange(N, dtype='f4') + 0.5) / N
z, y, x = np.meshgrid(a, a, a, indexing='ij')
p = np.stack([x, y, z], -1)
soft = np.clip(sum(0.5 ** k * gradient(p, 4 * 2 ** k) for k in range(4)) * 0.75 + 0.5, 0, 1)
c12 = cells(p, 12)
big = cells(p, 4) * 0.625 + cells(p, 8) * 0.25 + cells(p, 16) * 0.125
mid = cells(p, 6) * 0.6 + c12 * 0.4
fine = c12 * 0.6 + cells(p, 24) * 0.4
billow = np.clip((soft - (1 - big)) / np.maximum(big, 1e-3) * 0.5 + big * 0.5, 0, 1)
noise = (np.clip(np.stack([billow, mid, fine, soft], -1), 0, 1) * 255 + 0.5).astype('u1')

SPAN, TALL, CELL, REACH = 48, 9, 0.25, 1
HEAPS = [
    [-104, 11.5, 3.5, 7.6], [-69, 13, 3.4, 6.2], [-128, 18, 2.6, 4.2], [-40, 17, 2.4, 4.4], [-10, 13.5, 3.0, 5.4], [22, 18.5, 3.4, 6.2],
    [50, 14, 2.0, 3.0], [78, 17.5, 3.4, 5.8], [108, 13.5, 2.2, 3.4], [135, 18, 3.2, 6.0], [163, 14, 2.6, 4.6], [-162, 18.5, 3.0, 4.8],
    [-88, 21, 2.0, 2.6], [-55, 22, 2.2, 2.8], [5, 22, 2.0, 2.4], [92, 22, 2.2, 2.8], [178, 9, 1.2, 1.4], [35, 8.5, 1.1, 1.3], [-60, 9.5, 0.9, 1.0]]
n, m = int(SPAN / CELL), int(TALL / CELL)
field = np.full((n, m, n), 1e3, 'f4')     # z, y, x
seed = 7


def between(lo, hi):
    global seed
    seed = seed * 16807 % 2147483647
    return lo + (hi - lo) * seed / 2147483647


def ball(x, y, z, r):
    reach = r + REACH + 0.3
    lo = lambda v: int(np.floor((v - reach) / CELL)); hi = lambda v: int(np.ceil((v + reach) / CELL))
    i, j, k = np.arange(lo(x), hi(x)), np.arange(max(0, lo(y)), min(m, hi(y))), np.arange(lo(z), hi(z))
    if not len(j):
        return
    d = np.sqrt((((k + 0.5) * CELL - z) ** 2)[:, None, None] + (((j + 0.5) * CELL - y) ** 2)[None, :, None] + (((i + 0.5) * CELL - x) ** 2)[None, None, :]) - r
    at = np.ix_(k % n, j, i % n)
    was = field[at]
    h = np.maximum(0.12 - np.abs(was - d), 0) / 0.12
    field[at] = np.minimum(was, d) - h * h * 0.03


def puffs(x, y, z, r, count):
    for _ in range(count):
        up = between(-0.15, 1); a = between(0, 2 * np.pi); side = np.sqrt(1 - up * up); s = r * between(0.36, 0.62)
        ball(x + side * np.cos(a) * r * 0.86, max(y + up * r * 0.86, s * 0.6), z + side * np.sin(a) * r * 0.86, s)


for azimuth, distance, wide, tall in HEAPS:
    a = np.radians(azimuth); cx, cz = distance * np.cos(a), distance * np.sin(a)
    turrets = max(2, int(wide * 1.7 + 0.5))
    for t in range(turrets):
        u = t / (turrets - 1) * 2 - 1; lean = u - 0.25
        top = tall * max(0.3, 1 - 0.62 * abs(lean) ** 1.5) * between(0.8, 1.05); off = u * wide * 0.85; deep = between(-0.45, 0.45) * wide
        x = cx - np.sin(a) * off + np.cos(a) * deep; z = cz + np.cos(a) * off + np.sin(a) * deep
        r = min(wide * 0.5, top * 0.42); y = r * 0.55
        while y + r * 0.6 < top:
            ball(x, y, z, r); puffs(x, y, z, r, 11)
            y += r * between(0.6, 0.85); r *= between(0.86, 0.99)
            x += between(-0.25, 0.25) * r; z += between(-0.25, 0.25) * r
        ball(x, top - r * 0.75, z, r * 0.8); puffs(x, top - r * 0.75, z, r * 0.8, 9)
heap = (np.clip(field / REACH * 0.5 + 0.5, 0, 1) * 255 + 0.5).astype('u1')
with open(OUT, 'wb') as f:
    f.write(noise.tobytes()); f.write(heap.tobytes())
print(OUT, noise.shape, heap.shape, 'inside', (field < 0).mean())

"""烘一张整条街的夜灯体积图：RGB 是附近灯具照过来的光（按墙遮挡），A 是能看见多少天空。
同时把灯具聚成一份可以放真灯的清单。用法: python3 -I tools/bake_light.py <out-street 目录>"""
import json, os, sys
import numpy as np
SRC = sys.argv[1].rstrip('/') + '/'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build') + '/'
LO, HI, V, O = np.array([-68., -1.5, -78.]), np.array([57., 10.5, 113.]), 0.5, 0.25
rng = np.random.default_rng(7)

# 遮挡体素
tri = np.load(OUT + 'light_tris.npy').astype('f4')
tri = tri[(tri.max(1) > LO).all(1) & (tri.min(1) < HI).all(1)]
size = np.ceil((HI - LO) / O).astype(int)
solid = np.zeros(size + 2, bool)
a, b, c = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
area = np.linalg.norm(np.cross(b, c), axis=1) / 2
n = np.clip(np.ceil(area / 0.012) + 3, 3, 60000).astype(int)
for s in np.array_split(np.arange(len(tri)), 40):
    i = np.repeat(s, n[s]); u, v = rng.random((2, len(i)), 'f4'); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]
    p = a[i] + b[i] * u[:, None] + c[i] * v[:, None]
    k = np.floor((p - LO) / O).astype(int); k = k[(k >= 0).all(1) & (k < size).all(1)]
    solid[k[:, 0], k[:, 1], k[:, 2]] = True
print('solid voxels', solid.mean())


def blocked(p, q, skip0, skip1, steps):
    """p->q 之间有没有实心体素，两头各让开一段。"""
    d = q - p; L = np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-4); d /= L
    hit = np.zeros(len(p), bool)
    for i in range(steps):
        t = skip0 + (L - skip0 - skip1) * ((i + 0.5) / steps)
        k = np.floor((p + d * t - LO) / O).astype(int)
        ok = ((k >= 0) & (k < size)).all(1) & (t[:, 0] > skip0)
        k = np.clip(k, 0, size)
        hit |= ok & solid[k[:, 0], k[:, 1], k[:, 2]]
    return hit


# 灯具：同类 1.2 米内并成一盏；货架上自发光的商品不算
S = json.load(open(SRC + 'scene.json'))
kit = OUT + 'kit-lamps.json'   # 新模型带来的灯，pack.py 写的
cells = {}
for e in S['emissiveLamps'] + (json.load(open(kit)) if os.path.exists(kit) else []):
    if 'goods' in e['material'] or 'massing' in e['material'] or 'poster' in e['material']:
        continue
    p, col = np.array(e['position']), np.array(e['color']) * e['intensity']
    if not ((p > LO) & (p < HI)).all():
        continue
    w = e['area'] ** 0.6 * col.max() * (3.0 if e['material'].startswith('lamp_') else 1.0)
    k = tuple(np.floor(p / 1.2).astype(int))
    c0 = cells.setdefault(k, [0, np.zeros(3), np.zeros(3), np.zeros(3), False])
    c0[4] |= 'street-props-lamp' in e['material']      # 住宅街的高杆路灯
    c0[0] += w; c0[1] += p * w; c0[2] += col / max(col.max(), 1e-6) * w
    c0[3] += np.array(e['facing'] or [0, 0, 0]) * w
L = [(w, p / w, c / w, f / w, s) for w, p, c, f, s in cells.values() if w > 0.01]
L.sort(key=lambda x: -x[0])
L = L[:700]
print('lamps', len(cells), 'kept', len(L), 'power', L[0][0], L[len(L) // 2][0], L[-1][0])

dims = np.ceil((HI - LO) / V).astype(int)
g = np.stack(np.meshgrid(*[np.arange(d) for d in dims], indexing='ij'), -1).astype('f4')
ctr = (LO + (g + 0.5) * V).astype('f4')
rgb = np.zeros((*dims, 3), 'f4')
out = []
for w, p, c, f, street in L:
    power = min(w, 0.5) ** 0.7
    R = 12.0 if street else 7.0
    lo = np.clip(np.floor((p - R - LO) / V).astype(int), 0, dims); hi = np.clip(np.ceil((p + R - LO) / V).astype(int), 0, dims)
    sl = tuple(slice(x, y) for x, y in zip(lo, hi))
    q = ctr[sl].reshape(-1, 3); d = np.linalg.norm(q - p, axis=1)
    m = d < R
    if not m.any():
        continue
    vis = ~blocked(np.repeat(p[None].astype('f4'), m.sum(), 0), q[m], 0.45, 0.4, 16)
    fall = np.clip(1 - (d[m] / R) ** 2, 0, 1) ** 2 / (0.6 + d[m] ** 2)
    if street:   # 灯罩只往下照：脚下一大圈亮的，往外慢慢暗掉；灯头以上没有光
        down = (p[1] - q[m][:, 1]) / np.maximum(d[m], 0.1)
        fall = 2.8 * np.clip(1 - (d[m] / R) ** 2, 0, 1) * np.clip((down - 0.38) / 0.5, 0, 1) ** 1.5 * (5.5 / np.maximum(d[m], 2.5)) ** 1.2
    e = np.zeros(len(q), 'f4'); e[m] = vis * fall * power
    warm = c * np.array([1.0, 0.92, 0.8])
    rgb[sl] += (e[:, None] * warm).reshape(*[y - x for x, y in zip(lo, hi)], 3)
    out.append({'p': [round(float(x), 3) for x in p + f * 0.15], 'c': [round(float(x), 3) for x in c], 'w': round(float(power), 4), **({'street': 1} if street else {})})

# 天空可见度：上半球 20 条射线，最远 14 米
dirs = []
for i in range(20):
    y = 0.12 + 0.88 * (i + 0.5) / 20; r = np.sqrt(1 - y * y); t = i * 2.39996
    dirs.append((r * np.cos(t), y, r * np.sin(t)))
sky = np.zeros(ctr.reshape(-1, 3).shape[0], 'f4'); q = ctr.reshape(-1, 3)
for d in dirs:
    d = np.array(d, 'f4'); hit = np.zeros(len(q), bool)
    for s in np.arange(0.45, 14, 0.35):
        k = np.floor((q + d * s - LO) / O).astype(int); ok = ((k >= 0) & (k < size)).all(1); k = np.clip(k, 0, size)
        hit |= ok & solid[k[:, 0], k[:, 1], k[:, 2]]
    sky += ~hit
sky = (sky / len(dirs)).reshape(dims)

# 墙里的格子拿外面的平均值补上，免得贴墙处发黑
inner = solid[:size[0], :size[1], :size[2]].reshape(dims[0], 2, dims[1], 2, dims[2], 2).sum((1, 3, 5)) >= 4
vol = np.concatenate([rgb, sky[..., None]], -1)
w = (~inner).astype('f4')[..., None]; num = vol * w * 1.0; den = w.copy()
for ax in range(3):
    num = num + np.roll(num, 1, ax) + np.roll(num, -1, ax); den = den + np.roll(den, 1, ax) + np.roll(den, -1, ax)
vol = np.where(inner[..., None] & (den > 0), num / np.maximum(den, 1e-6), vol)
peak = 1.5
v8 = np.clip(np.concatenate([np.sqrt(np.clip(vol[..., :3] / peak, 0, 1)), vol[..., 3:]], -1) * 255 + 0.5, 0, 255).astype('u1')
v8.transpose(2, 1, 0, 3).tofile(OUT + 'glow.bin')     # z 层、y 行、x 列
json.dump({'lo': LO.tolist(), 'dims': dims.tolist(), 'voxel': V, 'peak': peak, 'lamps': out}, open(OUT + 'glow.json', 'w'))
print('dims', dims, 'rgb max', rgb.max(), 'mean lit', (rgb.max(-1) > 0.05).mean(), 'sky mean', sky.mean())
from PIL import Image
y = int((1.6 - LO[1]) / V)
Image.fromarray(np.concatenate([v8[:, y, :, :3], np.repeat(v8[:, y, :, 3:], 3, -1)], 0).transpose(1, 0, 2)).save('/tmp/w/glow.png')

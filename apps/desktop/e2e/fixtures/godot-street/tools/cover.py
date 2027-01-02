"""从上往下看的遮挡图：每 12.5 厘米一格，记下最高的实物有多高。雨、雪、花瓣、积雪和湿地面都靠它判断头顶有没有东西。
顺便算出屋檐滴水点和积雪的雪面。先跑 pack.py，再跑本脚本：python3 -I tools/cover.py ../out-street
输出 build/cover.bin（两通道半精度：高度、离边多远）、build/eaves.bin、build/snow.bin 和 build/weather.json。"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

B = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build') + '/'
CELL = 0.125
X0, Z0, W, D = -72.0, -80.0, 1024, 1536
FLOOR = -9.0
man = json.load(open(B + 'manifest.json'))
blob = open(B + 'geometry.bin', 'rb')
SOLID = {'solid', 'double', 'cut', 'glass', 'ground', 'road'}


def read(span, t, n):
    blob.seek(span[0])
    return np.frombuffer(blob.read(span[1]), t).reshape(-1, n)


height = np.full(W * D, FLOOR, 'f4')
CACHE = B + 'cover_raw.npy'      # 加 --reuse 就不重新撒点


def splat(tri):
    """三角形内部按半格撒点，留最高的。"""
    lo, hi = tri.min(1), tri.max(1)
    tri = tri[(hi[:, 0] > X0) & (lo[:, 0] < X0 + W * CELL) & (hi[:, 2] > Z0) & (lo[:, 2] < Z0 + D * CELL)]
    a, ab, ac = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    flat = lambda v: np.hypot(v[:, 0], v[:, 2])
    longest = np.maximum(np.maximum(flat(ab), flat(ac)), flat(ac - ab))
    step = np.clip(np.ceil(longest / (CELL * 0.45)), 1, 4000).astype(int)
    step = 2 ** np.ceil(np.log2(step)).astype(int)
    for n in np.unique(step):
        pick = np.nonzero(step == n)[0]
        u, v = np.meshgrid(np.arange(n + 1) / n, np.arange(n + 1) / n)
        ok = u + v <= 1.0001
        u, v = u[ok], v[ok]
        batch = max(1, 4_000_000 // len(u))
        for s in range(0, len(pick), batch):
            k = pick[s:s + batch]
            p = a[k, None] + ab[k, None] * u[None, :, None] + ac[k, None] * v[None, :, None]
            c = np.floor((p[..., 0] - X0) / CELL).astype(int).ravel()
            r = np.floor((p[..., 2] - Z0) / CELL).astype(int).ravel()
            good = (c >= 0) & (c < W) & (r >= 0) & (r < D)
            np.maximum.at(height, r[good] * W + c[good], p[..., 1].ravel()[good])


def add(surface, M=None):
    pos = read(surface['pos'], 'f4', 3)
    idx = read(surface['idx'], 'i4', 3)
    if surface.get('uv2'):
        kind = read(surface['uv2'], 'f4', 2)[:, 0]
        thin = ((kind >= 2) & (kind < 3)) | ((kind >= 7) & (kind < 8))   # 电线和细树枝挡不住雪
        if M is None:
            idx = idx[~thin[idx[:, 0]]]
    if M is not None:
        M = np.array(M).reshape(4, 3)
        pos = pos @ M[:3] + M[3]
    splat(pos[idx])


reuse = '--reuse' in sys.argv
if reuse:
    height = np.load(CACHE).ravel()
for e in [] if reuse else man['static']:
    if e['cls'] in SOLID:
        add(e['surface'])
for e in [] if reuse else man['props']:
    if 'bicycle' in e['name']:       # 车架太细，铺出来的雪是一团棉花；车座的雪交给材质
        continue
    for cls, s in e['surfaces'].items():
        if cls in SOLID:
            add(s, e['matrix'])
h = height.reshape(D, W)
np.save(CACHE, h)
# 没有屋顶的店铺：四周是高墙、中间漏下去的小洞补上
high = h > nd.minimum_filter(h, 41) + 2.0
closed = nd.binary_fill_holes(high)
lab, n = nd.label(closed & ~high)
size = nd.sum_labels(np.ones_like(lab), lab, np.arange(n + 1))
hole = closed & ~high & (size[lab] < 9000) & (size[lab] > 0)
roof = nd.grey_closing(h, size=(9, 9))
blocked = np.zeros_like(high)
filled = h.copy()
if hole.any():
    near = nd.distance_transform_edt(~high, return_distances=False, return_indices=True)
    up = h[near[0], near[1]]
    hole &= up > h + 1.5       # 大屋顶的中间不是洞
    filled[hole] = up[hole]
    blocked = hole
print('holes', int(hole.sum()))
h = filled
Image.fromarray(np.clip((h + 1) * 18, 0, 255).astype('u1')).save(B + 'cover.png')

# ---- 积雪：细杆电线让雪落下去，离边 0.42 米之内慢慢变薄 ----
STEP, ROUND = 0.2, 0.42
def field(h, cell, area, blocked, pond):
    thin = 3 if cell < 0.2 else 1
    under = nd.maximum_filter(nd.minimum_filter(h, 2 * thin + 1), 2 * thin + 1)
    h = np.where(h - under > 1.1, under, h)
    open_ = ~blocked & (h > -8) & ~pond & area
    edge = ~open_
    for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
        o = np.roll(h, s, ax); oo = np.roll(open_, s, ax)
        edge |= ~oo | (np.abs(o - h) >= STEP * (cell / 0.125) ** 0.5)
    reach = nd.distance_transform_edt(~edge) + 0.5
    reach[~open_] = 0
    core = reach >= 1.4
    bulk = np.zeros_like(core)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            bulk |= np.roll(core, (dy, dx), (0, 1)) & (np.abs(np.roll(h, (dy, dx), (0, 1)) - h) < STEP * 1.5)
    return h, reach, bulk & open_


def snow_mesh(h, reach, cells, cell, x0, z0):
    H, Wd = h.shape
    rnd = lambda k: np.sqrt(np.clip(k / (ROUND / cell), 0, 1) * (2 - np.clip(k / (ROUND / cell), 0, 1)))
    r, c = np.nonzero(cells)
    ok = (r > 0) & (c > 0) & (r < H - 1) & (c < Wd - 1)
    r, c = r[ok], c[ok]
    level = h[r, c]
    vs = []
    for dy, dx in ((0, 0), (0, 1), (1, 0), (1, 1)):
        R, C = r + dy, c + dx
        four = [(R - 1, C - 1), (R - 1, C), (R, C - 1), (R, C)]
        hh = np.stack([h[y, x] for y, x in four]); rr = np.stack([reach[y, x] for y, x in four])
        good = np.stack([cells[y, x] for y, x in four]) & (np.abs(hh - level) < STEP * 1.6)
        cnt = good.sum(0)
        mean = (hh * good).sum(0) / np.maximum(cnt, 1)
        H4 = np.where(good, hh, mean); D4 = np.where(good, rnd(rr), 0)
        slope = np.stack([(H4[1] + H4[3] - H4[0] - H4[2]) / 2 / cell, (H4[2] + H4[3] - H4[0] - H4[1]) / 2 / cell,
                          (D4[1] + D4[3] - D4[0] - D4[2]) / 2 / cell, (D4[2] + D4[3] - D4[0] - D4[1]) / 2 / cell], 1)
        depth = np.where(cnt < 4, -0.12, D4.mean(0))
        vs.append(np.concatenate([np.stack([x0 + C * cell, mean, z0 + R * cell], 1), slope, depth[:, None], np.stack([R, C, np.round(mean * 12)], 1)], 1))
    v = np.concatenate(vs)
    _, first, inv = np.unique(v[:, 8:], axis=0, return_index=True, return_inverse=True)
    inv = inv.reshape(4, -1)
    a, b, e, f = inv
    flip = ((r + c) % 2 == 1)[:, None]
    # Godot 顺时针为正面
    t = np.where(flip, np.stack([a, b, e, b, f, e], 1), np.stack([a, f, e, a, b, f], 1))
    return v[first][:, :8].astype('f4'), t.reshape(-1, 3).astype('i4')


zz, xx = np.mgrid[0:D, 0:W]
x, z = X0 + (xx + 0.5) * CELL, Z0 + (zz + 0.5) * CELL
scene = json.load(open(os.path.dirname(B[:-1]) + '/assets/scene.json'))
pond_line = np.array(scene['water']['garden_pond']['outlineXZ'])
pic = Image.new('L', (W, D))
ImageDraw.Draw(pic).polygon([((a - X0) / CELL, (b - Z0) / CELL) for a, b in pond_line], fill=1)
pond = (np.array(pic) > 0) & (h < 1.0)
fine = (x > -15) & (x < 13) & (z > -36) & (z < 52)
walk = (x > -68) & (x < 54) & (z > -76) & (z < 111)
out = open(B + 'snow.bin', 'wb')
chunks = []
def emit(v, t, tag):
    mid = v[t].mean(1)
    key = np.floor(mid[:, [0, 2]] / 24).astype(int)
    for k in np.unique(key, axis=0):
        tt = t[(key == k).all(1)]
        u, inv = np.unique(tt, return_inverse=True)
        e = {'name': f'{tag}_{k[0]}_{k[1]}', 'v': [out.tell(), len(u)]}
        out.write(v[u].astype('f4').tobytes())
        e['i'] = [out.tell(), len(tt) * 3]
        out.write(inv.reshape(-1).astype('i4').tobytes())
        chunks.append(e)
hh, reach, cells = field(h, CELL, walk, blocked, pond)
v, t = snow_mesh(hh, reach, cells & fine, CELL, X0, Z0)
emit(v, t, 'near'); near_tris = len(t)
half = lambda a: a.reshape(D // 2, 2, W // 2, 2)
h2 = half(h).max((1, 3)); f2 = half(fine).any((1, 3))
hh2, reach2, cells2 = field(h2, CELL * 2, half(walk).all((1, 3)), half(blocked).any((1, 3)), half(pond).any((1, 3)))
v, t = snow_mesh(hh2, reach2, cells2 & ~f2, CELL * 2, X0, Z0)
emit(v, t, 'far')
print('snow tris near', near_tris, 'far', len(t), 'chunks', len(chunks))

# ---- 屋檐滴水点 ----
eaves = []
for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
    at = lambda k: np.roll(h, (-dz * k, -dx * k), (0, 1))
    ground = at(2)
    ok = (h > 2) & (h < 9) & (h - ground > 1.4) & (h - at(1) > 1) & (np.abs(at(-2) - h) < 0.35) & (np.abs(at(-4) - h) < 0.6) & (at(-4) > h - 0.02) & walk
    ok &= ((zz if dx else xx) % 3) == 0
    r, c = np.nonzero(ok)
    eaves.append(np.stack([X0 + (c + 0.5 + dx * 0.55) * CELL, h[r, c] - 0.06, Z0 + (r + 0.5 + dz * 0.55) * CELL, ground[r, c]], 1))
eaves = np.concatenate(eaves).astype('f4')
eaves.tofile(B + 'eaves.bin')
print('eaves', len(eaves))
np.stack([h, np.minimum(reach * CELL, 1.0)], -1).astype('f2').tofile(B + 'cover.bin')

# ---- 阵风图：两通道，可无缝平铺 ----
rng = np.random.default_rng(7)
def tile(n, size):
    g = rng.random((n, n)); p = np.arange(size) / size * n
    i = np.floor(p).astype(int); f = p - i; f = f * f * (3 - 2 * f); j = (i + 1) % n
    row = lambda k: g[k][:, i] * (1 - f) + g[k][:, j] * f
    return row(i) * (1 - f)[:, None] + row(j) * f[:, None]
gust = np.stack([tile(16, 128), tile(32, 128)], -1)
(gust * 255).astype('u1').tofile(B + 'gust.bin')
json.dump({'cover': {'x0': X0, 'z0': Z0, 'cell': CELL, 'w': W, 'd': D}, 'snow': chunks, 'eaves': len(eaves)}, open(B + 'weather.json', 'w'))

"""把 Blender 新模型装进 pack.py 的结果：切掉旧件、把新件并进同一格的网格（不多占绘制）、成批的做 MultiMesh。
用法: python3 -I tools/dress.py   （在 pack.py、blossom.py 之后，bake_light.py、cover.py、build.sh 之前；可以重复跑）
摆放分两处：原来就有的东西照 tools/site.json（three.js 版搭房子时记下的每一次摆放），新设计的写在 tools/places.py。
第一次跑会把 pack 的结果存进 build/base/，以后每次从那里重来；重跑过 pack.py 就删掉 build/base/。"""
import collections, json, math, os, re, shutil, struct, sys
import numpy as np
from PIL import Image
import io
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
B = os.path.dirname(os.path.dirname(HERE)) + '/build/'
MODELS = HERE + '../../kit/assets/model-kit-2026-12-30/'
SHIFT = np.array([5.6, 0, 17.4])
CELL, CELL_SMALL = 24.0, 12.0
sys.path.insert(0, HERE)
import places  # noqa: E402

# ---- 底子 ----
if not os.path.exists(B + 'base/manifest.json'):
    os.makedirs(B + 'base', exist_ok=True)
    for f in ('manifest.json', 'params.bin', 'light_tris.npy'):
        shutil.copy(B + f, B + 'base/' + f)
    open(B + 'base/size', 'w').write(str(os.path.getsize(B + 'geometry.bin')))
man = json.load(open(B + 'base/manifest.json'))
blob = open(B + 'geometry.bin', 'r+b')
blob.truncate(int(open(B + 'base/size').read()))
blob.seek(0, 2)
names = man['params']['names']
classes = man['params']['classes']
table = [r for r in np.fromfile(B + 'base/params.bin', 'f4').reshape(6, -1, 4).transpose(1, 0, 2).reshape(-1, 24)]
FIELDS = (('pos', 'f4', 3), ('nrm', 'f4', 3), ('col', 'f4', 4), ('uv', 'f4', 2), ('uv2', 'f4', 2), ('mat', 'f4', 1), ('idx', 'i4', 3))


def read(s):
    o = {}
    for k, t, n in FIELDS:
        blob.seek(s[k][0]); o[k] = np.frombuffer(blob.read(s[k][1]), t).reshape(-1, n).copy()
    o['mat'] = o['mat'][:, 0]
    return o


def write(d):
    blob.seek(0, 2)
    e = {'verts': len(d['pos']), 'tris': len(d['idx']), 'fine': bool(np.abs(d['uv']).max(initial=0) > 6)}
    for k, t, _ in FIELDS:
        b = np.ascontiguousarray(d[k], t).tobytes()
        e[k] = [blob.tell(), len(b)]; blob.write(b)
    return e


def take(d, tri):
    u, inv = np.unique(d['idx'][tri], return_inverse=True)
    return {**{k: v[u] for k, v in d.items() if k != 'idx'}, 'idx': inv.reshape(-1, 3).astype('i4')}


def join(ds):
    off, idx = 0, []
    for d in ds:
        idx.append(d['idx'] + off); off += len(d['pos'])
    return {**{k: np.concatenate([d[k] for d in ds]) for k, _, _ in FIELDS if k != 'idx'}, 'idx': np.concatenate(idx).astype('i4')}


def parts_of(d, step=500):
    _, w = np.unique(np.round(d['pos'] * step).astype('i8'), axis=0, return_inverse=True)
    w = w.reshape(-1); t = w[d['idx']]; n = int(w.max()) + 1
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])
    return connected_components(coo_matrix((np.ones(len(e), 'i1'), (e[:, 0], e[:, 1])), (n, n)), False)[1][w]


def srgb(c):
    return np.clip(c, 0, None) ** (1 / 2.2)


def hexa(c):
    return np.array([int(c[i:i + 2], 16) for i in (1, 3, 5)], 'f4') / 255


def param(name, cls, rough=0.74, metal=0.0, emit=(0, 0, 0), lamp=0, color=(1, 1, 1, 1), cutoff=0.5, mottle=0.0):
    """和 pack.py 里 material() 的一行同样的排法。"""
    row = [*color, *emit, -1, -1, -1, 0, lamp, rough, metal, cutoff, 0, 0, 0, 0, 1, 0, mottle, 0, 1]
    key = (name, cls)
    if key not in param.ids:
        param.ids[key] = len(table); table.append(np.array(row, 'f4')); names.append('kit2-' + name); classes.append(cls)
    return param.ids[key]


param.ids = {}

# ---- 矩阵 ----


def T(x, y, z, ry=0.0, s=1.0):
    M = np.eye(4); c, n = math.cos(ry), math.sin(ry)
    M[:3, :3] = np.array([[c, 0, n], [0, 1, 0], [-n, 0, c]]) * np.broadcast_to(np.asarray(s, 'f8'), 3)
    M[:3, 3] = [x, y, z]
    return M


def RX(a):
    M = np.eye(4); M[1:3, 1:3] = [[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]; return M


def RZ(a):
    M = np.eye(4); M[:2, :2] = [[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]]; return M


def station(row):
    """site.json 里的矩阵（车站坐标）-> 街角原点。"""
    M = np.array(row['m'], 'f8').reshape(4, 4).T; M[:3, 3] -= SHIFT
    return M


def at_station(x, y, z, ry=0.0, s=1.0):
    return T(x - SHIFT[0], y, z - SHIFT[2], ry, s)


def move(d, M, tint=None):
    p = (d['pos'] @ M[:3, :3].T + M[:3, 3]).astype('f4')
    n = d['nrm'] @ np.linalg.inv(M[:3, :3]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    o = {**d, 'pos': p, 'nrm': n.astype('f4')}
    if np.linalg.det(M[:3, :3]) < 0:
        o['idx'] = d['idx'][:, ::-1].copy()
    if tint is not None:
        c = d['col'].copy(); c[:, :3] = np.clip(c[:, :3] * tint, 0, 1); o['col'] = c.astype('f4')
    return o


# ---- 模型 ----
# 这批模型的图集只是 8×8 格平色：颜色直接写进顶点色，不占贴图层。
LOOK = {  # 材质名 -> (分类, 参数)
    'enamel': ('solid', dict(rough=0.34)), 'car-glass': ('glass', dict(rough=0.08, color=(1, 1, 1, 0.33))), 'lamp-head': ('solid', dict(rough=0.25)), 'lamp-tail': ('solid', dict(rough=0.3)),
    'plaza-glass': ('glass', dict(rough=0.08, color=(1, 1, 1, 0.22))), 'lamp-paper': ('solid', dict(rough=0.7, emit=(0.95, 0.82, 0.62), lamp=4)),
    'window-glass': ('solid', dict(rough=0.12)), 'clear-hood': ('glass', dict(rough=0.1, color=(1, 1, 1, 0.3))),
    'petals-foliage': ('plant2', dict(rough=0.9)), 'petal-leaf': ('plant2', dict(rough=0.9)), 'leaf-crown': ('plant2', dict(rough=0.9)), 'leaf-blade': ('plant2', dict(rough=0.9)),
    'stalk': ('plant2', dict(rough=0.9)), 'cloth': ('double', dict(rough=0.95)), 'bark': ('solid', dict(rough=0.95)), 'trunk': ('solid', dict(rough=0.95)), 'canopy': ('solid', dict(rough=0.95)),
    'interior': ('solid', dict(rough=0.6)), 'display-glass': ('glassin', dict(rough=0.08, color=(1, 1, 1, 0.16))), 'lamp-shop': ('solid', dict(rough=0.6, emit=(1.0, 0.92, 0.80), lamp=3)),
    'roof-ceramic': ('solid', dict(rough=0.6)),
}
CT = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], 'f8').reshape(4, 4).T
    x, y, z, w = n.get('rotation', [0, 0, 0, 1]); M = np.eye(4)
    M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0])
    return M


def level_normals(d, crease=40):
    """大面说了算的法线：车身长板才不会起波浪（three.js 版 lab-fixtures.js 的 levelNormals）。"""
    tri = d['pos'][d['idx']]; n = -np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); area = np.linalg.norm(n, axis=1); unit = n / np.maximum(area, 1e-12)[:, None]
    _, w = np.unique(np.round(tri.reshape(-1, 3) * 2000).astype('i8'), axis=0, return_inverse=True); w = w.reshape(-1)
    face = np.repeat(np.arange(len(tri)), 3); order = np.argsort(w, kind='stable'); start = np.concatenate([[0], np.nonzero(np.diff(w[order]))[0] + 1, [len(w)]])
    out = np.zeros((len(w), 3)); lim = math.cos(math.radians(crease))
    for a, b in zip(start[:-1], start[1:]):
        c = order[a:b]; f = face[c]; U = unit[f]
        out[c] = ((U @ U.T > lim) * (area[f] ** 2)[None, :]) @ U
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-20)
    flat = {k: v[d['idx'].reshape(-1)] for k, v in d.items() if k != 'idx'}; flat['nrm'] = out.astype('f4')
    # 一样的角并回去
    key = np.round(np.concatenate([flat['pos'] * 5000, flat['nrm'] * 200, flat['col'] * 255, flat['mat'][:, None]], 1)).astype('i8')
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return {**{k: v[first] for k, v in flat.items()}, 'idx': inv.reshape(-1, 3).astype('i4')}


class Kit:
    """一个 glb；parts(节点) 给 [(分类, 网格)]，节点的变换已经算进去、以节点自己的原点为零。"""
    def __init__(self, folder, file=None, level=False):
        b = open(f'{MODELS}{folder}/{file or folder}.glb', 'rb').read(); n = struct.unpack('<I', b[12:16])[0]
        self.j, self.b, self.o, self.level, self.cache, self.folder = json.loads(b[20:20 + n]), b, 28 + n, level, {}, folder
        src = self.j['images'][0]; v = self.j['bufferViews'][src['bufferView']]; s = self.o + v.get('byteOffset', 0)
        self.map = np.array(Image.open(io.BytesIO(b[s:s + v['byteLength']])).convert('RGB'))

    def acc(self, i):
        a = self.j['accessors'][i]; v = self.j['bufferViews'][a['bufferView']]; n, t = NC[a['type']], np.dtype(CT[a['componentType']])
        s = self.o + v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride') or n * t.itemsize
        r = np.frombuffer(self.b, 'u1')[s + np.arange(a['count'])[:, None] * st + np.arange(n * t.itemsize)]
        r = np.frombuffer(r.tobytes(), t).reshape(-1, n)
        return r.astype('f4') / np.iinfo(t).max if a.get('normalized') else r

    def parts(self, name, skip=None, recolor=None):
        """skip(子节点名, 格子行, 格子列) 为真的三角形不要；recolor {(行, 列): '#颜色'} 换掉图集里的一格。"""
        key = (name, str(recolor), skip is not None)
        if key in self.cache:
            return self.cache[key]
        out = collections.defaultdict(list)

        def walk(i, M):
            n = self.j['nodes'][i]
            for p in self.j['meshes'][n['mesh']]['primitives'] if 'mesh' in n else []:
                a = p['attributes']; m = self.j['materials'][p['material']]['name']; cls, look = LOOK.get(m, ('solid', {}))
                pos = self.acc(a['POSITION']).astype('f4'); k = len(pos); uv = self.acc(a['TEXCOORD_0'])
                h, w = self.map.shape[:2]; rc = np.clip((uv[:, ::-1] * 8).astype(int), 0, 7)
                col = np.ones((k, 4), 'f4')
                col[:, :3] = self.map[np.clip((uv[:, 1] * h).astype(int), 0, h - 1), np.clip((uv[:, 0] * w).astype(int), 0, w - 1)] / 255
                for (r, c), to in (recolor or {}).items():
                    col[(rc == [r, c]).all(1), :3] = hexa(to)
                if 'COLOR_0' in a:
                    col[:, :3] *= srgb(self.acc(a['COLOR_0'])[:, :3].astype('f4'))
                uv2 = np.zeros((k, 2), 'f4')
                if 'TEXCOORD_1' in a and cls.startswith('plant'):
                    uv2[:, 1] = self.acc(a['TEXCOORD_1'])[:, 0] * 0.05; uv2[:, 0] = pos[:, 1]
                idx = self.acc(p['indices']).astype('i4').reshape(-1, 3)[:, ::-1].copy()
                tex = np.zeros((k, 2), 'f4')
                if cls in ('glass', 'glassin'):
                    col[:, 3] = 1
                if m == 'interior':     # 商品包装有图案，这一种用贴图
                    col[:, :3] = srgb(self.acc(a['COLOR_0'])[:, :3].astype('f4')); tex = uv.astype('f4')
                d = dict(pos=pos, nrm=self.acc(a['NORMAL']).astype('f4'), col=col, uv=tex, uv2=uv2, mat=np.full(k, param(m, cls, **look), 'f4'), idx=idx)
                if skip:
                    c = np.clip((uv[d['idx']].mean(1)[:, ::-1] * 8).astype(int), 0, 7)
                    d = take(d, np.nonzero([not skip(n.get('name', ''), *q) for q in c])[0])
                if len(d['idx']):
                    out[cls].append(move(d, M))
            for c in n.get('children', []):
                walk(c, M @ node_matrix(self.j['nodes'][c]))
        walk(next(i for i, n in enumerate(self.j['nodes']) if n.get('name') == name), np.eye(4))
        r = [(c, level_normals(join(v)) if self.level and c == 'solid' else join(v)) for c, v in out.items()]
        self.cache[key] = r
        return r


# ---- 放进去 ----
fresh = collections.defaultdict(list)     # (分类, 远近档, 格 x, 格 z) -> 网格
covered = []                              # 立着的新东西：给烘光照用的三角形
report = collections.Counter()


def put(parts, M, band=None, tint=None, shade=False):
    """并进静态网格。band：0 一直画，1 近 100 米，2 近 50 米，3 近处的草叶。"""
    for cls, d in parts:
        q = move(d, M, tint); report[places.where] += len(d['idx'])
        b = band
        if b is None:
            size = np.linalg.norm(np.ptp(q['pos'], 0)); b = 3 if cls.startswith('plant') else 2 if size < 0.75 else 1
        if cls == 'glass':
            b = 0
        if cls == 'glassin':
            b = 2
        step = CELL_SMALL if b == 2 and cls == 'solid' else CELL
        c = q['pos'].mean(0); fresh[(cls, b, int(c[0] // step), int(c[2] // step))].append(q)
        report['tris'] += len(q['idx'])
        if shade and cls == 'solid':
            covered.append(q['pos'][q['idx']])


def box(M, w, h, dp, x, y0, z, color, name='plain', rough=0.8):
    """一个小方盒，底面中心在 (x, y0, z)。"""
    c = np.array([[a, b, e] for a in (-w / 2, w / 2) for b in (0, h) for e in (-dp / 2, dp / 2)]) + [x, y0, z]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]; n = [(-1, 0, 0), (1, 0, 0), (0, -1, 0), (0, 1, 0), (0, 0, -1), (0, 0, 1)]
    k = param(name, 'solid', rough=rough); pos = np.array([c[i] for q in f for i in q], 'f4')
    d = dict(pos=pos, nrm=np.repeat(np.array(n, 'f4'), 4, 0), col=np.ones((24, 4), 'f4'), uv=np.zeros((24, 2), 'f4'), uv2=np.zeros((24, 2), 'f4'), mat=np.full(24, k, 'f4'),
             idx=np.array([[i * 4, i * 4 + b, i * 4 + b + 1] for i in range(6) for b in (1, 2)], 'i4'))
    d['col'][:, :3] = hexa(color)
    t = pos[d['idx']]; bad = (np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]) * d['nrm'][d['idx'][:, 0]]).sum(1) > 0
    d['idx'][bad] = d['idx'][bad][:, ::-1]
    put([('solid', d)], M)


def clip(d, n, c):
    """只留 n·p <= c 的一边，跨界的三角形切开。"""
    n = np.array(n, 'f8'); h = d['pos'] @ n - c; t = h[d['idx']] > 1e-6
    if not t.any():
        return d
    keep = d['idx'][~t.any(1)]; cross = d['idx'][t.any(1) & ~t.all(1)]; new = {k: [] for k in d if k != 'idx'}; tri = []; base = len(d['pos'])

    def mix(a, b):
        w = h[a] / (h[a] - h[b])
        for k in new:
            new[k].append(d[k][a] * (1 - w) + d[k][b] * w)
        return base + len(new['pos']) - 1
    for q in cross:
        poly = []
        for i in range(3):
            a, b = q[i], q[(i + 1) % 3]
            if h[a] <= 1e-6:
                poly.append(a)
            if (h[a] <= 1e-6) != (h[b] <= 1e-6):
                poly.append(mix(a, b))
        tri += [[poly[0], poly[i], poly[i + 1]] for i in range(1, len(poly) - 1)]
    o = {k: np.concatenate([d[k], np.array(new[k], 'f4').reshape(-1, *d[k].shape[1:])]) if new[k] else d[k] for k in new}
    o['idx'] = np.concatenate([keep, np.array(tri, 'i4').reshape(-1, 3)]).astype('i4')
    return take(o, np.arange(len(o['idx']))) if len(o['idx']) else None


# ---- 切旧件 ----
cuts = []


def cut(M, lo, hi, cls=None, keep=None):
    """整块都落在这个斜盒子里的旧零件去掉。keep(有没有贴图, 三角数, 尺寸, 中心, 分类) 为真的留下（尺寸和中心是盒子自己的坐标）。"""
    lo, hi = np.array(lo, 'f8'), np.array(hi, 'f8'); R = np.linalg.inv(M)
    c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ M[:3, :3].T + M[:3, 3]
    cuts.append((R, lo, hi, c.min(0) - 0.01, c.max(0) + 0.01, cls, keep)); return len(cuts) - 1


hits = collections.Counter()


def apply_cuts(d, cls):
    lab = parts_of(d); n = lab.max() + 1
    lo = np.full((n, 3), 1e9); hi = -lo
    np.minimum.at(lo, lab, d['pos']); np.maximum.at(hi, lab, d['pos'])
    dead = np.zeros(n, bool); order = np.argsort(lab, kind='stable'); start = np.searchsorted(lab[order], np.arange(n + 1))
    count = np.bincount(lab[d['idx'][:, 0]], minlength=n); mat = np.zeros(n, int); mat[lab] = d['mat'].astype(int)
    for i, (R, a, b, wa, wb, only, keep) in enumerate(cuts):
        if only and cls not in only:
            continue
        for k in np.nonzero(((lo > wa) & (hi < wb)).all(1) & ~dead)[0]:
            p = d['pos'][order[start[k]:start[k + 1]]] @ R[:3, :3].T + R[:3, 3]
            if keep and keep(table[mat[k]][8] >= 0, count[k], np.ptp(p, 0), (p.min(0) + p.max(0)) / 2, cls):
                continue
            if ((p > a) & (p < b)).all():
                dead[k] = True; hits[i] += 1
    return d if not dead.any() else take(d, np.nonzero(~dead[lab[d['idx'][:, 0]]])[0]) if not dead[lab].all() else None


# ---- 小物件（一件一个节点）----
props = {e['name']: e for e in man['props']}


def prop_decals(name, extra=None):
    """旧物件上的印刷面（站名、车牌、地图）：有贴图的平片，留着贴到新模型上。结果是世界坐标。"""
    e = props[name]; m = np.array(e['matrix'], 'f8').reshape(4, 3).T; M = np.eye(4); M[:3] = m; out = []
    for cls, s in e['surfaces'].items():
        if cls == 'glass':
            continue
        d = read(s); lab = parts_of(d); tri = lab[d['idx'][:, 0]]
        for k in np.unique(tri):
            sel = np.nonzero(tri == k)[0]; q = take(d, sel); tex = table[int(q['mat'][0])][8] >= 0
            p = q['pos'] - q['pos'].mean(0); thin = np.linalg.svd(p, compute_uv=False)[2] < 0.01
            if tex and thin and len(sel) in (2, 20, 28, 36) or extra and extra(q):
                out.append((cls, move(q, M)))
    return out


def drop_prop(name):
    props.pop(name)


def facing(d):
    n = d['nrm'].mean(0); return n / np.linalg.norm(n)


def snap(decal, solid, lift=0.007, reach=0.5):
    """沿法线把印刷面推到新模型表面外一点点。"""
    n = facing(decal); lo, hi = decal['pos'].min(0), decal['pos'].max(0); tri = solid['pos'][solid['idx']]
    a, e1, e2 = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]; best = []
    c = decal['pos']; quad = [c[i] for i in range(len(c))]; mid = c.mean(0)
    for p in [mid] + [mid + (q - mid) * k for q in quad for k in (0.5, 0.97)]:
        o = p + n * reach; h = np.cross(-n, e2); det = (e1 * h).sum(1); ok = np.abs(det) > 1e-9; f = np.where(ok, 1 / np.where(ok, det, 1), 0)
        s = o - a; u = f * (s * h).sum(1); q = np.cross(s, e1); v = f * (q @ -n); t = f * (e2 * q).sum(1)
        g = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0) & (t < reach * 2)
        if g.any():
            best.append(reach - t[g].min())
    return {**decal, 'pos': (decal['pos'] + n * (max(best) + lift)).astype('f4')} if best else decal


solids = []       # 新的碰撞盒（三角形）


def add_box(M, lo, hi):
    c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], 'f8') @ M[:3, :3].T + M[:3, 3]
    f = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    solids.append((np.round(c[f] / 0.03) * 0.03).astype('f4'))


_floor = None


def drop(x, z, top=9.0):
    """从 top 往下碰到的第一个朝上的面（只看旧的静态网格）。"""
    global _floor
    if _floor is None:
        bins = collections.defaultdict(list); keep = []
        for e in man['static']:
            if e['part'] == 'far' or e['cls'] not in ('solid', 'ground', 'road', 'double', 'terrain'):
                continue
            d = read(e['surface']); t = d['pos'][d['idx']]; n = -np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); up = n[:, 1] > 0.5 * np.linalg.norm(n, axis=1)
            t = t[up & (np.abs(t[:, 0, 0]) < 48) & (t[:, 0, 2] > -48) & (t[:, 0, 2] < 118)]; keep.append(t)
        t = np.concatenate(keep); lo = np.floor(t.min(1)[:, [0, 2]] / 2).astype(int); hi = np.floor(t.max(1)[:, [0, 2]] / 2).astype(int)
        for i in np.nonzero((hi - lo).max(1) < 40)[0]:
            for a in range(lo[i, 0], hi[i, 0] + 1):
                for b in range(lo[i, 1], hi[i, 1] + 1):
                    bins[(a, b)].append(i)
        _floor = (t, {k: np.array(v) for k, v in bins.items()})
    t, bins = _floor; i = bins.get((int(x // 2), int(z // 2)))
    if i is None:
        return None
    q = t[i]; a, b, c = q[:, 0], q[:, 1], q[:, 2]; den = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2]); den = np.where(np.abs(den) < 1e-12, 1e-12, den)
    u = ((b[:, 2] - c[:, 2]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (z - c[:, 2])) / den; v = ((c[:, 2] - a[:, 2]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (z - c[:, 2])) / den
    y = u * a[:, 1] + v * b[:, 1] + (1 - u - v) * c[:, 1]; ok = (u > -1e-4) & (v > -1e-4) & (u + v < 1.0001) & (y < top)
    return float(y[ok].max()) if ok.any() else None


def wood(d, tile=1.1):
    """园子里树干的皮：借常绿树那张树皮，横向绕一圈、纵向按高度铺。"""
    bark = param.ids.get(('bark', 'solid')); sel = np.isin(d['mat'][d['idx'][:, 0]], [v for (k, _), v in param.ids.items() if k in ('bark', 'trunk')])
    if bark is None or not sel.any():
        return d
    i = d['idx'].reshape(-1); d = {**{k: v[i].copy() for k, v in d.items() if k != 'idx'}, 'idx': np.arange(len(i), dtype='i4').reshape(-1, 3)}
    turns = (np.arctan2(d['nrm'][:, 0], d['nrm'][:, 2]) / (2 * np.pi)).reshape(-1, 3); turns -= np.round(turns - turns[:, :1])
    key = ('garden-bark', 'solid')
    if key not in param.ids:
        row = np.array(table[names.index('camphor-bark')], 'f4').copy(); row[:3] = 2.6
        param.ids[key] = len(table); table.append(row); names.append('kit2-bark'); classes.append('solid')
    v = np.repeat(sel, 3); d['uv'][v] = np.stack([turns.reshape(-1), d['pos'][:, 1] / tile], 1)[v].astype('f4'); d['mat'][v] = param.ids[key]
    return d


def tree(name, kit, node, x, y, z, turn, scale, tint=None):
    """园子里的树：叶子是实的，不是贴图卡片。近处细模、远处 -lod1，影子用 -lod1。"""
    M = T(0, 0, 0, turn, scale); lods = [{c: write(move(wood(d) if c == 'solid' else d, M, tint if c == 'plant2' else None)) for c, d in kit.parts(node + t)} for t in ('', '-lod1')]
    man['trees']['near'].append({'name': name, 'at': [x, y, z], 'kind': 'mesh', 'size': 4.0, 'lods': lods})


class Hedge:
    """绿篱：叶片卡和里面的暗芯用同一张图，一格一种段一个 MultiMesh，远近两档由着色器一片片交接（tree_body.gdshaderinc 的 handover）。"""
    def __init__(self):
        self.kit = Kit('hedge'); self.rows = collections.defaultdict(list); self.cast = []
        k = self.kit; src = k.j['images'][0]; v = k.j['bufferViews'][src['bufferView']]; s = k.o + v.get('byteOffset', 0)
        im = np.array(Image.open(io.BytesIO(k.b[s:s + v['byteLength']])).convert('RGBA').resize((1024, 1024), Image.LANCZOS)).astype('f4') / 255
        # 小图保覆盖率只看叶片那一块（图集上面一条），别的地方全不透明
        y1, x0, x1 = 200, 384, 984; im[..., 3] = np.where(np.add.outer(np.arange(1024) >= y1, np.zeros(1024, bool)) | (np.arange(1024) < x0) | (np.arange(1024) >= x1), 1, im[..., 3])
        from scipy.ndimage import distance_transform_edt
        at = distance_transform_edt(im[..., 3] < 0.5, return_distances=False, return_indices=True); im[..., :3] = im[at[0], at[1], :3] ** 2.2
        want = (im[:y1, x0:x1, 3] > 0.5).mean(); out = []; n = 1024
        while True:
            a = im[..., 3]; lo, hi = 0.3, 8.0; box = a[:max(1, y1 * n // 1024), x0 * n // 1024:max(x0 * n // 1024 + 1, x1 * n // 1024)]
            for _ in range(18):
                m = (lo + hi) / 2; lo, hi = (m, hi) if (np.clip(box * m, 0, 1) > 0.5).mean() < want else (lo, m)
            out.append((np.concatenate([im[..., :3] ** (1 / 2.2), np.clip(a * (1 if n == 1024 else (lo + hi) / 2), 0, 1)[..., None]], -1) * 255 + 0.5).astype('u1').tobytes())
            if n == 1:
                break
            n //= 2; im = im.reshape(n, 2, n, 2, 4).mean((1, 3))
        open(B + 'hedge.bin', 'wb').write(b''.join(out)); man['trees']['kinds']['hedge'] = 1024

    def part(self, name):
        """一段的全部三角形，UV2.x 是每片的随机数（暗芯整块一个数，交接到一半时换）。"""
        out = []; k = self.kit; rnd = np.random.default_rng(len(name))
        for c in next(n for n in k.j['nodes'] if n.get('name') == name)['children']:
            for p in k.j['meshes'][k.j['nodes'][c]['mesh']]['primitives']:
                a = p['attributes']; pos = k.acc(a['POSITION']).astype('f4'); idx = k.acc(p['indices']).astype('i4').reshape(-1, 3)[:, ::-1].copy(); n = len(pos); col = np.ones((n, 4), 'f4')
                col[:, :3] = srgb(k.acc(a['COLOR_0'])[:, :3].astype('f4')); uv2 = np.zeros((n, 2), 'f4')
                if 'TEXCOORD_1' in a:
                    lab = connected_components(coo_matrix((np.ones(len(idx) * 2), (idx[:, [0, 1]].reshape(-1), idx[:, [1, 2]].reshape(-1))), (n, n)), False)[1]; uv2[:, 0] = rnd.random(lab.max() + 1)[lab]
                else:
                    uv2[:, 0] = 0.5
                nrm = k.acc(a['NORMAL']).astype('f4')
                if 'TEXCOORD_1' not in a and not name.endswith('-shadow'):     # 暗芯鼓出来盖住了一半叶片：往里收 6 厘米
                    pos = np.where((pos[:, 1:2] > 0.12) & (np.abs(nrm[:, :1]) < 0.9), pos - nrm * 0.06, pos).astype('f4')
                out.append(dict(pos=pos, nrm=nrm, col=col, uv=k.acc(a['TEXCOORD_0']).astype('f4'), uv2=uv2, mat=np.zeros(n, 'f4'), idx=idx))
        d = join(out)
        if not name.endswith('-shadow'):        # 修剪过的平面：单片叶子的朝向收向整面，明暗才不会一簇亮一簇黑
            p = d['pos']; top = 0.80 if 'low' in name else 1.24; step = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
            box = np.stack([step(0.3, 0.5, p[:, 0]) * ('end' in name), step(top - 0.16, top, p[:, 1]) * 1.3, np.sign(p[:, 2]) * step(0.02, 0.2, np.abs(p[:, 2]))], 1) + 1e-5
            nrm = d['nrm'] * 0.4 + box / np.linalg.norm(box, axis=1, keepdims=True) * 0.6; d['nrm'] = (nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-6)).astype('f4')
        return d

    def put(self, name, M, dark):
        self.rows[(name, int(M[0, 3] // CELL), int(M[2, 3] // CELL))].append(np.concatenate([M[:3].T.reshape(-1), [0.86 if dark else 1.0] * 3]))
        q = self.part(name + '-shadow'); q = move(q, M); q['mat'][:] = param('hedge-shade', 'plant', rough=0.9); q['col'][:, :3] = hexa('#4c7a45'); self.cast.append(q)

    def finish(self):
        man['hedges'] = {'meshes': {}, 'cells': []}
        for (name, cx, cz), rows in sorted(self.rows.items()):
            for t in ('', '-lod1'):
                if name + t not in man['hedges']['meshes']:
                    d = self.part(name + t); man['hedges']['meshes'][name + t] = write(d); print(name + t, len(d['idx']), 'AO', d['col'][:, 1].min(), d['col'][:, 1].max())
            blob.seek(0, 2); b = np.array(rows, 'f4').tobytes(); man['hedges']['cells'].append({'name': name, 'cell': f'{cx}_{cz}', 'count': len(rows), 'rows': [blob.tell(), len(b)]}); blob.write(b)
        # 只给 proxy.py 看的影子块
        man['casters'] = [{'cls': 'plant', 'surface': write(join(self.cast))}]


ROOT = np.array([923 - 285.6, -8.0, 35 - 917.4])     # 雪山根点（three.js 世界 923,0,35）换到街角原点


def layer(img, name, cls):
    """一张图放进共用的 1024 贴图组（要重建 build.sh --only=tex），材质 name 用它。"""
    i = man['textures']['1024']; man['textures']['1024'] = i + 1; img.convert('RGBA').resize((1024, 1024), Image.LANCZOS).save(B + 'tex/1024_%03d.png' % i); table[param.ids[(name, cls)]][8] = 1000 + i


def mountain(folder, node):
    """旧山让位：新山脚 560 米以内的旧地形压到新山面下 30 米，到 900 米恢复原样。"""
    k = Kit(folder, node); h = np.load(f'{MODELS}{folder}/height.npy'); pick = next(n for n in k.j['nodes'] if n.get('name') == node)['children'][0]
    p = k.j['meshes'][k.j['nodes'][pick]['mesh']]['primitives'][0]; a = p['attributes']; pos = k.acc(a['POSITION']).astype('f4'); n = len(pos)
    d = dict(pos=(pos + ROOT).astype('f4'), nrm=k.acc(a['NORMAL']).astype('f4'), col=np.ones((n, 4), 'f4'), uv=k.acc(a['TEXCOORD_0']).astype('f4'), uv2=np.zeros((n, 2), 'f4'), mat=np.zeros(n, 'f4'), idx=k.acc(p['indices']).astype('i4').reshape(-1, 3)[:, ::-1].copy())
    d['col'][:, :3] = srgb(k.acc(a['COLOR_0'])[:, :3].astype('f4')); man['mountain'] = {'surface': write(d)}
    for i, name in ((0, 'mountain-color'), (1, 'mountain-normal')):
        v = k.j['bufferViews'][k.j['images'][i]['bufferView']]; s = k.o + v.get('byteOffset', 0); im = Image.open(io.BytesIO(k.b[s:s + v['byteLength']])).convert('RGB')
        if i == 0:
            im.putalpha(Image.open(f'{MODELS}{folder}/snow-mask.png').convert('L'))
        im.save(B + name + '.png')

    def new(x, z):
        u, w = (x - ROOT[0]) / 2300 * 1023 + 512, (z - ROOT[2]) / 2300 * 1023 + 512; inside = (u > 1) & (u < 1021) & (w > 1) & (w < 1021); u, w = np.clip(u, 0, 1021.99), np.clip(w, 0, 1021.99); i, j = w.astype(int), u.astype(int); f, g = w - i, u - j
        return np.where(inside, h[i, j] * (1 - f) * (1 - g) + h[i + 1, j] * f * (1 - g) + h[i, j + 1] * (1 - f) * g + h[i + 1, j + 1] * f * g + ROOT[1], -999)

    def old(x, y, z):
        r = np.hypot(x - ROOT[0], z - ROOT[2]); t = np.clip((900 - r) / 340, 0, 1); t = t * t * (3 - 2 * t)
        return np.where(r < 900, np.minimum(y, y * (1 - t) + (new(x, z) - 30) * t), y)
    moved = 0
    for e in man['static']:
        if e['cls'] == 'terrain' and e['part'] == 'far':
            d = read(e['surface']); q = d['pos']; y = old(q[:, 0], q[:, 1], q[:, 2])
            if np.abs(y - q[:, 1]).max() > 0.01:
                moved += 1; q[:, 1] = y; t = q[d['idx']]; f = -np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); _, w = np.unique(np.round(q * 20).astype('i8'), axis=0, return_inverse=True); w = w.reshape(-1); s = np.zeros((w.max() + 1, 3))
                for c in range(3):
                    np.add.at(s, w[d['idx'][:, c]], f)
                s /= np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-9); hit = np.abs(y - read(e['surface'])['pos'][:, 1]) > 0.01; d['nrm'][hit] = s[w[hit]]; e['surface'] = write(d)
    for e in man['water']:      # 山溪：离开原来山坡的那几段不要
        d = read(e['surface']); q = d['pos']; gone = np.abs(old(q[:, 0], q[:, 1], q[:, 2]) - q[:, 1]) > 1.0; keep = np.nonzero(~gone[d['idx']].any(1))[0]
        if len(keep) < len(d['idx']) and len(keep):
            u = np.unique(d['idx'][keep]); flow = e['surface'].get('flow'); s = write(take(d, keep))
            if flow:
                blob.seek(flow[0]); f = np.frombuffer(blob.read(flow[1]), 'f4').reshape(len(q), -1)[u]; blob.seek(0, 2); b = f.tobytes(); s['flow'] = [blob.tell(), len(b)]; blob.write(b)
            print('stream', e['name'], len(d['idx']), '->', len(keep)); e['surface'] = s
    cells = [(e, c) for e in man['instances'] for c in e['cells'] if not c['near']]; fell = lost = 0

    def land(q):
        """(留不留, 新高度)：站在新山或压低的旧坡上；太高、太陡的去掉。"""
        x, y, z = q[:, 9], q[:, 10], q[:, 11]; r = np.hypot(x - ROOT[0], z - ROOT[2]); top = np.maximum(new(x, z), old(x, y, z)); inside = (r < 1100) & (np.abs(top - y) > 0.3)
        return ~(inside & ((top > 150) | (top < -6))), np.where(inside, top - 0.3, y)
    for e, c in cells:
        blob.seek(c['rows'][0]); q = np.frombuffer(blob.read(c['rows'][1]), 'f4').reshape(-1, 15).copy(); ok, y = land(q); fell += int((y != q[:, 10]).sum()); lost += int((~ok).sum()); q[:, 10] = y; q = q[ok]
        blob.seek(0, 2); b = q.tobytes(); c['count'] = len(q); c['rows'] = [blob.tell(), len(b)]; blob.write(b)
    for e in man['instances']:
        e['cells'] = [c for c in e['cells'] if c['count']]
    for name, rows in hill.items():
        q = np.array([r for _, r in rows], 'f4'); ok, y = land(q); q[:, 10] = y; hill[name] = [(rows[i][0], q[i]) for i in np.nonzero(ok)[0]]; lost += int((~ok).sum())
    print('mountain: terrain cells moved', moved, 'trees dropped to new ground', fell, 'removed', lost)


protos = {}


def scatter(name, parts, M, tint=(1, 1, 1), sway=None, shadow=False, height=1.0):
    """成批的：同一个原型一个 MultiMesh，按格子切。"""
    p = protos.setdefault(name, {'parts': parts, 'sway': sway, 'shadow': shadow, 'height': height, 'rows': collections.defaultdict(list)})
    p['rows'][(int(M[0, 3] // CELL), int(M[2, 3] // CELL))].append(np.concatenate([M[:3].T.reshape(-1), tint]))


far, hill = {}, {}      # 远处的树：原型和位置
places.install(sys.modules[__name__])

# ---- 花柄：原来借树皮贴图最上面一条粉色，树干上就会露出粉道；改成自己的材质 ----
def stalks(o):
    if isinstance(o, list) or isinstance(o, dict) and 'idx' not in o:
        for k, v in enumerate(o) if isinstance(o, list) else list(o.items()):
            if isinstance(v, dict) and 'idx' in v and 'uv' in v:
                d = read(v); hit = (d['mat'] == BARK) & (np.abs(d['uv'][:, 1] - 0.004) < 1e-4)
                hit[d['idx'][~hit[d['idx']].all(1)]] = False
                if hit.any():
                    d['mat'] = np.where(hit, STALK, d['mat']).astype('f4'); o[k] = write(d)
            elif isinstance(v, (dict, list)):
                stalks(v)


BARK, STALK = names.index('warm-lenticel-bark'), param('stalk-pink', 'solid', rough=0.9, color=(0.69, 0.34, 0.38, 1))
stalks(man['trees'])

# ---- 收尾 ----
static = []
for e in man['static']:
    d = None
    _, cls, band = e['name'].split('_')[:3]; part = e['part']
    key = (cls, e['band'], *(int(v) for v in e['name'].rsplit('_', 2)[1:]))
    if part != 'far' and cls not in ('terrain', 'wires', 'ground', 'road'):
        d = apply_cuts(read(e['surface']), cls)
        if d is None:
            continue
    if part == 'street' and key in fresh:
        d = join([d or read(e['surface'])] + fresh.pop(key))
    if d is not None and len(d['idx']) != e['surface']['tris']:
        e['surface'] = write(d)
    static.append(e)
more = 0
for (cls, band, cx, cz), ds in sorted(fresh.items()):
    static.append({'name': f'street_{cls}_{band}_{cx}_{cz}', 'part': 'street', 'cls': cls, 'band': band, 'surface': write(join(ds))}); more += 1
man['static'] = static
man['props'] = list(props.values())
blob.seek(0, 2)
for name, p in protos.items():
    e = {'name': 'kit-' + name, 'sway': p['sway'], 'shadow': p['shadow'], 'height': p['height'], 'surfaces': {c: write(d) for c, d in p['parts']}, 'cells': []}
    for (cx, cz), rows in sorted(p['rows'].items()):
        b = np.array(rows, 'f4').tobytes(); e['cells'].append({'cell': f'{cx}_{cz}', 'near': True, 'count': len(rows), 'rows': [blob.tell(), len(b)]}); blob.write(b)
    man['instances'].append(e)
for name, rows in hill.items():
    e = {'name': 'vegetation-' + name, 'sway': 'tree', 'shadow': False, 'height': 9.0, 'surfaces': {'plant': write(join([{**d, 'uv2': np.stack([d['pos'][:, 1], np.clip(d['pos'][:, 1], 0, 9) ** 2 * 0.0006], 1).astype('f4')} for _, d in far[name]]))}, 'cells': []}
    for cell in sorted({c for c, _ in rows}):
        b = np.array([q for c, q in rows if c == cell], 'f4').tobytes(); e['cells'].append({'cell': cell, 'near': False, 'count': len(b) // 60, 'rows': [blob.tell(), len(b)]}); blob.write(b)
    man['instances'].append(e)
if solids:
    b = np.concatenate(solids).tobytes(); man['collision'].append([blob.tell(), len(b)]); blob.write(b)
light = np.load(B + 'base/light_tris.npy')
np.save(B + 'light_tris.npy', np.concatenate([light] + covered).astype('f4') if covered else light)
for i, n in enumerate(names):     # 树皮：着色器据此多积点雪
    if n in ('warm-lenticel-bark', 'camphor-bark', 'kit2-bark'):
        table[i] = table[i].copy(); table[i][10] = int(table[i][10]) | 1024
    if n in ('kit2-interior', 'kit2-display-glass'):     # 店里的东西：白天也有灯照着，冷柜玻璃不映街景
        table[i] = table[i].copy(); table[i][10] = int(table[i][10]) | 4096
    if n == 'kit2-roof-ceramic':    # 新瓦：雪天整片积雪，檐口也要有
        table[i] = table[i].copy(); table[i][10] = int(table[i][10]) | 2048
open(B + 'params.bin', 'wb').write(np.array(table, 'f4').reshape(-1, 6, 4).transpose(1, 0, 2).tobytes())
man['params']['count'] = len(table)
json.dump(man, open(B + 'manifest.json', 'w'))
print('new static meshes', more, 'params', len(table), 'props', len(props), 'protos', {k: sum(map(len, p['rows'].values())) for k, p in protos.items()}, dict(report), 'blob MB', blob.tell() >> 20)
miss = [i for i in range(len(cuts)) if not hits[i]]
print('cuts', len(cuts), 'without a hit', len(miss), [np.round((cuts[i][3] + cuts[i][4]) / 2, 1).tolist() for i in miss[:25]])

"""影子和间接光用的替身网格：只留够大的零件、只存位置，tools/build.gd 的 proxy 一步再简化。
用法: python3 -I tools/proxy.py   （dress.py 之后，build.sh --only=static,props,trees,proxy 之前；约 1 分钟）
结果在 build/proxy.json、build/proxy.bin：
  shade  投影用，按 12 / 24 米一格：solid 单面的墙和构件，double 两面都算的布和薄片，plant 隔一簇留一簇的草叶
  light  SDFGI 用：一米以上的墙、地、家具，材质和颜色照旧
  trees  每棵树的投影替身（kit 的 tree-shadows），摆法和可见的树一样"""
import collections, json, math, os, struct, sys
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import ConvexHull, QhullError, cKDTree

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
B = os.path.dirname(os.path.dirname(HERE)) + '/build/'
KIT = HERE + '../../kit/assets/model-kit-2026-12-30/tree-shadows/tree-shadows.glb'
sys.path.insert(0, HERE)
man = json.load(open(B + 'manifest.json')); names = man['params']['names']
blob = open(B + 'geometry.bin', 'rb'); out = open(B + 'proxy.bin', 'wb')
FIELDS = (('pos', 'f4', 3), ('nrm', 'f4', 3), ('col', 'f4', 4), ('uv', 'f4', 2), ('uv2', 'f4', 2), ('mat', 'f4', 1), ('idx', 'i4', 3))
TILE = {names.index('kit2-roof-ceramic')}                       # 瓦下面的旧屋面板还在，影子由它投
SMALL = 0.13                                                    # 再小的零件影子看不见
REACH = (-60, 50, -75, 130)                                     # 人走得到的地方，外面再留 80 米


def read(s, fields=FIELDS):
    o = {}
    for k, t, n in fields:
        blob.seek(s[k][0]); o[k] = np.frombuffer(blob.read(s[k][1]), t).reshape(-1, n)
    return o


def put(a, t):
    b = np.ascontiguousarray(a, t).tobytes(); at = out.tell(); out.write(b); return [at, len(b)]


def parts_of(p, idx):
    _, w = np.unique(np.round(p * 500).astype('i8'), axis=0, return_inverse=True); w = w.reshape(-1); t = w[idx]; n = int(w.max()) + 1
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])
    return connected_components(coo_matrix((np.ones(len(e), 'i1'), (e[:, 0], e[:, 1])), (n, n)), False)[1][w]


def weld(p, idx):
    """只按位置并点，丢掉压扁的三角形。"""
    u, inv = np.unique(np.round(p * 500).astype('i8'), axis=0, return_inverse=True); t = inv.reshape(-1)[idx]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; k, t = np.unique(t, return_inverse=True)
    return (u[k] / 500).astype('f4'), t.reshape(-1, 3).astype('i4')


DIRS = np.array([(x, y, z) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1) if abs(x) + abs(y) + abs(z) in (1, 3)], 'f4')


def blocky(p, idx):
    """半米上下、面又多的零件（水龙头、杯子、把手）换成 14 个方向撑起来的凸壳。"""
    lab = parts_of(p, idx); tri = lab[idx[:, 0]]; n = lab.max() + 1; many = np.bincount(tri, minlength=n)
    lo = np.full((n, 3), 1e9); hi = -lo; np.minimum.at(lo, lab, p); np.maximum.at(hi, lab, p)
    pick = np.nonzero((many > 40) & (np.linalg.norm(hi - lo, axis=1) < 0.7))[0]
    if not len(pick):
        return p, idx
    order = np.argsort(lab, kind='stable'); start = np.searchsorted(lab[order], np.arange(n + 1)); gone = np.zeros(n, bool); P, I, off = [p], [], len(p)
    for c in pick:
        q = p[order[start[c]:start[c + 1]]]; v = np.unique(q[np.argmax(q @ DIRS.T, axis=0)], axis=0)
        try:
            h = ConvexHull(v)
        except (QhullError, ValueError):
            continue
        t = h.simplices.copy(); a = v[t]; out_ = (np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]) * h.equations[:, :3]).sum(1) > 0
        t[out_] = t[out_][:, ::-1]      # 引擎里顺时针是正面
        if len(t) < many[c]:
            gone[c] = True; P.append(v.astype('f4')); I.append(t + off); off += len(v)
    return np.concatenate(P), np.concatenate([idx[~gone[tri]]] + I).astype('i4')


def take(d, tri):
    u, inv = np.unique(d['idx'][tri], return_inverse=True)
    return {**{k: v[u] for k, v in d.items() if k != 'idx'}, 'idx': inv.reshape(-1, 3).astype('i4')}


def join(ds):
    off, idx = 0, []
    for d in ds:
        idx.append(d['idx'] + off); off += len(d['pos'])
    return {**{k: np.concatenate([d[k] for d in ds]) for k in ds[0] if k != 'idx'}, 'idx': np.concatenate(idx)}


shade, light = collections.defaultdict(list), collections.defaultdict(list)
count = collections.Counter()
for e in man['static'] + [{'band': 1, 'part': 'street', **c} for c in man.get('casters', [])]:      # casters：看不见、只投影的（绿篱）
    cls, band, far = e['cls'], e['band'], e['part'] == 'far'
    if band > 1 or cls not in ('solid', 'double', 'plant', 'plant2', 'ground', 'road'):
        continue
    d = read(e['surface']); p, idx = d['pos'], d['idx']; lab = parts_of(p, idx); n = lab.max() + 1
    lo = np.full((n, 3), 1e9); hi = -lo; np.minimum.at(lo, lab, p); np.maximum.at(hi, lab, p)
    size = np.linalg.norm(hi - lo, axis=1); tri = lab[idx[:, 0]]; mid = (lo + hi) / 2; mat = d['mat'][idx[:, 0], 0].astype(int)
    c = p[idx].mean(1); inside = (c[:, 0] > REACH[0]) & (c[:, 0] < REACH[1]) & (c[:, 2] > REACH[2]) & (c[:, 2] < REACH[3])
    near = (c[:, 0] > REACH[0] - 80) & (c[:, 0] < REACH[1] + 80) & (c[:, 2] > REACH[2] - 80) & (c[:, 2] < REACH[3] + 80)
    count['before', cls] += len(idx)
    if cls.startswith('plant'):
        leaf = size[tri] < 0.35; luck = (tri * 7919 % 97) / 97
        keep = near & (~leaf | (luck < 0.5)) & (size[tri] > (0.8 if far else 0.03))
        if leaf.any():          # 少了一半叶子，剩下的放大一点，影子一样密
            p = np.where((size[lab] < 0.35)[:, None], mid[lab] + (p - mid[lab]) * 1.3, p).astype('f4')
        kind = 'plant'
    else:
        keep = near & (size[tri] > (1.0 if far else SMALL)) & ~np.isin(mat, list(TILE))
        kind = 'double' if cls == 'double' else 'solid'
    step = 24 if far else 12
    sel = np.nonzero(keep)[0]
    if len(sel):
        cell = np.floor(c[sel][:, [0, 2]] / step).astype(int)
        for (x, z) in np.unique(cell, axis=0):
            shade[(kind, 'far' if far else 'near', int(x), int(z))].append({'pos': p, 'idx': idx[sel[(cell == [x, z]).all(1)]]})
    if not far and cls != 'plant2':
        sel = np.nonzero(inside & (size[tri] > 1.3) & (np.bincount(tri, minlength=n) < 60 * size ** 2)[tri] & ~np.isin(mat, list(TILE)))[0]
        cell = np.floor(c[sel][:, [0, 2]] / 24).astype(int)
        for (x, z) in np.unique(cell, axis=0) if len(sel) else []:
            light[(cls, int(x), int(z))].append(take(d, sel[(cell == [x, z]).all(1)]))
info = {'shade': [], 'light': [], 'trees': []}
for (kind, far, x, z), ds in sorted(shade.items()):
    q = [weld(d['pos'], d['idx']) for d in ds]; p, t = weld(*(lambda j: (j['pos'], j['idx']))(join([{'pos': a, 'idx': b} for a, b in q])))
    if kind != 'plant' and far == 'near':
        p, t = weld(*blocky(p, t))
    if len(t):
        info['shade'].append({'name': f'{kind}_{far}_{x}_{z}', 'kind': kind, 'far': far == 'far', 'pos': put(p, 'f4'), 'idx': put(t, 'i4')}); count['shade', kind, far] += len(t)
for (cls, x, z), ds in sorted(light.items()):
    d = join(ds); info['light'].append({'name': f'{cls}_{x}_{z}', 'cls': cls, 'surface': {**{k: put(d[k], t) for k, t, _ in FIELDS}, 'tris': len(d['idx'])}}); count['light', cls] += len(d['idx'])

# ---- 树 ----
b = open(KIT, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; G = json.loads(b[20:20 + n]); base = 28 + n


def acc(i, t, k):
    a = G['accessors'][i]; v = G['bufferViews'][a['bufferView']]; s = base + v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(b, t, a['count'] * k, s).reshape(-1, k)


def body(node):
    r = next(x for x in G['nodes'] if x.get('name') == node + '-shadow'); m = G['meshes'][G['nodes'][r['children'][0]]['mesh']]['primitives'][0]
    return weld(acc(m['attributes']['POSITION'], 'f4', 3).astype('f4'), acc(m['indices'], 'u4', 1).reshape(-1, 3)[:, ::-1].astype('i4'))


def turned(p, turn, wide, tall):
    c, s = math.cos(turn), math.sin(turn)
    return (p * [wide, tall, wide]) @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]).T


plan = {}
P = json.load(open(HERE + '../../out-street2/kit-places.json'))
for t in P['trees']:
    plan['sakura_' + t['id']] = (t['node'].replace('-lod1', ''), t['turn'], t['wide'], t['tall'], t['offset'], t['height'])
for i, t in enumerate(P['greens']):
    plan[f"green_{i}_{t['node'].split('-', 1)[1]}"] = (t['node'], t['turn'], t['scale'], t['scale'], (0, 0), 1)
import places  # noqa: E402
for name, node, x, z, turn, s in places.GARDEN:
    plan[name] = (node, turn, s, s, (0, 0), 1)
for t in man['trees']['near']:
    node, turn, wide, tall, lean, height = plan[t['name']]; p, idx = body(node); p = turned(p, turn, wide, tall)
    k = np.maximum(0, (p[:, 1] - 1) / height) ** 1.3 * 1.25; p[:, 0] += lean[0] * k; p[:, 2] += lean[1] * k
    leaf = read(t['lods'][0].get('leaf') or t['lods'][0]['plant2']); far, near = cKDTree(leaf['pos']).query(p)
    lab = parts_of(p, idx); tri = lab[idx[:, 0]]; drop = 0; keep = np.ones(len(idx), bool)
    wood = np.zeros(len(p), bool); wood[lab == lab[np.argmin(p[:, 1])]] = True
    for c in range(lab.max() + 1):          # 被房子切掉的那一边，影子也切掉
        v = lab == c
        if not wood[v].any() and p[v, 1].mean() > 1.5 and np.median(far[v]) > 0.45:
            keep[tri == c] = False; drop += 1
    sway = np.maximum(leaf['uv2'][near, 1], 0) * np.exp(-far)
    # 花叶团 w 为正，枝干为负（着色器据此只在花叶上打洞）
    info['trees'].append({'name': t['name'], 'pos': put(p, 'f4'), 'idx': put(idx[keep], 'i4'), 'sway': put(np.where(wood, -sway - 1e-4, sway), 'f4')})
    count['trees'] += int(keep.sum()); print(t['name'], node, int(keep.sum()), 'parts', lab.max() + 1, 'dropped', drop, 'lo-hi', (p.min(0) - leaf['pos'].min(0)).round(1), (p.max(0) - leaf['pos'].max(0)).round(1))

# ---- 花叶卡片：裁掉四周的空白 ----
# 一张卡片只有两成是花，空白处照样要算，树冠里几十层叠着最费显卡。按贴图格子各裁一个五边形；UV2.x 是每片的随机数，远近两档按它一片片交接
def hull_of(kind, pad):
    n = man['trees']['kinds'][kind]; c = n // 4; a = np.frombuffer(open(B + kind + '.bin', 'rb').read(n * n * 4), 'u1').reshape(n, n, 4)[..., 3] > 20; r = {}
    for y in range(4):
        for x in range(4):
            q = np.argwhere(a[y * c:y * c + c, x * c:x * c + c])[:, ::-1] / c; h = q[ConvexHull(q).vertices]; w = np.linspace(0, 2 * np.pi, 16, endpoint=False)
            q = (h[:, None] + pad * np.stack([np.cos(w), np.sin(w)], 1)).reshape(-1, 2); P = list(q[ConvexHull(q).vertices])
            while len(P) > 5:       # 去掉一条边，两边的线延长到相交，挑多出来最少的
                best = None; m = len(P)
                for i in range(m):
                    b, d = P[i], P[(i + 1) % m]; u, v = b - P[i - 1], d - P[(i + 2) % m]; den = u[0] * v[1] - u[1] * v[0]
                    if abs(den) < 1e-9:
                        continue
                    t = ((d - b)[0] * v[1] - (d - b)[1] * v[0]) / den; k = b + u * t; more = abs((k - b)[0] * (d - b)[1] - (k - b)[1] * (d - b)[0])
                    if t > 0 and (best is None or more < best[0]):
                        best = (more, i, k)
                P[best[1]] = best[2]; P.pop((best[1] + 1) % m)
            r[(x, y)] = np.array(P)
    return r


def trim(d, hulls, seed):
    _, lab = connected_components(coo_matrix((np.ones(len(d['idx']) * 2), (d['idx'][:, [0, 1]].reshape(-1), d['idx'][:, [1, 2]].reshape(-1))), (len(d['pos']),) * 2), False)
    n = lab.max() + 1; luck = np.random.default_rng(seed).random(n).astype('f4'); uv2 = d['uv2'].copy(); uv2[:, 0] = luck[lab]; d = {**d, 'uv2': uv2}
    whole = (np.bincount(lab, minlength=n) == 4) & (np.bincount(lab[d['idx'][:, 0]], minlength=n) == 2)
    q = np.argsort(lab, kind='stable'); q = q[whole[lab[q]]].reshape(-1, 4); u = d['uv'][q] * 4; cell = np.floor(u.mean(1)).astype(int); u = u - cell[:, None]
    poly = np.stack([hulls[tuple(c)] for c in np.clip(cell, 0, 3)]); poly = np.clip(poly, 0, 1)                         # (片, 5, 2)
    side = np.where(u > 0.5, 1.0, 0.0); w = np.prod(np.where(side[:, None] > 0.5, poly[:, :, None], 1 - poly[:, :, None]), 3)   # (片, 5, 4)
    f = {k: np.einsum('nij,njk->nik', w, v[q].astype('f8')).reshape(-1, v.shape[1]).astype('f4') for k, v in d.items() if k not in ('idx', 'mat')}
    f['nrm'] /= np.maximum(np.linalg.norm(f['nrm'], axis=1, keepdims=True), 1e-9); m = np.arange(len(q), dtype='i4')[:, None] * 5
    f['idx'] = np.concatenate([m + [0, i, i + 1] for i in (1, 2, 3)]).reshape(3, -1, 3).transpose(1, 0, 2).reshape(-1, 3); f['mat'] = np.zeros((len(f['pos']), 1), 'f4')
    rest = np.nonzero(~whole[lab[d['idx'][:, 0]]])[0]
    return join([f, take(d, rest)]) if len(rest) else f


def thin(d, keep=0.5, grow=1.34):
    """大樱花的远档从细模里抽一半花片、放大补足面积：位置、朝向、深浅都和近处一样，换的时候看不出来。"""
    _, lab = connected_components(coo_matrix((np.ones(len(d['idx']) * 2), (d['idx'][:, [0, 1]].reshape(-1), d['idx'][:, [1, 2]].reshape(-1))), (len(d['pos']),) * 2), False)
    n = lab.max() + 1; mid = np.zeros((n, 3)); np.add.at(mid, lab, d['pos']); mid /= np.bincount(lab)[:, None]; on = np.random.default_rng(5).random(n) < keep
    return take({**d, 'pos': (mid[lab] + (d['pos'] - mid[lab]) * grow).astype('f4')}, np.nonzero(on[lab[d['idx'][:, 0]]])[0])


HULL = {(k, l): hull_of(k, (0.06, 0.08)[l]) for k in ('petal', 'sprig') for l in (0, 1)}; info['leaves'] = {}
for i, t in enumerate(man['trees']['near']):
    if t['kind'] in ('petal', 'sprig'):
        info['leaves'][t['name']] = []
        for l in (0, 1):
            big = l and t['name'] in ('sakura_plaza', 'sakura_w3')
            d = trim(read(t['lods'][0 if big else l]['leaf']), HULL[(t['kind'], l)], i * 2 + (0 if big else l)); d = thin(d) if big else d; info['leaves'][t['name']].append({k: put(d[k], ty) for k, ty, _ in FIELDS})
json.dump(info, open(B + 'proxy.json', 'w'))
for k, v in count.items():
    print(k, v)

"""把 three.js 导出（out-street）合并成按格子分块的网格、贴图数组和材质参数表，写到 build/，再由 build.gd 存成 Godot 资源。
用法: python3 -I tools/pack.py <旧导出 out-street> <新导出 out-street2>（先跑 tools/kit_diff.py）
旧导出是底子；新模型换掉的部分按 build/diff.npz 切掉，再从新导出里补上。樱花和常绿树按 kit-places.json 摆，见“树”一节。
同名材质不再各占一次绘制：每个顶点带一个材质编号，着色器去参数表里查颜色、贴图层、发光。"""
import collections, hashlib, io, json, os, struct, sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, maximum_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

SRC = sys.argv[1].rstrip('/') + '/'
NEW = sys.argv[2].rstrip('/') + '/'
MODELS = os.path.join(os.path.dirname(NEW.rstrip('/')), 'kit/assets/model-kit-2026-12-30/')
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build') + '/'
CELL, CELL_SMALL, CELL_FAR = 24.0, 12.0, 96.0
SMALL, MEDIUM = 0.4, 1.4          # 连通块外框对角线（米），小件远处不画
CT = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(self, path):
        b = open(path, 'rb').read()
        n = struct.unpack('<I', b[12:16])[0]
        self.j, self.b, self.o = json.loads(b[20:20 + n]), b, 20 + n + 8

    def view(self, i):
        v = self.j['bufferViews'][i]
        s = self.o + v.get('byteOffset', 0)
        return self.b[s:s + v['byteLength']], v.get('byteStride')

    def acc(self, i):
        a = self.j['accessors'][i]
        raw, stride = self.view(a['bufferView'])
        n, t = NC[a['type']], np.dtype(CT[a['componentType']])
        off = a.get('byteOffset', 0)
        if stride and stride != n * t.itemsize:
            r = np.frombuffer(raw, 'u1')
            idx = off + np.arange(a['count'])[:, None] * stride + np.arange(n * t.itemsize)
            r = np.frombuffer(r[idx].tobytes(), t).reshape(-1, n)
        else:
            r = np.frombuffer(raw, t, a['count'] * n, off).reshape(-1, n)
        if a.get('normalized'):
            r = r.astype('f4') / np.iinfo(t).max
        return r


# ---- 贴图数组 ----
SIZES = [2048, 1024, 512, 256]
layers = {s: [] for s in SIZES}
layer_of, normals, img_cache, fold = {}, [], {}, {}


def add_image(g, ti, normal=False):
    src = g.j['textures'][ti]['source']
    raw, _ = g.view(g.j['images'][src]['bufferView'])
    h = hashlib.md5(raw).hexdigest() + str(normal)
    if h in img_cache:
        return img_cache[h]
    im = Image.open(io.BytesIO(raw)).convert('RGBA')
    h2 = hashlib.md5(im.tobytes()).hexdigest() + str(normal)
    if h2 not in layer_of:
        if normal:
            layer_of[h2] = (0, len(normals)); normals.append(im.resize((1024, 1024), Image.LANCZOS))
        else:
            s = next(s for s in reversed(SIZES) if s >= min(max(im.size), 2048))
            # 长条图按 2 的幂比例重复铺满方格，不拉伸，不然远处会糊
            fu, fv = (max(0, min(7, int(np.log2(s / k)))) for k in im.size)  # 只许放大，不许缩小
            tile = im.resize((s >> fu, s >> fv), Image.LANCZOS)
            im = Image.new('RGBA', (s, s))
            for x in range(1 << fu):
                for y in range(1 << fv):
                    im.paste(tile, (x * tile.width, y * tile.height))
            fold[(SIZES.index(s), len(layers[s]))] = fu << 4 | fv << 7
            layer_of[h2] = (SIZES.index(s), len(layers[s])); layers[s].append(im)
    img_cache[h] = layer_of[h2]
    return layer_of[h2]


# ---- 材质 ----
params, param_of, see_through = [], {}, set()
KIT_NIGHT = ('lamp_massing-blocks-tower', 'lamp_street-props-lamp-glass', 'lamp_house-parts-lamp', 'lamp_shrine-lamp-kit')     # 白天不亮、天黑才亮的
WHITE = (-1, 0)


def material(g, i):
    """返回 (参数编号, 分类)。分类决定用哪个着色器。"""
    m = g.j['materials'][i]
    p, ex, name = m['pbrMetallicRoughness'], m.get('extras', {}), m['name']
    low = name.lower()
    tex = p.get('baseColorTexture')
    wrap = 0
    if tex is not None:
        t = g.j['textures'][tex['index']]
        s = g.j['samplers'][t['sampler']] if 'sampler' in t else {}
        wrap = (2 if s.get('wrapS') == 33071 else 0) | (4 if s.get('wrapT') == 33071 else 0)
    code = add_image(g, tex['index']) if tex else WHITE
    nrm = add_image(g, m['normalTexture']['index'], True)[1] if 'normalTexture' in m else -1
    ek = m.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1.0)
    emi = [c * ek for c in m.get('emissiveFactor', [0, 0, 0])]
    if name.startswith(KIT_NIGHT + ('lamp_street-props-upper',)):
        emi = ex['emissiveByHour']['21']
    ecode = add_image(g, m['emissiveTexture']['index']) if 'emissiveTexture' in m else WHITE
    lamp = 1.0 if ('lantern' in low or 'bulb' in low or low.startswith('lamp_')) else 0.0
    if 'massing' in low or 'window' in low and sum(emi) > 0:
        lamp = 2.0
    if ex.get('selfLit'):
        lamp = 3.0
    if name.startswith(KIT_NIGHT):
        lamp = 4.0
    if name.startswith('lamp_street-props-upper'):
        lamp = 5.0      # 二楼的窗：白天留一点，夜里五扇亮三扇（顶点色的 a）
    f = p.get('baseColorFactor', [1, 1, 1, 1])
    alpha = m.get('alphaMode', 'OPAQUE')
    plant = (bool(ex.get('plant')) or 'sakura' in low) and 'nobori' not in low
    row = [*f, *emi, ecode[0] * 1000 + ecode[1] if ecode != WHITE else -1,
           code[0] * 1000 + code[1] if code != WHITE else -1, nrm, (1 if ex.get('unlit') else 0) | wrap | (8 if ex.get('baked') else 0) | fold.get(code, 0), lamp,
           p.get('roughnessFactor', 1.0), p.get('metallicFactor', 1.0), m.get('alphaCutoff', 0.5), 1.0 if ex.get('frost') else 0.0]
    # 扫描细节和手绘底纹（three.js 版 light-textures.js、surface-paint.js）：种类*10+每块几米、颜色强度、凹凸强度，再加底纹的砖调、斑驳、砖缝和砖块大小
    detail = ex.get('detail') or {}
    scan, paint = detail.get('scan'), detail.get('surfacePaint') or {}
    block = paint.get('blockM', [1, 1])
    row += [(10 if scan['kind'] == 'stone' else 20) + scan['metresPerTile'], scan['tone'], scan['relief'], block[0]] if scan else [0, 0, 0, block[0]]
    row += [paint.get('tone', 0), paint.get('mottle', 0), paint.get('joint', 0), block[1]]
    if low.startswith('terrain_'):
        cls = 'terrain'
    elif 'glass' in ex or low.startswith('glass'):
        cls = 'glass'
    elif ex.get('wetRoad'):
        cls = 'road'
    elif scan and scan['kind'] == 'stone' and tex:
        cls = 'ground'
    elif alpha == 'BLEND':
        cls = 'blend%d' % int(ex.get('renderOrder') or 0)
    elif ex.get('wire'):
        cls = 'wires'
    elif alpha == 'MASK':
        cls = 'leaf' if plant else 'cut'
    elif plant:
        cls = 'plant'
    else:
        cls = 'double' if m.get('doubleSided') else 'solid'
    if plant and cls == 'plant' and m.get('doubleSided'):
        cls = 'plant2'
    if code != WHITE and alpha != 'OPAQUE':
        see_through.add(code)
    if detail.get('tableEntry') == 'plaster':    # 抹灰墙正对太阳时约 225，留出看得见纹理的余地
        row[:3] = [v * 0.86 for v in row[:3]]
    if 'tactile' in low:    # 盲道别太黄
        row[0] *= 0.95; row[2] *= 1.2
    if 'sakura' in low:     # 导出后偏褐，补回粉色
        row[1] *= 0.87; row[2] *= 0.93
    key = json.dumps([row, cls])
    if key not in param_of:
        param_of[key] = len(params); params.append((row, name, cls))
    return param_of[key], cls


def connected(t, n):
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])
    return connected_components(coo_matrix((np.ones(len(e), 'i1'), (e[:, 0], e[:, 1])), (n, n)), False)


def srgb(c):
    return np.clip(c, 0, None) ** (1 / 2.2)


def read_prim(g, prim, M=None, fresh=False):
    a = prim['attributes']
    pos = g.acc(a['POSITION']).astype('f4')
    nrm = g.acc(a['NORMAL']).astype('f4')
    if M is not None:
        pos = (pos @ M[:3, :3].T + M[:3, 3]).astype('f4')
        nrm = (nrm @ np.linalg.inv(M[:3, :3])).astype('f4')
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
    n = len(pos)
    col = np.ones((n, 4), 'f4')
    if 'COLOR_0' in a:
        c = g.acc(a['COLOR_0']).astype('f4')
        col[:, :c.shape[1]] = c
        col[:, :3] = srgb(col[:, :3])
    uv = g.acc(a['TEXCOORD_0']).astype('f4') if 'TEXCOORD_0' in a else np.zeros((n, 2), 'f4')
    idx = g.acc(prim['indices']).astype('i4').reshape(-1, 3) if 'indices' in prim else np.arange(n, dtype='i4').reshape(-1, 3)
    mid, cls = material(g, prim['material'])
    if params[mid][1] == 'street-lines':     # 白线提到 #f4f4f4，橙线不动
        white = col[:, 2] > 0.8
        col[white, :3] = 0.957
    uv2 = g.acc(a['TEXCOORD_1']).astype('f4') if 'TEXCOORD_1' in a else np.zeros((n, 2), 'f4')
    if 'TEXCOORD_0' in a and not int(params[mid][0][10]) & 6:
        # 平铺贴图的坐标挪回 0 附近，压缩成 16 位后才够细
        _, lab = connected(idx, n)
        lo = np.full((lab.max() + 1, 2), 1e9); np.minimum.at(lo, lab, uv)
        uv = (uv - np.floor(lo[lab])).astype('f4')
    if fresh and params[mid][1].startswith('plant_street-props'):
        uv2[:] = [0, 0.02]
    # three.js 是逆时针为正面，Godot 是顺时针
    return dict(pos=pos, nrm=nrm, col=col, uv=uv, uv2=uv2, mat=np.full(n, mid, 'f4'), idx=idx[:, ::-1].copy()), cls


def components(d):
    """每个三角形所属连通块的外框对角线。"""
    q = np.round(d['pos'] * 500).astype('i8')
    _, w = np.unique(q, axis=0, return_inverse=True)
    w = w.reshape(-1)
    t = w[d['idx']]
    n = int(w.max()) + 1
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])
    k, lab = connected_components(coo_matrix((np.ones(len(e), 'i1'), (e[:, 0], e[:, 1])), (n, n)), False)
    vl = lab[w]
    lo = np.full((k, 3), 1e9); hi = -lo
    np.minimum.at(lo, vl, d['pos']); np.maximum.at(hi, vl, d['pos'])
    return np.linalg.norm(hi - lo, axis=1)[lab[t[:, 0]]], lab[t[:, 0]]


def take(d, tri):
    idx = d['idx'][tri]
    u, inv = np.unique(idx, return_inverse=True)
    return {**{k: v[u] for k, v in d.items() if k != 'idx'}, 'idx': inv.reshape(-1, 3).astype('i4')}


def join(ds):
    off, idx = 0, []
    for d in ds:
        idx.append(d['idx'] + off); off += len(d['pos'])
    r = {k: np.concatenate([d[k] for d in ds]) for k in ds[0] if k != 'idx'}
    r['idx'] = np.concatenate(idx).astype('i4')
    return r


# ---- 风 ----
# 不是植物的面，UV2 放风的数据：x 整数部分是种类，小数部分是相位；y 是幅度。着色器在 shaders/wind.gdshaderinc。
HANG, WIRE, FLAG, CLOTH, SPIN, TREE = 1, 2, 3, 4, 6, 7


def parts_of(d):
    """按位置焊接后的连通块编号（逐顶点）。"""
    _, w = np.unique(np.round(d['pos'] * 500).astype('i8'), axis=0, return_inverse=True)
    w = w.reshape(-1)
    return connected(w[d['idx']], int(w.max()) + 1)[1][w]


def boxes(d, lab):
    n = lab.max() + 1
    lo = np.full((n, 3), 1e9); hi = -lo
    np.minimum.at(lo, lab, d['pos']); np.maximum.at(hi, lab, d['pos'])
    return lo, hi


def wind_wires(d):
    """电线：两头不动，中间荡；短于 3 米的是夹子。"""
    lab = parts_of(d)
    lo, hi = boxes(d, lab)
    size = hi - lo
    wide = size[:, 0] > size[:, 2]
    length = np.hypot(size[:, 0], size[:, 2])
    axis = np.where(wide[lab], 0, 2)
    i = np.arange(len(lab))
    k = (d['pos'][i, axis] - lo[lab, axis]) / np.maximum(size[lab, axis], 1e-3)
    amp = 4 * k * (1 - k) * np.minimum(length[lab], 40) * 0.0065 * (length[lab] > 3)
    d['uv2'] = np.stack([WIRE + (lo[lab, 0] * 0.7 + lo[lab, 2] * 1.3 + length[lab]) % 0.95, amp], 1).astype('f4')


def lantern_groups(prims):
    """纸灯笼的外框，靠在一起的并成一个。"""
    ids = [i for i, p in enumerate(params) if 'paper-lantern' in p[1]]
    lo, hi = [], []
    for d, _ in prims:
        sel = np.isin(d['mat'], ids)
        if sel.any():
            l, h = boxes(d, parts_of(d))
            ok = np.isin(np.arange(len(l)), np.unique(parts_of(d)[sel]))
            lo += list(l[ok]); hi += list(h[ok])
    groups = []
    for l, h in zip(lo, hi):
        for g in groups:
            if (l < g[1] + 0.06).all() and (h > g[0] - 0.06).all():
                g[0] = np.minimum(g[0], l); g[1] = np.maximum(g[1], h)
                break
        else:
            groups.append([l, h])
    return groups


def wind_lanterns(d, groups):
    lab = parts_of(d)
    lo, hi = boxes(d, lab)
    for i, (l, h) in enumerate(groups):
        inside = ((lo > l - 0.05) & (hi < h + np.array([0.05, 0.2, 0.05]))).all(1)[lab]
        d['uv2'][inside, 0] = HANG + i * 0.37 % 0.9
        d['uv2'][inside, 1] = np.maximum(h[1] + 0.2 - d['pos'][inside, 1], 0.001)


def wind_branches(d):
    """两棵大樱花树的枝干和别的木头用同一种材质，按离树根的距离认；摆幅和花冠同一个式子。"""
    bark = np.isin(d['mat'], [i for i, p in enumerate(params) if p[1] == 'static-batched_129'])
    for x, y, z in ((-12.0, 0.2, 7.6), (-8.6, -0.3, -31.3)):
        near = bark & (np.hypot(d['pos'][:, 0] - x, d['pos'][:, 2] - z) < 9)
        t = np.clip((d['pos'][near, 1] - y - 0.22) / 5.78, 0, 1)
        d['uv2'][near] = np.stack([np.full(len(t), TREE), t * t * (3 - 2 * t) * 0.245], 1)


def soft_crowns(d):
    """树冠是一张张小卡片，各朝各的会一片亮一片暗，像纸。改成按附近叶子的疏密求“往外”的方向当法线，
    里面的卡片压深一点，整个树冠就有一团团的体积。"""
    ids = [i for i, p in enumerate(params) if p[1].startswith(('plant_sakura_sprays', 'plant_foliage-sprigs', 'plant_vegetation-garden_2'))]
    sel = np.nonzero(np.isin(d['mat'], ids))[0]
    if not len(sel):
        return
    cell = 0.3
    p = d['pos'][sel]
    key = np.floor(p / 40).astype(int)
    for k in np.unique(key, axis=0):
        i = np.nonzero((key == k).all(1))[0]
        lo = p[i].min(0) - 3
        near = (p > lo).all(1) & (p < p[i].max(0) + 3).all(1)
        g = np.floor((p[near] - lo) / cell).astype(int)
        dim = np.ceil((p[i].max(0) + 3 - lo) / cell).astype(int) + 1
        grid = np.zeros(dim, 'f4'); np.add.at(grid, tuple(g.T), 1)
        wide = gaussian_filter(grid, 0.75 / cell); fine = gaussian_filter(grid, 0.35 / cell)
        at = ((p[i] - lo) / cell - 0.5).T
        out = -np.stack([map_coordinates(x, at, order=1) for x in np.gradient(wide)], 1)
        tight = -np.stack([map_coordinates(x, at, order=1) for x in np.gradient(fine)], 1)
        unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
        n = unit(unit(out) + 0.45 * unit(tight) + np.array([0, 0.25, 0]))
        d['nrm'][sel[i]] = n
        deep = map_coordinates(wide, at, order=1) / np.maximum(map_coordinates(maximum_filter(wide, 5), at, order=1), 1e-6)
        shade = 1.05 - 0.26 * np.clip(deep * 1.4 - 0.4, 0, 1) - 0.07 * (1 - n[:, 1])
        d['col'][sel[i], :3] *= (shade[:, None] ** np.array([0.35, 1.0, 0.75])).astype('f4')


def wind_cloth(d, kind=CLOTH):
    """每块布从自己的上沿往下算。"""
    lab = parts_of(d)
    lo, hi = boxes(d, lab)
    d['uv2'] = np.stack([kind + (lo[lab].sum(1) * 0.77) % 0.9, hi[lab, 1] - d['pos'][:, 1]], 1).astype('f4')


def wind_moving(item, path, d, cls, offset):
    top = path[0]
    tris = len(d['idx'])
    if item == 'flags':
        d['uv2'] = np.stack([FLAG + np.clip(d['uv2'][:, 0], 0, 1) * 0.9, np.clip(d['uv2'][:, 1], 0, 1)], 1).astype('f4')
    elif item == 'laundry':
        wind_cloth(d)
    elif top.startswith('pinwheel'):
        d['uv2'] = np.tile(np.array([[SPIN, 1.0]], 'f4'), (len(d['pos']), 1))
    elif top == 'flower_shop_hanging':
        d['uv2'] = np.stack([np.full(len(d['pos']), HANG + sum(map(ord, path[1])) * 0.37 % 0.9), np.maximum(-(d['pos'][:, 1] + offset[1]), 0.001)], 1).astype('f4')
    elif item == 'shops' and tris == 32:
        wind_cloth(d)
    elif item == 'shops' and tris == 140:
        p = d['pos']
        side = np.abs(p[:, 0]); y = p[:, 1]
        d['uv2'] = np.stack([FLAG + (side - side.min()) / (side.max() - side.min()) * 0.9, (y.max() - y) / (y.max() - y.min())], 1).astype('f4')


blob = open(OUT + 'geometry.bin', 'wb')


def write(d):
    e = {'verts': len(d['pos']), 'tris': len(d['idx']), 'fine': bool(np.abs(d['uv']).max(initial=0) > 6)}
    for k, t in (('pos', 'f4'), ('nrm', 'f4'), ('col', 'f4'), ('uv', 'f4'), ('uv2', 'f4'), ('mat', 'f4'), ('idx', 'i4')):
        b = np.ascontiguousarray(d[k], t).tobytes()
        e[k] = [blob.tell(), len(b)]; blob.write(b)
    return e


manifest = {'static': [], 'props': [], 'moving': [], 'instances': [], 'water': []}
buckets = collections.defaultdict(list)
solid_tris, shell_tris = [], []       # 碰撞、遮挡用
light_tris = []                        # 烘灯光用的遮挡面


def note_solid(d, cls, size, near):
    no_box = np.isin(d['mat'][d['idx'][:, 0]], [i for i, p in enumerate(params) if p[1].startswith(('lamp_street-props', 'plant_street-props', 'street-props-roses', 'street-props-dressing', 'street-props-lamps', 'house-parts', 'lamp_house', 'shrine-wood', 'lamp_shrine'))])
    if cls in ('terrain', 'leaf', 'plant', 'plant2', 'wires', 'blend0', 'blend1', 'blend2', 'blend3'):
        return
    tri = d['pos'][d['idx']]
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2
    if near:
        low = tri[:, :, 1].min(1) < 7.0
        solid_tris.append(tri[low & (size > 0.8) & (area > 1e-4) & ~no_box])
        if cls not in ('glass', 'cut'):
            light_tris.append(tri[size > 0.45])
    if cls == 'solid':
        shell_tris.append(tri[area > 2.0])


DIFF = np.load(OUT + 'diff.npz')


def picked(g, file, tag):
    out = []
    for i, node in enumerate(g.j['nodes']):
        for k, prim in enumerate(g.j['meshes'][node['mesh']]['primitives']):
            key = f'{tag}|{file}|{i}|{k}'
            n = g.j['accessors'][prim['indices']]['count'] // 3
            sel = np.unpackbits(DIFF[key])[:n].astype(bool) if key in DIFF else np.zeros(n, bool)
            if tag == 'cut':
                sel = ~sel
            elif not sel.any():
                continue
            d, cls = read_prim(g, prim, fresh=tag == 'add')     # 旧的先整个读，材质编号才不变
            if sel.any():
                out.append((d if sel.all() else take(d, np.nonzero(sel)[0]), cls))
    return out


def kit_lamps(prims):
    """新灯具（路灯、门灯、石灯笼）的位置，交给 bake_light.py 一起烘。"""
    out = []
    for d, _ in prims:
        name = params[int(d['mat'][0])][1]
        if name.startswith(KIT_NIGHT[1:]):
            lo, hi = boxes(d, parts_of(d)); at = (lo + hi) / 2
            for k in np.unique(np.floor(at / 0.8), axis=0):
                here = (np.floor(at / 0.8) == k).all(1)
                c = np.array(params[int(d['mat'][0])][0][4:7]); street = 'lamp-glass' in name
                p = at[here].mean(0) - [0, 0.25 if street else 0, 0]
                out.append({'material': 'lamp_' + name, 'position': p.tolist(), 'facing': None, 'color': (c / c.max()).tolist(), 'intensity': 1.4 if street else 0.7, 'area': 0.12 if street else 0.03})
    json.dump(out, open(OUT + 'kit-lamps.json', 'w'))
    print('new lamps', len(out))


for part in ('street', 'garden', 'far'):
    g, far = Glb(SRC + part + '.glb'), part == 'far'
    by_cls = collections.defaultdict(list)
    prims = picked(g, part, 'cut')
    for extra in (part, *{'street': ('kit', 'kitfar'), 'far': ('kitfar',)}.get(part, ())):
        prims += [(d, c) for d, c in picked(Glb(NEW + extra + '.glb'), extra, 'add') if extra != 'kitfar' or (part == 'far') == bool(params[int(d['mat'][0])][1].startswith('lamp_massing'))]
    if part == 'street':
        kit_lamps(prims)
    groups = [] if far else lantern_groups(prims)
    for d, cls in prims:
        if cls == 'wires':
            # 街南头最后一根电杆往外的线原来接到街区外，现在外面是海，悬空了：去掉
            lab = parts_of(d); lo, hi = boxes(d, lab)
            loose = (hi[:, 2] > 109) & (lo[:, 0] > -20) & (hi[:, 0] < 25)
            d = take(d, np.nonzero(~loose[lab[d['idx'][:, 0]]])[0])
            if not len(d['idx']):
                continue
            wind_wires(d)
        elif groups and cls in ('solid', 'double', 'cut', 'glass'):
            wind_lanterns(d, groups)
            if cls == 'solid':
                wind_branches(d)
        by_cls[cls].append(d)
    print(part, 'lanterns', len(groups))
    # 路的南头外面是一片没贴图的浅色地，远看是条白带：当作草地，交给地形着色器
    kept = []
    for d in by_cls['solid']:
        south = np.isin(d['mat'][d['idx'][:, 0]], [i for i, p in enumerate(params) if p[1] == 'env-ground']) & (d['pos'][d['idx']][:, :, 2].min(1) > 105)
        if south.any():
            by_cls['terrain'].append(take(d, np.nonzero(south)[0]))
        kept.append(take(d, np.nonzero(~south)[0]) if south.any() else d)
    by_cls['solid'] = [d for d in kept if len(d['idx'])]
    if far:     # 栏杆外是海：那片一直往南抬高的底板去掉，露出岛的岸坡；松树脚下的草坡在 water.gd 里
        ground = [i for i, p in enumerate(params) if p[1] == 'env-ground']
        for c in ('solid', 'terrain'):
            by_cls[c] = [x for x in (take(d, np.nonzero(~(np.isin(d['mat'][d['idx'][:, 0]], ground) & (d['pos'][d['idx']][:, :, 2].mean(1) > 112.6)))[0]) for d in by_cls[c]) if len(x['idx'])]
    for cls, ds in by_cls.items():
        d = join(ds)
        if cls == 'leaf':
            soft_crowns(d)
        size, lab = components(d)
        note_solid(d, cls, size, not far)
        c = d['pos'][d['idx']].mean(1)
        if cls.startswith('blend') or cls in ('wires', 'ground', 'road', 'glass'):
            band = np.zeros(len(c), int)
        elif cls == 'leaf':
            # 花团卡片一半常在，另一半只在近处画
            band = np.where((lab.astype("i8") * 7919 % 97) % 2 == 0, 0, 3)
        elif cls in ('plant', 'plant2'):
            band = np.zeros(len(c), int)
        else:
            band = np.where(size < SMALL, 2, np.where(size < MEDIUM, 1, 0))
        for b in np.unique(band):
            step = CELL_FAR if far else (CELL_SMALL if b == 2 and cls == 'solid' else CELL)
            sel = np.nonzero(band == b)[0]
            cell = np.floor(c[sel][:, [0, 2]] / step).astype(int)
            if far:         # 山和远处的城区切大块
                away = np.abs(c[sel][:, [0, 2]]).max(1) > 300
                cell[away] = np.floor(c[sel][away][:, [0, 2]] / 1600).astype(int) + 1000
            uc, inv = np.unique(cell, axis=0, return_inverse=True)
            for k, (cx, cz) in enumerate(uc):
                buckets[(part, cls, int(b), int(cx), int(cz), step)].append(take(d, sel[inv.reshape(-1) == k]))
    print(part, {k: sum(len(x['idx']) for x in v) for k, v in by_cls.items()})

for (part, cls, band, cx, cz, step), ds in sorted(buckets.items()):
    manifest['static'].append({'name': f'{part}_{cls}_{band}_{cx}_{cz}', 'part': part, 'cls': cls, 'band': band, 'surface': write(join(ds))})
buckets.clear()


def surfaces(prims):
    s = collections.defaultdict(list)
    for d, cls in prims:
        s[cls].append(d)
    return {c: join(v) for c, v in s.items()}


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], 'f8').reshape(4, 4).T
    M = np.eye(4)
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0])
    return M


# 小物件：一件一个节点，名字照旧，换模型时按名字隐藏
g = Glb(SRC + 'props.glb')
child = {c for n in g.j['nodes'] for c in n.get('children', [])}
for i, n in enumerate(g.j['nodes']):
    if i in child:
        continue
    M, prims = node_matrix(n), []
    for k in ([i] if 'mesh' in n else []) + n.get('children', []):
        L = node_matrix(g.j['nodes'][k]) if k != i else np.eye(4)
        for prim in g.j['meshes'][g.j['nodes'][k]['mesh']]['primitives']:
            prims.append(read_prim(g, prim, L))
    if not prims:
        continue
    s = surfaces(prims)
    lo = np.min([d['pos'].min(0) for d in s.values()], 0); hi = np.max([d['pos'].max(0) for d in s.values()], 0)
    for cls, d in s.items():
        w = {**d, 'pos': (d['pos'] @ M[:3, :3].T + M[:3, 3]).astype('f4')}
        note_solid(w, cls, np.full(len(w['idx']), 1.0 if np.linalg.norm(hi - lo) > 0.5 else 0.0), True)
    manifest['props'].append({'name': n['name'], 'matrix': M[:3].T.reshape(-1).tolist(), 'size': float(np.linalg.norm(hi - lo)), 'surfaces': {c: write(d) for c, d in s.items()}})

# ---- 新模型的碰撞盒 ----
PLACES = json.load(open(NEW + 'kit-places.json'))
SHIFT = np.array([5.6, 0, 17.4])        # 车站坐标 -> 街角原点
GROUND = json.load(open(SRC + 'scene.json'))['recentreOffset']


def add_box(M, lo, hi):
    c = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])], 'f8') @ M[:3, :3].T + M[:3, 3]
    f = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    solid_tris.append(c[f].astype('f4'))


def upright(x, y, z, turn=0.0):
    M = np.eye(4); M[:3, :3] = [[np.cos(turn), 0, np.sin(turn)], [0, 1, 0], [-np.sin(turn), 0, np.cos(turn)]]; M[:3, 3] = np.array([x, y, z]) - SHIFT
    return M


for p in PLACES['house'] + PLACES['shrine']:
    M = np.array(p['matrix'], 'f8').reshape(4, 4).T; M[:3, 3] -= SHIFT
    for lo, hi in {'porch-a': [([-1.05, 0, 0], [1.05, 0.26, 0.82]), ([-1.05, 0, 0], [1.05, 0.13, 1.1])], 'porch-b': [([-0.94, 0, 0], [0.94, 0.26, 0.82]), ([-0.94, 0, 0], [0.94, 0.13, 1.1])],
                   'gatepost-a': [([-0.23, 0, -0.2], [0.23, 1.4, 0.2])], 'gatepost-b': [([-0.26, 0, -0.2], [0.26, 1.4, 0.2])], 'gate-a': [([-0.45, 0, -0.05], [0.45, 1.15, 0.05])],
                   'wall-block': [([-1, 0, -0.06], [1, 1.1, 0.06])], 'wall-tile': [([-1, 0, -0.06], [1, 1.1, 0.06])],
                   'shrine-torii': [([-1.2, 0, -0.15], [-0.9, 2.6, 0.15]), ([0.9, 0, -0.15], [1.2, 2.6, 0.15])], 'shrine-lantern': [([-0.35, 0, -0.35], [0.35, 1.7, 0.35])],
                   'shrine-fox-key': [([-0.26, 0, -0.26], [0.26, 1.5, 0.26])], 'shrine-fox-jewel': [([-0.26, 0, -0.26], [0.26, 1.5, 0.26])], 'shrine-basin': [([-0.5, 0, -0.31], [0.5, 0.75, 0.31])],
                   'shrine-hokora': [([-0.95, 0, -0.75], [0.95, 2.0, 0.75])], 'shrine-saisen': [([-0.33, 0, -0.21], [0.33, 0.42, 0.21])]}[p['node']]:
        add_box(M, lo, hi)
for p in PLACES['dressing']:
    x, y, z, w = p['quaternion']; M = np.eye(4); q = {'translation': (np.array(p['position']) - GROUND).tolist(), 'rotation': p['quaternion']}
    size = {'cycle-teal': (0.9, 0.95, 0.25), 'cycle-cherry': (0.9, 0.95, 0.25), 'recycling': (0.71, 0.86, 0.24), 'barrel': (0.3, 0.68, 0.3), 'beer-crate': (0.26, 0.35, 0.18), 'board-0': (0.3, 1.0, 0.26), 'streetlamp': (0.1, 5.0, 0.1)}.get(p['node'])
    if size:
        add_box(node_matrix(q), (-size[0], 0, -size[2]), size)

# ---- 树：樱花、常绿树 ----
# 近处的一棵一个节点，细的和简的（-lod1）按距离换；远处的只要简的，按格子合并。歪斜和被房子、铁路切掉的花照 three.js 版 lab-sakura.js 算。
trees = {'near': [], 'far': [], 'kinds': {}}
LEAN = lambda y, h: np.maximum(0, (y - 1) / h) ** 1.3 * 1.25


def coverage(png, cut, name):
    """自己做缩小图：每一级把透明度提一点，留下的叶子面积和原图一样多，远处的树才不会变稀。"""
    im = np.array(bleed(png.convert('RGBA'))).astype('f4') / 255
    im[..., :3] **= 2.2
    want, out, size = (im[..., 3] > cut).mean(), [], im.shape[0]
    while True:
        a = im[..., 3]; lo, hi = 0.3, 8.0
        for _ in range(18):
            k = (lo + hi) / 2
            lo, hi = (k, hi) if (np.clip(a * k, 0, 1) > cut).mean() < want else (lo, k)
        k = 1.0 if not out else (lo + hi) / 2
        out.append((np.concatenate([im[..., :3] ** (1 / 2.2), np.clip(a * k, 0, 1)[..., None]], -1) * 255 + 0.5).astype('u1').tobytes())
        if im.shape[0] == 1:
            break
        im = im.reshape(im.shape[0] // 2, 2, im.shape[1] // 2, 2, 4).mean((1, 3))
    open(OUT + name + '.bin', 'wb').write(b''.join(out)); trees['kinds'][name] = size


def bleed(im):
    """透明处填上最近的颜色，缩小后边缘才不会发黑。"""
    a = np.array(im); clear = a[..., 3] < 128
    if clear.any() and not clear.all():
        at = distance_transform_edt(clear, return_distances=False, return_indices=True)
        a[..., :3] = a[at[0], at[1], :3]
    return Image.fromarray(a)


class Trees(Glb):
    def __init__(self, folder, kind):
        super().__init__(f'{MODELS}{folder}/{folder}.glb'); self.kind = kind
        for t in self.j['textures']:
            t.setdefault('sampler', 0)
        self.j.setdefault('samplers', [{}])
        leaf = next(m for m in self.j['materials'] if m.get('alphaMode') == 'MASK')
        src = self.j['textures'][leaf['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
        if kind not in trees['kinds']:
            coverage(Image.open(io.BytesIO(self.view(self.j['images'][src]['bufferView'])[0])), 0.42, kind)

    def parts(self, name):
        root = next(n for n in self.j['nodes'] if n.get('name') == name)
        out = {}
        for c in root['children']:
            n = self.j['nodes'][c]
            for p in self.j['meshes'][n['mesh']]['primitives']:
                leaf = self.j['materials'][p['material']].get('alphaMode') == 'MASK'
                if leaf:
                    a = p['attributes']; k = self.j['accessors'][a['POSITION']]['count']
                    d = dict(pos=self.acc(a['POSITION']).astype('f4'), nrm=self.acc(a['NORMAL']).astype('f4'), col=np.ones((k, 4), 'f4'), uv=self.acc(a['TEXCOORD_0']).astype('f4'),
                             uv2=np.stack([np.zeros(k), self.acc(a['TEXCOORD_1'])[:, 0]], 1).astype('f4'), mat=np.zeros(k, 'f4'), idx=self.acc(p['indices']).astype('i4').reshape(-1, 3)[:, ::-1].copy())
                    d['col'][:, :3] = srgb(self.acc(a['COLOR_0'])[:, :3].astype('f4'))
                else:
                    d, _ = read_prim(self, p)
                out['leaf' if leaf else 'solid'] = d
        return out


def stand(d, turn, wide, tall, lean=(0, 0), height=1.0, cut=None, reach=0.245):
    """摆正一棵：转、缩放、往外歪，切掉伸进房子的花。结果仍以树根为原点。"""
    c, s = np.cos(turn), np.sin(turn); R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); S = np.array([wide, tall, wide])
    if cut is not None and len(cut):
        d = take(d, np.setdiff1d(np.arange(len(d['idx'])), cut))
    p = (d['pos'] * S) @ R.T; n = (d['nrm'] / S) @ R.T
    if lean[0] or lean[1]:
        t = LEAN(p[:, 1], height); p[:, 0] += lean[0] * t; p[:, 2] += lean[1] * t
    uv2 = d['uv2'].copy(); uv2[:, 1] *= reach
    return {**d, 'pos': p.astype('f4'), 'nrm': (n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)).astype('f4'), 'uv2': uv2}


SAKURA = [Trees('sakura', 'petal'), Trees('other-sakura', 'petal')]
merged = collections.defaultdict(list)
for t in PLACES['trees']:
    base = t['node'].replace('-lod1', ''); g = SAKURA[0] if base in ('sakura-street', 'sakura-plaza') else SAKURA[1]
    at = np.array([t['x'], t['y'], t['z']]) - SHIFT
    lods = {}
    for tail, cut in (('', t['cut']), ('-lod1', t['cutLod'])):
        if tail == '' and t['node'].endswith('-lod1'):
            continue
        q = g.parts(base + tail)
        lods[tail] = {k: stand(d, t['turn'], t['wide'], t['tall'], t['offset'], t['height'], cut if k == 'leaf' else None) for k, d in q.items()}
    if '' in lods:
        trees['near'].append({'name': 'sakura_' + t['id'], 'at': at.tolist(), 'kind': 'petal', 'size': float(t['height']), 'lods': [{k: write(d) for k, d in lods[x].items() if len(d['idx'])} for x in ('', '-lod1')]})
        r = {'plaza': 0.5, 'w3': 0.36}.get(t['id'], 0.16 if t['kind'] == 'young' else 0.24)
        add_box(upright(t['x'], t['y'], t['z']), (-r, -0.2, -r), (r, 2.2, r))
    else:
        for k, d in lods['-lod1'].items():
            merged[(k, 'petal', *(int(v) for v in np.floor(at[[0, 2]] / CELL_FAR)))].append({**d, 'pos': (d['pos'] + at).astype('f4')})
green = Trees('evergreen', 'sprig')
for i, t in enumerate(PLACES['greens']):
    at = np.array([t['x'], t['y'], t['z']]) - SHIFT
    trees['near'].append({'name': f"green_{i}_{t['node'].split('-', 1)[1]}", 'at': at.tolist(), 'kind': 'sprig', 'size': 3.0 * t['scale'],
                          'lods': [{k: write(stand(d, t['turn'], t['scale'], t['scale'], reach=0.12)) for k, d in green.parts(t['node'] + x).items()} for x in ('', '-lod1')]})
    r = 0.4 if 'shrub' in t['node'] else 0.16
    add_box(upright(t['x'], t['y'], t['z']), (-r, -0.2, -r), (r, 0.7 if 'shrub' in t['node'] else 1.9, r))
for (k, kind, cx, cz), ds in sorted(merged.items()):
    trees['far'].append({'name': f'{kind}_{k}_{cx}_{cz}', 'part': k, 'kind': kind, 'surface': write(join(ds))})
manifest['trees'] = trees
print('trees near', len(trees['near']), 'far cells', len(trees['far']))

# 住宅夜里亮着的窗：贴着原来的窗画一层加光的房间图（three.js 版 lab-homes.js）
h = PLACES['homes']; pos = np.array(h['position'], 'f4').reshape(-1, 3) - SHIFT; uv = np.array(h['uv'], 'f4').reshape(-1, 2)
uv[:, 1] = 1 - uv[:, 1] if h['flipY'] else uv[:, 1]
col = np.ones((len(pos), 4), 'f4'); col[:, :3] = srgb(np.array(h['color'], 'f4').reshape(-1, 3)) / 1.15
manifest['homes'] = write(dict(pos=pos.astype('f4'), nrm=np.tile(np.array([[0, 1, 0]], 'f4'), (len(pos), 1)), col=np.clip(col, 0, 1), uv=uv, uv2=np.zeros_like(uv), mat=np.zeros(len(pos), 'f4'), idx=np.array(h['index'], 'i4').reshape(-1, 3)[:, ::-1]))
Image.open(NEW + 'home-atlas.png').convert('RGB').save(OUT + 'home-atlas.png')

# 会动的东西：保留节点层级，之后接动画
for item in ('crossing', 'station_plaza', 'shops', 'laundry', 'flags', 'trains', 'koi'):
    g = Glb(SRC + f'moving/{item}.glb')

    def walk(i, path=(), offset=np.zeros(3)):
        n = g.j['nodes'][i]
        path = path + (n.get('name', ''),)
        # 吊着的东西，支点是父节点（第二层）的原点
        offset = offset + node_matrix(n)[:3, 3] if len(path) > 2 else np.zeros(3)
        e = {'name': n.get('name', f'n{i}'), 'matrix': node_matrix(n)[:3].T.reshape(-1).tolist()}
        if 'mesh' in n:
            prims = [read_prim(g, p) for p in g.j['meshes'][n['mesh']]['primitives']]
            for d, c in prims:
                wind_moving(item, path, d, c, offset)
            e['surfaces'] = {c: write(d) for c, d in surfaces(prims).items()}
        e['children'] = [walk(c, path, offset) for c in n.get('children', [])]
        return e
    manifest['moving'].append({'name': item, 'children': [walk(i) for i in g.j['scenes'][0]['nodes']]})

# 成批的草、石子、轨枕：相同的原型合并，按格子切
sets = json.load(open(NEW + 'instances.json'))['sets']      # 远处的树比旧导出多几棵：挡着的老樱花没了
proto, rows = {}, collections.defaultdict(list)
for s in sets:
    g = Glb(NEW + s['file'])
    prims = []
    for n in g.j['nodes']:
        if 'mesh' in n:
            prims += [read_prim(g, p, node_matrix(n)) for p in g.j['meshes'][n['mesh']]['primitives']]
    sf = surfaces(prims)
    h = hashlib.md5(b''.join(c.encode() + d['pos'].tobytes() + d['uv'].tobytes() + d['mat'].tobytes() + d['col'].tobytes() for c, d in sorted(sf.items()))).hexdigest()
    T = np.array(s['transforms'], 'f4')
    C = srgb(np.array(s['colours'], 'f4')) if s['colours'] else np.ones((len(T), 3), 'f4')
    if h not in proto:
        proto[h] = {'name': s['name'], 'sway': s['sway'], 'shadow': s['castShadow'] and s['height'] > 0.5, 'height': s['height'], 'surfaces': {c: write(d) for c, d in sf.items()}, 'cells': []}
    inside = (T[:, 9] > -67.6) & (T[:, 9] < 56.4) & (T[:, 11] > -77.4) & (T[:, 11] < 112.6)
    step = np.where(inside, CELL, CELL_FAR)
    for t, c, i, st in zip(T, C, inside, step):
        rows[(h, bool(i), int(np.floor(t[9] / st)), int(np.floor(t[11] / st)))].append(np.concatenate([t, c]))
for (h, i, cx, cz), r in sorted(rows.items()):
    b = np.array(r, 'f4').tobytes()
    proto[h]['cells'].append({'cell': f'{cx}_{cz}', 'near': i, 'count': len(r), 'rows': [blob.tell(), len(b)]}); blob.write(b)
manifest['instances'] = list(proto.values())

# 水面单独放，等以后的水面模拟
g = Glb(SRC + 'water.glb')
for n in g.j['nodes']:
    p = g.j['meshes'][n['mesh']]['primitives'][0]
    pos, nrm = g.acc(p['attributes']['POSITION']).astype('f4'), g.acc(p['attributes']['NORMAL']).astype('f4')
    z = np.zeros((len(pos), 2), 'f4')
    idx = g.acc(p['indices']).astype('i4').reshape(-1, 3) if 'indices' in p else np.arange(len(pos), dtype='i4').reshape(-1, 3)
    extra = {k: g.acc(a).astype('f4') for k, a in p['attributes'].items() if k.startswith('_')}
    e = write(dict(pos=pos, nrm=nrm, col=np.ones((len(pos), 4), 'f4'), uv=extra.get('_ADIR', z)[:, :2], uv2=z, mat=np.zeros(len(pos), 'f4'), idx=idx[:, ::-1]))
    flow = extra.get('_AFLOW', extra.get('_AFALL'))
    if flow is not None:
        b = flow.tobytes(); e['flow'] = [blob.tell(), len(b)]; blob.write(b)
    manifest['water'].append({'name': n['name'], 'surface': e})

# 碰撞：顶点按 3 厘米归并，丢掉退化面和重复面
tri = np.concatenate(solid_tris)
q = np.round(tri / 0.03).astype('i4')
bad = (q[:, 0] == q[:, 1]).all(1) | (q[:, 1] == q[:, 2]).all(1) | (q[:, 0] == q[:, 2]).all(1)
q = q[~bad]
_, keep = np.unique(np.sort(q.view([('', 'i4')] * 3).reshape(-1, 3), axis=1).view('i4').reshape(len(q), 9), axis=0, return_index=True)
tri = (q[np.sort(keep)] * 0.03).astype('f4')
c = np.floor(tri.mean(1)[:, [0, 2]] / CELL).astype(int)
manifest['collision'] = []
for cell in np.unique(c, axis=0):
    b = tri[(c == cell).all(1)].tobytes(); manifest['collision'].append([blob.tell(), len(b)]); blob.write(b)
shell = np.concatenate(shell_tris).astype('f4')
near = (np.abs(shell.mean(1)[:, 0] + 5) < 140) & (np.abs(shell.mean(1)[:, 2] - 17) < 170)
b = shell[near].tobytes(); manifest['occluder'] = [blob.tell(), len(b)]; blob.write(b)
np.save(OUT + 'light_tris.npy', np.concatenate(light_tris))
print('collision tris', len(tri), 'occluder tris', int(near.sum()))

table = np.array([r for r, _, _ in params], 'f4').reshape(-1, 6, 4).transpose(1, 0, 2)
open(OUT + 'params.bin', 'wb').write(table.tobytes())
manifest['koi'] = int(next(r[8] for r, n, _ in params if n == 'garden-koi'))
manifest['params'] = {'count': len(params), 'names': [n for _, n, _ in params], 'classes': [c for _, _, c in params]}
os.makedirs(OUT + 'tex', exist_ok=True)
for f in os.listdir(OUT + 'tex'):
    os.remove(OUT + 'tex/' + f)
for s in SIZES:
    for i, im in enumerate(layers[s]):
        if (SIZES.index(s), i) in see_through:
            im = bleed(im)
        im.save(OUT + f'tex/{s}_{i:03d}.png', compress_level=1)
for i, im in enumerate(normals):
    im.save(OUT + f'tex/normal_{i:03d}.png', compress_level=1)
manifest['textures'] = {str(s): len(layers[s]) for s in SIZES} | {'normal': len(normals)}
json.dump(manifest, open(OUT + 'manifest.json', 'w'))
print('materials', len(params), 'static meshes', len(manifest['static']), 'textures', manifest['textures'], 'instance cells', len(rows), 'protos', len(proto), 'blob MB', blob.tell() >> 20)
print(collections.Counter((e['part'], e['cls'], e['band']) for e in manifest['static']))

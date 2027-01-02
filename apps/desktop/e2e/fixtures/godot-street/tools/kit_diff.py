"""比较新旧两份 three.js 导出：旧模型的哪些三角形在新版里没了、新版多出了哪些，写成 build/diff.npz 给 pack.py 用。
这样换模型不用手抄位置，也不会新旧叠在一起。用法: python3 -I tools/kit_diff.py <旧 out-street> <新 out-street2>"""
import json, os, struct, sys
import numpy as np
from scipy.spatial import cKDTree
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build') + '/'
CT = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1'}


def prims(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); o = 20 + n + 8

    def acc(i, k):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = np.dtype(CT[a['componentType']])
        assert v.get('byteStride') in (None, k * t.itemsize)
        return np.frombuffer(b, t, a['count'] * k, o + v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, k)
    for i, node in enumerate(j['nodes']):
        for k, p in enumerate(j['meshes'][node['mesh']]['primitives']):
            t = acc(p['attributes']['POSITION'], 3)[acc(p['indices'], 1).reshape(-1, 3).astype(int)]
            edge = sum(np.linalg.norm(t[:, x] - t[:, y], axis=1) for x, y in ((0, 1), (1, 2), (2, 0)))
            yield i, k, j['materials'][p['material']]['name'], np.concatenate([t.mean(1), edge[:, None] / 2], 1).astype('f4')


old = {(f, i, k): (m, q) for f in ('street', 'garden', 'far') for i, k, m, q in prims(f'{sys.argv[1]}/{f}.glb')}
new = {(f, i, k): (m, q) for f in ('street', 'garden', 'far', 'kit', 'kitfar') for i, k, m, q in prims(f'{sys.argv[2]}/{f}.glb')}
# 这些不跟着变：电线和接触网、远处看不看得见的差别、已经由 kits.gd 换掉的小货车
KEEP = ('wires', 'static-batched_14', 'town-st-lgutter', 'weathering-decals')
SKIP = KEEP + ('street-props-van', 'lab-van-print', 'town_plain', 'plain_paint', 'plain_7', 'houses-far', 'static-batched_2', 'static-batched_3')
WHOLE = ('plant_plain', 'plant_foliage-sprigs')     # 灌木团块的颜色也变了（外面撒了叶片，里面压暗），整个换成新版的
VANS = np.array([[-4.55, -6.0], [-4.35, 55.2]])
res = {}
for mine, other, tag in ((old, new, 'cut'), (new, old, 'add')):
    tree = cKDTree(np.concatenate([q for _, q in other.values()]))
    total = {}
    for (f, i, k), (m, q) in mine.items():
        gone = ~np.isfinite(tree.query(q, distance_upper_bound=0.004, workers=-1)[0])
        if f == 'garden' or m in (KEEP if tag == 'cut' else SKIP):
            gone[:] = False
        elif m in WHOLE or f.startswith('kit'):
            gone[:] = True
        elif tag == 'add' and m == 'glass_clear':
            gone &= np.hypot(q[:, None, 0] - VANS[:, 0], q[:, None, 2] - VANS[:, 1]).min(1) > 3
        if gone.any():
            res[f'{tag}|{f}|{i}|{k}'] = np.packbits(gone); total[f, m] = total.get((f, m), 0) + int(gone.sum())
    print(tag, sorted(total.items(), key=lambda x: -x[1]))
np.savez(OUT + 'diff.npz', **res)

"""新模型摆哪里。坐标默认是车站坐标（three.js 版的），dress.py 换算；带 K 的函数都在 dress.py。"""
import json, math, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
SITE = json.load(open(HERE + 'site.json'))['rows']
PI = math.pi
where = ''


def install(K):
    global where
    for step in (cars, plaza, shrine, bikes, yards, roofs, walls, sides, goods, pots, garden, weeds, hills, hedges, interiors, mountain):
        where = step.__name__; step(K)


# ---- 停着的车 ----
CARS = [('cars', 'taxi', 'vehicle_taxi_41__147_41', -6.2, -3.4, PI / 2), ('cars', 'kei-car', 'vehicle_keiCar_40__147_40', 22.0, -0.3, -PI / 2), ('hatchback', 'hatchback', 'vehicle_compact_42__147_42', -10.6, -53.2, 0)]


def cars(K):
    kits = {}
    for file, node, old, x, z, turn in CARS:
        kit = kits.setdefault(file, K.Kit('cars', file, level=True))
        y = K.props[old]['matrix'][10]; M = K.at_station(x, y, z, turn); surf = {}
        parts = kit.parts(node)
        if node == 'taxi':      # 车顶灯箱天黑才亮，前灯不亮
            lit = K.param('car-sign', 'solid', rough=0.6, emit=(1.0, 0.84, 0.6), lamp=4); head = K.param('lamp-head', 'solid')
            for _, d in parts:
                d['mat'][(d['mat'] == head) & (d['pos'][:, 1] > 1.2)] = lit
        solid = next(d for c, d in parts if c == 'solid'); world = K.move(solid, M)
        decals = [(c, K.snap(d, world)) for c, d in K.prop_decals(old)]
        if node == 'taxi':      # 车身字压在腰线上看不清，垫一块奶白底
            cream = K.param('car-plate', 'solid', rough=0.5, color=(0.97, 0.94, 0.88, 1))
            for c, d in list(decals):
                size = np.sort(np.ptp(d['pos'], axis=0))[::-1]
                if abs(size[0] - 0.85) < 0.08 and len(d['pos']) <= 6:
                    q = {k: np.array(v) for k, v in d.items()}; mid = q['pos'].mean(0); q['pos'] = mid + (q['pos'] - mid) * 1.08 - K.facing(d) * 0.003
                    q['mat'][:] = cream; decals.append(('solid', q))
        print(node, 'decals', len(decals)); K.drop_prop(old)
        for c, d in parts:
            surf.setdefault(c, []).append(d)
        for c, d in decals:
            surf.setdefault(c, []).append(K.move(d, np.linalg.inv(M)))
        K.props['car_' + node] = {'name': 'car_' + node, 'matrix': M[:3].T.reshape(-1).tolist(), 'size': 4.5, 'surfaces': {c: K.write(K.join(v)) for c, v in surf.items()}}
        K.covered.append(world['pos'][world['idx']])


# ---- 站前广场 ----
FURNITURE = {'37_2': ('map-board', 1.6, -19.2, 0), '37_3': ('tourist-board', 11.2, -18.9, -0.35), '37_4': ('notice-board', 24.95, -19.6, -PI / 2), '37_5': ('bus-stop', 8.0, -5.9, 0), '37_6': ('bus-shelter', 10.5, -7.2, 0),
             '37_7': ('taxi-sign', -6.0, -5.9, 0), '37_9': ('phone-booth', 14.3, -17.6, -PI / 2), '37_43': ('clock', 6.4, -14.6, 0)}


def plaza(K):
    kit = K.Kit('plaza'); hands = lambda node, r, c: node.startswith('hand')
    for no, (node, x, z, turn) in FURNITURE.items():
        old = 'plaza_furniture__' + no; M = K.at_station(x, K.props[old]['matrix'][10], z, turn)
        parts = kit.parts(node, skip=hands); world = K.join([K.move(d, M) for c, d in parts if c != 'glass'])
        for c, d in K.prop_decals(old):
            K.put([(c, K.snap(d, world, lift=0.004, reach=0.08))], np.eye(4), band=1)
        K.drop_prop(old); K.put(parts, M, band=1, shade=True)
    for i in range(15, 37):     # 矮柱和拉链子的柱
        old = f'plaza_bollard__37_{i}'; e = K.props[old]; M = np.eye(4); M[:3] = np.array(e['matrix']).reshape(4, 3).T
        K.drop_prop(old); K.put(kit.parts('bollard' if i < 24 else 'chain-post'), M, band=1)
    for z in (-10.0, -14.5):    # 自行车架
        M = K.at_station(0, 0, z); K.cut(M, [16.05, -0.02, -1.0], [25.45, 0.45, -0.24], cls=['solid'], keep=lambda tex, n, size, c, cls: tex)
        for i in range(12):
            K.put(kit.parts('bike-rack'), K.at_station(16.5 + 0.75 * i, 0, z), band=1)


# ---- 稻荷神社 ----
def shrine(K):
    kit = K.Kit('shrine-wood')
    F = np.array([0.074, 0, 0.997, 0, 0, 1, 0, 0, -0.997, 0, 0.074, 0, 7.043, 1.599, 51.695, 1]).reshape(4, 4).T; F[:3, 3] -= K.SHIFT
    F = F @ K.T(-0.4, 0, 1.3); print_face = lambda tex, n, size, c, cls: tex and n == 2
    J = F @ K.T(3.3, 0, -8.0, -PI / 2)
    offering = lambda tex, n, size, c, cls: tex and n == 2 or c[2] > 0.2 and c[1] < 0.5 and max(size) < 0.15 or abs(c[0]) > 0.64 and c[2] > 0.2 and max(size[0], size[2]) < 0.06 and c[1] < 0.8
    K.cut(J, [-1.05, -0.02, -0.75], [1.05, 2.15, 0.75], keep=offering); K.put(kit.parts('jizo-shelter'), J, band=1, shade=True)
    E = F @ K.T(-3.25, 0, -9.7, PI / 2)
    K.cut(E, [-0.98, -0.02, -0.4], [0.98, 2.15, 0.4], keep=lambda tex, n, size, c, cls: tex and n == 2 or np.linalg.norm(size) < 0.24 and c[1] > 0.5 and c[1] < 1.56)
    K.put(kit.parts('ema-rack', skip=lambda node, r, c: (r, c) == (1, 4)), E, band=1)
    N = F @ K.T(-3.0, 0, -1.38, 0.06)
    K.cut(N, [-0.85, -0.02, -0.25], [0.85, 2.0, 0.27], keep=print_face); K.put(kit.parts('notice-board'), N, band=1)
    P = F @ K.T(-1.0, 0.035, -0.76)
    K.cut(P, [-0.24, -0.01, -0.24], [0.24, 1.6, 0.24], keep=print_face); K.put(kit.parts('name-pillar'), P, band=1)
    for a, b, n, sa, sb in (((-4.04, -0.76), (-1.13, -0.76), 3, 0, 1), ((1.9, -0.76), (4.04, -0.76), 2, 1, 0), ((-4.04, -0.76), (-4.04, -13.79), 13, 1, 0), ((4.04, -0.76), (4.04, -13.79), 13, 1, 0), ((-4.04, -13.79), (4.04, -13.79), 8, 1, 1)):
        dx, dz = b[0] - a[0], b[1] - a[1]; length = math.hypot(dx, dz); turn = math.atan2(dx, dz); S = F @ K.T(a[0], 0.035, a[1], turn)
        K.cut(S, [-0.09, -0.01, -0.09 if not sa else 0.0 - 0.03], [0.09, 0.72, length + 0.09], keep=print_face)
        for i in range(n + 1):
            if not (i == 0 and sa or i == n and sb):
                K.put(kit.parts('fence-post'), S @ K.T(0, 0, length * i / n), band=1)
            if i < n:
                K.put(kit.parts('fence-rail'), S @ K.T(0, 0, length * (i + 0.5) / n, s=(1, 1, length / n)), band=1)


# ---- 自行车 ----
FRAMES = {'city-bike-a': ((2, 0), ['#48867a', '#3d4f74', '#8f9aa0', '#c9b98f', '#7a3540']), 'city-bike-b': ((1, 0), ['#af4743', '#4c6a8c', '#6b7d52'])}


def bikes(K):
    kit = K.Kit('bikes'); n = 0
    for name in [k for k in K.props if k.startswith('vehicle_bicycle_')]:
        e = K.props[name]; p = np.concatenate([K.read(s)['pos'] for s in e['surfaces'].values()]); xz = p[:, [0, 2]]
        a = np.linalg.eigh(np.cov(xz.T))[1][:, 1]; top = p[:, 1] > 0.88 * p[:, 1].max(); a = a * np.sign((xz[top] @ a).mean() - (xz @ a).mean())
        seat = p[:, 1].max() > 1.25; node = 'city-bike-b' if seat else 'city-bike-a'; cell, paint = FRAMES[node]; k = n % len(paint); n += 1
        M = K.T(*e['matrix'][9:12], math.atan2(a[0], a[1]))
        K.scatter(f'{node}-{k}', kit.parts(node, recolor={cell: paint[k]}), M, shadow=True, height=1.1); K.drop_prop(name)


# ---- 院子里的东西 ----
# 水景园那块地上原来有一座房子，three.js 里拆了，摆放记录还在：不跳过的话，空调、电表会悬在园子里
near = lambda M: abs(M[0, 3]) < 42 and -43 < M[2, 3] < 114 and not (1.5 < M[0, 3] < 14 and 4.5 < M[2, 3] < 13.2)


def yards(K):
    street, yard, pots = K.Kit('street-bits'), K.Kit('yard-bits'), K.Kit('pots')
    for r in SITE:
        k = r['k']
        if k[:2] not in ('h.', 'a.', 'b.') or r.get('hid'):
            continue
        F = K.station(r); a = r['a']; k2 = k[2:]
        if not near(F):
            continue
        if k2 == 'acUnit':
            opt = {}
            if k[0] == 'h':
                u, y, z, to = a[0], a[1], a[2], a[3] or 0; M = F @ K.T(u, y, z); s = (1, 1, 1)
                K.cut(M, [-0.5, -0.03, -z - 0.03], [0.5, 0.75, 0.25]); K.cut(F @ K.T(u + 0.32, 0, 0), [-0.12, y + 0.35, -0.03], [0.12, max(to, y) + 0.35, z])
                if to - y > 1.3:
                    K.box(F, 0.1, to - y - 1.3, 0.08, u + 0.32, y + 1.3, 0.04, '#dcd8cc')
            else:
                u, y, z, ry = a[:4]; opt = a[4] if k[0] == 'a' and len(a) > 4 and a[4] else {}; w, h, dp = opt.get('w', 0.78), opt.get('h', 0.56), opt.get('d', 0.29)
                M = F @ K.T(u, y, z, ry); duct = opt.get('ductH', 1.4) if k[0] == 'a' and opt.get('duct') is not False else 0.6
                K.cut(M, [-w / 2 - 0.15, -0.03, -dp / 2 - 0.16], [w / 2 + 0.16, h + duct + 0.4, dp / 2 + 0.08]); s = (w / 0.8, h / 0.56, dp / 0.29)
            K.put(street.parts('ac-unit'), M @ K.T(0, 0, 0, s=s), band=1)
        elif k == 'h.gasMeter':
            u, y, g0 = a[:3]; K.cut(F @ K.T(u, 0, 0), [-0.2, g0 - 0.08, -0.03], [0.2, y + 0.45, 0.25])
            K.put(street.parts('gas-meter'), F @ K.T(u, y - 0.4, 0), band=2); K.box(F, 0.035, y - 0.36 - g0, 0.035, u - 0.08, g0 - 0.05, 0.1, '#d6c06a')
        elif k == 'h.propane':
            u, g0 = a[:2]; K.cut(F @ K.T(u, g0, 0), [-0.52, -0.05, -0.03], [0.52, 1.5, 0.55]); K.put(yard.parts('propane'), F @ K.T(u, g0, 0), band=1)
        elif k == 'h.waterHeater':
            u, y = a[:2]; K.cut(F @ K.T(u, y, 0), [-0.28, -0.85, -0.03], [0.28, 0.35, 0.3]); K.put(yard.parts('heater'), F @ K.T(u, y, 0), band=1)
        elif k == 'h.dish':
            M = F @ K.T(*a[:4]); K.cut(M, [-0.3, -0.3, -0.25], [0.3, 0.45, 0.5]); K.put(yard.parts('dish'), M, band=1)
        elif k == 'h.futon':
            M = F @ K.T(*a[:3]); K.cut(M, [-0.56, -0.8, -0.2], [0.56, 0.15, 0.22]); K.put(yard.parts('futon'), M, band=1)
        elif k == 'h.wateringCan':
            M = F @ K.T(*a[:3]); K.cut(M, [-0.15, -0.02, -0.15], [0.35, 0.35, 0.15]); K.put(yard.parts('watering-can'), M, band=2)
        elif k == 'h.faucet':
            M = F @ K.T(*a[:3]); K.cut(M, [-0.2, -0.03, -0.1], [0.56, 0.85, 0.4]); K.put(yard.parts('faucet'), M, band=2)
        elif k == 'h.broom':
            M = F @ K.T(*a[:3]); K.cut(M, [-0.18, -0.03, -0.1], [0.18, 1.5, 0.45]); K.put(street.parts('broom-set'), M @ K.T(0, 0, 0.14, a[3] if len(a) > 3 and a[3] else 0), band=1)
        elif k == 'h.bonsaiShelf':
            M = F @ K.T(*a[:3]); K.cut(M, [-0.65, -0.03, -0.25], [0.65, 1.25, 0.25]); K.put(pots.parts('bonsai-shelf-a'), M, band=1)


# ---- 瓦屋面 ----
# 贴图的屋面板留着当底和远景，上面铺一层 1.2×1.0 米的瓦；檐口、屋脊、山墙边另有一圈。只铺走得到的地方附近的。
GREY = np.array([84, 94, 109], 'f4') / 255


def tiled(K, kit, E, half, length, color, cos, limit=None, verge=False, fine=False):
    """E：檐口线中点，+X 沿檐口，+Z 顺坡往下，+Y 离开屋面。half 半宽，limit 是四坡顶斜着切掉的半宽。"""
    tint = K.hexa(color) / GREY * 1.12; lod = '' if fine else '-lod1'; field = kit.parts('roof-field' + lod)[0][1]
    nx, nz = max(1, round(2 * half / 1.2)), max(1, round(length)); sx, sz = 2 * half / nx / 1.2, length / nz
    for i in range(nx):
        for j in range(nz):
            x, z = -half + (i + 0.5) * 1.2 * sx, -(j + 0.5) * sz; q = K.move(field, K.T(x, -0.012, z, 0, (sx, 1, sz)))
            if limit is not None:
                for s in (1, -1):
                    q = q and K.clip(q, (s, 0, -cos), limit)
                if q is None:
                    continue
            # 每片瓦深浅差一点
            a = np.floor(q['pos'][:, 0] / 0.3 + 0.3) * 12.9898 + np.floor(q['pos'][:, 2] / 0.25 - 0.1) * 78.233 + half * 9
            shade = 0.93 + 0.14 * np.mod(np.sin(a) * 43758.5453, 1.0); c = q['col'].copy(); c[:, :3] = np.clip(c[:, :3] * tint * shade[:, None], 0, 1); q['col'] = c.astype('f4')
            K.put([('solid', q)], E, band=1)
    n = max(1, round(2 * half / 0.9)); w = 2 * half / n
    for i in range(n):
        K.put(kit.parts('eave-tile' + lod), E @ K.T(-half + (i + 0.5) * w, -0.008, 0, 0, (w / 0.9, 1, 1)), band=1, tint=tint)
    if verge:
        n = max(1, round(length / 0.9)); w = length / n
        for s in (1, -1):
            for j in range(n):
                K.put(kit.parts('gable-edge' + lod), E @ K.T(s * (half - 0.05), 0.0, -(j + 0.5) * w, s * PI / 2, (w / 0.9, 1, 1)), band=1, tint=tint)


def ridge(K, kit, R, half, color, size=1.0, ends=(1, -1)):
    """R：脊的中点，+X 沿脊。"""
    tint = K.hexa(color) / GREY * 1.12; n = max(1, round(2 * half / 0.9)); w = 2 * half / n
    for i in range(n):
        K.put(kit.parts('ridge-tile-lod1'), R @ K.T(-half + (i + 0.5) * w, 0, 0, 0, (w / 0.9, size, size)), band=1, tint=tint)
    for s in ends:
        K.put(kit.parts('ridge-end-lod1'), R @ K.T(s * (half + 0.02), 0, 0, s * PI / 2, size), band=1, tint=tint)


def roofs(K):
    kit = K.Kit('roof-parts')
    for r in SITE:
        K.report['kawara roofs'] += r['k'] == 'roof' and r['mat'] == 'kawara' and r['lod'] == 2 and bool(near(K.station(r)))
        if r['k'] == 'roof' and r['mat'] == 'kawara' and r['lod'] == 2 and r['type'] in ('hip', 'gable') and near(K.station(r)) and r['color']:
            F = K.station(r); hx, hz, y, p, col = r['hx'], r['hz'], r['yE'], r['p'], r['color']; a = math.atan(p); cos = math.cos(a); L = hz / cos; top = y + hz * p; hip = r['type'] == 'hip'
            for s in (1, -1):
                turn = 0 if s > 0 else PI
                K.cut(F @ K.T(0, y, s * hz, turn), [-hx - 0.1, -0.12, -0.09], [hx + 0.1, 0.03, 0.04], keep=lambda tex, n, size, c, cls: size[1] > 0.13)
                tiled(K, kit, F @ K.T(0, y, s * hz, turn) @ K.RX(a), hx, L, col, cos, limit=hx if hip else None, verge=not hip)
                if hip:
                    K.cut(F @ K.T(s * hx, y, 0, s * PI / 2), [-hz - 0.1, -0.12, -0.09], [hz + 0.1, 0.03, 0.04])
                    tiled(K, kit, F @ K.T(s * hx, y, 0, s * PI / 2) @ K.RX(a), hz, L, col, cos, limit=hz)
                else:
                    for t in (1, -1):    # 山墙边的旧条
                        K.cut(F @ K.T(s * (hx - 0.08), y + 0.05, t * hz, 0 if t > 0 else PI) @ K.RX(a), [-0.14, -0.08, -L - 0.15], [0.14, 0.08, 0.15])
            rl = hx - hz if hip else hx
            if rl > 0.05:
                K.cut(F @ K.T(0, top + 0.1, 0), [-rl - 0.3, -0.35, -0.26], [rl + 0.3, 0.35, 0.26]); ridge(K, kit, F @ K.T(0, top + 0.035, 0), rl + 0.05, col)
            if hip:
                for s in (1, -1):
                    for t in (1, -1):
                        lo, hi = np.array([s * hx, y, t * hz]), np.array([s * rl, top, 0]); d = hi - lo; n = np.linalg.norm(d)
                        M = F @ K.T(*((lo + hi) / 2), math.atan2(-d[2], d[0])) @ K.RZ(math.asin(d[1] / n))
                        K.cut(M, [-n / 2 - 0.2, -0.2, -0.2], [n / 2 + 0.2, 0.25, 0.2]); ridge(K, kit, M @ K.T(0, 0.03, 0), n / 2 - 0.02, col, 0.78, ends=(-1,))
        elif r['k'] == 'pent' and r['mat'] == 'kawara' and r['lod'] == 2 and near(K.station(r)):
            F = K.station(r); w, d, p = r['u1'] - r['u0'], r['d'], r['p']; a = math.atan(p); mid = (r['u0'] + r['u1']) / 2; y = r['y'] - d * p + r['tv']
            K.cut(F @ K.T(mid, y, d), [-w / 2 - 0.05, -0.11, -0.08], [w / 2 + 0.05, 0.03, 0.04], keep=lambda tex, n, size, c, cls: size[1] > 0.12)
            tiled(K, kit, F @ K.T(mid, y, d) @ K.RX(a), w / 2, d / math.cos(a), r['color'], math.cos(a), verge=True, fine=True)
    # 桜月堂：主屋面、檐、脊
    rows = [r for r in SITE if r['k'] in ('b.gableX', 'b.pent') and r['a'][0].get('tile') == 2.1]; col = '#5d626c'
    for r in rows:
        F, o = K.station(r), r['a'][0]; half, mid = (o['x1'] - o['x0']) / 2, (o['x0'] + o['x1']) / 2
        if r['k'] == 'b.pent':
            a = math.atan2(o['drop'], o['depth']); L = math.hypot(o['drop'], o['depth']); z = o['zWall'] + o['depth']
            K.cut(F @ K.T(mid, o['y'] - o['drop'], z), [-half - 0.1, -0.02, -0.14], [half + 0.1, 0.16, 0.12], keep=lambda tex, n, size, c, cls: max(size) > 0.4)
            tiled(K, kit, F @ K.T(mid, o['y'] - o['drop'], z) @ K.RX(a) @ K.T(0, 0.04, 0), half, L, col, math.cos(a), verge=True, fine=True)
            continue
        for s, ze in ((1, o['zf']), (-1, o['zb'])):
            run, rise = abs(ze - o['zR']), o['yR'] - o['yE']; a = math.atan2(rise, run)
            K.cut(F @ K.T(mid, o['yE'], ze, 0 if s > 0 else PI), [-half - 0.1, 0.0, -0.2], [half + 0.1, 0.24, 0.15], keep=lambda tex, n, size, c, cls: max(size) > 0.4)
            tiled(K, kit, F @ K.T(mid, o['yE'], ze, 0 if s > 0 else PI) @ K.RX(a) @ K.T(0, o['t'], 0), half, math.hypot(run, rise), col, math.cos(a), verge=True, fine=s > 0)
        K.cut(F @ K.T(mid, o['yR'], o['zR']), [-half - 0.25, -0.08, -0.32], [half + 0.25, 0.6, 0.32]); ridge(K, kit, F @ K.T(mid, o['yR'] + 0.15, o['zR']), half + 0.02, col, 1.25)


# ---- 侧墙 ----
PIPE = np.array([145, 152, 152], 'f4') / 255


def sweep(K, parts, axis):
    """把一节分成通长的型材和卡箍：型材一根拉到底，卡箍隔一段一个。"""
    d = parts[0][1]; e = np.ptp(d['pos'][d['idx']][:, :, axis], axis=1); long = e > 0.9
    mid = d['pos'][d['idx']][:, :, axis].mean(1); mid -= (d['pos'][:, axis].min() + d['pos'][:, axis].max()) / 2
    first = ~long & (mid < 0.02) & (mid > -0.44)      # 两个卡箍只要一个，两头的封口不要
    return [('solid', K.take(d, np.nonzero(long)[0]))], [('solid', K.take(d, np.nonzero(first)[0]))]


def walls(K):
    kit = K.Kit('wall-parts'); trough, hook = sweep(K, kit.parts('gutter'), 0); tube, clamp = sweep(K, kit.parts('downpipe'), 1)
    print('swept', len(trough[0][1]['idx']), len(hook[0][1]['idx']), len(tube[0][1]['idx']), len(clamp[0][1]['idx']), np.ptp(hook[0][1]['pos'], 0), np.ptp(clamp[0][1]['pos'], 0))
    for n, r in enumerate(SITE):
        k = r['k']
        if k not in ('downpipe', 'eave', 'h.elecMeter', 'h.ventHood', 'face') or r.get('hid') or not near(K.station(r)) or r.get('lod', 2) < 1:
            continue
        F = K.station(r)
        if k == 'downpipe':
            gx, gz, wx, wz, top, turn, g0 = r['gx'], r['gz'], r['wx'], r['wz'], r['top'], r['dir'], r['g0']; px = wx - math.copysign(0.12, wx); tint = K.hexa(r['col']) / PIPE * 1.1
            lo, hi = sorted((gx, px)); za, zb = sorted((wz - turn * 0.03, gz + turn * 0.1))
            K.cut(F, [px - 0.17, g0 - 0.05, min(wz - turn * 0.03, wz + turn * 0.28)], [px + 0.17, top + 0.02, max(wz - turn * 0.03, wz + turn * 0.28)], cls=['solid', 'double'])
            K.cut(F, [lo - 0.1, top - 0.6, za], [hi + 0.1, top + 0.08, zb], cls=['solid', 'double'])
            M = F @ K.T(px, 0, wz, 0 if turn > 0 else PI); bottom, bend = g0 + 0.18, top - 0.42
            m = max(1, round((bend - bottom) / 1.4)); h = (bend - bottom) / m; K.put(tube, M @ K.T(0, bottom, 0, 0, (1, bend - bottom, 1)), band=1, tint=tint)
            for i in range(m):
                K.put(clamp, M @ K.T(0, bottom + (i + 0.5) * h - 0.5, 0), band=1, tint=tint)
            K.put(kit.parts('downpipe-outlet'), M @ K.T(0, g0 - 0.01, 0), band=2)
            # 弯管从墙边斜着接到檐沟底下
            reach = abs(gz - wz) - 0.06; side = (gx - px) * turn
            q = [(c, {**d, 'pos': d['pos'].copy()}) for c, d in kit.parts('downpipe-elbow')]
            for _, d in q:
                t = (d['pos'][:, 2] - 0.06) / 0.2923; d['pos'][:, 2] += t * (reach - 0.2923); d['pos'][:, 0] += np.clip(t, 0, 1) * side
            K.put(q, M @ K.T(0, bend, 0), band=1, tint=tint)
        elif k == 'eave' and r['gut']:
            w = r['w']; y = -0.06
            K.cut(F @ K.T(0, y, 0), [-w / 2 - 0.05, -0.1, -0.04], [w / 2 + 0.05, 0.1, 0.16], cls=['solid', 'double'], keep=lambda tex, n, size, c, cls: max(size) < w * 0.5)
            m = max(1, round(w / 1.2)) if r['lod'] == 2 else 0; tint = K.hexa(r['gut']) / PIPE * 1.3; K.put(trough, F @ K.T(0, y, 0.085, 0, (w, 1, 1)), band=1, tint=tint)
            for i in range(m):
                K.put(hook, F @ K.T(-w / 2 + (i + 0.5) * w / m, y, 0.085), band=1, tint=tint)
            for s in (1, -1):
                K.put(kit.parts('gutter-end'), F @ K.T(s * w / 2, y, 0.085, 0 if s > 0 else PI), band=2, tint=tint)
        elif k == 'h.elecMeter':
            u, y = r['a'][:2]; K.cut(F @ K.T(u, y, 0), [-0.16, -0.25, -0.03], [0.17, 1.55, 0.2]); K.put(kit.parts('meter-box'), F @ K.T(u, y, 0), band=1)
        elif k == 'h.ventHood':
            u, y = r['a'][:2]; K.cut(F @ K.T(u, y, 0), [-0.16, -0.14, -0.03], [0.16, 0.2, 0.22]); K.put(kit.parts('vent-hood-a' if n % 2 else 'vent-hood-b'), F @ K.T(u, y, 0), band=2)
        elif k == 'face' and r['side'] in ('left', 'right') and r['vol'] == 'main' and r['floors'] > 0 and r['lod'] == 2:
            # 整层空着两米以上的侧墙补一扇小窗：离墙角、别的窗和管线都留出余地
            for fl in range(int(r['floors'])):
                edges = sorted([(a, b) for f, a, b in r['res'] if f == fl]) + [(r['len'] / 2 - 0.35, 9e9)]; at, best = -r['len'] / 2 + 0.35, None
                for a, b in edges:
                    if a - at > 1.9 and (best is None or a - at > best[1]):
                        best = ((a + at) / 2, a - at)
                    at = max(at, b)
                if best:
                    node = 'small-window-a' if fl else 'small-window-b'
                    K.put(kit.parts(node), F @ K.T(best[0], r['fy'] + fl * r['FH'] + (1.0 if fl else 1.45), 0.002), band=1); K.report['small windows'] += 1


# ---- 盆栽、花箱、南天竹 ----
POTS = [('pot-d', 0.197), ('pot-a', 0.18), ('pot-b', 0.155), ('pot-c', 0.133)]


def pots(K):
    kit = K.Kit('pots'); shrub = K.Kit('garden-trees'); n = 0
    small = lambda tex, c, size, mid, cls: size[1] < 0.05 and mid[1] < 0.06 or tex
    for r in SITE:
        k, a = r['k'], r.get('a')
        if k not in ('h.pot', 'h.planter', 'h.sillPot', 'h.nandina') or r.get('hid') or not near(K.station(r)):
            continue
        F = K.station(r); n += 1; spin = n * 2.399963
        if k == 'h.pot':
            s = (a + [None] * 5)[4] or 1; w = 0.36 * s; K.cut(F @ K.T(*a[:3]), [-w, -0.03, -w], [w, 1.15 * s, w], keep=small)
            node, rad = POTS[(n * 7 + n // 3) % 4]; K.put(kit.parts(node), F @ K.T(*a[:3], spin, s * (0.95 + 0.1 * (n % 3))))
        elif k == 'h.planter':
            x, y, z, w = a[:4]; K.cut(F @ K.T(x, y, z), [-w / 2 - 0.15, -0.03, -0.26], [w / 2 + 0.15, 0.75, 0.26]); node, full = ('planter-b', 1.12) if w > 0.93 else ('planter-a', 0.84)
            K.put(kit.parts(node), F @ K.T(x, y, z, 0, (w / full, 1, 1)))
        elif k == 'h.sillPot':
            K.cut(F @ K.T(*a[:3]), [-0.15, -0.02, -0.1], [0.15, 0.3, 0.1]); K.put(kit.parts('sill-box'), F @ K.T(*a[:3]))
        else:
            # 枝叶比盆宽得多，盒子要放大才切得干净，不然花盆上空悬着一团旧叶子
            s = a[3]; w = (0.42 if s > 0.7 else 0.8) * s; K.cut(F @ K.T(*a[:3]), [-w, -0.05, -w], [w, (1.6 if s > 0.7 else 2.2) * s, w], cls=None if s > 0.7 else ['leaf', 'plant', 'cut'], keep=small if s > 0.7 else None)
            if s > 0.7:     # 小的那些种在盆里，盆已经换了
                K.put(shrub.parts('nandina-a-lod1'), F @ K.T(*a[:3], spin, s * 0.95), band=1)


# ---- 水景园 ----
def garden(K):
    kit = K.Kit('garden-trees')
    for x, z, h in ((11.4, 12.1, 4.6), (3.0, 5.3, 3.4), (11.6, 9.6, 3.9)):
        K.cut(K.T(x, 0, z), [-2.6, -0.5, -2.6], [2.6, 7.5, 2.6], cls=['leaf', 'plant'], keep=lambda tex, n, size, c, cls: False)
    for name, node, x, z, turn, s in GARDEN:
        y = K.drop(x, z, 2.0); K.tree(name, kit, node, x, y - 0.03, z, turn, s, (0.88, 0.8, 0.85) if 'maple' in name else None); K.add_box(K.T(x, y, z), (-0.16, -0.2, -0.16), (0.16, 1.8, 0.16)); print(name, 'ground', round(y, 2))
    for x, z, s in ((1.5, 9.3, 0.62), (4.9, 12.5, 0.7), (1.35, 12.3, 0.55)):
        y = K.drop(x, z, 2.0); K.put(kit.parts('nandina-a-lod1'), K.T(x, y - 0.02, z, x * 3, s), band=1)


GARDEN = [('garden_pine_front', 'garden-pine-b', 3.1, 5.9, 0.6, 0.85), ('garden_maple', 'maple-a', 11.3, 9.5, 2.2, 0.88), ('garden_pine_back', 'garden-pine-a', 11.2, 12.0, 1.1, 0.78)]


# ---- 墙脚和路沿石缝的草 ----
def weeds(K):
    kit = K.Kit('weeds'); rnd = np.random.default_rng(7); kinds = ['weed-crack-a', 'weed-crack-b', 'weed-crack-c', 'dandelion-a']; spots = []
    for p in json.load(open(HERE + '../../out-street2/kit-places.json'))['house']:
        if not p['node'].startswith('wall-'):
            continue
        M = np.array(p['matrix'], 'f8').reshape(4, 4).T; M[:3, 3] -= K.SHIFT; half = np.linalg.norm(M[:3, 0]); ux = M[:3, 0] / half; uz = M[:3, 2] / np.linalg.norm(M[:3, 2])
        if (M[:3, 3] + uz)[0] > M[0, 3] and M[0, 3] > -6 or (M[:3, 3] + uz)[0] < M[0, 3] and M[0, 3] < -6:
            uz = -uz                # 朝马路的一面
        for _ in range(rnd.poisson(0.9 * half)):
            spots.append((M[:3, 3] + ux * rnd.uniform(-half, half) + uz * 0.13, math.atan2(uz[0], uz[2]), rnd.choice(4, p=[0.4, 0.2, 0.3, 0.1]), rnd.uniform(0.6, 1.05), M[1, 3] + 0.9))
        if half > 0.55 and rnd.random() < 0.15:
            at = M[:3, 3] + ux * rnd.uniform(-half + 0.5, max(half - 0.5, -half + 0.51)) + uz * 0.075; spots.append((at, math.atan2(uz[0], uz[2]), 'ivy-wall-a', rnd.uniform(0.5, 1.15), M[1, 3] + 0.9))
    for r in SITE:      # 房子侧墙、后墙
        if r['k'] == 'face' and r['vol'] == 'main' and r['side'] != 'front' and r['lod'] == 2 and near(K.station(r)):
            F = K.station(r)
            for _ in range(rnd.poisson(0.28 * r['len'])):
                u = rnd.uniform(-r['len'] / 2 + 0.2, r['len'] / 2 - 0.2); at = F @ [u, r['gy'] + 0.7, 0.12, 1]; spots.append((at[:3], math.atan2(F[0, 2], F[2, 2]), rnd.choice(3), rnd.uniform(0.6, 1.0), at[1]))
    for side, lo, hi in KERBS:      # 路沿石后面的缝
        for z in np.arange(lo, hi, 1.0):
            if rnd.random() < 0.2:
                z += rnd.uniform(0, 1); x = kerb(K, side, z)
                if x is not None:
                    spots.append((np.array([x, 0, z]), PI / 2, rnd.choice([0, 2, 3], p=[0.6, 0.25, 0.15]), rnd.uniform(0.45, 0.75), 6.0))
    for at, turn, kind, s, top in spots:
        y = K.drop(at[0], at[2], top)
        if y is None or top - y > 2.2 and top != 6.0:
            continue
        ivy = isinstance(kind, str); M = K.T(at[0], y - 0.01, at[2], turn + (0 if ivy or rnd.random() < 0.5 else PI), s)
        if ivy:     # 只有一个模型：左右翻、贴着墙歪一点、高矮胖瘦都不同，看不出是同一丛
            M = M @ K.RZ(rnd.uniform(-0.2, 0.2)) @ K.T(0, -0.06, 0, 0, (rnd.choice([-1, 1]) * rnd.uniform(0.75, 1.45), rnd.uniform(0.7, 1.15), 1))
        K.put(kit.parts(kind if ivy else kinds[kind]), M, band=3); K.report['weeds'] += 1


KERBS = [(-1, -14, 40), (1, -14, 40)]


def kerb(K, side, z):
    """从路中间往外找第一个台阶，落在沿石和铺砖之间。"""
    mid = -5.6; last = K.drop(mid, z, 6.0)
    for i in range(20, 70):
        x = mid + side * i * 0.1; y = K.drop(x, z, 6.0)
        if y is None or last is None:
            return None
        if y - last > 0.07:
            return x + side * 0.08 if y - last < 0.3 else None
        last = y


# ---- 远山的针叶树 ----
def hills(K):
    kit = K.Kit('hill-trees')
    for e in list(K.man['instances']):
        if e['name'] != 'vegetation-conifer':
            continue
        n = 0
        for c in e['cells']:
            K.blob.seek(c['rows'][0]); rows = np.frombuffer(K.blob.read(c['rows'][1]), 'f4').reshape(-1, 15); keep = []
            for q in rows:
                if math.hypot(max(abs(q[9] + 5) - 15, 0), max(-60 - q[11], q[11] - 112, 0)) < 80:
                    keep.append(q); continue
                M = np.eye(4); M[:3] = q[:12].reshape(4, 3).T; node = 'conifer-' + 'abc'[n % 3]; n += 1
                K.far.setdefault(node, kit.parts(node)); K.hill.setdefault(node, []).append((c['cell'], np.concatenate([M[:3].T.reshape(-1), np.clip(q[12:] * 1.0, 0, 1)])))
            c['kept'] = np.array(keep, 'f4').reshape(-1, 15)
        for c in e['cells']:
            q = c.pop('kept'); K.blob.seek(0, 2); c['count'] = len(q); c['rows'] = [K.blob.tell(), q.nbytes]; K.blob.write(q.tobytes())
        e['cells'] = [c for c in e['cells'] if c['count']]; print('conifers moved', n, 'kept', sum(c['count'] for c in e['cells']))
        if not e['cells']:
            K.man['instances'].remove(e)


# ---- 店铺 ----
# （世界坐标，原点在街角）模型、x、z、转角、从哪个高度往下找台面
GOODS = [('tea-set', 0.02, 2.95, -PI / 2, 1.2), ('wagashi-tray-a', 0.02, 3.62, -PI / 2, 1.2),                     # 桜月堂门口的红毡长凳
         ('cake-case-row', 1.5, -8.2, -PI / 2 + 0.25, 1.35), ('tea-set', 1.55, -5.42, -PI / 2 - 0.2, 1.35),     # 咖啡店露台的两张圆桌
         ('flower-bucket-a', -10.62, 2.72, 0.4, 0.8), ('flower-bucket-c', -10.95, -1.45, 2.1, 0.8), ('flower-bucket-b', -11.15, -0.95, 1.2, 0.5)]


def goods(K):
    kit = K.Kit('shop-goods'); y = K.drop(2.62, -6.8, 0.8); M = K.T(2.62, y, -6.8, -PI / 2)      # 窗下折叠桌，摆刚出炉的面包
    K.put(K.Kit('street-props').parts('folding-table'), M, band=1); K.add_box(M, (-0.46, 0, -0.46), (0.46, 0.73, 0.46))
    for node, x, z in (('bread-tray-a', -0.2, 0.25), ('bread-tray-b', 0.19, -0.1), ('bread-tray-a', -0.2, -0.28)):
        K.put(kit.parts(node), M @ K.T(x, 0.728, z, 0.03, 0.86), band=2)
    for node, x, z, turn, top in GOODS:
        y = K.drop(x, z, top); print(node, round(y, 2)); K.put(kit.parts(node), K.T(x, y + 0.002, z, turn), band=2 if 'bucket' not in node else None)


# ---- 桜月堂朝花园的大白墙 ----
def sides(K):
    kit = K.Kit('wall-parts')
    for node, x, y in (('small-window-a', 5.03, 4.35), ('small-window-a', 8.62, 4.35), ('vent-hood-b', 6.9, 3.2), ('vent-hood-a', 3.25, 3.22)):
        K.put(kit.parts(node), K.T(x, y, 4.352), band=1)


# ---- 绿篱 ----
def hedges(K):
    """住宅前院和广场边的绿篱：一米一段，两头用收圆的端头，坡上一段一段抬高。段数不是整数就整体伸缩一点。"""
    kit = K.Hedge(); rows = []
    for r in SITE:
        if r['k'] == 'h.hedge' and not r.get('hid') and near(K.station(r)):
            x0, x1, z, h, dp = r['a'][:5]; rows.append((K.station(r), x0, x1, z, h * 1.05, dp * 1.1, r['a'][6] == 'dark'))
    rows.append((K.at_station(25.725, 0, -15.275, PI / 2), -9.525, 9.525, 0, 0.84, 0.67, False))    # 广场东边
    rows.append((K.at_station(-8.95, 0, -29.55, PI / 2), -4.15, 4.15, 0, 0.84, 0.58, False))        # 车站西院路边
    for n, (F, x0, x1, z, h, dp, dark) in enumerate(rows):
        K.cut(F @ K.T(0, 0, z), [x0 - 0.6, -1.0, -0.72], [x1 + 0.6, h + 0.9, 0.72], cls=['plant', 'plant2', 'leaf', 'cut'], keep=lambda tex, c, size, mid, cls: False)
        L = x1 - x0; m = max(1, round(L)); w = L / m; low = h < 0.95; full = 0.82 if low else 1.29
        for i in range(m):
            x = x0 + (i + 0.5) * w; at = F @ [x, 0, z, 1]; y = K.drop(at[0], at[2], at[1] + 0.95); y = at[1] if y is None else y
            M = F @ K.T(x, y - at[1] - 0.01, z); s = (w, h / full, dp / 0.6); ends = [t for t, on in ((0, i == m - 1), (PI, i == 0)) if on]
            for t in ends:
                kit.put('hedge-low' if low else 'hedge-end', M @ K.T(0, 0, 0, t, s), dark)
            if not ends:
                kit.put('hedge-low' if low else 'hedge-a' if (i * 7 + n) % 3 else 'hedge-b', M @ K.T(0, 0, 0, PI * ((i + n) % 2), s), dark)
        print('hedge', np.round((F @ [(x0 + x1) / 2, 0, z, 1])[:3], 1), 'len', round(L, 1), 'h', round(h, 2), 'segments', m)
    kit.finish()


# ---- 便利店和花店里面 ----
def interiors(K):
    """隔着橱窗看的陈设。都放第 2 档：50 米内才画、不投影。玻璃用 glassin，先于橱窗画。"""
    kit = K.Kit('shop-interior'); only = lambda *a: False
    S = K.at_station(-4.8, 0.41, 9.0, PI / 2)        # 便利店：店内坐标，+Z 朝街，地坪在零
    for lo, hi in (((-3.45, -0.02, -10.5), (3.15, 1.62, -3.75)), ((-1.6, -0.02, -11.95), (4.8, 2.72, -10.9)), ((-5.0, -0.02, -8.75), (-4.05, 1.62, -4.05)), ((2.6, -0.02, -3.4), (5.7, 1.3, -2.8))):
        K.cut(S, lo, hi, cls=['solid', 'double', 'cut', 'glass', 'leaf'], keep=only)
    for x in (-2.65, -0.2, 2.3):
        for i in range(4):
            K.put(kit.parts('gondola'), S @ K.T(x, 0, -9.15 + 1.3 * i, PI / 2 + PI * (i % 2)), band=2)
        K.put(kit.parts('gondola-end'), S @ K.T(x, 0, -4.53), band=2); K.put(kit.parts('gondola-end'), S @ K.T(x, 0, -9.87, PI), band=2)
    for i in range(8):
        K.put(kit.parts('chiller-wall'), S @ K.T(-1.025 + 0.75 * i, 0, -11.4), band=2)
    K.put(kit.parts('register-counter'), S @ K.T(-4.55, 0, -6.4, PI / 2), band=2)
    K.put(kit.parts('magazine-rack'), S @ K.T(4.15, 0, -3.05, PI), band=2)
    S = K.at_station(-4.8, 0.55, 19.0, PI / 2)      # 花店
    for lo, hi in (((1.95, -0.02, -5.85), (2.94, 1.95, -2.75)), ((-1.3, -0.02, -8.6), (1.3, 1.5, -7.4)), ((-1.6, 1.3, -10.99), (1.6, 2.95, -10.55))):
        K.cut(S, lo, hi, cls=['solid', 'double', 'cut', 'glass', 'leaf', 'plant', 'plant2'], keep=only)
    # 圆台上原来的花头是发黑的小方块，换成花桶模型
    K.cut(S, [-0.95, 0.33, -5.95], [0.95, 1.75, -4.05], cls=['solid', 'double', 'cut', 'leaf', 'plant', 'plant2'], keep=lambda tex, n, size, c, cls: max(size[0], size[2]) > 0.5)
    more = K.Kit('shop-goods')
    for y, r, n, s in ((0.345, 0.59, 6, 0.62), (0.665, 0.37, 4, 0.55), (0.985, 0.0, 1, 0.6)):
        for i in range(n):
            a = i * 2 * PI / n + y; K.put(more.parts('flower-bucket-' + 'abc'[(i + n) % 3]), S @ K.T(r * math.sin(a), y, -5 + r * math.cos(a), a, s), band=2)
    K.put(kit.parts('flower-shelf'), S @ K.T(2.47, 0, -4.32, -PI / 2), band=2)
    K.put(kit.parts('work-table'), S @ K.T(0, 0, -8.0), band=2); K.put(kit.parts('wall-shelf'), S @ K.T(0, 0, -10.86), band=2)
    K.layer(K.Image.fromarray(kit.map), 'interior', 'solid')


# ---- 雪山 ----
def mountain(K):
    """新雪山是单独的一份网格（build.gd 的 mountain 一步）。旧地形在它脚下压低，只留外圈的丘陵；树重新落地，雪线以上的不要。"""
    K.mountain('mountain-godot', 'mountain')

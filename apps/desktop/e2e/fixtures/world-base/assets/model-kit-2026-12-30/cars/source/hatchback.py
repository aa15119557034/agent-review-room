from kit import *
swatches(0, 'f0e9da c47a8f 8fb0d2 c5d2d7 333440 555260 a9c8d0 eee3c9 eeb65b c2474a 887e77 645665 393044 858593 c4bbb0 92707a')
links = []

def shell(m, rows, paints):
    p = np.array(rows)
    for j, c in enumerate(paints):
        if c is None:
            continue
        k = len(m.p)
        for i, row in enumerate(p):
            for b in [j, j + 1]:
                tangent = p[min(i + 1, len(p) - 1), b] - p[max(i - 1, 0), b]
                across = row[j + 1] - row[j]
                if 1 <= b < len(row) - 1:
                    a = unit(row[b] - row[b - 1])
                    d = unit(row[b + 1] - row[b])
                    if a @ d > 0.52:
                        across = a + d
                m.point(row[b], unit(np.cross(across, tangent)), uv(c))
            if i:
                a = k + 2 * i
                m.quad(a - 2, a - 1, a + 1, a)

def car(lod):
    name = 'hatchback'
    suffix = '-lod1' if lod else ''
    m, g, h, t = (Mesh(), Mesh(), Mesh(), Mesh())
    W, B, R, A, T, D, F, E, H = (0.8475, 1.265, 0.3, 0.355, 0.725, 0.185, 2.004, -1.85, 1.534)
    paint = 2
    L, U = (-1.74, 1.32)
    rl, ru = (-1.36, 0.22)

    def width(z):
        return W - 0.072 * max(0, 1 - min(F - z, z - E) / 0.38) ** 2

    def waist(z):
        return np.interp(z, [E, E + 0.12, L, U, F - 0.12, F], [0.79, 0.9, 1.0, 0.915, 0.755, 0.62])
    n = 8 if lod else 28
    zs = sorted(set([E, E + 0.032, E + 0.096, F - 0.102, F - 0.044, F, L, U, 0] + [i * B + j * (A + 0.015) for i in [-1, 1] for j in [-1, 1]] + [i * B + cos(a) * A for i in [-1, 1] for a in np.linspace(0, pi, n + 1)]))
    rows = []
    for z in zs:
        w, y = (width(z), waist(z))
        d = abs(abs(z) - B)
        low = R + sqrt(max(0, A * A - d * d)) if d <= A + 1e-06 else 0.205
        side = [(w - 0.205, low), (w - 0.012, low), (w, low + 0.018), (w, y - 0.118), (w - 0.006, y - 0.082), (w - 0.009, y - 0.065), (w - 0.021, y - 0.024), (w - 0.056, y)]
        row = [V(x, h, z) for x, h in side]
        rows.append(row + [V(0, y + 0.014, z)] + [V(-x, h, z) for x, h in side[::-1]])
    cs = [4, paint, paint, paint, 3, paint, paint]
    shell(m, rows, cs + [None, None] + cs[::-1])
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        if zs[i] >= L and zs[i + 1] <= U:
            continue
        for j in [7, 8]:
            m.face([a[j], a[j + 1], b[j + 1], b[j]], [uv(paint)] * 4)
    for ring in [rows[0][-2:0:-1], rows[-1][1:-1]]:
        m.face(ring, [uv(paint)] * len(ring))
    for z in [F, E]:
        rounded(m, V(0, 0.344, z), ((width(z) - 0.008) * 2, 0.246, 0.064), 0.035, paint, 2)
    beam(m, V(0, 0.214, (F + E) / 2), ((W - 0.19) * 2, 0.065, F - E - 0.06), 4)
    for i in [-1, 1]:
        for k in [-1, 1]:
            z = k * B
            arc(m, V(i * (W - 0.015), R, z), A + 0.004, 0.015, paint, 'yz', -pi / 2, pi / 2, n, 5 if lod else 8)
            wheel = Mesh()
            key = 'wheel-' + ('f' if k > 0 else 'r') + ('l' if i > 0 else 'r')
            count = 16 if lod else 44

            def axle(a, b, r, c):
                pipe(wheel, [V(a * i, 0, 0), V(b * i, 0, 0)], r, c, count)
            q = D * 0.5
            pipe(wheel, [V(i * x, 0, 0) for x in [-q, -q + 0.023, q - 0.023, q]], [R - 0.028, R, R, R - 0.028], 4, count)
            axle(q - 0.004, q + 0.007, R * 0.715, 3)
            if not lod:
                axle(q + 0.006, q + 0.009, R * 0.602, 5)
                axle(q + 0.009, q + 0.022, R * 0.28, 3)
                for j in range(12):
                    a = tau * j / 12
                    v = V(0, cos(a), sin(a)) * R
                    pipe(wheel, [V(i * (q + 0.016), 0, 0) + v * 0.24, V(i * (q + 0.011), 0, 0) + v * 0.61], [0.026, 0.017], 3, 6)
                arc(wheel, V(i * (q + 0.008), 0, 0), R * 0.69, 0.009, 13, 'yz', count=32)
            items.setdefault(name + suffix, {})[key, 0] = wheel
            links.append((name + suffix, name + '-' + key + suffix, name + '-' + key + suffix, [i * T, R, z]))
    a = W - 0.05
    b = W - 0.116
    floor = 0.935
    top = H - 0.079
    for i in [-1, 1]:
        x = a * i
        p = [V(x, floor, L), V(x, floor, U), V(i * b, top, ru), V(i * b, top, rl)]
        g.face(p[::-1] if i > 0 else p, [uv(6)] * 4)
        for j in [1, 2, 3]:
            pipe(m, [p[j], p[(j + 1) % 4]], 0.038 if j != 3 else 0.065, 0, 8)
        pipe(m, [V(x, floor, -0.138), V(i * b, top, -0.138)], 0.042, 4, 6)
        pipe(m, [V(x, 0.903, L), V(x, 0.903, U)], 0.014, 3)
        beam(m, V(i * (W - 0.014), 0.236, 0), (0.047, 0.044, (B - A) * 1.97), paint)
        if lod:
            pipe(m, [V(x, 0.94, 0.813), V(x + i * 0.132, 1.006, 0.781)], 0.021, 4, 5)
            beam(m, V(x + i * 0.131, 1.026, 0.775), (0.172, 0.101, 0.079), 0)
        if not lod:
            pipe(m, [V(x, floor, -0.764), V(i * b, top, -0.764)], 0.015, 3, 6)
            for z in [-0.848, -0.138, 0.931]:
                end = max(0.26, R + sqrt(max(0, A * A - (abs(z) - B) ** 2)) + 0.02)
                pipe(m, [V(i * W, end, z), V(i * W, 0.77, z), V(i * (W - 0.013), 0.857, z)], 0.005, 5, 5)
            for z in [-0.722, 0.017]:
                pipe(m, [V(x + i * 0.04, 0.744, z - 0.071), V(x + i * 0.077, 0.744, z - 0.053), V(x + i * 0.077, 0.744, z + 0.053), V(x + i * 0.04, 0.744, z + 0.071)], 0.013, 3, 8)
            pipe(m, [V(x, 0.94, 0.813), V(x + i * 0.132, 1.006, 0.781)], 0.021, 4)
            rounded(m, V(x + i * 0.131, 1.026, 0.775), (0.172, 0.101, 0.079), 0.035, 0)
            rounded(m, V(x + i * 0.131, 1.026, 0.734), (0.145, 0.082, 0.012), 0.032, 3)
    for i, Z, Y0 in [(1, U, ru), (-1, L, rl)]:
        p = [V(-a, floor, Z), V(a, floor, Z), V(b, top, Y0), V(-b, top, Y0)]
        g.face(p if i > 0 else p[::-1], [uv(6)] * 4)
        pipe(m, p[:2], 0.021, 4)
    if not lod:
        rounded(m, V(0, 1.47, -1.435), (1.46, 0.046, 0.219), 0.019, 2)
        rounded(t, V(0, 1.463, -1.549), (0.51, 0.025, 0.023), 0.009, 9)
        pipe(m, [V(0, 0.977, -1.77), V(0.32, 1.124, -1.682)], 0.012, 4)
        pipe(m, [V(0.104, 1.125, -1.685), V(0.481, 1.125, -1.685)], 0.014, 4)
    roof = []
    for z in np.linspace(rl - 0.048, ru + 0.048, 5 if lod else 16):
        f = abs((z - (rl + ru) / 2) / ((ru - rl) / 2 + 0.048))
        y = H - 0.025 * f ** 4
        r = b - 0.034 * f ** 6
        roof.append([V(r * x, y - d, z) for x, d in [(1, 0.082), (1.023, 0.048), (0.985, 0.021), (0.88, 0.01), (0, 0), (-0.88, 0.01), (-0.985, 0.021), (-1.023, 0.048), (-1, 0.082)]])
    shell(m, roof, [0] * 8)
    for ring in [roof[0][::-1], roof[-1]]:
        m.face(ring, [uv(0)] * len(ring))
    beam(m, V(0, top - 0.012, (ru + rl) / 2), (b * 2, 0.03, ru - rl + 0.08), 10)
    for i in [-1, 1]:
        x = i * 0.346
        for z in [0.04, -0.721]:
            beam(m, V(x, 0.535, z), (0.536, 0.141, 0.438), 11)
            beam(m, V(x, 0.792, z - 0.165), (0.505, 0.55, 0.132), 10, 0.042)
            if not lod:
                rounded(m, V(x, 0.816, z - 0.095), (0.442, 0.462, 0.069), 0.081, 14)
                for u in range(-2, 3):
                    pipe(m, [V(x + 0.066 * u, 0.643, z - 0.058), V(x + 0.066 * u, 0.99, z - 0.058)], 0.004, 10, 5)
                rounded(m, V(x, 1.133, z - 0.165), (0.293, 0.161, 0.108), 0.058, 14)
                for k in [-1, 1]:
                    pipe(m, [V(x + 0.083 * k, 1, z - 0.165), V(x + 0.083 * k, 1.15, z - 0.165)], 0.01, 3)
        if not lod:
            pipe(m, [V(i * 0.34, 0.92, U - 0.011), V(i * 0.34 + 0.183, 0.964, U - 0.063)], 0.008, 4)
            pipe(m, [V(i * 0.34 - 0.175, 0.956, U - 0.047), V(i * 0.34 + 0.265, 0.977, U - 0.082)], 0.01, 4)
    beam(m, V(0, 0.808, U - 0.164), (a * 1.92, 0.212, 0.313), 5)
    if not lod:
        pipe(m, [V(-0.346, 0.86, 0.781), V(-0.346, 0.963, 0.522)], 0.039, 4)
        arc(m, V(-0.346, 0.963, 0.522), 0.167, 0.016, 4)
        for u in [0, pi, 1.5 * pi]:
            pipe(m, [V(-0.346, 0.963, 0.522), V(-0.346 + 0.166 * cos(u), 0.963 + 0.166 * sin(u), 0.522)], 0.016, 5)
        rounded(m, V(-0.346, 0.95, 0.775), (0.361, 0.144, 0.152), 0.058, 4)
        rounded(m, V(0, top - 0.074, ru + 0.044), (0.211, 0.074, 0.051), 0.021, 5)
        pipe(m, [V(0, top, ru), V(0, top - 0.074, ru + 0.044)], 0.01, 4)
    for i, z in [(1, F), (-1, E)]:
        end = 2.08 if i == 1 else -1.925
        bumper = end - i * 0.023
        rounded(m, V(0, 0.383, bumper - i * 0.072), (W * 2 - 0.025, 0.141, 0.144), 0.047, 2, 2)
        if not lod:
            rounded(m, V(0, 0.383, bumper), (W * 1.93, 0.046, 0.016), 0.016, 4, 2)
        beam(m, V(0, 0.404, end - i * 0.009), (0.348, 0.184, 0.017), 4)
        panel(m, V(0, 0.404, end), V(i * 0.327, 0, 0), V(0, 0.161, 0), 2 + int(i < 0))
    for i in [-1, 1]:
        x = 0.55 * i
        rounded(m,V(x,.598,F+.008),(.389,.183,.081),.058,4,4)
        rounded(h,V(x,.602,F+.044),(.341,.139,.032),.047,7,4)
        rounded(t, V(x, 0.654, E - 0.018), (0.326, 0.159, 0.049), 0.032, 9, 2)
        if not lod:
            rounded(m, V(x + i * 0.104, 0.654, E - 0.044), (0.061, 0.126, 0.009), 0.013, 8, 2)
            rounded(m, V(x, 0.49, F + 0.016), (0.095, 0.044, 0.039), 0.012, 8, 2)
        if not lod:
            rounded(m,V(x+i*.127,.596,F+.061),(.052,.117,.011),.017,8,3)
            for j in range(4):
                beam(m,V(x-i*(.103-.043*j),.598,F+.061),(.006,.113,.006),3,0)
    w = 0.684
    rounded(m, V(0, 0.624, F + 0.024), (w, 0.214, 0.057), 0.033, 4, 2)
    for y in np.linspace(0.545, 0.703, 5):
        beam(m, V(0, y, F + 0.056), (w - 0.024, 0.012, 0.012), 3, 0)
    if not lod:
        for x in np.linspace(-w * 0.46, w * 0.46, 13):
            beam(m, V(x, 0.623, F + 0.053), (0.008, 0.184, 0.012), 13, 0)
    items[name + suffix].update({('body', 0): m, ('glass', 1): g, ('head', 2): h, ('tail', 3): t})
for lod in [False, True]:
    car(lod)
file = out / 'hatchback.glb'
mat = material('enamel')
mat['pbrMetallicRoughness']['roughnessFactor'] = 0.34
save(file, items, [mat, transparent('car-glass', 0.33), material('lamp-head', emissiveFactor=[0.23, 0.19, 0.12]), material('lamp-tail', emissiveFactor=[0.19, 0.012, 0.01])], [atlas])
pivot(file, links)

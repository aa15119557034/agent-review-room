"""Where the shopping street ends at the sea: paving, white guard rail, traffic mirrors, arrow board, bench, life ring, windswept pines.
Each piece stands on its own origin (ground, centre), front +Z = out to sea. Usage: python street_end.py out.glb preview-folder [--fast]"""
import sys, os, random, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

def colours():
    for n, c, q, m in (('white', '#f1f2ee', .45, .1), ('white-worn', '#d8d9d2', .6, 0), ('rubber', '#26262b', .8, 0), ('concrete', '#c4c0b6', .85, 0), ('concrete-dark', '#a8a49b', .9, 0),
                       ('slab-a', '#cdc3b1', .85, 0), ('slab-b', '#c2b7a5', .85, 0), ('slab-c', '#d6cdbd', .85, 0), ('joint', '#8f877b', .95, 0), ('tactile', '#e3b23c', .7, 0),
                       ('orange', '#ea7a2b', .5, 0), ('mirror', '#a9cbe2', .1, .2), ('mirror-edge', '#dfe5e6', .4, .4), ('black', '#2a2a30', .6, 0), ('yellow', '#f2bd2c', .5, 0), ('red', '#d8453c', .5, 0),
                       ('timber', '#a8754c', .65, 0), ('timber-b', '#96653f', .65, 0), ('iron', '#3a3c44', .5, .4), ('steel', '#aab0b4', .4, .6),
                       ('bark', '#6b5145', .9, 0), ('bark-dark', '#4f3c36', .9, 0), ('pine-core', '#3d6b4c', .9, 0), ('pine-a', '#5f9a5c', .85, 0), ('pine-b', '#80b264', .85, 0), ('pine-c', '#a5c973', .85, 0)):
        swatch(n, c, q, m)

def paving(w=40., d=4.6):
    """Slabs laid in half bond, with a kerb on both long sides and a yellow warning strip before the rail."""
    r = random.Random(5); add(box((w, .05, d), (0, -.03, 0)), 'joint')
    for x in (-1, 1): add(box((w, .16, .16), (0, -.02, x * (d / 2 + .06)), .015), 'concrete')
    rows = round(d / .5)
    for j in range(rows):
        z = -d / 2 + d * (j + .5) / rows; strip = j == rows - 2; step = .5 if strip else 1.; n = round(w / step)
        for i in range(n):
            x = -w / 2 + (i + .5) * step + (0 if strip or j % 2 else .25)
            if x + step / 2 > w / 2 + .3: continue
            add(box((step - .018, .03, d / rows - .018), (x, .004 + r.uniform(-.002, .003), z), .004, 1), 'tactile' if strip else r.choice(['slab-a', 'slab-a', 'slab-b', 'slab-c']))

def sea_rail(w=4.):
    add(prism([(-.16, -.35), (.16, -.35), (.16, .20), (.13, .24), (-.13, .24), (-.16, .20)], -w / 2, w / 2, SIDE, .008), 'concrete')
    for x in (-1, 0, 1): add(box((.012, .30, .325), (x * w / 3.02, .08, 0)), 'concrete-dark')
    for x in (-w / 4, w / 4):
        add(lathe([(0, .23), (.085, .23), (.085, .245), (.045, .255), (.045, 1.10), (.05, 1.10), (.05, 1.13), (.032, 1.155), (0, 1.16)], 20, 'y', (x, 0, 0)), 'white')
        for a in range(4): add(lathe([(0, .262), (.009, .262), (.009, .244)], 6, 'y', (x + .066 * math.cos(a * 1.571 + .785), 0, .066 * math.sin(a * 1.571 + .785))), 'steel')
    for y, q in ((1.04, .036), (.78, .024), (.54, .024)):
        add(tube([(-w / 2, y, 0), (w / 2, y, 0)], q, 14), 'white')
        for x in (-w / 4, w / 4): add(lathe([(q + .012, -.05), (q + .012, .05)], 14, 'x', (x, y, 0)), 'white-worn')

def mirror():
    add(lathe([(0, 0), (.10, 0), (.10, .012), (.045, .03), (.042, 2.95), (.02, 2.985), (0, 2.99)], 18, 'y'), 'orange')
    for s in (-1, 1):
        t = Matrix.Translation((s * .40, 2.55, -.06)) @ Matrix.Rotation(math.pi - s * .62, 4, 'Y') @ Matrix.Rotation(.12, 4, 'X')
        for prof, c in ((([(0, .055), (.12, .051), (.22, .039), (.31, .018), (.355, 0)]), 'mirror'), ([(.355, -.004), (.375, .02), (.395, .012), (.395, -.03), (.30, -.075), (0, -.09)], 'orange'), ([(.352, .001), (.364, .018), (.378, .02)], 'mirror-edge')):
            o = lathe(prof, 40, 'z'); warp(o, lambda p: t @ p); add(o, c)
        hood = prism([(.44 * math.cos(a), .44 * math.sin(a)) for a in [math.radians(20 + 140 * i / 16) for i in range(17)]] + [(.415 * math.cos(a), .415 * math.sin(a)) for a in [math.radians(160 - 140 * i / 16) for i in range(17)]], -.05, .17)
        warp(hood, lambda p: t @ p); add(hood, 'orange')
        add(tube([(0, 2.55, 0), (s * .2, 2.55, .02), (s * .40, 2.55, .02)], .022, 10), 'orange')

def arrows(w=2.4, h=.5):
    """Yellow and black chevrons, both ways from the middle, facing the street (-z)."""
    for x in (-w * .36, w * .36): add(lathe([(.03, -.1), (.03, 1.12), (0, 1.14)], 14, 'y', (x, 0, .03)), 'white')
    y0 = .62; add(box((w, h, .016), (0, y0 + h / 2, -.012), .006), 'yellow'); add(box((w + .04, h + .04, .01), (0, y0 + h / 2, -.002), .004), 'white')
    for s in (-1, 1):
        for i in range(3):
            x = s * (.12 + i * .33); m = y0 + h / 2; k = h / 2 - .035
            add(prism([(x, m - k), (x + s * .17, m - k), (x + s * .35, m), (x + s * .17, m + k), (x, m + k), (x + s * .18, m)], -.0225, -.018), 'black')

def bench(w=1.8):
    for x in (-w * .36, w * .36):
        leg = curve([(x, .02, .24), (x, .22, .20), (x, .40, .23)], 6); add(tube(leg, .018, 8), 'iron')
        add(tube(curve([(x, .02, -.24), (x, .22, -.18), (x, .41, -.17), (x, .62, -.22), (x, .84, -.29)], 6), .018, 8), 'iron'); add(tube([(x, .40, .24), (x, .40, -.18)], .016, 8), 'iron')
        for z in (.24, -.24): add(lathe([(0, 0), (.04, 0), (.04, .012), (.016, .03)], 12, 'y', (x, 0, z)), 'iron')
        add(tube(curve([(x, .41, .23), (x, .60, .20), (x, .64, .02), (x, .60, -.2)], 6), .013, 8), 'iron')
    for i in range(4): add(box((w, .032, .088), (0, .432 - .006 * abs(i - 1.5), .185 - i * .104), .008), ('timber', 'timber-b')[i % 2])
    for i in range(3): add(box((w, .092, .028), (0, .555 + i * .112, -.176 - i * .034), .008, 2, Matrix.Rotation(-.28, 3, 'X')), ('timber-b', 'timber')[i % 2])

def life_ring():
    add(lathe([(.04, -.1), (.04, 1.62), (.02, 1.65), (0, 1.65)], 14, 'y', (0, 0, .06)), 'white'); add(box((.66, .80, .02), (0, 1.12, .03), .02), 'white')
    ring = [(.24 + .058 * math.cos(a), .058 * math.sin(a)) for a in (i / 12 * 2 * math.pi for i in range(12))]
    bm = bmesh.new(); n = 48; rows = [[bm.verts.new((r * math.cos(i / n * 6.2832), 1.12 + r * math.sin(i / n * 6.2832), -.035 + z)) for r, z in ring] for i in range(n)]
    other = bmesh.new(); rows_b = [[other.verts.new(v.co) for v in q] for q in rows]
    for i in range(n):
        t, q = (other, rows_b) if (i // 6) % 2 else (bm, rows)
        for j in range(12): t.faces.new((q[i][j], q[i][(j + 1) % 12], q[(i + 1) % n][(j + 1) % 12], q[(i + 1) % n][j]))
    for b, c in ((bm, 'orange'), (other, 'white')):
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS'); bmesh.ops.reverse_faces(b, faces=b.faces) if sum(((f.calc_center_median() - Vector((0, 1.12, -.035))).normalized().dot(f.normal)) for f in b.faces) < 0 else None
        add(link(b, 'panel'), c)
    add(tube([(.315 * math.cos(a) * (1 + .05 * math.sin(a * 8)), 1.12 + .315 * math.sin(a) * (1 + .05 * math.sin(a * 8)), -.035) for a in (i / 64 * 2 * math.pi for i in range(64))], .008, 6, True), 'white-worn')

def limb(points, r0, r1, colour, n=9):
    """A tapered, slightly knotty branch."""
    pts = [Vector(p) for p in points]; o = tube(pts, 1, n); k = len(pts); me = o.data
    for i, v in enumerate(me.vertices):
        ring = i // n; c = pts[ring]; rad = r0 + (r1 - r0) * ring / (k - 1); knot = 1 + .16 * math.sin(ring * 2.3 + (i % n) * 1.9)
        v.co = c + (v.co - c) * rad * knot
    add(o, colour, smooth=70)
def pine(seed, h=6.2, lean=1.7):
    r = random.Random(seed); green = {k: bmesh.new() for k in ('pine-a', 'pine-b', 'pine-c')}; core = bmesh.new()
    trunk = curve([(0, -.2, 0), (lean * .10, h * .18, .10), (lean * .02, h * .36, -.12), (lean * .42, h * .56, .08), (lean * .62, h * .74, -.06), (lean, h * .9, 0)], 6)
    limb(trunk, .21, .05, 'bark', 11)
    def pad(c, R):
        s = Vector((R, R * r.uniform(.36, .46), R * r.uniform(.72, .95))); m = Matrix.Translation(c) @ Matrix.Diagonal((s.x * .74, s.y * .6, s.z * .74, 1)); bmesh.ops.create_icosphere(core, subdivisions=2, radius=1, matrix=m)
        for i in range(round(170 * R * R + 50)):
            a = r.uniform(0, 6.283); u = r.uniform(-.8, 1); q = math.sqrt(max(0, 1 - u * u)); d = Vector((q * math.cos(a), u, q * math.sin(a))); at = Vector(c) + Vector((d.x * s.x, d.y * s.y, d.z * s.z)) * r.uniform(.8, 1)
            axis = (Vector((d.x, .75 + max(0, u), d.z))).normalized(); side = axis.orthogonal().normalized(); other = axis.cross(side)
            b = green['pine-c' if u > .72 and r.random() < .6 else 'pine-b' if u > .25 and r.random() < .7 else 'pine-a']
            for k in range(7):  # needles fan out from one point like a brush
                t = k / 7 * 6.283 + r.random(); out = side * math.cos(t) + other * math.sin(t); tip = (axis * r.uniform(.5, .95) + out * .75).normalized() * r.uniform(.17, .27); across = axis.cross(out).normalized() * .017
                b.faces.new([b.verts.new(at + p) for p in (-across, across, tip + across * .35, tip - across * .35)])
    at = lambda t: Vector(trunk[min(len(trunk) - 1, round(t * (len(trunk) - 1)))])
    pad(at(1) + Vector((.1, .12, 0)), 1.0)
    for i, (t, a, l, R) in enumerate(((.90, 2.5, .9, .72), (.84, -.5, 1.15, .85), (.74, .7, 1.5, 1.0), (.68, 3.4, 1.1, .8), (.60, -1.2, 1.35, .9), (.52, .2, 1.9, 1.05), (.46, 2.2, 1.1, .7))):
        a += r.uniform(-.3, .3); s = at(t); e = s + Vector((math.cos(a) * l + .35, r.uniform(.05, .3), math.sin(a) * l)); mid = s.lerp(e, .5) + Vector((0, -.10, 0))
        limb(curve([s, mid, e], 5), .075 * (1.25 - t * .5), .025, 'bark-dark', 7); pad(e + Vector((0, .10, 0)), R)
        if R > .84: pad(s.lerp(e, .55) + Vector((r.uniform(-.2, .2), .22, r.uniform(-.4, .4))), R * .6)
    add(link(core, 'panel'), 'pine-core', 'leaves', 180)
    for k, bm in green.items(): add(link(bm, 'panel'), k, 'leaves', 180)

if __name__ == '__main__':
    out, shots, fast = sys.argv[1], sys.argv[2], '--fast' in sys.argv
    reset(); colours()
    for n, f in (('paving', paving), ('sea-rail-400', sea_rail), ('traffic-mirror', mirror), ('arrow-board', arrows), ('bench', bench), ('life-ring', life_ring), ('pine-a', lambda: pine(4)), ('pine-b', lambda: pine(9, 5.2, 2.3))): item[0] = n; f()
    made = finish(out, 'street-end', ao=0 if fast else 96, floor=False)
    os.makedirs(shots, exist_ok=True); roots = {o.name: o for o in bpy.data.objects if o.type == 'EMPTY'}
    for n, x, z in (('paving', 0, 0), ('sea-rail-400', 0, 2.2), ('traffic-mirror', -1.7, 1.7), ('arrow-board', 0, 1.9), ('bench', 1.9, .6), ('life-ring', 3, 1.8), ('pine-a', -4.5, 5), ('pine-b', 3.5, 6)): roots[n].location = (x, -z, 0)
    bpy.context.view_layer.update()
    picture(f'{shots}/all.png', (.8, 2.0, -8), (0, 2.2, 3), (1400, 900), 50, 32, sun=(-2, 3, -2.5))
    picture(f'{shots}/near.png', (.2, 1.6, -2.6), (.4, 1.2, 2), (1400, 900), 55, 32, sun=(-2, 3, -2.5))

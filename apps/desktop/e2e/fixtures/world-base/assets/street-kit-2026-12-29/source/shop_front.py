"""Upper-floor fittings of the shops: sliding windows with curtains, flower boxes, iron rails, air conditioner units.
All models are in one file and share one palette. Origins: windows and rails, bottom centre of the opening on the glass plane, +Z out;
air conditioners, bottom centre. Usage: python shop_front.py out.glb preview-folder [--fast]"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit

# (width, height, frame). wood: brown timber, cream: painted timber, alu: aluminium with a shutter box, grey: plain aluminium, lattice: shop of the sweets
WINDOWS = [(1.6, 1.3, 'wood'), (1.6, 1.4, 'wood'), (1.4, 1.2, 'wood'), (1.6, 1.93, 'wood'),
           (1.6, 1.1, 'cream'), (1.2, 1.2, 'cream'), (1.0, 1.2, 'cream'), (1.2, 1.1, 'cream'), (1.0, 1.1, 'cream'), (1.4, 1.2, 'cream'),
           (2.3, 1.05, 'alu'), (2.0, 1.05, 'alu'), (2.0, 1.0, 'alu'), (1.4, 1.0, 'grey'), (1.2, 1.0, 'grey'), (1.5, 1.0, 'grey'), (1.0, .9, 'grey'), (1.8, 1.0, 'grey'),
           (1.1, 1.1, 'lattice')]
name_of = lambda w, h, style: f'window-{style}-{round(w * 100)}x{round(h * 100)}'

def colours():
    swatch('wood', '#76563f', .6); swatch('wood-light', '#a9794f', .6); swatch('cream', '#ece6d8', .55); swatch('alu', '#b4babf', .4, .6); swatch('grey', '#7f878f', .45, .6)
    swatch('rubber', '#26262b', .8); swatch('room', '#4a4557', .9); swatch('curtain-a', '#f1e8d8', .9); swatch('curtain-b', '#c9d5dc', .9); swatch('curtain-c', '#e3c3b4', .9); swatch('lace', '#dcdad6', .9)
    swatch('steel', '#9aa1a6', .45, .7); swatch('iron', '#34343b', .55, .4); swatch('ivory', '#e6e2d6', .5); swatch('ivory-dark', '#c4c0b4', .55); swatch('fan', '#42464d', .6); swatch('soil', '#4d3a30', .95)
    swatch('leaf-a', '#6fa550', .8); swatch('leaf-b', '#8cc05f', .8); swatch('leaf-c', '#4f8449', .8); swatch('pink', '#f08fae', .8); swatch('white', '#fbf3ee', .8); swatch('rose', '#d9486c', .8); swatch('yellow', '#f3cf5a', .8); swatch('label', '#4f8fc4', .5)
    swatch('shoji', '#f3ead6', .9)

def bars(x0, y0, x1, y1, t, z0, z1, colour, bottom=None, bevel=.004):
    """A rectangular frame outside x0..x1, y0..y1."""
    b = bottom or t; z, d = (z0 + z1) / 2, z1 - z0
    add(box((x1 - x0 + 2 * t, t, d), ((x0 + x1) / 2, y1 + t / 2, z), bevel), colour); add(box((x1 - x0 + 2 * t, b, d), ((x0 + x1) / 2, y0 - b / 2, z), bevel), colour)
    for x in (x0 - t / 2, x1 + t / 2): add(box((t, y1 - y0, d), (x, (y0 + y1) / 2, z), bevel), colour)
def strip(profile, x0, x1, colour, bevel=.003): add(prism(profile, x0, x1, SIDE, bevel), colour)
def sheet(rows, colour, group='body', smooth=180):
    """A surface through a grid of points, facing +z when rows go up and points go right."""
    bm = bmesh.new(); v = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(v, v[1:]):
        for i in range(len(a) - 1): bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    return add(link(bm, 'panel'), colour, group, smooth)
def curtain(x0, x1, h, z, colour, tie=None, folds=None, depth=.014):
    """Pleated cloth. tie: side (-1 or 1) towards which it is gathered at two fifths of the height."""
    n = (folds or max(3, round((x1 - x0) / .075))) * 6; rows = []
    levels = [i / 14 for i in range(15)] if tie else [0, .04, .5, .96, 1]
    for t in levels:
        g = 0
        if tie: g = .72 * math.exp(-((t - .36) / .17) ** 2) if t > .36 else .72 - .34 * ((.36 - t) / .36) ** .8
        a, b = (x0, x1 - (x1 - x0) * g) if tie == -1 else (x0 + (x1 - x0) * g, x1) if tie else (x0, x1)
        rows.append([(a + (b - a) * i / n + .004 * math.sin(i * 1.7), h * t, z + depth * (1 - .3 * g) * math.sin(i / 6 * 2 * math.pi) * (1 + .25 * math.sin(i * .9)) ) for i in range(n + 1)])
    sheet(rows, colour)
    if tie:
        c = x0 + (x1 - x0) * .14 if tie == -1 else x1 - (x1 - x0) * .14
        add(box(((x1 - x0) * .29, .035, .04), (c, h * .36, z + .004), .01), 'rubber' if colour == 'lace' else 'wood-light')

def window(w, h, style, seed):
    r = random.Random(seed); timber = style in ('wood', 'cream', 'lattice'); frame = {'lattice': 'wood'}.get(style, style)
    x0, x1 = -w / 2, w / 2; t = .062 if timber else .05
    bars(x0, 0, x1, h, t, -.115, .108, frame, bevel=.006)
    strip([(-.02, -t + .004), (.165, -t - .022), (.165, -t - .05), (.150, -t - .055), (.150, -t - .042), (-.02, -t - .042)], x0 - t - .05, x1 + t + .05, frame)
    top = h + t
    if style == 'alu':  # shutter box and its rails
        strip(rounded([(-.02, top), (.17, top), (.17, top + .15), (.13, top + .20), (-.02, top + .20)], [.002, .02, .03, .02, .002], 4), x0 - t - .03, x1 + t + .03, frame, .004)
        for y in (.05, .10): strip([(.168, top + y), (.174, top + y + .004), (.174, top + y + .012), (.168, top + y + .016)], x0 - t - .02, x1 + t + .02, 'grey', 0)
        for x in (x0 - t / 2, x1 + t / 2): add(box((.034, h + t, .03), (x, h / 2, .118), .004), frame)
    else: strip([(-.02, top - .004), (.15, top - .004), (.15, top + .012), (-.02, top + .045)], x0 - t - .04, x1 + t + .04, frame)
    # Two sashes on two tracks, the right one outside.
    s, low, half = (.045, .07, w / 2 + .022) if timber else (.032, .048, w / 2 + .016)
    for a, b, z in ((x0, x0 + half, .0), (x1 - half, x1, .042)):
        bars(a + s, low, b - s, h - s, s, z, z + .034, frame, low)
        bars(a + s + .006, low + .006, b - s - .006, h - s - .006, .008, z + .008, z + .026, 'rubber', bevel=0)
        add(prism(rect(a + s, low, b - s, h - s), z + .014, z + .018), 'room', 'glass')
        if style in ('wood', 'cream'):
            m = .018; y = low + (h - s - low) * .64
            add(box((b - a - 2 * s, m, .026), ((a + b) / 2, y, z + .017), .004), frame)
            if style == 'cream': add(box((m, h - s - low, .024), ((a + b) / 2, (h - s + low) / 2, z + .017), .004), frame)
        if style == 'lattice':
            k = round((b - a) / .062)
            for i in range(1, k): add(box((.015, h - s - low, .022), (a + (b - a) * i / k, (h - s + low) / 2, z + .044), .002), frame)
            for f in (.33, .67): add(box((b - a - 2 * s, .015, .018), ((a + b) / 2, low + (h - s - low) * f, z + .042), .002), frame)
    add(lathe([(0, 0), (.018, 0), (.018, .012), (0, .012)], 14, 'z', (x0 + half - s / 2, h * .48, .034)), 'steel'); add(box((.012, .05, .01), (x0 + half - s / 2, h * .48 + .02, .048), .003), 'steel')
    for x in (x0 + .09, x1 - .09): add(box((.02, .012, .004), (x, -t - .02, .152)), 'rubber')  # drain holes
    add(prism(rect(x0, 0, x1, h), -.112, -.108), 'shoji' if style == 'lattice' else 'room')
    if style == 'lattice': return
    cloth = r.choice(['curtain-a', 'curtain-b', 'curtain-c']); kind = r.choice(['tied', 'tied', 'open', 'lace'])
    add(lathe([(0, x0), (.008, x0), (.008, x1), (0, x1)], 8, 'x', (0, h - .03, -.052)), 'steel')
    if kind == 'tied':
        curtain(x0, x0 + w * .40, h - .035, -.055, cloth, -1); curtain(x1 - w * .40, x1, h - .035, -.055, cloth, 1); curtain(x0, x1, h - .04, -.086, 'lace', depth=.008)
    elif kind == 'open':
        curtain(x0, x0 + w * .2, h - .035, -.06, cloth, depth=.022); curtain(x1 - w * .26, x1, h - .035, -.06, cloth, depth=.022)
        curtain(x0 + w * .45, x1, h - .04, -.09, 'lace', depth=.008)
    else: curtain(x0, x1, h - .035, -.07, 'lace'); curtain(x0, x0 + w * .16, h - .035, -.045, cloth, depth=.018)

# ------------------------------------------------------------ flower box
def leaf(bm, at, turn, tilt, size, layer, u):
    m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Y') @ Matrix.Rotation(tilt, 4, 'X')
    v = [bm.verts.new(m @ Vector(p) ) for p in ((0, 0, 0), (size * .42, size * .12, size * .45), (size * .3, size * .06, size * .9), (0, -.02 * size, size * 1.05), (-size * .3, size * .06, size * .9), (-size * .42, size * .12, size * .45), (0, .0, size * .5))]
    for a, b, c in ((0, 1, 6), (1, 2, 6), (2, 3, 6), (3, 4, 6), (4, 5, 6), (5, 0, 6)): bm.faces.new((v[a], v[b], v[c]))
def flower_box(w, seed):
    r = random.Random(seed); d, h = .20, .17
    for y in (0, .086):  # two boards
        for z in (0, d): add(box((w, .084, .016), (0, y + .042, .03 + z), .004), 'wood-light')
        for x in (-w / 2 + .008, w / 2 - .008): add(box((.016, .084, d), (x, y + .042, .03 + d / 2), .004), 'wood-light')
    add(box((w - .03, .01, d - .015), (0, .14, .03 + d / 2)), 'soil'); add(box((w - .03, .012, d - .02), (0, .008, .03 + d / 2)), 'wood')
    for x in (-w * .33, w * .33):  # iron strap brackets
        add(tube([(x, -.13, .012), (x, -.015, .012), (x, -.006, .06), (x, -.006, d + .05), (x, .05, d + .056)], .007, 6), 'iron')
        add(tube([(x, -.12, .014), (x, -.09, .09), (x, -.012, d)], .006, 6), 'iron')
    green = {k: bmesh.new() for k in ('leaf-a', 'leaf-b', 'leaf-c')}; bloom = {k: bmesh.new() for k in ('pink', 'white', 'rose', 'yellow')}
    for i in range(round(w * 210)):
        x = r.uniform(-w / 2 + .02, w / 2 - .02); z = .03 + r.uniform(.02, d + .03); up = r.random(); bump = .13 + .06 * math.sin(x * 9 + seed)
        y = .13 + bump * up; k = 'leaf-c' if up < .35 else r.choice(['leaf-a', 'leaf-a', 'leaf-b'])
        if z > d + .02: y -= r.uniform(.03, .17)  # some hang over the edge
        leaf(green[k], (x, y, z), math.atan2(x - r.uniform(-w / 2, w / 2), z - .1) * .5 + r.uniform(-1.2, 1.2), r.uniform(-.7, .35), r.uniform(.05, .08), None, None)
    mix = r.sample(['pink', 'white', 'rose'], 2)
    for i in range(round(w * 17)):
        cx = -w / 2 + .05 + (w - .1) * (i + r.random() * .7) / (w * 17); cz = .07 + r.uniform(.03, d + .02); cy = (.20 if cz < d else .13) + .13 * r.random() + .05 * math.sin(cx * 9 + seed); k = mix[int(cx * 3 + 9) % 2]
        for j in range(5):  # a head of small five-petalled flowers
            a = r.uniform(0, 6.28); q = Vector((cx + .036 * math.cos(a), cy + r.uniform(-.008, .018), cz + .036 * math.sin(a))); m = Matrix.Translation(q) @ Matrix.Rotation(r.uniform(-.5, .5), 4, 'Z') @ Matrix.Rotation(r.uniform(.2, 1.2), 4, 'X'); s = r.uniform(.024, .031)
            for e in range(5):
                t = e / 5 * 2 * math.pi; f = lambda rad, da, up: m @ Vector((rad * math.cos(t + da), up, rad * math.sin(t + da)))
                bloom[k].faces.new([bloom[k].verts.new(p) for p in (f(0, 0, 0), f(s, -.5, .003), f(s * 1.15, 0, .005), f(s, .5, .003))])
            c = [bloom['yellow'].verts.new(m @ Vector((.008 * math.cos(t), .005, .008 * math.sin(t)))) for t in (0, 1.57, 3.14, 4.71)]; bloom['yellow'].faces.new(c)
    for k, bm in {**green, **bloom}.items(): add(link(bm, 'panel'), k, 'leaves', 180)

def rail(w, h):
    z = .19; x0, x1 = -w / 2 - .06, w / 2 + .06
    for y, s in ((h, .022), (.06, .016), (h - .11, .012)): add(box((x1 - x0, s, s), (0, y, z), .003), 'iron')
    for x in (x0, x1):
        for y in (h, .06): add(box((.018, .018, z - .06), (x, y, z / 2 + .03), .003), 'iron')
        add(box((.022, h + .02, .022), (x, h / 2 + .02, z), .003), 'iron'); add(lathe([(0, 0), (.02, .004), (.012, .018), (.018, .034), (0, .05)], 12, 'y', (x, h + .03, z)), 'iron')
        for y in (h, .06): add(box((.05, .07, .008), (x, y, .062), .003), 'iron')
    n = round((x1 - x0) / .105)
    for i in range(1, n):  # balusters with a belly, rings between them under the top bar
        x = x0 + (x1 - x0) * i / n
        add(tube(curve([(x, .06, z), (x, .06 + (h - .17) * .22, z + .045), (x, .06 + (h - .17) * .5, z + .035), (x, .06 + (h - .17) * .8, z + .004), (x, h - .11, z)], 4), .0065, 6), 'iron')
    for i in range(n): add(tube([(x0 + (x1 - x0) * (i + .5) / n + .042 * math.cos(a), h - .055 + .042 * math.sin(a), z) for a in (j / 16 * 2 * math.pi for j in range(16))], .005, 5, True), 'iron')

# ------------------------------------------------------------ air conditioner
def unit(w, h, d, fans):
    y0, y1 = .06, h + .06; zf = d / 2
    add(prism(rounded(rect(-w / 2, y0, w / 2, y1), .022), -d / 2, zf, FRONT, .010), 'ivory')
    add(box((w + .012, .022, d + .012), (0, y1 - .004, 0), .008), 'ivory-dark')
    for x in (-w * .34, w * .34): add(box((.05, .035, d + .05), (x, .042, 0), .005), 'steel'); add(box((.07, .025, d + .02), (x, .0125, 0), .005), 'rubber')
    cx = -w * .13; R = min(h / fans * .43, w * .33)
    for f in range(fans):
        cy = y0 + h * (f + .5) / fans; at = (cx, cy, zf)
        add(lathe([(R + .016, 0), (R + .014, .010), (R + .002, .012), (R - .004, .002)], 40, 'z', at), 'ivory-dark'); add(lathe([(0, .0015), (R, .0015)], 40, 'z', at), 'fan')
        for i in range(3):  # blades seen through the guard
            a = i / 3 * 2 * math.pi + .4; ring = [(cx + rad * math.cos(a + da), cy + rad * math.sin(a + da), zf + up) for rad, da, up in ((R * .22, -.25, .003), (R * .92, -.1, .003), (R * .95, .75, .008), (R * .22, .7, .006))]
            bm = bmesh.new(); bm.faces.new([bm.verts.new(p) for p in ring]); add(link(bm, 'panel'), 'grey')
        for i in range(1, 7): add(tube([(cx + R * i / 6.4 * math.cos(t), cy + R * i / 6.4 * math.sin(t), zf + .016) for t in (j / 28 * 2 * math.pi for j in range(28))], .0022, 4, True), 'ivory')
        for i in range(12): a = i / 12 * 2 * math.pi; add(tube([(cx + R * .16 * math.cos(a), cy + R * .16 * math.sin(a), zf + .019), (cx + (R + .006) * math.cos(a), cy + (R + .006) * math.sin(a), zf + .012)], .0026, 4), 'ivory')
        add(lathe([(0, .024), (R * .15, .022), (R * .17, .014)], 20, 'z', at), 'ivory-dark')
    x = w * .5 - .012 - w * .11  # service side: slots, label, valve cover with the pipes
    for i in range(9): add(box((w * .16, .008, .004), (x, y1 - .07 - i * .02, zf + .001)), 'fan')
    add(box((w * .13, .05, .002), (x, y0 + h * .34, zf + .0015)), 'label'); add(box((w * .13, .02, .0025), (x, y0 + h * .34 - .032, zf + .0015)), 'white')
    add(box((.05, h * .42, d * .55), (w / 2 + .022, y0 + h * .28, -d * .1), .012), 'ivory-dark')
    add(tube(curve([(w / 2 + .03, y0 + h * .16, -d * .05), (w / 2 + .09, y0 + h * .10, -d * .05), (w / 2 + .11, y0 + h * .22, -d * .3), (w / 2 + .10, y0 + h * .45, -d / 2 - .02)], 5), .022, 10), 'ivory')
    add(tube(curve([(w / 2 - .06, y0 + .02, -d * .4), (w / 2 + .03, .03, -d * .45), (w / 2 + .10, .012, -d * .3), (w / 2 + .2, .012, -d * .1)], 5), .009, 8), 'ivory-dark')
def bracket():
    for x in (-.27, .27):
        add(box((.04, .006, .42), (x, -.006, .02), .002), 'steel'); add(box((.006, .04, .42), (x - .017, -.026, .02), .002), 'steel'); add(box((.04, .36, .006), (x, -.17, -.19), .002), 'steel')
        add(tube([(x, -.31, -.185), (x, -.02, .19)], .010, 6), 'steel')
        for y in (-.05, -.29): add(lathe([(0, 0), (.011, 0), (.011, .009), (0, .009)], 6, 'z', (x, y, -.187)), 'iron')
def duct(h):
    """Slim cover for the pipes, from the unit up to the wall cap. Back at z = 0."""
    add(prism(rounded(rect(-.04, 0, .04, h), .012), 0, .062, FRONT, .010), 'ivory'); add(prism(rounded(rect(-.05, h - .02, .05, h + .10), .03), 0, .078, FRONT, .014), 'ivory')
    for y in (.02, h * .5): add(box((.09, .05, .070), (0, y, .034), .010), 'ivory-dark')

def build(fast):
    for i, (w, h, style) in enumerate(WINDOWS): item[0] = name_of(w, h, style); window(w, h, style, 11 + i)
    for i, w in enumerate((1.6, 1.61, 1.3)): item[0] = ('flower-box-160-a', 'flower-box-160-b', 'flower-box-130')[i]; flower_box(w, 3 + i)
    for w, h in ((1.6, .78), (2.0, .5)): item[0] = f'rail-{round(w * 100)}x{round(h * 100)}'; rail(w, h)
    for n, a in {'ac-80x60': (.8, .6, .29, 1), 'ac-95x80': (.95, .8, .35, 1), 'ac-95x110': (.95, 1.1, .34, 2)}.items(): item[0] = n; unit(*a)
    item[0] = 'ac-bracket'; bracket(); item[0] = 'ac-duct-120'; duct(1.2); item[0] = 'ac-duct-220'; duct(2.2)

if __name__ == '__main__':
    out, shots, fast = sys.argv[1], sys.argv[2], '--fast' in sys.argv
    reset(); colours(); build(fast)
    made = finish(out, 'shop-front', ao=0 if fast else 128, floor=False)
    os.makedirs(shots, exist_ok=True)
    roots = {o.name: o for o in bpy.data.objects if o.type == 'EMPTY'}
    def lay(names, path, eye, look, fov=35):
        for r in roots.values():
            for c in r.children: c.hide_render = True
        for n, x, y in names:
            roots[n].location = (x, 0, y)
            for c in roots[n].children: c.hide_render = False
        bpy.context.view_layer.update(); picture(path, eye, look, (1300, 800), fov, 40, sun=(2.2, 3.4, 3.6))
    lay([(name_of(1.6, 1.3, 'wood'), -2.2, .3), ('flower-box-160-a', -2.2, -.02), (name_of(1.6, 1.1, 'cream'), 0, .3), ('flower-box-160-b', 0, -.02), (name_of(2.0, 1.05, 'alu'), 2.4, .3), ('rail-200x50', 2.4, .3)], f'{shots}/windows.png', (.6, 1.3, 6.2), (0, .85, 0), 50)
    lay([(name_of(1.6, 1.3, 'wood'), 0, .3), ('flower-box-160-a', 0, -.02)], f'{shots}/near.png', (.9, 1.1, 2.6), (0, .7, 0), 42)
    lay([('ac-80x60', -1.2, .4), ('ac-bracket', -1.2, .4), ('ac-95x80', 0, 0), ('ac-95x110', 1.3, 0), ('ac-duct-120', 2.0, .3)], f'{shots}/ac.png', (.9, 1.2, 4.0), (.2, .6, 0), 42)

"""A small Japanese delivery van (our own shape, no real make). python kei_van.py out.glb [preview-dir]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import kit

W, WB, R = 1.475, 2.43, .285
def smooth(a, b, x): t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def bend(p):
    """The body is cut out of a straight block and bent here: sides lean in above the waist, nose and screen bulge, the roof is crowned."""
    x, y, z = p; k = x / .7375
    s = 1 - .125 * smooth(.95, 1.95, y) - .018 * smooth(.62, .24, y) - .06 * smooth(.9, 1.78, z) ** 1.5 - .022 * smooth(-1.1, -1.72, z)
    s += .010 * math.exp(-((y - .93) / .05) ** 2) - .008 * math.exp(-((y - .80) / .10) ** 2)
    return Vector((x * s, y - .04 * k * k * smooth(1.55, 1.86, y), z - .095 * k * k * smooth(.45, 1.55, z) + .035 * k * k * smooth(-1.2, -1.7, z)))

LINE = curve([(1.665, .235), (1.735, .32), (1.752, .45), (1.748, .58), (1.728, .72), (1.69, .85), (1.62, .955), (1.50, 1.035), (1.33, 1.235), (1.15, 1.455), (.985, 1.655), (.88, 1.765), (.74, 1.835), (.50, 1.868),
              (0, 1.887), (-.6, 1.890), (-1.15, 1.875), (-1.44, 1.835), (-1.585, 1.74), (-1.645, 1.58), (-1.685, 1.25), (-1.705, .95), (-1.712, .6), (-1.70, .36), (-1.65, .235)], 5)
def block(inset, radius, lo=None):
    pts = grow(LINE, -inset) if inset else LINE
    if lo is not None: pts = [(z, max(lo, y)) for z, y in pts]
    out = []
    for p in pts:
        if not out or (Vector(p) - Vector(out[-1])).length > 1e-4: out.append(p)
    return prism(out, -W / 2 + inset, W / 2 - inset, SIDE, max(.004, radius - inset), 5, 'block')
CORNER = .085

def build():
    reset(); parts.clear()
    PAINT = swatch('paint', '#e8e8e6', .28); LOWER = swatch('lower', '#8a8d92', .55); TRIM = swatch('trim', '#26272b', .6); RUBBER = swatch('rubber', '#1b1b1e', .85); TYRE = swatch('tyre', '#2a2a2d', .9)
    STEEL = swatch('steel', '#b9bdc1', .35, .8); CHROME = swatch('chrome', '#dfe3e6', .12, 1); SEAT = swatch('seat', '#5b6072', .9); DASH = swatch('dash', '#3f4048', .75); LINER = swatch('liner', '#a9a498', .85)
    CARD = swatch('card', '#c39f6d', .9); TAPE = swatch('tape', '#dcc89b', .5); PIPE = swatch('pipe', '#b6bcc0', .5); DARK = swatch('dark', '#0f1012', .95); WHITE = swatch('white', '#f4f1ea', .4)
    RED = swatch('red', '#c0202a', .25); AMBER = swatch('amber', '#f08a1c', .25); CLEAR = swatch('clear', '#f7f4e8', .2); BLUE = swatch('blue', '#3d6f9f', .6); ALU = swatch('alu', '#c6cbcf', .4, .7); FLOOR = swatch('floor', '#55565c', .9)

    # Window openings. Side ones are (z, y), the screens (x, height).
    front = rounded([(1.215, 1.085), (.40, 1.085), (.40, 1.73), (.695, 1.73)], [.045, .05, .05, .06])
    middle = rounded([(.265, 1.085), (-.565, 1.085), (-.565, 1.735), (.265, 1.735)], .055)
    back = rounded([(-.69, 1.085), (-1.545, 1.085), (-1.475, 1.70), (-1.44, 1.735), (-.69, 1.735)], [.05, .06, .05, .05, .05])
    a, b = Vector((1.455, 1.085)), Vector((.945, 1.70)); up = (b - a).normalized(); out = Vector((up.y, -up.x)); tall = (b - a).length
    tilt = Matrix(((1, 0, 0, 0), (0, up.y, out.y, a.y), (0, up.x, out.x, a.x), (0, 0, 0, 1)))
    screen = rounded([(-.655, 0), (.655, 0), (.665, tall), (-.665, tall)], [.06, .06, .085, .085], 6)
    hatch = rounded([(-.565, 1.09), (.565, 1.09), (.55, 1.66), (-.55, 1.66)], .07, 6)
    side_doors = [front, middle, back]

    shell = block(0, CORNER); cut(shell, block(.045, CORNER, .50))
    # wheel arches
    for z in (WB / 2, -WB / 2):
        cut(shell, lathe([(0, -.8), (.352, -.8), (.352, .8), (0, .8)], 40, 'x', (0, R, z)))
        cut(shell, prism(rect(z - .352, .1, z + .352, R), -.8, .8, SIDE))
    for w in side_doors: cut(shell, prism(w, -.9, .9, SIDE))
    cut(shell, prism(screen, -.13, .12, tilt)); cut(shell, prism(hatch, -1.8, -1.55))
    # shut lines, 7 mm wide
    def seam(points, depth=.012, width=.0045):
        ring = prism(grow(points, width), W / 2 - depth, W / 2 + .1, SIDE); cut(ring, prism(grow(points, -width), W / 2 - depth - .1, W / 2 + .2, SIDE))
        other = copy(ring); warp(other, lambda v: Vector((-v.x, v.y, v.z))); other.data.flip_normals()
        cut(shell, *groove(shell, ring, other))
    seam(rounded([(1.315, .72), (1.235, .66), (.92, .55), (.84, .40), (.335, .40), (.335, 1.777), (.715, 1.777), (1.27, 1.13)], [.04, .06, .12, .05, .04, .05, .06, .05]))
    seam(rounded([(.325, .40), (-.63, .40), (-.63, 1.777), (.325, 1.777)], [.04, .06, .05, .05]))
    seam(rounded([(-1.40, .80), (-1.53, .80), (-1.53, .93), (-1.40, .93)], .02), .008, .0025)
    rear = prism(rounded(rect(-.618, .575, .618, 1.785), .07), -1.9, -1.38); cut(rear, prism(rounded(rect(-.611, .582, .611, 1.778), .064), -2, -1.3)); 
    cut(rear, block(.012, CORNER)); cut(shell, *groove(shell, rear))
    # nose: bonnet lid line, lamp pockets, grille, badge place
    lid = prism(rounded([(-.60, .70), (.60, .70), (.62, 1.018), (-.62, 1.018)], .05), 1.4, 1.95); cut(lid, prism(rounded([(-.593, .707), (.593, .707), (.613, 1.011), (-.613, 1.011)], .043), 1.3, 2)); cut(lid, block(.011, CORNER)); cut(shell, *groove(shell, lid))
    lamp = lambda s: rounded([(s * .395, .655), (s * .705, .675), (s * .70, .865), (s * .43, .845)], .035, 5)
    for s in (-1, 1): cut(shell, prism(lamp(s), 1.52, 1.95))
    grille = rounded([(-.335, .735), (.335, .735), (.315, .800), (-.315, .800)], .022)
    cut(shell, prism(grille, 1.64, 1.95))
    for s in (-1, 1): cut(shell, prism(rounded([(s * .628, .66), (s * .80, .66), (s * .80, 1.04), (s * .628, 1.04)], .015), -1.80, -1.60))
    cut(shell, prism(rounded(rect(-.21, .665, .21, .83), .02), -1.80, -1.672))
    for s in (-1, 1):
        for z, y in ((.43, .955), (.225, .955)):
            cut(shell, prism(rounded(rect(z - .055, y - .024, z + .055, y + .024), .022), *sorted((s * (W / 2 - .022), s * (W / 2 + .1))), SIDE))
        cut(shell, prism(rounded(rect(-1.50, 1.005, -.66, 1.022), .006), *sorted((s * (W / 2 - .014), s * (W / 2 + .1))), SIDE))  # sliding door rail
    grid(shell, .075); add(shell, PAINT, smooth=32)

    # Glass and its rubber: thin skins of the same block, cut with the window outlines, so that they follow the body exactly.
    def skin(a, b, *tools):
        s = block(a, CORNER); cut(s, block(b, CORNER))
        whole = None
        for t in tools:
            c = copy(s); cut(c, t, how='INTERSECT'); add_to.append(c)
        drop(s)
    add_to = []
    openings = [(w, SIDE, -.9, .9) for w in side_doors] + [(screen, tilt, -.13, .12), (hatch, FRONT, -1.85, -1.5)]
    skin(.014, .018, *[prism(w, lo, hi, f) for w, f, lo, hi in openings])
    for g in add_to: add(grid(g, .15), CLEAR, 'glass')
    add_to = []
    def ring(w, lo, hi, f):
        t = prism(grow(w, .004), lo, hi, f); cut(t, prism(grow(w, -.016), lo - .1, hi + .1, f)); return t
    skin(-.003, .024, *[ring(w, lo, hi, f) for w, f, lo, hi in openings])
    for g in add_to: add(grid(g, .15), RUBBER)
    add(grid(prism(rect(.255, 1.08, .41, 1.74), -W / 2 - .0015, -W / 2 + .004, SIDE), .15), TRIM); add(grid(prism(rect(.255, 1.08, .41, 1.74), W / 2 - .004, W / 2 + .0015, SIDE), .15), TRIM)  # blacked out door posts

    # Front lamps: reflector bowl, bulb, indicator, cover
    for s in (-1, 1):
        o = prism(lamp(s), 1.50, 1.625); add(grid(o, .08), TRIM)
        for x, r in ((.60, .068),):
            add(lathe([(.012, -.055), (.03, -.045), (.052, -.02), (r, .025), (r + .006, .025), (r + .006, -.03)], 28, 'z', (s * x, .768, 1.655)), CHROME)
            add(lathe([(0, .02), (.014, .015), (.017, 0), (.017, -.05)], 16, 'z', (s * x, .768, 1.645)), CLEAR, 'lamp-head')
        o = prism(rounded([(s * .425, .69), (s * .515, .692), (s * .515, .835), (s * .445, .825)], .02), 1.62, 1.685, bevel=.004); add(grid(o, .05), AMBER, 'lamp-turn')
        c = block(.002, CORNER); cut(c, block(.006, CORNER)); cut(c, prism(grow(lamp(s), -.002), 1.3, 1.95), how='INTERSECT'); add(grid(c, .06), CLEAR, 'glass')
        # rear lamps: three stacked lenses standing 1 cm proud
        for y0, y1, colour, group in ((.67, .755, CLEAR, 'lamp-reverse'), (.76, .865, AMBER, 'lamp-turn'), (.87, 1.03, RED, 'lamp-tail')):
            t = block(-.010, CORNER); cut(t, block(.03, CORNER)); cut(t, prism(rounded([(s * .635, y0), (s * .80, y0), (s * .80, y1), (s * .635, y1)], .008), -1.85, -1.60), how='INTERSECT'); add(grid(t, .06), colour, group)
        t = block(-.004, CORNER); cut(t, block(.05, CORNER)); cut(t, prism([(s * .627, .659), (s * .81, .659), (s * .81, 1.041), (s * .627, 1.041)], -1.85, -1.595), how='INTERSECT'); add(grid(t, .08), TRIM)
    # grille slats and a flower badge of our own
    add(grid(prism(grow(grille, -.001), 1.60, 1.66), .1), DARK)
    for i in range(3): add(grid(box((.62, .007, .03), (0, .752 + i * .0155, 1.690 - i * .004), .002), .1, 'x'), TRIM)
    for i in range(5):
        a_ = i / 5 * 2 * math.pi + math.pi / 2
        add(lathe([(0, .008), (.011, .006), (.015, 0)], 12, 'z', (.017 * math.cos(a_), .895 + .017 * math.sin(a_), 1.668)), CHROME)

    # Bumpers: the same block, 14 mm fatter, unpainted grey
    def bumper(z0, z1, y0, y1, colour):
        o = block(-.016, .06); cut(o, block(.05, CORNER)); cut(o, prism([(z0, y0), (z1, y0), (z1, y1), (z0, y1)], -1, 1, SIDE), how='INTERSECT'); return o
    f = bumper(1.17, 1.9, .20, .60, LOWER); cut(f, lathe([(0, -.9), (.372, -.9), (.372, .9), (0, .9)], 40, 'x', (0, R, WB / 2)))
    cut(f, prism(rounded(rect(-.36, .275, .36, .375), .025), 1.71, 1.95)); 
    for s in (-1, 1): cut(f, prism(rounded(rect(*((s * .50 - .065), .285, (s * .50 + .065), .375)), .03), 1.70, 1.95))
    cut(f, prism(rounded(rect(-.185, .40, .185, .565), .012), 1.758, 1.95))
    soften(f, .006); add(grid(f, .08), LOWER)
    add(grid(prism(rect(-.37, .27, .37, .38), 1.62, 1.715), .1), DARK)
    for i in range(3): add(grid(box((.70, .008, .02), (0, .30 + i * .025, 1.735), .002), .1, 'x'), TRIM)
    for s in (-1, 1): add(lathe([(0, -.01), (.03, -.006), (.034, .004), (.045, .006), (.045, -.02)], 20, 'z', (s * .50, .33, 1.735)), CHROME)
    r_ = bumper(-1.9, -1.22, .22, .545, LOWER); cut(r_, lathe([(0, -.9), (.372, -.9), (.372, .9), (0, .9)], 40, 'x', (0, R, -WB / 2)))
    cut(r_, prism(rounded(rect(-.5, .47, .5, .56), .01), -1.95, -1.722)); soften(r_, .006); add(grid(r_, .08), LOWER)
    for s in (-1, 1): add(grid(box((.10, .035, .02), (s * .56, .40, -1.735), .006), .05, 'x'), RED)
    # sills and arch lips
    for s in (-1, 1):
        o = prism(rounded([(.86, .235), (-.86, .235), (-.86, .335), (.86, .335)], .012), *sorted((s * (W / 2 - .05), s * (W / 2 + .006))), SIDE, .008, 2); add(grid(o, .12, 'yz'), LOWER)
        for z in (WB / 2, -WB / 2):
            pts = [(z + .352 * math.cos(t), R + .352 * math.sin(t)) for t in (math.pi * (i / 28) for i in range(29))]
            add(tube([(s * (W / 2 - .003), y, q) for q, y in pts], .010, 8), PAINT)

    # Under the floor and inside the arches
    add(box((1.30, .10, 3.1), (0, .285, -.02), .02), DARK); add(box((1.34, .03, 2.9), (0, .515, -.15)), FLOOR)
    for z in (WB / 2, -WB / 2):
        o = lathe([(.352, -.70), (.352, .70)], 32, 'x', (0, R, z)); o.data.flip_normals(); add(o, DARK)
    for z in (WB / 2, -WB / 2): add(tube([(-.62, R, z), (.62, R, z)], .035, 10), DARK, bend=False)
    add(tube([(-.42, .22, -.4), (-.42, .22, -1.2), (-.42, .235, -1.72)], .022, 10), STEEL)
    for s in (-1, 1): add(box((.17, .20, .008), (s * .63, .20, -WB / 2 - .36), .002), RUBBER)

    # Wheels: tyre with grooves, steel rim with eight holes, cap, nuts
    for s in (-1, 1):
        for z in (WB / 2, -WB / 2):
            at = (s * .632, R, z); w = .0725; q = lambda p: [(r, s * h) for r, h in p]
            add(lathe(q([(.170, -w + .01), (.185, -w), (.235, -w - .006), (.262, -w + .002), (.279, -w + .016), (.285, -w + .03), (.285, -.030), (.279, -.028), (.279, -.022), (.285, -.020), (.285, -.004), (.278, -.003), (.278, .003), (.285, .004), (.285, .020), (.279, .022), (.279, .028), (.285, .030),
                         (.285, w - .03), (.279, w - .016), (.262, w - .002), (.250, w + .004), (.247, w + .001), (.235, w + .006), (.200, w + .004), (.185, w), (.170, w - .01)]), 44, 'x', at), TYRE, bend=False)
            rim = lathe(q([(.178, w - .004), (.180, w + .002), (.172, w + .003), (.166, w - .008), (.160, w - .030), (.150, w - .034), (.128, w - .022), (.100, w - .012), (.075, w - .010), (.062, w - .014), (.045, w - .012), (0, w - .012), (0, -.03), (.178, -.03)]), 40, 'x', at)
            for i in range(8):
                a_ = (i + .5) / 8 * 2 * math.pi; h = lathe([(0, -.2), (.0165, -.2), (.0165, .2), (0, .2)], 14, 'x', (s * .632, R + .127 * math.sin(a_), z + .127 * math.cos(a_))); cut(rim, h)
            add(rim, STEEL, bend=False)
            add(lathe(q([(0, w + .010), (.018, w + .009), (.029, w + .004), (.033, w - .006), (.034, w - .014)]), 20, 'x', at), CHROME, bend=False)
            for i in range(4):
                a_ = i / 4 * 2 * math.pi + .4; add(lathe(q([(0, w + .003), (.008, w + .002), (.010, w - .013)]), 6, 'x', (s * .632, R + .052 * math.sin(a_), z + .052 * math.cos(a_))), CHROME, bend=False)
            add(lathe(q([(0, -.035), (.150, -.035), (.150, -.028), (0, -.028)]), 24, 'x', at), DARK, bend=False)

    # Mirrors, handles, wipers, aerial
    for s in (-1, 1):
        o = prism(rounded([(-.085, -.105), (.085, -.105), (.095, .105), (-.075, .105)], .04, 6), -.028, .045, bevel=.011, segments=3)
        o.data.transform(Matrix.Translation((s * .845, 1.17, 1.19)) @ Matrix.Rotation(s * .18, 4, 'Y')); add(o, TRIM, bend=False)
        o = prism(rounded([(-.072, -.09), (.072, -.09), (.082, .09), (-.062, .09)], .035, 6), -.031, -.0285); o.data.transform(Matrix.Translation((s * .845, 1.17, 1.19)) @ Matrix.Rotation(s * .18, 4, 'Y')); add(o, CHROME, bend=False)
        add(tube([(s * .690, 1.105, 1.215), (s * .735, 1.115, 1.215), (s * .80, 1.13, 1.205)], .018, 10), TRIM, bend=False)
        add(prism(rounded([(1.27, 1.09), (1.12, 1.09), (1.12, 1.22), (1.16, 1.22)], .02), *sorted((s * (W / 2 - .02), s * (W / 2 + .004))), SIDE), TRIM)
        for z in (.43, .225): add(prism(rounded(rect(z - .05, .947, z + .05, .969), .010, 4), *sorted((s * (W / 2 - .008), s * (W / 2 + .010))), SIDE, .004, 2), TRIM)
    on = lambda x, h, lift: tuple(tilt @ Vector((x, h, lift)))
    for x0, x1 in ((-.02, -.60), (.60, .03)):
        add(tube([on(x0, -.045, .02), on(x0, -.02, .03), on((x0 + x1) / 2, .015, .022)], .0075, 8), TRIM); add(lathe([(0, .02), (.014, .017), (.016, 0)], 12, 'y', on(x0, -.045, .005)), TRIM)
        o = box((abs(x1 - x0) * .92, .010, .016), (0, 0, 0), .003); o.data.transform(tilt @ Matrix.Translation(((x0 + x1) / 2 - .01, .022, .009)) @ Matrix.Rotation(.03, 4, 'Z')); add(grid(o, .1, 'x'), RUBBER)
    add(tube([(-.63, 1.80, .80), (-.65, 2.05, .62), (-.66, 2.24, .48)], .0028, 6), TRIM, bend=False)
    add(lathe([(0, -.028), (.013, -.025), (.016, 0)], 12, 'z', (.02, 1.062, -1.698)), TRIM); add(tube([(.02, 1.062, -1.722), (-.10, 1.085, -1.722), (-.24, 1.122, -1.714)], .006, 8), TRIM); add(grid(box((.40, .013, .012), (-.20, 1.126, -1.700), .003), .1, 'x'), RUBBER)
    # hatch: handle bar, plate frame, high brake lamp
    add(grid(box((.50, .045, .035), (0, .858, -1.715), .012), .1, 'x'), CHROME); add(box((.20, .022, .02), (0, 1.735, -1.60), .005), RED, 'lamp-tail')
    for z, y, back_ in ((1.772, .483, 1), (-1.700, .748, -1)):
        add(box((.350, .182, .010), (0, y, z), .006), TRIM); add(box((.336, .168, .010), (0, y, z + back_ * .004), .004), WHITE)

    # Roof: drip rails, two bars, an aluminium ladder and PVC pipes strapped on
    for s in (-1, 1): add(tube([(s * .655, 1.818, z) for z in (.70, .3, -.3, -.9, -1.40)], .007, 6), RUBBER)
    for z in (.42, -1.20):
        add(tube([(-.60, 1.845, z), (-.585, 1.925, z), (-.55, 1.94, z), (.55, 1.94, z), (.585, 1.925, z), (.60, 1.845, z)], .014, 10), TRIM, bend=False)
        for s in (-1, 1): add(box((.05, .03, .08), (s * .60, 1.838, z), .008), TRIM, bend=False)
    for x in (-.40, -.04): add(box((.028, .062, 2.55), (x, 1.986, -.39), .005), ALU, bend=False)
    for i in range(9): add(tube([(-.40, 1.988, -1.56 + i * .29), (-.04, 1.988, -1.56 + i * .29)], .0135, 10), ALU, bend=False)
    for i, r in enumerate((.030, .030, .024)):
        x = .16 + i * .068; add(lathe([(r - .004, -1.0), (r, -1.0), (r, 1.0), (r - .004, 1.0)], 14, 'z', (x, 1.955 + r, -.42), closed=True), PIPE, bend=False)
    for z in (.42, -1.20): add(box((.26, .012, .035), (.225, 2.018, z), .004), BLUE, bend=False)

    # Cab: seats, dash, wheel, load. Left-hand traffic, so the driver sits on +x's mirror side: right of the car is -x.
    for x in (-.34, .34):
        add(box((.47, .15, .46), (x, .70, .66), .05, 4), SEAT, bend=False)
        t = Matrix.Rotation(-.20, 3, 'X'); add(box((.45, .56, .13), (x, 1.02, .40), .055, 4, t), SEAT, bend=False)
        for q in (-.17, .17): add(box((.07, .46, .05), (x + q, 1.03, .455), .022, 3, t), SEAT, bend=False)
        add(box((.25, .17, .085), (x, 1.40, .315), .035, 4, t), SEAT, bend=False)
        for q in (-.05, .05): add(tube([(x + q, 1.27, .345), (x + q, 1.34, .33)], .006, 8), CHROME, bend=False)
    add(grid(prism(rounded([(1.02, .72), (1.40, .70), (1.47, .99), (1.36, 1.065), (1.10, 1.075), (1.02, 1.02)], .035), -.66, .66, SIDE, .02, 3), .15, 'x'), DASH)
    add(prism(rounded([(1.02, 1.06), (1.20, 1.06), (1.16, 1.135), (1.06, 1.125)], .02), -.52, -.18, SIDE, .015, 3), DASH, bend=False)
    add(box((.30, .16, .02), (0, .94, 1.025), .008), TRIM, bend=False)
    c, t = Vector((-.34, 1.06, .905)), Matrix.Rotation(-.62, 3, 'X')
    add(tube([c + t @ Vector((.18 * math.cos(a_), .18 * math.sin(a_), 0)) for a_ in (i / 32 * 2 * math.pi for i in range(32))], .0125, 8, True), TRIM, bend=False)
    for a_ in (math.pi, 0, -math.pi / 2): add(tube([c, c + t @ Vector((.18 * math.cos(a_), .18 * math.sin(a_), 0))], .012, 8), TRIM, bend=False)
    add(tube([c + t @ Vector((0, 0, -.012)), c + t @ Vector((0, 0, .03)), c + t @ Vector((0, -.02, .16))], .045, 14), TRIM, bend=False)
    add(box((.24, .062, .02), (0, 1.655, .955), .012, 3), TRIM, bend=False)
    for x in (-.33, .33): add(box((.38, .012, .15), (x, 1.735, .80), .005, turn=Matrix.Rotation(.55, 3, 'X')), LINER, bend=False)
    for s in (-1, 1):
        add(prism(rect(-1.55, .53, 1.10, 1.075), *sorted((s * (W / 2 - .060), s * (W / 2 - .048))), SIDE), LINER); add(box((.05, .05, .34), (s * .655, .93, .62), .02, 3), DASH, bend=False)
    add(tube([(-.60, 1.13, .22), (.60, 1.13, .22)], .012, 8), TRIM, bend=False); add(tube([(-.56, 1.60, .22), (.56, 1.60, .22)], .012, 8), TRIM, bend=False)
    def carton(w, h, d, x, y, z, turn=0):
        t = Matrix.Rotation(turn, 3, 'Y'); add(box((w, h, d), (x, y + h / 2, z), .006, 2, t), CARD, bend=False)
        add(box((.05, h + .002, d + .002), (x, y + h / 2, z), .004, 1, t), TAPE, bend=False)
    carton(.45, .36, .40, .33, .53, -1.20); carton(.40, .30, .36, .32, .89, -1.18, .12); carton(.36, .28, .34, .33, .53, -.68, -.05); carton(.46, .32, .36, -.34, .53, -1.25, .06)
    add(box((.36, .26, .26), (-.36, .66, -.62), .025, 3), BLUE, bend=False); add(tube([(-.44, .79, -.62), (-.44, .84, -.62), (-.28, .84, -.62), (-.28, .79, -.62)], .010, 8), TRIM, bend=False)

    # Lettering, plates, sticker
    side = (0, .5, 1, 1)
    for s in (-1, 1):
        x = s * (W / 2 + .0016); z0, z1 = (-.60, .28) if s > 0 else (.28, -.60)
        o = panel([(x, .60, z1), (x, .60, z0), (x, .82, z0), (x, .82, z1)], side, 12, 3) ; add(o, None, 'decal')
    z = 1.7825; add(panel([(-.165, .4005, z), (.165, .4005, z), (.165, .5655, z), (-.165, .5655, z)], (0, 0, .5, .5)), None, 'decal')
    z = -1.7095; add(panel([(.165, .6655, z), (-.165, .6655, z), (-.165, .8305, z), (.165, .8305, z)], (0, 0, .5, .5)), None, 'decal')
    o = panel([(.38, .965, 0), (-.38, .965, 0), (-.38, 1.055, 0), (.38, 1.055, 0)], (.5, .375, 1, .5), 8, 1); warp(o, lambda v: Vector((v.x, v.y, -1.7065 + (v.y - .95) * .06))); add(o, None, 'decal')
    o = panel([(-.04, tall - .12, -.024), (.04, tall - .12, -.024), (.04, tall - .04, -.024), (-.04, tall - .04, -.024)], (.5, .25, .625, .375)); o.data.transform(tilt); add(o, None, 'decal')
    o = panel([(-.50, 1.069, 1.053), (-.20, 1.069, 1.053), (-.20, 1.123, 1.065), (-.50, 1.123, 1.065)], (.625, .25, 1, .375)); 
    for v in o.data.vertices: v.co.z -= .012
    o.data.flip_normals(); add(o, None, 'decal', bend=False)

def lettering(path):
    from PIL import Image, ImageDraw, ImageFont
    G = '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf'; Z = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
    im = Image.new('RGBA', (1024, 512), (226, 220, 205, 0)); d = ImageDraw.Draw(im)
    def text(s, x, y, size, fill, font=G, bold=0, anchor='mm'): d.text((x, y), s, fill=fill, font=ImageFont.truetype(font, size), anchor=anchor, stroke_width=bold, stroke_fill=fill)
    blue, pink = (47, 93, 149, 255), (229, 128, 160, 255)
    for i in range(5):  # flower mark
        a = i / 5 * 2 * math.pi - math.pi / 2; x, y = 96 + 30 * math.cos(a), 112 + 30 * math.sin(a); d.ellipse((x - 25, y - 25, x + 25, y + 25), fill=pink)
    d.ellipse((84, 100, 108, 124), fill=(255, 246, 225, 255))
    text('さくら設備', 520, 96, 124, blue, bold=5); text('有限会社', 930, 58, 38, blue, bold=1); d.rounded_rectangle((170, 172, 1000, 180), 4, fill=pink)
    text('水道工事・給湯器・リフォーム  25-3321', 585, 214, 42, (59, 74, 102, 255), bold=1)
    d.rounded_rectangle((3, 259, 509, 509), 14, fill=(240, 203, 58, 255), outline=(46, 44, 51, 255), width=5); ink = (40, 38, 45, 255)
    text('桜ヶ丘 480', 262, 306, 60, ink, bold=2); text('す', 58, 424, 60, ink, bold=2); text('21-47', 296, 424, 150, ink, Z, 4)
    for x in (120, 400): d.ellipse((x - 8, 270, x + 8, 286), fill=(150, 150, 150, 255))
    text('さくら設備  25-3321', 768, 288, 46, blue, bold=2)
    d.rounded_rectangle((516, 324, 636, 380), 6, fill=(110, 178, 214, 255)); text('9', 576, 352, 48, (255, 255, 255, 255), Z, 2)
    d.rectangle((640, 320, 1024, 384), fill=(24, 25, 30, 255))
    for x in (720, 850): d.ellipse((x - 27, 325, x + 27, 379), outline=(235, 235, 225, 255), width=3); d.line((x, 352, x - 16, 338), fill=(240, 110, 50, 255), width=4)
    d.rectangle((910, 336, 990, 368), fill=(70, 110, 96, 255))
    im.save(path)

if __name__ == '__main__':
    out, preview = os.path.abspath(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else None
    import tempfile; art = tempfile.mkdtemp() + '/kei-van-decal.png'; lettering(art)
    build(); finish(out, 'kei-van', bend, art, lamps={'lamp-head': .4, 'lamp-tail': .15, 'lamp-turn': .15, 'lamp-reverse': .1}, ao=0 if '--fast' in sys.argv else 256)
    if preview:
        for name, eye, look, fov in (('front', (-2.9, 1.5, 4.6), (0, .95, .1), 32), ('back', (3.2, 1.7, -4.2), (0, .95, -.1), 32), ('nose', (-.9, 1.15, 3.9), (0, .75, 1.5), 34), ('side', (-6.2, 1.3, .1), (0, .95, .05), 38)): picture(f'{preview}/{name}.png', eye, look, fov=fov, samples=24)

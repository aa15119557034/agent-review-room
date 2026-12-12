"""Procedural station home materials. Run with NumPy and Pillow, no input art."""
import argparse
from math import cos, pi, sin, sqrt
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SIZE = 256
Y, X = np.mgrid[:SIZE, :SIZE]
OUT = Path(__file__).resolve().parents[3] / 'src' / 'home-atlas.png'


def bake_recess(width, height, depth, mullion):
    """Cosine-weighted visibility of a rectangular aperture, in metres."""
    x = ((X + .5) / SIZE - .5) * width
    y = (Y + .5) / SIZE * height
    hits = np.zeros_like(x)
    # Golden-angle, low-discrepancy hemisphere around a normal facing outside.
    samples = 192
    for i in range(samples):
        u = (i + .5) / samples
        r = depth * sqrt(u / (1 - u))
        a = i * pi * (3 - sqrt(5))
        px, py = x + cos(a) * r, y + sin(a) * r
        visible = (abs(px) < width / 2) & (py > 0) & (py < height)
        if mullion:
            visible &= abs(px) > .024
        hits += visible
    return (.4 + .6 * hits / samples) ** .55


def room(i, d):
    # Paint far wall, ceiling, side wall and furniture from back to front.
    palettes = [
        ('6b8092', '485c72', 'e6d7b7'), ('99766a', '624e57', 'e39b89'),
        ('585e75', '37445c', '83aeab'), ('a77a64', '664e50', 'efbc70'),
        ('51677a', '31455d', '91afc5'), ('7d826a', '426060', 'adbd91'),
        ('7a7690', '4b4a66', 'ddb6c5'), ('3f5263', '253849', '677f92'),
    ]
    wall, shadow, cloth = ['#' + c for c in palettes[i]]
    d.rectangle((0, 0, 256, 256), fill=wall)
    d.polygon([(0, 0), (256, 0), (205, 47), (23, 47)], fill=shadow)
    d.polygon([(205, 47), (256, 0), (256, 256), (205, 210)], fill=shadow)
    d.rectangle((14, 161, 240, 256), fill=shadow)
    if i in (0, 2, 4, 7):
        # Cupboards over a kitchen counter, with open shelves and enamelware.
        d.rectangle((31, 44, 208, 94), fill=shadow)
        for x in range(35, 208, 43):
            d.rectangle((x, 45, x+39, 88), fill=wall if i == 7 else cloth)
            d.line((x+27, 78, x+34, 78), fill=shadow, width=3)
        d.rectangle((40, 92, 202, 97), fill='#ffdfa2' if i == 2 else '#c8cec7')
        for x in [60, 73, 87, 158, 171, 191]:
            y = 145 - (x * 7) % 26
            d.rectangle((x, y, x+9, 157), fill=['#e1ceaa', '#d7906c', '#385262'][x % 3])
            d.rectangle((x-1, y-4, x+10, y-1), fill=shadow)
        d.line((33, 159, 203, 159), fill='#d4b899', width=6)
    elif i in (1, 3):
        # Lit dining area. A framed coastal print sits behind the pendant.
        d.rectangle((126, 74, 192, 140), fill=shadow)
        d.rectangle((131, 79, 187, 135), fill='#c2d8d8')
        d.ellipse((163, 84, 180, 101), fill='#fff2ce')
        d.polygon([(131, 120), (147, 103), (171, 121), (187, 111), (187, 135), (131, 135)], fill='#527578')
        d.line((131, 127, 187, 127), fill='#96b3b1', width=4)
        x = 86 if i == 1 else 105
        d.line((x, 0, x, 64), fill='#393c50', width=3)
        d.ellipse((x-10, 65, x+10, 88), fill='#fff7db')
        d.polygon([(x-13, 54), (x+13, 54), (x+30, 76), (x-30, 76)], fill='#ffd599')
        d.line((x-30, 76, x+30, 76), fill='#fffbe4', width=4)
        d.rectangle((46, 153, 205, 160), fill='#c09274')
    else:
        for y in (74, 114, 154):
            d.rectangle((55, y, 197, y+39), fill=shadow)
            for j in range(13):
                x = 60 + j*10
                top = y + 4 + (j*73 + y) % 14
                d.rectangle((x, top, x+7, y+33), fill=['#ac785e', '#d5cba7', '#496876', wall][(j + y//40) % 4])
                d.line((x, top+6, x+7, top+6), fill=shadow, width=2)
            d.line((53, y+35, 199, y+35), fill='#c99e78', width=4)
    if i in (1, 2, 5, 7):
        # Clipped pot and irregular broad leaves on the inner sill.
        x = 79 if i % 2 else 168
        for j in range(7):
            u, v = x+int(26*sin(j*2)), 183-(19*j % 47)
            d.line((x, 198, u, v), fill='#30434a', width=3)
            d.ellipse((u-8, v-13, u+8, v+8), fill=['#2e4a46', '#516850', '#6f865d'][j % 3])
        d.polygon([(x-20, 191), (x+20, 191), (x+15, 222), (x-15, 222)], fill='#b56950')
        d.line((x-21, 191, x+21, 191), fill='#f1cca4', width=6)
    if i in (0, 4, 5, 7):
        drop = {0: 103, 4: 56, 5: 157, 7: 33}[i]
        for y in range(0, drop, 12):
            d.rectangle((0, y, 256, y+8), fill=cloth)
            d.line((0, y+8, 256, y+8), fill=shadow, width=2)
        for x in (26, 230):
            d.line((x, 0, x, drop), fill=shadow, width=3)
        d.line((230, drop, 230, drop+41), fill='#d9ccc0', width=2)
        d.ellipse((226, drop+40, 234, drop+49), fill='#c1a789')
    else:
        for side in range(2):
            w = (42 + 13 * ((i+side*2) % 4))
            def edge(y, t):
                dx = t * w * (1 - .51 * sin(y / 300 * pi))
                return int(dx if side == 0 else 256-dx)
            for n in range(6, 0, -1):
                stops = list(range(0, 261, 4))
                outline = [(edge(y, n / 6), y) for y in stops]
                outline += [(edge(y, (n-1) / 6), y) for y in reversed(stops)]
                d.polygon(outline, fill=cloth if n % 2 else shadow)
                d.line(outline[:len(stops)], fill=cloth, width=7)
            d.line((edge(139, 0), 139, edge(139, 1), 145), fill='#f5cd8a', width=6)
    d.rectangle((0, 227, 255, 255), fill=shadow)
    d.line((0, 224, 256, 224), fill='#c0b098', width=4)


def surface(i, d):
    if i < 8:
        room(i, d)
    elif i < 12:
        # Reeded privacy glass, shoji, louvres and frosted glazing.
        d.rectangle((0, 0, 256, 256), fill=['#a1bdc3', '#d1b289', '#81a0ac', '#9aadb5'][i-8])
        if i in (8, 11):
            # Diffuse room silhouettes behind the milled surface.
            for x in [23, 55, 82, 192, 224]:
                y = 141 - (17*x) % 56
                d.rounded_rectangle((x, y, x+19, 163), 6, fill='#8099a1')
                d.rectangle((x+6, y-14, x+14, y), fill='#8099a1')
            d.rectangle((0, 163, 255, 255), fill='#76909e')
            d.rectangle((0, 151, 255, 157), fill='#cee1df')
        for x in range(0, 256, [12, 42, 56, 10][i-8]):
            d.line((x, 0, x, 256), fill=['#b5d0cd','#77594c','#4e6876','#8b9fae'][i-8], width=4)
        if i in (9, 10):
            for y in range(0, 256, 44 if i == 9 else 21):
                d.line((0, y, 256, y), fill='#6a534c' if i == 9 else '#475867', width=5)
                d.line((0, y+3, 256, y+3), fill='#ead7ae' if i == 9 else '#b0c9cc', width=2)
        if i == 11:
            d.rectangle((0, 162, 256, 172), fill='#435561')
            for y in (26, 63, 100):
                d.line((0, y, 256, y), fill='#607884', width=3)
                d.line((0, y+4, 256, y+4), fill='#b0bbc0', width=3)
    elif i == 12:
        # Chalk stripe for pulled canvas awnings.
        for x in range(0, 256, 32):
            d.rectangle((x, 0, x+17, 256), fill='#ccc3af')
            d.rectangle((x+18, 0, x+21, 256), fill='#968979')
        for y in [9, 14, 244, 249]:
            d.line((0, y, 256, y), fill='#aa967d', width=2)
    elif i == 13:
        for x in range(0, 256, 16):
            d.rectangle((x, 0, x+14, 255), fill='#dec1a1')
            d.line((x, 0, x, 256), fill='#65503f', width=3)
            d.line((x+3, 0, x+3, 256), fill='#fff0c8', width=2)
            for y in (16, 239):
                d.ellipse((x+6, y-2, x+10, y+2), fill='#755848')
            for j in range(3):
                u, v = x + (x+j) % 8 + 5, 26 + (x + 49*j) % 140
                d.line((u, v, u, v+54), fill='#c7a380', width=2)
    elif i == 14:
        for y in range(0, 256, 13):
            d.rectangle((0, y, 255, y+12), fill='#c5d2d6')
            d.rectangle((0, y+9, 255, y+12), fill='#6d7e86')
            d.line((0, y, 255, y), fill='#eaf1ec', width=2)
        for x in (12, 244):
            d.rectangle((x-3, 0, x+3, 255), fill='#909e9e')
    else:
        for y in range(0, 256, 64):
            for x in range(-32 if y % 128 else 0, 256, 64):
                d.rectangle((x, y, x+62, y+61), fill='#d7ded9')
                d.rectangle((x+4, y+4, x+58, y+56), fill='#eef0de')
                d.line((x, y+62, x+63, y+62), fill='#7c867c', width=3)


def bake():
    atlas = np.empty((1024, 1024, 3), dtype=np.uint8)
    shades = [bake_recess(1.42, 1.3, .105, True),
              bake_recess(.63, .93, .073, False),
              bake_recess(1.8, 1, .063, False)]
    for i in range(16):
        canvas = Image.new('RGB', (256, 256), '#fff7eb')
        surface(i, ImageDraw.Draw(canvas))
        image = np.asarray(canvas).astype(float)
        if i < 12:
            image *= (1 - .2 * (1 - Y/256)**2)[..., None]
            image += (np.clip(.98 - Y/338 - X/980, 0, 1)**2)[...,None] * [18, 30, 45]
            reveal = np.minimum.reduce([X, Y, 255-X, 255-Y])
            image[reveal < 14] *= .66
            image[(reveal >= 14) & (reveal < 17)] += [23, 22, 21]
        image *= shades[0 if i < 8 else 1 if i < 12 else 2][..., None]
        y, x = divmod(i, 4)
        atlas[y*256:y*256+256, x*256:x*256+256] = np.clip(image, 0, 255)
    return Image.fromarray(atlas)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify committed pixels without writing')
    generated = bake()
    if parser.parse_args().check:
        with Image.open(OUT) as existing:
            if not np.array_equal(np.asarray(existing), np.asarray(generated)):
                raise SystemExit('Rebuild src/home-atlas.png with bake.py')
        print('All 1024 x 1024 RGB pixels match')
    else:
        generated.save(OUT, optimize=True)

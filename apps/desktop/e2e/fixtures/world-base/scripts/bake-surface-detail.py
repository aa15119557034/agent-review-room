"""Bake seamless linear detail tiles for grove bark and stucco walls."""
import argparse
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
n = 1024
rng = np.random.default_rng(510031)
y, x = np.indices((n, n), dtype=np.float32)


def sample(a, u, v):
    return cv2.remap(a, u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)


def field(w, h):
    return sample(rng.standard_normal((h, w), dtype=np.float32), x * (w / n), y * (h / n))


# The two nearest cell walls enclose a long, tapered plate. Its edge
# sometimes vanishes below a neighbouring scale or forks along the grain.
def plates(u, v, w, h):
    a, b = u * (w / n), v * (h / n)
    i, j = np.floor(a).astype(int), np.floor(b).astype(int)
    cells = rng.random((h, w, 3), dtype=np.float32)
    first, second, tone = np.full_like(u, 10), np.full_like(u, 10), np.zeros_like(u)
    for dy in range(-1, 2):
        for dx in range(-1, 2):
            cx, cy, value = cells[(j + dy) % h, (i + dx) % w].transpose(2, 0, 1)
            du = (a - i - dx - .14 - .72 * cx).astype(np.float32)
            dv = (b - j - dy - .08 - .84 * cy).astype(np.float32)
            d = du * du + dv * dv
            tone = np.where(d < first, value - .5, tone)
            second = np.minimum(second, np.maximum(first, d))
            first = np.minimum(first, d)
    return np.sqrt(second) - np.sqrt(first), tone


# Keep all distortion fields periodic. Shallow scars wrap around old
# knots and merge into the grain above and below them.
u = x + 16 * field(6, 5) + 6 * field(23, 11) + 2 * field(55, 35) + .74 * field(184, 152)
v = y + 12 * field(14, 6) + 4 * field(41, 24) + 1.6 * field(103, 84)
knot = np.zeros_like(x)
for _ in range(7):
    dx = (u - rng.uniform(0, n) + n / 2) % n - n / 2
    dy = (v - rng.uniform(0, n) + n / 2) % n - n / 2
    r = np.sqrt((dx / rng.uniform(9, 20)) ** 2 + (dy / rng.uniform(22, 53)) ** 2)
    u -= dx * 1.53 * np.exp(-r * r * .48)
    knot += (.12 * np.sin(12 * r) - .4 * np.exp(-r * r * 2)) * np.exp(-r * r * .58)

gap, hue = plates(u, v, 29, 6)
split, flake = plates(u + field(54, 21) * 2, v, 73, 16)
groove = np.exp(-gap * 19) * np.clip(.78 + .45 * field(22, 17), .06, 1)
fibre = sample(field(256, 17), u, v)
chip = np.exp(-split * 16) * np.clip(.46 + .43 * field(44, 31), 0, 1)
grain = .048 * fibre + .022 * field(390, 152) + .013 * field(773, 669)
surface = .38 * np.minimum(gap, .32) - .31 * groove - .19 * chip + grain + knot
pigment = .46 + .21 * hue + .11 * flake + surface + .042 * sample(field(53, 4), u, v)
slope = np.roll(surface, 2, axis=1) - np.roll(surface, -2, axis=1)
lichen = .44 * field(11, 10) + .32 * field(40, 26) + .24 * field(171, 115) + .18 * field(497, 451)
moss = np.clip((lichen + .02) * 1.62, 0, 1) * (1 - .8 * groove)

def bake(name, masks, levels):
    # Quantise before upload. Mipmaps interpolate the three linear masks.
    rgb = np.stack(masks, axis=-1)
    cells = np.rint(np.clip(rgb, 0, 1) * levels)
    tile = Image.fromarray(np.rint(cells * (255 / np.array(levels))).astype(np.uint8))
    out = Path(__file__).resolve().parents[1] / 'src' / name
    if args.check:
        with Image.open(out) as original:
            if original.mode != 'RGB' or not np.array_equal(original, tile):
                raise SystemExit(f'{name} differs from the baked texture')
    else:
        out.parent.mkdir(exist_ok=True)
        tile.save(out, compress_level=9)
    print(name, tile.size, out.stat().st_size)


# Pigment, transverse relief and lichen.
bake('grove-bark.png', [pigment, .5 + 1.14 * slope, moss], [63, 31, 15])

# Six metres of lime render. A broad trowel skips over grit, chipping
# at the high spots. Fine water tracks take a different path down the wall.
drag = y + field(4, 6) * 9 + field(21, 15) * 4 + field(67, 61) * 1.6
plaster = sample(field(14, 38), x, drag)
scuff = sample(field(54, 193), x, drag)
sand = field(824, 769)
pits = np.clip(.61 * field(307, 306) + .42 * sand + .26 * plaster - .82, 0, 1)
lip = np.roll(pits, 2, axis=0)
flecks = .5 + .13 * sand - .49 * pits + .33 * lip
lime = .5 + .105 * field(7, 9) + .14 * np.tanh(plaster + .53 * scuff) + .053 * scuff
drip = sample(field(98, 6), x + field(38, 21) * 1.7, y)
wash = np.clip(.29 * drip + .36 * field(21, 14) + .19 * scuff + .14, 0, 1)
bake('facade-stucco.png', [lime, flecks, wash], [31, 31, 15])

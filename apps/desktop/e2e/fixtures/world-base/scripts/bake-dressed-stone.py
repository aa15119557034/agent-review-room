"""Bake two periodic courses of dressed stone. R/G give the slope, B the painted value."""
from pathlib import Path
import argparse

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur

SIZE = 512
OUT = Path(__file__).resolve().parents[1] / "src" / "dressed-stone.png"


def ramp(a, b, x):
    t = np.clip((x - a) / (b - a), 0., 1.)
    return t * t * (3. - 2. * t)


def course(cols, metre):
    rng = np.random.default_rng(8217 + cols)
    v, u = (np.indices((SIZE, SIZE)) + .5) / SIZE

    def field(width):
        a = blur(rng.standard_normal(u.shape), width, mode="wrap")
        return a / a.std()

    grain, cut, vein = field(.82), field(2.4), field((5., 13.))
    # Match wall-paint.js. Break the joints and soften random corners, without
    # moving the bond to a second, unrelated grid at grazing incidence.
    y = 6 * v + .007 * field(6.) + .003 * grain
    x = cols * u - .5 * (np.floor(y) % 2) + .008 * field(7.) + .003 * grain
    row, col = np.floor(y).astype(int) % 6, np.floor(x).astype(int) % cols

    def pick():
        return rng.random((6, cols))[row, col]

    s, t = x % 1, y % 1
    dx, dy = np.minimum(s, 1 - s) * 6 / cols, np.minimum(t, 1 - t)
    corner = (.035 + .072 * pick()) * (1. if cols == 5 else .59)
    d = np.minimum(np.minimum(dx, dy), (dx + dy - corner) * .71)
    # Chips on the bedding face and intermittent hammer strikes inside a block.
    notch = ramp(.48, .85, .45 * vein + .61 * cut) * ramp(.18, .036, d)
    d -= notch * (.021 + .036 * pick())
    bed = ramp(.016, .039, d)
    bevel = ramp(.023, .077 + .02 * pick(), d)
    plane = (.46 * vein + .31 * cut + .23 * grain)
    spall = ramp(.47, .65, plane) * ramp(.36, .09, d)
    strike = np.abs(t - .21 - .51 * pick() + (.31 - .63 * pick()) * (s - .5)
                    + .018 * cut + .023 * vein)
    score = ramp(.021, .004, strike) * ramp(.35, .75, pick()) * ramp(.59, .28, s)
    fleck = ramp(1.12, 1.47, .77 * grain + .39 * cut)
    shoulder = .58 * bed + .42 * bevel
    depth = bed * (.31 * pick() + .07 * vein - .13 * spall - .25 * score)
    h = blur(.011 * shoulder + .006 * depth, .72, mode="wrap")
    slopes = [(np.roll(h, 1, axis) - np.roll(h, -1, axis)) * (SIZE / (2 * metre)) for axis in [1, 0]]
    # Thin pale chip lips, warm face planes, cool cavities. Leave illumination to the game.
    facet = ramp(-.19, -.07, plane) + ramp(.32, .47, plane)
    tone = .51 + .29 * bed + .14 * bevel + .10 * (pick() - .5)
    tone += bed * (.055 * (facet - 1.) - .18 * score - .053 * fleck - .091 * spall)
    tone += .115 * bed * (1 - bevel) * ramp(-.37, .31, vein)
    return np.stack([.5 + .5 * np.tanh(slope) for slope in slopes] + [tone * .86], axis=-1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    stack = np.vstack([course(5, 2.6), course(4, 3.0)])
    pixels = np.rint(255 * np.clip(stack, 0, 1)).astype("uint8")
    if args.check:
        with Image.open(OUT) as img:
            np.testing.assert_array_equal(np.asarray(img), pixels)
    else:
        Image.fromarray(pixels).save(OUT, optimize=True)
    print("Dressed stone", pixels.shape, "mean tone", np.round(stack[:, :, 2].mean(), 3))


if __name__ == "__main__":
    main()

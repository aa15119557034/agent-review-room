"""Bake tileable earth, river shingle and aerated water masks at terrain resolution."""
from pathlib import Path
import argparse

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

S = 1024
rng = np.random.default_rng(511215)
y, x = np.mgrid[:S, :S].astype(np.float32)


def field(n, m):
    points = rng.standard_normal((n, m)).astype(np.float32)
    return map_coordinates(points, [y * (n / S), x * (m / S)], mode="grid-wrap")


def ramp(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def chips(count, low, high, flatness):
    """Turned, chipped stones. A buried part and a bevel share each outline."""
    elevation = np.zeros_like(x)
    colour = np.zeros_like(x)
    for _ in range(count):
        a = low + (high - low) * rng.random() ** 2
        b = a * rng.uniform(*flatness)
        extent = int(a * 1.32 + 1)
        row, col = np.mgrid[-extent:extent+1, -extent:extent+1]
        cy, cx = rng.integers(S, size=2)
        angle = rng.normal(0, .49)
        co, si = np.cos(angle), np.sin(angle)
        u, v = (col * co + row * si) / a, (row * co - col * si) / b
        # A clipped side and one crooked shoulder break the ellipses.
        radial = np.maximum(np.hypot(u, v + .14 * u**2), .88 * u - .79 * v + rng.uniform(0, .26))
        profile = ramp(1, .46, radial) * (.80 + .13 * u + .07 * v)
        h = profile * b ** .56
        ij = (row + cy) % S, (col + cx) % S
        above = h > elevation[ij]
        colour[ij] = np.where(above, rng.uniform(-.21, .23), colour[ij])
        elevation[ij] = np.maximum(elevation[ij], h)
    # A narrow sunward bevel, a half-tone face and occlusion in the gaps.
    occlusion = np.maximum(0, gaussian_filter(elevation, 4, mode="wrap") - elevation)
    du, dv = (np.roll(elevation, 1, i) - np.roll(elevation, -1, i) for i in (0, 1))
    light = .22 * np.tanh((du + .55 * dv) * 1.7)
    cover = ramp(.01, .49, elevation)
    return light + cover * (.045 + colour) - .23 * np.tanh(occlusion * 2)


def foam():
    # Round the clear pockets at their corners, leaving thicker Plateau
    # borders where three cells meet. The shader widens these under the jet.
    sites = rng.uniform(0, S, (84, 2))
    uv = np.stack([q + 12 * field(6, 6) + 2.8 * field(21, 21) + .78 * field(51, 51)
                   for q in (x, y)], axis=-1)
    dist, _ = cKDTree(sites, boxsize=S).query(uv % S, k=3)
    first, second, third = dist.transpose(2, 0, 1)
    return ramp(0, 44, second - first - 9 * np.exp((second - third) / 10))


def bake():
    ochre = field(9, 5) + .52 * field(29, 18) + .19 * field(103, 63)
    soil = .41 + .116 * ramp(-.74, .21, ochre) + .089 * ramp(.66, .97, ochre)
    soil += .039 * field(118, 66) + .022 * field(328, 221)
    soil += chips(5000, 1.5, 13, (.28, .81))
    sand = .46 + .075 * field(11, 9) + .046 * field(68, 51) + .025 * field(318, 238)
    grit = chips(3500, 2, 26, (.49, .93))
    lace = foam()
    # Swept gravel banks alternate with bands of fine sand. Larger plates
    # have a quieter crown and a few exposed chips along the lower lip.
    ridge = field(7, 3) + .43 * field(19, 9) + .16 * field(50, 24)
    fan = ramp(-.58, .46, ridge)
    slate = chips(410, 9, 54, (.34, .78))
    sand = .46 + (sand - .46) * .60 + .065 * ramp(.28, .76, ridge) - .02
    sand += (.24 + .59 * fan) * grit + (.87 - .41 * fan) * slate
    return np.uint8(np.rint(np.clip(np.stack([soil, sand, lace], axis=2), 0, 1) * 255))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    dest = Path(__file__).resolve().parents[1] / "src" / "surface-marks.png"
    image = bake()
    if parser.parse_args().check:
        with Image.open(dest) as saved:
            np.testing.assert_array_equal(np.asarray(saved), image)
        print("Matched surface marks", image.shape)
    else:
        Image.fromarray(image).save(dest)

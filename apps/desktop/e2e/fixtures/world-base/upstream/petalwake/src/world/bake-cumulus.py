"""Bake an original, periodic cumulus light field for clouds.js (CPU only).

From world-base run python upstream/petalwake/src/world/bake-cumulus.py.
Requires NumPy and OpenCV. --check compares decoded RGBA values without writing.
Each cell represents a direction. R/G are sun visibility at the two island sun
angles, B is sky irradiance and A is coverage. The GPU supplies actual colours.
"""

import argparse
from pathlib import Path

import cv2
import numpy as np

OUTPUT = Path(__file__).with_name('cumulus-light.png')
W, H = 4096, 768
P = W / 360.0
# Azimuth about +X towards +Z, base elevation, width radius, height, lateral
# lean, near-plane distance offset. Leave openings around the low western sun.
PLUMES = [
    (-181, 3, 12, 18, 3, 3), (-148, 4, 7, 10, -4, 9),
    (-133, 3, 16, 26, -6, 1), (-111, 6, 6, 12, 1, 10),
    (-84, 5, 20, 39, 8, -2), (-63, 4, 12, 18, -4, 9),
    (-30, 6, 13, 19, 6, 5), (-12, 4, 10, 10, 1, 10),
    # Broader leading tower and a low foreground shelf east of the meadow.
    # Keep four and three growth stages so the other banks keep their seeds.
    (13, 3, 13.1, 28.3, .3, .6), (26, 3, 9, 12.4, -4, 10),
    (54, 3, 7, 9, 5, 3), (71, 2, 12, 17, 6, 0),
    (98, 3, 8, 13, 3, 9), (120, 3, 19, 39, 6, -1),
    (141, 3, 8, 12, 3, 10), (159, 4, 12, 24, -5, 2),
]


def smooth(lo, hi, x):
    a = np.clip((x - lo) / (hi - lo), 0, 1)
    return a * a * (3 - 2 * a)


def blur(a, sigma):
    # Match the left/right boundary, but keep the zenith away from the horizon.
    pad = int(4 * sigma + 2)
    return cv2.GaussianBlur(np.pad(a, ((0, 0), (pad, pad)), 'wrap'), (0, 0), sigma)[:, pad:-pad]


def bake():
    rng = np.random.default_rng(205071)
    rand = rng.uniform
    y, x = np.indices((H, W), dtype=np.float32)
    elev = (y + .5) / P
    az = np.deg2rad((x + .5) / P - 180)
    face = np.full_like(y, -25)
    edge = np.full_like(y, -10)

    def field(period, ratio=1):
        # Periodic irregular warp, generated on a coarse cylindrical lattice.
        cols = round(W / period)
        grid = rng.standard_normal((round(H / period * ratio), cols), dtype=np.float32)
        return cv2.remap(grid, x * (cols / W), y * (grid.shape[0] / H), cv2.INTER_CUBIC,
                         borderMode=cv2.BORDER_WRAP)

    def lobe(cx, cy, depth, rx, ry, rz):
        # Orthographic cap projected onto the panorama. Keep the front envelope
        # separate from the silhouette to preserve overlaps inside one tower.
        x0, x1 = int((cx - rx - 1) * P), int((cx + rx + 1) * P + 1)
        y0, y1 = max(0, int((cy - ry - 1) * P)), min(H, int((cy + ry + 1) * P + 1))
        if y1 <= y0:
            return
        i = np.arange(x0, x1)
        q = ((i + .5) / P - cx) / rx
        v = (elev[y0:y1, :1] - cy) / ry
        r2 = 1 - q * q - v * v
        dest = np.s_[y0:y1, (i + W//2) % W]
        edge[dest] = np.maximum(edge[dest], r2 * .5 * min(rx, ry))
        z = depth + np.sqrt(np.maximum(r2, 0)) * rz
        face[dest] = np.maximum(face[dest], np.where(r2 > 0, z, -25))

    def crown(cx, cy, depth, radius, aspect):
        lobe(cx, cy, depth, radius, radius * aspect, radius)
        # Broad shoulders carry smaller buds only on selected stretches. Their
        # front depths follow the parent curvature, avoiding a ring of dots.
        for _ in range(18):
            phi, a = rand(-.8, 3.8), rand(.28, 1.04)
            r = radius * rand(.2, .55) * (1.07 - .2 * a)
            bx = cx + radius * a * np.cos(phi)
            by = cy + radius * aspect * a * np.sin(phi)
            bz = depth + radius * np.sqrt(max(0, 1-a*a)) - r * rand(.36, 1.07)
            lobe(bx, by, bz, r, r * rand(.62, 1.23), r)
            for _ in range(int(rand(1, 6))):
                t, s = rand(-1.5, 4), r * rand(.15, .47)
                lobe(bx + r * .83 * np.cos(t), by + r * .76 * np.sin(t), bz + r * .44,
                     s, s * rand(.63, 1.31), s)

    # A far bank breaks into small lower fragments between the major updrafts.
    for _ in range(39):
        cx = rand(-180, 180)
        if abs(cx + 165) < 10:  # leave the western opening between the two banks
            cx = -176 if cx < -165 else -154
        crown(cx, rand(1, 7), rand(-15, -7), rand(2, 6.5), rand(.43, .86))
    for cx, base, width, height, lean, near in PLUMES:
        steps = max(2, int(np.ceil(height / (width * .68))))
        for j in range(steps):
            t = j / (steps - 1)
            r = width * rand(.52, .73) * (1 - .12 * t)
            px = cx + t * lean + rand(-.23, .23) * width
            py = base + r * .49 + (height - r * 1.56) * t
            crown(px, py, near + rand(-1.6, 1.6) - t * 1.7, r, rand(.8, 1.15))
            if j < steps - 1:
                side = (-1 if j % 2 else 1) * width * rand(.49, .91)
                crown(px + side, py + r * rand(-.58, .52), near + 2, width * rand(.32, .56), rand(.58, 1.1))
        # A lower stack lies in front of the tower and casts its own shadow.
        crown(cx - lean * .71, base + height * .23, near + width * .63, width * .48, .72)

    # Overlap the eastern updraft with two side-lit billows. Separate
    # bud placement keeps the global warp and the other clouds intact.
    rand = np.random.default_rng(7184).uniform
    crown(10.7, 28.9, 2.4, 5.25, .94)
    crown(18.3, 29.6, .65, 4.38, .92)
    crown(28.2, 22.5, 6.2, 4.85, .95)

    def warp():
        return field(75) * 9 + field(26) * 3.3 + field(10, 1.4) * 1.6 + field(4) * .67

    u, v = x + warp(), np.clip(y + warp(), 0, H-1)
    edge = cv2.remap(edge, u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    valid = face > -24
    depth = cv2.remap(np.where(valid,face,0), u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    weight = cv2.remap(valid.astype(np.float32), u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    # Mask-normalized smoothing retains the silhouette instead of treating
    # clear sky as an artificially deep shadow.
    def surface(sigma):
        return blur(depth, sigma) / np.maximum(blur(weight, sigma), .0001)

    fine, medium, broad = surface(1.65), surface(5.2), surface(16)
    relief = np.clip(.54 + .42*(fine - medium) + .22*(medium - broad), 0, 1)
    gy, gx = np.gradient(.24*fine + .41*medium + .35*broad)
    nx, ny = -gx * P, -gy * P
    # Thin side-lit rims wrap towards the open sky.
    ey, ex = np.gradient(blur(edge, 1.6))
    border = 1 - smooth(.05, .92, edge)
    nx -= ex * P * 2.4 * border
    ny -= ey * P * 2.4 * border
    inv = 1 / np.sqrt(1 + nx*nx + ny*ny)
    flecks = field(9, 1.8) * .028 + field(3) * .014
    ambient = np.clip(.15 + .41 * smooth(1, 40, elev) + .24 * ny * inv + .36 * relief + flecks, 0, 1)
    soft = .18 + .74 * (1 - smooth(1, 15, elev))
    alpha = smooth(-soft, soft, edge + flecks * 1.8) * (.60 + .40 * smooth(-10, 4, fine))
    alpha *= smooth(.1, 4., elev) * (.56 + .44*smooth(2., 14., elev))

    # Shallow folds within each crown. Retain the sign of the relief over
    # several scales, including the broad shoulders between small lobes.
    shoulder = surface(38)
    crest = smooth(-.46, .62, .54*(medium - broad) + .27*(broad - shoulder) + flecks)
    ambient = np.clip(ambient + .18*(crest - .44), 0, 1)
    envelope = np.where(weight > .5, .48*fine + .52*medium, -25)
    fold = smooth(-.29, .32, fine - medium + .33 * (medium - broad))

    def sunlight(azimuth, altitude):
        angle = np.deg2rad(azimuth) - az
        a = np.deg2rad(altitude)
        sx = np.sin(angle) * np.cos(a)
        lateral = np.cos(angle) * np.cos(a)
        sy = np.sin(a) * np.cos(np.deg2rad(elev)) - lateral * np.sin(np.deg2rad(elev))
        facing = lateral * np.cos(np.deg2rad(elev)) + np.sin(a)*np.sin(np.deg2rad(elev))
        # Forward scattering through an edge softens the light terminator.
        diffuse = (nx * sx + ny * sy - .55 * facing) * inv
        rim = border * (.14 + .64 * np.maximum(facing, 0)) * (.42 + .58 * relief)
        front = np.maximum(-facing, 0)
        direct = diffuse + (relief - .53) * (.76 + .25*front) + flecks + front*(ambient - .72)*.62
        scatter = .76*smooth(-.25,1.08,direct) + .18*smooth(.14,.75,direct)
        # Check which neighbouring lobes intercept the sun. Project a short
        # segment into the panorama, allowing the penumbra to open out with
        # distance. Thin rims transmit more of the evening light.
        cover = np.zeros_like(x)
        for t in (.58, 1.18, 2.17, 3.65, 5.84):
            px = (x + sx * (P*t)).astype(np.float32)
            py = np.clip(y + sy * (P*t), 0, H-1).astype(np.float32)
            blocker = cv2.remap(envelope, px, py, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
            cover += smooth(.08, .49 + .31*t, blocker - envelope + facing*t)
        shade = .075 * blur(cover, 1.72) * smooth(.06, 1.23, edge)
        lit = scatter * (.37 + .27 * relief + .23 * ambient + .24 * crest)
        # The small folds still cast shadows inside a broad, sun-facing
        # shoulder. Keep their relief in the light channels as well as B.
        lit *= .83 + .21 * fold
        # A continuous shoulder leaves space for thin silver edges above
        # the crest, where straight clipping would merge adjacent lobes.
        energy = lit * (1 - shade) + rim
        knee = .58
        excess = np.maximum(energy - knee, 0)
        return np.minimum(energy, knee) + (1 - knee) * np.tanh(excess / (1 - knee))

    # Directions from the terrain's afternoon world-space sun and evening.json.
    texels = np.stack([sunlight(-165, 8.5), sunlight(-128, 34), ambient, alpha], axis=2)
    texels[alpha == 0] = 0
    return np.rint(texels * 255).astype(np.uint8)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    cv2.setNumThreads(2)
    rgba = bake()
    pixels = cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGRA)
    if args.check:
        if not np.array_equal(cv2.imread(str(OUTPUT), cv2.IMREAD_UNCHANGED), pixels):
            raise SystemExit('Rebuild cumulus-light.png with bake-cumulus.py')
    elif not cv2.imwrite(str(OUTPUT), pixels, [cv2.IMWRITE_PNG_COMPRESSION, 8]):
        raise OSError(OUTPUT)
    print('Verified' if args.check else 'Generated', OUTPUT.name, rgba.shape, OUTPUT.stat().st_size, 'bytes')

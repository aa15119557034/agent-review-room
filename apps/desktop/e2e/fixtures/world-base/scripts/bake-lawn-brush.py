"""Bake a seamless 8 m underlayer of curved leaves, small flowers and seed heads."""
import argparse
import math
from pathlib import Path
from random import Random

from PIL import Image, ImageChops, ImageDraw

# R stores leaf value around 128. G and B store the coverage of warm and cool petals.
SIZE = 1024
S = 2 * SIZE
rng = Random(510016)
surface = Image.new("RGB", (S, S), (122, 0, 0))
draw = ImageDraw.Draw(surface)


def stroke(cx, cy, angle, length, width, color):
    # A short broad heel with a slight curl towards the point.
    dx, dy = math.cos(angle), math.sin(angle)
    points = [(cx, cy),
              (cx + dx * length * .4 - dy * width, cy + dy * length * .4 + dx * width),
              (cx + dx * length - dy * width * .65, cy + dy * length + dx * width * .65),
              (cx + dx * length * .36 + dy * width, cy + dy * length * .36 - dx * width)]
    reach = length + width
    ox = S if cx < reach else -S if cx >= S - reach else 0
    oy = S if cy < reach else -S if cy >= S - reach else 0
    draw.polygon(points, color)
    if ox:
        draw.polygon([(u + ox, v) for u, v in points], color)
    if oy:
        draw.polygon([(u, v + oy) for u, v in points], color)
    if ox and oy:
        draw.polygon([(u + ox, v + oy) for u, v in points], color)


# The strokes within a tuft share one direction. Bending it on two periods
# keeps the drift continuous across each edge of the repeat.
for _ in range(10500):
    x, y = rng.random() * S, rng.random() * S
    tilt = .36 + .54 * math.sin(math.tau * (2 * y - x) / S) + .31 * math.cos(math.tau * (6 * x + y) / S)
    size = rng.uniform(11, 36)
    ink = rng.randint(73, 164)
    stroke(x, y, tilt, size * 1.16, size * .35, (max(40, ink - 37), 0, 0))
    for fan in (-.62, -.13, .43):
        stroke(x, y, tilt + fan + rng.uniform(-.23, .23), size * rng.uniform(.61, 1.28),
               rng.uniform(1.6, 4.8), (ink + rng.randint(-15, 55), 0, 0))

for _ in range(173):
    x, y = rng.random() * S, rng.random() * S
    warm = rng.random() < .57
    for _ in range(rng.randrange(3, 13)):
        cx, cy = rng.gauss(x, 37) % S, rng.gauss(y, 25) % S
        size = rng.uniform(3.2, 9.4)
        angle = rng.random() * math.tau
        stroke(cx, cy, angle, size * 1.6, size * 1.2, (65, 0, 0))
        petals = rng.choice((5, 5, 6, 7))
        for i in range(petals):
            theta = angle + i * math.tau / petals + rng.uniform(-.15, .15)
            tint = rng.randint(151, 252)
            radius = size * rng.uniform(.22, .34)
            length = size * rng.uniform(.75, 1.21)
            ink = (167, tint, 0) if warm else (158, 0, tint)
            stroke(cx, cy, theta, length, radius * .82, ink)
            # Rounded ends and a darker centre separate the petals.
            px = cx + math.cos(theta) * length * .77
            py = cy + math.sin(theta) * length * .77
            for x in (px, px - math.copysign(S, px - S / 2)):
                for y in (py, py - math.copysign(S, py - S / 2)):
                    if -radius <= x <= S + radius and -radius <= y <= S + radius:
                        draw.ellipse((x - radius, y - radius, x + radius, y + radius), ink)
        stroke(cx, cy, angle, size * .43, size * .38, (69, 126, 0))

out = Path(__file__).resolve().parents[1] / "src" / "lawn-brush.png"
result = surface.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--check", action="store_true")
if parser.parse_args().check:
    with Image.open(out) as original:
        if original.size != result.size or ImageChops.difference(original, result).getbbox():
            raise ValueError(f"Stale texture {out.name}")
else:
    result.save(out)
print(f"{out.name} {SIZE} pixels per side, {out.stat().st_size} bytes")

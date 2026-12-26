"""Author seamless pigment and moss masks in linear data space. CPU only."""
from pathlib import Path
import argparse
import cv2
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='Verify the existing palette and pixels without writing')
args = parser.parse_args()
ROOT = Path(__file__).resolve().parents[1]
W, H = 2048, 1536
rng = np.random.default_rng(678021)
y, x = np.indices((H, W), dtype=np.float32)

def sample(a, u, v):
    return cv2.remap(a, u, v, cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)

def field(nx, ny):
    grid = rng.standard_normal((ny, nx), dtype=np.float32)
    return sample(grid, x * (nx / W), y * (ny / H))

def stroke(dst, pts, value):
    pts = np.int32(pts)
    xs, ys = [0], [0]
    if pts[:, 0].min() < 0: xs.append(W)
    if pts[:, 0].max() >= W: xs.append(-W)
    if pts[:, 1].min() < 0: ys.append(H)
    if pts[:, 1].max() >= H: ys.append(-H)
    for dx in xs:
        for dy in ys:
            cv2.fillPoly(dst, [pts + np.int32((dx, dy))], float(value))

def daubs(dst, count, size, aspect):
    for _ in range(count):
        s = rng.uniform(.19, 1.) * size
        h = s * aspect * rng.uniform(.3, 1.)
        slant = rng.normal(-.09, .18)
        u, v = rng.random(2) * (W, H)
        poly = [(-s, .18*h), (-.48*s, -h), (.68*s, -.67*h),
                (s, -.09*h), (.45*s, .89*h), (-.72*s, .65*h)]
        stroke(dst, [(u+i, v+j+i*slant) for i,j in poly], rng.uniform(-1, 1))

# Broken calcite planes, short dry-brush marks and tapering tributaries.
beds = np.zeros_like(x)
chips = np.zeros_like(x)
fissures = np.zeros_like(x)
daubs(beds, 850, 124, .52)
daubs(chips, 7300, 21, .47)

def fault(u, v, length, angle, width, branch=True):
    axis = np.array([np.cos(angle), np.sin(angle)])
    cross = np.array([-axis[1], axis[0]])
    left, right = [], []
    offset = 0
    for t in np.linspace(0, 1, 13):
        offset += rng.normal(0, length * .014)
        mid = (u, v) + axis * length * t + cross * offset
        radius = width * min(t*4, (1-t)*3, 1) * rng.uniform(.42, 1.35)
        left.append(mid + cross * radius)
        right.append(mid - cross * radius)
        if branch and .2 < t < .85 and rng.random() < .11:
            fault(*mid, length*rng.uniform(.13, .45), angle+rng.choice([-1.,1.])*1.06, width*.54, False)
    stroke(fissures, left + right[::-1], rng.uniform(.5, 1.))

for _ in range(124):
    length = rng.uniform(40, 285)
    angle = rng.normal(-.06, .16) + (1.27 if rng.random() < .26 else 0.)
    fault(rng.random()*W, rng.random()*H, length, angle, length * .009)

# Clustered, scalloped moss interrupted by small leaf strokes.
tufts = np.zeros_like(x)
daubs(tufts, 11000, 11, .91)
pockets = field(24, 19) * .52 + field(69, 84) * .33 + field(224, 176) * .24
moss = .50 + .21 * np.tanh(2.8*pockets) + .17*tufts + .062*field(386, 290)
mineral = .51 + .128*beds + .11*chips + .068*field(32, 67) + .031*field(312, 510)

u = x + 8*field(21, 15) + 1.4*field(155, 114)
v = y + 13*field(13, 14) + 2*field(101, 81) + .61*field(528, 378)
seam = sample(fissures, u, v)
mineral = sample(mineral, u, v) - .51*seam + .21*np.roll(seam, -3, axis=0)
moss = sample(moss, u, v) + .12*seam

# One indexed byte on disk, expanded by the browser to linearly filtered RG.
def quantize(a):
    return np.rint(np.clip(a, 0, 1)*15).astype(np.uint8)

img = Image.fromarray(quantize(mineral)*16 + quantize(moss))
img.putpalette([c for i in range(256) for c in ((i//16)*17, (i%16)*17, 0)])
out = ROOT / 'src' / 'karst.png'
if args.check:
    with Image.open(out) as original:
        if original.getpalette() != img.getpalette() or not np.array_equal(original, img):
            raise SystemExit('karst.png does not match the baked texture')
else:
    out.parent.mkdir(exist_ok=True)
    img.save(out, compress_level=9)
print(out.name, out.stat().st_size)

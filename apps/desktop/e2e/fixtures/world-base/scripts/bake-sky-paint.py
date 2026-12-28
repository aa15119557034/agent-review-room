"""Paints the lab's five sky sheets (src/sky-paint/*.jpg) from Poly Haven CC0 sky photographs.

  python scripts/bake-sky-paint.py <work dir>     downloads about 300 MB of HDRs into the work dir once

The photographs only give the cloud shapes. Cumulus are cut out, enlarged and arranged by hand (the lists below), the
cloud decks are used as whole panoramas, and everything goes through a Kuwahara filter, which leaves flat dabs with
crisp edges like brushwork. No colour is kept: light-sky.js colours the sheets for the hour and the weather.

Sheet layout: 4096 x 1024, u = azimuth, v = sqrt(elevation / 90 deg), first row = zenith.
R = painted light (0 shaded base, 1 sunlit top), G = opacity, B = opacity blurred (thickness, for rims and wisps).
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numba
import numpy as np

W, H = 4096, 1024
OUT = Path(__file__).resolve().parent.parent / 'src' / 'sky-paint'
SOURCES = {
    'cumulus': ('kloofendal_48d_partly_cloudy_puresky', '8k'),
    'fair': ('sunflowers_puresky', '8k'),
    'cirrus': ('rocky_ridge_puresky', '4k'),
    'deck': ('overcast_soil_puresky', '4k'),
    'rain': ('mud_road_puresky', '4k'),
}


def fetch(work, name):
    asset, size = SOURCES[name]
    path = work / f'{asset}.{size}.hdr'
    if not path.exists():
        files = json.loads(subprocess.check_output(['curl', '-sf', f'https://api.polyhaven.com/files/{asset}']))
        subprocess.check_call(['curl', '-sf', '-o', str(path), files['hdri'][size]['hdr']['url']])
    image = cv2.imread(str(path), cv2.IMREAD_ANYDEPTH | cv2.IMREAD_COLOR)[..., ::-1]
    return np.minimum(image[:image.shape[0] // 2], 60).astype(np.float32)


def blur(a, sigma):
    """Gaussian that wraps in azimuth, done at a quarter of the size when it is wide."""
    k = 4 if sigma > 24 else 1
    small = cv2.resize(a, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA) if k > 1 else a
    pad = min(int(3 * sigma / k) + 2, small.shape[1])
    small = np.concatenate([small[:, -pad:], small, small[:, :pad]], 1)
    small = cv2.GaussianBlur(small, (0, 0), sigma / k, borderType=cv2.BORDER_REPLICATE)[:, pad:-pad]
    return cv2.resize(small, (a.shape[1], a.shape[0])) if k > 1 else small


def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def luma(image):
    return image @ np.float32([0.2126, 0.7152, 0.0722])


def sheet_rows():
    """Elevation in degrees of every sheet row."""
    v = 1 - (np.arange(H) + 0.5) / H
    return 90 * v * v


def panorama(image, scale=1.0, start=0.0, lift=0.0):
    """Whole sky as a sheet. scale > 1 enlarges it; the azimuth seam is cross-faded."""
    h, w = image.shape[:2]
    el = np.minimum(sheet_rows() / scale + lift, 89.5)
    y = np.repeat(((1 - el / 90) * h - 0.5).astype(np.float32)[:, None], W, 1)
    az = np.arange(W) / W * w / scale + start / 360 * w
    x = np.repeat((az % w).astype(np.float32)[None], H, 0)
    wrapped = np.concatenate([image, image[:, :8]], 1)
    out = cv2.remap(wrapped, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if scale != 1:
        fade = W // 8
        tail = cv2.remap(wrapped, ((x[:, :fade] - fade / W * w / scale) % w), y[:, :fade], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        t = step(np.arange(fade), 0, fade)[None, :]
        t = t[..., None] if out.ndim == 3 else t
        # The last strip runs into what lies just before the first column.
        out[:, -fade:] = out[:, -fade:] * (1 - t) + tail * t
    return out


def whiteness(image):
    """Light, and red over blue: low in clear sky, near one in cloud."""
    return luma(image), image[..., 0] / np.maximum(image[..., 2], 1e-4)


def whole_clouds(mask):
    """Keeps the biggest cloud and the loose bits around it; neighbours that poke in over the border go."""
    count, labels, stats, _ = cv2.connectedComponentsWithStats((mask > 0.25).astype(np.uint8))
    h, w = mask.shape
    keep = np.zeros(count, bool)
    if count > 1:
        x, y, cw, ch = (stats[:, i] for i in range(4))
        keep = (x > 1) & (y > 1) & (x + cw < w - 2)
        keep[0] = False
        keep[1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])] = True
    grown = cv2.dilate(keep[labels].astype(np.uint8), np.ones((9, 9), np.uint8)).astype(np.float32)
    return cv2.GaussianBlur(grown, (0, 0), 3)


def cut(light, white, box, place, dst, matte=True, soft=0):
    """Pastes the clouds in box (az0, az1, el0, el1) at place (azimuth centre, base elevation, scale, flip)."""
    h, w = light.shape
    az0, az1, el0, el1 = box
    at, base, scale, flip = place
    squash = np.cos(np.radians((el0 + el1) / 2))  # a high cloud is stretched along the azimuth in the photograph
    half = (az1 - az0) / 2 * scale * squash
    rows = sheet_rows()
    top = base + (el1 - el0) * scale
    ys = np.where((rows >= base) & (rows <= top))[0]
    if not len(ys):
        return
    xs = np.arange(int((at - half) / 360 * W), int((at + half) / 360 * W))
    u = (xs / W * 360 - at) / (scale * squash) * (-1 if flip else 1) + (az0 + az1) / 2
    e = (rows[ys] - base) / scale + el0
    mx, my = np.meshgrid((u / 360 * w).astype(np.float32), ((1 - e / 90) * h - 0.5).astype(np.float32))
    x0, x1 = int(az0 / 360 * w), int(np.ceil(az1 / 360 * w))
    y0, y1 = int((1 - el1 / 90) * h), int(np.ceil((1 - el0 / 90) * h))
    patch, mask = light[y0:y1, x0:x1], white[y0:y1, x0:x1].copy()
    if matte:  # the box holds both sky and cloud: put the edge between the two
        sky, cloud = np.percentile(mask, [12, 88])
        mask = step(mask, sky + 0.28 * (cloud - sky), sky + 0.62 * (cloud - sky))
    if matte:
        mask *= whole_clouds(mask)
        lo, hi = np.percentile(patch[mask > 0.6], [4, 93])
        patch = np.clip((patch - lo) / (hi - lo), 0, 1.1)
    # A cloud that leaves the box is feathered instead of cut.
    fy, fx = np.mgrid[0:mask.shape[0], 0:mask.shape[1]]
    edge = np.minimum(np.minimum(fx, mask.shape[1] - 1 - fx) / mask.shape[1], fy / mask.shape[0])
    if not matte:
        edge = np.minimum(edge, (mask.shape[0] - 1 - fy) / mask.shape[0])
    mask = mask * step(edge, 0, 0.07 if matte else 0.3)
    l = cv2.remap(patch, mx - x0, my - y0, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    a = np.clip(cv2.remap(mask.astype(np.float32), mx - x0, my - y0, cv2.INTER_CUBIC, borderValue=0), 0, 1)
    # Lit from above: the photograph's own shading plus a gradient from flat base to top.
    rise = ((rows[ys] - base) / (top - base))[:, None]
    l = np.clip(0.72 * l + 0.42 * step(rise, 0.02, 0.75) - 0.06, 0, 1)
    if soft:
        a = a * step(rise, 0.05, soft)
    ix = np.ix_(ys, xs % W)
    dst[0][ix] = dst[0][ix] * (1 - a) + l * a
    dst[1][ix] = dst[1][ix] * (1 - a) + a


@numba.njit(parallel=True, fastmath=True, cache=False)
def kuwahara(light, opacity, radius):
    """Eight overlapping sectors, weighted towards the calmest one: flat dabs, crisp borders."""
    h, w = light.shape
    out_l, out_a = np.zeros_like(light), np.zeros_like(opacity)
    for y in numba.prange(h):
        for x in range(w):
            suml = suma = sumw = 0.0
            for s in range(8):
                ang = s * 0.7853982 + 0.3
                ml = ma = m2 = n = 0.0
                for i in range(1, 4):
                    r = radius * i / 3
                    for j in range(-1, 2):
                        t = ang + j * 0.3
                        yy = min(max(int(y + r * np.sin(t) + 0.5), 0), h - 1)
                        xx = int(x + r * np.cos(t) + 0.5) % w
                        a = opacity[yy, xx]
                        l = light[yy, xx]
                        ml += l * a
                        ma += a
                        v = l * a + a
                        m2 += v * v
                        n += 1
                a = opacity[y, x]
                ml += light[y, x] * a
                ma += a
                v = light[y, x] * a + a
                m2 += v * v
                n += 1
                mean = (ml + ma) / n
                var = max(m2 / n - mean * mean, 0.0)
                k = 1 / (1 + (var * 900) ** 2.5)
                suml += k * ml
                suma += k * ma
                sumw += k * n
            out_a[y, x] = suma / sumw
            out_l[y, x] = suml / max(suma, 1e-5)
    return out_l, out_a


def paint(name, light, opacity, radius, bands, posterise=0.6):
    """Two passes, broad dabs then small ones, and the light gathered into a few tones with soft steps."""
    # Fill the light behind transparent pixels first, so no dark fringe is pulled in.
    near = blur(light * opacity, 10) / np.maximum(blur(opacity, 10), 1e-3)
    light = np.where(opacity > 0.05, light, near).astype(np.float32)
    opacity = opacity.astype(np.float32)
    for r in (radius, radius * 0.5):
        light, opacity = kuwahara(light, opacity, r)
    if bands:
        t = light * bands
        toned = (np.floor(t) + step(t % 1, 0.3, 0.7)) / bands
        light = (1 - posterise) * light + posterise * toned
    near = blur(light * opacity, 6) / np.maximum(blur(opacity, 6), 1e-3)
    light = np.where(opacity > 0.02, light, near)
    sheet = np.stack([light, opacity, blur(opacity, 16)], -1)
    file = OUT / f'{name}.jpg'
    cv2.imwrite(str(file), (np.clip(sheet[..., ::-1], 0, 1) * 255 + 0.5).astype(np.uint8),
                [cv2.IMWRITE_JPEG_QUALITY, 88, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
    print(f'{name}: {file.stat().st_size / 1e6:.2f} MB, cover {opacity.mean():.2f}')


def horizon_bank(image, height):
    """The rows of distant cumulus along the horizon, straight from the photograph."""
    light, white = whiteness(panorama(image))
    el = sheet_rows()[:, None]
    source = np.repeat(np.interp(np.minimum(el / height, 89), sheet_rows()[::-1], np.arange(H)[::-1]).astype(np.float32), W, 1)
    x = np.repeat(np.arange(W, dtype=np.float32)[None], H, 0)
    light, white = (cv2.remap(a, x, source, cv2.INTER_LINEAR) for a in (light, white))
    opacity = step(white, 0.5, 0.68)
    top = np.argmax(sheet_rows() < 15 * height)
    opacity[:top] = 0
    opacity[top:] *= whole_clouds(opacity[top:]) * step(el[top:], 0.3, 2.5)
    near = blur(light * opacity, 60) / np.maximum(blur(opacity, 60), 1e-3)
    relief = np.clip(0.55 + 1.1 * np.log(np.maximum(light, 1e-3) / np.maximum(near, 1e-3)), 0, 1)
    return relief.astype(np.float32), opacity.astype(np.float32)


def empty():
    return np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)


def flatten(image, wide, gain):
    """Relief of an overcast photograph: the glow of the hidden sun goes, the folds stay. Returns 0..1 around 0.5."""
    l = np.log(np.maximum(luma(image), 1e-3))
    relief = l - blur(l, wide)
    relief = relief * step(sheet_rows()[:, None], 1.0, 7.0).astype(np.float32)  # the photographs only smear down there
    return np.clip(0.5 + relief * gain, 0, 1)


# box in the photograph (az0, az1, el0, el1)
HEAP_A, HEAP_B, HEAP_C = (61, 101, 22, 39), (118, 162, 19, 38), (208, 242, 18, 33)
HEAP_D, HEAP_F = (274, 324, 13, 30), (0, 28, 48, 66)
PUFF_A, PUFF_B, PUFF_C = (165, 182, 13, 24), (188, 206, 15, 30), (344, 360, 18, 28)
SMALL_A, SMALL_B, SMALL_C = (23, 42, 20, 32), (104, 122, 15, 26), (302, 331, 13, 27)
SMALL_E, SMALL_F = (76, 102, 26, 48), (341, 360, 19, 28)
WISP_A, WISP_B = (30, 135, 14, 62), (268, 352, 14, 60)

# Fair weather: a few towering heaps with room between them. The main street looks towards azimuth 90, the garden 145.
CLEAR = [
    ('cumulus', HEAP_B, (122, 5, 1.2, True)), ('cumulus', HEAP_A, (80, 8.5, 0.85, True)), ('cumulus', HEAP_F, (163, 5, 1.5, True)),
    ('cumulus', HEAP_D, (222, 6, 1.1, False)), ('cumulus', HEAP_F, (292, 5, 1.5, False)), ('cumulus', HEAP_C, (345, 9, 0.9, False)),
    ('cumulus', PUFF_A, (62, 17, 0.8, False)), ('cumulus', PUFF_B, (133, 29, 0.8, False)), ('cumulus', HEAP_D, (30, 34, 0.9, True)),
    ('cumulus', HEAP_A, (250, 38, 1.0, False)), ('cumulus', PUFF_C, (190, 34, 1.0, True)),
]
# Sea breeze: streaks of cirrus over rows of small cumulus.
BREEZE = [
    ('cirrus', WISP_A, (95, 9, 1.0, False)), ('cirrus', WISP_B, (195, 9, 1.0, False)), ('cirrus', WISP_A, (290, 11, 1.0, True)), ('cirrus', WISP_B, (15, 12, 1.0, True)),
    ('fair', SMALL_A, (72, 9, 0.75, False)), ('fair', SMALL_C, (100, 12, 0.7, False)), ('fair', SMALL_B, (124, 8, 0.8, True)), ('fair', SMALL_F, (150, 11, 0.9, True)),
    ('fair', SMALL_F, (172, 7, 0.9, False)), ('fair', SMALL_C, (205, 11, 0.8, True)), ('fair', SMALL_B, (240, 9, 0.9, False)), ('fair', SMALL_A, (275, 12, 0.9, True)),
    ('fair', SMALL_E, (320, 9, 0.7, False)), ('fair', SMALL_B, (352, 8, 0.9, True)), ('fair', SMALL_C, (40, 10, 0.8, False)),
]


def main():
    work = Path(sys.argv[1])
    work.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(5) as pool:
        photo = dict(zip(SOURCES, pool.map(lambda n: fetch(work, n), SOURCES)))

    layers = {name: whiteness(photo[name]) for name in ('cumulus', 'fair')}
    ratio = photo['cirrus'][..., 0] / np.maximum(photo['cirrus'][..., 2], 1e-4)
    streak = np.clip((ratio - blur(ratio, 60)) * 9 + 0.1, 0, 0.9)
    layers['cirrus'] = np.ones_like(streak), streak

    for name, plan, radius in (('clear', CLEAR, 7), ('breeze', BREEZE, 6)):
        dst = horizon_bank(photo['cumulus'], 1.0 if name == 'clear' else 0.7)
        for source, box, place in plan:
            cut(*layers[source], box, place, dst, matte=source != 'cirrus')
        paint(name, *dst, radius, 4)

    solid = np.ones((H, W), np.float32)
    paint('overcast', flatten(panorama(photo['deck']), 130, 1.0), solid, 6, 6, 0.3)
    paint('rain', flatten(panorama(photo['rain'], 1.5, 60), 200, 1.5), solid, 7, 6, 0.2)

    # Storm: the overcast deck enlarged, with heavy heaps pushed out of it.
    base = flatten(panorama(photo['deck'], 2.1, 180, 4), 190, 0.85)
    heaps = empty()
    for source, box, place in (
        ('cumulus', HEAP_A, (95, 4, 2.0, False)), ('cumulus', HEAP_B, (150, 4, 1.8, True)), ('cumulus', HEAP_D, (30, 5, 1.6, False)),
        ('cumulus', HEAP_A, (215, 5, 1.9, True)), ('cumulus', HEAP_D, (275, 3, 1.7, True)), ('cumulus', HEAP_B, (330, 4, 1.8, False)),
    ):
        cut(*layers[source], box, place, heaps, soft=0.55)
    light = base * (1 - 0.62 * heaps[1]) + heaps[0] * heaps[1] * 0.62
    paint('storm', light, solid, 8, 6, 0.35)


main()

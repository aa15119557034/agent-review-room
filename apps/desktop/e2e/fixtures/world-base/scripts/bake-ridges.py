"""Bake ridge exposure in the island tint map's coordinate system. Run after art-preview prepare."""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

root = Path(__file__).resolve().parents[1]
rev = json.loads((root / "sources.json").read_text(encoding="utf8"))["petalwake"]["commit"]
terrain = root / ".local" / ("petalwake-" + rev) / "assets" / "terrain"
meta = json.loads((terrain / "meta.json").read_text(encoding="utf8"))
size = meta["mapN"]
step = meta["n"] // size
spacing = meta["world"] / size
q = np.fromfile(terrain / "height.u16", dtype="<u2")
height = q.reshape(size, step, size, step).mean(axis=(1, 3), dtype=np.float32)
height = height * ((meta["hMax"] - meta["hMin"]) / 65535) + meta["hMin"]

# Cast towards eight skylines. A planar slope is not a cavity, so cancel the tangent
# at the sample before measuring how far the next ridge blocks its visible sky.
smooth = gaussian_filter(height, 1.5)
dz, dx = np.gradient(smooth, spacing)
sky_loss = np.zeros_like(height)
for u, v in [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]:
    span = (u*u + v*v)**0.5
    horizon = np.zeros_like(height)
    for stride in (2, 5, 10, 20, 40, 80):
        sample = np.roll(smooth, (-v*stride, -u*stride), axis=(0, 1))
        rise = (sample - smooth) / (stride * spacing)
        horizon = np.maximum(horizon, (rise - dx*u - dz*v) / span)
    sky_loss += horizon / np.sqrt(1 + horizon*horizon) / 8

# Broad broken ridges, thin rock ribs and warm upward-facing planes. Store only
# scalar exposure so the runtime can light the same rock in all three skies.
broad = gaussian_filter(height, 7)
shelf = np.tanh((smooth - broad) / 3.5)
rib = np.tanh((height - smooth) / 0.95)
pitch = np.sqrt(dx*dx + dz*dz)
value = 0.62 + 0.24*shelf + 0.17*rib - 0.82*sky_loss
value += (0.21*dx - 0.13*dz + 0.10) / np.sqrt(1 + pitch*pitch)
value -= 0.22*np.clip(pitch - 0.34, 0, 1)
value = np.where(height > 64, np.clip(value, 0.02, 1.0), 0.5)
out = root / "src" / "ridge-exposure.png"
Image.fromarray(np.rint(value * 255).astype("uint8")).save(out, optimize=True)
print(out, size, "pixels, min/max exposure", value.min(), value.max())

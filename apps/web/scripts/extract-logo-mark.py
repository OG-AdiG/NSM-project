"""Extract black NSM INK lettering onto transparent PNG (no circle/frame)."""
from pathlib import Path

from PIL import Image
import numpy as np

src = Path(
    r"C:\Users\Adrian\.cursor\projects\c-Users-Adrian-Desktop-Praca-in-ynierska\assets\image-877ffe3f-d218-452d-9c1b-7d1f85d74e08.png"
)
out_dir = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public\brand")
out_dir.mkdir(parents=True, exist_ok=True)
assets = Path(r"C:\Users\Adrian\.cursor\projects\c-Users-Adrian-Desktop-Praca-in-ynierska\assets")

img = Image.open(src).convert("RGBA")
arr = np.array(img)
r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
# luminance
lum = 0.299 * r.astype(np.float32) + 0.587 * g.astype(np.float32) + 0.114 * b.astype(np.float32)

h, w = lum.shape
yy, xx = np.ogrid[:h, :w]
cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
# keep only interior of the white circle (exclude outer grey rings / dark bg)
radius = min(w, h) * 0.42
dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
inside = dist <= radius

# ink = dark pixels inside circle
ink = inside & (lum < 90)

out = np.zeros((h, w, 4), dtype=np.uint8)
out[ink, 0:3] = 0  # black ink
# soft anti-alias: mid greys near ink become semi-transparent black
near = inside & (lum >= 90) & (lum < 170)
alpha = np.clip((170 - lum[near]) / 80.0 * 255, 0, 255).astype(np.uint8)
out[near, 0:3] = 0
out[near, 3] = alpha
out[ink, 3] = 255

rgba = Image.fromarray(out, "RGBA")

# crop to ink bbox with padding
ys, xs = np.where(out[:, :, 3] > 8)
if len(xs) == 0:
    raise SystemExit("no ink found")
pad = 24
box = (
    max(0, int(xs.min()) - pad),
    max(0, int(ys.min()) - pad),
    min(w, int(xs.max()) + pad + 1),
    min(h, int(ys.max()) + pad + 1),
)
cropped = rgba.crop(box)

# save mark + white version for dark heroes
cropped.save(out_dir / "nsm-ink-mark.png", optimize=True)
cropped.save(assets / "nsm-ink-mark.png", optimize=True)

# white ink version (for dark backgrounds)
white = cropped.copy()
wa = np.array(white)
mask = wa[:, :, 3] > 0
wa[mask, 0:3] = 255
Image.fromarray(wa, "RGBA").save(out_dir / "nsm-ink-mark-white.png", optimize=True)
Image.fromarray(wa, "RGBA").save(assets / "nsm-ink-mark-white.png", optimize=True)

print("saved", out_dir / "nsm-ink-mark.png", cropped.size)

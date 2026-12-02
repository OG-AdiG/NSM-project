"""Export clean Japan alley hero (no logo) via EDSR x4 + mild sharpen."""
from pathlib import Path
import os
import shutil
import tempfile

import cv2
from cv2 import dnn_superres

city_path = Path(
    r"C:\Users\Adrian\.cursor\projects\c-Users-Adrian-Desktop-Praca-in-ynierska\assets\hero-japan-alley-night.jpg"
)
model_path = Path(os.environ.get("TEMP", tempfile.gettempdir())) / "opencv_sr" / "EDSR_x4.pb"
out_public = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public\hero-home.jpg")
out_studio = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public\hero-studio.jpg")
out_brand = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public\brand\hero-moon.jpg")
out_alley = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public\brand\hero-japan-alley.jpg")

img = cv2.imread(str(city_path), cv2.IMREAD_COLOR)
assert img is not None, f"cannot read {city_path}"

if model_path.exists():
    sr = dnn_superres.DnnSuperResImpl_create()
    sr.readModel(str(model_path))
    sr.setModel("edsr", 4)
    up = sr.upsample(img)
else:
    h, w = img.shape[:2]
    up = cv2.resize(img, (w * 3, h * 3), interpolation=cv2.INTER_LANCZOS4)

up = cv2.bilateralFilter(up, d=5, sigmaColor=20, sigmaSpace=20)
gauss = cv2.GaussianBlur(up, (0, 0), 0.9)
sharp = cv2.addWeighted(up, 1.28, gauss, -0.28, 0)

tmp = Path(tempfile.gettempdir()) / "nsm-hero-hires.jpg"
assert cv2.imwrite(str(tmp), sharp, [int(cv2.IMWRITE_JPEG_QUALITY), 93])
for dest in (out_public, out_studio, out_brand, out_alley):
    shutil.copy2(tmp, dest)
    print("saved", dest.name, sharp.shape[1], "x", sharp.shape[0])

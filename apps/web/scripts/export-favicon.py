from pathlib import Path

from PIL import Image

src = Path(
    r"C:\Users\Adrian\.cursor\projects\c-Users-Adrian-Desktop-Praca-in-ynierska\assets\nsm-ink-logo.jpg"
)
web_app = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\src\app")
web_public = Path(r"C:\Users\Adrian\Desktop\Praca_inżynierska\apps\web\public")
brand = web_public / "brand"
brand.mkdir(parents=True, exist_ok=True)

img = Image.open(src).convert("RGBA")
bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
flat = Image.alpha_composite(bg, img).convert("RGB")

w, h = flat.size
side = min(w, h)
left = (w - side) // 2
top = (h - side) // 2
flat = flat.crop((left, top, left + side, top + side))

master = flat.resize((1024, 1024), Image.Resampling.LANCZOS)
master.save(brand / "nsm-ink-logo.png", optimize=True)
master.save(brand / "nsm-ink-logo.jpg", quality=95, optimize=True)

icon = flat.resize((512, 512), Image.Resampling.LANCZOS)
icon.save(web_app / "icon.png", optimize=True)
icon.save(web_public / "icon.png", optimize=True)

apple = flat.resize((180, 180), Image.Resampling.LANCZOS)
apple.save(web_app / "apple-icon.png", optimize=True)
apple.save(web_public / "apple-icon.png", optimize=True)

sizes = [(16, 16), (32, 32), (48, 48)]
ico_images = [flat.resize(s, Image.Resampling.LANCZOS) for s in sizes]
ico_path = web_public / "favicon.ico"
ico_images[0].save(ico_path, format="ICO", sizes=sizes, append_images=ico_images[1:])

icon.resize((32, 32), Image.Resampling.LANCZOS).save(web_public / "favicon-32.png", optimize=True)
icon.resize((16, 16), Image.Resampling.LANCZOS).save(web_public / "favicon-16.png", optimize=True)

print("exported", ico_path.exists(), (web_app / "icon.png").stat().st_size)

"""Recreate the two first-run Create pictures: python3 scripts/create-first-run-artwork.py.

Drawn from shapes with Pillow: no network, model call or third-party media.
See docs/product/example-media-provenance.md.
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUTS = (ROOT / "public/examples", ROOT / "apps/mobile/assets/first-run")
W, H = 1280, 720
SCALE = 2  # drawn at double size, then reduced, so edges are smooth


def s(*values):
    return tuple(round(v * SCALE) for v in values)


def gradient(stops):
    im = Image.new("RGB", (1, H))
    for y in range(H):
        t = y / (H - 1)
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= t <= b:
                k = (t - a) / (b - a)
                im.putpixel((0, y), tuple(round(p + k * (q - p)) for p, q in zip(ca, cb)))
                break
    return im.resize((W * SCALE, H * SCALE))


def glow(im, box, color, blur, alpha=255):
    layer = Image.new("RGBA", im.size, color + (0,))
    ImageDraw.Draw(layer).ellipse(s(*box), fill=color + (alpha,))
    layer = layer.filter(ImageFilter.GaussianBlur(blur * SCALE))
    im.paste(layer, (0, 0), layer)


def pine(d, x, base, height, color, snow):
    half = height * 0.27
    d.rectangle(s(x - 5, base - 10, x + 5, base + 16), fill=(40, 30, 38))
    for i in range(4):
        top = base - height + i * height * 0.2
        bottom = top + height * 0.4
        w = half * (0.45 + i * 0.185)
        d.polygon(s(x, top, x + w, bottom, x, bottom - height * 0.05, x - w, bottom), fill=color)
        d.polygon(s(x, top, x + w * 0.55, top + height * 0.22, x + w * 0.16, top + height * 0.17,
                    x - w * 0.1, top + height * 0.24, x - w * 0.5, top + height * 0.2), fill=snow)


def hill(d, base, height, color, phase, length):
    points = [0, H, *(v for x in range(0, W + 1, 8) for v in (x, base - height * (0.5 + 0.5 * math.sin(x / length + phase)))), W, H]
    d.polygon(s(*points), fill=color)


def finish(im, slug):
    im = im.resize((W, H), Image.LANCZOS)
    for out in OUTS:
        out.mkdir(parents=True, exist_ok=True)
        path = out / f"{slug}.webp"
        im.save(path, "WEBP", quality=84, method=6)
        assert path.stat().st_size < 120_000, path
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size} bytes")


def cabin():
    rng = random.Random(7)
    im = gradient([(0, (30, 36, 86)), (0.42, (112, 84, 142)), (0.62, (232, 144, 128)), (1, (250, 190, 140))])
    d = ImageDraw.Draw(im)
    for _ in range(70):
        x, y, r = rng.uniform(0, W), rng.uniform(0, 240), rng.uniform(0.6, 1.8)
        d.ellipse(s(x - r, y - r, x + r, y + r), fill=(230, 226, 250))
    hill(d, 440, 150, (116, 92, 150), 0.6, 170)
    hill(d, 480, 100, (82, 78, 136), 2.4, 120)
    for x in range(-10, W + 40, 44):
        pine(d, x + rng.uniform(-12, 12), 520 + rng.uniform(-8, 10), rng.uniform(120, 190), (52, 58, 108), (120, 122, 172))
    hill(d, 560, 46, (174, 180, 222), 1.2, 240)
    for x in (70, 190, 330, 980, 1100, 1220):
        pine(d, x, 572 + rng.uniform(-6, 10), rng.uniform(230, 310), (26, 44, 78), (188, 198, 232))
    glow(im, (520, 430, 860, 640), (255, 184, 92), 46, 150)
    d = ImageDraw.Draw(im)
    d.rectangle(s(760, 300, 800, 400), fill=(72, 48, 58))
    d.rounded_rectangle(s(754, 290, 806, 310), 6 * SCALE, fill=(236, 240, 252))
    d.rectangle(s(540, 412, 840, 580), fill=(96, 58, 54))
    for y in range(428, 580, 20):
        d.line(s(540, y, 840, y), fill=(76, 44, 46), width=3 * SCALE)
    d.polygon(s(500, 424, 690, 292, 880, 424), fill=(236, 240, 252))
    d.polygon(s(546, 424, 690, 326, 834, 424), fill=(110, 68, 60))
    d.ellipse(s(672, 366, 708, 402), fill=(255, 206, 116))
    for x in (570, 764):
        d.rounded_rectangle(s(x, 462, x + 50, 522), 4 * SCALE, fill=(255, 206, 116))
        d.line(s(x + 25, 462, x + 25, 522), fill=(96, 58, 54), width=4 * SCALE)
        d.line(s(x, 492, x + 50, 492), fill=(96, 58, 54), width=4 * SCALE)
    d.rounded_rectangle(s(664, 476, 720, 580), 6 * SCALE, fill=(54, 36, 42))
    d.ellipse(s(706, 526, 714, 534), fill=(255, 206, 116))
    for i, (dx, r) in enumerate(((0, 12), (14, 17), (34, 22), (60, 27))):
        glow(im, (768 + dx, 252 - i * 38, 768 + dx + 2 * r, 252 - i * 38 + 2 * r), (214, 206, 232), 10, 150)
    d = ImageDraw.Draw(im)
    hill(d, 634, 40, (214, 220, 246), 3.6, 260)
    d.polygon(s(672, 590, 712, 590, 770, 720, 590, 720), fill=(250, 214, 178))
    hill(d, 712, 34, (236, 240, 254), 0.2, 210)
    for _ in range(170):
        x, y, r = rng.uniform(0, W), rng.uniform(0, H), rng.uniform(1, 3.4)
        d.ellipse(s(x - r, y - r, x + r, y + r), fill=(248, 248, 255))
    finish(im, "first-run-image")


def boat():
    rng = random.Random(11)
    im = gradient([(0, (12, 22, 44)), (0.48, (28, 58, 84)), (0.56, (44, 88, 106)), (1, (10, 26, 44))])
    d = ImageDraw.Draw(im)
    for x, w, top in ((0, 190, 70), (176, 150, 150), (316, 130, 40), (820, 140, 60), (950, 170, 160), (1110, 180, 20)):
        d.rectangle(s(x, top, x + w, 420), fill=(16, 32, 54) if top > 100 else (12, 24, 44))
        for wx in range(x + 18, x + w - 24, 36):
            for wy in range(top + 24, 380, 46):
                if rng.random() < 0.42:
                    d.rounded_rectangle(s(wx, wy, wx + 18, wy + 26), 2 * SCALE, fill=rng.choice([(250, 196, 112), (255, 220, 156), (120, 190, 200)]))
    for x, color in ((240, (255, 190, 100)), (470, (255, 150, 110)), (800, (110, 220, 205)), (1040, (255, 190, 100))):
        d.line(s(x, 250, x, 440), fill=(8, 16, 30), width=6 * SCALE)
        glow(im, (x - 60, 190, x + 60, 310), color, 30, 190)
        d = ImageDraw.Draw(im)
        d.ellipse(s(x - 13, 237, x + 13, 263), fill=(255, 244, 222))
        glow(im, (x - 26, 440, x + 26, 720), color, 22, 120)
        d = ImageDraw.Draw(im)
    for _ in range(120):
        y = rng.uniform(430, H)
        length = 18 + (y - 420) * 0.34
        x = rng.uniform(-40, W)
        d.line(s(x, y, x + length, y), fill=rng.choice([(58, 108, 124), (82, 138, 148), (30, 62, 84)]), width=max(2, round((y - 400) / 70)) * SCALE)
    for x, y, r in ((240, 520, 46), (1060, 560, 60), (430, 670, 70), (940, 690, 60)):
        for k in (1, 0.6):
            d.ellipse(s(x - r * k, y - r * k * 0.26, x + r * k, y + r * k * 0.26), outline=(120, 176, 184), width=2 * SCALE)
    glow(im, (470, 596, 830, 660), (4, 12, 24), 14, 190)
    d = ImageDraw.Draw(im)
    d.polygon(s(400, 478, 640, 518, 880, 478, 790, 610, 490, 610), fill=(244, 240, 230))
    d.polygon(s(640, 518, 880, 478, 790, 610, 640, 610), fill=(212, 210, 206))
    d.polygon(s(536, 500, 640, 318, 640, 518), fill=(255, 253, 246))
    d.polygon(s(640, 318, 744, 500, 640, 518), fill=(224, 220, 212))
    d.line(s(400, 478, 640, 518, 880, 478), fill=(190, 188, 186), width=3 * SCALE)
    d.polygon(s(490, 610, 790, 610, 740, 660, 540, 660), fill=(70, 104, 120))
    for r in (170, 220, 280):
        d.arc(s(640 - r, 612 - r * 0.2, 640 + r, 612 + r * 0.2), 10, 170, fill=(150, 200, 204), width=2 * SCALE)
    rain = Image.new("RGBA", im.size, (200, 224, 236, 0))
    rd = ImageDraw.Draw(rain)
    for _ in range(230):
        x, y, length = rng.uniform(-40, W), rng.uniform(-40, H), rng.uniform(16, 46)
        rd.line(s(x, y, x - length * 0.22, y + length), fill=(200, 224, 236, rng.randint(50, 130)), width=round(1.4 * SCALE))
    im.paste(rain, (0, 0), rain)
    finish(im, "first-run-video")


if __name__ == "__main__":
    cabin()
    boat()

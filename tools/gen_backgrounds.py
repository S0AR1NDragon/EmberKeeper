# -*- coding: utf-8 -*-
"""Процедурные боевые карты для EmberKeeper: лес, поле, подземелье, дом, подвал, пещера.

Запуск: python tools/gen_backgrounds.py [количество_вариантов] [только_ключ]
"""
import os, sys, math, random

sys.stdout.reconfigure(encoding="utf-8")
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

WS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(WS, "EmberKeeper", "Assets", "Backgrounds")
os.makedirs(OUT, exist_ok=True)
TW, TH = 1920, 1280
S = 2
W, H = TW * S, TH * S


def vnoise(seed, octaves=5, base=6, persistence=0.55):
    rng = np.random.default_rng(seed)
    acc = np.zeros((H, W), dtype=np.float32)
    amp, tot = 1.0, 0.0
    gw, gh = base, max(2, int(base * H / W))
    for _ in range(octaves):
        g = rng.random((max(2, gh), max(2, gw))).astype(np.float32)
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC)
        acc += np.asarray(img, dtype=np.float32) / 255.0 * amp
        tot += amp
        amp *= persistence
        gw *= 2
        gh *= 2
    n = acc / tot
    n -= n.min()
    n /= max(1e-6, n.max())
    return n


def gradient_noise(seed, c_dark, c_light, octaves=5, base=5, contrast=1.0):
    n = vnoise(seed, octaves, base)
    n = np.clip((n - 0.5) * contrast + 0.5, 0, 1)
    arr = np.zeros((H, W, 3), dtype=np.float32)
    for i in range(3):
        arr[:, :, i] = c_dark[i] + (c_light[i] - c_dark[i]) * n
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def grain(img, amount=6):
    arr = np.asarray(img, dtype=np.int16)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, amount, (img.height, img.width, 1)).astype(np.int16)
    return Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8))


def vignette(img, strength=0.55, power=1.6):
    x = np.linspace(-1, 1, img.width, dtype=np.float32)
    y = np.linspace(-1, 1, img.height, dtype=np.float32)
    xx, yy = np.meshgrid(x, y)
    d = np.sqrt(xx ** 2 + yy ** 2)
    v = np.clip(1.0 - strength * np.clip(d - 0.22, 0, None) ** power, 0.3, 1.0)
    return Image.fromarray(np.clip(np.asarray(img, dtype=np.float32) * v[:, :, None], 0, 255).astype(np.uint8))


def blur_composite(base, layer, radius):
    return Image.alpha_composite(base.convert("RGBA"), layer.filter(ImageFilter.GaussianBlur(radius))).convert("RGBA")


def rgba(hex_color, alpha):
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def jitter(c, rng, amt=18, alpha=255):
    # сдвигаем яркость целиком, чтобы не появлялись цветные «пятна»
    d = rng.randint(-amt, amt)
    return (max(0, min(255, c[0] + d + rng.randint(-3, 3))),
            max(0, min(255, c[1] + d + rng.randint(-3, 3))),
            max(0, min(255, c[2] + d + rng.randint(-3, 3))), alpha)


def radial_light(base, cx, cy, radius, color=(255, 190, 110), strength=0.55):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    steps = 24
    for i in range(steps, 0, -1):
        r = int(radius * i / steps)
        a = int(strength * 255 * (1 - i / steps) ** 1.8)
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(color[0], color[1], color[2], a))
    return blur_composite(base, layer, radius / 9)


def grass_strokes(d, rng, n, colors, length=(4, 16), width=(1, 3)):
    for _ in range(n):
        x, y = rng.randint(0, W), rng.randint(0, H)
        ln = rng.randint(*length)
        ang = math.radians(rng.uniform(70, 110))
        x2 = x + math.cos(ang) * ln * rng.choice([-1, 1])
        y2 = y + math.sin(ang) * ln
        d.line([(x, y), (x2, y2)], fill=jitter(rng.choice(colors), rng, 14), width=rng.randint(*width))


def stones(d, rng, n, xr, yr, colors, rmin=4, rmax=14):
    for _ in range(n):
        x = rng.randint(*xr)
        y = rng.randint(*yr)
        r = rng.randint(rmin, rmax)
        d.ellipse([x - r, y - r * 0.7, x + r, y + r * 0.7], fill=jitter(rng.choice(colors), rng, 12))
        d.arc([x - r, y - r * 0.7, x + r, y + r * 0.7], 200, 340, fill=rgba("#d8d2c4", 120), width=max(1, r // 4))


def tree(img, x, y, r, rng, palette):
    sh = Image.new("RGBA", (r * 4, r * 4), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse([r, r + r // 3, r * 3, r * 3], fill=(0, 0, 0, 105))
    sh = sh.filter(ImageFilter.GaussianBlur(r / 3.2))
    img.alpha_composite(sh, (x - r * 2, y - r * 2))
    d = ImageDraw.Draw(img)
    tw = max(4, r // 6)
    d.ellipse([x - tw, y - tw // 2, x + tw, y + tw], fill=(52, 38, 26, 255))
    base = rng.choice(palette)
    blobs = []
    for _ in range(rng.randint(18, 28)):
        br = rng.randint(int(r * 0.30), int(r * 0.60))
        bx = x + rng.randint(-int(r * 0.7), int(r * 0.7))
        by = y + rng.randint(-int(r * 0.7), int(r * 0.62))
        blobs.append((bx, by, br))
    for (bx, by, br) in blobs:
        d.ellipse([bx - br - 3, by - br - 3, bx + br + 3, by + br + 3], fill=(20, 26, 16, 255))
    for (bx, by, br) in blobs:
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=jitter(base, rng, 22))
    for _ in range(rng.randint(24, 46)):
        bx = x + rng.randint(-int(r * 0.62), int(r * 0.62))
        by = y + rng.randint(-int(r * 0.66), int(r * 0.42))
        rr = rng.randint(2, max(3, r // 9))
        d.ellipse([bx, by, bx + rr, by + rr], fill=(base[0] + 40, base[1] + 55, base[2] + 18, 210))


def bush(d, x, y, r, rng, palette):
    for _ in range(rng.randint(6, 12)):
        bx = x + rng.randint(-r, r)
        by = y + rng.randint(-r // 2, r // 2)
        br = rng.randint(max(3, r // 3), max(4, r // 2))
        d.ellipse([bx - br, by - br, bx + br, by + br], fill=jitter(rng.choice(palette), rng, 20))


def fern(d, x, y, r, rng):
    for _ in range(rng.randint(5, 9)):
        ang = math.radians(rng.uniform(200, 340))
        ln = rng.randint(r, int(r * 2.2))
        ex, ey = x + math.cos(ang) * ln, y + math.sin(ang) * ln
        d.line([(x, y), (ex, ey)], fill=jitter((48, 92, 42), rng, 18), width=rng.randint(2, 4))
        for t in (0.35, 0.55, 0.75):
            px, py = x + (ex - x) * t, y + (ey - y) * t
            d.line([(px, py), (px + rng.randint(-8, 8), py + rng.randint(-8, 8))], fill=jitter((70, 120, 56), rng, 18), width=2)


def mushroom(d, x, y, r, rng):
    d.ellipse([x - r, y - r * 0.7, x + r, y + r * 0.7], fill=(214, 202, 182, 255))
    d.ellipse([x - r * 2, y - r * 1.4, x + r * 2, y + r * 0.4], fill=(150, 52, 44, 255))
    d.ellipse([x - r * 1.2, y - r * 1.2, x + r * 0.2, y + r * 0.1], fill=(190, 88, 70, 255))


def forest_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (30, 42, 25), (74, 96, 48), 6, 4, 1.1).convert("RGBA")
    d = ImageDraw.Draw(img)
    grass_strokes(d, rng, 26000, [(46, 78, 40), (62, 98, 48), (80, 120, 56)], length=(4, 14))
    pts = []
    x = rng.randint(200, W // 3)
    for i in range(9):
        y = int(H * (i / 8))
        x += rng.randint(-W // 6, W // 6)
        x = max(150, min(W - 150, x))
        pts.append((x, y))
    path_w = rng.randint(110, 150)
    path_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(path_layer)
    for i in range(len(pts) - 1):
        pd.line([pts[i], pts[i + 1]], fill=(72, 58, 40, 235), width=path_w)
    img = Image.alpha_composite(img, path_layer.filter(ImageFilter.GaussianBlur(6)))
    d = ImageDraw.Draw(img)
    for i in range(len(pts) - 1):
        d.line([pts[i], pts[i + 1]], fill=(88, 72, 50, 255), width=path_w - 26)
    for _ in range(260):
        i = rng.randrange(len(pts) - 1)
        t = rng.random()
        px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t
        py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
        px += rng.randint(-path_w // 2 + 12, path_w // 2 - 12)
        py += rng.randint(-path_w // 2 + 12, path_w // 2 - 12)
        r = rng.randint(3, 9)
        d.ellipse([px - r, py - r, px + r, py + r], fill=jitter((120, 106, 82), rng, 18))
    for _ in range(34 if variant == 1 else 42):
        x = rng.randint(80, W - 80)
        y = rng.randint(60, H - 60)
        if any(abs(x - px) < path_w * 0.75 for px, py in pts if abs(y - py) < 260):
            continue
        tree(img, x, y, rng.randint(110, 230), rng, [(44, 84, 40), (52, 96, 44), (38, 72, 34), (60, 104, 46)])
    for _ in range(55):
        bush(d, rng.randint(60, W - 60), rng.randint(60, H - 60), rng.randint(18, 40), rng, [(42, 78, 36), (56, 92, 40)])
    for _ in range(45):
        fern(d, rng.randint(60, W - 60), rng.randint(60, H - 60), rng.randint(18, 34), rng)
    for _ in range(40):
        mushroom(d, rng.randint(60, W - 60), rng.randint(60, H - 60), rng.randint(4, 9), rng)
    stones(d, rng, 180, (0, W), (0, H), [(92, 88, 78), (112, 104, 88)], 4, 14)
    lx, ly = rng.randint(300, W - 500), rng.randint(300, H - 400)
    d.rounded_rectangle([lx, ly, lx + 260, ly + 54], radius=26, fill=(70, 50, 32, 255))
    d.rounded_rectangle([lx, ly, lx + 260, ly + 20], radius=10, fill=(88, 64, 40, 255))
    d.ellipse([lx + 236, ly + 4, lx + 286, ly + 50], fill=(104, 82, 54, 255))
    img = radial_light(img, W * rng.uniform(0.35, 0.65), H * rng.uniform(0.2, 0.45), int(W * 0.45), (255, 226, 150), 0.30)
    return grain(vignette(img.convert("RGB"), 0.62))


def field_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (96, 108, 58), (146, 152, 82), 6, 5, 1.15).convert("RGBA")
    d = ImageDraw.Draw(img)
    grass_strokes(d, rng, 34000, [(104, 124, 60), (128, 142, 70), (86, 108, 52), (150, 156, 88)], length=(5, 18))
    for _ in range(18):
        x, y = rng.randint(0, W), rng.randint(0, H)
        rw, rh = rng.randint(100, 380), rng.randint(60, 220)
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse([x - rw, y - rh, x + rw, y + rh], fill=(118, 102, 66, 180))
        img = blur_composite(img, layer, 30)
        d = ImageDraw.Draw(img)
    pts = [(rng.randint(0, 300), H), (W // 2 + rng.randint(-200, 200), H // 2), (W - rng.randint(0, 300), 0)]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    for i in range(len(pts) - 1):
        ld.line([pts[i], pts[i + 1]], fill=(126, 108, 74, 235), width=170)
    img = blur_composite(img, layer, 10)
    d = ImageDraw.Draw(img)
    for i in range(len(pts) - 1):
        d.line([pts[i], pts[i + 1]], fill=(148, 128, 88, 255), width=120)
        d.line([pts[i], pts[i + 1]], fill=(132, 114, 78, 255), width=8)
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = max(1, math.hypot(dx, dy))
        nx, ny = -dy / ln, dx / ln
        for off in (-40, 40):
            d.line([(a[0] + nx * off, a[1] + ny * off), (b[0] + nx * off, b[1] + ny * off)],
                   fill=(114, 96, 64, 200), width=9)
    flower_cols = [(214, 190, 96), (206, 160, 178), (222, 220, 202), (180, 140, 200)]
    for _ in range(420 if variant == 1 else 180):
        x, y = rng.randint(0, W), rng.randint(0, H)
        c = rng.choice(flower_cols)
        for k in range(4):
            ang = math.radians(90 * k + rng.randint(-15, 15))
            d.ellipse([x + math.cos(ang) * 5 - 3, y + math.sin(ang) * 5 - 3,
                       x + math.cos(ang) * 5 + 3, y + math.sin(ang) * 5 + 3], fill=c + (230,))
        d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(210, 180, 80, 255))
    for _ in range(10 if variant == 2 else 4):
        side = rng.choice(["l", "r", "t", "b"])
        if side == "l":
            x, y = rng.randint(0, W // 6), rng.randint(0, H)
        elif side == "r":
            x, y = rng.randint(W * 5 // 6, W), rng.randint(0, H)
        elif side == "t":
            x, y = rng.randint(0, W), rng.randint(0, H // 8)
        else:
            x, y = rng.randint(0, W), rng.randint(H * 7 // 8, H)
        tree(img, x, y, rng.randint(120, 200), rng, [(50, 88, 42), (60, 100, 48)])
    if variant == 2:
        fy = rng.randint(H // 3, H * 2 // 3)
        for fx in range(rng.randint(100, 500), min(W - 100, rng.randint(W // 2, W)), 70):
            d.rectangle([fx, fy, fx + 10, fy + 60], fill=(96, 74, 46, 255))
            d.rectangle([fx - 4, fy - 10, fx + 14, fy + 4], fill=(84, 64, 40, 255))
        for fx in range(rng.randint(100, 500), min(W - 100, rng.randint(W // 2, W)), 70):
            d.line([(fx + 5, fy + 18), (fx + 75, fy + 18)], fill=(82, 62, 38, 255), width=5)
    stones(d, rng, 120, (0, W), (0, H), [(122, 116, 98), (146, 138, 116)], 4, 12)
    img = radial_light(img, W * rng.uniform(0.3, 0.7), H * rng.uniform(0.1, 0.4), int(W * 0.5), (255, 244, 190), 0.26)
    return grain(vignette(img.convert("RGB"), 0.55))


def stone_floor(img, rng, tile=150, base_col=(96, 92, 84), moss=True):
    d = ImageDraw.Draw(img)
    for gy in range(0, H + tile, tile):
        for gx in range(0, W + tile, tile):
            off = tile // 2 if (gy // tile) % 2 else 0
            x = gx + off + rng.randint(-8, 8)
            y = gy + rng.randint(-8, 8)
            w = tile - rng.randint(10, 22)
            h = tile - rng.randint(10, 22)
            c = jitter(base_col, rng, 22)
            d.rounded_rectangle([x, y, x + w, y + h], radius=10, fill=c)
            d.rounded_rectangle([x, y, x + w, y + h], radius=10, outline=(46, 44, 40, 255), width=5)
            d.line([(x + 8, y + 4), (x + w - 8, y + 4)], fill=rgba("#d6cebc", 70), width=3)
            d.line([(x + 8, y + h - 3), (x + w - 8, y + h - 3)], fill=(30, 28, 24, 120), width=4)
            if rng.random() < 0.35:
                cx, cy = x + rng.randint(15, w - 15), y + rng.randint(15, h - 15)
                for _ in range(rng.randint(2, 5)):
                    nx, ny = cx + rng.randint(-40, 40), cy + rng.randint(-40, 40)
                    d.line([(cx, cy), (nx, ny)], fill=(52, 50, 46, 220), width=rng.randint(2, 4))
                    cx, cy = nx, ny
            if moss and rng.random() < 0.22:
                mx, my = x + rng.randint(0, w), y + rng.randint(0, h)
                for _ in range(rng.randint(4, 10)):
                    rr = rng.randint(4, 14)
                    cx0 = mx + rng.randint(-20, 20)
                    cy0 = my + rng.randint(-14, 14)
                    d.ellipse([cx0 - rr, cy0 - rr, cx0 + rr, cy0 + rr], fill=(68, 92, 54, 170))
    return img


def wall_ring(img, rng, thickness, col=(74, 70, 62)):
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, thickness], fill=col)
    d.rectangle([0, H - thickness, W, H], fill=col)
    d.rectangle([0, 0, thickness, H], fill=col)
    d.rectangle([W - thickness, 0, W, H], fill=col)
    bw, bh = 190, 90
    for y in list(range(0, thickness, bh)) + list(range(H - thickness, H, bh)):
        for x in range(0, W, bw):
            off = (x // bw) % 2 * bw // 2
            d.rounded_rectangle([x + off + 4, y + 4, x + off + bw - 8, y + bh - 8], radius=8,
                                fill=jitter(col, rng, 16), outline=(40, 38, 34, 255), width=3)
    for x in list(range(0, thickness, bh)) + list(range(W - thickness, W, bh)):
        for y in range(0, H, bw):
            off = (y // bw) % 2 * bw // 2
            d.rounded_rectangle([x + 4, y + off + 4, x + bh - 8, y + off + bw - 8], radius=8,
                                fill=jitter(col, rng, 16), outline=(40, 38, 34, 255), width=3)
    return img


def dungeon_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (52, 50, 48), (74, 71, 66), 5, 4, 0.9).convert("RGBA")
    img = stone_floor(img, rng, 260, (98, 94, 88) if variant == 1 else (90, 86, 80))
    wall_ring(img, rng, 200, (64, 61, 56))
    d = ImageDraw.Draw(img)
    # тень от стены внутрь помещения
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rectangle([0, 0, W, 200], fill=(0, 0, 0, 90))
    sd.rectangle([0, H - 200, W, H], fill=(0, 0, 0, 90))
    sd.rectangle([0, 0, 200, H], fill=(0, 0, 0, 90))
    sd.rectangle([W - 200, 0, W, H], fill=(0, 0, 0, 90))
    img = blur_composite(img, shadow, 40)
    d = ImageDraw.Draw(img)
    # колонны
    cols = [(W * 0.27, H * 0.3), (W * 0.73, H * 0.3), (W * 0.27, H * 0.7), (W * 0.73, H * 0.7)]
    if variant == 2:
        cols = [(W * 0.5, H * 0.26), (W * 0.5, H * 0.74)]
    for (cx, cy) in cols:
        r = 84
        sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(sh).ellipse([cx - r - 10, cy - r // 2 + 24, cx + r + 10, cy + r // 2 + 46], fill=(0, 0, 0, 130))
        img = blur_composite(img, sh, 22)
        d = ImageDraw.Draw(img)
        d.ellipse([cx - r, cy - r // 2, cx + r, cy + r // 2], fill=(88, 83, 74, 255))
        d.ellipse([cx - r + 14, cy - r // 2 + 10, cx + r - 14, cy + r // 2 - 10], fill=(106, 99, 88, 255))
        d.ellipse([cx - r + 28, cy - r // 2 + 22, cx + r - 28, cy + r // 2 - 22], fill=(120, 112, 100, 255))
        for k in range(8):
            ang = math.tau * k / 8
            px = cx + math.cos(ang) * (r - 22); py = cy + math.sin(ang) * (r // 2 - 14)
            d.line([(cx + math.cos(ang) * 18, cy + math.sin(ang) * 10), (px, py)], fill=(92, 86, 76, 160), width=2)
    # лужи
    for _ in range(3 if variant == 1 else 4):
        px, py = rng.randint(W // 4, W * 3 // 4), rng.randint(H // 4, H * 3 // 4)
        rw, rh = rng.randint(60, 150), rng.randint(28, 64)
        d.ellipse([px - rw, py - rh, px + rw, py + rh], fill=(38, 48, 54, 210))
        d.ellipse([px - rw + 12, py - rh + 10, px + rw - 12, py + rh - 10], fill=(54, 68, 78, 170))
        d.arc([px - rw, py - rh, px + rw, py + rh], 190, 280, fill=(120, 150, 160, 90), width=3)
    # обломки у стен
    for _ in range(90):
        x = rng.randint(220, W - 220); y = rng.randint(220, H - 220)
        if min(x, y, W - x, H - y) > 520:
            continue
        rr = rng.randint(4, 18)
        d.ellipse([x - rr, y - rr // 2, x + rr, y + rr // 2], fill=jitter((72, 68, 60), rng, 14))
    for _ in range(50):
        x = rng.randint(230, W - 230); y = rng.randint(230, H - 230)
        if min(x, y, W - x, H - y) > 420:
            continue
        rr = rng.randint(6, 24)
        d.ellipse([x - rr, y - rr // 2, x + rr, y + rr // 2], fill=(64, 88, 52, 190))
    for _ in range(14):
        x = rng.randint(260, W - 260); y = rng.randint(260, H - 260)
        d.line([(x, y), (x + rng.randint(20, 46), y + rng.randint(-12, 12))], fill=(198, 190, 172, 235), width=6)
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(198, 190, 172, 235))
    # факелы на стенах
    torches = [(W * 0.5, 205), (205, H * 0.5), (W - 205, H * 0.5)] if variant == 1 else [(W * 0.3, 205), (W * 0.7, H - 205)]
    for (tx, ty) in torches:
        d.rectangle([tx - 12, ty - 30, tx + 12, ty + 26], fill=(48, 38, 26, 255))
        d.ellipse([tx - 18, ty - 46, tx + 18, ty + 8], fill=(255, 186, 88, 255))
        d.ellipse([tx - 10, ty - 38, tx + 10, ty - 2], fill=(255, 232, 150, 255))
        img = radial_light(img, tx, ty, 380, (255, 176, 84), 0.30)
    return grain(vignette(img.convert("RGB"), 0.66))

def floor_planks(img, rng, plank=110, cols=((118, 84, 52), (132, 96, 60), (104, 74, 46))):
    d = ImageDraw.Draw(img)
    for y in range(0, H, plank):
        c = jitter(rng.choice(cols), rng, 14)
        d.rectangle([0, y, W, y + plank - 4], fill=c)
        d.line([(0, y + plank - 4), (W, y + plank - 4)], fill=(58, 40, 26, 255), width=5)
        for _ in range(6):
            gy = y + rng.randint(8, plank - 12)
            d.line([(0, gy), (W, gy + rng.randint(-4, 4))], fill=(58, 40, 26, 70), width=rng.randint(1, 3))
        for _ in range(2):
            sx = rng.randint(0, W)
            d.line([(sx, y), (sx, y + plank - 4)], fill=(58, 40, 26, 220), width=4)
            d.ellipse([sx - 4, y + 10, sx + 4, y + 18], fill=(48, 36, 24, 255))
    return img


def house_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (92, 68, 48), (116, 88, 60), 5, 4, 0.8).convert("RGBA")
    img = floor_planks(img, rng, 150)
    d = ImageDraw.Draw(img)
    # стены с плинтусом
    wall = (78, 58, 40)
    d.rectangle([0, 0, W, 130], fill=wall)
    d.rectangle([0, H - 130, W, H], fill=wall)
    d.rectangle([0, 0, 130, H], fill=wall)
    d.rectangle([W - 130, 0, W, H], fill=wall)
    for x in range(0, W, 360):
        d.rectangle([x + 20, 0, x + 50, 130], fill=(62, 44, 30, 255))
        d.rectangle([x + 20, H - 130, x + 50, H], fill=(62, 44, 30, 255))
    for y in range(130, H - 130, 340):
        d.rectangle([0, y, 130, y + 30], fill=(62, 44, 30, 255))
        d.rectangle([W - 130, y, W, y + 30], fill=(62, 44, 30, 255))
    # плинтус
    d.rectangle([0, 130, W, 148], fill=(106, 78, 52, 255))
    d.rectangle([0, H - 148, W, H - 130], fill=(106, 78, 52, 255))
    d.rectangle([130, 0, 148, H], fill=(106, 78, 52, 255))
    d.rectangle([W - 148, 0, W - 130, H], fill=(106, 78, 52, 255))
    # тень от стен
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    for rect in ([0, 130, W, 200], [0, H - 200, W, H - 130], [130, 0, 210, H], [W - 210, 0, W - 130, H]):
        sd.rectangle(rect, fill=(0, 0, 0, 80))
    img = blur_composite(img, sh, 30)
    d = ImageDraw.Draw(img)
    # ковёр в центре
    cx, cy = W // 2, H // 2
    rw, rh = rng.randint(520, 620), rng.randint(400, 470)
    d.rounded_rectangle([cx - rw, cy - rh, cx + rw, cy + rh], radius=26, fill=(104, 48, 42, 255))
    d.rounded_rectangle([cx - rw + 26, cy - rh + 26, cx + rw - 26, cy + rh - 26], radius=18, outline=(166, 116, 62, 255), width=9)
    for k in range(4):
        off = 76 + k * 54
        d.rounded_rectangle([cx - rw + off, cy - rh + off, cx + rw - off, cy + rh - off], radius=10, outline=(138, 90, 54, 170), width=4)
    for _ in range(18):
        px = rng.randint(cx - rw + 110, cx + rw - 110); py = rng.randint(cy - rh + 110, cy + rh - 110)
        d.polygon([(px, py - 20), (px + 18, py), (px, py + 20), (px - 18, py)], fill=(156, 114, 64, 200))

    def shadow_rect(x, y, w, h, r=18):
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(layer).rounded_rectangle([x + 18, y + 24, x + w + 22, y + h + 28], radius=r, fill=(0, 0, 0, 110))
        return layer

    # стол со стульями
    tx, ty = cx - 240, cy - 130
    img = blur_composite(img, shadow_rect(tx, ty, 480, 260), 20)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([tx, ty, tx + 480, ty + 260], radius=14, fill=(122, 86, 50, 255), outline=(66, 46, 28, 255), width=6)
    d.rounded_rectangle([tx + 22, ty + 22, tx + 458, ty + 238], radius=10, fill=(140, 100, 58, 255))
    for i in range(3):
        for yy in (ty - 92, ty + 288):
            sx = tx + 60 + i * 150
            d.rounded_rectangle([sx, yy, sx + 104, yy + 80], radius=10, fill=(94, 64, 38, 255), outline=(58, 40, 24, 255), width=5)
            d.rounded_rectangle([sx + 8, yy + 8, sx + 96, yy + 72], radius=8, fill=(110, 78, 46, 255))
    # кровать
    bx, by = 210, 210
    img = blur_composite(img, shadow_rect(bx, by, 330, 240), 18)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([bx, by, bx + 330, by + 240], radius=12, fill=(92, 62, 40, 255), outline=(56, 38, 24, 255), width=6)
    d.rounded_rectangle([bx + 16, by + 16, bx + 314, by + 224], radius=10, fill=(150, 120, 100, 255))
    d.rounded_rectangle([bx + 34, by + 34, bx + 168, by + 96], radius=12, fill=(198, 188, 170, 255))
    d.rounded_rectangle([bx + 16, by + 16, bx + 314, by + 60], radius=8, fill=(120, 84, 58, 255))
    # шкаф
    sx, sy = W - 470, 220
    img = blur_composite(img, shadow_rect(sx, sy, 290, 210), 18)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([sx, sy, sx + 290, sy + 210], radius=10, fill=(84, 56, 34, 255), outline=(50, 34, 22, 255), width=6)
    d.line([(sx + 145, sy + 12), (sx + 145, sy + 198)], fill=(50, 34, 22, 255), width=6)
    for dx in (110, 158):
        d.ellipse([sx + dx, sy + 94, sx + dx + 16, sy + 112], fill=(196, 162, 92, 255))
    # стеллаж с книгами у нижней стены
    lx, ly = 260, H - 340
    d.rounded_rectangle([lx, ly, lx + 300, ly + 170], radius=8, fill=(80, 54, 34, 255), outline=(50, 34, 22, 255), width=5)
    for row in range(2):
        for k in range(9):
            bw = rng.randint(10, 22); bh = rng.randint(40, 62)
            x = lx + 16 + k * 31
            y = ly + 16 + row * 78 + (62 - bh)
            d.rectangle([x, y, x + bw, y + bh], fill=jitter(rng.choice([(120, 60, 50), (70, 90, 60), (90, 70, 110), (140, 120, 60)]), rng, 16))
    # бочки и сундук
    for _ in range(2):
        px = W - 340 + rng.randint(-30, 30); py = H - 300 + rng.randint(-20, 40)
        d.ellipse([px - 52, py - 52, px + 52, py + 52], fill=(94, 66, 42, 255), outline=(56, 38, 24, 255), width=6)
        d.ellipse([px - 52, py - 28, px + 52, py + 28], outline=(120, 90, 56, 255), width=5)
    d.rounded_rectangle([W - 620, H - 300, W - 420, H - 220], radius=8, fill=(88, 58, 32, 255), outline=(48, 32, 20, 255), width=5)
    d.line([(W - 620, H - 260), (W - 420, H - 260)], fill=(48, 32, 20, 255), width=5)
    # очаг
    fx, fy = W - 320, 150
    d.rounded_rectangle([fx - 160, fy, fx + 160, fy + 76], radius=10, fill=(60, 58, 56, 255))
    d.ellipse([fx - 96, fy + 8, fx + 96, fy + 126], fill=(32, 28, 26, 255))
    d.ellipse([fx - 56, fy + 32, fx + 56, fy + 104], fill=(255, 148, 44, 255))
    d.ellipse([fx - 34, fy + 46, fx + 34, fy + 96], fill=(255, 210, 110, 255))
    img = radial_light(img, fx, fy + 64, 460, (255, 150, 56), 0.30)
    # окна
    for (wx, wy) in [(W // 2 + 40, 130), (130, H // 2)]:
        img = radial_light(img, wx, wy, 360, (226, 214, 170), 0.18)
    return grain(vignette(img.convert("RGB"), 0.58))

def basement_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (58, 48, 40), (96, 82, 66), 5, 4, 1.0).convert("RGBA")
    img = stone_floor(img, rng, 140, (96, 86, 72), moss=False)
    wall_ring(img, rng, 130, (76, 62, 50))
    d = ImageDraw.Draw(img)
    for _ in range(5):
        px, py = rng.randint(200, W - 200), rng.randint(200, H - 200)
        rw, rh = rng.randint(70, 160), rng.randint(30, 70)
        d.ellipse([px - rw, py - rh, px + rw, py + rh], fill=(50, 44, 38, 220))
        d.ellipse([px - rw + 12, py - rh + 10, px + rw - 12, py + rh - 10], fill=(66, 58, 48, 190))
    for _ in range(8):
        px, py = rng.randint(220, W - 220), rng.randint(220, H - 220)
        kind = rng.choice(["barrel", "crate", "sack"])
        if kind == "barrel":
            d.ellipse([px - 60, py - 60, px + 60, py + 60], fill=(104, 74, 46, 255), outline=(56, 38, 22, 255), width=6)
            d.ellipse([px - 60, py - 34, px + 60, py + 34], outline=(130, 96, 58, 255), width=6)
            d.ellipse([px - 22, py - 22, px + 22, py + 22], fill=(84, 58, 36, 255))
        elif kind == "crate":
            w, h = rng.randint(90, 150), rng.randint(90, 150)
            d.rectangle([px - w // 2, py - h // 2, px + w // 2, py + h // 2], fill=(112, 84, 52, 255), outline=(56, 40, 24, 255), width=6)
            d.line([(px - w // 2, py - h // 2), (px + w // 2, py + h // 2)], fill=(56, 40, 24, 255), width=5)
            d.line([(px - w // 2, py + h // 2), (px + w // 2, py - h // 2)], fill=(56, 40, 24, 255), width=5)
        else:
            d.ellipse([px - 50, py - 44, px + 50, py + 44], fill=(138, 118, 88, 255), outline=(88, 70, 48, 255), width=5)
            d.ellipse([px - 20, py - 40, px + 20, py - 6], fill=(156, 134, 100, 255))
    for (cx, cy, dx, dy) in [(140, 140, 1, 1), (W - 140, 140, -1, 1), (140, H - 140, 1, -1), (W - 140, H - 140, -1, -1)]:
        for k in range(4):
            d.line([(cx, cy), (cx + dx * (90 + k * 55), cy + dy * (90 + k * 55))], fill=(210, 204, 190, 80), width=2)
        for k in range(3):
            rr = 100 + k * 70
            d.arc([cx - rr, cy - rr, cx + rr, cy + rr], 0 if dx > 0 else 90, 90 if dy > 0 else 180, fill=(210, 204, 190, 80), width=2)
    for _ in range(14):
        mushroom(d, rng.randint(180, W - 180), rng.randint(180, H - 180), rng.randint(4, 10), rng)
    for _ in range(16):
        x, y = rng.randint(200, W - 200), rng.randint(200, H - 200)
        d.line([(x, y), (x + rng.randint(18, 44), y + rng.randint(-10, 10))], fill=(204, 196, 178, 255), width=6)
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(204, 196, 178, 255))
    stones(d, rng, 200, (160, W - 160), (160, H - 160), [(70, 60, 48), (88, 76, 60)], 4, 14)
    lx, ly = 170, H - 520
    d.rectangle([lx, ly, lx + 190, ly + 420], fill=(56, 48, 38, 255))
    for k in range(9):
        d.rectangle([lx + 10, ly + 10 + k * 44, lx + 180, ly + 40 + k * 44], fill=(108, 90, 66, 255), outline=(58, 46, 32, 255), width=3)
    fx, fy = W - 320, H // 2
    d.rectangle([fx - 10, fy - 30, fx + 10, fy + 30], fill=(48, 38, 26, 255))
    d.ellipse([fx - 26, fy - 46, fx + 26, fy + 10], fill=(255, 190, 96, 255))
    img = radial_light(img, fx, fy, 460, (255, 168, 80), 0.45)
    return grain(vignette(img.convert("RGB"), 0.72))


def cave_map(seed, variant):
    rng = random.Random(seed)
    img = gradient_noise(seed, (44, 46, 50), (82, 84, 86), 6, 4, 1.25).convert("RGBA")
    d = ImageDraw.Draw(img)
    for _ in range(600):
        x, y = rng.randint(0, W), rng.randint(0, H)
        ln = rng.randint(30, 140)
        ang = rng.uniform(0, math.tau)
        d.line([(x, y), (x + math.cos(ang) * ln, y + math.sin(ang) * ln)],
               fill=(30, 30, 32, rng.randint(80, 160)), width=rng.randint(2, 5))
    for _ in range(220):
        side = rng.choice(["l", "r", "t", "b"])
        if side == "l":
            x, y = rng.randint(-40, W // 7), rng.randint(0, H)
        elif side == "r":
            x, y = rng.randint(W - W // 7, W + 40), rng.randint(0, H)
        elif side == "t":
            x, y = rng.randint(0, W), rng.randint(-40, H // 7)
        else:
            x, y = rng.randint(0, W), rng.randint(H - H // 7, H + 40)
        r = rng.randint(40, 130)
        d.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=jitter((56, 58, 62), rng, 16))
    for _ in range(26):
        x = rng.randint(140, W - 140)
        y = rng.randint(160, H - 140)
        h_ = rng.randint(60, 170)
        rw = rng.randint(24, 60)
        d.polygon([(x - rw, y), (x + rw, y), (x + rw // 3, y - h_), (x - rw // 3, y - h_)], fill=(70, 72, 76, 255))
        d.polygon([(x - rw, y), (x, y), (x, y - h_)], fill=(92, 94, 98, 255))
        d.line([(x - rw // 3, y - h_ // 2), (x + rw // 3, y - h_ // 2)], fill=(50, 50, 54, 200), width=3)
    for _ in range(2 if variant == 1 else 3):
        px, py = rng.randint(W // 4, W * 3 // 4), rng.randint(H // 4, H * 3 // 4)
        rw, rh = rng.randint(120, 260), rng.randint(60, 130)
        d.ellipse([px - rw, py - rh, px + rw, py + rh], fill=(34, 54, 66, 230))
        d.ellipse([px - rw + 18, py - rh + 14, px + rw - 18, py + rh - 14], fill=(44, 70, 86, 200))
        for _ in range(10):
            rx = rng.randint(px - rw + 30, px + rw - 30)
            ry = rng.randint(py - rh + 20, py + rh - 20)
            d.line([(rx, ry), (rx + rng.randint(20, 60), ry)], fill=(120, 170, 190, 90), width=3)
        d.arc([px - rw, py - rh, px + rw, py + rh], 180, 300, fill=(60, 80, 92, 255), width=8)
    for _ in range(6):
        x = rng.randint(220, W - 220)
        y = rng.randint(220, H - 220)
        for k in range(rng.randint(2, 4)):
            h_ = rng.randint(40, 100)
            w_ = rng.randint(12, 26)
            d.polygon([(x, y), (x + w_, y), (x + w_ // 2, y - h_)], fill=(72, 120, 140, 255))
            d.polygon([(x, y), (x + w_ // 2, y), (x + w_ // 2, y - h_)], fill=(120, 190, 210, 255))
        img = radial_light(img, x, y, 220, (110, 200, 220), 0.22)
    stones(d, rng, 260, (0, W), (0, H), [(58, 58, 60), (76, 76, 78), (44, 44, 46)], 4, 18)
    d = ImageDraw.Draw(img)
    for _ in range(40):
        x, y = rng.randint(0, W), rng.randint(0, H)
        d.ellipse([x, y, x + rng.randint(2, 6), y + rng.randint(2, 6)], fill=(150, 190, 200, 70))
    return grain(vignette(img.convert("RGB"), 0.75))


MAKERS = {
    "forest": forest_map,
    "field": field_map,
    "dungeon": dungeon_map,
    "house": house_map,
    "basement": basement_map,
    "cave": cave_map,
}

if __name__ == "__main__":
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 2
    only = sys.argv[2] if len(sys.argv) > 2 else None
    for name, fn in MAKERS.items():
        if only and only != name:
            continue
        for v in range(1, count + 1):
            seed = 7000 + v * 131 + sum(ord(c) for c in name) * 7
            img = fn(seed, v).resize((TW, TH), Image.LANCZOS)
            path = os.path.join(OUT, f"{name}-{v}.jpg")
            img.save(path, quality=88, optimize=True, progressive=True)
            print(name, v, f"{os.path.getsize(path) / 1024:.0f} КБ")

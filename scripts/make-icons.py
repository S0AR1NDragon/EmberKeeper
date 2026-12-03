#!/usr/bin/env python3
"""Генерация PNG-иконок EmberKeeper без внешних зависимостей.

Рисует ту же эмблему, что assets/img/logo.svg: тёмный щит-наковальня,
золотое кольцо, пламя. Растеризация идёт через знаковые поля расстояния
с 3x3 суперсэмплингом, PNG кодируется zlib.

    python3 scripts/make-icons.py
"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets", "img")
SS = 3  # суперсэмплинг

# цвета
BG = (0x0b, 0x08, 0x06)
SHIELD_TOP = (0x2a, 0x20, 0x18)
SHIELD_BOT = (0x14, 0x0f, 0x0b)
GOLD = (0xc8, 0x91, 0x3f)
GOLD_LIGHT = (0xf6, 0xd7, 0x9c)
FLAME_OUT = (0xb8, 0x43, 0x1f)
FLAME_MID = (0xf0, 0xa0, 0x4b)
FLAME_IN = (0xff, 0xe6, 0xb0)
COOL = (0x8a, 0x5a, 0x26)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def _bez(p0, p1, p2, n):
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        out.append((u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
                    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]))
    return out


def _build_shield():
    pts = [(-0.80, -0.58)]
    # скругление верхнего левого угла
    for i in range(1, 7):
        a = math.pi + (math.pi / 2) * (i / 6)
        pts.append((-0.80 + 0.18 + 0.18 * math.cos(a), -0.80 + 0.18 + 0.18 * math.sin(a)))
    pts.append((0.80 - 0.18, -0.80))
    for i in range(1, 7):
        a = -math.pi / 2 + (math.pi / 2) * (i / 6)
        pts.append((0.80 - 0.18 + 0.18 * math.cos(a), -0.80 + 0.18 + 0.18 * math.sin(a)))
    pts.append((0.80, 0.02))
    pts += _bez((0.80, 0.02), (0.68, 0.66), (0.0, 1.00), 14)[1:]
    pts += _bez((0.0, 1.00), (-0.68, 0.66), (-0.80, 0.02), 14)[1:-1]
    return pts


def _build_flame():
    # язык пламени: широкое основание, остриё с наклоном, два боковых языка
    return [
        (-0.02, 0.50), (-0.24, 0.44), (-0.33, 0.28), (-0.34, 0.10),
        (-0.26, 0.02), (-0.30, -0.12), (-0.18, -0.06), (-0.10, -0.20),
        (-0.02, -0.10), (0.06, -0.38), (0.10, -0.16), (0.22, -0.24),
        (0.20, -0.04), (0.30, 0.04), (0.34, 0.20), (0.30, 0.38),
        (0.16, 0.48), (0.06, 0.50),
    ]


def _build_core():
    return [
        (-0.01, 0.36), (-0.14, 0.30), (-0.17, 0.16), (-0.10, 0.06),
        (-0.03, -0.06), (0.04, 0.04), (0.12, 0.10), (0.15, 0.24),
        (0.09, 0.34),
    ]


SHIELD = _build_shield()
FLAME = _build_flame()
CORE = _build_core()


def _inside(x, y, pts):
    ins = False
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xi = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xi:
                ins = not ins
    return ins


def _edge_dist(x, y, pts):
    best = 1e9
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        L = dx * dx + dy * dy
        t = 0.0 if L == 0 else max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / L))
        d = math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))
        if d < best:
            best = d
    return best


def _sd(x, y, pts):
    d = _edge_dist(x, y, pts)
    return -d if _inside(x, y, pts) else d


def sample(x, y):
    """x,y в диапазоне [-1,1], возвращает RGB."""
    col = BG
    d = _sd(x, y, SHIELD)
    if d < 0:
        g = (y + 1.0) / 2.0
        col = mix(SHIELD_TOP, SHIELD_BOT, g)
        glow = math.exp(-((math.hypot(x, y - 0.02) - 0.22) ** 2) / 0.06)
        col = mix(col, (0x6a, 0x30, 0x16), glow * 0.55)
        # контур
        if d > -0.045:
            col = mix(col, GOLD, smoothstep(0.0, 0.045, -d) * 0.95)
        # внутренняя тонкая линия
        if abs(d + 0.085) < 0.012:
            col = mix(col, COOL, 0.75)

    f = _sd(x, y, FLAME)
    if f < 0:
        t = max(0.0, min(1.0, (y + 0.40) / 0.90))
        col = mix(FLAME_MID, FLAME_OUT, t ** 0.85)
        col = mix(col, FLAME_IN, max(0.0, 1.0 + f / 0.26) * 0.55)
        if f > -0.018:
            col = mix(col, GOLD_LIGHT, 0.45)
    c = _sd(x, y, CORE)
    if c < 0:
        col = mix(FLAME_IN, (255, 252, 240), 0.55 + 0.35 * smoothstep(-0.10, 0.0, c))

    for sx, sy, sr in ((0.42, -0.30, 0.024), (-0.36, -0.42, 0.018), (0.48, 0.00, 0.014)):
        if math.hypot(x - sx, y - sy) < sr:
            col = mix(col, GOLD_LIGHT, 0.8)
    return col


def render(size):
    px = bytearray()
    cx = cy = size / 2.0
    scale = 1.0 / (size / 2.0)
    for j in range(size):
        px.append(0)  # фильтр 0
        for i in range(size):
            acc = [0, 0, 0]
            for sj in range(SS):
                for si in range(SS):
                    x = (i + (si + 0.5) / SS - cx) * scale
                    y = (j + (sj + 0.5) / SS - cy) * scale
                    # круглая подложка (для maskable)
                    if math.hypot(x, y) > 0.995:
                        c = (7, 5, 4)
                    else:
                        c = sample(x, y)
                    acc[0] += c[0]
                    acc[1] += c[1]
                    acc[2] += c[2]
            n = SS * SS
            px.extend((acc[0] // n, acc[1] // n, acc[2] // n, 255))
    return bytes(px)


def write_png(path, size, raw):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", ihdr)
           + chunk(b"IDAT", zlib.compress(raw, 9))
           + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)
    return len(png)


def main():
    os.makedirs(OUT, exist_ok=True)
    for size in (180, 192, 512):
        raw = render(size)
        path = os.path.join(OUT, f"logo-{size}.png")
        n = write_png(path, size, raw)
        print(f"{path}  {size}x{size}  {n // 1024} КБ")


if __name__ == "__main__":
    main()

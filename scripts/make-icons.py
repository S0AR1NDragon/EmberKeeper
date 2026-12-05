#!/usr/bin/env python3
"""Create PNG and Windows icons from assets/img/logo-master.png using the stdlib.

The master is a 1024px raster of logo.svg. When editing the SVG, regenerate the
master with an SVG renderer first, then run `npm run icons`.
"""
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'img')


def read_rgba(path):
    data = open(path, 'rb').read()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Expected PNG master')
    pos, packed = 8, bytearray()
    while pos < len(data):
        length = struct.unpack('>I', data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + length]
        pos += length + 12
        if kind == b'IHDR':
            width, height, depth, color, _, _, interlace = struct.unpack('>IIBBBBB', chunk)
            if (depth, color, interlace) != (8, 6, 0):
                raise ValueError('Master must be a non-interlaced 8-bit RGBA PNG')
        elif kind == b'IDAT':
            packed.extend(chunk)
        elif kind == b'IEND':
            break
    raw = zlib.decompress(packed)
    stride = width * 4
    rows = []
    previous = bytearray(stride)
    for y in range(height):
        i = y * (stride + 1)
        method = raw[i]
        row = bytearray(raw[i + 1:i + 1 + stride])
        for x in range(stride):
            a = row[x - 4] if x >= 4 else 0
            b = previous[x]
            c = previous[x - 4] if x >= 4 else 0
            if method == 1: predictor = a
            elif method == 2: predictor = b
            elif method == 3: predictor = (a + b) // 2
            elif method == 4:
                p = a + b - c
                predictor = min((a, b, c), key=lambda v: abs(p - v))
            elif method == 0: predictor = 0
            else: raise ValueError('Unsupported PNG filter')
            row[x] = (row[x] + predictor) & 255
        rows.append(row)
        previous = row
    return width, height, rows


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)


def make_png(size, master, maskable=False):
    width, height, rows = master
    content = int(size * .78) if maskable else size
    offset = (size - content) // 2
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            if not (offset <= x < offset + content and offset <= y < offset + content):
                raw.extend((14, 11, 9, 255) if maskable else (0, 0, 0, 0))
                continue
            # 3×3 samples in premultiplied-alpha space avoid dark fringes.
            totals = [0, 0, 0, 0]
            for sy in range(3):
                yy = min(height - 1, int((y - offset + (sy + .5) / 3) * height / content))
                for sx in range(3):
                    xx = min(width - 1, int((x - offset + (sx + .5) / 3) * width / content)) * 4
                    r, g, b, alpha = rows[yy][xx:xx + 4]
                    totals[0] += r * alpha; totals[1] += g * alpha; totals[2] += b * alpha; totals[3] += alpha
            alpha = totals[3] // 9
            rgb = [int(totals[i] / totals[3]) if totals[3] else 0 for i in range(3)]
            if maskable:
                rgb = [(rgb[i] * alpha + (14, 11, 9)[i] * (255 - alpha)) // 255 for i in range(3)]
                alpha = 255
            raw.extend((*rgb, alpha))
    header = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def main():
    master = read_rgba(os.path.join(OUT, 'logo-master.png'))
    for size in (180, 192, 512):
        with open(os.path.join(OUT, f'logo-{size}.png'), 'wb') as f:
            f.write(make_png(size, master))
    with open(os.path.join(OUT, 'logo-maskable.png'), 'wb') as f:
        f.write(make_png(512, master, maskable=True))
    sizes = (16, 24, 32, 48, 64, 128, 256)
    images = [make_png(size, master) for size in sizes]
    offset = 6 + 16 * len(images)
    entries = []
    for size, image in zip(sizes, images):
        dim = size if size < 256 else 0
        entries.append(struct.pack('<BBBBHHII', dim, dim, 0, 0, 1, 32, len(image), offset))
        offset += len(image)
    with open(os.path.join(OUT, 'logo.ico'), 'wb') as f:
        f.write(struct.pack('<HHH', 0, 1, len(images)) + b''.join(entries) + b''.join(images))
    print('Логотип и иконки созданы')


if __name__ == '__main__':
    main()

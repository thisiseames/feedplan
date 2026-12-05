#!/usr/bin/env python3
"""Generate Feedplan app icons with no external libraries."""
import os
import struct
import zlib

BG = (16, 16, 18, 255)
TILE = (245, 242, 236, 255)
ACCENT = (255, 90, 60, 255)
SS = 3  # supersampling


def rounded_rect(px, w, h, x0, y0, x1, y1, r, color):
    for y in range(max(0, int(y0)), min(h, int(y1) + 1)):
        for x in range(max(0, int(x0)), min(w, int(x1) + 1)):
            # distance to the rounded rectangle
            cx = min(max(x, x0 + r), x1 - r)
            cy = min(max(y, y0 + r), y1 - r)
            if (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5:
                px[y * w + x] = color


def build(size):
    w = h = size * SS
    px = [BG] * (w * h)

    content = w * 0.72
    gap = w * 0.045
    tile = (content - 2 * gap) / 3
    radius = tile * 0.24
    left = (w - content) / 2
    top = (h - content) / 2

    accent_index = 4  # center tile
    for row in range(3):
        for col in range(3):
            i = row * 3 + col
            color = ACCENT if i == accent_index else TILE
            x0 = left + col * (tile + gap)
            y0 = top + row * (tile + gap)
            rounded_rect(px, w, h, x0, y0, x0 + tile, y0 + tile, radius, color)

    # Downsample
    out = bytearray(size * size * 4)
    for y in range(size):
        for x in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    p = px[(y * SS + sy) * w + (x * SS + sx)]
                    r += p[0]
                    g += p[1]
                    b += p[2]
                    a += p[3]
            n = SS * SS
            o = (y * size + x) * 4
            out[o:o + 4] = bytes((r // n, g // n, b // n, a // n))
    return bytes(out)


def chunk(kind, data):
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def write_png(path, size, rgba):
    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(rgba[y * stride:(y + 1) * stride])
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
    os.makedirs(out, exist_ok=True)
    for size in (180, 192, 512, 1024):
        write_png(os.path.join(out, f"icon-{size}.png"), size, build(size))
        print("wrote", size)

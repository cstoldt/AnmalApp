#!/usr/bin/env python3
"""Generate TextWeave app icons (amber highlighter on dark rounded square)."""
import math
import struct
import zlib

BG = (28, 30, 38, 255)
AMBER = (255, 212, 59, 255)
DARK = (24, 24, 30, 255)


def rounded_rect_mask(px, size, radius):
    x, y = px
    r = radius
    if r <= x < size - r and 0 <= y < size:
        return True
    if 0 <= x < size and r <= y < size - r:
        return True
    for cx, cy in ((r, r), (size - r - 1, r), (r, size - r - 1), (size - r - 1, size - r - 1)):
        if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
            return True
    return False


def draw(size):
    rows = []
    pad = size * 0.08
    radius = size * 0.22
    stroke_w = max(2, size * 0.16)
    for y in range(size):
        row = bytearray()
        for x in range(size):
            if not rounded_rect_mask((x, y), size, int(radius)):
                row += bytes((0, 0, 0, 0))
                continue
            # highlighter stroke: diagonal band from bottom-left to top-right
            d = abs((x - pad) - (size - pad - y) * (size - 2 * pad) / (size - 2 * pad))
            in_stroke = pad < x < size - pad and pad < y < size - pad and d < stroke_w / 2
            if in_stroke:
                row += bytes(DARK)
            elif x > size * 0.62 and y < size * 0.38 and d < stroke_w:
                row += bytes(AMBER)  # bright tip of the marker
            else:
                row += bytes(BG)
        rows.append(bytes(row))
    raw = b"".join(b"\x00" + r for r in rows)
    return raw


def write_png(path, size):
    raw = draw(size)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print("wrote", path)


if __name__ == "__main__":
    import os
    here = os.path.dirname(os.path.abspath(__file__))
    write_png(os.path.join(here, "32x32.png"), 32)
    write_png(os.path.join(here, "128x128.png"), 128)
    write_png(os.path.join(here, "128x128@2x.png"), 256)
    write_png(os.path.join(here, "icon.png"), 512)
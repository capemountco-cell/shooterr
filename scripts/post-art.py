#!/usr/bin/env python3
"""Post-process generated art: chroma-key the logo's magenta background to
transparency and shrink the icon. Idempotent: skips files already processed."""
import sys
from pathlib import Path
from PIL import Image

art = Path(sys.argv[1] if len(sys.argv) > 1 else "tv/public/art")


def key_logo(p: Path):
    im = Image.open(p).convert("RGBA")
    if im.getextrema()[3][0] < 255:
        return  # already has transparency
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            # distance from pure magenta, measured on the green channel and r/b balance
            mag = min(r, b) - g
            if mag > 90:
                px[x, y] = (r, g, b, 0)
            elif mag > 40:
                t = (mag - 40) / 50
                # despill: pull magenta fringe toward neutral
                m = min(r, b)
                px[x, y] = (int(r - (r - g) * t), g, int(b - (b - g) * t), int(255 * (1 - t)))
    bbox = im.getbbox()
    if bbox:
        pad = 16
        im = im.crop((max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(w, bbox[2] + pad), min(h, bbox[3] + pad)))
    im.save(p, "WEBP", quality=88, method=6)
    print(f"keyed {p.name} -> {im.size}")


def shrink(p: Path, size: int):
    im = Image.open(p)
    if im.size[0] <= size:
        return
    im = im.convert("RGBA").resize((size, size), Image.LANCZOS)
    im.save(p, "WEBP", quality=90, method=6)
    print(f"resized {p.name} -> {size}px")


if (art / "logo.webp").exists():
    key_logo(art / "logo.webp")
if (art / "icon.webp").exists():
    shrink(art / "icon.webp", 256)
for name in ("portrait-a", "portrait-b", "portrait-bot"):
    if (art / f"{name}.webp").exists():
        shrink(art / f"{name}.webp", 384)

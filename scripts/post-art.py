#!/usr/bin/env python3
"""Post-process generated art in tv/public/art:
  - *.png with a magenta backdrop (logo, sprites) -> keyed to alpha, cropped, saved as .webp
  - sprites are cropped so the feet sit on the bottom edge (the game anchors them there)
  - portraits / icon / textures / key art are downsized to what the game needs
Safe to re-run. Needs Pillow + numpy."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

art = Path(sys.argv[1] if len(sys.argv) > 1 else "tv/public/art")


def key_magenta(im: Image.Image) -> Image.Image:
    a = np.asarray(im.convert("RGBA")).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mag = np.minimum(r, b) - g  # how far min(r,b) sits above green
    t = np.clip((mag - 30) / 50.0, 0, 1)
    out = a.copy()
    # despill the fringe toward neutral and fade it out
    out[..., 0] = r - (r - g) * t
    out[..., 2] = b - (b - g) * t
    out[..., 3] = (a[..., 3] * (1 - t)).astype(np.int16)
    res = Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGBA")
    res.putalpha(res.getchannel("A").filter(ImageFilter.MinFilter(3)))  # shave a 1px halo
    return res


def crop_to_content(im: Image.Image, pad: int) -> Image.Image:
    bbox = im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox()
    if not bbox:
        return im
    w, h = im.size
    return im.crop((max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(w, bbox[2] + pad), min(h, bbox[3])))


def fit(im: Image.Image, max_w: int, max_h: int) -> Image.Image:
    s = min(max_w / im.width, max_h / im.height, 1)
    if s < 1:
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    return im


for png in sorted(art.glob("*.png")):
    im = crop_to_content(key_magenta(Image.open(png)), pad=4 if png.stem.startswith("sprite-") else 16)
    if png.stem.startswith("sprite-"):
        im = fit(im, 512, 640)
    im.save(png.with_suffix(".webp"), "WEBP", quality=90, method=6)
    png.unlink()
    print(f"keyed {png.stem} -> {im.size}")

SIZES = {"portrait-": (384, 384), "icon": (256, 256), "tex-": (512, 512), "keyart": (1536, 1024), "skyline": (2048, 1024)}
for p in sorted(art.glob("*.webp")):
    for prefix, (mw, mh) in SIZES.items():
        if p.stem.startswith(prefix):
            im = Image.open(p)
            if im.width > mw or im.height > mh:
                fit(im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB"), mw, mh).save(p, "WEBP", quality=84, method=6)
                print(f"resized {p.stem}")

# Sprite manifest: aspect ratio and where the head is, so the game can line the
# painted head up with the head hitbox. headX: 0..1 across, headY: 0..1 from the bottom.
import json

manifest = {}
for p in sorted(art.glob("sprite-*.webp")):
    a = np.asarray(Image.open(p).convert("RGBA"))[..., 3] > 128
    rows = np.where(a.any(axis=1))[0]
    if rows.size == 0:
        continue
    top, bottom = rows[0], rows[-1]
    h = bottom - top + 1
    band = a[top + int(h * 0.04) : top + int(h * 0.14)]
    cols = np.where(band.any(axis=0))[0]
    head_x = float(cols.mean()) / a.shape[1] if cols.size else 0.5
    manifest[p.stem] = {"aspect": round(a.shape[1] / a.shape[0], 4), "headX": round(head_x, 4), "headY": round(1 - 0.12, 4)}
if manifest:
    (art / "sprites.json").write_text(json.dumps(manifest, indent=1))
    print(f"wrote sprites.json ({len(manifest)} sprites)")

#!/usr/bin/env python3
"""Render the Library's icons: 書 in LXGW WenKai TC on seal red, as the Tao and Yi Jing apps draw theirs.

Dev only: needs Pillow and the font from the Tao app's git-ignored sources.
Usage: python3 scripts/make-icons.py [path/to/wenkaitc.ttf]
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONT = sys.argv[1] if len(sys.argv) > 1 else str(ROOT.parent / 'tao-of-power/sources/raw/fonts/wenkaitc.ttf')
OUT = ROOT / 'site/icons'
RED, CREAM = (166, 58, 42), (255, 248, 239)


def icon(size, pad_ratio, radius_ratio, name):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=RED)
    f = ImageFont.truetype(FONT, int(size * (1 - 2 * pad_ratio)))
    box = d.textbbox((0, 0), '書', font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1]), '書', font=f, fill=CREAM)
    img.save(OUT / name)


OUT.mkdir(exist_ok=True)
icon(192, 0.16, 0.12, 'icon-192.png')
icon(512, 0.16, 0.12, 'icon-512.png')
icon(512, 0.26, 0.0, 'icon-maskable.png')    # full-bleed, safe zone
icon(180, 0.16, 0.0, 'apple-touch-icon.png')  # iOS rounds the corners itself
icon(64, 0.14, 0.14, 'favicon.png')
print('icons ok')

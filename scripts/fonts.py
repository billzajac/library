#!/usr/bin/env python3
"""Subset the Library's fonts to the characters it can show (dev only).

Run: node scripts/font-chars.mjs && ~/code/marcus/.venv/bin/python -I scripts/fonts.py
(any Python with fonttools and brotli works: pip install fonttools brotli)

Reads the pinned files in sources/raw/fonts/ (git-ignored; fetched from google/fonts at the commit in
sources/pins.json, sha256 checked), the character lists that font-chars.mjs wrote, and writes
site/fonts/*.woff2, the OFL texts next to them, and site/fonts/fonts.json (sizes and the covered set).
The Latin and Greek text faces cover every non-Han character; Han goes to Noto Serif TC. A character the font lacks
is listed under "system" (it falls to the system font) and the tests hold that list short.
"""
import hashlib
import json
import os
import shutil
import sys
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'sources', 'raw', 'fonts')
OUT = os.path.join(ROOT, 'site', 'fonts')
BASE = [(0x20, 0x7E), (0xA0, 0xFF), (0x2000, 0x206F)]  # Latin-1 and general punctuation always ride along
HAN_BASE = [(0x3000, 0x303F)]

# file in RAW, instance limits for the wght axis, output name
FACES = [
    ('ebgaramond', 'font-ebgaramond.ttf', (400, 600), 'ebgaramond.woff2'),
    ('ebgaramond-italic', 'font-ebgaramond-italic.ttf', 400, 'ebgaramond-italic.woff2'),
    ('plexmono-400', 'ibmplexmono-IBMPlexMono-Regular.ttf', None, 'ibmplexmono-400.woff2'),
    ('plexmono-500', 'ibmplexmono-IBMPlexMono-Medium.ttf', None, 'ibmplexmono-500.woff2'),
]
HAN_FACES = [  # one static file per weight: a page that shows Han text fetches only the weights it uses
    ('notoseriftc-400', 'font-notoseriftc.ttf', 400, 'notoseriftc-400.woff2'),
    ('notoseriftc-600', 'font-notoseriftc.ttf', 600, 'notoseriftc-600.woff2'),
]
OFL = ['ebgaramond-OFL.txt', 'ibmplexmono-OFL.txt', 'notoseriftc-OFL.txt']


def fetch_pins():
    pins = json.load(open(os.path.join(ROOT, 'sources', 'pins.json'), encoding='utf-8'))
    os.makedirs(RAW, exist_ok=True)
    for name, p in pins.items():
        path = os.path.join(RAW, p['path'])
        if not os.path.exists(path):
            print('fetch', p['url'])
            urllib.request.urlretrieve(p['url'], path)
        got = hashlib.sha256(open(path, 'rb').read()).hexdigest()
        if got != p['sha256']:
            sys.exit(f'{name}: sha256 {got} is not the pin {p["sha256"]}')


def read(name):
    return open(os.path.join(RAW, name), encoding='utf-8').read()


def rename_plex(font):
    """IBM Plex has the Reserved Font Name "Plex" (OFL 1.1, clause 3): a modified file, such as a subset, must not carry it."""
    fam = 'Library Mono'
    for rec in font['name'].names:
        if rec.nameID in (1, 16):
            rec.string = fam
        elif rec.nameID in (4, 6, 3):
            sub = 'Medium' if 'Medium' in str(rec.toUnicode()) else 'Regular'
            rec.string = {4: f'{fam} {sub}', 6: f'{fam.replace(" ", "")}-{sub}', 3: f'{fam}-{sub}'}[rec.nameID]


def make(src, limit, unicodes, out, rename=False):
    font = TTFont(os.path.join(RAW, src))
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.hinting = False
    opts.desubroutinize = True
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=sorted(unicodes))
    s.subset(font)
    if limit is not None:  # after the subset: the instancer works on the few glyphs that are left
        font = instancer.instantiateVariableFont(font, {'wght': limit})
    if rename:
        rename_plex(font)
    path = os.path.join(OUT, out)
    font.save(path)
    return os.path.getsize(path)


def main():
    fetch_pins()
    chars = read('chars.txt')
    han = read('han.txt')
    os.makedirs(OUT, exist_ok=True)
    base = {o for a, b in BASE for o in range(a, b + 1)}
    text_need = {ord(c) for c in chars} | base
    han_need = {ord(c) for c in han} | {o for a, b in HAN_BASE for o in range(a, b + 1)}
    sizes, covered = {}, set()
    # Text faces: the character list is held by the two EB Garamond faces; the mono faces serve Latin (and Greek) in code and labels.
    for key, src, limit, out in FACES:
        cmap = TTFont(os.path.join(RAW, src)).getBestCmap()
        have = {o for o in text_need if o in cmap}
        sizes[out] = make(src, limit, have, out, rename=key.startswith('plexmono'))
        if key == 'ebgaramond':
            covered |= {chr(o) for o in have}
    han_cmap = TTFont(os.path.join(RAW, 'font-notoseriftc.ttf')).getBestCmap()
    han_have = {o for o in han_need if o in han_cmap}
    for key, src, limit, out in HAN_FACES:
        sizes[out] = make(src, limit, han_have, out)
    covered |= {chr(o) for o in han_have}
    # Characters no face holds: the system font draws them. Listed so a test can keep the list short.
    need_all = {c for c in chars + han}
    system = sorted(need_all - covered, key=ord)
    for f in OFL:
        shutil.copy(os.path.join(RAW, f), os.path.join(OUT, f.replace('-OFL.txt', '-OFL.txt')))
    report = {
        'files': sizes,
        'covered': ''.join(sorted(covered, key=ord)),
        'system': [f'{c} U+{ord(c):04X}' for c in system],
    }
    with open(os.path.join(OUT, 'fonts.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(json.dumps({'sizes': sizes, 'system': report['system']}, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())

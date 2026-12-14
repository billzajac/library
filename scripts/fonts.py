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
import unicodedata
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
# Han: one static file per weight and per part. "site" holds the Han characters of the Library's own pages and atlas
# data (small: the home page needs it); "corpus" holds the rest of the search-corpus characters (big: a page fetches
# it only when search results show such a character). The two unicode-ranges do not overlap.
HAN_WEIGHTS = [400, 600]
HAN_PARTS = ['site', 'corpus']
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


def ranges(cps):
    """The code points as a CSS unicode-range: consecutive ones join (U+4E00-4E03)."""
    out, cps = [], sorted(cps)
    i = 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1:
            j += 1
        out.append(f'U+{cps[i]:X}' if i == j else f'U+{cps[i]:X}-{cps[j]:X}')
        i = j + 1
    return ', '.join(out)


CSS_HEAD = """/* Self-hosted fonts, subset to the characters the Library can show. Written by scripts/fonts.py; do not edit by hand.
   Credits: /why/#fonts. All three families are under the SIL Open Font License 1.1; the licence texts sit next to the files.
   IBM Plex has the Reserved Font Name "Plex", so its subset is named "Library Mono" here and inside the file.
   Han text uses Noto Serif TC: each weight has a small "site" file (the Han of the Library's own pages and the atlas)
   and a large "corpus" file (the other Han of the search results). The unicode-ranges list exact code points and do
   not overlap, so a page fetches the large file only when search shows a character that only it holds. */
@font-face {
  font-family: "EB Garamond"; font-style: normal; font-weight: 400 600; font-display: swap;
  src: url("ebgaramond.woff2") format("woff2");
}
@font-face {
  font-family: "EB Garamond"; font-style: italic; font-weight: 400; font-display: swap;
  src: url("ebgaramond-italic.woff2") format("woff2");
}
@font-face {
  font-family: "Library Mono"; font-style: normal; font-weight: 400; font-display: swap;
  src: url("ibmplexmono-400.woff2") format("woff2");
}
@font-face {
  font-family: "Library Mono"; font-style: normal; font-weight: 500; font-display: swap;
  src: url("ibmplexmono-500.woff2") format("woff2");
}
"""


def write_css(han_ranges):
    css = CSS_HEAD
    for part in HAN_PARTS:
        for w in HAN_WEIGHTS:
            css += (f'@font-face {{\n  font-family: "Noto Serif TC"; font-style: normal; font-weight: {w}; font-display: swap;\n'
                    f'  src: url("notoseriftc-{part}-{w}.woff2") format("woff2");\n'
                    f'  unicode-range: {han_ranges[part]};\n}}\n')
    with open(os.path.join(OUT, 'fonts.css'), 'w', encoding='utf-8') as f:
        f.write(css)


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
    opts.layout_features = ['*']
    opts.hinting = False
    opts.desubroutinize = True
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    s = subset.Subsetter(opts)
    s.populate(unicodes=sorted(unicodes))
    s.subset(font)
    if limit is not None:  # after the subset: the instancer works on the few glyphs that are left
        # a single weight gets its own instance names (STAT); a range keeps the variable font's names
        font = instancer.instantiateVariableFont(font, {'wght': limit}, updateFontNames=isinstance(limit, int))
    if rename:
        rename_plex(font)
    path = os.path.join(OUT, out)
    font.flavor = 'woff2'  # opts.flavor does not reach save(); without this the file is raw TrueType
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
    han_site = {ord(c) for c in read('han-site.txt')} | {o for a, b in HAN_BASE for o in range(a, b + 1)}
    han_have = {o for o in han_need if o in han_cmap}
    parts = {'site': han_have & han_site, 'corpus': han_have - han_site}
    hanRanges = {}
    for part in HAN_PARTS:
        hanRanges[part] = ranges(parts[part])
        for w in HAN_WEIGHTS:
            sizes[f'notoseriftc-{part}-{w}.woff2'] = make('font-notoseriftc.ttf', w, parts[part], f'notoseriftc-{part}-{w}.woff2')
    covered |= {chr(o) for o in han_have}
    write_css(hanRanges)
    # The italic and mono faces hold fewer characters than the roman: report what each lacks. A character the italic
    # lacks falls to the system font in italic text (the browser does not borrow the roman face).
    face_missing = {}
    for key, src, limit, out in FACES:
        cmap = TTFont(os.path.join(RAW, src)).getBestCmap()
        face_missing[out] = [f'{chr(o)} U+{o:04X}' for o in sorted(text_need) if o not in cmap and o >= 0x80 and unicodedata.category(chr(o)) not in ('Cc', 'Cf', 'Zs', 'Zl', 'Zp')]
    # Characters no face holds: the system font draws them. Listed so a test can keep the list short.
    need_all = {c for c in chars + han}
    system = sorted(need_all - covered, key=ord)
    for f in OFL:
        shutil.copy(os.path.join(RAW, f), os.path.join(OUT, f))
    report = {
        'files': sizes,
        'covered': ''.join(sorted(covered, key=ord)),
        'system': [f'{c} U+{ord(c):04X}' for c in system],
        'faceMissing': face_missing,
        'ranges': hanRanges,
    }
    with open(os.path.join(OUT, 'fonts.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(json.dumps({'sizes': sizes, 'system': report['system'], 'faceMissing': {k: ''.join(c[0] for c in v) for k, v in face_missing.items()}}, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    sys.exit(main())

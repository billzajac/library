#!/usr/bin/env python3
"""Vendor the ancient script forms (oracle bone, bronze, seal) that the Atlas shows, from Wikimedia Commons.

Each file is checked through the Commons API: it is kept only when its licence is public domain.
Writes site/atlas/forms/<char>-<script>.svg and site/atlas/forms/forms.json ({char: [{script, file, source}]}).
For a character with no forms on Commons, a part may stand in: 經 shows its sound part 巠.

Usage: python3 scripts/vendor-forms.py            # check licences, download what is missing, write the manifest
       python3 scripts/vendor-forms.py --offline  # write the manifest from the files already here (each was
                                                  # downloaded only after its public-domain licence was checked)
A file that Commons will not send (rate limit) is skipped and reported; run the script again later for it.
"""
import json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'site' / 'atlas' / 'forms'
CHARS = '道德經易無有水心名谷母一'
STAND_IN = {'經': '巠'}
SCRIPTS = ('oracle', 'bronze', 'seal')
UA = {'User-Agent': 'library-atlas-builder/1.0'}


def get(url):
    for attempt in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 3:
                raise
            time.sleep(int(e.headers.get('Retry-After') or 0) or 20 * (attempt + 1))


def offline():
    out = {}
    for c in CHARS:
        f = STAND_IN.get(c, c)
        for s in SCRIPTS:
            name = f'{f}-{s}.svg'
            if (OUT / name).exists():
                page = 'https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(name)
                out.setdefault(c, []).append({'script': s, 'file': f'forms/{name}', 'source': page, 'of': f})
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    if '--offline' in sys.argv:
        out = offline()
        (OUT / 'forms.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8')
        print({c: [x['script'] for x in v] for c, v in out.items()})
        return
    wanted = {c: STAND_IN.get(c, c) for c in CHARS}
    titles = [f'File:{f}-{s}.svg' for f in wanted.values() for s in SCRIPTS]
    info = {}
    for i in range(0, len(titles), 40):
        q = urllib.parse.urlencode({'action': 'query', 'titles': '|'.join(titles[i:i + 40]), 'prop': 'imageinfo',
                                    'iiprop': 'extmetadata|url', 'format': 'json'})
        for p in json.loads(get('https://commons.wikimedia.org/w/api.php?' + q))['query']['pages'].values():
            if 'imageinfo' in p:
                ii = p['imageinfo'][0]
                info[p['title']] = (ii['extmetadata'].get('LicenseShortName', {}).get('value', ''), ii['url'], ii['descriptionurl'])
    out = {}
    for c, f in wanted.items():
        for s in SCRIPTS:
            t = f'File:{f}-{s}.svg'
            if t not in info:
                continue
            lic, url, page = info[t]
            if lic.lower() != 'public domain':
                print(f'skip {t}: {lic}')
                continue
            name = f'{f}-{s}.svg'
            if (OUT / name).exists():
                svg = (OUT / name).read_text(encoding='utf8')
            else:
                time.sleep(2)  # Commons answers 429 to fast clients
                try:
                    svg = get(url).decode('utf8')
                except urllib.error.HTTPError as e:
                    print(f'skip {t}: HTTP {e.code}; run again later')
                    continue
            # The page shows these through <img>, and site/_headers sends a CSP for /atlas/forms/, so a script could
            # not run anyway. Refuse active content all the same: event attributes, scripts, animation, styles,
            # embedded documents, and any link that is not to an anchor in the same file.
            if re.search(r'<script|[\s/"\']on[a-z]+\s*=|<foreignObject|<iframe|<embed|<object|<animate|<set\b|<style|@import|'
                         r'(xlink:)?href\s*=\s*(?!["\']?#)', svg, re.I):
                print(f'skip {t}: active content')
                continue
            (OUT / name).write_text(svg, encoding='utf8')
            out.setdefault(c, []).append({'script': s, 'file': f'forms/{name}', 'source': page, 'of': f})
    (OUT / 'forms.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8')
    print({c: [x['script'] for x in v] for c, v in out.items()})


if __name__ == '__main__':
    main()

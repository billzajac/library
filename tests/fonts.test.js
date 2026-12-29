// The fonts: self-hosted, and every character the Library can show is in a subset (scripts/fonts.py) or on the
// short list left to the system font. Fix a failure here with:
//   node scripts/font-chars.mjs [--corpus] && ~/code/marcus/.venv/bin/python -I scripts/fonts.py
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { neededChars, hanSide, corpusFromSiblings, corpusChars, SIBLINGS } from '../scripts/font-chars.mjs';

const site = new URL('../site/', import.meta.url);
const fonts = JSON.parse(readFileSync(new URL('fonts/fonts.json', site), 'utf8'));
const css = readFileSync(new URL('fonts/fonts.css', site), 'utf8');

function* walk(dir, skip = []) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const u = new URL(f.name + (f.isDirectory() ? '/' : ''), dir);
    if (f.isDirectory()) { if (!skip.includes(f.name)) yield* walk(u, skip); } else yield u;
  }
}

test('no page, style or script asks another site for a font', () => {
  let n = 0;
  for (const u of walk(site, ['art', 'forms', 'strokes', 'model', 'icons'])) {
    if (!/\.(html|css|js)$/.test(u.pathname)) continue;
    n += 1;
    const text = readFileSync(u, 'utf8');
    assert.doesNotMatch(text, /fonts\.googleapis\.com|fonts\.gstatic\.com/, u.pathname);
  }
  assert.ok(n > 10);
});

test('every page (all site/**/*.html except 404.html, which uses only Georgia) links /fonts/fonts.css, and each @font-face file exists on this origin', () => {
  const pages = [...walk(site, ['art', 'forms', 'strokes', 'model', 'icons', 'fonts'])].filter((u) => u.pathname.endsWith('.html') && !u.pathname.endsWith('/404.html'));
  assert.ok(pages.length >= 5, 'the pages walk found too few pages');
  for (const u of pages) assert.match(readFileSync(u, 'utf8'), /<link rel="stylesheet" href="\/fonts\/fonts\.css">/, u.pathname);
  const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 8);
  for (const u of urls) {
    assert.doesNotMatch(u, /^(https?:)?\/\//, u);
    assert.ok(existsSync(new URL(`fonts/${u}`, site)), u);
  }
  for (const f of Object.keys(fonts.files)) assert.ok(urls.includes(f), `${f} is in fonts.json but not in fonts.css`);
  for (const u of urls) assert.ok(u in fonts.files, `${u} is in fonts.css but not in fonts.json`);
});

test('fonts.json matches the files (sizes), and each family keeps its licence text beside it', () => {
  for (const [f, size] of Object.entries(fonts.files)) assert.equal(statSync(new URL(`fonts/${f}`, site)).size, size, `${f}: rerun scripts/fonts.py`);
  for (const l of ['ebgaramond', 'notoseriftc', 'ibmplexmono']) {
    assert.match(readFileSync(new URL(`fonts/${l}-OFL.txt`, site), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/i, l);
  }
});

// Every @font-face block as { family, weight, file, ranges: [[a, b]] | null }.
const faces = css.split('@font-face').slice(1).map((b) => ({
  family: /font-family:\s*"([^"]+)"/.exec(b)[1],
  weight: /font-weight:\s*([^;]+);/.exec(b)[1].trim(),
  file: /url\("([^"]+)"\)/.exec(b)[1],
  ranges: (/unicode-range:\s*([^;]+);/.exec(b)?.[1] ?? null)?.split(',').map((r) => {
    const [a, b2 = a] = r.trim().split('-').map((x) => parseInt(x.replace(/^U\+/, ''), 16));
    return [a, b2];
  }) ?? null,
}));
const inRanges = (rs, o) => rs.some(([a, b]) => o >= a && o <= b);
const hanFaces = faces.filter((f) => f.family === 'Noto Serif TC');

test('every .woff2 file is WOFF2 (starts with wOF2), not raw TrueType', () => {
  const files = readdirSync(new URL('fonts/', site)).filter((f) => f.endsWith('.woff2'));
  assert.equal(files.length, 8);
  for (const f of files) assert.equal(readFileSync(new URL(`fonts/${f}`, site)).subarray(0, 4).toString('latin1'), 'wOF2', f);
});

test('the Han faces are two parts (site, corpus) in two weights, each with an exact unicode-range, and no file is over 1.5 MB', () => {
  assert.equal(hanFaces.length, 4);
  for (const f of hanFaces) {
    assert.ok(f.ranges?.length, `${f.file} has no unicode-range`);
    assert.ok(fonts.files[f.file] < 1.5e6, f.file);
  }
  assert.deepEqual(hanFaces.map((f) => f.file).sort(), ['notoseriftc-corpus-400.woff2', 'notoseriftc-corpus-600.woff2', 'notoseriftc-site-400.woff2', 'notoseriftc-site-600.woff2']);
});

test('the unicode-ranges of one weight do not overlap, and together hold every Han-side character the subset covers', () => {
  for (const w of ['400', '600']) {
    const [a, b] = ['site', 'corpus'].map((p) => hanFaces.find((f) => f.file === `notoseriftc-${p}-${w}.woff2`).ranges);
    for (const [x, y] of a) for (const [x2, y2] of b) assert.ok(y < x2 || y2 < x, `site U+${x.toString(16)}-${y.toString(16)} overlaps corpus U+${x2.toString(16)}-${y2.toString(16)}`);
    for (const c of fonts.covered) {
      if (!hanSide(c)) continue;
      const o = c.codePointAt(0);
      assert.ok(inRanges(a, o) || inRanges(b, o), `${c} U+${o.toString(16)} is in no unicode-range (weight ${w})`);
    }
  }
});

// The characters a page draws: its HTML and the local scripts and styles it links.
function pageChars(path) {
  const html = readFileSync(new URL(path, site), 'utf8');
  let text = html;
  for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]+\.(?:js|css))"/g)) {
    if (m[1].startsWith('/fonts/')) continue;
    text += readFileSync(new URL(`.${m[1]}`, site), 'utf8');
  }
  return new Set(text.normalize('NFC'));
}

test('the home page needs under 500 KB of font bytes (the faces whose unicode-range meets its characters)', () => {
  const chars = pageChars('index.html');
  const han = [...chars].filter((c) => hanSide(c)).map((c) => c.codePointAt(0));
  assert.ok(han.length > 0, 'the home page shows Han (the seals): the test needs them');
  let bytes = 0;
  const needed = [];
  for (const f of faces) {
    if (f.family !== 'Noto Serif TC' ? true : han.some((o) => inRanges(f.ranges, o))) { bytes += fonts.files[f.file]; needed.push(f.file); }
  }
  // Both Han weights count, since a stylesheet may ask for either; Garamond and Plex always count.
  assert.ok(needed.some((f) => f.startsWith('notoseriftc-site')), 'the home Han is in the site faces');
  assert.ok(!needed.some((f) => f.startsWith('notoseriftc-corpus')), `the home page must not need a corpus Han face: ${needed}`);
  assert.ok(bytes < 500e3, `the home page needs ${bytes} bytes of fonts`);
});

test('the mono family is named Library Mono (IBM Plex has a Reserved Font Name); no CSS or page uses "IBM Plex Mono" as a font name', () => {
  assert.ok(faces.some((f) => f.family === 'Library Mono'));
  assert.ok(!faces.some((f) => f.family === 'IBM Plex Mono'));
  for (const u of walk(site, ['art', 'forms', 'strokes', 'model', 'icons', 'fonts'])) {
    if (!/\.(css|html)$/.test(u.pathname)) continue;
    assert.doesNotMatch(readFileSync(u, 'utf8'), /--mono:[^;]*IBM Plex/, u.pathname);
  }
});

test('the italic face lacks only listed characters (none a letter), and the mono faces lack no Basic Latin or Latin-1', () => {
  const lack = (f) => fonts.faceMissing[f].map((s) => s.split(' ')[0]);
  const roman = new Set(lack('ebgaramond.woff2'));
  const gaps = lack('ebgaramond-italic.woff2').filter((c) => !roman.has(c));
  for (const c of '²³¹‧⁴') assert.ok(gaps.includes(c), `${c} should be listed as missing from the italic (the source font lacks it)`);
  assert.deepEqual(gaps.filter((c) => /\p{L}/u.test(c)), [], 'the italic lacks a letter');
  for (const f of ['ibmplexmono-400.woff2', 'ibmplexmono-500.woff2']) assert.deepEqual(lack(f).filter((c) => c.codePointAt(0) < 0x100), [], f);
});

test('no stylesheet asks for a weight or style with no face: Garamond 700, Noto 500, mono italic', () => {
  const sheets = [...walk(site, ['art', 'forms', 'strokes', 'model', 'icons', 'fonts'])].filter((u) => /\.(css|html)$/.test(u.pathname)).map((u) => [u.pathname, readFileSync(u, 'utf8')]);
  for (const [name, text] of sheets) {
    assert.doesNotMatch(text, /font-weight:\s*(700|800|900|bold)\b|font:\s*(700|800|900|bold)\b/, `${name}: a weight above 600`);
    assert.doesNotMatch(text, /font:\s*500[^;}]*var\(--han\)/, `${name}: Noto Serif TC has 400 and 600`);
  }
  const build = readFileSync(new URL('atlas/build/index.html', site), 'utf8');
  assert.doesNotMatch(build, /\.json \.c \{[^}]*italic/, 'mono has no italic face');
});

test('every character the pages and the search corpora can show is in a subset, or on the short system-font list', () => {
  const covered = new Set(fonts.covered);
  const system = new Set(fonts.system.map((s) => s.split(' ')[0]));
  const { chars, han } = neededChars();
  const missing = [...chars, ...han].filter((c) => !covered.has(c) && !system.has(c));
  assert.deepEqual(missing, [], 'rerun the fonts (see the top of this file)');
  for (const c of 'ἀᾷῷ道德經ā') assert.ok(covered.has(c), c);
  // A listed character is one the font lacks; if a font gains it, the list must shrink.
  for (const c of system) assert.ok(!covered.has(c), `${c} is both covered and listed`);
});

test('the system-font list stays short: Latin and Greek has none; Han is rare variants, and the trigram and hexagram signs (bound 200)', () => {
  const listed = fonts.system.map((s) => s.split(' ')[0]);
  const signs = (c) => (c.codePointAt(0) >= 0x2190 && c.codePointAt(0) <= 0x2BFF) || (c.codePointAt(0) >= 0x4DC0 && c.codePointAt(0) <= 0x4DFF);
  const text = listed.filter((c) => !hanSide(c) && !signs(c));
  assert.deepEqual(text, [], 'a Latin or Greek letter fell to the system font');
  // 178 on 2026-12-29, when the character stories joined the search: they name old seal-script parts (㫃, 𢆶) that
  // Noto Serif TC does not have.
  assert.ok(listed.length <= 200, `${listed.length} characters fall to the system font`);
});

test('hanSide: Han, CJK punctuation, kana and full-width forms go to the Han font; Latin, Greek and general punctuation do not', () => {
  for (const c of ['道', '，', '！', '﹗', '。', 'あ', 'ミ']) assert.ok(hanSide(c), c);
  for (const c of ['a', 'α', '—', '“', 'ā', '·']) assert.ok(!hanSide(c), c);
});

test('the corpus snapshot (sources/fonts/corpus-chars.txt) is current, when the sibling repos are here', (t) => {
  const dirs = SIBLINGS.map((s) => fileURLToPath(new URL(`../../${s}`, import.meta.url)));
  if (!dirs.every((d) => existsSync(`${d}/app/data/search/index.json`))) return t.skip('sibling repos not found');
  const live = corpusFromSiblings(dirs);
  const snap = corpusChars();
  const lacking = [...live].filter((c) => !snap.has(c));
  assert.deepEqual(lacking, [], 'a sibling search file gained characters: node scripts/font-chars.mjs --corpus, then scripts/fonts.py');
});

test('_headers limits fonts to this origin for every page', () => {
  const h = readFileSync(new URL('_headers', site), 'utf8');
  assert.match(h, /^\/\*\n\s+Content-Security-Policy: font-src 'self'$/m);
});

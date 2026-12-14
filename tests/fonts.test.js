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

test('every page that names a Library font links /fonts/fonts.css, and each @font-face file exists on this origin', () => {
  for (const p of ['index.html', 'why/index.html', 'search/index.html', 'atlas/index.html', 'atlas/build/index.html']) {
    assert.match(readFileSync(new URL(p, site), 'utf8'), /<link rel="stylesheet" href="\/fonts\/fonts\.css">/, p);
  }
  const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 6);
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

test('Han faces use a unicode-range, so a page without Han text fetches no Han font', () => {
  const faces = css.split('@font-face').filter((b) => b.includes('font-family: "Noto Serif TC"'));
  assert.equal(faces.length, 2);
  for (const b of faces) assert.match(b, /unicode-range:/);
  assert.ok(fonts.files['notoseriftc-400.woff2'] < 1.5e6 && fonts.files['notoseriftc-600.woff2'] < 1.5e6);
});

const ranges = () => [...css.matchAll(/unicode-range:\s*([^;]+);/g)][0][1].split(',').map((r) => {
  const [a, b = a] = r.trim().replace(/^U\+/, '').split('-').map((x) => parseInt(x.replace(/^U\+/, ''), 16));
  return [a, b];
});
test('the Han faces’ unicode-range holds every Han-side character the subset covers', () => {
  const rs = ranges();
  for (const c of fonts.covered) {
    if (!hanSide(c)) continue;
    const o = c.codePointAt(0);
    assert.ok(rs.some(([a, b]) => o >= a && o <= b), `${c} U+${o.toString(16)} is outside the unicode-range`);
  }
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

test('the system-font list stays short: Latin and Greek has none; Han is rare variants, and the trigram and hexagram signs (bound 150)', () => {
  const listed = fonts.system.map((s) => s.split(' ')[0]);
  const signs = (c) => (c.codePointAt(0) >= 0x2190 && c.codePointAt(0) <= 0x2BFF) || (c.codePointAt(0) >= 0x4DC0 && c.codePointAt(0) <= 0x4DFF);
  const text = listed.filter((c) => !hanSide(c) && !signs(c));
  assert.deepEqual(text, [], 'a Latin or Greek letter fell to the system font');
  assert.ok(listed.length <= 150, `${listed.length} characters fall to the system font`);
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

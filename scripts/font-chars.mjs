// The characters the Library can show, for the font subsets (scripts/fonts.py) and tests/fonts.test.js.
// Two parts:
//  - own: every text file of site/ (pages, scripts, styles, atlas data), read live;
//  - corpus: the strings of the four apps' search files (index, library, excerpts), which the search page loads
//    from their origins. They live in the sibling repos, so a snapshot is committed: sources/fonts/corpus-chars.txt.
//    Refresh it with: node scripts/font-chars.mjs --corpus   (siblings: ../tao-of-power, ../book-of-changes, ../marcus, ../diamond-sutra)
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
export const CORPUS = new URL('sources/fonts/corpus-chars.txt', root);
export const SIBLINGS = ['tao-of-power', 'book-of-changes', 'marcus', 'diamond-sutra'];
const HAN = /\p{Script=Han}/u;
// Folders of site/ whose files the page never draws as text (images, the stroke data for SVG, the model, our fonts).
const SKIP = new Set(['art', 'forms', 'strokes', 'model', 'icons', 'fonts']);
const TEXT = /\.(html|js|css|json|webmanifest)$/;

/** True for a character the Han font serves: Han, CJK punctuation, kana, small forms, and full-width forms. */
export function hanSide(c) {
  return HAN.test(c) || /[\u3000-\u30FF\uFE30-\uFE6F\uFF00-\uFFEF]/u.test(c);
}

function addAll(set, text) {
  for (const c of text.normalize('NFC')) {
    if (/[\p{Cc}\p{Cf}]/u.test(c) && c !== '­') continue;
    set.add(c);
  }
}

/** Distinct characters of every text file of site/ that the page can draw. */
export function ownChars() {
  const set = new Set();
  const walk = (dir) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      if (f.isDirectory()) { if (!SKIP.has(f.name)) walk(new URL(`${f.name}/`, dir)); continue; }
      if (TEXT.test(f.name)) addAll(set, readFileSync(new URL(f.name, dir), 'utf8'));
    }
  };
  walk(new URL('site/', root));
  return set;
}

const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);

/** Distinct characters of the strings in the search files of the sibling repos (dirs: their paths). */
export function corpusFromSiblings(dirs) {
  const set = new Set();
  for (const d of dirs) {
    for (const f of ['index', 'library', 'excerpts']) {
      const p = `${d}/app/data/search/${f}.json`;
      if (!existsSync(p)) throw new Error(`missing ${p}`);
      addAll(set, strings(JSON.parse(readFileSync(p, 'utf8'))).join('\n'));
    }
  }
  return set;
}

const sort = (x) => [...x].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');

export function corpusChars() {
  return new Set(readFileSync(CORPUS, 'utf8').replace(/\n$/, ''));
}

/** { chars, han }: sorted strings of every character the Library can show, split by the font that serves it. */
export function neededChars() {
  const all = new Set([...ownChars(), ...corpusChars()]);
  const chars = new Set();
  const han = new Set();
  for (const c of all) (hanSide(c) ? han : chars).add(c);
  return { chars: sort(chars), han: sort(han) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--corpus')) {
    const dirs = SIBLINGS.map((s) => fileURLToPath(new URL(`../${s}`, root)));
    const set = corpusFromSiblings(dirs);
    mkdirSync(new URL('sources/fonts/', root), { recursive: true });
    writeFileSync(CORPUS, `${sort(set)}\n`);
    console.log(`corpus: ${set.size} characters from ${SIBLINGS.join(', ')}`);
  }
  const { chars, han } = neededChars();
  mkdirSync(new URL('sources/raw/fonts/', root), { recursive: true });
  writeFileSync(new URL('sources/raw/fonts/chars.txt', root), chars);
  writeFileSync(new URL('sources/raw/fonts/han.txt', root), han);
  // The Han side of ownChars(): the Library's own pages and atlas data. The "site" Han face serves these.
  writeFileSync(new URL('sources/raw/fonts/han-site.txt', root), sort([...ownChars()].filter(hanSide)));
  console.log(`chars: ${[...chars].length} non-Han, ${[...han].length} Han`);
}

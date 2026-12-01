#!/usr/bin/env node
// Search eval: runs the golden queries (eval/golden/<book>.json) and prints scores per run and kind.
// Runs: each book with its own search code (what its page shows), the same without the meaning model
// (words only: what the vectors add), and the Library page ("All") over both books with the Library's code.
//   node scripts/eval-search.mjs [--yijing repo] [--tao repo] [--verbose] [--json] [--check | --update]
// --check: exit 1 on a baseline regression or a failed required chapter order.
// --update: write the baseline only if required chapter orders pass. Exit 2: bad book data or golden file.
// Not part of npm test: the books live in the sibling repos (../book-of-changes, ../tao-of-power).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadModel, loadIndex, MODEL } from '../site/search/core.js';
import { mergeBooks, checkBook, searchAll } from '../site/search/data.js';
import { unitRanking, scoreCase, summarize, validateGolden, compareBaseline } from './eval/metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOLERANCE = 0.02;
// Each book: its repo, its unit count, and the modules of its own search page (loadIndex, searchResults).
const BOOKS = {
  yijing: { repo: '../book-of-changes', units: 64, code: ['app/js/core/search.js', 'app/js/core/search-view.js'] },
  tao: { repo: '../tao-of-power', units: 81, code: ['app/js/search-core.js'] },
};
const FILES = ['index.json', 'vecs.bin', 'library.json'];

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
const fail = (msg, code = 2) => { console.error(msg); process.exit(code); };
if (flag('--check') && flag('--update')) fail('Use --check or --update, not both: --update writes the baseline that --check reads.');

const buf = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

const model = loadModel(json(`${ROOT}/site/model/${MODEL}.json`), buf(`${ROOT}/site/model/${MODEL}.bin`));

// The books in the order of the Library page (site/search/books.json): searchAll breaks score ties by it.
const list = json(`${ROOT}/site/search/books.json`);
const parts = [];
for (const book of list) {
  const cfg = BOOKS[book.id];
  if (!cfg) fail(`site/search/books.json names ${book.id}, which the eval does not know. Add it to BOOKS.`);
  const repo = resolve(ROOT, opt(`--${book.id}`) || cfg.repo);
  const dir = `${repo}/app/data/search`;
  for (const f of [...FILES.map((x) => `${dir}/${x}`), ...cfg.code.map((x) => `${repo}/${x}`)]) {
    if (!existsSync(f)) fail(`${book.title}: ${f} is missing. Build the book's search data, or pass --${book.id} <repo>.`);
  }
  const ix = json(`${dir}/index.json`), vecs = buf(`${dir}/vecs.bin`), lib = json(`${dir}/library.json`);
  const bad = checkBook(ix, lib, model.dim);
  if (bad) fail(`${book.title}: the search data in ${dir} does not fit (${bad}).`);
  // The book's own code: its loadIndex and searchResults (the last module that has each wins).
  const own = Object.assign({}, ...(await Promise.all(cfg.code.map((x) => import(pathToFileURL(`${repo}/${x}`).href)))));
  if (own.MODEL !== MODEL) fail(`${book.title}: its search code uses ${own.MODEL}; the Library uses ${MODEL}.`);
  const ownModel = own.loadModel(json(`${ROOT}/site/model/${MODEL}.json`), buf(`${ROOT}/site/model/${MODEL}.bin`));
  parts.push({ book, ix, vecs, lib, cfg, own, ownModel, ownIdx: own.loadIndex(ix, vecs) });
}
const merged = mergeBooks(parts.map(({ book, ix, vecs, lib }) => ({ book, ix, vecs, lib })));
const bookIds = Object.keys(merged.books);

let errors = 0;
const golden = {};
for (const { book, cfg } of parts) {
  golden[book.id] = json(`${ROOT}/eval/golden/${book.id}.json`);
  for (const e of validateGolden(golden[book.id], cfg.units)) { console.error(`eval/golden/${book.id}.json: ${e}`); errors++; }
}
if (errors) process.exit(2);

const runs = [];
for (const { book, own, ownModel, ownIdx } of parts) {
  const cases = golden[book.id];
  runs.push({ run: book.id, cases, search: (q) => own.searchResults(ownModel, q, ownIdx), docs: ownIdx.docs });
  runs.push({ run: `${book.id}:words`, cases, search: (q) => own.searchResults(null, q, ownIdx), docs: ownIdx.docs, extra: true });
  runs.push({ run: `library/${book.id}`, cases, search: (q) => searchAll(model, q, merged.index, bookIds),
    docs: merged.index.docs, book: book.id });
}

const report = {};
const failures = [];
const contrasts = [];
for (const r of runs) {
  const scored = r.cases.map((c) => {
    const results = r.search(c.q);
    const units = unitRanking(results, r.docs, { tagged: Boolean(r.book) });
    const s = scoreCase(c, units, results.length, r.book);
    if (s.order && !r.extra) contrasts.push({ run: r.run, c, order: s.order });
    if (!s.pass && !r.extra) failures.push({ run: r.run, c, units: units.slice(0, 5), shown: results.length });
    return { c, s };
  });
  const answerable = scored.filter(({ c }) => c.kind !== 'none');
  const groups = { all: answerable, ...Object.groupBy(scored, ({ c }) => c.kind) };
  report[r.run] = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarize(v.map(({ s }) => s))]));
}

const pct = (x) => (x == null ? '   -' : `${Math.round(x * 100)}`.padStart(4));
if (flag('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log('run              kind       n  hit@1 hit@3 hit@10 rec@10  MRR  empty');
  for (const [run, groups] of Object.entries(report)) {
    for (const [kind, m] of Object.entries(groups)) {
      console.log(`${run.padEnd(16)} ${kind.padEnd(8)} ${String(m.n).padStart(3)}  ${pct(m.hit1)}  ${pct(m.hit3)}  ${pct(m.hit10)}   ${pct(m.recall10)}  ${pct(m.mrr)}  ${pct(m.empty)}`);
    }
  }
  console.log('(all: the answerable cases. empty: share of none cases that show nothing. :words: no meaning model.)');
  // A Library failure shows by default only when the book's own page passes that query.
  const own = new Set(failures.filter((f) => !f.run.startsWith('library/')).map((f) => `${f.run}|${f.c.q}`));
  const shown = flag('--verbose') ? failures : failures.filter((f) => !f.run.startsWith('library/') || !own.has(`${f.run.slice(8)}|${f.c.q}`));
  if (shown.length) {
    console.log(`\nNot in the top 3 (hit@3)${flag('--verbose') ? '' : '; --verbose adds Library misses that the book also has'}:`);
    for (const f of shown) {
      const got = f.c.kind === 'none' ? `${f.shown} results` : `got [${f.units.join(', ')}]`;
      console.log(`  ${f.run.padEnd(14)} ${JSON.stringify(f.c.q)}: want ${f.c.expect ? f.c.expect.join('|') : 'nothing'}, ${got}`);
    }
  }
}

if (contrasts.length && (!flag('--json') || flag('--check') || flag('--update'))) {
  const print = flag('--json') ? console.error : console.log;
  print('Required chapter order (rank among distinct chapters shown):');
  for (const { run, c, order } of contrasts) {
    print(`  ${order.pass ? 'PASS' : 'FAIL'} ${run} ${JSON.stringify(c.q)}: target ${c.expect[0]} = ${order.targetRank ?? 'absent'}, rival ${c.aheadOf} = ${order.rivalRank ?? 'absent'}`);
  }
}

const basePath = `${ROOT}/eval/baseline.json`;
if (flag('--check')) {
  if (!existsSync(basePath)) fail('No eval/baseline.json: run with --update first.');
  const drops = compareBaseline(json(basePath), report, TOLERANCE);
  if (drops.length) {
    console.error(`Scores fell under the baseline:\n  ${drops.join('\n  ')}`);
    process.exitCode = 1;
  } else console.error('No score fell under the baseline.');
}
if ((flag('--check') || flag('--update')) && contrasts.some(({ order }) => !order.pass)) {
  fail('Required chapter order failed.', 1);
}
if (flag('--update')) {
  writeFileSync(basePath, `${JSON.stringify(report, null, 2)}\n`);
  console.error(`Wrote ${basePath}`);
}

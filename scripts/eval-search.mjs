#!/usr/bin/env node
// Search eval: runs the golden queries (eval/golden/<book>.json) through the search code of the page
// (site/search/core.js, data.js) on each book's index, and on the merged Library index, and prints scores.
//   node scripts/eval-search.mjs [--yijing dir] [--tao dir] [--verbose] [--json] [--check] [--update]
// --check: exit 1 when a score falls more than TOLERANCE under eval/baseline.json. --update: write the baseline.
// Not part of npm test: the book indexes live in the sibling repos (../book-of-changes, ../tao-of-power).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModel, loadIndex, searchResults, MODEL } from '../site/search/core.js';
import { mergeBooks, checkBook, searchAll } from '../site/search/data.js';
import { unitRanking, scoreCase, summarize, validateGolden } from './eval/metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOLERANCE = 0.02;
const BOOKS = [
  { id: 'yijing', title: 'Yi Jing', origin: 'https://yijing.tensor.group', dir: '../book-of-changes/app/data/search', units: 64 },
  { id: 'tao', title: 'Tao Te Jing', origin: 'https://tao.tensor.group', dir: '../tao-of-power/app/data/search', units: 81 },
];

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };

const buf = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

const model = loadModel(json(`${ROOT}/site/model/${MODEL}.json`), buf(`${ROOT}/site/model/${MODEL}.bin`));

const parts = BOOKS.map((book) => {
  const dir = resolve(ROOT, opt(`--${book.id}`) || book.dir);
  if (!existsSync(`${dir}/index.json`)) {
    console.error(`${book.title}: no index.json in ${dir}. Build the book's search data, or pass --${book.id} <dir>.`);
    process.exit(2);
  }
  const ix = json(`${dir}/index.json`), vecs = buf(`${dir}/vecs.bin`), lib = json(`${dir}/library.json`);
  const bad = checkBook(ix, lib, model.dim);
  if (bad) { console.error(`${book.title}: the search data in ${dir} does not fit (${bad}).`); process.exit(2); }
  return { book, ix, vecs, lib, idx: loadIndex(ix, vecs) };
});
const merged = mergeBooks(parts);
const bookIds = Object.keys(merged.books);

let errors = 0;
const golden = Object.fromEntries(BOOKS.map((b) => {
  const cases = json(`${ROOT}/eval/golden/${b.id}.json`);
  for (const e of validateGolden(cases, b.units)) { console.error(`eval/golden/${b.id}.json: ${e}`); errors++; }
  return [b.id, cases];
}));
if (errors) process.exit(2);

// Runs: each book alone (its own page), and the Library page ("All") over both books.
const runs = [];
for (const { book, idx } of parts) {
  runs.push({ run: book.id, book: book.id, cases: golden[book.id], search: (q) => searchResults(model, q, idx), docs: idx.docs });
  runs.push({ run: `library/${book.id}`, book: book.id, cases: golden[book.id],
    search: (q) => searchAll(model, q, merged.index, bookIds), docs: merged.index.docs, merged: true });
}

const report = {};
const failures = [];
for (const r of runs) {
  const scored = r.cases.map((c) => {
    const results = r.search(c.q);
    const units = unitRanking(results, r.docs, r.merged ? { book: r.book } : {});
    const s = scoreCase(c, units, results.length);
    if (!s.pass) failures.push({ run: r.run, c, units: units.slice(0, 5), shown: results.length });
    return { c, s };
  });
  const groups = { all: scored, ...Object.groupBy(scored, ({ c }) => c.kind) };
  report[r.run] = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarize(v.map(({ s }) => s))]));
}

const pct = (x) => `${Math.round(x * 100)}`.padStart(4);
if (flag('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log('run              kind       n  hit@1 hit@3 hit@10 rec@10  MRR');
  for (const [run, groups] of Object.entries(report)) {
    for (const [kind, m] of Object.entries(groups)) {
      console.log(`${run.padEnd(16)} ${kind.padEnd(8)} ${String(m.n).padStart(3)}  ${pct(m.hit1)}  ${pct(m.hit3)}  ${pct(m.hit10)}   ${pct(m.recall10)}  ${pct(m.mrr)}`);
    }
  }
  const shownFailures = flag('--verbose') ? failures : failures.filter((f) => !f.run.startsWith('library/'));
  if (shownFailures.length) {
    console.log(`\nNot in the top 3 (hit@3)${flag('--verbose') ? '' : '; --verbose adds the Library runs'}:`);
    for (const f of shownFailures) {
      const got = f.c.kind === 'none' ? `${f.shown} results` : `got [${f.units.join(', ')}]`;
      console.log(`  ${f.run.padEnd(14)} ${JSON.stringify(f.c.q)}: want ${f.c.expect ? f.c.expect.join('|') : 'nothing'}, ${got}`);
    }
  }
}

const basePath = `${ROOT}/eval/baseline.json`;
if (flag('--update')) {
  writeFileSync(basePath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${basePath}`);
}
if (flag('--check')) {
  if (!existsSync(basePath)) { console.error('No eval/baseline.json: run with --update first.'); process.exit(2); }
  const base = json(basePath);
  const drops = [];
  for (const [run, groups] of Object.entries(base)) {
    for (const [kind, m] of Object.entries(groups)) {
      for (const k of ['hit1', 'hit3', 'hit10', 'recall10', 'mrr']) {
        const now = report[run]?.[kind]?.[k];
        if (now == null) drops.push(`${run} ${kind}: missing`);
        else if (now < m[k] - TOLERANCE) drops.push(`${run} ${kind} ${k}: ${pct(m[k]).trim()} -> ${pct(now).trim()}`);
      }
    }
  }
  if (drops.length) { console.error(`\nScores fell under the baseline:\n  ${drops.join('\n  ')}`); process.exit(1); }
  console.log('\nNo score fell under the baseline.');
}

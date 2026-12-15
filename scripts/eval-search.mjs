#!/usr/bin/env node
// Search eval: runs the golden queries (eval/golden/<book>.json) and prints scores per run and kind.
// Runs: each book with its own search code (what its page shows), the same without the meaning model
// (words only: what the vectors add), the Library page ("All") over all the books with the Library's code, and each
// book's pill on the Library page.
//   node scripts/eval-search.mjs [--yijing repo] [--tao repo] [--meditations repo] [--diamond repo] [--verbose] [--json] [--static] [--probes-fresh-3] [--check | --update]
// Chapter search: a book run calls the book's own searchDeep() with its chapter vectors and model (as a reader
// sees it after tapping Download); a Library run calls searchAllDeep(). --static: word and static-meaning search
// only (as a reader sees it before the download). The report also prints the four orders without the download,
// the fresh phrasings (eval/probes-fresh.json), and the off-topic controls; --check fails when an unrelated
// question shows results or a held-out answerable control shows none on a chapter-search surface (KNOWN lists the
// accepted exceptions).
// --check: exit 1 on a baseline regression or a failed required chapter order.
// --update: write the baseline only if required chapter orders pass. Exit 2: bad book data or golden file.
// Not part of npm test: the books live in the sibling repos (../book-of-changes, ../tao-of-power, ../marcus).
// Meditations: its page has word search only (BOOKS wordsOnly); the Library runs use its chapter vectors.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadModel, loadIndex, searchResults, MODEL } from '../site/search/core.js';
import { mergeBooks, checkBook, searchAll } from '../site/search/data.js';
import { searchAllDeep } from '../site/search/deep-data.js';
import { libraryEncoder, libraryDeep } from './eval/deep-node.mjs';
import { unitRanking, scoreCase, summarize, validateGolden, compareBaseline, offTopicPass } from './eval/metrics.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOLERANCE = 0.02;
// Held-out answerable questions that a surface may leave empty, with the reason in docs/search-eval.md
// (2026-12-14). On the Meditations pill no cut-off parts this one (best 0.619) from "recipe for banana bread
// without eggs" (0.618).
const KNOWN = {
  // These questions apply to other books. The sutra does not teach divination
  // or setting personal limits. Keep checking them in the combined search.
  'library pill diamond': { empty: [
    'What does the broken line represent in a hexagram?',
    'How do the two trigrams relate to each other?',
    'How do you set a fair limit when someone asks too much?',
  ] },
  'library pill meditations': { empty: ['How do you set a fair limit when someone asks too much?'] },
};
// Each book: its repo, its unit count, and the modules of its own search page (loadIndex, searchResults).
const BOOKS = {
  // The Diamond Sutra publishes both indexes for the Library. It has no separate search surface to score.
  diamond: { repo: '../diamond-sutra', units: 32, code: [], libraryOnly: true },
  yijing: { repo: '../book-of-changes', units: 64, code: ['app/js/core/search.js', 'app/js/core/search-view.js'] },
  tao: { repo: '../tao-of-power', units: 81, code: ['app/js/search-core.js'], optional: ['app/js/search-deep.js'] },
  // The Meditations page has no chapter search (its app/js/views/search-data.js): its own runs use word search.
  // Its chapter vectors (deep.json) still serve the Library, which encodes the query with its own model.
  meditations: { repo: '../marcus', units: 486, code: ['app/js/core/search.js', 'app/js/core/search-view.js'], wordsOnly: true },
};
// The module of each book that loads its chapter search from disk (deepFromDisk), the first that exists.
const DEEP_LOADERS = ['scripts/core/deep-index.mjs', 'scripts/deep-index.mjs', 'scripts/lib/deep-index.mjs'];
const STATIC = process.argv.includes('--static');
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
const missingDeep = [];
const turnedOff = [];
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
  if (cfg.libraryOnly) {
    parts.push({ book, ix, vecs, lib, cfg, dir });
    continue;
  }
  // The book's own code: its loadIndex and searchResults (the last module that has each wins).
  // Optional modules (chapter search) join when the book has them: an older export without them still runs --static.
  const code = [...cfg.code, ...(cfg.optional || []).filter((x) => existsSync(`${repo}/${x}`))];
  const own = Object.assign({}, ...(await Promise.all(code.map((x) => import(pathToFileURL(`${repo}/${x}`).href)))));
  if (own.MODEL !== MODEL) fail(`${book.title}: its search code uses ${own.MODEL}; the Library uses ${MODEL}.`);
  const ownModel = own.loadModel(json(`${ROOT}/site/model/${MODEL}.json`), buf(`${ROOT}/site/model/${MODEL}.bin`));
  // The book's own chapter search, when it has one (its searchDeep, its vectors, its model files).
  let ds = null;
  const loader = DEEP_LOADERS.map((x) => `${repo}/${x}`).find((x) => existsSync(x));
  if (!STATIC && !cfg.wordsOnly && own.searchDeep && loader) {
    const { deepFromDisk } = await import(pathToFileURL(loader).href);
    try { ds = await deepFromDisk(`${repo}/app`); } catch (e) {
      // The kill switch: that book's page and its Library vectors stay on word search, and the eval says so.
      if (e?.code === 'deep-off') { console.error(`${book.title}: chapter search is turned off (deep.json enabled:false); its runs use word search.`); turnedOff.push(book.title); }
      else fail(`${book.title}: chapter search did not load (${e.message}). Run npm run build in ${repo}, or pass --static.`);
    }
  } else if (!STATIC && !cfg.wordsOnly && !own.searchDeep) missingDeep.push(book.title); // --check fails: run with --static to measure word search
  parts.push({ book, ix, vecs, lib, cfg, own, ownModel, ownIdx: own.loadIndex(ix, vecs), ds, dir });
}
const merged = mergeBooks(parts.map(({ book, ix, vecs, lib }) => ({ book, ix, vecs, lib })));
const bookIds = Object.keys(merged.books);
const libCtx = STATIC || !parts.some((p) => p.ds) ? null : libraryDeep(await libraryEncoder(ROOT), merged.index, merged.books, parts, Object.fromEntries(parts.map((p) => [p.book.id, p.dir])));
// A book with no chapter vectors in the Library puts "All" on word search for every book. Unless the book turned
// them off (deep.json enabled: false), stop: the scores would not be the page's, and --update would keep them.
if (libCtx) {
  const off = (p) => { try { return json(`${p.dir}/deep.json`).enabled === false; } catch { return false; } };
  const lacking = parts.filter((p) => !libCtx.deeps[p.book.id] && !off(p)).map((p) => p.book.title);
  if (lacking.length) fail(`${lacking.join(', ')}: no chapter vectors for the Library (deep.json missing or not paired with its index). Run npm run build in the book, or pass --static.`);
}

let errors = 0;
const golden = {};
for (const { book, cfg } of parts) {
  golden[book.id] = json(`${ROOT}/eval/golden/${book.id}.json`);
  for (const e of validateGolden(golden[book.id], cfg.units)) { console.error(`eval/golden/${book.id}.json: ${e}`); errors++; }
}
if (errors) process.exit(2);

const runs = [];
// Each search resolves to { mode, rows }: 'deep' (chapter search), 'empty' (off-topic), or 'static'.
const bookSearch = ({ own, ownModel, ownIdx, ds }) => async (q) => (ds && own.searchDeep
  ? own.searchDeep(ownModel, q, ownIdx, ds) : { mode: 'static', rows: own.searchResults(ownModel, q, ownIdx) });
const allSearch = async (q) => (libCtx ? searchAllDeep(model, q, merged.index, merged.books, libCtx)
  : { mode: 'static', rows: searchAll(model, q, merged.index, bookIds) });
const pillSearch = (id) => async (q) => (libCtx ? searchAllDeep(model, q, merged.index, merged.books, libCtx, { book: id })
  : { mode: 'static', rows: searchResults(model, q, merged.index, { filter: (d) => merged.index.docs[d].book === id }) });
for (const p of parts) {
  const { book, own, ownIdx } = p;
  const cases = golden[book.id];
  if (!p.cfg.libraryOnly) {
    runs.push({ run: book.id, cases, search: bookSearch(p), docs: ownIdx.docs });
    runs.push({ run: `${book.id}:words`, cases, search: async (q) => ({ mode: 'static', rows: own.searchResults(null, q, ownIdx) }), docs: ownIdx.docs, extra: true });
  }
  runs.push({ run: `library/${book.id}`, cases, search: allSearch, docs: merged.index.docs, book: book.id });
  // The book's pill on the Library page (chapter search with the Library's model, or word search).
  runs.push({ run: `pill/${book.id}`, cases, search: pillSearch(book.id), docs: merged.index.docs, book: book.id });
}

const report = {};
const failures = [];
const contrasts = [];
const modes = {};
for (const r of runs) {
  const scored = [];
  for (const c of r.cases) {
    const { mode, rows: results } = await r.search(c.q);
    if (c.kind === 'concept') (modes[r.run] ??= {})[mode] = (modes[r.run]?.[mode] || 0) + 1;
    const units = unitRanking(results, r.docs, { tagged: Boolean(r.book) });
    const s = scoreCase(c, units, results.length, r.book);
    if (s.order && !r.extra) contrasts.push({ run: r.run, c, order: s.order });
    if (!s.pass && !r.extra) failures.push({ run: r.run, c, units: units.slice(0, 5), shown: results.length });
    scored.push({ c, s });
  }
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

// Beyond the baseline (not in the report, so the baseline check reads the same runs as before).
const print = flag('--json') ? console.error : console.log;
let controlFail = 0;
if (!STATIC && (!flag('--json') || flag('--check'))) {
  print('Chapter search answered (concept queries): ' + Object.entries(modes).filter(([r]) => !r.endsWith(':words'))
    .map(([r, m]) => `${r} ${m.deep || 0}/${Object.values(m).reduce((a, b) => a + b, 0)}`).join(', '));
  // The four orders as a reader sees them before the download (word and static-meaning search).
  print('Required chapter order without the download (reported, not gated):');
  for (const p of parts) {
    if (p.cfg.libraryOnly) continue;
    for (const c of golden[p.book.id].filter((x) => x.aheadOf !== undefined)) {
      for (const [run, rows, docs, book] of [[p.book.id, p.own.searchResults(p.ownModel, c.q, p.ownIdx), p.ownIdx.docs], [`library/${p.book.id}`, searchAll(model, c.q, merged.index, bookIds), merged.index.docs, p.book.id]]) {
        const o = scoreCase(c, unitRanking(rows, docs, { tagged: Boolean(book) }), rows.length, book).order;
        print(`  ${o.pass ? 'PASS' : 'FAIL'} ${run} ${JSON.stringify(c.q)}: target ${c.expect[0]} = ${o.targetRank ?? 'absent'}, rival ${c.aheadOf} = ${o.rivalRank ?? 'absent'}`);
      }
    }
  }
  // Fresh phrasings, written and frozen before any run (reported, not gated).
  const freshPath = `${ROOT}/eval/probes-fresh.json`;
  if (missingDeep.length) { print(`No chapter search in: ${missingDeep.join(', ')} (its runs use word search).`); controlFail++; }
  if (turnedOff.length) print(`Chapter search turned off in: ${turnedOff.join(', ')} (not a failure).`);
  const yj = parts.find((p) => p.book.id === 'yijing');
  if (existsSync(freshPath) && yj) {
    const fresh = json(freshPath);
    print('Fresh phrasings (eval/probes-fresh.json), place of the intended hexagram and its rival:');
    let ok = { book: 0, library: 0 };
    for (const [q, want] of fresh.pairs) {
      const c = { q, kind: 'concept', expect: [want], aheadOf: want === 35 ? 36 : 35 };
      const out = [];
      for (const [k, search, docs, book] of [['book', bookSearch(yj), yj.ownIdx.docs], ['library', allSearch, merged.index.docs, 'yijing']]) {
        const { mode, rows } = await search(q);
        const o = scoreCase(c, unitRanking(rows, docs, { tagged: Boolean(book) }), rows.length, book).order;
        ok[k] += o.pass;
        out.push(`${k} ${o.targetRank ?? 'absent'}/${o.rivalRank ?? 'absent'} (${mode})`);
      }
      print(`  ${JSON.stringify(q)} -> ${want}: ${out.join(', ')}`);
    }
    print(`  in order: book ${ok.book}/${fresh.pairs.length}, library ${ok.library}/${fresh.pairs.length}`);
  }
  // Fresh phrasings for the losses, frozen before a ranking test (docs/search-eval.md); reported as hit@3.
  // probes-fresh-2.json is spent and prints on every run. probes-fresh-3.json prints only with --probes-fresh-3:
  // its ship rule allows one run on main and one on the change, so no other run may show it.
  const lossProbes = async (name) => {
    const path = `${ROOT}/eval/${name}`;
    if (!existsSync(path)) return;
    const cases = json(path).cases;
    const hits = { book: 0, library: 0 };
    const byBook = {};
    const modeCount = {};
    const misses = [];
    for (const [q, id, want] of cases) {
      const p = parts.find((x) => x.book.id === id);
      if (!p || p.cfg.libraryOnly) continue;
      const c = { q, kind: 'concept', expect: want };
      const place = {};
      byBook[id] ??= { n: 0, book: 0, library: 0 };
      byBook[id].n++;
      for (const [k, search, docs, book] of [['book', bookSearch(p), p.ownIdx.docs], ['library', allSearch, merged.index.docs, id]]) {
        const { mode, rows } = await search(q);
        modeCount[`${k} ${mode}`] = (modeCount[`${k} ${mode}`] || 0) + 1;
        const units = unitRanking(rows, docs, { tagged: Boolean(book) });
        const s = scoreCase(c, units, rows.length, book);
        hits[k] += s.hit3;
        byBook[id][k] += s.hit3;
        place[k] = s.rr ? Math.round(1 / s.rr) : 'absent';
      }
      if (place.book === 'absent' || place.book > 3 || place.library === 'absent' || place.library > 3) misses.push(`${JSON.stringify(q)} -> ${id} ${want.join('|')}: book ${place.book}, library ${place.library}`);
    }
    print(`Fresh phrasings for the losses (eval/${name}), hit@3: book ${hits.book}/${cases.length}, library ${hits.library}/${cases.length}`);
    if (name !== 'probes-fresh-2.json') {
      print(`  by book: ${Object.entries(byBook).map(([id, b]) => `${id} book ${b.book}/${b.n}, library ${b.library}/${b.n}`).join('; ')}`);
      print(`  search mode: ${Object.entries(modeCount).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    }
    if (flag('--verbose')) for (const m of misses) print(`  ${m}`);
  };
  await lossProbes('probes-fresh-2.json');
  if (flag('--probes-fresh-3')) await lossProbes('probes-fresh-3.json');
  // Off-topic controls (gated): the unrelated questions show nothing, and the held-out answerable controls of the
  // experiment show something, on each reader surface (the books, Library "All", and each Library pill).
  const heldPath = `${ROOT}/eval/experiments/chapter-ranking/abstention-controls.json`;
  for (const p of [freshPath, heldPath]) if (!existsSync(p)) { print(`Off-topic controls: ${p} is missing.`); controlFail++; }
  const unrelated = existsSync(freshPath) ? json(freshPath).unrelated : [];
  const held = existsSync(heldPath) ? json(heldPath) : { ordinary: { answer: [] }, overlap: { answer: [] }, final: { answer: [] } };
  const answerable = ['ordinary', 'overlap', 'final'].flatMap((k) => held[k].answer);
  // A page with word search only (wordsOnly) is not a surface of the filter: word search shows something for
  // nearly every question on every book's page before the download.
  const surfaces = [...parts.filter((p) => !p.cfg.wordsOnly && !p.cfg.libraryOnly).map((p) => [p.book.id, bookSearch(p)]), ['library', allSearch],
    ...bookIds.map((id) => [`library pill ${id}`, (q) => (libCtx ? searchAllDeep(model, q, merged.index, merged.books, libCtx, { book: id }) : null)])];
  print(`Off-topic controls: ${unrelated.length} unrelated questions (the password reset and ${unrelated.length - 1} more) and ${answerable.length} held-out answerable ones:`);
  for (const [name, search] of surfaces) {
    if (!unrelated.length || !(await search(unrelated[0]))) continue;
    const shownUnrelated = [];
    for (const q of unrelated) { const { rows } = await search(q); if (rows.length) shownUnrelated.push({ q, n: rows.length }); }
    const empty = [];
    for (const q of answerable) if (!(await search(q)).rows.length) empty.push(q);
    const known = KNOWN[name] || {};
    const pass = offTopicPass(shownUnrelated.map((x) => x.q), empty, known);
    if (!pass) controlFail++;
    const listed = shownUnrelated.map((x) => `${JSON.stringify(x.q)} (${x.n})`);
    const none = empty.map((q) => `${JSON.stringify(q)}${(known.empty || []).includes(q) ? ' (known)' : ''}`);
    for (const q of known.empty || []) if (!empty.includes(q)) print(`  NOTE ${name}: ${JSON.stringify(q)} shows results now; take it off KNOWN.`);
    print(`  ${pass ? 'PASS' : 'FAIL'} ${name}: unrelated with results ${shownUnrelated.length}/${unrelated.length}${listed.length ? ` ${listed.join(', ')}` : ''}; answerable with results ${answerable.length - empty.length}/${answerable.length}${none.length ? `, empty ${none.join(', ')}` : ''}`);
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
if (flag('--check') && controlFail) {
  console.error('Off-topic controls failed.');
  process.exitCode = 1;
}
if ((flag('--check') || flag('--update')) && contrasts.some(({ order }) => !order.pass)) {
  fail('Required chapter order failed.', 1);
}
if (flag('--update')) {
  writeFileSync(basePath, `${JSON.stringify(report, null, 2)}\n`);
  console.error(`Wrote ${basePath}`);
}

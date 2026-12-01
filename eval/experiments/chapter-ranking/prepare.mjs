import { readFileSync, writeFileSync } from 'node:fs';
import { MODEL, loadModel, loadIndex, keywords, knowsAWord } from './book-of-changes/app/js/core/search.js';
import { searchResults as searchChanges } from './book-of-changes/app/js/core/search-view.js';
import { searchResults as searchTao } from './tao-of-power/app/js/search-core.js';
import { mergeBooks, searchAll } from './library/site/search/data.js';
import { unitOf } from './library/scripts/eval/metrics.mjs';

const json = (path) => JSON.parse(readFileSync(path));
function buffer(path) {
  const bytes = readFileSync(path);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const modelBase = './library/site/model/' + MODEL;
const model = loadModel(json(modelBase + '.json'), buffer(modelBase + '.bin'));
const catalog = json('./library/site/search/books.json');
const repos = { yijing: 'book-of-changes', tao: 'tao-of-power' };
const parts = catalog.map((book) => {
  const base = './' + repos[book.id] + '/app/data/search/';
  const ix = json(base + 'index.json');
  const vecs = buffer(base + 'vecs.bin');
  return { ix, lib: json(base + 'library.json'), vecs, idx: loadIndex(ix, vecs), book };
});
const { index, books } = mergeBooks(parts);
const probes = json('./probes.json');

const rows = index.docs.map((doc, i) => ({ b: doc.book, n: unitOf(doc.key) ?? 0, text: index.texts[i] }));
const queries = [];
const controls = [];
const splits = process.argv.includes('--abstention') ? json('abstention-controls.json') : {};
for (const { book, idx } of parts) {
  const cases = json('./library/eval/golden/' + book.id + '.json');
  if (book.id === 'yijing') {
    // The concealment query was already golden. Add recognition and the twelve holdouts.
    const [, recognition, ...holdouts] = probes;
    const [q, id] = recognition;
    cases.push({ q, expect: [id], kind: 'concept' });
    for (const [q, id] of holdouts) cases.push({ q, expect: [id], kind: 'holdout' });
  }
  const search = book.id === 'tao' ? searchTao : searchChanges;
  function prepare(c) {
    const q = c.q;
    const normalized = q.toLowerCase().replace(/[?!.]$/, '');
    const exact = index.texts.some(text => text.includes(normalized)) ||
      index.names.some(names => names.includes(normalized));
    const run = !exact && keywords(q).length >= 2 && /[a-z]/i.test(q) && knowsAWord(model, q);
    const defaultBook = search(model, q, idx).map(([i]) => books[book.id].offset + i);
    const defaultAll = searchAll(model, q, index, Object.keys(books)).map(([i]) => i);
    return { ...c, target: book.id, run, defaultBook, defaultAll };
  }
  queries.push(...cases.map(prepare));
  for (const [split, groups] of Object.entries(splits)) {
    if (split === 'calibration') continue;
    for (const [label, texts] of Object.entries(groups)) {
      for (const q of texts) controls.push(prepare({ q, split, label }));
    }
  }
}
writeFileSync('pool.json', JSON.stringify({ rows, queries, probes: probes.map(([q]) => q) }));
if (controls.length) writeFileSync('control-pool.json', JSON.stringify(controls));

// The Library's search data: merging books, checking them, and loading them (site/search/data.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadIndex, loadModel, embed, toInt8, bytesHash, searchResults } from '../site/search/core.js';
import { mergeBooks, checkBook, loadBooks, loadExcerpts } from '../site/search/data.js';

const dir = new URL('../site/model/', import.meta.url);
const bin = readFileSync(new URL('potion-r29k-256-q4.bin', dir));
const model = loadModel(JSON.parse(readFileSync(new URL('potion-r29k-256-q4.json', dir), 'utf8')),
  bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));

const LABELS = { passage: 'Passage', note: 'Note' };
// A fixture book: docs are [type, title, text]; vectors come from the real model.
function makeBook(id, title, rows) {
  const dim = model.dim;
  const vecs = new Int8Array(rows.length * dim);
  rows.forEach(([, , text], i) => {
    const v = embed(model, text);
    if (v) vecs.set(toInt8(v), i * dim);
  });
  const hash = bytesHash(vecs.buffer);
  const ix = {
    model: 'potion-r29k-256-q4', dim, count: rows.length, vecsHash: hash,
    docs: rows.map(([type, t], i) => ({ type, key: i, title: t })), text: rows.map(([, , x]) => x.toLowerCase()),
  };
  const lib = {
    v: 1, book: { id, title, origin: `https://${id}.example` }, vecsHash: hash, labels: LABELS,
    docs: rows.map((_, i) => ({ href: `#/p/${i + 1}`, context: `${title} ${i + 1}` })),
  };
  return { book: { id, title, origin: `https://${id}.example` }, ix, vecs: vecs.buffer, lib };
}
const tao = () => makeBook('tao', 'Tao Te Ching', [
  ['passage', 'The best is like water', 'The best is like water. Water benefits all things and does not compete.'],
  ['note', 'On the mountain', 'A hill rises above the plain and the clouds gather there.'],
  ['passage', 'Thirty spokes', 'Thirty spokes share one hub; the empty centre makes the wheel useful. 井'],
]);
const yi = () => makeBook('yijing', 'Yi Jing', [
  ['passage', 'The well', 'The town may change but the well does not change. The well draws water for all.'],
  ['note', 'Chinese only', '井水不變'],
  ['note', 'Thunder', 'Thunder rolls over the fields and people stand in awe.'],
]);

test('mergeBooks: one index over both books, each doc with its book, href, context and label', () => {
  const { index, books } = mergeBooks([tao(), yi()]);
  assert.equal(index.docs.length, 6);
  assert.equal(index.vecs.length, 6 * model.dim);
  assert.equal(index.texts.length, 6);
  assert.deepEqual(books.yijing, { title: 'Yi Jing', origin: 'https://yijing.example', offset: 3, count: 3, vecsHash: books.yijing.vecsHash });
  assert.equal(books.tao.offset, 0);
  const r = searchResults(model, 'water', index);
  const docs = r.map(([d]) => index.docs[d]);
  const t = docs.find((d) => d.book === 'tao');
  const y = docs.find((d) => d.book === 'yijing');
  assert.ok(t && y, 'water finds both books');
  assert.equal(t.href, '#/p/1'); assert.equal(t.context, 'Tao Te Ching 1'); assert.equal(t.label, 'Passage'); assert.equal(t.n, 0);
  assert.equal(y.href, '#/p/1'); assert.equal(y.label, 'Passage'); assert.equal(y.n, 0);
});

test('word matches come before meaning-only matches, across books', () => {
  const { index } = mergeBooks([tao(), yi()]);
  const r = searchResults(model, 'water', index);
  const firstMeaning = r.findIndex(([, , e]) => e === false);
  assert.ok(r.length > 0);
  assert.ok(r.slice(0, firstMeaning < 0 ? r.length : firstMeaning).every(([, , e]) => e));
  if (firstMeaning >= 0) assert.ok(r.slice(firstMeaning).every(([, , e]) => !e));
  const exact = r.filter(([, , e]) => e).map(([d]) => index.docs[d].book);
  assert.ok(exact.includes('tao') && exact.includes('yijing'));
});

test('a Han-only query gives word matches only; a Chinese-only doc is never a meaning match for English', () => {
  const { index } = mergeBooks([tao(), yi()]);
  const han = searchResults(model, '井', index);
  assert.ok(han.length > 0);
  assert.ok(han.every(([, , e]) => e));
  assert.deepEqual([...new Set(han.map(([d]) => index.docs[d].book))].sort(), ['tao', 'yijing']);
  const en = searchResults(model, 'water', index);
  for (const [d, , e] of en) if (!e) assert.notEqual(index.docs[d].title, 'Chinese only');
});

test('checkBook names the reason to skip a book', () => {
  const { ix, lib } = tao();
  assert.equal(checkBook(ix, lib), null);
  assert.equal(checkBook(ix, { ...lib, vecsHash: 'deadbeef' }), 'mismatch');
  assert.equal(checkBook(ix, { ...lib, v: 2 }), 'version');
  assert.equal(checkBook({ ...ix, model: 'other' }, lib), 'model');
  assert.equal(checkBook(ix, { ...lib, docs: lib.docs.slice(1) }), 'mismatch', 'one library.json entry per doc');
});

// A fetchFn over fixture books keyed by origin; `bad` changes one book.
function fakeFetch(books, { fail = null, lib = {}, excerpts = {} } = {}) {
  return async (url) => {
    const b = books.find(({ book }) => url.startsWith(book.origin));
    if (!b || b.book.id === fail) throw new TypeError('network');
    const file = url.slice(b.book.origin.length);
    const ok = (body) => ({ ok: true, json: async () => body, arrayBuffer: async () => body });
    if (file === '/data/search/index.json') return ok(b.ix);
    if (file === '/data/search/vecs.bin') return ok(b.vecs);
    if (file === '/data/search/library.json') return ok({ ...b.lib, ...(lib[b.book.id] || {}) });
    if (file === '/data/search/excerpts.json') return ok({ v: 1, vecsHash: b.lib.vecsHash, excerpts: ['a', 'b', 'c'], ...(excerpts[b.book.id] || {}) });
    return { ok: false, status: 404 };
  };
}
const LIST = [{ id: 'tao', title: 'Tao Te Ching', origin: 'https://tao.example' }, { id: 'yijing', title: 'Yi Jing', origin: 'https://yijing.example' }];

test('loadBooks merges every book that loads', async () => {
  const { index, books, missing } = await loadBooks(LIST, { fetchFn: fakeFetch([tao(), yi()]) });
  assert.deepEqual(missing, []);
  assert.equal(index.docs.length, 6);
  assert.deepEqual(Object.keys(books), ['tao', 'yijing']);
});

test('loadBooks: a book whose fetch fails is missing; the other still searches', async () => {
  const { index, missing } = await loadBooks(LIST, { fetchFn: fakeFetch([tao(), yi()], { fail: 'yijing' }) });
  assert.deepEqual(missing, ['Yi Jing']);
  const r = searchResults(model, 'water', index);
  assert.ok(r.length > 0 && r.every(([d]) => index.docs[d].book === 'tao'));
});

test('loadBooks: a library.json with another vecsHash makes the book missing', async () => {
  const { index, missing } = await loadBooks(LIST, { fetchFn: fakeFetch([tao(), yi()], { lib: { yijing: { vecsHash: 'deadbeef' } } }) });
  assert.deepEqual(missing, ['Yi Jing']);
  assert.equal(index.docs.length, 3);
});

test('loadExcerpts returns the list, or null on a hash mismatch', async () => {
  const books = [tao(), yi()];
  const { books: map } = mergeBooks(books);
  assert.deepEqual(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books) }), ['a', 'b', 'c']);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { excerpts: { tao: { vecsHash: 'deadbeef' } } }) }), null);
});

test('loadExcerpts returns null for another version, a failed fetch, or bad JSON', async () => {
  const books = [tao(), yi()];
  const { books: map } = mergeBooks(books);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { excerpts: { tao: { v: 2 } } }) }), null);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { fail: 'tao' }) }), null);
  const badJson = async () => ({ ok: true, json: async () => { throw new SyntaxError('bad'); } });
  assert.equal(await loadExcerpts(map.tao, { fetchFn: badJson }), null);
});

test('mergeBooks uses a part\'s loaded idx and does not load its index again', () => {
  const a = tao();
  const idx = loadIndex(a.ix, a.vecs);
  const { index } = mergeBooks([{ ...a, vecs: new ArrayBuffer(0), idx }]); // loadIndex would throw on this vecs
  assert.equal(index.docs.length, 3);
});

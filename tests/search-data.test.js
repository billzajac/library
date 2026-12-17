// The Library's search data: merging books, checking them, and loading them (site/search/data.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadIndex, loadModel, embed, toInt8, bytesHash, searchResults } from '../site/search/core.js';
import { mergeBooks, checkBook, loadBooks, loadExcerpts, loadModel as fetchModel, searchAll, quoteFirst } from '../site/search/data.js';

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
const tao = () => makeBook('tao', 'Daodejing', [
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
  assert.equal(t.href, '#/p/1'); assert.equal(t.context, 'Daodejing 1'); assert.equal(t.label, 'Passage'); assert.equal(t.n, 0);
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
const LIST = [{ id: 'tao', title: 'Daodejing', origin: 'https://tao.example' }, { id: 'yijing', title: 'Yi Jing', origin: 'https://yijing.example' }];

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

test('checkBook: a count that is not the number of docs is a mismatch; another dimension is the model reason', () => {
  const { ix, lib } = tao();
  assert.equal(checkBook({ ...ix, count: ix.count + 1 }, lib), 'mismatch');
  assert.equal(checkBook({ ...ix, dim: 300 }, lib), 'model');
  assert.equal(checkBook(ix, lib, 128), 'model', 'the dimension of the loaded model, when the caller has it');
  assert.equal(checkBook(ix, lib, 256), null);
});

test('loadExcerpts returns null when excerpts is not a list of one excerpt per doc', async () => {
  const books = [tao(), yi()];
  const { books: map } = mergeBooks(books);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { excerpts: { tao: { excerpts: ['a', 'b'] } } }) }), null);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { excerpts: { tao: { excerpts: 'abc' } } }) }), null);
  assert.equal(await loadExcerpts(map.tao, { fetchFn: fakeFetch(books, { excerpts: { tao: { excerpts: undefined } } }) }), null);
});

// A fetchFn that never answers for one book (the others as fakeFetch).
const hangFetch = (books, id) => {
  const f = fakeFetch(books);
  return (url, opts) => (url.startsWith(`https://${id}.example`) ? new Promise(() => {}) : f(url, opts));
};

test('loadBooks: a book that never answers goes to missing after the timeout; the other merges', async () => {
  const t0 = Date.now();
  const { index, missing } = await loadBooks(LIST, { fetchFn: hangFetch([tao(), yi()], 'yijing'), timeout: 50 });
  assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual(missing, ['Yi Jing']);
  assert.equal(index.docs.length, 3);
});

test('loadBooks passes an abort signal to each fetch', async () => {
  const signals = [];
  const f = fakeFetch([tao(), yi()]);
  await loadBooks(LIST, { fetchFn: (url, opts) => { signals.push(opts?.signal); return f(url, opts); } });
  assert.equal(signals.length, 6);
  assert.ok(signals.every((s) => s instanceof AbortSignal));
});

test('loadBooks: the timeout covers only the wait for an answer, not a slow download', async () => {
  // A slow phone link: every server answers at once, and each body takes longer than the timeout to arrive.
  const f = fakeFetch([tao(), yi()]);
  const slowBody = (url, opts) => f(url, opts).then((r) => {
    const late = (k) => () => new Promise((res) => setTimeout(() => res(r[k]()), 120));
    return { ok: r.ok, status: r.status, json: late('json'), arrayBuffer: late('arrayBuffer') };
  });
  const { missing, index } = await loadBooks(LIST, { fetchFn: slowBody, timeout: 50 });
  assert.deepEqual(missing, []);
  assert.ok(index.docs.length > 0);
});

test('loadModel rejects after its timeout when the model never answers', async () => {
  await assert.rejects(fetchModel({ fetchFn: () => new Promise(() => {}), timeout: 50 }));
});

test('loadBooks with have: loads only the books not in it, and merges all in list order', async () => {
  const books = [tao(), yi()];
  const first = await loadBooks(LIST, { fetchFn: fakeFetch(books, { fail: 'tao' }) });
  assert.deepEqual(first.missing, ['Daodejing']);
  assert.equal(first.parts.length, 1);
  const urls = [];
  const f = fakeFetch(books);
  const again = await loadBooks(LIST, { fetchFn: (url, o) => { urls.push(url); return f(url, o); }, have: first.parts });
  assert.ok(urls.every((u) => u.startsWith('https://tao.example')), 'the loaded book is not fetched again');
  assert.deepEqual(again.missing, []);
  assert.deepEqual(Object.keys(again.books), ['tao', 'yijing']);
  assert.equal(again.books.tao.offset, 0);
  assert.equal(again.index.docs.length, 6);
  assert.equal(again.parts.length, 2);
});

// Two books for the merge: "big" has 60 docs about water with water in the title (high scores); "small" has 15
// docs that name water once among other words (low scores).
const TOPICS = ['river', 'rain', 'sea', 'lake', 'stream', 'flood', 'spring', 'tide', 'wave', 'ice'];
const big = () => makeBook('big', 'Big', Array.from({ length: 60 }, (_, i) => ['passage', `Water ${i}`,
  `Water and more water: the ${TOPICS[i % 10]} water flows, water ${i} again water.`]));
const small = () => makeBook('small', 'Small', Array.from({ length: 15 }, (_, i) => ['note', `Market day ${i}`,
  `The carts, the bread, the coins, the horses ${i}, the shouting crowd, the old shoemaker, and a cup of water.`]));

test('searchAll: a book with far lower word scores still shows; plain searchResults drops it', () => {
  const { index, books } = mergeBooks([big(), small()]);
  const plain = searchResults(model, 'water', index);
  assert.ok(!plain.some(([d]) => index.docs[d].book === 'small'), 'the fixture shows the crowding');
  const r = searchAll(model, 'water', index, Object.keys(books));
  const n = (id) => r.filter(([d]) => index.docs[d].book === id).length;
  assert.equal(r.length, 40, 'at most 40');
  assert.equal(n('small'), 10, 'the small book keeps its 10 reserved places');
  assert.equal(n('big'), 30);
});

test('searchAll: word matches of all books first, by score; then meaning-only matches, by score', () => {
  const { index, books } = mergeBooks([tao(), yi()]);
  const r = searchAll(model, 'water flood', index, Object.keys(books)); // word and meaning matches in both books
  assert.ok(r.length > 0);
  const firstMeaning = r.findIndex(([, , e]) => e === false);
  const exact = firstMeaning < 0 ? r : r.slice(0, firstMeaning);
  const close = firstMeaning < 0 ? [] : r.slice(firstMeaning);
  assert.ok(exact.length > 0 && close.length > 0, 'both groups appear');
  assert.ok(close.every(([, , e]) => e === false));
  const desc = (xs) => xs.every(([, s], i) => i === 0 || xs[i - 1][1] >= s);
  assert.ok(desc(exact) && desc(close));
  assert.deepEqual([...new Set(exact.map(([d]) => index.docs[d].book))].sort(), ['tao', 'yijing']);
});

test('searchAll: a quote goes first, typed with straight quotes for a text with curly ones', () => {
  const quote = makeBook('quote', 'Quote', [['passage', 'Thirty-two', 'Don’t grasp at appearances. Water is water.']]);
  const { index, books } = mergeBooks([big(), quote]);
  const r = searchAll(model, "don't grasp at appearances", index, Object.keys(books));
  assert.equal(index.docs[r[0][0]].book, 'quote');
  const pill = quoteFirst("don't grasp at appearances", index, [[0, 0.9, true], [index.docs.length - 1, 0.1, true]]);
  assert.equal(index.docs[pill[0][0]].book, 'quote', 'on a pill too');
  const words = searchAll(model, 'water flows', index, Object.keys(books));
  assert.equal(index.docs[words[0][0]].book, 'big', 'a phrase no text holds changes nothing');
});

test('searchAll: under the cap every result stays; the limit option caps it', () => {
  const { index, books } = mergeBooks([big(), small()]);
  const r = searchAll(model, 'water', index, Object.keys(books), { limit: 20 });
  assert.equal(r.length, 20);
  assert.equal(r.filter(([d]) => index.docs[d].book === 'small').length, 10);
  const two = mergeBooks([tao(), yi()]);
  const a = searchAll(model, 'water', two.index, Object.keys(two.books));
  const per = ['tao', 'yijing'].reduce((s, id) => s + searchResults(model, 'water', two.index, { filter: (d) => two.index.docs[d].book === id }).length, 0);
  assert.equal(a.length, per);
});

test('searchAll leaves out parallel docs (a quote of another book of the Library); a pill keeps them', () => {
  const med = makeBook('meditations', 'Meditations', [
    ['parallel', '4.3 and Daodejing 60', 'Cooking a small fish: the Daodejing and the quiet mind.'],
    ['chapter', '4.3 Retreat', 'Retreat into yourself, a quiet mind.'],
  ]);
  const { index, books } = mergeBooks([tao(), med]);
  const all = searchAll(model, 'small fish', index, Object.keys(books));
  assert.ok(!all.some(([d]) => index.docs[d].type === 'parallel'), 'All shows the book\'s own chapter, not the quote');
  const pill = searchResults(model, 'small fish', index, { filter: (d) => index.docs[d].book === 'meditations' });
  assert.ok(pill.some(([d]) => index.docs[d].type === 'parallel'), 'the pill keeps it');
});

test('loadBooks keeps a book\'s "hub": false through a retry with have', async () => {
  const list = [LIST[0], { ...LIST[1], hub: false }];
  const books = [tao(), yi()];
  const first = await loadBooks(list, { fetchFn: fakeFetch(books, { fail: 'tao' }) });
  assert.equal(first.books.yijing.hub, false);
  const again = await loadBooks(list, { fetchFn: fakeFetch(books), have: first.parts });
  assert.equal(again.books.yijing.hub, false, 'the kept part still holds the flag');
  assert.equal(again.books.tao.hub, undefined);
});

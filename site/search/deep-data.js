// The Library's chapter search: the model and runtime from this site (/model/bge/, /ort/), each book's chapter
// vectors from its own origin (/data/search/deep.json, deep.bin), merged in the order of the merged index.
// deep.js holds the ranking (a copy of book-of-changes app/js/core/deep.js; tests/core-copy.test.js checks it).
// "All" uses chapter search only when every loaded book has paired vectors from the model this site runs;
// else every book stays on word search, because the two kinds of score do not compare.
import { keywords, knowsAWord, searchResults, tokenize } from './core.js';
import { searchAll } from './data.js';
import {
  DEEP_DIM, DEEP_LIMIT, QUERY_PREFIX, routeDeep, chapterRank, mergeChapters, gateAccepts, loadDeep, loadChunks, makeEncoder,
} from './deep.js';

/** The download of chapter search, rounded, for the offer (model chunks + runtime, as served). */
export const DEEP_MB = 37;

/**
 * The chapter vectors of the merged index. parts: loadBooks().parts ({ book, ix }); books: mergeBooks().books;
 * deeps: book id -> loadDeep() result (a book without one is missing). Returns { vecs, units, cutoff (by book),
 * ids (books with vectors) }; units are 0 for the docs of a book without vectors.
 */
export function mergeDeep(index, books, deeps) {
  const vecs = new Int8Array(index.docs.length * DEEP_DIM);
  const units = new Array(index.docs.length).fill(0);
  const cutoff = {};
  for (const [id, b] of Object.entries(books)) {
    const d = deeps[id];
    if (!d) continue;
    vecs.set(d.vecs, b.offset * DEEP_DIM);
    for (let i = 0; i < b.count; i++) units[b.offset + i] = d.units[i];
    cutoff[id] = d.cutoff;
  }
  return { vecs, units, cutoff, ids: Object.keys(cutoff) };
}

/** The texts and names of one book of the merged index: the corpus that routes a query on that book's pill. */
const corpus = (index, b) => ({ texts: index.texts.slice(b.offset, b.offset + b.count), names: index.names.slice(b.offset, b.offset + b.count) });

/**
 * The results of the Library page for q: { mode, rows }, as searchDeep in the books.
 * book: null for "All", else one book's id (its pill). ctx: { encode, direction, merged: mergeDeep() } or null.
 * - "All" goes to chapter search when every book of the index has vectors (merged.ids) and routeDeep says so on
 *   the merged index; each book keeps up to 10 chapters (mergeChapters), 40 in all. The off-topic filter uses the
 *   best doc over all books and the highest cut-off of the books.
 * - A book's pill goes to chapter search when that book has vectors and routeDeep says so on that book.
 * - Else word search: searchAll() for "All", searchResults() for a pill.
 */
export async function searchAllDeep(model, q, index, books, ctx, { book = null } = {}) {
  const ids = Object.keys(books);
  const ready = ctx && (book ? ctx.merged.ids.includes(book) : ids.every((id) => ctx.merged.ids.includes(id)));
  const routed = ready && routeDeep(q, book ? corpus(index, books[book]) : index, { keywords, knowsAWord }, model);
  if (!routed) {
    return { mode: 'static', rows: book ? searchResults(model, q, index, { filter: (d) => index.docs[d].book === book }) : searchAll(model, q, index, ids) };
  }
  const qv = await ctx.encode(QUERY_PREFIX + q.trim());
  const use = book ? [book] : ids;
  const lists = use.map((id) => [id, chapterRank(qv, ctx.merged, { filter: (d) => index.docs[d].book === id })]);
  const best = Math.max(...lists.flatMap(([, rows]) => rows.map((r) => r[2])));
  const cutoff = Math.max(...use.map((id) => ctx.merged.cutoff[id]));
  if (!gateAccepts(qv, ctx.direction, best, cutoff)) return { mode: 'empty', rows: [] };
  const rows = book ? lists[0][1].slice(0, DEEP_LIMIT) : mergeChapters(lists);
  return { mode: 'deep', rows: rows.map(([d, s]) => [d, s, 'chapter']) };
}

/**
 * Load chapter search in the browser: the encoder from this site, then each book's vectors. data: loadBooks()
 * result; onBytes(n, total) reports the model download. A book whose vectors do not load or do not pair is left
 * out (merged.ids). Resolves to the ctx of searchAllDeep.
 */
export async function loadDeepSearch(data, { fetchFn = (...a) => fetch(...a), onBytes = () => {} } = {}) {
  const get = (url, as) => fetchFn(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r[as](); });
  const base = new URL('/', location.href).href;
  const manifest = await get('/model/bge/manifest.json', 'json');
  // The books' vectors first: when none pairs with this model, nothing large downloads.
  const deeps = {};
  await Promise.all(data.parts.map(async ({ book, ix }) => {
    try {
      const dj = await get(`${book.origin}/data/search/deep.json`, 'json');
      loadDeep(dj, new ArrayBuffer(0), ix, manifest.sha256, { header: true });
      deeps[book.id] = loadDeep(dj, await get(`${book.origin}/data/search/deep.bin`, 'arrayBuffer'), ix, manifest.sha256);
    } catch { /* this book stays on word search */ }
  }));
  if (!Object.keys(deeps).length) throw new Error('no book has chapter vectors for this model');
  const ort = await import(new URL('/ort/ort.wasm.min.mjs', base).href);
  ort.env.wasm.wasmPaths = new URL('/ort/', base).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const model = await loadChunks(manifest, (f) => get(`/model/bge/${f}`, 'arrayBuffer'), (n) => onBytes(n, manifest.total));
  const vocab = new Map((await get(`/model/bge/${manifest.vocab.file}`, 'json')).map((t, i) => [t, i]));
  const enc = await makeEncoder(ort, model, vocab, tokenize);
  return { encode: enc.encode, direction: Float32Array.from(manifest.direction), deeps, merged: mergeDeep(data.index, data.books, deeps) };
}

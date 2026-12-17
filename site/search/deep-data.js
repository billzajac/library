// The Library's chapter search: the model and runtime from this site (/model/bge/, /ort/), each book's chapter
// vectors from its own origin (/data/search/deep.json, deep.bin), merged in the order of the merged index.
// deep.js holds the ranking (a copy of book-of-changes app/js/core/deep.js; tests/core-copy.test.js checks it).
// "All" uses chapter search only when every loaded book has paired vectors from the model this site runs;
// else every book stays on word search, because the two kinds of score do not compare. The same holds for the hub
// scores (deep.js chapterRank): "All" takes them off for every book when one book has none.
import { keywords, knowsAWord, searchResults, tokenize } from './core.js';
import { searchAll, inAll, quoteFirst } from './data.js';
import {
  DEEP_DIM, DEEP_LIMIT, QUERY_PREFIX, routeDeep, chapterRank, mergeChapters, gateAccepts, loadDeep, loadChunks, makeEncoder, fnv,
} from './deep.js';

/** The download of chapter search, rounded, for the offer (model chunks + runtime, as served). */
export const DEEP_MB = 37;

/**
 * The chapter vectors of the merged index. parts: loadBooks().parts ({ book, ix }); books: mergeBooks().books;
 * deeps: book id -> loadDeep() result (a book without one is missing). Returns { vecs, units, cutoff (by book),
 * hubs (by book: its hub, a zero hub for a book with "hub": false, or null; not `hub`, so chapterRank's default never
 * takes it), ids (books with vectors) }; units are 0 for the docs of a book without vectors.
 * A hub stays by book: the books share chapter numbers.
 */
export function mergeDeep(index, books, deeps) {
  const vecs = new Int8Array(index.docs.length * DEEP_DIM);
  const units = new Array(index.docs.length).fill(0);
  const cutoff = {};
  const hubs = {};
  for (const [id, b] of Object.entries(books)) {
    const d = deeps[id];
    if (!d) continue;
    vecs.set(d.vecs, b.offset * DEEP_DIM);
    for (let i = 0; i < b.count; i++) units[b.offset + i] = d.units[i];
    cutoff[id] = d.cutoff;
    // "hub": false in books.json: a zero hub, which is centred, so the book keeps its mean against the others and
    // "All" keeps the other books' hubs. Meditations ranks better without its hub (docs/search-eval.md, 2026-12-14).
    hubs[id] = b.hub === false ? new Array(Math.max(0, ...d.units) + 1).fill(0) : d.hub || null;
  }
  return { vecs, units, cutoff, hubs, ids: Object.keys(cutoff) };
}

/**
 * The hubs that rank the books in use (merged: mergeDeep()): each book's own when every one of them has one, else
 * null (no hub for any): one book with a hub and one without are not ranked together (a rule kept from the raw
 * hub, which moved a book's scores down by about 0.73; a hub is centred now, see deep.js validHub). A book's pill
 * uses its own. Decided on each search, so a book added later (fillDeeps) counts.
 */
export function hubsFor(merged, use) {
  return use.every((id) => merged.hubs?.[id]) ? Object.fromEntries(use.map((id) => [id, merged.hubs[id]])) : null;
}

/** The texts and names of one book of the merged index: the corpus that routes a query on that book's pill. */
// Made once per book of an index, so routeDeep's folded texts (deep.js) are made once too.
const corpora = new WeakMap();
export function corpus(index, b) {
  let byBook = corpora.get(index);
  if (!byBook) corpora.set(index, (byBook = new Map()));
  const key = `${b.offset}:${b.count}`;
  if (!byBook.has(key)) byBook.set(key, { texts: index.texts.slice(b.offset, b.offset + b.count), names: index.names.slice(b.offset, b.offset + b.count) });
  return byBook.get(key);
}

const allCorpora = new WeakMap();
/**
 * The corpus that routes query q (routeDeep): a pill's book (corpus), or for "All" (book null) the docs that take
 * part in word search there (data.js inAll). A quote found only in a parallel doc then goes to chapter search:
 * word search under "All" would drop that doc. Kept per index.
 */
export function routeCorpus(index, books, book) {
  if (book) return corpus(index, books[book]);
  let c = allCorpora.get(index);
  if (!c) {
    const keep = index.docs.map((d) => inAll(d));
    c = { texts: index.texts.filter((_, d) => keep[d]), names: index.names.filter((_, d) => keep[d]) };
    allCorpora.set(index, c);
  }
  return c;
}

/**
 * The results of the Library page for q: { mode, rows }, as searchDeep in the books.
 * book: null for "All", else one book's id (its pill). ctx: { encode, direction, merged: mergeDeep() } or null.
 * - "All" goes to chapter search when every book of the index has vectors (merged.ids) and routeDeep says so on
 *   the merged index; each book keeps up to 10 chapters (mergeChapters), 40 in all. NOT_IN_ALL docs (data.js) stay
 *   in chapter search (data.js NOT_IN_ALL says why). Hubs: hubsFor(). The off-topic filter uses the best doc over the
 *   books of the surface and the highest cut-off of all the books with vectors (on a pill too).
 * - A book's pill goes to chapter search when that book has vectors and routeDeep says so on that book.
 * - Else word search: searchAll() for "All", searchResults() for a pill.
 */
export async function searchAllDeep(model, q, index, books, ctx, { book = null } = {}) {
  const ids = Object.keys(books);
  const ready = ctx && (book ? ctx.merged.ids.includes(book) : ids.every((id) => ctx.merged.ids.includes(id)));
  const routed = ready && routeDeep(q, routeCorpus(index, books, book), { keywords, knowsAWord }, model);
  if (!routed) {
    return { mode: 'static', rows: book ? quoteFirst(q, index, searchResults(model, q, index, { filter: (d) => index.docs[d].book === book })) : searchAll(model, q, index, ids) };
  }
  const qv = await ctx.encode(QUERY_PREFIX + q.trim());
  const use = book ? [book] : ids;
  const hubs = hubsFor(ctx.merged, use);
  const lists = use.map((id) => [id, chapterRank(qv, ctx.merged, { filter: (d) => index.docs[d].book === id, hub: hubs?.[id] ?? null })]);
  const best = Math.max(...lists.flatMap(([, rows]) => rows.map((r) => r[2])));
  // Every surface takes the highest cut-off of the books with vectors. A book's own cut-off is the best score of the
  // calibration's off-topic questions in it; a book of everyday life (bread in the oven, a bath) reaches more for
  // other everyday questions. On its own cut-off the Meditations pill showed 3 of 10 off-topic questions; on this
  // one it shows none and empties 1 of 60 answerable ones (docs/search-eval.md, 2026-12-14).
  const cutoff = Math.max(...ctx.merged.ids.map((id) => ctx.merged.cutoff[id]));
  if (!gateAccepts(qv, ctx.direction, best, cutoff)) return { mode: 'empty', rows: [] };
  const rows = book ? lists[0][1].slice(0, DEEP_LIMIT) : mergeChapters(lists);
  return { mode: 'deep', rows: rows.map(([d, s]) => [d, s, 'chapter']) };
}

/** A fetch that gives up after ms (no answer from a slow book origin holds the card). */
function getter(fetchFn, ms) {
  return (url, as) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    return fetchFn(url, { signal: ctl.signal }).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r[as](); })
      .finally(() => clearTimeout(timer));
  };
}

/**
 * The chapter vectors of the books in parts that pair with this model (sha256): { deeps: book id -> loadDeep(),
 * offline: the number of books that did not answer (a network error or a timeout, which may pass) }.
 */
async function bookDeeps(parts, sha256, get) {
  const deeps = {};
  let offline = 0;
  await Promise.all(parts.map(async ({ book, ix }) => {
    try {
      const [dj, buf] = await Promise.all([get(`${book.origin}/data/search/deep.json`, 'json'), get(`${book.origin}/data/search/deep.bin`, 'arrayBuffer')]);
      deeps[book.id] = loadDeep(dj, buf, ix, sha256);
    } catch (e) {
      // Turned off or from another build: this book stays on word search. Anything else may pass: try again later.
      if (!['deep-off', 'deep-mismatch'].includes(e?.code)) offline++;
    }
  }));
  return { deeps, offline };
}

let tries = 0; // a failed wasm start stays failed in its module: a new try imports a new copy

/** The time a book's chapter vectors may take (as BOOK_TIMEOUT in data.js). */
export const DEEP_BOOK_TIMEOUT = 20000;

/**
 * Load chapter search in the browser: the manifest, then each book's vectors (small, before any model byte), then
 * the model and its runtime from this site. data: loadBooks() result; onBytes(n, total) reports the model download.
 * A book whose vectors do not load or do not pair is left out (merged.ids); when no book pairs, it rejects with
 * code 'deep-off' and nothing large loads. Resolves to the ctx of searchAllDeep (merge it again with mergeDeep
 * when data changed meanwhile).
 */
export async function loadDeepSearch(data, { fetchFn = (...a) => fetch(...a), onBytes = () => {} } = {}) {
  const get = getter(fetchFn, DEEP_BOOK_TIMEOUT);
  const base = new URL('/', location.href).href;
  const manifest = await get('/model/bge/manifest.json', 'json');
  const { deeps, offline } = await bookDeeps(data.parts, manifest.sha256, get);
  if (!Object.keys(deeps).length) {
    // No book answered: a connection problem may pass (Try again). Every book said no: nothing to offer.
    throw Object.assign(new Error('no book has chapter vectors for this model'), { code: offline ? 'deep-offline' : 'deep-off' });
  }
  const t = tries++;
  const ort = await import(new URL(`/ort/ort.wasm.min.mjs${t ? `?try=${t}` : ''}`, base).href);
  ort.env.wasm.wasmPaths = new URL('/ort/', base).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const model = await loadChunks(manifest, (f) => fetchFn(`/model/bge/${f}`).then((r) => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); }), (n) => onBytes(n, manifest.total));
  const vocabText = await get(`/model/bge/${manifest.vocab.file}`, 'text');
  if (fnv(new TextEncoder().encode(vocabText)) !== manifest.vocab.fnv) throw new Error('vocab.json is not the one the manifest names');
  const vocab = new Map(JSON.parse(vocabText).map((t, i) => [t, i]));
  const enc = await makeEncoder(ort, model, vocab, tokenize);
  return { encode: enc.encode, direction: Float32Array.from(manifest.direction), sha256: manifest.sha256, deeps, merged: mergeDeep(data.index, data.books, deeps) };
}

/**
 * After a retry loaded more books: fetch the vectors of the books that have none yet, and merge again on the new
 * index (its offsets moved). Changes ctx in place.
 */
export async function fillDeeps(ctx, data, { fetchFn = (...a) => fetch(...a), current = () => true } = {}) {
  const missing = data.parts.filter((p) => !ctx.deeps[p.book.id]);
  if (missing.length) Object.assign(ctx.deeps, (await bookDeeps(missing, ctx.sha256, getter(fetchFn, DEEP_BOOK_TIMEOUT))).deeps);
  // With three books two retries can overlap. When a newer load came meanwhile (current() is false), this call
  // keeps the vectors it fetched and leaves the merge to the newer call: this index has stale offsets.
  if (!current()) return ctx;
  ctx.merged = mergeDeep(data.index, data.books, ctx.deeps);
  return ctx;
}

/**
 * True when the browser's HTTP cache still holds the whole model (the Library keeps no offline copy): a reader who
 * asked for chapter search once then gets it with no new download. False when unsure.
 */
export async function deepCachedHttp({ fetchFn = (...a) => fetch(...a) } = {}) {
  try {
    const only = { cache: 'only-if-cached', mode: 'same-origin' };
    const r = await fetchFn('/model/bge/manifest.json', only);
    if (!r.ok) return false;
    const manifest = await r.json();
    for (const c of manifest.chunks) if (!(await fetchFn(`/model/bge/${c.file}`, only)).ok) return false;
    return true;
  } catch { return false; }
}

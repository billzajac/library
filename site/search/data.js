// The Library's search data: every book's index, merged into one index that rank() reads.
// Each book serves /data/search/{index.json, vecs.bin, library.json, excerpts.json} from its own origin.
import { loadIndex, loadModel as buildModel, searchResults, MODEL } from './core.js';

/** The dimension of the model's vectors (its meta: dim). */
export const DIM = 256;

/**
 * Merge per-book data. parts: [{ book: { id, title, origin }, ix, vecs (ArrayBuffer), lib, idx? }]; idx is the
 * loadIndex() result when the caller has it (loadBooks), else it is made here.
 * index: what rank() reads, over all books; each doc keeps its fields and adds book (id), href, context,
 * label, and n (its place in its own book). books: id -> { title, origin, offset, count, vecsHash, hub? }; hub is
 * false when books.json lists the book with "hub": false (deep-data.js mergeDeep).
 */
export function mergeBooks(parts) {
  const loaded = parts.map((p) => ({ ...p, idx: p.idx ?? loadIndex(p.ix, p.vecs) }));
  const total = loaded.reduce((n, p) => n + p.idx.docs.length, 0);
  const dim = loaded[0]?.idx.dim ?? 0;
  const vecs = new Int8Array(total * dim);
  const index = { docs: [], dim, vecs, texts: [], titles: [], names: [] };
  const books = {};
  for (const { book, lib, idx, ix } of loaded) {
    const offset = index.docs.length;
    vecs.set(idx.vecs, offset * dim);
    idx.docs.forEach((d, n) => {
      const l = lib.docs[n] || {};
      index.docs.push({ ...d, book: book.id, href: l.href, context: l.context, label: lib.labels?.[d.type], n });
    });
    index.texts.push(...idx.texts);
    index.titles.push(...idx.titles);
    index.names.push(...idx.names);
    books[book.id] = { title: book.title, origin: book.origin, offset, count: idx.docs.length, vecsHash: ix.vecsHash, ...(book.hub === false ? { hub: false } : {}) };
  }
  return { index, books };
}

/**
 * null when the book's files can merge; else the reason to skip it: 'version', 'mismatch', or 'model'.
 * dim: the dimension of the model (its meta), when the caller has it.
 */
export function checkBook(ix, lib, dim = DIM) {
  if (lib?.v !== 1) return 'version';
  if (ix?.vecsHash !== lib.vecsHash || lib.docs?.length !== ix.docs?.length || ix.count !== ix.docs?.length) return 'mismatch';
  if (ix.model !== MODEL || ix.dim !== dim) return 'model';
  return null;
}

/**
 * The files of one load (a book, or the model). Each fetch waits at most ms for the server to answer (the
 * response headers); then it is aborted and its get() rejects, also when fetchFn does not read the signal.
 * The download of the body is not timed: on a slow phone link the 3 MB model takes longer than any fair
 * limit, and an aborted download is not cached, so a timed body would never finish.
 */
function loader(fetchFn, ms) {
  const get = (url, as) => {
    const ctl = new AbortController();
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, ms);
    });
    late.catch(() => {});
    return Promise.race([late, fetchFn(url, { signal: ctl.signal })])
      .finally(() => clearTimeout(timer))
      .then((r) => {
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return r[as]();
      });
  };
  return { get, done: () => {} };
}
const file = (book, name) => `${book.origin}/data/search/${name}`;

/** A book's files (index.json, vecs.bin, library.json) wait at most this long. */
export const BOOK_TIMEOUT = 20000;
/** The model's files wait at most this long. */
export const MODEL_TIMEOUT = 30000;

/**
 * Fetch and merge the books of list ([{ id, title, origin }]). A book that does not load in time, or that
 * checkBook rejects, goes to missing (its title from the list) and the rest still merge.
 * have: the parts of an earlier load. Their books are not fetched again; they merge with the new ones, in the
 * order of list. parts: the loaded books, to pass as have on a retry.
 */
export async function loadBooks(list, { fetchFn = (...a) => fetch(...a), timeout = BOOK_TIMEOUT, have = [], dim = DIM } = {}) {
  const results = await Promise.all(list.map(async (book) => {
    const old = have.find((p) => p.book.id === book.id);
    if (old) return old;
    const { get, done } = loader(fetchFn, timeout);
    try {
      const [ix, vecs, lib] = await Promise.all([
        get(file(book, 'index.json'), 'json'),
        get(file(book, 'vecs.bin'), 'arrayBuffer'),
        get(file(book, 'library.json'), 'json'),
      ]);
      if (checkBook(ix, lib, dim)) return { book, bad: true };
      const idx = loadIndex(ix, vecs); // throws when vecs.bin is not the one index.json names
      return { book, ix, vecs, lib, idx };
    } catch {
      return { book, bad: true };
    } finally {
      done();
    }
  }));
  const missing = results.filter((r) => r.bad).map((r) => r.book.title);
  const parts = results.filter((r) => !r.bad);
  const { index, books } = mergeBooks(parts);
  return { index, books, missing, parts };
}

/**
 * The long excerpts of a book (one per doc), or null when excerpts.json is missing, fails to load in time, has
 * another version, is not the one built with its index, or does not hold one excerpt per doc.
 */
export async function loadExcerpts(book, { fetchFn = (...a) => fetch(...a), timeout = MODEL_TIMEOUT } = {}) {
  const { get, done } = loader(fetchFn, timeout);
  try {
    const ex = await get(file(book, 'excerpts.json'), 'json');
    const ok = ex.v === 1 && ex.vecsHash === book.vecsHash && Array.isArray(ex.excerpts) && ex.excerpts.length === book.count;
    return ok ? ex.excerpts : null;
  } catch {
    return null;
  } finally {
    done();
  }
}

/** The meaning model, from this site (/model/). Rejects after timeout ms. */
export async function loadModel({ fetchFn = (...a) => fetch(...a), timeout = MODEL_TIMEOUT } = {}) {
  const { get, done } = loader(fetchFn, timeout);
  try {
    const [meta, buf] = await Promise.all([
      get(`/model/${MODEL}.json`, 'json'),
      get(`/model/${MODEL}.bin`, 'arrayBuffer'),
    ]);
    return buildModel(meta, buf);
  } finally {
    done();
  }
}

/**
 * Doc types that word search under "All" leaves out; a book's pill keeps them. Chapter search keeps them: there a
 * parallel doc only scores its own chapter of Meditations, which ranks in the book's own list (mergeChapters), so it
 * takes no other book's place. A parallel doc of Meditations ("4.3 and Daodejing 60")
 * quotes a chapter of another book of the Library. Under "All" that book's own chapter answers, and the quote took
 * its place: with it, the Library's literal recall@10 fell from 100 to 88 (Yi Jing) and to 92 (Tao) (2026-12-14).
 */
export const NOT_IN_ALL = new Set(['parallel']);
/** True when a doc of the merged index takes part in word search under "All". */
export const inAll = (doc) => !NOT_IN_ALL.has(doc.type);

/** Under "All", each book keeps at least this many places (or all its results, when it has fewer). */
export const RESERVED = 10;

/**
 * The results under "All". Each book is ranked with its own cuts (searchResults with a filter for that book),
 * so a book with high word scores does not push the other books under the cut. Then the lists merge: the word
 * matches (exact) of all books first, by score; then the meaning-only matches, by score. When more than limit
 * results remain, results drop from the end of that order, but each book keeps min(its count, RESERVED) places
 * (less when the books are so many that their places would pass limit). NOT_IN_ALL types take no part.
 * bookIds: the books in index (the keys of mergeBooks().books). Returns [doc, score, exact], as searchResults.
 */
export function searchAll(model, q, index, bookIds, { limit = 40 } = {}) {
  const per = bookIds.map((id) => searchResults(model, q, index, { filter: (d) => index.docs[d].book === id && inAll(index.docs[d]), limit }));
  const all = per.flat();
  const byScore = (a, b) => b[1] - a[1];
  // A quote goes first before the cut, so the cut never drops a passage that holds the whole quote.
  const merged = quoteFirst(q, index, [...all.filter(([, , e]) => e !== false).sort(byScore), ...all.filter(([, , e]) => e === false).sort(byScore)]);
  const most = Math.min(RESERVED, Math.floor(limit / Math.max(1, bookIds.length)));
  const kept = new Map(bookIds.map((id, i) => [id, per[i].length]));
  const reserved = new Map(bookIds.map((id, i) => [id, Math.min(per[i].length, most)]));
  let total = merged.length;
  const drop = new Set();
  for (let i = merged.length - 1; i >= 0 && total > limit; i--) {
    const id = index.docs[merged[i][0]].book;
    if (kept.get(id) <= reserved.get(id)) continue;
    drop.add(i);
    kept.set(id, kept.get(id) - 1);
    total--;
  }
  return merged.filter((_, i) => !drop.has(i));
}

/**
 * A quote: the rows whose passage holds the whole query, as typed, go first; the rest keep their order. "don't
 * grasp at appearances" finds the Diamond Sutra's “don’t grasp at appearances” before passages that only share
 * its words. A query of one word changes nothing. Used under "All" (searchAll) and on a book's pill.
 */
export function quoteFirst(q, index, rows) {
  const phrase = fold(q).replace(/^["']+|["']+$/g, '').replace(/[?!.]$/, '').trim();
  if (phrase.split(' ').length < 2) return rows;
  const quoted = (d) => fold(index.texts[d]).includes(phrase);
  return [...rows.filter(([d]) => quoted(d)), ...rows.filter(([d]) => !quoted(d))];
}

/** Text folded for a quote: lower case, no accents, straight quote marks, single spaces (as deep.js plain()). */
const fold = (t) => String(t).toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();

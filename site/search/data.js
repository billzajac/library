// The Library's search data: every book's index, merged into one index that rank() reads.
// Each book serves /data/search/{index.json, vecs.bin, library.json, excerpts.json} from its own origin.
import { loadIndex, loadModel as buildModel, MODEL } from './core.js';

/**
 * Merge per-book data. parts: [{ book: { id, title, origin }, ix, vecs (ArrayBuffer), lib, idx? }]; idx is the
 * loadIndex() result when the caller has it (loadBooks), else it is made here.
 * index: what rank() reads, over all books; each doc keeps its fields and adds book (id), href, context,
 * label, and n (its place in its own book). books: id -> { title, origin, offset, count, vecsHash }.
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
    books[book.id] = { title: book.title, origin: book.origin, offset, count: idx.docs.length, vecsHash: ix.vecsHash };
  }
  return { index, books };
}

/** null when the book's files can merge; else the reason to skip it: 'version', 'mismatch', or 'model'. */
export function checkBook(ix, lib) {
  if (lib?.v !== 1) return 'version';
  if (ix?.vecsHash !== lib.vecsHash || lib.docs?.length !== ix.docs?.length) return 'mismatch';
  if (ix.model !== MODEL) return 'model';
  return null;
}

const get = (fetchFn, url, as) => fetchFn(url).then((r) => {
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r[as]();
});
const file = (book, name) => `${book.origin}/data/search/${name}`;

/**
 * Fetch and merge the books of list ([{ id, title, origin }]). A book that does not load, or that checkBook
 * rejects, goes to missing (its title from the list) and the rest still merge.
 */
export async function loadBooks(list, { fetchFn = (...a) => fetch(...a) } = {}) {
  const results = await Promise.all(list.map(async (book) => {
    try {
      const [ix, vecs, lib] = await Promise.all([
        get(fetchFn, file(book, 'index.json'), 'json'),
        get(fetchFn, file(book, 'vecs.bin'), 'arrayBuffer'),
        get(fetchFn, file(book, 'library.json'), 'json'),
      ]);
      if (checkBook(ix, lib)) return { book, bad: true };
      const idx = loadIndex(ix, vecs); // throws when vecs.bin is not the one index.json names
      return { book, ix, vecs, lib, idx };
    } catch {
      return { book, bad: true };
    }
  }));
  const missing = results.filter((r) => r.bad).map((r) => r.book.title);
  const { index, books } = mergeBooks(results.filter((r) => !r.bad));
  return { index, books, missing };
}

/** The long excerpts of a book (one per doc), or null when excerpts.json is missing, fails to load, has another version, or is not the one built with its index. */
export async function loadExcerpts(book, { fetchFn = (...a) => fetch(...a) } = {}) {
  try {
    const ex = await get(fetchFn, file(book, 'excerpts.json'), 'json');
    return ex.v === 1 && ex.vecsHash === book.vecsHash ? ex.excerpts : null;
  } catch {
    return null;
  }
}

/** The meaning model, from this site (/model/). */
export async function loadModel({ fetchFn = (...a) => fetch(...a) } = {}) {
  const [meta, buf] = await Promise.all([
    get(fetchFn, `/model/${MODEL}.json`, 'json'),
    get(fetchFn, `/model/${MODEL}.bin`, 'arrayBuffer'),
  ]);
  return buildModel(meta, buf);
}

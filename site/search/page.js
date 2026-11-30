// The Library search page. The query lives in the hash (#q=...), so the browser never sends it to the server.
import { searchResults } from './core.js';
import { loadModel, loadBooks, loadExcerpts, searchAll } from './data.js';
import { openDrawer, setExcerpt } from './drawer.js';

/** The query in a hash like '#q=a%20b'. Bad percent-encoding gives the raw text. */
export function queryFromHash(hash) {
  const m = /^#q=(.*)$/.exec(hash || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** The hash that holds query q ('' for no query). */
export const hashFor = (q) => (q ? '#q=' + encodeURIComponent(q) : '');

if (typeof document !== 'undefined') start();

async function start() {
  const $ = (id) => document.getElementById(id);
  const input = $('q'), clearBtn = $('clear'), form = $('search-form'), status = $('status'), pills = $('filters');
  const words = $('words'), ideasLabel = $('ideas-label'), ideas = $('ideas');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let list = null; // books.json; null until it loads (a search tries again)
  let listing = null; // the promise of a load of books.json (null again when it fails)
  let filter = 'all';
  let model = null, data = null; // data: loadBooks() { index, books, missing, parts }
  let loading = null; // the promise of the first load (null again when it fails)
  let retrying = null; // the promise of a load of the missing books
  let runs = 0; // each run takes the next number; an await that comes back to an older number stops
  const excerpts = {}; // book id -> string[] | null | 'loading'
  const tries = {}; // book id -> how many times its excerpts were fetched
  let openDoc = null; // { id, n }: the book and the place in it of the doc in the drawer
  let reveal = false;
  let timer;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  const drawPills = () => {
    if (!list) return;
    pills.replaceChildren(...[{ id: 'all', title: 'All' }, ...list].map((b) => {
      const btn = el('button', 'pill', b.title);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(filter === b.id));
      btn.addEventListener('click', () => { filter = b.id; drawPills(); search(); });
      return btn;
    }));
  };

  const loadList = async () => {
    const r = await fetch('/search/books.json');
    if (!r.ok) throw new Error(r.status);
    list = await r.json();
    drawPills();
  };
  const getList = () => (listing ||= loadList().catch((e) => { listing = null; throw e; }));

  const row = ([d]) => {
    const doc = data.index.docs[d];
    const book = data.books[doc.book];
    const li = el('li', 'result');
    const btn = el('button', 'r-main');
    btn.type = 'button';
    btn.append(el('span', 'r-book', book.title), el('span', 'r-kind', doc.label || ''), el('span', 'r-title', doc.title), el('span', 'r-snip', doc.snippet || ''));
    btn.addEventListener('click', () => open(doc, btn));
    li.append(btn);
    return li;
  };

  // Excerpts that failed (null) are fetched once more when the reader opens a drawer of that book.
  const canRetry = (id) => excerpts[id] === null && (tries[id] || 0) < 2;

  const open = (doc, opener) => {
    const book = data.books[doc.book];
    const again = canRetry(doc.book);
    const ex = excerpts[doc.book];
    // openDoc is set after openDrawer(): opening one drawer over another closes the first, and its onClose clears openDoc.
    openDrawer({ doc, book, excerpt: Array.isArray(ex) ? ex[doc.n] : null, loading: ex === undefined || ex === 'loading' || again, opener, onClose: () => { openDoc = null; } });
    openDoc = { id: doc.book, n: doc.n };
    if (ex === undefined || again) fetchExcerpts(doc.book, again);
  };

  const fetchExcerpts = (id, again = false) => {
    if (!data.books[id] || (excerpts[id] !== undefined && !(again && canRetry(id)))) return;
    excerpts[id] = 'loading';
    tries[id] = (tries[id] || 0) + 1;
    loadExcerpts(data.books[id]).then((ex) => {
      excerpts[id] = ex;
      if (openDoc && openDoc.id === id) setExcerpt(ex ? ex[openDoc.n] : null);
    });
  };

  const load = () => (loading ||= (async () => {
    if (!list) await getList();
    const [m, b] = await Promise.all([model || loadModel(), loadBooks(list)]);
    model = m; data = b;
  })().catch((e) => { loading = null; throw e; }));

  // Load the books that did not load, and search again when one comes back (one retry at a time).
  const retry = () => {
    if (retrying || !data.missing.length) return;
    retrying = loadBooks(list, { have: data.parts, dim: model.dim }).then((b) => {
      retrying = null;
      if (b.missing.length >= data.missing.length) return;
      data = b;
      run({ again: false });
    }).catch(() => { retrying = null; }); // a failed retry may run again on the next search
  };

  const boxToTop = () => {
    const top = Math.max(globalThis.visualViewport?.offsetTop ?? 0, 0);
    const y = form.getBoundingClientRect().top - top - 8;
    if (y < 4) return;
    scrollBy({ top: y, behavior: reduced() ? 'auto' : 'smooth' });
  };

  // again: false for the run that follows a retry, so that run does not start one more.
  const run = async ({ again = true } = {}) => {
    const gen = ++runs;
    const q = input.value.trim();
    history.replaceState(null, '', hashFor(q) || location.pathname);
    clearBtn.hidden = !input.value;
    // Scroll only when the results show at once. A first search awaits the 7 MB load below; scrolling seconds
    // later would move a page the reader is already reading, so it does not scroll (as in the books).
    let scroll = reveal;
    reveal = false;
    words.replaceChildren(); ideas.replaceChildren();
    ideas.hidden = ideasLabel.hidden = true;
    if (!q) { status.textContent = ''; return; }
    let loaded = false;
    if (!data) {
      scroll = false;
      loaded = true;
      status.textContent = 'Loading search (about 7 MB, once)…';
      try { await load(); } catch {
        if (gen !== runs) return; // a newer or cleared search owns the status
        status.textContent = list ? 'Search could not load. Check the connection and try again.' : 'The book list could not load. Check the connection and try again.';
        return;
      }
      if (gen !== runs) return; // the reader typed on: a newer run owns the page
    }
    const shown = filter === 'all'
      ? searchAll(model, q, data.index, Object.keys(data.books))
      : searchResults(model, q, data.index, { filter: (d) => data.index.docs[d].book === filter });
    const exact = shown.filter(([, , e]) => e !== false);
    const close = shown.filter(([, , e]) => e === false);
    words.replaceChildren(...exact.map(row));
    ideas.replaceChildren(...close.map(row));
    ideas.hidden = ideasLabel.hidden = !close.length;
    const parts = [shown.length ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : 'No close matches.'];
    for (const t of data.missing) parts.push(`${t} could not load; searching the others.`);
    status.textContent = parts.join(' ');
    if (scroll && shown.length) boxToTop();
    for (const id of Object.keys(data.books)) fetchExcerpts(id);
    if (again && !loaded) retry();
  };
  const search = () => { reveal = true; run(); };

  clearBtn.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the focus (and the keyboard) in the box
  clearBtn.addEventListener('click', () => { clearTimeout(timer); input.value = ''; search(); input.focus(); });
  // Enter submits the form (one search per Enter); there is no keydown handler for it.
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); input.blur(); search(); });
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; clearTimeout(timer); timer = setTimeout(search, 160); });
  // The reader edits #q= in the address bar: the box and the results follow. (replaceState sends no hashchange.)
  addEventListener('hashchange', () => {
    const q = queryFromHash(location.hash);
    if (q === input.value.trim()) return;
    clearTimeout(timer);
    input.value = q;
    run();
  });

  const q0 = queryFromHash(location.hash);
  input.value = q0;
  clearBtn.hidden = !q0;
  if (q0) { reveal = false; run(); } else input.focus({ preventScroll: true });
  // The pills need the list at once. With a query in the hash, run() loads it and owns the status.
  if (!q0) getList().catch(() => { if (!input.value.trim()) status.textContent = 'The book list could not load. A search tries again.'; });
}

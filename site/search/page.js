// The Library search page. The query lives in the hash (#q=...), so the browser never sends it to the server.
import { searchResults, keywords, knowsAWord } from './core.js';
import { loadModel, loadBooks, loadExcerpts, searchAll } from './data.js';
import { routeDeep, deepSupported } from './deep.js';
import { searchAllDeep, loadDeepSearch, mergeDeep, DEEP_MB } from './deep-data.js';

/** localStorage: 'on' once the reader asked for chapter search; it then loads on its own. */
export const DEEP_KEY = 'search.deep';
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
  const deepCard = $('deep-card'), chaptersLabel = $('chapters-label');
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
  // Chapter search: 'off' (not asked for), 'loading', 'ready', 'failed'. deep: the ctx of searchAllDeep.
  let deep = null, deepState = 'off', deepNote = '', cardShown = false;
  const deepWanted = () => { try { return localStorage.getItem(DEEP_KEY) === 'on'; } catch { return false; } };
  const wantDeep = () => { try { localStorage.setItem(DEEP_KEY, 'on'); } catch { /* private mode: this visit only */ } };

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

  const drawCard = () => {
    deepCard.hidden = !cardShown;
    if (!cardShown) { deepCard.replaceChildren(); return; }
    if (deepState === 'loading') { deepCard.replaceChildren(el('p', 'muted small', deepNote)); return; }
    const failed = deepState === 'failed';
    const btn = el('button', 'pill', failed ? 'Try again' : 'Download');
    btn.type = 'button';
    btn.addEventListener('click', () => { wantDeep(); loadDeep(); });
    // The Library keeps no offline copy: the browser may keep the download in its cache, or fetch it again.
    deepCard.replaceChildren(el('p', 'small', failed ? 'Search by meaning could not load. Showing word matches.'
      : `Search by meaning finds the closest chapters. It downloads about ${DEEP_MB} MB, and runs on your device.`), btn);
  };
  const loadDeep = () => {
    if (!data || deepState === 'loading' || deepState === 'ready') return;
    deepState = 'loading';
    deepNote = 'Downloading search by meaning…';
    const mb = (n) => Math.round(n / 1e6);
    loadDeepSearch(data, { onBytes: (n, total) => { deepNote = `Downloading search by meaning: ${mb(n)} of ${mb(total)} MB`; drawCard(); } })
      .then((ctx) => { deep = ctx; deepState = 'ready'; run({ again: false }); })
      .catch(() => { deepState = 'failed'; run({ again: false }); });
    drawCard();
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
      // The offsets of the books moved: merge the chapter vectors again (a book loaded now has none: All stays on words).
      if (deep) deep.merged = mergeDeep(data.index, data.books, deep.deeps);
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
    ideas.hidden = ideasLabel.hidden = chaptersLabel.hidden = true;
    cardShown = false;
    drawCard();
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
    const book = filter === 'all' ? null : filter;
    let found = null;
    if (deep) {
      try { found = await searchAllDeep(model, q, data.index, data.books, deep, { book }); } catch { deep = null; deepState = 'failed'; }
      if (gen !== runs) return; // a newer run owns the page
    }
    if (found && found.mode !== 'static') {
      words.replaceChildren(...found.rows.map(row));
      if (!found.rows.length) words.replaceChildren(el('li', 'muted', 'Nothing close. Try other words, or fewer.'));
      chaptersLabel.hidden = !found.rows.length;
      const parts = [found.mode === 'empty' ? 'No close matches.' : `${found.rows.length} chapter${found.rows.length === 1 ? '' : 's'}`];
      for (const t of data.missing) parts.push(`${t} could not load; searching the others.`);
      status.textContent = parts.join(' ');
      if (scroll && found.rows.length) boxToTop();
      for (const id of Object.keys(data.books)) fetchExcerpts(id);
      if (again && !loaded) retry();
      return;
    }
    if (!deep && deepSupported() && routeDeep(q, data.index, { keywords, knowsAWord }, model)) {
      cardShown = true;
      if (deepState === 'off' && deepWanted()) loadDeep();
      drawCard();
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

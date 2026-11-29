// The Library search page. The query lives in the hash (#q=...), so the browser never sends it to the server.
import { searchResults } from './core.js';
import { loadModel, loadBooks, loadExcerpts } from './data.js';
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

  let list;
  try { list = await fetch('/search/books.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }); } catch {
    status.textContent = 'The book list could not load.';
    return;
  }
  let filter = 'all';
  let model = null, data = null; // data: { index, books, missing }
  let loading = null; // the promise of the first load
  const excerpts = {}; // book id -> string[] | null | 'loading'
  let openDoc = null; // { d, id }
  let reveal = false;
  let timer;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  const drawPills = () => {
    pills.replaceChildren(...[{ id: 'all', title: 'All' }, ...list].map((b) => {
      const btn = el('button', 'pill', b.title);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(filter === b.id));
      btn.addEventListener('click', () => { filter = b.id; drawPills(); search(); });
      return btn;
    }));
  };

  const row = ([d]) => {
    const doc = data.index.docs[d];
    const book = data.books[doc.book];
    const li = el('li', 'result');
    const btn = el('button', 'r-main');
    btn.type = 'button';
    btn.append(el('span', 'r-book', book.title), el('span', 'r-kind', doc.label || ''), el('span', 'r-title', doc.title), el('span', 'r-snip', doc.snippet || ''));
    btn.addEventListener('click', () => open(d, btn));
    li.append(btn);
    return li;
  };

  const open = (d, opener) => {
    const doc = data.index.docs[d];
    const book = data.books[doc.book];
    const ex = excerpts[doc.book];
    // openDoc is set after openDrawer(): opening one drawer over another closes the first, and its onClose clears openDoc.
    openDrawer({ doc, book, excerpt: Array.isArray(ex) ? ex[doc.n] : null, loading: ex === undefined || ex === 'loading', opener, onClose: () => { openDoc = null; } });
    openDoc = { d, id: doc.book };
    if (ex === undefined) fetchExcerpts(doc.book);
  };

  const fetchExcerpts = (id) => {
    if (excerpts[id] !== undefined || !data.books[id]) return;
    excerpts[id] = 'loading';
    loadExcerpts(data.books[id]).then((ex) => {
      excerpts[id] = ex;
      if (openDoc && openDoc.id === id) setExcerpt(ex ? ex[data.index.docs[openDoc.d].n] : null);
    });
  };

  const load = () => {
    status.textContent = 'Loading meaning search (about 4 MB, once)…';
    return (loading ||= Promise.all([loadModel(), loadBooks(list)]).then(([m, b]) => { model = m; data = b; }));
  };

  const boxToTop = () => {
    const top = Math.max(globalThis.visualViewport?.offsetTop ?? 0, 0);
    const y = form.getBoundingClientRect().top - top - 8;
    if (y < 4) return;
    scrollBy({ top: y, behavior: reduced() ? 'auto' : 'smooth' });
  };

  const run = async () => {
    const q = input.value.trim();
    history.replaceState(null, '', hashFor(q) || location.pathname);
    clearBtn.hidden = !input.value;
    // Scroll only when the results show at once. A first search awaits the 4 MB load below; scrolling seconds
    // later would move a page the reader is already reading, so it does not scroll (as in the books).
    let scroll = reveal;
    reveal = false;
    words.replaceChildren(); ideas.replaceChildren();
    ideas.hidden = ideasLabel.hidden = true;
    if (!q) { status.textContent = ''; return; }
    if (!data) {
      scroll = false;
      try { await load(); } catch { status.textContent = 'Search could not load. Check the connection and try again.'; loading = null; return; }
      if (input.value.trim() !== q) return; // the reader typed on: a newer run owns the page
    }
    const filt = filter === 'all' ? null : (d) => data.index.docs[d].book === filter;
    const shown = searchResults(model, q, data.index, { filter: filt });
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
  };
  const search = () => { reveal = true; run(); };

  clearBtn.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the focus (and the keyboard) in the box
  clearBtn.addEventListener('click', () => { clearTimeout(timer); input.value = ''; search(); input.focus(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); input.blur(); search(); });
  input.addEventListener('input', () => { clearBtn.hidden = !input.value; clearTimeout(timer); timer = setTimeout(search, 160); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); input.blur(); search(); } });

  drawPills();
  const q0 = queryFromHash(location.hash);
  input.value = q0;
  clearBtn.hidden = !q0;
  if (q0) { reveal = false; run(); } else input.focus({ preventScroll: true });
}

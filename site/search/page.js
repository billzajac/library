// The Library search page. The query lives in the hash (#q=...), so the browser never sends it to the server.
import { searchResults, keywords, knowsAWord } from './core.js';
import { loadModel, loadBooks, loadExcerpts, searchAll, quoteFirst } from './data.js';
import { routeDeep, deepSupported } from './deep.js';
import { searchAllDeep, loadDeepSearch, fillDeeps, deepCachedHttp, mergeDeep, routeCorpus, DEEP_MB } from './deep-data.js';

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
  // Chapter search: 'off' (not asked for, or no longer cached), 'loading', 'ready', 'failed', 'declined' (Not now),
  // 'unavailable' (no book serves vectors for this model, or the browser cannot run it). deep: the ctx of searchAllDeep.
  let deep = null, deepState = deepSupported() ? 'off' : 'unavailable', cardShown = false;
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

  // The card's parts stay for the whole page: its message is one live region, so a screen reader hears each change.
  const cardMsg = el('p', 'small');
  cardMsg.setAttribute('role', 'status');
  cardMsg.setAttribute('aria-live', 'polite');
  cardMsg.tabIndex = -1;
  const cardProgress = el('span', 'muted small');
  cardProgress.setAttribute('aria-hidden', 'true');
  const cardButton = el('button', 'pill deep-go');
  cardButton.type = 'button';
  cardButton.addEventListener('click', () => { wantDeep(); loadDeep({ focus: true }); });
  const cardLater = el('button', 'link-btn', 'Not now');
  cardLater.type = 'button';
  cardLater.addEventListener('click', () => { deepState = 'declined'; cardShown = false; drawCard(); input.focus(); });
  const cardActions = el('p', 'deep-actions');
  cardActions.append(cardButton, cardLater);
  deepCard.append(cardMsg, cardProgress, cardActions);
  const say = (text) => { if (cardMsg.textContent !== text) cardMsg.textContent = text; };
  const drawCard = () => {
    const show = cardShown && ['off', 'loading', 'failed'].includes(deepState);
    deepCard.hidden = !show;
    if (!show) return;
    cardProgress.hidden = deepState !== 'loading';
    cardActions.hidden = deepState === 'loading';
    if (deepState === 'loading') return;
    if (deepState === 'failed') { say('Chapter search could not load. Showing word matches.'); cardButton.textContent = 'Try again'; return; }
    // The Library keeps no offline copy: the browser may keep the download in its cache, or fetch it again.
    say(again ? `Chapter search needs to download again (about ${DEEP_MB} MB; Wi-Fi is best).`
      : `Chapter search finds the chapters closest to your question, in every book. It downloads about ${DEEP_MB} MB (Wi-Fi is best) and runs on your device.`);
    cardButton.textContent = `Download (${DEEP_MB} MB)`;
  };
  const loadDeep = ({ focus = false } = {}) => {
    if (!data || deepState === 'loading' || deepState === 'ready' || deepState === 'unavailable') return;
    deepState = 'loading';
    say('Downloading chapter search…');
    cardProgress.textContent = '';
    drawCard();
    if (focus) cardMsg.focus();
    loadDeepSearch(data, { onBytes: (n, total) => { cardProgress.textContent = ` ${Math.round((100 * n) / total)} %`; } })
      // Merge on the data as it is now: a retry may have loaded a book (and moved the offsets) during the download.
      .then((ctx) => fillDeeps(ctx, data))
      .then((ctx) => { deep = ctx; deepState = 'ready'; announced = false; run({ again: false }); })
      .catch((e) => {
        deepState = e?.code === 'deep-off' ? 'unavailable' : 'failed';
        drawCard();
        if (deepState === 'failed' && focus) cardButton.focus();
        run({ again: false });
      });
  };
  let again = false, announced = false;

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
      // The offsets of the books moved: merge again now (the search below uses it), then fetch the new books'
      // vectors and search once more.
      if (deep) {
        const ctx = deep;
        ctx.merged = mergeDeep(b.index, b.books, ctx.deeps);
        fillDeeps(ctx, b, { current: () => data === b }).then(() => { if (deep === ctx && data === b) run({ again: false }); }).catch(() => {});
      }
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
    history.replaceState(history.state, '', hashFor(q) || location.pathname); // keeps the trail (trail.js)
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
      const used = deep;
      let broke = false;
      try { found = await searchAllDeep(model, q, data.index, data.books, used, { book: data.books[book] ? book : null }); } catch { broke = true; }
      if (gen !== runs) return; // a newer run owns the page: it decides
      if (broke && deep === used) { deep = null; deepState = 'failed'; } // word search answers
    }
    if (found && found.mode !== 'static') {
      words.replaceChildren(...found.rows.map(row));
      if (!found.rows.length) words.replaceChildren(el('li', 'muted', 'Nothing close. Try other words, or fewer.'));
      chaptersLabel.hidden = !found.rows.length;
      const n = found.rows.length;
      // The first time, say why the list changed: these are chapters now, not single passages or notes.
      const parts = [!n ? 'No close matches.' : announced ? `The ${n} closest chapters.` : `Chapter search is on: the ${n} closest chapters.`];
      if (n) announced = true;
      for (const t of data.missing) parts.push(`${t} could not load; searching the others.`);
      status.textContent = parts.join(' ');
      if (scroll && found.rows.length) boxToTop();
      for (const id of Object.keys(data.books)) fetchExcerpts(id);
      if (again && !loaded) retry();
      return;
    }
    // A pill of a book that did not load searches nothing of its own: no offer there.
    if (!deep && (!book || data.books[book]) && routeDeep(q, routeCorpus(data.index, data.books, book || null), { keywords, knowsAWord }, model)) {
      cardShown = true;
      if (deepState === 'off' && deepWanted()) {
        // Asked for on an earlier visit: load it when the browser still holds it; else ask again before 37 MB.
        deepCachedHttp().then((cached) => { if (cached && deepState === 'off') loadDeep(); else { again = true; drawCard(); } });
      }
      drawCard();
    }
    const shown = filter === 'all'
      ? searchAll(model, q, data.index, Object.keys(data.books))
      : quoteFirst(q, data.index, searchResults(model, q, data.index, { filter: (d) => data.index.docs[d].book === filter }));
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

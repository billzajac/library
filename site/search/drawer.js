// The result drawer: a bottom sheet on a phone, a panel at the right on a wide screen. (CSS decides which.)
// drawerContent() is pure and tested; openDrawer() builds the DOM from it with textContent only.
import { blink } from '../trail.js';

/**
 * What the drawer shows for a doc of a book; excerpt is the long text, or null. loading is false when the
 * excerpts failed to load (null for good): the drawer then keeps the snippet and shows no loading note.
 */
export function drawerContent(doc, book, excerpt, loading = true) {
  return {
    kind: [book.title, doc.label].filter(Boolean).join(' · '),
    title: doc.title,
    context: doc.context || '',
    text: excerpt ?? doc.snippet ?? '',
    loading: excerpt == null && loading,
    href: `${book.origin}/${String(doc.href ?? '').replace(/^\//, '')}`, // one slash, also for a "/path" href
    linkText: `Read it in ${book.title} →`,
  };
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

let current = null; // { root, textEl, noteEl, onClose, opener, content, cleanup }

/** The excerpt arrived (text) or will not come (null): drop the loading note; with text, show it. */
export function setExcerpt(text) {
  if (!current) return;
  if (text != null) current.textEl.textContent = text;
  current.noteEl.hidden = true;
}

/** Close the open drawer, if any, and return focus to the row that opened it (not when another replaces it). */
export function closeDrawer({ replacing = false } = {}) {
  if (!current) return;
  const { root, scrim, opener, onClose, cleanup } = current;
  current = null;
  cleanup();
  root.remove();
  scrim.remove();
  document.querySelector('main')?.removeAttribute('inert');
  document.documentElement.classList.remove('drawer-open');
  if (!replacing && opener?.isConnected) { opener.focus({ preventScroll: true }); blink(opener); } // the row the reader came from
  onClose?.();
}

export function openDrawer({ doc, book, excerpt = null, loading = true, opener = document.activeElement, onClose }) {
  if (current) closeDrawer({ replacing: true });
  const c = drawerContent(doc, book, excerpt, loading);
  const scrim = el('div', 'drawer-scrim');
  const grab = el('div', 'drawer-grab');
  grab.setAttribute('aria-hidden', 'true');
  const close = el('button', 'drawer-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  const kind = el('span', 'eyebrow', c.kind);
  const title = el('h2', 'drawer-title', c.title);
  title.id = 'drawer-title';
  const head = el('header', 'drawer-head');
  const ttl = el('div', 'drawer-ttl');
  ttl.append(kind, title);
  head.append(ttl, close);
  const body = el('div', 'drawer-body');
  if (c.context) body.append(el('p', 'drawer-context', c.context));
  const textEl = el('p', 'drawer-text', c.text);
  textEl.setAttribute('aria-live', 'polite'); // the excerpt is read out when it arrives (setExcerpt), not the whole drawer
  const noteEl = el('p', 'drawer-note muted', 'Loading the full excerpt…');
  noteEl.hidden = !c.loading;
  const link = el('a', 'drawer-link', c.linkText);
  link.href = c.href;
  body.append(textEl, noteEl, link);
  const root = el('section', 'drawer');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'drawer-title');
  root.append(grab, head, body);
  document.body.append(scrim, root);
  document.querySelector('main')?.setAttribute('inert', '');
  document.documentElement.classList.add('drawer-open'); // the page under the scrim does not scroll

  const focusables = () => [...root.querySelectorAll('button, a[href]')].filter((n) => !n.hidden);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
    if (e.key !== 'Tab') return;
    const f = focusables();
    const first = f[0], last = f[f.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  scrim.addEventListener('click', closeDrawer);
  close.addEventListener('click', closeDrawer);

  // Pull down on the grab bar or the header to close (the phone sheet only; the panel has no transform).
  let startY = null, dy = 0;
  const phone = () => matchMedia('(max-width: 47.99rem)').matches;
  const onDown = (e) => { if (!phone() || e.target.closest('button')) return; startY = e.clientY; dy = 0; head.setPointerCapture?.(e.pointerId); };
  const onMove = (e) => {
    if (startY == null) return;
    dy = Math.max(0, e.clientY - startY);
    root.style.transform = `translateY(${dy}px)`;
  };
  const onUp = () => {
    if (startY == null) return;
    startY = null;
    if (dy > 90) closeDrawer(); else root.style.transform = '';
  };
  for (const t of [grab, head]) {
    t.addEventListener('pointerdown', onDown);
    t.addEventListener('pointermove', onMove);
    t.addEventListener('pointerup', onUp);
    t.addEventListener('pointercancel', onUp);
  }

  current = { root, scrim, textEl, noteEl, opener, onClose, cleanup: () => document.removeEventListener('keydown', onKey) };
  close.focus({ preventScroll: true });
}

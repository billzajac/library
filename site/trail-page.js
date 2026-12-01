// The Library's trail glue (trail.js is the same file as the reading apps'): a tapped link blinks; Back or
// Forward to a page brings the link the reader left by back to its place, and it blinks. A section link on the
// same page blinks the section's heading. The browser keeps the old page on screen until the new one paints,
// so a link goes at once. share.js loads this on every page.
import { startTrail, bringBack, findRecord, blink, focusQuiet, returnPlace } from '/trail.js';

startTrail({ view: 'main', bar: '[data-trail-bar]' }); // no sticky bar here

addEventListener('pageshow', (e) => {
  const nav = performance.getEntriesByType?.('navigation')?.[0];
  const t = returnPlace(history.state);
  if (!t || !(e.persisted || nav?.type === 'back_forward')) return;
  const root = document.querySelector('main') || document.body;
  if (e.persisted) { // from the back-forward cache: the browser kept the scroll
    const el = t.rec ? findRecord(root, t.rec) : null;
    if (el) { blink(el); focusQuiet(el); }
    return;
  }
  bringBack(t.rec, { root, y: t.y });
});

addEventListener('hashchange', () => {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; } // a malformed address
  const sec = id && document.getElementById(id);
  if (sec) blink(sec.querySelector('h2, h3') || sec);
});

// Share this page, and add the Library to the home screen. The same rules and words as the Tao and Yi Jing apps
// (tao-of-power app/js/share.js), without their tracking. Fills every element marked data-share.

const SITE = 'The Library · Tensor Group';

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}

/** The iPhone Share icon: a square with an arrow up. */
function shareIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ class: 'ios-share', viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const p = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ d: 'M8 9H6v12h12V9h-2M12 3v12M8 7l4-4 4 4', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
  svg.append(p);
  return svg;
}

function note(msg) {
  let t = document.querySelector('.lib-toast');
  if (!t) { t = el('div', { class: 'lib-toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(note.timer);
  note.timer = setTimeout(() => { t.hidden = true; }, 4000);
}

async function share() {
  const url = location.href.split('#')[0];
  const title = document.title || SITE;
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); note('Link copied.'); } catch { note(`Copy this link: ${url}`); }
}

// ---- Add to home screen --------------------------------------------------------------------------------------------
let deferred = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });

/** 'installed', 'prompt', 'ios-brave', 'ios', 'menu' (touch, no prompt), or 'hidden' (a computer without a prompt). */
function mode() {
  let standalone = false;
  try { standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch { /* old browser */ }
  if (standalone) return 'installed';
  if (deferred) return 'prompt';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return navigator.brave ? 'ios-brave' : 'ios'; // Brave on iPhone has no Add to Home Screen
  return matchMedia('(pointer: coarse)').matches ? 'menu' : 'hidden';
}

const b = (t) => el('b', { text: t });
const after = () => el('p', {}, 'The icon opens the Library. Each book has its own icon too: add ', el('a', { href: 'https://tao.tensor.group', text: 'the Tao Te Jing' }),
  ' and ', el('a', { href: 'https://yijing.tensor.group', text: 'the Yi Jing' }), ' the same way.');
function hint(m) {
  if (m === 'ios-brave') {
    return [el('p', { class: 'lead', text: 'Brave on iPhone can’t add pages to the Home Screen yet. Safari can:' }),
      el('ol', {}, el('li', {}, 'Tap Share ', shareIcon(), ' beside the address bar, then ', b('Open in Safari'), '.'),
        el('li', {}, 'In Safari, tap Share ', shareIcon(), ', then ', b('Add to Home Screen'), ', then ', b('Add'), '.')), after()];
  }
  if (m === 'ios') {
    return [el('p', { class: 'lead', text: 'On iPhone or iPad:' }),
      el('ol', {}, el('li', {}, 'Tap your browser’s Share button ', shareIcon(), ': at the bottom of the screen, beside the address bar, or in the ••• menu.'),
        el('li', {}, 'Tap ', b('Add to Home Screen'), ', then ', b('Add'), '.')), after()];
  }
  if (m === 'menu') return [el('p', {}, 'Open your browser menu (⋮), then tap ', b('Add to Home screen'), '.'), after()];
  return [];
}

function row() {
  const help = el('div', { class: 'lib-hint', hidden: true });
  const add = el('button', { type: 'button', class: 'lib-btn', 'aria-expanded': 'false', text: 'Add to Home Screen', onclick: async () => {
    const m = mode();
    if (m === 'prompt' && deferred) { const e = deferred; deferred = null; e.prompt(); await e.userChoice.catch(() => null); return; }
    if (help.hidden) help.replaceChildren(...hint(m));
    help.hidden = !help.hidden;
    add.setAttribute('aria-expanded', String(!help.hidden));
  } });
  const m = mode();
  add.hidden = m === 'installed' || m === 'hidden';
  return [el('div', { class: 'lib-row' }, el('button', { type: 'button', class: 'lib-btn', text: 'Share', onclick: share }), add), help];
}

const css = `
.lib-row { display: flex; flex-wrap: wrap; gap: .5rem; }
.lib-btn { appearance: none; font: inherit; font-size: 1rem; border: 1px solid var(--seal); background: transparent; color: var(--seal); padding: .45rem 1.2rem; border-radius: 999px; cursor: pointer; min-height: 44px; }
.lib-btn:hover { background: var(--paper-2); }
.lib-hint { max-width: 26rem; margin-top: .8rem; padding: .85rem 1.1rem; border: 1px solid var(--rule); border-radius: 12px; background: var(--paper-2); font-size: 1rem; color: var(--ink-2); display: grid; gap: .5rem; }
.lib-hint ol { margin: 0; padding-left: 1.3rem; display: grid; gap: .4rem; }
.lib-hint b { color: var(--ink); font-weight: 600; }
.lib-hint .ios-share { vertical-align: -3px; }
.lib-toast { position: fixed; left: 50%; bottom: max(1.2rem, env(safe-area-inset-bottom)); transform: translateX(-50%); background: var(--ink); color: var(--paper); padding: .5rem 1rem; border-radius: 999px; font-size: .95rem; z-index: 20; max-width: 90vw; }
`;
document.head.append(el('style', { text: css }));
for (const slot of document.querySelectorAll('[data-share]')) slot.replaceChildren(...row());

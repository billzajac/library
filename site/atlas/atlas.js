// The Atlas: map, time ribbon, layers, characters, readers, echoes, art. Data: data/atlas.json, built from the two
// apps by scripts/build-atlas.mjs. Text goes into the page through textContent only.
import { takeTap, blink, focusQuiet } from '/trail.js';
import { normText, shows, renderMed } from './atlas-med.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/** Make an element. attrs: on<event> functions become listeners, text sets textContent, false/null are skipped. */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  return dress(el, attrs, kids);
}
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  return dress(el, attrs, kids);
}
function dress(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const fill = (el, ...kids) => { el.replaceChildren(); dress(el, {}, kids); return el; };
const ext = (href, text, attrs = {}) => h('a', { href, text, rel: 'noopener noreferrer', ...attrs });
const zh = (t) => h('span', { lang: 'zh-Hant', text: t });
const TEXT_NAME = { tao: 'Tao Te Jing', yi: 'Yi Jing' };
const taoPassage = (n) => `https://tao.windupworkshop.com/#/p/${n}`;
const wiki = (slug) => `https://en.wikipedia.org/wiki/${slug}`;

// ---- Which text ----------------------------------------------------------------------------------------------------
function setupSwitch() {
  const btns = [...document.querySelectorAll('.switch button')];
  const set = (v, push) => {
    v = normText(v);
    document.body.dataset.text = v;
    // The skip link goes to the first map that shows: the Roman section when Meditations is chosen.
    document.getElementById('skip')?.setAttribute('href', v === 'med' ? '#rome' : '#where');
    for (const b of btns) b.setAttribute('aria-pressed', String(b.dataset.set === v));
    if (push) {
      const u = new URL(location.href);
      if (v === 'both') u.searchParams.delete('text'); else u.searchParams.set('text', v);
      history.replaceState(history.state, '', u);
    }
    document.dispatchEvent(new CustomEvent('textchange', { detail: v }));
  };
  for (const b of btns) b.addEventListener('click', () => set(b.dataset.set, true));
  set(new URL(location.href).searchParams.get('text') || 'both', false);
}
const currentText = () => document.body.dataset.text;
const visibleFor = (texts) => shows(texts.join(' '), currentText());

// ---- Map -----------------------------------------------------------------------------------------------------------
function mapView(m) {
  const k = Math.cos(m.lat0 * Math.PI / 180);
  const [W0, , , N0] = m.window;
  const xy = (lon, lat) => [(lon - W0) * k * m.scale, (N0 - lat) * m.scale];
  const cls = (p) => (p.ref ? 'ref' : p.texts.length > 1 ? 'both' : p.texts[0]);
  const texts = (p) => (p.ref ? 'tao yi' : p.texts.join(' '));
  const svg = s('svg', { viewBox: `0 0 ${m.width} ${m.height}`, role: 'group', 'aria-label': 'Map of the Yellow River and Yangtze region. Each place is a button.' },
    s('defs', {}, s('linearGradient', { id: 'both-fill' },
      s('stop', { offset: '50%', class: 'stop-tao' }), s('stop', { offset: '50%', class: 'stop-yi' }))),
    s('path', { d: m.land, class: 'map-land' }),
    m.rivers.map((r) => s('path', { d: r.d, class: 'map-river' })),
    m.riverLabels.map(([t, lon, lat]) => { const [x, y] = xy(lon, lat); return s('text', { x, y, class: 'map-river-label' }, t); }),
    m.places.map((p, i) => {
      const [x, y] = xy(p.lon, p.lat);
      const side = p.side;
      return s('g', { class: `map-pt ${cls(p)}`, 'data-i': i, 'data-texts': texts(p), role: 'button', tabindex: 0, 'aria-pressed': 'false', 'aria-label': `${p.name}: ${p.what}` },
        s('circle', { cx: x, cy: y, r: 24, class: 'map-hit' }),
        p.type === 'tomb' ? s('rect', { x: x - 8, y: y - 8, width: 16, height: 16, rx: 2, class: 'map-dot' }) : s('circle', { cx: x, cy: y, r: 8, class: 'map-dot' }),
        s('text', { x: side === 'left' ? x - 13 : side === 'right' ? x + 13 : x, y: side === 'above' ? y - 15 : side === 'below' ? y + 27 : y + 5,
          class: 'map-label', 'text-anchor': side === 'left' ? 'end' : side === 'right' ? 'start' : 'middle' }, p.name));
    }));
  const box = fill(document.getElementById('map'), svg);
  const detail = document.getElementById('map-detail');
  const key = fill(document.getElementById('map-key'), m.places.map((p, i) => h('li', { 'data-texts': texts(p) },
    h('button', { type: 'button', 'data-i': i, 'aria-pressed': 'false' },
      h('span', { class: `sym ${cls(p)}${p.type === 'tomb' ? ' tomb' : ''}`, 'aria-hidden': 'true' }), p.name))));
  let on = -1;
  const select = (i, from) => {
    on = on === i ? -1 : i;
    for (const g of svg.querySelectorAll('.map-pt')) { g.classList.toggle('on', Number(g.dataset.i) === on); g.setAttribute('aria-pressed', String(Number(g.dataset.i) === on)); }
    for (const b of key.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.i) === on));
    if (on < 0) { fill(detail, h('p', { class: 'muted', text: 'Choose a place.' })); return; }
    const p = m.places[on];
    const about = (p.ref ? [] : p.texts).map((t) => ext(t === 'tao' ? 'https://tao.windupworkshop.com/#/about?s=map' : 'https://yijing.windupworkshop.com/#/about?s=origins', `${TEXT_NAME[t]}: About`));
    fill(detail, h('span', { class: 'eyebrow', text: p.ref ? 'For reference' : p.texts.map((t) => TEXT_NAME[t]).join(' · ') + (p.type === 'tomb' ? ' · tomb' : '') }),
      h('h3', { text: p.name }), h('p', { text: `${p.what[0].toUpperCase()}${p.what.slice(1)}.` }),
      h('p', { class: 'small' }, about.flatMap((a, j) => (j ? [' · ', a] : [a]))));
    if (from === 'map' && innerWidth < 820) detail.scrollIntoView({ block: 'nearest', behavior: reduced.matches ? 'auto' : 'smooth' });
  };
  svg.addEventListener('click', (e) => { const g = e.target.closest('.map-pt'); if (g) select(Number(g.dataset.i), 'map'); });
  svg.addEventListener('keydown', (e) => {
    const g = e.target.closest('.map-pt');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(Number(g.dataset.i), 'map'); }
  });
  key.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) select(Number(b.dataset.i), 'list'); });
  document.addEventListener('textchange', () => { if (on >= 0 && !m.places[on].ref && !visibleFor(m.places[on].texts)) select(on); });
  return box;
}

// ---- Time ribbon and eras ------------------------------------------------------------------------------------------
const SHORT = { Republic: 'ROC', 'People’s Republic': 'PRC', Division: 'Division' };
function ribbonView(d, look) {
  const W = 1000, MIN = 34;
  const total = d.eras.reduce((t, e) => t + (e.span[1] - e.span[0]), 0);
  const per = (W - MIN * d.eras.length) / total;
  let x = 0;
  const box = d.eras.map((e) => { const w = MIN + (e.span[1] - e.span[0]) * per; const r = { x, w }; x += w; return r; });
  const yearX = (i, y) => { const e = d.eras[i]; const f = (y - e.span[0]) / (e.span[1] - e.span[0]); return box[i].x + Math.min(.92, Math.max(.08, f)) * box[i].w; };
  const svg = s('svg', { viewBox: `0 0 ${W} 86`, role: 'group', 'aria-label': 'The ages of China, from the Shang to today. Each age is a button.' },
    d.eras.map((e, i) => s('g', { class: 'rb-era', 'data-i': i, role: 'button', tabindex: 0, 'aria-label': `${e.name}, ${e.dates}` },
      s('rect', { class: 'band', x: box[i].x, y: 20, width: box[i].w, height: 34, rx: 3 }),
      s('text', { x: box[i].x + box[i].w / 2, y: 41, 'text-anchor': 'middle' }, box[i].w < 60 ? (SHORT[e.name] || e.name) : e.name))),
    // A red mark above an age with Tao Te Jing history; a blue mark below for each Yi Jing event, at its year.
    d.eras.map((e, i) => (e.tao.length ? s('g', { 'data-texts': 'tao' }, s('circle', { class: 'rb-tick tao', cx: box[i].x + box[i].w / 2, cy: 10, r: 5 })) : null)),
    d.yiEvents.map((ev) => { const i = d.eras.findIndex((e) => e.name === ev.era); return i < 0 ? null : s('g', { 'data-texts': 'yi' }, s('circle', { class: 'rb-tick yi', cx: yearX(i, ev.year), cy: 64, r: 4 })); }),
    [[0, '1600 BCE'], [d.eras.length - 1, 'today']].map(([i, t]) => s('text', { class: 'rb-axis', x: i ? W - 2 : 2, y: 84, 'text-anchor': i ? 'end' : 'start' }, t)));
  fill(document.getElementById('ribbon'), svg);
  const panel = document.getElementById('era');
  const live = document.getElementById('era-live');
  const prev = document.getElementById('era-prev'), next = document.getElementById('era-next');
  let cur = 1;
  const show = (i, focus, announce = true) => {
    cur = Math.max(0, Math.min(d.eras.length - 1, i));
    prev.disabled = cur === 0;
    next.disabled = cur === d.eras.length - 1;
    const e = d.eras[cur];
    svg.querySelectorAll('.rb-era').forEach((g, k) => { g.classList.toggle('on', k === cur); g.setAttribute('aria-pressed', String(k === cur)); });
    const g = svg.querySelector(`.rb-era[data-i="${cur}"]`);
    if (focus) g.focus();
    const sc = svg.parentElement, r = g.getBoundingClientRect(), pr = sc.getBoundingClientRect();
    if (r.left < pr.left || r.right > pr.right) sc.scrollBy({ left: r.left - pr.left - (pr.width - r.width) / 2, behavior: reduced.matches ? 'auto' : 'smooth' });
    if (announce) live.textContent = `${e.name}, ${e.dates}`;
    const events = d.yiEvents.filter((ev) => ev.era === e.name);
    const art = e.art.map((id) => d.art.find((a) => a.id === id)).filter(Boolean);
    fill(panel,
      h('div', { class: 'era-head' }, h('h3', { text: e.name }), h('span', { class: 'muted', text: e.dates })),
      h('p', { class: 'era-note', text: e.note }),
      // The Han card spans the reign of Marcus: one line, shown under All only (#rome is hidden for Tao and Yi).
      e.span[0] <= 161 && e.span[1] >= 180 ? h('p', { class: 'era-med', 'data-texts': 'med' }, 'Meanwhile in Rome: Marcus Aurelius, 161–180. ', h('a', { href: '#rome', text: 'Two empires, one century' })) : null,
      e.area ? h('div', { class: 'era-area' }, h('div', { class: 'era-bar', role: 'img', 'aria-label': `Peak area about ${e.area} million square kilometres` }, bar(e.area / 15)),
        h('span', { text: `≈ ${e.area} million km² at its peak (rough estimates; others differ)` })) : null,
      art.length ? h('div', { class: 'thumbs', 'data-texts': 'tao' }, art.map((a) => thumb(a, () => look.open(a, art)))) : null,
      h('div', { class: 'era-cols' },
        h('div', { class: 'era-col tao', 'data-texts': 'tao' }, h('h4', { text: 'The Tao Te Jing in this age' }),
          e.tao.length ? e.tao.map((t) => h('div', { class: 'era-item' }, h('b', { text: t.label }), h('p', { text: t.text })))
            : h('p', { class: 'era-empty', text: cur === 0 ? 'The Tao Te Jing had not yet been written.' : 'The Atlas has no entry for this book in this period.' })),
        h('div', { class: 'era-col yi', 'data-texts': 'yi' }, h('h4', { text: 'The Yi Jing in this age' }),
          events.length ? events.map((ev) => {
            const ph = ev.photo && d.art.find((a) => a.id === ev.photo);
            return h('div', { class: 'era-item' }, h('span', { class: 'when', text: ev.when }), h('b', { text: ev.book }), h('p', { text: ev.more }),
              ph ? h('div', { class: 'thumbs' }, thumb(ph, () => look.open(ph, [ph]))) : null);
          }) : h('p', { class: 'era-empty', text: 'The Atlas has no entry for this book in this period.' })),
        events.length ? h('div', { class: 'era-col world', 'data-texts': 'yi' }, h('h4', { text: 'Elsewhere in the world' }),
          events.map((ev) => h('div', { class: 'era-item' }, h('span', { class: 'when', text: ev.when }), h('p', { text: ev.world })))) : null));
  };
  svg.addEventListener('click', (e) => { const g = e.target.closest('.rb-era'); if (g) show(Number(g.dataset.i)); });
  svg.addEventListener('keydown', (e) => {
    const g = e.target.closest('.rb-era');
    if (!g) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(Number(g.dataset.i)); }
    // Step from the age that has focus, which Tab may have moved away from the selected one.
    if (e.key === 'ArrowRight') { e.preventDefault(); show(Number(g.dataset.i) + 1, true); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(Number(g.dataset.i) - 1, true); }
  });
  prev.addEventListener('click', () => show(cur - 1));
  next.addEventListener('click', () => show(cur + 1));
  show(1, false, false);
}
function bar(frac) { const el = h('span'); el.style.width = `${Math.max(2, Math.round(frac * 100))}%`; return el; }
function thumb(a, onclick) {
  return h('button', { type: 'button', class: 'thumb', 'aria-label': `Look closer: ${a.title}`, onclick },
    h('img', { src: a.thumb, alt: a.alt, loading: 'lazy', decoding: 'async' }));
}

// ---- Characters ----------------------------------------------------------------------------------------------------
const SCRIPTS = [['oracle', 'Oracle bone', 'Shang'], ['bronze', 'Bronze', 'Zhou'], ['seal', 'Seal', 'Qin'], ['brush', 'Brush', 'today']];
const strokeCache = new Map();
async function strokesOf(c) {
  if (!c.strokes) return null;
  if (!strokeCache.has(c.c)) {
    // A failed fetch is not kept, so the next tap tries again.
    strokeCache.set(c.c, fetch(c.strokes).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(() => { strokeCache.delete(c.c); return null; }));
  }
  return strokeCache.get(c.c);
}
/** Write a character stroke by stroke (Make Me a Hanzi: 1024 box, y up; each stroke clipped to its outline). */
function brushSvg(data, label) {
  const svg = s('svg', { viewBox: '0 0 1024 1024', role: 'img', 'aria-label': label });
  const g = s('g', { transform: 'scale(1,-1) translate(0,-900)' });
  const uid = Math.random().toString(36).slice(2, 8);
  data.strokes.forEach((d, i) => g.append(s('path', { d, class: 'brush-ghost' })));
  const paths = data.strokes.map((d, i) => {
    const id = `cl-${uid}-${i}`;
    g.append(s('clipPath', { id }, s('path', { d })));
    const pts = data.medians[i];
    const p = s('path', { d: `M ${pts.map(([x, y]) => `${x} ${y}`).join(' L ')}`, class: 'brush-path', 'clip-path': `url(#${id})` });
    g.append(p);
    return p;
  });
  svg.append(g);
  let run = 0;
  svg.play = async () => {
    const me = ++run;
    for (const p of paths) { const L = p.getTotalLength() + 140; p.style.strokeDasharray = `${L} ${L}`; p.style.strokeDashoffset = reduced.matches ? '0' : String(L); }
    if (reduced.matches) return;
    for (const p of paths) {
      if (me !== run || !svg.isConnected) return;
      const L = parseFloat(p.style.strokeDasharray);
      const ms = Math.round(220 + (L / 1024) * 600);
      await p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: ms, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {});
      p.style.strokeDashoffset = '0';
      await new Promise((r) => setTimeout(r, 90));
    }
  };
  return svg;
}
function charsView(d) {
  const root = document.getElementById('chars');
  const pick = h('div', { class: 'char-pick', role: 'group', 'aria-label': 'Choose a character' });
  const view = h('div', { class: 'char-view' });
  fill(root, pick, view);
  let cur = null, stage = 'brush', timer = 0;
  const forms = (c) => Object.fromEntries((c.forms || []).map((f) => [f.script, f]));
  const showStage = async (c, st) => {
    stage = st;
    const f = forms(c);
    const boxEl = view.querySelector('.stage-box');
    view.querySelectorAll('.stages button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === st)));
    const src = view.querySelector('.stage-src');
    const ff = f[st];
    fill(src, st === 'brush' ? 'Regular script, written by brush. ' : '', ff ? ext(ff.source, 'Source of this drawing') : null);
    if (st === 'brush') {
      const data = await strokesOf(c);
      if (cur !== c || stage !== st) return;
      if (!data) { fill(boxEl, h('span', { lang: 'zh-Hant', class: 'big-han', role: 'img', 'aria-label': `The character ${c.c}`, text: c.c })); return; }
      const svg = brushSvg(data, `The character ${c.c}, written by brush, stroke by stroke`);
      fill(boxEl, svg);
      svg.play();
    } else {
      fill(boxEl, h('img', { src: ff.file, alt: `${ff.of} in ${st === 'oracle' ? 'oracle-bone' : st} script` }),
        ff.of !== c.c ? h('span', { class: 'stage-note', text: `${ff.of}, the sound part of ${c.c}` }) : null);
    }
  };
  const playHistory = (c) => {
    clearTimeout(timer);
    const f = forms(c);
    const seq = SCRIPTS.map(([k]) => k).filter((k) => k === 'brush' || f[k]);
    let i = 0;
    const step = () => { if (cur !== c) return; showStage(c, seq[i]); i++; if (i < seq.length) timer = setTimeout(step, reduced.matches ? 400 : 1300); };
    step();
  };
  const select = (c) => {
    cur = c;
    clearTimeout(timer);
    pick.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === c.c)));
    const f = forms(c);
    const stages = h('div', { class: 'stages', role: 'group', 'aria-label': 'Script' }, SCRIPTS.map(([k, name, age]) =>
      h('button', { type: 'button', 'data-s': k, disabled: k !== 'brush' && !f[k], 'aria-pressed': 'false', onclick: () => { clearTimeout(timer); showStage(c, k); } },
        name, h('small', { text: age }))));
    const py = (c.py || []).join(', ');
    fill(view,
      h('div', { class: 'stage' }, h('div', { class: 'stage-box' }), stages,
        h('button', { type: 'button', class: 'btn quiet', onclick: () => playHistory(c) }, 'Play its history'),
        h('p', { class: 'small muted stage-src' })),
      h('div', { class: 'char-info' },
        h('div', { class: 'big' }, zh(c.c), py ? h('span', { class: 'py', text: py }) : null, h('span', { class: 'muted', text: c.def })),
        c.parts.length ? [h('h4', { text: 'Its parts' }), h('div', { class: 'parts' }, c.parts.map((p) => h('div', { class: 'part' }, zh(p.c), h('span', { text: p.m }))))] : null,
        c.shuowen ? [h('h4', { text: 'The Shuowen, c. 100 CE' }), h('div', { class: 'shuowen' }, h('p', { lang: 'zh-Hant', class: 'zh', text: c.shuowen }), h('p', { text: c.shuowenEn }))] : null,
        c.steps ? [h('h4', { text: 'Three readings of 易' }), h('ol', { class: 'steps' }, c.steps.map((st) => h('li', {}, h('b', { text: st.title }), h('span', { text: st.text }))))] : null,
        c.story ? [h('h4', { text: 'Its story' }), h('p', { text: c.story })] : null,
        c.gap ? [h('h4', { text: 'What English changes' }), h('p', { text: c.gap })] : null,
        h('p', { class: 'small' }, c.text === 'yi'
          ? ext('https://yijing.windupworkshop.com/#/about?s=story', 'More in the Yi Jing app')
          : ext('https://tao.windupworkshop.com/#/about?s=name', 'More in the Tao Te Jing app'))));
    showStage(c, 'brush');
  };
  for (const c of d.chars) {
    pick.append(h('button', { type: 'button', 'data-c': c.c, 'data-texts': c.text, class: c.text, lang: 'zh-Hant', 'aria-pressed': 'false',
      'aria-label': `${c.c}${c.py?.length ? ` ${c.py[0]}` : ''}: ${c.def}`, text: c.c, onclick: () => select(c) }));
  }
  const firstVisible = () => d.chars.find((c) => visibleFor([c.text])) || d.chars[0];
  // A character of the other book hides with the switch; show one of this book's instead.
  document.addEventListener('textchange', () => { if (cur && !visibleFor([cur.text])) select(firstVisible()); });
  select(firstVisible());
}

// ---- Readers -------------------------------------------------------------------------------------------------------
// Readers of the Tao Te Jing, in the words of the app's About page (timeline and "Who wrote it?"). Le Guin's line
// comes from the app's echoes (data/culture.json, "She Unnames Them"). Keep these in step with those sources.
const TAO_READERS = [
  { zh: '老', name: 'Laozi', dates: 'legend', wiki: 'Laozi', story: '“The Old Master.” Sima Qian says he was Li Er, who kept the archives at the Zhou court and wrote the book at the pass. Nobody knows.' },
  { zh: '遷', name: 'Sima Qian', dates: 'c. 94 BCE', wiki: 'Sima_Qian', story: 'The historian whose Records of the Grand Historian hold the oldest life of Laozi. He named two other men who might be Laozi, and was not sure himself.' },
  { zh: '韓', name: 'Han Fei', dates: 'Warring States', wiki: 'Han_Fei', story: 'The oldest surviving commentary, on selected passages, is kept in the Han Feizi, a book credited to the philosopher Han Fei. It reads the text as advice on how to rule, and parts of it as advice on care of the self.' },
  { zh: '竇', name: 'Empress Dowager Dou', dates: 'early Han', wiki: 'Empress_Dou_(Wen)', story: 'Sima Qian says she made the emperor, the crown prince, and her own clan read the Yellow Emperor and the Laozi. Early Han rule under “Huang-Lao” thought: light taxes, few laws.' },
  { zh: '河', name: 'Heshang Gong', dates: 'Han, by tradition', wiki: 'Heshang_Gong', story: 'A commentary credited to a legendary “Old Man by the River” reads the text on two levels: how to govern a state, and how to nourish the body for a long life.' },
  { zh: '師', name: 'The Celestial Masters', dates: '2nd c. CE', wiki: 'Way_of_the_Celestial_Masters', story: 'The first organized Daoist religion. They recited the text as scripture, after Laozi had become a god.' },
  { zh: '弼', name: 'Wang Bi', dates: '226–249', wiki: 'Wang_Bi', texts: 'tao yi', story: 'He died at 23. His commentary made the Tao Te Jing a work of philosophy about being and non-being; his reading of the Yi Jing set aside the number codes and read each hexagram as a situation.' },
  { zh: '玄', name: 'Emperor Xuanzong', dates: 'Tang', wiki: 'Emperor_Xuanzong_of_Tang', story: 'The ruling Li family claimed Laozi as its ancestor. Xuanzong wrote his own commentary and ordered every household to keep a copy.' },
  { zh: '明', name: 'Zhu Yuanzhang', dates: 'Ming founder', wiki: 'Hongwu_Emperor', story: 'He rose from poverty to rule all China, and wrote a commentary on the Laozi.' },
  { zh: '儒', name: 'Stanislas Julien', dates: '1842', wiki: 'Stanislas_Julien', story: 'He published a full French translation in 1842.' },
  { zh: '托', name: 'Leo Tolstoy', dates: '1890s', wiki: 'Leo_Tolstoy', story: 'He read it closely and helped with a Russian version.' },
  { zh: '布', name: 'Bertolt Brecht', dates: '20th c.', wiki: 'Bertolt_Brecht', story: 'He wrote a poem about the customs officer at the pass who asked Laozi to write.' },
  { zh: '海', name: 'Martin Heidegger', dates: '1946', wiki: 'Martin_Heidegger', story: 'He worked on a German translation with the Chinese scholar Paul Shih-yi Hsiao.' },
  { zh: '勒', name: 'Ursula K. Le Guin', dates: 'our time', wiki: 'Ursula_K._Le_Guin', story: 'Several of her stories are among the echoes below. She later made her own English version of the book.' },
];
const YI_WIKI = { fuxi: 'Fuxi', kingwen: 'King_Wen_of_Zhou', confucius: 'Confucius', wangbi: 'Wang_Bi', shaoyong: 'Shao_Yong', zhuxi: 'Zhu_Xi',
  leibniz: 'Gottfried_Wilhelm_Leibniz', legge: 'James_Legge', wilhelm: 'Richard_Wilhelm_(sinologist)', jung: 'Carl_Jung', cage: 'John_Cage', dick: 'Philip_K._Dick' };
function readersView(d) {
  const yi = d.people.filter((p) => p.id !== 'wangbi').map((p) => ({ ...p, texts: p.id === 'legge' || p.id === 'confucius' ? 'tao yi' : 'yi', wiki: YI_WIKI[p.id] }));
  // Legge translated both books; Confucius met Laozi in the story. One card each.
  const legge = yi.find((p) => p.id === 'legge');
  if (legge) legge.story += ' He published his English Tao Te Jing in 1891; the Tao app shows it for comparison.';
  const conf = yi.find((p) => p.id === 'confucius');
  if (conf) conf.story += ' Sima Qian tells a story in which Confucius visits Laozi to ask about ritual. Afterward, Confucius compares Laozi to a dragon.';
  const all = [...TAO_READERS.map((r) => ({ ...r, texts: r.texts || 'tao' })), ...yi];
  // Named ages first ("20th c." is not year 20); then a year in the dates, negative for BCE; a legend comes first.
  const order = (r) => {
    if (r.dates === 'legend') return -5000;
    if (ERA_ORDER[r.dates] != null) return ERA_ORDER[r.dates];
    const n = Number(String(r.dates).match(/(\d+)/)?.[1] || 0);
    return /BCE/.test(r.dates) ? -n : n;
  };
  all.sort((a, b) => order(a) - order(b));
  fill(document.getElementById('reader-list'), all.map((r) => {
    const cls = r.texts.includes(' ') ? 'tao' : r.texts;
    return h('details', { class: `reader ${cls}`, 'data-texts': r.texts },
      h('summary', {}, h('span', { class: 'av', 'aria-hidden': 'true' }, r.face ? h('img', { src: r.face, alt: '', loading: 'lazy' }) : h('span', { lang: 'zh-Hant', text: r.zh })),
        h('span', { class: 'nm', text: r.name }), h('span', { class: 'dt', text: `${r.dates} · ${r.texts.split(' ').map((t) => TEXT_NAME[t]).join(', ')}` })),
      h('p', { class: 'st' }, r.story, ' ', r.wiki ? ext(wiki(r.wiki), 'Wikipedia') : null));
  }));
}
const ERA_ORDER = { 'Warring States': -350, 'early Han': -180, 'Han, by tradition': 100, '2nd c. CE': 150, 'Tang': 700, 'Ming founder': 1368, '1890s': 1890, '20th c.': 1930, 'our time': 1990 };

// ---- Echoes --------------------------------------------------------------------------------------------------------
const KIND = { film: 'Film', novel: 'Novel', song: 'Song', tv: 'TV', book: 'Book', poem: 'Poem', 'short-story': 'Short story', game: 'Game',
  anime: 'Anime', manga: 'Manga', episode: 'Episode', ad: 'Advert', music: 'Music', album: 'Album' };
function echoesView(d) {
  const list = document.getElementById('echo-list'), more = document.getElementById('echo-more'), count = document.getElementById('echo-count');
  const q = document.getElementById('echo-q'), kinds = document.getElementById('echo-kinds');
  const counts = {};
  for (const w of d.works) counts[w.kind] = (counts[w.kind] || 0) + 1;
  let kind = 'all', limit = 24;
  const chip = (k, label, n) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': String(k === kind), onclick: () => { kind = k; limit = 24; render(); } }, label, h('small', { text: String(n) }));
  fill(kinds, chip('all', 'All', d.works.length), Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => chip(k, KIND[k] || k, n)));
  const render = () => {
    kinds.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === kind)));
    const needle = q.value.trim().toLowerCase();
    const hits = d.works.filter((w) => (kind === 'all' || w.kind === kind) && (!needle || `${w.title} ${w.creator}`.toLowerCase().includes(needle)));
    count.textContent = `${hits.length} ${hits.length === 1 ? 'work' : 'works'}${needle ? ` matching “${q.value.trim()}”` : ''}, oldest first.`;
    const open = new Set([...list.querySelectorAll('details[open]')].map((x) => x.dataset.key));
    fill(list, hits.slice(0, limit).map((w) => h('li', { class: 'echo', 'data-id': w.id, tabindex: -1 },
      h('div', { class: 'meta' }, h('span', { text: KIND[w.kind] || w.kind }), w.year != null ? h('span', { text: String(w.year) }) : null,
        w.notes.every((n) => n.contrast) ? h('span', { class: 'contrast', text: 'says the opposite' }) : null),
      h('h3', { text: w.title }), h('p', { class: 'by', text: w.creator }),
      // One reason per passage: a work can echo one passage and say the opposite of another.
      w.notes.map((n) => h('details', { 'data-key': `${w.id}:${n.passage}`, open: open.has(`${w.id}:${n.passage}`) },
        h('summary', { text: w.notes.length > 1 ? `How it ${n.contrast ? 'answers' : 'echoes'} passage ${n.passage}` : `How it ${n.contrast ? 'answers' : 'echoes'} the book` }),
        n.contrast ? h('p', { class: 'small muted', text: 'It says the opposite of the passage.' }) : null,
        h('p', { text: n.why }))),
      h('p', { class: 'links' }, w.link ? ext(w.link, 'About the work ↗') : null,
        w.notes.map((n) => ext(taoPassage(n.passage), `Passage ${n.passage}`))))));
    more.hidden = hits.length <= limit;
  };
  q.addEventListener('input', () => { limit = 24; render(); });
  more.addEventListener('click', () => {
    const was = list.children.length;
    limit += 48;
    render();
    list.children[was]?.focus(); // keep the keyboard where the new cards start
  });
  render();
}

// ---- Art and the picture viewer ------------------------------------------------------------------------------------
function lookView() {
  const dlg = document.getElementById('look'), body = document.getElementById('look-body');
  let list = [], i = 0;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };
  const SOURCE = { 'commons.wikimedia.org': 'Source on Wikimedia Commons', 'clevelandart.org': 'Source: Cleveland Museum of Art open access',
    'artic.edu': 'Source: Art Institute of Chicago open access' };
  const step = (by) => { i = (i + by + list.length) % list.length; show(by > 0 ? 'next' : 'prev'); };
  const show = (focusDir) => {
    const a = list[i];
    fill(body, h('div', { class: 'look' },
      h('div', { class: 'look-img' }, h('img', { src: a.src, alt: a.alt })),
      h('div', { class: 'look-text' },
        h('span', { class: 'eyebrow', text: TEXT_NAME[a.text] }),
        h('h3', { id: 'look-title', text: a.title }), a.titleZh ? h('p', { lang: 'zh-Hant', class: 'zh', text: a.titleZh }) : null,
        h('p', { text: [a.artist, a.date].filter(Boolean).join(', ') }),
        a.collection ? h('p', { class: 'muted', text: a.collection }) : null,
        a.why ? h('p', { text: a.why }) : null,
        a.passages?.length ? h('p', { class: 'small' }, 'In the Tao Te Jing app with ', a.passages.slice(0, 6).flatMap((n, j) => [j ? ', ' : '', ext(taoPassage(n), `passage ${n}`)]), '.') : null,
        h('p', { class: 'small muted' }, `${a.license}. `, ext(a.source, SOURCE[host(a.source)] || `Source: ${host(a.source)}`)),
        list.length > 1 ? h('div', { class: 'look-nav' },
          h('button', { type: 'button', class: 'btn quiet', 'data-dir': 'prev', onclick: () => step(-1) }, '‹ Previous'),
          h('button', { type: 'button', class: 'btn quiet', 'data-dir': 'next', onclick: () => step(1) }, 'Next ›')) : null)));
    // The buttons were just rebuilt: put focus back on the one the reader used, so Enter keeps stepping.
    if (focusDir) body.querySelector(`.look-nav button[data-dir="${focusDir}"]`)?.focus();
  };
  dlg.addEventListener('keydown', (e) => {
    if (list.length < 2) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  // The picture that opened the viewer has focus and blinks when it closes (trail.js), even after Next.
  let opener = null;
  dlg.addEventListener('close', () => { if (opener?.isConnected) { focusQuiet(opener); blink(opener); } opener = null; });
  return { open(a, among) {
    if (!dlg.open) opener = takeTap()?.el || document.activeElement;
    list = among?.length ? among : [a]; i = Math.max(0, list.indexOf(a)); show(); if (!dlg.open) dlg.showModal();
  } };
}
function galleryView(d, look) {
  const g = document.getElementById('gallery');
  fill(g, d.art.map((a) => h('button', { type: 'button', class: 'g-item', 'data-texts': a.text, 'data-id': a.id,
    onclick: () => look.open(a, d.art.filter((x) => visibleFor([x.text]))) },
  h('img', { src: a.thumb, alt: a.alt, loading: 'lazy', decoding: 'async' }),
  h('span', {}, a.title, h('small', { text: [a.artist, a.date].filter(Boolean).join(' · ') })))));
}

// ---- Start ---------------------------------------------------------------------------------------------------------
setupSwitch();
const d = await fetch('data/atlas.json').then((r) => { if (!r.ok) throw new Error(`data/atlas.json: ${r.status}`); return r.json(); })
  .catch((err) => {
    for (const id of ['map', 'rome-map', 'chars']) fill(document.getElementById(id), h('p', { class: 'muted small', text: 'The interactive parts could not load. Reload the page to try again.' }));
    throw err;
  });
const look = lookView();
mapView(d.map);
ribbonView(d, look);
charsView(d);
readersView(d);
echoesView(d);
galleryView(d, look);
if (d.med) renderMed(d.med, { h, s, fill });
document.getElementById('built').textContent = `Data built ${d.built}.`;

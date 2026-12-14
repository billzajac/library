// The Atlas, Meditations part: the pure helpers (text toggle, map projection, fan-out of close points, events by
// place) and the section renderer. No absolute imports, so Node can import this file in tests; atlas.js passes in
// its h(), s() and fill() helpers. Text goes into the page through textContent only.

const STATES = ['both', 'tao', 'yi', 'med'];

/** The text state for a value from the URL or a button: one of both, tao, yi, med. `both` is the state for All. */
export const normText = (v) => (STATES.includes(v) ? v : 'both');

/** Whether a block marked `data-texts="<texts>"` shows in `state`. No marks: every state. `both` shows everything. */
export const shows = (texts, state) => !texts || state === 'both' || texts.split(/\s+/).includes(state);

const APP = 'https://meditations.windupworkshop.com/';
const WORLD_LINK = `${APP}#/world`;

// ---- The map: projection, fan-out of close points, the nearest point ------------------------------------------------
/** [x, y] in map units of lon, lat in a view (the viewBox is view.w × view.h; the projection of the Meditations app's map). */
export function project(v, lon, lat) {
  const [W, , , N] = v.window;
  return [(lon - W) * Math.cos((v.lat0 * Math.PI) / 180) * v.scale, (N - lat) * v.scale];
}
/** Whether a place is inside a view's window [W, E, S, N] (the app's `inside`). */
export const inView = (v, p) => p.lon > v.window[0] && p.lon < v.window[1] && p.lat > v.window[2] && p.lat < v.window[3];
/** The places of a view's key: the named places inside the window, in the data's order. */
export const keyFor = (med, viewId) => med.places.filter((p) => inView(med.views[viewId], p));

/** Map units between two dot centres: a dot radius and its edge, and the selected ring and its edge (the app's DOT_GAP). */
export const SEP = 34;
/** A tap reaches the nearest point within 22 CSS px; this is that distance in map units, from the SVG's rendered width. */
export const reachFor = (viewW, cssWidth) => (22 * viewW) / (cssWidth > 0 ? cssWidth : 343);

/** The id of the point nearest x, y within reach, or null. pts: [[id, x, y]]. Copied from the Meditations app,
 *  app/js/views/about-map.js `nearest` (marcus commit fcb68f5). A test checks both give the same output. */
export function nearest(pts, x, y, reach) {
  let best = null;
  let bd = reach * reach;
  for (const [id, px, py] of pts) {
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d <= bd) { bd = d; best = id; }
  }
  return best;
}

/**
 * Fan out points closer than `sep`: pairs that are too close push each other apart, a little at a time, until
 * every pair is about `sep` apart (or the steps run out). Points on one spot part in a fixed direction. A moved
 * point stays inside box [x0, y0, x1, y1] when one is given. pts: [[id, x, y]]. Returns Map<id, [dx, dy]> for the
 * moved points only. Copied from the Meditations app, app/js/views/about-map.js `spread` (marcus commit fcb68f5).
 */
export function spread(pts, sep, box = null) {
  const at = pts.map(([, x, y]) => [x, y]);
  const keep = (p) => { if (box) { p[0] = Math.min(Math.max(p[0], box[0]), box[2]); p[1] = Math.min(Math.max(p[1], box[1]), box[3]); } };
  for (let step = 0; step < 200; step++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        let dx = at[j][0] - at[i][0];
        let dy = at[j][1] - at[i][1];
        let d = Math.hypot(dx, dy);
        if (d >= sep - 0.5) continue;
        if (d < 1e-6) { dx = 1; dy = -0.5; d = Math.hypot(dx, dy); }
        const push = (sep - d) / 2 / d;
        at[i][0] -= dx * push; at[i][1] -= dy * push;
        at[j][0] += dx * push; at[j][1] += dy * push;
        keep(at[i]); keep(at[j]);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const out = new Map();
  pts.forEach(([id, x, y], i) => { if (at[i][0] !== x || at[i][1] !== y) out.set(id, [at[i][0] - x, at[i][1] - y]); });
  return out;
}

/** Map<placeId, eventId[]>: the events at each place, a list of places counting under each; placeless events are left out. */
export function eventsByPlace(med) {
  const out = new Map();
  for (const e of Object.values(med.events)) for (const id of e.places) {
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(e.id);
  }
  return out;
}

// ---- The strip: two rows of years ------------------------------------------------------------------------------------
/**
 * One strip row laid out for the wide view, in percent of the strip's width: [{ id, x, w, bx, bw, lane }].
 * x, w: the box that holds the bar and its label; bx, bw: the bar inside that box (the event's years, each year a
 * whole year wide). A label can be wider than its bar, so lanes are packed by the boxes.
 */
export function laneStrip(med, row) {
  const { from, to } = med.strip;
  const years = to - from + 1;
  const items = med.strip[row].map((id) => {
    const e = med.events[id];
    const a = Math.max(e.from, from);
    const b = Math.min(e.to, to) + 1;
    const barX = ((a - from) / years) * 100;
    const barW = ((b - a) / years) * 100;
    const label = Math.min(40, Math.max(12, e.title.length * 0.75 + 2));
    const w = Math.min(100, Math.max(barW, label));
    const x = Math.min(barX, 100 - w);
    return { id, x, w, bx: ((barX - x) / w) * 100, bw: (barW / w) * 100, lane: 0 };
  });
  const ends = [];
  for (const it of [...items].sort((p, q) => p.x - q.x)) {
    let lane = ends.findIndex((end) => end <= it.x + 1e-9);
    if (lane < 0) { lane = ends.length; ends.push(0); }
    ends[lane] = it.x + it.w;
    it.lane = lane;
  }
  return items;
}

/** Split text into runs, with lang="grc" on each run of Greek words (so a screen reader says them in Greek). */
export function greekRuns(text) {
  const out = [];
  const re = /[\u0370-\u03FF\u1F00-\u1FFF]+(?:\s+[\u0370-\u03FF\u1F00-\u1FFF]+)*/g;
  let last = 0;
  for (const m of String(text || '').matchAll(re)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], lang: 'grc' });
    last = m.index + m[0].length;
  }
  if (last < String(text || '').length) out.push({ text: text.slice(last) });
  return out;
}

// ---- The section -----------------------------------------------------------------------------------------------------
const VIEW_NAME = { empire: 'The empire', danube: 'The Danube', wide: 'Both empires' };
const FONT = 34; // map units: about 12 px at 375 px width
const byId = (id) => document.getElementById(id);

/** Render the Roman section into the page. Text goes in through textContent only (the h(), s() helpers). */
export function renderMed(med, { h, s, fill }) {
  const ext = (href, text) => h('a', { href, text, rel: 'noopener noreferrer' });
  const placeById = new Map(med.places.map((p) => [p.id, p]));
  const at = eventsByPlace(med);
  const viewIds = Object.keys(med.views);
  let view = viewIds[0];
  let on = null;

  // One event, as the map's detail box, the phases and the strip show it: the app's words, and its hedges.
  const eventBody = (e) => {
    const names = e.places.map((id) => placeById.get(id)?.name || id);
    return [
      h('p', { class: 'muted small', text: names.length ? `${names.length > 1 ? 'Places' : 'Place'}: ${names.join('; ')}.` : 'No place is given, so it is not on the map.' }),
      h('p', { class: 'happened' }, greekRuns(e.happened).map((r) => (r.lang ? h('span', { lang: r.lang, text: r.text }) : r.text))),
      e.dateBasis ? h('p', { class: 'muted small', text: `How we date it: ${e.dateBasis}` }) : null,
      e.sources.length ? h('p', { class: 'muted small', text: `Sources: ${e.sources.map((x) => x.label).join('; ')}.` }) : null,
      h('p', { class: 'small' }, ext(WORLD_LINK, 'In the Meditations app')),
    ];
  };
  const eventHead = (e) => [h('span', { class: 'when', text: e.label }), h('b', { text: e.title })];

  // ---- map
  const box = byId('rome-map');
  const detail = byId('rome-detail');
  const key = byId('rome-key');
  const tabs = byId('rome-views');
  let pts = [];

  const select = (id, from) => {
    on = on === id ? null : id;
    drawMap();
    for (const b of key.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.id === on));
    if (!on) { fill(detail, h('p', { class: 'muted', text: 'Choose a place on the map or in the list.' })); return; }
    const p = placeById.get(on);
    const evs = (at.get(on) || []).map((id) => med.events[id]);
    fill(detail,
      h('span', { class: 'eyebrow', text: p.line ? 'Named in the manuscript' : 'Meditations · world' }),
      h('h3', { text: p.name }),
      p.line ? h('div', { class: 'rm-line' },
        h('p', { text: `${p.line.name}.` }),
        h('p', { class: 'small', text: `The manuscript line ${p.line.readings.join(', or ')}; which book it belongs to is not known.` }),
        p.line.ref ? h('p', { class: 'small' }, ext(`${APP}#/m/${p.line.ref}`, `Chapter ${p.line.ref} in the Meditations app`)) : null) : null,
      p.approx ? h('p', { class: 'muted small', text: p.basis }) : null,
      evs.length ? h('h4', { text: evs.length > 1 ? 'Events here' : 'Event here' }) : null,
      evs.map((e) => h('article', { class: 'rm-event' }, h('p', { class: 'rm-head' }, eventHead(e)), eventBody(e))));
    if (from === 'map' && typeof innerWidth === 'number' && innerWidth < 820) {
      detail.scrollIntoView({ block: 'nearest', behavior: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  };

  function drawMap() {
    const v = med.views[view];
    const here = keyFor(med, view);
    const xy = new Map(here.map((p) => [p.id, project(v, p.lon, p.lat)]));
    const moved = spread(here.map((p) => [p.id, ...xy.get(p.id)]), SEP, [12, 12, v.w - 12, v.h - 12]);
    const pos = (id) => { const [x, y] = xy.get(id); const [dx, dy] = moved.get(id) || [0, 0]; return [x + dx, y + dy]; };
    pts = here.map((p) => [p.id, ...pos(p.id)]);
    // Labels: the selected place first, then the places with the most events; each at the first of four spots that
    // stays in the view and covers no label and no dot. A label with no free spot is left out (the key names it).
    const taken = [];
    const dots = pts.map(([, x, y]) => [x - 16, y - 16, x + 16, y + 16]);
    const hit = (b, list) => list.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3]);
    const order = [...here].sort((a, b) => Number(b.id === on) - Number(a.id === on) || (at.get(b.id)?.length || 0) - (at.get(a.id)?.length || 0) || a.name.localeCompare(b.name));
    const labels = [];
    for (const p of order) {
      const [x, y] = pos(p.id);
      const tw = p.name.length * FONT * 0.5 + 6;
      const spots = [[x + 20, y + 11, 'start', x + 20, x + 20 + tw], [x - 20, y + 11, 'end', x - 20 - tw, x - 20],
        [x, y - 24, 'middle', x - tw / 2, x + tw / 2], [x, y + 48, 'middle', x - tw / 2, x + tw / 2]];
      const free = spots.find(([, ty, , x0, x1]) => { const b = [x0, ty - FONT + 4, x1, ty + 8]; return b[0] >= 0 && b[2] <= v.w && b[1] >= 0 && b[3] <= v.h && !hit(b, taken) && !hit(b, dots); });
      const pick = free || (p.id === on ? spots[0] : null);
      if (!pick) continue;
      taken.push([pick[3], pick[1] - FONT + 4, pick[4], pick[1] + 8]);
      labels.push(s('text', { x: pick[0], y: pick[1], 'text-anchor': pick[2], class: `rm-label${p.id === on ? ' on' : ''}`, 'aria-hidden': 'true' }, p.name));
    }
    const svg = s('svg', { viewBox: `0 0 ${v.w} ${v.h}`, role: 'img', 'aria-label': `${VIEW_NAME[view]}: a map of today's coasts and rivers with ${here.length} places. Choose a place in the list below the map.` },
      s('path', { d: v.land, class: 'map-land' }),
      v.rivers.map((r) => s('path', { d: r.d, class: 'map-river' })),
      here.filter((p) => moved.has(p.id)).map((p) => { const [x, y] = xy.get(p.id); const [fx, fy] = pos(p.id);
        return s('g', { class: 'rm-lead', 'aria-hidden': 'true' }, s('line', { x1: x, y1: y, x2: fx, y2: fy }), s('circle', { cx: x, cy: y, r: 4 })); }),
      here.map((p) => { const [x, y] = pos(p.id);
        return s('g', { class: `rm-pt${p.approx ? ' approx' : ''}${p.id === on ? ' on' : ''}`, 'aria-hidden': 'true' },
          p.id === on ? s('circle', { cx: x, cy: y, r: 24, class: 'rm-ring' }) : null, s('circle', { cx: x, cy: y, r: 13, class: 'rm-dot' })); }),
      labels);
    fill(box, svg);
  }

  const drawKey = () => {
    fill(key, keyFor(med, view).map((p) => h('li', {},
      h('button', { type: 'button', 'data-id': p.id, 'aria-pressed': String(p.id === on), onclick: () => select(p.id, 'list') },
        h('span', { class: `sym${p.approx ? ' hollow' : ''}`, 'aria-hidden': 'true' }), p.name))));
  };
  const setView = (id) => {
    view = id;
    if (on && !keyFor(med, view).some((p) => p.id === on)) { on = null; fill(detail, h('p', { class: 'muted', text: 'Choose a place on the map or in the list.' })); }
    for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    drawMap();
    drawKey();
  };
  fill(tabs, viewIds.map((id) => h('button', { type: 'button', 'data-view': id, 'aria-pressed': String(id === view), onclick: () => setView(id) }, VIEW_NAME[id] || id)));
  // One tap target for the whole map: the point nearest the tap, within 22 CSS px. The key is the keyboard path.
  box.addEventListener('click', (ev) => {
    const svg = box.querySelector('svg');
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const v = med.views[view];
    const x = ((ev.clientX - r.left) * v.w) / r.width;
    const y = ((ev.clientY - r.top) * v.w) / r.width;
    const id = nearest(pts, x, y, reachFor(v.w, r.width));
    if (id) select(id, 'map');
  });
  fill(detail, h('p', { class: 'muted', text: 'Choose a place on the map or in the list.' }));
  setView(view);

  // ---- phases
  fill(byId('rome-phases'), med.phases.map((p) => h('details', { class: 'phase', open: p.from <= 180 && p.to >= 161 },
    h('summary', {}, h('span', { class: 'when', text: `${p.from}–${p.to}` }), h('b', { text: p.title })),
    h('ul', { class: 'phase-events' }, p.events.map((id) => { const e = med.events[id];
      return h('li', {}, h('details', { class: 'ev' }, h('summary', {}, eventHead(e)), h('div', { class: 'ev-body' }, eventBody(e)))); })))));

  // ---- strip
  const ticks = [];
  for (let y = med.strip.from; y <= med.strip.to; y += 4) ticks.push(y);
  const rowOf = (row, title, note) => {
    const lanes = laneStrip(med, row);
    const ul = h('ul', { class: 'strip-list' }, lanes.map((l) => {
      const e = med.events[l.id];
      const li = h('li', {}, h('span', { class: 'strip-bar', 'aria-hidden': 'true' }), h('span', { class: 'strip-txt' }, h('span', { class: 'when', text: `${e.label} ` }), e.title));
      for (const [k, v] of [['x', l.x], ['w', l.w], ['bx', l.bx], ['bw', l.bw], ['lane', l.lane]]) li.style.setProperty(`--${k}`, String(Math.round(v * 100) / 100));
      return li;
    }));
    ul.style.setProperty('--lanes', String(Math.max(1, ...lanes.map((l) => l.lane + 1))));
    return h('section', { class: 'strip-row', 'aria-label': title }, h('h4', { text: title }), note ? h('p', { class: 'muted small', text: note }) : null, ul);
  };
  fill(byId('rome-strip'),
    rowOf('rome', 'Rome', null),
    h('div', { class: 'strip-axis', 'aria-hidden': 'true' }, ticks.map((y) => { const t = h('span', { text: String(y) }); t.style.setProperty('--x', String(((y - med.strip.from) / (med.strip.to - med.strip.from + 1)) * 100)); return t; })),
    rowOf('world', 'The wider world', 'Han China and the steppe.'));

  // ---- made, credit
  const paras = med.made.body.split(/\n{2,}/);
  fill(byId('made-med'), h('h3', { text: med.made.title }), paras.map((t) => h('p', {}, greekRuns(t).map((r) => (r.lang ? h('span', { lang: r.lang, text: r.text }) : r.text)))),
    med.made.lines.length ? h('div', { class: 'made-lines' }, h('h4', { text: 'The lines between books' }), h('ul', {}, med.made.lines.map((t) => h('li', { text: t })))) : null);
  fill(byId('rome-credit'), 'Sources for this part: ',
    med.credit.flatMap((c, i) => [i ? '; ' : '', ext(c.href, c.text), ` (${c.licence}${c.note ? `, ${c.note}` : ''})`]),
    `. Read from the Meditations app at commit ${String(med.commit || '').slice(0, 7)}. Modern coastlines; no borders are drawn.`);
}

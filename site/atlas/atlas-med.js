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
/** A tap reaches the nearest point within 24 CSS px (the app's REACH), and at least 30 map units at the whole view
 *  (the app's MIN_REACH, shrinking with the zoom); this is that distance in map units, from the SVG's rendered width. */
export const reachFor = (windowW, cssWidth, zoom = 1) => Math.max((24 * windowW) / (cssWidth > 0 ? cssWidth : 343), 30 / zoom);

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
/** The ids of the points within `reach` of x, y. pts: [[id, x, y]]. Two or more: a crowded tap. */
export function crowd(pts, x, y, reach) {
  return pts.filter(([, px, py]) => (px - x) ** 2 + (py - y) ** 2 <= reach * reach).map(([id]) => id);
}

// Zoom (a tap on a crowded point): a neighbour within CROWD screen px at the whole view makes the map zoom until
// the nearest one is TARGET px away, at most ZMAX times. Copied from the Meditations app, app/js/views/about-map.js
// (`zoomFor`, `frame`; marcus commit fcb68f5). A test checks both give the same output.
const CROWD = 40;
const TARGET = 56;
const ZMAX = 8;

/** The zoom for a tap on `id`: 1 when no other point is within CROWD px. pts: [[id, x, y]]; ppu: px per map unit. */
export function zoomFor(pts, id, ppu) {
  const me = pts.find((p) => p[0] === id);
  if (!me || !(ppu > 0)) return 1;
  let d = Infinity;
  for (const [o, x, y] of pts) if (o !== id) d = Math.min(d, Math.hypot(x - me[1], y - me[2]) * ppu);
  if (d >= CROWD) return 1;
  return d > 0 ? Math.min(ZMAX, Math.max(1, TARGET / d)) : ZMAX;
}

/** The window [x, y, w, h] at zoom z around cx, cy: the view's own shape, kept inside the view. */
export function frame(v, cx, cy, z) {
  const w = v.w / z;
  const h = v.h / z;
  const clamp = (a, lo, hi) => Math.min(Math.max(a, lo), hi);
  return [clamp(cx - w / 2, 0, v.w - w), clamp(cy - h / 2, 0, v.h - h), w, h];
}

/**
 * Where the dots of a view go at a zoom: the window, the scale k of a map unit's screen size against the whole view
 * (dots and text keep their screen size by being drawn k times their size), and the points fanned out so that none
 * are closer than SEP screen units. pts: [[id, x, y]] of the places in the window.
 */
export function layoutView(med, viewId, zoom = 1, center = [0, 0]) {
  const v = med.views[viewId];
  const xy = new Map(keyFor(med, viewId).map((p) => [p.id, project(v, p.lon, p.lat)]));
  const w = zoom > 1 ? frame(v, center[0], center[1], zoom) : [0, 0, v.w, v.h];
  const k = w[2] / v.w;
  const here = keyFor(med, viewId).filter((p) => { const [x, y] = xy.get(p.id); return x >= w[0] && x <= w[0] + w[2] && y >= w[1] && y <= w[1] + w[3]; });
  const m = 12 * k;
  const moved = spread(here.map((p) => [p.id, ...xy.get(p.id)]), SEP * k, [w[0] + m, w[1] + m, w[0] + w[2] - m, w[1] + w[3] - m]);
  const pos = (id) => { const [x, y] = xy.get(id); const [dx, dy] = moved.get(id) || [0, 0]; return [x + dx, y + dy]; };
  return { v, w, k, here, xy, moved, pos, pts: here.map((p) => [p.id, ...pos(p.id)]) };
}

/** The candidate spots of a label of width tw beside a dot at x, y: [textX, textY, anchor, boxX0, boxX1]; k scales the offsets. */
export function labelSpots(x, y, tw, k = 1) {
  return [[x + 28 * k, y + 11 * k, 'start', x + 28 * k, x + 28 * k + tw], [x - 28 * k, y + 11 * k, 'end', x - 28 * k - tw, x - 28 * k],
    [x, y - 24 * k, 'middle', x - tw / 2, x + tw / 2], [x, y + 48 * k, 'middle', x - tw / 2, x + tw / 2]];
}
/** The spot for a label that no free spot fits (the selected place): right of the dot, or left of it when the right edge of the window is near. */
export function forcedSpot(x, y, tw, k, w) {
  const spots = labelSpots(x, y, tw, k);
  return spots[0][4] > w[0] + w[2] ? spots[1] : spots[0];
}

/** The app's words for where an event happened, with its caveat when the sources disagree (world-sheet.js eventDetail). */
export function placeText(names, disputed) {
  if (!names.length) return 'The place is not in our pinned sources.';
  if (disputed) return `The sources disagree on the place: ${names.join(' or ')}.`;
  return names.length > 1 ? `Places: ${names.join('; ')}.` : `Place: ${names[0]}.`;
}

/** The one short line the live region says when a place is chosen. */
export function statusText(p, n) {
  if (p.ref) return `${p.name}: for reference`;
  if (!n) return p.line ? `${p.name}: named in the manuscript` : p.name;
  return `${p.name}: ${n} event${n > 1 ? 's' : ''}`;
}

/** Whether a phase starts open: never on a narrow screen; on a wide one, when it overlaps the reign (161–180). */
export const phaseOpen = (p, narrow) => !narrow && p.from <= 180 && p.to >= 161;

/** An event's chapters as links into the Meditations app. */
export const chapterLinks = (e) => (e.chapters || []).map((ref) => ({ ref, href: `${APP}#/m/${ref}`, text: `Meditations ${ref}` }));

/**
 * One strip row laid out for the wide view, in percent of the strip's width: [{ id, x, w, bx, bw, lane, end }].
 * x, w: the box that holds the bar and its label; bx, bw: the bar inside that box (the event's years, each year a
 * whole year wide). The box is wide enough for the date and the title on three lines at most. A label that would run
 * past the right end ends at the bar's end instead (end: true, the text aligns right). Lanes are packed by the boxes.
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
    // Characters in px at the narrowest strip (770 px: 7.7 px per percent): the date in mono, the title in serif; two lines and some slack.
    const label = Math.min(45, Math.max(12, ((e.label.length * 7.3 + e.title.length * 6.2) / 2 * 1.2) / 7.7));
    const w = Math.min(100, Math.max(barW, label));
    const end = barX + w > 100 + 1e-9;
    const x = end ? Math.max(0, barX + barW - w) : barX;
    return { id, x, w, bx: ((barX - x) / w) * 100, bw: (barW / w) * 100, lane: 0, end };
  });
  const ends = [];
  for (const it of [...items].sort((p, q) => p.x - q.x)) {
    let lane = ends.findIndex((e) => e <= it.x + 1e-9);
    if (lane < 0) { lane = ends.length; ends.push(0); }
    ends[lane] = it.x + it.w;
    it.lane = lane;
  }
  return items;
}

/** Split text into runs, with lang="grc" on each run of Greek words (so a screen reader says them in Greek). */
export function greekRuns(text) {
  const out = [];
  const t = String(text || '');
  const re = /[\u0370-\u03FF\u1F00-\u1FFF]+(?:\s+[\u0370-\u03FF\u1F00-\u1FFF]+)*/g;
  let last = 0;
  for (const m of t.matchAll(re)) {
    if (m.index > last) out.push({ text: t.slice(last, m.index) });
    out.push({ text: m[0], lang: 'grc' });
    last = m.index + m[0].length;
  }
  if (last < t.length) out.push({ text: t.slice(last) });
  return out;
}

// ---- The section ---
const VIEW_NAME = { empire: 'The empire', danube: 'The Danube', wide: 'Both empires' };
const FONT = 34; // map units: about 12 px at 375 px width
const byId = (id) => document.getElementById(id);
const NONE = 'Choose a place on the map or in the list.';

/** Render the Roman section into the page. Text goes in through textContent only (the h(), s() helpers). */
export function renderMed(med, { h, s, fill }) {
  const ext = (href, text) => h('a', { href, text, rel: 'noopener noreferrer' });
  const placeById = new Map(med.places.map((p) => [p.id, p]));
  const at = eventsByPlace(med);
  const viewIds = Object.keys(med.views);
  const narrow = () => typeof innerWidth === 'number' && innerWidth < 820;
  const smooth = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  let view = viewIds[0];
  let on = null;
  let zoom = 1;
  let center = [0, 0];

  // One event, as the map's detail box, the phases and the strip show it: the app's words, and its hedges.
  const runs = (t) => greekRuns(t).map((r) => (r.lang ? h('span', { lang: r.lang, text: r.text }) : r.text));
  const eventBody = (e) => {
    const names = e.places.map((id) => placeById.get(id)?.name || id);
    const chapters = chapterLinks(e);
    return [
      h('p', { class: 'muted small', text: placeText(names, e.disputed) }),
      h('p', { class: 'happened' }, runs(e.happened)),
      e.dateBasis ? h('p', { class: 'muted small', text: `How we date it: ${e.dateBasis}` }) : null,
      chapters.length ? h('p', { class: 'small' }, 'Chapters: ', chapters.flatMap((c, i) => [i ? ', ' : '', ext(c.href, c.text)])) : null,
      e.sources.length ? h('p', { class: 'muted small', text: `Sources: ${e.sources.map((x) => x.label).join('; ')}.` }) : null,
      h('p', { class: 'small' }, ext(WORLD_LINK, 'In the Meditations app')),
    ];
  };
  const eventHead = (e) => [h('span', { class: 'when', text: e.label }), h('b', { text: e.title })];

  // ---- map
  const box = byId('rome-map');
  const detail = byId('rome-detail');
  const status = byId('rome-status');
  const key = byId('rome-key');
  const tabs = byId('rome-views');
  const out = byId('rome-out');
  let pts = [];

  const select = (id, from) => {
    on = on === id ? null : id;
    drawMap();
    for (const b of key.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.id === on));
    if (!on) { fill(detail, h('p', { class: 'muted', text: NONE })); status.textContent = ''; return; }
    const p = placeById.get(on);
    const evs = (at.get(on) || []).map((id) => med.events[id]);
    status.textContent = statusText(p, evs.length);
    fill(detail,
      h('span', { class: 'eyebrow', text: p.ref ? 'For reference' : p.line ? 'Named in the manuscript' : 'Meditations · world' }),
      h('h3', { text: p.name }),
      p.line ? h('div', { class: 'rm-line' },
        h('p', { text: `${p.line.name}.` }),
        h('p', { class: 'small', text: `The manuscript line ${p.line.readings.join(', or ')}; which book it belongs to is not known.` }),
        p.line.ref ? h('p', { class: 'small' }, ext(`${APP}#/m/${p.line.ref}`, `Chapter ${p.line.ref} in the Meditations app`)) : null) : null,
      p.approx ? h('p', { class: 'muted small', text: p.basis }) : null,
      p.ref && p.pleiades ? h('p', { class: 'small' }, ext(`https://pleiades.stoa.org/places/${p.pleiades}`, 'Pleiades')) : null,
      evs.length ? h('h4', { text: evs.length > 1 ? 'Events here' : 'Event here' }) : null,
      evs.map((e) => h('article', { class: 'rm-event' }, h('p', { class: 'rm-head' }, eventHead(e)), eventBody(e))));
    if (narrow()) detail.scrollIntoView({ block: 'nearest', behavior: smooth() });
  };

  // A pick (a tap or the key) keeps the reader's view. A crowded point zooms the map in round it (the app's rule);
  // a point that is not crowded keeps the zoom when it is in the window, else the map zooms out.
  const pick = (id, from) => {
    const v = med.views[view];
    const svg = box.querySelector('svg');
    const width = svg ? svg.getBoundingClientRect().width : 0;
    const base = keyFor(med, view).map((p) => [p.id, ...project(v, p.lon, p.lat)]);
    const z = zoomFor(base, id, width / v.w);
    const was = zoom;
    const [x, y] = project(v, placeById.get(id).lon, placeById.get(id).lat);
    const w = layoutView(med, view, zoom, center).w;
    const seen = was > 1 && x >= w[0] && x <= w[0] + w[2] && y >= w[1] && y <= w[1] + w[3];
    if (z > 1) { zoom = seen ? Math.max(was, z) : z; center = [x, y]; } else if (!seen) zoom = 1;
    select(id, from);
    if (zoom !== was) status.textContent = `${status.textContent}. ${zoom > 1 ? 'Map zoomed in.' : 'Whole map.'}`;
  };

  function drawMap() {
    const L = layoutView(med, view, zoom, center);
    const { v, w, k, here } = L;
    pts = L.pts;
    out.hidden = zoom === 1;
    // Labels: the selected place first, then the places with the most events (reference places last); each at the
    // first of four spots that stays in the window and covers no label and no dot. A label with no free spot is left
    // out (the key names it), except the selected one, which keeps a spot inside the window.
    const taken = [];
    const dots = pts.map(([, x, y]) => [x - 16 * k, y - 16 * k, x + 16 * k, y + 16 * k]);
    const hit = (b, list) => list.some((o) => b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3]);
    const weight = (p) => (p.ref ? -1 : at.get(p.id)?.length || 0);
    const order = [...here].sort((a, b) => Number(b.id === on) - Number(a.id === on) || weight(b) - weight(a) || a.name.localeCompare(b.name));
    const labels = [];
    for (const p of order) {
      const [x, y] = L.pos(p.id);
      const tw = (p.name.length * FONT * 0.5 + 6) * k;
      const free = labelSpots(x, y, tw, k).find(([, ty, , x0, x1]) => {
        const b = [x0, ty - (FONT - 4) * k, x1, ty + 8 * k];
        return b[0] >= w[0] && b[2] <= w[0] + w[2] && b[1] >= w[1] && b[3] <= w[1] + w[3] && !hit(b, taken) && !hit(b, dots);
      });
      const pickSpot = free || (p.id === on ? forcedSpot(x, y, tw, k, w) : null);
      if (!pickSpot) continue;
      taken.push([pickSpot[3], pickSpot[1] - (FONT - 4) * k, pickSpot[4], pickSpot[1] + 8 * k]);
      labels.push(s('text', { x: pickSpot[0], y: pickSpot[1], 'text-anchor': pickSpot[2], class: `rm-label${p.id === on ? ' on' : ''}`, 'aria-hidden': 'true' }, p.name));
    }
    const svg = s('svg', { viewBox: w.join(' '), role: 'img', 'aria-label': `${VIEW_NAME[view]}: a map of today's coasts and rivers with ${here.length} places${zoom > 1 ? ', zoomed in' : ''}. Choose a place in the list below the map.` },
      s('path', { d: v.land, class: 'map-land' }),
      v.rivers.map((r) => s('path', { d: r.d, class: 'map-river' })),
      here.filter((p) => L.moved.has(p.id)).map((p) => { const [x, y] = L.xy.get(p.id); const [fx, fy] = L.pos(p.id);
        return s('g', { class: 'rm-lead', 'aria-hidden': 'true' }, s('line', { x1: x, y1: y, x2: fx, y2: fy }), s('circle', { cx: x, cy: y, r: 4 * k })); }),
      here.map((p) => { const [x, y] = L.pos(p.id);
        return s('g', { class: `rm-pt${p.approx ? ' approx' : ''}${p.ref ? ' ref' : ''}${p.id === on ? ' on' : ''}`, 'aria-hidden': 'true' },
          p.id === on ? s('circle', { cx: x, cy: y, r: 24 * k, class: 'rm-ring' }) : null, s('circle', { cx: x, cy: y, r: 13 * k, class: 'rm-dot' })); }),
      labels);
    svg.style.setProperty('--k', String(k));
    fill(box, svg);
  }

  const drawKey = () => {
    fill(key, keyFor(med, view).map((p) => h('li', {},
      h('button', { type: 'button', 'data-id': p.id, 'aria-pressed': String(p.id === on), onclick: () => pick(p.id, 'list') },
        h('span', { class: `sym${p.approx ? ' hollow' : ''}${p.ref ? ' ref' : ''}`, 'aria-hidden': 'true' }), p.name))));
  };
  const setView = (id) => {
    view = id;
    zoom = 1;
    if (on && !keyFor(med, view).some((p) => p.id === on)) { on = null; fill(detail, h('p', { class: 'muted', text: NONE })); status.textContent = ''; }
    for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    drawMap();
    drawKey();
  };
  const zoomOut = () => { zoom = 1; drawMap(); status.textContent = 'Whole map.'; tabs.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); };
  fill(tabs, viewIds.map((id) => h('button', { type: 'button', 'data-view': id, 'aria-pressed': String(id === view), onclick: () => setView(id) }, VIEW_NAME[id] || id)));
  out.addEventListener('click', zoomOut);
  // One tap target for the whole map: the point nearest the tap, within 24 CSS px (at least 30 map units at the whole
  // view). A tap on empty map zooms out. The key is the keyboard path.
  box.addEventListener('click', (ev) => {
    const svg = box.querySelector('svg');
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const { w } = layoutView(med, view, zoom, center);
    const x = w[0] + ((ev.clientX - r.left) * w[2]) / r.width;
    const y = w[1] + ((ev.clientY - r.top) * w[2]) / r.width;
    const id = nearest(pts, x, y, reachFor(w[2], r.width, zoom));
    if (id) pick(id, 'map'); else if (zoom > 1) zoomOut();
  });
  fill(detail, h('p', { class: 'muted', text: NONE }));
  setView(view);

  // ---- phases
  fill(byId('rome-phases'), med.phases.map((p) => h('details', { class: 'phase', open: phaseOpen(p, narrow()) },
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
      const li = h('li', { class: l.end ? 'end' : null }, h('span', { class: 'strip-bar', 'aria-hidden': 'true' }), h('span', { class: 'strip-txt' }, h('span', { class: 'when', text: `${e.label} ` }), e.title));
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
  fill(byId('made-med'), h('h3', { text: med.made.title }), paras.map((t) => h('p', {}, runs(t))),
    med.made.lines.length ? h('div', { class: 'made-lines' }, h('h4', { text: 'The lines between books' }), h('ul', {}, med.made.lines.map((t) => h('li', { text: t })))) : null);
  fill(byId('rome-credit'), 'Sources for this part: ',
    med.credit.flatMap((c, i) => [i ? '; ' : '', ext(c.href, c.text), ` (${c.licence}${c.note ? `, ${c.note}` : ''})`]),
    `. Read from the Meditations app at commit ${String(med.commit || '').slice(0, 7)}. Modern coastlines; no borders are drawn.`);
}

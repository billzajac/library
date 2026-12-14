import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normText, shows, project, spread, nearest, eventsByPlace, keyFor, laneStrip, reachFor, SEP, greekRuns, placeText, forcedSpot, zoomFor, frame, crowd, phaseOpen, statusText, layoutView, chapterLinks } from '../site/atlas/atlas-med.js';

const html = readFileSync(new URL('../site/atlas/index.html', import.meta.url), 'utf8');
const STATES = ['both', 'tao', 'yi', 'med'];

test('normText keeps the four states and sends the rest to both', () => {
  assert.equal(normText('both'), 'both');
  assert.equal(normText('tao'), 'tao');
  assert.equal(normText('yi'), 'yi');
  assert.equal(normText('med'), 'med');
  assert.equal(normText('x'), 'both');
  assert.equal(normText(null), 'both');
  assert.equal(normText(''), 'both');
});

test('shows: both shows everything; a state shows what names it', () => {
  assert.equal(shows('tao yi', 'med'), false);
  assert.equal(shows('med', 'med'), true);
  assert.equal(shows('tao', 'both'), true);
  assert.equal(shows('tao yi', 'yi'), true);
  assert.equal(shows('', 'med'), true); // no data-texts: every state
  assert.equal(shows(undefined, 'tao'), true);
});

test('every button\'s data-set is a value normText returns', () => {
  const sets = [...html.matchAll(/<button[^>]*data-set="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(sets.sort(), ['both', 'med', 'tao', 'yi']);
  for (const v of sets) assert.equal(normText(v), v);
  assert.match(html, /data-set="both"[^>]*>All</);
});

// The plan's table: which states show each section and its contents entry (null: every state).
const TABLE = { where: 'tao yi', when: 'tao yi', rome: 'med', made: null, characters: 'tao yi', readers: 'tao yi', echoes: 'tao', art: 'tao yi', web: null, 'read-on': null };

const sectionTexts = (id) => {
  const m = html.match(new RegExp(`<section id="${id}"[^>]*>`));
  assert.ok(m, `section #${id} exists`);
  return m[0].match(/data-texts="([^"]*)"/)?.[1] ?? null;
};
const tocTexts = (id) => {
  const m = html.match(new RegExp(`<li([^>]*)><a href="#${id}">`));
  assert.ok(m, `contents entry for #${id} exists`);
  return m[1].match(/data-texts="([^"]*)"/)?.[1] ?? null;
};

test('each section and contents entry has its data-texts', () => {
  for (const [id, want] of Object.entries(TABLE)) {
    assert.equal(sectionTexts(id), want, `section #${id}`);
    assert.equal(tocTexts(id), want, `contents entry #${id}`);
  }
});

test('under each of the four states, every visible section has a visible heading and a contents entry', () => {
  for (const state of STATES) {
    for (const id of Object.keys(TABLE)) {
      if (!shows(sectionTexts(id), state)) continue;
      const labelled = html.match(new RegExp(`<section id="${id}"[^>]*aria-labelledby="([^"]+)"`))?.[1];
      assert.ok(labelled, `#${id} is labelled`);
      assert.match(html, new RegExp(`<h2 id="${labelled}">[^<]+</h2>`), `#${id} has its h2 in ${state}`);
      assert.ok(shows(tocTexts(id), state), `#${id} contents entry shows in ${state}`);
    }
    for (const id of Object.keys(TABLE)) assert.equal(shows(sectionTexts(id), state), shows(tocTexts(id), state), `${id} and its entry agree in ${state}`);
  }
});

test('under Meditations, no section named only for Tao or Yi shows', () => {
  for (const id of ['where', 'when', 'characters', 'readers', 'echoes', 'art']) assert.equal(shows(sectionTexts(id), 'med'), false, id);
  for (const id of ['made', 'web', 'read-on']) assert.equal(shows(sectionTexts(id), 'med'), true, id);
});

test('no eyebrow keeps a hard number (hidden sections would leave gaps)', () => {
  assert.doesNotMatch(html, /class="eyebrow">\d ·/);
});

// ---- The section: helpers ---------------------------------------------------------------------------------------------
const atlas = JSON.parse(readFileSync(new URL('../site/atlas/data/atlas.json', import.meta.url), 'utf8'));
const med = atlas.med;
const APP_MAP = fileURLToPath(new URL('../../marcus/app/js/views/about-map.js', import.meta.url));
const REAL_PLACES = fileURLToPath(new URL('../../marcus/app/data/places.json', import.meta.url));

test('the Roman section exists, shows only under Meditations (and All), and has its heading', () => {
  assert.equal(shows(sectionTexts('rome'), 'med'), true);
  assert.equal(shows(sectionTexts('rome'), 'both'), true);
  assert.equal(shows(sectionTexts('rome'), 'tao'), false);
  assert.equal(shows(sectionTexts('rome'), 'yi'), false);
  assert.match(html, /<h2 id="rome-h">Two empires, one century<\/h2>/);
});

test('project: the north-west corner of a view window is [0, 0]', () => {
  for (const v of Object.values(med.views)) {
    const [W, , , N] = v.window;
    assert.deepEqual(project(v, W, N), [0, 0]);
  }
  const v = med.views.empire;
  const [x, y] = project(v, 12.492, 41.89);
  assert.ok(x > 0 && x < v.w && y > 0 && y < v.h);
});

test('spread and nearest give the same output as the app\'s, on the real places of every view', async (t) => {
  if (!existsSync(APP_MAP) || !existsSync(REAL_PLACES)) return t.skip('../marcus is absent');
  let app;
  try { app = await import(pathToFileURL(APP_MAP)); } catch (e) { return t.skip(`the app's about-map.js cannot be imported here: ${e.message}`); }
  const all = JSON.parse(readFileSync(REAL_PLACES, 'utf8')).places;
  for (const [name, v] of Object.entries(med.views)) {
    const here = all.filter((p) => app.inside(v, p));
    const pts = here.map((p) => [p.id, ...app.project(v, p)]);
    assert.deepEqual(pts.map(([, x, y]) => [x, y]), here.map((p) => project(v, p.lon, p.lat)), `${name}: project`);
    const box = [12, 12, v.w - 12, v.h - 12];
    assert.deepEqual([...spread(pts, 34, box)], [...app.spread(pts, 34, box)], `${name}: spread`);
    for (const [, x, y] of pts) assert.equal(nearest(pts, x + 3, y - 2, 30), app.nearest(pts, x + 3, y - 2, 30), `${name}: nearest`);
  }
});

test('Review Focus 4: in the shipped wide view, Seleucia and Ctesiphon are 33.5 map units apart, inside the box, and each can be chosen', () => {
  const ids = keyFor(med, 'wide').map((p) => p.id);
  assert.ok(ids.includes('seleucia') && ids.includes('ctesiphon'), 'both are in the wide key');
  assert.ok(med.places.some((p) => p.id === 'ctesiphon' && p.ref));
  const L = layoutView(med, 'wide');
  const at = new Map(L.pts.map(([id, x, y]) => [id, [x, y]]));
  const [a, b] = [at.get('seleucia'), at.get('ctesiphon')];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 33.5);
  for (const [x, y] of at.values()) assert.ok(x >= 0 && x <= L.v.w && y >= 0 && y <= L.v.h);
  for (const [id, [x, y]] of at) assert.equal(nearest(L.pts, x, y, 22), id, `${id} can be chosen on its own`);
});

test('reachFor turns 24 CSS px into map units with the rendered width', () => {
  assert.equal(reachFor(1000, 343), 24 * 1000 / 343); // the app's 24 px
  assert.equal(reachFor(1000, 1e6, 4), 30 / 4); // at least 30 map units at zoom 1, shrinking with the zoom
  assert.ok(reachFor(1000, 0) > 0);
});

test('eventsByPlace lists an event with two places under both, and leaves out placeless ones', () => {
  const by = eventsByPlace(med);
  const two = Object.values(med.events).find((e) => e.places.length > 1);
  assert.ok(two, 'the real data has an event with a list of places');
  for (const id of two.places) assert.ok(by.get(id).includes(two.id), `${two.id} under ${id}`);
  const none = Object.values(med.events).filter((e) => !e.places.length);
  assert.ok(none.length > 0);
  for (const e of none) for (const list of by.values()) assert.ok(!list.includes(e.id));
  // Every place on the map has something to show: an event, a manuscript line, or it is a reference place.
  for (const p of med.places) assert.ok(by.get(p.id)?.length || p.line || p.ref, `${p.id} has an event, a line, or is a reference`);
});

test('the key of a view lists only the places inside view.window', () => {
  for (const [name, v] of Object.entries(med.views)) {
    const keyIds = keyFor(med, name).map((p) => p.id);
    const [W, E, S, N] = v.window;
    for (const p of med.places) assert.equal(keyIds.includes(p.id), p.lon > W && p.lon < E && p.lat > S && p.lat < N, `${name}: ${p.id}`);
  }
});

test('laneStrip: bars at their years, no two labels share a lane and overlap', () => {
  const rows = laneStrip(med, 'world');
  assert.ok(rows.length >= 6);
  for (const r of rows) {
    assert.ok(r.x >= 0 && r.x + r.w <= 100.001, `${r.id} inside the strip`);
    assert.ok(r.bx >= 0 && r.bx + r.bw <= 100.001, `${r.id} bar inside its box`);
  }
  for (const a of rows) for (const b of rows) {
    if (a.id < b.id && a.lane === b.lane) assert.ok(a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9, `${a.id} and ${b.id} overlap in lane ${a.lane}`);
  }
  const years = (id) => [med.events[id].from, med.events[id].to];
  const t = rows.find((r) => r.id === 'tanshihuai');
  assert.deepEqual(years(t.id), [156, 166]);
});

test('every event of the reign shows in its phase, and the strip rows hold the Han events', () => {
  const inPhases = med.phases.flatMap((p) => p.events);
  assert.deepEqual([...new Set(inPhases)].sort(), Object.keys(med.events).sort());
  assert.ok(med.strip.world.includes('daqin'));
});

test('greekRuns marks Greek words with lang grc and leaves the rest', () => {
  assert.deepEqual(greekRuns('precepts “παραγγέλματα,” and “τὰ εἰς ἑαυτὸν ἠθικά,” ethics'), [
    { text: 'precepts “' }, { text: 'παραγγέλματα', lang: 'grc' }, { text: ',” and “' }, { text: 'τὰ εἰς ἑαυτὸν ἠθικά', lang: 'grc' }, { text: ',” ethics' }]);
  assert.deepEqual(greekRuns('plain'), [{ text: 'plain' }]);
  assert.deepEqual(greekRuns(''), []);
});

// ---- Review pass ----------------------------------------------------------------------------------------------------
const js = readFileSync(new URL('../site/atlas/atlas.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../site/atlas/atlas.css', import.meta.url), 'utf8');

test('placeText uses the app\'s wording, including the caveat when the sources disagree', () => {
  assert.equal(placeText([], false), 'The place is not in our pinned sources.');
  assert.equal(placeText(['Rome'], false), 'Place: Rome.');
  assert.equal(placeText(['Rome', 'Carnuntum'], false), 'Places: Rome; Carnuntum.');
  assert.equal(placeText(['Antioch', 'Seleucia'], true), 'The sources disagree on the place: Antioch or Seleucia.');
});

test('forcedSpot keeps a label inside the map near either edge', () => {
  const w = [0, 0, 1000, 500];
  const right = forcedSpot(960, 100, 200, 1, w);
  assert.equal(right[2], 'end');
  assert.ok(right[3] >= 0 && right[4] <= 1000);
  const left = forcedSpot(40, 100, 200, 1, w);
  assert.equal(left[2], 'start');
  assert.ok(left[3] >= 0 && left[4] <= 1000);
});

test('zoomFor and frame give the same output as the app\'s', async (t) => {
  if (!existsSync(APP_MAP)) return t.skip('../marcus is absent');
  let app;
  try { app = await import(pathToFileURL(APP_MAP)); } catch (e) { return t.skip(`the app's about-map.js cannot be imported here: ${e.message}`); }
  for (const [name, v] of Object.entries(med.views)) {
    const pts = keyFor(med, name).map((p) => [p.id, ...project(v, p.lon, p.lat)]);
    for (const [id] of pts) {
      for (const ppu of [0.2, 0.343, 1]) assert.equal(zoomFor(pts, id, ppu), app.zoomFor(pts, id, ppu), `${name} ${id} ${ppu}`);
    }
    for (const z of [1, 2, 5.5]) assert.deepEqual(frame(v, 300, 200, z), app.frame(v, 300, 200, z), `${name} frame ${z}`);
  }
});

test('zoomFor zooms in on Seleucia and Ctesiphon, and not on Rome in the empire view', () => {
  const wide = layoutView(med, 'wide');
  const base = keyFor(med, 'wide').map((p) => [p.id, ...project(wide.v, p.lon, p.lat)]);
  assert.ok(zoomFor(base, 'ctesiphon', 0.343) > 1);
  assert.equal(zoomFor([['a', 0, 0], ['b', 900, 900]], 'a', 0.343), 1);
});

test('crowd lists the points within reach of a tap; two or more mean a crowded tap', () => {
  const pts = [['a', 100, 100], ['b', 110, 100], ['c', 500, 500]];
  assert.deepEqual(crowd(pts, 104, 100, 30), ['a', 'b']);
  assert.deepEqual(crowd(pts, 500, 500, 30), ['c']);
  assert.deepEqual(crowd(pts, 900, 900, 30), []);
});

test('a zoomed layout shows only the places in its window, with the fan scaled by the zoom', () => {
  const full = layoutView(med, 'wide');
  const [, x, y] = full.pts.find(([id]) => id === 'ctesiphon');
  const z = layoutView(med, 'wide', 6, [x, y]);
  assert.ok(z.k < 1 && z.w[2] < full.v.w);
  assert.ok(z.pts.length < full.pts.length);
  const [a, b] = ['seleucia', 'ctesiphon'].map((id) => z.pts.find(([i]) => i === id));
  assert.ok(Math.hypot(a[1] - b[1], a[2] - b[2]) >= SEP * z.k - 0.5);
});

test('phases: all closed on a narrow screen; on a wide one, those that overlap 161–180 are open', () => {
  for (const p of med.phases) assert.equal(phaseOpen(p, true), false);
  assert.equal(phaseOpen({ from: 120, to: 160 }, false), false);
  assert.equal(phaseOpen({ from: 167, to: 174 }, false), true);
});

test('summary markers are decoration: the CSS gives them empty alternative text', () => {
  assert.match(css, /content: "\+" \/ "";/);
  assert.match(css, /content: "−" \/ "";/);
});

test('the live region is one short status line, not the whole detail box', () => {
  assert.doesNotMatch(html, /id="rome-detail"[^>]*aria-live/);
  assert.match(html, /id="rome-status"[^>]*aria-live="polite"/);
  assert.equal(statusText({ name: 'Carnuntum' }, 1), 'Carnuntum: 1 event');
  assert.equal(statusText({ name: 'Rome' }, 2), 'Rome: 2 events');
  assert.equal(statusText({ name: 'Luoyang', ref: true }, 0), 'Luoyang: for reference');
  assert.equal(statusText({ name: 'the Granua', line: {} }, 0), 'the Granua: named in the manuscript');
});

test('laneStrip: a label near the right end sits left of its bar, ending at the bar\'s end; wide labels get wider boxes', () => {
  const rows = laneStrip(med, 'rome');
  const dies = rows.find((r) => r.id === 'death');
  assert.equal(dies.end, true);
  const barEnd = dies.x + (dies.bx + dies.bw) / 100 * dies.w;
  assert.ok(Math.abs(barEnd - 100) < 1e-6);
  const early = rows.find((r) => r.id === 'accession');
  assert.ok(early && !early.end);
  for (const r of rows) assert.ok(r.w <= 45.001);
});

test('the strip lane is tall enough for a three-line label', () => {
  assert.match(css, /\.strip-list \{[^}]*height: calc\(var\(--lanes\) \* 4\.2rem\)/);
  assert.match(css, /top: calc\(var\(--lane\) \* 4\.2rem\)/);
});

test('chapterLinks give Meditations links into the app', () => {
  assert.deepEqual(chapterLinks({ chapters: ['1.3', '2.17'] }), [
    { ref: '1.3', href: 'https://meditations.windupworkshop.com/#/m/1.3', text: 'Meditations 1.3' },
    { ref: '2.17', href: 'https://meditations.windupworkshop.com/#/m/2.17', text: 'Meditations 2.17' }]);
  assert.deepEqual(chapterLinks({ chapters: [] }), []);
  assert.deepEqual(chapterLinks({}), []);
});

test('atlas.js shows the map error for #rome-map too, and survives a missing d.med', () => {
  assert.match(js, /for \(const id of \[[^\]]*'rome-map'[^\]]*\]\)/);
  assert.match(js, /if \(d\.med\) renderMed/);
});

test('the toggle button has no Greek letter that reads as a Latin M', () => {
  const sw = html.match(/<div class="switch"[\s\S]*?<\/div>/)[0];
  assert.doesNotMatch(sw, /Μ|lang="grc"/);
  assert.match(sw, /data-set="med"[^>]*>\s*Meditations</);
});

test('"Layers, not one author" names the two Chinese books, not "neither book"', () => {
  const intro = html.match(/<div class="made-intro"[\s\S]*?<\/div>/)[0];
  assert.match(intro, /neither the Tao Te Jing nor the Yi Jing/);
  assert.doesNotMatch(intro, /neither book/);
});

test('the "Meanwhile in Rome" line is hidden under Tao and Yi', () => {
  assert.match(js, /'era-med', 'data-texts': 'med'/);
  assert.equal(shows('med', 'tao'), false);
  assert.equal(shows('med', 'yi'), false);
  assert.equal(shows('med', 'both'), true);
  assert.match(css, /body\[data-text="tao"\] \[data-texts\]:not\(\[data-texts~="tao"\]\)/);
  assert.match(css, /body\[data-text="yi"\] \[data-texts\]:not\(\[data-texts~="yi"\]\)/);
});

test('the footer, the open-web section and the description cover the three apps', () => {
  const footer = html.match(/<footer>[\s\S]*<\/footer>/)[0];
  assert.match(footer, /three apps/);
  assert.match(footer, /<a href="https:\/\/meditations\.windupworkshop\.com\/?">Meditations<\/a>/);
  const web = html.match(/<section id="web"[\s\S]*?<\/section>/)[0];
  assert.match(web, /href="https:\/\/meditations\.windupworkshop\.com\/?"/);
  assert.doesNotMatch(footer + web, /\btwo apps/);
  assert.match(html.match(/<meta name="description" content="([^"]*)"/)[1], /Meditations/);
});

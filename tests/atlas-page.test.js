import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normText, shows, project, spread, nearest, eventsByPlace, keyFor, laneStrip, reachFor, SEP, greekRuns } from '../site/atlas/atlas-med.js';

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

test('after spread, Seleucia and Ctesiphon in the wide view are 33.5 map units apart and inside the view box', (t) => {
  if (!existsSync(REAL_PLACES)) return t.skip('../marcus is absent');
  const all = JSON.parse(readFileSync(REAL_PLACES, 'utf8')).places;
  const v = med.views.wide;
  const pts = ['seleucia', 'ctesiphon', 'babylon', 'antioch', 'rome'].map((id) => { const p = all.find((x) => x.id === id); return [id, ...project(v, p.lon, p.lat)]; });
  const box = [12, 12, v.w - 12, v.h - 12];
  const moved = spread(pts, SEP, box);
  const at = Object.fromEntries(pts.map(([id, x, y]) => [id, [x + (moved.get(id)?.[0] || 0), y + (moved.get(id)?.[1] || 0)]]));
  assert.ok(Math.hypot(at.seleucia[0] - at.ctesiphon[0], at.seleucia[1] - at.ctesiphon[1]) >= 33.5);
  for (const [x, y] of Object.values(at)) assert.ok(x >= 0 && x <= v.w && y >= 0 && y <= v.h);
  // Each can be chosen on its own: from its own dot, the nearest point is itself.
  for (const [id, [x, y]] of Object.entries(at)) assert.equal(nearest(Object.entries(at).map(([i, [a, b]]) => [i, a, b]), x, y, 22), id);
});

test('reachFor turns 22 CSS px into map units with the rendered width', () => {
  assert.equal(reachFor(1000, 343), 22 * 1000 / 343);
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

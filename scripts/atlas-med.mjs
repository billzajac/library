// The Meditations part of the Atlas, read from the Meditations app (the data repo, read only).
//
// Reads <repo>/app/data/{world,places,map,pages}.json and the app's own rules (app/js/text/world.js: dateLabel,
// validWorld; app/js/text/notes.js: srcLabel), checks every field the page shows, and returns the `med` block that
// scripts/build-atlas.mjs writes into site/atlas/data/atlas.json. The Library writes no second text: a field that is
// missing stops the build with the file, the id and the field.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP_URL = 'https://meditations.windupworkshop.com/';
const STRIP = { from: 156, to: 180 }; // the reign (161–180) and five years before it, as the Han events begin in 156
// The About card says "this page"; on the Atlas that is wrong, so the one sentence goes.
const LOCAL_SENTENCE = /\s*The Greek title at the top of this page is the start of that phrase\./;

// Places drawn for reference, as the Tao map draws Beijing: the two capitals that the wide view sets side by side.
// A place that an event or a line names is a story place, not a reference.
const REF = ['luoyang', 'ctesiphon'];
const listOf = (x) => (Array.isArray(x) ? x : x ? [x] : []);

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isStr = (s) => typeof s === 'string' && s.length > 0;
const json = (repo, f) => JSON.parse(readFileSync(join(repo, 'app/data', f), 'utf8'));

/** Throw `<where>: <field>` for every field that fails its check. checks: [[field, test]]. */
function need(where, obj, checks) {
  for (const [field, ok] of checks) if (!ok(obj?.[field])) throw new Error(`${where}: ${field} is missing or has the wrong shape`);
}

/** The phase that holds an event: the one it names, else the first whose years hold its from (world-sheet.js phaseOf). */
function phaseOf(e, phases) {
  if (e.phase) {
    const own = phases.find((p) => p.id === e.phase);
    if (!own) throw new Error(`world.json event ${e.id}: phase "${e.phase}" is not in world.json phases`);
    return own;
  }
  const p = phases.find((x) => e.from >= x.from && e.from <= x.to);
  if (!p) throw new Error(`world.json event ${e.id}: no phase holds the year ${e.from}`);
  return p;
}

export async function medAtlas(repo, { commit = null, dirty = false } = {}) {
  const text = await import(pathToFileURL(join(repo, 'app/js/text/world.js')));
  const notes = await import(pathToFileURL(join(repo, 'app/js/text/notes.js')));
  const world = json(repo, 'world.json');
  if (!text.validWorld(world)) throw new Error('world.json: not the shape the Meditations app reads (its validWorld refuses it)');
  const placesDoc = json(repo, 'places.json');
  const mapDoc = json(repo, 'map.json');
  const pages = json(repo, 'pages.json');

  // ---- places.json
  if (!Array.isArray(placesDoc.places)) throw new Error('places.json: places is missing');
  const placeById = new Map();
  for (const p of placesDoc.places) {
    need(`places.json place ${p?.id}`, p, [['id', isStr], ['name', isStr], ['lat', isNum], ['lon', isNum]]);
    placeById.set(p.id, p);
  }
  if (!/CC BY 3\.0/.test(placesDoc.licence || '')) throw new Error('places.json: licence is not CC BY 3.0 (Pleiades); the credit would be wrong');

  // ---- map.json
  const views = {};
  for (const [id, v] of Object.entries(mapDoc.views || {})) {
    need(`map.json view ${id}`, v, [
      ['window', (w) => Array.isArray(w) && w.length === 4 && w.every(isNum)], ['lat0', isNum], ['scale', isNum], ['w', isNum], ['h', isNum],
      ['land', isStr], ['rivers', (r) => Array.isArray(r) && r.every((x) => isStr(x?.d))],
    ]);
    views[id] = { window: v.window, lat0: v.lat0, scale: v.scale, w: v.w, h: v.h, land: v.land, rivers: v.rivers.map((r) => ({ name: r.name || '', d: r.d })) };
  }
  if (!Object.keys(views).length) throw new Error('map.json: views is missing');

  // ---- world.json
  const phases = [...(world.phases || [])].sort((a, b) => a.from - b.from).map((p) => {
    need(`world.json phase ${p?.id}`, p, [['id', isStr], ['title', isStr], ['from', isNum], ['to', isNum]]);
    return { id: p.id, title: p.title, from: p.from, to: p.to, events: [] };
  });
  if (!phases.length) throw new Error('world.json: phases is missing');
  const events = {};
  const seen = new Set();
  for (const e of world.events) {
    if (seen.has(e.id)) throw new Error(`world.json: event id "${e.id}" is used twice`);
    seen.add(e.id);
  }
  const sorted = [...world.events].sort((a, b) => a.from - b.from || (a.order ?? 0) - (b.order ?? 0));
  for (const e of sorted) {
    need(`world.json event ${e.id}`, e, [['title', isStr], ['happened', isStr], ['scope', isStr]]);
    // The app's rule: a place is one id, a list, or "" (no place).
    const ids = [e.place].flat().filter(Boolean);
    for (const id of ids) if (!placeById.has(id)) throw new Error(`world.json event ${e.id}: place "${id}" is not in places.json`);
    const sources = [];
    for (const src of [...listOf(e.src), ...listOf(e.dateSrc)]) {
      if (!sources.some((x) => x.id === src.id)) sources.push({ id: src.id, label: notes.srcLabel(src) });
    }
    const to = e.to ?? e.from;
    events[e.id] = {
      id: e.id, from: e.from, to, label: text.dateLabel(e), ...(e.approx ? { approx: e.approx } : {}),
      ...(e.dateBasis ? { dateBasis: e.dateBasis } : {}), scope: e.scope, ...(e.region ? { region: e.region } : {}), title: e.title, happened: e.happened,
      places: ids, disputed: !!e.placeDisputed, chapters: e.chapters || [], sources,
    };
    phaseOf(e, phases).events.push(e.id);
  }
  const inStrip = (e) => e.from <= STRIP.to && e.to >= STRIP.from;
  const row = (scope) => Object.keys(events).filter((id) => events[id].scope === scope && inStrip(events[id]));
  const strip = { ...STRIP, rome: row('rome'), world: row('world') };
  // Object.keys keeps insertion order, which is the sorted order above.

  // ---- The places a reader can choose: only those that an event or a manuscript line names.
  for (const l of world.lines || []) {
    need(`world.json line ${l?.place}`, l, [['name', isStr], ['readings', (r) => Array.isArray(r) && r.length > 0 && r.every(isStr)], ['ref', isStr]]);
  }
  const lineOf = new Map((world.lines || []).map((l) => [l.place, l]));
  for (const id of REF) if (!placeById.has(id)) throw new Error(`places.json: reference place "${id}" is missing`);
  const named = new Set([...Object.values(events).flatMap((e) => e.places), ...lineOf.keys()]);
  for (const id of lineOf.keys()) if (!placeById.has(id)) throw new Error(`world.json line ${id}: place "${id}" is not in places.json`);
  const places = placesDoc.places.filter((p) => named.has(p.id) || REF.includes(p.id)).map((p) => {
    const l = lineOf.get(p.id);
    return {
      id: p.id, name: p.name, lat: p.lat, lon: p.lon, ...(p.pleiades ? { pleiades: p.pleiades } : {}),
      ...(p.approx ? { approx: true, basis: p.basis || '' } : {}),
      ...(!named.has(p.id) ? { ref: true } : {}),
      ...(l ? { line: { name: l.name, readings: l.readings, ref: l.ref } } : {}),
    };
  });
  for (const p of places) if (p.approx && !isStr(p.basis)) throw new Error(`places.json place ${p.id}: basis is missing (approx needs it)`);

  // ---- About card "survival" (pages.json)
  const card = (pages.about?.cards || []).find((c) => c.id === 'survival');
  if (!card || !isStr(card.title) || !isStr(card.body)) throw new Error('pages.json about card survival: title or body is missing');
  const body = card.body.replace(LOCAL_SENTENCE, '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean).join('\n\n');
  const made = { title: card.title, body, lines: (world.lines || []).map((l) => `${l.name}: ${l.readings.join(', or ')}`) };

  // ---- Credit
  const usesHhs = Object.values(events).some((e) => e.sources.some((x) => x.id.startsWith('hhs:')));
  const credit = [
    { text: 'Places: Pleiades, the gazetteer of ancient places, and its contributors', href: 'https://pleiades.stoa.org/', licence: 'CC BY 3.0', note: 'changed' },
    { text: 'Events, phases and the About text: the Meditations app', href: APP_URL, licence: 'CC BY-SA 4.0' },
    ...(usesHhs ? [{ text: 'Hou Hanshu text: the Kanseki Repository (Kanripo)', href: 'https://github.com/kanripo/KR2a0009', licence: 'CC BY-SA 4.0' }] : []),
    { text: 'Land and rivers: Natural Earth', href: 'https://www.naturalearthdata.com/', licence: 'Public domain' },
  ];

  return { commit, dirty, credit, views, places, lines: world.lines, phases, events, strip, made };
}

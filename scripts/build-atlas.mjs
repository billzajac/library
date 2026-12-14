#!/usr/bin/env node
// Build site/atlas/data/atlas.json and copy the pictures, strokes, and script forms the Atlas shows.
//
// The facts come from the two apps, so the Atlas never keeps a second, drifting copy of them:
//   tao-of-power:    app/data/{map,art,culture,lexicon}.json, app/data/strokes/, and the
//                    PLACES, RIVER_LABELS, DYNASTIES, BOOK tables in app/js/views/about.js
//   book-of-changes: app/js/text/story.js (TIMELINE, PEOPLE, CREDITS, YI_STEPS, NAMES), app/js/text/art.js
// Run it again after either app changes those files:
//   node scripts/build-atlas.mjs [--tao ../tao-of-power] [--yi ../book-of-changes] [--med ../marcus]
// The Meditations part reads app/data/{world,places,map,pages}.json of the Meditations app (read only): see scripts/atlas-med.mjs.
// Script forms (oracle, bronze, seal) are vendored once by scripts/vendor-forms.py.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { medAtlas } from './atlas-med.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return resolve(ROOT, i > 0 ? process.argv[i + 1] : d); };
const TAO = arg('--tao', '../tao-of-power');
const YI = arg('--yi', '../book-of-changes');
const MED = arg('--med', '../marcus');
const OUT = join(ROOT, 'site/atlas');
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** Take `const NAME = <literal>;` out of a source file and evaluate the literal (data only, no calls). */
function constFrom(src, name) {
  const start = src.indexOf(`const ${name} = `);
  if (start < 0) throw new Error(`${name} not found`);
  let i = src.indexOf('=', start) + 1, depth = 0, q = null, begun = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; } // line comment
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; if (i <= 0) break; continue; } // block comment
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '[' || c === '{') { depth++; begun = true; }
    if (c === ']' || c === '}') depth--;
    if (begun && depth === 0) break;
  }
  if (!begun || depth !== 0 || i >= src.length) throw new Error(`${name}: could not find the end of its literal`);
  const lit = src.slice(src.indexOf('=', start) + 1, i + 1);
  return new Function(`return (${lit});`)();
}

// ---- Tao Te Jing -------------------------------------------------------------------------------------------------
const aboutSrc = readFileSync(join(TAO, 'app/js/views/about.js'), 'utf8');
const PLACES = constFrom(aboutSrc, 'PLACES');
const RIVER_LABELS = constFrom(aboutSrc, 'RIVER_LABELS');
const DYNASTIES = constFrom(aboutSrc, 'DYNASTIES');
const BOOK = constFrom(aboutSrc, 'BOOK');
const map = json(join(TAO, 'app/data/map.json'));
const taoArt = json(join(TAO, 'app/data/art.json'));
const culture = json(join(TAO, 'app/data/culture.json'));
const lexicon = json(join(TAO, 'app/data/lexicon.json'));

// ---- Yi Jing -----------------------------------------------------------------------------------------------------
const story = await import(pathToFileURL(join(YI, 'app/js/text/story.js')));
const yiArt = await import(pathToFileURL(join(YI, 'app/js/text/art.js')));

// Era spans in years (BCE negative), from the date strings in DYNASTIES. The Five Dynasties (907–960) sit
// between Tang and Song; the tables name no art or events for them.
const SPANS = {
  Shang: [-1600, -1046], Zhou: [-1046, -256], Qin: [-221, -206], Han: [-206, 220], Division: [220, 589],
  Sui: [581, 618], Tang: [618, 907], Song: [960, 1279], Yuan: [1271, 1368], Ming: [1368, 1644],
  Qing: [1644, 1912], Republic: [1912, 1949], 'People’s Republic': [1949, 2026],
};
/** The era whose span holds year y (the later era where two overlap). A year in no span fails the build. */
const eraOf = (y) => {
  let best = null;
  for (const [name, [a, b]] of Object.entries(SPANS)) if (y >= a && y <= b) best = name;
  if (!best) throw new Error(`year ${y} is in no era of SPANS (a gap such as 907–960?): add the era or move the event`);
  return best;
};

// ---- Pictures ----------------------------------------------------------------------------------------------------
mkdirSync(join(OUT, 'art'), { recursive: true });
/** Copy a picture, shrunk so its long side is at most `max` px (macOS sips). Returns the site path. */
function pic(src, name, max) {
  const dest = join(OUT, 'art', name);
  // Redo the picture when the app's file is newer. Work on a temp file, so a failed sips leaves no half-made picture.
  if (!existsSync(dest) || statSync(src).mtimeMs > statSync(dest).mtimeMs) {
    const tmp = `${dest}.tmp.jpg`;
    copyFileSync(src, tmp);
    const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', tmp], { encoding: 'utf8' });
    const w = Number(out.match(/pixelWidth:\s*(\d+)/)?.[1]), hgt = Number(out.match(/pixelHeight:\s*(\d+)/)?.[1]);
    if (!w || !hgt) throw new Error(`sips could not read ${src}`);
    // sips -Z also enlarges, so resize only a picture whose long side is over max.
    if (Math.max(w, hgt) > max) execFileSync('sips', ['-Z', String(max), '-s', 'formatOptions', '70', tmp], { stdio: 'ignore' });
    renameSync(tmp, dest);
  }
  return `art/${name}`;
}
const art = [];
const usedIn = (id) => Object.entries(taoArt.passages).filter(([, l]) => l.some((e) => e.id === id)).map(([n]) => Number(n));
function taoPicture(id, extra = {}) {
  const a = taoArt.catalog[id];
  if (!a) throw new Error(`no art ${id}`);
  if (!/public domain|cc0/i.test(a.license)) throw new Error(`${id}: license ${a.license}`);
  if (art.some((x) => x.id === id)) return id;
  const file = join(TAO, 'app', a.file);
  const thumb = join(TAO, 'app', a.file.replace(/^art\//, 'art/thumbs/'));
  art.push({
    id, text: 'tao', title: a.title, titleZh: a.titleZh || null, artist: a.artist, date: a.date, collection: a.collection,
    alt: a.alt || a.title, source: a.source, license: a.license,
    src: pic(file, `${id}.jpg`, 1200), thumb: pic(existsSync(thumb) ? thumb : file, `${id}-t.jpg`, 480),
    passages: usedIn(id), ...extra,
  });
  return id;
}
function yiPicture(id, a, extra = {}) {
  if (art.some((x) => x.id === id)) return id;
  const file = join(YI, 'app', a.src);
  art.push({
    id, text: 'yi', title: a.title, titleZh: null, artist: a.artist || null, date: a.date || null, collection: a.where || null,
    alt: a.alt, source: a.source, license: 'Public domain or CC0 (Wikimedia Commons)', why: a.why || a.caption || null,
    src: pic(file, `${id}.jpg`, 1200), thumb: pic(join(YI, 'app', a.sm || a.src), `${id}-t.jpg`, 480), passages: [], ...extra,
  });
  return id;
}

// Eras, with their pictures and "the book in this age".
const eras = DYNASTIES.map(([name, dates, area, arts, note]) => {
  if (!SPANS[name]) throw new Error(`era "${name}" in the Tao app has no span in SPANS`);
  return { name, dates, span: SPANS[name], area, note,
  art: arts.filter((id) => taoArt.catalog[id]).map((id) => taoPicture(id, { era: name })),
  tao: (BOOK[name] || []).map(([label, text]) => ({ label, text })) };
});

// The Yi Jing timeline: its own events, each set in its era, with what happened elsewhere.
const yiEvents = story.TIMELINE.map((e) => {
  let photo = null;
  if (e.photo) {
    const id = `yi-${basename(e.photo.src, '.jpg')}`;
    yiPicture(id, { ...e.photo, title: e.photo.caption, alt: e.photo.alt });
    photo = id;
  }
  return { year: e.year, when: e.when, era: eraOf(e.year), book: e.book, world: e.world, more: e.more, photo };
});

// More pictures for the gallery: calligraphy, the figure of Laozi, landscapes the notes use.
const GALLERY_TAO = [
  'laozi-ox-zhanglu', 'yinxi-woodblock', 'confucius-laozi-rubbing', 'bamboo-slips', 'mi-fu-grass', 'song-lizong-poem',
  'guo-xi-early-spring', 'fan-kuan-travelers', 'dong-yuan-riverbank', 'wang-ximeng', 'cook-ding-han', 'liang-kai-immortal',
  'hokusai-yoro-falls', 'sengai-shapes', 'hanshan-shide', 'chen-zhixu',
];
for (const id of GALLERY_TAO) if (taoArt.catalog[id]) taoPicture(id);
for (const [tri, a] of Object.entries(yiArt.TRIGRAM_ART)) yiPicture(`yi-tri-${basename(a.src, '.jpg').replace(/^tri-/, '')}`, a, { trigram: tri });
yiPicture('yi-wang-xizhi-geese', yiArt.JOURNAL_ART);
yiPicture('yi-fuxi', { src: 'art/fuxi-guo-xu.jpg', ...story.PEOPLE.find((p) => p.id === 'fuxi').photo,
  title: 'Fuxi, the maker of men', artist: 'Guo Xu', date: '1503', where: 'Shanghai Museum' });

// ---- People ------------------------------------------------------------------------------------------------------
mkdirSync(join(OUT, 'art/people'), { recursive: true });
const people = story.PEOPLE.map((p) => ({
  id: p.id, text: 'yi', zh: p.zh, name: p.name, dates: p.dates, story: p.story,
  face: p.face ? pic(join(YI, 'app', p.face), `people/${p.id}.jpg`, 160).replace(/^art\/people/, 'art/people') : null,
  source: p.photo?.source || null,
}));

// ---- Echoes: works of our time that answer a passage of the Tao Te Jing ------------------------------------------
const works = new Map();
for (const [n, list] of Object.entries(culture.passages)) {
  for (const w of list) {
    // The same work can carry another id, or another spelling of its maker, under each passage: merge by title,
    // year, and kind, and keep the fullest maker line.
    const k = `${w.title}|${w.year}|${w.kind}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, '');
    if (works.has(k) && (w.creator || '').length > works.get(k).creator.length) works.get(k).creator = w.creator;
    if (!works.has(k)) works.set(k, { id: w.id, kind: w.kind, title: w.title, creator: w.creator, year: w.year ?? null, link: w.link, notes: [] });
    // A work can answer several passages, each with its own reason, and say the opposite of only some of them.
    works.get(k).notes.push({ passage: Number(n), why: w.why, contrast: !!w.contrast });
  }
}

// ---- Characters --------------------------------------------------------------------------------------------------
mkdirSync(join(OUT, 'strokes'), { recursive: true });
if (!existsSync(join(OUT, 'forms/forms.json'))) console.warn('WARNING: site/atlas/forms/forms.json is missing: run scripts/vendor-forms.py, or the page shows only the brush stage.');
const forms = existsSync(join(OUT, 'forms/forms.json')) ? json(join(OUT, 'forms/forms.json')) : {};
// Strokes the apps did not extract come from the same Make Me a Hanzi file their build reads (git-ignored, local).
const GRAPHICS = [join(TAO, 'sources/raw/hanzi/graphics.txt'), join(YI, 'sources/raw/hanzi/graphics.txt')].find(existsSync);
function strokesFromGraphics(c) {
  if (!GRAPHICS) return null;
  const line = readFileSync(GRAPHICS, 'utf8').split('\n').find((l) => l.startsWith(`{"character":"${c}"`));
  if (!line) return null;
  const g = JSON.parse(line);
  return { c, strokes: g.strokes, medians: g.medians };
}
const CHARS = '道德經易無有水心名谷母一';
const hex = (c) => c.codePointAt(0).toString(16);
const chars = [...CHARS].map((c) => {
  const strokeSrc = [join(TAO, 'app/data/strokes', `${hex(c)}.json`), join(YI, 'app/data/strokes', `${hex(c)}.json`)].find(existsSync);
  let strokePath = null;
  if (strokeSrc) copyFileSync(strokeSrc, join(OUT, 'strokes', `${hex(c)}.json`));
  else {
    const g = strokesFromGraphics(c);
    if (g) writeFileSync(join(OUT, 'strokes', `${hex(c)}.json`), JSON.stringify(g));
    else console.warn(`WARNING: no stroke data for ${c}`);
  }
  if (existsSync(join(OUT, 'strokes', `${hex(c)}.json`))) strokePath = `strokes/${hex(c)}.json`;
  const e = lexicon[c] || {};
  const out = {
    c, py: e.py || [], def: e.def || '', senses: e.senses || [], shuowen: e.shuowen || null, shuowenEn: e.shuowenEn || null,
    parts: e.parts || [], story: e.story || null, gap: e.gap || null, strokes: strokePath,
    forms: forms[c] || null, text: 'tao',
  };
  if (c === '易') { // The Yi Jing app tells this character's story in three steps (story.js YI_STEPS).
    out.text = 'yi';
    out.steps = story.YI_STEPS.map(({ title, text }) => ({ title, text }));
  }
  return out;
});
copyFileSync(join(YI, 'app/data/strokes/ARPHICPL.TXT'), join(OUT, 'strokes/ARPHICPL.TXT'));

// ---- Map ---------------------------------------------------------------------------------------------------------
const places = PLACES.map(([lon, lat, name, what, side, type]) => ({ lon, lat, name, what, side, type: type || 'place', texts: ['tao'] }));
// Places in the Yi Jing story. Each line repeats what the Yi Jing app's About page and timeline say.
const yiPlaces = [
  { lon: 120.38, lat: 36.07, name: 'Qingdao', what: 'where Richard Wilhelm made his German translation (1924) with the scholar Lao Naixuan', side: 'right', type: 'place' },
];
for (const p of yiPlaces) places.push({ ...p, texts: ['yi'] });
// Both apps name these two (Tao: About map; Yi: About, “What the record shows”).
for (const name of ['Anyang', 'Zhouyuan']) {
  const p = places.find((x) => x.name === name);
  if (!p) throw new Error(`${name} is missing from the Tao app's map`);
  p.texts.push('yi');
}
places.find((p) => p.name === 'Beijing').ref = true; // a reference point, not part of either story
const mw = places.find((p) => p.name === 'Mawangdui tomb');
mw.texts.push('yi');
mw.what += '. The same tomb held a silk Yi Jing, with the hexagrams in another order and some under other names';
const qf = places.find((p) => p.name === 'Qufu');
qf.texts.push('yi');
qf.what += '. Tradition says he read the Changes until its leather cords broke three times';

// Words that point at "this site" in an app point elsewhere on the Atlas: name the app instead.
const HERE = {
  tao: [[/on this site/g, 'in the Tao Te Jing app'], [/in this app/g, 'in the Tao Te Jing app']],
  yi: [[/that you read on this site/g, 'that the Yi Jing app translates'], [/You can see it on the Browse page\./g, 'The Yi Jing app’s Browse page shows it.'],
    [/Try it under Binary and logic\./g, 'The Yi Jing app’s About page lets you try it.'], [/The notes on this site quote/g, 'The Yi Jing app’s notes quote'],
    [/Follow the circle on the Browse page/g, 'Follow the circle on the Yi Jing app’s Browse page'], [/The painting on the Cast page shows him\./g, 'A painting of him is in the gallery below.'], [/the one this site quotes/g, 'the one the Yi Jing app quotes']],
};
const here = (t, str) => HERE[t].reduce((x, [re, to]) => x.replace(re, to), str);
for (const e of eras) { e.note = here('tao', e.note); for (const t of e.tao) t.text = here('tao', t.text); }
for (const e of yiEvents) { e.book = here('yi', e.book); e.more = here('yi', e.more); }
for (const p of people) p.story = here('yi', p.story);
// ---- Meditations -------------------------------------------------------------------------------------------------
const git = (...a) => execFileSync('git', ['-C', MED, ...a], { encoding: 'utf8' }).trim();
const medCommit = git('rev-parse', 'HEAD');
const medDirty = git('status', '--porcelain') !== '';
if (medDirty) console.warn(`WARNING: ${MED} has uncommitted changes; atlas.json records commit ${medCommit.slice(0, 7)} but reads the working files.`);
const med = await medAtlas(MED, { commit: medCommit, dirty: medDirty });

const leftover = JSON.stringify([eras, yiEvents, people, med.made]).match(/[^."]{0,40}(this site|this app|this page|on the Browse page|the Cast page)[^."]{0,20}/g);
if (leftover) throw new Error(`still points at "this site": ${leftover.join(' | ')}`);

const data = {
  built: new Date().toISOString().slice(0, 10),
  map: { ...map, places, rivers: map.rivers, riverLabels: RIVER_LABELS },
  eras, yiEvents, people, works: [...works.values()].sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.title.localeCompare(b.title)), chars, art,
  yiNames: story.NAMES,
  med,
};
mkdirSync(join(OUT, 'data'), { recursive: true });
writeFileSync(join(OUT, 'data/atlas.json'), JSON.stringify(data));
console.log(`atlas.json: ${eras.length} eras, ${yiEvents.length} Yi events, ${people.length} people, ${works.size} works, ${chars.length} characters, ${art.length} pictures, ${places.length} places, ${med.places.length} Roman places, ${Object.keys(med.events).length} events`);

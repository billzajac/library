import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normText, shows } from '../site/atlas/atlas-med.js';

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
const TABLE = { where: 'tao yi', when: 'tao yi', made: null, characters: 'tao yi', readers: 'tao yi', echoes: 'tao', art: 'tao yi', web: null, 'read-on': null };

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

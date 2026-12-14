import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { medAtlas } from '../scripts/atlas-med.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/med', import.meta.url));
const REAL = fileURLToPath(new URL('../../marcus', import.meta.url));

/** A copy of the fixture that `mutate({ world, places, map, pages })` may change before the build reads it. */
function copyWith(mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-med-'));
  cpSync(FIXTURE, dir, { recursive: true });
  const files = { world: 'app/data/world.json', places: 'app/data/places.json', map: 'app/data/map.json', pages: 'app/data/pages.json' };
  const docs = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, JSON.parse(readFileSync(join(dir, f), 'utf8'))]));
  mutate(docs);
  for (const [k, f] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(docs[k]));
  return dir;
}

const med = await medAtlas(FIXTURE, { commit: 'abc1234' });

test('medAtlas reads the fixture: named places, 2 phases, events in phases by the app\'s rule', () => {
  assert.equal(med.commit, 'abc1234');
  assert.equal(med.dirty, false);
  assert.deepEqual(med.phases.map((p) => p.id), ['first', 'after']);
  assert.deepEqual(med.phases.find((p) => p.id === 'after').events, ['commodus']); // its own phase
  assert.ok(med.phases.find((p) => p.id === 'first').events.includes('death')); // 180: the first phase that holds it
  assert.ok(!med.phases.find((p) => p.id === 'after').events.includes('death'));
  assert.deepEqual(med.phases.find((p) => p.id === 'first').events, ['daqin', 'xianbei', 'huan', 'war', 'death']); // by year, then order
});

test('an event with a list of places shows under each', () => {
  assert.deepEqual(med.events.war.places, ['rome', 'carnuntum']);
});

test('place "" is no place', () => {
  assert.deepEqual(med.events.daqin.places, []);
  assert.ok(med.phases.some((p) => p.events.includes('daqin')));
  assert.ok(med.strip.world.includes('daqin'));
});

test('the Xianbei are in the world row', () => {
  assert.ok(med.strip.world.includes('xianbei'));
  assert.ok(med.strip.rome.includes('death'));
  assert.ok(!med.strip.rome.includes('xianbei'));
  assert.deepEqual([med.strip.from, med.strip.to], [156, 180]);
});

test('sources join src and dateSrc once', () => {
  assert.deepEqual(med.events.war.sources, [{ id: 'ha:marcus.1.5', label: 'Historia Augusta, Marcus 1.5' }]);
  assert.deepEqual(med.events.daqin.sources.map((x) => x.id), ['hhs:118.10']);
  assert.equal(med.events.daqin.sources[0].label, 'Hou Hanshu, juan 118, paragraph 10');
});

test('only named places are kept', () => {
  assert.deepEqual(med.places.map((p) => p.id).sort(), ['carnuntum', 'granua', 'rome']);
  const granua = med.places.find((p) => p.id === 'granua');
  assert.deepEqual(granua.line.readings, ['closes book 1', 'heads book 2']);
  assert.equal(granua.line.ref, '2.1');
  assert.equal(med.places.find((p) => p.id === 'rome').line, undefined);
});

test('made drops the app-local sentence', () => {
  assert.ok(!med.made.body.includes('at the top of this page'));
  assert.ok(!/this page/.test(med.made.body));
  assert.ok(med.made.body.includes('Haines leaves the question open.'));
  assert.ok(!/\n\n\n/.test(med.made.body));
  assert.deepEqual(med.made.lines, ['Among the Quadi, on the Granua: closes book 1 or heads book 2']);
});

test('made is the About card survival', () => {
  assert.equal(med.made.title, 'How the text survived');
});

test('labels follow the app\'s dateLabel', () => {
  assert.equal(med.events.huan.label, 'about 167–about 168');
  assert.equal(med.events.war.label, '170–175');
  assert.equal(med.events.death.label, '180');
});

test('approx and basis are kept', () => {
  assert.equal(med.events.daqin.approx, 'both');
  assert.equal(med.events.daqin.dateBasis, 'The chapter gives a Han year.');
  assert.match(med.events.daqin.happened, /the source does not say so/);
  assert.equal(med.places.find((p) => p.id === 'granua').approx, true);
  assert.match(med.places.find((p) => p.id === 'granua').basis, /Hron/);
});

test('credit names Pleiades CC BY 3.0 (changed), the app CC BY-SA 4.0, Kanseki, Natural Earth', () => {
  const by = (re) => med.credit.find((c) => re.test(c.text));
  assert.equal(by(/Pleiades/).licence, 'CC BY 3.0');
  assert.equal(by(/Pleiades/).note, 'changed');
  assert.match(by(/Pleiades/).href, /^https:\/\/pleiades/);
  assert.equal(by(/Meditations app/).licence, 'CC BY-SA 4.0');
  assert.equal(by(/Kanseki/).licence, 'CC BY-SA 4.0');
  assert.equal(by(/Natural Earth/).licence, 'Public domain');
});

test('views carry window, projection and shapes', () => {
  assert.deepEqual(Object.keys(med.views), ['empire', 'wide']);
  assert.deepEqual(Object.keys(med.views.wide).sort(), ['h', 'land', 'lat0', 'rivers', 'scale', 'w', 'window']);
});

test('a missing field fails with its name', async () => {
  const noLat = copyWith(({ places }) => { delete places.places.find((p) => p.id === 'rome').lat; });
  await assert.rejects(medAtlas(noLat), /places\.json place rome: lat/);
  const noLand = copyWith(({ map }) => { delete map.views.wide.land; });
  await assert.rejects(medAtlas(noLand), /map\.json view wide: land/);
  const unknown = copyWith(({ world }) => { world.events[0].place = ['rome', 'nowhere']; });
  await assert.rejects(medAtlas(unknown), /event war: place "nowhere" is not in places\.json/);
  const noCard = copyWith(({ pages }) => { pages.about.cards = []; });
  await assert.rejects(medAtlas(noCard), /pages\.json about card survival/);
  const noTitle = copyWith(({ world }) => { delete world.phases[0].title; });
  await assert.rejects(medAtlas(noTitle), /world\.json phase first: title/);
  const badPhase = copyWith(({ world }) => { world.events[0].phase = 'nope'; });
  await assert.rejects(medAtlas(badPhase), /event war: phase "nope"/);
});

test('the fixture dateLabel gives the same labels as the app\'s', async (t) => {
  const real = join(REAL, 'app/js/text/world.js');
  if (!existsSync(real)) return t.skip('../marcus is absent');
  const a = await import(pathToFileURL(real));
  const b = await import(pathToFileURL(join(FIXTURE, 'app/js/text/world.js')));
  const world = JSON.parse(readFileSync(join(FIXTURE, 'app/data/world.json'), 'utf8'));
  const cases = [...world.events, { from: 167, to: 168, approx: 'both' }, { from: 175, to: 180, approx: 'to' }, { from: 150, approx: 'from' }, { from: 1, to: 2, dateLabel: '1 May' }];
  for (const e of cases) assert.equal(b.dateLabel(e), a.dateLabel(e));
});

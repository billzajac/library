// The Library's chapter search (site/search/deep-data.js): merging the books' vectors, and when "All" or a pill
// uses chapter search or stays on word search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadModel, loadIndex, bytesHash } from '../site/search/core.js';
import { mergeBooks } from '../site/search/data.js';
import { mergeDeep, searchAllDeep, fillDeeps } from '../site/search/deep-data.js';
import { DEEP_DIM, toInt8, fnv, textHash } from '../site/search/deep.js';

const dir = new URL('../site/model/', import.meta.url);
const bin = readFileSync(new URL('potion-r29k-256-q4.bin', dir));
const model = loadModel(JSON.parse(readFileSync(new URL('potion-r29k-256-q4.json', dir), 'utf8')), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));

// Two books of two chapters, one doc each. Doc vectors lie at an angle in the first two dimensions.
const unit = (a) => { const v = new Float32Array(DEEP_DIM); v[0] = Math.cos(a); v[1] = Math.sin(a); return v; };
function book(id, angles) {
  const vecs = new Int8Array(angles.length * model.dim);
  const ix = { model: 'potion-r29k-256-q4', dim: model.dim, count: angles.length, vecsHash: bytesHash(vecs.buffer),
    docs: angles.map((_, i) => ({ type: 'passage', key: i + 1, title: `${id} ${i + 1}` })), text: angles.map(() => 'a quiet river') };
  const deepVecs = new Int8Array(angles.length * DEEP_DIM);
  angles.forEach((a, i) => deepVecs.set(toInt8(unit(a)), i * DEEP_DIM));
  return { part: { book: { id, title: id }, ix, vecs: vecs.buffer, lib: { v: 1, vecsHash: ix.vecsHash, docs: ix.docs.map(() => ({})) }, idx: loadIndex(ix, vecs.buffer) },
    deep: { vecs: deepVecs, units: angles.map((_, i) => i + 1), cutoff: 0.99 } };
}
const a = book('tao', [0.1, 1.2]), b = book('yijing', [0, 1.4]);
const { index, books } = mergeBooks([a.part, b.part]);
const q = 'how can I find peace when life is hard?';
const ctx = (deeps) => ({ encode: async () => unit(0), direction: unit(0), deeps, merged: mergeDeep(index, books, deeps) });

test('mergeDeep puts each book\'s vectors at its offset; a book without vectors has no chapters', () => {
  const m = mergeDeep(index, books, { yijing: b.deep });
  assert.deepEqual(m.ids, ['yijing']);
  assert.deepEqual(m.units, [0, 0, 1, 2]);
  assert.deepEqual([...m.vecs.subarray(2 * DEEP_DIM, 2 * DEEP_DIM + 2)], [...b.deep.vecs.subarray(0, 2)]);
});

test('All uses chapter search only when every book has vectors; else word search for all', async () => {
  const both = await searchAllDeep(model, q, index, books, ctx({ tao: a.deep, yijing: b.deep }));
  assert.equal(both.mode, 'deep');
  assert.deepEqual(both.rows.map(([d]) => index.docs[d].title), ['yijing 1', 'tao 1', 'tao 2', 'yijing 2']);
  assert.ok(both.rows.every(([, , e]) => e === 'chapter'));
  const one = await searchAllDeep(model, q, index, books, ctx({ yijing: b.deep }));
  assert.equal(one.mode, 'static');
  const none = await searchAllDeep(model, q, index, books, null);
  assert.equal(none.mode, 'static');
});

test('a pill uses chapter search for its own book when that book has vectors', async () => {
  const pill = await searchAllDeep(model, q, index, books, ctx({ yijing: b.deep }), { book: 'yijing' });
  assert.equal(pill.mode, 'deep');
  assert.ok(pill.rows.every(([d]) => index.docs[d].book === 'yijing'));
  assert.equal((await searchAllDeep(model, q, index, books, ctx({ yijing: b.deep }), { book: 'tao' })).mode, 'static');
});

test('the off-topic filter empties All: off the answerable side and under every book\'s cut-off', async () => {
  const off = { ...ctx({ tao: a.deep, yijing: b.deep }), direction: unit(Math.PI) };
  off.merged.cutoff = { tao: 1.5, yijing: 1.5 };
  assert.deepEqual(await searchAllDeep(model, q, index, books, off), { mode: 'empty', rows: [] });
  off.merged.cutoff = { tao: 1.5, yijing: 0.5 };
  assert.equal((await searchAllDeep(model, q, index, books, off)).mode, 'empty', 'All takes the highest cut-off');
});

test('a quote of a text, one word, or no static model stays on word search', async () => {
  const c = ctx({ tao: a.deep, yijing: b.deep });
  assert.equal((await searchAllDeep(model, 'a quiet river', index, books, c)).mode, 'static');
  assert.equal((await searchAllDeep(model, 'river', index, books, c)).mode, 'static');
  assert.equal((await searchAllDeep(null, q, index, books, c)).mode, 'static');
});

test('fillDeeps: a book that loads late gets its vectors, and the merge follows the new offsets', async () => {
  // First only yijing loaded (offset 0); then tao arrives first in the list and yijing moves to offset 2.
  const early = mergeBooks([b.part]);
  const c = { encode: async () => unit(0), direction: unit(0), sha256: 'm', deeps: { yijing: b.deep }, merged: mergeDeep(early.index, early.books, { yijing: b.deep }) };
  const dj = (d) => ({ v: 1, dim: DEEP_DIM, count: 2, vecsHash: a.part.ix.vecsHash, textHash: textHash(a.part.ix), deepHash: fnv(d.vecs.buffer), modelSha: 'm', units: d.units, cutoff: d.cutoff, enabled: true });
  const fetchFn = async (url) => ({ ok: true, json: async () => dj(a.deep), arrayBuffer: async () => a.deep.vecs.buffer.slice(0), url });
  await fillDeeps(c, { index, books, parts: [a.part, b.part] }, { fetchFn });
  assert.deepEqual(c.merged.ids.sort(), ['tao', 'yijing']);
  assert.deepEqual(c.merged.units, [1, 2, 1, 2]);
  const pill = await searchAllDeep(model, q, index, books, c, { book: 'yijing' });
  assert.deepEqual(pill.rows.map(([d]) => index.docs[d].title), ['yijing 1', 'yijing 2']);
});

test('hubs: each book uses its own (chapter numbers collide); All uses none when one book has none; a pill uses its own', async () => {
  // Query at angle 0: plain scores yijing 1 = 1, tao 1 = 0.995, tao 2 = 0.36, yijing 2 = 0.17.
  const yHub = { ...b.deep, hub: [0, 0.9, 0] }, tHub = { ...a.deep, hub: [0, 0, 0] };
  const titles = (r) => r.rows.map(([d]) => index.docs[d].title);
  const m = mergeDeep(index, books, { tao: tHub, yijing: yHub });
  assert.deepEqual(m.hubs, { tao: tHub.hub, yijing: yHub.hub });
  assert.deepEqual(titles(await searchAllDeep(model, q, index, books, ctx({ tao: tHub, yijing: yHub }))), ['tao 1', 'tao 2', 'yijing 2', 'yijing 1'],
    'yijing 1 falls by its own hub; tao 1 keeps its score');
  assert.deepEqual(titles(await searchAllDeep(model, q, index, books, ctx({ tao: a.deep, yijing: yHub }))), ['yijing 1', 'tao 1', 'tao 2', 'yijing 2'],
    'tao has no hub: no hub for any book');
  assert.deepEqual(titles(await searchAllDeep(model, q, index, books, ctx({ tao: a.deep, yijing: yHub }), { book: 'yijing' })), ['yijing 2', 'yijing 1'],
    'the pill uses its own hub');
  const later = ctx({ yijing: yHub });
  later.deeps.tao = tHub;
  await fillDeeps(later, { parts: [a.part, b.part], index, books }, { fetchFn: async () => { throw new Error('not needed'); } });
  assert.deepEqual(titles(await searchAllDeep(model, q, index, books, later)), ['tao 1', 'tao 2', 'yijing 2', 'yijing 1'], 'a book added later counts');
});

test('chapter search in All keeps parallel docs: the book\'s hub counts them', async () => {
  const p = book('meditations', [0, 1.4]);
  p.part.ix.docs[0].type = 'parallel';
  p.part.idx = loadIndex(p.part.ix, p.part.vecs);
  const m = mergeBooks([a.part, p.part]);
  const c = { encode: async () => unit(0), direction: unit(0), deeps: {}, merged: mergeDeep(m.index, m.books, { tao: a.deep, meditations: p.deep }) };
  const all = await searchAllDeep(model, q, m.index, m.books, c);
  assert.equal(all.mode, 'deep');
  assert.equal(m.index.docs[all.rows[0][0]].title, 'meditations 1');
});

test('a book that books.json lists with hub: false ranks with a zero hub; the other books keep theirs', async () => {
  const yHub = { ...b.deep, hub: [0, 0.9, 0] }, tHub = { ...a.deep, hub: [0, 0.9, 0] };
  const off = mergeBooks([a.part, { ...b.part, book: { ...b.part.book, hub: false } }]);
  assert.equal(off.books.yijing.hub, false);
  const m = mergeDeep(off.index, off.books, { tao: tHub, yijing: yHub });
  assert.deepEqual(m.hubs, { tao: tHub.hub, yijing: [0, 0, 0] });
  const c = { encode: async () => unit(0), direction: unit(0), deeps: {}, merged: m };
  const titles = (r) => r.rows.map(([d]) => off.index.docs[d].title);
  assert.deepEqual(titles(await searchAllDeep(model, q, off.index, off.books, c)), ['yijing 1', 'tao 2', 'yijing 2', 'tao 1'],
    'tao 1 falls by its hub; yijing 1 keeps its score');
  assert.equal(mergeBooks([a.part]).books.tao.hub, undefined, 'no flag: the book\'s own hub');
});

// Search eval metrics (scripts/eval/metrics.mjs) and the shipped golden files (eval/golden/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unitOf, unitRanking, scoreCase, summarize, validateGolden, compareBaseline } from '../scripts/eval/metrics.mjs';

test('unitOf: number, array, string, zero', () => {
  assert.equal(unitOf(5), 5);
  assert.equal(unitOf([5, 'x']), 5);
  assert.equal(unitOf('legge'), null);
  assert.equal(unitOf([0, 0]), null);
  assert.equal(unitOf(['a', 1]), null);
});

test('unitRanking: distinct units in order; tagged keeps the other book in place', () => {
  const docs = [
    { key: 3, book: 'yijing' }, { key: [3, 1], book: 'yijing' }, { key: 'legge', book: 'yijing' },
    { key: 8, book: 'tao' }, { key: [5, 'n'], book: 'yijing' },
  ];
  const results = [[3, 0.6], [0, 0.5], [1, 0.4], [2, 0.3], [4, 0.2]];
  assert.deepEqual(unitRanking(results, docs), [8, 3, 5]);
  assert.deepEqual(unitRanking(results, docs, { tagged: true }), ['tao:8', 'yijing:3', 'yijing:5']);
  // Yi Jing 8 is expected; Tao 8 is first, and must not count.
  const s = scoreCase({ kind: 'concept', expect: ['yijing:3'] }, unitRanking(results, docs, { tagged: true }), 5);
  assert.equal(s.hit1, 0);
  assert.equal(s.rr, 0.5);
});

test('scoreCase: hits, recall, reciprocal rank', () => {
  const s = scoreCase({ kind: 'concept', expect: [5, 26] }, [3, 5, 26], 3);
  assert.deepEqual(s, { hit1: 0, hit3: 1, hit10: 1, recall10: 1, rr: 0.5, pass: true });
  assert.equal(scoreCase({ kind: 'concept', expect: [5, 26] }, [26, 1], 2).hit1, 1);
  assert.equal(scoreCase({ kind: 'concept', expect: [5, 26] }, [5, 1], 2).recall10, 0.5);
  const miss = scoreCase({ kind: 'concept', expect: [5] }, [1, 2, 3, 4], 4);
  assert.equal(miss.rr, 0);
  assert.equal(miss.pass, false);
});

test('scoreCase: a good answer past place 10 is no hit@10, but counts in rr', () => {
  const units = Array.from({ length: 15 }, (_, i) => i + 100);
  units[14] = 31;
  const s = scoreCase({ kind: 'concept', expect: [31] }, units, 15);
  assert.equal(s.hit10, 0);
  assert.equal(s.recall10, 0);
  assert.equal(s.rr, 1 / 15);
});

test('scoreCase and summarize: none cases pass only when nothing shows, and stay out of retrieval scores', () => {
  assert.equal(scoreCase({ kind: 'none' }, [], 0).pass, true);
  assert.equal(scoreCase({ kind: 'none' }, [], 2).pass, false);
  assert.deepEqual(summarize([{ empty: 1, pass: true }, { empty: 0, pass: false }]), { n: 2, empty: 0.5 });
});

test('summarize: means', () => {
  const m = summarize([{ hit1: 1, hit3: 1, hit10: 1, recall10: 1, rr: 1 }, { hit1: 0, hit3: 1, hit10: 1, recall10: 0.5, rr: 0.5 }]);
  assert.deepEqual(m, { n: 2, hit1: 0.5, hit3: 1, hit10: 1, recall10: 0.75, mrr: 0.75 });
});

test('validateGolden: units out of range, repeats, bad kinds, blank queries, expect on none', () => {
  const errs = validateGolden([
    { q: 'a', kind: 'concept', expect: [65] },
    { q: 'b', kind: 'odd', expect: [1] },
    { q: 'c', kind: 'none', expect: 8 },
    { q: '   ', kind: 'none' },
    { q: 'e', kind: 'concept', expect: [41, 41] },
    { q: 'd', kind: 'concept', expect: [64] },
  ], 64);
  assert.equal(errs.length, 5);
  assert.match(errs[0], /unit 65/);
});

test('the shipped golden files are valid', () => {
  for (const [file, max] of [['yijing', 64], ['tao', 81]]) {
    const cases = JSON.parse(readFileSync(new URL(`../eval/golden/${file}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(validateGolden(cases, max), [], file);
  }
});

test('compareBaseline: drops, the tolerance edge, missing parts, changed counts', () => {
  const base = { tao: { all: { n: 50, hit1: 0.14, mrr: 0.5 }, none: { n: 2, empty: 1 } } };
  assert.deepEqual(compareBaseline(base, base), []);
  const edge = { tao: { all: { n: 50, hit1: 0.12, mrr: 0.5 }, none: { n: 2, empty: 1 } } };
  assert.deepEqual(compareBaseline(base, edge), [], 'a drop of exactly 0.02 passes');
  const drop = { tao: { all: { n: 50, hit1: 0.10, mrr: 0.5 }, none: { n: 2, empty: 1 } } };
  assert.match(compareBaseline(base, drop)[0], /hit1: 14 -> 10/);
  assert.equal(compareBaseline({}, base).length, 1);
  assert.match(compareBaseline({}, {})[0], /no runs/);
  const fewer = { tao: { all: { n: 49, hit1: 0.2, mrr: 0.6 }, none: { n: 2, empty: 1 } } };
  assert.match(compareBaseline(base, fewer)[0], /50 cases in the baseline, 49 now/);
  const noKind = { tao: { all: base.tao.all } };
  assert.match(compareBaseline(base, noKind)[0], /none: not in this report/);
  const noScore = { tao: { all: { n: 50, hit1: 0.14 }, none: { n: 2, empty: 1 } } };
  assert.match(compareBaseline(base, noScore)[0], /mrr: missing/);
});

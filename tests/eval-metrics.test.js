// Search eval metrics (scripts/eval/metrics.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitOf, unitRanking, scoreCase, summarize, validateGolden } from '../scripts/eval/metrics.mjs';

test('unitOf: number, array, string, zero', () => {
  assert.equal(unitOf(5), 5);
  assert.equal(unitOf([5, 'x']), 5);
  assert.equal(unitOf('legge'), null);
  assert.equal(unitOf([0, 0]), null);
  assert.equal(unitOf(['a', 1]), null);
});

test('unitRanking: distinct units in order, no-unit docs and other books skipped', () => {
  const docs = [
    { key: 3, book: 'yijing' }, { key: [3, 1], book: 'yijing' }, { key: 'legge', book: 'yijing' },
    { key: 8, book: 'tao' }, { key: [5, 'n'], book: 'yijing' },
  ];
  const results = [[0, 0.5], [1, 0.4], [2, 0.3], [3, 0.3], [4, 0.2]];
  assert.deepEqual(unitRanking(results, docs), [3, 8, 5]);
  assert.deepEqual(unitRanking(results, docs, { book: 'yijing' }), [3, 5]);
});

test('scoreCase: hits, recall, reciprocal rank', () => {
  const s = scoreCase({ kind: 'concept', expect: [5, 26] }, [3, 5, 26], 3);
  assert.deepEqual(s, { hit1: 0, hit3: 1, hit10: 1, recall10: 1, rr: 0.5, pass: true });
  assert.equal(scoreCase({ kind: 'concept', expect: [5, 26] }, [26, 1], 2).hit1, 1);
  const miss = scoreCase({ kind: 'concept', expect: [5] }, [1, 2, 3, 4], 4);
  assert.equal(miss.rr, 0);
  assert.equal(miss.pass, false);
});

test('scoreCase: a none case passes only when nothing shows', () => {
  assert.equal(scoreCase({ kind: 'none' }, [], 0).pass, true);
  assert.equal(scoreCase({ kind: 'none' }, [], 2).pass, false);
});

test('summarize: means', () => {
  const m = summarize([{ hit1: 1, hit3: 1, hit10: 1, recall10: 1, rr: 1 }, { hit1: 0, hit3: 1, hit10: 1, recall10: 0.5, rr: 0.5 }]);
  assert.deepEqual(m, { n: 2, hit1: 0.5, hit3: 1, hit10: 1, recall10: 0.75, mrr: 0.75 });
});

test('validateGolden: flags units out of range and bad kinds', () => {
  const errs = validateGolden([
    { q: 'a', kind: 'concept', expect: [65] },
    { q: 'b', kind: 'odd', expect: [1] },
    { q: 'c', kind: 'none', expect: [1] },
    { q: 'd', kind: 'concept', expect: [64] },
  ], 64);
  assert.equal(errs.length, 3);
  assert.match(errs[0], /unit 65/);
});

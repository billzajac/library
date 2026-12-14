// Search eval metrics (scripts/eval/metrics.mjs) and the shipped golden files (eval/golden/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unitOf, unitRanking, scoreCase, summarize, validateGolden, compareBaseline, offTopicPass } from '../scripts/eval/metrics.mjs';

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

test('scoreCase: a contrast needs its target in the shown results and ahead of its rival', () => {
  const c = { kind: 'concept', expect: [35], aheadOf: 36 };
  for (const [units, targetRank, rivalRank, pass] of [
    [[8, 35, 36], 2, 3, true],
    [[8, 36, 35], 3, 2, false],
    [[35], 1, null, true],
    [[36], null, 1, false],
    [[], null, null, false],
  ]) {
    const s = scoreCase(c, units, units.length);
    assert.deepEqual(s.order, { targetRank, rivalRank, pass }, JSON.stringify(units));
  }
  assert.equal(scoreCase(c, [36, 35], 2).hit3, 1, 'a top-three hit can fail the contrast');
});

test('scoreCase: same-number chapters from another book occupy ranks without satisfying the contrast', () => {
  const c = { kind: 'concept', expect: [36], aheadOf: 35 };
  const units = ['tao:36', 'tao:35', 'yijing:35', 'yijing:36'];
  assert.deepEqual(scoreCase(c, units, 4, 'yijing').order, { targetRank: 4, rivalRank: 3, pass: false });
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
  for (const [file, max] of [['yijing', 64], ['tao', 81], ['meditations', 486]]) {
    const cases = JSON.parse(readFileSync(new URL(`../eval/golden/${file}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(validateGolden(cases, max), [], file);
  }
});

test('the shipped Yi Jing cases require opposite chapter orders for hiding talent and seeking recognition', () => {
  const cases = JSON.parse(readFileSync(new URL('../eval/golden/yijing.json', import.meta.url), 'utf8'));
  for (const [q, target, rival] of [
    ['hiding my talent in a bad situation', 36, 35],
    ['how can I get my talent noticed?', 35, 36],
  ]) {
    const c = cases.find((c) => c.q === q);
    assert.deepEqual(c?.expect, [target], q);
    assert.equal(c.aheadOf, rival, q);
  }
});

test('validateGolden: a contrast has one target and a different, in-range rival', () => {
  const c = { q: 'a', kind: 'concept', expect: [35], aheadOf: 36 };
  assert.deepEqual(validateGolden([c], 64), []);
  for (const invalid of [
    { ...c, expect: [35, 46] }, { ...c, aheadOf: 35 },
    { ...c, aheadOf: 0 }, { ...c, aheadOf: 65 }, { ...c, aheadOf: '36' },
    { q: 'a', kind: 'none', aheadOf: 36 },
  ]) {
    assert.ok(validateGolden([invalid], 64).length, JSON.stringify(invalid));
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

test('unitRanking: a doc with no unit in its key counts as the first unit it links to (a Greek word of Meditations)', () => {
  const docs = [{ key: 'ἀόργητος', units: [1, 7], book: 'meditations' }, { key: 'legge', book: 'yijing' }, { key: 'x', units: [], book: 'yijing' }];
  const results = [[0, 0.9], [1, 0.5], [2, 0.4]];
  assert.deepEqual(unitRanking(results, docs), [1]);
  assert.deepEqual(unitRanking(results, docs, { tagged: true }), ['meditations:1']);
});

test('offTopicPass: no unrelated question shows, and an answerable one may be empty only when it is known', () => {
  const known = { empty: ['How do you set a fair limit when someone asks too much?'] };
  assert.equal(offTopicPass([], []), true);
  assert.equal(offTopicPass(['recipe for banana bread without eggs'], []), false, 'an unrelated question that shows fails');
  assert.equal(offTopicPass([], ['How do you set a fair limit when someone asks too much?'], known), true);
  assert.equal(offTopicPass([], ['How do you set a fair limit when someone asks too much?']), false, 'no known list: an empty answerable fails');
  assert.equal(offTopicPass([], ['another question'], known), false, 'a question not on the list fails');
});

test('unitRanking: a word doc counts as its first valid linked unit', () => {
  const docs = [{ key: 'λόγος', units: [0, 'x', 7, 9], book: 'meditations' }];
  assert.deepEqual(unitRanking([[0, 0.9]], docs), [7]);
});

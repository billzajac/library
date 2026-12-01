import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { compareBaseline, scoreCase, summarize, unitRanking } from './library/scripts/eval/metrics.mjs';

const json = (path) => JSON.parse(readFileSync(path));
const { queries, rows } = json('pool.json');
const docs = rows.map(row => ({ book: row.b, key: row.n }));
const gate = process.argv.includes('--gate');
const candidate = json('candidate.json');
assert.equal(candidate.length, queries.length, 'expected candidate results for every query');
for (const [i, { target, q }] of queries.entries()) {
  assert.equal(candidate[i].target, target, 'candidate book differs at query ' + i);
  assert.equal(candidate[i].query, q, 'candidate query differs at query ' + i);
}

function reportFor(results) {
  const report = {};
  const orders = [];
  for (const book of ['yijing', 'tao']) {
    const indexes = new Map(queries.flatMap((q, i) => q.target === book ? [[q.q, i]] : []));
    const cases = gate ? json('library/eval/golden/' + book + '.json')
      : queries.filter(q => q.target === book && q.kind !== 'holdout');
    for (const surface of ['book', 'library']) {
      const merged = surface === 'library';
      const key = merged ? 'library/' + book : book;
      const scored = [];
      for (const query of cases) {
        assert(indexes.has(query.q), 'missing result for ' + query.q);
        const ids = results[indexes.get(query.q)][surface];
        for (const id of ids) {
          assert(Number.isInteger(id) && id >= 0 && id < rows.length, `${key}: invalid document ID ${id}`);
          if (!merged) assert.equal(rows[id].b, book, `document ${id} belongs to ${rows[id].b}, expected ${book}`);
        }
        const units = unitRanking(ids.map(id => [id]), docs, { tagged: merged });
        // The original scorer accepts pre-tagged units. The gate scorer tags its own labels.
        const expected = !gate && merged && query.expect
          ? { ...query, expect: query.expect.map(n => book + ':' + n) } : query;
        const score = scoreCase(expected, units, ids.length, gate && merged ? book : undefined);
        scored.push({ kind: query.kind, score });
        if (score.order) orders.push({ key, query, order: score.order });
      }
      const groups = { all: scored.filter(row => row.kind !== 'none'), ...Object.groupBy(scored, row => row.kind) };
      report[key] = Object.fromEntries(Object.entries(groups).map(([kind, cases]) =>
        [kind, summarize(cases.map(row => row.score))]));
    }
  }
  return { report, orders };
}

const { report: current } = reportFor(queries.map(q => ({ book: q.defaultBook, library: q.defaultAll })));
const { report: trial, orders } = reportFor(candidate);
if (gate) {
  // The canonical CLI evaluates both words-only runs with each book's own searchResults(null, ...).
  const published = json('published.json');
  for (const key of Object.keys(current)) assert.deepEqual(current[key], published[key], key);
  for (const key of ['tao:words', 'yijing:words']) trial[key] = published[key];
  const drops = compareBaseline(json('library/eval/baseline.json'), trial);
  console.log('Offline candidate against the accepted six-run baseline');
  console.log('Scores more than two percentage points below baseline:', drops.length);
  for (const drop of drops) console.log('  ' + drop);
  assert.equal(orders.length, 4, 'expected two required orders on each reader surface');
  for (const { key, query, order } of orders) {
    console.log(`${order.pass ? 'PASS' : 'FAIL'} ${key} ${JSON.stringify(query.q)}:`,
      `target ${query.expect[0]} = ${order.targetRank ?? 'absent'}, rival ${query.aheadOf} = ${order.rivalRank ?? 'absent'}`);
  }
  let abstentionPassed = true;
  if (process.argv.includes('--abstention')) {
    const { ungated, controlsPass } = json('abstention-audit.json');
    console.log('Held-out answerable and password controls:', controlsPass ? 'PASS' : 'FAIL');
    assert.equal(ungated.length, queries.length);
    let total = 0, changed = 0;
    for (const [i, q] of queries.entries()) {
      if (q.kind === 'holdout') continue;
      assert.equal(ungated[i].query, q.q);
      assert.equal(ungated[i].target, q.target);
      for (const surface of ['book', 'library']) {
        total++;
        if (!isDeepStrictEqual(ungated[i][surface], candidate[i][surface])) {
          console.log(`Changed golden results: ${q.target} ${surface} ${JSON.stringify(q.q)}`);
          changed++;
        }
      }
    }
    console.log(`Golden reader result lists preserved: ${total - changed}/${total}`);
    abstentionPassed = controlsPass && changed === 0;
  }
  const passed = !drops.length && orders.every(({ order }) => order.pass) && abstentionPassed;
  console.log('Offline gate:', passed ? 'PASS' : 'FAIL');
  process.exitCode = passed ? 0 : 1;
} else {
  for (const [label, report] of [['current', current], ['candidate.json', trial]]) {
    console.log(label);
    for (const [key, { concept }] of Object.entries(report)) {
      console.log(key, {
        cases: concept.n, top3: Math.round(concept.n * concept.hit3), top1: Math.round(concept.n * concept.hit1),
      });
    }
    console.log('Drops beyond two percentage points:', compareBaseline(current, report));
  }
}

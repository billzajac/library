import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('book results belong to that book and both surfaces require valid document IDs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chapter-ranking-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const metrics = join(dir, 'library/scripts/eval');
  mkdirSync(metrics, { recursive: true });
  copyFileSync(new URL('../eval/experiments/chapter-ranking/scores.mjs', import.meta.url), join(dir, 'scores.mjs'));
  copyFileSync(new URL('../scripts/eval/metrics.mjs', import.meta.url), join(metrics, 'metrics.mjs'));
  const rows = [{ b: 'tao', n: 1 }, { b: 'yijing', n: 1 }];
  const queries = rows.map(({ b }, i) => ({
    q: b, kind: 'concept', expect: [1], target: b, defaultBook: [i], defaultAll: [0, 1],
  }));
  writeFileSync(join(dir, 'pool.json'), JSON.stringify({ rows, queries }));
  const candidate = queries.map(q => ({ query: q.q, target: q.target, book: q.defaultBook, library: q.defaultAll }));
  function score(first) {
    writeFileSync(join(dir, 'candidate.json'), JSON.stringify([first, candidate[1]]));
    return spawnSync(process.execPath, ['scores.mjs'], { cwd: dir, encoding: 'utf8' });
  }
  const valid = score(candidate[0]);
  assert.equal(valid.status, 0, valid.stderr);
  const wrongBook = score({ ...candidate[0], book: [1] });
  assert.notEqual(wrongBook.status, 0);
  assert.match(wrongBook.stderr, /belongs to yijing, expected tao/);
  for (const surface of ['book', 'library']) {
    for (const id of [-1, 2, 0.5, '0']) {
      const invalid = score({ ...candidate[0], [surface]: [id] });
      assert.notEqual(invalid.status, 0);
      assert.match(invalid.stderr, /invalid document ID/);
    }
  }
});

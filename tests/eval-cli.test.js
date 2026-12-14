import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bytesHash, embed, loadModel, MODEL, toInt8 } from '../site/search/core.js';

test('the CLI enforces chapter order independently on each reader and protects the baseline', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'library-eval-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of ['package.json', 'scripts', 'site/model', 'site/search']) {
    cpSync(new URL(`../${path}`, import.meta.url), join(root, path), { recursive: true });
  }
  for (const path of ['eval/golden', 'book/app/data/search', 'book/app/js/core']) {
    mkdirSync(join(root, path), { recursive: true });
  }
  const write = (path, data) => writeFileSync(join(root, path), data);
  const json = (path, data) => write(path, JSON.stringify(data));
  json('site/search/books.json', [{ id: 'yijing', title: 'Yi Jing' }]);

  // Both documents match "water" by meaning alone. Their equal vectors keep them in index order.
  const meta = JSON.parse(readFileSync(join(root, `site/model/${MODEL}.json`), 'utf8'));
  const bin = readFileSync(join(root, `site/model/${MODEL}.bin`));
  const model = loadModel(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const water = toInt8(embed(model, 'water'));
  const vecs = Int8Array.from([...water, ...water]);
  const vecsHash = bytesHash(vecs.buffer);
  const docs = [{ key: 35, title: 'First' }, { key: 36, title: 'Second' }];
  json('book/app/data/search/index.json', { model: MODEL, dim: model.dim, count: 2, vecsHash, docs, text: ['first', 'second'] });
  json('book/app/data/search/library.json', { v: 1, vecsHash, docs: [{}, {}] });
  write('book/app/data/search/vecs.bin', vecs);
  cpSync(join(root, 'site/search/core.js'), join(root, 'book/app/js/core/search.js'));
  // A book with a different result order lets either reader fail on its own.
  const bookView = 'book/app/js/core/search-view.js';
  write(bookView, "import { searchResults as search } from './search.js';\nexport const searchResults = (...args) => search(...args).reverse();\n");
  // The fixture book has word search only: --static measures that. A book without chapter search fails --check
  // without --static (checked at the end).
  const run = (...flags) => spawnSync(process.execPath, ['scripts/eval-search.mjs', '--yijing', 'book', '--json', '--static', ...flags],
    { cwd: root, encoding: 'utf8' });

  for (const [target, rival, failingReader, passingReader] of [
    [35, 36, 'yijing', 'library/yijing'],
    [36, 35, 'library/yijing', 'yijing'],
  ]) {
    json('eval/golden/yijing.json', [{ q: 'water', kind: 'concept', expect: [target], aheadOf: rival }]);
    const plain = run();
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(plain.stderr, '');
    const scores = JSON.parse(plain.stdout);
    assert.deepEqual(Object.keys(scores).sort(), ['library/yijing', 'pill/yijing', 'yijing', 'yijing:words']);
    assert.equal(scores.yijing.concept.hit3, 1);
    assert.equal(scores['library/yijing'].concept.hit3, 1);
    assert.equal(scores['yijing:words'].concept.hit3, 0);
    const baseline = JSON.stringify(scores); // Same scores, distinct bytes from the CLI's indented output.
    write('eval/baseline.json', baseline);
    for (const flag of ['--check', '--update']) {
      const result = run(flag);
      assert.equal(result.status, 1, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), scores);
      assert.ok(result.stderr.includes(`FAIL ${failingReader} "water": target ${target} = 2, rival ${rival} = 1`), result.stderr);
      assert.ok(result.stderr.includes(`PASS ${passingReader} "water": target ${target} = 1, rival ${rival} = 2`), result.stderr);
      assert.equal(readFileSync(join(root, 'eval/baseline.json'), 'utf8'), baseline);
    }
  }

  // Both readers now rank 35 first. Words-only still misses both, but the update and check must succeed.
  write(bookView, '');
  json('eval/golden/yijing.json', [{ q: 'water', kind: 'concept', expect: [35], aheadOf: 36 }]);
  for (const flag of ['--update', '--check']) {
    const result = run(flag);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout)['yijing:words'].concept.hit3, 0);
    assert.equal(readFileSync(join(root, 'eval/baseline.json'), 'utf8'), result.stdout);
  }
  const noDeep = spawnSync(process.execPath, ['scripts/eval-search.mjs', '--yijing', 'book', '--json', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(noDeep.status, 1, noDeep.stderr);
  assert.ok(noDeep.stderr.includes('No chapter search in: Yi Jing'), noDeep.stderr);
  assert.ok(!noDeep.stderr.includes('Error'), noDeep.stderr);
});

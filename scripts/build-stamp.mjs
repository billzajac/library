// Writes site/build.json ({ sha }) for the footer (site/build-stamp.js): the commit being deployed. A tree with
// changes not committed gets no stamp (the commit would not name what is deployed), and the run says so.
import { execFileSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const out = new URL('../site/build.json', import.meta.url);
const dirty = git('status', '--porcelain', '--', 'site').length > 0;
if (dirty) {
  rmSync(out, { force: true });
  console.warn('build-stamp: site/ has changes not committed: no build in the footer');
} else {
  const sha = git('rev-parse', 'HEAD');
  writeFileSync(out, `${JSON.stringify({ sha })}\n`);
  console.log(`build-stamp: ${sha.slice(0, 7)}`);
}

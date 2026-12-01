// Chapter search in Node for the eval: the Library's encoder (site/model/bge, the same model the page loads) and
// each book's chapter vectors from its repo, merged as the page merges them (site/search/deep-data.js).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tokenize } from '../../site/search/core.js';
import { loadChunks, loadDeep, makeEncoder } from '../../site/search/deep.js';
import { mergeDeep } from '../../site/search/deep-data.js';

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

/** The Library's encoder and filter direction from site/model/bge. Throws when the chunks are missing (npm run build). */
export async function libraryEncoder(root) {
  const ort = await import('onnxruntime-web'); // loaded only when a book has chapter search
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const dir = join(root, 'site/model/bge');
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const missing = manifest.chunks.find((c) => !existsSync(join(dir, c.file)));
  if (missing) throw new Error(`site/model/bge/${missing.file} is missing: run npm run build`);
  const model = await loadChunks(manifest, (f) => ab(readFileSync(join(dir, f))));
  const vocab = new Map(JSON.parse(readFileSync(join(dir, manifest.vocab.file), 'utf8')).map((t, i) => [t, i]));
  const enc = await makeEncoder(ort, model, vocab, tokenize);
  return { encode: enc.encode, direction: Float32Array.from(manifest.direction), sha256: manifest.sha256 };
}

/**
 * The ctx of searchAllDeep over the merged index: each book's deep.json + deep.bin from its search folder
 * (dirs: book id -> folder), checked against its index and the Library's model. A book without paired vectors is
 * left out, as on the page.
 */
export function libraryDeep(enc, index, books, parts, dirs) {
  const deeps = {};
  for (const { book, ix } of parts) {
    const d = dirs[book.id];
    if (!existsSync(join(d, 'deep.json'))) continue;
    try {
      deeps[book.id] = loadDeep(JSON.parse(readFileSync(join(d, 'deep.json'), 'utf8')), ab(readFileSync(join(d, 'deep.bin'))), ix, enc.sha256);
    } catch (e) { console.error(`${book.title}: chapter vectors not used (${e.message})`); }
  }
  return { encode: enc.encode, direction: enc.direction, deeps, merged: mergeDeep(index, books, deeps) };
}

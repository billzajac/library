# BGE chapter search — plan

Spec: `docs/superpowers/specs/2026-11-30-bge-chapter-search-design.md` (revised after the deep panel).
Billy's decisions: ship BGE on device (not the projection); the reader loads it with one tap, remembered.

## Fixed facts (measured 2026-11-30)

- Model: Xenova/bge-small-en-v1.5 @ `ea104dac…`, `onnx/model_quantized.onnx` 34,014,426 B,
  SHA-256 `6c9c6101…7dbfe4`; vocab from `tokenizer.json` (`d241a60d…9e5c66`).
- Runtime: onnxruntime-web **1.23.2** exact: `ort.wasm.min.mjs` (49,856 B), `ort-wasm-simd-threaded.mjs`
  (20,321 B), `ort-wasm-simd-threaded.wasm` (11,905,541 B; 1.93 MB brotli). `numThreads = 1`.
- Cloudflare does not compress `.bin`/`.onnx` (live `curl -I`). First download ≈ 34.0 + 1.9 + ~0.1 MB ≈ 36–37 MB
  per site, plus the book's `deep.bin` (1.2 MB Yi Jing, 1.06 MB Tao).
- JS port (onnxruntime-web in Node, per-doc encoding, WordPiece from `search.js`) reproduces the experiment.
  Prototype gate (`scratchpad/proto/gate.mjs`): 4/4 orders, 0 drops; password query empty on every surface;
  fresh phrasings 10/10 on the Yi Jing page; 8/8 fresh unrelated questions empty.
- Projection alternative: 20 drops, password shows 40. Rejected.

## Shared module: `deep.js` (core, text-agnostic, no DOM)

Source of truth `book-of-changes/app/js/core/deep.js`; byte-identical copies in `tao-of-power/app/js/deep.js`
and `library/site/search/deep.js`; copy tests in Tao and Library.

- `bgeIds(text, vocab)`: `preTokenize` + `wordPiece` (imported from the search module), `[CLS] … [SEP]`,
  160 ids at most including both. Parity fixture from HF `tokenizers` (`tests/core/fixtures/bge-ids.json`).
- `makeEncoder(ort, modelBytes, vocab)` → `{ encode(text) }`: CLS row, L2-normalized Float32Array(384).
- `QUERY_PREFIX = 'Represent this sentence for searching relevant passages: '`.
- `routeDeep(q, idx, model)`: true when no `idx.texts` contains the normalized query, no `idx.names` entry
  contains it, `keywords(q).length >= 2`, an ASCII letter, and `knowsAWord(model, q)`. `idx` is the active
  corpus (the book; the merged index for Library "All").
- `chapterRank(qv, deep, { units, filter })`: docs with a lowercase ASCII letter and a unit; chapter score =
  mean of its 3 best; returns `[[bestDoc, score, false]]` sorted by score, ties by doc number.
- `mergeChapters(perBook, { limit: 40, reserved: 10 })` for Library "All".
- `makeGate(calibration, encode)` → direction (normalized answer centroid − normalized empty centroid);
  `cutoff(deep, units)` = max chapter-doc score of the 12 empty questions; `accepts(qv, scores, cutoff)`.
- `loadDeep(dj, buf, ix)`: checks `dj.v === 1`, `dj.enabled !== false`, `dj.vecsHash === ix.vecsHash`,
  `bytesHash(buf) === dj.deepHash`, length = count × 384; throws `index-mismatch` otherwise.
- `calibration.json` (core): the 12 + 12 questions from `eval/experiments/chapter-ranking/abstention-controls.json`.

## Build (each book)

- `scripts/core/vendor-bge.mjs`: download model + tokenizer from the pinned revision into
  `~/.cache/bge-small-en-v1.5/` (verify SHA-256), copy ORT files from `node_modules/onnxruntime-web/dist`
  (verify SHA-256), and write `app/model/bge/` (model in 4 MB chunks `model.000…`, `manifest.json` with chunk
  hashes, total, vocab) and `app/ort/`. Both folders git-ignored. Runs in `npm run build` before the search index.
- `scripts/core/deep-index.mjs`: encode each eligible doc (one per run, no batching) with `deep.js` in Node;
  reuse vectors for unchanged texts from a git-ignored cache keyed by SHA-256 of model + text; write
  `app/data/search/deep.bin` + `deep.json` `{ v:1, model, modelSha, dim:384, count, vecsHash, deepHash,
  units, enabled:true }`. Committed, like `vecs.bin`.
- `scripts/check-deep.mjs` in `npm run check`: deep files pair with the index; `app/model/bge` and `app/ort`
  exist and match the manifest (so a deploy without them fails the check).
- devDependency `onnxruntime-web@1.23.2` (exact).

## Browser (each book)

- `sw.js` `LAZY`: `model/bge/` → `${APP}-bge-${BGE_VERSION}` before `model/`; `ort/` → same cache.
  `build-precache.mjs` skips both and hashes them for `BGE_VERSION`.
- CSP: add `'wasm-unsafe-eval'` to `script-src` in `app/index.html` (Yi Jing, Tao).
- `deep-load` (in core `search.js` for Yi Jing; `search-load.js` for Tao): `ort.env.wasm.wasmPaths = 'ort/'`,
  `numThreads = 1`, `proxy = false`; fetch manifest, chunks (progress), join, verify chunk hashes;
  create the session; fetch `deep.json` + `deep.bin`; build the gate. Any failure → static, message once.
- Opt-in: `localStorage['search.deep'] = 'on'` after the tap. When on, load on the first routed search.
- Search page:
  - Routed query, deep ready, filter "All": chapter rows (best doc per chapter, `renderResult`) under the
    heading "Closest chapters"; abstention → "Nothing close."
  - Routed query, deep not on: static results as today, plus one card above them: "Search by meaning finds
    closer chapters. Download it once (37 MB); then it works offline." Button "Download". Progress
    "Downloading… 12 of 37 MB". Failure: "Could not download. Showing word matches." Static stays.
  - Other filters, unrouted queries: static as today.
  - Each run takes a sequence number; an older async result is dropped.
- Kill switch: `deep.json` `enabled:false` → static.

## Library

- `npm run build` (new): `vendor-bge.mjs` (copy of the core script) → `site/model/bge/`, `site/ort/`
  (git-ignored); `deploy` runs build first.
- `site/search/deep.js` copy; `data.js` `loadDeep` per book (cross-origin, CORS already `*` on
  `/data/search/`); "All" goes deep only when every listed book has paired, enabled deep data with the same
  `modelSha`; a per-book pill goes deep for that book. Else static.
- `page.js`: the same opt-in card and states. No service worker (unchanged).

## Eval (`scripts/eval-search.mjs`)

- Book runs: when the book exports `deepSearch(model, q, idx, deepState)`, call it (async) with the deep data
  loaded in Node from the book's files and the model from the book's `app/model/bge`. Library runs call
  `searchAllDeep`. `:words` runs unchanged. Golden + baseline unchanged; no `--update`.
- New report lines (not gated): the four orders on the static path ("without the download"); fresh phrasings
  (`eval/probes-fresh.json`) ranks per surface; unrelated questions result counts.
- New gate lines: the password query and the 8 fresh unrelated questions show nothing on every surface; the
  48 held-out answerable controls keep results on every surface.

## Tests

- Tokenizer parity (HF fixture). Router truth table (literal phrase, name, single word, Han, two-keyword
  concept). `chapterRank` ties. `loadDeep` mismatch cases. Library partial states (one book missing deep,
  different `modelSha`, `enabled:false`). Sequence guard in the page (stale result dropped). Copy tests.
- Browser smoke at 390 px (`scripts/dev/drive.mjs`): tap Download, see progress, then chapter rows for
  "how can I get my talent noticed?"; offline reload still answers with BGE.

## Order

1. book-of-changes: deep.js + tests, build scripts, SW/CSP, page; `npm test`, `npm run check`, build.
2. tao-of-power: copy + page; tests, check, build.
3. library: copy, data/page, eval wiring, docs; `npm test`, `npm run eval -- --check`.
4. Review (code-reviewer + panel + ui-ux-expert), fix, re-verify.
5. Deploy books, then Library. Rerun the four checks against the live files (mirror) and report local vs live.

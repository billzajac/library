# BGE chapter search on device — design

Date: 2026-11-30. Status: superseded by `docs/superpowers/plans/2026-11-30-bge-chapter-search.md` and the code.
After the panel: the download is about 38 MB measured live (Cloudflare does not compress the model), it loads
after one tap (remembered; again only when the browser still holds it), and the off-topic controls are gated.
Billy chose this path ("Ship BGE on-device").

## Problem

The search eval (`npm run eval -- --check`, Library at `2f700be`) fails four required chapter orders:

| Run | Query | Target | Rival |
|---|---|---|---|
| yijing | hiding my talent in a bad situation | 36 absent | 35 absent |
| yijing | how can I get my talent noticed? | 35 absent | 36 = 25 |
| library/yijing | hiding my talent in a bad situation | 36 absent | 35 absent |
| library/yijing | how can I get my talent noticed? | 35 absent | 36 absent |

It also flags 12 aggregate drops (tao hit@3, yijing hit@3, library/yijing hit@1/hit@10/rec@10/MRR).

### Root causes (traced)

1. **Display.** `rank()` marks a doc `exact` when any one query keyword is a substring of its text
   (`get`, `bad`, `situation`). `visibleResults()` lists every exact doc before any meaning-only doc, and
   the page caps at 40. For "noticed", 292 docs are exact; for "hiding", 80. All 40 places go to exact
   docs. The meaning-only docs of 35 and 36 never show.
2. **Encoder.** The static model (`potion-r29k-256-q4`, 4-bit token table, mean of tokens) does not
   connect the query to the text. Bonus-free cosine for "noticed": 36's best docs score 0.254/0.245/0.243,
   35's 0.247/0.230/0.225, list top about 0.40. Mean-of-top-3 per chapter puts 35 at 60 of 64.
   Hexagram 35's indexed text does say it ("brings one's own bright inner power to light", "its quality
   becomes known", "a welcome at court opens a way for the lord to advance"), so this is an encoder limit,
   not a content gap.
3. **Why it passed before.** At `441996e` a hexagram 36 question started "in a bad situation…" (score
   0.509, a literal keyword hit). Commit `231dd32` reworded it. The "noticed" query never passed.

Ruled out: a ranking or cut-off change on static scores (cause 2 stays), and adding recognition wording
to hexagram 35/36 (overfits, and fresh paraphrases expose it).

### Reference

The offline experiment (`eval/experiments/chapter-ranking/`) with BGE-small-en-v1.5 int8 passed all four
orders and all six runs against the accepted baseline, and its abstention filter took the password query
to zero results while all 48 held-out answerable controls kept results. Remaining weak spots it found:
"noticed" places 35 at 14 (book) and 20 (Library); "the tension finally eases" fell from 3 to 16/17.

## Goal

Ship the experiment's chapter ranker, with its abstention filter, to the three reader search surfaces:
Yi Jing page, Tao page, Library page. The eval runs the shipped code. Golden files and
`eval/baseline.json` stay byte-identical; no `--update`.

Tao is in scope because Library "All" merges both books, and because the Tao page already fails the
baseline (hit@3 83 → 80).

## Design

### Files per site (lazy, never precached)

| File | Size (raw) | Where |
|---|---|---|
| `model/bge-small-int8.onnx` (split in chunks under 25 MiB, the Cloudflare asset limit) | 34.0 MB | each book app and Library |
| `model/bge-vocab.json` (WordPiece vocab, 30,522 tokens) | ~0.3 MB | same |
| `ort/ort-wasm-simd.wasm` + `ort/ort.wasm.min.mjs` (onnxruntime-web 1.23.x, wasm backend only, single thread) | ~11 MB | same |
| `data/search/deep.bin` (int8 doc vectors, 384 dims) + `deep.json` (dims, model hash, vecsHash pairing, gate) | YJ 1.2 MB, Tao 1.1 MB | each book |

Compressed total per site ≈ 29 MB (experiment measured 28.76 MB). Model and runtime chunks are verified
by SHA-256 at build and by a hash pairing at load, like `vecsHash`.

### Encoder (shared code)

- Tokenizer: BERT uncased WordPiece. Reuse `preTokenize`/`wordPiece` from `search.js` with the BGE vocab,
  `[CLS] … [SEP]`, truncate at 160 wordpieces. Parity test against `tokenizers` output on fixtures
  (the same pattern as `tests/core/fixtures/wordpiece.json`).
- Inference: onnxruntime-web, wasm backend, `numThreads = 1` (no cross-origin isolation needed).
  Output: CLS vector, L2-normalized.
- Query text: `"Represent this sentence for searching relevant passages: " + q`.
- Documents: no instruction. Encoded at build by the same module run in Node (onnxruntime-web runs in
  Node with the wasm backend), rounded to int8 ×127. One code path for build, eval, and browser.

### Routing (from `prepare.mjs`)

A query goes to the chapter ranker when all hold:
- no indexed text contains the whole normalized query, and no doc name equals it;
- at least two `keywords(q)`;
- an ASCII letter; `knowsAWord(staticModel, q)`.
Otherwise the current search answers, unchanged. Han-only, literal phrases, names, and single words
keep their present results.

### Chapter ranking (from `rank.py`)

- Score every eligible doc (text with a lowercase ASCII letter, exactly one unit) by dot product.
- Chapter score = mean of its 3 best doc scores (all, if fewer). The best doc represents the chapter.
- Book page: the top 40 chapters, one result row each (its best doc).
- Library "All": rank across books; each book keeps up to 10 places; fill to 40 by score.
- Results show under the existing list markup. The "Close in meaning" heading is not used for this list
  (open question Q3).

### Abstention (from `abstention.py`)

- Calibration: the 12 answerable + 12 unrelated questions from `abstention-controls.json`, encoded at
  build. Ship two numbers per surface: the direction vector (answer centroid − unrelated centroid,
  384 floats, shared) and the cut-off (max chapter-doc similarity of any unrelated calibration question).
  Library cut-off = max of the two books' cut-offs.
- Show the list when `q·direction ≥ 0` or the best doc similarity on that surface exceeds its cut-off.
  Else show "Nothing close".

### Load and offline

- Static search loads as today and answers at once. The BGE files start to load on the first search
  (not on page load). Until they are ready, or when they fail, the static search answers. When they
  arrive, the current query runs again (the same pattern as `fetchModel()` today).
- Book apps: `sw.js` caches `/model/`, `/ort/`, and `/data/search/` on first use (new lazy caches,
  versioned by hash). After one search online, BGE search works offline.
- `navigator.connection.saveData` true: do not auto-load; the static search answers (open question Q2).
- Library has no service worker today; it stays online-only, unchanged.
- The status line names the size once: "Loading better meaning search (about 29 MB, once)…".

### CSP

Book apps: add `'wasm-unsafe-eval'` to `script-src` in `app/index.html`. Nothing else changes; all files
stay same-origin. Library search page has no CSP meta; add none in this change.

### Eval

- `scripts/eval-search.mjs`: each book run calls the book's own async `searchResultsDeep` (which
  routes, then ranks) with the book's own encoder module; `library/*` calls Library's `searchAllDeep`.
  The `:words` runs stay as they are. The six-run gate, four orders, and baseline stay fixed.
- New fresh paraphrases file (`eval/probes-fresh.json`), written and frozen before the first run.
  Reported, not gated.
- Off-topic controls: the experiment's held-out sets plus the password query, reported per surface.

### Repos and order

1. book-of-changes core: encoder module, routing, chapter ranking, abstention, build step, SW, CSP.
2. tao-of-power: the same modules (Tao's `search-core.js` lineage; copy byte-for-byte where shared).
3. Library: same encoder; `searchAllDeep`; eval wiring.
Deploy books first (they serve `deep.*`), then Library.

## Open questions for the panel

- Q1. Commit the 34 MB model chunks to each of three repos, or fetch them at build from the pinned
  Hugging Face revision with a SHA-256 check (build then needs network)?
- Q2. Auto-load 29 MB on the first search, or behind a one-tap "Load better search (29 MB)" with the
  static search meanwhile? Save-Data handling?
- Q3. One row per chapter (best doc) vs. the current per-doc list; keep "Close in meaning"?
- Q4. Is a 40-chapter list (of 64) too long for an answer list? A shorter list lowers rec@10 risk only
  if the hit is inside it.
- Q5. Risk of build/browser numeric drift (ORT wasm in Node vs. browser) on the int8 doc vectors and the
  abstention edge.
- Q6. Anything that makes the gate measure something other than what ships.

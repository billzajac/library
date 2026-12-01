# Search Eval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Golden queries and a scoring command for search in the Yi Jing, the Tao Te Jing, and the merged Library.

**Architecture:** Pure metric functions in `scripts/eval/metrics.mjs` (tested); a CLI `scripts/eval-search.mjs` that loads the model and the book indexes from disk, runs `searchResults` from `site/search/core.js`, and scores against `eval/golden/*.json`.

**Tech Stack:** Node (ESM), `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-search-eval-design.md`

## Global Constraints

- Use the page's own code: `searchResults`, `loadIndex`, `loadModel` from `site/search/core.js`, `mergeBooks` from `site/search/data.js`.
- No LLM, no network at eval time. Book data comes from `../book-of-changes/app/data/search` and `../tao-of-power/app/data/search` by default.
- `--check` fails when a score is more than 0.02 under `eval/baseline.json`.

## Review Focus

- A doc whose key has no unit (a translator, a story, art) must not count as a hit, and must not crash the run.
- In the merged run, a Tao passage 8 must not count as a hit for a Yi Jing query that expects hexagram 8.
- A `none` query passes only when zero results show.
- A missing book directory gives a clear error that names the path and the flag.
- A golden case whose `expect` holds a unit outside the book (hexagram 65, passage 82) fails validation.

---

### Task 1: Metric functions

**Files:**
- Create: `scripts/eval/metrics.mjs`
- Test: `tests/eval-metrics.test.js`

**Interfaces:**
- Produces: `unitOf(key) -> number | null`; `unitRanking(results, docs, { book? }) -> number[]` (distinct units in the order shown, docs of another book skipped); `scoreCase(case, units, shownCount) -> { hit1, hit3, hit10, recall10, rr, pass }`; `summarize(scores) -> { n, hit1, hit3, hit10, recall10, mrr }`; `validateGolden(cases, maxUnit) -> string[]` (error messages).

- [ ] Write tests: `unitOf(5)===5`, `unitOf([5,'x'])===5`, `unitOf('legge')===null`, `unitOf([0,0])===null`; `unitRanking` dedups and skips other-book docs; `scoreCase` for expect `[5,26]` with units `[3,5,26]` gives hit1 0, hit3 1, rr 0.5, recall10 1; a `none` case passes only with shownCount 0; `validateGolden` flags unit 65 when maxUnit is 64.
- [ ] Run `npm test`: the new tests fail.
- [ ] Implement `scripts/eval/metrics.mjs`.
- [ ] Run `npm test`: all pass. Commit.

### Task 2: Golden sets, runner, baseline

**Files:**
- Create: `eval/golden/yijing.json`, `eval/golden/tao.json`, `scripts/eval-search.mjs`, `eval/baseline.json`
- Modify: `package.json` (script `eval`), `docs/notes.md` (one line under Search)

**Interfaces:**
- Consumes: Task 1 functions.
- CLI: `node scripts/eval-search.mjs [--yijing dir] [--tao dir] [--json] [--check] [--update] [--verbose]`.

- [ ] Write about 30 cases per book (concept, literal, zh, none) from the chapter titles and texts.
- [ ] Implement the runner: per book and merged (`library`) runs, table by book and kind, failed cases with the top 5 units got, exit 1 on a failed `--check`, exit 2 on bad book data or a golden validation error. (Changed after review: the book runs load each book's own search code; see the spec.)
- [ ] Run it; read every failure. A failure that shows a wrong golden label gets a fixed label; a failure that shows weak search stays.
- [ ] `--update` to write the baseline; `--check` passes. Commit.

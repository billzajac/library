# Search eval

The search eval tells us if search finds the right chapter for a question in everyday words. Run it after
a change to ranking, cut-offs, the model, or a book's text. Also run it when a search gives a bad result.

## Run it

The eval needs the two book repos next to this one (`../book-of-changes`, `../tao-of-power`), with their
search data built (`npm run build` in each book).

```sh
npm run eval                # scores and the queries that miss the top 3
npm run eval -- --verbose   # also the Library misses that the book page has too
npm run eval -- --check     # exit 1 when a score falls under eval/baseline.json
npm run eval -- --update    # write a new baseline
npm run eval -- --json      # scores only, as JSON
```

Pass `--yijing <repo>` or `--tao <repo>` when a book repo is in another folder.

## What it runs

Each golden query runs three ways:

| Run | What it measures |
|---|---|
| `yijing`, `tao` | The book's own search code on its own index: what the book's search page shows. |
| `yijing:words`, `tao:words` | The same, without the meaning model. The difference shows what the model adds. |
| `library/yijing`, `library/tao` | The Library page ("All") over both books. A chapter of the other book holds its place in the list but is never a hit. |

## How to read the scores

The eval turns the shown results into a list of chapters (hexagrams or passages), in the order shown.

- **hit@1, hit@3, hit@10:** a good answer is in the first 1, 3, or 10 chapters. hit@3 is the main score.
- **rec@10:** the share of the good answers in the first 10 chapters.
- **MRR:** 1 divided by the place of the first good answer, as a mean over the queries.
- **empty:** the share of nonsense queries that show nothing.
- **all:** the answerable queries (concept, literal, zh). The `none` queries are scored only under `empty`.

The Library reads each book's published search index. The table counts concept queries with a hit among
the first three distinct chapters shown. The arrows run from the accepted baseline to the November 30, 2026
exports. Their `vecsHash` values are `17c305d8` for Yi Jing and `6eab876f` for Tao.

| Concept queries | Book page | Book page, words only | Library page |
|---|---|---|---|
| Yi Jing (32 queries) | 21 → 20 | 4 → 4 | 15 → 16 |
| Tao (29 queries) | 23 → 22 | 9 → 9 | 19 → 20 |

The baseline check flagged 12 scores. On both book pages, hit@3 fell past the two-point tolerance for
concept queries and for all answerable queries. In the Library, Yi Jing's hit@1, hit@10, rec@10 and MRR
fell past the tolerance for both groups.

For “hiding my talent in a bad situation”, the Yi Jing page and the Library previously showed hexagram 36
(*Brightness Wounded*) first. After the refresh, it dropped out of both result lists.

## The golden files

The golden files are `eval/golden/yijing.json` and `eval/golden/tao.json`. Each case looks like this:

```json
{ "q": "carrying more than I can bear", "kind": "concept", "expect": [28], "why": "Great Exceeding: the ridgepole sags" }
```

- `kind`: `concept` (everyday words, not the book's words), `literal` (a phrase from the text), `zh`
  (Chinese), or `none` (nonsense, so the search must show nothing).
- `expect`: every chapter that is a good answer, best first. Any of them counts as a hit.
- `why`: the reason for the answer, so a reviewer can check it.

Follow these rules when you add or change a case:

1. Write the query from what a reader needs. Do not write it from the results that search gives now.
2. Before you add a chapter to `expect`, read that chapter's text. Do not label from memory.
3. Add every chapter that answers the query directly. A missing answer makes a good search look wrong. The
   first review found 15 labels that were too narrow.
4. Keep a failing query. It shows where search is weak. Do not remove or relabel it to raise the score.
5. When a real search gives a bad result, add it as a case.

`npm test` checks that the golden files are valid. It does not run the eval, because CI does not have the
book repos.

## The baseline

`eval/baseline.json` holds the last accepted scores. `--check` fails when one of these is true:

- A score falls more than 2 points under the baseline.
- A run, kind, or score is missing.
- The number of cases changes.

After you add cases, or after a change that makes search better, run `--update` and commit the baseline in
the same commit as the change. Do not use `--update` to accept a drop that you cannot explain.

## Review this eval again

Do a full review when the eval itself changes (`scripts/eval-search.mjs`, `scripts/eval/metrics.mjs`), and
before a large change to search. The first review (2026-11-30) used these steps:

1. Run `npm test` and `npm run eval -- --check`. Both must pass before the review.
2. Convene the review panel (astra, opus, kimi, flash) on the eval files. Use this focus: "Are the metrics
   correct? Are the golden labels right for each chapter? Does each run call the same search code as its page?"
3. Check each finding against the code and the book text yourself. Fix the real ones.
4. Run the eval again. Read every query that misses. A miss means a wrong label or weak search. Fix a wrong
   label. Keep a miss that comes from weak search.
5. Update the baseline, then commit.

What the first review found, so the next review can check for it:

- The Library run left out the other book's results before it counted places. This made the Library scores too
  high.
- The book runs used the Library's copy of the search code, not each book's own code.
- The baseline check passed when `--update` and `--check` ran together, when a case was removed, or when a run
  was missing.
- 15 labels were too narrow (examples: dragons are also in hexagram 2; "the one who grieves wins" is in passage
  69).
- No nonsense query tested a made-up word that the model accepts. `flurgen` now does, and it still fails.

## Files

- `scripts/eval-search.mjs`: the runner.
- `scripts/eval/metrics.mjs`: the scores and the baseline check (tested in `tests/eval-metrics.test.js`).
- `eval/golden/*.json`: the queries.
- `eval/baseline.json`: the accepted scores.
- `docs/superpowers/specs/2026-11-30-search-eval-design.md`: the design.

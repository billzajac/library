# Search eval: golden queries for the Library, Yi Jing, and Tao Te Jing

## Intent

Billy wants to test that search is useful, especially for queries that are not literal words of the text:
a person types "how to wait patiently" or "letting go of control", not "需" or "wu wei". The eval gives a
repeatable score and a list of failed queries, so a change to ranking, cut-offs, the model, or the
translation shows its effect on search.

## Goals

- A golden query set per book. Most queries are concept queries in everyday English. Each query names the
  chapters (hexagrams or passages) a good search must bring up.
- One command runs the queries through the same code the page runs (`searchResults` in `site/search/core.js`)
  and prints scores and failures.
- A check that fails when a score drops below the recorded baseline.
- Nonsense queries must show nothing.

## Non-goals

- No RAGAS and no LLM at run time. RAGAS scores generated answers, and search generates none.
- No change to ranking in this work. The eval measures; tuning comes after, with the eval as the guide.

## Anti-goals

- A golden set that only checks what search already does well. Queries are written from the reader's need and
  from the book's content, before the eval is run, and failing queries stay in the set.

## Approaches

1. **One harness in the Library repo (chosen).** The Library already holds a checked copy of the book search
   core and merges both indexes. It reads each book's `app/data/search/` from the sibling repo (or a path
   given), so one harness covers the two books and the merged Library search.
2. One harness per repo. Three copies of the same runner and metrics drift apart. Rejected.
3. RAGAS (Python) with an LLM judge. Its answer metrics do not apply, its context metrics need the same labels
   we write here, and an LLM judge costs money and is not deterministic. Rejected.

## Design

- **Golden files:** `eval/golden/yijing.json`, `eval/golden/tao.json`. Each case:
  `{ "q": "...", "kind": "concept" | "literal" | "zh" | "none", "expect": [unit, ...], "why": "..." }`.
  `expect` lists hexagram or passage numbers; the first is the best answer. `kind: "none"` expects no result.
- **Unit of a doc:** from its `key`: a number is the unit; an array gives its first item; anything else (a
  translator, a story, art) has no unit. Unit 0 is no unit.
- **Runner:** `scripts/eval-search.mjs` (`npm run eval`). It loads the model from `site/model/`, each book's
  index from `../book-of-changes/app/data/search` and `../tao-of-power/app/data/search` (override with
  `--yijing <dir>` and `--tao <dir>`), runs `searchResults` per book and on the merged index, and turns the
  shown results into a ranked list of units (first appearance).
- **Metrics per book and per kind:** hit@1, hit@3, hit@10 (any unit in `expect`: it lists the good answers, best first), recall@10 (share of
  `expect` found), MRR, and the share of `none` queries that show nothing. The merged run counts a hit only
  in the right book.
- **Output:** a table, then each failed query with the units it got. `--json` writes the scores.
- **Baseline:** `eval/baseline.json`. `npm run eval -- --check` fails when a score falls more than 0.02 under
  the baseline. `--update` writes the baseline. The check stays out of `npm test`, because CI does not have the
  sibling repos.

## Left to the builder

- The queries themselves: about 30 per book, written from the book content (titles, notes, questions).
  About two thirds concept queries, plus a few literal, Chinese, and nonsense queries.

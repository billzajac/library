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
- **Runner:** `scripts/eval-search.mjs` (`npm run eval`). It loads each book from its sibling repo
  (`../book-of-changes`, `../tao-of-power`; override with `--yijing <repo>` and `--tao <repo>`): the data in
  `app/data/search/` and the book's own search code, so the book run measures what that book's page shows.
  Runs per book: `<book>` (its own code), `<book>:words` (no meaning model: what the vectors add), and
  `library/<book>` (`searchAll` over the merged index, books in the order of `site/search/books.json`).
- **Ranking of units:** the shown results become distinct units in display order. In the Library run a unit
  is `book:unit`, so the other book's results keep their places and never count as hits.
- **Metrics per run and kind:** hit@1, hit@3, hit@10 (any unit in `expect` counts: it lists the good answers,
  best first for the reader), recall@10 (share of `expect` in the first 10), MRR (over the whole list), and
  for `none` cases only `empty` (share that show nothing). `all` holds the answerable cases only.
- **Output:** a table, then each query that misses the top 3. `--json` prints the scores only on stdout;
  messages go to stderr.
- **Baseline:** `eval/baseline.json`. `npm run eval -- --check` exits 1 when a score falls more than 0.02 under
  the baseline, when a run, kind, or score is missing on either side, or when a case count changes. `--update`
  writes the baseline; the two flags cannot go together. Exit 2: bad book data or a bad golden file. The check
  stays out of `npm test`, because CI does not have the sibling repos; `npm test` validates the golden files.

## Left to the builder

- The queries themselves: about 30 per book, written from the book content (titles, notes, questions).
  About two thirds concept queries, plus a few literal, Chinese, and nonsense queries.

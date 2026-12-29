# Search eval

The search eval tells us if search finds the right chapter for a question in everyday words. Run it after
a change to ranking, cut-offs, the model, or a book's text. Also run it when a search gives a bad result.

## Run it

The eval needs the three book repos next to this one (`../book-of-changes`, `../tao-of-power`, `../marcus`),
with their search data built (`npm run build` in each book).

```sh
npm run eval                # scores, top-three misses, and required chapter orders
npm run eval -- --verbose   # also the Library misses that the book page has too
npm run eval -- --check     # check the baseline and each required chapter order
npm run eval -- --update    # write a new baseline if the required chapter orders pass
npm run eval -- --json      # scores only, as JSON
```

Pass `--yijing <repo>`, `--tao <repo>` or `--meditations <repo>` when a book repo is in another folder.

## Chapter search

Since December 1, 2026, each reader page can search by chapter with BGE-small-en-v1.5 (int8, onnxruntime-web,
`deep.js`), after the reader taps Download (about 37 MB, once). The eval measures that state:

- A book run calls the book's own `searchDeep()` with its chapter vectors (`app/data/search/deep.bin`) and
  model files (`app/model/bge/`, made by `npm run build` in the book).
- A Library run calls `searchAllDeep()` with the Library's model (`site/model/bge/`, made by `npm run build`
  here) and each book's chapter vectors.
- `--static` runs word and static-meaning search only, as a reader sees it before the download.

The report adds four sections. None of them is in the baseline.

- **Chapter search answered:** how many concept queries went to chapter search on each run.
- **Required chapter order without the download:** the four orders on word and static-meaning search.
- **Fresh phrasings:** `eval/probes-fresh.json`, ten phrasings written before the first run of the shipped code.
- **Off-topic controls:** the unrelated questions of `eval/probes-fresh.json` and the 48 held-out answerable
  controls of the experiment. `--check` fails when an unrelated question shows results on a chapter-search reader
  surface, or when an answerable control shows none (except the `KNOWN` entries, see "Meditations joins the Library").

### The losses after chapter search (December 2026): a negative result

The work tested five leads on the losses that chapter search left. Nothing shipped. The data is here so that
the next try does not repeat it.

- **Doc types.** A type weight, or a type left out of the mean of 3, moves 1 or 2 golden cases, in both
  directions. Practice reflections help more than they hurt; they do not cause the "noticed" loss.
- **Aggregation.** k = 4 or 5, or a share of the best doc, gains 1 to 4 golden cases. That is in the noise of
  33 and 29 cases.
- **Hybrid.** A word-match or static-meaning term gains no hit@3 and moves "hiding" down in the Library.
- **Library merge.** The reserve (3, 5, 20) changes nothing. Per-book z-scores or centring lose more than they gain.
- **Hub correction.** Subtract from each chapter score that chapter's mean score over the book's own docs of the
  other chapters (pseudo-queries). The hub is stable (split-half r 0.99). Chapters 12, 32, and 47, which won
  unrelated losses, are hub ranks 1, 6, and 9 of 64. On the golden cases, at lambda 1 (chosen from 0.5, 1,
  1.5), I Ching hit@1 +9, hit@3 +9, MRR +6, Library I Ching hit@3 +9, and Tao has no drop; every gate passes.
  On `eval/probes-fresh-2.json` (40 phrasings of the losses, frozen before the change), book hit@3 stays 27/40
  and Library hit@3 falls from 19/40 to 16/40: the hub moves every I Ching chapter about 0.009 down against Tao.
  A hub from query-role pseudo-queries (the books' questions, with the query prefix) is worse (Tao hit@1 -14).
  The golden gains did not generalize, so the hub did not ship. A per-book centred hub keeps today's cross-book
  balance; it failed its own held-out test (`probes-fresh-3.json`, see the next section). `probes-fresh-2.json` is now spent.
- **"flurgen".** It splits into `flu ##rgen`, so `knownWord` accepts it. Among words absent from the texts, the
  best meaning-only score of real words split into pieces (0.18 to 0.36) overlaps that of made-up words that
  pass the rule (0.10 to 0.31; flurgen 0.22 and 0.24). No cut-off separates them. A fix needs a word list, not a
  score.
- **Not reachable by ranking:** 28 ("carrying more than I can bear"), 40|59 ("the tension finally eases"),
  61|25 ("sincerity and honest trust"), and 35 ("noticed") miss with word search too, and no variant moved them.

The eval reports `probes-fresh-2.json` as hit@3 on the book page and Library "All" (`--verbose` lists the misses).

### The centred hub test (December 2026): a negative result, shipped on Billy's decision

The test is a per-book centred hub: each chapter's hub, less the mean hub of its book's chapters (the chapters
with docs). On a book page the order is the same as with the raw hub. In Library "All", each book keeps its
mean score, so the cross-book balance stays as it is today.

`eval/probes-fresh-3.json` holds 48 new phrasings: 4 for each of the 12 losses (11 Yi Jing, 1 Tao). They were
written after reading each chapter's text and before any run of them. Their wanted chapters are the golden sets.
The eval shows them only with `--probes-fresh-3`.

The ship rule:

1. One run with `--probes-fresh-3` on main, before the hub build. Its counts go into this section and are
   committed before the change is built.
2. One run with `--probes-fresh-3` on the centred hub. "Book" counts each case on its own book's page, summed.
   "Library" counts each case in Library "All".
3. Ship only if book hit@3 and Library hit@3 are each at or above main's (a tie passes), and every gate passes:
   the 4 orders, no drop past 2 points in any of the six runs, and the off-topic gate on all five surfaces.
4. No probe changes after the commit. The file is spent after the second run, pass or fail.

Run 1, on main (book-of-changes `5a4f001`, tao-of-power `50764fd`), 2026-12-01: book hit@3 17/48 (Yi Jing
16/44, Tao 1/4), Library hit@3 12/48 (Yi Jing 11/44, Tao 1/4). 47 of 48 went to chapter search on each surface;
1 showed nothing (the off-topic filter).

The golden check (with no `--probes-fresh-3`) comes first. It checks that the code is right: the book pages
must give the raw hub's golden scores. It is not part of the ship rule.

Run 2, on the centred hub (book-of-changes and tao-of-power branch `search-hub`), 2026-12-01: book hit@3 16/48
(Yi Jing 15/44, Tao 1/4), Library hit@3 12/48 (Yi Jing 11/44, Tao 1/4). Book hit@3 fell by 1: **the ship rule
fails, and nothing shipped.** `probes-fresh-3.json` is now spent.

Before that run, the golden check passed every gate and gave the raw hub's book scores, so the code was right:
Yi Jing book concept hit@1 64 → 73, hit@3 79 → 88, MRR 74 → 80; Library Yi Jing concept hit@3 67 → 79; Library
Tao concept hit@1 79 → 72, hit@3 97 → 97 (all against main). On the spent `probes-fresh-2.json` it gave book
27/40 and Library 15/40 (main 19/40, raw hub 16/40).

hit@3 by loss on `probes-fresh-3.json` (4 phrasings each), main → centred:

| Golden loss | Book | Library |
|---|---|---|
| the tension finally eases | 3 → 2 | 2 → 2 |
| everything is falling apart | 0 → 1 | 0 → 0 |
| slow and steady progress | 1 → 1 | 1 → 1 |
| feeling lonely and different from everyone (Tao) | 1 → 1 | 1 → 1 |
| how can I get my talent noticed? | 0 → 0 | 0 → 0 |
| hiding my talent in a bad situation | 2 → 2 | 1 → 1 |
| carrying more than I can bear | 1 → 1 | 1 → 1 |
| life is going well and things flow | 2 → 1 | 2 → 1 |
| sincerity and honest trust | 1 → 0 | 0 → 0 |
| a stranger far from home | 3 → 4 | 1 → 3 |
| giving something up to gain something | 2 → 2 | 2 → 2 |
| staying humble when I succeed | 1 → 1 | 1 → 0 |

Seven phrasings changed sides of the top 3, in both directions (4 left, 3 came in). The hub moves some chapters
up and others down by about the same amount, so the golden gains did not carry over to new phrasings. On the
golden cases, the gain was 3 Yi Jing book cases at hit@3 (26 to 29 of 33: "falling apart", "going well", "slow
and steady"), with no new golden miss; Library Tao hit@1 fell from 23 to 21 of 29.

The 0.009 cross-book shift did not cause the Library drop on `probes-fresh-2.json`: the centred hub removes the
shift, and Library still fell (19 to 15 of 40, against 16 for the raw hub). Three held-out runs (probes-fresh-2
raw and centred, probes-fresh-3) show no gain, by margins of 1 to 4 cases. In this data, a hub on these vectors
does not help; a next try needs a different signal (a reranker, or new text in the chapters).

The centred hub adds 621 bytes to Yi Jing's `deep.json` (264 gzipped) and 776 to Tao's (299 gzipped).

**Shipped anyway, on Billy's decision (2026-12-01).** After this record, Billy chose to ship the centred hub. The
ship rule above still reads as failed; the golden gains are real and the held-out data show no net gain. The
baseline was not updated: every gate passes against it. If a later change needs a clean comparison, the state
before the hub is book-of-changes `5a4f001`, tao-of-power `50764fd`, and this repo before the Library port.


### Meditations joins the Library (2026-12-14)

Meditations is the third book of the search. Its page has word search only, so the eval runs its own page that
way (`BOOKS` `wordsOnly`), and the Library runs use its chapter vectors. Seven changes came with it. Each number
below compares main (two books) with three books, on chapter search unless the line says otherwise.

1. **Parallel docs leave word search under "All".** A Meditations parallel doc ("4.3 and Daodejing 60") quotes
   a chapter of another book. Under "All" it took that chapter's place: literal recall@10 fell from 100 to 88
   (Yi Jing) and to 92 (Tao). With `NOT_IN_ALL` (`data.js`) it is 100 for both. A pill keeps the parallels.
   Chapter search keeps them: there a parallel doc scores only its own Meditations chapter, which ranks in
   Meditations' own list, so it takes no other book's place.
2. **No hub for Meditations** (`"hub": false` in `books.json`: a zero hub). The Meditations hub spreads 3 to 4
   times wider than the other two (standard deviation 0.018, against 0.004 for Tao and 0.006 for Yi Jing). Its
   chapters with many notes are the famous ones, and the hub moves them down: 2.1 has +0.040. On the 12 concept
   cases of `eval/golden/meditations.json` (written before any run), the pill gave hit@1 4 → 8 and hit@10 10 →
   12 without the hub, and no case fell. In "All", Meditations concept hit@3 went 50 → 67 and hit@10 67 → 92.
   For Yi Jing, hit@3 went 70 → 73. For Tao, hit@3 went 90 → 86 (one case). `probes-fresh-2.json` stayed 15/40;
   it holds Tao and Yi Jing phrasings only, so it measures the cost to those two books, not Meditations.
3. **Every pill takes the highest cut-off of the books, as "All" does.** A book's own cut-off is the best score
   of the calibration's off-topic questions in it. Meditations is about everyday life (bread in the oven, a bath),
   so other everyday questions reach more there: on its own cut-off (0.592), its pill showed 3 of 10 off-topic
   questions ("best way to unclog a kitchen sink" 0.598, "recipe for banana bread without eggs" 0.618, and the
   golden "javascript promise rejected error"). On the highest cut-off (Tao's, 0.633) it shows none of them and
   leaves 1 of 60 answerable questions empty: "How do you set a fair limit when someone asks too much?" (0.619).
   A cut-off between 0.6184 and 0.6189 would part the two, and it would be fit to these controls, so it is not used.
   The Tao and Yi Jing pills give the same scores as before. The empty question is on the surface's known list
   (`KNOWN` in `scripts/eval-search.mjs`); any other empty answerable question fails the gate, and the eval says
   when a known one shows results again.
4. **The eval counts a Greek word.** A Greek word doc has its lemma as its key and its chapters in `units`; the
   metrics count its first valid unit (`unitRanking`). Before, "ἀόργητος" read as a miss although the word
   showed. 1313 of the 3101 Greek docs link to more than one chapter, so a golden case that wants a later chapter
   of such a word counts the word as a miss: the literal scores of Meditations are a lower bound.
5. **The Meditations page is not an off-topic surface.** Its page has word search only (`wordsOnly`), and word
   search shows something for nearly every question on every book's page before the download (Tao shows 7 to 40
   results for each of the 8 unrelated questions). The gate stays on every chapter-search surface. If the
   Meditations page gets chapter search, remove `wordsOnly`, so the eval measures what readers get. The eval stops
   when a book has no paired chapter vectors for the Library (unless its deep.json turns them off): "All" would
   then run word search for every book.
6. **A pill run.** `pill/<book>` scores each golden case on that book's pill with the Library's chapter search.
   It is in the baseline, so the reason for item 2 has a gate.
7. **"All" routes on its own docs.** The test that keeps a quote on word search (`routeDeep`) reads only the docs
   that word search under "All" uses (`routeCorpus`). A quote found only in a parallel doc goes to chapter search.

**What a third book costs the other two.** Library Tao concept hit@3 falls from 97 to 86, and Yi Jing from 79 to
73. The new misses are fair answers from Marcus. In four of the five, the wanted chapter stays at place 4 or 5:

| Query | First places in "All" | Wanted at |
|---|---|---|
| living simply without desires | 3.7 Walls and Curtains, 4.30 Without a Tunic, 8.48 | Tao 19 at 4 |
| returning to calm and the source | 7.28 Draw Yourself In, 5.2 Into Complete Calm | Tao 16 at 5 |
| compassion, frugality, and not putting myself first | 9.42 The Eye Asks No Pay, Tao 44, 8.26 | Tao 67 at 4 |
| everything is falling apart | 9.35 Loss Is Change, 8.18 Nothing Falls Out of the World | Yi Jing 23 or 12: past place 5 |
| hiding my talent in a bad situation | 1.17, 4.49 Like the Headland, Tao 20 | Yi Jing 36 at 5 |

The Tao and Yi Jing pages and pills do not change. The baseline of 2026-12-14 (second update)
holds these scores. Tested and not shipped, on the golden cases: a fixed offset on the Meditations scores (0.01,
0.02 or 0.03; picked on the golden cases and zero-sum), and each book's best result first in "All"
(`probes-fresh-2.json` fell from 15/40 to 12/40).
Billy accepted this cost on 2026-12-14: the "All" view ranks the three books together, and a fair Marcus answer
can come first.

### The whole Diamond Sutra joins the search (2026-12-29)

The Diamond export held only its sections, notes and questions, so "theseus" found nothing. It now also holds the
Four lines page, the practices, the history chapters and the drawers (253 entries, from 96). Its chapter search did
not change. One score fell: `library/tao` literal recall@10, 100 to 96. For "uncarved wood" under "All", Tao 37 (at
place 9 before) no longer shows, because the Diamond Sutra now fills more of its reserved places. The other wanted
passages keep their places, and hit@1, hit@3 and hit@10 did not change. The baseline of 2026-12-29 holds this score.

## What it runs

Each golden query runs four ways:

| Run | What it measures |
|---|---|
| `yijing`, `tao`, `meditations` | The book's own search code on its own index: what the book's search page shows (Meditations: word search only). |
| `yijing:words`, `tao:words`, `meditations:words` | The same, without the meaning model. The difference shows what the model adds. |
| `library/<book>` | The Library page ("All") over all the books. A chapter of another book holds its place in the list but is never a hit. |
| `pill/<book>` | The book's pill on the Library page. |

### The rest of the text of the four books joins the search (2026-12-29)

Each book now exports its other reader-facing text too: character stories, Legge, Wang Bi, the parts of About and
How, world events, oracle throws, the timeline, the map's journeys, the art and the Sanskrit. These entries answer
word search only, so the chapter vectors did not change. No score fell under the baseline, and the baseline stays.

One version failed. With one Legge entry for each line of the Yi Jing, his short dragon lines in hexagram 1 pushed
hexagram 2 out of the first ten for "dragon" (Library Yi Jing literal recall@10 went from 100 to 88). The Yi Jing
exports one Legge entry for each hexagram instead.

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
| Yi Jing (33 queries) | 21 → 20 | 4 → 4 | 15 → 16 |
| Tao (29 queries) | 23 → 22 | 9 → 9 | 19 → 20 |

The baseline check flagged 12 scores. On both book pages, hit@3 fell past the two-point tolerance for
concept queries and for all answerable queries. In the Library, Yi Jing's hit@1, hit@10, rec@10 and MRR
fell past the tolerance for both groups.

For “hiding my talent in a bad situation”, the Yi Jing page and the Library previously showed hexagram 36
(*Brightness Wounded*) first. After the refresh, both pages omitted 35 and 36. For “how can I get my talent
noticed?”, the book previously placed 35 (*Advancing*) at rank 30 behind 36 at rank 25. After the refresh,
the book omitted 35 and still showed 36 at rank 25. The Library omitted both chapters for that query on
both exports.

### Offline ranking experiment

With the refreshed exports, a local experiment encoded English documents and queries with
[BGE-small-en-v1.5](https://huggingface.co/Xenova/bge-small-en-v1.5/tree/ea104dacec62c0de699686887e3f920caeb4f3e3).
For eligible multiword queries it ranked each chapter by the mean score of its three closest documents
(all available documents for chapters with fewer than three). Exact phrases, chapter names, and
queries with fewer than two keywords used the existing search. Each query was encoded individually and document vectors used int8.

| Query | Expected chapter | Book rank | Library rank |
|---|---|---|---|
| Hiding my talent in a bad situation | 36 | 2 | 4 |
| How can I get my talent noticed? | 35 | 14 | 20 |

The intended chapter also appeared ahead of its counterpart for 10 of 12 additional phrasings on each
surface. Yi Jing concept hits in the top three rose from 20 to 26 of 33 in the book and from 16 to 22
in the Library. Individual queries still lost ground. For “the tension finally eases,” the expected
chapter fell from third to sixteenth in the book and from third to seventeenth in the Library.
Within hexagram 35, the recognition query scored an exercise about doing one's work highest.
Its second-highest match described the lord whose welcome at court opened the way for his advance.

The trial ran locally against the exports. The candidate model file is 34.0 MB and the current one
is 3.9 MB, before download compression. On those exports the prototype passed all four required
chapter orders and all six runs met the accepted aggregate baseline. For “how do I reset my email
password?” the published Yi Jing search returned 13 results and the Library returned 25. The
prototype returned 40 on each. Adding a filter for off-topic questions brought that count to zero
on both surfaces and preserved the four chapter orders. Across the Library controls, the filter
kept all 48 questions about the books and returned an empty list for 37 of 48 unrelated questions,
including the password question. The recognition query still placed hexagram 35 fourteenth in Yi Jing
and twentieth in the Library.

In three Safari runs on an iPhone 16 Pro simulator, opening the benchmark and ranking the first
query took 471–751 ms over loopback. Across 84 warm searches, ranking took 22 ms at the median
and 28 ms at the 95th percentile. The measurements cover the BGE ranking step through its first
result array. The reader interface, query routing, fallback search and off-topic filter were
outside the measurement. The BGE runtime, model, tokenizer and both candidate indexes totaled
28.76 MB compressed, in addition to the reader’s other assets. The simulator ran on an M4 Pro Mac.
Physical-phone and cellular timings remain unmeasured. The benchmark used a scratch site with
WebAssembly compilation enabled in its security policy.

The [experiment instructions](../eval/experiments/chapter-ranking/README.md) reproduce the original
counts and the separate check against the accepted baseline from pinned Git revisions.

## The golden files

The golden files are `eval/golden/yijing.json`, `eval/golden/tao.json` and `eval/golden/meditations.json`. Each case looks like this:

```json
{ "q": "carrying more than I can bear", "kind": "concept", "expect": [28], "why": "Great Exceeding: the ridgepole sags" }
```

- `kind`: `concept` (everyday words, not the book's words), `literal` (a phrase from the text), `zh`
  (Chinese), or `none` (nonsense, so the search must show nothing).
- `expect`: every chapter that is a good answer, best first. Any of them counts as a hit.
- An optional `aheadOf` names a rival chapter in the same book and requires exactly one chapter in `expect`.
  For example, `"expect": [35], "aheadOf": 36` requires 35 to appear and to precede 36 whenever 36 appears.
  The eval reports both ranks on the book and Library pages. The words-only run remains diagnostic.
- `why`: the reason for the answer, so a reviewer can check it.

Follow these rules when you add or change a case:

1. Write the query from what a reader needs. Do not write it from the results that search gives now.
2. Before you add a chapter to `expect`, read that chapter's text. Do not label from memory.
3. Add every chapter that answers the query directly. A missing answer makes a good search look wrong. The
   first review found 15 labels that were too narrow.
4. Keep a failing query. It shows where search is weak. Do not remove or relabel it to raise the score.
5. When a real search gives a bad result, add it as a case.

`npm test` validates the golden files and exercises the CLI with a two-chapter fixture. Running the full
eval requires the book repos.

## The baseline

`eval/baseline.json` holds the last accepted scores. `--check` fails when one of these is true:

- A score falls more than 2 points under the baseline.
- A run, kind, or score is missing.
- The number of cases changes.
- A required chapter order fails on either reader page, even when the aggregate scores pass.

The recognition case extended the aggregate baseline using the pre-refresh Yi Jing export at `441996e`
and Tao export at `216b576`. Those exports reproduced the previous baseline with the original queries.
The baseline of 2026-12-14 holds main's scores with chapter search and the centred hub (book-of-changes
and tao-of-power as deployed that day). The baseline before it held the scores from before chapter search,
so `--check` did not see a drop of a later change: Library Tao concept hit@3 was 66 there and 97 on main.
Adding a case while investigating a regression calls for rerunning the expanded queries against the same
accepted exports. After a reviewed search improvement, `--update` records the new scores when the required
orders pass. Keep the baseline with the change that explains it.

## Review this eval again

Do a full review when the eval itself changes (`scripts/eval-search.mjs`, `scripts/eval/metrics.mjs`), and
before a large change to search. The first review (2026-11-30) used these steps:

1. Run `npm test` and `npm run eval -- --check`. When adding coverage for an open search regression, record
   the expected failing queries and ranks for each reader page alongside any aggregate drops. Keep these
   results visible until search improves.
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

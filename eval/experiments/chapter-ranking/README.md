# Offline chapter-ranking experiment

This benchmark compares the published search with a BGE-small-en-v1.5 chapter ranker on the
November 30, 2026 exports. Each book has two reader surfaces, its own page and the merged Library.
The reference run used Node 22, Python 3.10, and ONNX Runtime's CPU provider on Apple silicon.

## Reproduce the run

The Library, Book of Changes, and Tao of Power Git repositories must contain these commits.
The runner reads the named search modules, indexes, and golden cases directly from Git.

| Repository | Commit |
|---|---|
| Library | `a14356fc2aa3036fa433d9866f60e5e598149a6f` |
| Book of Changes | `231dd32714d9abc81d855f8fc9c03e38e45c9374` |
| Tao of Power | `e66a46eebe71d100fb61f9fc668c2768c826fb82` |
| Library acceptance gate (for `--gate`) | `d2209b8dbb5c514478e8cf4f7795b78633685a46` |

From the Library root, install the Python dependencies and download the pinned model into a
scratch directory. This setup step needs network access. The benchmark itself runs offline.

```sh
cd eval/experiments/chapter-ranking
work=$(mktemp -d)
python3.10 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install -r requirements.txt
model_url=https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3
curl -fLsS "$model_url/onnx/model_quantized.onnx" -o "$work/bge-int8.onnx"
curl -fLsS "$model_url/tokenizer.json" -o "$work/bge-tokenizer.json"
"$work/venv/bin/python" run.py --models "$work" > "$work/results.txt"
diff -u results.txt "$work/results.txt"
```

By default the two book repositories sit next to Library. Use `--yijing`, `--tao`, or `--library` to
point to other checkouts. The runner verifies both model checksums and the digest of all 5,832
document rows, 92 query cases, their published result lists, and the probe list before inference.
It computes document embeddings afresh in each run. An empty diff reproduces the reference output.

## Read the results

The chapter ranker takes multiword queries with an ASCII letter, at least two keywords and a word
the published model recognizes. Queries found verbatim in the indexed text or matching an indexed
name use the published results. Documents containing a lowercase ASCII letter are eligible for
encoding. The encoder truncates at 160 wordpieces and takes the normalized CLS vector. Document
batches contain up to 16 texts sorted by source length. Document vectors are rounded to int8,
and each query is encoded individually with the BGE retrieval instruction.

Each chapter receives the mean of its three highest document scores, or all its scores if it has
fewer than three. The best-scoring document represents the chapter. The merged list reserves up
to ten slots per book and fills the remaining places by score, up to forty chapters.

In [results.txt](results.txt), each query has one pair of ranks for Yi Jing and another for the
Library. Within each pair, the first number is the place of hexagram 35 and the second is the
place of 36. `None` means the chapter fell outside the displayed results. The intended chapter for
each query appears in [probes.json](probes.json).

The first two probes count toward the concept scores. The twelve additional phrasings are holdouts.
The unrelated password query runs through the chapter ranker as a separate negative control.
The four aggregate comparisons use the pinned golden cases plus the recognition query. The
reference's two-point comparison uses the published search on the same exports as its baseline.

## Check the offline candidate against the accepted baseline

```sh
"$work/venv/bin/python" run.py --models "$work" --gate
```

This applies Library's accepted six-run numeric baseline and four required chapter orders to the
same exports. Four reader surfaces use the candidate rankings. The two words-only runs come
directly from the pinned Library eval with each book's usual words-only search. The command prints
each target and rival rank and exits with status 1 if a required order fails or a score falls
more than two percentage points below the baseline. The offline candidate passed all four orders
and the numeric check. See the [search eval](../../../docs/search-eval.md) to check the search
currently shipped by the readers.

## Test when the ranker returns an empty list

```sh
"$work/venv/bin/python" run.py --models "$work" --gate --abstention > "$work/abstention.txt"
diff -u abstention-results.txt "$work/abstention.txt"
```

`--abstention` enables the visibility filter and includes `--gate`. It applies only to queries
routed to chapter ranking. Exact matches and other queries handled by the published search retain
their original results. The filter fits two normalized centroids to 12 answerable and 12 unrelated
calibration questions. It keeps a result list if the query is at least as close to the answerable
centroid, or if its best document similarity exceeds the highest seen for any unrelated calibration
question on that surface. Only documents belonging to chapters count toward that maximum.

Three [control sets](abstention-controls.json) are held out of calibration. The ordinary set has 20
answerable and 20 unrelated questions, the vocabulary-overlap set has 16 of each, and the final set
has 12 of each. The labels apply to the two-book collection. For example, questions about Tao’s
straw dog and the Yi Jing trigrams both carry the answerable label and run on both book pages and
the merged Library. A shown result counts whenever a surface displays anything for a question
labelled answerable somewhere in the collection. These per-surface counts measure visibility.
The book-specific golden cases assess whether a reader sees the intended chapters.

All 48 held-out answerable questions kept results on every surface. The password-reset query
returned zero results on each. Of the 12 unrelated final questions, four still showed results on
the Yi Jing and Library pages and three on the Tao page. The six-run comparison and four chapter
orders passed. All 160 golden result lists (80 cases on two surfaces each) matched the unfiltered
chapter ranker in full. The command also exits with status 1 if a golden list changes, an answerable
control loses all results, or the password-reset query shows results on any surface.
The per-split counts are in [abstention-results.txt](abstention-results.txt).

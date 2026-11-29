# Library Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One search on library.tensor.group across every book, with a drawer per result and a link into the book.

**Architecture:** Each book's build writes two more files next to its search index (`library.json`, `excerpts.json`) and serves `/data/search/*` with CORS. The Library reads a list of books, fetches each book's files at search time, merges them in memory, and ranks with a copy of the Yi Jing search core.

**Tech Stack:** Plain ES modules, no bundler; `node --test`; Cloudflare Workers static assets (`wrangler deploy`); headless Chrome via `book-of-changes/scripts/dev/drive.mjs` for page checks.

**Spec:** `docs/superpowers/specs/2026-11-29-library-search-design.md` (in this repo). Read it first.

## Global Constraints

- Repos: `/Users/billyz/code/tao-of-power`, `/Users/billyz/code/book-of-changes`, `/Users/billyz/code/library`. Each repo's `CLAUDE.md` rules apply (no `innerHTML`; books: build DOM with `h()`; no inline styles: the books' CSP forbids them).
- Contract version `v: 1`. Files: `/data/search/library.json`, `/data/search/excerpts.json`, both carrying the same `vecsHash` as `index.json`.
- `library.json`: `{ v, book: { id, title, origin }, vecsHash, labels, docs: [{ href, context }] }`. `excerpts.json`: `{ v, vecsHash, excerpts: string[] }`. Both in `index.json` doc order.
- Excerpt: plain body (markup removed as `plain()` does), cut at a word boundary at 600 characters, "…" when cut.
- href rule: an item with a page links to it; an item with no page links to `#/search?q=<encodeURIComponent(title)>`.
- CORS: `Access-Control-Allow-Origin: *` on `/data/search/*`. `_headers` never enters a precache list.
- Library query lives in the hash: `/search/#q=<encoded>`. Never `?q=`.
- Ranking: the Yi Jing core, with the same cuts (`MEANING_MIN` 0.15, `MEANING_FLOOR` 0.2, `MEANING_MAX` 12, at most 40 results).
- Phone first: test at 390 px and 320 px, 44 px targets, light and dark.
- Do not commit `library/docs/notes.md` (Billy's untracked file). Commit only the files each task names.
- Another session may be editing book-of-changes. Before each commit there, run `git status` and commit only this task's paths.

## Review Focus

1. A book that fails (offline, CORS missing, bad `vecsHash`, unknown `v`): the other books still search, and the status names the missing book. → Task 3 tests.
2. A cached `library.json` from an older build than `index.json`: the book is skipped, not shown with wrong links. → Task 3 tests.
3. A Han-only query (`道`, `井`) across both books: word matches from both, no meaning matches, no Chinese-only doc as a meaning match. → Task 3 tests.
4. The drawer at 320 px with the phone keyboard open; Escape and the grab bar close it; focus goes back to the row. → Task 4 browser check.
5. The drawer opened before `excerpts.json` arrives: snippet + "Loading the full excerpt…", the button already works. → Task 4 unit test.

---

### Task 1: Tao Te Ching exports its search for the Library

**Files:**
- Create: `tao-of-power/app/js/search-labels.js`, `tao-of-power/app/_headers`, `tao-of-power/tests/library-export.test.js`
- Modify: `tao-of-power/app/js/views/search.js` (import `LABEL` from the new module), `tao-of-power/scripts/build-search.mjs`, `tao-of-power/scripts/build-precache.mjs:8` (`SKIP` gets `'_headers'`)

**Interfaces:**
- Produces: `app/js/search-labels.js` exports `LABEL` (the map now in `views/search.js`, unchanged). `build-search.mjs` writes `app/data/search/library.json` and `excerpts.json`.

- [ ] **Step 1: Write the failing test** `tests/library-export.test.js`:
  - `library.json` and `excerpts.json` exist; `v === 1`; `book` is `{ id: 'tao', title: 'Tao Te Ching', origin: 'https://tao.tensor.group' }`.
  - Both `vecsHash` equal `index.json` `vecsHash`; `docs.length` and `excerpts.length` equal `index.json` `count`.
  - Every `href` is non-empty, starts with `#/`, and does not contain `undefined`.
  - For each index doc with `passages.length`, `href === '#/p/' + passages[0]` and `context === 'Passage N · <title>'` (title from `app/data/passages/NN.json`).
  - A glossary doc has `href === '#/search?q=' + encodeURIComponent(doc.title)` and `context === ''`.
  - Every excerpt is at most 601 characters; a cut one ends with `…`.
  - `labels` deep-equals `LABEL` from `app/js/search-labels.js`.
  - `app/sw.js` does not list `_headers`.
- [ ] **Step 2: Run** `node --test tests/library-export.test.js` → FAIL (files missing).
- [ ] **Step 3: Implement.** Move `LABEL` to `app/js/search-labels.js` (no DOM imports) and import it in `views/search.js`. In `build-search.mjs` keep each doc's plain body; after the index, write the two files with `excerpt = snip(body, 600)` (`snip` already exists there). Context titles come from the passage files already read. Write `app/_headers`:
  ```
  /data/search/*
    Access-Control-Allow-Origin: *
  ```
  Add `'_headers'` to `SKIP`.
- [ ] **Step 4: Run** `npm run build && npm test && npm run check` → all pass, 0 fail.
- [ ] **Step 5: Commit** `app/js/search-labels.js app/js/views/search.js app/_headers scripts/build-search.mjs scripts/build-precache.mjs tests/library-export.test.js app/data/search app/sw.js` — "Search: export library.json and excerpts.json for Library search".

### Task 2: Yi Jing exports its search for the Library

**Files:**
- Modify: `book-of-changes/scripts/core/search-index.mjs` (new export writer, text-agnostic), `book-of-changes/scripts/build-search.mjs`, `book-of-changes/scripts/build-precache.mjs:10` (`SKIP` gets `/^_headers$/`)
- Create: `book-of-changes/app/_headers` (same content as Task 1), `book-of-changes/tests/library-export.test.js`

**Interfaces:**
- Produces: in `scripts/core/search-index.mjs`:
  `writeLibraryExport({ docs, root, book, labels, hrefOf, contextOf, out = 'app/data/search/' }) → { count }` where `docs` is the same array given to `writeIndex`, `hrefOf(doc) → string`, `contextOf(doc) → string`. It reads `vecsHash` from the `index.json` it just wrote and writes both files. `writeIndex` is unchanged.
  `export const excerpt = (s) => snip(s, 600)`.

- [ ] **Step 1: Write the failing test** `tests/library-export.test.js`, the same checks as Task 1 with:
  - `book` is `{ id: 'yijing', title: 'Yi Jing', origin: 'https://yijing.tensor.group' }`; `labels` deep-equals `LABEL` from `app/js/text/search.js`.
  - A doc with `units.length` has `href === resultHref(doc)` (from `app/js/text/search.js`) and `context === 'Hexagram N <Chinese name> · <English name>'` (names from `app/data/text.json` and the hexagram file, as in the hexagram doc's title).
  - All 15 `translator` docs have `href === '#/search?q=' + encodeURIComponent(doc.title)` and `context === ''`.
  - `node scripts/check-core.mjs` passes (the core writer imports no pack code).
- [ ] **Step 2: Run** `node --test tests/library-export.test.js` → FAIL.
- [ ] **Step 3: Implement** `writeLibraryExport` in the core and call it from `build-search.mjs` with the pack's book, `LABEL`, `hrefOf` (`resultHref` when `units.length`, else the search link) and `contextOf`. Add `/^_headers$/` to `SKIP`; check `app/.assetsignore` does not need it (wrangler reads `_headers`, it is not served).
- [ ] **Step 4: Run** `npm run build && npm test && npm run check` → all pass, 0 fail.
- [ ] **Step 5: Commit** only: `scripts/core/search-index.mjs scripts/build-search.mjs scripts/build-precache.mjs app/_headers tests/library-export.test.js app/data/search app/sw.js` — "Search: export library.json and excerpts.json for Library search".

### Task 3: The Library's search core and book loader

**Files:**
- Create: `library/site/search/core.js` (copy), `library/site/search/books.json`, `library/site/search/data.js`, `library/site/model/potion-r29k-256-q4.json` + `.bin` (copy from book-of-changes `app/model/`), `library/tests/search-data.test.js`
- Modify: `library/package.json` (`"test": "node --test tests/"`)

**Interfaces:**
- `core.js`: a copy of book-of-changes `app/js/core/search.js` plus `visibleResults`, `searchResults`, `MEANING_MIN`, `MEANING_FLOOR`, `MEANING_MAX`, `MAX_RESULTS`, and the `latin` filter from `app/js/core/search-view.js`, with no DOM code. First line: "Copy of book-of-changes app/js/core/search.js + the ranking of core/search-view.js; keep alike."
- `books.json`: `[{ "id": "tao", "title": "Tao Te Ching", "origin": "https://tao.tensor.group" }, { "id": "yijing", "title": "Yi Jing", "origin": "https://yijing.tensor.group" }]`.
- `data.js` exports:
  - `mergeBooks(parts) → { index, books }`, where `parts` is `[{ book, ix, vecs, lib }]` (`ix` parsed `index.json`, `vecs` ArrayBuffer, `lib` parsed `library.json`). `index` is what `rank()` reads (`docs, dim, vecs, texts, titles, names`) over all books; each `index.docs[i]` adds `book` (id), `href`, `context`, `label` (from `lib.labels[type]`), `n` (its index in its own book). `books` maps id → `{ title, origin, offset, count }`.
  - `checkBook(ix, lib) → null | string` (the reason to skip: `'version'` when `lib.v !== 1`, `'mismatch'` when the `vecsHash` values differ, `'model'` when `ix.model` is not `potion-r29k-256-q4`).
  - `loadBooks(list, { fetchFn = fetch }) → Promise<{ index, books, missing: string[] }>`: fetches `index.json`, `vecs.bin`, `library.json` of each book in parallel (`origin + '/data/search/…'`); a book whose fetch fails or whose `checkBook` gives a reason goes to `missing` (its title), and the rest still merge.
  - `loadExcerpts(book, { fetchFn }) → Promise<string[] | null>`: `excerpts.json`, `null` when its `vecsHash` differs from the book's.
  - `loadModel()` from `/model/…` (as the books' `makeSearchData`).

- [ ] **Step 1: Write the failing tests** `tests/search-data.test.js` with two fixture books built in the test (the real model from `site/model/`, three docs each, vectors from `embed()`; one Latin-only, one with a doc in Chinese only):
  - `mergeBooks` gives one index; `searchResults(model, 'water', index)` returns docs from both books, each with the right `book`, `href`, `context`, `label`.
  - Word matches come before meaning-only matches across books.
  - A Han-only query (`'井'`) returns only word matches, from both books; no Chinese-only doc as a meaning match for an English query.
  - `checkBook` returns `'mismatch'`, `'version'`, `'model'` for each bad case and `null` for a good one.
  - `loadBooks` with a `fetchFn` that rejects for one book: the other book searches, `missing` is `['Yi Jing']`. Same for a `library.json` with another `vecsHash`.
  - `loadExcerpts` returns `null` on a hash mismatch.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** `core.js` (copy), `books.json`, `data.js`, copy the model files byte for byte (`cmp` to check).
- [ ] **Step 4: Run** `npm test` → all pass.
- [ ] **Step 5: Commit** `package.json site/search/core.js site/search/books.json site/search/data.js site/model tests/search-data.test.js` — "Library search: core copy, book list, and loader".

### Task 4: The Library search page and drawer

**Files:**
- Create: `library/site/search/index.html`, `library/site/search/page.js`, `library/site/search/drawer.js`, `library/site/search/search.css`, `library/tests/search-page.test.js`
- Modify: `library/site/index.html` (a search field near the top: a `form` with `role="search"` whose submit goes to `/search/#q=<encoded>`), `library/site/style.css` only if a shared token is missing

**Interfaces:**
- Consumes: `loadBooks`, `loadExcerpts`, `loadModel` (Task 3), `searchResults`, `knowsAWord` (core).
- `page.js` exports pure helpers for tests: `queryFromHash(hash) → string` (`'#q=a%20b'` → `'a b'`; bad encoding returns the raw text) and `hashFor(q) → string` (`''` → `''`, else `'#q=' + encodeURIComponent(q)`); `rowsFor(shown, index, filter)` is not needed: filtering is `searchResults(..., { filter: (d) => index.docs[d].book === id })`.
- `drawer.js` exports `openDrawer({ doc, book, excerpt, onClose })` and `setExcerpt(text)`; it returns focus to the opener on close.

- [ ] **Step 1: Write the failing tests** `tests/search-page.test.js`:
  - `queryFromHash('#q=letting%20go') === 'letting go'`; `queryFromHash('') === ''`; `queryFromHash('#q=%E0') === '%E0'`.
  - `hashFor('') === ''`; `hashFor('a b') === '#q=a%20b'`.
  - Drawer contents (a small fake DOM or a `buildDrawer(doc, book, excerpt)` helper that returns a node tree): with `excerpt === null` it shows the snippet and "Loading the full excerpt…", and the link `href` is `book.origin + '/' + doc.href` and its text is `Read it in <book title> →`.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement the page** per the spec's "The page": top row (back link + Share, as `site/why/index.html`), `h1` "Search the Library", a short intro, the search field with the × (as in the books), filter buttons ("All" + `books.json` titles), status line, the word-match list, the "Close in meaning" `h2` + list, scroll-to-results after a reader's search (as in the books: one scroll at most per search, not on a late load). Rows: book name (eyebrow style, seal colour), kind label, title, snippet; each row is a `button` that opens the drawer. The drawer: bottom sheet under 48rem (grab bar, pull down, Escape, focus trap), right panel above; `excerpts.json` for that book loads on the first results and fills an open drawer when it arrives. The query is written with `history.replaceState(null, '', hashFor(q))`. Load the model and books on the first search or when the page opens with `#q=`.
- [ ] **Step 4: Run** `npm test` → pass. Then `npx wrangler dev` (or `python3 -m http.server -d site`) and drive the page with `node /Users/billyz/code/book-of-changes/scripts/dev/drive.mjs '<url>/search/#q=gratitude' <scratch dir> '<steps>' 390` and again at 320: results from both books, the "Close in meaning" heading, a filter tap, a drawer open and close, and the link opening the right page in each book. Read the screenshots. No horizontal scroll (the script prints `scrollWidth`).
- [ ] **Step 5: Commit** `site/search site/index.html site/style.css tests/search-page.test.js` — "Library search: the search page, drawer, and home field".

### Task 5: Deploy and check live

- [ ] **Step 1:** In tao-of-power and book-of-changes: `npm run deploy` (book-of-changes: from a clean worktree of the commit if the folder has another session's uncommitted work: `git worktree add --detach`, symlink `node_modules` and `sources/raw`).
- [ ] **Step 2:** `curl -sI https://tao.tensor.group/data/search/library.json` and the same for yijing → `access-control-allow-origin: *` and 200. If missing: the Worker adds the header for `/data/search/` paths (`worker/index.js` and `worker/pack.js`), with a test, then redeploy.
- [ ] **Step 3:** Library: `npm test`, `npm run deploy`. Live check with `drive.mjs` on `https://library.tensor.group/search/#q=gratitude` at 390 px: both books load (status names none missing), drawer and link work.
- [ ] **Step 4:** Push all three repos (`git push`).

# Library search: design

Date: 2026-11-29. Status: draft for Billy's approval. A builder check has read it; its points are settled below.

## Intent

The Library (library.tensor.group) gets one search across every book: Tao Te Ching (tao.tensor.group) and
Yi Jing (yijing.tensor.group) today, more books later. Billy wants the books to "combine", and wants it
easy to add a book and to update a book "as we go". So a new book must need about one line in the Library,
and a book's own deploy must update Library search with no Library work.

A reader searches by idea or by word, as in the books. The results show which book each one comes from. A
tap opens a drawer with context: a longer excerpt and where the item sits in its book. A button in the
drawer opens the book at that place.

## Goals

- One search box that searches all listed books at once, on the reader's device (the query never leaves it:
  it lives in the URL hash, as in the books, so the browser never sends it).
- The same ranking as in the books: word matches first, then "Close in meaning" (see
  book-of-changes `app/js/core/search-view.js` `visibleResults`).
- A drawer per result: book, kind, title, a longer excerpt (about 600 characters), its place in the book
  ("Passage 8 · The Best Is Like Water", "Hexagram 48 井 · The Well"), and "Read it in <book> →".
- A filter per book ("All", then one button per book).
- Add a book: one entry in the Library's book list, plus the book's build writing the export file.
- Update a book: deploy the book. The Library reads the book's current files.

## Non-goals (this version)

- Deep links to a note, story, or artwork inside the Tao app. A result links to its passage. The design
  lets a book add exact links later without a Library change (the link comes from the book).
- Search of the Library's own pages or the Atlas.
- Offline Library search (no service worker on the Library today).
- A server or API. Everything is static files.

## Anti-goals

- A Library rebuild or redeploy every time a book changes.
- Book-specific code in the Library (a list of Tao note kinds, Yi Jing URL rules, and so on). Every
  book-specific fact comes from the book's export file.
- Library search with other rules than the books: the same order (word matches, then "Close in meaning")
  and the same cuts. (Small differences for Tao are accepted: see "Ranking" below.)
- A slower or heavier book app. The books' own search pages do not change.

## Constraints

- No bundler, no framework, plain ES modules, as in all three sites. The Library has no tests and no build
  step today; `npm run deploy` is `wrangler deploy` of `site/`.
- The main reader uses Brave on a phone. Test at 390 px and 320 px. 44 px touch targets. Light and dark
  themes (`site/style.css` tokens).
- The books' CSP is `connect-src 'self'`. That limits the book pages, not the Library page. The Library
  has no CSP today; if one is added later it must allow `connect-src` to each book origin.
- The books serve static assets from `app/` through Cloudflare Workers static assets (`assets.directory`
  `./app`; the Worker only answers `/api/*` and falls back to `env.ASSETS.fetch`).
- All books use the same model, `potion-r29k-256-q4` (256 dimensions), and the same index format
  (`app/data/search/index.json` + `vecs.bin`, checked by `vecsHash`).
- Data sizes today: index.json 2.1 MB (Yi Jing) and 3.3 MB (Tao), vecs.bin about 0.75 MB each, the model
  about 4 MB. The new export file adds about 2 MB per book before compression.

## Approaches considered

1. **The Library reads each book's files from the book's own site at search time (chosen).** Each book's
   build writes one more file next to its index. The Library page fetches each listed book's files.
   A book's deploy updates Library search at once; a new book is one list entry. Cost: each book must send
   a CORS header on its search files.
2. **The Library build copies each book's files into `site/`.** Simple and same-origin, but every book
   change needs a Library rebuild and deploy, or results go stale. This works against "update as we go".
3. **One merged index built in one place.** The fastest page, but it has the same central rebuild step as 2,
   plus a merge script. Rejected for the same reason.

Billy handed over the how; approach 1 is Claude's call because it is the only one that meets "update as we
go" without a central step.

## Design

### The contract: what a book publishes

Each book serves four files under `/data/search/` (two exist today):

- `index.json` and `vecs.bin`: unchanged.
- `library.json` (new, small: about 200 KB), written by the same build step that writes the index, in the
  same document order. The Library loads it with the index, so rows have their kind label and the drawer
  button has its link at once:

```json
{
  "v": 1,
  "book": { "id": "tao", "title": "Tao Te Ching", "origin": "https://tao.tensor.group" },
  "vecsHash": "<the same vecsHash as index.json>",
  "labels": { "passage": "Passage", "note": "Note", "...": "..." },
  "docs": [ { "href": "#/p/8", "context": "Passage 8 · The Best Is Like Water" } ]
}
```

The Library shows its own names from books.json (its shelf says Tao Te Jing); a book's own title in its export is not used for display.

- `excerpts.json` (new, about 2 MB): `{ "v": 1, "vecsHash": "…", "excerpts": ["…", …] }`, one per doc in the
  same order. The Library loads it in the background after the first results; only the drawer needs it.
  (Claude's call, from the builder check: one file would make the first results wait for 2 MB per book.)
- `docs[i]` belongs to `index.json` `docs[i]`. `vecsHash` must match, or the Library skips the book (a stale
  cached file from another build). It shows "Tao Te Jing could not load" in the status.
- `href` is relative to `book.origin`. The book decides it, so a book can move a result to a more exact link
  later without a Library change.
  - The rule for every book: an item with a page links to that page. An item with no page of its own
    links to the book's own search on its title, `#/search?q=<title>` (both books have that route), which
    shows the item.
  - Tao: `#/p/N` (the first of `passages`) for anything with a passage; a glossary term gets the search link.
  - Yi Jing: `resultHref(d)` from `app/js/text/search.js` (`#/h/N`, or `#/h/N?l=pos` for a line). A
    translator (15 docs, `units: []`, opened in a sheet in the app) gets the search link.
    `resultHref` alone would give `#/h/undefined`; the test checks that no href holds "undefined".
- `context`: where the item sits, in the book's words. Empty when there is no single place.
- `excerpt` (in `excerpts.json`): the item's plain body text (markup removed, as `plain()` does), cut at a word boundary at about
  600 characters, with "…" when cut.
- `labels`: the display name of each `type` (both books have this map already: `LABEL` in each search view).
- `v`: the contract version. The Library skips a book whose `v` it does not know.

Each book sends `Access-Control-Allow-Origin: *` on `/data/search/*` (the files are public). Claude's call:
`*` over a single origin, so local Library development (`wrangler dev` on localhost) works too. Through
a `_headers` file in `app/` if Workers static assets honours it for these paths; the builder confirms with
`curl -I` after deploy, and falls back to the Worker adding the header. Add `_headers` to `SKIP` in each
book's `scripts/build-precache.mjs` (and `.assetsignore` if needed): Cloudflare does not serve it, so a
precache entry for it would fail the service worker's install.

### The Library side

- `site/search/books.json`: the book list, one entry per book, in shelf order:
  `[{ "id": "tao", "title": "Tao Te Jing", "origin": "https://tao.tensor.group" }, …]`.
  The title here draws the filter buttons before any book has loaded. Adding a book is one entry here.
- `site/search/index.html` + `site/search/search.js`: the search page. The query lives in the hash,
  `/search/#q=…`, as in the books (`#/search?q=`), so the browser never sends it to the server. A search field
  also goes on the Library home page near the top; it opens `/search/#q=…`.
- `site/search/core.js`: a copy of book-of-changes `app/js/core/search.js` (tokenize, embed, rank,
  knowsAWord, loadIndex) and of `visibleResults`/`searchResults` from `core/search-view.js`. It is the same
  code, copied as `share-menu.js` is copied. A comment names the source to keep alike. Claude's call: copy,
  not import across origins, because the Library must not break when a book's code changes.
- Ranking: the Library ranks with the Yi Jing core, the newer one. Tao still has an older copy
  (`tao-of-power/app/js/search-core.js`): it embeds a Han-only query, has no "a whole title goes first" lift,
  and lowercases titles where the core also removes accents. So a Tao item can rank a little differently in
  the Library than in the Tao app; the order rules and cuts are the same. Claude's call: accept this now.
  Moving Tao onto the shared core is a separate, later task (it changes Tao's own search page).
- `site/model/potion-r29k-256-q4.{json,bin}`: a copy of the model (same bytes as in the books).
- Loading: on the first search (or on page load with `#q=`), fetch the model and each book's `index.json`,
  `vecs.bin`, and `library.json` in parallel. Merge the books into one in-memory index (vectors and texts concatenated; each
  doc knows its book). Then rank with the same code and the same cuts as the books (under "All", over the merged
  index). Fetch each book's `excerpts.json` after the first results, in the background.
- A book that fails to load (offline, CORS, bad hash, unknown `v`) is left out. The status line says which
  book is missing; the other books still search.
- Status while loading: "Loading search (about 7 MB, once)…" (the model, 3.1 MB, and two books' indexes).

### The page

- Header: the Library's top row (brand, Share button) as on the other Library pages.
- Search field with the × clear button, the scroll-to-results behaviour, and the "Close in meaning" heading
  between the two lists, as in the books.
- Filter buttons: "All", then one per book from `books.json`.
- Each result row: book name (small caps, the seal colour), the kind label, the title, the snippet (from
  `index.json`).
- A tap on a row opens the drawer. On a phone (under about 48 rem) it is a bottom sheet with a grab bar,
  pull down to close, Escape to close, focus moved into it and back to the row on close. On a wider screen
  it is a panel at the right side. Contents: book · kind, title, context, excerpt, and a button
  "Read it in <book> →" that opens `book.origin + href` in the same tab.
- If `excerpts.json` has not loaded yet, the drawer shows the snippet and "Loading the full excerpt…";
  the button works at once (its link is in `library.json`).

### Tests

- Each book: a test that `library.json` and `excerpts.json` have one entry per index doc and the same
  `vecsHash`, every `href` is non-empty and holds no "undefined", and excerpts are at most about 600
  characters plus "…". A test that `_headers` is not in the precache list.
- Library: add `node --test` (package.json `test`) for the merge (two small fixture books give one index
  whose results name the right book), the skip rules (bad hash, unknown `v`, failed fetch), and that the
  ranking order is the books' order (word matches, then meaning).
- Manual: headless Chrome at 390 and 320 px on the live books (search, filter, drawer open and close,
  the link opens the right page in each book).

## Left to the builder

- The exact drawer animation, spacing, and the breakpoint, within the Library's existing style.
- How to share the sheet behaviour (the books' `sheet.js` is a reference; the Library may need a smaller one).
- Whether the home page field is a form that submits to `/search/` or a link styled as a field.
- Order of the work across the three repos, and when to deploy each (books first, so the files exist).

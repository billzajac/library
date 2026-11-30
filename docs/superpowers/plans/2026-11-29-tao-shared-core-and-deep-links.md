# Tao shared search core, exact links, and export guards: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Tao ranks with the same search core as Yi Jing and the Library; a Library result for a Tao note, story, artwork, echo, or Wing note opens that item; the book exports guard their contract.

**Architecture:** Tao's `app/js/search-core.js` becomes a copy of book-of-changes `app/js/core/search.js` plus the ranking of `core/search-view.js` (the same copy as library `site/search/core.js`), with Tao's own loader kept apart. Tao's passage route gets one optional item key that opens the item's sheet after the passage renders. The Tao export writes those links.

**Spec:** `docs/superpowers/specs/2026-11-29-library-search-design.md` (Non-goals listed these as later work; Billy asked for them on 2026-11-29). Billy's words: "move Tao onto the shared search code", "the Exact links to Tao notes, stories, and art", "A few small guards in the books' export code".

## Global Constraints

- Repos: `/Users/billyz/code/tao-of-power` (T1, T2, T3), `/Users/billyz/code/book-of-changes` (T3). Each repo's CLAUDE.md applies (Tao: no innerHTML, `h()`/`fill()`, run `npm test` and `npm run check`, `npm run precache` after app changes).
- Other sessions edit these folders. Commit only the task's own paths; never stage, stash, or reset others' files.
- Commit on main; do not push (the controller pushes). No Co-Authored-By or "Generated with" lines.
- Library contract stays `v: 1`; only `href` values change.

## Review Focus

1. A Tao deep link for an id that no longer exists (a renamed note): the passage opens, no sheet, no error.
2. Back button after a deep-linked sheet: closing the sheet or going back leaves a sane address and does not reopen the sheet in a loop.
3. A Han-only query in the Tao app after the core move: word matches only, as in Yi Jing.
4. The Tao service worker: a new or renamed JS file is precached (`npm run precache`).
5. The Tao search page and its tests still pass with the new core (names-first lift, folded titles).

---

### Task 1: Tao uses the shared search core

**Files:** Modify `tao-of-power/app/js/search-core.js` (becomes the copy), its importers (`app/js/views/search.js`, `scripts/build-search.mjs`, tests); create a small Tao module for what the copy does not have (`SHOW`, `indexFromFiles`/`makeIndexLoader`, or their replacements by the core's `loadIndex`), e.g. `app/js/search-load.js`; create `tests/core-copy.test.js` (as library `tests/core-copy.test.js`: compares with `../book-of-changes`, skips when absent).

- [ ] Test first: `tests/core-copy.test.js`; a Han-only query (`'道'`) on the shipped index gives only exact results; a query equal to a passage title ranks that passage first.
- [ ] Make `app/js/search-core.js` byte-identical to library `site/search/core.js` except its header comment (copy that file; it is already the right copy). Move Tao-only code to the new module. Keep the Tao search page's behaviour (× button, scroll, "Close in meaning") unchanged.
- [ ] `npm run build && npm test && npm run check` pass; `app/sw.js` lists any new JS file.
- [ ] Commit: "Search: Tao uses the shared search core".

### Task 2: Exact links to Tao notes, stories, art, echoes, and Wing notes

**Files:** Modify `tao-of-power/app/js/app.js` (route), `app/js/views/passage.js` (open the item after render), `scripts/build-search.mjs` (export hrefs), `tests/library-export.test.js`; add a test for the item-key parser.

- Route: `#/p/N` with an optional query of `d=` (exists) and at most one item key: `n=<noteId>`, `s=<storyId>`, `a=<artId>`, `e=<echoId>`, `w=<wingIndex>`. Ids are URL-encoded. Parse with a pure exported function `passageQuery(str) → { d, item: { kind: 'note'|'story'|'art'|'echo'|'wing', id } | null }`.
- After the passage renders, open the item's sheet with the existing functions (`openNote`, `openStory`, `openArt`, `openEcho`, `openWingNote`). An unknown id opens nothing. Closing the sheet replaces the address with `#/p/N` (history.replaceState) so Back does not reopen it.
- Export hrefs: note `#/p/N?n=<id>`, story `#/p/N?s=<id>` (N = its first passage), art `#/p/N?a=<id>` (N = its first passage), echo `#/p/N?e=<id>`, wing `#/p/N?w=<i>`. Passages, questions, plates, culture keep `#/p/N`; glossary keeps `#/search?q=`.
- [ ] Tests first: `passageQuery` cases (each kind, encoded ids, `d=` with an item, junk → item null); export test: each kind's href shape, and every item id in an href exists in the data.
- [ ] Browser check at 390 px (`node /Users/billyz/code/book-of-changes/scripts/dev/drive.mjs`): `http://localhost:5173/#/p/8?n=<a real note id>` opens that note's sheet; one each for story, art, echo, wing; a bad id opens the passage only; closing leaves `#/p/8`.
- [ ] `npm run build && npm test && npm run check`. Commit: "Passage links open a note, story, artwork, echo, or Wing note".

### Task 3: Export guards in both books

**Files:** book-of-changes `scripts/core/search-index.mjs`, `scripts/build-search.mjs`, `tests/library-export.test.js`; tao-of-power `scripts/build-search.mjs`, `tests/library-export.test.js`.

- `writeLibraryExport` (book-of-changes core) throws when `docs.length !== index.json count`; Tao's build does the same check.
- book-of-changes `hrefOf`/`contextOf` read `(d.units || [])`.
- Tao build computes `vecsHash` once and uses it for all three files.
- Excerpt tests in both books: for every doc, `excerpts[i] === snip(<doc i's plain body>, 600)` (rebuild the bodies the way the build does, or export a pure `excerptOf(doc)` used by both build and test); a cut excerpt ends with "…" and is at most 601 characters.
- [ ] Tests first (a count-mismatch call throws; the per-doc excerpt equality), then code; `npm run build && npm test && npm run check` in both. Commit in each: "Search export: guards from review".

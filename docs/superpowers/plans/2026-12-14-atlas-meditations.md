# The Atlas: Meditations part — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Two empires, one century" section to the Atlas, built from the Meditations app's world, places, map and About data, with a fourth text-toggle state.

**Architecture:** A new build module (`scripts/atlas-med.mjs`) reads `../marcus/app/data/{world,places,map,pages}.json` and the app's own date and phase rules (`app/js/text/world.js`), validates the fields, and returns a `med` block that `build-atlas.mjs` writes into `site/atlas/data/atlas.json`. A new page module (`site/atlas/atlas-med.js`) holds the pure helpers (toggle state, projection, fan-out of close points, events by place) and the section renderer; `atlas.js` calls it.

**Tech Stack:** Node ES modules, node:test, vanilla DOM through `h()`/`s()` (textContent only), CSS.

**Spec:** `docs/superpowers/specs/2026-12-14-atlas-meditations-design.md`

## Global Constraints

- Every fact comes from the Meditations app's files; the Library writes no second text.
- No place is invented: an event with no `place` goes only in the Han/Rome year strip.
- `approx`, `basis` and each event's caveat and sources are kept and shown.
- Credit: Pleiades (CC BY 3.0, link, "changed"), the Meditations app (CC BY-SA 4.0, link), Natural Earth land and rivers (public domain).
- `?text=both` stays an alias of All. Text goes into the page through textContent only.
- Test at 375 px. Tap targets at least 44 px.

## Review Focus

1. A place id in an event that `places.json` does not have: the build fails with the event id and the place id.
2. An event whose `place` is a list: the event shows under every place of the list.
3. An event at 180: it goes to its own `phase` when it has one, else the first phase that holds the year (the app's rule).
4. Ctesiphon and Seleucia at 375 px in the wide view: both can be chosen on their own (fan-out, and the key list).
5. Meditations toggle: the characters, readers, echoes and art sections and their contents entries hide; Tao and Yi toggles hide `#rome`.

---

### Task 1: The build module

**Files:**
- Create: `scripts/atlas-med.mjs`
- Modify: `scripts/build-atlas.mjs` (the `--med` option, the `med` key in `data`, the log line)
- Test: `tests/atlas-med.test.js`, fixture `tests/fixtures/med/app/data/{world,places,map,pages}.json` and `tests/fixtures/med/app/js/text/world.js` (a minimal `dateLabel` with the app's rule; one test checks it gives the same labels as `../marcus/app/js/text/world.js` for the fixture events, and skips with a message when that repo is absent)

**Interfaces:**
- Produces: `medAtlas(repo: string, { commit?: string }) => Promise<Med>` where
  `Med = { commit, credit: [{ text, href, licence }], views: { [id]: { window, lat0, scale, w, h, land, rivers } }, places: [{ id, name, lat, lon, approx?, basis? }], phases: [{ id, title, from, to, events: [Ev] }], strip: [Ev], made: { title, body }, han: Ev[] }`,
  `Ev = { id, label, title, happened, region, places: string[], caveat?, sources: [...] }`.
- Throws `Error` whose message names the file and the field: `world.json event daqin: place "x" is not in places.json`.

- [ ] **Step 1: Write the failing tests** in `tests/atlas-med.test.js`:
  - `medAtlas reads the fixture: 2 places, 2 phases, events in phases by the app's rule` — an event with `phase: "after"` at 180 lands in `after`; one without lands in the first phase that holds 180.
  - `an event with a list of places shows under each` — `places` equals `['rome', 'carnuntum']`.
  - `an event with no place goes only to the strip` — `strip` holds it; no place lists it.
  - `labels follow the app's dateLabel` — `{from:167,to:168,approx:'both'}` gives `about 167–about 168`.
  - `approx and basis are kept` and `credit names Pleiades CC BY 3.0`.
  - `a missing field fails with its name` — a place without `lat` throws `/places.json place rome: lat/`; a view without `land` throws `/map.json view wide: land/`; an unknown place id throws `/event .*: place "nowhere"/`.
  - `made is the About card survival`.
- [ ] **Step 2: Run** `node --test tests/atlas-med.test.js` — Expected: FAIL, `Cannot find module '../scripts/atlas-med.mjs'`.
- [ ] **Step 3: Implement `medAtlas`** — import `dateLabel` from `<repo>/app/js/text/world.js` (as the build imports the Yi app's `story.js`); phases by `e.phase` first, then `from` in `[p.from, p.to]`; `han` is the events with `region === 'china'`; the caveat is the event's own text field when present (read the fields of `world.json`; keep `dateBasis`).
- [ ] **Step 4: Run** `node --test tests/atlas-med.test.js` — Expected: PASS.
- [ ] **Step 5: Wire `build-atlas.mjs`** — `const MED = arg('--med', '../marcus')`; `data.med = await medAtlas(MED, { commit: git rev-parse HEAD of MED })`; the log line adds `${med.places.length} Roman places, ${events} events`. Run `node scripts/build-atlas.mjs` — Expected: the log line, and `site/atlas/data/atlas.json` has `med`.
- [ ] **Step 6: Commit** `git add scripts/atlas-med.mjs scripts/build-atlas.mjs tests/atlas-med.test.js tests/fixtures/med site/atlas/data/atlas.json && git commit -m "Atlas build: the Meditations part (world, places, map, About), checked field by field"`

### Task 2: The toggle with four states

**Files:**
- Create: `site/atlas/atlas-med.js` (no absolute imports, so Node can import it)
- Modify: `site/atlas/atlas.js` (`setupSwitch`, `visibleFor`), `site/atlas/index.html` (the Meditations button; `data-texts` on sections), `site/atlas/atlas.css`
- Test: `tests/atlas-page.test.js`

**Interfaces:**
- Produces: `normText(v: string|null) => 'all'|'tao'|'yi'|'med'` (`both`, null and unknown give `all`); `shows(texts: string, state) => boolean`.

- [ ] **Step 1: Failing tests** — `normText('both') === 'all'`, `normText('med') === 'med'`, `normText('x') === 'all'`; `shows('tao yi', 'med') === false`, `shows('med', 'med') === true`, `shows('tao', 'all') === true`.
- [ ] **Step 2: Run** `node --test tests/atlas-page.test.js` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the two helpers; `setupSwitch` uses `normText`, writes `body.dataset.text`, and keeps `?text=both` working; the URL drops `text` for `all`. CSS: `body[data-text="med"] [data-texts]:not([data-texts~="med"]) { display: none; }` and the same rule set for `all` shows everything. HTML: the button "Meditations" (`data-set="med"`, a Greek glyph Μ with `lang="grc"` and `aria-hidden`); `data-texts="tao yi"` on `#characters`, `#readers`, `#art`, `#web` and their contents entries; `#when`, `#made`, `#where`, `#read-on` get `data-texts="tao yi med"`.
- [ ] **Step 4: Run** the test — Expected: PASS. Open the page locally (`python3 -m http.server` in `site/`), press each toggle: no empty section, contents match.
- [ ] **Step 5: Commit** — "Atlas: a fourth text state, Meditations; both stays an alias".

### Task 3: The section

**Files:**
- Modify: `site/atlas/atlas-med.js` (renderer and helpers), `site/atlas/atlas.js` (call `renderMed(data.med)`; the Han era card line), `site/atlas/index.html` (`<section id="rome" data-texts="med">` between `#when` and `#made`; the contents entry; the Made and Read-on columns), `site/atlas/atlas.css`
- Test: `tests/atlas-page.test.js`

**Interfaces:**
- Consumes: `Med` from Task 1.
- Produces: `project(view, lon, lat) => [x, y]` (the same equirectangular projection as `mapView`); `fanOut(points: [{id,x,y}], min: number) => [{id,x,y,dx,dy}]` (no two closer than `min` after the offsets); `eventsByPlace(med) => Map<placeId, Ev[]>`; `renderMed(med, { h, s, fill })`.

- [ ] **Step 1: Failing tests** — `project` of the view window's north-west corner is `[0, 0]`; `fanOut` of Ctesiphon and Seleucia projected in `wide` at the width of 375 px leaves them at least 14 px apart; `eventsByPlace` lists an event with two places under both and leaves out placeless ones.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the helpers, then `renderMed`:
  - Three view tabs (`role="tablist"`, Empire, Danube, Both empires), each tab 44 px high; the SVG land and rivers of the view; points as buttons (`role="button"`, `aria-pressed`), fanned out; a key list of the places in the view; a detail box (`aria-live="polite"`) that shows the place, its `basis` when `approx`, and its events (label, title, a link "In the Meditations app" to `https://meditations.windupworkshop.com/#/world`).
  - The phases as `<details>` (the reign's phases open), each with its events.
  - The strip: two rows, Rome and Han, 156–180, with the placeless events.
  - The Han era card in `#when`: one line "Meanwhile in Rome: Marcus Aurelius, 161–180" linking `#rome` (only in the Han card; `data-texts="med"` on the line is not used, as it belongs to the Han card under every state).
  - Made: a column with `made.title` and `made.body` (paragraphs split on blank lines), the opening line of `#made` scoped to the Tao and the Yi.
  - Read on: a column linking `https://meditations.windupworkshop.com/`.
  - The credit line from `med.credit`.
- [ ] **Step 4: Run** the tests — Expected: PASS. Then `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** — "Atlas: Two empires, one century".

### Task 4: Check, review, land

- [ ] **Step 1:** Screenshots at 375 px (Playwright, `chrome-headless-shell` 1200): each of the three views, a place chosen, the phases, the strip, each toggle state. Read each one.
- [ ] **Step 2:** A keyboard pass: tabs, points, key, details.
- [ ] **Step 3:** Review: code-reviewer, ui-ux-expert and the panel, in one batch. Fix what is confirmed, with a test first.
- [ ] **Step 4:** Land: ff-merge to main, `npm run deploy`, push, and sweep the live `/atlas/` twice.
- [ ] **Step 5:** Tell the session that keeps the app's About map, when it runs, which files and fields the Atlas reads (the design's Data flow).

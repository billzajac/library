# The Atlas: Meditations part — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a "Two empires, one century" section to the Atlas, built from the Meditations app's world, places, map and About data, with a fourth text-toggle state.

**Architecture:** A new build module (`scripts/atlas-med.mjs`) reads `../marcus/app/data/{world,places,map,pages}.json` and the app's own date and phase rules (`app/js/text/world.js`), validates the fields, and returns a `med` block that `build-atlas.mjs` writes into `site/atlas/data/atlas.json`. A new page module (`site/atlas/atlas-med.js`) holds the pure helpers (toggle state, projection, fan-out of close points, events by place) and the section renderer; `atlas.js` calls it.

**Tech Stack:** Node ES modules, node:test, vanilla DOM through `h()`/`s()` (textContent only), CSS.

**Spec:** `docs/superpowers/specs/2026-12-14-atlas-meditations-design.md`

## Global Constraints

- Placeless: an event's `place` is one id, a list, or `""`. `""` means no place (the app's rule: `[e.place].flat().filter((id) => id && places.has(id))`, `app/js/text/world.js:52`).
- Every event goes in its phase. "No place" only means "not on the map".
- The map shows only the places that an event or a manuscript line (`world.lines`) names. A place that nothing names is left out, so no detail box is empty.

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
4. Ctesiphon and Seleucia at 375 px in the wide view: both can be chosen on their own (the spread, one tap target, and the key list).
5. Meditations toggle: `#where`, `#when`, the characters, readers, echoes and art sections and their contents entries hide; Tao and Yi toggles hide `#rome` and the "Meanwhile in Rome" line.

---

### Task 1: The build module

**Files:**
- Create: `scripts/atlas-med.mjs`
- Modify: `scripts/build-atlas.mjs` (the `--med` option, the `med` key in `data`, the log line)
- Test: `tests/atlas-med.test.js`, fixture `tests/fixtures/med/app/data/{world,places,map,pages}.json` and `tests/fixtures/med/app/js/text/world.js` (a minimal `dateLabel` with the app's rule; one test checks it gives the same labels as `../marcus/app/js/text/world.js` for the fixture events, and skips with a message when that repo is absent)

**Interfaces:**
- Produces: `medAtlas(repo: string, { commit?: string }) => Promise<Med>` where
  `Med = { commit, dirty: boolean, credit: [{ text, href, licence, note? }], views: { [id]: { window, lat0, scale, w, h, land, rivers } }, places: [{ id, name, lat, lon, pleiades, approx?, basis?, line?: { name, readings, ref } }], lines: world.lines, phases: [{ id, title, from, to, events: string[] }], events: { [id]: Ev }, strip: { from: 156, to: 180, rome: string[], world: string[] }, made: { title, body, lines: string[] } }`,
  `Ev = { id, from, to, label, approx?, dateBasis?, scope, region, title, happened, places: string[], disputed: boolean, chapters, sources: [{ id, label }] }`.
- `sources` is `src` plus `dateSrc`, without duplicates (as `world-sheet.js:125-126`), each labelled with the app's `srcLabel` (`app/js/text/notes.js`, no imports). There is no `caveat` field: the Da Qin hedge is in `happened`, the date hedge is `dateBasis`; both are shown as they are.
- The strip rows: `rome` = `scope === 'rome'`, `world` = `scope === 'world'` (region china and steppe), each event with `from <= 180 && to >= 156`.
- Throws `Error` whose message names the file and the field: `world.json event daqin: place "x" is not in places.json`.

- [ ] **Step 1: Write the failing tests** in `tests/atlas-med.test.js`:
  - `medAtlas reads the fixture: 2 places, 2 phases, events in phases by the app's rule` — an event with `phase: "after"` at 180 lands in `after`; one without lands in the first phase that holds 180.
  - `an event with a list of places shows under each` — `places` equals `['rome', 'carnuntum']`.
  - `place "" is no place` — a fixture event with `place: ""` builds, has `places: []`, is in its phase and in `strip.world`.
  - `the Xianbei are in the world row` — a `scope: 'world', region: 'steppe'` event at 166 is in `strip.world`.
  - `sources join src and dateSrc once` — an event whose `dateSrc.id` is also in `src` lists it once, with a label.
  - `only named places are kept` — a fixture place that no event or line names is not in `places`; `granua` (a line only) is, with `line.readings`.
  - `made drops the app-local sentence` — the fixture `survival` body with "The Greek title at the top of this page is the start of that phrase." loses that sentence, and `made.lines` gives each line with both readings ("closes book 1" or "heads book 2").
  - `labels follow the app's dateLabel` — `{from:167,to:168,approx:'both'}` gives `about 167–about 168`.
  - `approx and basis are kept`; `credit names Pleiades CC BY 3.0 (changed), the app CC BY-SA 4.0, Kanseki, Natural Earth`.
  - `a missing field fails with its name` — a place without `lat` throws `/places.json place rome: lat/`; a view without `land` throws `/map.json view wide: land/`; an unknown place id throws `/event .*: place "nowhere"/`.
  - `made is the About card survival`.
- [ ] **Step 2: Run** `node --test tests/atlas-med.test.js` — Expected: FAIL, `Cannot find module '../scripts/atlas-med.mjs'`.
- [ ] **Step 3: Implement `medAtlas`** — import `dateLabel` and `validWorld` from `<repo>/app/js/text/world.js` and `srcLabel` from `<repo>/app/js/text/notes.js` (as the build imports the Yi app's `story.js`); run `validWorld` first, then the field checks; phases by `e.phase` first, then `from` in `[p.from, p.to]` (`world-sheet.js:23-26`); events sorted by `from`, then `order`. The credit is built from constants plus `places.json` `licence`: Pleiades (CC BY 3.0, `note: 'changed'`), the Meditations app (CC BY-SA 4.0), the Kanseki Repository (CC BY-SA 4.0, when an `hhs:` source is used), Natural Earth (public domain). `dirty` is `git status --porcelain` not empty; the build prints a warning when it is. `build-atlas.mjs`'s `leftover` check gains `this page`.
- [ ] **Step 4: Run** `node --test tests/atlas-med.test.js` — Expected: PASS.
- [ ] **Step 5: Wire `build-atlas.mjs`** — `const MED = arg('--med', '../marcus')`; `data.med = await medAtlas(MED, { commit: git rev-parse HEAD of MED })`; the log line adds `${med.places.length} Roman places, ${events} events`. Run `node scripts/build-atlas.mjs` — Expected: the log line, and `site/atlas/data/atlas.json` has `med`.
- [ ] **Step 6: Commit** `git add scripts/atlas-med.mjs scripts/build-atlas.mjs tests/atlas-med.test.js tests/fixtures/med site/atlas/data/atlas.json && git commit -m "Atlas build: the Meditations part (world, places, map, About), checked field by field"`

### Task 2: The toggle with four states

**Files:**
- Create: `site/atlas/atlas-med.js` (no absolute imports, so Node can import it)
- Modify: `site/atlas/atlas.js` (`setupSwitch`, `visibleFor`), `site/atlas/index.html` (the Meditations button; `data-texts` on sections), `site/atlas/atlas.css`
- Test: `tests/atlas-page.test.js`

**Interfaces:**
- Produces: `normText(v: string|null) => 'both'|'tao'|'yi'|'med'` (null and unknown give `both`; the state keeps its name `both`, and only the button label becomes "All"); `shows(texts: string, state) => boolean` (`both` shows everything). `visibleFor(texts: string[])` in `atlas.js` calls `shows(texts.join(' '), currentText())`.

- [ ] **Step 1: Failing tests** — `normText('both') === 'both'`, `normText('med') === 'med'`, `normText('x') === 'both'`; `shows('tao yi', 'med') === false`, `shows('med', 'med') === true`, `shows('tao', 'both') === true`; `every button's data-set is a value normText returns` (read `site/atlas/index.html`); `each section and contents entry has its data-texts` — parse `index.html` and compare with this table: `#where` "tao yi", `#when` "tao yi", `#rome` "med", `#made` none (every state), `#characters` "tao yi", `#readers` "tao yi", `#echoes` "tao", `#art` "tao yi", `#web` none, `#read-on` none; under each of the four states, every visible section has a visible heading.
- [ ] **Step 2: Run** `node --test tests/atlas-page.test.js` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the two helpers; `setupSwitch` uses `normText` (the list at `atlas.js:38` gains `med`). CSS: `body[data-text="med"] [data-texts]:not([data-texts~="med"]) { display: none; }`. HTML: the "Both" button keeps `data-set="both"` and reads "All"; a new button "Meditations" (`data-set="med"`, a glyph Μ with `lang="grc"` and `aria-hidden`); `data-texts` on the sections and contents entries as the table in Step 1. The eyebrows lose their hard numbers ("1 · Where" becomes "Where"), because hidden sections would leave gaps; the contents list keeps its CSS counter, which skips hidden entries. `#made`: the `h2` becomes "How each book was made"; "Layers, not one author" moves into the Tao and Yi part (`data-texts="tao yi"`).
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** — "Atlas: a fourth text state, Meditations; both stays an alias".

### Task 3: The section

**Files:**
- Modify: `site/atlas/atlas-med.js` (renderer and helpers), `site/atlas/atlas.js` (call `renderMed(data.med)`; the Han era card line), `site/atlas/index.html` (`<section id="rome" data-texts="med">` between `#when` and `#made`; the contents entry; the Made and Read-on columns), `site/atlas/atlas.css`
- Test: `tests/atlas-page.test.js`

**Interfaces:**
- Consumes: `Med` from Task 1.
- Produces: `project(view, lon, lat) => [x, y]` in map units (the viewBox is `w` × `h`, 1000 wide; the same projection as `mapView`); `spread(pts, sep, box)` and `nearest(pts, x, y, reach)` copied from the app's `app/js/views/about-map.js:27-94`, with a comment naming the file and the marcus commit; `eventsByPlace(med) => Map<placeId, string[]>`; `renderMed(med, { h, s, fill })`.
- Map units: the fan uses `sep = 34` map units, as the app's map does. One tap target for the whole SVG: `nearest` within 22 CSS px, converted to map units with the SVG's rendered width. The key list (buttons at least 44 px high) is the keyboard path and the path for a crowded cluster.

- [ ] **Step 1: Failing tests** — `project` of the view window's north-west corner is `[0, 0]`; `spread` and `nearest` give the same output as the app's on the real places of every view (import `../marcus/app/js/views/about-map.js`; skip with a message when that import fails); after `spread`, Seleucia and Ctesiphon in `wide` are at least 33.5 map units apart and inside the view box; `eventsByPlace` lists an event with two places under both and leaves out placeless ones; the key of a view lists only the places inside `view.window` (`[W, E, S, N]`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the helpers, then `renderMed`:
  - Three view buttons as a group (`aria-pressed`, as the Atlas switch; not a tablist), Empire, Danube, Both empires, each 44 px high; the SVG land and rivers of the view; points with the spread and one tap target; a key list of the places in the view; a detail box (`aria-live="polite"`) that shows the place, "Named in the manuscript" with both readings when it has a `line`, its `basis` when `approx`, and its events (label, title, `happened`, `dateBasis`, the source labels, a link "In the Meditations app" to `https://meditations.windupworkshop.com/#/world`).
  - The phases as `<details>`; the phases that overlap 161–180 are open. Each event shows its label and title, and opens to the same text as on the map.
  - The strip: two rows, "Rome" and "The wider world" (Han China and the steppe), 156–180, each event at its years (`from`–`to`), as a list on a phone (one row after the other) and two bars at 820 px and wider.
  - The Han era card in `#when`: one line "Meanwhile in Rome: Marcus Aurelius, 161–180" linking `#rome`, with `data-texts="med"`, so it shows only under All (under Tao and Yi `#rome` is hidden, under Meditations `#when` is).
  - Made: a column with `made.title`, `made.body` (paragraphs split on blank lines) and `made.lines`.
  - Read on: a column linking `https://meditations.windupworkshop.com/`.
  - The credit line from `med.credit`.
- [ ] **Step 4: Run** the tests — Expected: PASS. Then `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** — "Atlas: Two empires, one century".

### Task 4: Check, review, land

- [ ] **Step 0:** Open the page locally (`python3 -m http.server` in `site/`), press each toggle: no empty section, the contents match.
- [ ] **Step 1:** Screenshots at 375 px (Playwright, `chrome-headless-shell` 1200): each of the three views, a place chosen, the phases, the strip, each toggle state. Read each one.
- [ ] **Step 2:** A keyboard pass: tabs, points, key, details.
- [ ] **Step 3:** Review: code-reviewer, ui-ux-expert and the panel, in one batch. Fix what is confirmed, with a test first.
- [ ] **Step 4:** Land: ff-merge to main, `npm run deploy`, push, and sweep the live `/atlas/` twice.
- [ ] **Step 5:** Before the deploy, write a note in marcus `docs/phase-d-ledger.md` for the session that keeps the app's About map: the Atlas reads `world.json`, `places.json`, `map.json`, `pages.json` (card `survival`), `text/world.js` (`dateLabel`, `validWorld`), `text/notes.js` (`srcLabel`) and `views/about-map.js` (`spread`, `nearest`); a change to those fields needs `node scripts/build-atlas.mjs` in the Library.

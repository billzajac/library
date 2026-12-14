# The Atlas: a Meditations part (design, 2026-12-14)

## Intent

The Atlas (`site/atlas/`) shows the places and the times behind the Library's books. Today it holds two books,
both from China. Meditations is the third book, and the first one from the Roman world. Billy asked for the
Library to show Meditations "and stuff" (2026-12-14). Billy also wants geopolitics in the notes, and parallels
between the books. The Atlas part adds the Roman world and puts it next to Han China, because the reign of
Marcus (161–180) falls inside the Eastern Han (25–220).

## Goals

- A reader sees where the Meditations was written: Rome, the Danube camps (Carnuntum, Sirmium), the East.
- A reader sees when: the six phases of the reign and its events, from the app's world picture.
- A reader sees the two empires at the same time on one map ("wide" view): Rome, Ctesiphon and Luoyang.
- Each place and event links into the Meditations app (`#/world`, a chapter).

## Non-goals

- No new facts in the Library. Every fact comes from `../marcus/app/data/{world,places,map}.json`, as the
  Atlas takes the Tao and Yi facts from their apps. The build copies them; it writes no second text.
- No Roman art in this pass (no pinned picture set yet). No "Echoes" or "Readers" section for Meditations.
- No change to the Tao and Yi parts, except the text toggle and one bridge line in the Han era.

## Anti-goals

- No claim of contact that the sources do not make. The 166 mission "from the king of Da Qin, Andun"
  (大秦王安敦遣使) is pinned in the world data (event `daqin`), with its hedges. The Atlas shows the event
  with the app's own words and caveats and adds nothing to them.
- No picture of Rome as the centre. The "wide" view is centred between the empires.

## Approaches

1. **A third column everywhere.** Each section gets a Meditations part: Where (a Roman map), When (a
   Roman ribbon), Made, Read on. This covers the most, and it doubles the page's length on a phone.
2. **One new section, "The Roman world, 161–180"**, between When and Made: the Roman map with its three
   views, the six phases, and the "wide" view as the bridge. One Han-era line in When points to it. Made and
   Read on get a short Meditations column each. **Recommended:** it keeps the Chinese sections as they are,
   and it is one block that the text toggle shows or hides.
3. **A separate Atlas page** (`/atlas/rome/`). This is the simplest to build. It loses the bridge, which is the
   reason to put the books together.

Chosen: 2 (my call, under Billy's 2026-12-10 rule to go with recommendations).

## The design

- **Text toggle.** The toggle gains Meditations: Tao, Yi, Meditations, All (`data-text="med"`). `data-texts`
  marks each Meditations block. All shows every book's blocks, as "both" does now.
- **The section** (`#rome`, eyebrow "Where and when · Rome"). Title: "Two empires, one century".
  - The map, with the views of `map.json` (empire, danube, wide) as three tabs. The places of `places.json`
    show as dots with a key, as on the Tao map. A tap on a place shows the events at that place (world.json),
    each with its date label and a link to the event in the app.
  - The phases: a list of the six phases of `world.json` (dates and title), each with its events. Each event
    links to `https://meditations.windupworkshop.com/#/world` with its id.
  - The bridge: the "wide" view marks the events in Han China that world.json holds: Tanshihuai and the
    Xianbei raids (156–166, 177), the arrests of the partisans (166, 169), the death of Emperor Huan (167) and
    the accession of Ling (168), and the Da Qin mission (166). A two-row strip under the map puts the years of
    the two empires side by side, 156–180.
- **When.** The Eastern Han era card gains one line, "Meanwhile in Rome: Marcus Aurelius, 161–180", with a
  link to `#rome`.
- **Made.** A Meditations column: what the book is (notes to himself, in Greek, written on campaign), from the
  app's About text, not new text.
- **Read on.** A Meditations column, linking to the app.
- **Credit.** "Places, map and events: the Meditations app (CC BY-SA 4.0). Map: Natural Earth (public domain)."

## Data flow

`scripts/build-atlas.mjs` gains `--med ../marcus`. It reads `world.json`, `places.json` and `map.json` from the
app. It copies only the fields that the page shows, with each event's sources kept. The build fails with a
clear message when a field it needs is missing (id, name, lat, lon in a place; window, lat0, scale, w, h, land
in a view; id, from, to, title in a phase). So a change in the app's files stops the build. It does not make a
wrong page.

**The About session.** The session that keeps the About map of the Meditations app owns these three files.
The Atlas reads them and never writes them. Tell that session before the build ships, and ask it to keep
the fields above, or to say when they change.

## Left to the builder

- How the map tabs look on a phone (test at 375 px).
- Whether the event list folds by phase (`<details>`), as in the app.
- The colour of the Meditations marks: the app's porphyry red, checked for contrast on the Atlas paper.

## Checks

- `npm test`: a build test with a two-place fixture; the failing-field messages; the toggle hides `#rome`
  for Tao and for Yi.
- The CSP stays same-origin; the Atlas loads nothing from the app at run time (the build copies it).
- A screenshot at 375 px of each map view, and a keyboard pass of the tabs and the place key.

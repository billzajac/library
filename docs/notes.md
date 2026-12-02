# Notes for the text apps

What we learned while building the Tao app and the Book of Changes app. Read this before you start a new text app (Meditations is next).
This folder is not deployed. Only `site/` goes to library.windupworkshop.com.

## The apps

| App | Repo | Live |
|---|---|---|
| Tao Te Ching · Tao of Power | `~/code/tao-of-power` (public, MIT) | tao.windupworkshop.com |
| Book of Changes | `~/code/book-of-changes` (public, MIT) | yijing.windupworkshop.com |
| Library (this hub) | `~/code/library` (public, MIT, `tensorgroup/library` on GitHub) | library.windupworkshop.com |

- Start a new app from the Book of Changes core, not from the Tao app. The core is text-agnostic (`app/js/core/`, `worker/`, `scripts/core/`). The text lives in a "text pack". `docs/template.md` in book-of-changes explains the split.
- `scripts/check-core.mjs` fails when text-specific words get into the core. Keep it passing.
- The Tao app is older and has its own copy of the same features. A fix in one app does not reach the other. When you fix a bug in the core, check the Tao app for the same bug.
- The list of texts to come is in `~/code/book-of-changes/docs/TODO.md`.
- Each app links back to the Library in its footer: "One book in the Tensor Group Library." goes on the line above the copyright (`app/index.html`). Do the same in a new app.
- Trail: `app/js/core/trail.js` in book-of-changes is copied byte for byte to the Tao app (`app/js/trail.js`) and here (`site/trail.js`; glue in `site/trail-page.js`, loaded by `share.js`). Change it in book-of-changes and copy it; the drift tests fail until you do.
- Build in the footer: `build-stamp.js` (book-of-changes core, copied byte for byte) reads `/build.json`. The apps' CI writes it; here `npm run deploy` runs `scripts/build-stamp.mjs`, which writes no stamp when `site/` has changes not committed.
- Deploys: a push to `main` deploys the Tao and Book of Changes apps (GitHub Actions, `.github/workflows/deploy.yml`). The Library has no workflow, so run `npm run deploy` here.

## Translation and content

- Pin every source in `sources/` before you write content. Content checks compare against the pinned files, not against memory.
- Claims about old commentators must cite a pinned text. In the Book of Changes, many notes cited Wang Bi and Kong Yingda from memory, and many of those claims were wrong. The fix was to pin the 周易正義 (`sources/zhengyi/`) and check each claim against it.
- Review in batches of about 8 units. Use two independent reviewers on each batch. Then verify each finding against the source text before you change anything. About 95% of findings were real in the second Yijing review, so review is worth the cost.
- After the per-batch work, do one whole-book pass for terms. Batches drift: the same word gets different English in different places.
- Make the checks strict early. Example: `check-content` now fails if a Chinese character has no gloss. About 900 glosses were missing before that rule.
- Keep the non-dual frame only where it removes an English addition. Do not add it where the source does not support it.
- Copyright: never copy or reconstruct a modern translation. Write new English from the original. Keep copyrighted books in git-ignored folders.

## Features in the core

- **Sync (passkeys).** One D1 database per app. RP ID and ORIGIN are the app's own host, so passkeys do not cross between apps. The Tao and Yijing subdomains are the same "site", so SameSite cookies do not separate them. The Origin and `Sec-Fetch-Site` check is the real CSRF control.
- **Search.** Runs in the browser (Model2Vec static vectors). The index carries a hash of the vectors file, and the page refuses a mismatched pair. A result needs a minimum score to show without a keyword hit, so nonsense queries find nothing. `npm run eval` (Library repo) scores the golden queries in `eval/golden/` on both books and the merged search; `--check` fails under `eval/baseline.json`. See `docs/search-eval.md` for how to read, extend, and review it. Run it after any change to ranking, cut-offs, the model, or a book's text, and add a query for each bad search you see.
- **Listen.** Google Cloud TTS with `gcloud --configuration=tao` only (never the komyun configuration). Chinese: cmn-CN-Wavenet-B at rate 0.8. English: en-US-Chirp3-HD-Callirrhoe at rate 1.0, aligned with Speech-to-Text v2 chirp_2. Decide the reading of each multi-reading character in a file before you record, and have it reviewed. A full 64-hexagram run cost about US$3.50.
- **Analytics.** One D1 database per app. Never send typed text, journal content, IPs, or UA strings. Off under DNT and GPC. The Worker also drops events from other origins and over a rate limit. Brave sends GPC by default, so Billy's own visits are not counted.
- **CSP.** Same-origin only. None of the features needs another origin, WebAssembly, or inline styles.

## Cloudflare

- All apps deploy to the same Cloudflare account. Rate-limit namespace ids are shared across that account, so give each app its own range:

| App | Ids |
|---|---|
| Tao | 4111–4114 (was 4101–4103 until the 2026-11-27 back-port) |
| tensor-tarot | 4101–4104 |
| Book of Changes | 4201–4204 |
| Next app | 4301–4304 |

- Set `workers_dev: false` and `preview_urls: false`. A `*.workers.dev` host serves the app on an origin where passkeys fail.
- Do not precache `.assetsignore`. The asset server does not serve it, so the service-worker install fails.

## Review

- Give sync and journal code the widest review. In the Tao back-port, two of five reviewers found no major problem. A third found two data-loss paths, and the code proved it right.
- A review tool that takes the diff as one argument fails on a big diff ("argument list too long"). Leave generated files out of the diff, or let the reviewer read `git diff` itself.

## Bugs to watch for in a new app

These were found by review in the Yijing core. Each one came from the Tao code.

- A failed service-worker install must not delete the cache that the running worker serves. Delete only a cache that the failed install created.
- "Delete synced copy" must stop when the final sync fails. Otherwise entries that exist only on the server are lost.
- Tie each sync answer to the account that sent it. A sign-out and sign-in in another tab during the request must not merge one account's journal into another.
- Read request bodies only up to a fixed cap, also when there is no content-length.
- A missing rate-limit binding must fail closed.
- A passkey login gets a session only when the signature counter moves up.

A second review of the Tao back-port (2026-11-27) found more in the same code. The Book of Changes core still has most of these:

- Delete the server copy only when browser storage (not memory) holds the server's last answer. A failed save can leave the answer in memory only.
- Tie DELETE to the server revision of the last answer. Another device can upload in between.
- Serialize "Delete synced copy" and "Remove it from this browser" across tabs with a Web Lock (`navigator.locks`), and check again inside the lock.
- Pin sign-out to the account the page showed. A late answer must never clear a newer account's record.
- After a wipe, discard open draft editors without saving. Do not wipe storage again in other tabs: a late storage event deletes new drafts.
- Install the journal `storage` listener before any startup await.
- Only an empty DELETE body is a legacy request. Bad JSON gets 400, and a body over the cap gets 413.
- Search: filter the results first, then cap them. Capping first hides exact matches.
- A stale-lock takeover in a build script must be ownership-safe (rename, re-read, then create).
- Old installed clients run old code for days. Keep new request fields optional, and say so in a comment.

### Cross-tab sync rules (both apps, 2026-11-27)

Five review rounds settled on these rules. Start a new app with them. Do not invent a cleverer scheme: each clever scheme opened new gaps.

- Destructive actions ("Remove it from this browser", "Delete synced copy") run under a Web Lock. Without Web Locks, they refuse and point to Export.
- During a removal, a fresh marker in storage makes every journal and draft write wait in a queue. Never refuse or drop typed text.
- Before any write, and before building a sync request, reload the journal if a removal or an account change happened in another tab. Do this on `pageshow` from the back-forward cache too.
- Every editor remembers the account it opened under. A save refuses when another account is signed in now.
- After a removal elsewhere, an editor with typed text stays on screen. A save never closes an editor it does not own.
- Drafts: the last writer wins. A save clears a draft only if the draft still holds the saved text.
- Only `GET /api/session` refreshes the session cookie. A 401 sets no cookie.
- Each book checks for an update on open or reload. A ready edition opens automatically. An active reading or journal entry stays in place until the next open or reload.
- The accepted gap: a late answer from another tab can sign a tab out. No text is lost; the reader signs in again.

## Open items (2026-11-27)

- Test on a phone in Brave: create a passkey, sync two devices, check the Listen highlight timing and the trigrams household diagram.
- Yijing: "Delete synced copy" needs the updated page (it sends the revision). An old page gets "Try again later" until it updates.

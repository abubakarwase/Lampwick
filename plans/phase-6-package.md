# Phase 6: Package, performance checks and finish (worker plan)

Repo root: `<repo>` (branch `phase-6-packaging`). App code: `app/`.
Master plan: `plans/readings-app-plan.md` (section 4 budgets, section 5 item 6). Phase 5 plan:
`plans/phase-5-search-highlights.md` (rules and look values that still apply).

Goal: the smallest set of changes that finishes the project. Fix six leftover review items, make a correct
unsigned release `.app` and `.dmg`, measure the section 4 budgets on the release build, and write a README.

## Open questions (the worker uses the default until told otherwise)

**Decided (orchestrator, 2026-12-16, user asked to "finish the project up"): use the default for every question below.**

1. **Version number.** **Default:** `1.0.0` in `tauri.conf.json`, `app/package.json` and `app/src-tauri/Cargo.toml`.
2. **Bundle identifier.** It is `com.abubakarwase.lampwick`. The app data folder
   (`~/Library/Application Support/com.abubakarwase.lampwick/`, holding `library.sqlite` and the normalized books) is
   named after it. **Default: keep it.** Changing it would lose the user's library, progress and highlights.
3. **App icon.** The current icons are the stock Tauri logo. **Default:** the worker writes a simple SVG source
   (see Batch B item 2) and generates every size with `pnpm tauri icon`. The user can later swap the source
   image and run the same command again.
4. **What "RAM < 150 MB" counts.** WKWebView runs the page in separate WebKit processes (WebContent, Networking,
   GPU), which are not children of the app process. **Default:** the budget applies to the **total** RSS of the
   app process plus the WebKit processes that started with it. The script reports the app process alone too.
5. **Chapter open timing needs clicks.** The worker cannot click in the app. **Default:** `perf.sh --auto`
   measures cold start and idle CPU/RSS in the library with no input; the full `perf.sh` (interactive) also
   measures chapter open and reader idle, and the user runs it (see "User check"). The worker records the auto
   numbers; the user's numbers are added later.
6. **Lazy images shifting the restored scroll offset.** A real fix needs image sizes from the normalizer
   (`width`/`height` attributes), which this phase must not touch. **Default: skip.** Record it as a known issue
   in the status file.
7. **`.dmg` creation fails headless** (bundle_dmg.sh drives Finder with AppleScript). **Default:** retry once; if
   it still fails, keep the `.app`, report the error text, and document `hdiutil create` as the fallback command
   in the README (`hdiutil create -volname Lampwick -srcfolder <app> -ov -format UDZO Lampwick.dmg`).

## Decisions

- **Release-safe timing.** A new Rust command `perf_mark(label: String, ms: Option<f64>)` prints one line to
  stderr **only when the env var `LAMPWICK_PERF` is set**: `[perf] <label> t=<ms since process start>ms` plus
  ` ms=<ms>` when `ms` is given. "Process start" is a `static START: OnceLock<Instant>` set on the first line of
  `run()` in `lib.rs`. Without the env var the command does nothing. No new deps.
- **Cold start** = `t` of the `library-ready` mark: Rust `run()` start → library data loaded and rendered (one
  `useEffect` in `App.tsx`, guarded by a ref so it fires once). Budget < 500 ms.
- **Chapter open** = the existing Reader measurement (`loadStartRef` → "rendered", `Reader.tsx` ~370 and ~539),
  made unconditional and sent with `perfMark("chapter", ms)`. The `console.debug` stays DEV-only. Budget < 100 ms.
- **Idle CPU** = Δ CPU time (`ps -o time=`) over 30 s, summed over the app and its WebKit processes, divided by
  30 s. Budget ~0% (pass: < 1%).
- **RAM** = summed `ps -o rss=` at the end of the idle window (open question 4). Budget < 150 MB.
- **Devtools.** Tauri 2 enables devtools only in debug builds unless the `devtools` cargo feature is on. The
  `tauri` dependency has `features = []`, so release has none. Keep it that way; a check guards it.
- **Dev logs.** All `console.debug` calls are already inside `if (import.meta.env.DEV)`, which Vite removes in
  production. A check on `dist/` guards it. Rust has no `println!`/`eprintln!`/`dbg!` except the new
  `perf_mark`.
- **Release profile** in `Cargo.toml` already has `codegen-units = 1`, `lto = true`, `opt-level = 3`,
  `panic = "abort"`, `strip = true`. No change.

## Rules

- Do not commit, push or switch branches. Do not change `design-mock/`, `*.epub`, `.gitignore`, or other files
  under `plans/` (you create only `plans/phase-6-status.md`).
- **No new npm or cargo deps.**
- Do not change the normalizer, importer, protocol, watcher, schema or DB code.
- Performance rules stay hard rules: no `scroll` listeners, no `onScroll`, no `requestAnimationFrame`, no
  `setInterval`, no JS smooth scroll, no Google Fonts, no new `setTimeout`. Chapter HTML is set once per chapter
  load; never mutate the chapter DOM.
- TS lib is ES2020 (no `replaceAll`, `.at`, `Object.hasOwn`).
- Entry chunk stays < 150,000 B gzip.
- Run the batches **in order, A → D**. After each batch run its checks and the base checks. Report in 300 words
  or less per batch: files changed, every check result with numbers, anything skipped.

### Base checks (run after every batch)

```sh
cd <repo>/app
pnpm exec tsc --noEmit
pnpm build
gzip -c dist/assets/index-*.js | wc -c                 # entry JS gzip < 150000 (report it)
(cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings)
! grep -rnE "addEventListener\(\"scroll\"|onScroll|setInterval|requestAnimationFrame|behavior: ?\"smooth\"" src
! grep -rnE "fonts\.googleapis|fonts\.gstatic" src index.html
! grep -rnE "replaceAll|dangerouslySetInnerHTML" src
! grep -l "console\.debug" dist/assets/*.js            # dev logs gone from the production bundle
grep -rn "setTimeout" src                              # same lines as before this phase (report them)
git status --short | grep -i "\.epub" && exit 1 || true
```

## Batches

### Batch A: Leftover review fixes (6 items)

Files: `src/App.tsx`, `src/components/reader/Overlays.tsx`, `src/components/reader/ChapterView.tsx`,
`src/components/reader/HighlightPopover.tsx`, `src/components/reader/Reader.tsx`, `src/components/HighlightsView.tsx`.

1. **Suspense fallback flashes light** (`App.tsx` ~69). Add a small function in `App.tsx` that reads
   `localStorage["readings.reader"]` (try/catch, `JSON.parse`, read `.theme`) and returns the reader background:
   light `#FFFFFF`, sepia `#F7F1E3`, dark `#18191C` (values from `styles/reader.css` `--rd-bg`); default light.
   The fallback div uses it as an inline `background`. Do not import `useReaderSettings` (keep the entry small).
2. **Image zoom overlay does not move focus** (`Overlays.tsx` `ImageZoomOverlay`). Add `tabIndex={-1}`, a ref,
   and `outline-none` on the dialog div. In a `useEffect` on mount: save `document.activeElement`, focus the
   dialog; on unmount: focus the saved element if it is still in the document. Escape is already handled in
   `Reader.tsx` (~1129).
3. **Popover clipped at the top of the scrollport.** `rangeToPopoverRect` (`ChapterView.tsx` ~36) measures
   against `.rd-article-wrap` only. Pass the scroller (`scrollerRef.current`, already a prop) and add
   `roomAbove: r.top - <visible top of the scrollport>` to `PopoverAnchorRect`. Visible top = scroller rect top,
   plus the height of the fixed top bar if the bar overlays the scroller (check the layout in `Reader.tsx`; if
   the scroller starts below the bar, add nothing). In `HighlightPopover.tsx` (~153):
   `placeBelow = Math.min(rect.top, rect.roomAbove) < minRoomAbove`. Both call sites (~108, ~198) pass the scroller.
4. **Note draft lost when `updateHighlight` fails.** `handleUpdateHighlight` (`Reader.tsx` ~856) returns the
   promise: on error it still sets the notice and then rethrows. Change the `onUpdate` prop type to return
   `Promise<void>`. In `HighlightPopover.tsx` `handleSaveNote` edit branch: close the editor (`setNoteOpen(false)`)
   only in `.then`; in `.catch` keep the editor open with the draft. Color-swatch calls to `onUpdate` add
   `.catch(() => {})` (the notice already shows).
5. **Missing-book rows lack `opacity-50`** (`HighlightsView.tsx` ~215): `h.bookMissing ? "opacity-50" : "hover:bg-[#F0F0F2]"`,
   same as `SearchResults.tsx` ~175.
6. **Keyboard footnote / image zoom does not close the popover.** In `Reader.tsx` `handleNoteRefClick` (~997) and
   `handleImageClick` (~1075), call `setPopover(null)` first. (Mouse use closes it through the outside-click
   path; keyboard Enter does not.)

Checks: base checks;
`grep -n "roomAbove" src/components/reader/ChapterView.tsx src/components/reader/HighlightPopover.tsx` (≥ 3 lines);
`grep -n "readings.reader" src/App.tsx`; `grep -n "focus()" src/components/reader/Overlays.tsx` (≥ 2);
`grep -n "opacity-50" src/components/HighlightsView.tsx`;
`grep -n "Promise<void>" src/components/reader/HighlightPopover.tsx`.

### Batch B: Release config, icon and perf marks (4 items)

Files: `src-tauri/tauri.conf.json`, `package.json`, `src-tauri/Cargo.toml`, `src-tauri/icons/*`,
`src-tauri/src/lib.rs`, `src-tauri/src/commands.rs`, `src/lib/api.ts`, `src/App.tsx`, `src/components/reader/Reader.tsx`.

1. **Metadata.** Version `1.0.0` in the three files (open question 1). `tauri.conf.json` `bundle`:
   `"targets": ["app", "dmg"]`, `"category": "public.app-category.books"`,
   `"shortDescription": "A local EPUB reader"`. Keep `productName` `Lampwick` and identifier
   `com.abubakarwase.lampwick` (open question 2). `Cargo.toml`: `description = "Lampwick, a local EPUB reader"`.
   Do not add the `devtools` feature.
2. **Icon.** Write `src-tauri/icons/app-icon.svg`, 1024×1024: rounded square (radius 224) filled `#0F766E`, with a
   simple open-book glyph in white (two page shapes with a center spine, plain paths, no text, no fonts). Then
   `cd app && pnpm tauri icon src-tauri/icons/app-icon.svg`. If the CLI rejects SVG, render a PNG first with
   `qlmanage -t -s 1024 -o /tmp src-tauri/icons/app-icon.svg` and pass that PNG. Delete any generated
   `src-tauri/icons/android/` and `src-tauri/icons/ios/` folders. The `bundle.icon` list stays as it is.
3. **`perf_mark`** (see "Decisions"): `static START` + init on the first line of `run()`; the command in
   `commands.rs` in the existing style; register it in `lib.rs`. `api.ts`:
   `perfMark(label: string, ms?: number): void` = `invoke("perf_mark", { label, ms: ms ?? null }).catch(() => {})`.
4. **Call sites.** `App.tsx`: one `useEffect` that calls `perfMark("library-ready")` once (ref guard) when the
   library data has loaded and the library or Setup screen renders. `Reader.tsx`: set `loadStartRef` always (drop
   the DEV gate at ~370); at ~539 compute `ms` always, call `perfMark("chapter", ms)`, and keep the
   `console.debug` inside `if (import.meta.env.DEV)`.

Checks: base checks; `grep -n '"1.0.0"' src-tauri/tauri.conf.json package.json`;
`grep -n '^version = "1.0.0"' src-tauri/Cargo.toml`; `! grep -n devtools src-tauri/Cargo.toml src-tauri/tauri.conf.json`;
`grep -n "perf_mark" src-tauri/src/lib.rs src-tauri/src/commands.rs`; `grep -n "LAMPWICK_PERF" src-tauri/src/*.rs`;
`ls src-tauri/icons/app-icon.svg && ! ls -d src-tauri/icons/android src-tauri/icons/ios 2>/dev/null`;
`md5 -q src-tauri/icons/icon.png` is not `d07d64dd4e09797a7d2bf1c5df878162` (the stock Tauri icon);
`grep -rnE "println!|eprintln!|dbg!" src-tauri/src` shows only the `perf_mark` line.

### Batch C: Release build and performance measurement (3 items)

Files: `app/scripts/perf.sh` (new), `plans/phase-6-status.md` (new).

1. **Build.** `cd app && pnpm tauri build`. Expect
   `src-tauri/target/release/bundle/macos/Lampwick.app` and `src-tauri/target/release/bundle/dmg/Lampwick_1.0.0_*.dmg`.
   Report both sizes (`du -sh`). On a `.dmg` failure follow open question 7.
2. **`app/scripts/perf.sh`** (bash, `set -euo pipefail`, executable, no deps beyond macOS tools):
   - `APP` defaults to the bundle path above; `BIN` = the single file in `$APP/Contents/MacOS/`. Exit with a
     message if Lampwick is already running (`pgrep -f "$BIN"`).
   - **Cold start**, 3 runs: `LAMPWICK_PERF=1 "$BIN" 2>"$LOG" &`, wait until `$LOG` has `[perf] library-ready`
     (poll with `sleep 0.2`, give up after 15 s), record its `t`, `kill` the app, wait for it to exit, `sleep 2`.
     Print each run and the median.
   - **Idle**: before launch, save the PIDs of running processes whose command matches
     `com.apple.WebKit`; launch again with `LAMPWICK_PERF=1`; after `library-ready`, the new WebKit PIDs plus
     the app PID are "the app's processes".
     - With `--auto`: `sleep 10` (settle), then measure.
     - Without `--auto`: print "Open a book, press → five times and ← once, then leave the app alone and press
       Enter here", `read`, then `sleep 10`, then measure.
     - Measure: `ps -o time= -p` for each PID at start and after 30 s → CPU % = Δseconds / 30 × 100, per process and
       summed; `ps -o rss=` at the end → MB, app alone and summed.
   - Without `--auto`, also parse every `[perf] chapter` line: count, median and max `ms`.
   - `kill` the app at the end (trap on EXIT too). Print a markdown block: date, macOS version
     (`sw_vers -productVersion`), chip (`sysctl -n machdep.cpu.brand_string`), book count in the library if cheap
     to get (else omit), then a table `Metric | Budget | Result | Pass`.
3. Run `bash app/scripts/perf.sh --auto` twice (report both). Write `plans/phase-6-status.md` with: the build
   outputs and sizes; the second run's markdown block; "Chapter open and reader idle: pending the user's
   interactive run (`bash app/scripts/perf.sh`)"; the known issue from open question 6. If a budget fails, report
   the number and stop; do not tune code in this phase without a decision.

Checks: base checks; `bash -n app/scripts/perf.sh`; `test -x app/scripts/perf.sh`;
`ls app/src-tauri/target/release/bundle/macos/Lampwick.app app/src-tauri/target/release/bundle/dmg/*.dmg`;
`codesign -dv app/src-tauri/target/release/bundle/macos/Lampwick.app 2>&1 | head -3` (report; ad-hoc or none is
fine, unsigned is expected); `plutil -p app/src-tauri/target/release/bundle/macos/Lampwick.app/Contents/Info.plist | grep -E "CFBundleIdentifier|CFBundleShortVersionString|CFBundleName"`
(`com.abubakarwase.lampwick`, `1.0.0`, `Lampwick`); `grep -n "Cold start" plans/phase-6-status.md`.

### Batch D: README and final checks (3 items)

Files: `README.md` (new, repo root), `app/README.md`, `plans/phase-6-status.md`.

1. **`README.md`** (plain, short, under ~80 lines): what Lampwick is (a calm, continuous-scroll EPUB reader
   for macOS; Tauri 2 + React; nothing leaves the machine); requirements (macOS 14+, Rust
   1.93+, Node + pnpm); dev (`cd app && pnpm install && pnpm tauri dev`); build (`pnpm tauri build`, the two
   output paths); install (open the `.dmg`, drag Lampwick to Applications; it is unsigned: if macOS blocks it,
   right-click → Open, or `xattr -dr com.apple.quarantine /Applications/Lampwick.app`); set the books folder
   (first launch asks for a folder; add or remove folders in the sidebar; EPUBs copied into it appear by
   themselves); where data lives (`~/Library/Application Support/com.abubakarwase.lampwick/`); performance check
   (`bash app/scripts/perf.sh [--auto]`) and the budgets. Check the folder wording against `Setup.tsx` and
   `Sidebar.tsx` so the README matches the real UI labels.
2. **`app/README.md`**: replace the Tauri template text with one line pointing to the root `README.md`.
3. **Status file**: add a short "Done" list (phases 1–6), the known issues (open question 6 and anything left
   from this phase), and how to re-run the perf script.

Final checks: base checks; every check from batches A–C again (skip the rebuild if no code changed since C);
`ls README.md && grep -n "xattr\|pnpm tauri build\|perf.sh" README.md`;
`git status --short` (changes only under `app/src`, `app/src-tauri/src`, `app/src-tauri/icons`,
`app/src-tauri/Cargo.toml`, `app/src-tauri/Cargo.lock`, `app/src-tauri/tauri.conf.json`, `app/package.json`,
`app/scripts`, `app/README.md`, `README.md`, `plans/phase-6-status.md`; no `*.epub`).

## User check (not for the reviewer)

1. Open the `.dmg`, drag Lampwick to Applications, launch it. The Dock and Finder show the new icon, the menu
   shows "Lampwick", and right-click in the window has no "Inspect Element".
2. Run `bash app/scripts/perf.sh` (interactive) and do what it asks. Add the chapter-open and reader-idle numbers
   to `plans/phase-6-status.md`.
3. Dark theme: open a book from the library; there is no white flash before the reader shows.
4. Click an image to zoom: Tab or Escape works at once (focus is in the overlay); after Escape, focus returns.
5. Scroll mid-chapter, select the first visible line: the popover shows below the selection, not under the top bar.
6. Note save failure is hard to force by hand; the reviewer checks it in code (editor closes only in `.then`).
7. Library → Highlights with a book moved out of the folder: its rows are dimmed.
8. Select text (popover opens), then Tab to a footnote link and press Enter: the popover closes and the footnote
   opens.

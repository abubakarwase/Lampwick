# Fix the performance gaps: Lampwick

The app is a local EPUB reader for macOS: Tauri 2, a React + TypeScript frontend in `app/src`, and a Rust backend in `app/src-tauri/src`. The repo is being renamed to Lampwick; do not do the rename, another task handles it.

Your job is to fix every gap in `plans/perf-review-report.md` (section 2, items 1 to 7), then measure again and report.

## Rules

- Do not commit, push, stash, reset, or switch branches. The working tree has uncommitted changes that must be kept.
- Do not add comments to the source code. The codebase has no comments by design.
- Do not change how the app looks or behaves, apart from being faster. In particular:
  - Grid covers (`BookCover.tsx`, `size="lg"` with an image) show the whole image at its own aspect ratio, with no cropping, and `BookGrid` aligns covers of different heights to the bottom. Keep that. To make lazy loading work, reserve space before the image loads (for example a 2:3 placeholder height that is removed once the image has loaded, or real image dimensions stored at import), but the loaded cover must look the same as now.
  - Keep the transparent `<span className="absolute inset-0 z-10" />` over cover images and the overlay span in the smaller covers. They stop macOS Live Text from overriding the hand cursor.
  - Keep the `disableCursorRects` call in `app/src-tauri/src/lib.rs`. It fixes the cursor in the macOS window.
  - Keep the right-click "Mark as unfinished" menu, the `HoverTip` tooltips, and the reader's 38px top bar.
- Grid virtualization (item 1) is optional. Do it only if the library idle memory is still over 200 MB after the lazy-loading fix, and only if it keeps the grid layout (subgrid rows, bottom-aligned covers) exactly as it is.
- Schema changes (item 2 FTS `book_id`, item 7 indexes) must work on an existing user database: add a migration, do not require deleting `library.sqlite`. If rebuilding the FTS table, make sure existing books stay searchable.
- Do not quit or kill a running Lampwick process that you did not start. Launch your own instance of the release build to measure.
- Do not delete or move any EPUB or any file in the user's readings folders.
- Do not run commands that need `sudo`.

## Work

Fix the items in order of impact: 1, 2, 3, then 4, 5, 6, then 7. Read the evidence lines in the report first, and confirm each problem in the code before you change it. If a finding turns out to be wrong, say so in the report and skip it.

## Checks (all must pass)

In `app/`:
- `npx tsc --noEmit -p .`
- `pnpm build`

In `app/src-tauri/`:
- `cargo test`
- `cargo clippy --all-targets` with no new warnings

Then build the release app (`cd app && pnpm tauri build`) and measure again the same way as in `plans/perf-review-report.md`: cold start, library idle memory (RSS and footprint, all WebKit processes), 60 s idle CPU and wakeups, and power assertions.

## Report

Write `plans/perf-fixes-report.md`, under 600 words:
1. For each item 1 to 7: fixed, partly fixed, or skipped, with the files changed and one line on how.
2. A before/after table of the measurements.
3. The check results.
4. Anything left open, and any risk the user should test by hand (for example: search results, the file watcher picking up a new EPUB, cover display, reader scrolling).

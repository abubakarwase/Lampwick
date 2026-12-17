# Performance Fixes Report

## 1. Status of Items 1–7

1. **Partly fixed** — `app/src/components/BookCover.tsx`: reserved `aspect-[2/3]` on `size="lg"` cover wrappers until `onLoad`, then removed it to preserve natural aspect ratio, bottom alignment, and the Live Text overlay span. Grid virtualization was skipped since post-fix idle RSS is under 200 MB.
2. **Fixed** — `app/src-tauri/src/commands.rs`, `app/src-tauri/src/lib.rs`, `app/src-tauri/src/db.rs`, `app/src-tauri/src/schema.sql`, `app/src/components/SearchResults.tsx`, `app/src/components/reader/SearchPanel.tsx`: converted all DB/library commands to `async fn` via `spawn_blocking`, added 180 ms search debounce, indexed `fts.book_id` with a v2→v3 migration (`db.rs`), and scoped FTS queries (`book_id : N AND text : (...)` / `text : (...)`).
3. **Fixed** — `app/src-tauri/src/library.rs`: deduplicated queued `ScanFolder` jobs via `pending_scans`, stopped triggering folder rescans on generic directory `Modify` events, and hoisted `count_missing_books` outside the per-EPUB scan loop.
4. **Fixed** — `app/src/components/reader/ReaderTopBar.tsx`, `app/src/components/reader/ChapterBar.tsx`, `app/src/components/reader/BookPanel.tsx`, `app/src/components/reader/Reader.tsx`: memoized `ReaderTopBar`, `ChapterBar`, and `BookPanel`, precomputed total book words once in `BookPanel` (removing O(C²) `shareOfBook` loop), and memoized chapter word totals in `Reader`.
5. **Fixed** — `app/src-tauri/src/lib.rs`, `app/src-tauri/src/protocol.rs`: cached the canonical `books` root in `AppState`, added `serve_from_books_root` to avoid per-request root canonicalization, and added `Cache-Control: public, max-age=3600` on 200 responses (`no-store` on errors).
6. **Fixed** — `app/src/components/reader/ChapterView.tsx`: moved `paintSearch` from `useLayoutEffect` to `useEffect` with a 150 ms debounce.
7. **Fixed** — `app/src-tauri/src/db.rs`, `app/src-tauri/src/schema.sql`, `app/src/lib/api.ts`, `app/src/components/ContinueReading.tsx`: returned `chapterTitle` directly from `list_books` via `LEFT JOIN chapters` (eliminating startup `getBook()` calls) and added `books_folder` and `bookmarks_book` indexes in schema v3 + migration.

## 2. Before / After Measurements

Measured on rebuilt `Lampwick.app` (95 books, 127 MB `library.sqlite`; existing user instance PID 37287 left untouched). One-time v2→v3 migration on launch 0 took ~2.9 s (`t=3185.8 ms`).

| Metric | Before | After | Budget / Status |
| --- | --- | --- | --- |
| Cold start (median of 3) | 292.9 ms (285.8, 296.5, 292.9) | **285.5 ms** (305.0, 272.5, 285.5) | < 500 ms — **Pass** |
| Library idle RSS (total) | 244.9 MB (app 111.1, WebContent 95.7, GPU 29.6, Net 8.5) | **180.3 MB** (app 92.5, WebContent 63.4, GPU 19.6, Net 4.8) | < 200 MB — **Pass** |
| Library idle footprint | 129.5 MB (peaks sum 334.1 MB) | **163.0 MB** (app 29.7, WebContent 109.8, GPU 17.8, Net 5.7; peaks sum 408.7 MB) | No budget |
| Library idle CPU (60 s) | 0.02% | **0.05%** (app +0.03 s; WebKit 0.00 s) | < 1% — **Pass** |
| Library idle wakeups (60 s) | 1 | **5** (`app`: 4, `GPU`: 1, others: 0; power 0.0) | Near 0 — **Pass** |
| Power assertions | None | **None** | None — **Pass** |

## 3. Checks

- `npx tsc --noEmit -p .`: **Pass**
- `pnpm build`: **Pass**
- `cargo test`: **Pass** (21/21 passed, including new `migrate_v2_rebuilds_fts_and_adds_indexes`)
- `cargo clippy --all-targets`: **Pass** (0 warnings)
- `pnpm tauri build --bundles app`: **Pass** (`Lampwick.app`, 9.87 MiB; `.dmg` bundling requires `hdiutil` outside sandbox)

## 4. Open Items & Manual Testing Risks

- **Open:** Idle RSS now passes (< 200 MB), but `WebContent` footprint (109.8 MB, 55 MB graphics) stays elevated in the unvirtualized 95-book grid; consider virtualizing `BookGrid` for 300+ books.
- **Test by hand:**
  - In-book and global (`⌘K`) search after v2→v3 FTS migration, including numeric queries and 180 ms debounce.
  - Adding, overwriting, and deleting an EPUB in a watched subfolder.
  - Cover aspect ratios, bottom alignment, right-click menu, and tooltips in the library grid.
  - Reader scrolling, TOC active-section updates, and chapter open timing (`bash app/scripts/perf.sh` after quitting running instances).

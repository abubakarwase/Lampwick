# Lampwick Performance, System Load & Battery Review

Reviewed rebuilt `Lampwick.app` (9.6 MB; 95 books, 95 covers, 127 MB `library.sqlite`). An existing user instance (PID 37287) was left untouched per rules, so `app/scripts/perf.sh` could not run directly; cold-start and 60 s library-idle metrics were measured on a separate newly launched instance of the rebuilt binary.

## 1. Measurements

| Metric | Value | How Measured | Budget / Status |
| --- | --- | --- | --- |
| Cold start (median of 3) | **292.9 ms** (285.8, 296.5, 292.9 ms) | `LAMPWICK_PERF=1` `[perf] library-ready` | < 500 ms — **Pass** |
| Library idle RSS (total) | **244.9 MB** (app 111.1, WebContent 95.7, GPU 29.6, Networking 8.5 MB) | `ps -o rss=` after 10 s settle + 60 s idle | < 200 MB — **Fail** |
| Library idle footprint | **129.5 MB** (app 30.1, WebContent 79.9, GPU 14.9, Networking 4.6 MB); sum of peaks **334.1 MB** (WebContent 190.2, GPU 102.0 MB) | `footprint -p`, `vmmap --summary` | No explicit budget |
| Library idle CPU (60 s) | **0.02%** total (app +0.01 s; WebKit 0.00 s) | `ps -o time=` delta over 60 s | < 1% — **Pass** |
| Library idle wakeups (60 s) | **1** (`app`: 1, WebKit: 0; power 0.0) | `top -l 2 -s 60 -stats pid,command,cpu,idlew,power` | Near 0 — **Pass** |
| Power assertions | **None** | `pmset -g assertions` while running | None — **Pass** |

## 2. Gaps (Ranked by Impact)

### High

1. **Lazy-loading defeated on library covers & no grid virtualization**
   - *Evidence:* `app/src/components/BookCover.tsx:71-93` omits `aspect-[2/3]` and `width`/`height` on `size="lg"` `<img>` wrappers; `app/src/components/BookGrid.tsx:236,251` renders all books without virtualization. Idle RSS is **244.9 MB** (fails 200 MB budget) with **41 MB** `WebContent` graphics memory and peaks of **190.2 MB** (`WebContent`) / **102.0 MB** (`GPU`).
   - *Cost:* Zero pre-load height collapses off-screen rows into the viewport, causing all 95 covers to decode and allocate GPU backing stores immediately.
   - *Fix:* Give the `lg` cover wrapper `aspect-[2/3]` (or stored dimensions) and virtualize `BookGrid`.

2. **Synchronous main-thread Tauri commands + un-debounced FTS5 search**
   - *Evidence:* `app/src-tauri/src/commands.rs:12-191` defines all commands as sync `pub fn` locking `state.db`. `app/src/components/SearchResults.tsx:29-68` and `app/src/components/reader/SearchPanel.tsx:64-95` query on every keystroke; `app/src-tauri/src/schema.sql:98-101` leaves `fts.book_id UNINDEXED`, so `search_book` (`app/src-tauri/src/db.rs:881`) scans all matches in the 127 MB DB before filtering.
   - *Cost:* Typing fires back-to-back blocking SQLite queries on the main thread, spiking CPU and stalling UI.
   - *Fix:* Make DB commands `async fn` via `spawn_blocking`, debounce search (150–250 ms), and index `book_id` in FTS5.

3. **File watcher runs un-deduplicated full folder rescans on non-EPUB directory events**
   - *Evidence:* `app/src-tauri/src/library.rs:71,123` uses `RecursiveMode::Recursive`; `library.rs:203-207,220-222,283-285` queues `Job::ScanFolder(fid)` on any directory event without deduplication. `scan_folder_inner` (`library.rs:358-417`) walks the whole tree and calls `count_missing_books` twice per EPUB (`library.rs:385,388`), scanning `books` (`db.rs:173-180`).
   - *Cost:* Non-EPUB changes in watched folders trigger repeated disk walks and SQLite reads.
   - *Fix:* Deduplicate queued `ScanFolder` jobs, skip directory `Modify` rescans when no EPUBs changed, and drop per-book `COUNT(*)` calls.

### Medium

4. **Reader re-renders unmemoized chrome and O(C²) TOC math per scrolled block**
   - *Evidence:* `app/src/components/reader/ChapterView.tsx:283-311` observes every `[data-b]` node and calls `setBlock` (`Reader.tsx:483`), re-rendering unmemoized `ReaderTopBar`, `ChapterBar`, and `BookPanel` (`Reader.tsx:1475-1581`). `BookPanel.tsx:250,378` calls `shareOfBook` (`app/src/lib/reader.ts:108-122`), looping all chapters per unread chapter.
   - *Cost:* Scrolling burns main-thread CPU and battery.
   - *Fix:* Memoize `ReaderTopBar`, `ChapterBar`, and `BookPanel`, precompute total book words once, and isolate block state.

5. **`book://` protocol omits caching headers and re-reads disk per request**
   - *Evidence:* `app/src-tauri/src/lib.rs:81-94` sends no `Cache-Control`/`ETag`; `app/src-tauri/src/protocol.rs:45-76` calls `fs::canonicalize` twice and `fs::read` on every request.
   - *Cost:* Repeated cover/chapter/image requests add unnecessary syscalls, disk I/O, and IPC copies.
   - *Fix:* Add `Cache-Control: public, max-age=31536000, immutable` (versioned on re-import) and cache the canonical `books` root.

6. **Un-debounced synchronous DOM search highlighting**
   - *Evidence:* `app/src/components/reader/ChapterView.tsx:409-419` runs `paintSearch` (`highlightDom.ts:415-486`) in `useLayoutEffect` on every keystroke, walking all text nodes and creating up to 2,000 `Range` objects.
   - *Cost:* Blocks layout/paint on every character in large chapters.
   - *Fix:* Debounce `searchQuery` (150–250 ms) and move `paintSearch` to `useEffect`.

### Low

7. **Startup over-fetching in `ContinueReading` and missing SQLite FK indexes**
   - *Evidence:* `app/src/components/ContinueReading.tsx:35-50` calls `getBook()` (loading all chapters/headings) for up to 3 books on mount just for one chapter title. `app/src-tauri/src/schema.sql:11,74` lacks indexes on `books(folder_id)` and `bookmarks(book_id)`.
   - *Cost:* Extra startup IPC/SQLite work and full scans on bookmark lookups/folder deletes.
   - *Fix:* Return `chapter_title` from `list_books` via `LEFT JOIN chapters`, and index `books(folder_id)` and `bookmarks(book_id)`.

## 3. Not Measured

- **Reader idle (60 s), chapter open, and large-book memory** (needs interactive UI after quitting existing Lampwick):
  ```sh
  bash app/scripts/perf.sh
  ```
- **Idle disk writes (needs `sudo`):**
  ```sh
  sudo fs_usage -w -f filesys app com.apple.WebKit.WebContent com.apple.WebKit.Networking
  ```
- **Energy/GPU wakeups (needs `sudo`):**
  ```sh
  sudo powermetrics --samplers tasks,gpu_power --show-process-energy -i 5000 -n 12
  ```

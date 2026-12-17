# Lampwick status (2026-12-18)

## Done

- Renamed Marginalia → Lampwick. Bundle id `com.abubakarwase.lampwick`. First launch copies data from the old `com.readings.desktop` folder (copy only, database last, retries a partial copy).
- New serif "L" icon. MIT `LICENSE`. No third-party brand references, no personal home paths in tracked files.
- Cursor fixes: `disableCursorRects` on the macOS window, and a transparent layer over cover images against Live Text.
- Performance fixes from `perf-review-report.md` (see `perf-fixes-report.md`): async commands, search debounce, FTS `book_id` index and migration to schema v3, watcher dedup, reader memoization, `book://` caching, index additions.
- File watcher: 2 s debounce and 2 s tick (was 500 ms / 125 ms). App wakeups dropped from ~11/s to ~2.5/s.
- Library grid is virtualized by rows (`BookGrid.tsx`).
- No code comments in the source (rule in `CLAUDE.md`).

## Measurements (release build, library screen)

| State | Footprint app / WebContent / GPU | Idle CPU |
| --- | --- | --- |
| Fresh launch, idle | 29 / 93 / 18 MB | 0.0% |
| After scrolling the whole library and back, 60 s rest | 31 / 147–209 / 15–22 MB | 0.0% |

Cold start ~290 ms. No power assertions.

## Open

- WebContent memory grows by 50–110 MB after scrolling through all covers and is not released. `Cache-Control: no-store` on covers did not change it (tried and reverted). Next step: run `pnpm tauri dev`, use Web Inspector to count rendered tiles and take a memory snapshot.
- About 2.5 wakeups/s remain in the app process (tao event loop or tokio workers).
- Release: publish a fresh repo with one initial commit (old history has the old name and home paths), tag `v1.0.0`, attach `Lampwick_1.0.0_aarch64.dmg`. The app is not signed or notarized.
- Name checked by web search only; check USPTO and WIPO before launch.
- Old data folder `~/Library/Application Support/com.readings.desktop` (1.6 GB) is still kept as a backup.
- Build needs pnpm from Node v26.15.0 (`npm i -g pnpm` was run there).

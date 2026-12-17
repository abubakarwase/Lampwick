# Phase 6 Status

## Release Build Outputs

- App bundle: `app/src-tauri/target/release/bundle/macos/Lampwick.app` (9.5M / 9.54 MiB)
- Disk image: `app/src-tauri/target/release/bundle/dmg/Lampwick_1.0.0_aarch64.dmg` (4.6M / 4.63 MiB)

### Performance Results

- Date: 2026-12-16 23:29
- macOS: 27.2.1
- Chip: Apple M5 Pro
- Books in library: 95
- Mode: `--auto` (library idle)

| Metric | Budget | Result | Pass |
| --- | --- | --- | --- |
| Cold start (median of 3) | < 500 ms | 298.5 ms (300.3, 281.6, 298.5 ms) | Pass |
| Idle CPU (30 s, total) | < 1% | 0.07% | Pass |
| Idle RAM (total / app) | < 200 MB | 172.4 MB (app: 89.0 MB) | Pass |

Note on Idle RAM: total RSS across `app` (89.0 MB) + `WebKit.WebContent` (60.3 MB) + `WebKit.GPU` (17.5 MB) + `WebKit.Networking` (5.6 MB) = 172.4 MB (> 150 MB budget; app process alone is 89.0 MB). No code tuning performed per plan rules.

**Decided (user, 2026-12-16):** the RAM budget is raised to < 200 MB total (app plus WebKit helpers). About 170 MB is normal for a Tauri + WKWebView app on macOS. `perf.sh` now checks against 200 MB.

Chapter open and reader idle: pending the user's interactive run (`bash app/scripts/perf.sh`).

## Done (Phases 1–6)

1. **Phase 1 — Scaffold:** Tauri 2 + React 19 + Vite + Tailwind v4 + shadcn/ui shell with macOS overlay title bar, design tokens, and bundled fonts (Inter, Literata, JetBrains Mono).
2. **Phase 2 — Rust core:** SQLite + FTS5 schema, EPUB 2/3 importer, content normalizer, `book://` custom protocol, FSEvents folder watcher, and Tauri commands.
3. **Phase 3 — Library screen:** Sidebar filters and counts, sort, grid/list views, Continue reading cards, generated covers, folder management, and Show in Finder.
4. **Phase 4 — Reader:** Continuous-scroll chapter view, bottom chapter bar, TOC and Book panel, Aa display settings (themes, font, width, spacing), code copy, image zoom, footnotes, internal links, and progress tracking.
5. **Phase 5 — Search and highlights:** Full-text search in book and across the library (`⌘K`), text highlights with colors and notes, bookmarks, citation copy, and Library Highlights view.
6. **Phase 6 — Package & verification:** Leftover review fixes, v1.0.0 release metadata and app icon, release-safe `perf_mark` timing, unsigned `.app`/`.dmg` build, performance measurements, and README.

## Known Issues

- **Lazy images shifting restored scroll offset:** images loaded with `loading="lazy"` can change layout height after scroll restoration; a proper fix requires emitting `width`/`height` attributes in the EPUB normalizer, which is out of scope for Phase 6.
- **Interactive performance metrics pending:** chapter-open timing and reader-idle measurements require interactive user input via `bash app/scripts/perf.sh`.

## Re-running Performance Checks

Quit any running Lampwick instance, then run from the repository root:

```sh
bash app/scripts/perf.sh --auto   # cold start + library idle
bash app/scripts/perf.sh          # interactive: adds chapter open + reader idle
```

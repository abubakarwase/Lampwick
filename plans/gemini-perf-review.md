# Performance, system load and battery review: Lampwick

You are reviewing Lampwick, a local EPUB reader for macOS. It is a Tauri 2 app: a React + TypeScript + Vite frontend in `app/src`, and a Rust backend in `app/src-tauri/src` (SQLite library, EPUB import, a file watcher on the readings folders, and a custom `book://` protocol that serves book content).

Your job is to test the app and review the code, then report gaps in performance, load on the system (CPU, memory, disk, wakeups), and battery use. Find problems; do not fix them.

## Rules

- Do not edit, create, or delete any file in the repo, except the report file named below.
- Do not commit, push, stash, or switch branches.
- Do not delete or move any EPUB or any file in the user's readings folders.
- Do not run commands that need `sudo`. If a measurement needs it (for example `powermetrics`), write the exact command in the report for the user to run.
- Do not quit or kill a Lampwick process that you did not start.

## What to read first

- `README.md` and `plans/phase-6-status.md` for the project status and the current budgets (for example the idle RAM budget of 200 MB).
- `app/scripts/perf.sh` for the existing perf measurement script.
- `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml` for build and window settings.

## What to test

The release build is at `app/src-tauri/target/release/bundle/macos/Lampwick.app`. If it is missing or older than the source, build it with `cd app && pnpm tauri build`.

Measure, with `ps`, `top -l`, `vmmap --summary`, `footprint`, `pmset -g assertions` and `app/scripts/perf.sh`:

1. Cold start time to the first rendered library.
2. Memory (resident and footprint) of the app process and its WebKit helper processes (`com.apple.WebKit.WebContent`, `com.apple.WebKit.Networking`, `com.apple.WebKit.GPU`), at idle on the library screen and after opening a large book.
3. CPU use and wakeups at idle, sampled for at least 60 seconds, for the library screen and the reader screen. An idle app should be near 0% CPU.
4. Any power assertions that stop the Mac from sleeping (`pmset -g assertions`).
5. Disk writes at idle (`fs_usage` needs sudo: list the command instead).

## What to review in the code

Look for these, and give `file:line` for each finding:

- **File watcher:** recursive watching of large folders, debounce settings, full rescans on every event, work done on events that are not EPUBs.
- **Timers and polling:** `setInterval`, `setTimeout` loops, `requestAnimationFrame` loops that run while idle or while the window is hidden, and Rust threads that loop or sleep-poll.
- **Rendering:** React re-renders of the whole book grid, missing memoization on large lists, no virtualization for large libraries, layout thrash from reading layout in scroll or resize handlers, unthrottled scroll handlers.
- **Images:** cover images decoded at full size, missing thumbnail sizes, missing `loading="lazy"`, covers kept in memory.
- **Reader:** whole chapters or whole books held in memory, heavy work on the main thread, progress saves written on every scroll event instead of being debounced.
- **Backend:** SQLite queries without indexes, work on the main thread, blocking calls in Tauri commands, `book://` protocol responses with no caching, large blobs copied between Rust and JS.
- **Battery:** anything that keeps the CPU or GPU awake when the app is idle, in the background or minimized, such as CSS animations that never stop, `backdrop-filter` on large areas, or timers that do not pause when the window is hidden.
- **Build:** release profile settings in `Cargo.toml` (LTO, codegen-units, strip, opt-level), frontend bundle size, and code splitting.

## Report

Write the report to `plans/perf-review-report.md`:

1. **Measurements:** a table of each metric, its value, how you measured it, and whether it meets the budget.
2. **Gaps:** one entry per finding, ranked by impact (high, medium, low). For each one: what it is, the evidence (`file:line` or a measurement), why it costs CPU, memory or battery, and a suggested fix in one or two sentences.
3. **Not measured:** what you could not measure, and the exact command the user should run.

Keep the report under 800 words. Report only findings you have evidence for. Mark guesses as unverified.

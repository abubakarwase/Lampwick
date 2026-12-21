# Spec: Refresh the library and remove deleted books

## Problem

When an EPUB file is deleted from a readings folder, the book stays in the library as "Missing" (greyed out, `missing_at` set). The user wants a way to refresh the book list, and books whose files are gone must be removed from the app.

## Why "missing" exists today

The watcher marks a book missing instead of deleting it, so a moved or renamed file can be re-linked by hash (see `app/src-tauri/src/import.rs`) and keep its progress, bookmarks and highlights. Deleting a book row cascades all of that (`ON DELETE CASCADE` in `schema.sql`).

## Required behaviour

1. Add a **Refresh** control to the library UI (sidebar or library header, match existing styling; a small icon button with `title="Refresh library"` is fine).
2. Refresh runs a new Tauri command (for example `refresh_library`) that:
   - rescans every library folder synchronously (same import logic as the existing folder scan, so moved files get re-linked first),
   - then deletes every book that is still missing (`missing_at IS NOT NULL`, or whose file no longer exists on disk), letting the FK cascade remove its progress, bookmarks, highlights and search rows,
   - removes any cached cover or other per-book files the app stores for deleted books, if such cache exists,
   - emits the existing library-changed event.
3. The frontend calls the command, then `refresh()` from `useLibrary`. Show a busy state on the button while it runs; disable repeat clicks.
4. Do not auto-delete from the file watcher. Moves between folders must still keep highlights. Deletion happens only on explicit Refresh.

## Constraints

- Project rules in `CLAUDE.md`: no code comments of any kind; no timers or polling while idle.
- Smallest change that solves it. Reuse existing scan and db helpers.

## Acceptance checks

- `cd app && npx tsc --noEmit` passes.
- `cd app/src-tauri && cargo check` passes; `cargo test` passes if tests exist.
- With a book file deleted from a readings folder, clicking Refresh removes it from All books, counts, highlights and search.
- A file moved from one readings folder to another keeps its progress after Refresh.

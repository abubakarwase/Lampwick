# Plan: Refresh library and remove deleted books

Spec: `plans/refresh-remove-missing-spec.md`. Project rules (`CLAUDE.md`): no code comments of any kind, no timers or polling while idle. Make the smallest change.

## Goal

Add a Refresh button in the sidebar. It calls a new Tauri command, `refresh_library`. The command rescans every folder synchronously, which re-links moved files by hash. It then deletes every book that is still missing or whose file is gone, removes that book's `books/<id>` cache folder, and emits `library-changed`. The watcher keeps its current behaviour: it only marks books missing and never deletes them.

## Facts found in the code (check them, do not redo the research)

- `app/src-tauri/src/library.rs`: `scan_folder_inner(conn, data_dir, folder_id, folder_path, on_change) -> bool` is a private function. It imports every EPUB it finds and marks books that were not seen as missing. `Library` has `on_change: OnChange`. `process_job`'s `Job::ScanAll` arm shows the loop over `db::list_folders`.
- `import::import_book` re-links a moved file through `find_books_by_hash` when the old row is missing **or its path no longer exists**. The order in which folders are scanned therefore does not matter for moves.
- `schema.sql`: `chapters`, `toc`, `headings`, `progress`, `bookmarks` and `highlights` all use `ON DELETE CASCADE` on `books(id)`. **`fts` is an FTS5 virtual table with no foreign key, so its rows must be deleted by hand** (`DELETE FROM fts WHERE book_id = ?1`, the same statement `import.rs` uses at about line 241). `books.folder_id` is `ON DELETE SET NULL`, so books from a removed folder stay in the table as missing rows with no folder.
- Per-book cache: `data_dir/books/<id>/` holds the extracted content and `cover.jpg` (see `import.rs`, `books_dir`/`final_dir`). The cache has no other location.
- `db::open` turns on `foreign_keys = ON`, so the cascade works on the command connection (`AppState.db`).
- `commands.rs` uses the pattern `run_blocking` + `Arc::clone(&state.db)` + `Arc::clone(&state.library)`. `AppState` has `data_dir: PathBuf`.
- There are no Rust tests in the crate today.
- Frontend: `useLibrary.ts` exposes `refresh()`. `api.ts` has one invoke wrapper per command. `Sidebar.tsx` has the "Source folder" section header (a `div` with the uppercase label), the error line `addError`, and the props `onAddFolder`/`onRemoveFolder` wired in `App.tsx` (about line 123).

## Files to change

1. `app/src-tauri/src/db.rs`
2. `app/src-tauri/src/library.rs`
3. `app/src-tauri/src/commands.rs`
4. `app/src-tauri/src/lib.rs`
5. `app/src/lib/api.ts`
6. `app/src/hooks/useLibrary.ts`
7. `app/src/components/Sidebar.tsx`
8. `app/src/App.tsx`

## Steps

1. **db.rs**: add `pub fn delete_gone_books(conn: &mut Connection) -> Result<Vec<i64>>`, placed near `count_missing_books`.
   - Select `id, path, missing_at` from every book. Keep the ids where `missing_at` is set or `!Path::new(&path).is_file()`.
   - In one transaction, run `DELETE FROM fts WHERE book_id = ?1`, then `DELETE FROM books WHERE id = ?1`, for each kept id. The cascade removes the other rows. Commit, then return the ids.
   - Decision: also check the file on disk. Books from a removed folder have `folder_id` NULL and no scan ever sees them, but they are already missing. The disk check covers any row that the scan did not mark.
2. **library.rs**: add `pub fn refresh(&self, conn: &mut Connection, data_dir: &Path) -> Result<usize>` to `impl Library`.
   - For each folder in `db::list_folders(conn)?`, call `scan_folder_inner(conn, data_dir, folder.id, Path::new(&folder.path), &*self.on_change)`. All folders are scanned before anything is deleted.
   - Call `db::delete_gone_books(conn)?`. For each id it returns, call `fs::remove_dir_all(data_dir.join("books").join(id.to_string()))` and ignore the errors. Also remove the `"{id}.tmp"` folder if it exists.
   - Always call `(self.on_change)(Event::LibraryChanged)`. Return the number of books deleted.
   - Do not change the watcher, `Job::Remove` or `process_job`. Do not add a `Job` variant: the spec asks for a synchronous run on the command thread.
3. **commands.rs**: add the `#[tauri::command] pub async fn refresh_library(state) -> Result<usize>` command. Clone `db`, `library` and `state.data_dir`, then run it inside `run_blocking` with `let mut conn = db.lock()...; library.refresh(&mut conn, &data_dir)`.
4. **lib.rs**: register `commands::refresh_library` in `generate_handler!`.
5. **api.ts**: add `refreshLibrary(): Promise<number>`, which invokes `"refresh_library"`. Put it next to `removeFolder`.
6. **useLibrary.ts**: add `refreshLibrary: () => Promise<void>` to `UseLibraryResult` and to the returned object. Use `useCallback`: `await apiRefreshLibrary(); await refresh();`. This follows the same pattern as `removeFolder`.
7. **Sidebar.tsx**:
   - Add the prop `onRefresh: () => Promise<void>` and the local state `refreshing`.
   - In the handler, return at once if `refreshing` is set. Otherwise set it, clear `addError`, await `onRefresh()`, catch the error into `setAddError` (same message pattern as `handleRemoveFolder`), and clear `refreshing` in `finally`.
   - Make the "Source folder" header row a flex row with `justify-between`. Put a small icon `<button type="button" title="Refresh library" aria-label="Refresh library">` on the right of it, with `disabled={refreshing}` and `aria-busy`.
   - For the icon, use an inline 24-viewBox stroke SVG (a circular arrow) styled like `NavIcon`, at about 14px. Give it `animate-spin` while `refreshing` is set. The animation exists only while the button is busy, so it does not break the idle rule.
   - Copy the button's colours and focus classes from the folder remove button (`text-muted-foreground hover:text-foreground`, the `focus-visible:outline-*` set). Add `disabled:opacity-50 disabled:cursor-default`.
8. **App.tsx**: destructure `refreshLibrary` from `useLibrary()` and pass `onRefresh={refreshLibrary}` to `<Sidebar>`.

## Risks

- Deleting a book cannot be undone: its progress, bookmarks and highlights are lost. This is intended, and it happens only when the user clicks Refresh. Books from a removed source folder are deleted too, because they are missing. This matches spec point 2.
- `db.lock()` is held for the whole scan, so other commands wait until it ends. Files that did not change only need a stat, so the wait is short. A new or changed EPUB is fully imported while the lock is held. This is acceptable for an action the user starts.
- The worker thread can run a scan at the same time on its own connection. WAL and `busy_timeout = 5000` serialize the writes. If an import on the worker fails with a busy error, the next scan picks the file up again.
- A missed `fts` delete would leave orphan search hits. Step 1 must delete those rows by hand.
- Do not add comments, `console.log` or timers.

## Acceptance checks

1. `cd app && npx tsc --noEmit` exits 0.
2. `cd app/src-tauri && cargo check` and `cargo test` exit 0. `cargo clippy --all-targets` adds no new warnings in the changed files, if clippy is installed.
3. `git diff -U0 -- app/src app/src-tauri/src | grep -E '^\+.*(//|/\*|\{/\*)'` returns no comment lines that were added (URLs inside strings do not count).
4. `grep -n "refresh_library" app/src-tauri/src/lib.rs app/src-tauri/src/commands.rs app/src/lib/api.ts` shows the command registered, defined and wrapped.
5. `grep -n "DELETE FROM fts" app/src-tauri/src/db.rs` finds the new manual FTS delete.
6. `grep -n 'title="Refresh library"' app/src/components/Sidebar.tsx` finds the button, and the button has `disabled={refreshing}`.
7. `git diff -- app/src-tauri/src/library.rs` shows no change to `Job::Remove`, to `process_job` or to the watcher event handling. Only the `refresh` method is added.
8. Manual test (`cd app && npm run tauri dev`):
   - Delete an EPUB from a source folder. The book shows as Missing. Click Refresh. The book disappears from All books, the counts drop, its highlights leave the Highlights view, a global search no longer returns its text, and `~/Library/Application Support/<app id>/books/<id>` is gone.
   - Move an EPUB that has reading progress from one source folder to another, then click Refresh. The book is still there with its progress and highlights.
   - While a refresh is running, the button is disabled and its icon spins. When the refresh ends, the icon stops spinning (no idle animation).

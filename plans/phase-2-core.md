# Phase 2: Rust core (worker plan)

Repo root: `<repo>` (branch `phase-2-core`).
Rust code goes in `app/src-tauri/`. Master plan: `plans/readings-app-plan.md` (sections 3, 4, 5c).

The work is split into **3 batches**. Do them in order, A → B → C. Run each batch's checks
and make them pass before you start the next batch.

## Rules

- **Decision (user, overrides older text):** a deleted book file never deletes data. The book row,
  progress, bookmarks and highlights stay; the book gets `missing_at` and the UI shows it as missing.
  If the file comes back (same path or same hash), the same id is reused and `missing_at` is cleared.

- Do not commit, push or switch branches. Do not change `design-mock/`, `plans/`, `.gitignore`
  or the `*.epub` files in the repo root. Never write into an EPUB or its folder.
- Smallest change that solves the task. No library or reader UI (Phase 3 and 4). No bookmark or
  highlight commands (schema only). No extra crates beyond the list below.
- Core logic must not depend on Tauri types, so tests run without an app: `epub`, `normalize`,
  `db`, `import`, `library`, `protocol::serve` take plain paths and connections.
- `cargo clippy --all-targets -- -D warnings` must be clean. No `unwrap()` outside tests,
  except on a poisoned mutex.
- Report in 300 words or less: what changed, exact resolved crate versions, the result of
  every acceptance check (with the timing numbers), anything you could not do.

## Crates

Add with `cargo add` in `app/src-tauri` (latest release in each line; record the resolved versions).

| Crate | Line | Features / notes |
|---|---|---|
| `zip` | ≥ 2 | `default-features = false, features = ["deflate"]` |
| `quick-xml` | ≥ 0.37 | `features = ["escape-html"]` (HTML named entities such as `&nbsp;`) |
| `rusqlite` | ≥ 0.32 | `features = ["bundled"]` (bundled SQLite has FTS5) |
| `notify` + `notify-debouncer-full` | matching pair (notify ≥ 8) | macOS FSEvents backend (default) |
| `walkdir` | 2 | folder scan |
| `blake3` | 1 | content hash |
| `image` | ≥ 0.25 | `default-features = false, features = ["jpeg", "png", "gif", "webp"]`, cover thumbnail |
| `thiserror` | 2 | error enum |
| `tauri-plugin-dialog` | 2 | folder picker (UI calls it in Phase 3) |
| `tempfile` | 3 | **dev-dependency** only |

Already present: `tauri 2`, `serde`, `serde_json`, `tauri-plugin-opener`.
JS: `pnpm add @tauri-apps/plugin-dialog` in `app/`.

## File layout

```
app/src-tauri/
  src/
    lib.rs            run(): plugins, setup (data dir, DB, Library), protocol, commands
    error.rs          Error enum (thiserror) + serde::Serialize as a string for commands
    epub/mod.rs       open zip, container.xml → OPF path, Package struct
    epub/opf.rs       metadata, manifest, spine, cover item, epub version
    epub/toc.rs       EPUB 3 nav.xhtml and EPUB 2 NCX → Vec<TocEntry>
    normalize/mod.rs  tiny DOM, parse, passes, serialize, blocks, words, headings
    normalize/rules.rs  THE rule table (the only file a new publisher touches)
    db.rs             open(), migrate(), queries used by import and commands
    schema.sql        DDL (include_str!)
    import.rs         import_book(): hash, parse, normalize, write files, cover thumb, DB rows, FTS
    library.rs        folders, full scan, watcher, importer thread + channel
    protocol.rs       serve(data_dir, uri_path) → (status, content_type, bytes)
    commands.rs       #[tauri::command] wrappers (thin)
  tests/
    common/mod.rs     build_fixture_epub(path) – generated EPUB 3 (see Batch A)
    fixture.rs        fixture parse/normalize/import tests
    real_books.rs     the 3 real books (skip when missing) + timing
    library.rs        folder scan + watcher test (Batch C)
app/src/lib/api.ts  typed invoke wrappers + types (Batch C)
```

Make modules `pub` in `lib.rs` so `tests/` can use `lampwick_lib::…`.

## Data layout on disk

- Data dir: `app.path().app_data_dir()` (`~/Library/Application Support/com.abubakarwase.lampwick/`).
- `library.sqlite` (WAL) and `books/<book_id>/`.
- `books/<id>/` mirrors the EPUB's internal paths, so relative links still resolve:
  normalized chapter at `books/<id>/<spine href>` (e.g. `ops/xhtml/ch01.html`), every manifest
  image at its own path, plus `books/<id>/cover.jpg` (thumbnail, 360 px wide, JPEG q80).
- No publisher CSS or fonts are copied. The original EPUB is only read.
- Import writes to `books/<id>.tmp/`, then removes the old `books/<id>/` and renames, so the
  protocol never serves a half-written book.

---

# Batch A: EPUB parse + normalizer (pure Rust)

## A1. `epub` module

- Open with `zip::ZipArchive` (read only). Read `META-INF/container.xml` → first `rootfile@full-path`.
- OPF (`epub/opf.rs`), namespace-agnostic on local names:
  - `title` = first `dc:title`; `author` = all `dc:creator` joined with `", "` (skip ones whose
    `opf:role` is set and not `aut`); `publisher` = first `dc:publisher`; `version` = `package@version`.
  - manifest: `id → (href resolved against the OPF dir, media-type, properties)`. Percent-decode hrefs.
  - spine: `itemref@idref` in order, `linear="no"` → `linear = false`.
  - cover, first hit wins: manifest item with `properties~="cover-image"` (EPUB 3) →
    `<meta name="cover" content="ID">` → image item whose id or href contains `cover` →
    first `img` in the first spine item.
- TOC (`epub/toc.rs`) → `Vec<TocEntry { depth: u32, label, href, anchor: Option<String> }>`
  in document order, depth from 0:
  - EPUB 3: manifest item with `properties~="nav"` → `nav[epub:type="toc"]` → nested `ol/li/a`.
  - else EPUB 2: spine `toc` attr → NCX → nested `navPoint` (`navLabel/text`, `content@src`).
  - Resolve each href against the nav/NCX file dir, split off `#anchor`.
- Real data: Yale and Profile NCX are depth 2 with no anchors; Manning NCX has ~470
  navPoints, depth 3, most with `#anchor` (these are the sections).

## A2. Normalizer (`normalize/`)

Input: one spine item's bytes + its href + book id. Output:

```rust
pub struct Chapter {
    pub html: String,          // normalized fragment
    pub title: Option<String>, // first h1 text
    pub words: u32,
    pub blocks: Vec<String>,   // plain text per leaf block, index = data-b
    pub headings: Vec<Heading>,// h2/h3: level, text, anchor id, block, words_before
}
```

Steps:

1. **Parse** with quick-xml into a tiny DOM (`enum Node { Elem { tag, attrs, children }, Text }`),
   lowercase tag names, keep `class`, `id`, `href`, `src`, `alt`, `epub:type`, `data-type`,
   `colspan`, `rowspan`; drop every other attribute (this removes all `style`). Resolve HTML named
   entities. Use only `body`'s children. All 3 test books are well-formed XML (checked with
   xmllint). If parsing still fails: retry with end-name checks off; if that fails, emit the text
   split into `<p>` paragraphs (never fail the import for one chapter).
2. **Apply the rule table** (A3) top-down. First matching row wins.
3. **Passes** after rules, in this order:
   - Figure grouping: inside any parent, an *image block* (element whose only content is one
     `img`, e.g. `p.image`, `p.figure1`) next to a *caption* (prev or next sibling) becomes
     `<figure><img/><figcaption>…</figcaption></figure>`. A container already mapped to `figure`
     that holds an img and a caption is fixed up the same way (caption moved after the img).
   - Chapter label: a `p.rd-label` whose text is only digits becomes `Chapter N`. An `h1` whose
     text starts with `^\d+\s+` (Manning `h1.tochead` "1 A walkthrough…") is split into
     `<p class="rd-label">Chapter 1</p><h1>A walkthrough…</h1>`.
   - If the chapter has no `h1`, promote the first `h2` to `h1`.
   - Bare text directly in `body`/unwrapped containers is wrapped in `<p>`.
   - Empty elements (no text, no `img`) are removed; if one had an `id`, leave `<span id="…"></span>`.
     Empty `<a id>` anchors (page markers, index markers) become `<span id="…"></span>`.
   - Links: `href` to another file in the book → book-root-relative path + `#anchor`
     (e.g. `ops/xhtml/notes.html#ch1fn1`) and `data-internal="1"`. External `http(s)` links unchanged.
     Images: `src` → absolute `book://localhost/<book_id>/<resolved path>`.
   - Block ids: every `p, h1, h2, h3, pre, li, figure, table, blockquote` gets `data-b="N"`
     (document order, from 0). `h2`/`h3` without an `id` get `id="rd-h-N"`.
     `blocks[N]` = text of leaf blocks only (no `data-b` descendants), else empty string.
4. **Serialize** as a well-formed fragment:
   `<article class="rd-chapter" data-chapter="<spine idx>">…</article>`. Escape text and attrs;
   void elements self-close (`<img … />`, `<br />`, `<hr />`).
5. **Words**: whitespace-split count of all text. `words_before` for headings = words before it.

**Allowed output** (assert this in tests):
- Elements: `article p h1 h2 h3 a span em strong sup sub br hr pre code blockquote ul ol li
  dl dt dd table thead tbody tfoot tr th td caption figure figcaption img aside`.
- Classes: `rd-chapter rd-label rd-note rd-note-title rd-noteref rd-fn` only.
- Attributes: `id class href src alt colspan rowspan data-kind data-b data-chapter data-internal`.

## A3. Rule table (`normalize/rules.rs`)

```rust
pub struct Rule { pub tag: Option<&'static str>, pub class: Option<&'static str>,
                  pub attr: Option<(&'static str, &'static str)>, pub action: Action }
pub enum Action { To(&'static str), Label, Note, NoteTitle, NoteRef, Footnote,
                  CodeBlock, InlineCode, Figure, ImageBlock, Caption, Unwrap, Drop }
```

`class` matches one class token. `attr` matches `epub:type` / `data-type` tokens. Specific rows
first, generic fallbacks last. Grounded in the 3 books (Y = Yale, P = Profile, M = Manning,
O = generated EPUB 3 fixture):

| Match | Action → output | Source |
|---|---|---|
| `h2.h2n`, `p.chapno`, `p.partno`, `span.chapter-number`, `.chap-num`, `span.label` in a heading | Label → `p.rd-label` | Y, P, O |
| `h2.h2c`, `h2.pt-tit`, `h2.h2p`, `h2.h2bm`, `h2.h2f1`, `p.chaptitle`, `p.parttitle`, `h1.tochead`, `.chapter-title`, `.ct` | To `h1` | Y, P, M, O |
| `h3.h3`, `p.h3`, `h2.fm-head` | To `h2` | Y, P, M |
| `h4.h4`, `h3.fm-head1`, `p.fm-head2` | To `h3` | Y, M |
| `pre.programlisting`, `pre[data-type=programlisting]`, `div.code`, `.code-listing`, any `pre` | CodeBlock → `pre > code`, inner tags unwrapped, text kept verbatim | M, O |
| `span.fm-code-continuation-arrow` | Drop | M |
| `code.fm-code-in-text`, `tt`, `kbd`, `samp`, `span.code`, `span.literal`, `code` | InlineCode → `code` | M, O |
| `p.fm-callout` (lead `span.fm-callout-head`), `div.note`, `div.sidebar`, `.callout`, `[data-type=note\|tip\|warning\|caution\|important]`, `aside[data-type=sidebar]`, `div.fm-sidebar-block` | Note → `aside.rd-note data-kind=<note\|tip\|warning\|sidebar>` (from data-type, else the title text "Tip"/"Warning"/"Caution", else `note`; `fm-sidebar-block`/`sidebar` → `sidebar`) | M, O |
| `span.fm-callout-head`, `p.fm-sidebar-title`, first `h1–h6` inside a note | NoteTitle → `p.rd-note-title` | M, O |
| `[epub:type=noteref]`, `a` whose only child is `sup`, `sup` whose only child is `a[href*=#]` | NoteRef → `a.rd-noteref` (keep href, id, text) | Y, P, O |
| `[epub:type=footnote\|endnote\|rearnote]`, `p.notes`, `p.foot`, `p.foot1`, `.fm-footnote` | Footnote → same tag (`p`/`aside`) with class `rd-fn`, keep id | Y, P, M, O |
| `div.figure`, `div.break` (when it holds an img), `figure` | Figure | M, P, O |
| `p.image`, `p.figure1` | ImageBlock (unwrap to the img) | Y, P, M |
| `p.figcap`, `p.caption`, `p.figurecaption`, `figcaption` | Caption → `figcaption` | Y, P, M, O |
| `div.epigraph`, `div.bq`, `blockquote` | To `blockquote` | Y |
| `i`, `em`, `.fm-italics` | To `em` | all |
| `b`, `strong`, `.fm-bold` | To `strong` | all |
| `h4 h5 h6` (no rule above) | To `h3` | fallback |
| `div section article main header footer nav body` (no rule above) | Unwrap | fallback |
| `span font small big u s` (no rule above) | Unwrap | fallback |
| `head script style link meta object iframe form input button svg` | Drop (with children) | fallback |
| `p`, lists, tables, `a`, `img`, `br`, `hr`, `sup`, `sub`, `dl/dt/dd` | Keep tag, strip classes | fallback |
| any other tag | Unwrap | fallback |

`p.body`, `p.indent`, `p.noindent`, `p.list`, `p.bib`, `p.index*`, `p.poem`, `p.block` etc. need
no row: they fall back to plain `p`.

## A4. Fixture + tests (`tests/common/mod.rs`, `tests/fixture.rs`)

`build_fixture_epub(path)` writes a small EPUB 3 with the `zip` crate: `mimetype` first and
stored, `META-INF/container.xml`, `OEBPS/content.opf` (version 3.0, `nav` and `cover-image`
properties, 2-chapter spine), `OEBPS/nav.xhtml` (nested `ol`: ch1 with 2 sections by anchor, ch2),
`OEBPS/style.css`, `OEBPS/img/fig.png` and `OEBPS/img/cover.png` (embed a tiny valid PNG as a
byte const). `ch1.xhtml` contains: `section[data-type=chapter]` with `span.label` "1" inside
`h1.chapter-title`, `h2`, `h3`, `div[data-type=note]` with `h5` title, `div[data-type=warning]`,
`pre[data-type=programlisting]` with nested spans, inline `code` and `tt`, `figure` + `figcaption`,
`a[epub:type=noteref]` to `aside[epub:type=footnote]`, a `style="…"` attribute, a `<font>` tag,
a `<link>` to the CSS, `&nbsp;` and `&mdash;`, an unknown `div.weird-box` with text, and a link
to `ch2.xhtml#end`. `ch2.xhtml` is plain with `id="end"`.

Tests (fixture): metadata, spine 2, nav TOC depth and anchors, cover found; normalized ch1 has
`p.rd-label` "Chapter 1", one `h1`, `aside.rd-note` with `data-kind="note"` and `"warning"`,
`pre > code`, inline `code`, `figure > img + figcaption`, `a.rd-noteref`, `.rd-fn`,
`data-internal` link to `OEBPS/ch2.xhtml#end`, text of `div.weird-box` kept in a `p`, no `style`,
no `font`, no `link`; the output only uses the allowed elements/classes/attributes (A2) and
re-parses as XML; headings have `words_before`; words > 0.

## Batch A checks

```sh
cd app/src-tauri
cargo test --test fixture
cargo clippy --all-targets -- -D warnings
```

---

# Batch B: SQLite + importer

## B1. Schema (`src/schema.sql`, run by `db::migrate`, `user_version` = 1)

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE folders (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  added_at INTEGER NOT NULL
);

CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
  path TEXT NOT NULL UNIQUE,
  file_size INTEGER NOT NULL,
  file_mtime INTEGER NOT NULL,
  hash TEXT NOT NULL,
  title TEXT NOT NULL,
  author TEXT,
  publisher TEXT,
  has_cover INTEGER NOT NULL DEFAULT 0,
  epub_version TEXT,
  word_count INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  imported_at INTEGER NOT NULL,
  opened_at INTEGER,
  finished_at INTEGER,
  missing_at INTEGER          -- set when the file is gone; NULL when present
);
CREATE INDEX books_hash ON books(hash);

CREATE TABLE chapters (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  href TEXT NOT NULL,
  title TEXT,
  linear INTEGER NOT NULL DEFAULT 1,
  word_count INTEGER NOT NULL,
  block_count INTEGER NOT NULL,
  PRIMARY KEY (book_id, idx)
) WITHOUT ROWID;

CREATE TABLE toc (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  depth INTEGER NOT NULL,
  label TEXT NOT NULL,
  chapter_idx INTEGER,
  anchor TEXT,
  PRIMARY KEY (book_id, ord)
) WITHOUT ROWID;

CREATE TABLE headings (
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  level INTEGER NOT NULL,
  text TEXT NOT NULL,
  anchor TEXT NOT NULL,
  block INTEGER NOT NULL,
  words_before INTEGER NOT NULL,
  PRIMARY KEY (book_id, chapter_idx, ord)
) WITHOUT ROWID;

CREATE TABLE progress (
  book_id INTEGER PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  block INTEGER NOT NULL,
  block_offset REAL NOT NULL DEFAULT 0,
  percent REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE bookmarks (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  block INTEGER NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE highlights (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  chapter_idx INTEGER NOT NULL,
  start_block INTEGER NOT NULL,
  start_offset INTEGER NOT NULL,
  end_block INTEGER NOT NULL,
  end_offset INTEGER NOT NULL,
  text TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('yellow','blue','green','pink')),
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX highlights_book ON highlights(book_id, chapter_idx);

CREATE VIRTUAL TABLE fts USING fts5(
  text, book_id UNINDEXED, chapter_idx UNINDEXED, block UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

`db::open(path)`: `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`,
`busy_timeout=5000`, then migrate if `user_version < 1`. Times are unix seconds.

## B2. Importer (`import.rs`)

`import_book(conn, data_dir, folder_id, epub_path) -> Result<ImportOutcome>`
(`Imported(id) | Unchanged(id)`):

1. `stat` the file. If a row has this `path` with the same size and mtime → `Unchanged`.
   Every path that finds an existing row (steps 1–4) also sets `missing_at = NULL`.
2. Hash with blake3 (streamed). Same path + same hash → update size/mtime, `Unchanged`.
3. Re-point a move or a returning file: a row with the same hash whose `path` no longer exists
   (or whose `missing_at` is set) → update its path,
   folder, size, mtime; `Unchanged` (keeps id, progress, highlights).
4. Otherwise parse + normalize every spine item, copy every manifest image (`image/*`) to
   `books/<id>.tmp/<path>`, write normalized chapters, make `cover.jpg` (if decoding fails,
   `has_cover = 0`). Existing path → keep its `id` (changed file: re-import in place).
5. One transaction: upsert `books`; delete and re-insert `chapters`, `toc` (map TOC href → spine
   idx), `headings`, and `fts` rows (`DELETE FROM fts WHERE book_id = ?`, one row per non-empty
   block). Clamp `progress` to the new chapter count. Then swap the `.tmp` dir in.
6. `mark_missing(conn, id)`: set `missing_at = now`. Keep the row, chapters, FTS rows, progress,
   bookmarks, highlights and `books/<id>/`. Nothing is ever deleted when a file goes away
   (user decision: keep highlights, show the book as missing).

Chapter `title`: TOC entry for that spine item with no anchor → else normalized `title` →
else file stem.

## B3. Tests (`tests/real_books.rs`, plus fixture import in `tests/fixture.rs`)

- Fixture import into a temp data dir: rows in all tables, `cover.jpg` exists, FTS `MATCH 'note'`
  hits, re-import of the same file is `Unchanged`, changing a byte re-imports with the same id,
  `mark_missing` sets `missing_at` and keeps every row and the folder; re-importing the same file
  clears it with the same id; FTS5 is available.
- Real books: glob `../../*.epub` from `CARGO_MANIFEST_DIR`; if none, print `SKIP` and pass.
  Import each (by title substring) into a temp dir and assert:

| Book | Assertions |
|---|---|
| Saladin (Yale) | title "The Life and Legend of the Sultan Saladin", author "Jonathan Phillips", publisher "Yale University Press", cover; `ch01.html` has `Chapter 1` label + `h1` "The Muslim Near East and the First Crusade", `a.rd-noteref`; some chapter has `figure > figcaption`; `notes.html` has `.rd-fn`; FTS `Saladin` hits |
| Political Order (Profile) | title "Political Order and Political Decay", author "Francis Fukuyama", publisher "Profile", cover; `chap01.html` has `Chapter 1` label, `h1` "WHAT IS POLITICAL DEVELOPMENT?", `h2` "GETTING TO DENMARK"; `chap02.html` has a figure with caption "FIGURE 1"; FTS `Denmark` hits |
| Acing (Manning) | author "Zhiyong Tan", publisher "Manning Publications Co.", cover; TOC ≥ 400 entries, max depth 2 (0-based), anchors set; `01.html` has `Chapter 1` + `h1` "A walkthrough of system design concepts", `aside.rd-note` with title "Note" and one with "Definition", `figure` with figcaption starting "Figure 1.1", inline `code`; some chapter has `pre > code` and no `➥`; an `aside.rd-note[data-kind=sidebar]`; FTS `scalability` hits |
| All 3 | spine count = OPF itemref count, TOC ≥ 40 entries, book `word_count` > 50 000, every chapter re-parses as XML, uses only the allowed elements/classes/attributes, no `style=`; chapter word counts sum to the book count |

- Timing (same file, `--release`): print `IMPORT <name> <ms>` per book and assert each import
  ≤ 3000 ms; print `SERVE <ms>` for `protocol::serve` of the largest chapter (Batch C; add the
  assert then) and assert ≤ 20 ms.

## Batch B checks

```sh
cd app/src-tauri
cargo test
cargo test --release --test real_books -- --nocapture   # prints IMPORT timings
cargo clippy --all-targets -- -D warnings
```

---

# Batch C: protocol, folders, watcher, commands

## C1. `book://` protocol (`protocol.rs`)

- `serve(data_dir, path) -> Served { status, content_type, body }`, path = URI path
  `/<book_id>/<rel path>` (URL: `book://localhost/<id>/<path>`). Percent-decode, reject `..`
  and absolute parts, canonicalize and check it is under `books/<id>/`; else 404.
- Content types: `.html/.htm/.xhtml` → `text/html; charset=utf-8`, `jpg/jpeg/png/gif/webp/svg`
  by extension. Add `Access-Control-Allow-Origin: *` (the dev server origin fetches it).
- Register in `lib.rs` with `register_asynchronous_uri_scheme_protocol("book", …)`; do the file
  read on `std::thread` / `tauri::async_runtime::spawn_blocking`, never on the main thread.

## C2. Library (`library.rs`)

- `Library::start(db_path, data_dir, on_change: impl Fn(Event) + Send + 'static)` starts **one**
  importer thread with its own SQLite connection and an `mpsc` channel of jobs:
  `ScanFolder(folder_id)`, `Import(folder_id, path)`, `Remove(path)`, `ScanAll`.
  `Event` = `LibraryChanged` | `ImportError { path, message }`.
- Scan: `walkdir` recursive, follow no links, skip hidden entries, files with extension `epub`
  (any case). Import each; then `mark_missing` rows of that folder whose file is gone. Emit one
  `LibraryChanged` per scan if anything changed.
- Watcher: `notify-debouncer-full`, 500 ms, recursive on each folder. Create/modify on `*.epub`
  → `Import`; remove → `Remove` (= `mark_missing`); rename → mark old missing + import new (hash re-point keeps the id).
  Emit `LibraryChanged` after each changed job.
- `add_folder(path)`: must exist and be a directory; canonicalize; reject if it equals, contains
  or is inside an existing folder (`Error::FolderOverlap`). Insert, watch, queue `ScanFolder`.
  `remove_folder(id)`: unwatch, `mark_missing` its books, delete the folder row (`folder_id` → NULL).
- On app start: open DB, start Library, watch all folders, queue `ScanAll`. Startup never waits
  for a scan (cold start < 500 ms).
- Original EPUBs are opened read-only, never written, moved or renamed.

## C3. Tauri wiring (`lib.rs`, `commands.rs`, capabilities)

- `.plugin(tauri_plugin_dialog::init())`; add `"dialog:default"` to
  `capabilities/default.json`.
- State: `AppState { db: Mutex<Connection>, data_dir: PathBuf, library: Library }`.
  Library events → `app.emit("library-changed", ())` / `app.emit("import-error", {path, message})`.
- Commands (serde `rename_all = "camelCase"`, all return `Result<T, Error>`; long work goes to
  the Library, commands only read/write small rows):

```rust
list_folders() -> Vec<Folder>                       // { id, path }
add_folder(path: String) -> Folder                  // UI gets path from the dialog plugin
remove_folder(id: i64) -> ()
list_books() -> Vec<BookSummary>
  // { id, title, author, publisher, path, coverUrl: Option<String>, wordCount,
  //   percent, chapterIdx: Option<i64>, addedAt, openedAt, finishedAt, missing: bool }
get_book(id: i64) -> BookDetail
  // BookSummary fields + chapters: Vec<ChapterInfo { idx, href, title, url, wordCount,
  //   linear, sections: Vec<Section { level, text, anchor, block, wordsBefore }> }>
get_toc(book_id: i64) -> Vec<TocEntry>              // { depth, label, chapterIdx, anchor }
get_progress(book_id: i64) -> Option<Progress>      // { chapterIdx, block, blockOffset, percent, updatedAt }
set_progress(book_id: i64, chapter_idx: i64, block: i64, block_offset: f64, percent: f64) -> ()
  // also sets books.opened_at
```

`url` / `coverUrl` are `book://localhost/<id>/<href>` / `…/cover.jpg`.

- `app/src/lib/api.ts`: TS types matching the above and one `invoke` wrapper per command, plus
  `onLibraryChanged(cb)` via `listen`. No UI changes.

## C4. Tests (`tests/library.rs` + timing)

- Temp data dir + temp folder: `add_folder`, copy the fixture EPUB into a **subfolder**,
  poll the DB (max 10 s) until the book row appears; overwrite with a changed fixture → same id,
  new `imported_at`; delete the file → row stays with `missing_at` set and `books/<id>/` kept; copy it back → same id,
  `missing_at` NULL; nested folder overlap is rejected.
- `protocol::serve`: chapter 200 + `text/html`, cover 200 + `image/jpeg`,
  `/<id>/../../library.sqlite` and unknown id → 404.
- Add the `SERVE` timing assert in `real_books.rs`.

## Batch C checks (final acceptance, all non-interactive)

```sh
cd app/src-tauri
cargo test
cargo test --release --test real_books -- --nocapture   # each IMPORT ≤ 3000 ms, SERVE ≤ 20 ms
cargo clippy --all-targets -- -D warnings
cd .. && pnpm build
pnpm tauri build --debug --bundles app                  # debug .app bundle builds
ls src-tauri/target/debug/bundle/macos/Lampwick.app
git status --short                                      # no *.epub, no files outside app/ changed
```

Manual check for the user later (not for the worker): run `pnpm tauri dev`, call
`add_folder` with the repo root from devtools, see 3 rows and covers; delete a copy and it is marked missing.

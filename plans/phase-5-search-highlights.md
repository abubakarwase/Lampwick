# Phase 5: Search and highlights (worker plan)

Repo root: `<repo>` (branch `phase-5-search-highlights`).
App code: `app/`. Master plan: `plans/readings-app-plan.md` (sections 3, 4 item 5, 5b "Highlights and notes",
"Search", 6). Phase 4 plan: `plans/phase-4-reader.md` (look values, position model, data contract).

**Look source.** The mocks (`design-mock/Reader.dc.html`, `design-mock/Main.dc.html`) show only: the Search
button in the reader bar, the Highlights tab with its empty state, the sidebar search input
("Search books and highlights") and the sidebar "Highlights" row. Everything else in this phase has no mock
(master plan: "designed in the same style, with the same tokens"). The values in "Look" below are the spec for
those parts. Where the mock shows something, the mock wins.

## Open questions (human decides; the worker uses the default until told otherwise)

**Decided (user, 2026-12-16): use the default for all questions below.** The user confirmed: CSS Custom Highlight API; yellow, blue, green and pink; ⌘K focuses the sidebar search; highlights that cannot be found are kept and marked "Passage not found". Questions 4 and 6–8 also use their defaults.

1. **How highlights are drawn.** Wrapping text in `<mark>` changes the chapter DOM (breaks "chapter HTML set
   once", shifts offsets, splits nodes). **Default: the CSS Custom Highlight API** (`CSS.highlights`,
   `new Highlight(...ranges)`, `::highlight(name)`): the chapter DOM is never changed. It needs WebKit from
   Safari 17.2 (macOS 14+). The user runs a current macOS. If `"highlights" in CSS` is false in the app, stop
   and report; do not build a `<mark>` fallback.
2. **Highlight colors** (no mock). **Default:** the values in "Look" (one fill per color, same in every theme,
   with alpha so sepia and dark still read well).
3. **⌘K "search across all books and highlights".** The master plan lists shadcn `Command` in a `Dialog`. That
   needs `cmdk` (new dep, entry chunk cost) and the mock shows a plain sidebar input. **Default:** ⌘K focuses
   the sidebar input. Typing keeps the current book filter and adds two result groups in the main area:
   "Highlights" and "In book text". No dialog, no new dep.
4. **Bookmarks in the Highlights tab** (Phase 4 put them there). **Default:** highlights first (book order),
   then a "Bookmarks" group label and the bookmark rows. The mock empty state shows only when both are empty.
5. **Highlight that cannot be found after re-normalization** (orphan). **Default:** keep it; it is not drawn;
   its row shows the muted line "Passage not found in this version of the book". Copy and delete still work;
   click opens its old chapter and block.
6. **Search query semantics.** **Default:** all words must match (AND), the last word is a prefix (`word*`),
   case and diacritics ignored (the FTS table already uses `unicode61 remove_diacritics 2`). No phrase or
   boolean syntax for the user.
7. **Copy with citation format.** **Default:**
   `“<text>”\n— <Book title>, <Author>. <Chapter title>` (author part left out when null; chapter part left out
   when null).
8. **Search results in a missing book.** **Default:** listed, greyed (`opacity-50`), with "File missing", and
   not clickable (the reader cannot open a missing book; Phase 3 rule).

## Decisions

- **Anchor model.** A highlight is `{chapter_idx, chapter_href, start_block, start_offset, end_block,
  end_offset, text}`. `start_block` / `end_block` are `data-b` values. An offset counts UTF-16 code units in the
  text of the **innermost** `[data-b]` element that holds the boundary, walking its text nodes in document
  order and **skipping text inside `button.rd-copy`** (the injected Copy button). `text` is the selected text
  built with the same walk (so it never contains "Copy").
- **Survives re-normalization (repair).** On every chapter render, each highlight of that chapter is resolved:
  1. Chapter: the chapter whose `href` equals `chapter_href`; else `chapter_idx` (if it still exists).
  2. Build the range from the stored blocks and offsets. If it builds and its text equals `text` (after
     collapsing whitespace with `/\s+/g → " "` and trim), draw it.
  3. Else search the whole chapter text for `text` (pure `findQuote`): every exact occurrence, then a
     whitespace-flexible match; take the one nearest to the old start. If found, convert back to block +
     offset, draw it, and save once with `reanchorHighlight` (also when the chapter index changed).
  4. Else it is an orphan (open question 5).
  A selection can only be inside one chapter (one chapter is in the DOM at a time).
- **Search.** The `fts` table already exists and is filled at import (one row per block: `text, book_id,
  chapter_idx, block`). No schema change for search. Rust builds the MATCH string (open question 6) and returns
  snippets made with `snippet(fts, 0, char(2), char(3), '…', 12)`. The UI splits on `\u0002`/`\u0003` and
  renders `<mark>` React nodes. **Never** `innerHTML`/`dangerouslySetInnerHTML` for snippets or highlight text.
- **Highlight search** (⌘K): `LIKE '%q%' ESCAPE '\'` on `highlights.text` and `highlights.note` (few rows; FTS
  not needed). Escape `%`, `_`, `\` in Rust.
- **Missing books keep highlights** (user decision): no code deletes highlights. `books.missing_at` is shown as
  "File missing" in the Highlights view and in search results.
- **Schema v2.** `schema.sql` gets `chapter_href TEXT` on `highlights` (fresh DBs). `db::migrate` becomes
  stepwise: `user_version == 0` → run `schema.sql`; `user_version == 1` →
  `ALTER TABLE highlights ADD COLUMN chapter_href TEXT;`. Then `user_version = 2`. `CURRENT_SCHEMA_VERSION = 2`.
- **Bundle.** The library Highlights view and the library search results are `React.lazy` chunks
  (`src/components/HighlightsView.tsx`, `src/components/SearchResults.tsx`). Reader code stays in the Reader
  chunk. Entry chunk stays < 150,000 B gzip (it was 135,814 B before this phase).

## Rules

- Do not commit, push or switch branches. Do not change `design-mock/`, `plans/`, `.gitignore`, `*.epub`.
- **No new npm or cargo deps.** No `cmdk`, no shadcn `command`/`dialog`/`textarea` add. Plain elements styled
  with Tailwind.
- Do not change the normalizer, the importer, the protocol or the watcher. Rust changes: `schema.sql`, `db.rs`,
  `commands.rs`, `lib.rs`, new tests.
- Performance rules (Phase 4) stay hard rules:
  - No `scroll` listeners, no `onScroll`, no `requestAnimationFrame` loops, no `setInterval`, no JS smooth
    scroll, no Google Fonts.
  - Chapter HTML is set once per chapter load (`innerHTML` in `ChapterView`). React never re-renders it, and
    **this phase never mutates the chapter DOM** (no `<mark>` wrapping, no `surroundContents`, no
    `splitText`). Highlights and search matches are `CSS.highlights` ranges only.
  - Layout reads (`getBoundingClientRect`, `caretRangeFromPoint`) only in user-action handlers (mouseup,
    keyup, click, key) and restore, never in an IO or render path.
  - No new `setTimeout`. Search runs on every input change with a request counter that drops stale responses
    (queries are < 50 ms; no debounce).
  - Selection is read on `mouseup` / `keyup` of the chapter container. No `selectionchange` listener.
- TS lib is ES2020: no `replaceAll`, no `Array.prototype.at`, no `Object.hasOwn`. `Highlight` and
  `CSS.highlights` types: if `tsc` lacks them, add a tiny `src/types/highlight.d.ts` declaration, no `any`
  casts spread through the code.
- Run the batches **in order, A → E**. After each batch run its checks and the **base checks** before the next
  one. Report in 300 words or less per batch: files changed, every check result (with numbers), anything skipped.

### Base checks (run after every batch)

```sh
cd <repo>/app
pnpm exec tsc --noEmit
pnpm build
gzip -c dist/assets/index-*.js | wc -c                 # startup (entry) JS gzip < 150000 bytes (report it)
gzip -c dist/assets/*.js | wc -c                       # total JS gzip: report only
(cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings)
! grep -rnE "addEventListener\(\"scroll\"|onScroll|setInterval|requestAnimationFrame|behavior: ?\"smooth\"" src
! grep -rnE "fonts\.googleapis|fonts\.gstatic" src index.html
! grep -rnE "replaceAll|selectionchange|surroundContents|splitText|dangerouslySetInnerHTML" src
grep -rn "innerHTML" src                               # only the existing chapter injection in ChapterView (report the lines)
grep -rn "setTimeout" src                              # only the Phase 4 save debounce and copy reset (report the lines)
```

## Data contract (Rust → `src/lib/api.ts`, camelCase)

```
Highlight { id, bookId, chapterIdx, chapterHref: string|null, startBlock, startOffset, endBlock, endOffset,
            text, color: "yellow"|"blue"|"green"|"pink", note: string|null, createdAt, updatedAt }
LibraryHighlight extends Highlight { bookTitle, bookAuthor: string|null, bookMissing: boolean,
            chapterTitle: string|null }
SearchHit { bookId, chapterIdx, block, snippet }            // snippet has \u0002 … \u0003 around matches
BookSearchHit extends SearchHit { bookTitle, bookMissing: boolean, chapterTitle: string|null }
GlobalSearch { highlights: LibraryHighlight[], hits: BookSearchHit[] }
```

Commands (all in `commands.rs`, registered in `lib.rs`):

| Command | Args | Returns | Notes |
|---|---|---|---|
| `list_highlights` | `book_id` | `Vec<Highlight>` | order `chapter_idx, start_block, start_offset, id` |
| `add_highlight` | `book_id, chapter_idx, start_block, start_offset, end_block, end_offset, text, color, note` | `Highlight` | `NotFound` when the chapter `(book_id, chapter_idx)` does not exist; `chapter_href` is read from `chapters`; error when `text` is empty, offsets < 0, end before start, or color not one of four |
| `update_highlight` | `id, color, note` | `Highlight` | sets both; empty or whitespace note → `NULL`; `updated_at = now`; `NotFound` if 0 rows |
| `reanchor_highlight` | `id, chapter_idx, start_block, start_offset, end_block, end_offset` | `()` | also refreshes `chapter_href` from `chapters`; does not touch `updated_at` |
| `delete_highlight` | `id` | `()` | Ok when the row is gone |
| `list_all_highlights` | none | `Vec<LibraryHighlight>` | join `books` (+ `LEFT JOIN chapters` for the title); order books by `MAX(h.created_at)` desc, then position in book |
| `search_book` | `book_id, query` | `Vec<SearchHit>` | `fts MATCH ?1 AND book_id = ?2`, order `chapter_idx, block`, `LIMIT 300`; empty query → `[]` |
| `search_all` | `query` | `GlobalSearch` | hits: `ORDER BY rank LIMIT 60`, joined to books and chapters; highlights: LIKE on text and note, `LIMIT 30`, newest first |

`pub fn fts_query(input: &str) -> Option<String>` (pure, in `db.rs`): split on whitespace; in each token keep
only alphanumeric chars (Unicode) plus `'` and `-` inside words; drop empty tokens; wrap each in double quotes;
add `*` after the last one. `"rust  async"` → `"rust" "async"*`. `"\"; DROP"` → `"DROP"*`. `"  "` → `None`.
A MATCH syntax error must never reach the user: map it to an empty result.

## Look

Tokens from the mocks: text `#1A1B1F`, body `#2B2D33`/`#3A3C42`, muted `#5E6066`, border `#E7E7EA`, input border
`#E1E1E5`, hover `#F0F0F2`, teal `#0F766E`, teal text `#0B4F4A`, teal tint `#E6F2F0`, panel bg `#FAFAFB`. Inter
for UI, Literata for quoted book text. Reader parts use the Phase 4 theme variables (`--rd-surface`,
`--rd-border`, `--rd-text`, `--rd-muted`) so sepia and dark work.

**Highlight colors** (`src/styles/reader.css`, outside `.rd-chapter` because `::highlight` is global):

| Color | Swatch (solid) | `::highlight(hl-<color>)` background |
|---|---|---|
| yellow | `#F2C94C` | `rgba(242, 201, 76, 0.42)` |
| blue | `#5B9BF0` | `rgba(91, 155, 240, 0.30)` |
| green | `#5CC48A` | `rgba(92, 196, 138, 0.32)` |
| pink | `#EE7FB5` | `rgba(238, 127, 181, 0.32)` |

- `::highlight(hl-note)`: `text-decoration: underline dotted 1.5px; text-underline-offset: 3px;` (a second
  registry entry holding the ranges of highlights with a note; best effort, nothing else depends on it).
- `::highlight(rd-search)`: `background-color: rgba(15, 118, 110, 0.16)`.
  `::highlight(rd-search-current)`: `background-color: rgba(15, 118, 110, 0.34)`.

**Selection popover** (`components/reader/HighlightPopover.tsx`). Rendered inside the scroll content
(`position: absolute` in the article wrapper, which gets `position: relative`), so it moves with the text and
needs no scroll listener. Placed 8px above the selection's first line, centered on it (one
`getBoundingClientRect` on mouseup, converted with the wrapper's rect), clamped inside the wrapper; below the
last line if there is no room above.
- Box: bg `var(--rd-surface)`, 1px border `var(--rd-border)`, radius 10, shadow `0 8px 24px rgba(0,0,0,0.12)`,
  padding 6, flex, center, gap 4, Inter. `role="toolbar"`, `aria-label="Highlight"`.
- Four swatch buttons 28×28, radius 14, transparent, each with an inner 18px circle in the swatch color.
  `aria-label="Yellow highlight"` etc. Selected color (editing): inner circle gets a 2px `#0F766E` ring
  (`box-shadow: 0 0 0 2px var(--rd-surface), 0 0 0 4px #0F766E`), `aria-pressed="true"`.
- Divider: 1px × 20px `var(--rd-border)`, margin `0 4px`.
- Icon buttons 32×28, radius 6, `#3A3C42` (`var(--rd-text)`), hover `#F0F0F2`, svg 16 stroke 1.8:
  "Add note" / "Edit note" (pencil), "Copy with citation" (copy), and for an existing highlight
  "Delete highlight" (trash).
- Note editor (opens under the toolbar in the same box, column gap 8, width 280): `textarea` min-h 72,
  padding `8px 10px`, radius 8, 1px border `#E1E1E5`, focus border teal, no outline ring, Inter 13px lh 1.5,
  bg `var(--rd-bg)`, color `var(--rd-text)`, placeholder "Add a note". Row right-aligned gap 8: "Cancel"
  (text button 13px/500 muted, h 28, padding `0 10px`, radius 6) and "Save" (h 28, padding `0 12px`, radius 6,
  bg teal, white, 13px/500). ⌘Enter saves, Escape cancels.
- Closes on: Escape, a click outside it, a chapter change, after Copy, after Delete.

**Highlights tab rows** (`BookPanel.tsx`, list area as in Phase 4). Each highlight: a `button`, column gap 6,
padding `10px 10px 10px 14px`, radius 8, hover `#F0F0F2`, `position: relative`, left bar 3px × full height in
the swatch color (radius 2, `left: 4px`, inset 8px top/bottom). Quote: Literata 14px lh 1.5 `var(--rd-text)`,
3-line clamp. Note (if any): Inter 13px lh 1.5 `var(--rd-muted)`, 3-line clamp, with a 12px pencil svg before
it. Meta: 12px muted, chapter title (truncate). Orphan: extra 12px muted italic line (open question 5).
Group label "Bookmarks" before bookmark rows: 11px/600 uppercase tracking 0.06em muted, padding `12px 10px 6px`.
Empty state: exactly the mock text when there are no highlights and no bookmarks.

**Search in book** (reader). Opened by the Search button (now enabled, `aria-pressed` when open) and ⌘F.
It shows in the right panel (opens the panel if closed) in place of the header + tabs + list:
- Top: padding `16px 16px 12px`, bottom border. Input row exactly like the mock's sidebar search: flex, center,
  gap 8, h 36, padding `0 10px`, 1px border `#E1E1E5`, radius 8, bg white (`var(--rd-bg)` in themes), muted
  search svg 16, `input type="search"` 13px, placeholder "Search in this book", autofocus. Then a 32×32 close
  button "×" (`aria-label="Close search"`). Below the row: 12px muted status: "N results" / "No results" /
  "Results are limited to the first 300" when 300 come back.
- Results (`flex-1 min-h-0 overflow-y-auto`, padding `8px 12px 20px`): grouped by chapter. Group label 11px/600
  uppercase tracking 0.06em muted, padding `12px 10px 6px`, the chapter title (fallback `Chapter N`). Row
  `button`: padding `8px 10px`, radius 8, hover `#F0F0F2`, Literata 14px lh 1.5 `var(--rd-text)`, 3-line clamp,
  `<mark>` = bg `#E6F2F0`, color `#0B4F4A`, 600, radius 3, padding `0 1px`. The active result row has bg `#E6F2F0`.
- Escape or close returns to the book panel (same tab as before).

**Library Highlights view** (`src/components/HighlightsView.tsx`, lazy). Replaces today's placeholder in
`LibraryView` for `filter === "highlights"`. Keep the existing header ("Highlights" / "Highlights from all your
books"). Content: one section per book, gap 28. Section header row gap 12: generated or real cover 32×46 (reuse
`BookCover`), title 15px/600 `#1A1B1F`, under it 13px muted author · "N highlights", and a "File missing" pill
(12px, `#5E6066`, bg `#F0F0F2`, radius 999, padding `2px 8px`) when missing. Rows below (margin-left 44): same
row style as the reader's Highlights tab but on white with a 1px `#E7E7EA` border, radius 10, bg white,
padding `12px 14px 12px 18px`, gap 6, cards gap 8. Row actions on hover (right top, 28×28 icon buttons):
Copy with citation, Delete (`aria-label`s as in the popover). Click a row (book not missing) → open the reader at
that highlight. Missing book rows: `cursor-default`, not clickable, actions still work. Empty state: keep the
current text "No highlights yet. Select text in a book to add one."

**Library search results** (`src/components/SearchResults.tsx`, lazy). Shown below the book grid when the
trimmed sidebar query has ≥ 2 chars. Two groups, each with a section title in the same style as the
"All books" grid title: "Highlights" (rows like the Highlights view rows, with the book title in the meta line)
and "In book text" (rows: 13px muted book title · chapter title, then the snippet Literata 14px with `<mark>` as
in reader search). Groups with no rows are hidden. Click a text hit → open the reader at `chapterIdx` + `block`
with that query highlighted.

## Files

| File | What |
|---|---|
| `src-tauri/src/schema.sql`, `src-tauri/src/db.rs` | `chapter_href`, v2 migration, highlight CRUD, `fts_query`, search |
| `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` | 8 commands |
| `src-tauri/tests/highlights.rs`, `src-tauri/tests/search.rs` | Tests |
| `src/lib/api.ts` | Types + 8 functions |
| `src/lib/highlights.ts` | **Pure** helpers (only `import type`): `collapseWs`, `findQuote`, `splitSnippet`, `citation`, `sortHighlights`, `COLORS` |
| `src/components/reader/highlightDom.ts` | DOM helpers (TreeWalker, ranges, `CSS.highlights`) |
| `src/components/reader/HighlightPopover.tsx` | Selection / edit popover |
| `src/components/reader/SearchPanel.tsx` | Search in book |
| `src/components/reader/{Reader,ChapterView,BookPanel,ReaderTopBar}.tsx` | Wiring |
| `src/styles/reader.css` | `::highlight` rules, popover anchor (`position: relative` on the wrapper) |
| `src/components/HighlightsView.tsx`, `src/components/SearchResults.tsx` | Library (lazy) |
| `src/components/{LibraryView,Sidebar}.tsx`, `src/App.tsx` | ⌘K, results, route with an open target |

## Pure helpers (`src/lib/highlights.ts`)

- `COLORS = ["yellow","blue","green","pink"] as const`, `SWATCH: Record<Color,string>` (table above).
- `collapseWs(s)` = `s.replace(/\s+/g, " ").trim()`.
- `findQuote(full, quote, near)` → `{ start, end } | null`. Empty quote → null. First every exact `indexOf`
  occurrence; if none, a RegExp of the escaped words of `collapseWs(quote)` joined by `\s+`, global, every match.
  Return the match whose `start` is nearest to `near` (ties: the earlier one).
- `splitSnippet(s)` → `Array<{ text: string; hit: boolean }>` from `\u0002…\u0003` markers; drops empty parts.
- `citation(text, bookTitle, author, chapterTitle)` → open question 7 format.
- `sortHighlights(list)` by `chapterIdx, startBlock, startOffset, id`.

## DOM helpers (`src/components/reader/highlightDom.ts`)

- `textNodes(root)`: TreeWalker `SHOW_TEXT`, rejecting nodes inside `button.rd-copy`.
- `boundaryToPoint(container, node, offset)` → `{ block: number; offset: number } | null`: normalize an element
  boundary to a text position (child at `offset` → its first text node at 0; past the end → the previous text
  node at its end), find the innermost `[data-b]` ancestor inside `container`, count its `textNodes` lengths
  before the node + local offset.
- `pointToBoundary(container, block, offset, side: "start"|"end")` → `{ node: Text; offset } | null`
  (`container.querySelector('[data-b="n"]')`; at a node edge, `start` prefers the next node, `end` the current).
- `rangeText(range, container)`: concatenation of the `textNodes` parts inside the range (no copy-button text).
- `selectionAnchor(container)`: from `window.getSelection()`; null when collapsed, when either end is outside
  `container .rd-chapter`, or when the text is whitespace only. Returns blocks, offsets, text, and the range.
- `resolveHighlight(container, h)` → `{ range, moved?: Anchor } | null` (repair steps 2–3 of "Decisions";
  for step 3 build the chapter text from `textNodes(container)` with each node's global start, use
  `findQuote(full, h.text, globalStartOf(h.startBlock))`, map back with `boundaryToPoint`).
- `paintHighlights(entries: Array<{ id, color, hasNote, range }>)`: set `CSS.highlights` entries `hl-yellow`,
  `hl-blue`, `hl-green`, `hl-pink`, `hl-note` (replace, never append to old ones). `clearHighlights()` deletes them.
- `paintSearch(container, query, currentBlock)`: for each query word (same split as Rust, no prefix logic needed
  beyond "word starts with"), case-insensitive matches in `textNodes` → ranges; ranges inside
  `[data-b="currentBlock"]` go to `rd-search-current`, the rest to `rd-search`. Cap at 2000 ranges.
  `clearSearch()`.
- `hitTest(x, y, entries)` → id | null: `document.caretRangeFromPoint(x, y)`, then the first entry whose
  `range.isPointInRange(node, offset)`.

## Batches (run in order; each one builds and passes the base checks on its own)

### Batch A: Rust highlights and search (6 items)

1. `schema.sql`: add `chapter_href TEXT` to `highlights` (after `chapter_idx`). `db.rs`: stepwise `migrate`
   and `CURRENT_SCHEMA_VERSION = 2` (see "Decisions").
2. `db.rs`: `Highlight`, `LibraryHighlight`, `SearchHit`, `BookSearchHit`, `GlobalSearch` structs
   (`Serialize`, camelCase) and the functions behind the 8 commands, plus `fts_query`. Validation errors use the
   existing `error.rs` variants (add one `Invalid(String)` variant only if none fits).
3. `commands.rs` wrappers in the existing style; register all 8 in `lib.rs`.
4. `tests/highlights.rs`: add → list order → update (color, note, empty note → None) → reanchor → delete;
   add on unknown chapter → error; bad color → error; `chapter_href` filled from `chapters`; a book marked
   missing (`db::mark_book_missing`) still returns its highlights from `list_all_highlights` with
   `book_missing == true`; migration: create a DB with the v1 `highlights` table (no `chapter_href`) and
   `PRAGMA user_version = 1`, call `db::migrate`, then `add_highlight` works and `user_version` is 2.
5. `tests/search.rs` (use the fixture EPUB the way `tests/fixture.rs` imports it): `fts_query` cases from the
   data contract; `search_book` finds `note` with a snippet containing `\u{2}` and `\u{3}`; a query of only
   punctuation → empty, no error; `search_all` returns hits with `book_title` and highlights matched by note;
   each call `< 50 ms` (`Instant`). If `tests/real_books.rs` already imports the real books when present, add
   the same timing assert for `search_all("system")` there, skipped the same way when the books are absent.
6. `api.ts`: types + `listHighlights`, `addHighlight`, `updateHighlight`, `reanchorHighlight`,
   `deleteHighlight`, `listAllHighlights`, `searchBook`, `searchAll` (camelCase args).
   Checks: base checks; `cargo test --test highlights --test search` (≥ 10 tests);
   `grep -cE "list_highlights|add_highlight|update_highlight|reanchor_highlight|delete_highlight|list_all_highlights|search_book|search_all" src-tauri/src/lib.rs`
   = 8; `grep -n "CURRENT_SCHEMA_VERSION: i64 = 2" src-tauri/src/db.rs`.

### Batch B: Helpers, colors and painting (5 items)

1. `src/lib/highlights.ts` (pure).
2. `src/components/reader/highlightDom.ts`. Add `src/types/highlight.d.ts` only if `tsc` needs it.
3. `reader.css`: the `::highlight` rules and swatch values from "Look"; the article wrapper gets
   `position: relative`.
4. `Reader.tsx`: load `listHighlights(id)` with the other open calls. `ChapterView` gets `highlights` (for the
   current chapter) and an `onReanchor(id, anchor)` callback. In a layout effect that runs after the injection
   effect, keyed on `[chapter, highlights]`: resolve each, paint, call `onReanchor` for moved ones (Reader
   calls `reanchorHighlight` and updates local state). `clearHighlights()` on chapter change and unmount.
   Dev only: `console.debug("highlights painted", n, "in", ms)`.
5. Checks: base checks, plus
   ```sh
   node --input-type=module -e '
   import * as H from "./src/lib/highlights.ts";
   const eq=(a,e,m)=>{if(JSON.stringify(a)!==JSON.stringify(e)){console.error("FAIL",m,a);process.exit(1)}};
   eq(H.collapseWs("  a \n\t b "),"a b","ws");
   eq(H.findQuote("ab cd ab cd","ab",7),{start:6,end:8},"nearest");
   eq(H.findQuote("ab cd ab cd","ab",0),{start:0,end:2},"first");
   eq(H.findQuote("foo\n  bar baz","foo bar",0),{start:0,end:9},"ws flex");
   eq(H.findQuote("abc","zzz",0),null,"miss"); eq(H.findQuote("abc","",0),null,"empty");
   eq(H.splitSnippet("x \u0002hit\u0003 y"),[{text:"x ",hit:false},{text:"hit",hit:true},{text:" y",hit:false}],"snip");
   eq(H.citation("Q","T",null,"C"),"\u201cQ\u201d\n\u2014 T. C","cite no author");
   eq(H.citation("Q","T","A",null),"\u201cQ\u201d\n\u2014 T, A","cite no chapter");
   console.log("highlight helpers OK");'
   grep -rn "CSS.highlights" src/components/reader/highlightDom.ts
   grep -rnE "::highlight\(hl-(yellow|blue|green|pink)\)" src/styles/reader.css | wc -l   # 4
   grep -rn "caretRangeFromPoint" src/components/reader/highlightDom.ts
   ```
   Manual (dev): insert one highlight row with SQL for a book, open it: the passage is drawn; change one
   character of the stored `start_offset` and reopen: it is repaired and the DB row is updated.

### Batch C: Select, edit, notes, copy, Highlights tab (6 items)

1. `ChapterView`: `onMouseUp` and `onKeyUp` (Shift + arrow keys) on the container call
   `selectionAnchor`; if there is one, pass it up (`onSelect(anchor, rect)`; one `getBoundingClientRect` on the
   range). In the existing delegated click handler: when the selection is collapsed, `hitTest` the painted
   highlights → `onHighlightClick(id, rect)`. Links, footnotes, images and Copy keep their current behavior.
2. `HighlightPopover.tsx` with the look above. New selection: a swatch click → `addHighlight` (the selection is
   then cleared with `removeAllRanges()`); "Add note" opens the editor and Save creates the highlight with the
   last used color (default yellow, kept in `useReaderSettings` as `hlColor`, sanitized) and the note.
   Existing highlight: swatch → `updateHighlight`, note edit → `updateHighlight`, Delete → `deleteHighlight`.
   Update local state from results (no refetch); repaint.
3. Copy with citation: `navigator.clipboard.writeText(citation(...))`, then close the popover (no timer).
4. Keyboard: the Reader `keydown` handler ignores keys while the popover is open, except Escape (closes it).
   Typing in the textarea is already ignored (textarea target).
5. `BookPanel.tsx` Highlights tab: highlight rows (sorted with `sortHighlights`), then the "Bookmarks" group,
   then the empty state when both are empty. Click a row → history push + `goTo(chapterIdx, { block:
   startBlock })` and, after render, `scrollIntoView({ block: "center" })` on the highlight's start block.
   Orphans: see open question 5.
6. Checks: base checks, plus
   `grep -rn "addHighlight\|updateHighlight\|deleteHighlight" src/components/reader`;
   `grep -rn "onMouseUp" src/components/reader/ChapterView.tsx`;
   `grep -rF "No highlights in this book yet." src/components/reader/BookPanel.tsx`;
   `grep -rF 'role="toolbar"' src/components/reader/HighlightPopover.tsx`;
   `grep -rn "writeText" src/components/reader/HighlightPopover.tsx src/components/reader/Reader.tsx`.

### Batch D: Search in book (5 items)

1. `ReaderTopBar`: Search button enabled (remove `disabled` and the "later version" title),
   `aria-pressed={searchOpen}`. `Reader` keydown: ⌘F opens search and focuses the input (preventDefault);
   Escape closes it.
2. `SearchPanel.tsx`: input → `searchBook(bookId, q)` on every change with a request counter; group hits by
   `chapterIdx` in order; snippets through `splitSnippet` → `<mark>`. Status line as in "Look".
3. Click a hit → history push + `goTo(chapterIdx, { block })` (the block scrolls to the top as today) and
   remember `{ query, block }` as the active hit. After each chapter render (and when the query changes while
   open), `paintSearch(container, query, activeBlock)`. `clearSearch()` when the panel closes, the query is
   empty, or the reader unmounts.
4. The book panel and the search panel share the 340px `aside`; search does not unmount the book panel state
   (the selected tab stays).
5. Checks: base checks, plus
   `! grep -rn "Search comes in a later version" src`;
   `grep -rn "searchBook" src/components/reader/SearchPanel.tsx`;
   `grep -rn "splitSnippet" src/components/reader/SearchPanel.tsx`;
   `grep -rnE "\"f\"|KeyF" src/components/reader/Reader.tsx`;
   `grep -rn "paintSearch\|clearSearch" src/components/reader`.

### Batch E: Library Highlights view, ⌘K search, open at target (6 items)

1. `App.tsx`: `Route = { name: "library" } | { name: "reader"; bookId; at?: { chapterIdx: number; block:
   number; query?: string } }`. `Reader` gets the optional `at` prop. On open, `at` wins over saved progress
   (scroll to that block; if `query` is set, open the search panel with it and paint). Existing callers pass no
   `at`.
2. `HighlightsView.tsx` (lazy, `Suspense` fallback `null`) with the look above, from `listAllHighlights()`.
   Refetch on mount and on the existing `library-changed` event while mounted. Copy and Delete update local
   state. Click → `onOpen(bookId, { chapterIdx, block: startBlock })`.
3. `Sidebar.tsx`: one `keydown` listener on `window` while the library is shown: ⌘K focuses and selects the
   search input (preventDefault). Escape in the input clears it.
4. `SearchResults.tsx` (lazy): `searchAll(q)` on every query change (≥ 2 chars, request counter), groups as in
   "Look". `LibraryView` renders it under the grid when the query qualifies (also when the book list is empty).
5. Missing books: rows show "File missing" and are not clickable (open question 8).
6. Final checks: base checks, every check from batches A–D again, plus
   `grep -rn "lazy(" src/App.tsx src/components/LibraryView.tsx` (Reader, HighlightsView, SearchResults);
   `ls dist/assets/HighlightsView-*.js dist/assets/SearchResults-*.js`;
   `grep -rnE "metaKey.*\"k\"|KeyK" src/components/Sidebar.tsx`;
   `grep -rn "listAllHighlights" src/components/HighlightsView.tsx`;
   `git status --short` (changes only under `app/src`, `app/src-tauri/src`, `app/src-tauri/tests`);
   `pnpm tauri build --debug --bundles app` builds.

## User check (not for the reviewer)

`pnpm tauri dev`, then:
1. Select a sentence → popover above it → Yellow: it stays drawn. Select across two paragraphs → Blue.
   Click a highlight → change to Pink, add a note, Save. Copy with citation and paste it somewhere.
2. Quit and reopen the app: every highlight is still drawn in the same place. Highlights tab lists them;
   clicking one jumps there.
3. Re-normalize a book (delete its folder under `~/Library/Application Support/com.abubakarwase.lampwick/books/<id>/`
   or touch the EPUB so it re-imports): the highlights are still drawn on the same words.
4. Move an EPUB out of the readings folder: the library Highlights view still lists its highlights with
   "File missing". Move it back: they open again.
5. Search button / ⌘F: type a word → results grouped by chapter in < 50 ms (dev console timing). Click one →
   the chapter opens at it and every match is tinted, the clicked one darker.
6. Library: ⌘K → type a word → "Highlights" and "In book text" groups. Click a text hit → reader opens there
   with the match tinted.
7. Sepia and dark themes: highlight colors, popover and search panel read well.
8. Scroll a long chapter with 20+ highlights: no stutter; CPU back to ~0% when idle.

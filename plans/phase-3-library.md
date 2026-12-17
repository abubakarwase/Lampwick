# Phase 3: Library screen (worker plan)

Repo root: `<repo>` (branch `phase-3-library`).
App code: `app/`. Master plan: `plans/readings-app-plan.md` (sections 1, 2, 4, 5a, 6).
**Look source of truth: `design-mock/Main.dc.html`.** Every value below comes from its inline styles.
If this plan and the mock disagree, the mock wins.

## Rules

- Do not commit, push or switch branches. Do not change `design-mock/`, `plans/`, `.gitignore`, `*.epub`.
- Frontend only. **No Rust changes** (every command needed already exists in `src-tauri/src/commands.rs`).
  If you find a hard blocker that needs Rust, stop and report it instead of changing Rust.
- No drag-and-drop anywhere (no `onDrop`, `onDragOver`, no "Drop" copy). No remote fonts or URLs.
- No router library, no state library, no test framework, no new npm deps except what `shadcn add` pulls in.
- Smallest code that meets the plan. No features from Phase 4/5 (reader, FTS search, highlights data).
- Report in 300 words or less: files changed, result of every acceptance check (with numbers), anything skipped.

## Data contract (from `app/src/lib/api.ts`, do not change it)

- `listFolders()`, `addFolder(path)`, `removeFolder(id)`, `listBooks()`, `getBook(id)`, `onLibraryChanged(cb)`.
- `BookSummary`: times are **unix seconds**; `percent` is **0–100** (convention for this app; clamp to 0–100);
  `coverUrl` is `book://localhost/<id>/cover.jpg` or `null`; `missing: true` = file gone (decision: never deleted).
- Native APIs: `open({ directory: true, multiple: false })` and `ask(...)` from `@tauri-apps/plugin-dialog`
  (`dialog:default` is granted); `revealItemInDir(path)` from `@tauri-apps/plugin-opener` (`opener:default`
  includes it); `homeDir()` from `@tauri-apps/api/path`.

## Files

| File | What |
|---|---|
| `src/lib/library.ts` | **Pure** helpers, no runtime imports (only `import type` from `./api`), no enums: `bookStatus`, `statusLabel`, `counts`, `filterBooks`, `sortBooks`, `continueList`, `coverColor`, `surnames`, `timeLeft`, `lastRead`, `tildePath`, `folderName`. |
| `src/hooks/useLibrary.ts` | Loads folders + books, refetches on `library-changed`. |
| `src/App.tsx` | Title bar + route state: `null` (loading) → `Setup` (no folders) → `Library` / `ReaderPlaceholder`. |
| `src/components/TitleBar.tsx` | Move the existing 38px bar out of `App.tsx` unchanged. |
| `src/components/Setup.tsx` | First-launch folder picker. |
| `src/components/Sidebar.tsx` | Search, filters with counts, Source folder cards, add/remove folder. |
| `src/components/LibraryView.tsx` | Header, Sort, view toggle, Show in Finder, sections, hint box, empty states. |
| `src/components/ContinueReading.tsx` | 1 large + up to 2 small cards. |
| `src/components/BookCover.tsx` | Real cover (`coverUrl`) or generated cover; 3 sizes. |
| `src/components/BookGrid.tsx` | Grid view and list view; memoized `BookTile` / `BookRow`. |
| `src/components/ReaderPlaceholder.tsx` | "‹ Library" back + book title + "The reader comes in Phase 4." |
| `src/components/ui/{select,toggle-group,progress}.tsx` | `pnpm exec shadcn add select toggle-group progress` in `app/`, then restyle. |

Use plain markup (not shadcn `Card` / `Sidebar`): their default padding, radius and shadows differ from the
mock and would all need overrides; the mock's cards are one `div` each.

## Pure helpers (`src/lib/library.ts`)

- `bookStatus(b)`: `"missing"` if `b.missing`; `"finished"` if `finishedAt != null || percent >= 100`;
  `"not-started"` if `percent <= 0`; else `"reading"`.
- `statusLabel(b)`: Missing / Finished / Not started / `${Math.round(percent)}%`.
- `counts(books)` → `{ all, reading, finished, notStarted }`. `all` = all books including missing;
  the other three exclude missing books.
- `filterBooks(books, filter, query)`: filter `"all" | "reading" | "finished" | "not-started"`;
  query = case-insensitive substring of title or author (trimmed; empty = no filter).
- `sortBooks(books, sort)`: `"recent"` = `(openedAt ?? addedAt)` desc, then id desc; `"title"` / `"author"` =
  `localeCompare(…, undefined, { sensitivity: "base" })` asc (null author last); `"added"` = `addedAt` desc. Never mutate the input.
- `continueList(books)`: status `"reading"`, sorted by `openedAt ?? addedAt` desc, first 3.
- `coverColor(id)`: `PALETTE[id % 6]`, `PALETTE = ["#1F3A5F","#7A3E2E","#2F5D50","#4B3F72","#7A5C12","#2B2D33"]` (mock order).
- `surnames(author)`: split on `,` / `&` / ` and `, last word of each, joined `" · "`
  ("Shreya Shankar, Hamel Husain" → "Shankar · Husain"). Null → "".
- `timeLeft(b)`: minutes = `wordCount * (1 - percent/100) / 230`; `< 60` → `about N min left` (min 1);
  else hours = round(min/60): `about 1 hour left` / `about N hours left`.
- `lastRead(openedAt, now)`: same calendar day → `Last read today`; previous day → `Last read yesterday`;
  < 7 days → `Last read N days ago`; else `Last read on 12 Dec` (`toLocaleDateString(undefined,{day:"numeric",month:"short"})`).
- `tildePath(path, home)`: replace leading `home` with `~`. `folderName(path)`: last segment.

## Data flow (`useLibrary`)

```
mount → Promise.all([listFolders(), listBooks(), homeDir()]) → state { folders, books, home }
onLibraryChanged → refresh() (if a refresh is in flight, set a "dirty" flag and run once more after it)
add/remove folder → call API, then refresh()
unmount → unlisten (store the promise; call its result in cleanup; StrictMode-safe)
```

- `folders === null` while loading: render only the title bar and an empty white body (no Setup flash).
- No polling, no timers. `onImportError` is not used in this phase.
- Continue-reading chapter titles: for the ≤ 3 books in `continueList`, call `getBook(id)` and use
  `chapters[chapterIdx].title`; cache in a `Map` keyed `${id}:${chapterIdx}`; fallback `Chapter ${chapterIdx + 1}`.
  Do not call `getBook` for any other book.

## Routing (`App.tsx`)

`const [route, setRoute] = useState<{ name: "library" } | { name: "reader"; bookId: number }>`.
Opening a book (tile, row, small card, Resume) sets `{ name: "reader", bookId }`. Missing books never open.
`ReaderPlaceholder` keeps the title bar, shows a 52px bar with a "‹ Library" text button (teal `#0F766E`, 13px, 500)
and the book title, and the body text "The reader comes in Phase 4." in muted color. Back sets `{ name: "library" }`.
Library UI state (filter, query, sort, view) lives in `App` so it survives going to the reader and back.

## Exact look (values from `Main.dc.html`)

Global: Inter, 14px, text `#1A1B1F`, muted `#5E6066`, body `#2B2D33`, borders `#E7E7EA` (cards, bars) and
`#E1E1E5` (inputs, buttons), teal `#0F766E` (hover `#0B5A54`), track `#ECECEF`. Use the existing theme tokens
in `src/index.css` where they equal these values; use arbitrary values (`bg-[#ECECEF]`) for the rest.
Do not add shadows, focus rings or transitions that the mock does not have, except a visible
`focus-visible` outline for keyboard users (2px `#0F766E`, offset 2px).

### Title bar (existing, keep)
38px, `#F7F7F8`, bottom border `#E7E7EA`, "Lampwick" centered 13px/600 `#3A3C42`, `data-tauri-drag-region`.
Native traffic lights (overlay) replace the mock's drawn dots: do not draw dots.

### Layout below the title bar
Row: sidebar **232px fixed** + main `flex-1 min-w-0`. Sidebar and main scroll independently
(`overflow-y-auto` each); the window itself never scrolls.

### Sidebar (`nav aria-label="Library sections"`)
- Box: bg `#F7F7F8`, right border `#E7E7EA`, padding `16px 12px`, column, gap 20px.
- Search `label`: flex, gap 8, height 36, padding `0 10px`, border `#E1E1E5`, radius 8, bg white, color `#5E6066`;
  magnifier svg 16px stroke 1.8 (copy the path from the mock); sr-only "Search books";
  `input type="search"` placeholder **"Search books and highlights"**, no border/outline, transparent, 13px, `#1A1B1F`, w-full.
- Filters group: column, gap 2. Label "LIBRARY": 11px/600, tracking 0.06em, uppercase, `#5E6066`, padding `0 10px 6px`.
  Each item is a `button` (text-left, w-full): flex, center, gap 10, min-height 36, padding `0 10px`, radius 8, 14px.
  - Active: bg `#E6F2F0`, color `#0B4F4A`, weight 600; its count weight 500, same color.
  - Inactive: color `#2B2D33`, weight 400; count color `#5E6066`. Hover (inactive only): bg `#F0F0F2`.
  - Icons 17px stroke 1.8, copy the 5 svg paths from the mock in order.
  - Rows: All books (`all`), Currently reading (`reading`), Finished (`finished`), Not started (`notStarted`),
    Highlights (no count, as in the mock). Label in `span.flex-1`, count after it.
  - `aria-current="page"` on the active row.
- Source folder group: column, gap 8. Label "SOURCE FOLDER" (same label style, padding `0 10px`).
  - One card per folder: margin `0 4px`, padding 12, border `#E1E1E5`, radius 10, bg white, column, gap 8, `relative`.
    Row 1: folder svg 17px + `folderName(path)`, weight 600, gap 8. Row 2: `tildePath`, 12px, `#5E6066`,
    line-height 1.45, `break-all`. Row 3: 12px `#2B5A3A`, gap 6, dot 7×7 round `#2E9E5B`, "Watching for new EPUBs".
  - Remove control (not in the mock, so hidden until hover/focus): 20×20 button top-right (top 8, right 8),
    `×` 14px `#5E6066`, `opacity-0 group-hover:opacity-100 focus-visible:opacity-100`, `aria-label="Remove folder"`.
    Click → `ask("Remove this folder from Lampwick? The EPUB files stay in Finder.", { title: "Remove folder", kind: "warning" })`
    → `removeFolder(id)` → refresh. When the last folder is removed, the app shows Setup.
  - "+ Add another folder" button: margin `0 4px`, min-height 36, border 1px **dashed** `#C9C9CF`, radius 8,
    transparent, 13px, `#3A3C42`. Click → `open({ directory: true, multiple: false })` → if a string, `addFolder` → refresh.
    Errors (e.g. folder overlap) show as one line under the button: 12px `#C2410C`, cleared on the next click.

### Main (`main`)
Padding `28px 40px 40px`, column, gap 32.

**Header**: flex-wrap, `items-end`, `justify-between`, gap 16.
- Left column gap 6: `h1` "Library" 28px/600, letter-spacing -0.01em, margin 0;
  `p` muted 14px: `"{n} EPUBs found in your readings folder"` (n = non-missing books; "1 EPUB";
  with 2+ folders say "readings folders").
- Right: flex-wrap, center, gap 10.
  - Sort: `label` flex center gap 8, 13px `#5E6066`, text "Sort", then shadcn `Select` with items
    Recently opened / Title / Author / Date added. Trigger: height 36, padding `0 10px`, border `#E1E1E5`, radius 8,
    bg white, 13px `#1A1B1F`, no shadow, no ring except focus-visible; width fits content. Popup: white, border `#E1E1E5`, radius 8, 13px.
  - View: shadcn `ToggleGroup` (single, `aria-label="View"`): wrapper border `#E1E1E5`, radius 8, overflow hidden, no gap.
    Two items 40×36, no radius, icon 16px stroke 1.8 (copy grid and list svgs). On: bg `#F0F0F2`, `#1A1B1F`.
    Off: bg white, `#5E6066`. Second item has left border `#E1E1E5`. Labels "Grid view" / "List view".
  - "Show in Finder": existing `Button` restyled: height 36, padding `0 14px`, border `#E1E1E5`, radius 8, white, 13px/500, `#1A1B1F`.
    Click → `revealItemInDir(folders[0].path)`.

**Continue reading** (`section aria-labelledby`, column gap 14; `h2` 15px/600 margin 0). Shown only when
filter = all, query empty, and `continueList` is not empty. Row: flex-wrap gap 16.
- Large card (book 1): flex `2 1 440px`, min-w 0, flex, gap 20, padding 18, border `#E7E7EA`, radius 14, white.
  - Cover `md`: 112×164.
  - Text column flex-1 min-w-0, gap 6: `lastRead` 12px muted; `h3` 19px/600 Literata (`font-serif`) margin 0;
    author 14px muted; chapter line `margin-top 6`, 13px `#2B2D33`: chapter title (see data flow).
  - Bottom (`mt-auto`, column gap 8): `Progress` 6px, track `#ECECEF`, radius 3, indicator `#0F766E` radius 3,
    `aria-label="Book progress"`. Then flex-wrap `justify-between` center gap 10:
    13px muted `<b class="font-semibold text-[#1A1B1F]">{pct}% complete</b> · {timeLeft}`;
    "Resume reading" button: inline-flex gap 6, height 36, padding `0 16px`, radius 8, bg `#0F766E`
    (hover `#0B5A54`), white, 500, 13px, chevron svg 15px stroke **2** (`m9 6 6 6-6 6`).
- Small cards (books 2–3), each a `button`: flex `1 1 240px`, min-w 0, flex, gap 14, padding 18, border `#E7E7EA`,
  radius 14, white, text-left. Cover `sm`: 68×100. Text column gap 4: title 14px/600 line-height 1.35;
  author 13px muted; bottom `mt-auto` column gap 6: `Progress` 4px radius 2 (indicator no radius);
  caption 12px muted `"{pct}% · {chapter title}"`.

**Books section** (column gap 14). `h2` 15px/600: "All books" / "Currently reading" / "Finished" / "Not started"
by filter; with a query: `Results for "{query}"`.
- Grid view: `grid-template-columns: repeat(auto-fill, minmax(150px, 1fr))`, gap `28px 24px`.
  Tile = `button` (text-left, column, gap 10, min-w 0):
  cover `lg` (full width, `aspect-ratio: 2 / 3`); meta column gap 3: title 13px/600 line-height 1.35,
  author 12px muted; status row flex center gap 8: `Progress` flex-1 4px radius 2, status 12px muted nowrap (`statusLabel`).
- List view (no mock; same tokens): `ul` with rows `button` w-full, flex center gap 16, padding `10px 12px`,
  bottom border `#E7E7EA`, hover bg `#F7F7F8`. Cover `xs` 40×60. Title 13px/600 + author 12px muted (column gap 3,
  flex-1, truncate). `Progress` 4px width 160. Status 12px muted, width 80, right-aligned.
- Missing books (both views): cover and text at `opacity: 0.5`, status "Missing", `aria-disabled="true"`,
  `disabled`, `cursor-default`, `title="File not found in your readings folder"`. They sort and filter like others
  (only visible under "All books" and in search).
- Empty states (13px muted, padding `24px 0`): no books at all → "No EPUBs yet."; filter or query with no match →
  "No books here." / `No books match "{query}".`

**Hint box** (replaces the mock's drop zone; always the last child of main, except in the Highlights view):
flex center gap 14, padding `16px 18px`, border 1px **dashed** `#C9C9CF`, radius 12, `#5E6066`, 13px.
Icon: the mock's folder svg at 20px stroke 1.8 (not the upload arrow).
Text exactly: **"Add .epub files to your readings folder in Finder. New books show up on their own."**

**Highlights filter**: main shows the header with `h1` "Highlights" and `p` "Highlights from all your books";
no Sort / toggle / Finder controls; body: 13px muted "No highlights yet. Select text in a book to add one."

### `BookCover` (`size: "xs" | "sm" | "md" | "lg"`)

| size | box | radius | padding | inset shadow | title (Literata 600, lh 1.2, white) | author |
|---|---|---|---|---|---|---|
| lg | w-full, aspect 2/3 | `4px 8px 8px 4px` | `16px 14px` | `inset 5px 0 0 rgba(0,0,0,.18), 0 1px 2px rgba(0,0,0,.08)` | 18px | 24×2 rule `rgba(255,255,255,.7)` + 11px opacity .9 full author (column gap 6) |
| md | 112×164 | `4px 8px 8px 4px` | `14px 12px` | `inset 4px 0 0 rgba(0,0,0,.18)` | 15px | 10px opacity .85 `surnames` |
| sm | 68×100 | `3px 6px 6px 3px` | 8px | `inset 3px 0 0 rgba(0,0,0,.18)` | 11px (10px if title > 20 chars) | none |
| xs | 40×60 | `2px 4px 4px 2px` | none | `inset 2px 0 0 rgba(0,0,0,.18)` | none (solid color only) | none |

- Generated: bg `coverColor(id)`, column `justify-between` (lg, md), title clamps to 5 lines (`line-clamp-5`) in lg/md, 6 in sm.
- Real (`coverUrl` set): same box (`relative overflow-hidden`), `<img src loading="lazy" decoding="async" alt="">`
  `absolute inset-0 size-full object-cover`, plus an `absolute inset-0 pointer-events-none` span carrying the inset
  shadow (box-shadow does not paint over an img otherwise). `onError` → switch to the generated cover (local state).
- `aria-hidden="true"` on the cover; the title text next to it is the accessible name.

## Setup screen (no mock; same tokens)

Title bar, then a white body centered (flex center). Column, max-width 440px, gap 16, text-left:
folder svg 28px `#0F766E`; `h1` "Choose your readings folder" 28px/600 -0.01em;
`p` 14px muted line-height 1.5 "Lampwick shows the EPUBs in a folder you pick. It never moves or changes your files.";
primary button "Choose folder…" (same style as Resume reading, no chevron) → `open({ directory: true, multiple: false })` → `addFolder`;
error line 12px `#C2410C`; then the hint box (same component as the library).

## Performance

- First paint does not wait for `invoke`: render the title bar immediately.
- `useMemo` for counts, filtered + sorted list, continue list. `React.memo` on `BookTile`, `BookRow`, `BookCover`,
  `Sidebar`. Stable callbacks (`useCallback`) for open/select handlers.
- Covers: `loading="lazy"`, `decoding="async"`; the box has fixed size or `aspect-ratio`, so nothing shifts when an image loads.
- No layout reads in JS (`getBoundingClientRect`, `offsetHeight`), no scroll or resize listeners, no animation loops.
  CSS transitions only for hover colors (≤ 120 ms) if at all.
- Search input: filter on every keystroke is fine (client-side, small list); no debounce timer.

## Steps (in order)

1. `pnpm exec shadcn add select toggle-group progress` in `app/`. Restyle the three files to the values above
   (remove default shadow, ring, heights). Run `pnpm build`.
2. Write `src/lib/library.ts`; run the helper check (acceptance check 4).
3. Write `src/hooks/useLibrary.ts`, `TitleBar.tsx`, `Setup.tsx`; update `App.tsx` (route + state). Build.
4. Write `BookCover.tsx`, `Sidebar.tsx`.
5. Write `ContinueReading.tsx`, `BookGrid.tsx`, `LibraryView.tsx`, `ReaderPlaceholder.tsx`.
6. Run every acceptance check below; fix until green.

## Acceptance checks (reviewer, non-interactive)

```sh
cd <repo>/app
pnpm exec tsc --noEmit                 # 1. types clean
pnpm build                             # 2. tsc + vite build OK
gzip -c dist/assets/*.js | wc -c       # 3. total JS gzip < 150000 bytes (report the number)

# 4. pure helpers (Node 26 strips TS types)
node --input-type=module -e '
import * as L from "./src/lib/library.ts";
const b = (o) => ({ id:1,title:"T",author:"A",publisher:null,path:"/x.epub",coverUrl:null,wordCount:23000,
  percent:0,chapterIdx:null,addedAt:100,openedAt:null,finishedAt:null,missing:false,...o });
const books = [b({id:1,title:"Beta",percent:41,openedAt:500}), b({id:2,title:"alpha",finishedAt:9}),
  b({id:3,title:"Gamma"}), b({id:4,title:"Delta",missing:true}), b({id:5,title:"Eps",percent:12,openedAt:900})];
const eq = (a, e, m) => { if (JSON.stringify(a) !== JSON.stringify(e)) { console.error("FAIL", m, a); process.exit(1); } };
eq(L.counts(books), {all:5,reading:2,finished:1,notStarted:1}, "counts");
eq(L.continueList(books).map(x=>x.id), [5,1], "continue");
eq(L.sortBooks(books,"title").map(x=>x.title), ["alpha","Beta","Delta","Eps","Gamma"], "sort title");
eq(L.filterBooks(books,"all","ALP").map(x=>x.id), [2], "search");
eq(L.statusLabel(books[0]), "41%", "pct"); eq(L.statusLabel(books[3]), "Missing", "missing");
eq(L.surnames("Shreya Shankar, Hamel Husain"), "Shankar · Husain", "surnames");
eq(L.coverColor(6), "#1F3A5F", "palette");
eq(L.timeLeft(b({wordCount:69000,percent:0})), "about 5 hours left", "time");
eq(L.tildePath("/Users/me/Desktop/r","/Users/me"), "~/Desktop/r", "tilde");
console.log("helpers OK");'

# 5. no drag-and-drop, no drop copy, no remote fonts/URLs in the app source
! grep -rniE "ondrop|ondragover|ondragenter|dragover|Drop \.epub|drop zone" src
! grep -rnE "fonts\.googleapis|fonts\.gstatic|https?://" src index.html
grep -rF "Add .epub files to your readings folder in Finder. New books show up on their own." src   # 6. hint present
grep -rnE "232px|minmax\(150px, ?1fr\)" src                                                          # 7. key layout values
grep -rn "onLibraryChanged" src/hooks/useLibrary.ts && ! grep -rnE "setInterval|setTimeout" src/hooks src/components  # 8. events, no polling
grep -rn 'loading="lazy"' src/components/BookCover.tsx                                               # 9. lazy covers

cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings   # 10. Rust still green
cd .. && git status --short            # 11. changes only under app/src, app/package.json, app/pnpm-lock.yaml (+ components.json if shadcn touched it); nothing in src-tauri/
pnpm tauri build --debug --bundles app # 12. debug .app builds
```

A scripted DOM check is not included: the screen needs the Tauri IPC, and adding a mock IPC layer would be
code only for the check. The look is checked by the user side by side with the mock at 1440×900.

## User check (not for the reviewer)

`pnpm tauri dev`, empty data dir → Setup → pick the repo root → 3 books appear without reload; compare with
`Main.dc.html` at 1440×900; delete a copied EPUB in Finder → it turns "Missing" live; "+ Add another folder",
remove folder, Show in Finder, Sort, grid/list, search, filters, click a book → placeholder → back.

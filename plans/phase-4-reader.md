# Phase 4: Reader (worker plan)

Repo root: `<repo>` (branch `phase-4-reader`).
App code: `app/`. Master plan: `plans/readings-app-plan.md` (sections 4, 5 item 4, 5a, 5b, 5c, 6).
**Look source of truth: `design-mock/Reader.dc.html`.** Every value below comes from its inline styles.
If this plan and the mock disagree, the mock wins.

## Open questions (human decides; the worker uses the default until told otherwise)

**Decided (user, 2026-12-16): use the default for all five questions below.** One chapter in the DOM
with the next one prefetched; one Contents row per chapter; the reader bar keeps the current
traffic-light position; plain DOM with a scoped stylesheet; Search shown but disabled until Phase 5.

**Decided (user, 2026-12-16): JS budget.** After Batch E the single bundle was 149,720 B gzip. From
Batch F on, `App.tsx` loads `Reader` with `React.lazy` + `Suspense` (its own chunk, loaded when a
book opens). The 150,000 B limit applies to the startup entry chunk (`dist/assets/index-*.js`);
the total is reported only.

1. **Scroll model.** Section 5b says "each chapter is one long page" and "the next chapter loads in place"
   (bottom bar). The older reader-flow diagram says "append chapter N+1 below".
   **Default: one chapter in the DOM at a time**. The next chapter is prefetched when you near
   the end, so Next is instant. Appending chapters would need scroll-position correction when you trim chapters,
   because WebKit has no reliable scroll anchoring.
2. **Contents rows outside the current chapter.** The mock shows "Chapters 1 and 2 ✓" (grouped) and "17%" / "12%"
   on later chapters. We store only one reading position, so a later chapter cannot have its own progress.
   **Default:** each earlier chapter is its own row with the green check. Each later chapter shows its
   **share of the book** (`round(chapter words / book words × 100)%`).
3. **Title bar.** The mock puts the traffic lights inside the 52px reader bar. **Default:** the reader has no
   38px `TitleBar`. The 52px bar is the drag region and leaves space for the native lights at the existing
   `trafficLightPosition {x:16,y:19}`. If the lights do not look centered in 52px, the user picks: accept,
   change the position, or keep the 38px bar above the reader.
4. **Rendering container.** The master plan says "shadow root". **Default: plain DOM** in a scoped
   `.rd-chapter` stylesheet. Normalized content has no publisher CSS to isolate, and Phase 5 text selection
   and highlights are simpler without a shadow boundary.
5. **Search button** (Phase 5). **Default:** shown as in the mock, `disabled`, `title="Search comes in a later version"`.

## Rules

- Do not commit, push or switch branches. Do not change `design-mock/`, `plans/`, `.gitignore`, `*.epub`.
- No new npm deps except what `pnpm exec shadcn add popover slider` pulls in. No router, state or test library.
- **Not in this phase:** search, highlights (select-to-highlight, highlight colors, Highlights view in the
  library). The Highlights tab shows bookmarks plus the mock's empty-state text.
- Rust changes are only those in batch A. Do not touch the normalizer, the importer or the protocol.
- Performance rules (master plan section 4) are hard rules:
  - No `scroll` listeners, no `onScroll`, no `requestAnimationFrame` loops, no `setInterval`, no JS smooth scroll
    (`behavior: "smooth"`).
  - Use `IntersectionObserver` for position, section and prefetch. Read layout (`getBoundingClientRect`) only
    on user actions (a click, a key, the debounced save, restore), never in an IO or render path.
  - Chapter HTML goes into the DOM once per chapter load (`ref.innerHTML`). React never re-renders the chapter
    content. A block change re-renders only the bars and the panel.
  - The only `setTimeout` is the 1 s progress-save debounce (and the copy-button "Copied" reset).
- Run the batches **in order, A → F**. After each batch, run its checks and the **base checks** before you start
  the next one. Report in 300 words or less per batch: files changed, every check result (with numbers),
  anything skipped.

### Base checks (run after every batch)

```sh
cd <repo>/app
pnpm exec tsc --noEmit
pnpm build
gzip -c dist/assets/index-*.js | wc -c                 # startup (entry) JS gzip < 150000 bytes (report the number)
gzip -c dist/assets/*.js | wc -c                       # total JS gzip: report only, no limit (from Batch F on)
(cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings)
! grep -rnE "addEventListener\(\"scroll\"|onScroll|setInterval|requestAnimationFrame|behavior: ?\"smooth\"" src
! grep -rnE "fonts\.googleapis|fonts\.gstatic" src index.html
```

## Data contract

- Existing (`src/lib/api.ts`): `getBook(id)` → `BookDetail` (summary + `chapters[]` with `idx, href, title, url,
  wordCount, linear, sections[{level,text,anchor,block,wordsBefore}]`), `getProgress(bookId)`,
  `setProgress(bookId, chapterIdx, block, blockOffset, percent)` (also sets `opened_at`).
- `percent` is **0–100** (decisions log). Clamp it to the range before you write it.
- The chapter file is `chapter.url` = `book://localhost/<id>/<href>`. Its body is one
  `<article class="rd-chapter" data-chapter="N">…</article>`. Block elements (`p h1 h2 h3 pre li figure table
  blockquote`) have `data-b="<n>"` (0-based, in order). Headings have an `id` (the existing id or `rd-h-<n>`),
  and that id is `section.anchor`.
- Classes from the normalizer: `rd-label` (the "Chapter 3" label `p`), `rd-note` (`aside`, `data-kind`),
  `rd-note-title`, `rd-noteref` (`a`), `rd-fn` (footnote body). Internal links are `a[data-internal="1"]` with
  `href="<book-relative href>#<anchor>"` (the same form as `chapter.href`). Images already have
  `src="book://localhost/…"`.
  Before you write CSS, look at one real normalized file in
  `~/Library/Application Support/com.abubakarwase.lampwick/books/<id>/` and `src-tauri/src/normalize/rules.rs`
  for the inline-code and figure-caption output tags.

## Files

| File | What |
|---|---|
| `src-tauri/src/{db,commands,lib}.rs`, `src-tauri/tests/reader.rs` | Bookmarks + finished commands (batch A). |
| `src/lib/api.ts` | Add `Bookmark`, `listBookmarks`, `addBookmark`, `deleteBookmark`, `setFinished`. |
| `src/lib/reader.ts` | **Pure** helpers (only `import type`): see below. |
| `src/styles/reader.css` | Content typography for `.rd-chapter`, plus the theme variables. Imported by `Reader.tsx`. |
| `src/hooks/useReaderSettings.ts` | Settings + panel-open state in `localStorage` (`readings.reader`). |
| `src/components/reader/Reader.tsx` | Screen owner: loads the book, holds the position state, navigation, history, keys, save. |
| `src/components/reader/ReaderTopBar.tsx` | 52px bar. |
| `src/components/reader/ChapterView.tsx` | `memo`. Injects the HTML, runs the IntersectionObservers, delegated clicks. |
| `src/components/reader/ChapterBar.tsx` | Bottom chapter bar. |
| `src/components/reader/BookPanel.tsx` | Right panel: header, tabs, contents, bookmarks. |
| `src/components/reader/SettingsPopover.tsx` | "Aa" popover. |
| `src/components/reader/Overlays.tsx` | Footnote popover and image zoom. |
| `src/App.tsx` | Route `reader` → `<Reader>`. Remove `ReaderPlaceholder.tsx`. |
| `src/hooks/useLibrary.ts` | Also return `refresh`. `App` calls it when you go back from the reader. |

## Pure helpers (`src/lib/reader.ts`)

- `WPM = 230`.
- `chapterFraction(block, offset, blockCount)` = `clamp((block + offset) / max(blockCount, 1), 0, 1)`.
- `bookPercent(chapters, idx, fraction)` = `(words of chapters with idx' < idx + chapters[idx].wordCount × fraction)
  / total words × 100`, clamped to 0–100. `0` if total is 0. Use all chapters (linear and non-linear).
- `minLeftInChapter(wordCount, fraction)` → `"N min left in chapter"` (N = `max(1, round(words×(1−f)/230))`).
  At `f ≥ 0.999` → `"End of chapter"`.
- `bookTimeLeft(wordCount, percent)` → `"About N hours left"` / `"About 1 hour left"` / `"About N min left"`.
  Same math as `timeLeft` in `library.ts`, with a capital "A".
- `currentSectionIdx(sections, block)` = the last index with `section.block <= block`, or `-1`.
- `chapterAt(chapters, href)` → `{ idx, anchor } | null`. Split on `#` and match `chapter.href` exactly.
- `shareOfBook(chapters, idx)` → integer %.
- `DEFAULT_SETTINGS = { fontSize: 19, lineHeight: 1.75, width: 680, font: "serif", theme: "light", panel: true }`.
  `sanitizeSettings(x)` clamps each field: fontSize 14–26, lineHeight 1.4–2.0, width 560–840. font is `serif|sans`
  and theme is `light|sepia|dark`, else the default.

## Look (values from `Reader.dc.html`)

Screen: column, `h-screen overflow-hidden`, Inter 14px, text `#1A1B1F`, bg `#FFFFFF`.

**Top bar** (`header`, `data-tauri-drag-region`): height 52, flex, center, gap 16, padding `0 16px`, bottom border
`#E7E7EA`, bg white, `select-none`. Left spacer 52px for the native lights (do not draw dots).
- "‹ Library" `button`: inline-flex, gap 4, h 36, padding `0 10px 0 6px`, radius 8, `#2B2D33`, 13px/500,
  chevron svg 16 stroke 2 (`m15 6-6 6 6 6`).
- Center: `flex-1 min-w-0 text-center truncate`, 13px, `#5E6066`. `<b>` title 600 `#1A1B1F`, then ` · ` + chapter title.
- Right group: gap 4. Four 36×36 buttons, radius 8, transparent, `#3A3C42`, svg 18 stroke 1.8 (copy the paths):
  Search (disabled, open question 5), "Aa" (Literata 16px/600), Bookmark, Panel toggle.
  Panel toggle: `aria-pressed`, label "Hide book panel"/"Show book panel", bg `#EEEEF1` when open, color `#1A1B1F`.
  Bookmark: `aria-pressed` when the current block is bookmarked, and the svg gets `fill="currentColor"`.
  Hover (all): bg `#F0F0F2`.
- Every interactive element inside the drag region needs `data-tauri-drag-region="false"` or must not be a
  child of the drag element. Make only the bar background the drag target.

**Body** below the bar: row, `flex-1 min-h-0`.
- Reading column: `flex-1 min-w-0`, column.
  - Scroller: `flex-1 min-h-0 overflow-y-auto`, `tabIndex={-1}` (keys work after a click), `overscroll-behavior: contain`.
  - Article wrapper: `max-width: var(--rd-width)` (680), `margin: 0 auto`, `padding: 48px 32px 80px`,
    `box-sizing: content-box`.
  - Bottom bar: `flex-none`, top border `#E7E7EA`, bg white. Progress line: `role="progressbar"`,
    `aria-label="Chapter progress"`, h 3, track `#ECECEF`, fill `#0F766E` (`width: X%`, no transition).
    Row: h 60, flex, between, center, gap 12, padding `0 16px`. Prev/Next buttons: flex, gap 6, h 40,
    padding `0 12px`, radius 8, 13px, `#3A3C42`, svg 16 stroke 2. Label = the neighbor chapter's title,
    truncated (`max-w-[240px] truncate`), fallback `Chapter N`. With no neighbor: `invisible` (keeps the
    center centered). Center: column, gap 2, `min-w-0 text-center`. Title 13px/600 (truncate). Below it
    12px `#5E6066` "N min left in chapter".
    On the last linear chapter, Next becomes "Mark as finished" (calls `setFinished(true)` and saves percent 100).
    After that it reads "Finished" (disabled). Also "Finished" (disabled) when `finishedAt != null`.
- Panel (`aside aria-label="Book details and contents"`): `w-[340px] flex-none`, left border `#E7E7EA`,
  bg `#FAFAFB`, column, full height. Not rendered when closed.
  - Header: padding `20px 20px 16px`, column gap 16, bottom border. Row gap 14: cover 72×104 (real cover
    `object-cover`, radius `3px 6px 6px 3px`, or the generated cover as in the mock: `coverColor(id)`, white
    Literata 11px/600, line height 1.2, padding 8, `box-shadow: inset 3px 0 0 rgba(0,0,0,0.18)`).
    Reuse `BookCover` if it already has a matching size; otherwise inline the box. Text column gap 4:
    title 16px/600 lh 1.3; author 13px `#5E6066`; file row `mt-auto`, gap 6, 12px muted, file svg 14,
    file name = last segment of `path`, truncated.
  - Progress: column gap 8. Bar h 6, radius 3, track `#E6E6EA`, fill teal radius 3, `role="progressbar"`
    `aria-label="Book progress"`. Row between, 12px muted: `<b>` "N% complete" (600 `#1A1B1F`, rounded),
    `bookTimeLeft`.
  - Tabs (`role="tablist"`): flex gap 24, padding `0 20px`, bottom border. Tab h 44, 14px/600, 2px bottom border
    teal when selected, else transparent. Color `#0B4F4A` selected, `#5E6066` not selected. `aria-selected`.
  - List area: `flex-1 min-h-0 overflow-y-auto`, padding `12px 12px 20px`.
  - Contents (`nav aria-label="Table of contents"`, column gap 2). Linear chapters only:
    - Earlier chapter: row min-h 40, padding `0 10px`, radius 8, `#3A3C42`, between. Green check svg 16
      stroke `#2E9E5B` stroke 2, `role="img" aria-label="Read"`.
    - Current chapter: card margin `4px 0`, padding `6px 0 8px`, radius 10, bg white, border `#E7E7EA`.
      Header row min-h 40, padding `0 12px`, 600, chevron-down svg. Sections (13px, column): level 2 rows
      min-h 34, padding `0 12px 0 24px`; level 3 rows the same with left padding 36. Sections before the
      current one are `#5E6066`, after it `#3A3C42`. The current section has `aria-current="location"`,
      margin `0 6px`, padding `0 6px 0 18px`, radius 6, bg `#E6F2F0`, `#0B4F4A`, 600, gap 8, and a 6px teal
      dot (`margin-left:-12px`).
    - Later chapter: row min-h 48, padding `0 10px`, gap 12, `#3A3C42`. Right side 12px muted `shareOfBook`%.
    - Hover on rows: bg `#F0F0F2`. When the chapter changes, scroll the current card into view once
      (`scrollIntoView({ block: "nearest" })`).
  - Highlights tab: bookmark list first (if any), then the empty-state text exactly as in the mock:
    padding `32px 16px`, center, muted 13px, lh 1.6: "No highlights in this book yet." `<br>`
    "Select text while reading to add one." Bookmark row: min-h 40, padding `0 10px`, radius 8, bookmark svg 16,
    label (truncate) + muted 12px chapter title below. Remove "×" button on hover (`aria-label="Remove bookmark"`).

**Content typography** (`src/styles/reader.css`, everything scoped under `.rd-chapter`; Tailwind preflight
resets lists and headings, so set every value explicitly):
- `.rd-chapter`: `font-family: var(--rd-font)` (Literata, Georgia, serif | Inter, system-ui, sans-serif),
  `font-size: var(--rd-size)` (19px), `line-height: var(--rd-lh)` (1.75), `color: var(--rd-text)` (#24262B).
- `p` margin `0 0 22px`. `a` `#0F766E`, hover `#0B5A54`.
- `.rd-label`: Inter 13px/600, tracking 0.06em, uppercase, teal, margin 0.
- `h1`: margin `8px 0 28px`, 40px, lh 1.15, 600, `var(--rd-heading)` (#1A1B1F), tracking -0.01em.
- `h2`: margin `36px 0 16px`, 26px, lh 1.3, 600. `h3` (not in the mock): margin `28px 0 12px`, 21px, lh 1.35, 600.
- `pre`: margin `8px 0 28px`, padding `18px 20px`, radius 10, bg `var(--rd-code-bg)` (#F5F5F7), 1px border
  `var(--rd-border)` (#E7E7EA), JetBrains Mono 14px, lh 1.6, `overflow-x: auto`, `white-space: pre`,
  `position: relative`.
- Inline code: JetBrains Mono 0.85em, bg `var(--rd-code-bg)`, padding `1px 5px`, radius 4.
- `.rd-note`: margin `0 0 28px`, padding `16px 20px`, radius 10, bg `var(--rd-note-bg)` (#EEF6F5), Inter 15px,
  lh 1.6, `var(--rd-note-text)` (#1F3B38). `.rd-note-title` 600, margin `0 0 4px`. `.rd-note p:last-child` margin 0.
- `figure` margin `28px 0`. `img` `max-width:100%; height:auto; cursor: zoom-in`. Caption: Inter 13px muted, margin-top 8.
- `ul, ol` margin `0 0 22px`, padding-left 1.4em, disc / decimal. `li` margin `0 0 8px`.
- `blockquote` margin `0 0 22px`, padding-left 20, left border 3px `var(--rd-border)`.
- `table` border-collapse, Inter 15px, margin `0 0 28px`, block with `overflow-x:auto`. `td, th`: 1px border, padding `6px 10px`.
- `.rd-noteref` font-size 0.75em, `vertical-align: super`, line-height 0. `.rd-fn` Inter 14px muted.
- Copy button (injected into `pre`): absolute top 8, right 8, Inter 12px/500, h 26, padding `0 8px`, radius 6,
  bg white, border `#E1E1E5`, `#3A3C42`. Shown on `pre:hover` and on `:focus-visible`.
- Themes: `.reader[data-theme]` sets `--rd-bg --rd-surface --rd-text --rd-heading --rd-muted --rd-border
  --rd-code-bg --rd-note-bg --rd-note-text`.
  light = `#FFFFFF #FAFAFB #24262B #1A1B1F #5E6066 #E7E7EA #F5F5F7 #EEF6F5 #1F3B38`.
  sepia = `#F7F1E3 #F1EAD8 #3B3127 #2A2219 #6E604E #E4D9C2 #EFE6D2 #E6EDE3 #2F3B2F`.
  dark = `#18191C #1F2024 #D9DADE #F2F2F4 #9A9CA3 #2E3036 #24262B #1C2E2C #CDE5E1`.
  The bars, the panel and the scroller use these variables too (`bg-[var(--rd-bg)]` etc.). Light must
  equal the mock exactly.

## Position model (`Reader.tsx` + `ChapterView.tsx`)

```
open: Promise.all([getBook(id), getProgress(id), listBookmarks(id)])
      start = progress?.chapterIdx ?? first linear chapter idx ; restore {block, offset} if same chapter
loadChapter(idx, target): html = cache.get(idx) ?? await fetch(chapters[idx].url).then(r=>r.text())
      html = html.replaceAll("<img ", '<img loading="lazy" decoding="async" ')
      cache keeps ≤ 3 entries (current, prev, next)
ChapterView (memo on html): useLayoutEffect → el.innerHTML = html; inject copy buttons; then
      target = anchor → getElementById(anchor).scrollIntoView({block:"start"})
             | block → [data-b="n"].scrollIntoView({block:"start"}); scroller.scrollTop += offset × el.offsetHeight
             | none  → scroller.scrollTop = 0
      blockCount = last [data-b] value + 1 (read once)
IO #1 (root = scroller, rootMargin "0px 0px -85% 0px"): observe every [data-b]; keep a Set of intersecting
      block numbers; current = min(Set) (keep the old value when the Set is empty); call onBlock(n) only when it changes
IO #2 (rootMargin "0px 0px 1500px 0px"): a sentinel after the article → onNearEnd() → prefetch next chapter html
save: on block change → clearTimeout + setTimeout(1000): one getBoundingClientRect read for the offset,
      percent = bookPercent(...), setProgress(...). Flush right away on chapter change, Back, unmount and `pagehide`.
      Skip the write if {chapterIdx, block} has not changed since the last write.
```

- The chapter fraction (bar, min left, book %) uses `offset = 0` while you read. Only the save reads the real offset.
- In dev only (`import.meta.env.DEV`): `console.debug("chapter", idx, "rendered in", ms)`, measured from the
  `loadChapter` call to the end of the layout effect.

## Batches (run in order; each one builds and passes the base checks on its own)

### Batch A: Rust bookmarks and finished flag (5 items)

1. `db.rs`: `#[derive(Serialize)] #[serde(rename_all="camelCase")] pub struct Bookmark { id, chapter_idx, block,
   label: Option<String>, created_at }`. Add `list_bookmarks(conn, book_id)` (order by `chapter_idx, block, id`)
   and `add_bookmark(conn, book_id, chapter_idx, block, label) -> Bookmark` (`NotFound` if the book does not
   exist). Add `delete_bookmark(conn, id)` (Ok even if the row is gone) and
   `set_finished(conn, book_id, finished: bool)` (`finished_at = now` or `NULL`, `NotFound` if 0 rows).
2. `commands.rs`: four `#[tauri::command]` wrappers in the existing style. Register them in `lib.rs` `generate_handler!`.
3. `tests/reader.rs`: open a temp DB with `db::open`, insert one book row with SQL (as `tests/fixture.rs` does).
   Test add → list (order) → delete. Test `add_bookmark` on an unknown book → error. Test `set_finished(true)`
   sets `finished_at` and `set_finished(false)` clears it (check with `get_book`).
4. `api.ts`: `Bookmark` interface + `listBookmarks(bookId)`, `addBookmark(bookId, chapterIdx, block, label)`,
   `deleteBookmark(id)`, `setFinished(bookId, finished)`. Arg names are camelCase.
5. Checks: base checks. `cargo test --test reader` passes (≥ 3 tests).
   `grep -c "list_bookmarks\|add_bookmark\|delete_bookmark\|set_finished" src-tauri/src/lib.rs` = 4.

### Batch B: Reader shell and chapter rendering (8 items)

1. `pnpm exec shadcn add popover slider` (used in E). Leave the default styles for now.
2. `src/lib/reader.ts` with every helper above (settings helpers included).
3. `src/styles/reader.css`: content typography + the three themes.
4. `useLibrary.ts` returns `refresh`. In `App.tsx`, `route.name === "reader"` renders
   `<Reader bookId onBack={() => { setRoute({name:"library"}); void refresh(); }} />` with no `TitleBar`.
   Delete `ReaderPlaceholder.tsx`.
5. `Reader.tsx` + `ReaderTopBar.tsx` + `ChapterBar.tsx`: layout exactly as in "Look". The panel is a placeholder
   `aside` with the right width and colors (filled in D). Load the book, open the first linear chapter
   (resume comes in C).
6. `ChapterView.tsx`: memo, fetch + inject, lazy images (string replace), scroll to the top on chapter change.
7. Prev/Next buttons and the "Mark as finished" / "Finished" state on the last linear chapter (`setFinished`).
   Non-linear chapters are skipped by Prev/Next.
8. Checks: base checks, plus:
   ```sh
   node --input-type=module -e '
   import * as R from "./src/lib/reader.ts";
   const eq=(a,e,m)=>{if(JSON.stringify(a)!==JSON.stringify(e)){console.error("FAIL",m,a);process.exit(1)}};
   const ch=[{idx:0,href:"a.xhtml",wordCount:1000,linear:true,sections:[]},{idx:1,href:"t/b.xhtml",wordCount:3000,linear:true,
     sections:[{level:2,text:"S1",anchor:"x",block:4,wordsBefore:0},{level:2,text:"S2",anchor:"y",block:10,wordsBefore:0}]}];
   eq(R.chapterFraction(5,0,10),0.5,"frac"); eq(R.bookPercent(ch,1,0.5),62.5,"pct");
   eq(R.bookPercent(ch,1,2),100,"clamp"); eq(R.minLeftInChapter(2300,0),"10 min left in chapter","min");
   eq(R.bookTimeLeft(69000,0),"About 5 hours left","hours"); eq(R.currentSectionIdx(ch[1].sections,9),0,"sec");
   eq(R.currentSectionIdx(ch[1].sections,2),-1,"sec none"); eq(R.chapterAt(ch,"t/b.xhtml#y"),{idx:1,anchor:"y"},"href");
   eq(R.chapterAt(ch,"zz.xhtml"),null,"href miss"); eq(R.shareOfBook(ch,1),75,"share");
   eq(R.sanitizeSettings({fontSize:99,theme:"x"}).fontSize,26,"clamp size");
   console.log("reader helpers OK");'
   test ! -e src/components/ReaderPlaceholder.tsx
   grep -rn 'loading=' src/components/reader/ChapterView.tsx
   grep -rnE "680|52px|h-\[52px\]|340px|w-\[340px\]" src/components/reader src/styles/reader.css
   ```

### Batch C: Position, progress and resume (7 items)

1. IO #1 in `ChapterView` → `onBlock(n)`. `Reader` keeps `block` state. The chapter bar line, "min left", the
   book % (passed to the panel) and the top-bar title all come from it.
2. Debounced save (1 s) with the offset read and the flush points listed in "Position model". Clamp percent to 0–100.
3. Resume: open `progress.chapterIdx` and restore `block` + `blockOffset`. If the chapter no longer exists,
   open the first linear chapter.
4. IO #2 prefetch of the next linear chapter into the 3-entry cache.
5. "Mark as finished" also writes `setProgress(lastIdx, lastBlock, 1, 100)`.
6. Dev timing log (`console.debug … rendered in`).
7. Checks: base checks, plus
   `grep -c "IntersectionObserver" src/components/reader/ChapterView.tsx` ≥ 2;
   `grep -rn "setTimeout" src/components/reader src/hooks` lists only the save debounce (and the copy reset in F);
   `! grep -rn "getBoundingClientRect" src/components/reader/ChapterView.tsx` (layout reads live only in
   `Reader.tsx` save / click handlers);
   `grep -rn "pagehide" src/components/reader/Reader.tsx`.

### Batch D: Book panel and bookmarks (7 items)

1. `BookPanel.tsx` header: cover, title, author, file name, book progress bar, "N% complete", `bookTimeLeft`.
2. Tabs Contents | Highlights (`role="tab"`, `aria-selected`, arrow keys not required).
3. Contents list with earlier, current and later rows as in "Look". The current section comes from
   `currentSectionIdx(sections, block)`.
4. Clicks: a chapter row → `goTo(idx)`. A section row → `goTo(idx, { anchor })`. Both push history (used in F;
   add the `history` ref now: `{ back: Pos[], fwd: Pos[] }`, `Pos = {chapterIdx, block}`).
5. Bookmark button: if a bookmark exists at the current `{chapterIdx, block}`, delete it; else
   `addBookmark(id, chapterIdx, block, label)`. The label is the current section text, or else the chapter
   title, or else `Chapter N`. Update local state from the result (no refetch).
6. Highlights tab: bookmark rows (click → `goTo(chapterIdx, { block })` + history; "×" → delete) + the
   empty-state text. Panel open/closed is persisted (in `useReaderSettings`, done in E; use local state for now).
7. Checks: base checks, plus
   `grep -rF "No highlights in this book yet." src/components/reader/BookPanel.tsx`;
   `grep -rF 'aria-current="location"' src/components/reader/BookPanel.tsx`;
   `grep -rnE "#FAFAFB|--rd-surface" src/components/reader/BookPanel.tsx src/styles/reader.css`;
   `grep -rn "addBookmark\|deleteBookmark" src/components/reader`.

### Batch E: Settings popover, themes and keyboard (6 items)

1. `useReaderSettings.ts`: read `localStorage["readings.reader"]` once (in a try/catch → defaults), pass it
   through `sanitizeSettings`, write on change. Includes `panel`.
2. `Reader` root: `className="reader"`, `data-theme`, and the CSS variables `--rd-size --rd-lh --rd-width --rd-font`
   set from the settings.
3. `SettingsPopover.tsx` (shadcn `Popover` on the "Aa" button, `Slider`, `ToggleGroup`): width 280, padding 16,
   radius 10, border `#E7E7EA`, bg white, shadow `0 8px 24px rgba(0,0,0,0.12)`, column gap 16. Rows (label
   12px/600 muted uppercase 0.06em): **Text size** slider 14–26 step 1; **Line spacing** 1.4–2.0 step 0.05;
   **Width** 560–840 step 20; **Font** toggle Serif | Sans; **Theme** toggle Light | Sepia | Dark (each a
   32px swatch circle in the theme bg with a 1px border; selected = 2px teal ring); "Reset" text button
   (teal 13px/500). Restyle the slider: track 4px `#E6E6EA`, range teal, thumb 16px white with a 1px
   `#C9CACF` border. No other shadows.
4. A setting change must not reload the chapter. A font, size or width change keeps you on the same block:
   before you apply it, remember the current block; after it, call `scrollIntoView` on that block once.
5. Keyboard (one `keydown` listener on `window` in `Reader`). Ignore it when the target is an input, textarea,
   select, `[contenteditable]`, `[role=slider]`, or when the popover or overlay is open.
   ←/→ prev/next chapter; Space / Shift+Space `scrollBy(±(clientHeight − 64))`; J/K `scrollBy(±round(size×lh×3))`;
   Home/End top/bottom; Escape closes the popover/overlay. `preventDefault` only for keys you handle.
   Instant scroll only.
6. Checks: base checks, plus
   `grep -rn "localStorage" src/hooks/useReaderSettings.ts`;
   `grep -rnE "data-theme" src/components/reader/Reader.tsx src/styles/reader.css`;
   `grep -rnE "ArrowLeft|ArrowRight|\"j\"|\"k\"|Home|End" src/components/reader/Reader.tsx`;
   `test -f src/components/ui/popover.tsx && test -f src/components/ui/slider.tsx`.

### Batch F: Links, footnotes, code copy, image zoom, history (7 items)

1. One delegated `click` handler on the chapter container (in `ChapterView`, passed up as callbacks).
2. `a.rd-noteref` → `preventDefault`. Find the target id in the current DOM. If it is not there, fetch the
   target chapter's html (through the cache), parse it with `DOMParser`, and take the element by id. Show its
   content in the footnote popover (`Overlays.tsx`): fixed position below the link (one
   `getBoundingClientRect` on click), max-width 420, padding `12px 14px`, radius 10, bg `var(--rd-surface)`,
   border, shadow `0 8px 24px rgba(0,0,0,0.12)`, Inter 14px lh 1.6. Close it on Escape, an outside click or a
   chapter change. Insert the footnote with `textContent`/cloned nodes from the normalized markup only.
3. Other `a[data-internal]` → `chapterAt(chapters, href)` → push history, `goTo(idx, { anchor })`.
   External `http(s)` links → `openUrl` from `@tauri-apps/plugin-opener` (`preventDefault`).
4. History: ⌘[ = back, ⌘] = forward (`metaKey` + `BracketLeft`/`BracketRight`). Before each jump (link, TOC,
   bookmark), push the current `{chapterIdx, block}` to `back` and clear `fwd`.
5. Code "Copy": after injection, append a `button.rd-copy` ("Copy") to every `pre`. On click,
   `navigator.clipboard.writeText(pre.querySelector("code")?.textContent ?? pre.textContent)`, then the label
   is "Copied" for 1.5 s.
6. Image zoom: a click on an `img` in the chapter → full-window overlay `rgba(0,0,0,0.8)`, the image at
   `max-width: 92vw; max-height: 92vh; object-fit: contain`, `cursor: zoom-out`. Close it on click or Escape.
   `role="dialog"`, `aria-label="Image"`.
7. Final checks: base checks, every check from batches A–E again, plus
   `grep -rn "rd-noteref" src/components/reader`; `grep -rn "DOMParser" src/components/reader`;
   `grep -rnE "BracketLeft|BracketRight" src/components/reader/Reader.tsx`;
   `grep -rn "clipboard.writeText" src/components/reader`;
   `git status --short` (changes only under `app/src`, `app/src-tauri/src`, `app/src-tauri/tests`,
   `app/package.json`, `app/pnpm-lock.yaml`, `app/components.json`);
   `pnpm tauri build --debug --bundles app` builds.

## User check (not for the reviewer)

`pnpm tauri dev`, then:
1. Open the Manning book (the largest one, about 600 pages). Scroll a long chapter with the trackpad: no
   stutter. Activity Monitor CPU goes back to ~0% when you stop.
2. In dev, the `console.debug` "rendered in" for each chapter open is < 100 ms. Next chapter after the
   prefetch is < 30 ms.
3. Read to the middle of a chapter, wait 2 s, go back to Library (the card shows the new %), reopen the book:
   the same paragraph is at the top. Quit the app and do it again.
4. The Contents panel follows the current section while you scroll. Clicking a section jumps there. ⌘[ goes
   back to where you were.
5. Footnote popover, code Copy, image zoom, internal cross-references, ← / → / Space / J / K / Home / End.
6. Aa: every slider and toggle. Sepia and dark themes. Restart the app: the settings stay.
7. Bookmark → it shows in the Highlights tab → click it → it jumps there. Remove it.
8. Compare with `Reader.dc.html` at 1440×900 side by side (light theme, panel open).

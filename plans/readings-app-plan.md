# Lampwick: local EPUB reader (plan)

Goal: a macOS desktop app that reads EPUBs from a local folder with a calm, continuous-scroll
reading experience. It must be light on CPU, start fast and scroll smoothly.

Design source: `design-mock/Main.dc.html` (Library) and `design-mock/Reader.dc.html`
(Reader with the contents panel). Both mocks are 1440×900.

Screens with no mock are designed in the same style, with the same tokens and components:
first-launch folder setup, the "Aa" settings popover, search in book, the highlight popover,
the Highlights view in the library, and the library list view.

## 1. What the mock shows

- macOS window, 38px title bar `#F7F7F8`, border `#E7E7EA`.
- **Sidebar (232px)**: search ("Search books and highlights"), Library filters
  (All books / Currently reading / Finished / Not started / Highlights) with counts,
  **Source folder** card (`~/Books`, "Watching for new EPUBs"),
  "+ Add another folder".
- **Main**: "Library" header, "6 EPUBs found", Sort (Recently opened / Title / Author /
  Date added), grid/list toggle, "Show in Finder".
- **Continue reading**: one large card (cover, chapter, progress bar, "about 3 hours
  left", Resume) plus two smaller cards.
- **All books** grid: generated colored covers (title + author on a solid color),
  progress bar, status (41% / Finished / Not started).
- **Drop zone**: removed (decision). The same box shows a hint instead:
  "Add .epub files to your readings folder in Finder. New books show up on their own."
- Fonts: Inter (UI), Literata (book text). Accent `#0F766E`.

Key model (decision, like ReadEra): **the folder is the library**. You copy EPUBs into a
folder in Finder. The app reads them from there and never copies, moves or changes them.
You pick folders with the native macOS folder picker ("+ Add another folder").
The app watches each folder (and its subfolders) for new, changed and deleted EPUBs.

## Decisions

- No drag-and-drop or upload in the app.
- macOS only. Use the native title bar overlay and traffic lights.
- App code lives in `readings/app/`. The git repo is at `readings/`. `*.epub` is in `.gitignore`.

Fonts: Inter (UI), Literata (book text), JetBrains Mono (code). All are bundled in
`design-mock/vendor/google-fonts/`.

## 2. Tech stack (recommended)

| Layer | Choice | Why |
|---|---|---|
| Shell | **Tauri 2** (Rust + system WKWebView) | ~10 MB app, ~0% idle CPU, low RAM. Electron ships a whole Chromium (~150 MB, more RAM). |
| UI | **React 19 + Vite + TypeScript** | Needed for shadcn/ui. The extra ~45 KB loads from local disk, so the cost is small. Smooth scrolling depends on native scroll, not on the framework. |
| Components | **shadcn/ui + Tailwind v4** | Consistent, accessible components. Theme tokens are set to the mock values (teal `#0F766E` primary, neutral grays, 8px radius, Inter). Used for the app UI only, never for the book content. |
| EPUB parsing | **Rust** (`zip`, `quick-xml`) at import time | The parse happens once per book, off the UI thread. No epub.js at runtime. |
| Book serving | Tauri **custom protocol** `book://<id>/<path>` | WKWebView loads chapter XHTML, images and CSS directly from disk. No base64, no JS unzip. |
| Data | **SQLite** (`rusqlite`, bundled) + **FTS5** | Library, progress, highlights, and full-text search in one file. |
| Folder watch | `notify` crate (FSEvents) | Event-driven, so no polling CPU. |
| Fonts | Inter + Literata, bundled (already in `design-mock/vendor`) | Works offline. |

Toolchain is present: Node 26, pnpm 10, Rust 1.93.

Rejected: Electron (heavy), epub.js/foliate-js paginated renderers (CPU cost on
every page turn, and we want continuous scroll), native SwiftUI (lightest, but
the library UI and HTML book content are easier in a WebView, and the mock is HTML).

### shadcn/ui component map

| Mock / feature | shadcn component |
|---|---|
| Sort dropdown | `Select` |
| Grid / list toggle | `ToggleGroup` |
| Buttons (Show in Finder, Resume, Add folder) | `Button` |
| Progress bars | `Progress` |
| Book cards | `Card` |
| Sidebar | `Sidebar` |
| Search books and highlights (⌘K) | `Command` in a `Dialog` |
| Reader TOC drawer | `Sheet` |
| Reader settings (font size, width, theme) | `Popover` + `Slider` + `ToggleGroup` |
| Highlight note | `Popover` + `Textarea` |
| Import / error messages | `Sonner` toast |
| Book context menu (reveal, remove, mark finished) | `ContextMenu` |

Rules:
- The book text is in a shadow root with its own reading CSS. Tailwind preflight and shadcn styles do not reach it.
- Phase 1 sets the shadcn CSS variables to the mock values and checks the result against the mock, so shadcn's defaults do not replace the mock look.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Disk
    F[~/…/readings/*.epub]
    C[App Support/Lampwick/books/&lt;id&gt;/  extracted files]
    DB[(library.sqlite + FTS5)]
  end
  subgraph Rust core
    W[Folder watcher - notify]
    I[Importer: unzip, OPF, TOC, cover, text]
    P[book:// protocol handler]
    CMD[Commands: list, progress, search, highlights]
  end
  subgraph WebView - React + shadcn
    L[Library screen]
    R[Reader screen]
  end
  F --> W --> I --> C
  I --> DB
  L -- invoke --> CMD --> DB
  R -- invoke --> CMD
  R -- loads chapter XHTML, images --> P --> C
```

### Import flow

```mermaid
sequenceDiagram
  participant FS as readings folder
  participant W as Watcher
  participant I as Importer (background thread)
  participant DB as SQLite
  participant UI as Library UI
  FS->>W: new or changed .epub (FSEvents)
  W->>I: path (debounced 500 ms)
  I->>I: hash file, skip if already known
  I->>I: unzip to books/<id>, read container.xml, OPF, nav/NCX
  I->>DB: book row, spine, TOC, cover path
  I->>DB: chapter plain text into FTS5
  I-->>UI: event "library-changed"
  UI->>DB: list books (invoke)
```

### Reader flow (continuous scroll)

```mermaid
sequenceDiagram
  participant U as User
  participant R as Reader
  participant P as book:// protocol
  participant DB as SQLite
  U->>R: open book
  R->>DB: get spine, TOC, last position
  R->>P: fetch chapter N XHTML
  R->>R: mount in shadow root (book CSS isolated), restore scroll
  U->>R: scrolls (native, compositor thread)
  R->>R: IntersectionObserver marks the visible block
  R->>DB: save position (debounced 1 s)
  R->>P: near the end: prefetch chapter N+1, append below
```

## 4. Performance rules

- Native scrolling only. No scroll listeners, no JS smooth-scroll, no scroll hijack.
- Position tracking with `IntersectionObserver`, saved with a 1 s debounce.
- Keep at most 3 chapters in the DOM (previous, current, next). Use `content-visibility: auto`
  on chapter sections.
- Images: `loading="lazy"`, `decoding="async"`. Covers come as small thumbnails made at import.
- No animation loops. CSS transitions only on hover and open/close.
- All EPUB work (unzip, parse, index) runs in Rust on a background thread.
- Budgets: cold start < 500 ms, chapter open < 100 ms, idle CPU ~0%, RAM < 150 MB.

## 5. Build phases

Each phase is one crew task (one planner, one worker, one reviewer), run one after another.

1. **Scaffold**: Tauri 2 + React 19 + Vite + Tailwind v4 + shadcn/ui (themed to the mock). Window with the mock's title bar
   (`titleBarStyle: Overlay`). Design tokens and bundled fonts.
   *Check:* `pnpm tauri dev` opens an empty window styled like the mock.
2. **Rust core**: SQLite schema, EPUB importer (EPUB 2 and 3: OPF, nav.xhtml or NCX,
   cover), content normalizer (section 5c), `book://` protocol, folder watcher, commands.
   *Check:* copy 3 real EPUBs into the folder in Finder; rows and covers appear; delete one and
   it goes away; unit tests on sample EPUBs.
3. **Library screen**: sidebar, filters with counts, sort, grid/list, Continue reading,
   generated covers when a book has no cover, add/remove folder (native picker), Show in Finder.
   *Check:* matches the mock side by side.
4. **Reader**: every item in section 5b, except highlights and search.
   "Time left" = words left / 230 wpm.
   *Check:* open a 600-page book; scroll stays smooth; reopen returns to the same paragraph.
5. **Search and highlights**: the highlight and search items in section 5b.
   *Check:* search returns results in < 50 ms; highlights survive restart.
6. **Package**: `pnpm tauri build` to a `.app` and `.dmg` (unsigned, local use).

## 5a. Exact look rule

- The mock is the spec. Every color, size, spacing, radius, shadow and font weight
  comes from the inline styles in `design-mock/Main.dc.html`.
- shadcn components are restyled until they match. Where a shadcn default differs
  from the mock (heights, borders, focus rings, the Select arrow, the progress bar height),
  the mock wins.
- Acceptance check for each screen: a screenshot of the app and a screenshot of the
  mock at 1440×900, compared side by side. No visible difference is allowed.

## 5b. Reader features

Confirmed by the user. Where this list and `Reader.dc.html` differ, the mock wins.

**Scroll and navigation**
- Each chapter is one long page with continuous vertical scroll.
- **Bottom chapter bar** (mock): 3px chapter progress line, "‹ Chapter 2" and
  "Chapter 4 ›" buttons, and in the center the chapter title and "18 min left in chapter".
  The next chapter loads in place.
- Keyboard: ← / → for the previous / next chapter, Space / Shift+Space to page down / up,
  J / K, Home / End.
- Back / forward history after jumping through links (⌘[ and ⌘]).

**Book panel (right side, 340px, mock)**
- Toggle button in the top bar. Book header: cover, title, author, file name,
  6px book progress bar, "41% complete", "About 3 hours left".
- Tabs: **Contents** | **Highlights**.
- Contents: the current chapter is a white card with its sections. The current section has a
  teal pill and a dot, and updates as you scroll. Other chapters show their progress % on the right.
- Highlights tab: a list of highlights, or the empty state from the mock.

**Top bar (52px, mock)**
- Traffic lights, "‹ Library" back link, "**Book title** · 3. Chapter" in the center.
- Buttons: Search in book, "Aa" text settings, Add bookmark, Book panel toggle.
- The bar stays fixed (as in the mock).

**Bookmarks** (button in the mock)
- Bookmark the current position. Bookmarks are listed in the Highlights tab.

**Book content styling (mock)**
- 680px column, Literata 19px, line height 1.75, `#24262B`.
- Chapter label: Inter 13px uppercase teal; h1 40px; h2 26px.
- Code: JetBrains Mono 14px on `#F5F5F7`, 10px radius, 1px border.
- Note callouts: `#EEF6F5` box, Inter 15px, bold "Note" label.

### 5c. One reading experience for every EPUB (core rule)

Every EPUB looks and works the same, whatever the publisher or format (EPUB 2 or 3,
Manning, Yale, Profile, others). The reading experience comes from the app, not from the book.

**Normalize once, at import (Rust):**
- Drop the publisher's CSS, inline `style`, fonts and fixed sizes. Keep only the structure.
- Map each publisher's markup to a small set of semantic elements:

  | Normalized element | Examples from publishers |
  |---|---|
  | chapter label + `h1` | "Chapter 3", `h1`–`h3` with classes like `chapter-title`, `ct`, `chap-num` |
  | `h2` / `h3` sections | headings, or `p` elements with heading classes |
  | code block | `pre`, `pre.programlisting`, Manning `code-listing`, `div.code` |
  | inline code | `code`, `tt`, `span.code`, `span.literal` |
  | note / tip / warning box | `aside`, `data-type="note"`, `div.note`, `div.sidebar`, `.callout` |
  | figure + caption | `figure`, `div.figure`, `img` + caption `p` |
  | footnote | `epub:type="footnote"`, `noteref`, `a` to a notes file |
  | table, quote, lists | standard elements, unchanged |

- Publisher mappings are a rule table in one file. A new publisher means a new row, not new code.
- Unknown markup falls back to plain paragraphs and headings, so it still reads well.
- Build the section list for the Contents panel from the NCX or nav, plus the `h2`/`h3`
  headings found in the text. Count words per chapter for "min left".
- Save the normalized XHTML in the app's data folder. The original EPUB is never changed.

**Render (WebView):** one reading stylesheet (section 5b content styling) applies to the
normalized markup, so every book matches `Reader.dc.html`. Rendering does no clean-up work,
so it stays fast.

**Acceptance check:** open a chapter with code and a note from each of the 3 test books and
the generated EPUB 3 file. Each one matches the mock's typography and layout.

**Display settings ("Aa")**
- Font size, line height, column width, serif (Literata) or sans (Inter),
  theme: light / sepia / dark. Settings are saved for every book.

**Content**
- Code blocks: monospace, horizontal scroll, and a "Copy" button.
- Figures: click to open full size (zoom).
- Footnotes and cross-references: open in a popover, without leaving the page.
- Internal links go to the correct chapter and anchor.

**Highlights and notes**
- Select text, then pick a highlight color (yellow, blue, green, pink) or add a note.
- Highlights panel in the book, and the Highlights view in the library sidebar.
- Copy a highlight with its citation (book, chapter).

**Search**
- Search in the current book, with results grouped by chapter and the match highlighted
  in the text.
- ⌘K search across all books and highlights (as in the mock sidebar).

**Progress**
- Resume at the exact paragraph.
- Book % and "about N hours left", as in the mock's Continue reading card.
- Mark a book as finished.

## 6. Decisions log

- Reader mock received (`Reader.dc.html`). The panel is on the right, and the chapter
  progress bar is at the bottom.
- Highlights and bookmarks are in v1, with every feature in the designs.
- The first launch asks for the books folder.
- The feature list in 5b is confirmed.
- No open questions. Ready to build Phase 1.
- Test books in `readings/`: three EPUB 2 books with an NCX table of contents
  (Yale UP, Profile Books, Manning "Acing the System Design Interview", 3–11 MB).
  None is EPUB 3, and none uses `data-type` markup. Phase 2 adds a small generated EPUB 3 test file
  (nav.xhtml, `data-type` note and code markup), so both formats and the `data-type` styles are tested.
- A deleted book file never deletes data: the book is marked missing (`missing_at`) and keeps
  progress, bookmarks and highlights. If the file comes back, the same book is reused (Phase 2).
- `progress.percent` is stored on a 0–100 scale. The reader (Phase 4) writes it that way.
- Removing a folder: a hover "×" on the Source folder card (the mock has no control for it).

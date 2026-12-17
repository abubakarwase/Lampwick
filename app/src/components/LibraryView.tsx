import { lazy, Suspense, useMemo, useRef } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { BookGrid } from "@/components/BookGrid";
import { ContinueReading } from "@/components/ContinueReading";
import { HintBox } from "@/components/Setup";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { BookSummary, Folder, OpenTarget } from "@/lib/api";
import {
  continueList,
  filterBooks,
  sortBooks,
  type BookFilter,
  type LibraryFilter,
  type SortKey,
  type ViewMode,
} from "@/lib/library";

const HighlightsView = lazy(() =>
  import("@/components/HighlightsView").then((m) => ({
    default: m.HighlightsView,
  })),
);

const SearchResults = lazy(() =>
  import("@/components/SearchResults").then((m) => ({
    default: m.SearchResults,
  })),
);

interface LibraryViewProps {
  books: BookSummary[];
  folders: Folder[];
  filter: LibraryFilter;
  query: string;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onOpenBook: (bookId: number, at?: OpenTarget) => void;
  onMarkUnfinished: (bookId: number) => void;
}

const SORT_LABELS: Record<SortKey, string> = {
  recent: "Recently opened",
  title: "Title",
  author: "Author",
  added: "Date added",
};

const FILTER_TITLES: Record<BookFilter, string> = {
  all: "All books",
  reading: "Currently reading",
  finished: "Finished",
  "not-started": "Not started",
};

export function LibraryView({
  books,
  folders,
  filter,
  query,
  sort,
  onSortChange,
  view,
  onViewChange,
  onOpenBook,
  onMarkUnfinished,
}: LibraryViewProps) {
  const scrollRef = useRef<HTMLElement>(null);
  const nonMissingCount = useMemo(
    () => books.filter((b) => !b.missing).length,
    [books],
  );

  const continuing = useMemo(() => continueList(books), [books]);

  const visibleBooks = useMemo(() => {
    if (filter === "highlights") return [];
    const filtered = filterBooks(books, filter, query);
    return sortBooks(filtered, sort);
  }, [books, filter, query, sort]);

  if (filter === "highlights") {
    return (
      <main className="box-border flex min-w-0 flex-1 flex-col gap-8 overflow-y-auto px-10 pt-7 pb-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-[6px]">
            <h1 className="m-0 text-[28px] font-semibold tracking-[-0.01em] text-foreground">
              Highlights
            </h1>
            <p className="m-0 text-muted-foreground">
              Highlights from all your books
            </p>
          </div>
        </header>
        <Suspense fallback={null}>
          <HighlightsView books={books} onOpenBook={onOpenBook} />
        </Suspense>
      </main>
    );
  }

  const trimmedQuery = query.trim();
  const showContinue =
    filter === "all" && trimmedQuery.length === 0 && continuing.length > 0;
  const sectionHeading =
    trimmedQuery.length > 0
      ? `Results for "${trimmedQuery}"`
      : FILTER_TITLES[filter];

  const subtitle = `${nonMissingCount} ${
    nonMissingCount === 1 ? "EPUB" : "EPUBs"
  } found in your readings ${folders.length > 1 ? "folders" : "folder"}`;

  return (
    <main
      ref={scrollRef}
      className="[overflow-anchor:none] box-border flex min-w-0 flex-1 flex-col gap-8 overflow-y-auto px-10 pt-7 pb-10"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-[6px]">
          <h1 className="m-0 text-[28px] font-semibold tracking-[-0.01em] text-foreground">
            Library
          </h1>
          <p className="m-0 text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-[10px]">
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            Sort
            <Select
              value={sort}
              items={SORT_LABELS}
              onValueChange={(value) => {
                if (value) onSortChange(value as SortKey);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Recently opened</SelectItem>
                <SelectItem value="title">Title</SelectItem>
                <SelectItem value="author">Author</SelectItem>
                <SelectItem value="added">Date added</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <ToggleGroup
            aria-label="View"
            value={[view]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "grid" || next === "list") {
                onViewChange(next);
              }
            }}
          >
            <ToggleGroupItem value="grid" aria-label="Grid view">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="4" y="4" width="7" height="7" rx="1" />
                <rect x="13" y="4" width="7" height="7" rx="1" />
                <rect x="4" y="13" width="7" height="7" rx="1" />
                <rect x="13" y="13" width="7" height="7" rx="1" />
              </svg>
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="List view">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
              </svg>
            </ToggleGroupItem>
          </ToggleGroup>

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (folders[0]) {
                void revealItemInDir(folders[0].path);
              }
            }}
            className="h-9 cursor-pointer rounded-lg border-input bg-white px-[14px] text-[13px] font-medium text-foreground shadow-none hover:bg-muted focus-visible:border-input focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:translate-y-0"
          >
            Show in Finder
          </Button>
        </div>
      </header>

      {showContinue && (
        <ContinueReading books={continuing} onOpenBook={onOpenBook} />
      )}

      <section
        aria-labelledby="books-heading"
        className="flex flex-col gap-[14px]"
      >
        <h2
          id="books-heading"
          className="m-0 text-[15px] font-semibold text-foreground"
        >
          {sectionHeading}
        </h2>

        {books.length === 0 ? (
          <p className="m-0 py-6 text-[13px] text-muted-foreground">
            No EPUBs yet.
          </p>
        ) : visibleBooks.length === 0 ? (
          <p className="m-0 py-6 text-[13px] text-muted-foreground">
            {trimmedQuery.length > 0
              ? `No books match "${trimmedQuery}".`
              : "No books here."}
          </p>
        ) : (
          <BookGrid
            books={visibleBooks}
            view={view}
            onOpenBook={onOpenBook}
            onMarkUnfinished={onMarkUnfinished}
            scrollRef={scrollRef}
          />
        )}
      </section>

      {trimmedQuery.length >= 2 && (
        <Suspense fallback={null}>
          <SearchResults query={trimmedQuery} onOpenBook={onOpenBook} />
        </Suspense>
      )}

      <HintBox />
    </main>
  );
}

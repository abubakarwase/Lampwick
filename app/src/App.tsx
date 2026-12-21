import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { LibraryView } from "@/components/LibraryView";
import { Setup } from "@/components/Setup";
import { Sidebar } from "@/components/Sidebar";
import { TitleBar } from "@/components/TitleBar";
import { useLibrary } from "@/hooks/useLibrary";
import { perfMark, setFinished, type OpenTarget } from "@/lib/api";
import {
  counts,
  type LibraryFilter,
  type SortKey,
  type ViewMode,
} from "@/lib/library";

const Reader = lazy(() =>
  import("@/components/reader/Reader").then((m) => ({ default: m.Reader })),
);

type Route =
  | { name: "library" }
  | { name: "reader"; bookId: number; at?: OpenTarget };

function readerFallbackBg(): string {
  try {
    const raw = localStorage.getItem("readings.reader");
    if (raw) {
      const parsed = JSON.parse(raw) as { theme?: unknown };
      if (parsed?.theme === "dark") return "#18191C";
      if (parsed?.theme === "sepia") return "#FDFBF7";
    }
  } catch {
  }
  return "#FFFFFF";
}

export default function App() {
  const { folders, books, home, addFolder, removeFolder, refreshLibrary, refresh } =
    useLibrary();
  const [route, setRoute] = useState<Route>({ name: "library" });
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [view, setView] = useState<ViewMode>("grid");

  const readyMarkedRef = useRef(false);
  useEffect(() => {
    if (folders !== null && !readyMarkedRef.current) {
      readyMarkedRef.current = true;
      perfMark("library-ready");
    }
  }, [folders]);

  const bookCounts = useMemo(() => counts(books), [books]);

  const handleOpenBook = useCallback((bookId: number, at?: OpenTarget) => {
    setRoute({ name: "reader", bookId, at });
  }, []);

  const handleMarkUnfinished = useCallback(
    async (bookId: number) => {
      await setFinished(bookId, false);
      await refresh();
    },
    [refresh],
  );

  const handleQueryChange = useCallback((next: string) => {
    setQuery(next);
    if (next.trim().length > 0) {
      setFilter((prev) => (prev === "highlights" ? "all" : prev));
    }
  }, []);

  const handleBack = useCallback(() => {
    setRoute({ name: "library" });
    void refresh();
  }, [refresh]);

  if (folders === null) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <TitleBar />
        <div className="min-h-0 flex-1 bg-background" />
      </div>
    );
  }

  if (folders.length === 0) {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <TitleBar />
        <Setup onAddFolder={addFolder} />
      </div>
    );
  }

  if (route.name === "reader") {
    return (
      <Suspense
        fallback={
          <div
            className="h-screen"
            style={{ background: readerFallbackBg() }}
          />
        }
      >
        <Reader bookId={route.bookId} at={route.at} onBack={handleBack} />
      </Suspense>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar
          filter={filter}
          onFilterChange={setFilter}
          query={query}
          onQueryChange={handleQueryChange}
          counts={bookCounts}
          folders={folders}
          home={home}
          onAddFolder={addFolder}
          onRemoveFolder={removeFolder}
          onRefresh={refreshLibrary}
        />
        <LibraryView
          books={books}
          folders={folders}
          filter={filter}
          query={query}
          sort={sort}
          onSortChange={setSort}
          view={view}
          onViewChange={setView}
          onOpenBook={handleOpenBook}
          onMarkUnfinished={handleMarkUnfinished}
        />
      </div>
    </div>
  );
}

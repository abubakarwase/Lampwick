import { memo, useEffect, useRef, useState } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import type { Folder } from "@/lib/api";
import {
  folderName,
  tildePath,
  type LibraryCounts,
  type LibraryFilter,
} from "@/lib/library";

interface SidebarProps {
  filter: LibraryFilter;
  onFilterChange: (filter: LibraryFilter) => void;
  query: string;
  onQueryChange: (query: string) => void;
  counts: LibraryCounts;
  folders: Folder[];
  home: string;
  onAddFolder: (path: string) => Promise<void>;
  onRemoveFolder: (id: number) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const NAV_ITEMS: {
  id: LibraryFilter;
  label: string;
  countKey?: keyof LibraryCounts;
}[] = [
  { id: "all", label: "All books", countKey: "all" },
  { id: "reading", label: "Currently reading", countKey: "reading" },
  { id: "finished", label: "Finished", countKey: "finished" },
  { id: "not-started", label: "Not started", countKey: "notStarted" },
  { id: "highlights", label: "Highlights" },
];

function NavIcon({ id }: { id: LibraryFilter }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {id === "all" && (
        <>
          <path d="M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2Z" />
          <path d="M4 19a2 2 0 0 0 2 2h12" />
        </>
      )}
      {id === "reading" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )}
      {id === "finished" && <path d="M5 12.5 10 17l9-10" />}
      {id === "not-started" && <path d="M6 3h12v18l-6-4-6 4Z" />}
      {id === "highlights" && (
        <>
          <path d="m9 11-6 6v3h9l3-3" />
          <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
        </>
      )}
    </svg>
  );
}

export const Sidebar = memo(function Sidebar({
  filter,
  onFilterChange,
  query,
  onQueryChange,
  counts,
  folders,
  home,
  onAddFolder,
  onRemoveFolder,
  onRefresh,
}: SidebarProps) {
  const [addError, setAddError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === "k" || e.key === "K" || e.code === "KeyK")
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleAddFolder = async () => {
    setAddError(null);
    try {
      const selected = await open({ directory: true, multiple: false });
      if (typeof selected === "string") {
        await onAddFolder(selected);
      }
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveFolder = async (id: number) => {
    const confirmed = await ask(
      "Remove this folder from Lampwick? The EPUB files stay in Finder.",
      { title: "Remove folder", kind: "warning" },
    );
    if (!confirmed) return;
    setAddError(null);
    try {
      await onRemoveFolder(id);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setAddError(null);
    try {
      await onRefresh();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <nav
      aria-label="Library sections"
      className="box-border flex w-[232px] flex-none flex-col gap-5 overflow-y-auto border-r border-sidebar-border bg-sidebar px-3 py-4"
    >
      <label className="flex h-9 items-center gap-2 rounded-lg border border-input bg-white px-[10px] text-muted-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary">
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
          className="shrink-0"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span className="sr-only">Search books</span>
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onQueryChange("");
            }
          }}
          placeholder="Search books and highlights"
          className="w-full border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>

      <div className="flex flex-col gap-[2px]">
        <div className="px-[10px] pb-[6px] text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          Library
        </div>
        {NAV_ITEMS.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onFilterChange(item.id)}
              className={`flex min-h-9 w-full cursor-pointer items-center gap-[10px] rounded-lg px-[10px] text-left text-[14px] transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                active
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                  : "font-normal text-sidebar-foreground hover:bg-muted"
              }`}
            >
              <NavIcon id={item.id} />
              <span className="flex-1">{item.label}</span>
              {item.countKey && (
                <span
                  className={
                    active
                      ? "font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground"
                  }
                >
                  {counts[item.countKey]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-[10px] text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          Source folder
          <button
            type="button"
            title="Refresh library"
            aria-label="Refresh library"
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default disabled:opacity-50"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={refreshing ? "shrink-0 animate-spin" : "shrink-0"}
            >
              <path d="M21 12a9 9 0 1 1-3-6.7" />
              <path d="M21 4v5h-5" />
            </svg>
          </button>
        </div>
        {folders.map((folder) => (
          <div
            key={folder.id}
            className="group relative mx-1 flex flex-col gap-2 rounded-[10px] border border-input bg-white p-3"
          >
            <div className="flex items-center gap-2 pr-5 font-semibold text-foreground">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="shrink-0"
              >
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
              <span className="truncate">{folderName(folder.path)}</span>
            </div>
            <div className="text-[12px] leading-[1.45] break-all text-muted-foreground">
              {tildePath(folder.path, home)}
            </div>
            <div className="flex items-center gap-[6px] text-[12px] text-[#2B5A3A]">
              <span
                aria-hidden="true"
                className="size-[7px] shrink-0 rounded-full bg-[#2E9E5B]"
              />
              Watching for new EPUBs
            </div>
            <button
              type="button"
              aria-label="Remove folder"
              onClick={() => void handleRemoveFolder(folder.id)}
              className="absolute top-2 right-2 flex size-5 cursor-pointer items-center justify-center rounded text-[14px] leading-none text-muted-foreground opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => void handleAddFolder()}
          className="mx-1 min-h-9 cursor-pointer rounded-lg border border-dashed border-[#C9C9CF] bg-transparent text-[13px] text-[#3A3C42] transition-colors duration-100 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          + Add another folder
        </button>
        {addError && (
          <p className="mx-1 my-0 text-[12px] text-[#C2410C]">{addError}</p>
        )}
      </div>
    </nav>
  );
});

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import {
  searchBook,
  type ChapterInfo,
  type SearchHit,
} from "@/lib/api";
import { splitSnippet } from "@/lib/highlights";

export interface ActiveSearchHit {
  chapterIdx: number;
  block: number;
  query: string;
}

interface SearchPanelProps {
  bookId: number;
  chapters: readonly ChapterInfo[];
  query: string;
  activeHit: ActiveSearchHit | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (query: string) => void;
  onSelectHit: (hit: SearchHit) => void;
  onClose: () => void;
}

interface ChapterGroup {
  chapterIdx: number;
  title: string;
  hits: SearchHit[];
}

const MAX_RESULTS = 300;

export function SearchPanel({
  bookId,
  chapters,
  query,
  activeHit,
  inputRef,
  onQueryChange,
  onSelectHit,
  onClose,
}: SearchPanelProps) {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [inputRef]);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setHasSearched(false);
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      const t0 = import.meta.env.DEV ? performance.now() : 0;
      void searchBook(bookId, trimmed)
        .then((results) => {
          if (reqIdRef.current !== reqId) return;
          setHits(results);
          setHasSearched(true);
          setError(null);
          if (import.meta.env.DEV) {
            const ms = Math.round((performance.now() - t0) * 10) / 10;
            console.debug("searchBook", trimmed, "->", results.length, "in", ms, "ms");
          }
        })
        .catch((err: unknown) => {
          if (reqIdRef.current !== reqId) return;
          setHits([]);
          setHasSearched(true);
          setError(err instanceof Error ? err.message : String(err));
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      reqIdRef.current += 1;
    };
  }, [bookId, query]);

  const chapterTitles = useMemo(() => {
    const map = new Map<number, string>();
    for (let i = 0; i < chapters.length; i += 1) {
      const ch = chapters[i];
      const trimmed = ch.title?.trim();
      map.set(
        ch.idx,
        trimmed && trimmed.length > 0 ? trimmed : `Chapter ${ch.idx + 1}`,
      );
    }
    return map;
  }, [chapters]);

  const groups = useMemo(() => {
    const out: ChapterGroup[] = [];
    let current: ChapterGroup | null = null;
    for (let i = 0; i < hits.length; i += 1) {
      const hit = hits[i];
      if (!current || current.chapterIdx !== hit.chapterIdx) {
        current = {
          chapterIdx: hit.chapterIdx,
          title:
            chapterTitles.get(hit.chapterIdx) ??
            `Chapter ${hit.chapterIdx + 1}`,
          hits: [],
        };
        out.push(current);
      }
      current.hits.push(hit);
    }
    return out;
  }, [hits, chapterTitles]);

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  let statusText: string | null = null;
  if (error) {
    statusText = error;
  } else if (hasSearched && query.trim()) {
    if (hits.length === 0) {
      statusText = "No results";
    } else if (hits.length >= MAX_RESULTS) {
      statusText = "Results are limited to the first 300";
    } else if (hits.length === 1) {
      statusText = "1 result";
    } else {
      statusText = `${hits.length} results`;
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-col gap-2 border-b border-[var(--rd-border)] px-4 pt-4 pb-3">
        <div className="flex items-center gap-2">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[8px] border border-[#E1E1E5] bg-[var(--rd-bg)] px-[10px] text-[var(--rd-muted)] focus-within:border-[#0F766E]">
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
              className="flex-none"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="sr-only">Search in this book</span>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Search in this book"
              autoFocus
              className="w-full min-w-0 border-0 bg-transparent text-[13px] text-[var(--rd-text)] outline-none placeholder:text-[var(--rd-muted)]"
            />
          </label>
          <button
            type="button"
            aria-label="Close search"
            onClick={onClose}
            className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-[18px] leading-none text-[var(--rd-muted)] hover:bg-[var(--rd-hover)] hover:text-[var(--rd-heading)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            ×
          </button>
        </div>

        {statusText ? (
          <div
            role="status"
            aria-live="polite"
            className={`text-[12px] ${
              error ? "text-[#C2410C]" : "text-[var(--rd-muted)]"
            }`}
          >
            {statusText}
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-2 pb-5">
        {groups.map((group) => (
          <div key={group.chapterIdx} className="flex flex-col gap-[2px]">
            <div className="px-[10px] pt-3 pb-[6px] text-[11px] font-semibold tracking-[0.06em] uppercase text-[var(--rd-muted)]">
              {group.title}
            </div>
            {group.hits.map((hit) => {
              const isActive =
                activeHit != null &&
                activeHit.chapterIdx === hit.chapterIdx &&
                activeHit.block === hit.block;
              const parts = splitSnippet(hit.snippet);

              return (
                <button
                  key={`${hit.chapterIdx}-${hit.block}`}
                  type="button"
                  onClick={() => onSelectHit(hit)}
                  className={`w-full cursor-pointer rounded-[8px] border-0 px-[10px] py-2 text-left font-serif text-[14px] leading-[1.5] text-[var(--rd-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                    isActive
                      ? "bg-[var(--rd-accent-bg)]"
                      : "bg-transparent hover:bg-[var(--rd-hover)]"
                  }`}
                >
                  <span className="line-clamp-3">
                    {parts.map((part, idx) =>
                      part.hit ? (
                        <mark
                          key={idx}
                          className="rounded-[3px] bg-[var(--rd-accent-bg)] px-[1px] font-semibold text-[var(--rd-accent-text)]"
                        >
                          {part.text}
                        </mark>
                      ) : (
                        <span key={idx}>{part.text}</span>
                      ),
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

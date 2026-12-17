import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteHighlight,
  searchAll,
  type GlobalSearch,
  type LibraryHighlight,
  type OpenTarget,
} from "@/lib/api";
import { citation, splitSnippet, SWATCH } from "@/lib/highlights";

interface SearchResultsProps {
  query: string;
  onOpenBook: (bookId: number, at: OpenTarget) => void;
}

export function SearchResults({ query, onOpenBook }: SearchResultsProps) {
  const [results, setResults] = useState<GlobalSearch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const reqId = ++reqIdRef.current;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults(null);
      setError(null);
      return;
    }

    const timer = window.setTimeout(() => {
      const t0 = import.meta.env.DEV ? performance.now() : 0;
      void searchAll(trimmed)
        .then((res) => {
          if (!mountedRef.current || reqIdRef.current !== reqId) return;
          setResults(res);
          setError(null);
          if (import.meta.env.DEV) {
            const ms = Math.round((performance.now() - t0) * 10) / 10;
            console.debug(
              "searchAll",
              trimmed,
              "->",
              res.highlights.length,
              "highlights,",
              res.hits.length,
              "hits in",
              ms,
              "ms",
            );
          }
        })
        .catch((err: unknown) => {
          if (!mountedRef.current || reqIdRef.current !== reqId) return;
          setResults(null);
          setError(err instanceof Error ? err.message : String(err));
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      reqIdRef.current += 1;
    };
  }, [query]);

  const handleCopy = useCallback((h: LibraryHighlight) => {
    const formatted = citation(
      h.text,
      h.bookTitle,
      h.bookAuthor,
      h.chapterTitle,
    );
    void navigator.clipboard.writeText(formatted).catch((err: unknown) => {
      if (!mountedRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    });
  }, []);

  const handleDelete = useCallback((id: number) => {
    void deleteHighlight(id)
      .then(() => {
        if (!mountedRef.current) return;
        setResults((prev) =>
          prev
            ? {
                ...prev,
                highlights: prev.highlights.filter((item) => item.id !== id),
              }
            : prev,
        );
      })
      .catch((err: unknown) => {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const trimmed = query.trim();
  if (trimmed.length < 2) return null;
  if (!error && (!results || (results.highlights.length === 0 && results.hits.length === 0))) {
    return null;
  }

  return (
    <div className="flex flex-col gap-8">
      {error && (
        <p role="alert" className="m-0 text-[13px] text-[#C2410C]">
          {error}
        </p>
      )}

      {results && results.highlights.length > 0 && (
        <section
          aria-labelledby="search-highlights-heading"
          className="flex flex-col gap-[14px]"
        >
          <h2
            id="search-highlights-heading"
            className="m-0 text-[15px] font-semibold text-foreground"
          >
            Highlights
          </h2>
          <div className="flex flex-col gap-2">
            {results.highlights.map((h) => {
              const chTitle =
                h.chapterTitle?.trim() || `Chapter ${h.chapterIdx + 1}`;
              const noteText = h.note?.trim() ?? "";

              const body = (
                <>
                  <div className="line-clamp-3 font-serif text-[14px] leading-[1.5] text-[#1A1B1F]">
                    {h.text}
                  </div>
                  {noteText ? (
                    <div className="flex items-start gap-1.5 text-[13px] leading-[1.5] text-muted-foreground">
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="mt-[4px] flex-none"
                      >
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                      <span className="line-clamp-3 min-w-0">{noteText}</span>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                    <span className="truncate">
                      {h.bookTitle} · {chTitle}
                    </span>
                    {h.bookMissing && (
                      <span className="rounded-full bg-[#F0F0F2] px-2 py-[2px] text-[12px] text-[#5E6066]">
                        File missing
                      </span>
                    )}
                  </div>
                </>
              );

              return (
                <div
                  key={h.id}
                  className={`group relative rounded-[10px] border border-[#E7E7EA] bg-white ${
                    h.bookMissing ? "opacity-50" : "hover:bg-[#F0F0F2]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2.5 bottom-2.5 left-[6px] w-[3px] rounded-[2px]"
                    style={{ backgroundColor: SWATCH[h.color] }}
                  />
                  {h.bookMissing ? (
                    <div className="flex cursor-default flex-col gap-[6px] py-3 pr-[14px] pl-[18px] text-left">
                      {body}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenBook(h.bookId, {
                          chapterIdx: h.chapterIdx,
                          block: h.startBlock,
                        })
                      }
                      className="flex w-full cursor-pointer flex-col gap-[6px] rounded-[10px] border-0 bg-transparent py-3 pr-[14px] pl-[18px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                    >
                      {body}
                    </button>
                  )}

                  <div className="absolute top-2 right-2 flex items-center gap-0.5 rounded-[6px] bg-white/95 p-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label="Copy with citation"
                      onClick={() => handleCopy(h)}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[#3A3C42] hover:bg-[#F0F0F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <rect
                          width="14"
                          height="14"
                          x="8"
                          y="8"
                          rx="2"
                          ry="2"
                        />
                        <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      aria-label="Delete highlight"
                      onClick={() => handleDelete(h.id)}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[#3A3C42] hover:bg-[#F0F0F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 6h18" />
                        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      </svg>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {results && results.hits.length > 0 && (
        <section
          aria-labelledby="search-text-heading"
          className="flex flex-col gap-[14px]"
        >
          <h2
            id="search-text-heading"
            className="m-0 text-[15px] font-semibold text-foreground"
          >
            In book text
          </h2>
          <div className="flex flex-col gap-2">
            {results.hits.map((hit) => {
              const chTitle =
                hit.chapterTitle?.trim() || `Chapter ${hit.chapterIdx + 1}`;
              const parts = splitSnippet(hit.snippet);

              const body = (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                    <span className="truncate">
                      {hit.bookTitle} · {chTitle}
                    </span>
                    {hit.bookMissing && (
                      <span className="rounded-full bg-[#F0F0F2] px-2 py-[2px] text-[12px] text-[#5E6066]">
                        File missing
                      </span>
                    )}
                  </div>
                  <div className="line-clamp-3 font-serif text-[14px] leading-[1.5] text-[#1A1B1F]">
                    {parts.map((part, idx) =>
                      part.hit ? (
                        <mark
                          key={idx}
                          className="rounded-[3px] bg-[#E6F2F0] px-[1px] font-semibold text-[#0B4F4A]"
                        >
                          {part.text}
                        </mark>
                      ) : (
                        <span key={idx}>{part.text}</span>
                      ),
                    )}
                  </div>
                </>
              );

              if (hit.bookMissing) {
                return (
                  <div
                    key={`${hit.bookId}-${hit.chapterIdx}-${hit.block}`}
                    className="flex cursor-default flex-col gap-[6px] rounded-[10px] border border-[#E7E7EA] bg-white px-[14px] py-3 text-left opacity-50"
                  >
                    {body}
                  </div>
                );
              }

              return (
                <button
                  key={`${hit.bookId}-${hit.chapterIdx}-${hit.block}`}
                  type="button"
                  onClick={() =>
                    onOpenBook(hit.bookId, {
                      chapterIdx: hit.chapterIdx,
                      block: hit.block,
                      query: trimmed,
                    })
                  }
                  className="flex w-full cursor-pointer flex-col gap-[6px] rounded-[10px] border border-[#E7E7EA] bg-white px-[14px] py-3 text-left hover:bg-[#F0F0F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                >
                  {body}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

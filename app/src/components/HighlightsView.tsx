import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookCover } from "@/components/BookCover";
import {
  deleteHighlight,
  listAllHighlights,
  onLibraryChanged,
  type BookSummary,
  type LibraryHighlight,
  type OpenTarget,
} from "@/lib/api";
import { citation, SWATCH } from "@/lib/highlights";

interface HighlightsViewProps {
  books: readonly BookSummary[];
  onOpenBook: (bookId: number, at: OpenTarget) => void;
}

interface BookHighlightGroup {
  bookId: number;
  bookTitle: string;
  bookAuthor: string | null;
  bookMissing: boolean;
  coverUrl: string | null;
  highlights: LibraryHighlight[];
}

export function HighlightsView({ books, onOpenBook }: HighlightsViewProps) {
  const [highlights, setHighlights] = useState<LibraryHighlight[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);

  const load = useCallback(() => {
    const reqId = ++reqIdRef.current;
    void listAllHighlights()
      .then((rows) => {
        if (!mountedRef.current || reqIdRef.current !== reqId) return;
        setHighlights(rows);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || reqIdRef.current !== reqId) return;
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    const unlistenPromise = onLibraryChanged(() => {
      load();
    });
    return () => {
      mountedRef.current = false;
      reqIdRef.current += 1;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [load]);

  const coverByBookId = useMemo(() => {
    const map = new Map<number, string | null>();
    for (let i = 0; i < books.length; i += 1) {
      map.set(books[i].id, books[i].coverUrl);
    }
    return map;
  }, [books]);

  const groups = useMemo(() => {
    if (!highlights) return [];
    const byBook = new Map<number, BookHighlightGroup>();
    const ordered: BookHighlightGroup[] = [];
    for (let i = 0; i < highlights.length; i += 1) {
      const h = highlights[i];
      let group = byBook.get(h.bookId);
      if (!group) {
        group = {
          bookId: h.bookId,
          bookTitle: h.bookTitle,
          bookAuthor: h.bookAuthor,
          bookMissing: h.bookMissing,
          coverUrl: coverByBookId.get(h.bookId) ?? null,
          highlights: [],
        };
        byBook.set(h.bookId, group);
        ordered.push(group);
      }
      group.highlights.push(h);
    }
    return ordered;
  }, [highlights, coverByBookId]);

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
        setHighlights((prev) =>
          prev ? prev.filter((item) => item.id !== id) : prev,
        );
      })
      .catch((err: unknown) => {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      });
  }, []);

  if (highlights === null && !error) {
    return null;
  }

  if (highlights !== null && highlights.length === 0 && !error) {
    return (
      <p className="m-0 text-[13px] text-muted-foreground">
        No highlights yet. Select text in a book to add one.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-7">
      {error && (
        <p role="alert" className="m-0 text-[13px] text-[#C2410C]">
          {error}
        </p>
      )}
      {groups.map((group) => {
        const countLabel =
          group.highlights.length === 1
            ? "1 highlight"
            : `${group.highlights.length} highlights`;
        const meta = group.bookAuthor
          ? `${group.bookAuthor} · ${countLabel}`
          : countLabel;

        return (
          <section key={group.bookId} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <BookCover
                id={group.bookId}
                title={group.bookTitle}
                author={group.bookAuthor}
                coverUrl={group.coverUrl}
                size="2xs"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="m-0 truncate text-[15px] font-semibold text-[#1A1B1F]">
                    {group.bookTitle}
                  </h2>
                  {group.bookMissing && (
                    <span className="rounded-full bg-[#F0F0F2] px-2 py-[2px] text-[12px] text-[#5E6066]">
                      File missing
                    </span>
                  )}
                </div>
                <div className="truncate text-[13px] text-muted-foreground">
                  {meta}
                </div>
              </div>
            </div>

            <div className="ml-[44px] flex flex-col gap-2">
              {group.highlights.map((h) => {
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
                    <div className="truncate text-[12px] text-muted-foreground">
                      {chTitle}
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
        );
      })}
    </div>
  );
}

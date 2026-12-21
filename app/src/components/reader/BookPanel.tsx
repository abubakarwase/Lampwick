import { memo, useEffect, useMemo, useRef, useState } from "react";
import { HoverTip } from "@/components/ui/tooltip";
import type { BookDetail, Bookmark, ChapterInfo, Highlight } from "@/lib/api";
import { sortHighlights, SWATCH } from "@/lib/highlights";
import { coverColor } from "@/lib/library";
import { bookTimeLeft, currentSectionIdx } from "@/lib/reader";

type PanelTab = "contents" | "highlights";

interface BookPanelProps {
  book: BookDetail | null;
  currentChapterIdx: number | null;
  block: number;
  percent: number;
  bookmarks: readonly Bookmark[];
  highlights: readonly Highlight[];
  orphanIds: ReadonlySet<number>;
  hidden?: boolean;
  onSelectChapter: (idx: number) => void;
  onSelectSection: (idx: number, anchor: string) => void;
  onSelectBookmark: (bookmark: Bookmark) => void;
  onDeleteBookmark: (id: number) => void;
  onSelectHighlight: (highlight: Highlight) => void;
  onCopyHighlight: (highlight: Highlight) => void;
  onDeleteHighlight: (id: number) => void;
}

function chapterTitle(ch: ChapterInfo): string {
  const trimmed = ch.title?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : `Chapter ${ch.idx + 1}`;
}

function fileNameFromPath(path: string): string {
  const trimmed = path.replace(/[/\\]+$/, "");
  if (!trimmed) return path;
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}

export const BookPanel = memo(function BookPanel({
  book,
  currentChapterIdx,
  block,
  percent,
  bookmarks,
  highlights,
  orphanIds,
  hidden = false,
  onSelectChapter,
  onSelectSection,
  onSelectBookmark,
  onDeleteBookmark,
  onSelectHighlight,
  onCopyHighlight,
  onDeleteHighlight,
}: BookPanelProps) {
  const [tab, setTab] = useState<PanelTab>("contents");
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const [collapsedIdx, setCollapsedIdx] = useState<number | null>(null);
  const currentCardRef = useRef<HTMLDivElement | null>(null);

  const linearChapters = useMemo(
    () => (book ? book.chapters.filter((ch) => ch.linear) : []),
    [book],
  );

  const totalBookWords = useMemo(() => {
    if (!book) return 0;
    let total = 0;
    for (const ch of book.chapters) {
      total += ch.wordCount;
    }
    return total;
  }, [book]);

  const chapterMap = useMemo(() => {
    const map = new Map<number, ChapterInfo>();
    if (book) {
      for (const ch of book.chapters) {
        map.set(ch.idx, ch);
      }
    }
    return map;
  }, [book]);

  const chapterByHref = useMemo(() => {
    const map = new Map<string, ChapterInfo>();
    if (book) {
      for (const ch of book.chapters) {
        map.set(ch.href, ch);
      }
    }
    return map;
  }, [book]);

  const sortedHighlights = useMemo(
    () => sortHighlights(highlights),
    [highlights],
  );

  useEffect(() => {
    if (tab !== "contents") return;
    currentCardRef.current?.scrollIntoView({ block: "nearest" });
  }, [currentChapterIdx, tab]);

  if (!book) {
    return (
      <div className={hidden ? "hidden" : "flex min-h-0 flex-1 flex-col"} />
    );
  }

  const clampedPercent = Math.max(0, Math.min(100, percent));
  const roundedPercent = Math.round(clampedPercent);
  const showCoverImage =
    book.coverUrl !== null && failedCoverUrl !== book.coverUrl;
  const fileName = fileNameFromPath(book.path);

  return (
    <div className={hidden ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
      <div className="flex flex-none flex-col gap-4 border-b border-[var(--rd-border)] px-5 pt-5 pb-4">
        <div className="flex gap-[14px]">
          {showCoverImage ? (
            <img
              src={book.coverUrl!}
              loading="lazy"
              decoding="async"
              alt=""
              aria-hidden="true"
              onError={() => setFailedCoverUrl(book.coverUrl)}
              className="block h-auto w-[72px] flex-none self-start rounded-[4px]"
              style={{
                boxShadow:
                  "0 1px 2px rgba(0,0,0,0.06), 0 3px 8px rgba(0,0,0,0.08)",
                outline: "1px solid rgba(0,0,0,0.08)",
                outlineOffset: "-1px",
              }}
            />
          ) : (
            <div
              aria-hidden="true"
              className="box-border h-[104px] w-[72px] flex-none overflow-hidden rounded-[4px] p-2 font-serif text-[11px] leading-[1.2] font-semibold text-white"
              style={{
                background: coverColor(book.id),
                boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)",
              }}
            >
              <span className="line-clamp-6">{book.title}</span>
            </div>
          )}

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <HoverTip label={book.title}>
              <div className="text-[16px] leading-[1.3] font-semibold text-[var(--rd-heading)]">
                {book.title}
              </div>
            </HoverTip>
            {book.author ? (
              <HoverTip label={book.author}>
                <div className="text-[13px] text-[var(--rd-muted)]">
                  {book.author}
                </div>
              </HoverTip>
            ) : null}
            <div className="mt-auto flex min-w-0 items-center gap-[6px] text-[12px] text-[var(--rd-muted)]">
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
                className="flex-none"
              >
                <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
                <path d="M14 3v6h6" />
              </svg>
              <HoverTip label={fileName}>
                <span className="truncate">{fileName}</span>
              </HoverTip>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div
            role="progressbar"
            aria-label="Book progress"
            aria-valuenow={roundedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-[6px] overflow-hidden rounded-[3px] bg-[var(--rd-progress-track)]"
          >
            <div
              className="h-full rounded-[3px] bg-[#0F766E]"
              style={{ width: `${clampedPercent}%` }}
            />
          </div>
          <div className="flex justify-between text-[12px] text-[var(--rd-muted)]">
            <span>
              <b className="font-semibold text-[var(--rd-heading)]">
                {roundedPercent}% complete
              </b>
            </span>
            <span>{bookTimeLeft(book.wordCount, clampedPercent)}</span>
          </div>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Panel"
        className="flex flex-none gap-6 border-b border-[var(--rd-border)] px-5"
      >
        <button
          type="button"
          role="tab"
          id="rd-tab-contents"
          aria-controls="rd-tabpanel"
          aria-selected={tab === "contents"}
          onClick={() => setTab("contents")}
          className={`h-[44px] cursor-pointer border-0 border-b-2 bg-transparent p-0 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
            tab === "contents"
              ? "border-[#0F766E] text-[var(--rd-accent-text)]"
              : "border-transparent text-[var(--rd-muted)]"
          }`}
        >
          Contents
        </button>
        <button
          type="button"
          role="tab"
          id="rd-tab-highlights"
          aria-controls="rd-tabpanel"
          aria-selected={tab === "highlights"}
          onClick={() => setTab("highlights")}
          className={`h-[44px] cursor-pointer border-0 border-b-2 bg-transparent p-0 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
            tab === "highlights"
              ? "border-[#0F766E] text-[var(--rd-accent-text)]"
              : "border-transparent text-[var(--rd-muted)]"
          }`}
        >
          Highlights
        </button>
      </div>

      <div
        role="tabpanel"
        id="rd-tabpanel"
        aria-labelledby={`rd-tab-${tab}`}
        className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-5"
      >
        {tab === "contents" ? (
          <nav
            aria-label="Table of contents"
            className="flex flex-col gap-[2px]"
          >
            {linearChapters.map((ch) => {
              const title = chapterTitle(ch);
              const isCurrent = ch.idx === currentChapterIdx;
              const isEarlier =
                currentChapterIdx != null && ch.idx < currentChapterIdx;

              if (isCurrent) {
                const activeSecIdx = currentSectionIdx(ch.sections, block);
                const isCollapsed = collapsedIdx === ch.idx;
                return (
                  <div
                    key={ch.idx}
                    ref={currentCardRef}
                    className="my-1 rounded-[10px] border border-[var(--rd-border)] bg-[var(--rd-bg)] pt-[6px] pb-2"
                  >
                    <div className="flex items-center gap-1 pr-[6px]">
                      <button
                        type="button"
                        onClick={() => onSelectChapter(ch.idx)}
                        className="flex min-h-[40px] min-w-0 flex-1 cursor-pointer items-center rounded-[8px] border-0 bg-transparent px-3 py-1.5 text-left text-[14px] font-semibold text-[var(--rd-heading)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                      >
                        <span className="min-w-0">{title}</span>
                      </button>
                      {ch.sections.length > 0 ? (
                        <button
                          type="button"
                          aria-label={
                            isCollapsed ? "Expand chapter" : "Collapse chapter"
                          }
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedIdx(isCollapsed ? null : ch.idx)
                          }
                          className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--rd-heading)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                            className={`flex-none transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      ) : null}
                    </div>

                    {ch.sections.length > 0 && !isCollapsed ? (
                      <div className="flex flex-col text-[13px]">
                        {ch.sections.map((sec, secIdx) => {
                          const isCurrentSec = secIdx === activeSecIdx;
                          const isBeforeSec =
                            activeSecIdx !== -1 && secIdx < activeSecIdx;
                          const isLevel3 = sec.level >= 3;

                          if (isCurrentSec) {
                            return (
                              <button
                                key={`${sec.anchor}-${secIdx}`}
                                type="button"
                                aria-current="location"
                                onClick={() =>
                                  onSelectSection(ch.idx, sec.anchor)
                                }
                                className={`mx-[6px] flex min-h-[34px] cursor-pointer items-center gap-2 rounded-[6px] border-0 bg-[var(--rd-accent-bg)] py-1 pr-[6px] text-left font-semibold text-[var(--rd-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                                  isLevel3 ? "pl-[30px]" : "pl-[18px]"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className="-ml-3 h-[6px] w-[6px] flex-none rounded-full bg-[#0F766E]"
                                />
                                <span className="min-w-0">{sec.text}</span>
                              </button>
                            );
                          }

                          return (
                            <button
                              key={`${sec.anchor}-${secIdx}`}
                              type="button"
                              onClick={() =>
                                onSelectSection(ch.idx, sec.anchor)
                              }
                              className={`flex min-h-[34px] w-full cursor-pointer items-center rounded-[6px] border-0 bg-transparent py-1 pr-3 text-left hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                                isLevel3 ? "pl-9" : "pl-6"
                              } ${
                                isBeforeSec
                                  ? "text-[var(--rd-muted)]"
                                  : "text-[var(--rd-control)]"
                              }`}
                            >
                              <span className="min-w-0">{sec.text}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              }

              if (isEarlier) {
                return (
                  <button
                    key={ch.idx}
                    type="button"
                    onClick={() => onSelectChapter(ch.idx)}
                    className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border-0 bg-transparent px-[10px] py-1.5 text-left text-[14px] text-[var(--rd-control)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  >
                    <span className="min-w-0">{title}</span>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#2E9E5B"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      role="img"
                      aria-label="Read"
                      className="flex-none"
                    >
                      <path d="M5 12.5 10 17l9-10" />
                    </svg>
                  </button>
                );
              }

              return (
                <button
                  key={ch.idx}
                  type="button"
                  onClick={() => onSelectChapter(ch.idx)}
                  className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border-0 bg-transparent px-[10px] py-1.5 text-left text-[14px] text-[var(--rd-control)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                >
                  <span className="min-w-0">{title}</span>
                  <span className="flex-none text-[12px] text-[var(--rd-muted)]">
                    {totalBookWords > 0
                      ? Math.round((ch.wordCount / totalBookWords) * 100)
                      : 0}
                    %
                  </span>
                </button>
              );
            })}
          </nav>
        ) : sortedHighlights.length === 0 && bookmarks.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] leading-[1.6] text-[var(--rd-muted)]">
            No highlights in this book yet.
            <br />
            Select text while reading to add one.
          </div>
        ) : (
          <div className="flex flex-col gap-[2px]">
            {sortedHighlights.map((h) => {
              const ch =
                (h.chapterHref != null
                  ? chapterByHref.get(h.chapterHref)
                  : undefined) ?? chapterMap.get(h.chapterIdx);
              const chTitle = ch
                ? chapterTitle(ch)
                : `Chapter ${h.chapterIdx + 1}`;
              const isOrphan = orphanIds.has(h.id);
              const noteText = h.note?.trim() ?? "";

              return (
                <div
                  key={h.id}
                  className="group relative rounded-[8px] hover:bg-[var(--rd-hover)]"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-2 bottom-2 left-1 w-[3px] rounded-[2px]"
                    style={{ backgroundColor: SWATCH[h.color] }}
                  />
                  <button
                    type="button"
                    onClick={() => onSelectHighlight(h)}
                    className="flex w-full cursor-pointer flex-col gap-[6px] rounded-[8px] border-0 bg-transparent py-[10px] pr-[10px] pl-[14px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  >
                    <div className="line-clamp-3 font-serif text-[14px] leading-[1.5] text-[var(--rd-text)]">
                      {h.text}
                    </div>
                    {noteText ? (
                      <div className="flex items-start gap-1.5 font-sans text-[13px] leading-[1.5] text-[var(--rd-muted)]">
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
                    <div className="truncate text-[12px] text-[var(--rd-muted)]">
                      {chTitle}
                    </div>
                    {isOrphan ? (
                      <div className="text-[12px] italic text-[var(--rd-muted)]">
                        Passage not found in this version of the book
                      </div>
                    ) : null}
                  </button>
                  <div className="absolute top-2 right-2 flex items-center gap-0.5 rounded-[6px] bg-[var(--rd-surface)]/95 p-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label="Copy with citation"
                      onClick={() => onCopyHighlight(h)}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent p-0 text-[var(--rd-muted)] hover:bg-[var(--rd-active)] hover:text-[var(--rd-heading)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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
                      onClick={() => onDeleteHighlight(h.id)}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent p-0 text-[var(--rd-muted)] hover:bg-[var(--rd-active)] hover:text-[var(--rd-heading)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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

            {bookmarks.length > 0 ? (
              <>
                <div className="px-[10px] pt-3 pb-[6px] text-[11px] font-semibold tracking-[0.06em] uppercase text-[var(--rd-muted)]">
                  Bookmarks
                </div>
                {bookmarks.map((bm) => {
                  const ch = chapterMap.get(bm.chapterIdx);
                  const chTitle = ch
                    ? chapterTitle(ch)
                    : `Chapter ${bm.chapterIdx + 1}`;
                  const label = bm.label?.trim() || chTitle;

                  return (
                    <div
                      key={bm.id}
                      className="group flex min-h-[40px] items-center gap-1 rounded-[8px] px-[10px] py-1.5 hover:bg-[var(--rd-hover)]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectBookmark(bm)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-[10px] border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                      >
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
                          className="flex-none text-[var(--rd-muted)]"
                        >
                          <path d="M6 3h12v18l-6-4-6 4Z" />
                        </svg>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-[var(--rd-heading)]">
                            {label}
                          </div>
                          <div className="truncate text-[12px] text-[var(--rd-muted)]">
                            {chTitle}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="Remove bookmark"
                        onClick={() => onDeleteBookmark(bm.id)}
                        className="flex h-6 w-6 flex-none cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-[15px] leading-none text-[var(--rd-muted)] opacity-0 group-hover:opacity-100 hover:bg-[var(--rd-active)] hover:text-[var(--rd-heading)] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
});

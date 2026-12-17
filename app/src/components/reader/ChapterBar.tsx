import { memo } from "react";
import type { ChapterInfo } from "@/lib/api";

interface ChapterBarProps {
  chapterTitle: string;
  minLeftText: string;
  fraction: number;
  hasChapter: boolean;
  prevChapter: ChapterInfo | null;
  nextChapter: ChapterInfo | null;
  isFinished: boolean;
  onPrev: () => void;
  onNext: () => void;
  onMarkFinished: () => void;
}

function neighborLabel(ch: ChapterInfo | null): string {
  if (!ch) return "";
  const trimmed = ch.title?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : `Chapter ${ch.idx + 1}`;
}

export const ChapterBar = memo(function ChapterBar({
  chapterTitle,
  minLeftText,
  fraction,
  hasChapter,
  prevChapter,
  nextChapter,
  isFinished,
  onPrev,
  onNext,
  onMarkFinished,
}: ChapterBarProps) {
  const pct = Math.max(0, Math.min(100, fraction * 100));
  const pctRounded = Math.round(pct);

  return (
    <div className="flex-none border-t border-[var(--rd-border)] bg-[var(--rd-bg)] select-none">
      <div
        role="progressbar"
        aria-label="Chapter progress"
        aria-valuenow={pctRounded}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-[3px] bg-[var(--rd-track)]"
      >
        <div className="h-full bg-[#0F766E]" style={{ width: `${pct}%` }} />
      </div>

      <div className="flex h-[60px] items-center justify-between gap-3 px-4">
        <button
          type="button"
          aria-label="Previous chapter"
          disabled={!prevChapter}
          tabIndex={prevChapter ? 0 : -1}
          onClick={onPrev}
          className={`flex h-10 flex-none items-center gap-[6px] rounded-[8px] border-0 bg-transparent px-3 text-[13px] text-[var(--rd-control)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
            prevChapter ? "cursor-pointer" : "pointer-events-none invisible"
          }`}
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
            className="flex-none"
          >
            <path d="m15 6-6 6 6 6" />
          </svg>
          <span className="max-w-[240px] truncate">
            {neighborLabel(prevChapter)}
          </span>
        </button>

        <div className="flex min-w-0 flex-col gap-[2px] text-center">
          <span className="truncate text-[13px] font-semibold text-[var(--rd-heading)]">
            {chapterTitle}
          </span>
          <span className="text-[12px] text-[var(--rd-muted)]">
            {minLeftText}
          </span>
        </div>

        {nextChapter ? (
          <button
            type="button"
            aria-label="Next chapter"
            onClick={onNext}
            className="flex h-10 flex-none cursor-pointer items-center gap-[6px] rounded-[8px] border-0 bg-transparent px-3 text-[13px] text-[var(--rd-control)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            <span className="max-w-[240px] truncate">
              {neighborLabel(nextChapter)}
            </span>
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
              className="flex-none"
            >
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            aria-label={isFinished ? "Finished" : "Mark as finished"}
            disabled={!hasChapter || isFinished}
            tabIndex={hasChapter && !isFinished ? 0 : -1}
            onClick={onMarkFinished}
            className={`flex h-10 flex-none items-center gap-[6px] rounded-[8px] border-0 bg-transparent px-3 text-[13px] text-[var(--rd-control)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
              !hasChapter
                ? "pointer-events-none invisible"
                : isFinished
                  ? "cursor-default opacity-60"
                  : "cursor-pointer hover:bg-[var(--rd-hover)]"
            }`}
          >
            {isFinished ? "Finished" : "Mark as finished"}
          </button>
        )}
      </div>
    </div>
  );
});

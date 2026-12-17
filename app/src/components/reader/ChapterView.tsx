import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type { Highlight } from "@/lib/api";
import {
  clearHighlights,
  clearSearch,
  hitTest,
  paintHighlights,
  paintSearch,
  resolveHighlight,
  selectionAnchor,
  type PaintedHighlightEntry,
  type ReanchorPayload,
  type SelectionAnchor,
} from "./highlightDom";
import type { PopoverAnchorRect } from "./HighlightPopover";

export type ScrollTarget =
  | { kind: "anchor"; anchor: string }
  | { kind: "block"; block: number; offset: number; align?: "start" | "center" };

export interface LoadedChapter {
  idx: number;
  html: string;
  target: ScrollTarget | null;
}

function rangeToPopoverRect(
  range: Range,
  wrap: HTMLElement,
  scroller: HTMLElement | null,
): PopoverAnchorRect {
  const r = range.getBoundingClientRect();
  const wr = wrap.getBoundingClientRect();
  const visibleTop = scroller ? scroller.getBoundingClientRect().top : wr.top;
  return {
    top: r.top - wr.top,
    bottom: r.bottom - wr.top,
    left: r.left - wr.left,
    right: r.right - wr.left,
    wrapperWidth: wr.width,
    roomAbove: r.top - visibleTop,
  };
}

interface ChapterViewProps {
  chapter: LoadedChapter | null;
  highlights: readonly Highlight[];
  searchQuery: string;
  searchActiveBlock: number | null;
  popover?: ReactNode;
  scrollerRef: RefObject<HTMLDivElement | null>;
  onBlock: (block: number) => void;
  onBlockCount: (count: number) => void;
  onNearEnd: () => void;
  onRendered: (chapterIdx: number) => void;
  onReanchor: (id: number, anchor: ReanchorPayload) => void;
  onOrphans: (chapterIdx: number, orphanIds: number[]) => void;
  onSelect: (anchor: SelectionAnchor, rect: PopoverAnchorRect) => void;
  onHighlightClick: (id: number, rect: PopoverAnchorRect) => void;
  onNoteRefClick: (anchor: HTMLAnchorElement, href: string) => void;
  onInternalLinkClick: (href: string) => void;
  onExternalLinkClick: (href: string) => void;
  onImageClick: (src: string, alt: string) => void;
  onCopyError: (message: string) => void;
}

export const ChapterView = memo(function ChapterView({
  chapter,
  highlights,
  searchQuery,
  searchActiveBlock,
  popover,
  scrollerRef,
  onBlock,
  onBlockCount,
  onNearEnd,
  onRendered,
  onReanchor,
  onOrphans,
  onSelect,
  onHighlightClick,
  onNoteRefClick,
  onInternalLinkClick,
  onExternalLinkClick,
  onImageClick,
  onCopyError,
}: ChapterViewProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const paintedRef = useRef<PaintedHighlightEntry[]>([]);
  const copyTimersRef = useRef<
    Map<HTMLButtonElement, ReturnType<typeof setTimeout>>
  >(new Map());

  const readSelection = useCallback(() => {
    const el = containerRef.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    const anchor = selectionAnchor(el);
    if (!anchor) return;
    onSelect(
      anchor,
      rangeToPopoverRect(anchor.range, wrap, scrollerRef.current),
    );
  }, [onSelect, scrollerRef]);

  const handleMouseUp = useCallback(() => {
    readSelection();
  }, [readSelection]);

  const handleKeyUp = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (
        e.shiftKey &&
        (e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown")
      ) {
        readSelection();
      }
    },
    [readSelection],
  );

  const handleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      const copyBtn = target.closest<HTMLButtonElement>("button.rd-copy");
      if (copyBtn) {
        const pre = copyBtn.closest("pre");
        if (!pre) return;
        const codeEl = pre.querySelector("code");
        let text = "";
        if (codeEl) {
          text = codeEl.textContent ?? "";
        } else {
          for (let i = 0; i < pre.childNodes.length; i += 1) {
            const node = pre.childNodes[i];
            if (node !== copyBtn) {
              text += node.textContent ?? "";
            }
          }
        }
        void navigator.clipboard.writeText(text).then(
          () => {
            if (!copyBtn.isConnected) return;
            copyBtn.textContent = "Copied";
            const prevTimer = copyTimersRef.current.get(copyBtn);
            if (prevTimer != null) clearTimeout(prevTimer);
            const timer = setTimeout(() => {
              copyBtn.textContent = "Copy";
              copyTimersRef.current.delete(copyBtn);
            }, 1500);
            copyTimersRef.current.set(copyBtn, timer);
          },
          (err: unknown) => {
            onCopyError(err instanceof Error ? err.message : String(err));
          },
        );
        return;
      }

      const link = target.closest<HTMLAnchorElement>("a");
      if (link) {
        e.preventDefault();
        const href = link.getAttribute("href")?.trim() ?? "";
        if (!href) return;
        if (link.classList.contains("rd-noteref")) {
          onNoteRefClick(link, href);
        } else if (link.getAttribute("data-internal") === "1") {
          onInternalLinkClick(href);
        } else {
          onExternalLinkClick(href);
        }
        return;
      }

      const img = target.closest<HTMLImageElement>("img");
      if (img && img.src) {
        onImageClick(img.src, img.alt || "");
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        const hitId = hitTest(e.clientX, e.clientY, paintedRef.current);
        if (hitId != null) {
          const entry = paintedRef.current.find((p) => p.id === hitId);
          const wrap = wrapRef.current;
          if (entry && wrap) {
            onHighlightClick(
              hitId,
              rangeToPopoverRect(entry.range, wrap, scrollerRef.current),
            );
          }
        }
      }
    },
    [
      scrollerRef,
      onNoteRefClick,
      onInternalLinkClick,
      onExternalLinkClick,
      onImageClick,
      onCopyError,
      onHighlightClick,
    ],
  );

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (!chapter || !chapter.html) {
      el.innerHTML = "";
      onBlockCount(0);
      return;
    }

    el.innerHTML = chapter.html.replace(
      /<img /g,
      '<img loading="lazy" decoding="async" ',
    );

    const pres = el.querySelectorAll("pre");
    for (let i = 0; i < pres.length; i += 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rd-copy";
      btn.textContent = "Copy";
      pres[i].appendChild(btn);
    }

    const scroller = scrollerRef.current;
    const target = chapter.target;
    if (target?.kind === "anchor") {
      const anchorEl = document.getElementById(target.anchor);
      if (anchorEl) {
        anchorEl.scrollIntoView({ block: "start" });
      } else if (scroller) {
        scroller.scrollTop = 0;
      }
    } else if (target?.kind === "block") {
      const blockEl = el.querySelector<HTMLElement>(
        `[data-b="${target.block}"]`,
      );
      if (blockEl) {
        blockEl.scrollIntoView({ block: target.align ?? "start" });
        if (scroller && target.offset > 0) {
          scroller.scrollTop += target.offset * blockEl.offsetHeight;
        }
      } else if (scroller) {
        scroller.scrollTop = 0;
      }
    } else if (scroller) {
      scroller.scrollTop = 0;
    }

    const blockEls = el.querySelectorAll<HTMLElement>("[data-b]");
    let blockCount = 0;
    if (blockEls.length > 0) {
      const lastRaw = blockEls[blockEls.length - 1].getAttribute("data-b");
      const lastVal = lastRaw == null ? NaN : Number(lastRaw);
      blockCount = Number.isFinite(lastVal) ? lastVal + 1 : blockEls.length;
    }
    onBlockCount(blockCount);

    const intersecting = new Set<number>();
    let lastReported: number | null = null;
    const positionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const raw = (entry.target as HTMLElement).getAttribute("data-b");
          if (raw == null) continue;
          const n = Number(raw);
          if (!Number.isFinite(n)) continue;
          if (entry.isIntersecting) {
            intersecting.add(n);
          } else {
            intersecting.delete(n);
          }
        }
        if (intersecting.size === 0) return;
        let min = Infinity;
        for (const n of intersecting) {
          if (n < min) min = n;
        }
        if (min !== Infinity && min !== lastReported) {
          lastReported = min;
          onBlock(min);
        }
      },
      { root: scroller, rootMargin: "0px 0px -85% 0px" },
    );

    for (let i = 0; i < blockEls.length; i += 1) {
      positionObserver.observe(blockEls[i]);
    }

    let prefetchObserver: IntersectionObserver | null = null;
    const sentinel = sentinelRef.current;
    if (sentinel) {
      prefetchObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              onNearEnd();
              prefetchObserver?.disconnect();
              break;
            }
          }
        },
        { root: scroller, rootMargin: "0px 0px 1500px 0px" },
      );
      prefetchObserver.observe(sentinel);
    }

    onRendered(chapter.idx);

    const copyTimers = copyTimersRef.current;
    return () => {
      positionObserver.disconnect();
      prefetchObserver?.disconnect();
      for (const timer of copyTimers.values()) {
        clearTimeout(timer);
      }
      copyTimers.clear();
    };
  }, [chapter, scrollerRef, onBlock, onBlockCount, onNearEnd, onRendered]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || !chapter || !chapter.html) {
      paintedRef.current = [];
      clearHighlights();
      return;
    }

    const t0 = import.meta.env.DEV ? performance.now() : 0;
    const painted: PaintedHighlightEntry[] = [];
    const moved: Array<{ id: number; anchor: ReanchorPayload }> = [];
    const orphanIds: number[] = [];

    for (let i = 0; i < highlights.length; i += 1) {
      const h = highlights[i];
      const resolved = resolveHighlight(el, h);
      if (!resolved) {
        orphanIds.push(h.id);
        continue;
      }
      painted.push({
        id: h.id,
        color: h.color,
        hasNote: Boolean(h.note),
        range: resolved.range,
      });
      if (resolved.moved || h.chapterIdx !== chapter.idx) {
        const nextAnchor = resolved.moved ?? {
          startBlock: h.startBlock,
          startOffset: h.startOffset,
          endBlock: h.endBlock,
          endOffset: h.endOffset,
        };
        moved.push({
          id: h.id,
          anchor: {
            chapterIdx: chapter.idx,
            startBlock: nextAnchor.startBlock,
            startOffset: nextAnchor.startOffset,
            endBlock: nextAnchor.endBlock,
            endOffset: nextAnchor.endOffset,
          },
        });
      }
    }

    paintedRef.current = painted;
    paintHighlights(painted);
    onOrphans(chapter.idx, orphanIds);

    if (import.meta.env.DEV) {
      const ms = Math.round((performance.now() - t0) * 10) / 10;
      console.debug("highlights painted", painted.length, "in", ms);
    }

    for (let i = 0; i < moved.length; i += 1) {
      onReanchor(moved[i].id, moved[i].anchor);
    }

    return () => {
      paintedRef.current = [];
      clearHighlights();
    };
  }, [chapter, highlights, onReanchor, onOrphans]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !chapter || !chapter.html || !searchQuery.trim()) {
      clearSearch();
      return;
    }
    const timer = window.setTimeout(() => {
      paintSearch(el, searchQuery, searchActiveBlock);
    }, 150);
    return () => {
      window.clearTimeout(timer);
      clearSearch();
    };
  }, [chapter, searchQuery, searchActiveBlock]);

  return (
    <div ref={wrapRef} className="rd-article-wrap">
      <div
        ref={containerRef}
        tabIndex={-1}
        className="outline-none"
        onClick={handleClick}
        onMouseUp={handleMouseUp}
        onKeyUp={handleKeyUp}
      />
      {popover}
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
    </div>
  );
});

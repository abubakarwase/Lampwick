import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { BookCover } from "@/components/BookCover";
import { HoverTip } from "@/components/ui/tooltip";
import { Progress } from "@/components/ui/progress";
import type { BookSummary } from "@/lib/api";
import { clampPercent, statusLabel, type ViewMode } from "@/lib/library";
import {
  GAP,
  chunkRows,
  columnCount,
  estimateRowHeight,
  rowOffsets,
  visibleRange,
} from "@/lib/virtualGrid";

interface BookGridProps {
  books: BookSummary[];
  view: ViewMode;
  onOpenBook: (bookId: number) => void;
  onMarkUnfinished: (bookId: number) => void;
  scrollRef: RefObject<HTMLElement | null>;
}

interface BookItemProps {
  book: BookSummary;
  onOpenBook: (bookId: number) => void;
  onContextMenu: (e: MouseEvent, book: BookSummary) => void;
}

interface MenuState {
  bookId: number;
  x: number;
  y: number;
}

function BookMenu({
  menu,
  onClose,
  onMarkUnfinished,
}: {
  menu: MenuState;
  onClose: () => void;
  onMarkUnfinished: (bookId: number) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onClose);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", onClose, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClose);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", onClose);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[1000] min-w-[200px] rounded-[10px] border border-black/[0.08] bg-white/95 p-1 text-[13px] shadow-[0_8px_24px_rgba(0,0,0,0.12),0_2px_6px_rgba(0,0,0,0.06)] backdrop-blur-md"
      style={{
        left: Math.min(menu.x, window.innerWidth - 196),
        top: Math.min(menu.y, window.innerHeight - 48),
      }}
    >
      <button
        type="button"
        role="menuitem"
        autoFocus
        onClick={() => {
          onClose();
          onMarkUnfinished(menu.bookId);
        }}
        className="flex w-full cursor-pointer items-center gap-2 rounded-[6px] border-0 bg-transparent px-[10px] py-[7px] text-left text-foreground hover:bg-primary hover:text-white focus-visible:outline-none"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
        Mark as unfinished
      </button>
    </div>,
    document.body,
  );
}

const BookTile = memo(function BookTile({ book, onOpenBook, onContextMenu }: BookItemProps) {
  const pct = book.missing ? 0 : book.finishedAt != null ? 100 : clampPercent(book.percent);

  return (
    <button
      type="button"
      disabled={book.missing}
      aria-disabled={book.missing ? "true" : undefined}
      title={book.missing ? "File not found in your readings folder" : undefined}
      onClick={book.missing ? undefined : () => onOpenBook(book.id)}
      onContextMenu={(e) => onContextMenu(e, book)}
      className={`row-span-3 grid min-w-0 grid-rows-subgrid gap-y-3 border-0 select-none bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        book.missing ? "cursor-default" : "cursor-pointer [&_*]:cursor-pointer"
      }`}
    >
      <div className={`w-full self-end ${book.missing ? "opacity-50" : ""}`}>
        <BookCover
          id={book.id}
          title={book.title}
          author={book.author}
          coverUrl={book.coverUrl}
          size="lg"
        />
      </div>
      <div
        className={`flex min-w-0 flex-col gap-[3px] self-start ${book.missing ? "opacity-50" : ""}`}
      >
        <HoverTip label={book.title}>
          <div className="line-clamp-2 text-[13px] leading-[1.35] font-semibold text-foreground">
            {book.title}
          </div>
        </HoverTip>
        {book.author && (
          <HoverTip label={book.author}>
            <div className="truncate text-[12px] text-muted-foreground">
              {book.author}
            </div>
          </HoverTip>
        )}
      </div>
      <div className="flex w-full items-center gap-2 self-start">
        <Progress
          value={pct}
          aria-hidden="true"
          className="min-w-0 flex-1"
          trackClassName="h-1 rounded-[2px] bg-[#ECECEF]"
          indicatorClassName="rounded-none bg-primary"
        />
        <span className="text-[12px] whitespace-nowrap text-muted-foreground">
          {statusLabel(book)}
        </span>
      </div>
    </button>
  );
});

const BookRow = memo(function BookRow({ book, onOpenBook, onContextMenu }: BookItemProps) {
  const pct = book.missing ? 0 : book.finishedAt != null ? 100 : clampPercent(book.percent);

  return (
    <li>
      <button
        type="button"
        disabled={book.missing}
        aria-disabled={book.missing ? "true" : undefined}
        title={
          book.missing ? "File not found in your readings folder" : undefined
        }
        onClick={book.missing ? undefined : () => onOpenBook(book.id)}
        onContextMenu={(e) => onContextMenu(e, book)}
        className={`flex w-full items-center gap-4 border-0 border-b border-border bg-transparent px-3 py-[10px] text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
          book.missing
            ? "cursor-default"
            : "cursor-pointer transition-colors duration-100 hover:bg-[#F7F7F8] [&_*]:cursor-pointer"
        }`}
      >
        <div className={book.missing ? "opacity-50" : ""}>
          <BookCover
            id={book.id}
            title={book.title}
            author={book.author}
            coverUrl={book.coverUrl}
            size="xs"
          />
        </div>
        <div
          className={`flex min-w-0 flex-1 flex-col gap-[3px] ${
            book.missing ? "opacity-50" : ""
          }`}
        >
          <div className="truncate text-[13px] font-semibold text-foreground">
            {book.title}
          </div>
          {book.author && (
            <div className="truncate text-[12px] text-muted-foreground">
              {book.author}
            </div>
          )}
        </div>
        <Progress
          value={pct}
          aria-hidden="true"
          className="w-[160px] shrink-0"
          trackClassName="h-1 rounded-[2px] bg-[#ECECEF]"
          indicatorClassName="rounded-none bg-primary"
        />
        <span className="w-[80px] shrink-0 text-right text-[12px] text-muted-foreground">
          {statusLabel(book)}
        </span>
      </button>
    </li>
  );
});

function VirtualGrid({
  books,
  scrollRef,
  onOpenBook,
  onContextMenu,
}: {
  books: BookSummary[];
  scrollRef: RefObject<HTMLElement | null>;
  onOpenBook: (bookId: number) => void;
  onContextMenu: (e: MouseEvent, book: BookSummary) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [version, setVersion] = useState(0);
  const [range, setRange] = useState({ start: 0, end: 1 });
  const heights = useRef(new Map<number, number>());
  const cols = columnCount(width);

  const heightsCols = useRef(cols);
  const rows = useMemo(() => {
    if (heightsCols.current !== cols) {
      heights.current.clear();
      heightsCols.current = cols;
    }
    return chunkRows(books, cols);
  }, [books, cols]);

  const offsets = useMemo(() => {
    let sum = 0;
    heights.current.forEach((h) => {
      sum += h;
    });
    const count = heights.current.size;
    const fallback = count > 0 ? sum / count : estimateRowHeight(width, cols);
    return rowOffsets(rows.map((_, i) => heights.current.get(i) ?? fallback));
  }, [rows, width, cols, version]);

  const offsetsRef = useRef(offsets);
  const anchorCols = useRef(cols);
  const rangeRef = useRef(range);
  const gridTopRef = useRef(0);
  const viewHeightRef = useRef(0);

  const sync = useCallback(() => {
    const scroller = scrollRef.current;
    const wrap = wrapRef.current;
    if (!scroller || !wrap) return;
    viewHeightRef.current = scroller.clientHeight;
    gridTopRef.current =
      wrap.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    const top = scroller.scrollTop - gridTopRef.current;
    const next = visibleRange(
      offsetsRef.current,
      top,
      top + viewHeightRef.current,
      viewHeightRef.current,
    );
    if (
      next.start !== rangeRef.current.start ||
      next.end !== rangeRef.current.end
    ) {
      rangeRef.current = next;
      setRange(next);
    }
  }, [scrollRef]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) setWidth(wrap.clientWidth);
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const prevOffsets = offsetsRef.current;
    const sameRows = anchorCols.current === cols;
    offsetsRef.current = offsets;
    anchorCols.current = cols;
    if (scroller && sameRows && prevOffsets !== offsets) {
      const top = scroller.scrollTop - gridTopRef.current;
      const anchor = visibleRange(prevOffsets, top, top, 0).start;
      const delta = offsets[anchor] - prevOffsets[anchor];
      if (
        anchor < offsets.length - 1 &&
        anchor < prevOffsets.length - 1 &&
        Number.isFinite(delta) &&
        delta !== 0 &&
        top > 0
      ) {
        scroller.scrollTop += delta;
      }
    }
    sync();
  }, [offsets, cols, scrollRef, sync]);

  useEffect(() => {
    const scroller = scrollRef.current;
    const wrap = wrapRef.current;
    if (!scroller || !wrap) return;
    const onScroll = () => sync();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === wrap) setWidth(entry.contentRect.width);
      }
      sync();
    });
    ro.observe(wrap);
    ro.observe(scroller);
    sync();
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      ro.disconnect();
    };
  }, [scrollRef, sync]);

  const rowObserver = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const idx = Number(el.dataset.row);
        const h = entry.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight;
        if (h > 0 && heights.current.get(idx) !== h) {
          heights.current.set(idx, h);
          changed = true;
        }
      }
      if (changed) setVersion((v) => v + 1);
    });
    rowObserver.current = ro;
    return () => ro.disconnect();
  }, []);

  const start = Math.min(range.start, rows.length);
  const end = Math.min(range.end, rows.length);
  const total = offsets[offsets.length - 1];

  useLayoutEffect(() => {
    const ro = rowObserver.current;
    const wrap = wrapRef.current;
    if (!ro || !wrap) return;
    ro.disconnect();
    for (const child of Array.from(wrap.children)) ro.observe(child);
  }, [rows, start, end]);

  const paddingTop = offsets[start] ?? 0;
  const paddingBottom =
    end < rows.length ? Math.max(0, total - offsets[end] + GAP) : 0;

  return (
    <div
      ref={wrapRef}
      className="flex flex-col gap-y-10"
      style={{ paddingTop, paddingBottom }}
    >
      {rows.slice(start, end).map((row, i) => (
        <div
          key={start + i}
          data-row={start + i}
          className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-x-10 gap-y-10"
        >
          {row.map((book) => (
            <BookTile
              key={book.id}
              book={book}
              onOpenBook={onOpenBook}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function BookGrid({
  books,
  view,
  onOpenBook,
  onMarkUnfinished,
  scrollRef,
}: BookGridProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenu = useCallback((e: MouseEvent, book: BookSummary) => {
    e.preventDefault();
    if (book.missing || book.finishedAt == null) {
      setMenu(null);
      return;
    }
    setMenu({ bookId: book.id, x: e.clientX, y: e.clientY });
  }, []);

  const menuEl = menu ? (
    <BookMenu
      menu={menu}
      onClose={closeMenu}
      onMarkUnfinished={onMarkUnfinished}
    />
  ) : null;

  if (view === "list") {
    return (
      <ul className="m-0 list-none p-0">
        {books.map((book) => (
          <BookRow
            key={book.id}
            book={book}
            onOpenBook={onOpenBook}
            onContextMenu={openMenu}
          />
        ))}
        {menuEl}
      </ul>
    );
  }

  return (
    <>
      <VirtualGrid
        books={books}
        scrollRef={scrollRef}
        onOpenBook={onOpenBook}
        onContextMenu={openMenu}
      />
      {menuEl}
    </>
  );
}

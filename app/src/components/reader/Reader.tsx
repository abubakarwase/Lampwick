import { openUrl } from "@tauri-apps/plugin-opener";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useReaderSettings } from "@/hooks/useReaderSettings";
import {
  addBookmark,
  addHighlight,
  deleteBookmark,
  deleteHighlight,
  getBook,
  getProgress,
  listBookmarks,
  listHighlights,
  perfMark,
  reanchorHighlight,
  setFinished,
  setProgress,
  updateHighlight,
  type BookDetail,
  type Bookmark,
  type Highlight,
  type HighlightColor,
  type OpenTarget,
  type SearchHit,
} from "@/lib/api";
import { citation, sortHighlights } from "@/lib/highlights";
import {
  bookPercent,
  chapterAt,
  chapterFraction,
  currentSectionIdx,
  DEFAULT_SETTINGS,
  firstLinearIdx,
  minLeftInChapter,
  nextLinearChapter,
  prevLinearChapter,
  type ReaderSettings,
} from "@/lib/reader";
import { BookPanel } from "./BookPanel";
import { ChapterBar } from "./ChapterBar";
import {
  ChapterView,
  type LoadedChapter,
  type ScrollTarget,
} from "./ChapterView";
import type { ReanchorPayload, SelectionAnchor } from "./highlightDom";
import {
  HighlightPopover,
  type PopoverAnchorRect,
} from "./HighlightPopover";
import {
  FootnotePopover,
  ImageZoomOverlay,
  type FootnoteState,
  type ZoomedImageState,
} from "./Overlays";
import { ReaderTopBar } from "./ReaderTopBar";
import { SearchPanel, type ActiveSearchHit } from "./SearchPanel";
import "@/styles/reader.css";

interface ReaderProps {
  bookId: number;
  at?: OpenTarget;
  onBack: () => void;
}

interface Pos {
  chapterIdx: number;
  block: number;
}

type HighlightPopoverState =
  | { mode: "new"; anchor: SelectionAnchor; rect: PopoverAnchorRect }
  | { mode: "edit"; highlightId: number; rect: PopoverAnchorRect };

const MAX_CACHE_ENTRIES = 3;
const SAVE_DEBOUNCE_MS = 1000;
const ARROW_DELAY_MS = 150;
const ARROW_EASE_IN_MS = 200;
const ARROW_SPEED_MIN = 300;
const ARROW_SPEED_MAX = 2400;
const ARROW_RAMP_MS = 1500;
const ARROW_COAST_MS = 180;

type ArrowScroll = {
  dir: number;
  pressedAt: number;
  last: number;
  raf: number;
  pos: number;
  set: number;
  speed: number;
  releasedAt: number | null;
  releaseSpeed: number;
};

function putCache(cache: Map<number, string>, idx: number, value: string): void {
  if (cache.has(idx)) {
    cache.delete(idx);
  }
  cache.set(idx, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    } else {
      break;
    }
  }
}

function cloneFootnoteNodes(el: Element): Node[] {
  let source: Element = el;
  if (!source.textContent?.trim() && source.nextElementSibling) {
    source = source.nextElementSibling;
  }
  const nodes: Node[] = [];
  for (let i = 0; i < source.childNodes.length; i += 1) {
    const cloned = source.childNodes[i].cloneNode(true);
    if (cloned instanceof Element) {
      cloned.removeAttribute("id");
      const withId = cloned.querySelectorAll("[id]");
      for (let j = 0; j < withId.length; j += 1) {
        withId[j].removeAttribute("id");
      }
    }
    nodes.push(cloned);
  }
  if (nodes.length === 0 && source.textContent) {
    nodes.push(document.createTextNode(source.textContent));
  }
  return nodes;
}

export function Reader({ bookId, at, onBack }: ReaderProps) {
  const [book, setBook] = useState<BookDetail | null>(null);
  const [chapterIdx, setChapterIdx] = useState<number | null>(null);
  const [loadedChapter, setLoadedChapter] = useState<LoadedChapter | null>(null);
  const [block, setBlock] = useState(0);
  const [blockCount, setBlockCount] = useState(0);
  const { settings, updateSettings, togglePanel, resetSettings } =
    useReaderSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearchHit, setActiveSearchHit] =
    useState<ActiveSearchHit | null>(null);
  const [footnote, setFootnote] = useState<FootnoteState | null>(null);
  const [zoomedImage, setZoomedImage] = useState<ZoomedImageState | null>(null);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [popover, setPopover] = useState<HighlightPopoverState | null>(null);
  const [orphansByChapter, setOrphansByChapter] = useState<
    Map<number, number[]>
  >(() => new Map());
  const [isFinished, setIsFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const preserveBlockRef = useRef<number | null>(null);
  const footnoteReqIdRef = useRef(0);
  const cacheRef = useRef<Map<number, string>>(new Map());
  const prefetchingRef = useRef<Set<number>>(new Set());
  const bookIdRef = useRef<number>(bookId);
  const bookRef = useRef<BookDetail | null>(null);
  const chapterIdxRef = useRef<number | null>(null);
  const loadedChapterIdxRef = useRef<number | null>(null);
  const blockRef = useRef<number>(0);
  const blockCountRef = useRef<number>(0);
  const pendingTargetRef = useRef<ScrollTarget | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<{ chapterIdx: number; block: number } | null>(
    null,
  );
  const historyRef = useRef<{ back: Pos[]; fwd: Pos[] }>({ back: [], fwd: [] });
  const bookmarkPendingRef = useRef(false);
  const loadStartRef = useRef<number | null>(null);

  bookIdRef.current = bookId;

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current != null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const flushProgress = useCallback((): Promise<void> => {
    clearSaveTimer();
    const currentBook = bookRef.current;
    const idx = chapterIdxRef.current;
    if (!currentBook || idx == null || loadedChapterIdxRef.current !== idx) {
      return Promise.resolve();
    }

    const blk = blockRef.current;
    const last = lastSavedRef.current;
    if (last && last.chapterIdx === idx && last.block === blk) {
      return Promise.resolve();
    }

    let blockOffset = 0;
    const scroller = scrollerRef.current;
    if (scroller) {
      const blockEl = scroller.querySelector<HTMLElement>(`[data-b="${blk}"]`);
      if (blockEl) {
        const blockRect = blockEl.getBoundingClientRect();
        const scrollerRect = scroller.getBoundingClientRect();
        if (blockRect.height > 0) {
          blockOffset = Math.max(
            0,
            Math.min(1, (scrollerRect.top - blockRect.top) / blockRect.height),
          );
        }
      }
    }

    const frac = chapterFraction(blk, blockOffset, blockCountRef.current);
    const pct = Math.max(
      0,
      Math.min(100, bookPercent(currentBook.chapters, idx, frac)),
    );

    lastSavedRef.current = { chapterIdx: idx, block: blk };
    return setProgress(currentBook.id, idx, blk, blockOffset, pct).catch(() => {
      if (
        lastSavedRef.current?.chapterIdx === idx &&
        lastSavedRef.current?.block === blk
      ) {
        lastSavedRef.current = last;
      }
    });
  }, [clearSaveTimer]);

  useEffect(() => {
    const onPageHide = () => {
      void flushProgress();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      void flushProgress();
    };
  }, [flushProgress]);

  useEffect(() => {
    let cancelled = false;
    clearSaveTimer();
    cacheRef.current.clear();
    prefetchingRef.current.clear();
    bookRef.current = null;
    chapterIdxRef.current = null;
    loadedChapterIdxRef.current = null;
    blockRef.current = 0;
    blockCountRef.current = 0;
    pendingTargetRef.current = null;
    preserveBlockRef.current = null;
    lastSavedRef.current = null;
    historyRef.current = { back: [], fwd: [] };
    bookmarkPendingRef.current = false;
    footnoteReqIdRef.current += 1;
    loadStartRef.current = null;

    const initialQuery = at?.query?.trim() ?? "";
    const hasInitialQuery = initialQuery.length > 0;

    setBook(null);
    setChapterIdx(null);
    setLoadedChapter(null);
    setBlock(0);
    setBlockCount(0);
    setSettingsOpen(false);
    setSearchOpen(hasInitialQuery);
    setSearchQuery(initialQuery);
    setActiveSearchHit(
      hasInitialQuery && at != null
        ? {
            chapterIdx: at.chapterIdx,
            block: Math.max(0, at.block),
            query: initialQuery,
          }
        : null,
    );
    if (hasInitialQuery) {
      updateSettings({ panel: true });
    }
    setFootnote(null);
    setZoomedImage(null);
    setBookmarks([]);
    setHighlights([]);
    setPopover(null);
    setOrphansByChapter(new Map());
    setError(null);
    setNotice(null);
    setIsFinished(false);

    void Promise.all([
      getBook(bookId),
      getProgress(bookId),
      listBookmarks(bookId),
      listHighlights(bookId),
    ])
      .then(([detail, progress, initialBookmarks, initialHighlights]) => {
        if (cancelled) return;
        bookRef.current = detail;
        setBook(detail);
        setBookmarks(initialBookmarks);
        setHighlights(initialHighlights);
        setIsFinished(detail.finishedAt != null);

        const hasTargetChapter =
          at != null &&
          detail.chapters.some((ch) => ch.idx === at.chapterIdx);

        const hasSavedChapter =
          progress != null &&
          detail.chapters.some((ch) => ch.idx === progress.chapterIdx);

        if (hasTargetChapter && at != null) {
          const initialBlock = Math.max(0, at.block);
          pendingTargetRef.current = {
            kind: "block",
            block: initialBlock,
            offset: 0,
            align: hasInitialQuery ? "start" : "center",
          };
          lastSavedRef.current = null;
          chapterIdxRef.current = at.chapterIdx;
          blockRef.current = initialBlock;
          setBlock(initialBlock);
          setChapterIdx(at.chapterIdx);
        } else if (hasSavedChapter && progress != null) {
          const initialBlock = Math.max(0, progress.block);
          const initialOffset = Math.max(0, Math.min(1, progress.blockOffset));
          pendingTargetRef.current = {
            kind: "block",
            block: initialBlock,
            offset: initialOffset,
          };
          lastSavedRef.current = {
            chapterIdx: progress.chapterIdx,
            block: initialBlock,
          };
          chapterIdxRef.current = progress.chapterIdx;
          blockRef.current = initialBlock;
          setBlock(initialBlock);
          setChapterIdx(progress.chapterIdx);
        } else {
          const startIdx = firstLinearIdx(detail.chapters);
          pendingTargetRef.current = null;
          lastSavedRef.current = null;
          chapterIdxRef.current = startIdx;
          blockRef.current = 0;
          setBlock(0);
          setChapterIdx(startIdx);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      void flushProgress();
    };
  }, [bookId, at, clearSaveTimer, flushProgress, updateSettings]);

  const currentChapter = useMemo(() => {
    if (!book || chapterIdx == null) return null;
    return book.chapters.find((ch) => ch.idx === chapterIdx) ?? null;
  }, [book, chapterIdx]);

  useEffect(() => {
    if (!currentChapter) return;
    let cancelled = false;
    setError(null);

    loadStartRef.current = performance.now();

    const cached = cacheRef.current.get(currentChapter.idx);
    if (cached !== undefined) {
      cacheRef.current.delete(currentChapter.idx);
      cacheRef.current.set(currentChapter.idx, cached);
      const target = pendingTargetRef.current;
      setLoadedChapter({ idx: currentChapter.idx, html: cached, target });
      return;
    }

    void fetch(currentChapter.url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load chapter (${res.status})`);
        }
        return res.text();
      })
      .then((text) => {
        if (cancelled) return;
        putCache(cacheRef.current, currentChapter.idx, text);
        const target = pendingTargetRef.current;
        setLoadedChapter({ idx: currentChapter.idx, html: text, target });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [currentChapter]);

  const prevChapter = useMemo(
    () =>
      book && chapterIdx != null
        ? prevLinearChapter(book.chapters, chapterIdx)
        : null,
    [book, chapterIdx],
  );

  const nextChapter = useMemo(
    () =>
      book && chapterIdx != null
        ? nextLinearChapter(book.chapters, chapterIdx)
        : null,
    [book, chapterIdx],
  );

  const pushHistory = useCallback(() => {
    const idx = chapterIdxRef.current;
    if (idx == null) return;
    historyRef.current.back.push({ chapterIdx: idx, block: blockRef.current });
    historyRef.current.fwd = [];
  }, []);

  const goToChapter = useCallback(
    (idx: number, target: ScrollTarget | null = null) => {
      footnoteReqIdRef.current += 1;
      setFootnote(null);
      setPopover(null);
      void flushProgress();
      if (idx === chapterIdxRef.current) {
        if (loadedChapterIdxRef.current === idx) {
          const scroller = scrollerRef.current;
          if (target?.kind === "anchor") {
            const anchorEl = document.getElementById(target.anchor);
            if (anchorEl) {
              anchorEl.scrollIntoView({ block: "start" });
            } else if (scroller) {
              scroller.scrollTop = 0;
            }
          } else if (target?.kind === "block") {
            const blockEl = scroller?.querySelector<HTMLElement>(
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
          return;
        }
        pendingTargetRef.current = target;
        if (target?.kind === "block") {
          blockRef.current = target.block;
          setBlock(target.block);
        }
        return;
      }

      pendingTargetRef.current = target;
      chapterIdxRef.current = idx;
      blockRef.current = target?.kind === "block" ? target.block : 0;
      blockCountRef.current = 0;
      setBlock(blockRef.current);
      setBlockCount(0);
      setChapterIdx(idx);
    },
    [flushProgress],
  );

  const handleBlock = useCallback(
    (nextBlock: number) => {
      if (loadedChapterIdxRef.current !== chapterIdxRef.current) return;
      blockRef.current = nextBlock;
      setBlock(nextBlock);
      clearSaveTimer();
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void flushProgress();
      }, SAVE_DEBOUNCE_MS);
    },
    [clearSaveTimer, flushProgress],
  );

  const handleBlockCount = useCallback((count: number) => {
    blockCountRef.current = count;
    setBlockCount(count);
  }, []);

  const handleNearEnd = useCallback(() => {
    const currentBook = bookRef.current;
    const idx = chapterIdxRef.current;
    if (!currentBook || idx == null || loadedChapterIdxRef.current !== idx) {
      return;
    }
    const next = nextLinearChapter(currentBook.chapters, idx);
    if (!next) return;
    if (
      cacheRef.current.has(next.idx) ||
      prefetchingRef.current.has(next.idx)
    ) {
      return;
    }
    const activeBookId = currentBook.id;
    prefetchingRef.current.add(next.idx);
    void fetch(next.url)
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => {
        if (text == null || bookIdRef.current !== activeBookId) return;
        if (!cacheRef.current.has(next.idx)) {
          putCache(cacheRef.current, next.idx, text);
        }
      })
      .catch(() => {
      })
      .finally(() => {
        prefetchingRef.current.delete(next.idx);
      });
  }, []);

  const handleRendered = useCallback((renderedIdx: number) => {
    loadedChapterIdxRef.current = renderedIdx;
    if (renderedIdx === chapterIdxRef.current) {
      pendingTargetRef.current = null;
    }
    if (loadStartRef.current != null) {
      const ms = Math.round((performance.now() - loadStartRef.current) * 10) / 10;
      perfMark("chapter", ms);
      if (import.meta.env.DEV) {
        console.debug("chapter", renderedIdx, "rendered in", ms);
      }
      loadStartRef.current = null;
    }
  }, []);

  const handleBack = useCallback(() => {
    void flushProgress().finally(onBack);
  }, [flushProgress, onBack]);

  const handleTogglePanel = useCallback(() => {
    if (settings.panel) {
      setSearchOpen(false);
    }
    togglePanel();
  }, [settings.panel, togglePanel]);

  const handleToggleSearch = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
    if (!settings.panel) {
      updateSettings({ panel: true });
    }
    setSearchOpen(true);
  }, [searchOpen, settings.panel, updateSettings]);

  const handleOpenSearch = useCallback(() => {
    if (!settings.panel) {
      updateSettings({ panel: true });
    }
    if (searchOpen) {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    } else {
      setSearchOpen(true);
    }
  }, [searchOpen, settings.panel, updateSettings]);

  const handleCloseSearch = useCallback(() => {
    setSearchOpen(false);
  }, []);

  const handleSearchQueryChange = useCallback((q: string) => {
    setSearchQuery(q);
    setActiveSearchHit(null);
  }, []);

  const handleSelectSearchHit = useCallback(
    (hit: SearchHit) => {
      pushHistory();
      setActiveSearchHit({
        chapterIdx: hit.chapterIdx,
        block: hit.block,
        query: searchQuery,
      });
      goToChapter(hit.chapterIdx, {
        kind: "block",
        block: hit.block,
        offset: 0,
      });
    },
    [pushHistory, goToChapter, searchQuery],
  );

  const handleUpdateSettings = useCallback(
    (patch: Partial<ReaderSettings>) => {
      const affectsLayout =
        (patch.fontSize !== undefined && patch.fontSize !== settings.fontSize) ||
        (patch.lineHeight !== undefined &&
          patch.lineHeight !== settings.lineHeight) ||
        (patch.width !== undefined && patch.width !== settings.width) ||
        (patch.font !== undefined && patch.font !== settings.font);
      if (
        affectsLayout &&
        chapterIdxRef.current != null &&
        loadedChapterIdxRef.current === chapterIdxRef.current
      ) {
        preserveBlockRef.current = blockRef.current;
      }
      updateSettings(patch);
    },
    [
      settings.fontSize,
      settings.lineHeight,
      settings.width,
      settings.font,
      updateSettings,
    ],
  );

  const handleResetSettings = useCallback(() => {
    const affectsLayout =
      settings.fontSize !== DEFAULT_SETTINGS.fontSize ||
      settings.lineHeight !== DEFAULT_SETTINGS.lineHeight ||
      settings.width !== DEFAULT_SETTINGS.width ||
      settings.font !== DEFAULT_SETTINGS.font;
    if (
      affectsLayout &&
      chapterIdxRef.current != null &&
      loadedChapterIdxRef.current === chapterIdxRef.current
    ) {
      preserveBlockRef.current = blockRef.current;
    }
    resetSettings();
  }, [
    settings.fontSize,
    settings.lineHeight,
    settings.width,
    settings.font,
    resetSettings,
  ]);

  useLayoutEffect(() => {
    const targetBlock = preserveBlockRef.current;
    if (targetBlock == null) return;
    preserveBlockRef.current = null;
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const blockEl = scroller.querySelector<HTMLElement>(
      `[data-b="${targetBlock}"]`,
    );
    blockEl?.scrollIntoView({ block: "start" });
  }, [settings.fontSize, settings.lineHeight, settings.width, settings.font]);

  const goBackHistory = useCallback(() => {
    const prev = historyRef.current.back.pop();
    if (!prev) return;
    const curIdx = chapterIdxRef.current;
    if (curIdx != null) {
      historyRef.current.fwd.push({
        chapterIdx: curIdx,
        block: blockRef.current,
      });
    }
    goToChapter(prev.chapterIdx, {
      kind: "block",
      block: prev.block,
      offset: 0,
    });
  }, [goToChapter]);

  const goForwardHistory = useCallback(() => {
    const next = historyRef.current.fwd.pop();
    if (!next) return;
    const curIdx = chapterIdxRef.current;
    if (curIdx != null) {
      historyRef.current.back.push({
        chapterIdx: curIdx,
        block: blockRef.current,
      });
    }
    goToChapter(next.chapterIdx, {
      kind: "block",
      block: next.block,
      offset: 0,
    });
  }, [goToChapter]);

  const handleCloseFootnote = useCallback(() => {
    footnoteReqIdRef.current += 1;
    setFootnote(null);
  }, []);

  const handleCloseZoom = useCallback(() => {
    setZoomedImage(null);
  }, []);

  const handleCopyError = useCallback((message: string) => {
    setNotice(message);
  }, []);

  const handleReanchor = useCallback((id: number, anchor: ReanchorPayload) => {
    const activeBookId = bookIdRef.current;
    const chapterHref =
      bookRef.current?.chapters.find((ch) => ch.idx === anchor.chapterIdx)
        ?.href ?? null;
    setHighlights((prev) =>
      prev.map((h) =>
        h.id === id
          ? {
              ...h,
              chapterIdx: anchor.chapterIdx,
              chapterHref: chapterHref ?? h.chapterHref,
              startBlock: anchor.startBlock,
              startOffset: anchor.startOffset,
              endBlock: anchor.endBlock,
              endOffset: anchor.endOffset,
            }
          : h,
      ),
    );
    void reanchorHighlight(
      id,
      anchor.chapterIdx,
      anchor.startBlock,
      anchor.startOffset,
      anchor.endBlock,
      anchor.endOffset,
    ).catch((err: unknown) => {
      if (bookIdRef.current !== activeBookId) return;
      setNotice(err instanceof Error ? err.message : String(err));
    });
  }, []);

  const handleOrphans = useCallback((idx: number, ids: number[]) => {
    setOrphansByChapter((prev) => {
      const existing = prev.get(idx);
      if (
        existing &&
        existing.length === ids.length &&
        existing.every((v, i) => v === ids[i])
      ) {
        return prev;
      }
      if (!existing && ids.length === 0) return prev;
      const next = new Map(prev);
      if (ids.length === 0) {
        next.delete(idx);
      } else {
        next.set(idx, ids);
      }
      return next;
    });
  }, []);

  const orphanIds = useMemo(() => {
    const set = new Set<number>();
    for (const ids of orphansByChapter.values()) {
      for (let i = 0; i < ids.length; i += 1) {
        set.add(ids[i]);
      }
    }
    if (book) {
      const hrefSet = new Set(book.chapters.map((ch) => ch.href));
      const idxSet = new Set(book.chapters.map((ch) => ch.idx));
      for (let i = 0; i < highlights.length; i += 1) {
        const h = highlights[i];
        const hasChapter =
          (h.chapterHref != null && hrefSet.has(h.chapterHref)) ||
          idxSet.has(h.chapterIdx);
        if (!hasChapter) {
          set.add(h.id);
        }
      }
    }
    return set;
  }, [orphansByChapter, book, highlights]);

  const handleSelect = useCallback(
    (anchor: SelectionAnchor, rect: PopoverAnchorRect) => {
      setFootnote(null);
      setPopover({ mode: "new", anchor, rect });
    },
    [],
  );

  const handleHighlightClick = useCallback(
    (id: number, rect: PopoverAnchorRect) => {
      setFootnote(null);
      setPopover({ mode: "edit", highlightId: id, rect });
    },
    [],
  );

  const creatingRef = useRef(false);

  const handleClosePopover = useCallback(() => {
    setPopover(null);
  }, []);

  const handleCreateHighlight = useCallback(
    (color: HighlightColor, note: string | null) => {
      if (
        !popover ||
        popover.mode !== "new" ||
        !book ||
        loadedChapter == null
      ) {
        return;
      }
      if (creatingRef.current) return;
      creatingRef.current = true;
      const activeBookId = book.id;
      const { anchor } = popover;
      updateSettings({ hlColor: color });
      void addHighlight(
        activeBookId,
        loadedChapter.idx,
        anchor.startBlock,
        anchor.startOffset,
        anchor.endBlock,
        anchor.endOffset,
        anchor.text,
        color,
        note,
      )
        .then((created) => {
          if (bookIdRef.current !== activeBookId) return;
          window.getSelection()?.removeAllRanges();
          setHighlights((prev) => sortHighlights([...prev, created]));
          setPopover(null);
        })
        .catch((err: unknown) => {
          if (bookIdRef.current !== activeBookId) return;
          setNotice(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          creatingRef.current = false;
        });
    },
    [popover, book, loadedChapter, updateSettings],
  );

  const handleUpdateHighlight = useCallback(
    (id: number, color: HighlightColor, note: string | null): Promise<void> => {
      const activeBookId = bookIdRef.current;
      updateSettings({ hlColor: color });
      return updateHighlight(id, color, note)
        .then((updated) => {
          if (bookIdRef.current !== activeBookId) return;
          setHighlights((prev) =>
            prev.map((h) => (h.id === id ? updated : h)),
          );
        })
        .catch((err: unknown) => {
          if (bookIdRef.current === activeBookId) {
            setNotice(err instanceof Error ? err.message : String(err));
          }
          throw err;
        });
    },
    [updateSettings],
  );

  const handleDeleteHighlight = useCallback((id: number) => {
    const activeBookId = bookIdRef.current;
    void deleteHighlight(id)
      .then(() => {
        if (bookIdRef.current !== activeBookId) return;
        setHighlights((prev) => prev.filter((h) => h.id !== id));
        setPopover((prev) =>
          prev?.mode === "edit" && prev.highlightId === id ? null : prev,
        );
      })
      .catch((err: unknown) => {
        if (bookIdRef.current !== activeBookId) return;
        setNotice(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const copyWithCitation = useCallback(
    (text: string, targetChapterIdx: number, closeAfter: boolean) => {
      const currentBook = bookRef.current;
      if (!currentBook) return;
      const ch = currentBook.chapters.find((c) => c.idx === targetChapterIdx);
      const chTitle = ch?.title?.trim() || null;
      const formatted = citation(
        text,
        currentBook.title,
        currentBook.author,
        chTitle,
      );
      void navigator.clipboard.writeText(formatted).then(
        () => {
          if (closeAfter) {
            setPopover(null);
          }
        },
        (err: unknown) => {
          setNotice(err instanceof Error ? err.message : String(err));
        },
      );
    },
    [],
  );

  const handleCopyHighlightRow = useCallback(
    (h: Highlight) => {
      const currentBook = bookRef.current;
      if (!currentBook) return;
      const byHref =
        h.chapterHref != null
          ? currentBook.chapters.find((ch) => ch.href === h.chapterHref)
          : undefined;
      const targetIdx = byHref ? byHref.idx : h.chapterIdx;
      copyWithCitation(h.text, targetIdx, false);
    },
    [copyWithCitation],
  );

  const handleSelectHighlight = useCallback(
    (h: Highlight) => {
      const currentBook = bookRef.current;
      if (!currentBook) return;
      const byHref =
        h.chapterHref != null
          ? currentBook.chapters.find((ch) => ch.href === h.chapterHref)
          : undefined;
      const targetCh =
        byHref ?? currentBook.chapters.find((ch) => ch.idx === h.chapterIdx);
      if (!targetCh) return;
      pushHistory();
      goToChapter(targetCh.idx, {
        kind: "block",
        block: h.startBlock,
        offset: 0,
        align: "center",
      });
    },
    [pushHistory, goToChapter],
  );

  const chapterHighlights = useMemo(() => {
    if (!book || loadedChapter == null) return [];
    const hrefToIdx = new Map<string, number>();
    for (let i = 0; i < book.chapters.length; i += 1) {
      hrefToIdx.set(book.chapters[i].href, book.chapters[i].idx);
    }
    return highlights.filter((h) => {
      const resolvedIdx =
        h.chapterHref != null && hrefToIdx.has(h.chapterHref)
          ? hrefToIdx.get(h.chapterHref)!
          : h.chapterIdx;
      return resolvedIdx === loadedChapter.idx;
    });
  }, [book, loadedChapter, highlights]);

  const handleInternalLinkClick = useCallback(
    (href: string) => {
      const currentBook = bookRef.current;
      if (!currentBook) return;
      if (href.startsWith("#")) {
        const curIdx = chapterIdxRef.current;
        if (curIdx == null) return;
        const anchor = href.slice(1);
        pushHistory();
        goToChapter(curIdx, anchor ? { kind: "anchor", anchor } : null);
        return;
      }
      const match = chapterAt(currentBook.chapters, href);
      if (!match) return;
      pushHistory();
      goToChapter(
        match.idx,
        match.anchor ? { kind: "anchor", anchor: match.anchor } : null,
      );
    },
    [pushHistory, goToChapter],
  );

  const handleExternalLinkClick = useCallback((href: string) => {
    if (!/^(https?:|mailto:)/i.test(href)) return;
    void openUrl(href).catch((err: unknown) => {
      setNotice(err instanceof Error ? err.message : String(err));
    });
  }, []);

  const handleNoteRefClick = useCallback(
    (anchor: HTMLAnchorElement, href: string) => {
      setPopover(null);
      const currentBook = bookRef.current;
      if (!currentBook) return;

      const r = anchor.getBoundingClientRect();
      const rect = { top: r.top, bottom: r.bottom, left: r.left };

      let targetIdx: number | null = null;
      let anchorId: string | null = null;
      if (href.startsWith("#")) {
        targetIdx = chapterIdxRef.current;
        anchorId = href.slice(1) || null;
      } else {
        const match = chapterAt(currentBook.chapters, href);
        if (match) {
          targetIdx = match.idx;
          anchorId = match.anchor;
        }
      }
      if (!anchorId) return;

      const reqId = ++footnoteReqIdRef.current;
      if (targetIdx == null || targetIdx === chapterIdxRef.current) {
        const localEl = document.getElementById(anchorId);
        if (localEl) {
          const nodes = cloneFootnoteNodes(localEl);
          if (nodes.length > 0) {
            setFootnote({ nodes, rect });
          }
          return;
        }
      }

      if (targetIdx == null) return;
      const targetChapter = currentBook.chapters.find(
        (ch) => ch.idx === targetIdx,
      );
      if (!targetChapter) return;

      const showFromHtml = (html: string) => {
        if (footnoteReqIdRef.current !== reqId) return;
        const doc = new DOMParser().parseFromString(html, "text/html");
        const targetEl = doc.getElementById(anchorId);
        if (!targetEl) return;
        const nodes = cloneFootnoteNodes(targetEl);
        if (nodes.length > 0) {
          setFootnote({ nodes, rect });
        }
      };

      const cached = cacheRef.current.get(targetChapter.idx);
      if (cached !== undefined) {
        showFromHtml(cached);
        return;
      }

      const activeBookId = currentBook.id;
      void fetch(targetChapter.url)
        .then((res) => {
          if (!res.ok) {
            throw new Error(`Failed to load footnote (${res.status})`);
          }
          return res.text();
        })
        .then((text) => {
          if (bookIdRef.current !== activeBookId) return;
          putCache(cacheRef.current, targetChapter.idx, text);
          showFromHtml(text);
        })
        .catch((err: unknown) => {
          if (footnoteReqIdRef.current !== reqId) return;
          setNotice(err instanceof Error ? err.message : String(err));
        });
    },
    [],
  );

  const handleImageClick = useCallback((src: string, alt: string) => {
    setPopover(null);
    footnoteReqIdRef.current += 1;
    setFootnote(null);
    setZoomedImage({ src, alt });
  }, []);

  const handleFootnoteLinkClick = useCallback(
    (href: string, isInternal: boolean) => {
      footnoteReqIdRef.current += 1;
      setFootnote(null);
      if (isInternal) {
        handleInternalLinkClick(href);
      } else {
        handleExternalLinkClick(href);
      }
    },
    [handleInternalLinkClick, handleExternalLinkClick],
  );

  const activePopoverHighlight =
    popover?.mode === "edit"
      ? (highlights.find((h) => h.id === popover.highlightId) ?? null)
      : null;
  const isPopoverOpen =
    popover != null &&
    (popover.mode === "new" || activePopoverHighlight != null);

  const handleCopyPopover = useCallback(() => {
    if (!popover) return;
    if (popover.mode === "new") {
      if (loadedChapter == null) return;
      copyWithCitation(popover.anchor.text, loadedChapter.idx, true);
      return;
    }
    if (!activePopoverHighlight) return;
    const currentBook = bookRef.current;
    const byHref =
      currentBook && activePopoverHighlight.chapterHref != null
        ? currentBook.chapters.find(
            (ch) => ch.href === activePopoverHighlight.chapterHref,
          )
        : undefined;
    const targetIdx = byHref ? byHref.idx : activePopoverHighlight.chapterIdx;
    copyWithCitation(activePopoverHighlight.text, targetIdx, true);
  }, [popover, loadedChapter, activePopoverHighlight, copyWithCitation]);

  const arrowScrollRef = useRef<ArrowScroll | null>(null);

  const stopArrowScroll = useCallback(() => {
    const state = arrowScrollRef.current;
    if (!state) return;
    cancelAnimationFrame(state.raf);
    arrowScrollRef.current = null;
  }, []);

  const startArrowScroll = useCallback(
    (dir: number) => {
      const current = arrowScrollRef.current;
      if (current && current.dir === dir && current.releasedAt === null) return;
      stopArrowScroll();
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const now = performance.now();
      const state: ArrowScroll = {
        dir,
        pressedAt: now,
        last: now,
        raf: 0,
        pos: scroller.scrollTop,
        set: scroller.scrollTop,
        speed: 0,
        releasedAt: null,
        releaseSpeed: 0,
      };
      const step = (t: number) => {
        const el = scrollerRef.current;
        if (!el || arrowScrollRef.current !== state) return;
        const dt = Math.min(Math.max(t - state.last, 0), 50);
        state.last = t;
        if (Math.abs(el.scrollTop - state.set) > 2) state.pos = el.scrollTop;
        if (state.releasedAt !== null) {
          const k = 1 - (t - state.releasedAt) / ARROW_COAST_MS;
          if (k <= 0) {
            arrowScrollRef.current = null;
            return;
          }
          state.speed = state.releaseSpeed * k * k;
        } else {
          const held = t - state.pressedAt - ARROW_DELAY_MS;
          if (held < 0) {
            state.raf = requestAnimationFrame(step);
            return;
          }
          const ramp = Math.min(held / ARROW_RAMP_MS, 1);
          const easeIn = Math.min(held / ARROW_EASE_IN_MS, 1);
          state.speed =
            (ARROW_SPEED_MIN + (ARROW_SPEED_MAX - ARROW_SPEED_MIN) * ramp * ramp) *
            easeIn * (2 - easeIn);
        }
        const max = el.scrollHeight - el.clientHeight;
        state.pos = Math.min(Math.max(state.pos + (dir * state.speed * dt) / 1000, 0), max);
        const next = Math.round(state.pos);
        if (next !== state.set) {
          el.scrollTop = next;
          state.set = next;
        }
        state.raf = requestAnimationFrame(step);
      };
      arrowScrollRef.current = state;
      state.raf = requestAnimationFrame(step);
    },
    [stopArrowScroll],
  );

  const releaseArrowScroll = useCallback((lineStep: number) => {
    const state = arrowScrollRef.current;
    if (!state || state.releasedAt !== null) return;
    if (state.speed === 0) {
      cancelAnimationFrame(state.raf);
      arrowScrollRef.current = null;
      scrollerRef.current?.scrollBy({ top: state.dir * lineStep, behavior: "smooth" });
      return;
    }
    state.releasedAt = performance.now();
    state.releaseSpeed = state.speed;
  }, []);

  const lineStep = Math.round(settings.fontSize * settings.lineHeight * 2);

  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") releaseArrowScroll(lineStep);
    };
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", stopArrowScroll);
    return () => {
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", stopArrowScroll);
      stopArrowScroll();
    };
  }, [releaseArrowScroll, stopArrowScroll, lineStep]);

  const hasOverlay =
    settingsOpen || footnote != null || zoomedImage != null || isPopoverOpen;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          if (zoomedImage != null) {
            e.preventDefault();
            setZoomedImage(null);
            return;
          }
          if (isPopoverOpen) {
            e.preventDefault();
            setPopover(null);
            return;
          }
          if (footnote != null) {
            e.preventDefault();
            footnoteReqIdRef.current += 1;
            setFootnote(null);
            return;
          }
          if (settingsOpen) {
            e.preventDefault();
            setSettingsOpen(false);
            return;
          }
          if (searchOpen) {
            e.preventDefault();
            setSearchOpen(false);
          }
        }
        return;
      }

      if (hasOverlay) return;
      if (e.defaultPrevented) return;

      if (
        e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === "f" || e.key === "F" || e.code === "KeyF")
      ) {
        e.preventDefault();
        handleOpenSearch();
        return;
      }

      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (target.isContentEditable || target.closest("[contenteditable]")) {
          return;
        }
        if (
          target.getAttribute("role") === "slider" ||
          target.closest('[role="slider"]')
        ) {
          return;
        }
      }

      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        if (e.code === "BracketLeft") {
          e.preventDefault();
          goBackHistory();
          return;
        }
        if (e.code === "BracketRight") {
          e.preventDefault();
          goForwardHistory();
          return;
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowLeft") {
        if (e.shiftKey || !prevChapter) return;
        e.preventDefault();
        goToChapter(prevChapter.idx);
        return;
      }

      if (e.key === "ArrowRight") {
        if (e.shiftKey || !nextChapter) return;
        e.preventDefault();
        goToChapter(nextChapter.idx);
        return;
      }

      const scroller = scrollerRef.current;
      if (!scroller) return;

      if (e.key === " ") {
        e.preventDefault();
        const step = Math.max(0, scroller.clientHeight - 64);
        scroller.scrollBy(0, e.shiftKey ? -step : step);
        return;
      }

      if (e.shiftKey) return;

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!e.repeat) startArrowScroll(e.key === "ArrowDown" ? 1 : -1);
        return;
      }

      if (e.key === "j" || e.key === "J") {
        e.preventDefault();
        const step = Math.round(settings.fontSize * settings.lineHeight * 3);
        scroller.scrollBy(0, step);
        return;
      }

      if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        const step = Math.round(settings.fontSize * settings.lineHeight * 3);
        scroller.scrollBy(0, -step);
        return;
      }

      if (e.key === "Home") {
        e.preventDefault();
        scroller.scrollTop = 0;
        return;
      }

      if (e.key === "End") {
        e.preventDefault();
        scroller.scrollTop = scroller.scrollHeight;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    hasOverlay,
    isPopoverOpen,
    settingsOpen,
    searchOpen,
    footnote,
    zoomedImage,
    prevChapter,
    nextChapter,
    goToChapter,
    goBackHistory,
    goForwardHistory,
    handleOpenSearch,
    startArrowScroll,
    settings.fontSize,
    settings.lineHeight,
  ]);

  const handlePrev = useCallback(() => {
    if (prevChapter) {
      goToChapter(prevChapter.idx);
    }
  }, [prevChapter, goToChapter]);

  const handleNext = useCallback(() => {
    if (nextChapter) {
      goToChapter(nextChapter.idx);
    }
  }, [nextChapter, goToChapter]);

  const handleSelectChapter = useCallback(
    (idx: number) => {
      pushHistory();
      goToChapter(idx);
    },
    [pushHistory, goToChapter],
  );

  const handleSelectSection = useCallback(
    (idx: number, anchor: string) => {
      pushHistory();
      goToChapter(idx, { kind: "anchor", anchor });
    },
    [pushHistory, goToChapter],
  );

  const handleSelectBookmark = useCallback(
    (bm: Bookmark) => {
      pushHistory();
      goToChapter(bm.chapterIdx, {
        kind: "block",
        block: bm.block,
        offset: 0,
      });
    },
    [pushHistory, goToChapter],
  );

  const handleDeleteBookmark = useCallback((id: number) => {
    const activeBookId = bookIdRef.current;
    void deleteBookmark(id)
      .then(() => {
        if (bookIdRef.current !== activeBookId) return;
        setBookmarks((prev) => prev.filter((bm) => bm.id !== id));
      })
      .catch((err: unknown) => {
        if (bookIdRef.current !== activeBookId) return;
        setNotice(err instanceof Error ? err.message : String(err));
      });
  }, []);

  const handleToggleBookmark = useCallback(() => {
    if (!book || !currentChapter || bookmarkPendingRef.current) return;
    const activeBookId = book.id;
    const activeIdx = currentChapter.idx;
    const activeBlock = blockRef.current;
    const existing = bookmarks.find(
      (bm) => bm.chapterIdx === activeIdx && bm.block === activeBlock,
    );
    bookmarkPendingRef.current = true;

    if (existing) {
      void deleteBookmark(existing.id)
        .then(() => {
          if (bookIdRef.current !== activeBookId) return;
          setBookmarks((prev) => prev.filter((bm) => bm.id !== existing.id));
        })
        .catch((err: unknown) => {
          if (bookIdRef.current !== activeBookId) return;
          setNotice(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (bookIdRef.current === activeBookId) {
            bookmarkPendingRef.current = false;
          }
        });
      return;
    }

    const secIdx = currentSectionIdx(currentChapter.sections, activeBlock);
    const sectionText =
      secIdx >= 0 ? currentChapter.sections[secIdx].text.trim() : "";
    const label =
      sectionText ||
      currentChapter.title?.trim() ||
      `Chapter ${activeIdx + 1}`;

    void addBookmark(activeBookId, activeIdx, activeBlock, label)
      .then((created) => {
        if (bookIdRef.current !== activeBookId) return;
        setBookmarks((prev) =>
          [...prev, created].sort(
            (a, b) =>
              a.chapterIdx - b.chapterIdx || a.block - b.block || a.id - b.id,
          ),
        );
      })
      .catch((err: unknown) => {
        if (bookIdRef.current !== activeBookId) return;
        setNotice(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (bookIdRef.current === activeBookId) {
          bookmarkPendingRef.current = false;
        }
      });
  }, [book, currentChapter, bookmarks]);

  const currentBookmark = useMemo(() => {
    if (chapterIdx == null) return null;
    return (
      bookmarks.find(
        (bm) => bm.chapterIdx === chapterIdx && bm.block === block,
      ) ?? null
    );
  }, [bookmarks, chapterIdx, block]);

  const handleMarkFinished = useCallback(() => {
    if (!book || !currentChapter || isFinished) return;
    clearSaveTimer();
    const lastIdx = currentChapter.idx;
    const lastBlock = Math.max(0, blockCountRef.current - 1);
    const prevSaved = lastSavedRef.current;
    lastSavedRef.current = { chapterIdx: lastIdx, block: blockRef.current };
    setIsFinished(true);
    void Promise.all([
      setFinished(book.id, true),
      setProgress(book.id, lastIdx, lastBlock, 1, 100),
    ]).catch((err: unknown) => {
      lastSavedRef.current = prevSaved;
      setIsFinished(false);
      setNotice(err instanceof Error ? err.message : String(err));
    });
  }, [book, currentChapter, isFinished, clearSaveTimer]);

  const chapterLabel = currentChapter
    ? currentChapter.title?.trim() || `Chapter ${currentChapter.idx + 1}`
    : "";

  const fraction = currentChapter
    ? chapterFraction(block, 0, blockCount)
    : 0;

  const minLeftText = currentChapter
    ? minLeftInChapter(currentChapter.wordCount, fraction)
    : "";

  const chapterWordTotals = useMemo(() => {
    if (!book || !currentChapter) return null;
    let total = 0;
    let before = 0;
    let current = 0;
    for (const ch of book.chapters) {
      total += ch.wordCount;
      if (ch.idx < currentChapter.idx) {
        before += ch.wordCount;
      } else if (ch.idx === currentChapter.idx) {
        current = ch.wordCount;
      }
    }
    return { total, before, current };
  }, [book, currentChapter]);

  const percent =
    chapterWordTotals != null
      ? chapterWordTotals.total > 0
        ? Math.max(
            0,
            Math.min(
              100,
              ((chapterWordTotals.before + chapterWordTotals.current * fraction) /
                chapterWordTotals.total) *
                100,
            ),
          )
        : 0
      : (book?.percent ?? 0);

  const readerStyle = useMemo(
    () =>
      ({
        "--rd-size": `${settings.fontSize}px`,
        "--rd-lh": String(settings.lineHeight),
        "--rd-width": `${settings.width}px`,
        "--rd-font":
          settings.font === "sans"
            ? '"Inter", system-ui, sans-serif'
            : '"Literata", Georgia, serif',
      }) as CSSProperties,
    [settings.fontSize, settings.lineHeight, settings.width, settings.font],
  );

  const popoverNode =
    isPopoverOpen && popover ? (
      <HighlightPopover
        mode={popover.mode}
        highlight={activePopoverHighlight}
        defaultColor={settings.hlColor}
        rect={popover.rect}
        onCreate={handleCreateHighlight}
        onUpdate={handleUpdateHighlight}
        onDelete={handleDeleteHighlight}
        onCopy={handleCopyPopover}
        onClose={handleClosePopover}
      />
    ) : null;

  const activeSearchQuery = searchOpen ? searchQuery : "";
  const searchActiveBlock =
    searchOpen &&
    activeSearchHit != null &&
    loadedChapter != null &&
    activeSearchHit.chapterIdx === loadedChapter.idx
      ? activeSearchHit.block
      : null;

  return (
    <div
      className="reader flex h-screen flex-col overflow-hidden bg-[var(--rd-bg)] text-[var(--rd-heading)]"
      data-theme={settings.theme}
      style={readerStyle}
    >
      <ReaderTopBar
        bookTitle={book?.title ?? ""}
        chapterTitle={currentChapter ? chapterLabel : null}
        panelOpen={settings.panel}
        searchOpen={searchOpen}
        bookmarked={currentBookmark != null}
        settings={settings}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        onBack={handleBack}
        onTogglePanel={handleTogglePanel}
        onToggleSearch={handleToggleSearch}
        onToggleBookmark={handleToggleBookmark}
      />

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {notice && (
            <div
              role="alert"
              className="flex flex-none px-8 py-2 items-center justify-between gap-3 text-[13px] text-[#C2410C]"
            >
              <span>{notice}</span>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setNotice(null)}
                className="text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
              >
                ×
              </button>
            </div>
          )}
          <div
            ref={scrollerRef}
            tabIndex={-1}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none"
          >
            {error ? (
              <div className="rd-article-wrap text-[14px] text-[#C2410C]">
                {error}
              </div>
            ) : (
              <ChapterView
                chapter={loadedChapter}
                highlights={chapterHighlights}
                searchQuery={activeSearchQuery}
                searchActiveBlock={searchActiveBlock}
                popover={popoverNode}
                scrollerRef={scrollerRef}
                onBlock={handleBlock}
                onBlockCount={handleBlockCount}
                onNearEnd={handleNearEnd}
                onRendered={handleRendered}
                onReanchor={handleReanchor}
                onOrphans={handleOrphans}
                onSelect={handleSelect}
                onHighlightClick={handleHighlightClick}
                onNoteRefClick={handleNoteRefClick}
                onInternalLinkClick={handleInternalLinkClick}
                onExternalLinkClick={handleExternalLinkClick}
                onImageClick={handleImageClick}
                onCopyError={handleCopyError}
              />
            )}
          </div>

          <ChapterBar
            chapterTitle={chapterLabel}
            minLeftText={minLeftText}
            fraction={fraction}
            hasChapter={currentChapter != null}
            prevChapter={prevChapter}
            nextChapter={nextChapter}
            isFinished={isFinished}
            onPrev={handlePrev}
            onNext={handleNext}
            onMarkFinished={handleMarkFinished}
          />
        </div>

        {settings.panel ? (
          <aside
            aria-label={
              searchOpen ? "Search in book" : "Book details and contents"
            }
            className="flex min-h-0 w-[340px] flex-none flex-col border-l border-[var(--rd-border)] bg-[var(--rd-surface)] select-none"
          >
            <BookPanel
              book={book}
              currentChapterIdx={chapterIdx}
              block={block}
              percent={percent}
              bookmarks={bookmarks}
              highlights={highlights}
              orphanIds={orphanIds}
              hidden={searchOpen}
              onSelectChapter={handleSelectChapter}
              onSelectSection={handleSelectSection}
              onSelectBookmark={handleSelectBookmark}
              onDeleteBookmark={handleDeleteBookmark}
              onSelectHighlight={handleSelectHighlight}
              onCopyHighlight={handleCopyHighlightRow}
              onDeleteHighlight={handleDeleteHighlight}
            />
            {searchOpen ? (
              <SearchPanel
                bookId={bookId}
                chapters={book?.chapters ?? []}
                query={searchQuery}
                activeHit={activeSearchHit}
                inputRef={searchInputRef}
                onQueryChange={handleSearchQueryChange}
                onSelectHit={handleSelectSearchHit}
                onClose={handleCloseSearch}
              />
            ) : null}
          </aside>
        ) : null}
      </div>

      {footnote ? (
        <FootnotePopover
          footnote={footnote}
          onClose={handleCloseFootnote}
          onLinkClick={handleFootnoteLinkClick}
        />
      ) : null}

      {zoomedImage ? (
        <ImageZoomOverlay image={zoomedImage} onClose={handleCloseZoom} />
      ) : null}
    </div>
  );
}

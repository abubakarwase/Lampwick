import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type MouseEvent,
} from "react";

export interface FootnoteState {
  nodes: Node[];
  rect: { top: number; bottom: number; left: number };
}

export interface ZoomedImageState {
  src: string;
  alt: string;
}

interface FootnotePopoverProps {
  footnote: FootnoteState;
  onClose: () => void;
  onLinkClick?: (href: string, isInternal: boolean) => void;
}

export function FootnotePopover({
  footnote,
  onClose,
  onLinkClick,
}: FootnotePopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const clones = footnote.nodes.map((node) => node.cloneNode(true));
    el.replaceChildren(...clones);
  }, [footnote]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | globalThis.MouseEvent) => {
      const target = e.target;
      if (
        popoverRef.current &&
        target instanceof Node &&
        popoverRef.current.contains(target)
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [onClose]);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const link = target.closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href")?.trim() ?? "";
    if (!href || !onLinkClick) return;
    const isInternal = link.getAttribute("data-internal") === "1";
    onLinkClick(href, isInternal);
  };

  const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
  const vh = typeof window !== "undefined" ? window.innerHeight : 768;
  const maxWidth = Math.min(420, vw - 32);
  const left = Math.max(16, Math.min(footnote.rect.left, vw - maxWidth - 16));
  const placeAbove =
    footnote.rect.bottom + 8 > vh - 120 && footnote.rect.top > 160;

  const style: CSSProperties = placeAbove
    ? {
        position: "fixed",
        left,
        bottom: vh - footnote.rect.top + 8,
        maxWidth,
        maxHeight: Math.max(120, Math.min(320, footnote.rect.top - 24)),
      }
    : {
        position: "fixed",
        left,
        top: footnote.rect.bottom + 8,
        maxWidth,
        maxHeight: Math.max(120, Math.min(320, vh - footnote.rect.bottom - 24)),
      };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Footnote"
      style={style}
      onClick={handleClick}
      className="z-50 overflow-y-auto rounded-[10px] border border-[var(--rd-border)] bg-[var(--rd-surface)] px-[14px] py-[12px] font-sans text-[14px] leading-[1.6] text-[var(--rd-text)] shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
    >
      <div
        ref={contentRef}
        className="[&_a]:text-[#0F766E] [&_a:hover]:text-[#0B5A54] [&_p]:mb-2 [&_p:last-child]:mb-0"
      />
    </div>
  );
}

interface ImageZoomOverlayProps {
  image: ZoomedImageState;
  onClose: () => void;
}

export function ImageZoomOverlay({ image, onClose }: ImageZoomOverlayProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    return () => {
      if (previous && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Image"
      onClick={onClose}
      className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-[rgba(0,0,0,0.8)] p-4 outline-none"
    >
      <img
        src={image.src}
        alt={image.alt}
        className="max-h-[92vh] max-w-[92vw] cursor-zoom-out object-contain"
      />
    </div>
  );
}

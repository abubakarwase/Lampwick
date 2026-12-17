import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { Highlight, HighlightColor } from "@/lib/api";
import { COLORS, SWATCH } from "@/lib/highlights";

export interface PopoverAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  wrapperWidth: number;
  roomAbove: number;
}

interface HighlightPopoverProps {
  mode: "new" | "edit";
  highlight: Highlight | null;
  defaultColor: HighlightColor;
  rect: PopoverAnchorRect;
  onCreate: (color: HighlightColor, note: string | null) => void;
  onUpdate: (
    id: number,
    color: HighlightColor,
    note: string | null,
  ) => Promise<void>;
  onDelete: (id: number) => void;
  onCopy: () => void;
  onClose: () => void;
}

const COLOR_LABELS: Record<HighlightColor, string> = {
  yellow: "Yellow highlight",
  blue: "Blue highlight",
  green: "Green highlight",
  pink: "Pink highlight",
};

export function HighlightPopover({
  mode,
  highlight,
  defaultColor,
  rect,
  onCreate,
  onUpdate,
  onDelete,
  onCopy,
  onClose,
}: HighlightPopoverProps) {
  const isEdit = mode === "edit" && highlight !== null;
  const [noteOpen, setNoteOpen] = useState(false);
  const [draftNote, setDraftNote] = useState(highlight?.note ?? "");
  const [pendingColor, setPendingColor] = useState<HighlightColor>(
    highlight?.color ?? defaultColor,
  );

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const highlightId = highlight?.id ?? null;
  const highlightColor = highlight?.color ?? defaultColor;
  const highlightNote = highlight?.note ?? "";

  useEffect(() => {
    setNoteOpen(false);
    setDraftNote(highlightNote);
    setPendingColor(highlightColor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, highlightId]);

  useEffect(() => {
    if (!noteOpen) return;
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(raf);
  }, [noteOpen]);

  useEffect(() => {
    const onPointerDown = (e: globalThis.MouseEvent) => {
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

  const keepSelection = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
  };

  const handleSwatchClick = (color: HighlightColor) => {
    if (isEdit) {
      void onUpdate(highlight.id, color, highlight.note).catch(() => {});
      setPendingColor(color);
      return;
    }
    if (noteOpen) {
      setPendingColor(color);
      return;
    }
    onCreate(color, null);
  };

  const handleToggleNote = () => {
    if (noteOpen) {
      setNoteOpen(false);
      setDraftNote(isEdit ? (highlight.note ?? "") : "");
      return;
    }
    setDraftNote(isEdit ? (highlight.note ?? "") : "");
    setPendingColor(isEdit ? highlight.color : defaultColor);
    setNoteOpen(true);
  };

  const handleCancelNote = () => {
    setNoteOpen(false);
    setDraftNote(isEdit ? (highlight.note ?? "") : "");
  };

  const handleSaveNote = () => {
    const trimmed = draftNote.trim();
    const nextNote = trimmed.length > 0 ? trimmed : null;
    if (isEdit) {
      void onUpdate(highlight.id, highlight.color, nextNote)
        .then(() => {
          setNoteOpen(false);
        })
        .catch(() => {
        });
      return;
    }
    onCreate(pendingColor, nextNote);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      handleCancelNote();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSaveNote();
    }
  };

  const estimatedWidth = noteOpen ? 280 : isEdit ? 248 : 212;
  const minRoomAbove = noteOpen ? 180 : 52;
  const placeBelow = Math.min(rect.top, rect.roomAbove) < minRoomAbove;
  const centerX = (rect.left + rect.right) / 2;
  const maxLeft = Math.max(8, rect.wrapperWidth - estimatedWidth - 8);
  const left = Math.max(8, Math.min(centerX - estimatedWidth / 2, maxLeft));

  const style: CSSProperties = placeBelow
    ? {
        position: "absolute",
        top: rect.bottom + 8,
        left,
      }
    : {
        position: "absolute",
        top: rect.top - 8,
        left,
        transform: "translateY(-100%)",
      };

  const activeColor = isEdit ? highlight.color : pendingColor;
  const showSelectedRing = isEdit || noteOpen;

  return (
    <div
      ref={popoverRef}
      role="toolbar"
      aria-label="Highlight"
      style={style}
      className={`z-30 flex rounded-[10px] border border-[var(--rd-border)] bg-[var(--rd-surface)] p-[6px] font-sans shadow-[0_8px_24px_rgba(0,0,0,0.12)] ${
        noteOpen ? "w-[280px] flex-col gap-2" : "items-center gap-1"
      }`}
    >
      <div className="flex items-center gap-1">
        {COLORS.map((color) => {
          const isSelected = showSelectedRing && activeColor === color;
          return (
            <button
              key={color}
              type="button"
              aria-label={COLOR_LABELS[color]}
              aria-pressed={isSelected}
              onMouseDown={keepSelection}
              onClick={() => handleSwatchClick(color)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              <span
                aria-hidden="true"
                className="block h-[18px] w-[18px] rounded-full"
                style={{
                  backgroundColor: SWATCH[color],
                  boxShadow: isSelected
                    ? "0 0 0 2px var(--rd-surface), 0 0 0 4px #0F766E"
                    : undefined,
                }}
              />
            </button>
          );
        })}

        <div
          aria-hidden="true"
          className="mx-1 h-5 w-px flex-none bg-[var(--rd-border)]"
        />

        <button
          type="button"
          aria-label={isEdit && highlight.note ? "Edit note" : "Add note"}
          aria-pressed={noteOpen}
          onMouseDown={keepSelection}
          onClick={handleToggleNote}
          className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[var(--rd-text)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </button>

        <button
          type="button"
          aria-label="Copy with citation"
          onMouseDown={keepSelection}
          onClick={onCopy}
          className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[var(--rd-text)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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
          >
            <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
        </button>

        {isEdit ? (
          <button
            type="button"
            aria-label="Delete highlight"
            onMouseDown={keepSelection}
            onClick={() => onDelete(highlight.id)}
            className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[var(--rd-text)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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
            >
              <path d="M3 6h18" />
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
            </svg>
          </button>
        ) : null}
      </div>

      {noteOpen ? (
        <div className="flex flex-col gap-2 px-[2px] pb-[2px]">
          <textarea
            ref={textareaRef}
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder="Add a note"
            aria-label="Note"
            className="min-h-[72px] w-full resize-y rounded-[8px] border border-[#E1E1E5] bg-[var(--rd-bg)] px-[10px] py-[8px] font-sans text-[13px] leading-[1.5] text-[var(--rd-text)] caret-[#0F766E] outline-none focus:border-[#0F766E]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCancelNote}
              className="h-7 cursor-pointer rounded-[6px] border-0 bg-transparent px-[10px] text-[13px] font-medium text-[var(--rd-muted)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveNote}
              className="h-7 cursor-pointer rounded-[6px] border-0 bg-[#0F766E] px-3 text-[13px] font-medium text-white hover:bg-[#0B5A54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
            >
              Save
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

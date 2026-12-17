import { memo } from "react";
import type { ReaderSettings } from "@/lib/reader";
import { SettingsPopover } from "./SettingsPopover";

interface ReaderTopBarProps {
  bookTitle: string;
  chapterTitle: string | null;
  panelOpen: boolean;
  searchOpen: boolean;
  bookmarked?: boolean;
  settings: ReaderSettings;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onResetSettings: () => void;
  onBack: () => void;
  onTogglePanel: () => void;
  onToggleSearch: () => void;
  onToggleBookmark?: () => void;
}

export const ReaderTopBar = memo(function ReaderTopBar({
  bookTitle,
  chapterTitle,
  panelOpen,
  searchOpen,
  bookmarked = false,
  settings,
  settingsOpen,
  onSettingsOpenChange,
  onUpdateSettings,
  onResetSettings,
  onBack,
  onTogglePanel,
  onToggleSearch,
  onToggleBookmark,
}: ReaderTopBarProps) {
  return (
    <header className="relative flex h-[38px] flex-none items-center gap-4 border-b border-[var(--rd-border)] bg-[var(--rd-bg)] px-4 select-none">
      <div data-tauri-drag-region className="absolute inset-0" />

      <div aria-hidden="true" className="w-[52px] flex-none" />

      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={onBack}
        className="relative z-10 inline-flex h-8 flex-none cursor-pointer items-center gap-1 rounded-[8px] border-0 bg-transparent pr-[10px] pl-[6px] text-[13px] font-medium text-[var(--rd-back)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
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
        >
          <path d="m15 6-6 6 6 6" />
        </svg>
        Library
      </button>

      <div className="pointer-events-none relative z-10 min-w-0 flex-1 truncate text-center text-[13px] text-[var(--rd-muted)]">
        <b className="font-semibold text-[var(--rd-heading)]">{bookTitle}</b>
        {chapterTitle ? <>{" · "}{chapterTitle}</> : null}
      </div>

      <div className="relative z-10 flex flex-none items-center gap-1">
        <button
          type="button"
          data-tauri-drag-region="false"
          aria-label="Search in book"
          aria-pressed={searchOpen}
          onClick={onToggleSearch}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border-0 hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
            searchOpen
              ? "bg-[var(--rd-active)] text-[var(--rd-heading)]"
              : "bg-transparent text-[var(--rd-control)]"
          }`}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>

        <SettingsPopover
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          settings={settings}
          onChange={onUpdateSettings}
          onReset={onResetSettings}
        />

        <button
          type="button"
          data-tauri-drag-region="false"
          aria-label={bookmarked ? "Remove bookmark" : "Add bookmark"}
          aria-pressed={bookmarked}
          onClick={onToggleBookmark}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-[var(--rd-control)] hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill={bookmarked ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 3h12v18l-6-4-6 4Z" />
          </svg>
        </button>

        <button
          type="button"
          data-tauri-drag-region="false"
          aria-label={panelOpen ? "Hide book panel" : "Show book panel"}
          aria-pressed={panelOpen}
          onClick={onTogglePanel}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border-0 hover:bg-[var(--rd-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
            panelOpen
              ? "bg-[var(--rd-active)] text-[var(--rd-heading)]"
              : "bg-transparent text-[var(--rd-control)]"
          }`}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M15 4v16" />
          </svg>
        </button>
      </div>
    </header>
  );
});

import type { ChapterInfo, HighlightColor, Section } from "./api";

export const WPM = 230;

export type ReaderFont = "serif" | "sans";
export type ReaderTheme = "light" | "sepia" | "dark";

export interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  width: number;
  font: ReaderFont;
  theme: ReaderTheme;
  panel: boolean;
  hlColor: HighlightColor;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontSize: 19,
  lineHeight: 1.75,
  width: 680,
  font: "serif",
  theme: "light",
  panel: true,
  hlColor: "yellow",
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function chapterFraction(
  block: number,
  offset: number,
  blockCount: number,
): number {
  const denom = Math.max(blockCount, 1);
  return clamp((block + offset) / denom, 0, 1);
}

export function bookPercent(
  chapters: readonly Pick<ChapterInfo, "idx" | "wordCount">[],
  idx: number,
  fraction: number,
): number {
  let total = 0;
  let before = 0;
  let current = 0;

  for (const ch of chapters) {
    total += ch.wordCount;
    if (ch.idx < idx) {
      before += ch.wordCount;
    } else if (ch.idx === idx) {
      current = ch.wordCount;
    }
  }

  if (total <= 0) return 0;
  const f = clamp(fraction, 0, 1);
  return clamp(((before + current * f) / total) * 100, 0, 100);
}

export function minLeftInChapter(wordCount: number, fraction: number): string {
  const f = clamp(fraction, 0, 1);
  if (f >= 0.999) return "End of chapter";
  const mins = Math.max(1, Math.round((wordCount * (1 - f)) / WPM));
  return `${mins} min left in chapter`;
}

export function bookTimeLeft(wordCount: number, percent: number): string {
  const pct = clamp(percent, 0, 100);
  const minutes = (wordCount * (1 - pct / 100)) / WPM;
  if (minutes < 60) {
    const mins = Math.max(1, Math.round(minutes));
    return `About ${mins} min left`;
  }
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "About 1 hour left" : `About ${hours} hours left`;
}

export function currentSectionIdx(
  sections: readonly Pick<Section, "block">[],
  block: number,
): number {
  let result = -1;
  for (let i = 0; i < sections.length; i += 1) {
    if (sections[i].block <= block) {
      result = i;
    }
  }
  return result;
}

export function chapterAt(
  chapters: readonly Pick<ChapterInfo, "idx" | "href">[],
  href: string,
): { idx: number; anchor: string | null } | null {
  const hashIdx = href.indexOf("#");
  const path = hashIdx === -1 ? href : href.slice(0, hashIdx);
  const rawAnchor = hashIdx === -1 ? "" : href.slice(hashIdx + 1);
  const chapter = chapters.find((ch) => ch.href === path);
  if (!chapter) return null;
  return { idx: chapter.idx, anchor: rawAnchor || null };
}

export function shareOfBook(
  chapters: readonly Pick<ChapterInfo, "idx" | "wordCount">[],
  idx: number,
): number {
  let total = 0;
  let words = 0;
  for (const ch of chapters) {
    total += ch.wordCount;
    if (ch.idx === idx) {
      words = ch.wordCount;
    }
  }
  if (total <= 0) return 0;
  return Math.round((words / total) * 100);
}

export function sanitizeSettings(x: unknown): ReaderSettings {
  if (typeof x !== "object" || x === null) {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = x as Record<string, unknown>;
  const fontSize =
    typeof obj.fontSize === "number" && Number.isFinite(obj.fontSize)
      ? clamp(obj.fontSize, 14, 26)
      : DEFAULT_SETTINGS.fontSize;
  const lineHeight =
    typeof obj.lineHeight === "number" && Number.isFinite(obj.lineHeight)
      ? clamp(obj.lineHeight, 1.4, 2.0)
      : DEFAULT_SETTINGS.lineHeight;
  const width =
    typeof obj.width === "number" && Number.isFinite(obj.width)
      ? clamp(obj.width, 560, 840)
      : DEFAULT_SETTINGS.width;
  const font: ReaderFont =
    obj.font === "serif" || obj.font === "sans"
      ? obj.font
      : DEFAULT_SETTINGS.font;
  const theme: ReaderTheme =
    obj.theme === "light" || obj.theme === "sepia" || obj.theme === "dark"
      ? obj.theme
      : DEFAULT_SETTINGS.theme;
  const panel =
    typeof obj.panel === "boolean" ? obj.panel : DEFAULT_SETTINGS.panel;
  const hlColor: HighlightColor =
    obj.hlColor === "yellow" ||
    obj.hlColor === "blue" ||
    obj.hlColor === "green" ||
    obj.hlColor === "pink"
      ? obj.hlColor
      : DEFAULT_SETTINGS.hlColor;

  return { fontSize, lineHeight, width, font, theme, panel, hlColor };
}

export function firstLinearIdx(
  chapters: readonly Pick<ChapterInfo, "idx" | "linear">[],
): number | null {
  const linear = chapters.find((ch) => ch.linear);
  if (linear) return linear.idx;
  return chapters.length > 0 ? chapters[0].idx : null;
}

export function prevLinearChapter(
  chapters: readonly ChapterInfo[],
  currentIdx: number,
): ChapterInfo | null {
  let prev: ChapterInfo | null = null;
  for (const ch of chapters) {
    if (ch.linear && ch.idx < currentIdx) {
      prev = ch;
    }
  }
  return prev;
}

export function nextLinearChapter(
  chapters: readonly ChapterInfo[],
  currentIdx: number,
): ChapterInfo | null {
  for (const ch of chapters) {
    if (ch.linear && ch.idx > currentIdx) {
      return ch;
    }
  }
  return null;
}

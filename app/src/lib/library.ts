import type { BookSummary } from "./api";

export type BookStatus = "missing" | "finished" | "not-started" | "reading";
export type BookFilter = "all" | "reading" | "finished" | "not-started";
export type LibraryFilter = BookFilter | "highlights";
export type SortKey = "recent" | "title" | "author" | "added";
export type ViewMode = "grid" | "list";

export interface LibraryCounts {
  all: number;
  reading: number;
  finished: number;
  notStarted: number;
}

const PALETTE = [
  "#1F3A5F",
  "#7A3E2E",
  "#2F5D50",
  "#4B3F72",
  "#7A5C12",
  "#2B2D33",
] as const;

export function clampPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

export function bookStatus(b: BookSummary): BookStatus {
  if (b.missing) return "missing";
  if (b.finishedAt != null || b.percent >= 100) return "finished";
  if (b.percent <= 0) return "not-started";
  return "reading";
}

export function statusLabel(b: BookSummary): string {
  const status = bookStatus(b);
  if (status === "missing") return "Missing";
  if (status === "finished") return "Finished";
  if (status === "not-started") return "Not started";
  return `${Math.round(clampPercent(b.percent))}%`;
}

export function counts(books: readonly BookSummary[]): LibraryCounts {
  let reading = 0;
  let finished = 0;
  let notStarted = 0;

  for (const b of books) {
    const status = bookStatus(b);
    if (status === "reading") reading += 1;
    else if (status === "finished") finished += 1;
    else if (status === "not-started") notStarted += 1;
  }

  return {
    all: books.length,
    reading,
    finished,
    notStarted,
  };
}

export function filterBooks(
  books: readonly BookSummary[],
  filter: BookFilter,
  query: string,
): BookSummary[] {
  const q = query.trim().toLowerCase();

  return books.filter((b) => {
    if (filter !== "all" && bookStatus(b) !== filter) {
      return false;
    }
    if (q.length > 0) {
      const inTitle = b.title.toLowerCase().includes(q);
      const inAuthor = (b.author ?? "").toLowerCase().includes(q);
      if (!inTitle && !inAuthor) return false;
    }
    return true;
  });
}

export function sortBooks(
  books: readonly BookSummary[],
  sort: SortKey,
): BookSummary[] {
  const copy = [...books];

  if (sort === "recent") {
    copy.sort((a, b) => {
      const timeDiff = (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt);
      return timeDiff !== 0 ? timeDiff : b.id - a.id;
    });
  } else if (sort === "title") {
    copy.sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    );
  } else if (sort === "author") {
    copy.sort((a, b) => {
      const authorA = a.author?.trim() ?? "";
      const authorB = b.author?.trim() ?? "";
      if (!authorA && !authorB) {
        return a.title.localeCompare(b.title, undefined, {
          sensitivity: "base",
        });
      }
      if (!authorA) return 1;
      if (!authorB) return -1;
      const cmp = authorA.localeCompare(authorB, undefined, {
        sensitivity: "base",
      });
      return cmp !== 0
        ? cmp
        : a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
    });
  } else if (sort === "added") {
    copy.sort((a, b) => {
      const timeDiff = b.addedAt - a.addedAt;
      return timeDiff !== 0 ? timeDiff : b.id - a.id;
    });
  }

  return copy;
}

export function continueList(books: readonly BookSummary[]): BookSummary[] {
  return books
    .filter((b) => bookStatus(b) === "reading")
    .sort((a, b) => {
      const timeDiff = (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt);
      return timeDiff !== 0 ? timeDiff : b.id - a.id;
    })
    .slice(0, 3);
}

export function coverColor(id: number): string {
  const idx = ((id % PALETTE.length) + PALETTE.length) % PALETTE.length;
  return PALETTE[idx];
}

export function surnames(author: string | null): string {
  if (!author) return "";
  const parts = author
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts
    .map((part) => {
      const words = part.split(/\s+/);
      return words[words.length - 1] ?? "";
    })
    .filter(Boolean)
    .join(" · ");
}

export function timeLeft(b: BookSummary): string {
  const pct = clampPercent(b.percent);
  const minutes = (b.wordCount * (1 - pct / 100)) / 230;
  if (minutes < 60) {
    const mins = Math.max(1, Math.round(minutes));
    return `about ${mins} min left`;
  }
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "about 1 hour left" : `about ${hours} hours left`;
}

export function lastRead(
  openedAt: number | null,
  now: number = Date.now() / 1000,
): string {
  if (openedAt == null) return "";
  const readDate = new Date(openedAt * 1000);
  const nowDate = new Date(now * 1000);
  const startOfRead = new Date(
    readDate.getFullYear(),
    readDate.getMonth(),
    readDate.getDate(),
  );
  const startOfNow = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const diffDays = Math.round(
    (startOfNow.getTime() - startOfRead.getTime()) / 86_400_000,
  );

  if (diffDays <= 0) return "Last read today";
  if (diffDays === 1) return "Last read yesterday";
  if (diffDays < 7) return `Last read ${diffDays} days ago`;
  return `Last read on ${readDate.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })}`;
}

export function tildePath(path: string, home: string): string {
  if (!home) return path;
  const cleanHome = home.endsWith("/") ? home.slice(0, -1) : home;
  if (path === cleanHome) return "~";
  if (path.startsWith(`${cleanHome}/`)) {
    return `~${path.slice(cleanHome.length)}`;
  }
  return path;
}

export function folderName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed) return "/";
  const idx = trimmed.lastIndexOf("/");
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}
